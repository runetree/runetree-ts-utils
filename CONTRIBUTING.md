# Contributing to `runetree-utils`

Thank you for your interest in contributing to `runetree-utils`. Please read this page before opening an issue or pull request. This is a limited library supporting off-loaded, or secondary functions of that maybe useful to users of RuneTree. New utility ideas may or not be accepted depending on purpose, functionality, and maintenance. Please reach out with information about any suggested addition before working on a new feature that may or not be accepted. Improvements; finding, diagnoses, or corrections of bugs are always welcome.

## Prerequisites

- **Node.js:** `>= 22.13`
- **Package manager:** `pnpm@12.18.0` (matches `packageManager` in `package.json`; this repository uses `pnpm-lock.yaml` rather than an npm lockfile).

```sh
corepack enable
pnpm install --frozen-lockfile
```

See [docs/development.md](docs/development.md) for registry core pinning, contract regeneration, and package qualification details.

Package installation uses the pinned pnpm version. Package scripts shown with `npm run` also run with `pnpm run`.

## Development workflow

Run the full verification suite before opening a pull request:

```sh
npm run verify
npm run test:package
```

Individual commands:

- `npm run typecheck` — strict TypeScript check (`tsc -p tsconfig.json --noEmit`)
- `npm run lint` — ESLint across `src/`; fails on any problem and changes no files (`npm run lint:fix` applies automatic fixes)
- `npm test` — Vitest suite (`vitest run`)
- `npm run build` — verify checked-in contracts, clean `dist/`, and compile TypeScript
- `npm run test:pack` — verify `prepack` / tarball lifecycle
- `npm run test:package` — full clean-consumer qualification (offline tarball install, strict peer resolution, neutral entry bundle isolation, TypeScript consumer checks, and Playwright browser smoke tests; requires `pnpm exec playwright install chromium firefox webkit`)

## Repository layout and conventions

- One folder per public subpath under `src/<entry>/index.ts` (no root barrel export). Shared internal code lives in `src/shared/`.
- Relative imports inside `src/` use explicit `.js` extensions (`NodeNext` module resolution).
- Line endings are **LF** everywhere, UTF-8, 2-space indent, final newline, no trailing whitespace.
- Every source file must carry the Apache-2.0 SPDX header:
  ```ts
  // SPDX-FileCopyrightText: 2023-2026 Will Rudolph, and Contributors.
  // SPDX-License-Identifier: Apache-2.0
  ```
- Keep neutral entries free of `react`, `ajv`, and Node-only (`node:*`) imports so they remain browser-bundleable without optional peers.
- Do not hand-edit `dist/`, `src/runesets/contract.generated.ts` (regenerate via `npm run contract`), or `node_modules/`.
- Every new public export needs unit tests in `test/` and corresponding documentation under `docs/`. If adding a new subpath entry, register it in `package.json` `exports`, `scripts/check-package.mjs`, `README.md`, and `docs/`.

## License

Any Contributions must be licensed under [Apache-2.0](LICENSE), to be considereed for implemenation/pull request approval.
