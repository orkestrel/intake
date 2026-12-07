import type { IntakeErrorCode, IntakeErrorContext, IntakeErrorOptions } from './types.js'
import { holds, INTRINSICS, isError, isFunction, isObject } from '@orkestrel/contract'
import { INTAKE_ERROR_BRAND, INTAKE_ERROR_CODES } from './constants.js'

/**
 * Reports an `@orkestrel/intake` configuration or lifecycle failure under a machine-readable code.
 *
 * @example
 * ```ts
 * const error = new IntakeError('Open contract refused.', { code: 'OPEN', context: { name: 'bad' } })
 * error.code // 'OPEN'
 * ```
 */
export class IntakeError extends Error {
	override readonly name = 'IntakeError'
	readonly code: IntakeErrorCode
	readonly context: IntakeErrorContext | undefined

	/**
	 * Creates one classified intake failure.
	 *
	 * @param message - Human-readable failure description
	 * @param options - Machine-readable code, optional context, and optional cause
	 */
	constructor(message: string, options: IntakeErrorOptions) {
		super(message, 'cause' in options ? { cause: options.cause } : undefined)
		INTRINSICS.define(this, INTAKE_ERROR_BRAND, { value: this })
		this.code = options.code
		this.context = options.context
	}
}

/**
 * Narrows an unknown caught value to an {@link IntakeError}.
 *
 * @param value - Unknown value to inspect
 * @returns True when `value` is a genuine `IntakeError`; false otherwise
 */
export function isIntakeError(value: unknown): value is IntakeError {
	return holds(() => {
		if (!isError(value) || INTRINSICS.prototype(value) === INTRINSICS.error.prototype) return false
		if (INTRINSICS.describe(value, INTAKE_ERROR_BRAND)?.value !== value) return false
		const code: unknown = INTRINSICS.reflect.read(value, 'code')
		const codes: readonly string[] = INTAKE_ERROR_CODES
		if (typeof code !== 'string' || !codes.includes(code)) return false
		const context: unknown = INTRINSICS.reflect.read(value, 'context')
		return context === undefined || isObject(context) || isFunction(context)
	})
}
