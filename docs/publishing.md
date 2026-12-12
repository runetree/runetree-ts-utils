# Build, qualification, and npm beta release

This checkout targets `runetree-utils@0.9.6`. `runetree-utils` releases in lockstep with core `runetree`: both use the same version, the development dependency pins that exact core version, and the peer dependency is the range `^0.9.6`. It adopts the frozen [RTJ v1 contract](https://schemas.runetree.dev/spec/rtj/v1/specification.md) `rtj-v1-2026-12-12`. These docs describe the `0.9.6` APIs and tooling; they do not establish that it has been published. Historical release evidence below applies only to its original artifacts.

## Published betas

Both betas were published by hand with the package owner's npm account; they do not claim GitHub Actions publishing provenance. Their peer dependency pinned the exact core version. Neither has a Git release tag yet.

| Version | Published (UTC) | Core peer | Archive SHA-256 | Integrity |
| --- | --- | --- | --- | --- |
| [`0.9.5-beta.3`](https://www.npmjs.com/package/runetree-utils/v/0.9.5-beta.3) | 2026-12-12 06:51:32 | `0.9.5-beta.3` | `9d07687d615a5db0900438342a24fcb517613c916bf4e4c801fa3e8026c4bb1d` | `sha512-HHW6h2qDaQUV3hmwfZYf9//N+QTAOk6eGVhijOw0wGnq48I92V9b9qkhf/L6e3MVtq44mo2iie6K9AK4Ad8aIQ==` |
| [`0.9.5-beta.2`](https://www.npmjs.com/package/runetree-utils/v/0.9.5-beta.2) | 2026-12-11 05:23:20 | `0.9.5-beta.2` | `70ad5a990eaa13e93c576eacabcab7db159fc12dd5e95238aa94e57294717c41` | `sha512-U4vyIASGIddfBLhBSnceU5yUIoH46uBSoQKsHd+XtKTAOM/4988P2s8ON4/iZjDoEc8gSMK8BhCWY8r8yo2+mg==` |

Registry check on 2026-12-12: both downloaded tarballs match the integrity above; dist-tags **`beta` and `latest` → `0.9.5-beta.3`, `alpha` → `0.9.4-alpha.1`**.

## Historical initial release: 0.9.4-alpha.1

- [Published npm package](https://www.npmjs.com/package/runetree-utils/v/0.9.4-alpha.1).
- Source commit: `c5f797002ccee5dc2cf4e1c03ee039bf800af13948ffd5292f3d5354ec6c5086`.
- [Successful qualification and publication preview](https://github.com/runetree/runetree-ts-utils/actions/runs/47928908604): all four platform/Node jobs passed; workflow publication was skipped.
- Archive SHA-256: `ff965fe39b99087bbf60993082dbfcd6c06a2eb1b3358f940a82746407d9c207`.
- Archive integrity: `sha512-N4C5aHOUFsHj/lVLzrkDdoO2RlK2Zzar4z00ZDItmJPtWsKeYbOVAggivXDSOQufTJqGHbAZvHSoawdhdOvIhw==`.

The first publication used the downloaded Linux/Node 24-qualified tarball and npm account authentication. Independent verification downloaded the npm tarball and confirmed its SHA-256 and SHA-512 match the qualified artifact. Registry metadata and the packed manifest both pin the core peer to `0.9.4-alpha.1`; the development pin matches. This manual bootstrap did not exercise OIDC publication and does not claim GitHub Actions publishing provenance.

At the initial release verification, both `alpha` and `latest` pointed to `0.9.4-alpha.1`. That observation does not describe current dist-tags. Use explicit versions to reproduce that historical release:

```sh
npm install runetree@0.9.4-alpha.1 runetree-utils@0.9.4-alpha.1
```

Initial package creation is complete. Do not republish this version. The corresponding Git tag is `v0.9.4-alpha.1` and must point to the source commit above; tag creation/push is a separate action and is not performed by this documentation update. Once created, preserve its target even when documentation or tooling advances.

## Registry dependencies and contracts

Use pnpm 12.18.0, pinned in package.json, with `pnpm install --frozen-lockfile`. No sibling checkout, core build, core ref, or private-core read token is needed. The lockfile identifies the registry core and its integrity. The core development pin is the exact version being released, and the peer dependency is `^<version>`. pnpm's release-age exceptions list each core version explicitly, so a just-published core installs during pnpm's age window; `npm run version:set` adds the new version.

The build uses the public-only snapshots in `contracts/runesets/`. `npm run contract:check` detects generated-binding drift; `npm run contract` regenerates bindings after a deliberate update. Independent digest vectors and draft documents live in `test/fixtures/runesets/`; do not regenerate independent expected hashes from the implementation. See [contract maintenance](../contracts/README.md). `coreLimits.version` in `contracts/runesets/id-registry.json` records the core version whose capacities the registry was checked against; it always equals the core development pin, and tests enforce that.

## Local release gates

```sh
npm run verify
npm run test:package
```

`verify` checks types, lint, non-corpus tests, builds, and exercises the npm pack lifecycle, including stale-output cleanup and contract-drift rejection. `test:package` builds and qualifies a tarball using isolated npm consumers with strict peer resolution, first without optional peers and then with React and Ajv. It fetches the original registry tarball of the pinned core version and checks its SHA-512 integrity (`CORE_INTEGRITY` in `scripts/release-artifact.mjs`); it never repacks a local core installation. Optional peers and their dependency closure are also downloaded at their installed registry versions and integrity-checked, rather than repacked from node_modules. Consumer installation then uses offline tarballs.

Qualification type-checks the first complete TypeScript/TSX example in each API guide and the README against the installed tarballs, and executes the non-React examples (the error example supplies invalid upload bytes). React rendering is covered separately by SSR and adapter tests. The report records the checked example files. Qualification also covers neutral exports, generated TypeScript, declarations, current error-rule catalog coverage, optional-peer isolation, browser bundles, Chromium/Firefox/WebKit runtime checks, React SSR, JSON Schema import, licenses and client directives. Install browser binaries with `pnpm exec playwright install chromium firefox webkit`; Linux additionally needs their system dependencies. The report and archives are retained under `tmp/package-qualification/`. These checks do not run corpus suites or establish independent-language interoperability.

`prepack` builds normally; `prepublishOnly` runs the full local gates when publishing from a source directory. Publication of an already-qualified tarball deliberately uses `--ignore-scripts` so it does not rebuild or replace those bytes.

## Hosted qualification

`CI` (`.github/workflows/ci.yml`) accepts manual dispatch and calls from the release workflow. Each matrix job pins npm 11.21.0, installs the registry-pinned core and independently builds and qualifies utils on Linux and Windows with Node 22.13.0 and Node 24. These jobs qualify their own archives; they do not claim every target tested the same byte-identical archive.

Each successful job exports its tested package as `package.tgz`, `identity.json`, and `qualification.json`. Artifact names are `utils-package-<os>-node-<node>`; diagnostics, including npm debug logs, are retained separately. The package identity records its version, SHA-256, SHA-512, and source commit, while the report identifies the published core, host, browsers and consumer checks. Retain release evidence beyond GitHub's 14-day artifact retention.

## Manual release workflow

`npm release` (`.github/workflows/release.yml`) runs all CI matrix jobs first. On main in `runetree/runetree-ts-utils`, it downloads **`utils-package-ubuntu-latest-node-24`**, validates the qualified archive and report, and previews that exact tarball with `npm publish --dry-run`. The verifier accepts the repository object produced by package managers and checks its URL. Actual publishing requires the explicit `publish` input, which defaults to false, and a public repository.

The publication job does not install library dependencies or rebuild. When explicitly enabled and trusted publishing is configured, it publishes the same Linux/Node 24-qualified tarball with the dist-tag chosen by the `channel` input (default `beta`), public access, and provenance, then points `latest` at a beta release. It uses Node 24 and npm 11.21.0. There are no push/tag-triggered publications, automatic Git tags, or npm-token fallback. The obsolete tag-triggered workflow template has been removed.

## Subsequent releases and trusted publishing

Trusted publishing was not exercised by the initial manual release. Configure npm trusted publishing for owner `runetree`, repository `runetree-ts-utils`, workflow `release.yml`, environment `npm`, with direct npm publish allowed. Confirm the desired GitHub environment reviewers and main-branch restrictions. No npm token secret is needed. Create the trusted-publisher configuration when ready to complete its first successful publish within npm's validation window.

For a subsequent beta:

1. Publish core `runetree` at the new version first. Then run `npm run version:set -- <version> --changelog [YYYY-MM-DD]`: it sets the utils version, the exact core development pin, the `^<version>` peer range, `coreLimits.version` (and regenerates the bindings), `CORE_INTEGRITY` from the published core archive, the workflow default and the pnpm release-age exception, and moves the `Unreleased` changelog entries under the new version. It refuses to run until that core version is on npm. Run `pnpm install` and commit the lockfile. The release gate requires the utils version to equal the core pin.
2. Commit and push the intended source to main, then run **npm release** for the new version with **publish unchecked**. Require all qualification jobs, archive verification and publication preview to pass.
3. After trusted publishing is configured, explicitly dispatch with **publish checked**. This run qualifies and publishes its own exact archive; do not dispatch publication for an existing version.
4. Independently compare the downloaded npm archive with that run's qualified identity, check core dependencies and dist-tags, and verify a clean installation. Preserve the matching archive and evidence beyond Actions retention.
5. Create the Git release tag at the successfully published artifact's source commit as a separate deliberate action. Do not move tags belonging to published versions.

Keep the explicit beta publication tag until adopting a deliberate stable-release policy; `latest` follows the beta, as for core. Beta releases use plain version numbers from `0.9.6`. Restrict token-based publishing after trusted publishing is working.

See [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/). Future hosted runs, trusted-publisher authorization and registry results must be confirmed for each release; the successful initial release does not establish those future outcomes.
