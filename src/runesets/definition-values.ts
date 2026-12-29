// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {makeIndexedStave, type Info} from "runetree";
import {ContractError, readRecord} from "../shared/error.js";

const INFO_KEYS = ["name", "uniqId", "created", "modified"];

export function readArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    throw new ContractError("MALFORMED", `${label} must be an array.`);
  }
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index)) {
      throw new ContractError("MALFORMED", `${label} contains a hole.`);
    }
  }
  return value;
}

export function requireKeys(record: Record<string, unknown>, allowed: ReadonlySet<string>, label: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new ContractError("UNKNOWN_MEMBER", `${label}.${key} is not a definition member.`);
    }
  }
}

export function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ContractError("INVALID_VALUE", `${label} must be a finite number.`);
  }
  return value === 0 ? 0 : value;
}

export function uint32(value: unknown, label: string): number {
  const number = finiteNumber(value, label);
  if (!Number.isInteger(number) || number < 0 || number > 0xffffffff) {
    throw new ContractError("INVALID_VALUE", `${label} must be a uint32.`);
  }
  return number;
}

export function text(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new ContractError("INVALID_VALUE", `${label} must be a string.`);
  }
  return value;
}

export function flag(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new ContractError("INVALID_VALUE", `${label} must be boolean.`);
  }
  return value;
}

export function valueKind(value: string | number | boolean): "string" | "number" | "boolean" {
  if (typeof value === "string") {
    return "string";
  }
  if (typeof value === "boolean") {
    return "boolean";
  }
  return "number";
}

export function valueSlot(kind: "string" | "number" | "boolean"): "stringValue" | "numberValue" | "booleanValue" {
  if (kind === "string") {
    return "stringValue";
  }
  if (kind === "number") {
    return "numberValue";
  }
  return "booleanValue";
}

export function primitive(value: unknown, label: string): string | number | boolean {
  if (typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  return finiteNumber(value, label);
}

export function copyInfo(value: unknown): Info {
  const record = readRecord(value, "rtInfo");
  requireKeys(record, new Set(INFO_KEYS), "rtInfo");
  for (const key of INFO_KEYS) {
    if (!Object.hasOwn(record, key)) {
      throw new ContractError("MALFORMED", `rtInfo.${key} is required.`);
    }
  }
  return {
    name: text(record["name"], "rtInfo.name"),
    uniqId: text(record["uniqId"], "rtInfo.uniqId"),
    created: finiteNumber(record["created"], "rtInfo.created"),
    modified: finiteNumber(record["modified"], "rtInfo.modified")
  };
}

export function idList(value: unknown, label: string, minimum: number, maximum: number, count: number): number[] {
  const entries = readArray(value, label);
  if (entries.length > count) {
    throw new ContractError("LIMIT", `${label} exceeds ${count} entries.`);
  }
  return entries.map((entry, index) => {
    const id = uint32(entry, `${label}[${index}]`);
    if (id < minimum || id > maximum) {
      throw new ContractError("INVALID_VALUE", `${label}[${index}] is outside ${minimum}..${maximum}.`);
    }
    return id;
  });
}

export function children(record: Record<string, unknown>, label: string): Array<Record<string, unknown>> {
  if (!Object.hasOwn(record, "branches")) {
    return [];
  }
  return readArray(record["branches"], `${label}.branches`)
    .map((entry, index) => readRecord(entry, `${label}.branches[${index}]`));
}

export function indexed(records: ReadonlyArray<Record<string, unknown>>, label: string): void {
  records.forEach((record, index) => {
    if (record["stave"] !== makeIndexedStave(index)) {
      throw new ContractError("MALFORMED", `${label} stave must be ${makeIndexedStave(index)}.`);
    }
  });
}

export function presentFlag(record: Record<string, unknown>, key: string, label: string): boolean {
  if (!Object.hasOwn(record, key)) {
    return false;
  }
  if (record[key] !== true) {
    throw new ContractError("INVALID_VALUE", `${label}.${key} must be true when present.`);
  }
  return true;
}
