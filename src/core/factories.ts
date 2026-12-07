import type { IntakeInterface, IntakeOptions } from './types.js'
import { Intake } from './intakes/Intake.js'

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
