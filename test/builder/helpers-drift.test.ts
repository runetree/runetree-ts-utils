// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Drift guard for src/builder/builder-helpers.ts, which duplicates private core helpers. Each check compares
// the copy with core's observable behavior and fails when core changes and the copy has not followed.
import {describe, expect, test} from "vitest";
import {createInfoJD, RUNE_SET_SCHEMA, RuneTreeError, RuneTreeErrorCode, tryCreateRuneSet, type FieldConstraint,
  type RuneSetJD} from "runetree";
import {assertAllowedKeys, excerpt, isConstraintObj, jsonEqual, ruleError, ruleMessage} from "../../src/builder/builder-helpers.js";

interface Link {rule?: string; args?: Record<string, string | number | boolean>; path?: readonly (string | number)[];
  message: string; code: string; operation?: string; jdType?: string}

function chain(error: unknown): Link[] {
  const out: Link[] = [];
  for (let current = error; current instanceof RuneTreeError; current = current.cause) {
    const {rule, args, path, operation, jdType} = current.context;
    out.push({message: current.message, code: current.code, ...(rule ? {rule} : {}), ...(args ? {args: {...args}} : {}),
      ...(path ? {path} : {}), ...(operation ? {operation} : {}), ...(jdType ? {jdType} : {})});
  }
  return out;
}

function runeSet(field: Record<string, unknown>, rune: Record<string, unknown> = {}): RuneSetJD {
  return <RuneSetJD><unknown>{$id: RUNE_SET_SCHEMA, rtInfo: createInfoJD("drift"),
    fields: [{id: 2, key: "fx", type: "str", ...field}], runes: [{id: 1, name: "entry", fields: [2], parentIds: [0], ...rune}]};
}

function coreChain(input: RuneSetJD): Link[] {
  const result = tryCreateRuneSet(input);
  return result.ok ? [] : chain(result.error);
}

describe("message format", () => {
  test("matches core for every link of representative core errors", () => {
    const inputs = [runeSet({key: "f"}), runeSet({}, {zzz: 1, "a b": 2}), runeSet({qq: 1}),
      runeSet({type: "str", constraint: {minLength: 5, maxLength: 3}}), runeSet({type: "nonsense"})];
    let compared = 0;
    for (const input of inputs) {
      for (const link of coreChain(input)) {
        if (link.rule === undefined) {
          continue;
        }
        const local = ruleError(<typeof RuneTreeErrorCode.INVALID_JD>link.code, link.rule, link.args,
          {...(link.path ? {path: link.path} : {}), ...(link.operation ? {operation: link.operation} : {}),
            ...(link.jdType ? {jdType: link.jdType} : {})});
        expect(local.message).toBe(link.message);
        expect(chain(local)[0]).toEqual({...link});
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThanOrEqual(8);
  });

  test("bounds long values the way core does", () => {
    const key = "k".repeat(200), [, link] = coreChain(runeSet({key}));
    expect(link?.rule).toBe("definition.key.format");
    expect(ruleMessage("definition.key.format", {name: "key", key})).toBe(link?.message);
    expect(excerpt(key)).toBe(link?.args?.["key"]);
    expect(excerpt(Object.create(null))).toBe("[unprintable]");
    expect(excerpt("a".repeat(119) + "\uD83D\uDE00")).toBe("a".repeat(119) + "...(+2)");
    expect(ruleMessage("test.rule", {a: 1}, ["seg", 0])).toBe("[runetree] test.rule at seg.0: a=1");
  });

  test("assertAllowedKeys throws core's definition.keys.unknown", () => {
    const [, link] = coreChain(runeSet({}, {zzz: 1, "a b": 2}));
    let local: unknown;
    try {
      assertAllowedKeys(<string>link?.jdType, ["id", "name", "fields", "parentIds"], {id: 1, zzz: 1, "a b": 2});
    } catch (error) {
      local = error;
    }
    expect(chain(local)).toEqual([link]);
  });
});

describe("constraint shape", () => {
  const shapeRules = new Set(["field.constraint.malformed", "constraint.keyword.type"]),
    types = ["str", "numb", "int32", "bool", "ary-str", "ary-bool", "obj-num", "obj-bool", "vec2", "enum-int", "date"],
    constraints: unknown[] = [{}, {bogus: 1}, {minLength: 1}, {minLength: -1}, {minLength: 1.5}, {maximum: 5},
      {maximum: Infinity}, {multipleOf: 0}, {multipleOf: 2}, {minItems: 1, uniqueItems: true}, {uniqueItems: "yes"},
      {maxProperties: 3}, {enum: [1, 2]}, {enum: []}, {enum: ["x".repeat(65)]}, {enum: [{}]}, {const: true},
      {const: "x".repeat(257)}, {const: "\uD800"}, Object.create({minLength: 1}), [], null];

  test("isConstraintObj agrees with core's field definition check", () => {
    const disagreements: string[] = [];
    for (const type of types) {
      for (const constraint of constraints) {
        // Core rejects non-JSON values (value.*) before its shape check; both count as a rejected shape.
        const coreShapeError = coreChain(runeSet({type, constraint}))
            .some((link) => shapeRules.has(<string>link.rule) || String(link.rule).startsWith("value.")),
          local = isConstraintObj(constraint, type);
        // A constraint the copy accepts must pass core's shape checks, and one it rejects must fail them.
        if (local === coreShapeError) {
          disagreements.push(`${type} #${constraints.indexOf(constraint)}: copy ${local}, core shape error ${coreShapeError}`);
        }
      }
    }
    expect(disagreements).toEqual([]);
  });
});

describe("jsonEqual", () => {
  test("ignores key order but not array order, and treats NaN and -0 like core", () => {
    expect(jsonEqual({a: 1, b: [1, 2]}, {b: [1, 2], a: 1})).toBe(true);
    expect(jsonEqual([1, 2], [2, 1])).toBe(false);
    expect(jsonEqual(Number.NaN, Number.NaN)).toBe(true);
    expect(jsonEqual(-0, 0)).toBe(true);
    expect(jsonEqual({a: undefined}, {})).toBe(false);
    expect(jsonEqual(<FieldConstraint>{enum: ["a"]}, {enum: ["a"]})).toBe(true);
    expect(jsonEqual(new Date(0), new Date(0))).toBe(false);
    expect(jsonEqual([1], [1, 2])).toBe(false);
    expect(jsonEqual({a: 1}, {b: 1})).toBe(false);
  });

  test("isConstraintObj handles symbol keys, throwing proxies, undefined fieldType, and code point lengths", () => {
    expect(isConstraintObj({[Symbol("s")]: 1})).toBe(false);
    expect(isConstraintObj(new Proxy({}, {getPrototypeOf() {throw new Error("boom");}}))).toBe(false);
    expect(isConstraintObj({minLength: 1})).toBe(true);
    expect(isConstraintObj({const: "\uD83D\uDE00".repeat(130)}, "str")).toBe(true);
    expect(isConstraintObj({const: "\uD83D\uDE00".repeat(257)}, "str")).toBe(false);
  });
});
