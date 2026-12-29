// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from "vitest";
import {RUNETREE_SCHEMA, RUNE_SET_SCHEMA, createInfoJD, tryCreateRuneTree, type IRuneTree, type RuneSetJD, type RuneTreeJD} from "runetree";
import {ContractError, runeSetToJsonSchema, type RuneSetJsonSchemaOptions} from "../src/conversion/to-json-schema/index.js";
import {rulesCanonical, rulesDigest} from "../src/runesets/rules-digest.js";
import {dataByField, dataByRune, searchFields, searchRunes} from "../src/search/index.js";

function refusal(action: () => unknown): ContractError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(ContractError);
    return <ContractError>error;
  }
  throw new Error("Expected a ContractError.");
}

function runeSet(): RuneSetJD {
  return {
    $id: RUNE_SET_SCHEMA,
    rtInfo: createInfoJD("ExportPaths"),
    fields: [
      {id: 2, key: "title", type: "str", required: true},
      {id: 3, key: "count", type: "safe-int"}
    ],
    runes: [
      {id: 1, name: "page", fields: [2], childIds: [2, 3], props: {kind: "page", level: 1}},
      {id: 2, name: "item", parentIds: [1], fields: [3], maxCount: 2},
      {id: 3, name: "special", parentIds: [1], extendIds: [2], fields: [3], props: {kind: "special"}}
    ]
  };
}

describe("rules digest projection", () => {
  it("normalises aliases, defaults and order", () => {
    const aliased = runeSet();
    aliased.fields[1] = {id: 3, key: "count", type: <never>"integer", constraint: {uniqueItems: false}};
    const canonical = JSON.parse(rulesCanonical(aliased));
    expect(canonical.fields[1]).toEqual({id: 3, key: "count", required: false, type: "int32"});
    expect(canonical.runes[1].parentIds).toEqual([1]);
    expect(rulesDigest(aliased)).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each<[string, (definition: Record<string, any>) => void, ContractError["code"]]>([
    ["an unknown root member", (d) => { d["extra"] = 1; }, "UNKNOWN_MEMBER"],
    ["non-array fields", (d) => { d["fields"] = {}; }, "MALFORMED"],
    ["an unknown field member", (d) => { d["fields"][0].extra = 1; }, "UNKNOWN_MEMBER"],
    ["a field id outside the slots", (d) => { d["fields"][0].id = 1; }, "INVALID_VALUE"],
    ["a non-string field key", (d) => { d["fields"][0].key = 2; }, "INVALID_VALUE"],
    ["a non-boolean required", (d) => { d["fields"][0].required = 1; }, "INVALID_VALUE"],
    ["a non-string type", (d) => { d["fields"][0].type = 5; }, "UNKNOWN_TYPE"],
    ["an unknown type", (d) => { d["fields"][0].type = "matrix"; }, "UNKNOWN_TYPE"],
    ["a system field type", (d) => { d["fields"][0].type = "key"; }, "UNKNOWN_TYPE"],
    ["an unknown constraint keyword", (d) => { d["fields"][0].constraint = {pattern: "x"}; }, "UNKNOWN_MEMBER"],
    ["a non-finite constraint", (d) => { d["fields"][1].constraint = {minimum: Number.NaN}; }, "INVALID_VALUE"],
    ["a non-boolean uniqueItems", (d) => { d["fields"][1].constraint = {uniqueItems: "yes"}; }, "INVALID_VALUE"],
    ["a non-array enum", (d) => { d["fields"][0].constraint = {enum: "a"}; }, "MALFORMED"],
    ["a non-primitive const", (d) => { d["fields"][0].constraint = {const: {}}; }, "INVALID_VALUE"],
    ["a repeated field id", (d) => { d["fields"][1].id = 2; }, "DUPLICATE_ID"],
    ["an unknown rune member", (d) => { d["runes"][0].extra = 1; }, "UNKNOWN_MEMBER"],
    ["a non-string rune name", (d) => { d["runes"][0].name = 1; }, "INVALID_VALUE"],
    ["bad childKeys", (d) => { d["runes"][0].childKeys = "sorted"; }, "INVALID_VALUE"],
    ["a non-boolean dataInfo", (d) => { d["runes"][0].dataInfo = "yes"; }, "INVALID_VALUE"],
    ["a non-array id list", (d) => { d["runes"][0].childIds = 2; }, "MALFORMED"],
    ["a negative count", (d) => { d["runes"][1].maxCount = -1; }, "INVALID_VALUE"],
    ["a reserved prop name", (d) => { d["runes"][0].props = JSON.parse('{"__proto__": 1}'); }, "UNKNOWN_MEMBER"],
    ["an undefined prop", (d) => { d["runes"][0].props = {a: undefined}; }, "INVALID_VALUE"],
    ["a repeated rune id", (d) => { d["runes"][1].id = 1; }, "DUPLICATE_ID"]
  ])("rejects %s", (_name, mutate, code) => {
    const definition = <Record<string, any>>runeSet();
    mutate(definition);
    expect(refusal(() => rulesDigest(definition)).code).toBe(code);
  });
});

describe("JSON Schema export options", () => {
  it.each<[string, unknown, ContractError["code"]]>([
    ["an unknown option", {colour: "red"}, "UNKNOWN_MEMBER"],
    ["an unknown draft", {draft: "draft-04"}, "INVALID_VALUE"],
    ["an unknown target", {target: "fields"}, "INVALID_VALUE"],
    ["a non-boolean annotations flag", {annotations: "yes"}, "INVALID_VALUE"],
    ["a non-boolean bindRuneSet flag", {bindRuneSet: 1}, "INVALID_VALUE"],
    ["rootRune on a document target", {rootRune: "page"}, "INVALID_VALUE"],
    ["a rootRune that is not an id or name", {target: "records", rootRune: true}, "INVALID_VALUE"],
    ["the system root as rootRune", {target: "records", rootRune: 0}, "INVALID_VALUE"],
    ["an unknown rootRune", {target: "records", rootRune: "missing"}, "INVALID_VALUE"],
    ["a relative id", {id: "schemas/page.json"}, "INVALID_VALUE"],
    ["an unparseable id", {id: "http://[bad"}, "INVALID_VALUE"]
  ])("rejects %s", (_name, options, code) => {
    expect(refusal(() => runeSetToJsonSchema(runeSet(), <RuneSetJsonSchemaOptions>options)).code).toBe(code);
  });

  it("rejects input that is not a rune set", () => {
    expect(refusal(() => runeSetToJsonSchema(<RuneSetJD><unknown>"page")).code).toBe("MALFORMED");
  });

  it("lists every root rune for records without rootRune and omits annotations when asked", () => {
    const exported = runeSetToJsonSchema(runeSet(), {target: "records", annotations: false, id: "https://example.com/page.json"});
    expect(exported.schema["anyOf"]).toEqual([{$ref: "#/$defs/r1_page"}]);
    expect(exported.schema["$id"]).toBe("https://example.com/page.json");
    expect(Object.hasOwn(exported.schema, "x-runetree-rulesDigest")).toBe(false);
  });
});

function tree(): IRuneTree {
  const document: RuneTreeJD = {
    $id: RUNETREE_SCHEMA,
    rtInfo: createInfoJD("search_paths.rtj"),
    runeSet: runeSet(),
    data: [{rune: 1, stave: "page_one", title: "T", branches: [
      {rune: 2, stave: "item_one", count: 4},
      {rune: 3, stave: "special_one"}
    ]}]
  };
  const built = tryCreateRuneTree(document);
  if (!built.ok) {
    throw built.error;
  }
  return <IRuneTree><unknown>built.value;
}

describe("search criteria", () => {
  const set = tree().runeSet,
    names = (query: Parameters<typeof searchRunes>[1]) => searchRunes(set, query).map((rune) => rune.name);

  it("matches by name miss, count, inheritance and exact props", () => {
    expect(names({name: "missing"})).toEqual([]);
    expect(names({maxCount: 2})).toEqual(["item"]);
    expect(names({childKeys: "named", minCount: 0, maxCount: 0})).toEqual(["page", "special"]);
    expect(names({extendIds: [2]})).toEqual(["special"]);
    expect(names({props: {kind: "special"}, checkData: true})).toEqual(["special"]);
    expect(names({props: {kind: "page"}, checkData: true})).toEqual([]);
    expect(names({props: {kind: "page"}})).toEqual(["page"]);
  });

  it("returns nothing for missing field ids and keys", () => {
    expect(searchFields(set, {id: 99})).toEqual([]);
    expect(searchFields(set, {key: "missing"})).toEqual([]);
    expect(searchFields(set, {type: ""})).toEqual([]);
  });

  it("checks node field values and starts nowhere for an unknown path", () => {
    const data = tree();
    expect(dataByRune(data, {fields: [3], checkData: true}).map((node) => node.stave)).toEqual(["item_one"]);
    expect(dataByRune(data, {name: "page"}, "/missing")).toEqual([]);
    expect(dataByRune(data, {name: "item"}, "/page_one").map((node) => node.stave)).toEqual(["item_one"]);
    expect(dataByField(data, {key: "count"}).map((node) => node.stave)).toEqual(["item_one", "special_one"]);
  });
});
