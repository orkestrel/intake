import { defaultOption, isBoolean, resolveOptionFields } from '@orkestrel/contract'
import type {
	PatternEntry,
	PatternMatch,
	PatternMatcherInterface,
	PatternMatcherOptions,
} from './types.js'
import { PATTERN_BYTE_ALPHABET } from './constants.js'
import { IntakeError } from './errors.js'
import {
	buildByteToUnitMap,
	compareLongestOrder,
	compareMatchOrder,
	passesWordBoundary,
	refuseIntakeOption,
} from './helpers.js'
import { isPatternEntry } from './validators.js'

/**
 * Matches compiled UTF-8 patterns in one linear scan over compacted `Int32Array` double-array tables.
 *
 * @example
 * ```ts
 * const matcher = new PatternMatcher([{ id: 'p1', pattern: 'alpha' }])
 * matcher.scan('beta alpha gamma')
 * // [{ id: 'p1', start: 5, end: 10, pattern: 'alpha' }]
 * ```
 */
export class PatternMatcher implements PatternMatcherInterface {
	readonly #classMap: Uint8Array
	readonly #rootByte: Int32Array
	readonly #bc: Int32Array
	readonly #fail: Int32Array
	readonly #out: Int32Array
	readonly #outPattern: Int32Array
	readonly #outPrev: Int32Array
	readonly #ids: readonly string[]
	readonly #patterns: readonly string[]
	readonly #unitLengths: Int32Array
	readonly #boundary: boolean
	readonly #longest: boolean
	readonly #encoder: TextEncoder
	readonly #scratch: Uint8Array
	readonly #count: number

	/**
	 * Compiles pattern entries into a byte-class double-array UTF-8 Aho-Corasick automaton.
	 *
	 * @param patterns - Pattern entries with non-empty `id` and `pattern` text
	 * @param options - Optional word-boundary and leftmost-longest filters
	 * @throws {IntakeError} Thrown with code `'ARGUMENT'` when `patterns` or `options` are invalid
	 */
	constructor(patterns: readonly PatternEntry[], options?: PatternMatcherOptions) {
		if (!Array.isArray(patterns) || !patterns.every(isPatternEntry)) {
			throw new IntakeError(
				'Pattern entries must be an array of non-empty { id, pattern } items.',
				{ code: 'ARGUMENT' },
			)
		}
		const resolved = resolveOptionFields(
			options,
			{
				boundary: defaultOption(isBoolean, false),
				longest: defaultOption(isBoolean, false),
			},
			{
				refuse: (fault) => refuseIntakeOption(fault, 'PatternMatcher'),
			},
		)
		const encoder = new TextEncoder()
		const classMap = new Uint8Array(PATTERN_BYTE_ALPHABET)
		const ids: string[] = []
		const patternTexts: string[] = []
		const encodedPatterns: number[][] = []
		const unitLengthList: number[] = []
		const encodeBuf = new Uint8Array(256)
		for (let index = 0; index < patterns.length; index += 1) {
			const entry = patterns[index]
			if (entry === undefined) continue
			const bytes =
				entry.pattern.length * 3 <= encodeBuf.length
					? encodeBuf.subarray(0, encoder.encodeInto(entry.pattern, encodeBuf).written ?? 0)
					: encoder.encode(entry.pattern)
			const copy: number[] = []
			ids.push(entry.id)
			patternTexts.push(entry.pattern)
			unitLengthList.push(entry.pattern.length)
			for (let offset = 0; offset < bytes.length; offset += 1) {
				const byte = bytes[offset] ?? 0
				copy.push(byte)
				classMap[byte] = 1
			}
			encodedPatterns.push(copy)
		}
		const classCounter = { count: 0 }
		for (let byte = 0; byte < PATTERN_BYTE_ALPHABET; byte += 1) {
			if ((classMap[byte] ?? 0) !== 0) {
				classCounter.count += 1
				classMap[byte] = classCounter.count
			}
		}
		const trieEdges: Array<Array<{ readonly cls: number; readonly target: number }>> = [[]]
		const trieOut: number[][] = [[]]
		const trieFail: number[] = [0]
		for (let patIndex = 0; patIndex < encodedPatterns.length; patIndex += 1) {
			const bytes = encodedPatterns[patIndex]
			if (bytes === undefined) continue
			const cursor = { node: 0 }
			for (let offset = 0; offset < bytes.length; offset += 1) {
				const cls = classMap[bytes[offset] ?? 0] ?? 0
				const edges = trieEdges[cursor.node]
				if (edges === undefined) break
				const found = edges.find((edge) => edge.cls === cls)
				if (found !== undefined) {
					cursor.node = found.target
				} else {
					const nextNode = trieEdges.length
					trieEdges.push([])
					trieOut.push([])
					trieFail.push(0)
					edges.push({ cls, target: nextNode })
					cursor.node = nextNode
				}
			}
			trieOut[cursor.node]?.push(patIndex)
		}
		const queue: number[] = []
		const rootEdges = trieEdges[0] ?? []
		for (const edge of rootEdges) {
			trieFail[edge.target] = 0
			queue.push(edge.target)
		}
		for (let head = 0; head < queue.length; head += 1) {
			const node = queue[head]
			if (node === undefined) continue
			const edges = trieEdges[node] ?? []
			for (const edge of edges) {
				const target = edge.target
				const fallback = { node: trieFail[node] ?? 0 }
				while (fallback.node !== 0) {
					const next = (trieEdges[fallback.node] ?? []).find((item) => item.cls === edge.cls)
					if (next !== undefined) {
						fallback.node = next.target
						break
					}
					fallback.node = trieFail[fallback.node] ?? 0
				}
				if (fallback.node === 0) {
					const rootNext = rootEdges.find((item) => item.cls === edge.cls)
					if (rootNext !== undefined && rootNext.target !== target) {
						fallback.node = rootNext.target
					}
				}
				trieFail[target] = fallback.node
				const inherited = trieOut[fallback.node]
				if (inherited !== undefined && inherited.length > 0) {
					trieOut[target]?.push(...inherited)
				}
				queue.push(target)
			}
		}
		const initialSize = Math.max(64, trieEdges.length + classCounter.count + 4)
		const buildState = {
			base: new Array<number>(initialSize).fill(0),
			check: new Array<number>(initialSize).fill(0),
			nextFree: new Array<number>(initialSize).fill(0),
			prevFree: new Array<number>(initialSize).fill(0),
			size: initialSize,
			firstFree: 2,
		}
		for (let slot = 2; slot < initialSize; slot += 1) {
			buildState.prevFree[slot] = slot - 1
			buildState.nextFree[slot] = slot + 1
		}
		const nodeToSlot = new Array<number>(trieEdges.length).fill(0)
		nodeToSlot[0] = 1
		const usedBases = new Set<number>()
		const maxSlot = { value: 1 }
		const orderQueue = [0]
		for (let head = 0; head < orderQueue.length; head += 1) {
			const node = orderQueue[head]
			if (node === undefined) continue
			const edges = trieEdges[node]
			if (edges === undefined || edges.length === 0) continue
			edges.sort((left, right) => left.cls - right.cls)
			const firstCls = edges[0]?.cls ?? 1
			const lastCls = edges[edges.length - 1]?.cls ?? firstCls
			const baseCursor = { candidate: 0, slot: buildState.firstFree }
			for (;;) {
				if (baseCursor.slot >= buildState.size) {
					this.#growBuild(buildState, baseCursor.slot + lastCls + 16)
				}
				const candidate = baseCursor.slot - firstCls
				if (candidate >= 1 && !usedBases.has(candidate)) {
					this.#growBuild(buildState, candidate + lastCls + 2)
					if (edges.every((edge) => (buildState.check[candidate + edge.cls] ?? 0) === 0)) {
						baseCursor.candidate = candidate
						break
					}
				}
				const next = buildState.nextFree[baseCursor.slot]
				baseCursor.slot = next !== undefined && next > baseCursor.slot ? next : baseCursor.slot + 1
			}
			const parentSlot = nodeToSlot[node] ?? 1
			const chosenBase = baseCursor.candidate
			usedBases.add(chosenBase)
			buildState.base[parentSlot] = chosenBase
			for (const edge of edges) {
				const childSlot = chosenBase + edge.cls
				buildState.check[childSlot] = parentSlot
				const prev = buildState.prevFree[childSlot] ?? -1
				const next = buildState.nextFree[childSlot] ?? -1
				if (prev >= 2) buildState.nextFree[prev] = next
				else buildState.firstFree = next
				if (next >= 2 && next < buildState.prevFree.length) buildState.prevFree[next] = prev
				nodeToSlot[edge.target] = childSlot
				if (childSlot > maxSlot.value) maxSlot.value = childSlot
				orderQueue.push(edge.target)
			}
		}
		const stateCount = maxSlot.value + 1
		const paddedSize = stateCount + classCounter.count + 2
		const bc = new Int32Array(paddedSize * 2)
		const fail = new Int32Array(stateCount)
		const out = new Int32Array(stateCount)
		for (let slot = 0; slot < stateCount; slot += 1) {
			bc[slot << 1] = buildState.base[slot] ?? 0
			bc[(slot << 1) | 1] = (buildState.check[slot] ?? 0) << 1
		}
		const outPatternList: number[] = [0]
		const outPrevList: number[] = [0]
		for (let node = 0; node < trieEdges.length; node += 1) {
			const slot = nodeToSlot[node] ?? 1
			fail[slot] = node === 0 ? 1 : (nodeToSlot[trieFail[node] ?? 0] ?? 1)
			const matched = trieOut[node]
			if (matched !== undefined && matched.length > 0) {
				const link = { head: 0 }
				for (let index = matched.length - 1; index >= 0; index -= 1) {
					const pat = matched[index]
					if (pat === undefined) continue
					const nodeId = outPatternList.length
					outPatternList.push(pat)
					outPrevList.push(link.head)
					link.head = nodeId
				}
				out[slot] = link.head
				bc[(slot << 1) | 1] = (bc[(slot << 1) | 1] ?? 0) | 1
			}
		}
		const rootBase = bc[2] ?? 0
		const rootByte = new Int32Array(PATTERN_BYTE_ALPHABET)
		for (let byte = 0; byte < PATTERN_BYTE_ALPHABET; byte += 1) {
			const cls = classMap[byte] ?? 0
			const target = rootBase + cls
			const chk = cls !== 0 && rootBase > 0 ? (bc[(target << 1) | 1] ?? 0) : 0
			rootByte[byte] = chk >>> 1 === 1 ? (target << 1) | (chk & 1) : 2
		}
		this.#classMap = classMap
		this.#rootByte = rootByte
		this.#bc = bc
		this.#fail = fail
		this.#out = out
		this.#outPattern = Int32Array.from(outPatternList)
		this.#outPrev = Int32Array.from(outPrevList)
		this.#ids = ids
		this.#patterns = patternTexts
		this.#unitLengths = Int32Array.from(unitLengthList)
		this.#boundary = resolved.boundary
		this.#longest = resolved.longest
		this.#encoder = encoder
		this.#scratch = new Uint8Array(65_536)
		this.#count = patterns.length
	}

	/** Counts the compiled pattern entries held by this matcher. */
	get count(): number {
		return this.#count
	}

	/**
	 * Scans `text` synchronously and returns matching occurrences with UTF-16 code-unit offsets.
	 *
	 * @param text - Raw input string to inspect
	 * @returns Ordered matches respecting configured `boundary` and `longest` options
	 */
	scan(text: string): readonly PatternMatch[] {
		if (typeof text !== 'string' || text.length === 0 || this.#count === 0) return []
		const scratch = this.#scratch
		const encoder = this.#encoder
		const maxBytes = text.length * 3
		const encoded = maxBytes <= scratch.length ? encoder.encodeInto(text, scratch) : undefined
		const bytes = encoded !== undefined ? scratch : encoder.encode(text)
		const byteLength = encoded !== undefined ? (encoded.written ?? 0) : bytes.length
		const ascii = byteLength === text.length
		const byteToUnit = ascii ? undefined : buildByteToUnitMap(bytes, byteLength)
		const classMap = this.#classMap
		const rootByte = this.#rootByte
		const bc = this.#bc
		const fail = this.#fail
		const out = this.#out
		const outPattern = this.#outPattern
		const outPrev = this.#outPrev
		const ids = this.#ids
		const patterns = this.#patterns
		const unitLengths = this.#unitLengths
		const boundary = this.#boundary
		const collected: Array<{
			readonly id: string
			readonly start: number
			readonly end: number
			readonly pattern: string
			readonly order: number
		}> = []
		let state = 1
		for (let offset = 0; offset < byteLength; offset += 1) {
			const byte = bytes[offset] ?? 0
			const cls = classMap[byte] ?? 0
			if (cls === 0) {
				state = 1
				continue
			}
			if (state === 1) {
				const next = rootByte[byte] ?? 2
				state = next >>> 1
				if ((next & 1) === 0) continue
			} else {
				const b = bc[state << 1] ?? 0
				const cand = b + cls
				const chk = bc[(cand << 1) | 1] ?? 0
				if (b > 0 && chk >>> 1 === state) {
					state = cand
					if ((chk & 1) === 0) continue
				} else {
					const from = state
					const rootNext = rootByte[byte] ?? 2
					state = rootNext >>> 1
					for (let st = fail[from] ?? 1; st !== 1; st = fail[st] ?? 1) {
						const fb = bc[st << 1] ?? 0
						const fc = fb + cls
						const fchk = bc[(fc << 1) | 1] ?? 0
						if (fb > 0 && fchk >>> 1 === st) {
							state = fc
							break
						}
					}
					if (((bc[(state << 1) | 1] ?? 0) & 1) === 0) continue
				}
			}
			const head = out[state] ?? 0
			if (head === 0) continue
			const endUnit = ascii ? offset + 1 : (byteToUnit?.[offset + 1] ?? text.length)
			const walk = { node: head }
			while (walk.node !== 0) {
				const patIndex = outPattern[walk.node] ?? 0
				const unitLen = unitLengths[patIndex] ?? 0
				const startUnit = endUnit - unitLen
				if (!boundary || passesWordBoundary(text, startUnit, endUnit)) {
					collected.push({
						id: ids[patIndex] ?? '',
						start: startUnit,
						end: endUnit,
						pattern: patterns[patIndex] ?? '',
						order: patIndex,
					})
				}
				walk.node = outPrev[walk.node] ?? 0
			}
		}
		if (collected.length === 0) return []
		if (this.#longest) {
			collected.sort(compareLongestOrder)
			const chosen: PatternMatch[] = []
			const edge = { end: 0 }
			for (const item of collected) {
				if (item.start >= edge.end) {
					chosen.push({
						id: item.id,
						start: item.start,
						end: item.end,
						pattern: item.pattern,
					})
					edge.end = item.end
				}
			}
			return chosen
		}
		if (collected.length > 1) collected.sort(compareMatchOrder)
		return collected.map((item) => ({
			id: item.id,
			start: item.start,
			end: item.end,
			pattern: item.pattern,
		}))
	}

	#growBuild(
		state: {
			base: number[]
			check: number[]
			nextFree: number[]
			prevFree: number[]
			size: number
		},
		minSize: number,
	): void {
		if (minSize <= state.size) return
		const nextSize = Math.max(minSize, state.size * 2)
		for (let slot = state.size; slot < nextSize; slot += 1) {
			state.base.push(0)
			state.check.push(0)
			state.prevFree.push(slot - 1)
			state.nextFree.push(slot + 1)
		}
		state.size = nextSize
	}
}
