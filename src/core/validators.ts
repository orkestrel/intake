import type {
	IntakeAdmitOptions,
	IntakeChannel,
	IntakeContractEnvelope,
	IntakeEnvelope,
	IntakeFormatEnvelope,
	IntakeOutcome,
	IntakeReason,
} from './types.js'
import { holds, isRecord, isString, matchesExactKeys } from '@orkestrel/contract'
import { INTAKE_CHANNELS, INTAKE_OUTCOMES, INTAKE_REASONS, INTAKE_VERSION } from './constants.js'

/**
 * Checks whether an unknown value names a supported `@orkestrel/intake` channel.
 *
 * @param value - Unknown value to inspect
 * @returns True if `value` is `'contract'`, `'format'`, or `'binary'`; false otherwise
 *
 * @example
 * ```ts
 * isIntakeChannel('contract') // true
 * isIntakeChannel('unknown')  // false
 * ```
 */
export function isIntakeChannel(value: unknown): value is IntakeChannel {
	const channels: readonly string[] = INTAKE_CHANNELS
	return holds(() => typeof value === 'string' && channels.includes(value))
}

/**
 * Checks whether an unknown value names an admission outcome returned by `IntakeInterface.admit`.
 *
 * @param value - Unknown value to inspect
 * @returns True if `value` is `'settled'`, `'enriched'`, or `'passthrough'`; false otherwise
 *
 * @example
 * ```ts
 * isIntakeOutcome('settled') // true
 * isIntakeOutcome('failed')  // false
 * ```
 */
export function isIntakeOutcome(value: unknown): value is IntakeOutcome {
	const outcomes: readonly string[] = INTAKE_OUTCOMES
	return holds(() => typeof value === 'string' && outcomes.includes(value))
}

/**
 * Checks whether an unknown value names a passthrough refusal or routing reason.
 *
 * @param value - Unknown value to inspect
 * @returns True if `value` is `'unrecognized'`, `'ambiguous'`, or `'refused'`; false otherwise
 *
 * @example
 * ```ts
 * isIntakeReason('refused') // true
 * isIntakeReason('settled') // false
 * ```
 */
export function isIntakeReason(value: unknown): value is IntakeReason {
	const reasons: readonly string[] = INTAKE_REASONS
	return holds(() => typeof value === 'string' && reasons.includes(value))
}

/**
 * Validates whether an unknown value conforms to {@link IntakeAdmitOptions}.
 *
 * @param value - Unknown value to inspect
 * @returns True if `value` is a plain record carrying only optional string channel selectors; false otherwise
 *
 * @example
 * ```ts
 * isIntakeAdmitOptions({ contract: 'user' }) // true
 * isIntakeAdmitOptions({ extra: true })     // false
 * ```
 */
export function isIntakeAdmitOptions(value: unknown): value is IntakeAdmitOptions {
	return holds(() => {
		if (!isRecord(value)) return false
		if (!matchesExactKeys(value, [], ['contract', 'format', 'binary'])) return false
		return (
			(value.contract === undefined || isString(value.contract)) &&
			(value.format === undefined || isString(value.format)) &&
			(value.binary === undefined || isString(value.binary))
		)
	})
}

/**
 * Validates whether an unknown value matches {@link IntakeContractEnvelope}.
 *
 * @param value - Unknown value to inspect
 * @returns True if `value` is a closed versioned contract envelope; false otherwise
 *
 * @example
 * ```ts
 * isIntakeContractEnvelope({ intake: 1, contract: 'user', value: { name: 'Ada' } }) // true
 * isIntakeContractEnvelope({ intake: 1, contract: 'user' })                        // false
 * ```
 */
export function isIntakeContractEnvelope(value: unknown): value is IntakeContractEnvelope {
	return holds(() => {
		if (!isRecord(value)) return false
		if (!matchesExactKeys(value, ['intake', 'contract', 'value'])) return false
		return value.intake === INTAKE_VERSION && isString(value.contract)
	})
}

/**
 * Validates whether an unknown value matches {@link IntakeFormatEnvelope}.
 *
 * @param value - Unknown value to inspect
 * @returns True if `value` is a closed versioned format or coded-binary envelope; false otherwise
 *
 * @example
 * ```ts
 * isIntakeFormatEnvelope({ intake: 1, format: 'csv', text: 'a,b' }) // true
 * isIntakeFormatEnvelope({ intake: 2, format: 'csv', text: 'a,b' }) // false
 * ```
 */
export function isIntakeFormatEnvelope(value: unknown): value is IntakeFormatEnvelope {
	return holds(() => {
		if (!isRecord(value)) return false
		if (!matchesExactKeys(value, ['intake', 'format', 'text'], ['codec'])) return false
		return (
			value.intake === INTAKE_VERSION &&
			isString(value.format) &&
			isString(value.text) &&
			(!Object.hasOwn(value, 'codec') || isString(value.codec))
		)
	})
}

/**
 * Validates whether an unknown value matches either {@link IntakeEnvelope} variant.
 *
 * @param value - Unknown value to inspect
 * @returns True if `value` is a closed contract or format envelope; false otherwise
 *
 * @example
 * ```ts
 * isIntakeEnvelope({ intake: 1, contract: 'user', value: null }) // true
 * isIntakeEnvelope({ name: 'Ada' })                              // false
 * ```
 */
export function isIntakeEnvelope(value: unknown): value is IntakeEnvelope {
	return isIntakeContractEnvelope(value) || isIntakeFormatEnvelope(value)
}
