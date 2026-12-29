import { createHostileValues } from '@orkestrel/test'
import {
	buildLexiconDeletes,
	createFuzzyLexicon,
	extractDigitSignature,
	FuzzyLexicon,
	isIntakeError,
	matchesDigitSequence,
} from '@src/core'
import { describe, expect, it } from 'vitest'

describe('FuzzyLexicon', () => {
	it('matches typos and transpositions while vetoing digit mismatches', () => {
		const lexicon = createFuzzyLexicon(['pressure', 'temperature', 'valve-1', 'valve-2', 'pump-10'])
		expect(lexicon.count).toBe(5)
		expect(lexicon.match('presure')[0]?.entry).toBe('pressure')
		expect(lexicon.match('presure')[0]?.distance).toBe(1)
		expect(lexicon.match('tempuratre')[0]?.entry).toBe('temperature')
		expect(lexicon.match('valve-1').map((hit) => hit.entry)).toStrictEqual(['valve-1'])
		expect(lexicon.match('valv-1').map((hit) => hit.entry)).toStrictEqual(['valve-1'])
		expect(lexicon.match('valve-3')).toStrictEqual([])
		expect(lexicon.match('')).toStrictEqual([])
		expect(new FuzzyLexicon([]).match('pressure')).toStrictEqual([])
	})

	it('exposes deletion and digit-signature helpers', () => {
		expect(buildLexiconDeletes('cat', 1, 7)).toStrictEqual(['cat', 'at', 'ct', 'ca'])
		expect(extractDigitSignature('valve-12 port-3')).toBe('12|3')
		expect(extractDigitSignature('2024-01-15')).toBe('2024|01|15')
		expect(extractDigitSignature('10-20')).toBe('10|20')
		expect(extractDigitSignature('-45.00 USD')).toBe('-45|00|')
		expect(matchesDigitSequence('valve-1', 'valv-1')).toBe(true)
		expect(matchesDigitSequence('valve-1', 'valve-2')).toBe(false)
		expect(matchesDigitSequence('-45.00 USD', '45.00 USD')).toBe(false)
		expect(matchesDigitSequence('-$45.00', '$45.00')).toBe(false)
		expect(matchesDigitSequence('−45.00', '45.00')).toBe(false)
		expect(matchesDigitSequence('-.5', '.5')).toBe(false)
		expect(createFuzzyLexicon(['45.00 USD', 'valve-1']).match('-45.00 USD')).toStrictEqual([])
	})

	it('rejects invalid entries and hostile options with IntakeError ARGUMENT', () => {
		expect(() => createFuzzyLexicon([], { distance: 3 })).toThrow(/distance/iu)
		expect(() => createFuzzyLexicon([], { prefix: 0 })).toThrow(/prefix/iu)
		expect(() => createFuzzyLexicon([], { limit: -0 })).toThrow(/limit/iu)
		const caught = createHostileValues().flatMap((hostile) => {
			if (hostile === undefined) return []
			try {
				Reflect.apply(createFuzzyLexicon, undefined, [['alpha'], hostile])
				return [undefined]
			} catch (error) {
				return [error]
			}
		})
		expect(caught.length).toBeGreaterThan(0)
		expect(caught.every((entry) => entry === undefined || isIntakeError(entry))).toBe(true)
	})

	it('indexes 1k and 10k terms with bounded heap memory per term', () => {
		const terms1k = Array.from({ length: 1000 }, (_entry, index) => `token${String(index)}`)
		const terms10k = Array.from({ length: 10_000 }, (_entry, index) => `token${String(index)}`)
		const before1k = process.memoryUsage().heapUsed
		const lex1k = createFuzzyLexicon(terms1k)
		const after1k = process.memoryUsage().heapUsed
		const before10k = process.memoryUsage().heapUsed
		const lex10k = createFuzzyLexicon(terms10k)
		const after10k = process.memoryUsage().heapUsed
		expect(lex1k.count).toBe(1000)
		expect(lex10k.count).toBe(10_000)
		expect(lex10k.match('tokn999')[0]?.entry).toBe('token999')
		expect(Math.max(0, after1k - before1k)).toBeLessThanOrEqual(64 * 1024 * 1024)
		expect(Math.max(0, after10k - before10k)).toBeLessThanOrEqual(256 * 1024 * 1024)
	})
})
