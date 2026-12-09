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
