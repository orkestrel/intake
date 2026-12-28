import { createHostileValues } from '@orkestrel/test'
import {
	computeSketchCosine,
	createStaticVectorizer,
	extractStaticWords,
	isIntakeError,
	isStaticVectorizer,
	readStaticVectorizerHeader,
	STATIC_VECTORIZER_HEADER_BYTES,
	STATIC_VECTORIZER_MAGIC,
	STATIC_VECTORIZER_VERSION,
	StaticVectorizer,
} from '@src/core'
import { describe, expect, it } from 'vitest'

describe('StaticVectorizer', () => {
	it('loads an unaligned OSV1 buffer, encodes deterministically, scores coverage, and resists caller mutation', () => {
		const words = ['valve', 'pressure', 'the']
		const encoder = new TextEncoder()
		const encodedWords = words.map((word) => encoder.encode(word))
		const lexiconBytes = encodedWords.reduce((sum, part) => sum + part.byteLength, 0)
		const dimension = 2
		const offsetsStart = STATIC_VECTORIZER_HEADER_BYTES
		const weightsStart = offsetsStart + (words.length + 1) * 4
		const matrixStart = weightsStart + words.length * 4
		const lexiconStart = Math.floor((matrixStart + words.length * dimension + 3) / 4) * 4
		const totalBytes = lexiconStart + lexiconBytes

		const backing = new Uint8Array(totalBytes + 3)
		const slice = backing.subarray(1, 1 + totalBytes)
		const view = new DataView(slice.buffer, slice.byteOffset, slice.byteLength)
		view.setUint32(0, STATIC_VECTORIZER_MAGIC, true)
		view.setUint32(4, STATIC_VECTORIZER_VERSION, true)
		view.setUint32(8, words.length, true)
		view.setUint32(12, dimension, true)
		view.setUint32(16, lexiconBytes, true)
		view.setUint32(20, 0, true)

		const cursor = { offset: 0 }
		view.setUint32(offsetsStart, 0, true)
		encodedWords.forEach((part, index) => {
			cursor.offset += part.byteLength
			view.setUint32(offsetsStart + (index + 1) * 4, cursor.offset, true)
			slice.set(part, lexiconStart + cursor.offset - part.byteLength)
		})
		view.setFloat32(weightsStart, 1, true)
		view.setFloat32(weightsStart + 4, 2, true)
		view.setFloat32(weightsStart + 8, 0.5, true)
		view.setInt8(matrixStart, 127)
		view.setInt8(matrixStart + 1, 0)
		view.setInt8(matrixStart + 2, 0)
		view.setInt8(matrixStart + 3, 127)
		view.setInt8(matrixStart + 4, 90)
		view.setInt8(matrixStart + 5, 90)

		const header = readStaticVectorizerHeader(slice)
		expect(header).toStrictEqual({
			version: 1,
			words: 3,
			dimension: 2,
			lexiconBytes,
			flags: 0,
		})

		const vectorizer = createStaticVectorizer(slice)
		const mirror = new StaticVectorizer(slice)
		expect(isStaticVectorizer(vectorizer)).toBe(true)
		expect(vectorizer.words).toBe(3)
		expect(vectorizer.dimension).toBe(2)
		expect(extractStaticWords('Valve-2 PRESSURE!')).toStrictEqual(['valve', 'pressure'])

		const valveVec = vectorizer.encode('valve')
		const pressureVec = vectorizer.encode('pressure')
		const blendVec = vectorizer.encode('valve pressure')
		expect(valveVec).toStrictEqual(new Int8Array([127, 0]))
		expect(pressureVec).toStrictEqual(new Int8Array([0, 127]))
		expect(computeSketchCosine(valveVec, valveVec)).toBeCloseTo(1, 5)
		expect(computeSketchCosine(valveVec, pressureVec)).toBeCloseTo(0, 5)
		expect(blendVec[1] ?? 0).toBeGreaterThan(blendVec[0] ?? 0)
		expect(vectorizer.encode('valve pressure')).toStrictEqual(mirror.encode('valve pressure'))
		expect(vectorizer.encode('unknown')).toStrictEqual(new Int8Array([0, 0]))

		expect(vectorizer.coverage('the valve pressure')).toBe(1)
		expect(vectorizer.coverage('the valve unknown')).toBe(0.5)
		expect(vectorizer.coverage('unknown words')).toBe(0)
		expect(vectorizer.coverage('the')).toBe(1)
		expect(vectorizer.coverage('12345')).toBe(0)
		expect(vectorizer.coverage('')).toBe(0)

		// Mutate caller backing buffer after load; owned typed arrays must remain unchanged.
		slice.fill(0)
		expect(vectorizer.encode('valve')).toStrictEqual(valveVec)
		expect(vectorizer.coverage('valve')).toBe(1)
	})

	it('rejects corrupt headers, misaligned bounds, bad weights, -128 entries, invalid UTF-8, and duplicate words', () => {
		const enc = new TextEncoder()
		const lex = enc.encode('aabb')
		const baseLen = Math.floor((24 + 3 * 4 + 2 * 4 + 2 * 2 + 3) / 4) * 4 + lex.byteLength
		const template = new Uint8Array(baseLen)
		const templateView = new DataView(template.buffer)
		templateView.setUint32(0, STATIC_VECTORIZER_MAGIC, true)
		templateView.setUint32(4, 1, true)
		templateView.setUint32(8, 2, true)
		templateView.setUint32(12, 2, true)
		templateView.setUint32(16, lex.byteLength, true)
		templateView.setUint32(20, 0, true)
		templateView.setUint32(24, 0, true)
		templateView.setUint32(28, 2, true)
		templateView.setUint32(32, 4, true)
		templateView.setFloat32(36, 1, true)
		templateView.setFloat32(40, 1, true)
		templateView.setInt8(44, 127)
		templateView.setInt8(45, 0)
		templateView.setInt8(46, 0)
		templateView.setInt8(47, -127)
		template.set(lex, 48)

		expect(createStaticVectorizer(template.slice()).words).toBe(2)

		const uint32Faults: ReadonlyArray<readonly [number, number]> = [
			[0, 0xdeadbeef],
			[4, 2],
			[8, 0],
			[12, 0],
			[16, 0],
			[20, 1],
			[24, 1],
			[28, 0],
			[32, 3],
		]
		const weightFaults: readonly number[] = [Number.NaN, Number.POSITIVE_INFINITY, -1]
		const neg128 = template.slice()
		new DataView(neg128.buffer).setInt8(44, -128)
		const badUtf8 = template.slice()
		badUtf8[48] = 0xff
		badUtf8[49] = 0xff
		const duplicateWords = template.slice()
		duplicateWords.set(enc.encode('aaaa'), 48)
		const overflowHeader = template.slice()
		new DataView(overflowHeader.buffer).setUint32(8, 0x40000000, true)
		new DataView(overflowHeader.buffer).setUint32(12, 0x40000000, true)

		const badCases: readonly Uint8Array[] = [
			new Uint8Array(8),
			template.slice().subarray(0, baseLen - 1),
			...uint32Faults.map(([offset, value]) => {
				const copy = template.slice()
				new DataView(copy.buffer).setUint32(offset, value, true)
				return copy
			}),
			...weightFaults.map((weight) => {
				const copy = template.slice()
				new DataView(copy.buffer).setFloat32(36, weight, true)
				return copy
			}),
			neg128,
			badUtf8,
			duplicateWords,
			overflowHeader,
		]

		for (const bad of badCases) {
			const outcome: { error: unknown } = { error: undefined }
			try {
				createStaticVectorizer(bad)
			} catch (error) {
				outcome.error = error
			}
			expect(isIntakeError(outcome.error)).toBe(true)
		}

		for (const hostile of createHostileValues()) {
			expect(isStaticVectorizer(hostile)).toBe(false)
			expect(() => {
				Reflect.apply(readStaticVectorizerHeader, undefined, [hostile])
			}).toThrow(/StaticVectorizer/iu)
		}
	})
})
