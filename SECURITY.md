# Security Policy

## Supported versions

`runetree-utils` releases in lockstep with RuneTree core under the same version. This checkout targets `0.9.6`, with a core peer range of `^0.9.6`. Security fixes are made only for the latest published release (the `beta` and `latest` npm dist-tags), as for `runetree`; upgrade both packages to that version before reporting, and say which versions you tested.

| Version | Supported |
| --- | --- |
| `0.9.6` | Yes |
| `0.9.5-beta.3`, `0.9.5-beta.2`, `0.9.4-alpha.1` | No |
| Earlier private development versions | No |

## Reporting a vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

1. Use [GitHub Private Vulnerability Reporting](https://github.com/runetree/runetree-ts-utils/security/advisories/new) on this repository (preferred).
2. If you cannot use GitHub advisories, email `carver@runetree.dev` with the subject `[SECURITY] runetree-utils`.

Include:
- Affected subpath(s) and package versions (`runetree-utils` and `runetree`),
- Minimal reproduction input or snippet,
- Impact description and any suggested mitigation.

We aim to acknowledge reports within 3 business days and coordinate disclosure before publishing a fix.

## Security boundaries and trust model

`runetree-utils` separates untrusted data boundaries from trusted application configuration:

- **Untrusted JSON / JSON Schema text (`conversion/json`, `conversion/json-schema`):** Use `parseJsonToRuneSet` and `parseJsonSchemaToRuneSet`, passing `maxBytes` from application policy (never from uploaded input). Both reject oversized UTF-8 payloads, nesting deeper than 64 levels, and duplicate property names; object inputs also enforce depth, visit-node, and cycle limits.
- **JSON Schema import CSP (`conversion/json-schema`):** User schemas are validated as data against their dialect's meta-schema and never compiled, so user `pattern` keywords never execute as code. Ajv still compiles its built-in dialect meta-schema, which requires a browser Content Security Policy allowing `unsafe-eval`.
- **JSON Schema export (`conversion/to-json-schema`):** Emits only library-authored, linear, RE2-compatible regular expressions (no lookaround or backreferences); caller-supplied `enum`/`const` strings are emitted as JSON values, never interpolated into patterns. Exported schemas are necessary, not sufficient — RuneTree core remains authoritative for runtime validation and parser limits.
- **Field filter facade (`filter-facade`):** Filter `RegExp` patterns and `input`/`output` callbacks are trusted application configuration, not untrusted document content. Global (`g`) and sticky (`y`) selector flags are rejected, and diagnostic reports omit field values, callback messages, and stack traces by default, but synchronous JavaScript callbacks cannot be sandboxed or time-limited. Direct mutations on the underlying `RuneTree` bypass the facade.
- **Canonical JSON (`runesets`):** `canonicalJson` is designed for bounded RuneSet/definition structures; do not expose it directly to arbitrary, untrusted, or cyclic object graphs.
