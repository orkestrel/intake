import type { IntakeContract } from '@src/core'
import {
	admitValue,
	arrayShape,
	createContract,
	integerShape,
	isSuccess,
	jsonShape,
	literalShape,
	numberShape,
	objectShape,
	optionalShape,
	rawShape,
	recordShape,
	shapeShape,
	stringShape,
	unionShape,
} from '@orkestrel/contract'
import {
	createIntake,
	Intake,
	intakeContractEnvelopeShape,
	intakeEnvelopeContract,
	intakeEnvelopeShape,
	IntakeError,
	intakeFormatEnvelopeShape,
	isIntakeAdmitOptions,
	isIntakeChannel,
	isIntakeContractEnvelope,
	isIntakeEnvelope,
	isIntakeFormatEnvelope,
	isIntakeOutcome,
	isIntakeReason,
	isLikelyJSONText,
	matchesClosedContractSchema,
	refuseIntakeOption,
} from '@src/core'
import { describe, expect, it } from 'vitest'

describe('Intake', () => {
	describe('construction and lifecycle', () => {
		it('initializes empty registries and healthy state by default', () => {
			const intake = createIntake()
			expect(intake.destroyed).toBe(false)
			expect(intake.contracts).toStrictEqual([])
			expect(intake.formats).toStrictEqual([])
			expect(intake.binaries).toStrictEqual([])
		})

		it('exposes registered names in order and permits same name across channels', () => {
			const userContract = createContract(objectShape({ name: stringShape({ min: 1 }) }))
			const intake = new Intake({
				contracts: [{ name: 'shared', contract: userContract }],
				formats: [{ name: 'shared', parse: (text) => text }],
				binaries: [{ name: 'shared', match: (bytes) => bytes.length > 0 }],
			})
			expect(intake.contracts).toStrictEqual(['shared'])
			expect(intake.formats).toStrictEqual(['shared'])
			expect(intake.binaries).toStrictEqual(['shared'])
			expect(Object.isFrozen(intake.contracts)).toBe(true)
			expect(Object.isFrozen(intake.formats)).toBe(true)
			expect(Object.isFrozen(intake.binaries)).toBe(true)
		})

		it('isolates internal state from post-construction array mutations', () => {
			const contracts: IntakeContract[] = [
				{ name: 'user', contract: createContract(objectShape({ name: stringShape() })) },
			]
			const intake = new Intake({ contracts })
			contracts.push({
				name: 'added',
				contract: createContract(objectShape({ title: stringShape() })),
			})
			expect(intake.contracts).toStrictEqual(['user'])
		})

		it('throws DUPLICATE when two contracts share a name', () => {
			const contract = createContract(objectShape({ id: stringShape() }))
			expect(() =>
				createIntake({
					contracts: [
						{ name: 'dup', contract },
						{ name: 'dup', contract },
					],
				}),
			).toThrow(IntakeError)
			expect(() =>
				createIntake({
					contracts: [
						{ name: 'dup', contract },
						{ name: 'dup', contract },
					],
				}),
			).toThrow(
				expect.objectContaining({
					code: 'DUPLICATE',
					context: { via: 'contract', name: 'dup' },
				}),
			)
		})

		it('throws DUPLICATE when two formats share a name', () => {
			expect(() =>
				createIntake({
					formats: [
						{ name: 'csv', parse: (text) => text },
						{ name: 'csv', parse: (text) => text },
					],
				}),
			).toThrow(
				expect.objectContaining({
					code: 'DUPLICATE',
					context: { via: 'format', name: 'csv' },
				}),
			)
		})

		it('throws DUPLICATE when two binaries share a name', () => {
			expect(() =>
				createIntake({
					binaries: [
						{ name: 'png', match: () => true },
						{ name: 'png', match: () => false },
					],
				}),
			).toThrow(
				expect.objectContaining({
					code: 'DUPLICATE',
					context: { via: 'binary', name: 'png' },
				}),
			)
		})

		it.for([
			{ label: 'non-object options', args: ['invalid'] },
			{ label: 'unknown option key', args: [{ unknown: [] }] },
			{ label: 'non-array contracts', args: [{ contracts: {} }] },
			{
				label: 'empty contract name',
				args: [
					{
						contracts: [{ name: '', contract: createContract(objectShape({ id: stringShape() })) }],
					},
				],
			},
			{
				label: 'invalid contract check',
				args: [
					{
						contracts: [
							{
								name: 'x',
								contract: createContract(objectShape({ id: stringShape() })),
								check: 'nope',
							},
						],
					},
				],
			},
			{ label: 'empty format name', args: [{ formats: [{ name: '', parse: String }] }] },
			{ label: 'non-function format parse', args: [{ formats: [{ name: 'csv', parse: 123 }] }] },
			{
				label: 'non-boolean format discover',
				args: [{ formats: [{ name: 'csv', parse: String, discover: 'yes' }] }],
			},
			{ label: 'empty binary name', args: [{ binaries: [{ name: '', match: Boolean }] }] },
			{ label: 'non-function binary match', args: [{ binaries: [{ name: 'bin', match: null }] }] },
			{
				label: 'non-function binary parse',
				args: [{ binaries: [{ name: 'bin', match: Boolean, parse: 'bad' }] }],
			},
			{ label: 'empty codec key', args: [{ codecs: { '': Boolean } }] },
			{ label: 'non-function codec decoder', args: [{ codecs: { hex: 'bad' } }] },
		] satisfies ReadonlyArray<{ readonly label: string; readonly args: readonly unknown[] }>)(
			'throws ARGUMENT for $label',
			({ args }) => {
				expect(() => Reflect.construct(Intake, args)).toThrow(IntakeError)
				expect(() => Reflect.construct(Intake, args)).toThrow(
					expect.objectContaining({ code: 'ARGUMENT' }),
				)
			},
		)

		it('throws ARGUMENT when reading a registration property throws', () => {
			const hostileEntry = {}
			Object.defineProperty(hostileEntry, 'name', {
				get() {
					throw new Error('boom')
				},
			})
			expect(() => Reflect.construct(Intake, [{ formats: [hostileEntry] }])).toThrow(
				expect.objectContaining({ code: 'ARGUMENT' }),
			)
		})

		it.for([
			{
				label: 'open root object',
				contract: createContract(
					objectShape({ id: stringShape() }, { additionalProperties: true }),
				),
			},
			{
				label: 'empty object contract matching {}',
				contract: createContract(objectShape({})),
			},
			{
				label: 'all-optional object matching {}',
				contract: createContract(objectShape({ opt: optionalShape(stringShape()) })),
			},
			{
				label: 'nested open object property',
				contract: createContract(
					objectShape({
						meta: objectShape({ tag: stringShape() }, { additionalProperties: true }),
					}),
				),
			},
			{
				label: 'array item open object',
				contract: createContract(
					objectShape({
						items: arrayShape(objectShape({ id: stringShape() }, { additionalProperties: true })),
					}),
				),
			},
			{
				label: 'non-object root schema',
				contract: createContract(stringShape()),
			},
			{
				label: 'union containing open variant',
				contract: createContract(
					unionShape(
						objectShape({ kind: literalShape(['a']) }),
						objectShape({ kind: literalShape(['b']) }, { additionalProperties: true }),
					),
				),
			},
		])('throws OPEN for $label', ({ contract }) => {
			expect(() => createIntake({ contracts: [{ name: 'open', contract }] })).toThrow(IntakeError)
			expect(() => createIntake({ contracts: [{ name: 'open', contract }] })).toThrow(
				expect.objectContaining({ code: 'OPEN', context: { name: 'open' } }),
			)
		})

		it('accepts closed root contracts with nested recordShape leaves and admits payloads', () => {
			const metricsContract = createContract(objectShape({ metrics: recordShape(numberShape()) }))
			const callContract = createContract(
				objectShape({ id: stringShape({ min: 1 }), arguments: recordShape(jsonShape()) }),
			)
			const itemsContract = createContract(
				objectShape({ items: recordShape(objectShape({ id: stringShape() })) }),
			)

			expect(matchesClosedContractSchema(metricsContract)).toBe(true)
			expect(matchesClosedContractSchema(callContract)).toBe(true)
			expect(matchesClosedContractSchema(itemsContract)).toBe(true)

			const intake = createIntake({
				contracts: [
					{ name: 'metrics', contract: metricsContract },
					{ name: 'call', contract: callContract },
					{ name: 'items', contract: itemsContract },
				],
			})

			expect(intake.admit('{"metrics":{"latency":12,"errors":0}}')).toEqual({
				outcome: 'enriched',
				via: 'contract',
				name: 'metrics',
				value: { metrics: { latency: 12, errors: 0 } },
			})
			expect(intake.admit('{"id":"c1","arguments":{"nested":[1,"two",{"ok":true}]}}')).toEqual({
				outcome: 'enriched',
				via: 'contract',
				name: 'call',
				value: { id: 'c1', arguments: { nested: [1, 'two', { ok: true }] } },
			})
			expect(intake.admit('{"items":{"first":{"id":"a"}}}')).toEqual({
				outcome: 'enriched',
				via: 'contract',
				name: 'items',
				value: { items: { first: { id: 'a' } } },
			})
			expect(intake.admit('{"items":{"first":{"id":"a","extra":1}}}')).toStrictEqual({
				outcome: 'passthrough',
				reason: 'unrecognized',
				input: '{"items":{"first":{"id":"a","extra":1}}}',
			})
		})

		it.for([
			{
				label: 'root recordShape',
				contract: createContract(recordShape(stringShape())),
			},
			{
				label: 'nested recordShape with open object values',
				contract: createContract(
					objectShape({
						entries: recordShape(
							objectShape({ tag: stringShape() }, { additionalProperties: true }),
						),
					}),
				),
			},
			{
				label: 'nested open objectShape with additionalProperties true',
				contract: createContract(
					objectShape({
						nested: objectShape({ a: stringShape() }, { additionalProperties: true }),
					}),
				),
			},
			{
				label: 'nested shapeShape',
				contract: createContract(objectShape({ shape: shapeShape() })),
			},
		])('rejects and throws OPEN for $label', ({ contract }) => {
			expect(matchesClosedContractSchema(contract)).toBe(false)
			expect(() => createIntake({ contracts: [{ name: 'open', contract }] })).toThrow(IntakeError)
			expect(() => createIntake({ contracts: [{ name: 'open', contract }] })).toThrow(
				expect.objectContaining({ code: 'OPEN', context: { name: 'open' } }),
			)
		})

		it('rejects and throws OPEN for raw closed root with non-empty properties and record additionalProperties', () => {
			const rawSchema: Record<string, unknown> = {
				type: 'object',
				additionalProperties: false,
				required: ['mixed'],
				properties: {
					mixed: {
						type: 'object',
						properties: { a: { type: 'string' } },
						additionalProperties: { type: 'string' },
					},
				},
			}
			expect(
				matchesClosedContractSchema({
					schema: rawSchema,
					is: (v): v is unknown => typeof v === 'object' && v !== null && Object.keys(v).length > 0,
					parse: (v: unknown) => v,
					audit: () => [],
					explain: () => [],
					generate: () => ({}),
					own: <V>(v: V) => ({ success: true as const, value: v }),
				}),
			).toBe(false)
			expect(() =>
				createIntake({
					contracts: [
						{
							name: 'open',
							contract: {
								schema: rawSchema,
								is: (v): v is unknown =>
									typeof v === 'object' && v !== null && Object.keys(v).length > 0,
								parse: (v: unknown) => v,
								audit: () => [],
								explain: () => [],
								generate: () => ({}),
								own: <V>(v: V) => ({ success: true as const, value: v }),
							},
						},
					],
				}),
			).toThrow(IntakeError)
			expect(() =>
				createIntake({
					contracts: [
						{
							name: 'open',
							contract: {
								schema: rawSchema,
								is: (v): v is unknown =>
									typeof v === 'object' && v !== null && Object.keys(v).length > 0,
								parse: (v: unknown) => v,
								audit: () => [],
								explain: () => [],
								generate: () => ({}),
								own: <V>(v: V) => ({ success: true as const, value: v }),
							},
						},
					],
				}),
			).toThrow(expect.objectContaining({ code: 'OPEN', context: { name: 'open' } }))
		})

		it('marks destroyed idempotently, clears registries, and throws DESTROYED on admit', () => {
			const intake = new Intake({
				contracts: [{ name: 'a', contract: createContract(objectShape({ a: stringShape() })) }],
				formats: [{ name: 'f', parse: (text) => text }],
				binaries: [{ name: 'b', match: () => true }],
			})
			intake.destroy()
			intake.destroy()
			expect(intake.destroyed).toBe(true)
			expect(intake.contracts).toStrictEqual([])
			expect(intake.formats).toStrictEqual([])
			expect(intake.binaries).toStrictEqual([])
			expect(() => intake.admit('{"a":"x"}')).toThrow(IntakeError)
			expect(() => intake.admit('{"a":"x"}')).toThrow(
				expect.objectContaining({ code: 'DESTROYED' }),
			)
		})
	})

	describe('stage 0.1 binary byte admission', () => {
		it('enriches single matched binary without parser using the raw Uint8Array', () => {
			const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
			const intake = new Intake({
				binaries: [{ name: 'png', match: (b) => b[0] === 0x89 && b[1] === 0x50 }],
			})
			expect(intake.admit(bytes)).toStrictEqual({
				outcome: 'enriched',
				via: 'binary',
				name: 'png',
				value: bytes,
			})
		})

		it('enriches single matched binary with parser output', () => {
			const bytes = new Uint8Array([1, 2, 3])
			const intake = new Intake({
				binaries: [
					{
						name: 'header',
						match: (b) => b[0] === 1,
						parse: (b) => ({ version: b[0], payload: b.slice(1) }),
					},
				],
			})
			expect(intake.admit(bytes)).toStrictEqual({
				outcome: 'enriched',
				via: 'binary',
				name: 'header',
				value: { version: 1, payload: new Uint8Array([2, 3]) },
			})
		})

		it('returns unrecognized when no binary matches bytes', () => {
			const bytes = new Uint8Array([0x00])
			const intake = new Intake({
				binaries: [{ name: 'png', match: (b) => b[0] === 0x89 }],
			})
			const result = intake.admit(bytes)
			expect(result).toStrictEqual({
				outcome: 'passthrough',
				reason: 'unrecognized',
				input: bytes,
			})
			expect(result.outcome === 'passthrough' && result.input === bytes).toBe(true)
		})

		it('returns ambiguous with ordered candidates when multiple binaries match bytes', () => {
			const bytes = new Uint8Array([0x50, 0x4b])
			const intake = new Intake({
				binaries: [
					{ name: 'zip', match: (b) => b[0] === 0x50 },
					{ name: 'jar', match: (b) => b[0] === 0x50 && b[1] === 0x4b },
				],
			})
			expect(intake.admit(bytes)).toStrictEqual({
				outcome: 'passthrough',
				reason: 'ambiguous',
				input: bytes,
				candidates: ['zip', 'jar'],
			})
		})

		it('never decodes UTF-8 byte buffers into an IntakeEnvelope', () => {
			const envelopeBytes = new TextEncoder().encode(
				JSON.stringify({ intake: 1, contract: 'greeting', value: { text: 'hi' } }),
			)
			const intake = new Intake({
				contracts: [
					{ name: 'greeting', contract: createContract(objectShape({ text: stringShape() })) },
				],
			})
			expect(intake.admit(envelopeBytes)).toStrictEqual({
				outcome: 'passthrough',
				reason: 'unrecognized',
				input: envelopeBytes,
			})
		})

		it('settles explicitly declared binary and refuses wrong channels or failing match/parse', () => {
			const bytes = new Uint8Array([0x42, 0x01])
			const intake = new Intake({
				contracts: [{ name: 'c', contract: createContract(objectShape({ a: stringShape() })) }],
				formats: [{ name: 'f', parse: (t) => t }],
				binaries: [
					{ name: 'ok', match: (b) => b[0] === 0x42, parse: (b) => b[1] },
					{ name: 'undef', match: () => true, parse: () => undefined },
					{
						name: 'throws',
						match: () => true,
						parse: () => {
							throw new Error('corrupt')
						},
					},
					{
						name: 'badmatch',
						match: () => {
							throw new Error('boom')
						},
					},
				],
			})
			expect(intake.admit(bytes, { binary: 'ok' })).toStrictEqual({
				outcome: 'settled',
				via: 'binary',
				name: 'ok',
				value: 1,
			})
			expect(intake.admit(bytes, { binary: 'missing' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: bytes,
				via: 'binary',
				name: 'missing',
			})
			expect(intake.admit(bytes, { binary: 'undef' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: bytes,
				via: 'binary',
				name: 'undef',
			})
			expect(intake.admit(bytes, { binary: 'throws' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: bytes,
				via: 'binary',
				name: 'throws',
			})
			expect(intake.admit(bytes, { binary: 'badmatch' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: bytes,
				via: 'binary',
				name: 'badmatch',
			})
			expect(intake.admit(bytes, { contract: 'c' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: bytes,
				via: 'contract',
				name: 'c',
			})
			expect(intake.admit(bytes, { format: 'f' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: bytes,
				via: 'format',
				name: 'f',
			})
		})
	})

	describe('stage 0.2 contract and envelope admission', () => {
		it('settles valid IntakeContractEnvelope and agrees with matching options', () => {
			const intake = new Intake({
				contracts: [
					{
						name: 'user',
						contract: createContract(
							objectShape({ name: stringShape({ min: 1 }), age: integerShape() }),
						),
						check: (value) =>
							typeof value === 'object' &&
							value !== null &&
							'age' in value &&
							typeof value.age === 'number' &&
							value.age >= 18,
					},
				],
			})
			const input = JSON.stringify({
				intake: 1,
				contract: 'user',
				value: { name: 'Ada', age: 36 },
			})
			expect(intake.admit(input)).toEqual({
				outcome: 'settled',
				via: 'contract',
				name: 'user',
				value: { name: 'Ada', age: 36 },
			})
			expect(intake.admit(input, { contract: 'user' })).toEqual({
				outcome: 'settled',
				via: 'contract',
				name: 'user',
				value: { name: 'Ada', age: 36 },
			})
		})

		it('refuses IntakeContractEnvelope on schema faults, semantic check failure, unknown name, or option conflict', () => {
			const intake = new Intake({
				contracts: [
					{
						name: 'user',
						contract: createContract(
							objectShape({ name: stringShape({ min: 1 }), age: integerShape() }),
						),
						check: (value) =>
							typeof value === 'object' &&
							value !== null &&
							'age' in value &&
							typeof value.age === 'number' &&
							value.age >= 18,
					},
					{
						name: 'catchallEnvelope',
						contract: createContract(
							objectShape({
								intake: literalShape([1]),
								contract: stringShape(),
								value: rawShape({}),
							}),
						),
					},
				],
			})
			const invalidPayload = JSON.stringify({
				intake: 1,
				contract: 'user',
				value: { name: 'Ada', age: 36, extra: true },
			})
			const refusedFaults = intake.admit(invalidPayload)
			expect(refusedFaults).toMatchObject({
				outcome: 'passthrough',
				reason: 'refused',
				input: invalidPayload,
				via: 'contract',
				name: 'user',
			})
			expect(
				refusedFaults.outcome === 'passthrough' &&
					refusedFaults.reason === 'refused' &&
					(refusedFaults.faults?.length ?? 0) > 0,
			).toBe(true)

			const checkFails = JSON.stringify({
				intake: 1,
				contract: 'user',
				value: { name: 'Ada', age: 12 },
			})
			expect(intake.admit(checkFails)).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: checkFails,
				via: 'contract',
				name: 'user',
			})

			const unknownContract = JSON.stringify({
				intake: 1,
				contract: 'missing',
				value: { anything: true },
			})
			expect(intake.admit(unknownContract)).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: unknownContract,
				via: 'contract',
				name: 'missing',
			})

			const validInput = JSON.stringify({
				intake: 1,
				contract: 'user',
				value: { name: 'Ada', age: 36 },
			})
			expect(intake.admit(validInput, { contract: 'other' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: validInput,
				via: 'contract',
				name: 'other',
			})
			expect(intake.admit(validInput, { format: 'csv' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: validInput,
				via: 'format',
				name: 'csv',
			})
		})

		it('routes IntakeFormatEnvelope with and without codec', () => {
			const intake = new Intake({
				formats: [
					{
						name: 'csv',
						parse: (text) => text.split(','),
					},
				],
				binaries: [
					{
						name: 'magic',
						match: (bytes) => bytes[0] === 0xca && bytes[1] === 0xfe,
						parse: (bytes) => bytes.slice(2),
					},
				],
				codecs: {
					base64: (text) => {
						if (!/^[A-Za-z0-9+/=]+$/u.test(text) || text.length % 4 !== 0) return undefined
						return Uint8Array.from(Buffer.from(text, 'base64'))
					},
					throwing: () => {
						throw new Error('decode failed')
					},
				},
			})

			const formatEnv = JSON.stringify({ intake: 1, format: 'csv', text: 'a,b,c' })
			expect(intake.admit(formatEnv)).toStrictEqual({
				outcome: 'settled',
				via: 'format',
				name: 'csv',
				value: ['a', 'b', 'c'],
			})

			const codedBytes = Buffer.from([0xca, 0xfe, 0x01, 0x02]).toString('base64')
			const binaryEnv = JSON.stringify({
				intake: 1,
				format: 'magic',
				codec: 'base64',
				text: codedBytes,
			})
			expect(intake.admit(binaryEnv)).toStrictEqual({
				outcome: 'settled',
				via: 'binary',
				name: 'magic',
				value: new Uint8Array([0x01, 0x02]),
			})
			expect(intake.admit(binaryEnv, { binary: 'magic' })).toStrictEqual({
				outcome: 'settled',
				via: 'binary',
				name: 'magic',
				value: new Uint8Array([0x01, 0x02]),
			})
			expect(intake.admit(binaryEnv, { format: 'magic' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: binaryEnv,
				via: 'format',
				name: 'magic',
			})

			const badCodec = JSON.stringify({
				intake: 1,
				format: 'magic',
				codec: 'missing',
				text: codedBytes,
			})
			expect(intake.admit(badCodec)).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: badCodec,
				via: 'binary',
				name: 'magic',
			})

			const throwingCodec = JSON.stringify({
				intake: 1,
				format: 'magic',
				codec: 'throwing',
				text: codedBytes,
			})
			expect(intake.admit(throwingCodec)).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: throwingCodec,
				via: 'binary',
				name: 'magic',
			})

			const badMagic = JSON.stringify({
				intake: 1,
				format: 'magic',
				codec: 'base64',
				text: Buffer.from([0x00, 0x00]).toString('base64'),
			})
			expect(intake.admit(badMagic)).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: badMagic,
				via: 'binary',
				name: 'magic',
			})
		})

		it('routes undeclared JSON objects to unrecognized, enriched, or ambiguous', () => {
			const intake = new Intake({
				contracts: [
					{
						name: 'alpha',
						contract: createContract(objectShape({ id: stringShape(), kind: stringShape() })),
						check: (value) =>
							typeof value === 'object' && value !== null && 'kind' in value && value.kind === 'a',
					},
					{
						name: 'beta',
						contract: createContract(objectShape({ id: stringShape(), kind: stringShape() })),
					},
					{
						name: 'gamma',
						contract: createContract(objectShape({ title: stringShape() })),
					},
				],
				formats: [{ name: 'anything', discover: true, parse: (t) => t }],
			})

			expect(intake.admit('  {"title":"hello"}  ')).toEqual({
				outcome: 'enriched',
				via: 'contract',
				name: 'gamma',
				value: { title: 'hello' },
			})

			expect(intake.admit('{"id":"1","kind":"b"}')).toEqual({
				outcome: 'enriched',
				via: 'contract',
				name: 'beta',
				value: { id: '1', kind: 'b' },
			})

			expect(intake.admit('{"id":"1","kind":"a"}')).toStrictEqual({
				outcome: 'passthrough',
				reason: 'ambiguous',
				input: '{"id":"1","kind":"a"}',
				candidates: ['alpha', 'beta'],
			})

			expect(intake.admit('{"unknown":1}')).toStrictEqual({
				outcome: 'passthrough',
				reason: 'unrecognized',
				input: '{"unknown":1}',
			})
		})

		it('refuses prototype-polluting JSON keys without mutating Object.prototype', () => {
			const intake = new Intake({
				contracts: [
					{ name: 'user', contract: createContract(objectShape({ name: stringShape() })) },
				],
			})
			const input = '{"name":"Ada","__proto__":{"polluted":true}}'
			const result = intake.admit(input, { contract: 'user' })
			expect(result.outcome).toBe('passthrough')
			expect(result.outcome === 'passthrough' && result.reason).toBe('refused')
			expect('polluted' in Object.prototype).toBe(false)
		})
	})

	describe('text format admission and discovery', () => {
		it('admits declared format on JSON and non-JSON strings and refuses failures', () => {
			const intake = new Intake({
				contracts: [
					{ name: 'user', contract: createContract(objectShape({ name: stringShape() })) },
				],
				formats: [
					{ name: 'kv', parse: (text) => (text.includes('=') ? text.split('=') : undefined) },
					{
						name: 'throws',
						parse: () => {
							throw new Error('parse fail')
						},
					},
				],
			})

			expect(intake.admit('a=1', { format: 'kv' })).toStrictEqual({
				outcome: 'settled',
				via: 'format',
				name: 'kv',
				value: ['a', '1'],
			})
			expect(intake.admit('{"a":1}', { format: 'kv' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: '{"a":1}',
				via: 'format',
				name: 'kv',
			})
			expect(intake.admit('bad', { format: 'throws' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: 'bad',
				via: 'format',
				name: 'throws',
			})
			expect(intake.admit('plain', { contract: 'user' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: 'plain',
				via: 'contract',
				name: 'user',
			})
			expect(intake.admit('plain', { binary: 'bin' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: 'plain',
				via: 'binary',
				name: 'bin',
			})
		})

		it('discovers only discover:true formats on non-JSON or invalid-JSON text', () => {
			const intake = new Intake({
				formats: [
					{ name: 'hidden', discover: false, parse: (t) => `hidden:${t}` },
					{
						name: 'throwing',
						discover: true,
						parse: () => {
							throw new Error('boom')
						},
					},
					{
						name: 'xml',
						discover: true,
						parse: (t) => (t.startsWith('<') ? { xml: t } : undefined),
					},
					{
						name: 'tag',
						discover: true,
						parse: (t) => (t.startsWith('<tag') ? { tag: t } : undefined),
					},
					{
						name: 'loose',
						discover: true,
						parse: (t) => (t.startsWith('{bad:') ? { loose: t } : undefined),
					},
				],
			})

			expect(intake.admit('<note/>')).toStrictEqual({
				outcome: 'enriched',
				via: 'format',
				name: 'xml',
				value: { xml: '<note/>' },
			})
			expect(intake.admit('<tag/>')).toStrictEqual({
				outcome: 'passthrough',
				reason: 'ambiguous',
				input: '<tag/>',
				candidates: ['xml', 'tag'],
			})
			expect(intake.admit('unmatched')).toStrictEqual({
				outcome: 'passthrough',
				reason: 'unrecognized',
				input: 'unmatched',
			})
			expect(intake.admit('{bad: 1}')).toStrictEqual({
				outcome: 'enriched',
				via: 'format',
				name: 'loose',
				value: { loose: '{bad: 1}' },
			})
		})
	})

	describe('adversarial options and inputs', () => {
		it('refuses multi-channel, malformed, and throwing options without throwing', () => {
			const intake = createIntake({
				contracts: [{ name: 'a', contract: createContract(objectShape({ a: stringShape() })) }],
			})
			expect(intake.admit('{"a":"1"}', { contract: 'a', format: 'b' })).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: '{"a":"1"}',
			})
			const throwingOptions = {}
			Object.defineProperty(throwingOptions, 'contract', {
				get() {
					throw new Error('hostile')
				},
			})
			expect(Reflect.apply(intake.admit, intake, ['{"a":"1"}', throwingOptions])).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: '{"a":"1"}',
			})
			expect(Reflect.apply(intake.admit, intake, [null])).toStrictEqual({
				outcome: 'passthrough',
				reason: 'refused',
				input: null,
			})
		})
	})

	describe('validators, shapers, contracts, and helpers', () => {
		it('validates channels, outcomes, reasons, and admit options safely', () => {
			expect(isIntakeChannel('contract')).toBe(true)
			expect(isIntakeChannel('other')).toBe(false)
			expect(isIntakeOutcome('settled')).toBe(true)
			expect(isIntakeOutcome('other')).toBe(false)
			expect(isIntakeReason('ambiguous')).toBe(true)
			expect(isIntakeReason('other')).toBe(false)
			expect(isIntakeAdmitOptions({ contract: 'a' })).toBe(true)
			expect(isIntakeAdmitOptions({ contract: undefined })).toBe(true)
			expect(isIntakeAdmitOptions({ extra: 'x' })).toBe(false)
			expect(isIntakeAdmitOptions(null)).toBe(false)
		})

		it('validates IntakeEnvelope guards and compiled contract in lockstep', () => {
			const contractEnv = { intake: 1, contract: 'user', value: { name: 'Ada' } }
			const formatEnv = { intake: 1, format: 'csv', text: 'a,b' }
			const badCodec = { intake: 1, format: 'csv', text: 'a,b', codec: undefined }
			const throwing = {}
			Object.defineProperty(throwing, 'intake', {
				get() {
					throw new Error('trap')
				},
			})

			expect(isIntakeContractEnvelope(contractEnv)).toBe(true)
			expect(isIntakeFormatEnvelope(formatEnv)).toBe(true)
			expect(isIntakeEnvelope(contractEnv)).toBe(true)
			expect(isIntakeEnvelope(formatEnv)).toBe(true)
			expect(isIntakeEnvelope(badCodec)).toBe(false)
			expect(isIntakeEnvelope(throwing)).toBe(false)
			expect(isIntakeEnvelope({ intake: 1, contract: 'user', value: 1, extra: 2 })).toBe(false)

			expect(intakeContractEnvelopeShape.category).toBe('object')
			expect(intakeFormatEnvelopeShape.category).toBe('object')
			expect(intakeEnvelopeShape.category).toBe('union')
			expect(intakeEnvelopeContract.is(contractEnv)).toBe(true)
			expect(intakeEnvelopeContract.is(formatEnv)).toBe(true)
			expect(intakeEnvelopeContract.is(badCodec)).toBe(false)
			expect(isSuccess(admitValue(intakeEnvelopeContract, contractEnv))).toBe(true)
		})

		it('rejects cyclic or deep schemas in matchesClosedContractSchema', () => {
			const closed = createContract(
				unionShape(
					objectShape({ kind: literalShape(['a']), count: integerShape() }),
					objectShape({ kind: literalShape(['b']), label: stringShape() }),
				),
			)
			expect(matchesClosedContractSchema(closed)).toBe(true)

			const cyclicSchema: Record<string, unknown> = {
				type: 'object',
				additionalProperties: false,
			}
			cyclicSchema.properties = { self: cyclicSchema }
			expect(
				matchesClosedContractSchema({
					schema: cyclicSchema,
					is: (v): v is unknown => typeof v === 'object' && v !== null && Object.keys(v).length > 0,
					parse: (v: unknown) => v,
					audit: () => [],
					explain: () => [],
					generate: () => ({}),
					own: <V>(v: V) => ({ success: true as const, value: v }),
				}),
			).toBe(false)
		})

		it('identifies JSON object text with isLikelyJSONText and formats option faults', () => {
			expect(isLikelyJSONText('  {"a":1} \n')).toBe(true)
			expect(isLikelyJSONText('[1, 2]')).toBe(false)
			expect(isLikelyJSONText('a')).toBe(false)
			expect(() =>
				refuseIntakeOption({ reason: 'unknown', path: ['x'], key: 'x', known: [] }),
			).toThrow(IntakeError)
		})
	})
})
