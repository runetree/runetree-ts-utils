// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from "vitest";
import {RUNE_SET_SCHEMA, createInfoJD, type FieldConstraint, type JDValue, type RuneSetJD} from "runetree";
import {generateFieldValue} from "../src/authoring/placeholder-values.js";
import {ContractError, placeHolderData, placeHolderRune, placeHolderValue, type PlaceHolderOptions} from "../src/authoring/index.js";

const TEXT = "_placeholder";

/** Generate with an accepting validator, so the generator's own choices and refusals are what is tested. */
function generate(type: string, constraint?: FieldConstraint, accept: (value: JDValue) => boolean = () => true): JDValue {
  return generateFieldValue({key: "f", type, constraint}, accept, 100, 10, "node");
}

function refusal(action: () => unknown): ContractError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(ContractError);
    return <ContractError>error;
  }
  throw new Error("Expected a ContractError.");
}

describe("placeholder value generation", () => {
  it.each<[string, string, FieldConstraint, JDValue]>([
    ["the first positive multiple", "int32", {minimum: 4, maximum: 20, multipleOf: 3}, 6],
    ["the last negative multiple", "int32", {maximum: -4, multipleOf: 3}, -6],
    ["the lowest integer above an exclusive bound", "int32", {exclusiveMinimum: 0, exclusiveMaximum: 3}, 1],
    ["the highest negative integer", "int32", {maximum: -2}, -2],
    ["the first positive decimal multiple", "numb", {minimum: 3, multipleOf: 2}, 4],
    ["the last negative decimal multiple", "numb", {maximum: -3, multipleOf: 2}, -4],
    ["the midpoint above an exclusive zero", "numb", {exclusiveMinimum: 0, maximum: 0.5}, 0.25],
    ["the midpoint of a narrow open range", "numb", {exclusiveMinimum: 0.5, exclusiveMaximum: 0.7}, 0.6],
    ["the integer below an exclusive maximum", "numb", {exclusiveMaximum: -1}, -2],
    ["the midpoint below an exclusive negative maximum", "numb", {minimum: -1.5, exclusiveMaximum: -1}, -1.25],
    ["an inclusive negative maximum", "numb", {maximum: -1}, -1],
    ["an even hex length", "hex", {minLength: 3}, "0000"]
  ])("picks %s", (_name, type, constraint, expected) => {
    expect(generate(type, constraint)).toEqual(expected);
  });

  it.each<[string, string, FieldConstraint, ContractError["code"], RegExp]>([
    ["no integer multiple in range", "int32", {minimum: 1, maximum: 2, multipleOf: 3}, "INVALID_VALUE", /no integer multiple/],
    ["no integer in range", "int32", {minimum: 0.5, maximum: 0.9}, "INVALID_VALUE", /no integer lies/],
    ["an integer multipleOf too small to scale", "int32", {multipleOf: 1e-30}, "INVALID_VALUE", /unsupported multipleOf/],
    ["a decimal multipleOf too small to scale", "numb", {multipleOf: 1e-30}, "INVALID_VALUE", /unsupported multipleOf/],
    ["no decimal multiple in range", "numb", {minimum: 1, maximum: 2, multipleOf: 5}, "INVALID_VALUE", /no multiple of 5/],
    ["no finite number in range", "numb", {exclusiveMinimum: 0, maximum: 0}, "INVALID_VALUE", /no finite number/],
    ["a string longer than the limit", "str", {minLength: 200}, "LIMIT", /exceeds string limit/],
    ["an odd-only hex range", "hex", {minLength: 3, maxLength: 3}, "INVALID_VALUE", /even length/],
    ["a hex string longer than the limit", "hex", {minLength: 200}, "LIMIT", /exceeds string limit/],
    ["a base64url length of 1 mod 4", "base64url", {minLength: 5, maxLength: 5}, "INVALID_VALUE", /length 1 \(mod 4\)/],
    ["a base64url string longer than the limit", "base64url", {minLength: 200}, "LIMIT", /exceeds string limit/],
    ["an array longer than the limit", "ary-num", {minItems: 20}, "LIMIT", /collection limit/],
    ["a string array with no string choice", "ary-str", {minItems: 1, enum: [5]}, "INVALID_VALUE", /no valid enum element/],
    ["too few unique choices", "ary-num", {minItems: 2, uniqueItems: true, enum: [1, 1]}, "INVALID_VALUE", /unique enum items/],
    ["three unique booleans", "ary-bool", {minItems: 3, uniqueItems: true}, "INVALID_VALUE", /at most 2 items/],
    ["a record larger than the limit", "obj-str", {minProperties: 20}, "LIMIT", /collection limit/],
    ["a record with no valid choice", "obj-num", {minProperties: 1, enum: ["x"]}, "INVALID_VALUE", /no valid enum property/],
    ["an unknown type", "matrix", {}, "UNSUPPORTED", /Unsupported field type/]
  ])("refuses %s", (_name, type, constraint, code, message) => {
    const error = refusal(() => generate(type, constraint));
    expect(error.code).toBe(code);
    expect(error.message).toMatch(message);
  });

  it("fills arrays and records from defaults and enum choices", () => {
    expect(generate("ary-num", {minItems: 2, enum: [1]})).toEqual([1, 1]);
    expect(generate("ary-safe-int", {minItems: 1, enum: [1.5, 2]})).toEqual([2]);
    expect(generate("ary-num", {minItems: 2, uniqueItems: true, enum: [1, 1, 2]})).toEqual([1, 2]);
    expect(generate("ary-bool", {minItems: 2})).toEqual([false, false]);
    expect(generate("ary-str", {minItems: 2})).toEqual([TEXT, TEXT]);
    expect(generate("ary-str", {minItems: 1, uniqueItems: true})).toEqual([TEXT]);
    expect(generate("ary-num", {minItems: 2})).toEqual([0, 0]);
    expect(generate("obj-bool", {minProperties: 1})).toEqual({key_1: false});
    expect(generate("obj-str", {minProperties: 1})).toEqual({key_1: TEXT});
    expect(generate("obj-num", {minProperties: 2, enum: [3]})).toEqual({key_1: 3, key_2: 3});
  });

  it("refuses enum choices and defaults the field validator rejects", () => {
    expect(refusal(() => generate("str", {enum: ["a"]}, () => false)).message).toMatch(/no enum choice passes validation/);
    expect(refusal(() => generate("str", undefined, () => false)).message).toMatch(/No placeholder value satisfies field 'f'/);
  });
});

function runeSet(): RuneSetJD {
  return {
    $id: RUNE_SET_SCHEMA,
    rtInfo: createInfoJD("PlaceholderOptions"),
    fields: [{id: 2, key: "title", type: "str", required: true}],
    runes: [{id: 1, name: "note", fields: [2], minCount: 1}]
  };
}

describe("placeholder options and inputs", () => {
  it.each<[string, unknown, ContractError["code"]]>([
    ["an unknown option", {depth: 1}, "UNKNOWN_MEMBER"],
    ["an unknown limit", {limits: {maxWidgets: 1}}, "UNKNOWN_MEMBER"],
    ["a negative limit", {limits: {maxRecords: -1}}, "INVALID_VALUE"],
    ["a fractional limit", {limits: {maxDepth: 1.5}}, "INVALID_VALUE"],
    ["a negative maxNodes", {maxNodes: -1}, "INVALID_VALUE"],
    ["a non-object options value", 5, "MALFORMED"]
  ])("rejects %s", (_name, options, code) => {
    expect(refusal(() => placeHolderData(runeSet(), <PlaceHolderOptions>options)).code).toBe(code);
  });

  it("forwards valid limits to validation", () => {
    const result = placeHolderData(runeSet(), {limits: {maxRecords: 100}, maxNodes: 5});
    expect(result.value).toHaveLength(1);
    expect(placeHolderRune(runeSet(), "note", {limits: {maxStringCodeUnits: 1000}}).value).toMatchObject({rune: 1, title: TEXT});
  });

  it("rejects inputs that are not rune sets, rune targets, or field objects", () => {
    expect(refusal(() => placeHolderData(<RuneSetJD><unknown>[])).code).toBe("MALFORMED");
    expect(refusal(() => placeHolderRune(runeSet(), <string><unknown>true)).code).toBe("MALFORMED");
    expect(refusal(() => placeHolderValue(<never>"title")).code).toBe("MALFORMED");
  });
});
