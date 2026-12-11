// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// A strict TypeScript consumer that imports `runetree` and `runetree-utils/builder` as two packages:
// the builder's rune, field, optionality, enum, inheritance and branch inference must cross the boundary.
import {afterAll, beforeAll, expect, test} from "vitest";
import {spawnSync} from "node:child_process";
import {copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync} from "node:fs";
import {createRequire} from "node:module";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url)),
  require = createRequire(import.meta.url),
  files = ["inferred-adds.mts", "declared-model.mts"],
  tsc = (args) => spawnSync(process.execPath, [require.resolve("typescript/bin/tsc"), ...args],
    {cwd: root, encoding: "utf8", timeout: 90000});
let workspace, compiler, consumer, exact;

beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), "rt-builder-consumer-"));
  const modules = join(workspace, "node_modules"), utilsDir = join(modules, "runetree-utils");
  mkdirSync(utilsDir, {recursive: true});
  writeFileSync(join(workspace, "package.json"), JSON.stringify({name: "builder-consumer", private: true, type: "module"}));
  // One installed core package, shared by the consumer and by runetree-utils' declarations.
  symlinkSync(realpathSync(dirname(require.resolve("runetree/package.json"))), join(modules, "runetree"), "junction");
  copyFileSync(join(root, "package.json"), join(utilsDir, "package.json"));
  compiler = tsc(["-p", join(root, "tsconfig.json"), "--declaration", "--emitDeclarationOnly", "--declarationMap", "false",
    "--outDir", join(utilsDir, "dist")]);
  for (const file of files) {
    copyFileSync(join(root, "test/builder/types", file), join(workspace, file));
  }
  const options = {strict: true, noEmit: true, module: "NodeNext", moduleResolution: "NodeNext", target: "ES2022",
    skipLibCheck: false, types: []};
  writeFileSync(join(workspace, "tsconfig.json"), JSON.stringify({compilerOptions: options, files}));
  writeFileSync(join(workspace, "tsconfig.exact.json"), JSON.stringify({compilerOptions: {...options,
    exactOptionalPropertyTypes: true, noUncheckedIndexedAccess: true}, files}));
  consumer = tsc(["-p", join(workspace, "tsconfig.json")]);
  exact = tsc(["-p", join(workspace, "tsconfig.exact.json")]);
}, 240000);

afterAll(() => {
  if (workspace) {
    rmSync(workspace, {recursive: true, force: true});
  }
});

test("runetree-utils declarations build", () => {
  expect(compiler.error).toBeUndefined();
  expect(compiler.status, compiler.stdout + compiler.stderr).toBe(0);
});

test("a strict consumer keeps the builder's inference and rejects invalid declarations", () => {
  expect(consumer.error).toBeUndefined();
  expect(consumer.status, consumer.stdout + consumer.stderr).toBe(0);
});

test("the same contracts hold with exactOptionalPropertyTypes and noUncheckedIndexedAccess", () => {
  expect(exact.error).toBeUndefined();
  expect(exact.status, exact.stdout + exact.stderr).toBe(0);
});
