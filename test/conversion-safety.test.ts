// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from "vitest";
import {RAW_MAX_BYTES_CEILING} from "runetree";
import {ContractError} from "../src/shared/error.js";
import {ContractError as JsonEntryError, inferRuneSetFromJson, parseJsonToRuneSet} from "../src/conversion/json/index.js";
import {convertInput} from "../src/conversion/shared/convert.js";
import {ContractError as SchemaEntryError, convertJsonSchemaToRuneSet, parseJsonSchemaToRuneSet}
  from "../src/conversion/json-schema/index.js";
import {ContractError as CodegenEntryError} from "../src/codegen/index.js";
import {ContractError as AuthoringEntryError, applyCommonRule, type CommonRule} from "../src/authoring/index.js";
import {ContractError as RunesetsEntryError} from "../src/runesets/index.js";

async function rejection(promise: Promise<unknown>): Promise<ContractError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ContractError);
    return <ContractError>error;
  }
  throw new Error("Expected a rejection.");
}

/** Definitions d0..dN where each of `width` properties of d(i) refers to d(i+1): tiny text, huge expansion. */
function fanOut(width: number, levels: number): Record<string, unknown> {
  const $defs: Record<string, unknown> = {};
  for (let level = 0; level < levels; level += 1) {
    const properties: Record<string, unknown> = {};
    for (let index = 0; index < width; index += 1) {
      properties["p" + index] = {$ref: `#/$defs/d${level + 1}`};
    }
    $defs["d" + level] = {type: "object", properties};
  }
  $defs["d" + levels] = {type: "object", properties: {x: {type: "string"}}};
  return {$schema: "https://json-schema.org/draft/2020-12/schema", type: "object",
    properties: {root: {$ref: "#/$defs/d0"}}, $defs};
}

describe("errors", () => {
  it("is the same ContractError class from every entry", () => {
    for (const entry of [JsonEntryError, SchemaEntryError, CodegenEntryError, AuthoringEntryError, RunesetsEntryError]) {
      expect(entry).toBe(ContractError);
    }
  });

  it("uses codes for conversion failures", async () => {
    expect((await rejection(convertJsonSchemaToRuneSet({type: "object", properties: {a: {anyOf: [{type: "string"}]}}})))
      .code).toBe("UNSUPPORTED");
    expect((await rejection(convertJsonSchemaToRuneSet({type: "object", properties: {a: {$ref: "#/$defs/missing"}}})))
      .code).toBe("MALFORMED");
    expect((await rejection(convertJsonSchemaToRuneSet({type: "nonsense"}))).code).toBe("MALFORMED");
    expect((await rejection(inferRuneSetFromJson({a: Number.NaN}))).code).toBe("INVALID_VALUE");
  });

  it("reports a malformed reference instead of leaking URIError", async () => {
    const error = await rejection(convertJsonSchemaToRuneSet({type: "object", properties: {a: {$ref: "#/$defs/%E0%A4%A"}}}));
    expect(error.code).toBe("MALFORMED");
  });

  it("reports an unknown dialect as UNSUPPORTED", async () => {
    const error = await rejection(convertJsonSchemaToRuneSet({$schema: "https://example.com/unknown", type: "object"}));
    expect(error.code).toBe("UNSUPPORTED");
  });

  it("throws ContractError for an unknown common rule", () => {
    expect(() => applyCommonRule({id: 1, name: "entry"}, <CommonRule>"nope")).toThrow(ContractError);
  });
});

describe("reference fan-out", () => {
  it("converts each referenced definition once", async () => {
    const started = performance.now(),
      result = await convertJsonSchemaToRuneSet(fanOut(4, 12));
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result.runeSet.runes.length).toBeLessThanOrEqual(14);
  });
});

describe("object input bounds", () => {
  it("stops at the visit limit for shared references", async () => {
    let shared: Record<string, unknown> = {v: 1};
    for (let level = 0; level < 40; level += 1) {
      shared = {a: shared, b: shared};
    }
    const started = performance.now();
    expect((await rejection(inferRuneSetFromJson(shared))).code).toBe("LIMIT");
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("rejects cycles", async () => {
    const cyclic: Record<string, unknown> = {name: "x"};
    cyclic["self"] = cyclic;
    expect((await rejection(inferRuneSetFromJson(cyclic))).code).toBe("MALFORMED");
    expect((await rejection(convertJsonSchemaToRuneSet({type: "object", properties: {a: cyclic}}))).code)
      .toBe("MALFORMED");
  });

  it("rejects deep nesting before the schema is checked", async () => {
    let deep: Record<string, unknown> = {type: "string"};
    for (let level = 0; level < 100; level += 1) {
      deep = {type: "object", properties: {a: deep}};
    }
    expect((await rejection(convertJsonSchemaToRuneSet(deep))).code).toBe("LIMIT");
  });
});

describe("meta-schema check only", () => {
  it("does not compile the input schema, so an invalid pattern is only a warning", async () => {
    const result = await convertJsonSchemaToRuneSet({type: "object", properties: {a: {type: "string", pattern: "("}}});
    expect(result.warnings.join("\n")).toContain("'pattern'");
  });
});

describe("text parsing", () => {
  it("rejects duplicate property names at any depth", async () => {
    expect((await rejection(parseJsonToRuneSet('{"a":"x","a":true}'))).code).toBe("MALFORMED");
    expect((await rejection(parseJsonSchemaToRuneSet(
      '{"type":"object","properties":{"a":{"type":"string","type":"boolean"}}}'))).message).toMatch(/Duplicate/);
  });

  it("allows the same name in different objects and escaped names", async () => {
    const result = await parseJsonToRuneSet('{"a":{"n":1},"b":{"n":2},"c\\"d":"q","e":"x\\\\"}');
    expect(result.runeSet.runes.length).toBeGreaterThan(0);
  });

  it("enforces maxBytes in UTF-8", async () => {
    expect((await rejection(parseJsonToRuneSet('{"a":"éé"}', {maxBytes: 11}))).code).toBe("LIMIT");
    await expect(parseJsonToRuneSet('{"a":"éé"}', {maxBytes: 12})).resolves.toBeDefined();
  });

  it("validates maxBytes", async () => {
    expect((await rejection(parseJsonToRuneSet("{}", {maxBytes: 0}))).code).toBe("INVALID_VALUE");
    expect((await rejection(parseJsonToRuneSet("{}", {maxBytes: RAW_MAX_BYTES_CEILING + 1}))).code)
      .toBe("INVALID_VALUE");
  });

  it("rejects deep nesting before parsing and invalid JSON", async () => {
    expect((await rejection(parseJsonToRuneSet("[".repeat(100) + "]".repeat(100)))).code).toBe("LIMIT");
    expect((await rejection(parseJsonToRuneSet('{"a":'))).code).toBe("MALFORMED");
    expect((await rejection(parseJsonToRuneSet(<string><unknown>42))).code).toBe("MALFORMED");
  });

  it("ignores brackets inside strings when measuring depth", async () => {
    await expect(parseJsonToRuneSet(JSON.stringify({a: "[".repeat(200)}))).resolves.toBeDefined();
  });

  it("handles top-level object arrays, object-only roots, missing schema validator, and deep object nesting", async () => {
    await expect(convertInput({type: "object", properties: {a: {type: "string"}}}, "schema")).rejects.toThrow(/validation is required/);

    const arrayResult = await inferRuneSetFromJson([{a: 1}, {b: "x"}]);
    expect(arrayResult.runeSet.runes.length).toBeGreaterThanOrEqual(1);

    const objectOnly = await inferRuneSetFromJson({nested: {a: 1, b: "x"}, empty: null});
    expect(objectOnly.warnings.some((w) => w.includes("'empty'"))).toBe(true);
    expect(objectOnly.runeSet.runes.some((r) => r.name === "nested")).toBe(true);

    let deep: Record<string, unknown> = {leaf: 1};
    for (let i = 0; i < 70; i += 1) {
      deep = {next: deep};
    }
    expect((await rejection(inferRuneSetFromJson(deep))).code).toBe("LIMIT");
  });
});
