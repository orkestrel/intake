import type { AuditFault, ContractInterface } from '@orkestrel/contract'
import type {
	INTAKE_CHANNELS,
	INTAKE_ERROR_CODES,
	INTAKE_OUTCOMES,
	INTAKE_REASONS,
} from './constants.js'

/** Identifies the channel that settled or enriched an admitted payload. */
export type IntakeChannel = (typeof INTAKE_CHANNELS)[number]

/** Identifies the top-level disposition returned by `IntakeInterface.admit`. */
export type IntakeOutcome = (typeof INTAKE_OUTCOMES)[number]

/** Identifies why an unadmitted payload exited through `passthrough`. */
export type IntakeReason = (typeof INTAKE_REASONS)[number]

/** Identifies the machine-readable failure code carried by `IntakeError`. */
export type IntakeErrorCode = (typeof INTAKE_ERROR_CODES)[number]

/** Describes optional structured metadata attached to an `IntakeError`. */
export type IntakeErrorContext = Readonly<Record<string, unknown>>

/** Describes construction options accepted by `IntakeError`. */
export interface IntakeErrorOptions {
	readonly code: IntakeErrorCode
	readonly context?: IntakeErrorContext
	readonly cause?: unknown
}

/** Decodes an encoded string payload into raw bytes or returns `undefined` on invalid text. */
export type IntakeDecoderFunction = (text: string) => Uint8Array | undefined

/** Evaluates optional semantic admissibility after structural contract admission succeeds. */
export type IntakeCheckFunction = (value: unknown) => boolean

/** Coerces a raw string into a typed structure or returns `undefined` when off-format. */
export type IntakeParseFunction = (text: string) => unknown

/** Tests whether raw bytes match a container signature. */
export type IntakeMatchFunction = (bytes: Uint8Array) => boolean

/** Parses matched container bytes into a structured value or returns `undefined` on refusal. */
export type IntakeBinaryParseFunction = (bytes: Uint8Array) => unknown

/** Describes a registered closed contract entry for structured JSON admission. */
export interface IntakeContract {
	readonly name: string
	readonly contract: ContractInterface<unknown>
	readonly check?: IntakeCheckFunction
}

/** Describes a registered text format parser entry for declared or discoverable syntax admission. */
export interface IntakeFormat {
	readonly name: string
	readonly parse: IntakeParseFunction
	readonly discover?: boolean
}

/** Describes a registered binary container matcher and optional parser for byte admission. */
export interface IntakeBinary {
	readonly name: string
	readonly match: IntakeMatchFunction
	readonly parse?: IntakeBinaryParseFunction
}

/** Describes an explicit intake envelope targeting a registered contract by name. */
export interface IntakeContractEnvelope {
	readonly intake: 1
	readonly contract: string
	readonly value: unknown
}

/** Describes an explicit intake envelope targeting a registered format or coded binary by name. */
export interface IntakeFormatEnvelope {
	readonly intake: 1
	readonly format: string
	readonly text: string
	readonly codec?: string
}

/** Unions explicit intake declaration envelopes across contract and format variants. */
export type IntakeEnvelope = IntakeContractEnvelope | IntakeFormatEnvelope

/** Describes configuration options accepted by `Intake` and `createIntake`. */
export interface IntakeOptions {
	readonly contracts?: readonly IntakeContract[]
	readonly formats?: readonly IntakeFormat[]
	readonly binaries?: readonly IntakeBinary[]
	readonly codecs?: Readonly<Record<string, IntakeDecoderFunction>>
}

/** Describes per-call explicit channel declaration options passed to `IntakeInterface.admit`. */
export interface IntakeAdmitOptions {
	readonly contract?: string
	readonly format?: string
	readonly binary?: string
}

/** Describes the result when an explicit declaration was admitted whole. */
export interface IntakeSettledResult {
	readonly outcome: 'settled'
	readonly via: IntakeChannel
	readonly name: string
	readonly value: unknown
}

/** Describes the result when an undeclared input uniquely matched one contract, binary, or discoverable format. */
export interface IntakeEnrichedResult {
	readonly outcome: 'enriched'
	readonly via: IntakeChannel
	readonly name: string
	readonly value: unknown
}

/** Describes a passthrough outcome when no registered contract, binary, or format matched. */
export interface IntakeUnrecognizedResult {
	readonly outcome: 'passthrough'
	readonly reason: 'unrecognized'
	readonly input: string | Uint8Array
}

/** Describes a passthrough outcome when two or more undeclared candidates matched. */
export interface IntakeAmbiguousResult {
	readonly outcome: 'passthrough'
	readonly reason: 'ambiguous'
	readonly input: string | Uint8Array
	readonly candidates: readonly [string, string, ...string[]]
}

/** Describes a passthrough outcome when an explicit declaration or check failed admission. */
export interface IntakeRefusedResult {
	readonly outcome: 'passthrough'
	readonly reason: 'refused'
	readonly input: string | Uint8Array
	readonly via?: IntakeChannel
	readonly name?: string
	readonly faults?: readonly AuditFault[]
}

/** Unions passthrough outcomes preserving exact input identity and refusal diagnostics. */
export type IntakePassthroughResult =
	| IntakeUnrecognizedResult
	| IntakeAmbiguousResult
	| IntakeRefusedResult

/** Unions all synchronous admission outcomes returned by `IntakeInterface.admit`. */
export type IntakeResult = IntakeSettledResult | IntakeEnrichedResult | IntakePassthroughResult

/** Describes one named pattern entry compiled into a {@link PatternMatcherInterface}. */
export interface PatternEntry {
	readonly id: string
	readonly pattern: string
}

/** Describes one matched pattern occurrence with UTF-16 code-unit offsets into scanned text. */
export interface PatternMatch {
	readonly id: string
	readonly start: number
	readonly end: number
	readonly pattern: string
}

/** Configures boundary and overlap selection on a {@link PatternMatcherInterface}. */
export interface PatternMatcherOptions {
	readonly boundary?: boolean
	readonly longest?: boolean
}

/** Scans UTF-8 text synchronously against compiled patterns in linear pass time. */
export interface PatternMatcherInterface {
	readonly count: number
	/**
	 * Finds pattern matches inside `text` according to configured boundary and overlap modes.
	 *
	 * @param text - Raw input string to scan
	 * @returns Ordered matches with UTF-16 `[start, end)` offsets
	 */
	scan(text: string): readonly PatternMatch[]
}

/** Configures optional bracket closure in {@link repairJSONEnvelope}. */
export interface JSONEnvelopeRepairOptions {
	readonly close?: boolean
}

/** Describes the deterministic output of {@link repairJSONEnvelope}. */
export interface JSONEnvelopeRepairResult {
	readonly text: string
	readonly repaired: boolean
	readonly edits: readonly string[]
}

/** Encodes text into a fixed-width signed `Int8Array` embedding for lexical and semantic search. */
export interface TextVectorizerInterface {
	readonly dimension: number
	/** Encodes text into a fixed-width signed `Int8Array` of length `dimension`. */
	encode(text: string): Int8Array
	/** Optionally reports the fraction of content words covered by the vectorizer vocabulary in `[0, 1]`. */
	coverage?(text: string): number
}

/** Describes the validated little-endian header of an `OSV1` static vectorizer binary buffer. */
export interface StaticVectorizerHeader {
	readonly version: number
	readonly words: number
	readonly dimension: number
	readonly lexiconBytes: number
	readonly flags: number
}

/** Encodes text into quantized `Int8Array` vectors from a frozen whole-word `OSV1` embedding table. */
export interface StaticVectorizerInterface extends TextVectorizerInterface {
	readonly words: number
	/** Encodes text into a unit-scaled signed `Int8Array` of length `dimension`, or zeros on zero hits. */
	encode(text: string): Int8Array
	/** Reports the fraction of alphabetic content words present in the lexicon, clamped to `[0, 1]`. */
	coverage(text: string): number
}

/** Supplies fielded term counts, lengths, averages, and document frequencies for {@link computeBM25FScore}. */
export interface BM25FScoreInput {
	readonly terms: readonly string[]
	readonly zones: readonly string[]
	readonly counts: Readonly<Record<string, ReadonlyMap<string, number>>>
	readonly lengths: Readonly<Record<string, number>>
	readonly averages: Readonly<Record<string, number>>
	readonly documents: number
	readonly frequencies: ReadonlyMap<string, number>
	readonly weights?: Readonly<Record<string, number>>
}

/** Configures explicit admission rules for {@link parseFormattedNumber}. */
export interface FormattedNumberOptions {
	/** Enables negative amounts wrapped in parentheses such as `"(320.00)"`. Default: `false`. */
	readonly parentheses?: boolean
	/** Enables magnitude suffixes (`K`, `M`, `B`, `T`). Default: `false`. */
	readonly scales?: boolean
	/** Enables strict three-digit comma groups such as `"1,240.50"`. Default: `false`. */
	readonly grouped?: boolean
	/** Lists explicitly permitted currency or trailing unit tags. Omitted rejects trailing unit tokens. */
	readonly units?: ReadonlySet<string>
}

/** Represents a formatted numeric cell decoded into exact base-10 integer mantissa and non-negative scale. */
export interface FormattedNumber {
	readonly mantissa: bigint
	readonly scale: number
	readonly unit?: string
	readonly percent: boolean
	readonly negative: boolean
}

/** Configures construction of a SymSpell and Damerau-Levenshtein {@link FuzzyLexiconInterface}. */
export interface FuzzyLexiconOptions {
	/** Maximum admitted edit distance (`0`, `1`, or `2`). Default: `2`. */
	readonly distance?: number
	/** Maximum prefix length indexed for SymSpell deletions. Default: `7`. */
	readonly prefix?: number
	/** Maximum candidate count returned by `match`. Default: `5`. */
	readonly limit?: number
	/** Controls whether ASCII case folding applies before indexing and matching. Default: `true`. */
	readonly folded?: boolean
}

/** Describes one ranked hit returned by {@link FuzzyLexiconInterface.match}. */
export interface FuzzyLexiconMatch {
	readonly entry: string
	readonly distance: number
	readonly exact: boolean
}

/** Matches noisy tokens against a frozen lexicon with strict digit-mismatch veto. */
export interface FuzzyLexiconInterface {
	readonly count: number
	/**
	 * Matches `token` against indexed entries within the configured edit distance while vetoing
	 * digit-run mismatches.
	 *
	 * @param token - Input token to look up
	 * @returns Matches sorted by ascending distance then canonical entry text
	 */
	match(token: string): readonly FuzzyLexiconMatch[]
}

/** Pairs one candidate payload with its relevance score, embedding vector, and measured text. */
export interface DiverseCandidate<T = unknown> {
	readonly value: T
	readonly score: number
	readonly vector: Int8Array | Float64Array
	readonly text: string
}

/** Configures token-budgeted Maximal Marginal Relevance selection in {@link collectDiverse}. */
export interface DiverseOptions {
	/** Maximum cumulative cost allowed across selected candidates. */
	readonly budget: number
	/** Trade-off between relevance (`1`) and novelty (`0`). Default: `0.7`. */
	readonly lambda?: number
	/** Optional cap on selected candidate count. */
	readonly limit?: number
	/** Optional cost function applied to each candidate's `text`. Default: `(text) => text.length`. */
	readonly measure?: (text: string) => number
}

/** Configures query-ranked breadth-first JSON budgeting in {@link buildBudgetPreview}. */
export interface BudgetPreviewOptions {
	/** Maximum serialized budget measured by `measure`. */
	readonly budget: number
	/** Optional query string used to prioritize matching keys and items. */
	readonly query?: string
	/** Optional cost function applied to serialized JSON output. Default: `(text) => text.length`. */
	readonly measure?: (text: string) => number
	/** Maximum array entries inspected before emitting an omission witness. Default: `16`. */
	readonly entries?: number
	/** Maximum container depth preserved before summarizing nested values. Default: `4`. */
	readonly depth?: number
}

/** Defines the synchronous fail-closed multi-contract and multi-format intake gate. */
export interface IntakeInterface {
	readonly destroyed: boolean
	readonly contracts: readonly string[]
	readonly formats: readonly string[]
	readonly binaries: readonly string[]
	/**
	 * Admits raw text or binary bytes synchronously against explicit declarations or unambiguous discovery.
	 *
	 * @param input - Raw string input or `Uint8Array` byte buffer
	 * @param options - Optional explicit channel declaration (`contract`, `format`, or `binary`)
	 * @returns A `settled`, `enriched`, or `passthrough` outcome
	 * @throws {IntakeError} Thrown with code `'DESTROYED'` when called after `destroy()`
	 */
	admit(input: string | Uint8Array, options?: IntakeAdmitOptions): IntakeResult
	/** Clears registered channels and marks this gate destroyed; subsequent calls are idempotent. */
	destroy(): void
}
