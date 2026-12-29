# Developing RuneTree utilities

## Registry dependencies and contracts

Use pnpm 12.18.0, pinned in package.json, with `pnpm install --frozen-lockfile`. No sibling checkout, core build, core ref, or private-core read token is needed. The lockfile identifies the registry core and its integrity. Utils versions independently of core: the core development pin is an exact published version, and the peer dependency is `^<that version>`. pnpm's release-age exceptions list each core version explicitly, so a just-published core installs during pnpm's age window.

The build uses the public-only snapshots in `contracts/runesets/`. `npm run contract:check` detects generated-binding drift; `npm run contract` regenerates bindings after a deliberate update. Independent digest vectors and draft documents live in `test/fixtures/runesets/`; do not regenerate independent expected hashes from the implementation. See [contract maintenance](../contracts/README.md). `coreLimits.version` in `contracts/runesets/id-registry.json` records the core version whose capacities the registry was checked against; it always equals the core development pin, and tests enforce that.

## Package checks

```sh
npm run verify
npm run test:package
```

`verify` checks types, lint, ordinary tests, builds, and exercises the npm pack lifecycle, including stale-output cleanup and contract-drift rejection. `test:package` builds and qualifies a tarball using isolated npm consumers with strict peer resolution, first without optional peers and then with React and Ajv. It fetches the original registry tarball of the pinned core version and checks its SHA-512 integrity (`CORE_INTEGRITY` in `scripts/release-artifact.mjs`); it never repacks a local core installation. Optional peers and their dependency closure are also downloaded at their installed registry versions and integrity-checked, rather than repacked from node_modules. Consumer installation then uses offline tarballs.

Qualification type-checks the first complete TypeScript/TSX example in each API guide and the README against the installed tarballs, and executes the non-React examples (the error example supplies invalid upload bytes). React rendering is covered separately by SSR and adapter tests. The report records the checked example files. Qualification also covers neutral exports, generated TypeScript, declarations, current error-rule catalog coverage, optional-peer isolation, browser bundles, Chromium/Firefox/WebKit runtime checks, React SSR, JSON Schema import, licenses and client directives. Install browser binaries with `pnpm exec playwright install chromium firefox webkit`; Linux additionally needs their system dependencies. The report and archives are retained under `tmp/package-qualification/`. These checks do not run fixture qualification suites or establish independent-language interoperability.

[Package guide](../README.md).
