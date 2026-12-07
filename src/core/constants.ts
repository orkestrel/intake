/** Identifies the fixed wire version stamped on structured `@orkestrel/intake` envelopes. */
export const INTAKE_VERSION = 1

/** Lists the admission channels supported by `@orkestrel/intake`. */
export const INTAKE_CHANNELS = Object.freeze(['contract', 'format', 'binary'] as const)

/** Lists the outcomes returned by `IntakeInterface.admit`. */
export const INTAKE_OUTCOMES = Object.freeze(['settled', 'enriched', 'passthrough'] as const)

/** Lists the refusal reasons carried by an `IntakePassthroughResult`. */
export const INTAKE_REASONS = Object.freeze(['unrecognized', 'ambiguous', 'refused'] as const)

/** Lists the machine-readable error codes raised by `IntakeError`. */
export const INTAKE_ERROR_CODES = Object.freeze([
	'ARGUMENT',
	'DUPLICATE',
	'OPEN',
	'DESTROYED',
] as const)

/** Holds the internal identity symbol stamping genuine `IntakeError` instances. */
export const INTAKE_ERROR_BRAND = Symbol.for('@orkestrel/intake.IntakeError')
