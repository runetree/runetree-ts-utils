// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {DEFAULT_RAW_MAX_BYTES, RAW_MAX_BYTES_CEILING} from "runetree";
import {ContractError} from "../../shared/error.js";

/** Options for the `parse*` text entry points. */
export interface ParseTextOptions {
  /**
   * Largest accepted text, in UTF-8 bytes. Defaults to core `DEFAULT_RAW_MAX_BYTES`; at most
   * `RAW_MAX_BYTES_CEILING`. Take it from application policy, never from the uploaded text.
   */
  maxBytes?: number;
}

function resolveMaxBytes(options: ParseTextOptions | undefined): number {
  const value = options?.maxBytes ?? DEFAULT_RAW_MAX_BYTES;
  if (!Number.isSafeInteger(value) || value < 1 || value > RAW_MAX_BYTES_CEILING) {
    throw new ContractError("INVALID_VALUE", `maxBytes must be an integer from 1 to ${RAW_MAX_BYTES_CEILING}.`);
  }
  return value;
}

/** True when the UTF-8 encoding of `text` is longer than `limit` bytes. Stops counting at the limit. */
function exceedsUtf8Bytes(text: string, limit: number): boolean {
  if (text.length > limit) {
    return true;
  }
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit < 0x80) {
      bytes += 1;
    } else if (unit < 0x800) {
      bytes += 2;
    } else if (unit >= 0xd800 && unit <= 0xdbff && (text.charCodeAt(index + 1) & 0xfc00) === 0xdc00) {
      bytes += 4;
      index += 1;
    } else {
      bytes += 3; // Includes a lone surrogate, which an encoder writes as U+FFFD.
    }
    if (bytes > limit) {
      return true;
    }
  }
  return false;
}

/** Index of the closing quote of the string that opens at `start`. */
function stringEnd(text: string, start: number): number {
  let index = start + 1;
  while (index < text.length && text[index] !== "\"") {
    index += text[index] === "\\" ? 2 : 1;
  }
  return index;
}

/** Reject nesting deeper than `maxDepth` before JSON.parse sees it. Strings are skipped. */
function checkDepth(text: string, maxDepth: number): void {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\"") {
      index = stringEnd(text, index);
    } else if (char === "{" || char === "[") {
      depth += 1;
      if (depth > maxDepth) {
        throw new ContractError("LIMIT", `JSON nesting exceeds ${maxDepth} levels.`);
      }
    } else if (char === "}" || char === "]") {
      depth -= 1;
    }
  }
}

/** Call only on text JSON.parse accepted. Throws on a repeated property name within one object. */
function rejectDuplicateNames(text: string): void {
  const stack: Array<Set<string> | undefined> = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "{" || char === "[") {
      stack.push(char === "{" ? new Set<string>() : undefined);
    } else if (char === "}" || char === "]") {
      stack.pop();
    } else if (char === "\"") {
      const start = index;
      index = stringEnd(text, index);
      let after = index + 1;
      while (after < text.length && (text[after] === " " || text[after] === "\t" || text[after] === "\n"
        || text[after] === "\r")) {
        after += 1;
      }
      if (text[after] === ":") {
        const name = <string>JSON.parse(text.slice(start, index + 1)),
          names = stack[stack.length - 1];
        if (names?.has(name)) {
          throw new ContractError("MALFORMED", `Duplicate JSON property name '${name.slice(0, 64)}'.`);
        }
        names?.add(name);
      }
    }
  }
}

/**
 * Parse untrusted JSON text: bounded size and depth, standard JSON grammar, and no repeated property names
 * (plain JSON.parse silently keeps the last one).
 */
export function parseStrictJson(text: unknown, maxDepth: number, options?: ParseTextOptions): unknown {
  if (typeof text !== "string") {
    throw new ContractError("MALFORMED", "JSON text must be a string.");
  }
  const maxBytes = resolveMaxBytes(options);
  if (exceedsUtf8Bytes(text, maxBytes)) {
    throw new ContractError("LIMIT", `JSON text exceeds ${maxBytes} bytes.`);
  }
  checkDepth(text, maxDepth);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    throw new ContractError("MALFORMED", "Invalid JSON: " + (cause instanceof Error ? cause.message : String(cause)), {cause});
  }
  rejectDuplicateNames(text);
  return parsed;
}
