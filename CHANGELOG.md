# Changelog

All notable changes to `runetree-utils` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- Pinned peer and development dependencies to published `runetree@0.9.4-alpha.1`; removed sibling-core builds from CI.
- Added manual qualification and npm alpha release workflows that preserve the qualified archive.

## Initial alpha candidate: 0.9.4-alpha.1 (not yet published)

### Added
- `runetree-utils/errors`: human-readable formatting (`formatRuneTreeError`, `explainRuneTreeError`, `describeRule`, `ruleDocsUrl`, `defaultDocsBaseUrl`, `RULE_MESSAGES`) covering core's `error-rules.json` catalog.
- `runetree-utils/filter-facade`: Result-based field conversion/validation facade (`createFilterFacade`, `defineFilter`, `FilterFacadeError`, `DIAGNOSTIC_LIMITS`) with overlap rejection, atomic field-only `updateKeys`, detached metadata, and bounded `validateAll()` diagnostics.
- `runetree-utils/conversion/to-json-schema`: deterministic JSON Schema export (`2020-12` and `draft-07`) with structured `lossy` reporting, RE2-safe linear patterns, UUID v7 support, and optional `bindRuneSet`.
- `runetree-utils/authoring`: placeholder skeleton and value builders (`placeHolderData`, `placeHolderRune`, `placeHolderValue`) aligned with core `0.9.4-alpha.1` tier 1/tier 2 constraint rules and schema-only documents.
- Per-subpath documentation guides under `docs/`, runnable `examples/filter-facade-email.mjs`, checked-in `contracts/` and `test/fixtures/`, and `prepack` / `prepublishOnly` / `test:pack` lifecycle verification.

### Changed
- Aligned contracts, tests, and package qualification (`scripts/check-package.mjs`) with core `0.9.4-alpha.1` (contradictory field definition rejection, UUID v7, `https://schemas.runetree.dev/rtj/v1/` schema identity, and strict peer-dependency installs with `legacy-peer-deps=false`).
