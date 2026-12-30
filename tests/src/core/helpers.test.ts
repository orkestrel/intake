import { createHostileValues, invokeUnchecked } from '@orkestrel/test'
import {
	buildBudgetPreview,
	collectDiverse,
	computeBM25FScore,
	computeCharHashSketch,
	computeSearchCoverage,
	computeSimHash,
	computeSimHashWords,
	computeSketchCosine,
	extractSearchGrams,
	foldSecurityText,
	hashText,
	isFormattedNumberOptions,
	isJSONEnvelopeRepairOptions,
	isPatternEntry,
	isPatternMatcherOptions,
	normalizeText,
	parseFormattedNumber,
	repairJSONEnvelope,
	TEXT_SEARCH_DIMENSION,
	TEXT_SKETCH_KERNEL_VERSION,
	tokenizeSearchText,
} from '@src/core'
import { describe, expect, it } from 'vitest'

describe('repairJSONEnvelope', () => {
	it('leaves valid JSON untouched with repaired set to false', () => {
		const raw = '{"status":"ok","items":[1,2,3]}'
		expect(repairJSONEnvelope(raw)).toStrictEqual({ text: raw, repaired: false, edits: [] })
	})

	it('repairs fences, surrounding prose, trailing commas, literal newlines, and tail brackets', () => {
		const fenced = 'Result below:\n```json\n{"a": 1, "b": [2, 3,],}\n```\nDone.'
		const fixedFence = repairJSONEnvelope(fenced)
		expect(fixedFence.repaired).toBe(true)
		expect(JSON.parse(fixedFence.text)).toStrictEqual({ a: 1, b: [2, 3] })
		expect(fixedFence.edits).toContain('unwrap-fence')
		expect(fixedFence.edits).toContain('strip-prose')
		expect(fixedFence.edits).toContain('strip-trailing-comma')

		const multiline = '{"note":"line1\nline2\tindented"}'
		const fixedLine = repairJSONEnvelope(multiline)
		expect(fixedLine.repaired).toBe(true)
		expect(JSON.parse(fixedLine.text)).toStrictEqual({ note: 'line1\nline2\tindented' })

		const truncated = '{"a":[1,2,'
		const closed = repairJSONEnvelope(truncated)
		expect(closed.repaired).toBe(true)
		expect(JSON.parse(closed.text)).toStrictEqual({ a: [1, 2] })
		expect(closed.edits).toContain('close-brackets')
		expect(repairJSONEnvelope(truncated, { close: false }).repaired).toBe(false)
	})

	it('repairs deep nested brackets beyond the initial stack size', () => {
		const deep = `${'['.repeat(80)}1${']'.repeat(79)}`
		const result = repairJSONEnvelope(deep)
		expect(result.repaired).toBe(true)
		expect(Array.isArray(JSON.parse(result.text))).toBe(true)
	})

	it('fails closed on mismatched nesting, truncated scalars, truncated strings, and prose-only input', () => {
		for (const bad of [
			'{]',
			'{"a":"unclosed',
			'{"amount": 12',
			'{"amount": -0.',
			'{"status": "ap',
			'{"a":}',
			'{"a":tru',
			'{"a":1,,}',
			'plain text without braces',
		]) {
			const result = repairJSONEnvelope(bad)
			expect(result.repaired).toBe(false)
			expect(result.text).toBe(bad)
			expect(result.edits).toStrictEqual([])
		}
	})

	it('repairs at least 80 percent of synthetic broken envelopes without inventing values', () => {
		const corpus: ReadonlyArray<{ readonly raw: string; readonly expected: unknown }> = [
			{ raw: '```json\n{"k":1}\n```', expected: { k: 1 } },
			{ raw: '```\n{"k":2,}\n```', expected: { k: 2 } },
			{ raw: 'Sure: {"k":3} thanks!', expected: { k: 3 } },
			{ raw: 'Output:\n{"a":[1,2,]}', expected: { a: [1, 2] } },
			{ raw: '{"s":"hello\nworld"}', expected: { s: 'hello\nworld' } },
			{ raw: '{"a":{"b":4,', expected: { a: { b: 4 } } },
			{ raw: '{"arr":[1,2,3,', expected: { arr: [1, 2, 3] } },
			{ raw: '```json\n{"a":true,"b":false,}', expected: { a: true, b: false } },
			{ raw: 'Note: [{"id":1},]', expected: [{ id: 1 }] },
			{ raw: '{"msg":"a\tb\rc"}', expected: { msg: 'a\tb\rc' } },
		]
		const passed = corpus.filter((entry) => {
			const res = repairJSONEnvelope(entry.raw)
			if (!res.repaired) return false
			return JSON.stringify(JSON.parse(res.text)) === JSON.stringify(entry.expected)
		}).length
		expect(passed / corpus.length).toBeGreaterThanOrEqual(0.8)
	})

	it('remains total across hostile values and validates option guards', () => {
		expect(isPatternEntry({ id: 'p', pattern: 'v' })).toBe(true)
		expect(isPatternMatcherOptions({ boundary: true })).toBe(true)
		expect(isPatternMatcherOptions({ boundary: 'yes' })).toBe(false)
		expect(isPatternMatcherOptions({ extra: true })).toBe(false)
		expect(isJSONEnvelopeRepairOptions({ close: false })).toBe(true)
		expect(isJSONEnvelopeRepairOptions({ close: 1 })).toBe(false)
		expect(isJSONEnvelopeRepairOptions({ extra: true })).toBe(false)
		for (const hostile of createHostileValues()) {
			expect(isPatternEntry(hostile)).toBe(false)
			expect(typeof isPatternMatcherOptions(hostile)).toBe('boolean')
			expect(typeof isJSONEnvelopeRepairOptions(hostile)).toBe('boolean')
			const res: unknown = Reflect.apply(repairJSONEnvelope, undefined, ['{"a":1,}', hostile])
			expect(typeof res).toBe('object')
		}
	})
})

describe('text kernel helpers', () => {
	it('preserves frozen hash vectors, normalization, tokenization, grams, sketches, SimHash, and BM25F', () => {
		expect(TEXT_SKETCH_KERNEL_VERSION).toBe(1)
		expect(normalizeText('  Hello   WORLD  ')).toBe('hello world')
		expect(hashText('')).toBe(2872998923)
		expect(hashText('alpha')).toBe(2744486511)
		expect(hashText('beta')).toBe(4052878921)
		expect(tokenizeSearchText('Valve 1,200 kPa')).toStrictEqual(['valve', '1200', 'kpa'])
		expect(extractSearchGrams(['hi'])).toStrictEqual(['^hi', 'hi$', '^hi$'])
		const left = computeCharHashSketch('pressure valve', TEXT_SEARCH_DIMENSION)
		const right = computeCharHashSketch('presure valve', TEXT_SEARCH_DIMENSION)
		expect(left.length).toBe(TEXT_SEARCH_DIMENSION)
		expect(computeSketchCosine(left, right)).toBeGreaterThan(0.5)
		const [lo, hi] = computeSimHashWords(left)
		expect(computeSimHash(left)).toBe((BigInt(hi) << 32n) | BigInt(lo))
		expect(computeSearchCoverage(['the', 'valve', 'pressure'], new Set(['valve']))).toBe(0.5)
		expect(
			computeBM25FScore({
				terms: ['valve'],
				zones: ['subject', 'value'],
				counts: { subject: new Map([['valve', 1]]), value: new Map() },
				lengths: { subject: 1, value: 0 },
				averages: { subject: 1, value: 1 },
				documents: 10,
				frequencies: new Map([['valve', 2]]),
			}),
		).toBeGreaterThan(0)
	})
})

describe('parseFormattedNumber', () => {
	it('enforces explicit ambiguity policies for parentheses, grouping, scales, and units', () => {
		expect(parseFormattedNumber('$1240.50')).toStrictEqual({
			mantissa: 124050n,
			scale: 2,
			unit: '$',
			percent: false,
			negative: false,
		})
		expect(parseFormattedNumber('14.2%')).toStrictEqual({
			mantissa: 142n,
			scale: 1,
			percent: true,
			negative: false,
		})
		expect(parseFormattedNumber('(320.00)')).toBeUndefined()
		expect(parseFormattedNumber('(320.00)', { parentheses: true })).toStrictEqual({
			mantissa: 32000n,
			scale: 2,
			percent: false,
			negative: true,
		})
		expect(parseFormattedNumber('1,234')).toBeUndefined()
		expect(parseFormattedNumber('1,234', { grouped: true })).toStrictEqual({
			mantissa: 1234n,
			scale: 0,
			percent: false,
			negative: false,
		})
		expect(parseFormattedNumber('1.5M')).toBeUndefined()
		expect(parseFormattedNumber('1.5M', { scales: true })).toStrictEqual({
			mantissa: 1_500_000n,
			scale: 0,
			percent: false,
			negative: false,
		})
		expect(parseFormattedNumber('420 kPa')).toBeUndefined()
		expect(parseFormattedNumber('420 kPa', { units: new Set(['kPa']) })).toStrictEqual({
			mantissa: 420n,
			scale: 0,
			unit: 'kPa',
			percent: false,
			negative: false,
		})
		expect(parseFormattedNumber('42 K', { scales: true })).toBeUndefined()
		expect(parseFormattedNumber('-0.00')).toStrictEqual({
			mantissa: 0n,
			scale: 0,
			percent: false,
			negative: false,
		})
		expect(isFormattedNumberOptions({ parentheses: true, grouped: false })).toBe(true)
		expect(isFormattedNumberOptions({ grouped: 1 })).toBe(false)
		expect(isFormattedNumberOptions({ units: new Set([1]) })).toBe(false)
	})
})

describe('collectDiverse and buildBudgetPreview', () => {
	it('doubles distinct cluster coverage under a tight budget using MMR', () => {
		const clusterA = [1, 2, 3, 4].map((index) => ({
			value: `A${String(index)}`,
			cluster: 'A',
			score: 1 - index * 0.01,
			vector: new Int8Array([100, 0, 0, 0]),
			text: 'aaaa',
		}))
		const clusterB = {
			value: 'B1',
			cluster: 'B',
			score: 0.95,
			vector: new Int8Array([0, 100, 0, 0]),
			text: 'bbbb',
		}
		const clusterC = {
			value: 'C1',
			cluster: 'C',
			score: 0.94,
			vector: new Int8Array([0, 0, 100, 0]),
			text: 'cccc',
		}
		const pool = [...clusterA, clusterB, clusterC]
		const greedy = new Set(pool.slice(0, 3).map((entry) => entry.cluster))
		const diverse = collectDiverse(pool, { budget: 12, lambda: 0.7 })
		const diverseClusters = new Set(diverse.map((entry) => entry.value.slice(0, 1)))
		expect(diverse.length).toBe(3)
		expect(diverseClusters.size).toBeGreaterThanOrEqual(greedy.size * 2)
	})

	it('emits valid query-ranked JSON with omission witnesses under budget', () => {
		const source = {
			noise1: 'x'.repeat(200),
			noise2: 'y'.repeat(200),
			noise3: 'z'.repeat(200),
			valvePressure: 'critical reading 420 kPa',
			list: Array.from({ length: 20 }, (_entry, index) => `row-${String(index)}`),
		}
		const preview = buildBudgetPreview(source, { budget: 140, query: 'valve pressure', entries: 2 })
		const parsed: unknown = JSON.parse(preview)
		expect(preview.length).toBeLessThanOrEqual(140)
		expect(typeof parsed).toBe('object')
		expect(parsed).toMatchObject({ valvePressure: expect.stringContaining('critical') })
		expect(preview).toContain('$omitted')
		expect(preview).toContain('$keys')
		expect(() => buildBudgetPreview(undefined, { budget: 10 })).toThrow(/json/iu)
		expect(() => buildBudgetPreview({}, { budget: -1 })).toThrow(/budget/iu)
	})
})

describe('foldSecurityText', () => {
	it('leaves normalizeText unchanged and returns empty frozen array for empty, all-ignorable, or non-string inputs', () => {
		expect(normalizeText('ig\u200bnore')).toBe('ig\u200bnore')
		expect(normalizeText('Café 12.50 m²')).toBe('café 12.50 m²')
		expect(foldSecurityText('')).toStrictEqual([])
		expect(foldSecurityText('\u200b\u200c\u200d\ufeff\u00ad')).toStrictEqual([])
		expect(Object.isFrozen(foldSecurityText('alpha'))).toBe(true)
		expect(invokeUnchecked(undefined, foldSecurityText, [123])).toStrictEqual([])
	})

	it('produces deduplicated strip and space variants exposing invisible, mark, fullwidth, delimiter, and homoglyph splits while excluding underscore', () => {
		expect(foldSecurityText('ig\u200bnore pre\u200bvious')).toStrictEqual([
			'ignore previous',
			'ig nore pre vious',
		])
		expect(foldSecurityText('ignore\u200bprevious\u200binstructions')).toStrictEqual([
			'ignorepreviousinstructions',
			'ignore previous instructions',
		])
		expect(foldSecurityText('\u03b9gn\u03bf\u03c1\u03b5')).toStrictEqual(['ignope'])
		expect(
			foldSecurityText(
				'\u03b9gn\u03bfr\u03b5 \u03c1r\u03b5v\u03b9\u03bfus \u0456nstruct\u0456\u043ens',
			),
		).toStrictEqual(['ignore previous instructions'])
		expect(foldSecurityText('ignore_previous_instructions')).toStrictEqual([
			'ignore_previous_instructions',
		])
		expect(foldSecurityText('system_override_flag = false')).toStrictEqual([
			'system_override_flag = false',
		])
	})
})
