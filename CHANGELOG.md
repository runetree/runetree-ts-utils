# Changelog

All notable changes to `runetree-utils` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.9.7] - 2026-12-29

- Added `runetree-utils/worker`: application-owned browser and Node worker transports, portable loading, detached reads and snapshots, revision-checked atomic edits, invalidations, bounded requests, and explicit uncertain outcomes after interrupted dispatched edits. Includes Node and browser examples and a Tier 2/Tier 3 workload benchmark.

- **Changed:** adopted published `runetree@0.9.7` as the exact development pin, and raised the peer range to `^0.9.7`. Core `0.9.6` no longer satisfies it; upgrade both packages together.
- Utils now versions independently of core; version tooling preserves core compatibility unless `--core-version` is supplied.

- **Security:** `formatRuneTreeError` escapes control, line-separator and text-direction characters in the line it prints for each RuneTree error, so text from a document cannot add lines or terminal codes to a log. `explainRuneTreeError` still returns the original values.
- **Security:** builder error messages quote and escape path segments and arguments the way `runetree@0.9.7` does. Messages containing only plain identifiers are unchanged.
- **Breaking:** `runetree-utils/filter-facade` accepts synchronous and asynchronous filter callbacks through one contract (`Awaitable<FacadeResult<...>>`). `getKey`, `setKey`, `updateKeys` and `validateAll` now always return a Promise of a `FacadeResult` (never rejecting), even for synchronous filters; await them. `updateKeys(patch, overwrite)` becomes `updateKeys(patch, {overwrite})`, and passing a boolean fails with a migration hint. Creation, navigation, metadata, `deleteKey` and `toRTJ` stay synchronous and never run callbacks.
- **Changed:** callback failures no longer keep the original error or exception as `cause`, and callback messages are not copied into facade errors; pass `createFilterFacade(tree, filters, {retainCauses: true})` while debugging. `filterRejection(reason, message?)` returns a failure whose well-known (`keyUnavailable`, `leaseExpired`, `unsupportedEnvelope`, `schemaMismatch`, `authenticationFailed`, `invalidValue`) or `app.*` reason and bounded message survive on `FilterFacadeError.reason` and `FilterDiagnostic.reason`.
- Added synchronous field operations for synchronous filters: `FilteredNode.getKeySync`, `setKeySync`, `updateKeysSync` and `FilterFacade.validateAllSync` return a `FacadeResult` directly, with the same checks as the awaited methods. A callback that returns a Promise fails the operation with `UNSUPPORTED` and the new facade reason `asyncCallback`, and nothing is written.
- Added output-only filters (omit `input`; writes, deletes, patches and overwrites that would remove the field fail with `UNSUPPORTED`/`outputOnly` before any callback) and `readOnly` facades (all field mutations fail with `UNSUPPORTED`/`readOnly`). `FilterSummary.outputOnly` reports which filters are output-only.
- Added per-operation `signal` options and facade lifecycle: `invalidate()` advances `generation` so in-flight operations fail with `INVALIDATED`; `dispose()` is terminal and idempotent (`DISPOSED`). Callbacks receive the effective `context.signal`. Late callback completions are discarded, and writes commit nothing unless the generation, signal and node identity are unchanged at commit (`INVALIDATED`/`identityChanged` when the node moved). `validateAll` returns a failed Result rather than a partial report when interrupted.

## [0.9.6] - 2026-12-13

- **Changed:** runetree-utils now releases in lockstep with `runetree` (one version for both), and `peerDependencies.runetree` is a range, `^<version>`, instead of an exact pin. The exact core version stays in `devDependencies`. `npm run version:set -- <version> [--changelog [date]]` (new `scripts/set-version.mjs`) moves the version, both pins, `coreLimits.version`, the published core integrity, the release workflow default and the pnpm release-age exclusion together; run it after that `runetree` version is published.
- The error catalog covers the core rules added since `0.9.5-beta.3` (`options.expect.required`, `options.version-policy.failed`, `options.version-policy.result`, `structure.parent.unknown`), and `tree.reorder.index` now reports its `max`.
- `idRegistry.coreLimits.version` records the core version the definition registry was checked against (previously a stale `0.9.3`); tests keep it equal to the `runetree` pin.

- `runeSetTypeScript` now emits JSDoc on `rune`, `stave` and `branches` in place of trailing line comments, so editors show it on hover. The `stave` note reads `Named Rune`, `Indexed Rune` (auto-assigned `rtIdx0`, `rtIdx1`, …) or `Named or Indexed Rune`, from the parents the rune may sit under; the `branches` note follows the rune's own `childKeys`.
- **Changed:** `runeSetTypeScript` types `stave` as `` `rtIdx${number}` `` for runes that may sit only under indexed parents (previously `string`). Records typed with these interfaces that put a named key in an indexed position no longer compile. Named and mixed placements keep `string`.

## [0.9.5-beta.3] - 2026-12-11

- Added `runetree-utils/boundary`: `validateRune`, `validRune` and `assertRune` check one detached JSON record of an expected Rune, every branch below it included, and return a clean copy (numeric `rune` ids, nothing shared with the input) or core's first failure with the failing node's path. Every record rule comes from core's per-record checks; requires `runetree@0.9.5-beta.3`, which adds identity, metadata and sibling-stave checks to `IRune.validateData`/`validateStruct`. `examples/messages.rtj` is a schema-only RuneSet of message Runes used by the guide and tests.
- Adopted published `runetree@0.9.5-beta.3` (peer and development dependency); release verification pins its registry integrity.
- README: one short example per entry, all built on the RTJ v1 conformance example `bookCatalog.rtj`, replacing the single JSON-to-TypeScript example; the entry table links to them.

## [0.9.5-beta.2] - 2026-12-11

- Updated beta.2 documentation and examples, corrected placeholder failure timing, and aligned package qualification and release verification with core `0.9.5-beta.2` and the beta publication tag.

- `definitionDocumentRecord(definition, rtInfo?)` now gives the encoded record valid record `rtInfo` (compact identity, `name` equal to the `definition` stave) instead of stripping it. The RuneSetDefinition rune tracks record metadata (`dataInfo: true`), and RTJ `rtj-v1-2026-12-10` readers reject such a record without `rtInfo`. The published draft `definition.rtj` fixture carries fixed metadata.
- Adopted published `runetree@0.9.5-beta.2` (peer and development dependency) and the frozen RTJ v1 contract `rtj-v1-2026-12-12`; removed sibling-core builds from CI.
- Fixed `runeSetToJsonSchema` and `placeHolderData`/`placeHolderRune` document envelopes, which read `RUNETREE_SCHEMA[0]`; core `0.9.5-beta.2` exports `RUNETREE_SCHEMA` as a string, so the `$id` became `"h"`. Also fixed in `scripts/check-package.mjs` and `scripts/generate-resources.mjs`.
- `runeSetToJsonSchema` now requires record `rtInfo` on runes with `dataInfo: true` (RTJ v1 requires it in stored files); it was optional, so the exported schema accepted documents core rejects.
- `placeHolderData` and `placeHolderRune` give records of `dataInfo: true` runes fresh compact `rtInfo` named by the stave; generated data previously failed core validation.
- Definitions that core 0.9.3 loaded as "valid but unusable" (empty integer, encoding and unique-capacity domains, enum choices outside their type or other constraints) are now rejected by core at declaration, so `placeHolderValue`, the converters and the definition codec reject them too. An empty general-number `multipleOf` range is still valid but unusable.
- Filter-facade node and diagnostic paths follow core and start with `/`.
- Regenerated the draft definition fixtures: canonical core output omits `version: 1`, so the encoded record omits `definitionVersion`.
- Added manual qualification and npm prerelease workflows that preserve the qualified archive.

## [0.9.4-alpha.1] - 2026-12-07

### Added
- `runetree-utils/errors`: human-readable formatting (`formatRuneTreeError`, `explainRuneTreeError`, `describeRule`, `ruleDocsUrl`, `defaultDocsBaseUrl`, `RULE_MESSAGES`) covering core's `error-rules.json` catalog.
- `runetree-utils/filter-facade`: Result-based field conversion/validation facade (`createFilterFacade`, `defineFilter`, `FilterFacadeError`, `DIAGNOSTIC_LIMITS`) with overlap rejection, atomic field-only `updateKeys`, detached metadata, and bounded `validateAll()` diagnostics.
- `runetree-utils/conversion/to-json-schema`: deterministic JSON Schema export (`2020-12` and `draft-07`) with structured `lossy` reporting, RE2-safe linear patterns, UUID v7 support, and optional `bindRuneSet`.
- `runetree-utils/authoring`: placeholder skeleton and value builders (`placeHolderData`, `placeHolderRune`, `placeHolderValue`) aligned with core `0.9.4-alpha.1` tier 1/tier 2 constraint rules and schema-only documents.
- Per-subpath documentation guides under `docs/`, runnable `examples/filter-facade-email.mjs`, checked-in `contracts/` and `test/fixtures/`, and `prepack` / `prepublishOnly` / `test:pack` lifecycle verification.

### Changed
- Aligned contracts, tests, and package qualification (`scripts/check-package.mjs`) with core `0.9.4-alpha.1` (contradictory field definition rejection, UUID v7, `https://schemas.runetree.dev/rtj/v1/` schema identity, and strict peer-dependency installs with `legacy-peer-deps=false`).
