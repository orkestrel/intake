import type { ContractInterface, OptionFault } from '@orkestrel/contract'
import {
	GUARD_DEPTH_LIMIT,
	holds,
	isArray,
	isFunction,
	isObject,
	isRecord,
	optionFaultToError,
} from '@orkestrel/contract'
import { IntakeError } from './errors.js'

/**
 * Checks whether a contract is a closed object or a union of closed objects that rejects `{}`.
 *
 * @param contract - Compiled contract to inspect
 * @returns True if `contract` rejects `{}`, every root object schema declares `additionalProperties: false`, and every nested object schema either declares `additionalProperties: false` or recurses through a record `additionalProperties` when `properties` is absent or empty; false otherwise
 *
 * @example
 * ```ts
 * import { createContract, objectShape, stringShape } from '@orkestrel/contract'
 *
 * matchesClosedContractSchema(createContract(objectShape({ id: stringShape() }))) // true
 * ```
 */
export function matchesClosedContractSchema(contract: ContractInterface<unknown>): boolean {
	return holds(() => {
		if (!isObject(contract) || !isFunction(contract.is) || !isFunction(contract.audit)) {
			return false
		}
		if (contract.is({}) === true) return false
		const stack: Array<{
			readonly node: unknown
			readonly root: boolean
			readonly depth: number
			readonly exiting: boolean
		}> = [{ node: contract.schema, root: true, depth: 0, exiting: false }]
		const active = new WeakSet<object>()
		const verifiedRoot = new WeakSet<object>()
		const verifiedNested = new WeakSet<object>()
		while (stack.length > 0) {
			const frame = stack.pop()
			if (frame === undefined) break
			const { node, root, depth, exiting } = frame
			if (exiting) {
				if (isObject(node)) {
					active.delete(node)
					;(root ? verifiedRoot : verifiedNested).add(node)
				}
				continue
			}
			if (depth > GUARD_DEPTH_LIMIT) return false
			if (!isRecord(node)) return false
			const verified = root ? verifiedRoot : verifiedNested
			if (verified.has(node)) continue
			if (active.has(node)) return false
			active.add(node)
			stack.push({ node, root, depth, exiting: true })
			const schemaType = node.type
			const additionalProperties = node.additionalProperties
			const properties = node.properties
			const items = node.items
			const anyOf = node.anyOf
			const oneOf = node.oneOf
			const negated = node.not
			if (root) {
				if (schemaType === 'object') {
					if (additionalProperties !== false || negated !== undefined) return false
					if (properties !== undefined) {
						if (!isRecord(properties)) return false
						for (const key of Object.keys(properties)) {
							stack.push({ node: properties[key], root: false, depth: depth + 1, exiting: false })
						}
					}
					if (anyOf !== undefined) {
						if (!isArray(anyOf) || anyOf.length === 0) return false
						for (const variant of anyOf) {
							stack.push({ node: variant, root: true, depth: depth + 1, exiting: false })
						}
					}
					if (oneOf !== undefined) {
						if (!isArray(oneOf) || oneOf.length === 0) return false
						for (const variant of oneOf) {
							stack.push({ node: variant, root: true, depth: depth + 1, exiting: false })
						}
					}
					continue
				}
				if (
					schemaType === undefined &&
					(anyOf !== undefined || oneOf !== undefined) &&
					additionalProperties === undefined &&
					properties === undefined &&
					items === undefined &&
					negated === undefined
				) {
					if (anyOf !== undefined) {
						if (!isArray(anyOf) || anyOf.length === 0) return false
						for (const variant of anyOf) {
							stack.push({ node: variant, root: true, depth: depth + 1, exiting: false })
						}
					}
					if (oneOf !== undefined) {
						if (!isArray(oneOf) || oneOf.length === 0) return false
						for (const variant of oneOf) {
							stack.push({ node: variant, root: true, depth: depth + 1, exiting: false })
						}
					}
					continue
				}
				return false
			}
			if (
				schemaType === 'object' ||
				properties !== undefined ||
				additionalProperties !== undefined
			) {
				if (schemaType !== 'object' || negated !== undefined) return false
				if (additionalProperties === false) {
					if (properties !== undefined) {
						if (!isRecord(properties)) return false
						for (const key of Object.keys(properties)) {
							stack.push({ node: properties[key], root: false, depth: depth + 1, exiting: false })
						}
					}
				} else if (
					(properties === undefined ||
						(isRecord(properties) && Object.keys(properties).length === 0)) &&
					isRecord(additionalProperties)
				) {
					stack.push({ node: additionalProperties, root: false, depth: depth + 1, exiting: false })
				} else {
					return false
				}
			}
			if (items !== undefined) {
				stack.push({ node: items, root: false, depth: depth + 1, exiting: false })
			}
			if (anyOf !== undefined) {
				if (!isArray(anyOf) || anyOf.length === 0) return false
				for (const variant of anyOf) {
					stack.push({ node: variant, root: false, depth: depth + 1, exiting: false })
				}
			}
			if (oneOf !== undefined) {
				if (!isArray(oneOf) || oneOf.length === 0) return false
				for (const variant of oneOf) {
					stack.push({ node: variant, root: false, depth: depth + 1, exiting: false })
				}
			}
		}
		return true
	})
}

/**
 * Checks in constant amortized work whether text looks like a JSON object after trimming whitespace.
 *
 * @param text - Candidate raw string
 * @returns True if trimmed `text` opens with `{` and closes with `}`; false otherwise
 *
 * @example
 * ```ts
 * isLikelyJSONText('  {"ok":true}  ') // true
 * isLikelyJSONText('plain text')      // false
 * ```
 */
export function isLikelyJSONText(text: string): boolean {
	if (typeof text !== 'string' || text.length < 2) return false
	const trimmed = text.trim()
	return trimmed.startsWith('{') && trimmed.endsWith('}')
}

/**
 * Converts an option-resolution fault into an `ARGUMENT`-coded {@link IntakeError}.
 *
 * @param fault - Structured option fault from `resolveOptions`
 * @param door - Public entry point named in the refusal message
 * @returns Never returns; always throws an `IntakeError`
 * @throws {IntakeError} Always throws with code `'ARGUMENT'`
 *
 * @example
 * ```ts
 * try {
 * 	refuseIntakeOption({ reason: 'record', path: [], received: 42 }, 'Intake')
 * } catch (error) {
 * 	error instanceof IntakeError // true
 * }
 * ```
 */
export function refuseIntakeOption(fault: OptionFault, door = 'Intake'): never {
	const mapped = optionFaultToError(fault, door)
	throw new IntakeError(mapped.message, {
		code: 'ARGUMENT',
		context: {
			reason: fault.reason,
			...(fault.key !== undefined ? { key: fault.key } : {}),
		},
		...(fault.cause !== undefined ? { cause: fault.cause } : {}),
	})
}
