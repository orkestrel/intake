import { describe, expect, it } from 'vitest'
import {
	appendMatrixConflict,
	dropMatrixRow,
	replaceMatrixWhy,
	scanMatrix,
	scanMatrixCases,
	scanMatrixConflicts,
	scanMatrixIdle,
	scanMatrixSilent,
	scanMatrixSpoken,
	scanMatrixUnlisted,
} from '@orkestrel/test'
import {
	collectIntakeAdmissionCases,
	evaluateSecurityFoldCorpus,
	INTAKE_ADMISSION_DECLARED,
	INTAKE_ADMISSION_INPUTS,
	INTAKE_ADMISSION_MATCHED,
	INTAKE_ADMISSION_SPOKEN,
	INTAKE_ADMISSION_STATES,
	INTAKE_ADMISSION_SUBJECTS,
	readIntakeAdmissionMatrix,
	toFlatIntakeAdmissionSubject,
} from './setupServer.js'

describe('intakeAdmission decision matrix', () => {
	it('passes structure, catalogs, live Intake.admit cases, silent/idle/spoken checks, and foldSecurityText corpus thresholds', () => {
		const matrix = readIntakeAdmissionMatrix()
		const cases = collectIntakeAdmissionCases()
		const subjects = INTAKE_ADMISSION_SUBJECTS.map(toFlatIntakeAdmissionSubject)
		const corpus = evaluateSecurityFoldCorpus()

		expect(matrix.findings).toEqual([])
		expect(scanMatrixConflicts(matrix.rows, 'ruled')).toEqual([])
		expect(scanMatrix(matrix)).toEqual([])
		expect(scanMatrixUnlisted(matrix, 'from', INTAKE_ADMISSION_STATES)).toEqual([])
		expect(scanMatrixUnlisted(matrix, 'input', INTAKE_ADMISSION_INPUTS)).toEqual([])
		expect(scanMatrixUnlisted(matrix, 'declared', INTAKE_ADMISSION_DECLARED)).toEqual([])
		expect(scanMatrixUnlisted(matrix, 'matched', INTAKE_ADMISSION_MATCHED)).toEqual([])
		expect(scanMatrixCases(matrix, cases, 'ruled')).toEqual([])
		expect(scanMatrixSilent(matrix, subjects, 'outcome', 'ruled')).toEqual([])
		expect(scanMatrixSilent(matrix, subjects, 'reason', 'ruled')).toEqual([])
		expect(scanMatrixSilent(matrix, subjects, 'errorCode', 'ruled')).toEqual([])
		expect(scanMatrixIdle(matrix, subjects, 'ruled')).toEqual([])
		expect(scanMatrixSpoken(matrix, INTAKE_ADMISSION_SPOKEN)).toEqual([])
		expect(corpus).toStrictEqual({ caught: 25, totalEvasions: 26, falseFlags: 0 })
	})

	it('catches all 5 planted negative controls on intakeAdmission.md', () => {
		const matrix = readIntakeAdmissionMatrix()
		const cases = collectIntakeAdmissionCases()
		const subjects = INTAKE_ADMISSION_SUBJECTS.map(toFlatIntakeAdmissionSubject)

		expect(
			scanMatrix(appendMatrixConflict(matrix, 'intakeAdmission-1', 'outcome', 'passthrough'))
				.length,
		).toBeGreaterThan(0)
		expect(
			scanMatrixUnlisted(matrix, 'declared', [...INTAKE_ADMISSION_DECLARED, 'unknown']),
		).toHaveLength(1)
		expect(scanMatrixIdle(matrix, subjects.slice(0, 3), 'ruled').length).toBeGreaterThan(0)
		expect(
			scanMatrixSpoken(
				replaceMatrixWhy(matrix, 'intakeAdmission-1', 'Mentions invalid without checking it.'),
				INTAKE_ADMISSION_SPOKEN,
			).length,
		).toBeGreaterThan(0)
		expect(
			scanMatrixCases(dropMatrixRow(matrix, 'intakeAdmission-4'), cases, 'ruled').length,
		).toBeGreaterThan(0)
	})
})
