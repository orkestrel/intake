import type { ContractInterface, OptionFault } from '@orkestrel/contract'
import type {
	BM25FScoreInput,
	BudgetPreviewOptions,
	DiverseCandidate,
	DiverseOptions,
	FormattedNumber,
	FormattedNumberOptions,
	JSONEnvelopeRepairOptions,
	JSONEnvelopeRepairResult,
	StaticVectorizerHeader,
} from './types.js'
import {
	defaultOption,
	GUARD_DEPTH_LIMIT,
	holds,
	isArray,
	isFiniteNumber,
	isFunction,
	isNonNegativeInteger,
	isObject,
	isRecord,
	isString,
	optionFaultToError,
	optionalOption,
	requiredOption,
	resolveOptionFields,
} from '@orkestrel/contract'
import {
	FORMATTED_NUMBER_CURRENCY_SYMBOLS,
	FORMATTED_NUMBER_SCALES,
	JSON_REPAIR_STACK_CAPACITY,
	PATTERN_WORD_PATTERN,
	SECURITY_FOLD_CONFUSABLES,
	SECURITY_FOLD_DELIMITER_PATTERN,
	SECURITY_FOLD_IGNORABLE_PATTERN,
	STATIC_VECTORIZER_HEADER_BYTES,
	STATIC_VECTORIZER_MAGIC,
	STATIC_VECTORIZER_VERSION,
	TEXT_SEARCH_DIMENSION,
	TEXT_SEARCH_STOPWORDS,
	TEXT_SEARCH_ZONE_WEIGHTS,
} from './constants.js'
import { IntakeError } from './errors.js'
import { isFormattedNumberOptions, isJSONEnvelopeRepairOptions } from './validators.js'

/**
 * Checks whether a contract is a closed object or a union of closed objects that rejects `{}`.
 *
 * @param contract - Compiled contract to inspect
 * @returns True if `contract` rejects `{}`, every root object schema declares `additionalProperties: false`, and every nested object schema either declares `additionalProperties: false` or recurses through a record `additionalProperties` when `properties` is absent or empty; false otherwise
 *
 * @example
 * ```ts
 * import { createContract, objectShape, stringShape } from '@orkestrel/contract'
 *
 * matchesClosedContractSchema(createContract(objectShape({ id: stringShape() }))) // true
 * ```
 */
export function matchesClosedContractSchema(contract: ContractInterface<unknown>): boolean {
	return holds(() => {
		if (!isObject(contract) || !isFunction(contract.is) || !isFunction(contract.audit)) {
			return false
		}
		if (contract.is({}) === true) return false
		const stack: Array<{
			readonly node: unknown
			readonly root: boolean
			readonly depth: number
			readonly exiting: boolean
		}> = [{ node: contract.schema, root: true, depth: 0, exiting: false }]
		const active = new WeakSet<object>()
		const verifiedRoot = new WeakSet<object>()
		const verifiedNested = new WeakSet<object>()
		while (stack.length > 0) {
			const frame = stack.pop()
			if (frame === undefined) break
			const { node, root, depth, exiting } = frame
			if (exiting) {
				if (isObject(node)) {
					active.delete(node)
					;(root ? verifiedRoot : verifiedNested).add(node)
				}
				continue
			}
			if (depth > GUARD_DEPTH_LIMIT) return false
			if (!isRecord(node)) return false
			const verified = root ? verifiedRoot : verifiedNested
			if (verified.has(node)) continue
			if (active.has(node)) return false
			active.add(node)
			stack.push({ node, root, depth, exiting: true })
			const schemaType = node.type
			const additionalProperties = node.additionalProperties
			const properties = node.properties
			const items = node.items
			const anyOf = node.anyOf
			const oneOf = node.oneOf
			const negated = node.not
			if (root) {
				if (schemaType === 'object') {
					if (additionalProperties !== false || negated !== undefined) return false
					if (properties !== undefined) {
						if (!isRecord(properties)) return false
						for (const key of Object.keys(properties)) {
							stack.push({ node: properties[key], root: false, depth: depth + 1, exiting: false })
						}
					}
					if (anyOf !== undefined) {
						if (!isArray(anyOf) || anyOf.length === 0) return false
						for (const variant of anyOf) {
							stack.push({ node: variant, root: true, depth: depth + 1, exiting: false })
						}
					}
					if (oneOf !== undefined) {
						if (!isArray(oneOf) || oneOf.length === 0) return false
						for (const variant of oneOf) {
							stack.push({ node: variant, root: true, depth: depth + 1, exiting: false })
						}
					}
					continue
				}
				if (
					schemaType === undefined &&
					(anyOf !== undefined || oneOf !== undefined) &&
					additionalProperties === undefined &&
					properties === undefined &&
					items === undefined &&
					negated === undefined
				) {
					if (anyOf !== undefined) {
						if (!isArray(anyOf) || anyOf.length === 0) return false
						for (const variant of anyOf) {
							stack.push({ node: variant, root: true, depth: depth + 1, exiting: false })
						}
					}
					if (oneOf !== undefined) {
						if (!isArray(oneOf) || oneOf.length === 0) return false
						for (const variant of oneOf) {
							stack.push({ node: variant, root: true, depth: depth + 1, exiting: false })
						}
					}
					continue
				}
				return false
			}
			if (
				schemaType === 'object' ||
				properties !== undefined ||
				additionalProperties !== undefined
			) {
				if (schemaType !== 'object' || negated !== undefined) return false
				if (additionalProperties === false) {
					if (properties !== undefined) {
						if (!isRecord(properties)) return false
						for (const key of Object.keys(properties)) {
							stack.push({ node: properties[key], root: false, depth: depth + 1, exiting: false })
						}
					}
				} else if (
					(properties === undefined ||
						(isRecord(properties) && Object.keys(properties).length === 0)) &&
					isRecord(additionalProperties)
				) {
					stack.push({ node: additionalProperties, root: false, depth: depth + 1, exiting: false })
				} else {
					return false
				}
			}
			if (items !== undefined) {
				stack.push({ node: items, root: false, depth: depth + 1, exiting: false })
			}
			if (anyOf !== undefined) {
				if (!isArray(anyOf) || anyOf.length === 0) return false
				for (const variant of anyOf) {
					stack.push({ node: variant, root: false, depth: depth + 1, exiting: false })
				}
			}
			if (oneOf !== undefined) {
				if (!isArray(oneOf) || oneOf.length === 0) return false
				for (const variant of oneOf) {
					stack.push({ node: variant, root: false, depth: depth + 1, exiting: false })
				}
			}
		}
		return true
	})
}

/**
 * Checks in constant amortized work whether text looks like a JSON object after trimming whitespace.
 *
 * @param text - Candidate raw string
 * @returns True if trimmed `text` opens with `{` and closes with `}`; false otherwise
 *
 * @example
 * ```ts
 * isLikelyJSONText('  {"ok":true}  ') // true
 * isLikelyJSONText('plain text')      // false
 * ```
 */
export function isLikelyJSONText(text: string): boolean {
	if (typeof text !== 'string' || text.length < 2) return false
	const trimmed = text.trim()
	return trimmed.startsWith('{') && trimmed.endsWith('}')
}

/**
 * Converts an option-resolution fault into an `ARGUMENT`-coded {@link IntakeError}.
 *
 * @param fault - Structured option fault from `resolveOptions`
 * @param door - Public entry point named in the refusal message
 * @returns Never returns; always throws an `IntakeError`
 * @throws {IntakeError} Always throws with code `'ARGUMENT'`
 *
 * @example
 * ```ts
 * try {
 * 	refuseIntakeOption({ reason: 'record', path: [], received: 42 }, 'Intake')
 * } catch (error) {
 * 	error instanceof IntakeError // true
 * }
 * ```
 */
export function refuseIntakeOption(fault: OptionFault, door = 'Intake'): never {
	const mapped = optionFaultToError(fault, door)
	throw new IntakeError(mapped.message, {
		code: 'ARGUMENT',
		context: {
			reason: fault.reason,
			...(fault.key !== undefined ? { key: fault.key } : {}),
		},
		...(fault.cause !== undefined ? { cause: fault.cause } : {}),
	})
}

/**
 * Checks whether a single UTF-16 position belongs to an ASCII or Unicode word character.
 *
 * @param text - Source text inspected at `index`
 * @param index - Zero-based UTF-16 code-unit position
 * @returns True when the character is a letter, digit, or underscore; false otherwise
 */
export function isWordCodeUnit(text: string, index: number): boolean {
	if (index < 0 || index >= text.length) return false
	const code = text.charCodeAt(index)
	if (code < 128) {
		return (
			(code >= 48 && code <= 57) ||
			(code >= 65 && code <= 90) ||
			(code >= 97 && code <= 122) ||
			code === 95
		)
	}
	return PATTERN_WORD_PATTERN.test(text.charAt(index))
}

/**
 * Checks whether a `[start, end)` UTF-16 span satisfies word-boundary assertions on both ends.
 *
 * @param text - Source text containing the span
 * @param start - Inclusive UTF-16 start offset
 * @param end - Exclusive UTF-16 end offset
 * @returns True when neither boundary splits adjacent word characters; false otherwise
 */
export function passesWordBoundary(text: string, start: number, end: number): boolean {
	if (isWordCodeUnit(text, start) && isWordCodeUnit(text, start - 1)) return false
	return !(isWordCodeUnit(text, end - 1) && isWordCodeUnit(text, end))
}

/**
 * Maps each UTF-8 byte offset inside `bytes` to its corresponding UTF-16 code-unit offset.
 *
 * @param bytes - Encoded UTF-8 byte buffer
 * @param length - Number of valid bytes in `bytes`
 * @returns Offset table of length `length + 1`
 */
export function buildByteToUnitMap(bytes: Uint8Array, length: number): Int32Array {
	const map = new Int32Array(length + 1)
	const cursor = { index: 0, unit: 0 }
	while (cursor.index < length) {
		map[cursor.index] = cursor.unit
		const lead = bytes[cursor.index] ?? 0
		if (lead < 0x80) {
			cursor.index += 1
			cursor.unit += 1
		} else if (lead < 0xe0) {
			cursor.index += 2
			cursor.unit += 1
		} else if (lead < 0xf0) {
			cursor.index += 3
			cursor.unit += 1
		} else {
			cursor.index += 4
			cursor.unit += 2
		}
	}
	map[length] = cursor.unit
	return map
}

/**
 * Compares two candidate matches by ascending start, ascending end, and insertion order.
 *
 * @param left - First candidate span
 * @param right - Second candidate span
 * @returns Negative when `left` precedes `right`, positive when it follows, or zero on ties
 */
export function compareMatchOrder(
	left: { readonly start: number; readonly end: number; readonly order: number },
	right: { readonly start: number; readonly end: number; readonly order: number },
): number {
	if (left.start !== right.start) return left.start - right.start
	if (left.end !== right.end) return left.end - right.end
	return left.order - right.order
}

/**
 * Compares two candidate matches for leftmost-longest non-overlapping selection.
 *
 * @param left - First candidate span
 * @param right - Second candidate span
 * @returns Negative when `left` precedes `right`, positive when it follows, or zero on ties
 */
export function compareLongestOrder(
	left: { readonly start: number; readonly end: number; readonly order: number },
	right: { readonly start: number; readonly end: number; readonly order: number },
): number {
	if (left.start !== right.start) return left.start - right.start
	if (left.end !== right.end) return right.end - left.end
	return left.order - right.order
}

/**
 * Unwraps a single markdown code fence surrounding a JSON envelope candidate.
 *
 * @param text - Raw candidate text
 * @returns Unwrapped body text and whether a fence was removed
 */
export function unwrapCodeFence(text: string): {
	readonly body: string
	readonly unwrapped: boolean
	readonly prose: boolean
} {
	const start = text.indexOf('```')
	if (start === -1) return { body: text, unwrapped: false, prose: false }
	const lineEnd = text.indexOf('\n', start + 3)
	const bodyStart = lineEnd === -1 ? start + 3 : lineEnd + 1
	const end = text.indexOf('```', bodyStart)
	const body = end === -1 ? text.slice(bodyStart) : text.slice(bodyStart, end)
	const outerHead = text.slice(0, start)
	const outerTail = end === -1 ? '' : text.slice(end + 3)
	const prose = outerHead.trim().length > 0 || outerTail.trim().length > 0
	return { body, unwrapped: true, prose }
}

/**
 * Finds the first `{` or `[` offset inside candidate JSON envelope text.
 *
 * @param text - Candidate text to inspect
 * @returns Zero-based index of the first opening delimiter, or `-1` when absent
 */
export function findEnvelopeStart(text: string): number {
	const brace = text.indexOf('{')
	const bracket = text.indexOf('[')
	if (brace === -1) return bracket
	if (bracket === -1) return brace
	return brace < bracket ? brace : bracket
}

/**
 * Repairs common LLM JSON-envelope defects deterministically in one linear pass without inventing keys or values.
 *
 * @remarks
 * Unwraps markdown code fences, strips surrounding prose, removes trailing commas before `}` or `]`,
 * escapes literal unescaped newline/carriage-return/tab characters inside strings, and optionally
 * closes unclosed tail container brackets (`close !== false`). Refuses non-string input, malformed
 * nesting, truncated strings/values, or any result that fails strict `JSON.parse`.
 *
 * @param text - Candidate raw JSON envelope text
 * @param options - Optional repair switches (`close` defaults to `true`)
 * @returns Repair status, resulting text (original text on clean input or refusal), and applied edit tags
 *
 * @example
 * ```ts
 * repairJSONEnvelope('Here:\n```json\n{"a":1,}\n```')
 * // { text: '{"a":1}', repaired: true, edits: ['unwrap-fence', 'strip-prose', 'strip-trailing-comma'] }
 * ```
 */
export function repairJSONEnvelope(
	text: string,
	options?: JSONEnvelopeRepairOptions,
): JSONEnvelopeRepairResult {
	if (!holds(() => typeof text === 'string')) {
		return { text: '', repaired: false, edits: [] }
	}
	if (options !== undefined && !isJSONEnvelopeRepairOptions(options)) {
		return { text, repaired: false, edits: [] }
	}
	const allowClose = holds(() => options?.close !== false)
	if (
		holds(() => {
			JSON.parse(text)
			return true
		})
	) {
		return { text, repaired: false, edits: [] }
	}
	const edits: string[] = []
	const fenced = unwrapCodeFence(text)
	if (fenced.unwrapped && !edits.includes('unwrap-fence')) edits.push('unwrap-fence')
	if (fenced.prose && !edits.includes('strip-prose')) edits.push('strip-prose')
	const start = findEnvelopeStart(fenced.body)
	if (start === -1) return { text, repaired: false, edits: [] }
	const source = start > 0 ? fenced.body.slice(start) : fenced.body
	if (start > 0 && !edits.includes('strip-prose')) edits.push('strip-prose')
	const stackState: { buffer: Uint8Array; depth: number } = {
		buffer: new Uint8Array(JSON_REPAIR_STACK_CAPACITY),
		depth: 0,
	}
	const scanState: {
		inString: boolean
		escaped: boolean
		commaSlot: number
		lastCode: number
	} = { inString: false, escaped: false, commaSlot: -1, lastCode: 0 }
	const parts: string[] = []
	for (let index = 0; index < source.length; index += 1) {
		const code = source.charCodeAt(index)
		if (scanState.inString) {
			if (scanState.escaped) {
				parts.push(source[index] ?? '')
				scanState.escaped = false
				continue
			}
			if (code === 92) {
				parts.push('\\')
				scanState.escaped = true
				continue
			}
			if (code === 34) {
				parts.push('"')
				scanState.inString = false
				scanState.lastCode = 34
				continue
			}
			if (code === 10) {
				parts.push('\\n')
				if (!edits.includes('escape-newline')) edits.push('escape-newline')
				continue
			}
			if (code === 13) {
				parts.push('\\r')
				if (!edits.includes('escape-newline')) edits.push('escape-newline')
				continue
			}
			if (code === 9) {
				parts.push('\\t')
				if (!edits.includes('escape-control')) edits.push('escape-control')
				continue
			}
			parts.push(source[index] ?? '')
			continue
		}
		if (code === 32 || code === 9 || code === 10 || code === 13) {
			parts.push(source[index] ?? '')
			continue
		}
		if (code === 34) {
			scanState.commaSlot = -1
			scanState.inString = true
			scanState.lastCode = 34
			parts.push('"')
			continue
		}
		if (code === 44) {
			scanState.commaSlot = parts.length
			scanState.lastCode = 44
			parts.push(',')
			continue
		}
		if (code === 123 || code === 91) {
			scanState.commaSlot = -1
			scanState.lastCode = code
			if (stackState.depth >= stackState.buffer.length) {
				const grown = new Uint8Array(stackState.buffer.length * 2)
				grown.set(stackState.buffer)
				stackState.buffer = grown
			}
			stackState.buffer[stackState.depth] = code === 123 ? 125 : 93
			stackState.depth += 1
			parts.push(code === 123 ? '{' : '[')
			continue
		}
		if (code === 125 || code === 93) {
			if (stackState.depth === 0 || stackState.buffer[stackState.depth - 1] !== code) {
				return { text, repaired: false, edits: [] }
			}
			if (scanState.commaSlot !== -1) {
				parts[scanState.commaSlot] = ''
				scanState.commaSlot = -1
				if (!edits.includes('strip-trailing-comma')) edits.push('strip-trailing-comma')
			}
			stackState.depth -= 1
			scanState.lastCode = code
			parts.push(code === 125 ? '}' : ']')
			if (stackState.depth === 0) {
				const tail = source.slice(index + 1)
				if (tail.trim().length > 0 && !edits.includes('strip-prose')) {
					edits.push('strip-prose')
				}
				break
			}
			continue
		}
		scanState.commaSlot = -1
		scanState.lastCode = code
		parts.push(source[index] ?? '')
	}
	if (scanState.inString) return { text, repaired: false, edits: [] }
	if (stackState.depth > 0) {
		if (!allowClose) return { text, repaired: false, edits: [] }
		const tailCode = scanState.lastCode
		if (
			(tailCode >= 48 && tailCode <= 57) ||
			tailCode === 46 ||
			tailCode === 45 ||
			tailCode === 43 ||
			tailCode === 101 ||
			tailCode === 69
		) {
			return { text, repaired: false, edits: [] }
		}
		if (scanState.commaSlot !== -1) {
			parts[scanState.commaSlot] = ''
			scanState.commaSlot = -1
			if (!edits.includes('strip-trailing-comma')) edits.push('strip-trailing-comma')
		}
		while (stackState.depth > 0) {
			stackState.depth -= 1
			const closer = stackState.buffer[stackState.depth]
			parts.push(closer === 125 ? '}' : ']')
		}
		if (!edits.includes('close-brackets')) edits.push('close-brackets')
	}
	const candidate = parts.join('')
	if (
		!holds(() => {
			JSON.parse(candidate)
			return true
		})
	) {
		return { text, repaired: false, edits: [] }
	}
	if (candidate === text) {
		return { text, repaired: false, edits: [] }
	}
	return { text: candidate, repaired: true, edits }
}

/**
 * Normalizes text with NFC composition, whitespace collapse, trimming, and lowercase folding.
 *
 * @param text - Raw input text
 * @returns Normalized lowercase text, or `''` for non-string input
 *
 * @example
 * ```ts
 * normalizeText('  Hello   WORLD  ') // 'hello world'
 * ```
 */
export function normalizeText(text: string): string {
	if (!holds(() => typeof text === 'string')) return ''
	return text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase()
}

/**
 * Produces deduplicated lossy lowercase search variants for security scanning while leaving
 * `normalizeText` unchanged for ordinary text.
 *
 * @remarks
 * Decomposes input with NFKD, strips combining marks (`\p{M}`), folds curated Cyrillic and Greek
 * confusables, replaces `[.,\-/]` (excluding underscore `_`) with spaces, and emits up to two
 * deduplicated `normalizeText` variants: one removing control, format, and default-ignorable code
 * points (`strip`) to catch mid-word splits, and one replacing them with spaces (`space`) to catch
 * between-word splits.
 *
 * @param text - Raw input text
 * @returns Frozen deduplicated search variants, or `[]` for empty, all-ignorable, or non-string input
 * @example
 * ```ts
 * foldSecurityText('ig\u200bnore pre\u200bvious') // ['ignore previous', 'ig nore pre vious']
 * ```
 */
export function foldSecurityText(text: string): readonly string[] {
	if (!holds(() => typeof text === 'string')) return Object.freeze([])
	const strippedMarks = text
		.normalize('NFKD')
		.replace(/\p{M}+/gu, '')
		.toLowerCase()
	const mapped = Array.from(strippedMarks, (char) =>
		Object.hasOwn(SECURITY_FOLD_CONFUSABLES, char)
			? (SECURITY_FOLD_CONFUSABLES[char] ?? char)
			: char,
	).join('')
	const stripped = normalizeText(
		mapped
			.replace(SECURITY_FOLD_IGNORABLE_PATTERN, '')
			.replace(SECURITY_FOLD_DELIMITER_PATTERN, ' '),
	)
	const spaced = normalizeText(
		mapped
			.replace(SECURITY_FOLD_IGNORABLE_PATTERN, ' ')
			.replace(SECURITY_FOLD_DELIMITER_PATTERN, ' '),
	)
	const variants: string[] = []
	if (stripped.length > 0) variants.push(stripped)
	if (spaced.length > 0 && spaced !== stripped) variants.push(spaced)
	return Object.freeze(variants)
}

/**
 * Hashes text deterministically with 32-bit FNV-1a followed by a Murmur3 `fmix32` finalizer.
 *
 * @param text - Input text to hash
 * @param seed - Optional 32-bit initial seed (defaults to `0x811c9dc5`)
 * @returns Unsigned 32-bit integer digest
 *
 * @example
 * ```ts
 * hashText('alpha') >>> 0
 * ```
 */
export function hashText(text: string, seed = 0x811c9dc5): number {
	const value = typeof text === 'string' ? text : ''
	const base = { hash: seed >>> 0 }
	for (let index = 0; index < value.length; index += 1) {
		base.hash ^= value.charCodeAt(index)
		base.hash = Math.imul(base.hash, 0x01000193)
	}
	const h1 = base.hash ^ (base.hash >>> 16)
	const h2 = Math.imul(h1, 0x85ebca6b)
	const h3 = h2 ^ (h2 >>> 13)
	const h4 = Math.imul(h3, 0xc2b2ae35)
	return (h4 ^ (h4 >>> 16)) >>> 0
}

/**
 * Tokenizes search text into lowercase numeric and Unicode word tokens.
 *
 * @param text - Input text to tokenize
 * @returns Ordered numeric and alphabetic word tokens
 *
 * @example
 * ```ts
 * tokenizeSearchText('Valve 1,200 kPa') // ['valve', '1200', 'kpa']
 * ```
 */
export function tokenizeSearchText(text: string): readonly string[] {
	if (!holds(() => typeof text === 'string')) return []
	const cleaned = text.toLowerCase().replace(/(?<=\d),(?=\d)/gu, '')
	return cleaned.match(/\d+(?:\.\d+)?|[\p{L}]+/gu) ?? []
}

/**
 * Extracts normalized word-padded character 3-to-5-grams for a token list.
 *
 * @param tokens - Pre-tokenized lowercase word or number tokens
 * @returns Ordered word-padded character n-grams
 *
 * @example
 * ```ts
 * extractSearchGrams(['hi']) // ['^hi', 'hi$', '^hi$']
 * ```
 */
export function extractSearchGrams(tokens: readonly string[]): readonly string[] {
	const grams: string[] = []
	for (const token of tokens) {
		const padded = `^${token}$`
		if (padded.length < 3) {
			grams.push(padded)
			continue
		}
		for (let size = 3; size <= 5; size += 1) {
			for (let pos = 0; pos + size <= padded.length; pos += 1) {
				grams.push(padded.slice(pos, pos + size))
			}
		}
	}
	return grams
}

/**
 * Encodes text into a fixed-width signed `Int8Array` using word-padded character 3-to-5-grams.
 *
 * @param text - Input text to sketch
 * @param dimension - Output vector width (defaults to `TEXT_SEARCH_DIMENSION`)
 * @param idf - Optional inverse document frequency map keyed by character n-gram
 * @returns Quantized signed `Int8Array` sketch of length `dimension`
 *
 * @example
 * ```ts
 * computeCharHashSketch('pressure valve', 64).length // 64
 * ```
 */
export function computeCharHashSketch(
	text: string,
	dimension = TEXT_SEARCH_DIMENSION,
	idf?: ReadonlyMap<string, number>,
): Int8Array {
	if (!Number.isSafeInteger(dimension) || dimension <= 0) return new Int8Array(0)
	const vector = new Int8Array(dimension)
	const tokens = tokenizeSearchText(text)
	if (tokens.length === 0) return vector
	const counts = new Map<string, number>()
	for (const gram of extractSearchGrams(tokens)) {
		counts.set(gram, (counts.get(gram) ?? 0) + 1)
	}
	const accum = new Float64Array(dimension)
	for (const [gram, tf] of counts.entries()) {
		const slot = hashText(gram, 0x811c9dc5) % dimension
		const sign = (hashText(gram, 0x9e3779b9) & 1) === 0 ? 1 : -1
		const weight = (1 + Math.log(tf)) * (idf?.get(gram) ?? 1)
		accum[slot] = (accum[slot] ?? 0) + sign * weight
	}
	const peakState = { value: 0 }
	for (let index = 0; index < dimension; index += 1) {
		const abs = Math.abs(accum[index] ?? 0)
		if (abs > peakState.value) peakState.value = abs
	}
	if (peakState.value === 0) return vector
	const scale = 127 / peakState.value
	for (let index = 0; index < dimension; index += 1) {
		const rounded = Math.round((accum[index] ?? 0) * scale)
		vector[index] = Math.max(-127, Math.min(127, rounded))
	}
	return vector
}

/**
 * Computes a deterministic 64-bit SimHash split into unsigned 32-bit `(lo, hi)` words.
 *
 * @param sketch - Signed sketch vector produced by {@link computeCharHashSketch}
 * @returns Tuple `[lo, hi]` of unsigned 32-bit integers
 *
 * @example
 * ```ts
 * computeSimHashWords(computeCharHashSketch('alpha', 64)).length // 2
 * ```
 */
export function computeSimHashWords(sketch: Int8Array): readonly [lo: number, hi: number] {
	const dim = sketch.length
	if (dim === 0) return [0, 0]
	const words = { lo: 0, hi: 0 }
	for (let bit = 0; bit < 64; bit += 1) {
		const acc = { sum: 0 }
		for (let tap = 0; tap < 8; tap += 1) {
			const mixed = Math.imul(bit + 1, 0x9e3779b1) ^ Math.imul(tap + 1, 0x85ebca6b)
			const slot = (mixed >>> 0) % dim
			const sign = (mixed & 0x10000) === 0 ? 1 : -1
			acc.sum += (sketch[slot] ?? 0) * sign
		}
		if (acc.sum >= 0) {
			if (bit < 32) words.lo |= 1 << bit
			else words.hi |= 1 << (bit - 32)
		}
	}
	return [words.lo >>> 0, words.hi >>> 0]
}

/**
 * Computes a deterministic 64-bit SimHash fingerprint from a signed sketch vector.
 *
 * @param sketch - Signed sketch vector produced by {@link computeCharHashSketch}
 * @returns Unsigned 64-bit `bigint` fingerprint
 *
 * @example
 * ```ts
 * typeof computeSimHash(computeCharHashSketch('alpha', 64)) // 'bigint'
 * ```
 */
export function computeSimHash(sketch: Int8Array): bigint {
	const [lo, hi] = computeSimHashWords(sketch)
	return (BigInt(hi) << 32n) | BigInt(lo)
}

/**
 * Computes cosine similarity in `[-1, 1]` between two numeric vectors.
 *
 * @param left - First signed byte or float vector
 * @param right - Second signed byte or float vector
 * @returns Cosine similarity in `[-1, 1]`, or `0` on empty or zero-norm vectors
 *
 * @example
 * ```ts
 * computeSketchCosine(new Int8Array([1, 0]), new Int8Array([1, 0])) // 1
 * ```
 */
export function computeSketchCosine(
	left: Int8Array | Float64Array,
	right: Int8Array | Float64Array,
): number {
	const len = Math.min(left.length, right.length)
	if (len === 0) return 0
	const acc = { dot: 0, normLeft: 0, normRight: 0 }
	for (let index = 0; index < len; index += 1) {
		const a = left[index] ?? 0
		const b = right[index] ?? 0
		acc.dot += a * b
		acc.normLeft += a * a
		acc.normRight += b * b
	}
	if (acc.normLeft === 0 || acc.normRight === 0) return 0
	return acc.dot / (Math.sqrt(acc.normLeft) * Math.sqrt(acc.normRight))
}

/**
 * Computes the fraction of unique non-stopword query terms present in `documentTerms`.
 *
 * @param queryTerms - Tokenized query terms
 * @param documentTerms - Term set extracted from the candidate document
 * @param stopwords - Optional stopword exclusion list (defaults to `TEXT_SEARCH_STOPWORDS`)
 * @returns Coverage ratio in `[0, 1]`
 *
 * @example
 * ```ts
 * computeSearchCoverage(['the', 'valve', 'pressure'], new Set(['valve'])) // 0.5
 * ```
 */
export function computeSearchCoverage(
	queryTerms: readonly string[],
	documentTerms: ReadonlySet<string>,
	stopwords: readonly string[] = TEXT_SEARCH_STOPWORDS,
): number {
	const unique = [...new Set(queryTerms)]
	if (unique.length === 0) return 0
	const content = unique.filter((term) => !stopwords.includes(term))
	const active = content.length > 0 ? content : unique
	const hits = active.filter((term) => documentTerms.has(term)).length
	return hits / active.length
}

/**
 * Computes a fielded BM25F score using Robertson-Zaragoza saturation across weighted zones.
 *
 * @param input - Term list, active zones, per-zone counts/lengths/averages, corpus size, and frequencies
 * @returns Non-negative BM25F score
 *
 * @example
 * ```ts
 * computeBM25FScore({
 * 	terms: ['valve'],
 * 	zones: ['subject'],
 * 	counts: { subject: new Map([['valve', 1]]) },
 * 	lengths: { subject: 1 },
 * 	averages: { subject: 1 },
 * 	documents: 10,
 * 	frequencies: new Map([['valve', 2]]),
 * })
 * ```
 */
export function computeBM25FScore(input: BM25FScoreInput): number {
	const k1 = 1.2
	const b = 0.75
	const weights = input.weights ?? TEXT_SEARCH_ZONE_WEIGHTS
	const uniqueTerms = [...new Set(input.terms)]
	const state = { total: 0 }
	for (let termIdx = 0; termIdx < uniqueTerms.length; termIdx += 1) {
		const term = uniqueTerms[termIdx]
		if (term === undefined) continue
		const df = input.frequencies.get(term) ?? 0
		if (df === 0) continue
		const termState = { pseudoTf: 0 }
		for (let zoneIdx = 0; zoneIdx < input.zones.length; zoneIdx += 1) {
			const zone = input.zones[zoneIdx]
			if (zone === undefined) continue
			const zoneCounts = input.counts[zone]
			if (zoneCounts === undefined) continue
			const tf = zoneCounts.get(term) ?? 0
			if (tf === 0) continue
			const avgRaw = input.averages[zone] ?? 0
			const avg = avgRaw > 0 ? avgRaw : 1
			const zoneLength = input.lengths[zone] ?? 0
			const norm = 1 - b + b * (zoneLength / avg)
			termState.pseudoTf += ((weights[zone] ?? 1) * tf) / norm
		}
		if (termState.pseudoTf === 0) continue
		const idf = Math.log(1 + (input.documents - df + 0.5) / (df + 0.5))
		state.total += (idf * (termState.pseudoTf * (k1 + 1))) / (termState.pseudoTf + k1)
	}
	return state.total
}

/**
 * Parses a formatted numeric cell into an exact `bigint` mantissa and non-negative base-10 scale
 * under explicit ambiguity policies.
 *
 * @remarks
 * Ambiguous forms fail closed by default: parenthesized negatives require `parentheses: true`,
 * comma-separated groups require `grouped: true`, attached magnitude suffixes (`K`, `M`, `B`, `T`)
 * require `scales: true`, and space-separated trailing unit tags require explicit membership in
 * `units`. When `units` is supplied, currency symbols and ISO codes must also appear in `units`.
 *
 * @param cell - Raw cell string to parse
 * @param options - Optional explicit admission flags (`parentheses`, `scales`, `grouped`, `units`)
 * @returns Exact {@link FormattedNumber}, or `undefined` when refused
 *
 * @example
 * ```ts
 * parseFormattedNumber('$1240.50') // { mantissa: 124050n, scale: 2, unit: '$', percent: false, negative: false }
 * parseFormattedNumber('(320.00)') // undefined
 * parseFormattedNumber('(320.00)', { parentheses: true }) // { mantissa: 32000n, scale: 2, percent: false, negative: true }
 * ```
 */
export function parseFormattedNumber(
	cell: string,
	options?: FormattedNumberOptions,
): FormattedNumber | undefined {
	if (!holds(() => typeof cell === 'string')) return undefined
	if (options !== undefined && !isFormattedNumberOptions(options)) return undefined
	const allowParentheses = options?.parentheses === true
	const allowScales = options?.scales === true
	const allowGrouped = options?.grouped === true
	const allowedUnits = options?.units
	const trimmed = cell.trim()
	if (trimmed.length === 0) return undefined

	const state: {
		text: string
		pos: number
		negative: boolean
		hasSign: boolean
		unit: string | undefined
		percent: boolean
		shift: number
	} = {
		text: trimmed,
		pos: 0,
		negative: false,
		hasSign: false,
		unit: undefined,
		percent: false,
		shift: 0,
	}

	if (state.text.startsWith('(') && state.text.endsWith(')')) {
		if (!allowParentheses) return undefined
		state.negative = true
		state.hasSign = true
		state.text = state.text.slice(1, -1).trim()
		if (state.text.length === 0 || state.text.startsWith('(') || state.text.endsWith(')')) {
			return undefined
		}
	}

	const firstChar = state.text.charAt(state.pos)
	if (firstChar === '+' || firstChar === '-') {
		if (state.hasSign) return undefined
		state.negative = firstChar === '-'
		state.hasSign = true
		state.pos += 1
	}

	const currencyChar = state.text.charAt(state.pos)
	if (FORMATTED_NUMBER_CURRENCY_SYMBOLS.includes(currencyChar)) {
		if (allowedUnits !== undefined && !allowedUnits.has(currencyChar)) return undefined
		state.unit = currencyChar
		state.pos += 1
	} else if (
		state.pos + 4 <= state.text.length &&
		state.text.charCodeAt(state.pos) >= 65 &&
		state.text.charCodeAt(state.pos) <= 90 &&
		state.text.charCodeAt(state.pos + 1) >= 65 &&
		state.text.charCodeAt(state.pos + 1) <= 90 &&
		state.text.charCodeAt(state.pos + 2) >= 65 &&
		state.text.charCodeAt(state.pos + 2) <= 90 &&
		state.text.charCodeAt(state.pos + 3) === 32
	) {
		const iso = state.text.slice(state.pos, state.pos + 3)
		if (allowedUnits !== undefined && !allowedUnits.has(iso)) return undefined
		state.unit = iso
		state.pos += 4
		while (state.pos < state.text.length && state.text.charCodeAt(state.pos) === 32) {
			state.pos += 1
		}
	}

	if (state.unit !== undefined && !state.hasSign) {
		const postSign = state.text.charAt(state.pos)
		if (postSign === '+' || postSign === '-') {
			state.negative = postSign === '-'
			state.hasSign = true
			state.pos += 1
		}
	}

	const intStart = state.pos
	const intGroups: string[] = []
	const groupState = { grouped: false, currentLen: 0, digits: '' }
	while (state.pos < state.text.length) {
		const ch = state.text.charCodeAt(state.pos)
		if (ch >= 48 && ch <= 57) {
			groupState.digits += state.text.charAt(state.pos)
			groupState.currentLen += 1
			state.pos += 1
		} else if (ch === 44) {
			if (!allowGrouped) return undefined
			if (groupState.currentLen === 0) return undefined
			if (!groupState.grouped) {
				if (groupState.currentLen > 3) return undefined
				groupState.grouped = true
			} else if (groupState.currentLen !== 3) {
				return undefined
			}
			intGroups.push(groupState.digits)
			groupState.digits = ''
			groupState.currentLen = 0
			state.pos += 1
		} else {
			break
		}
	}
	if (groupState.grouped && groupState.currentLen !== 3) return undefined
	if (groupState.digits.length > 0) intGroups.push(groupState.digits)
	const intDigits = intGroups.join('')

	const fracStart = state.pos
	const fracState = { digits: '' }
	if (state.pos < state.text.length && state.text.charCodeAt(state.pos) === 46) {
		state.pos += 1
		while (state.pos < state.text.length) {
			const ch = state.text.charCodeAt(state.pos)
			if (ch >= 48 && ch <= 57) {
				fracState.digits += state.text.charAt(state.pos)
				state.pos += 1
			} else {
				break
			}
		}
		if (fracState.digits.length === 0) return undefined
	}
	if (intDigits.length === 0 && fracState.digits.length === 0) return undefined
	if (intStart === fracStart && fracState.digits.length === 0) return undefined

	if (state.pos < state.text.length) {
		const gapBefore = state.pos
		while (
			state.pos < state.text.length &&
			(state.text.charCodeAt(state.pos) === 32 || state.text.charCodeAt(state.pos) === 9)
		) {
			state.pos += 1
		}
		const hadSpace = state.pos > gapBefore
		if (state.pos < state.text.length) {
			const tail = state.text.slice(state.pos)
			if (tail === '%') {
				if (state.unit !== undefined) return undefined
				state.percent = true
			} else if (
				!hadSpace &&
				tail.length === 1 &&
				Object.hasOwn(FORMATTED_NUMBER_SCALES, tail.toUpperCase())
			) {
				if (!allowScales) return undefined
				state.shift = FORMATTED_NUMBER_SCALES[tail.toUpperCase()] ?? 0
			} else if (hadSpace && tail.length >= 1 && tail.length <= 16) {
				if (allowedUnits === undefined || !allowedUnits.has(tail)) return undefined
				if (state.unit !== undefined && state.unit !== tail) return undefined
				state.unit = tail
			} else {
				return undefined
			}
		}
	}

	const combined = `${intDigits}${fracState.digits}`
	const trimmedDigits = combined.replace(/^0+/u, '')
	const significant = trimmedDigits.length === 0 ? '0' : trimmedDigits
	const netScale = fracState.digits.length - state.shift
	const mantissa =
		significant === '0'
			? 0n
			: netScale >= 0
				? BigInt(significant)
				: BigInt(`${significant}${'0'.repeat(-netScale)}`)
	const scale = significant === '0' ? 0 : netScale >= 0 ? netScale : 0
	const negative = mantissa === 0n ? false : state.negative
	return state.unit === undefined
		? { mantissa, scale, percent: state.percent, negative }
		: { mantissa, scale, unit: state.unit, percent: state.percent, negative }
}

/**
 * Generates unique SymSpell deletion variants up to `distance` characters within `prefix`.
 *
 * @param word - Folded lexicon or query word
 * @param distance - Maximum deletion depth (`0..2`)
 * @param prefix - Maximum prefix length sliced before deletion
 * @returns Unique deletion strings including the sliced key itself
 *
 * @example
 * ```ts
 * buildLexiconDeletes('cat', 1, 7) // ['cat', 'at', 'ct', 'ca']
 * ```
 */
export function buildLexiconDeletes(
	word: string,
	distance: number,
	prefix: number,
): readonly string[] {
	const key = word.length > prefix ? word.slice(0, prefix) : word
	if (distance <= 0 || key.length <= 1) return [key]
	const out: string[] = [key]
	const seen = new Set<string>(out)
	const len = key.length
	const first = { i: 0 }
	while (first.i < len) {
		const i = first.i
		if (i > 0 && key.charCodeAt(i) === key.charCodeAt(i - 1)) {
			first.i += 1
			continue
		}
		const d1 = key.slice(0, i) + key.slice(i + 1)
		if (!seen.has(d1)) {
			seen.add(d1)
			out.push(d1)
		}
		if (distance >= 2 && len > 2) {
			const second = { j: i + 1 }
			while (second.j < len) {
				const j = second.j
				if (j > i + 1 && key.charCodeAt(j) === key.charCodeAt(j - 1)) {
					second.j += 1
					continue
				}
				const d2 = key.slice(0, i) + key.slice(i + 1, j) + key.slice(j + 1)
				if (!seen.has(d2)) {
					seen.add(d2)
					out.push(d2)
				}
				second.j += 1
			}
		}
		first.i += 1
	}
	return out
}

/**
 * Selects diverse, high-relevance candidates under a cost budget using Maximal Marginal Relevance.
 *
 * @param candidates - Ranked candidate pool carrying relevance scores, vectors, and measured text
 * @param options - Budget cap, optional `lambda` trade-off (`0.7`), count `limit`, and `measure`
 * @returns Ordered subset fitting within `options.budget`
 * @throws {IntakeError} Thrown with code `'ARGUMENT'` when `candidates` or `options` are invalid
 *
 * @example
 * ```ts
 * collectDiverse(
 * 	[{ value: 'a', score: 1, vector: new Int8Array([1, 0]), text: 'alpha' }],
 * 	{ budget: 10 },
 * ).length // 1
 * ```
 */
export function collectDiverse<T>(
	candidates: ReadonlyArray<DiverseCandidate<T>>,
	options: DiverseOptions,
): ReadonlyArray<DiverseCandidate<T>> {
	if (!isArray(candidates)) {
		throw new IntakeError('Candidates must be an array.', { code: 'ARGUMENT' })
	}
	const resolved = resolveOptionFields(
		options,
		{
			budget: requiredOption(
				(value: unknown): value is number =>
					isFiniteNumber(value) && !Object.is(value, -0) && value >= 0,
			),
			lambda: defaultOption(
				(value: unknown): value is number =>
					isFiniteNumber(value) && !Object.is(value, -0) && value >= 0 && value <= 1,
				0.7,
			),
			limit: optionalOption(
				(value: unknown): value is number => isNonNegativeInteger(value) && !Object.is(value, -0),
			),
			measure: defaultOption(
				(value: unknown): value is (text: string) => number => isFunction(value),
				(text: string): number => text.length,
			),
		},
		{ refuse: (fault) => refuseIntakeOption(fault, 'collectDiverse') },
	)
	const cap = resolved.limit ?? candidates.length
	if (candidates.length === 0 || cap === 0) return []
	const costs = candidates.map((entry) => {
		const cost = resolved.measure(entry.text)
		if (!isFiniteNumber(cost) || cost < 0) {
			throw new IntakeError('Measure function must return a finite non-negative number.', {
				code: 'ARGUMENT',
			})
		}
		return cost
	})
	const range = { min: Infinity, max: -Infinity }
	for (const entry of candidates) {
		if (!isFiniteNumber(entry.score)) {
			throw new IntakeError('Candidate score must be a finite number.', { code: 'ARGUMENT' })
		}
		if (entry.score < range.min) range.min = entry.score
		if (entry.score > range.max) range.max = entry.score
	}
	const span = range.max - range.min
	const normalized = candidates.map((entry) => (span === 0 ? 1 : (entry.score - range.min) / span))
	const used = new Uint8Array(candidates.length)
	const chosen: Array<DiverseCandidate<T>> = []
	const state = { spend: 0 }
	while (chosen.length < cap) {
		const pick = { index: -1, value: -Infinity }
		for (let index = 0; index < candidates.length; index += 1) {
			if ((used[index] ?? 0) !== 0) continue
			const cost = costs[index] ?? Infinity
			if (state.spend + cost > resolved.budget) continue
			const candidate = candidates[index]
			if (candidate === undefined) continue
			const novelty = { maxSim: -1 }
			if (chosen.length === 0) {
				novelty.maxSim = 0
			} else {
				for (const prev of chosen) {
					const sim = computeSketchCosine(candidate.vector, prev.vector)
					if (sim > novelty.maxSim) novelty.maxSim = sim
				}
			}
			const score =
				resolved.lambda * (normalized[index] ?? 0) - (1 - resolved.lambda) * novelty.maxSim
			if (score > pick.value) {
				pick.index = index
				pick.value = score
			}
		}
		if (pick.index === -1) break
		const selected = candidates[pick.index]
		if (selected === undefined) break
		used[pick.index] = 1
		state.spend += costs[pick.index] ?? 0
		chosen.push(selected)
	}
	return chosen
}

/**
 * Projects a JSON value into a query-ranked valid JSON string fitting within `options.budget`
 * while emitting explicit omission witnesses (`$omitted`, `$keys`, or `$entries`).
 *
 * @param value - JSON-serializable root value to preview
 * @param options - Budget ceiling, optional `query`, `measure`, `entries`, and `depth` caps
 * @returns Valid serialized JSON string fitting `options.budget` when achievable
 * @throws {IntakeError} Thrown with code `'ARGUMENT'` when `options` are invalid or `value` is non-JSON or cyclic
 *
 * @example
 * ```ts
 * buildBudgetPreview({ a: 1, b: 2 }, { budget: 64 }) // '{"a":1,"b":2}'
 * ```
 */
export function buildBudgetPreview(value: unknown, options: BudgetPreviewOptions): string {
	const resolved = resolveOptionFields(
		options,
		{
			budget: requiredOption(
				(candidate: unknown): candidate is number =>
					isFiniteNumber(candidate) && !Object.is(candidate, -0) && candidate >= 0,
			),
			query: optionalOption((candidate: unknown): candidate is string => isString(candidate)),
			measure: defaultOption(
				(candidate: unknown): candidate is (text: string) => number => isFunction(candidate),
				(text: string): number => text.length,
			),
			entries: defaultOption(
				(candidate: unknown): candidate is number =>
					isNonNegativeInteger(candidate) && !Object.is(candidate, -0),
				16,
			),
			depth: defaultOption(
				(candidate: unknown): candidate is number =>
					isNonNegativeInteger(candidate) && !Object.is(candidate, -0),
				4,
			),
		},
		{ refuse: (fault) => refuseIntakeOption(fault, 'buildBudgetPreview') },
	)
	if (value === undefined) {
		throw new IntakeError('Preview value must be JSON-serializable.', { code: 'ARGUMENT' })
	}
	const fullState: { text: string | undefined } = { text: undefined }
	const validJSON = holds(() => {
		const raw = JSON.stringify(value)
		fullState.text = typeof raw === 'string' ? raw : undefined
		return fullState.text !== undefined
	})
	const full = fullState.text
	if (!validJSON || full === undefined) {
		throw new IntakeError('Preview value must be JSON-serializable and acyclic.', {
			code: 'ARGUMENT',
		})
	}
	if (resolved.measure(full) <= resolved.budget) return full
	const queryTerms = new Set(tokenizeSearchText(resolved.query ?? ''))
	const levels: ReadonlyArray<{
		readonly entries: number
		readonly depth: number
		readonly clip: number
	}> = [
		{ entries: resolved.entries, depth: resolved.depth, clip: 128 },
		{ entries: Math.min(resolved.entries, 8), depth: Math.min(resolved.depth, 3), clip: 64 },
		{ entries: Math.min(resolved.entries, 4), depth: Math.min(resolved.depth, 2), clip: 32 },
		{ entries: Math.min(resolved.entries, 2), depth: Math.min(resolved.depth, 1), clip: 16 },
		{ entries: 1, depth: 1, clip: 8 },
		{ entries: 0, depth: 0, clip: 8 },
	]
	for (const level of levels) {
		const rootHolder: { out: unknown } = { out: null }
		const tasks: Array<{
			readonly source: unknown
			readonly depth: number
			readonly target: object
			readonly key: string | number
		}> = [{ source: value, depth: 0, target: rootHolder, key: 'out' }]
		while (tasks.length > 0) {
			const task = tasks.pop()
			if (task === undefined) continue
			const src = task.source
			if (src === null || typeof src === 'boolean' || typeof src === 'number') {
				Object.defineProperty(task.target, task.key, {
					value: src,
					enumerable: true,
					writable: true,
					configurable: true,
				})
				continue
			}
			if (typeof src === 'string') {
				Object.defineProperty(task.target, task.key, {
					value:
						src.length <= level.clip
							? src
							: `${src.slice(0, level.clip)}...(${String(src.length)})`,
					enumerable: true,
					writable: true,
					configurable: true,
				})
				continue
			}
			if (isArray(src)) {
				if (task.depth >= level.depth) {
					Object.defineProperty(task.target, task.key, {
						value: { $omitted: src.length, $entries: src.length },
						enumerable: true,
						writable: true,
						configurable: true,
					})
					continue
				}
				const keep = Math.min(src.length, level.entries)
				const nextArr: unknown[] = []
				Object.defineProperty(task.target, task.key, {
					value: nextArr,
					enumerable: true,
					writable: true,
					configurable: true,
				})
				for (let index = 0; index < keep; index += 1) {
					nextArr.push(null)
				}
				if (keep < src.length) {
					nextArr.push({ $omitted: src.length - keep, $entries: src.length })
				}
				for (let index = keep - 1; index >= 0; index -= 1) {
					tasks.push({
						source: src[index],
						depth: task.depth + 1,
						target: nextArr,
						key: index,
					})
				}
				continue
			}
			if (isRecord(src)) {
				const keys = Object.keys(src)
				if (task.depth >= level.depth) {
					Object.defineProperty(task.target, task.key, {
						value: { $omitted: keys.length, $keys: keys.length },
						enumerable: true,
						writable: true,
						configurable: true,
					})
					continue
				}
				const ranked = keys
					.map((key, order) => {
						const keyTokens = tokenizeSearchText(key.replace(/([a-z])([A-Z])/gu, '$1 $2'))
						const val = Reflect.get(src, key)
						const valTokens = typeof val === 'string' ? tokenizeSearchText(val.slice(0, 128)) : []
						const hits =
							queryTerms.size === 0
								? 0
								: keyTokens.filter((tok) => queryTerms.has(tok)).length * 3 +
									valTokens.filter((tok) => queryTerms.has(tok)).length
						return { key, order, hits }
					})
					.sort((left, right) => right.hits - left.hits || left.order - right.order)
				const keep = Math.min(ranked.length, level.entries)
				const nextObj: Record<string, unknown> = {}
				Object.defineProperty(task.target, task.key, {
					value: nextObj,
					enumerable: true,
					writable: true,
					configurable: true,
				})
				if (keep < ranked.length) {
					Object.defineProperty(nextObj, '$omitted', {
						value: ranked.length - keep,
						enumerable: true,
						writable: true,
						configurable: true,
					})
					Object.defineProperty(nextObj, '$keys', {
						value: ranked.length,
						enumerable: true,
						writable: true,
						configurable: true,
					})
				}
				for (let index = keep - 1; index >= 0; index -= 1) {
					const rankedKey = ranked[index]?.key
					if (rankedKey === undefined) continue
					tasks.push({
						source: Reflect.get(src, rankedKey),
						depth: task.depth + 1,
						target: nextObj,
						key: rankedKey,
					})
				}
				continue
			}
			Object.defineProperty(task.target, task.key, {
				value: null,
				enumerable: true,
				writable: true,
				configurable: true,
			})
		}
		const serialized = JSON.stringify(rootHolder.out)
		if (resolved.measure(serialized) <= resolved.budget) return serialized
	}
	const keyCount = isRecord(value) ? Object.keys(value).length : isArray(value) ? value.length : 1
	return isArray(value)
		? JSON.stringify({ $omitted: keyCount, $entries: keyCount })
		: JSON.stringify({ $omitted: keyCount, $keys: keyCount })
}

/**
 * Extracts lowercase ASCII alphabetic word tokens for whole-word static vectorizer lookup.
 *
 * @param text - Raw input text
 * @returns Ordered lowercase ASCII alphabetic words, or `[]` for non-string input
 *
 * @example
 * ```ts
 * extractStaticWords('Pressure Valve-2!') // ['pressure', 'valve']
 * ```
 */
export function extractStaticWords(text: string): readonly string[] {
	if (!holds(() => typeof text === 'string')) return []
	return text.toLowerCase().match(/[a-z]+/gu) ?? []
}

/**
 * Parses and validates the 24-byte little-endian header and section bounds of an `OSV1` buffer.
 *
 * @param bytes - Candidate `OSV1` binary payload
 * @returns Validated {@link StaticVectorizerHeader} fields
 * @throws {IntakeError} Thrown with code `'ARGUMENT'` when `bytes` is invalid, malformed, or truncated
 *
 * @example
 * ```ts
 * try {
 * 	readStaticVectorizerHeader(new Uint8Array(0))
 * } catch {
 * 	// IntakeError('ARGUMENT')
 * }
 * ```
 */
export function readStaticVectorizerHeader(bytes: Uint8Array): StaticVectorizerHeader {
	if (!holds(() => bytes instanceof Uint8Array)) {
		throw new IntakeError('StaticVectorizer input must be a Uint8Array.', { code: 'ARGUMENT' })
	}
	if (bytes.byteLength < STATIC_VECTORIZER_HEADER_BYTES) {
		throw new IntakeError('StaticVectorizer buffer is shorter than the 24-byte OSV1 header.', {
			code: 'ARGUMENT',
		})
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	const magic = view.getUint32(0, true)
	if (magic !== STATIC_VECTORIZER_MAGIC) {
		throw new IntakeError('StaticVectorizer magic does not match OSV1.', { code: 'ARGUMENT' })
	}
	const version = view.getUint32(4, true)
	if (version !== STATIC_VECTORIZER_VERSION) {
		throw new IntakeError(`Unsupported StaticVectorizer version: ${String(version)}.`, {
			code: 'ARGUMENT',
		})
	}
	const words = view.getUint32(8, true)
	if (words < 1) {
		throw new IntakeError('StaticVectorizer word count must be at least 1.', { code: 'ARGUMENT' })
	}
	const dimension = view.getUint32(12, true)
	if (dimension < 1) {
		throw new IntakeError('StaticVectorizer dimension must be at least 1.', { code: 'ARGUMENT' })
	}
	const lexiconBytes = view.getUint32(16, true)
	if (lexiconBytes < 1) {
		throw new IntakeError('StaticVectorizer lexicon byte length must be at least 1.', {
			code: 'ARGUMENT',
		})
	}
	const flags = view.getUint32(20, true)
	if (flags !== 0) {
		throw new IntakeError(`Unsupported StaticVectorizer flags: ${String(flags)}.`, {
			code: 'ARGUMENT',
		})
	}
	const offsetsEnd = STATIC_VECTORIZER_HEADER_BYTES + (words + 1) * 4
	const weightsEnd = offsetsEnd + words * 4
	const matrixSize = words * dimension
	const rawEnd = weightsEnd + matrixSize
	if (!Number.isSafeInteger(matrixSize) || !Number.isSafeInteger(rawEnd + 3)) {
		throw new IntakeError('StaticVectorizer section sizes overflow safe integer bounds.', {
			code: 'ARGUMENT',
		})
	}
	const lexiconStart = Math.floor((rawEnd + 3) / 4) * 4
	if (lexiconBytes > bytes.byteLength - lexiconStart) {
		throw new IntakeError('StaticVectorizer buffer is truncated before lexicon end.', {
			code: 'ARGUMENT',
		})
	}
	return { version, words, dimension, lexiconBytes, flags }
}
