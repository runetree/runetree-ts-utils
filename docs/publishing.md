# Build, qualification, and npm alpha release

`runetree-utils@0.9.4-alpha.1` is the initial npm release candidate; it is not declared published by this document. Both peer and development dependencies pin the published **`runetree@0.9.4-alpha.1`** exactly. APIs remain alpha. The [RTJ v1 contract](https://schemas.runetree.dev/spec/rtj/v1/specification.md) is already frozen and hosted independently of these packages.

## Registry dependencies and contracts

Use pnpm 12.18.0, pinned in package.json, with `pnpm install --frozen-lockfile`. No sibling checkout, core build, core ref, or private-core read token is needed. The lockfile identifies the registry core and its integrity. pnpm's release-age exception is limited to this exact newly published core version.

The build uses the public-only snapshots in `contracts/runesets/`. `npm run contract:check` detects generated-binding drift; `npm run contract` regenerates bindings after a deliberate update. Independent digest vectors and draft documents live in `test/fixtures/runesets/`; do not regenerate independent expected hashes from the implementation. See [contract maintenance](../contracts/README.md). The registry's historical `0.9.3` capacity baseline remains provenance, not the supported npm peer range.

## Local release gates

```sh
npm run verify
npm run test:package
```

`verify` checks types, lint, non-corpus tests, builds, and exercises the npm pack lifecycle, including stale-output cleanup and contract-drift rejection. `test:package` builds and qualifies a tarball using isolated npm consumers with strict peer resolution, first without optional peers and then with React and Ajv. It fetches the original published core tarball and checks its pinned SHA-512 integrity; it never repacks a local core installation. Optional peers and their dependency closure are also downloaded at their installed registry versions and integrity-checked, rather than repacked from node_modules. Consumer installation then uses offline tarballs.

Qualification covers neutral exports, generated TypeScript, declarations, current error-rule catalog coverage, optional-peer isolation, browser bundles, Chromium/Firefox/WebKit runtime checks, React SSR, JSON Schema import, licenses and client directives. Install browser binaries with `pnpm exec playwright install chromium firefox webkit`; Linux additionally needs their system dependencies. The report and archives are retained under `tmp/package-qualification/`. These checks do not run corpus suites or establish independent-language interoperability.

`prepack` builds normally; `prepublishOnly` runs the full local gates when publishing from a source directory. Publication of an already-qualified tarball deliberately uses `--ignore-scripts` so it does not rebuild or replace those bytes.

## Hosted qualification

`CI` (`.github/workflows/ci.yml`) accepts manual dispatch and calls from the release workflow. Each matrix job pins npm 11.21.0, installs the registry-pinned core and independently builds and qualifies utils on Linux and Windows with Node 22.13.0 and Node 24. These jobs qualify their own archives; they do not claim every target tested the same byte-identical archive.

Each successful job exports its tested package as `package.tgz`, `identity.json`, and `qualification.json`. Artifact names are `utils-package-<os>-node-<node>`; diagnostics, including npm debug logs, are retained separately. The package identity records its version, SHA-256, SHA-512, and source commit, while the report identifies the published core, host, browsers and consumer checks. Retain release evidence beyond GitHub's 14-day artifact retention.

## Manual release workflow

`npm alpha release` (`.github/workflows/release.yml`) runs all CI matrix jobs first. On main in `runetree/runetree-ts-utils`, it downloads **`utils-package-ubuntu-latest-node-24`**, validates the qualified archive and report, and previews that exact tarball with `npm publish --dry-run`. The verifier accepts the repository object produced by package managers and checks its URL. Actual publishing requires the explicit `publish` input, which defaults to false, and a public repository.

The publication job does not install library dependencies or rebuild. It publishes the same Linux/Node 24-qualified tarball with explicit `alpha`, public access, and provenance. It uses Node 24 and npm 11.21.0. There are no push/tag-triggered publications, automatic Git tags, or npm-token fallback. The obsolete tag-triggered workflow template has been removed.

## First publication and account setup

1. Make the utils source repository public when its content is ready. Create/configure the GitHub `npm` environment, including desired reviewers and main-branch restrictions.
2. Run **npm alpha release** on main with version `0.9.4-alpha.1` and **publish unchecked**. Require the entire run, including the release preview, to succeed before publication.
3. If the npm package does not exist under your ownership, first-package creation needs an authenticated npm account with 2FA. Use the qualified package from that successful run, verify its identity and both checksums, and publish that tarball with explicit `--ignore-scripts --tag alpha --access public`. Do not run npm init again, publish a dummy release, or create/move a release tag before confirming the qualified commit. Local bootstrap publishing does not supply GitHub OIDC provenance. A matching ZIP verification helper can be prepared when the actual successful artifact is available; do not assume an extraction directory name.
4. Independently verify the exact registry version, downloaded archive integrity, dist-tags, and a clean installation with `runetree@0.9.4-alpha.1`. Inspect both alpha and latest: an explicit alpha tag does not guarantee latest is absent on first publication.
5. Create the release tag at the published artifact's source commit only after qualification, as a separate deliberate action. Published versions cannot be reused, and their tags should not move.

After bootstrap, configure npm trusted publishing for owner `runetree`, repository `runetree-ts-utils`, workflow `release.yml`, environment `npm`, with direct npm publish allowed. Ensure the first successful trusted publication occurs within npm's configuration validation window. For later releases, update the package version, qualify a new commit, and explicitly dispatch publishing. The gate currently accepts `0.9.4-alpha.N`; review it before another version line. No token secret is needed.

See [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/). Hosted success, package ownership, environment protections, and the first actual registry release remain external steps; local passing checks do not establish them.
