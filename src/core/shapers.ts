import {
	literalShape,
	objectShape,
	optionalShape,
	rawShape,
	stringShape,
	undefinedShape,
	unionShape,
} from '@orkestrel/contract'
import { INTAKE_VERSION } from './constants.js'

/**
 * Builds the closed object shape matching {@link IntakeContractEnvelope}.
 *
 * @example
 * ```ts
 * intakeContractEnvelopeShape.category // 'object'
 * ```
 */
export const intakeContractEnvelopeShape = objectShape({
	intake: literalShape([INTAKE_VERSION]),
	contract: stringShape(),
	value: unionShape(rawShape({}), undefinedShape()),
})

/**
 * Builds the closed object shape matching {@link IntakeFormatEnvelope}.
 *
 * @example
 * ```ts
 * intakeFormatEnvelopeShape.category // 'object'
 * ```
 */
export const intakeFormatEnvelopeShape = objectShape({
	intake: literalShape([INTAKE_VERSION]),
	format: stringShape(),
	text: stringShape(),
	codec: optionalShape(stringShape()),
})

/**
 * Builds the closed union shape matching {@link IntakeEnvelope}.
 *
 * @example
 * ```ts
 * intakeEnvelopeShape.category // 'union'
 * ```
 */
export const intakeEnvelopeShape = unionShape(
	intakeContractEnvelopeShape,
	intakeFormatEnvelopeShape,
)
