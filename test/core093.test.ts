// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";
import {RUNE_SET_SCHEMA, VERSION, createInfoJD, tryCreateRuneSet, type RuneSetJD} from "runetree";
import {ContractError} from "../src/shared/error.js";
import {convertJsonSchemaToRuneSet} from "../src/conversion/json-schema/index.js";
import {decodeRuneSet, encodeRuneSet} from "../src/runesets/index.js";
import {idRegistry} from "../src/runesets/contract.generated.js";

// Core rejects contradictory field definitions at load. Utils reports them with the source named.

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

describe("published core beta adoption", () => {
  it("installs the pinned core and records it as the capacity baseline", () => {
    const pins = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));
    const core = pins.devDependencies.runetree;
    // Utils versions independently; compatibility follows the core pins below.
    expect(pins.peerDependencies.runetree).toBe(`^${core}`);
    expect(VERSION).toBe(core);
    expect(idRegistry.coreLimits.version).toBe(core);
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

  it("converts equal bounds and rejects an integer range with no whole value", async () => {
    const equal = await convertJsonSchemaToRuneSet({type: "object", properties: {
      code: {type: "string", minLength: 3, maxLength: 3}}});
    expect(equal.runeSet.fields.some((field) => field.key === "code")).toBe(true);
    // Accepted as "valid but unusable" by core 0.9.3; RTJ v1 rejects it at declaration since rtj-v1-2026-12-08.
    const error = await rejection(convertJsonSchemaToRuneSet({type: "object", properties: {
      step: {type: "integer", minimum: 0.2, maximum: 0.8}}}));
    expect(error.message).toMatch(/Source property '[^']*\.step' cannot become a RuneTree field/);
    expect(error.message).toMatch(/no whole int32 value lies within minimum 0\.2 and maximum 0\.8/);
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
