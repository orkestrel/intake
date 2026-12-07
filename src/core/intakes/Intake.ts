import type { ContractInterface } from '@orkestrel/contract'
import type {
	IntakeAdmitOptions,
	IntakeBinary,
	IntakeChannel,
	IntakeContract,
	IntakeContractEnvelope,
	IntakeDecoderFunction,
	IntakeFormat,
	IntakeFormatEnvelope,
	IntakeInterface,
	IntakeOptions,
	IntakeResult,
} from '../types.js'
import {
	admitValue,
	attempt,
	holds,
	INTRINSICS,
	isArray,
	isBoolean,
	isFunction,
	isNonEmptyString,
	isObject,
	isRecord,
	isSuccess,
	isUint8Array,
	optionalOption,
	parseJSON,
	resolveOptions,
} from '@orkestrel/contract'
import { IntakeError } from '../errors.js'
import { isLikelyJSONText, matchesClosedContractSchema, refuseIntakeOption } from '../helpers.js'
import { isIntakeAdmitOptions, isIntakeEnvelope } from '../validators.js'

/**
 * Enforces synchronous fail-closed admission across registered closed contracts, text formats, and binary containers.
 *
 * @example
 * ```ts
 * import { createContract, objectShape, stringShape } from '@orkestrel/contract'
 * import { Intake } from '@orkestrel/intake'
 *
 * const intake = new Intake({
 * 	contracts: [{ name: 'greeting', contract: createContract(objectShape({ text: stringShape() })) }],
 * })
 * intake.admit('{"text":"hello"}').outcome // 'enriched'
 * ```
 */
export class Intake implements IntakeInterface {
	#destroyed = false
	readonly #contracts = new Map<string, IntakeContract>()
	readonly #formats = new Map<string, IntakeFormat>()
	readonly #binaries = new Map<string, IntakeBinary>()
	readonly #codecs = new Map<string, IntakeDecoderFunction>()

	/**
	 * Configures an admission gate with closed contracts, text format parsers, binary matchers, and codecs.
	 *
	 * @param options - Optional channel registries and byte decoders
	 * @throws {IntakeError} When options are invalid (`ARGUMENT`), channel names collide (`DUPLICATE`), or a contract is open (`OPEN`)
	 */
	constructor(options?: IntakeOptions) {
		const resolved = resolveOptions(
			options,
			{
				contracts: optionalOption(isArray),
				formats: optionalOption(isArray),
				binaries: optionalOption(isArray),
				codecs: optionalOption(isRecord),
			},
			{ door: 'Intake', refuse: refuseIntakeOption },
		)
		if (resolved.contracts !== undefined) this.#registerContracts(resolved.contracts)
		if (resolved.formats !== undefined) this.#registerFormats(resolved.formats)
		if (resolved.binaries !== undefined) this.#registerBinaries(resolved.binaries)
		if (resolved.codecs !== undefined) this.#registerCodecs(resolved.codecs)
	}

	/** Indicates whether this gate has been torn down and refuses further calls. */
	get destroyed(): boolean {
		return this.#destroyed
	}

	/** Lists registered contract names in registration order. */
	get contracts(): readonly string[] {
		return Object.freeze([...this.#contracts.keys()])
	}

	/** Lists registered text format names in registration order. */
	get formats(): readonly string[] {
		return Object.freeze([...this.#formats.keys()])
	}

	/** Lists registered binary matcher names in registration order. */
	get binaries(): readonly string[] {
		return Object.freeze([...this.#binaries.keys()])
	}

	/**
	 * Admits raw text or binary bytes synchronously against explicit declarations or unambiguous discovery.
	 *
	 * @param input - Raw string payload or `Uint8Array` byte buffer
	 * @param options - Optional explicit channel declaration (`contract`, `format`, or `binary`)
	 * @returns A `settled`, `enriched`, or `passthrough` outcome
	 * @throws {IntakeError} Thrown with code `'DESTROYED'` when called after `destroy()`
	 */
	admit(input: string | Uint8Array, options?: IntakeAdmitOptions): IntakeResult {
		if (this.#destroyed) {
			throw new IntakeError('Intake gate has been destroyed.', { code: 'DESTROYED' })
		}
		if (typeof input !== 'string' && !isUint8Array(input)) {
			return { outcome: 'passthrough', reason: 'refused', input }
		}
		const declared = this.#resolveDeclaredOption(options)
		if (declared === null) {
			return { outcome: 'passthrough', reason: 'refused', input }
		}
		if (isUint8Array(input)) {
			return this.#admitBytes(input, declared)
		}
		return this.#admitString(input, declared)
	}

	/**
	 * Clears registered channels and marks this gate destroyed; subsequent calls are idempotent.
	 */
	destroy(): void {
		if (this.#destroyed) return
		this.#destroyed = true
		this.#contracts.clear()
		this.#formats.clear()
		this.#binaries.clear()
		this.#codecs.clear()
	}

	// Validates and snapshots each registered closed contract entry.
	#registerContracts(entries: readonly unknown[]): void {
		for (let index = 0; index < entries.length; index += 1) {
			const entry = entries[index]
			if (!isObject(entry) || isArray(entry)) {
				throw new IntakeError('Contract entry must be an object.', {
					code: 'ARGUMENT',
					context: { via: 'contract', index },
				})
			}
			const name = this.#readProperty(entry, 'name', 'contract', index)
			if (!isNonEmptyString(name)) {
				throw new IntakeError('Contract entry name must be a non-empty string.', {
					code: 'ARGUMENT',
					context: { via: 'contract', index },
				})
			}
			if (this.#contracts.has(name)) {
				throw new IntakeError(`Duplicate contract name "${name}".`, {
					code: 'DUPLICATE',
					context: { via: 'contract', name },
				})
			}
			const contract = this.#readProperty(entry, 'contract', 'contract', name)
			const check = this.#readProperty(entry, 'check', 'contract', name)
			if (!this.#isValidContract(contract)) {
				throw new IntakeError(`Contract entry "${name}" must provide a valid contract.`, {
					code: 'ARGUMENT',
					context: { via: 'contract', name },
				})
			}
			if (check !== undefined && !isFunction(check)) {
				throw new IntakeError(`Contract entry "${name}" check must be a function.`, {
					code: 'ARGUMENT',
					context: { via: 'contract', name },
				})
			}
			if (!matchesClosedContractSchema(contract)) {
				throw new IntakeError(`Contract "${name}" must declare a closed object schema.`, {
					code: 'OPEN',
					context: { name },
				})
			}
			const snapshot: IntakeContract =
				check === undefined
					? Object.freeze({ name, contract })
					: Object.freeze({
							name,
							contract,
							check: (value: unknown): boolean => check(value) === true,
						})
			this.#contracts.set(name, snapshot)
		}
	}

	// Validates and snapshots each registered text format parser entry.
	#registerFormats(entries: readonly unknown[]): void {
		for (let index = 0; index < entries.length; index += 1) {
			const entry = entries[index]
			if (!isObject(entry) || isArray(entry)) {
				throw new IntakeError('Format entry must be an object.', {
					code: 'ARGUMENT',
					context: { via: 'format', index },
				})
			}
			const name = this.#readProperty(entry, 'name', 'format', index)
			if (!isNonEmptyString(name)) {
				throw new IntakeError('Format entry name must be a non-empty string.', {
					code: 'ARGUMENT',
					context: { via: 'format', index },
				})
			}
			if (this.#formats.has(name)) {
				throw new IntakeError(`Duplicate format name "${name}".`, {
					code: 'DUPLICATE',
					context: { via: 'format', name },
				})
			}
			const parse = this.#readProperty(entry, 'parse', 'format', name)
			const discover = this.#readProperty(entry, 'discover', 'format', name)
			if (!isFunction(parse)) {
				throw new IntakeError(`Format entry "${name}" must provide a parse function.`, {
					code: 'ARGUMENT',
					context: { via: 'format', name },
				})
			}
			if (discover !== undefined && !isBoolean(discover)) {
				throw new IntakeError(`Format entry "${name}" discover flag must be a boolean.`, {
					code: 'ARGUMENT',
					context: { via: 'format', name },
				})
			}
			this.#formats.set(
				name,
				Object.freeze({
					name,
					parse: (text: string): unknown => parse(text),
					discover: discover === true,
				}),
			)
		}
	}

	// Validates and snapshots each registered binary container matcher entry.
	#registerBinaries(entries: readonly unknown[]): void {
		for (let index = 0; index < entries.length; index += 1) {
			const entry = entries[index]
			if (!isObject(entry) || isArray(entry)) {
				throw new IntakeError('Binary entry must be an object.', {
					code: 'ARGUMENT',
					context: { via: 'binary', index },
				})
			}
			const name = this.#readProperty(entry, 'name', 'binary', index)
			if (!isNonEmptyString(name)) {
				throw new IntakeError('Binary entry name must be a non-empty string.', {
					code: 'ARGUMENT',
					context: { via: 'binary', index },
				})
			}
			if (this.#binaries.has(name)) {
				throw new IntakeError(`Duplicate binary name "${name}".`, {
					code: 'DUPLICATE',
					context: { via: 'binary', name },
				})
			}
			const match = this.#readProperty(entry, 'match', 'binary', name)
			const parse = this.#readProperty(entry, 'parse', 'binary', name)
			if (!isFunction(match)) {
				throw new IntakeError(`Binary entry "${name}" must provide a match function.`, {
					code: 'ARGUMENT',
					context: { via: 'binary', name },
				})
			}
			if (parse !== undefined && !isFunction(parse)) {
				throw new IntakeError(`Binary entry "${name}" parse must be a function.`, {
					code: 'ARGUMENT',
					context: { via: 'binary', name },
				})
			}
			const snapshot: IntakeBinary =
				parse === undefined
					? Object.freeze({
							name,
							match: (bytes: Uint8Array): boolean => match(bytes) === true,
						})
					: Object.freeze({
							name,
							match: (bytes: Uint8Array): boolean => match(bytes) === true,
							parse: (bytes: Uint8Array): unknown => parse(bytes),
						})
			this.#binaries.set(name, snapshot)
		}
	}

	// Validates and snapshots each named string-to-bytes codec decoder.
	#registerCodecs(codecs: Readonly<Record<string, unknown>>): void {
		for (const key of Object.keys(codecs)) {
			const decoder = codecs[key]
			if (!isNonEmptyString(key) || !isFunction(decoder)) {
				throw new IntakeError(`Codec "${key}" must map a non-empty name to a decoder function.`, {
					code: 'ARGUMENT',
					context: { key },
				})
			}
			this.#codecs.set(key, (text: string): Uint8Array | undefined => {
				const decoded = decoder(text)
				return isUint8Array(decoded) ? decoded : undefined
			})
		}
	}

	// Safely reads one registration property, translating host errors into ARGUMENT IntakeErrors.
	#readProperty(
		target: object,
		key: string,
		via: IntakeChannel,
		identifier: string | number,
	): unknown {
		const outcome = attempt(() => INTRINSICS.reflect.read(target, key))
		if (!isSuccess(outcome)) {
			throw new IntakeError(`Failed reading "${key}" on ${via} registration.`, {
				code: 'ARGUMENT',
				context: {
					via,
					...(typeof identifier === 'string' ? { name: identifier } : { index: identifier }),
				},
				cause: outcome.error,
			})
		}
		return outcome.value
	}

	// Checks minimum structural conformance of a caller-supplied ContractInterface.
	#isValidContract(value: unknown): value is ContractInterface<unknown> {
		if (!isObject(value)) return false
		const isGuard = attempt(() => INTRINSICS.reflect.read(value, 'is'))
		const parseMethod = attempt(() => INTRINSICS.reflect.read(value, 'parse'))
		const auditMethod = attempt(() => INTRINSICS.reflect.read(value, 'audit'))
		const schemaValue = attempt(() => INTRINSICS.reflect.read(value, 'schema'))
		return (
			isSuccess(isGuard) &&
			isFunction(isGuard.value) &&
			isSuccess(parseMethod) &&
			isFunction(parseMethod.value) &&
			isSuccess(auditMethod) &&
			isFunction(auditMethod.value) &&
			isSuccess(schemaValue) &&
			isRecord(schemaValue.value)
		)
	}

	// Normalizes per-call options into undefined (undeclared), null (invalid), or a single selector.
	#resolveDeclaredOption(
		options: IntakeAdmitOptions | undefined,
	): { readonly via: IntakeChannel; readonly name: string } | undefined | null {
		if (options === undefined) return undefined
		if (!isIntakeAdmitOptions(options)) return null
		const selectors: Array<{ readonly via: IntakeChannel; readonly name: string }> = []
		if (options.contract !== undefined) {
			selectors.push({ via: 'contract', name: options.contract })
		}
		if (options.format !== undefined) {
			selectors.push({ via: 'format', name: options.format })
		}
		if (options.binary !== undefined) {
			selectors.push({ via: 'binary', name: options.binary })
		}
		if (selectors.length > 1) return null
		return selectors[0]
	}

	// Routes Stage 0.1 raw byte buffers without UTF-8 envelope decoding.
	#admitBytes(
		input: Uint8Array,
		declared: { readonly via: IntakeChannel; readonly name: string } | undefined,
	): IntakeResult {
		if (declared !== undefined) {
			if (declared.via !== 'binary') {
				return {
					outcome: 'passthrough',
					reason: 'refused',
					input,
					via: declared.via,
					name: declared.name,
				}
			}
			const entry = this.#binaries.get(declared.name)
			if (entry === undefined || !holds(() => entry.match(input) === true)) {
				return {
					outcome: 'passthrough',
					reason: 'refused',
					input,
					via: 'binary',
					name: declared.name,
				}
			}
			return this.#finalizeBinary(input, input, entry, 'settled')
		}
		const matched = [...this.#binaries.values()].filter((entry) =>
			holds(() => entry.match(input) === true),
		)
		if (matched.length === 0) {
			return { outcome: 'passthrough', reason: 'unrecognized', input }
		}
		if (matched.length >= 2) {
			const [first, second, ...rest] = matched.map((entry) => entry.name)
			if (first !== undefined && second !== undefined) {
				return {
					outcome: 'passthrough',
					reason: 'ambiguous',
					input,
					candidates: [first, second, ...rest],
				}
			}
		}
		const [single] = matched
		if (single === undefined) {
			return { outcome: 'passthrough', reason: 'unrecognized', input }
		}
		return this.#finalizeBinary(input, input, single, 'enriched')
	}

	// Runs optional binary parsing and returns a settled, enriched, or refused outcome.
	#finalizeBinary(
		originalInput: string | Uint8Array,
		bytes: Uint8Array,
		entry: IntakeBinary,
		successOutcome: 'settled' | 'enriched',
	): IntakeResult {
		if (entry.parse === undefined) {
			return { outcome: successOutcome, via: 'binary', name: entry.name, value: bytes }
		}
		const parser = entry.parse
		const parsed = attempt(() => parser(bytes))
		if (!isSuccess(parsed) || parsed.value === undefined) {
			return {
				outcome: 'passthrough',
				reason: 'refused',
				input: originalInput,
				via: 'binary',
				name: entry.name,
			}
		}
		return { outcome: successOutcome, via: 'binary', name: entry.name, value: parsed.value }
	}

	// Routes string inputs through JSON envelope inspection, explicit declarations, or discovery.
	#admitString(
		input: string,
		declared: { readonly via: IntakeChannel; readonly name: string } | undefined,
	): IntakeResult {
		if (isLikelyJSONText(input)) {
			const parsed = parseJSON(input)
			if (parsed !== undefined) {
				if (isIntakeEnvelope(parsed)) {
					return this.#admitEnvelope(input, parsed, declared)
				}
				if (declared !== undefined) {
					if (declared.via === 'binary') {
						return {
							outcome: 'passthrough',
							reason: 'refused',
							input,
							via: 'binary',
							name: declared.name,
						}
					}
					if (declared.via === 'format') {
						return this.#admitDeclaredFormat(input, declared.name)
					}
					return this.#admitDeclaredContract(input, parsed, declared.name)
				}
				return this.#discoverContracts(input, parsed)
			}
		}
		if (declared !== undefined) {
			if (declared.via === 'format') {
				return this.#admitDeclaredFormat(input, declared.name)
			}
			return {
				outcome: 'passthrough',
				reason: 'refused',
				input,
				via: declared.via,
				name: declared.name,
			}
		}
		return this.#discoverFormats(input)
	}

	// Routes a validated IntakeEnvelope against optional caller declarations and channel registries.
	#admitEnvelope(
		input: string,
		envelope: IntakeContractEnvelope | IntakeFormatEnvelope,
		declared: { readonly via: IntakeChannel; readonly name: string } | undefined,
	): IntakeResult {
		if ('contract' in envelope) {
			if (
				declared !== undefined &&
				(declared.via !== 'contract' || declared.name !== envelope.contract)
			) {
				return {
					outcome: 'passthrough',
					reason: 'refused',
					input,
					via: declared.via,
					name: declared.name,
				}
			}
			return this.#admitDeclaredContract(input, envelope.value, envelope.contract)
		}
		if (envelope.codec !== undefined) {
			if (
				declared !== undefined &&
				(declared.via !== 'binary' || declared.name !== envelope.format)
			) {
				return {
					outcome: 'passthrough',
					reason: 'refused',
					input,
					via: declared.via,
					name: declared.name,
				}
			}
			const decoder = this.#codecs.get(envelope.codec)
			const entry = this.#binaries.get(envelope.format)
			if (decoder === undefined || entry === undefined) {
				return {
					outcome: 'passthrough',
					reason: 'refused',
					input,
					via: 'binary',
					name: envelope.format,
				}
			}
			const decoded = attempt(() => decoder(envelope.text))
			if (!isSuccess(decoded) || !isUint8Array(decoded.value)) {
				return {
					outcome: 'passthrough',
					reason: 'refused',
					input,
					via: 'binary',
					name: envelope.format,
				}
			}
			const bytes = decoded.value
			if (!holds(() => entry.match(bytes) === true)) {
				return {
					outcome: 'passthrough',
					reason: 'refused',
					input,
					via: 'binary',
					name: envelope.format,
				}
			}
			return this.#finalizeBinary(input, bytes, entry, 'settled')
		}
		if (
			declared !== undefined &&
			(declared.via !== 'format' || declared.name !== envelope.format)
		) {
			return {
				outcome: 'passthrough',
				reason: 'refused',
				input,
				via: declared.via,
				name: declared.name,
			}
		}
		return this.#admitDeclaredFormat(input, envelope.format, envelope.text)
	}

	// Admits a decoded payload against a named closed contract and optional semantic check.
	#admitDeclaredContract(input: string, candidate: unknown, name: string): IntakeResult {
		const entry = this.#contracts.get(name)
		if (entry === undefined) {
			return { outcome: 'passthrough', reason: 'refused', input, via: 'contract', name }
		}
		const admitted = attempt(() => admitValue(entry.contract, candidate))
		if (!isSuccess(admitted)) {
			return { outcome: 'passthrough', reason: 'refused', input, via: 'contract', name }
		}
		if (!isSuccess(admitted.value)) {
			const { faults } = admitted.value.error
			return {
				outcome: 'passthrough',
				reason: 'refused',
				input,
				via: 'contract',
				name,
				...(faults.length > 0 ? { faults } : {}),
			}
		}
		const value = admitted.value.value
		if (entry.check !== undefined) {
			const checker = entry.check
			const checked = attempt(() => checker(value) === true)
			if (!isSuccess(checked) || !checked.value) {
				return { outcome: 'passthrough', reason: 'refused', input, via: 'contract', name }
			}
		}
		return { outcome: 'settled', via: 'contract', name, value }
	}

	// Admits raw text through a named text format parser.
	#admitDeclaredFormat(input: string, name: string, sourceText = input): IntakeResult {
		const entry = this.#formats.get(name)
		if (entry === undefined) {
			return { outcome: 'passthrough', reason: 'refused', input, via: 'format', name }
		}
		const parsed = attempt(() => entry.parse(sourceText))
		if (!isSuccess(parsed) || parsed.value === undefined) {
			return { outcome: 'passthrough', reason: 'refused', input, via: 'format', name }
		}
		return { outcome: 'settled', via: 'format', name, value: parsed.value }
	}

	// Evaluates all registered contracts against an undeclared JSON object payload.
	#discoverContracts(input: string, parsed: unknown): IntakeResult {
		if (!isRecord(parsed)) {
			return { outcome: 'passthrough', reason: 'unrecognized', input }
		}
		const matches = [...this.#contracts.values()].flatMap((entry) => {
			const admitted = attempt(() => admitValue(entry.contract, parsed))
			if (!isSuccess(admitted) || !isSuccess(admitted.value)) return []
			const value = admitted.value.value
			if (entry.check !== undefined) {
				const checker = entry.check
				const checked = attempt(() => checker(value) === true)
				if (!isSuccess(checked) || !checked.value) return []
			}
			return [{ name: entry.name, value }]
		})
		if (matches.length === 0) {
			return { outcome: 'passthrough', reason: 'unrecognized', input }
		}
		if (matches.length >= 2) {
			const [first, second, ...rest] = matches.map((entry) => entry.name)
			if (first !== undefined && second !== undefined) {
				return {
					outcome: 'passthrough',
					reason: 'ambiguous',
					input,
					candidates: [first, second, ...rest],
				}
			}
		}
		const [single] = matches
		if (single === undefined) {
			return { outcome: 'passthrough', reason: 'unrecognized', input }
		}
		return { outcome: 'enriched', via: 'contract', name: single.name, value: single.value }
	}

	// Evaluates all discoverable format parsers against undeclared non-JSON text.
	#discoverFormats(input: string): IntakeResult {
		const matches = [...this.#formats.values()]
			.filter((entry) => entry.discover === true)
			.flatMap((entry) => {
				const parsed = attempt(() => entry.parse(input))
				if (!isSuccess(parsed) || parsed.value === undefined) return []
				return [{ name: entry.name, value: parsed.value }]
			})
		if (matches.length === 0) {
			return { outcome: 'passthrough', reason: 'unrecognized', input }
		}
		if (matches.length >= 2) {
			const [first, second, ...rest] = matches.map((entry) => entry.name)
			if (first !== undefined && second !== undefined) {
				return {
					outcome: 'passthrough',
					reason: 'ambiguous',
					input,
					candidates: [first, second, ...rest],
				}
			}
		}
		const [single] = matches
		if (single === undefined) {
			return { outcome: 'passthrough', reason: 'unrecognized', input }
		}
		return { outcome: 'enriched', via: 'format', name: single.name, value: single.value }
	}
}
