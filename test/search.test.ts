// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, it, expect} from 'vitest';

import {createInfoJD, tryCreateRuneTree, type IRuneTree} from "runetree";
import {dataByField, dataByRune, searchFields, searchRunes} from "../src/search/index.js";

function buildTree(): IRuneTree {
  const result = tryCreateRuneTree({
    rtInfo: createInfoJD("search_check.rtj"),
    runeSet: {$id: "https://schemas.runetree.dev/rtj/v1/rune-set-schema.json",
      rtInfo: createInfoJD("search_set"),
      fields: [
        {id: 2, key: "title", type: "str", required: true},
        {id: 3, key: "note", type: "str"},
        {id: 4, key: "count", type: "safe-int"}
      ],
      runes: [
        {id: 1, name: "page", fields: [2, 4], parentIds: [0], childIds: [2], props: {kind: "page"}},
        {id: 2, name: "article", fields: [2, 3], parentIds: [1], props: {kind: "article"}, maxCount: 1}
      ]
    },
    data: [{rune: 1, stave: "page_one", title: "Title", branches: [{rune: 2, stave: "article_one", title: "A"}]}]
  });
  if (!result.ok) {
    throw result.error;
  }
  return result.value;
}

describe("searchRunes", () => {
  const set = buildTree().runeSet,
    names = (query: Parameters<typeof searchRunes>[1]) => searchRunes(set, query).map((rune) => rune.name);

  it("lets the first recognized criterion win", () => {
    expect(names({id: 1, name: "article"})).toEqual(["page"]);
    expect(names({name: "article"})).toEqual(["article"]);
    expect(names({id: 99})).toEqual([]);
  });

  it("matches by rule and by relationships, keeping duplicate matches", () => {
    expect(names({maxCount: 1})).toEqual(["article"]);
    expect(names({parentIds: [0, 0]})).toEqual(["page", "page"]);
    expect(names({childIds: [2]})).toEqual(["page"]);
    expect(names({fields: [3]})).toEqual(["article"]);
    expect(names({fields: [2]})).toEqual(["page", "article"]);
  });

  it("matches props as a subset, or exactly with checkData", () => {
    expect(names({props: {kind: "page"}})).toEqual(["page"]);
    expect(names({props: {}})).toEqual(["page", "article"]);
    expect(names({props: {}, checkData: true})).toEqual([]);
  });

  it("returns nothing for empty or unrecognized criteria", () => {
    expect(names({})).toEqual([]);
    expect(names({parentIds: []})).toEqual([]);
  });
});

describe("searchFields", () => {
  const set = buildTree().runeSet,
    keys = (query: Parameters<typeof searchFields>[1]) => searchFields(set, query).map((field) => field.key);

  it("matches by id, key, type and required", () => {
    expect(keys({id: 3})).toEqual(["note"]);
    expect(keys({key: "title"})).toEqual(["title"]);
    expect(keys({type: "str"})).toEqual(expect.arrayContaining(["title", "note"]));
    expect(keys({required: false})).toEqual(expect.arrayContaining(["note", "count"]));
    expect(keys({required: false})).not.toContain("title");
    expect(keys({})).toEqual([]);
  });
});

describe("data queries", () => {
  const tree = buildTree(),
    staves = (nodes: {stave: string}[]) => nodes.map((node) => node.stave);

  it("traverse roots and descendants", () => {
    expect(staves(dataByRune(tree, {name: "article"}))).toEqual(["article_one"]);
    expect(staves(dataByField(tree, {key: "title"}))).toEqual(["page_one", "article_one"]);
  });

  it("start from a data path", () => {
    expect(staves(dataByRune(tree, {name: "article"}, "/page_one"))).toEqual(["article_one"]);
    expect(dataByRune(tree, {name: "article"}, "/missing")).toEqual([]);
  });

  it("treat field presence as declared, not populated", () => {
    expect(staves(dataByField(tree, {key: "note"}))).toEqual(["article_one"]);
    expect(staves(dataByField(tree, {key: "count"}))).toEqual(["page_one"]);
  });

  it("apply checkData to relationship and field criteria", () => {
    expect(staves(dataByRune(tree, {parentIds: [1], checkData: true}))).toEqual(["article_one"]);
    expect(staves(dataByRune(tree, {childIds: [2], checkData: true}))).toEqual(["page_one"]);
    expect(staves(dataByRune(tree, {fields: [3], checkData: true}))).toEqual([]);
    expect(staves(dataByRune(tree, {fields: [2], checkData: true}))).toEqual(["page_one", "article_one"]);
  });
});
