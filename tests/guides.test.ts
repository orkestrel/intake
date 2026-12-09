// The consumer-side guides-parity drop-in: runs `@orkestrel/guide`'s checks against
// this repo's own `guides/README.md` manifest. The constants that follow are this
// package's own, as is the executed section that closes the file.

import { GuideCommand } from '@orkestrel/guide/server'
import { readInventory } from '@orkestrel/test/server'
import { createVitest } from 'vitest/node'

/** Every fence language this package's guides are allowed to use. */
const FENCE_LANGUAGES = Object.freeze(['ts'])
/** The fence language whose blocks count as worked examples. */
const EXAMPLE_LANGUAGE = 'ts'
/** The one guide this package sources, whose tagline the README pitch equals. */
const GUIDE_SPEC = 'guides/intake.md'
/** The package identity that binds its manifest, module map, and README pitch. */
const PACKAGE_NAME = '@orkestrel/intake'
/** Each import specifier this package's own guides may resolve against. */
const MODULES = Object.freeze({ [PACKAGE_NAME]: 'src/core', '@src/core': 'src/core' })
/**
 * Declarations deliberately kept out of the barrel, as `computeSymbolKey` strings.
 *
 * A class that one-class-per-file evicted from its single consumer cannot become a
 * local, so it stays exported without being public. Naming it here is what makes that
 * intentional rather than forgotten — and the assertion that follows it fails when a name
 * here stops being stranded, so the list cannot rot.
 */
const INTERNAL: readonly string[] = Object.freeze([])

await new GuideCommand({
	root: new URL('../', import.meta.url),
	patterns: ['src/**/*.ts', 'tests/**/*.ts', 'guides/*.md', '*.md', 'package.json'],
	modules: MODULES,
	languages: FENCE_LANGUAGES,
	language: EXAMPLE_LANGUAGE,
	reader: readInventory,
	runner: createVitest,
}).execute(async ({ files, report, rows }) => {
	const { createContract, isRecord, objectShape, parseJSON, stringShape } =
		await import('@orkestrel/contract')
	const { computeSymbolKey, findMissingSymbols } = await import('@orkestrel/guide')
	const { captureError, requireValue } = await import('@orkestrel/test')
	const { createIntake, isIntakeError } = await import('@src/core')
	const { describe, expect, it } = await import('vitest')
	const own = requireValue(
		rows.find((row) => row.entry.spec === GUIDE_SPEC),
		`Missing manifest row: ${GUIDE_SPEC}`,
	)
	const manifest = parseJSON(requireValue(files['package.json'], 'Missing inventory: package.json'))
	if (!isRecord(manifest)) throw new Error('Invalid package manifest: package.json')

	it('lists at least one guide in the manifest', () => {
		expect(report.input).toEqual([])
		expect(rows.length).toBeGreaterThan(0)
		expect(own.entry.spec).toBe(GUIDE_SPEC)
	})

	it('opens the README with the guide tagline', () => {
		expect(manifest.name).toBe(PACKAGE_NAME)
		expect(report.pitch).toEqual([])
	})

	describe.for(rows)('$entry.concept', ({ entry, guide, source }) => {
		it('uses only listed fence languages', () => {
			expect(report.fences.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('extracts a non-empty documented surface', () => {
			expect(guide.surface().length).toBeGreaterThan(0)
		})

		it('carries a summary for every documented and declared symbol', () => {
			expect(guide.surface().filter((symbol) => symbol.summary === undefined)).toEqual([])
			expect(source.surface().filter((symbol) => symbol.summary === undefined)).toEqual([])
		})

		it('re-exports every direct declaration that is not named internal', () => {
			const stranded = findMissingSymbols(source.exports(), source.surface())
			expect(stranded.filter((key) => !INTERNAL.includes(key))).toEqual([])
		})

		it('names no symbol internal that the barrel already exports', () => {
			const stranded = findMissingSymbols(source.exports(), source.surface())
			expect(INTERNAL.filter((key) => !stranded.includes(key))).toEqual([])
		})

		it('re-exports only direct declarations', () => {
			expect(findMissingSymbols(source.surface(), source.exports())).toEqual([])
		})

		it('documents every barrel export', () => {
			expect(findMissingSymbols(source.surface(), guide.surface())).toEqual([])
		})

		it('documents only barrel exports', () => {
			expect(findMissingSymbols(guide.surface(), source.surface())).toEqual([])
		})

		it('exposes no hidden module-scope declarations', () => {
			expect(source.hidden().map(computeSymbolKey)).toEqual([])
		})

		it('documents a populated method group', () => {
			expect(report.sections.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('keeps behavioral interfaces and implementing classes in parity', () => {
			expect(report.methods.filter((finding) => finding.spec === entry.spec)).toEqual([])
			expect(report.declarations.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('keeps every compared summary and example equal to its source', () => {
			expect(report.drift.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('documents an example for every Surface function', () => {
			expect(report.examples.fences.filter((finding) => finding.spec === entry.spec)).toEqual([])
			expect(report.examples.functions.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('documents an example for every method', () => {
			expect(report.examples.methods.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('imports only real exports in every ```ts fence', () => {
			expect(report.imports.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('resolves every relative link', () => {
			expect(report.links.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})

		it('links only to test files that exist', () => {
			expect(report.tests.filter((finding) => finding.spec === entry.spec)).toEqual([])
		})
	})

	describe('flagship fences', () => {
		const guideText = requireValue(files[GUIDE_SPEC], `Missing file: ${GUIDE_SPEC}`)

		it('enriches a matching greeting value in the discovery fence', () => {
			const intake = createIntake({
				contracts: [
					{ name: 'greeting', contract: createContract(objectShape({ text: stringShape() })) },
				],
			})

			expect(intake.admit('{"text":"hello"}')).toEqual({
				outcome: 'enriched',
				via: 'contract',
				name: 'greeting',
				value: { text: 'hello' },
			})
			intake.destroy()
		})

		it('carries the discovery fence lines the transcription copies', () => {
			expect(guideText).toContain(
				"contracts: [{ name: 'greeting', contract: createContract(objectShape({ text: stringShape() })) }],",
			)
			expect(guideText).toContain(`intake.admit('{"text":"hello"}')`)
			expect(guideText).toContain(
				"// { outcome: 'enriched', via: 'contract', name: 'greeting', value: { text: 'hello' } }",
			)
		})

		it('throws a DESTROYED IntakeError after destroy in the teardown fence', () => {
			const intake = createIntake()
			intake.destroy()

			const thrown = captureError(() => intake.admit('hello'))

			expect(isIntakeError(thrown)).toBe(true)
			expect(isIntakeError(thrown) ? thrown.code : undefined).toBe('DESTROYED')
		})

		it('carries the teardown fence lines the transcription copies', () => {
			expect(guideText).toContain('intake.destroy()')
			expect(guideText).toContain("intake.admit('hello')")
			expect(guideText).toContain("if (isIntakeError(error)) error.code // 'DESTROYED'")
		})
	})
})
