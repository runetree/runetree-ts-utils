// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from "vitest";
import {RUNESET_LIMITS, type RuneFieldJD} from "runetree";
import {inferRuneSetFromJson} from "../src/conversion/json/index.js";
import {convertJsonSchemaToRuneSet} from "../src/conversion/json-schema/index.js";
import {convertInput, type ConversionResult} from "../src/conversion/shared/convert.js";
import {ContractError} from "../src/shared/error.js";

async function rejection(promise: Promise<unknown>): Promise<ContractError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ContractError);
    return <ContractError>error;
  }
  throw new Error("Expected a rejection.");
}

function field(result: ConversionResult, key: string): RuneFieldJD | undefined {
  return result.runeSet.fields.find((entry) => entry.key === key);
}

function warned(result: ConversionResult, text: string): boolean {
  return result.warnings.some((warning) => warning.includes(text));
}

/** Convert without the meta-schema check, so shapes the validator would reject reach the converter. */
const unchecked = (schema: unknown): Promise<ConversionResult> => convertInput(schema, "schema", async () => undefined);

const objectSchema = (properties: Record<string, unknown>, extra: Record<string, unknown> = {}): Record<string, unknown> =>
  ({type: "object", properties, ...extra});

describe("JSON inference", () => {
  it("renames keys that start with a digit, use a reserved name or collide", async () => {
    const result = await inferRuneSetFromJson({"1st": "a", "rtIdx3": "b", "a b": "c", "a_b": "d"});
    expect(field(result, "_1st")?.type).toBe("str");
    expect(field(result, "field_rtIdx3")?.type).toBe("str");
    expect(field(result, "a_b")).toBeDefined();
    expect(field(result, "a_b_2")).toBeDefined();
    expect(warned(result, "Name '1st' becomes '_1st'")).toBe(true);
  });

  it("wraps a scalar root and converts an array of objects to one entry rune", async () => {
    const scalar = await inferRuneSetFromJson(5);
    expect(scalar.runeSet.runes[0]?.name).toBe("rootData");
    expect(field(scalar, "value")?.type).toBe("safe-int");
    const entries = await inferRuneSetFromJson([{a: 1}, {a: 2.5}]);
    expect(entries.runeSet.runes.map((rune) => rune.name)).toEqual(["entry", "entry_2"]);
  });

  it("splits a root of nested objects into runes and omits null-only attributes", async () => {
    const result = await inferRuneSetFromJson({child: {a: 1, b: "x"}, nothing: null});
    expect(result.runeSet.runes.map((rune) => rune.name)).toEqual(["child"]);
    expect(warned(result, "Null/undefined-only attribute 'nothing' was omitted")).toBe(true);
  });

  it("wraps mixed primitive arrays in value runes and ignores nulls in uniform arrays", async () => {
    const mixed = await inferRuneSetFromJson({id: 1, items: [1, "x", {value: true}]});
    expect(mixed.runeSet.runes.length).toBeGreaterThan(1);
    const nullable = await inferRuneSetFromJson({id: 1, scores: [1, null, 2]});
    expect(field(nullable, "scores")?.type).toBe("ary-safe-int");
    expect(warned(nullable, "Null values at $root.scores[] are ignored")).toBe(true);
  });

  it("infers typed records from uniform scalar objects", async () => {
    const result = await inferRuneSetFromJson({id: 1, counts: {a: 1, b: 2}, ratios: {a: 0.5, b: 1}, flags: {a: true}});
    expect(field(result, "counts")?.type).toBe("obj-safe-int");
    expect(field(result, "ratios")?.type).toBe("obj-num");
    expect(field(result, "flags")?.type).toBe("obj-bool");
  });

  it("rejects arrays with only nulls, non-finite numbers and empty nested arrays", async () => {
    expect((await rejection(inferRuneSetFromJson({id: 1, a: [null]}))).message).toMatch(/only null values/);
    expect((await rejection(inferRuneSetFromJson({id: 1, a: Number.NaN}))).code).toBe("INVALID_VALUE");
    expect((await rejection(inferRuneSetFromJson({id: 1, a: []}))).code).toBe("UNSUPPORTED");
  });

  it("stops at the rune and field ceilings", async () => {
    const manyRunes = Object.fromEntries(Array.from({length: RUNESET_LIMITS.maxRunes + 1},
      (_, index) => [`o${index}`, {[`k${index}`]: 1, s: "x"}]));
    expect((await rejection(inferRuneSetFromJson(manyRunes))).code).toBe("LIMIT");
    const manyFields = Object.fromEntries(Array.from({length: RUNESET_LIMITS.fieldIdSlots}, (_, index) => [`f${index}`, 1]));
    expect((await rejection(inferRuneSetFromJson(manyFields))).message).toMatch(/fields/);
  });
});

describe("JSON Schema conversion", () => {
  it("requires validation and an object document", async () => {
    expect((await rejection(convertInput({type: "object"}, "schema"))).code).toBe("INVALID_VALUE");
    expect((await rejection(convertInput([], "schema"))).code).toBe("MALFORMED");
  });

  it("picks integer field types from schema ranges", async () => {
    const result = await convertJsonSchemaToRuneSet(objectSchema({
      small: {type: "integer", minimum: -5, maximum: 5},
      large: {type: "integer", minimum: 0, maximum: 4000000000},
      wide: {type: "integer", minimum: 0, maximum: 9000000000000},
      whole: {type: "integer", multipleOf: 1},
      pick: {type: "integer", enum: [1, 2, 3]}
    }));
    expect(field(result, "small")?.type).toBe("int32");
    expect(field(result, "large")?.type).toBe("uint32");
    expect(field(result, "wide")?.type).toBe("safe-int");
    expect(field(result, "whole")).toEqual({id: expect.any(Number), key: "whole", type: "safe-int"});
    expect(field(result, "pick")?.type).toBe("enum-int");
  });

  it("keeps only enum and const on formatted strings and warns about other formats", async () => {
    const result = await convertJsonSchemaToRuneSet(objectSchema({
      day: {type: "string", format: "date", minLength: 10},
      pinned: {type: "string", format: "uuid", enum: ["00000000-0000-4000-8000-000000000001"]},
      mail: {type: "string", format: "email"}
    }));
    expect(field(result, "day")).toEqual({id: expect.any(Number), key: "day", type: "date"});
    expect(field(result, "pinned")?.constraint).toEqual({enum: ["00000000-0000-4000-8000-000000000001"]});
    expect(warned(result, "Schema format 'email'")).toBe(true);
  });

  it("infers object and array types and warns about dropped item and object constraints", async () => {
    const result = await convertJsonSchemaToRuneSet(objectSchema({
      tags: {items: {type: "string", minLength: 1}, minItems: 1},
      people: {type: "array", items: {properties: {name: {type: "string"}}}, minItems: 1},
      odd: {type: "string", enum: [{}]},
      code: {type: "string", pattern: "^a"}
    }));
    expect(field(result, "tags")).toMatchObject({type: "ary-str", constraint: {minItems: 1}});
    expect(warned(result, "Constraints on the items of the array at $root.tags")).toBe(true);
    expect(warned(result, "Schema constraint 'minItems' at $root.people")).toBe(true);
    expect(warned(result, "Schema 'enum' at $root.odd holds non-primitive values")).toBe(true);
    expect(warned(result, "Schema constraint 'pattern' at $root.code")).toBe(true);
  });

  it.each<[string, Record<string, unknown>, ContractError["code"], RegExp]>([
    ["a boolean subschema", objectSchema({a: true}), "UNSUPPORTED", /Unconstrained or boolean schema/],
    ["a recursive schema", objectSchema({self: {$ref: "#"}}), "UNSUPPORTED", /Recursive schema/],
    ["reference siblings", objectSchema({a: {$ref: "#/$defs/s", type: "string"}}, {$defs: {s: {type: "string"}}}),
      "UNSUPPORTED", /reference siblings/],
    ["a union type", objectSchema({a: {type: ["string", "null"]}}), "UNSUPPORTED", /Union types/],
    ["a null type", objectSchema({a: {type: "null"}}), "UNSUPPORTED", /unsupported type/],
    ["a scalar root", {type: "string"}, "INVALID_VALUE", /root must be an object/]
  ])("rejects %s", async (_name, schema, code, message) => {
    const error = await rejection(convertJsonSchemaToRuneSet(schema));
    expect(error.code).toBe(code);
    expect(error.message).toMatch(message);
  });

  it("rejects properties that are not an object and reference chains past the depth limit", async () => {
    expect((await rejection(unchecked({type: "object", properties: 5}))).code).toBe("MALFORMED");
    const $defs: Record<string, unknown> = {};
    for (let index = 0; index < 70; index += 1) {
      $defs[`d${index}`] = {$ref: `#/$defs/d${index + 1}`};
    }
    $defs["d70"] = {type: "string"};
    const error = await rejection(convertJsonSchemaToRuneSet(objectSchema({a: {$ref: "#/$defs/d0"}}, {$defs})));
    expect(error.code).toBe("LIMIT");
  });
});
