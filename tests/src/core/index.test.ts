import * as entry from '@src/core'
import { describe, expect, it } from 'vitest'

describe('src core entry', () => {
	it('exports the expected runtime symbols', () => {
		expect(Object.keys(entry).sort()).toStrictEqual([
			'INTAKE_CHANNELS',
			'INTAKE_ERROR_BRAND',
			'INTAKE_ERROR_CODES',
			'INTAKE_OUTCOMES',
			'INTAKE_REASONS',
			'INTAKE_VERSION',
			'Intake',
			'IntakeError',
			'createIntake',
			'intakeContractEnvelopeShape',
			'intakeEnvelopeContract',
			'intakeEnvelopeShape',
			'intakeFormatEnvelopeShape',
			'isIntakeAdmitOptions',
			'isIntakeChannel',
			'isIntakeContractEnvelope',
			'isIntakeEnvelope',
			'isIntakeError',
			'isIntakeFormatEnvelope',
			'isIntakeOutcome',
			'isIntakeReason',
			'isLikelyJSONText',
			'matchesClosedContractSchema',
			'refuseIntakeOption',
		])
	})
})
