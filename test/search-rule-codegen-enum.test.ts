// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from "vitest";
import {RUNE_SET_SCHEMA, createInfoJD, tryCreateRuneSet} from "runetree";
import {defineRuneSet} from "../src/builder/index.js";
import {runeSetTypeScript} from "../src/codegen/index.js";
import {searchRunes} from "../src/search/index.js";

describe("searchRunes by structural rule", () => {
  const runes = defineRuneSet("ruleSearch", [
    {board: {rule: "list", branches: ["card", "cover"], fields: {title: "str"}}},
    {card: {parents: ["board"], fields: {title: "str"}}},
    {cover: {rule: "req_single", parents: ["board"], fields: {url: "str"}}}
  ]);

  it("returns the runes whose preset matches, and none for an unused preset", () => {
    expect(searchRunes(runes, {rule: "list"}).map((rune) => rune.name)).toEqual(["board"]);
    expect(searchRunes(runes, {rule: "req_single"}).map((rune) => rune.name)).toEqual(["cover"]);
    expect(searchRunes(runes, {rule: "req_list"})).toEqual([]);
  });
});

describe("codegen literal unions for int32", () => {
  const runeSet = tryCreateRuneSet({
    $id: RUNE_SET_SCHEMA, rtInfo: createInfoJD("int32Enum"),
    fields: [{id: 2, key: "level", type: "int32", required: true, constraint: {enum: [1, 2, 3]}}],
    runes: [{id: 1, name: "setting", fields: [2]}]
  }).unwrap();

  it("emits the enum values of an int32 field as a literal union", () => {
    expect(runeSetTypeScript(runeSet)).toMatch(/level: 1 \| 2 \| 3;/);
  });
});
