# @orkestrel/intake

> Synchronous fail-closed front-door intake gate for closed JSON contracts, text formats, and
> binary payloads.

[`Intake`](src/core/intakes/Intake.ts) admits untrusted text or binary payloads through explicit
versioned envelopes (`IntakeContractEnvelope`, `IntakeFormatEnvelope`), per-call channel
declarations, or unambiguous single-match discovery across closed `@orkestrel/contract` shapes,
text format parsers, and binary container matchers. Every malformed, conflicting, unrecognized, or
ambiguous input exits cleanly through `passthrough` without throwing; only calling `admit` after
`destroy` raises `IntakeError` (`DESTROYED`). Part of the `@orkestrel` line.

## Install

```sh
npm install @orkestrel/intake
```

## Requirements

- Node.js >= 22.18
- Ships ES and CommonJS builds with its own `.d.ts` types
- One runtime dependency, `@orkestrel/contract`

## Guide

For the full surface and invariants, see [`guides/intake.md`](guides/intake.md).

## Package

Published as a single typed entry point per the `exports` field in `package.json`.

## License

MIT © [Orkestrel](https://github.com/orkestrel) — see [LICENSE](./LICENSE).
