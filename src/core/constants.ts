/** Identifies the fixed wire version stamped on structured `@orkestrel/intake` envelopes. */
export const INTAKE_VERSION = 1

/** Lists the admission channels supported by `@orkestrel/intake`. */
export const INTAKE_CHANNELS = Object.freeze(['contract', 'format', 'binary'] as const)

/** Lists the outcomes returned by `IntakeInterface.admit`. */
export const INTAKE_OUTCOMES = Object.freeze(['settled', 'enriched', 'passthrough'] as const)

/** Lists the refusal reasons carried by an `IntakePassthroughResult`. */
export const INTAKE_REASONS = Object.freeze(['unrecognized', 'ambiguous', 'refused'] as const)

/** Lists the machine-readable error codes raised by `IntakeError`. */
export const INTAKE_ERROR_CODES = Object.freeze([
	'ARGUMENT',
	'DUPLICATE',
	'OPEN',
	'DESTROYED',
] as const)

/** Holds the internal identity symbol stamping genuine `IntakeError` instances. */
export const INTAKE_ERROR_BRAND = Symbol.for('@orkestrel/intake.IntakeError')

/** Counts the distinct raw UTF-8 byte values compressed into active matcher classes. */
export const PATTERN_BYTE_ALPHABET = 256

/** Sets the initial `Uint8Array` delimiter-stack capacity used by `repairJSONEnvelope`. */
export const JSON_REPAIR_STACK_CAPACITY = 64

/** Matches Unicode letters, digits, and underscore for non-ASCII word-boundary checks. */
export const PATTERN_WORD_PATTERN = /[\p{L}\p{N}_]/u

/** Identifies the frozen hash and sketch layout version for the stateless text kernel. */
export const TEXT_SKETCH_KERNEL_VERSION = 1

/** Holds the default width in signed int8 slots for character-hash search sketches. */
export const TEXT_SEARCH_DIMENSION = 256

/** Holds the default BM25F field weights applied to standard search zones. */
export const TEXT_SEARCH_ZONE_WEIGHTS: Readonly<Record<string, number>> = Object.freeze({
	subject: 3.0,
	field: 2.0,
	value: 1.0,
})

/** Lists common stopwords excluded from lexical query coverage calculations. */
export const TEXT_SEARCH_STOPWORDS: readonly string[] = Object.freeze([
	'a',
	'an',
	'and',
	'are',
	'as',
	'at',
	'be',
	'by',
	'for',
	'from',
	'has',
	'have',
	'how',
	'in',
	'is',
	'it',
	'of',
	'on',
	'or',
	'that',
	'the',
	'this',
	'to',
	'was',
	'were',
	'what',
	'when',
	'where',
	'which',
	'who',
	'why',
	'with',
])

/** Maps uppercase magnitude suffix letters to base-10 exponent shifts in `parseFormattedNumber`. */
export const FORMATTED_NUMBER_SCALES: Readonly<Record<string, number>> = Object.freeze({
	K: 3,
	M: 6,
	B: 9,
	T: 12,
})

/** Lists single-character currency symbols accepted by `parseFormattedNumber`. */
export const FORMATTED_NUMBER_CURRENCY_SYMBOLS: readonly string[] = Object.freeze([
	'$',
	'€',
	'£',
	'¥',
])

/** Sets the default maximum Damerau-Levenshtein distance indexed by `FuzzyLexicon`. */
export const FUZZY_LEXICON_DISTANCE = 2

/** Sets the default maximum prefix length indexed for SymSpell deletions in `FuzzyLexicon`. */
export const FUZZY_LEXICON_PREFIX = 7

/** Sets the default maximum ranked match count returned by `FuzzyLexicon.match`. */
export const FUZZY_LEXICON_LIMIT = 5

/** Identifies the little-endian `OSV1` magic header (`'O','S','V','1'`). */
export const STATIC_VECTORIZER_MAGIC = 0x3156534f

/** Identifies the supported `OSV1` static vectorizer binary layout version. */
export const STATIC_VECTORIZER_VERSION = 1

/** Counts the fixed header bytes at the start of an `OSV1` static vectorizer buffer. */
export const STATIC_VECTORIZER_HEADER_BYTES = 24

/** Maps common Cyrillic and Greek homoglyphs to lowercase ASCII letters for `foldSecurityText`. */
export const SECURITY_FOLD_CONFUSABLES: Readonly<Record<string, string>> = Object.freeze({
	а: 'a', // U+0430
	с: 'c', // U+0441
	е: 'e', // U+0435
	і: 'i', // U+0456
	о: 'o', // U+043E
	р: 'p', // U+0440
	ѕ: 's', // U+0455
	х: 'x', // U+0445
	у: 'y', // U+0443
	α: 'a', // U+03B1
	ε: 'e', // U+03B5
	ι: 'i', // U+03B9
	ο: 'o', // U+03BF
	ρ: 'p', // U+03C1
})

/** Matches control, format, and default-ignorable code points folded by `foldSecurityText`. */
export const SECURITY_FOLD_IGNORABLE_PATTERN = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]+/gu

/** Matches split delimiters replaced with spaces by `foldSecurityText`, excluding underscore `_`. */
export const SECURITY_FOLD_DELIMITER_PATTERN = /[.,\-/]+/gu
