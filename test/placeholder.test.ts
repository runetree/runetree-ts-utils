// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from "vitest";
import {
  RUNETREE_SCHEMA,
  RUNE_SET_SCHEMA,
  createInfoJD,
  exportSchemaDocument,
  isInfo,
  tryCreatePortableRuneTree,
  tryCreateRuneSet,
  tryCreateRuneTree,
  tryExtractSchemaDocument,
  tryInstantiateDataDocument,
  tryLoadSchemaDocument,
  type IRuneSet,
  type RuneFieldJD,
  type RuneJD,
  type RuneSetJD
} from "runetree";
import {defineRuneSet} from "../src/builder/index.js";
import {
  ContractError,
  placeHolderData,
  placeHolderRune,
  placeHolderValue,
  type PlaceHolderOptions
} from "../src/authoring/index.js";

const UUID_NIL = "00000000-0000-0000-0000-000000000000";
const UUID_V7_SAMPLE = "017f22e2-79b0-7cc3-98c4-dc0c0c07398f";
const UUID_V7_UPPER = "017F22E2-79B0-7CC3-98C4-DC0C0C07398F";
const UUID_V7_MIXED = "017f22E2-79b0-7Cc3-98C4-dc0c0C07398f";
const UUID_V4 = "550e8400-e29b-41d4-a716-446655440000";

function makeRuneSet(name: string, fields: RuneFieldJD[], runes: RuneJD[]): RuneSetJD {
  return {
    $id: RUNE_SET_SCHEMA,
    rtInfo: createInfoJD(name),
    fields,
    runes
  };
}

function makeSchemaDoc(runeSet: IRuneSet | RuneSetJD) {
  const rs = "toRTJ" in runeSet ? runeSet.toRTJ() : runeSet;
  const loaded = tryLoadSchemaDocument({
    $id: RUNETREE_SCHEMA,
    rtInfo: createInfoJD("schema.rtj"),
    runeSet: rs,
    data: []
  });
  if (!loaded.ok) {
    throw loaded.error;
  }
  return loaded.value;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const entry of Object.values(value)) {
      deepFreeze(entry);
    }
  }
  return value;
}

function expectContractError(fn: () => unknown, code?: ContractError["code"]): ContractError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ContractError);
    const err = error as ContractError;
    if (code !== undefined) {
      expect(err.code).toBe(code);
    }
    return err;
  }
  throw new Error("Expected ContractError to be thrown.");
}

describe("schema-only core 0.9.3 checks", () => {
  it("supports schema-only load, extract, export, and instantiation with placeHolderData", () => {
    const rs = defineRuneSet("required_books", [
      {book: {rule: "req", fields: {title: "string"}}}
    ]);
    const envelope = {
      $id: RUNETREE_SCHEMA,
      rtInfo: createInfoJD("books.rtj"),
      runeSet: rs.toRTJ(),
      data: []
    };

    // Ordinary data load rejects empty data when a root rune is required.
    expect(tryCreateRuneTree(envelope).ok).toBe(false);

    // Schema-only load accepts empty data and rejects nonempty data.
    const schema = tryLoadSchemaDocument(envelope);
    expect(schema.ok).toBe(true);
    if (!schema.ok) {
      return;
    }

    const generated = placeHolderData(rs);
    expect(tryLoadSchemaDocument({...envelope, data: generated.value}).ok).toBe(false);

    // Instantiation fails on empty data, succeeds with placeHolderData output.
    expect(tryInstantiateDataDocument(schema.value, []).ok).toBe(false);
    const tree = tryInstantiateDataDocument(schema.value, generated.value);
    expect(tree.ok).toBe(true);
    if (!tree.ok) {
      return;
    }

    // Schema extraction and export round-trip with empty data.
    const extracted = tryExtractSchemaDocument(tree.value.toRTJ());
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) {
      return;
    }
    const exported = exportSchemaDocument(extracted.value);
    expect(exported.data).toEqual([]);
    expect(exported.runeSet.runes).toEqual(rs.toRTJ().runes);

    // Enforce runtime-defined RuneSet in one build.
    const enforced = tryCreateRuneTree(
      {$id: RUNETREE_SCHEMA, rtInfo: createInfoJD("books.rtj"), runeSet: rs.toRTJ(), data: generated.value},
      {expect: rs, expectMode: "enforce"}
    );
    expect(enforced.ok).toBe(true);
  });
});

describe("defineRuneSet and structural topology", () => {
  it("handles implicit root (branches only), explicit root + other parent, req_single root, and no required runes", () => {
    // Implicit root: book omits parents/mustBeInside, so it is required at root AND inside library.
    const implicitRoot = defineRuneSet("implicit_root", [
      {library: {branches: ["book"]}},
      {book: {rule: "req", fields: {title: "string"}}}
    ]);
    const implicitData = placeHolderData(implicitRoot);
    expect(implicitData.value).toHaveLength(1);
    expect(implicitData.value[0]?.stave).toBe("book_1");
    expect(tryInstantiateDataDocument(makeSchemaDoc(implicitRoot), implicitData.value).ok).toBe(true);

    // Explicit root + other parent: book required under both root and library.
    const bothParents = defineRuneSet("both_parents", [
      {library: {rule: "req", branches: ["book"]}},
      {book: {rule: "req", parents: ["root", "library"], fields: {title: "string"}}}
    ]);
    const bothData = placeHolderData(bothParents);
    expect(bothData.value.map((node) => node.stave)).toEqual(["book_1", "library_1"]);
    const libNode = bothData.value.find((node) => node.stave === "library_1");
    expect(libNode?.branches?.map((node) => node.stave)).toEqual(["book_1"]);
    const instantiatedBoth = tryInstantiateDataDocument(makeSchemaDoc(bothParents), bothData.value);
    expect(instantiatedBoth.ok).toBe(true);
    if (instantiatedBoth.ok) {
      for (const entry of bothData.placeholders) {
        const located = instantiatedBoth.value.getBranch(entry.path);
        expect(located.ok).toBe(true);
      }
    }

    // req_single root.
    const singleRoot = defineRuneSet("single_root", [
      {settings: {rule: "req_single", fields: {theme: "string"}}}
    ]);
    const singleData = placeHolderData(singleRoot);
    expect(singleData.value).toHaveLength(1);
    expect(tryInstantiateDataDocument(makeSchemaDoc(singleRoot), singleData.value).ok).toBe(true);
    const singleNode = placeHolderRune(singleRoot, "settings");
    expect(singleNode.value.stave).toBe("settings_1");
    expect(singleNode.value["theme"]).toBe("_placeholder");

    // No required runes -> [].
    const optionalOnly = defineRuneSet("optional_only", [
      {note: {fields: {body: "string"}}}
    ]);
    const emptyData = placeHolderData(optionalOnly);
    expect(emptyData.value).toEqual([]);
    expect(emptyData.placeholders).toEqual([]);
    expect(tryInstantiateDataDocument(makeSchemaDoc(optionalOnly), emptyData.value).ok).toBe(true);
  });

  it("handles nested minCount: 3 and indexed parents with canonical rtIdxN staves", () => {
    const rs = makeRuneSet(
      "nested_counts",
      [
        {id: 2, key: "label", type: "str", required: true},
        {id: 3, key: "note", type: "str", required: false}
      ],
      [
        {id: 1, name: "shelf", parentIds: [0], childIds: [2, 3], minCount: 1, childKeys: "indexed"},
        {id: 2, name: "slot", parentIds: [1], childIds: [4], minCount: 3},
        {id: 3, name: "divider", parentIds: [1], minCount: 1},
        {id: 4, name: "card", parentIds: [2], fields: [2, 3], minCount: 2}
      ]
    );
    const result = placeHolderData(rs);
    expect(result.value).toHaveLength(1);
    const shelf = result.value[0];
    expect(shelf?.stave).toBe("shelf_1");
    // Mixed indexed children share one rtIdx0..rtIdx3 sequence: 3 slots + 1 divider.
    expect(shelf?.branches?.map((child) => child.stave)).toEqual(["rtIdx0", "rtIdx1", "rtIdx2", "rtIdx3"]);
    expect(shelf?.branches?.map((child) => child.rune)).toEqual([2, 2, 2, 3]);
    // Each slot has 2 cards with required field 'label' and omitted optional field 'note' and omitted rtInfo.
    const firstSlot = shelf?.branches?.[0];
    expect(firstSlot?.branches?.map((child) => child.stave)).toEqual(["card_1", "card_2"]);
    expect(firstSlot?.branches?.[0]?.["label"]).toBe("_placeholder");
    expect(firstSlot?.branches?.[0]?.["note"]).toBeUndefined();
    expect(firstSlot?.branches?.[0]?.rtInfo).toBeUndefined();

    // 3 slots * 2 cards = 6 placeholder values.
    expect(result.placeholders).toHaveLength(6);
    expect(result.placeholders[0]).toEqual({
      path: "/shelf_1/rtIdx0/card_1",
      key: "label",
      value: "_placeholder"
    });

    const instantiated = tryInstantiateDataDocument(makeSchemaDoc(rs), result.value);
    expect(instantiated.ok).toBe(true);
    if (instantiated.ok) {
      for (const entry of result.placeholders) {
        const branch = instantiated.value.getBranch(entry.path);
        expect(branch.ok).toBe(true);
      }
    }
  });

  it("populates inherited required fields through extendIds, omits optional fields, and adds rtInfo only for dataInfo runes", () => {
    const rs = makeRuneSet(
      "inherited_fields",
      [
        {id: 2, key: "baseTitle", type: "str", required: true},
        {id: 3, key: "midCount", type: "int32", required: true, constraint: {minimum: 1}},
        {id: 4, key: "leafFlag", type: "bool", required: true},
        {id: 5, key: "optionalMemo", type: "str", required: false}
      ],
      [
        {id: 1, name: "base", parentIds: [0], fields: [2, 5]},
        {id: 2, name: "middle", parentIds: [0], extendIds: [1], fields: [3]},
        {id: 3, name: "leaf", parentIds: [0], extendIds: [2], fields: [4], minCount: 1, dataInfo: true}
      ]
    );
    const result = placeHolderData(rs);
    const leaf = result.value[0];
    expect(leaf?.["baseTitle"]).toBe("_placeholder");
    expect(leaf?.["midCount"]).toBe(1);
    expect(leaf?.["leafFlag"]).toBe(false);
    expect(leaf?.["optionalMemo"]).toBeUndefined();
    // RTJ v1 requires record metadata on dataInfo runes; it is fresh compact metadata named by the stave.
    expect(leaf?.rtInfo?.name).toBe(leaf?.stave);
    expect(isInfo(leaf?.rtInfo as Info, true)).toBe(true);
    expect(result.placeholders.map((entry) => entry.key)).toEqual(["baseTitle", "midCount", "leafFlag"]);
    expect(tryInstantiateDataDocument(makeSchemaDoc(rs), result.value).ok).toBe(true);
  });

  it("produces nodes accepted by core addBranch where bare nodes are rejected", () => {
    const rs = makeRuneSet(
      "add_probe",
      [{id: 2, key: "title", type: "str", required: true}],
      [
        {id: 1, name: "folder", parentIds: [0], childIds: [2]},
        {id: 2, name: "item", parentIds: [1], fields: [2], minCount: 1}
      ]
    );
    const schema = makeSchemaDoc(rs);
    const tree = tryInstantiateDataDocument(schema, []);
    expect(tree.ok).toBe(true);
    if (!tree.ok) {
      return;
    }

    // Bare folder lacks its required 'item' child and is rejected.
    expect(tree.value.addBranch("/", {stave: "folder_bare", rune: 1}).ok).toBe(false);

    // placeHolderRune builds folder with its required item child, accepted by addBranch.
    const folder = placeHolderRune(rs, "folder");
    expect(folder.value.rune).toBe(1);
    expect(folder.value.branches).toHaveLength(1);
    expect(tree.value.addBranch("/", folder.value).ok).toBe(true);

    // Bare item lacks its required 'title' field and is rejected by addBranch.
    const folderNode = tree.value.getBranch("/folder_1");
    expect(folderNode.ok).toBe(true);
    if (!folderNode.ok || Array.isArray(folderNode.value)) {
      return;
    }
    expect(folderNode.value.addBranch({stave: "item_bare", rune: 2}).ok).toBe(false);

    // placeHolderRune by numeric id produces valid item; adjust stave if sibling exists and addBranch accepts it.
    const item = placeHolderRune(rs, 2);
    expect(item.value.rune).toBe(2);
    expect(item.value["title"]).toBe("_placeholder");
    expect(folderNode.value.addBranch({...item.value, stave: "item_2"}).ok).toBe(true);
  });

  it("gives rtIdx0 stave when all eligible parents are indexed and keeps long rune staves within 64 chars", () => {
    const longName = "a".repeat(64);
    const rs = makeRuneSet(
      "stave_rules",
      [{id: 2, key: "title", type: "str", required: true}],
      [
        {id: 1, name: "listBox", parentIds: [0], childIds: [2], childKeys: "indexed"},
        {id: 2, name: "entry", parentIds: [1], fields: [2]},
        {id: 3, name: longName, parentIds: [0], minCount: 2}
      ]
    );
    const entry = placeHolderRune(rs, "entry");
    expect(entry.value.stave).toBe("rtIdx0");
    const tree = tryInstantiateDataDocument(makeSchemaDoc(rs), placeHolderData(rs).value);
    expect(tree.ok).toBe(true);
    if (!tree.ok) {
      return;
    }
    expect(tree.value.addBranch("/", placeHolderRune(rs, "listBox").value).ok).toBe(true);
    const listBox = tree.value.getBranch("/listBox_1");
    expect(listBox.ok).toBe(true);
    if (listBox.ok && !Array.isArray(listBox.value)) {
      expect(listBox.value.addBranch(entry.value).ok).toBe(true);
    }
    const data = placeHolderData(rs).value;
    expect(data).toHaveLength(2);
    for (const node of data) {
      expect(node.stave.length).toBeLessThanOrEqual(64);
    }
    expect(data[0]?.stave).not.toBe(data[1]?.stave);
  });
});

describe("placeHolderValue string table", () => {
  it("satisfies every row of the str rule, including length 12 boundary and digit wrap past index 19", () => {
    expect(placeHolderValue({id: 2, key: "text", type: "str"})).toBe("_placeholder");
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {minLength: 1, maxLength: 64}})).toBe("_placeholder");
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {minLength: 12, maxLength: 12}})).toBe("_placeholder");
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {minLength: 12}})).toBe("_placeholder");
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {maxLength: 12}})).toBe("_placeholder");

    // minLength > 12: padded by index % 10.
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {minLength: 15}})).toBe("_placeholder234");
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {minLength: 23}})).toBe("_placeholder23456789012");

    // maxLength < 12: "_" padded to max(minLength, 1).
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {minLength: 4, maxLength: 8}})).toBe("_123");
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {minLength: 0, maxLength: 5}})).toBe("_");
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {minLength: 1, maxLength: 1}})).toBe("_");
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {maxLength: 11}})).toBe("_");
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {minLength: 11, maxLength: 11}})).toBe("_1234567890");

    // maxLength = 0 -> "".
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {minLength: 0, maxLength: 0}})).toBe("");
    expect(placeHolderValue({id: 2, key: "text", type: "str", constraint: {maxLength: 0}})).toBe("");
  });
});

describe("placeHolderValue other field types and constraints", () => {
  it("handles numeric types, exclusive bounds, and multipleOf", () => {
    expect(placeHolderValue({id: 2, key: "num", type: "numb"})).toBe(0);
    expect(placeHolderValue({id: 2, key: "num", type: "numb", constraint: {minimum: 5}})).toBe(5);
    expect(placeHolderValue({id: 2, key: "num", type: "numb", constraint: {maximum: -3.5}})).toBe(-3.5);
    expect(placeHolderValue({id: 2, key: "num", type: "numb", constraint: {exclusiveMinimum: 0}})).toBe(1);
    expect(placeHolderValue({id: 2, key: "num", type: "numb", constraint: {exclusiveMaximum: 0}})).toBe(-1);
    const frac = placeHolderValue({id: 2, key: "num", type: "numb", constraint: {exclusiveMinimum: 0, exclusiveMaximum: 0.5}});
    expect(typeof frac).toBe("number");
    expect(frac as number).toBeGreaterThan(0);
    expect(frac as number).toBeLessThan(0.5);
    expect(placeHolderValue({id: 2, key: "num", type: "numb", constraint: {minimum: 1, maximum: 10, multipleOf: 3}})).toBe(3);
    expect(placeHolderValue({id: 2, key: "num", type: "numb", constraint: {exclusiveMinimum: 0, maximum: 1, multipleOf: 0.25}})).toBe(0.25);

    expect(placeHolderValue({id: 2, key: "intVal", type: "int32"})).toBe(0);
    expect(placeHolderValue({id: 2, key: "intVal", type: "int32", constraint: {exclusiveMinimum: 0, multipleOf: 4}})).toBe(4);
    expect(placeHolderValue({id: 2, key: "intVal", type: "int32", constraint: {minimum: 1, multipleOf: 1.5}})).toBe(3);
    expect(placeHolderValue({id: 2, key: "uintVal", type: "uint32"})).toBe(0);
    expect(placeHolderValue({id: 2, key: "uintVal", type: "uint32", constraint: {exclusiveMinimum: 0}})).toBe(1);
    expect(placeHolderValue({id: 2, key: "si", type: "safe-int", constraint: {maximum: -10, multipleOf: 5}})).toBe(-10);
    expect(placeHolderValue({id: 2, key: "ts", type: "timestamp-ms"})).toBe(0);
    expect(placeHolderValue({id: 2, key: "ts", type: "timestamp-ms", constraint: {minimum: 1000}})).toBe(1000);
    expect(placeHolderValue({id: 2, key: "ei", type: "enum-int", constraint: {enum: [20, 30], minimum: 15}})).toBe(20);
  });

  it("handles bool, date, hex, base64url, and vectors", () => {
    expect(placeHolderValue({id: 2, key: "flag", type: "bool"})).toBe(false);
    expect(placeHolderValue({id: 2, key: "flag", type: "bool", constraint: {const: true}})).toBe(true);
    expect(placeHolderValue({id: 2, key: "flag", type: "bool", constraint: {enum: [true]}})).toBe(true);

    expect(placeHolderValue({id: 2, key: "day", type: "date"})).toBe("1970-01-01");
    expect(placeHolderValue({id: 2, key: "day", type: "date", constraint: {enum: ["2026-12-05", "2026-12-06"]}})).toBe("2026-12-05");

    expect(placeHolderValue({id: 2, key: "hexVal", type: "hex"})).toBe("00");
    expect(placeHolderValue({id: 2, key: "hexVal", type: "hex", constraint: {minLength: 1, maxLength: 64}})).toBe("00");
    expect(placeHolderValue({id: 2, key: "hexVal", type: "hex", constraint: {minLength: 3, maxLength: 6}})).toBe("0000");
    expect(placeHolderValue({id: 2, key: "hexVal", type: "hex", constraint: {minLength: 0, maxLength: 0}})).toBe("");
    expect(placeHolderValue({id: 2, key: "hexVal", type: "hex", constraint: {minLength: 0, maxLength: 1}})).toBe("");

    expect(placeHolderValue({id: 2, key: "b64", type: "base64url"})).toBe("AA");
    expect(placeHolderValue({id: 2, key: "b64", type: "base64url", constraint: {minLength: 1, maxLength: 64}})).toBe("AA");
    expect(placeHolderValue({id: 2, key: "b64", type: "base64url", constraint: {minLength: 3}})).toBe("AAA");
    expect(placeHolderValue({id: 2, key: "b64", type: "base64url", constraint: {minLength: 5, maxLength: 8}})).toBe("AAAAAA");
    expect(placeHolderValue({id: 2, key: "b64", type: "base64url", constraint: {minLength: 0, maxLength: 1}})).toBe("");

    expect(placeHolderValue({id: 2, key: "v2", type: "vec2"})).toEqual([0, 0]);
    expect(placeHolderValue({id: 2, key: "v3", type: "vec3"})).toEqual([0, 0, 0]);
    expect(placeHolderValue({id: 2, key: "v4", type: "vec4"})).toEqual([0, 0, 0, 0]);
  });

  it("handles arrays and records with minItems, uniqueItems, minProperties, and enum", () => {
    expect(placeHolderValue({id: 2, key: "ab", type: "ary-bool"})).toEqual([]);
    expect(placeHolderValue({id: 2, key: "ab", type: "ary-bool", constraint: {minItems: 2, uniqueItems: true}})).toEqual([false, true]);
    expect(placeHolderValue({id: 2, key: "an", type: "ary-num", constraint: {minItems: 3, uniqueItems: true}})).toEqual([0, 1, 2]);
    expect(placeHolderValue({id: 2, key: "asi", type: "ary-safe-int", constraint: {minItems: 2, uniqueItems: true}})).toEqual([0, 1]);
    expect(placeHolderValue({id: 2, key: "as", type: "ary-str", constraint: {minItems: 2, uniqueItems: true}}))
      .toEqual(["_placeholder_1", "_placeholder_2"]);
    expect(placeHolderValue({id: 2, key: "as", type: "ary-str", constraint: {minItems: 2, enum: ["alpha", "beta"], uniqueItems: true}}))
      .toEqual(["alpha", "beta"]);
    expect(placeHolderValue({id: 2, key: "choice", type: "str", constraint: {enum: ["abcd", "abcdef"], minLength: 3}})).toBe("abcd");

    expect(placeHolderValue({id: 2, key: "ob", type: "obj-bool"})).toEqual({});
    expect(placeHolderValue({id: 2, key: "ob", type: "obj-bool", constraint: {minProperties: 2}})).toEqual({key_1: false, key_2: false});
    expect(placeHolderValue({id: 2, key: "on", type: "obj-num", constraint: {minProperties: 2}})).toEqual({key_1: 0, key_2: 0});
    expect(placeHolderValue({id: 2, key: "osi", type: "obj-safe-int", constraint: {minProperties: 1}})).toEqual({key_1: 0});
    expect(placeHolderValue({id: 2, key: "os", type: "obj-str", constraint: {minProperties: 2}}))
      .toEqual({key_1: "_placeholder", key_2: "_placeholder"});
    expect(placeHolderValue({id: 2, key: "os", type: "obj-str", constraint: {minProperties: 2, enum: ["ready"]}}))
      .toEqual({key_1: "ready", key_2: "ready"});
  });
});

describe("UUID and UUID v7 policy", () => {
  it("keeps uuid as nil and uuid-v7 as deterministic fixed sample surviving round-trip", () => {
    expect(placeHolderValue({id: 2, key: "legacyId", type: "uuid"})).toBe(UUID_NIL);
    expect(placeHolderValue({id: 2, key: "eventId", type: "uuid-v7"})).toBe(UUID_V7_SAMPLE);
    expect(placeHolderValue({id: 2, key: "eventId", type: "uuid-v7"})).toBe(UUID_V7_SAMPLE);
    expect(placeHolderValue({id: 2, key: "eventId", type: "uuid-v7", constraint: {minLength: 36, maxLength: 36}}))
      .toBe(UUID_V7_SAMPLE);

    const rs = makeRuneSet(
      "uuid_events",
      [
        {id: 2, key: "legacyId", type: "uuid", required: true},
        {id: 3, key: "eventId", type: "uuid-v7", required: true}
      ],
      [{id: 1, name: "event", parentIds: [0], fields: [2, 3], minCount: 2}]
    );
    const data = placeHolderData(rs);
    // Neither helper generates unique identifiers: both nodes get the exact fixed samples.
    expect(data.value[0]?.["legacyId"]).toBe(UUID_NIL);
    expect(data.value[1]?.["legacyId"]).toBe(UUID_NIL);
    expect(data.value[0]?.["eventId"]).toBe(UUID_V7_SAMPLE);
    expect(data.value[1]?.["eventId"]).toBe(UUID_V7_SAMPLE);
    expect(data.placeholders).toContainEqual({path: "/event_1", key: "eventId", value: UUID_V7_SAMPLE});
    expect(data.placeholders).toContainEqual({path: "/event_2", key: "eventId", value: UUID_V7_SAMPLE});

    // Survives instantiation, export, and portable reload as uuid-v7.
    const instantiated = tryInstantiateDataDocument(makeSchemaDoc(rs), data.value);
    expect(instantiated.ok).toBe(true);
    if (!instantiated.ok) {
      return;
    }
    const exported = instantiated.value.toRTJ();
    const reloaded = tryCreatePortableRuneTree(exported);
    expect(reloaded.ok).toBe(true);
    if (!reloaded.ok) {
      return;
    }
    expect(reloaded.value.runeSet.getField("eventId")?.type).toBe("uuid-v7");
    expect(reloaded.value.data[0]?.getKey("eventId")).toMatchObject({ok: true, value: UUID_V7_SAMPLE});
  });

  it("respects uuid-v7 const and enum choices with case preservation and rejects unusable choices", () => {
    expect(placeHolderValue({id: 2, key: "id", type: "uuid-v7", constraint: {const: UUID_V7_UPPER}})).toBe(UUID_V7_UPPER);
    expect(placeHolderValue({id: 2, key: "id", type: "uuid-v7", constraint: {const: UUID_V7_MIXED}})).toBe(UUID_V7_MIXED);
    expect(placeHolderValue({
      id: 2,
      key: "id",
      type: "uuid-v7",
      constraint: {enum: [UUID_V7_UPPER, UUID_V7_SAMPLE]}
    })).toBe(UUID_V7_UPPER);
    // RTJ v1 requires every enum choice to be a valid uuid-v7, so one unusable choice rejects the whole definition.
    expectContractError(() => placeHolderValue({id: 2, key: "id", type: "uuid-v7", constraint: {enum: [UUID_NIL, UUID_V7_UPPER]}}), "INVALID_VALUE");

    // Invalid uuid-v7 choices (nil, v4, wrong variant, trailing newline) reject at definition validation.
    for (const invalid of [
      UUID_NIL,
      UUID_V4,
      "017f22e2-79b0-7cc3-08c4-dc0c0c07398f",
      "017f22e2-79b0-7cc3-c8c4-dc0c0c07398f",
      `${UUID_V7_SAMPLE}\n`
    ]) {
      const constErr = expectContractError(
        () => placeHolderValue({id: 2, key: "eventId", type: "uuid-v7", constraint: {const: invalid}}),
        "INVALID_VALUE"
      );
      expect(constErr.cause).toBeInstanceOf(Error);

      const enumErr = expectContractError(
        () => placeHolderValue({id: 2, key: "eventId", type: "uuid-v7", constraint: {enum: [invalid]}}),
        "INVALID_VALUE"
      );
      expect(enumErr.cause).toBeInstanceOf(Error);
    }

    // Length bounds excluding 36 fail definition validation.
    expectContractError(
      () => placeHolderValue({id: 2, key: "eventId", type: "uuid-v7", constraint: {minLength: 40}}),
      "INVALID_VALUE"
    );
    expectContractError(
      () => placeHolderValue({id: 2, key: "eventId", type: "uuid-v7", constraint: {maxLength: 35}}),
      "INVALID_VALUE"
    );
  });
});

describe("tier 1 contradictions vs tier 2 valid-but-unusable definitions", () => {
  it("rejects tier 1 contradictions before generation in both RuneSet helpers and standalone placeHolderValue", () => {
    const tier1Fields: RuneFieldJD[] = [
      {id: 2, key: "badStr", type: "str", constraint: {minLength: 5, maxLength: 3}},
      {id: 2, key: "badRange", type: "numb", constraint: {exclusiveMinimum: 0, exclusiveMaximum: 0}},
      {id: 2, key: "badConst", type: "str", constraint: {const: "ab", minLength: 3}},
      {id: 2, key: "badEnum", type: "str", constraint: {enum: ["ab"], minLength: 3}},
      {id: 2, key: "badDate", type: "date", constraint: {minLength: 20}},
      {id: 2, key: "badUuid", type: "uuid", constraint: {maxLength: 10}},
      {id: 2, key: "badUuidV7", type: "uuid-v7", constraint: {minLength: 40}}
    ];

    for (const field of tier1Fields) {
      // Standalone placeHolderValue rejects with cause and field name.
      const standalone = expectContractError(() => placeHolderValue(field), "INVALID_VALUE");
      expect(standalone.message).toContain(field.key);
      expect(standalone.cause).toBeInstanceOf(Error);

      // RuneSet with an optional, unused tier 1 field rejects in both placeHolderData and placeHolderRune.
      const rs = makeRuneSet(
        "tier1_unused",
        [{...field, required: false}],
        [{id: 1, name: "entry", parentIds: [0]}]
      );
      const dataErr = expectContractError(() => placeHolderData(rs), "INVALID_VALUE");
      expect(dataErr.message).toContain(field.key);
      expect(dataErr.cause).toBeInstanceOf(Error);

      const runeErr = expectContractError(() => placeHolderRune(rs, "entry"), "INVALID_VALUE");
      expect(runeErr.message).toContain(field.key);
      expect(runeErr.cause).toBeInstanceOf(Error);

      // Even a spoofed IRuneSet is re-validated through core 0.9.3.
      const spoofed = {toRTJ: () => rs} as unknown as IRuneSet;
      expectContractError(() => placeHolderData(spoofed), "INVALID_VALUE");
    }

    // Builder max: 0 without explicit min: 0 rejects in core 0.9.3; explicit min: 0, max: 0 succeeds with "".
    expect(() => defineRuneSet("builder_bad_empty", [
      {entry: {rule: "req", fields: {empty: {type: "string", max: 0}}}}
    ])).toThrow();

    const validEmpty = defineRuneSet("builder_valid_empty", [
      {entry: {rule: "req", fields: {empty: {type: "string", min: 0, max: 0}}}}
    ]);
    const emptyData = placeHolderData(validEmpty);
    expect(emptyData.value[0]?.["empty"]).toBe("");
    expect(tryInstantiateDataDocument(makeSchemaDoc(validEmpty), emptyData.value).ok).toBe(true);
  });

  it("rejects former tier 2 empty-domain definitions at declaration, as RTJ v1 requires since rtj-v1-2026-12-08", () => {
    // These loaded on core 0.9.3 as "valid but unusable"; the frozen contract makes every one a declaration error.
    const formerTier2Fields: RuneFieldJD[] = [
      {id: 2, key: "emptyInt", type: "int32", constraint: {minimum: 0.2, maximum: 0.8}},
      {id: 2, key: "threeBools", type: "ary-bool", constraint: {uniqueItems: true, minItems: 3}},
      {id: 2, key: "oddHex", type: "hex", constraint: {minLength: 3, maxLength: 3}},
      {id: 2, key: "lenOneB64", type: "base64url", constraint: {minLength: 1, maxLength: 1}}
    ];

    for (const field of formerTier2Fields) {
      const directErr = expectContractError(() => placeHolderValue(field), "INVALID_VALUE");
      expect(directErr.message).toContain(field.key);

      // Even optional and on an unused rune, the definition no longer loads.
      const optionalRs = makeRuneSet(
        "former_tier2",
        [{...field, required: false}],
        [{id: 1, name: "entry", parentIds: [0], fields: [2], minCount: 1}]
      );
      expect(tryCreateRuneSet(optionalRs).ok).toBe(false);
      const dataErr = expectContractError(() => placeHolderData(optionalRs), "INVALID_VALUE");
      expect(dataErr.message).toContain(field.key);
      const runeErr = expectContractError(() => placeHolderRune(optionalRs, "entry"), "INVALID_VALUE");
      expect(runeErr.message).toContain(field.key);
    }
  });

  it("still loads a valid-but-unusable multipleOf range and errors only when generation needs its value", () => {
    // RTJ v1 does not make an empty general-number multipleOf range a declaration error, so it stays tier 2.
    const field: RuneFieldJD = {id: 2, key: "emptyMult", type: "numb", constraint: {minimum: 1, maximum: 4, multipleOf: 5}};
    const directErr = expectContractError(() => placeHolderValue(field), "INVALID_VALUE");
    expect(directErr.message).toContain(field.key);

    const optionalRs = makeRuneSet("tier2_optional", [{...field, required: false}],
      [{id: 1, name: "entry", parentIds: [0], fields: [2], minCount: 1}]);
    expect(tryCreateRuneSet(optionalRs).ok).toBe(true);
    const optResult = placeHolderData(optionalRs);
    expect(optResult.value).toHaveLength(1);
    expect(optResult.value[0]?.[field.key]).toBeUndefined();
    expect(tryInstantiateDataDocument(makeSchemaDoc(optionalRs), optResult.value).ok).toBe(true);

    const uninstantiatedRs = makeRuneSet("tier2_uninstantiated",
      [{...field, required: true}, {id: 3, key: "title", type: "str", required: true}],
      [{id: 1, name: "usable", parentIds: [0], fields: [3], minCount: 1}, {id: 2, name: "unusable", parentIds: [0], fields: [2]}]);
    expect(tryCreateRuneSet(uninstantiatedRs).ok).toBe(true);
    expect(placeHolderData(uninstantiatedRs).value).toHaveLength(1);
    expect(placeHolderRune(uninstantiatedRs, "usable").value["title"]).toBe("_placeholder");
    const neededErr = expectContractError(() => placeHolderRune(uninstantiatedRs, "unusable"), "INVALID_VALUE");
    expect(neededErr.message).toContain("unusable");
    expect(neededErr.message).toContain(field.key);
  });
});

describe("error cases, limits, and input immutability", () => {
  it("rejects system root, unknown runes, and invalid standalone field definitions", () => {
    const rs = defineRuneSet("simple", [{entry: {fields: {title: "string"}}}]);
    expectContractError(() => placeHolderRune(rs, 0), "INVALID_VALUE");
    expectContractError(() => placeHolderRune(rs, "rtRootBase"), "INVALID_VALUE");
    expectContractError(() => placeHolderRune(rs, "root"), "INVALID_VALUE");
    expectContractError(() => placeHolderRune(rs, 99), "INVALID_VALUE");
    expectContractError(() => placeHolderRune(rs, "missing"), "INVALID_VALUE");

    const shortKeyErr = expectContractError(() => placeHolderValue({id: 2, key: "s", type: "str"}), "INVALID_VALUE");
    expect(shortKeyErr.message).toContain("field 's'");
    expectContractError(() => placeHolderValue({id: 0, key: "rune", type: "rune"}), "INVALID_VALUE");
    expectContractError(() => placeHolderValue({id: 1, key: "stave", type: "stave"}), "INVALID_VALUE");
    expectContractError(() => placeHolderValue({id: 2, key: "badType", type: "not_a_type"}), "INVALID_VALUE");
    expectContractError(() => placeHolderValue({id: 2, key: "reservedType", type: "stave"}), "UNSUPPORTED");
  });

  it("enforces maxNodes on explosive nested required counts", () => {
    const explosive = makeRuneSet(
      "explosive",
      [],
      [
        {id: 1, name: "tierA", parentIds: [0], childIds: [2], minCount: 50},
        {id: 2, name: "tierB", parentIds: [1], childIds: [3], minCount: 50},
        {id: 3, name: "tierC", parentIds: [2], minCount: 50}
      ]
    );
    expectContractError(() => placeHolderData(explosive, {maxNodes: 100}), "LIMIT");
    expectContractError(() => placeHolderRune(explosive, "tierA", {maxNodes: 20}), "LIMIT");
  });

  it("never mutates deep-frozen inputs", () => {
    const frozenField = deepFreeze<RuneFieldJD>({
      id: 2,
      key: "title",
      type: "str",
      required: true,
      constraint: {minLength: 4, maxLength: 20}
    });
    const frozenRuneSet = deepFreeze<RuneSetJD>(makeRuneSet(
      "frozen_rs",
      [frozenField],
      [{id: 1, name: "entry", parentIds: [0], fields: [2], minCount: 1}]
    ));
    const frozenOptions = deepFreeze<PlaceHolderOptions>({maxNodes: 10, limits: {maxRecords: 20}});

    expect(placeHolderValue(frozenField)).toBe("_placeholder");
    const data = placeHolderData(frozenRuneSet, frozenOptions);
    expect(data.value).toHaveLength(1);
    const node = placeHolderRune(frozenRuneSet, "entry", frozenOptions);
    expect(node.value["title"]).toBe("_placeholder");
  });

  it("rejects malformed inputs, invalid options, unreachable runes, and handles maxCount cap", () => {
    const rs = defineRuneSet("simple", [{entry: {fields: {title: "string"}}}]);
    expectContractError(() => placeHolderValue(null as unknown as RuneFieldJD), "MALFORMED");
    expectContractError(() => placeHolderValue([] as unknown as RuneFieldJD), "MALFORMED");
    expectContractError(() => placeHolderRune(rs, null as unknown as string), "MALFORMED");
    expectContractError(() => placeHolderData(rs, {unknownOpt: 1} as unknown as PlaceHolderOptions), "UNKNOWN_MEMBER");
    expectContractError(() => placeHolderData(rs, {limits: {unknownLimit: 1}} as unknown as PlaceHolderOptions), "UNKNOWN_MEMBER");
    expectContractError(() => placeHolderData(rs, {limits: {maxRecords: -1}}), "INVALID_VALUE");
    expectContractError(() => placeHolderData(rs, {maxNodes: -1}), "INVALID_VALUE");

    // Unreachable rune (no parentIds path from 0)
    const unreachable = makeRuneSet(
      "unreachable_rs",
      [],
      [
        {id: 1, name: "orphanA", parentIds: [2], childIds: [2]},
        {id: 2, name: "orphanB", parentIds: [1], childIds: [1]}
      ]
    );
    expectContractError(() => placeHolderRune(unreachable, "orphanA"), "INVALID_VALUE");

    // Rune at maxCount cap (minCount: 1, maxCount: 1)
    const capped = makeRuneSet(
      "capped_rs",
      [{id: 2, key: "title", type: "str", required: true}],
      [{id: 1, name: "singleton", parentIds: [0], fields: [2], minCount: 1, maxCount: 1}]
    );
    const single = placeHolderRune(capped, "singleton");
    expect(single.value["title"]).toBe("_placeholder");
  });
});
