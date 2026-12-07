# Build and package qualification

The build uses checked-in contracts and test fixtures. The local `runetree` file dependency is intentionally retained; replace it with the intended published peer range before a public release.

The RTJ v1 file contract is frozen locally as `rtj-v1-2026-12-07` in [public-schemas](https://github.com/runetree/public-schemas); core bundles its reviewed schema bytes for offline use. APIs remain alpha and publication remains separate. The definition-vocabulary snapshots described below have a separate maintenance contract; the RTJ freeze does not transfer their ownership or qualify another artifact.

## Install a consistent local core

Development installs use pnpm 12.18.0, pinned in `package.json` and the lockfile:

```sh
pnpm install --frozen-lockfile
```

Build the sibling `runetree-ts` first. Its manifest, compiled runtime, schemas, and `error-rules.json` must come from the same build. If it was rebuilt after installing this package, refresh the copied file dependency:

```sh
pnpm update runetree --offline --ignore-scripts
```

This preserves the local dependency locator. Do not manually edit `node_modules`. This repository has no npm lockfile; use pnpm for installation and the npm commands below for qualification.

## Versioned contracts and fixtures

`contracts/runesets/` contains the contract JSON used to generate `src/runesets/contract.generated.ts`. Tests load independent digest vectors and draft documents from `test/fixtures/runesets/`. No build or test reads an undocumented sibling schema directory.

- `npm run contract:check` checks generated bindings without changing them.
- `npm run contract` regenerates bindings after a deliberate snapshot update.
- `npm run resources` regenerates draft fixture documents from a successful build.

See [contract maintenance](../contracts/README.md) for provenance and update policy. Independent expected digest vectors must not be regenerated from the implementation under test.

The definition registry's 0.9.3 version records the format/capacity baseline. Compatibility checks allow patch/prerelease labels within the 0.9 line, verify core capacities, and test actual behavior. The packed consumer must expose the same runtime version as the installed development core.

## Release gates

```sh
npm run verify
npm run test:package
```

`verify` runs type checking, lint, all tests, a build, and `test:pack`. The build checks contract drift before cleaning output, then emits JavaScript and declarations.

`test:pack` uses an isolated source copy to exercise the real npm pack lifecycle. It verifies current exports and documentation are packed, stale compiled files are removed, and contract drift prevents an artifact from being produced or replaced.

The `prepack` lifecycle runs a build for ordinary `npm pack` and `npm publish`. The `prepublishOnly` gate runs full verification and package qualification. Deliberately bypassing npm lifecycle scripts also bypasses those gates.

The package includes `dist`, `src`, `docs`, `examples`, README, and license files. Package checks require every declared runtime and declaration export target to exist in the tarball.

## What package qualification exercises

`test:package` packs this library and the installed core, records their SHA-256 hashes, and creates an isolated consumer outside the checkout. It uses real offline npm installs with strict peer resolution enabled, first without optional peers and then with React, Ajv, and their installed dependencies.

For the retained `file:` core peer, it recreates the relative directory locator inside the temporary fixture from the core tarball and installs with `--install-links=true`. The tested installation contains copied package files rather than development symlinks. No peer version in the library manifest is rewritten and no fixed artifact hash is assumed.

Checks cover:

- Neutral entry imports and declarations without React or Ajv, including the error-formatting entry.
- Export boundaries, generated TypeScript, and current core error-rule catalog coverage.
- Browser bundles without optional peer leaks.
- Chromium, Firefox, and WebKit runtime smoke checks.
- React SSR, JSON Schema import, declarations with optional peers, license headers, and preserved React client directives.

Install Playwright's browser binaries before full qualification:

```sh
npm exec playwright install chromium firefox webkit
```

Linux CI also needs Playwright's system dependencies. Qualification does not download packages from the registry; its optional-peer tarballs come from the installed development versions. The report and tarballs are written under `tmp/package-qualification/`; the latest report is `report.json`. Failures stop the command.

## Continuous integration

The [GitHub Actions workflow](https://github.com/runetree/runetree-ts-utils/blob/main/.github/workflows/ci.yml) currently runs only on manual dispatch while hosted CI is deferred. Its matrix covers Linux and Windows with exact Node **22.13.0** (the declared minimum) and Node **24.x**.

Each job checks out this repository as `runetree-ts-utils/` and `runetree/runetree-ts` as the adjacent `runetree-ts/`. It installs and builds core before the utility install, so `file:../runetree-ts` remains unchanged and includes current compiled resources. Both installs use frozen pnpm lockfiles. Jobs install Chromium, Firefox, and WebKit plus required system dependencies, then run `npm run verify` and `npm run test:package`. The logs record Node/npm/pnpm versions and the resolved core commit. Qualification reports and package tarballs are retained as artifacts for 14 days, including available evidence from failed jobs.

Core defaults to `main`. Set the repository Actions variable `RUNETREE_CORE_REF` to a compatible commit or tag to pin it; the manual workflow's `core_ref` input can override that for a trial run. Ensure core's corresponding source and lockfile changes are pushed before relying on a run: CI cannot use uncommitted files in your local core checkout.

If the core repository is private, add the Actions secret `RUNETREE_CORE_READ_TOKEN` with read access to that repository. Otherwise checkout uses the job token. Dispatch private-core qualification from a trusted branch. The workflow does not publish packages.

## Boundaries that remain

Automatic npm publishing is disabled. The future release workflow is retained as `.github/workflow-templates/release.yml.disabled`, outside the active workflow directory. Before enabling it, review published dependency ranges, the explicit alpha dist-tag, the publishing toolchain, and release gates. CI is manual-only while hosted automation is deferred. Private GitHub pushes do not trigger it.

The local core locator supports the unpublished sibling core. A registry release still needs a tested published peer range. The workflow defines minimum-version and cross-platform coverage; a successful hosted run is needed to establish those results.

Documented API limitations remain: search criterion precedence, code generation's recursive-graph restriction, conversion losses, and raw tree writes bypassing field filters. These changes repair build and packaging behavior; they do not change those APIs.
