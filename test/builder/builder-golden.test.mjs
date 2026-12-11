// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {readFileSync} from "node:fs";
import {expect, test} from "vitest";
import {defineRuneSet} from "../../src/builder/index.js";
import {goldenDeclarations} from "./fixtures/builder-golden-declarations.mjs";

const golden = JSON.parse(readFileSync(new URL("./fixtures/builder-golden.json", import.meta.url), "utf8"));

test("golden declarations cover every recorded case", () => {
  expect(Object.keys(goldenDeclarations).sort()).toEqual(Object.keys(golden).sort());
});

test.each(Object.keys(goldenDeclarations))("defineRuneSet canonical output: %s", (key) => {
  const [name, entries] = goldenDeclarations[key],
    {rtInfo, ...rest} = defineRuneSet(name, entries).toRTJ();
  expect(rtInfo.name).toBe(name);
  expect(rest).toEqual(golden[key]);
  expect(JSON.stringify(rest)).toBe(JSON.stringify(golden[key]));
});

test("an empty rune name is rejected as an invalid format", () => {
  expect(() => defineRuneSet("emptyName", [{"": {fields: {title: "str"}}}])).toThrow(/builder\.rune\.format/);
});
