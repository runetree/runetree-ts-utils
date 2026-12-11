// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Builder behavior tests that lived in runetree-ts core test files until the builder moved to runetree-utils/builder
// (0.9.5-beta.1). Each block names its former core file; the core files keep their canonical-input assertions.
import {describe, expect, test} from "vitest";
import {RuneTreeError, RuneTreeErrorCode, RUNE_SET_SCHEMA, tryCreatePortableRuneTree, tryCreateRuneTree} from "runetree";
import {compileFieldConstraints, defineRuneSet} from "../../src/builder/index.js";

function messages(error) {
  const found = [];
  for (let cause = error; cause instanceof Error; cause = cause.cause) found.push(cause.message);
  return found.join(" <- ");
}

/** The innermost error in the cause chain (the field definition error). */
function rootCause(error) {
  let cause = error;
  while (cause?.cause instanceof Error) cause = cause.cause;
  return cause;
}

const unwrap = (result) => {
  expect(result.ok, result.error?.message).toBe(true);
  return result.value;
};

describe("from test/classes/field-constraint-consistency.test.mjs", () => {
  test("defineRuneSet rejects explicit contradictions", () => {
    expect(() => defineRuneSet("builder_set", [{item: {fields: {count: {type: "numb", min: 10, max: 5}}}}]))
      .toThrow();
    let caught;
    try {
      defineRuneSet("builder_set", [{item: {fields: {count: {type: "numb", min: 10, max: 5}}}}]);
    } catch (error) {
      caught = error;
    }
    expect(messages(caught)).toMatch(/constraint\.range\.empty: key=count type=numb lower="minimum 10" upper="maximum 5"/);
  });

  test("defineRuneSet does not adjust its default string minimum (decision 2)", () => {
    let caught;
    try {
      defineRuneSet("builder_set", [{item: {fields: {note: {type: "string", max: 0}}}}]);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(messages(caught)).toMatch(/builder\.field\.length-default: key=note min=1 max=0/);
    expect(rootCause(caught).code).toBe(RuneTreeErrorCode.INVALID_JD);
    expect(rootCause(caught).context?.jdType).toBe("RuneField.note");
    const set = defineRuneSet("builder_set", [{item: {fields: {note: {type: "string", min: 0, max: 0}}}}]);
    expect(set.toRTJ().fields.find((field) => field.key === "note").constraint).toEqual({maxLength: 0});
  });
});

describe("from test/core/constraints.test.mjs", () => {
  test("rejects numeric constraints on string fields and string constraints on numeric fields in defineRuneSet", () => {
    expect(() => defineRuneSet("StrMinBad", [
      {Item: {fields: {label: {type: "str", constraint: {minimum: 5}}}}}
    ])).toThrow(/builder\.constraint\.type/);

    expect(() => defineRuneSet("NumLenBad", [
      {Item: {fields: {count: {type: "numb", constraint: {minLength: 3}}}}}
    ])).toThrow(/builder\.constraint\.type/);
  });
});

describe("from test/core/empty-constraints.test.mjs and rtj-v1-2026-12-08.test.mjs", () => {
  test.each(["bool", "str", "numb", "vec3", "ary-str"])("builder rejects explicit empty %s constraints before adding defaults", (type) => {
    expect(() => defineRuneSet("emptyRules", [{entry: {fields: {value: {type, constraint: {}}}}}])).toThrow();
    expect(() => defineRuneSet("emptyRules", [{entry: {fields: {value: type}}}])).not.toThrow();
  });
});

describe("from test/core/rune-count-ranges.test.mjs", () => {
  test("uint32 boundaries and finite range checks reject invalid builder declarations", () => {
    for (const key of ["minCount", "maxCount"]) {
      for (const value of [null, undefined, true, false, -1, 0.5, 4294967296, NaN, Infinity, "2"]) {
        expect(() => defineRuneSet("count_ranges", [{entry: {[key]: value}}])).toThrow();
      }
    }
    expect(() => defineRuneSet("count_ranges", [{entry: {rule: "req", minCount: 2}}])).toThrow(/builder\.rule\.conflict/);
  });
});

describe("from test/core/rune-structure.test.mjs", () => {
  test("strict builder properties and types; old rule has no alias", () => {
    for (const invalid of [{rule: "zero_plus"}, {repeatble: true}, {minCount: null}, {maxCount: false}, {childKeys: "other"}]) {
      expect(() => defineRuneSet("structure", [{entry: invalid}])).toThrow();
    }
    const set = defineRuneSet("structure", [{entry: {minCount: 1, maxCount: 1}}]);
    expect(set.toRTJ()).toMatchObject({$id: RUNE_SET_SCHEMA});
    expect(set.toRTJ().runes[0]).toMatchObject({minCount: 1, maxCount: 1});
  });
});

describe("from test/core/public-boundaries.test.mjs", () => {
  test("builder composes multiple bases, retains empty-parent root defaults, and generates metadata", () => {
    const schema = defineRuneSet("derived_builder", [
      {BaseAlpha: {parents: [], fields: {title: {maxLength: 10}}}},
      {BaseBeta: {parents: [], fields: {enabled: "bool"}}},
      {Entry: {extends: ["BaseBeta", "BaseAlpha"], dataInfo: true}}
    ]);
    const definitions = schema.toRTJ().runes, entry = schema.getRune("Entry");
    expect(schema.getRune("BaseAlpha").parentIds).toEqual([0]);
    expect(schema.getRune("BaseBeta").parentIds).toEqual([0]);
    expect(definitions.find((r) => r.name === "Entry")).toMatchObject({extendIds: [1, 2], dataInfo: true});
    expect(schema.getField("title").type).toBe("str");
    const doc = unwrap(tryCreateRuneTree(schema));
    expect(doc.addBranch("/", {rune: entry.id, stave: "derived", title: "Derived", enabled: true}).ok).toBe(true);
    const saved = doc.toRTJ();
    expect(saved.data[0].rtInfo).toMatchObject({name: "derived"});
    expect(saved.data[0].rtInfo.uniqId).toHaveLength(22);
    expect(tryCreatePortableRuneTree(saved).ok).toBe(true);
    const before = doc.toRTJ();
    expect(doc.data[0].setKey("title", "longer than ten").ok).toBe(false);
    expect(doc.toRTJ()).toEqual(before);
  });

  test.each([null, [], 42, {Entry: null}])("builder rejects malformed rune entry %j", (entry) => {
    expect(() => defineRuneSet("invalid_builder", [entry])).toThrow(RuneTreeError);
  });
});

describe("from test/core/targeted-line-coverage.test.mjs", () => {
  test("builder compiles explicit field constraints and shorthand bounds", () => {
    expect(compileFieldConstraints({constraint: {minLength: 2}, minLength: 3, max: 9}, "str"))
      .toEqual({minLength: 3, maxLength: 9});
    expect(compileFieldConstraints({min: 0, max: 12, multipleOf: 2}, "int32"))
      .toEqual({minimum: 0, maximum: 12, multipleOf: 2});
    expect(compileFieldConstraints({minimum: 0, maximum: 12, exclusiveMinimum: -1, exclusiveMaximum: 13}, "numb"))
      .toEqual({minimum: 0, maximum: 12, exclusiveMinimum: -1, exclusiveMaximum: 13});
    expect(compileFieldConstraints({minItems: 0, maxItems: 3, uniqueItems: false}, "ary-num"))
      .toEqual({minItems: 0, maxItems: 3, uniqueItems: false});
    expect(compileFieldConstraints({minProperties: 0, maxProperties: 2}, "obj-str"))
      .toEqual({minProperties: 0, maxProperties: 2});
    expect(compileFieldConstraints({const: false}, "bool")).toEqual({const: false});
  });
});
