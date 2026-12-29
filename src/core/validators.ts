import type {
	FormattedNumberOptions,
	IntakeAdmitOptions,
	IntakeChannel,
	IntakeContractEnvelope,
	IntakeEnvelope,
	IntakeFormatEnvelope,
	IntakeOutcome,
	IntakeReason,
	JSONEnvelopeRepairOptions,
	PatternEntry,
	PatternMatcherOptions,
	StaticVectorizerInterface,
} from './types.js'
import {
	holds,
	isBoolean,
	isFunction,
	isObject,
	isRecord,
	isString,
	matchesExactKeys,
} from '@orkestrel/contract'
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

/**
 * Validates whether an unknown value conforms to {@link PatternEntry}.
 *
 * @param value - Unknown value to inspect
 * @returns True if `value` carries non-empty string `id` and `pattern` keys alone; false otherwise
 *
 * @example
 * ```ts
 * isPatternEntry({ id: 'p1', pattern: 'alpha' }) // true
 * isPatternEntry({ id: 'p1', pattern: '' })      // false
 * ```
 */
export function isPatternEntry(value: unknown): value is PatternEntry {
	return holds(() => {
		if (!isRecord(value)) return false
		if (!matchesExactKeys(value, ['id', 'pattern'])) return false
		return (
			isString(value.id) &&
			value.id.length > 0 &&
			isString(value.pattern) &&
			value.pattern.length > 0
		)
	})
}

/**
 * Validates whether an unknown value conforms to {@link PatternMatcherOptions}.
 *
 * @param value - Unknown value to inspect
 * @returns True if `value` carries only optional boolean `boundary` and `longest` keys; false otherwise
 *
 * @example
 * ```ts
 * isPatternMatcherOptions({ boundary: true, longest: false }) // true
 * isPatternMatcherOptions({ boundary: 'yes' })                // false
 * ```
 */
export function isPatternMatcherOptions(value: unknown): value is PatternMatcherOptions {
	return holds(() => {
		if (!isRecord(value)) return false
		if (!matchesExactKeys(value, [], ['boundary', 'longest'])) return false
		return (
			(!Object.hasOwn(value, 'boundary') ||
				value.boundary === undefined ||
				isBoolean(value.boundary)) &&
			(!Object.hasOwn(value, 'longest') || value.longest === undefined || isBoolean(value.longest))
		)
	})
}

/**
 * Validates whether an unknown value conforms to {@link JSONEnvelopeRepairOptions}.
 *
 * @param value - Unknown value to inspect
 * @returns True if `value` carries only an optional boolean `close` key; false otherwise
 *
 * @example
 * ```ts
 * isJSONEnvelopeRepairOptions({ close: false }) // true
 * isJSONEnvelopeRepairOptions({ close: 1 })     // false
 * ```
 */
export function isJSONEnvelopeRepairOptions(value: unknown): value is JSONEnvelopeRepairOptions {
	return holds(() => {
		if (!isRecord(value)) return false
		if (!matchesExactKeys(value, [], ['close'])) return false
		return !Object.hasOwn(value, 'close') || value.close === undefined || isBoolean(value.close)
	})
}

/**
 * Extracts canonical pipe-delimited digit-run signatures for digit-mismatch vetoes.
 *
 * @remarks
 * Preserves a leading ASCII `'-'` when an ASCII hyphen-minus or Unicode minus (`\u2212`)
 * immediately precedes a digit run (or a single `.`, `$`, `€`, `£`, or `¥` before it)
 * at start-of-string or after a non-ASCII-word character (`[^A-Za-z0-9_]`), so hyphenated
 * identifiers, dates, and ranges keep unsigned runs.
 *
 * @param text - Input text to inspect
 * @returns Concatenated digit runs separated by `'|'`
 *
 * @example
 * ```ts
 * extractDigitSignature('valve-12 port-3') // '12|3'
 * ```
 */
export function extractDigitSignature(text: string): string {
	const state = { index: 0, insideDigits: false, out: '' }
	while (state.index < text.length) {
		const code = text.charCodeAt(state.index)
		if (code >= 48 && code <= 57) {
			if (!state.insideDigits) {
				const prev = state.index > 0 ? text.charCodeAt(state.index - 1) : -1
				const prev2 = state.index > 1 ? text.charCodeAt(state.index - 2) : -1
				const minusIndex =
					prev === 45 || prev === 0x2212
						? state.index - 1
						: (prev === 46 ||
									prev === 36 ||
									prev === 0x20ac ||
									prev === 0x00a3 ||
									prev === 0x00a5) &&
							  (prev2 === 45 || prev2 === 0x2212)
							? state.index - 2
							: -1
				if (minusIndex >= 0) {
					const before = minusIndex > 0 ? text.charCodeAt(minusIndex - 1) : -1
					const isWord =
						(before >= 48 && before <= 57) ||
						(before >= 65 && before <= 90) ||
						(before >= 97 && before <= 122) ||
						before === 95
					if (!isWord) state.out += '-'
				}
			}
			state.out += text.charAt(state.index)
			state.insideDigits = true
		} else if (state.insideDigits) {
			state.out += '|'
			state.insideDigits = false
		}
		state.index += 1
	}
	return state.out
}

/**
 * Checks whether two strings share the exact same ordered sequence of digit runs.
 *
 * @param left - First string to compare
 * @param right - Second string to compare
 * @returns True when both inputs are strings with identical digit signatures; false otherwise
 *
 * @example
 * ```ts
 * matchesDigitSequence('valve-1', 'valv-1') // true
 * matchesDigitSequence('valve-1', 'valve-2') // false
 * ```
 */
export function matchesDigitSequence(left: string, right: string): boolean {
	if (!holds(() => typeof left === 'string' && typeof right === 'string')) return false
	return extractDigitSignature(left) === extractDigitSignature(right)
}

/**
 * Validates whether an unknown value conforms to {@link FormattedNumberOptions}.
 *
 * @param value - Unknown value to inspect
 * @returns True if `value` carries only valid optional `parentheses`, `scales`, `grouped`, and `units` keys
 *
 * @example
 * ```ts
 * isFormattedNumberOptions({ parentheses: true, scales: true }) // true
 * isFormattedNumberOptions({ parentheses: 'yes' })              // false
 * ```
 */
export function isFormattedNumberOptions(value: unknown): value is FormattedNumberOptions {
	return holds(() => {
		if (!isRecord(value)) return false
		if (!matchesExactKeys(value, [], ['parentheses', 'scales', 'grouped', 'units'])) return false
		if (
			Object.hasOwn(value, 'parentheses') &&
			value.parentheses !== undefined &&
			!isBoolean(value.parentheses)
		) {
			return false
		}
		if (Object.hasOwn(value, 'scales') && value.scales !== undefined && !isBoolean(value.scales)) {
			return false
		}
		if (
			Object.hasOwn(value, 'grouped') &&
			value.grouped !== undefined &&
			!isBoolean(value.grouped)
		) {
			return false
		}
		if (Object.hasOwn(value, 'units') && value.units !== undefined) {
			if (!(value.units instanceof Set)) return false
			for (const entry of value.units) {
				if (!isString(entry)) return false
			}
		}
		return true
	})
}

/**
 * Checks whether an unknown value conforms structurally to {@link StaticVectorizerInterface}.
 *
 * @param value - Unknown value to inspect
 * @returns True if `value` exposes positive safe-integer `words`/`dimension` plus callable `encode` and `coverage`
 *
 * @example
 * ```ts
 * isStaticVectorizer({}) // false
 * ```
 */
export function isStaticVectorizer(value: unknown): value is StaticVectorizerInterface {
	return holds(() => {
		if (!isObject(value)) return false
		const words: unknown = Reflect.get(value, 'words')
		const dimension: unknown = Reflect.get(value, 'dimension')
		const encode: unknown = Reflect.get(value, 'encode')
		const coverage: unknown = Reflect.get(value, 'coverage')
		return (
			typeof words === 'number' &&
			Number.isSafeInteger(words) &&
			words >= 1 &&
			typeof dimension === 'number' &&
			Number.isSafeInteger(dimension) &&
			dimension >= 1 &&
			isFunction(encode) &&
			isFunction(coverage)
		)
	})
}
