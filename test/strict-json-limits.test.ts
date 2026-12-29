// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// UTF-8 byte counting and duplicate-name detection of the strict JSON reader, at exact boundaries.

import {describe, expect, it} from "vitest";
import {ContractError, parseJsonToRuneSet} from "../src/conversion/json/index.js";

async function rejection(promise: Promise<unknown>): Promise<ContractError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ContractError);
    return <ContractError>error;
  }
  throw new Error("Expected a ContractError.");
}

/** `{"a":"<value>"}`: 8 ASCII bytes around the value. */
const doc = (value: string): string => `{"a":"${value}"}`;

describe("maxBytes counts UTF-8 bytes", () => {
  it.each([
    ["a 3-byte character", "€", 11],
    ["a surrogate pair (4 bytes)", "😀", 12],
    ["a lone high surrogate (written as U+FFFD, 3 bytes)", "\ud800", 11],
    ["a lone low surrogate (3 bytes)", "\udc00", 11],
    ["a high surrogate followed by a letter (3 + 1 bytes)", "\ud800x", 12]
  ])("%s: accepts at the exact size and rejects one byte less", async (_label, value, bytes) => {
    const text = doc(value);
    expect(new TextEncoder().encode(text).length).toBe(bytes);
    await expect(parseJsonToRuneSet(text, {maxBytes: bytes})).resolves.toBeDefined();
    expect((await rejection(parseJsonToRuneSet(text, {maxBytes: bytes - 1}))).code).toBe("LIMIT");
  });

  it("rejects text with more UTF-16 units than maxBytes without encoding it", async () => {
    const text = doc("a".repeat(100));
    expect((await rejection(parseJsonToRuneSet(text, {maxBytes: text.length - 1}))).code).toBe("LIMIT");
  });
});

describe("duplicate property names", () => {
  it.each([
    ["spaces", '{"a" : 1, "a" : 2}'],
    ["tabs and line breaks", '{"a"\t\r\n: 1, "a"\n:2}']
  ])("are found with %s before the colon", async (_label, text) => {
    const error = await rejection(parseJsonToRuneSet(text));
    expect(error.code).toBe("MALFORMED");
    expect(error.message).toContain("Duplicate JSON property name 'a'");
  });

  it("do not confuse a string value followed by whitespace with a name", async () => {
    await expect(parseJsonToRuneSet('{"a": "x" , "b": "x" }')).resolves.toBeDefined();
  });
});
