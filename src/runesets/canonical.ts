// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {ContractError, readRecord} from "../shared/error.js";

function compareKeys(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function encode(value: unknown, label: string): string {
  if (value === null) {
    throw new ContractError("INVALID_VALUE", `${label} is null.`);
  }
  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) {
        throw new ContractError("INVALID_VALUE", `${label} is not a finite number.`);
      }
      return JSON.stringify(value === 0 ? 0 : value);
    case "object": {
      if (Array.isArray(value)) {
        const parts: string[] = [];
        for (let index = 0; index < value.length; index += 1) {
          if (!Object.hasOwn(value, index)) {
            throw new ContractError("MALFORMED", `${label} contains a hole.`);
          }
          parts.push(encode(value[index], `${label}[${index}]`));
        }
        return `[${parts.join(",")}]`;
      }
      const record = readRecord(value, label),
        parts: string[] = [];
      for (const key of Object.keys(record).sort(compareKeys)) {
        const entry = record[key];
        if (entry === undefined) {
          throw new ContractError("INVALID_VALUE", `${label}.${key} is undefined.`);
        }
        parts.push(`${JSON.stringify(key)}:${encode(entry, `${label}.${key}`)}`);
      }
      return `{${parts.join(",")}}`;
    }
    default:
      throw new ContractError("INVALID_VALUE", `${label} is not JSON.`);
  }
}

/** Canonical JSON used by the rules projection and the baseline digest. */
export function canonicalJson(value: unknown): string {
  return encode(value, "value");
}
