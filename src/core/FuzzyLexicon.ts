import type { FuzzyLexiconInterface, FuzzyLexiconMatch, FuzzyLexiconOptions } from './types.js'
import {
	defaultOption,
	isArray,
	isBoolean,
	isNonNegativeInteger,
	isString,
	resolveOptionFields,
} from '@orkestrel/contract'
import { FUZZY_LEXICON_DISTANCE, FUZZY_LEXICON_LIMIT, FUZZY_LEXICON_PREFIX } from './constants.js'
import { IntakeError } from './errors.js'
import { buildLexiconDeletes, refuseIntakeOption } from './helpers.js'
import { extractDigitSignature } from './validators.js'

/**
 * Matches noisy tokens against a frozen lexicon using SymSpell deletion lookup, bounded
 * Damerau-Levenshtein distance, and strict digit-mismatch veto.
 *
 * @example
 * ```ts
 * import { createFuzzyLexicon } from '@orkestrel/intake'
 *
 * const lexicon = createFuzzyLexicon(['pressure', 'temperature', 'valve-1', 'valve-2'])
 * lexicon.match('presure')[0]?.entry // 'pressure'
 * lexicon.match('valve-1').map((hit) => hit.entry) // ['valve-1']
 * ```
 */
export class FuzzyLexicon implements FuzzyLexiconInterface {
	readonly #distance: number
	readonly #prefix: number
	readonly #limit: number
	readonly #folded: boolean
	readonly #entries: readonly string[]
	readonly #foldedEntries: readonly string[]
	readonly #entryDigits: readonly string[]
	readonly #exact = new Map<string, string>()
	readonly #deletes = new Map<string, number[]>()
	readonly #seen: Int32Array
	#prev2 = new Int32Array(32)
	#prev = new Int32Array(32)
	#curr = new Int32Array(32)
	#stamp = 1

	/**
	 * Compiles string entries into a SymSpell deletion index with reusable edit-distance buffers.
	 *
	 * @param entries - Lexicon terms to index
	 * @param options - Optional edit distance (`0..2`), prefix width, match limit, and case fold
	 * @throws {IntakeError} Thrown with code `'ARGUMENT'` when entries or options are invalid
	 */
	constructor(entries: readonly string[], options?: FuzzyLexiconOptions) {
		if (!isArray(entries)) {
			throw new IntakeError('FuzzyLexicon entries must be an array of strings.', {
				code: 'ARGUMENT',
			})
		}
		const resolved = resolveOptionFields(
			options,
			{
				distance: defaultOption(
					(value: unknown): value is number =>
						isNonNegativeInteger(value) && !Object.is(value, -0) && value <= 2,
					FUZZY_LEXICON_DISTANCE,
					{ limit: 'an integer from 0 to 2' },
				),
				prefix: defaultOption(
					(value: unknown): value is number =>
						isNonNegativeInteger(value) && !Object.is(value, -0) && value >= 1,
					FUZZY_LEXICON_PREFIX,
					{ limit: 'a positive integer' },
				),
				limit: defaultOption(
					(value: unknown): value is number =>
						isNonNegativeInteger(value) && !Object.is(value, -0) && value >= 1,
					FUZZY_LEXICON_LIMIT,
					{ limit: 'a positive integer' },
				),
				folded: defaultOption(isBoolean, true, { limit: 'a boolean' }),
			},
			{
				refuse: (fault) => refuseIntakeOption(fault, 'FuzzyLexicon'),
			},
		)
		this.#distance = resolved.distance
		this.#prefix = resolved.prefix
		this.#limit = resolved.limit
		this.#folded = resolved.folded

		const canonical: string[] = []
		const foldedList: string[] = []
		const digitList: string[] = []
		const indexState = { pos: 0 }
		while (indexState.pos < entries.length) {
			const entry = entries[indexState.pos]
			if (!isString(entry)) {
				throw new IntakeError(
					`FuzzyLexicon entry at index ${String(indexState.pos)} must be a string.`,
					{ code: 'ARGUMENT' },
				)
			}
			const key = this.#folded ? entry.toLowerCase() : entry
			if (key.length > 0 && !this.#exact.has(key)) {
				const id = canonical.length
				canonical.push(entry)
				foldedList.push(key)
				digitList.push(extractDigitSignature(key))
				this.#exact.set(key, entry)
				const variants = buildLexiconDeletes(key, this.#distance, this.#prefix)
				const variantState = { idx: 0 }
				while (variantState.idx < variants.length) {
					const variant = variants[variantState.idx]
					if (variant !== undefined) {
						const bucket = this.#deletes.get(variant)
						if (bucket === undefined) {
							this.#deletes.set(variant, [id])
						} else {
							bucket.push(id)
						}
					}
					variantState.idx += 1
				}
			}
			indexState.pos += 1
		}
		this.#entries = Object.freeze(canonical)
		this.#foldedEntries = Object.freeze(foldedList)
		this.#entryDigits = Object.freeze(digitList)
		this.#seen = new Int32Array(canonical.length)
	}

	/** Counts distinct non-empty entries indexed in the lexicon. */
	get count(): number {
		return this.#entries.length
	}

	/**
	 * Matches `token` against indexed entries within the configured edit distance while vetoing
	 * digit-run mismatches.
	 *
	 * @param token - Input token to look up
	 * @returns Matches sorted by ascending distance then canonical entry text, capped at `limit`
	 */
	match(token: string): readonly FuzzyLexiconMatch[] {
		if (!isString(token) || token.length === 0 || this.#entries.length === 0) return []
		const query = this.#folded ? token.toLowerCase() : token
		const direct = this.#exact.get(query)
		if (direct !== undefined && (this.#distance === 0 || this.#limit === 1)) {
			return [Object.freeze({ entry: direct, distance: 0, exact: true })]
		}
		const queryDigits = extractDigitSignature(query)
		const stamp = this.#nextStamp()
		const hits: FuzzyLexiconMatch[] = []
		const key = query.length > this.#prefix ? query.slice(0, this.#prefix) : query
		this.#probeBucket(key, query, queryDigits, stamp, hits)
		if (this.#distance >= 1 && key.length > 1) {
			const len = key.length
			const first = { i: 0 }
			while (first.i < len) {
				const i = first.i
				if (i > 0 && key.charCodeAt(i) === key.charCodeAt(i - 1)) {
					first.i += 1
					continue
				}
				const d1 = key.slice(0, i) + key.slice(i + 1)
				this.#probeBucket(d1, query, queryDigits, stamp, hits)
				if (this.#distance >= 2 && len > 2) {
					const second = { j: i + 1 }
					while (second.j < len) {
						const j = second.j
						if (j > i + 1 && key.charCodeAt(j) === key.charCodeAt(j - 1)) {
							second.j += 1
							continue
						}
						const d2 = key.slice(0, i) + key.slice(i + 1, j) + key.slice(j + 1)
						this.#probeBucket(d2, query, queryDigits, stamp, hits)
						second.j += 1
					}
				}
				first.i += 1
			}
		}
		if (hits.length > 1) {
			hits.sort((left, right) =>
				left.distance !== right.distance
					? left.distance - right.distance
					: left.entry.localeCompare(right.entry, 'en'),
			)
		}
		return hits.length > this.#limit ? hits.slice(0, this.#limit) : hits
	}

	#probeBucket(
		variant: string,
		query: string,
		queryDigits: string,
		stamp: number,
		hits: FuzzyLexiconMatch[],
	): void {
		const bucket = this.#deletes.get(variant)
		if (bucket === undefined) return
		const bucketState = { pos: 0 }
		while (bucketState.pos < bucket.length) {
			const id = bucket[bucketState.pos]
			bucketState.pos += 1
			if (id === undefined || this.#seen[id] === stamp) continue
			this.#seen[id] = stamp
			if (this.#entryDigits[id] !== queryDigits) continue
			const candidate = this.#foldedEntries[id]
			const entry = this.#entries[id]
			if (candidate === undefined || entry === undefined) continue
			if (Math.abs(candidate.length - query.length) > this.#distance) continue
			const distance = this.#scoreDistance(query, candidate)
			if (distance <= this.#distance) {
				hits.push(Object.freeze({ entry, distance, exact: distance === 0 }))
			}
		}
	}

	#scoreDistance(left: string, right: string): number {
		if (left === right) return 0
		const bound = this.#distance
		if (bound <= 0) return bound + 1
		const bounds = { start: 0, leftEnd: left.length, rightEnd: right.length }
		while (
			bounds.start < bounds.leftEnd &&
			bounds.start < bounds.rightEnd &&
			left.charCodeAt(bounds.start) === right.charCodeAt(bounds.start)
		) {
			bounds.start += 1
		}
		while (
			bounds.leftEnd > bounds.start &&
			bounds.rightEnd > bounds.start &&
			left.charCodeAt(bounds.leftEnd - 1) === right.charCodeAt(bounds.rightEnd - 1)
		) {
			bounds.leftEnd -= 1
			bounds.rightEnd -= 1
		}
		const m = bounds.leftEnd - bounds.start
		const n = bounds.rightEnd - bounds.start
		if (Math.abs(m - n) > bound) return bound + 1
		if (m === 0) return n <= bound ? n : bound + 1
		if (n === 0) return m <= bound ? m : bound + 1
		const stride = n + 1
		if (this.#prev.length < stride) {
			const cap = Math.max(stride, this.#prev.length * 2)
			this.#prev2 = new Int32Array(cap)
			this.#prev = new Int32Array(cap)
			this.#curr = new Int32Array(cap)
		}
		const prev2 = this.#prev2
		const prev = this.#prev
		const curr = this.#curr
		const init = { j: 0 }
		while (init.j <= n) {
			prev[init.j] = init.j
			init.j += 1
		}
		const rowState = { i: 1 }
		while (rowState.i <= m) {
			const i = rowState.i
			const from = i - bound > 1 ? i - bound : 1
			const to = i + bound < n ? i + bound : n
			const fill = { k: from }
			while (fill.k <= to) {
				curr[fill.k] = bound + 1
				fill.k += 1
			}
			curr[0] = i
			if (from > 1) curr[from - 1] = bound + 1
			const minState = { best: i }
			const leftChar = left.charCodeAt(bounds.start + i - 1)
			const colState = { j: from }
			while (colState.j <= to) {
				const j = colState.j
				const rightChar = right.charCodeAt(bounds.start + j - 1)
				const cost = leftChar === rightChar ? 0 : 1
				const del = (prev[j] ?? bound + 1) + 1
				const ins = (curr[j - 1] ?? bound + 1) + 1
				const sub = (prev[j - 1] ?? bound + 1) + cost
				const base = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub
				const transposed =
					i > 1 &&
					j > 1 &&
					leftChar === right.charCodeAt(bounds.start + j - 2) &&
					left.charCodeAt(bounds.start + i - 2) === rightChar
						? (prev2[j - 2] ?? bound + 1) + 1
						: bound + 1
				const bestCell = transposed < base ? transposed : base
				curr[j] = bestCell
				if (bestCell < minState.best) minState.best = bestCell
				colState.j += 1
			}
			if (minState.best > bound) return bound + 1
			prev2.set(prev.subarray(0, stride))
			prev.set(curr.subarray(0, stride))
			rowState.i += 1
		}
		const final = prev[n] ?? bound + 1
		return final <= bound ? final : bound + 1
	}

	#nextStamp(): number {
		if (this.#stamp >= 0x3fffffff) {
			this.#seen.fill(0)
			this.#stamp = 1
			return 1
		}
		this.#stamp += 1
		return this.#stamp
	}
}
