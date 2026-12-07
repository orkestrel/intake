import type { ContractInterface } from '@orkestrel/contract'
import type { IntakeEnvelope } from './types.js'
import { createContract } from '@orkestrel/contract'
import { intakeEnvelopeShape } from './shapers.js'

/**
 * Compiles the closed validation contract for {@link IntakeEnvelope}.
 *
 * @example
 * ```ts
 * intakeEnvelopeContract.is({ intake: 1, contract: 'user', value: null }) // true
 * ```
 */
export const intakeEnvelopeContract: ContractInterface<IntakeEnvelope> =
	createContract(intakeEnvelopeShape)
