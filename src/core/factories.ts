import type {
	FuzzyLexiconInterface,
	FuzzyLexiconOptions,
	IntakeInterface,
	IntakeOptions,
	PatternEntry,
	PatternMatcherInterface,
	PatternMatcherOptions,
	StaticVectorizerInterface,
} from './types.js'
import { FuzzyLexicon } from './FuzzyLexicon.js'
import { Intake } from './intakes/Intake.js'
import { PatternMatcher } from './PatternMatcher.js'
import { StaticVectorizer } from './StaticVectorizer.js'

/**
 * Creates a synchronous fail-closed {@link IntakeInterface} gate.
 *
 * @param options - Optional contract, format, binary, and codec registrations
 * @returns A configured intake gate
 * @throws {IntakeError} When options are invalid, channel names collide, or a contract is open
 *
 * @example
 * ```ts
 * import { createContract, objectShape, stringShape } from '@orkestrel/contract'
 * import { createIntake } from '@orkestrel/intake'
 *
 * const intake = createIntake({
 * 	contracts: [{ name: 'greeting', contract: createContract(objectShape({ text: stringShape() })) }],
 * })
 * intake.admit('{"text":"hello"}').outcome // 'enriched'
 * ```
 */
export function createIntake(options?: IntakeOptions): IntakeInterface {
	return new Intake(options)
}

/**
 * Creates a byte-class double-array UTF-8 Aho-Corasick {@link PatternMatcherInterface}.
 *
 * @param patterns - Pattern entries to compile into the automaton
 * @param options - Optional word-boundary and leftmost-longest selection settings
 * @returns A compiled synchronous pattern matcher
 * @throws {IntakeError} When `patterns` or `options` are invalid
 *
 * @example
 * ```ts
 * const matcher = createPatternMatcher([{ id: 'k1', pattern: 'valve' }])
 * matcher.scan('open valve now').length // 1
 * ```
 */
export function createPatternMatcher(
	patterns: readonly PatternEntry[],
	options?: PatternMatcherOptions,
): PatternMatcherInterface {
	return new PatternMatcher(patterns, options)
}

/**
 * Creates a SymSpell and Damerau-Levenshtein {@link FuzzyLexiconInterface} with digit-mismatch veto.
 *
 * @param entries - Lexicon terms to index
 * @param options - Optional edit distance, prefix length, match cap, and case fold
 * @returns A compiled fuzzy lexicon matcher
 * @throws {IntakeError} When `entries` or `options` are invalid
 *
 * @example
 * ```ts
 * const lexicon = createFuzzyLexicon(['pressure', 'valve-1'])
 * lexicon.match('presure')[0]?.entry // 'pressure'
 * ```
 */
export function createFuzzyLexicon(
	entries: readonly string[],
	options?: FuzzyLexiconOptions,
): FuzzyLexiconInterface {
	return new FuzzyLexicon(entries, options)
}

/**
 * Creates a frozen whole-word `OSV1` {@link StaticVectorizerInterface} from a binary payload.
 *
 * @param bytes - Validated `OSV1` little-endian binary buffer
 * @returns A read-only static vectorizer supporting `encode` and `coverage`
 * @throws {IntakeError} Thrown with code `'ARGUMENT'` when `bytes` fails `OSV1` validation
 *
 * @example
 * ```ts
 * try {
 * 	createStaticVectorizer(new Uint8Array(0))
 * } catch {
 * 	// IntakeError('ARGUMENT')
 * }
 * ```
 */
export function createStaticVectorizer(bytes: Uint8Array): StaticVectorizerInterface {
	return new StaticVectorizer(bytes)
}
