// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Error oracle: every builder error, captured from the pre-move core builder, must be reproduced exactly:
// class, code, message, context (rule, args, operation, jdType), frozen state and the full cause chain.
import {readFileSync} from "node:fs";
import {describe, expect, test} from "vitest";
import {RuneTreeError} from "runetree";
import * as builder from "../../src/builder/index.js";
import {BUILDER_RULE_MESSAGES} from "../../src/shared/error-catalog.js";
import {builderErrorCases} from "./fixtures/builder-error-cases.mjs";
import {runCases} from "./fixtures/capture-error-oracle.mjs";

const oracle = JSON.parse(readFileSync(new URL("./fixtures/builder-error-oracle.json", import.meta.url), "utf8")),
  actual = runCases(builder);

describe("builder error oracle", () => {
  test("covers every case", () => {
    expect(Object.keys(actual.errors).sort()).toEqual(Object.keys(oracle.errors).sort());
  });

  test.each(builderErrorCases.map(([id]) => id))("%s", (id) => {
    expect(actual.errors[id]).toEqual(oracle.errors[id]);
  });

  test("successful calls return the recorded values", () => {
    expect(actual.values).toEqual(oracle.values);
  });

  test("covers every reachable builder rule", () => {
    const thrown = new Set(Object.values(oracle.errors).map((error) => error.rule)),
      // internal.builder.incomplete guards an internal invariant and cannot be reached through the API.
      expected = Object.keys(BUILDER_RULE_MESSAGES).filter((rule) => rule !== "internal.builder.incomplete");
    expect(expected.filter((rule) => !thrown.has(rule))).toEqual([]);
  });

  test("builder errors are instances of the one public RuneTreeError class", () => {
    const [, , args] = builderErrorCases.find(([id]) => id === "rune.duplicate");
    let error;
    try {
      builder.defineRuneSet(...args);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(RuneTreeError);
    expect(Object.isFrozen(error.context)).toBe(true);
  });
});
