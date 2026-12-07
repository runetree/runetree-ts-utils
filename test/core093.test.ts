// SPDX-FileCopyrightText: 2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from "vitest";
import {RUNE_SET_SCHEMA, VERSION, createInfoJD, tryCreateRuneSet, type RuneSetJD} from "runetree";
import {ContractError} from "../src/shared/error.js";
import {convertJsonSchemaToRuneSet} from "../src/conversion/json-schema/index.js";
import {decodeRuneSet, encodeRuneSet} from "../src/runesets/index.js";
import {idRegistry} from "../src/runesets/contract.generated.js";

// Core 0.9.3 rejects contradictory field definitions at load. Utils reports them with the source named.

const contradictory = (): RuneSetJD => ({$id: RUNE_SET_SCHEMA, rtInfo: createInfoJD("contradictory"),
  fields: [{id: 2, key: "title", type: "str", constraint: {minLength: 5, maxLength: 3}}],
  runes: [{id: 1, name: "entry", parentIds: [0], fields: [2]}]});

async function rejection(promise: Promise<unknown>): Promise<ContractError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ContractError);
    return <ContractError>error;
  }
  throw new Error("Expected a rejection.");
}

describe("core 0.9.3 adoption", () => {
  it("supports the core 0.9.3 contract with compatible patch and prerelease builds", () => {
    const [major, minor, patch] = VERSION.split("-")[0]!.split(".").map(Number);
    expect(major).toBe(0);
    expect(minor).toBe(9);
    expect(patch).toBeGreaterThanOrEqual(3);
    expect(idRegistry.coreLimits.version).toBe("0.9.3");
    expect(tryCreateRuneSet(contradictory()).ok).toBe(false);
  });

  it("names the source property when a JSON Schema converts to a contradictory field", async () => {
    const error = await rejection(convertJsonSchemaToRuneSet({type: "object", properties: {
      title: {type: "string", minLength: 5, maxLength: 3}}}));
    expect(error.code).toBe("INVALID_VALUE");
    expect(error.message).toMatch(/Source property '[^']*\.title' cannot become a RuneTree field/);
    expect(error.message).toMatch(/minLength 5 is greater than maxLength 3/);
    expect(error.cause).toBeInstanceOf(Error);
  });

  it("reports impossible const and empty numeric ranges from a JSON Schema", async () => {
    for (const [schema, pattern] of <const>[
      [{type: "string", const: "ab", minLength: 3}, /const "ab" does not satisfy minLength/],
      [{type: "number", minimum: 10, maximum: 5}, /no numb value satisfies minimum 10 and maximum 5/],
      [{type: "integer", exclusiveMinimum: 0, exclusiveMaximum: 0}, /exclusiveMinimum 0 and exclusiveMaximum 0/]
    ]) {
      const error = await rejection(convertJsonSchemaToRuneSet({type: "object", properties: {value: schema}}));
      expect(error.message).toMatch(pattern);
    }
  });

  it("still converts equal bounds and tier 2 (valid but unusable) ranges", async () => {
    const equal = await convertJsonSchemaToRuneSet({type: "object", properties: {
      code: {type: "string", minLength: 3, maxLength: 3}}});
    expect(equal.runeSet.fields.some((field) => field.key === "code")).toBe(true);
    const unusable = await convertJsonSchemaToRuneSet({type: "object", properties: {
      step: {type: "integer", minimum: 0.2, maximum: 0.8}}});
    expect(unusable.runeSet.fields.some((field) => field.key === "step")).toBe(true);
  });

  it("refuses to encode a contradictory definition and keeps the reason", () => {
    let caught: unknown;
    try {
      encodeRuneSet(contradictory());
    } catch (error) {
      caught = error;
    }
    if (caught === undefined) {
      // The encoder accepted it structurally; decoding must then reject it with the reason.
      const decoded = decodeRuneSet(encodeRuneSet(contradictory()));
      expect(decoded.ok).toBe(false);
      if (!decoded.ok) expect(decoded.error.message).toMatch(/minLength 5 is greater than maxLength 3/);
    } else {
      expect(caught).toBeInstanceOf(ContractError);
      expect((<Error>caught).message).toMatch(/minLength 5 is greater than maxLength 3/);
    }
  });
});
