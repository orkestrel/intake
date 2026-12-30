import { describe, expect, it } from 'vitest'
import {
	collectIntakeAdmissionCases,
	evaluateSecurityFoldCorpus,
	readIntakeAdmissionMatrix,
} from './setupServer.js'

describe('setupServer helpers', () => {
	it('reads intakeAdmission.md, collects live cases, and evaluates the security-fold corpus', () => {
		const matrix = readIntakeAdmissionMatrix()
		const cases = collectIntakeAdmissionCases()
		const corpus = evaluateSecurityFoldCorpus()

		expect(matrix.rows).toHaveLength(12)
		expect(cases.length).toBeGreaterThanOrEqual(12)
		expect(corpus).toStrictEqual({ caught: 25, totalEvasions: 26, falseFlags: 0 })
	})
})
