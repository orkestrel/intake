import type { StaticVectorizerInterface } from './types.js'
import { STATIC_VECTORIZER_HEADER_BYTES, TEXT_SEARCH_STOPWORDS } from './constants.js'
import { IntakeError } from './errors.js'
import { extractStaticWords, readStaticVectorizerHeader } from './helpers.js'

/**
 * Encodes text into unit-scaled signed `Int8Array` embeddings from a frozen `OSV1` whole-word
 * lookup table with SIF weighting and zero runtime tokenization dependencies.
 *
 * @example
 * ```ts
 * import { createStaticVectorizer } from '@orkestrel/intake'
 *
 * // Given an OSV1 binary buffer:
 * // const vectorizer = createStaticVectorizer(osvBytes)
 * // vectorizer.coverage('valve pressure')
 * // vectorizer.encode('valve pressure')
 * ```
 */
export class StaticVectorizer implements StaticVectorizerInterface {
	readonly #words: number
	readonly #dimension: number
	readonly #weights: Float32Array
	readonly #matrix: Int8Array
	readonly #lookup = new Map<string, number>()

	/**
	 * Parses, validates, and copies an `OSV1` little-endian binary buffer into owned typed arrays.
	 *
	 * @param bytes - Binary `OSV1` static vectorizer payload
	 * @throws {IntakeError} Thrown with code `'ARGUMENT'` when header, offsets, weights, matrix, or UTF-8 lexicon are invalid
	 */
	constructor(bytes: Uint8Array) {
		const header = readStaticVectorizerHeader(bytes)
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
		const offsetsStart = STATIC_VECTORIZER_HEADER_BYTES
		const weightsStart = offsetsStart + (header.words + 1) * 4
		const matrixStart = weightsStart + header.words * 4
		const matrixLength = header.words * header.dimension
		const lexiconStart = Math.floor((matrixStart + matrixLength + 3) / 4) * 4

		const offsets = new Uint32Array(header.words + 1)
		const offsetState = { previous: 0 }
		for (let index = 0; index <= header.words; index += 1) {
			const value = view.getUint32(offsetsStart + index * 4, true)
			if (index === 0 && value !== 0) {
				throw new IntakeError('StaticVectorizer first lexicon offset must be 0.', {
					code: 'ARGUMENT',
				})
			}
			if (index > 0 && value <= offsetState.previous) {
				throw new IntakeError('StaticVectorizer lexicon offsets must be strictly increasing.', {
					code: 'ARGUMENT',
				})
			}
			if (value > header.lexiconBytes) {
				throw new IntakeError('StaticVectorizer lexicon offset exceeds lexiconBytes.', {
					code: 'ARGUMENT',
				})
			}
			offsets[index] = value
			offsetState.previous = value
		}
		if (offsets[header.words] !== header.lexiconBytes) {
			throw new IntakeError('StaticVectorizer final lexicon offset must equal lexiconBytes.', {
				code: 'ARGUMENT',
			})
		}

		const weights = new Float32Array(header.words)
		for (let index = 0; index < header.words; index += 1) {
			const weight = view.getFloat32(weightsStart + index * 4, true)
			if (!Number.isFinite(weight) || weight < 0) {
				throw new IntakeError('StaticVectorizer weights must be finite and non-negative.', {
					code: 'ARGUMENT',
				})
			}
			weights[index] = weight
		}

		const matrix = new Int8Array(matrixLength)
		for (let index = 0; index < matrixLength; index += 1) {
			const entry = view.getInt8(matrixStart + index)
			if (entry < -127 || entry > 127) {
				throw new IntakeError('StaticVectorizer matrix entries must lie within -127..127.', {
					code: 'ARGUMENT',
				})
			}
			matrix[index] = entry
		}

		const decoder = new TextDecoder('utf-8', { fatal: true })
		for (let index = 0; index < header.words; index += 1) {
			const start = offsets[index] ?? 0
			const end = offsets[index + 1] ?? 0
			const slice = bytes.subarray(lexiconStart + start, lexiconStart + end)
			const decoded = { text: '' }
			try {
				decoded.text = decoder.decode(slice)
			} catch (cause) {
				throw new IntakeError('StaticVectorizer lexicon contains invalid UTF-8.', {
					code: 'ARGUMENT',
					cause,
				})
			}
			if (decoded.text.length === 0 || this.#lookup.has(decoded.text)) {
				throw new IntakeError('StaticVectorizer lexicon contains empty or duplicate words.', {
					code: 'ARGUMENT',
				})
			}
			this.#lookup.set(decoded.text, index)
		}

		this.#words = header.words
		this.#dimension = header.dimension
		this.#weights = weights
		this.#matrix = matrix
	}

	/** Counts distinct whole-word entries loaded from the `OSV1` lexicon. */
	get words(): number {
		return this.#words
	}

	/** Reports the embedding vector width of this vectorizer. */
	get dimension(): number {
		return this.#dimension
	}

	/**
	 * Reports the fraction of alphabetic content words present in the lexicon, clamped to `[0, 1]`.
	 *
	 * @param text - Input text to score for vocabulary coverage
	 * @returns Coverage fraction in `[0, 1]`, or `0` when no alphabetic words are found
	 */
	coverage(text: string): number {
		const words = extractStaticWords(text)
		if (words.length === 0) return 0
		const content = words.filter((word) => !TEXT_SEARCH_STOPWORDS.includes(word))
		const active = content.length > 0 ? content : words
		let hits = 0
		for (let index = 0; index < active.length; index += 1) {
			const word = active[index]
			if (word !== undefined && this.#lookup.has(word)) hits += 1
		}
		return Math.max(0, Math.min(1, hits / active.length))
	}

	/**
	 * Encodes `text` as a SIF-weighted, L2-normalized signed `Int8Array` embedding.
	 *
	 * @param text - Input text to encode
	 * @returns Signed `Int8Array` of length `dimension` clamped to `-127..127`, or zeros when no words match
	 */
	encode(text: string): Int8Array {
		const dimension = this.#dimension
		const output = new Int8Array(dimension)
		const words = extractStaticWords(text)
		if (words.length === 0) return output
		const sum = new Float64Array(dimension)
		const weights = this.#weights
		const matrix = this.#matrix
		const hitState = { count: 0 }
		for (let index = 0; index < words.length; index += 1) {
			const word = words[index]
			if (word === undefined) continue
			const id = this.#lookup.get(word)
			if (id === undefined) continue
			const weight = weights[id] ?? 0
			if (weight === 0) continue
			const rowOffset = id * dimension
			for (let slot = 0; slot < dimension; slot += 1) {
				sum[slot] = (sum[slot] ?? 0) + weight * (matrix[rowOffset + slot] ?? 0)
			}
			hitState.count += 1
		}
		if (hitState.count === 0) return output
		let squared = 0
		for (let slot = 0; slot < dimension; slot += 1) {
			const component = sum[slot] ?? 0
			squared += component * component
		}
		const norm = Math.sqrt(squared)
		if (norm === 0 || !Number.isFinite(norm)) return output
		const scale = 127 / norm
		for (let slot = 0; slot < dimension; slot += 1) {
			const rounded = Math.round((sum[slot] ?? 0) * scale)
			output[slot] = Math.max(-127, Math.min(127, rounded))
		}
		return output
	}
}
