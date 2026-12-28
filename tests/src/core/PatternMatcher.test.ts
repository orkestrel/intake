import { createHostileValues } from '@orkestrel/test'
import { createPatternMatcher, isIntakeError, PatternMatcher } from '@src/core'
import { describe, expect, it } from 'vitest'

describe('PatternMatcher', () => {
	it('matches overlapping, suffix, and duplicate patterns with full naive parity', () => {
		const entries = [
			{ id: 'p-he', pattern: 'he' },
			{ id: 'p-she', pattern: 'she' },
			{ id: 'p-hers', pattern: 'hers' },
			{ id: 'p-his', pattern: 'his' },
			{ id: 'p-aa', pattern: 'aa' },
			{ id: 'p-aa-dup', pattern: 'aa' },
			{ id: 'p-a', pattern: 'a' },
		]
		const matcher = createPatternMatcher(entries)
		const text = 'ushers aaab his he'
		const expected = entries
			.flatMap((entry) => {
				const found: Array<{
					readonly id: string
					readonly start: number
					readonly end: number
					readonly pattern: string
				}> = []
				for (
					let index = text.indexOf(entry.pattern, 0);
					index !== -1;
					index = text.indexOf(entry.pattern, index + 1)
				) {
					found.push({
						id: entry.id,
						start: index,
						end: index + entry.pattern.length,
						pattern: entry.pattern,
					})
				}
				return found
			})
			.sort((left, right) => {
				const byStart = left.start - right.start
				if (byStart !== 0) return byStart
				const byEnd = left.end - right.end
				return byEnd !== 0 ? byEnd : left.id.localeCompare(right.id)
			})
		const actual = [...matcher.scan(text)].sort((left, right) => {
			const byStart = left.start - right.start
			if (byStart !== 0) return byStart
			const byEnd = left.end - right.end
			return byEnd !== 0 ? byEnd : left.id.localeCompare(right.id)
		})
		expect(matcher.count).toBe(entries.length)
		expect(actual).toStrictEqual(expected)
	})

	it('preserves exact UTF-16 offsets across multi-byte UTF-8 and emoji surrogate pairs', () => {
		const entries = [
			{ id: 'cafe', pattern: 'café' },
			{ id: 'cjk', pattern: '中文' },
			{ id: 'emoji', pattern: '😀' },
			{ id: 'mix', pattern: '😀中文' },
			{ id: 'greek', pattern: 'αβ' },
		]
		const matcher = new PatternMatcher(entries)
		const text = 'pre café 😀中文 mid αβ post'
		const actual = matcher.scan(text)
		expect(actual.length).toBe(5)
		for (const match of actual) {
			expect(text.slice(match.start, match.end)).toBe(match.pattern)
		}
		expect(actual.map((item) => item.id)).toStrictEqual(['cafe', 'emoji', 'mix', 'cjk', 'greek'])
	})

	it('filters word boundaries and selects leftmost-longest non-overlapping spans', () => {
		const bounded = createPatternMatcher(
			[
				{ id: 'cat', pattern: 'cat' },
				{ id: 'cafe', pattern: 'café' },
			],
			{ boundary: true },
		)
		expect(
			bounded.scan('scatter cat décafé café!').map((item) => [item.id, item.start]),
		).toStrictEqual([
			['cat', 8],
			['cafe', 19],
		])

		const longest = createPatternMatcher(
			[
				{ id: 'a', pattern: 'alpha' },
				{ id: 'ab', pattern: 'alphabet' },
				{ id: 'b', pattern: 'beta' },
			],
			{ longest: true },
		)
		expect(
			longest.scan('alphabet beta').map((item) => [item.id, item.start, item.end]),
		).toStrictEqual([
			['ab', 0, 8],
			['b', 9, 13],
		])
	})

	it('returns empty matches for empty inputs and rejects invalid entries or hostile options', () => {
		const empty = createPatternMatcher([])
		expect(empty.count).toBe(0)
		expect(empty.scan('anything')).toStrictEqual([])
		const matcher = createPatternMatcher([{ id: 'x', pattern: 'needle' }])
		expect(matcher.scan('')).toStrictEqual([])
		expect(() => createPatternMatcher([{ id: 'bad', pattern: '' }])).toThrow(/pattern entries/iu)
		const caught = createHostileValues().flatMap((hostile) => {
			if (hostile === undefined) return []
			try {
				Reflect.apply(createPatternMatcher, undefined, [[{ id: 'h', pattern: 'a' }], hostile])
				return [undefined]
			} catch (error) {
				return [error]
			}
		})
		expect(caught.length).toBeGreaterThan(0)
		expect(caught.every((entry) => entry === undefined || isIntakeError(entry))).toBe(true)
	})

	it('meets the 5000-pattern memory ceiling and 16 KB scan speed gate', () => {
		const alphabet = 'abcdefghijklmnopqrstuvwxyz'
		const patterns = Array.from({ length: 5000 }, (_item, index) => {
			const c0 = alphabet[index % 26] ?? 'a'
			const c1 = alphabet[Math.floor(index / 26) % 26] ?? 'a'
			const c2 = alphabet[Math.floor(index / 676) % 26] ?? 'a'
			return { id: `p${String(index)}`, pattern: `${c0}${c1}${c2}tok${String(index % 97)}` }
		})
		const before = process.memoryUsage().arrayBuffers
		const matcher = createPatternMatcher(patterns)
		const after = process.memoryUsage().arrayBuffers
		const bytes = Math.max(0, after - before)
		const haystack = 'plain neutral words without matches '.repeat(456).slice(0, 16_384)
		for (let warm = 0; warm < 20; warm += 1) {
			matcher.scan(haystack)
		}
		const runs = 200
		const started = performance.now()
		for (let run = 0; run < runs; run += 1) {
			const found = matcher.scan(haystack)
			if (found.length !== 0) throw new Error('Unexpected match in neutral buffer')
		}
		const avgUs = ((performance.now() - started) * 1000) / runs
		expect(bytes).toBeLessThanOrEqual(750 * 1024)
		expect(avgUs).toBeLessThan(100)
	})
})
