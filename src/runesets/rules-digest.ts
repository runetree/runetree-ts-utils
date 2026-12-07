// SPDX-FileCopyrightText: 2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {RuneFieldType, RUNESET_LIMITS} from "runetree";
import {canonicalJson} from "./canonical.js";
import {ContractError, readRecord, rejectPrototypeName} from "../shared/error.js";
import {sha256Hex} from "./sha256.js";
import {algorithms} from "./contract.generated.js";

const IGNORED_ROOT = new Set(["$id", "rtInfo", "version", "lang"]),
  FIELD_KEYS = new Set(["id", "key", "type", "required", "constraint"]),
  RUNE_KEYS = new Set(["id", "name", "fields", "extendIds", "parentIds", "childIds",
    "minCount", "maxCount", "childKeys", "props", "dataInfo"]),
  NUMERIC_CONSTRAINTS = new Set(["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum",
    "minLength", "maxLength", "minItems", "maxItems", "minProperties", "maxProperties", "multipleOf"]),
  CONSTRAINT_KEYS = new Set([...NUMERIC_CONSTRAINTS, "enum", "const", "uniqueItems"]),
  TYPE_ALIASES: Readonly<Record<string, string>> = {
    string: "str",
    number: "numb",
    float: "numb",
    boolean: "bool",
    integer: "int32",
    int: "int32",
    uint: "uint32"
  },
  USER_FIELD_TYPES = new Set<string>(Object.values(RuneFieldType)
    .filter((type) => type !== RuneFieldType.KEY && type !== RuneFieldType.ID));

function integer(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new ContractError("INVALID_VALUE", `${label} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ContractError("INVALID_VALUE", `${label} must be a finite number.`);
  }
  return value === 0 ? 0 : value;
}

function primitive(value: unknown, label: string): string | number | boolean {
  if (typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  return finite(value, label);
}

function idList(value: unknown, label: string, min: number, max: number, absent: readonly number[]): number[] {
  if (value === undefined) {
    return [...absent];
  }
  if (!Array.isArray(value)) {
    throw new ContractError("MALFORMED", `${label} must be an array.`);
  }
  if (value.length === 0) {
    return [...absent];
  }
  const ids = value.map((entry, index) => integer(entry, `${label}[${index}]`, min, max));
  return [...new Set(ids)].sort((left, right) => left - right);
}

function normalizeType(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new ContractError("UNKNOWN_TYPE", `${label} type must be a string.`);
  }
  const normalized = TYPE_ALIASES[value] ?? value;
  if (!USER_FIELD_TYPES.has(normalized)) {
    throw new ContractError("UNKNOWN_TYPE", `${label} has unknown type '${value}'.`);
  }
  return normalized;
}

function projectConstraint(value: unknown, label: string): Record<string, unknown> | undefined {
  if (value === undefined) {
    return undefined;
  }
  const record = readRecord(value, label),
    projected: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    if (!CONSTRAINT_KEYS.has(key)) {
      throw new ContractError("UNKNOWN_MEMBER", `${label}.${key} is not a constraint keyword.`);
    }
    const entry = record[key];
    if (NUMERIC_CONSTRAINTS.has(key)) {
      projected[key] = finite(entry, `${label}.${key}`);
    } else if (key === "uniqueItems") {
      if (typeof entry !== "boolean") {
        throw new ContractError("INVALID_VALUE", `${label}.uniqueItems must be boolean.`);
      }
      if (entry) {
        projected[key] = true;
      }
    } else if (key === "const") {
      projected[key] = primitive(entry, `${label}.const`);
    } else if (!Array.isArray(entry)) {
      throw new ContractError("MALFORMED", `${label}.enum must be an array.`);
    } else {
      projected[key] = entry.map((choice, index) => primitive(choice, `${label}.enum[${index}]`));
    }
  }
  return Object.keys(projected).length === 0 ? undefined : projected;
}

function projectProps(value: unknown, label: string): Record<string, string | number | boolean> | undefined {
  if (value === undefined) {
    return undefined;
  }
  const record = readRecord(value, label),
    projected: Record<string, string | number | boolean> = {};
  for (const key of Object.keys(record)) {
    rejectPrototypeName(key, label);
    const entry = record[key];
    if (entry === undefined) {
      throw new ContractError("INVALID_VALUE", `${label}.${key} is undefined.`);
    }
    projected[key] = primitive(entry, `${label}.${key}`);
  }
  return Object.keys(projected).length === 0 ? undefined : projected;
}

function requireKnown(record: Record<string, unknown>, allowed: ReadonlySet<string>, label: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new ContractError("UNKNOWN_MEMBER", `${label}.${key} is not part of the rules projection.`);
    }
  }
}

function count(value: unknown, label: string): number {
  if (value === undefined) {
    return 0;
  }
  return integer(value, label, 0, Number.MAX_SAFE_INTEGER);
}

function projectField(value: unknown, index: number): {
  id: number;
  key: string;
  required: boolean;
  type: string;
  constraint?: Record<string, unknown>;
} {
  const label = `fields[${index}]`,
    record = readRecord(value, label);
  requireKnown(record, FIELD_KEYS, label);
  const id = integer(record["id"], `${label}.id`, 2, RUNESET_LIMITS.fieldIdSlots - 1);
  if (typeof record["key"] !== "string") {
    throw new ContractError("INVALID_VALUE", `${label}.key must be a string.`);
  }
  const required = record["required"];
  if (required !== undefined && typeof required !== "boolean") {
    throw new ContractError("INVALID_VALUE", `${label}.required must be boolean.`);
  }
  const projected: {id: number; key: string; required: boolean; type: string; constraint?: Record<string, unknown>} = {
      id,
      key: record["key"],
      required: required === true,
      type: normalizeType(record["type"], label)
    },
    constraint = projectConstraint(record["constraint"], `${label}.constraint`);
  if (constraint) {
    projected.constraint = constraint;
  }
  return projected;
}

function projectRune(value: unknown, index: number): Record<string, unknown> {
  const label = `runes[${index}]`,
    record = readRecord(value, label);
  requireKnown(record, RUNE_KEYS, label);
  const id = integer(record["id"], `${label}.id`, 1, RUNESET_LIMITS.runeIdSlots - 1);
  if (typeof record["name"] !== "string") {
    throw new ContractError("INVALID_VALUE", `${label}.name must be a string.`);
  }
  const childKeys = record["childKeys"] === undefined ? "named" : record["childKeys"];
  if (childKeys !== "named" && childKeys !== "indexed") {
    throw new ContractError("INVALID_VALUE", `${label}.childKeys must be named or indexed.`);
  }
  const dataInfo = record["dataInfo"];
  if (dataInfo !== undefined && typeof dataInfo !== "boolean") {
    throw new ContractError("INVALID_VALUE", `${label}.dataInfo must be boolean.`);
  }
  const projected: Record<string, unknown> = {
      childIds: idList(record["childIds"], `${label}.childIds`, 1, RUNESET_LIMITS.maxRunes, []),
      childKeys,
      dataInfo: dataInfo === true,
      extendIds: idList(record["extendIds"], `${label}.extendIds`, 1, RUNESET_LIMITS.maxRunes, []),
      fields: idList(record["fields"], `${label}.fields`, 2, RUNESET_LIMITS.fieldIdSlots - 1, []),
      id,
      maxCount: count(record["maxCount"], `${label}.maxCount`),
      minCount: count(record["minCount"], `${label}.minCount`),
      name: record["name"],
      parentIds: idList(record["parentIds"], `${label}.parentIds`, 0, RUNESET_LIMITS.maxRunes, [0])
    },
    props = projectProps(record["props"], `${label}.props`);
  if (props) {
    projected["props"] = props;
  }
  return projected;
}

function uniqueById(records: ReadonlyArray<{id: number}>, label: string): void {
  const seen = new Set<number>();
  for (const record of records) {
    if (seen.has(record.id)) {
      throw new ContractError("DUPLICATE_ID", `${label} repeats id ${record.id}.`);
    }
    seen.add(record.id);
  }
}

/** Canonical rules projection. Domain prefix and hashing are separate. */
export function rulesCanonical(definition: unknown): string {
  const root = readRecord(definition, "RuneSet");
  for (const key of Object.keys(root)) {
    if (!IGNORED_ROOT.has(key) && key !== "fields" && key !== "runes") {
      throw new ContractError("UNKNOWN_MEMBER", `RuneSet.${key} is not part of the rules projection.`);
    }
  }
  if (!Array.isArray(root["fields"]) || !Array.isArray(root["runes"])) {
    throw new ContractError("MALFORMED", "RuneSet fields and runes must be arrays.");
  }
  const fields = root["fields"].map((entry, index) => projectField(entry, index)),
    runes = root["runes"].map((entry, index) => projectRune(entry, index));
  uniqueById(fields, "fields");
  uniqueById(runes.map((rune) => {
    return {id: <number>rune["id"]}; 
  }), "runes");
  fields.sort((left, right) => left.id - right.id);
  runes.sort((left, right) => <number>left["id"] - <number>right["id"]);
  return canonicalJson({fields, runes});
}

/** SHA-256 of the versioned rules projection. */
export function rulesDigest(definition: unknown): string {
  const text = `${algorithms.rulesDigest.domain}\n${rulesCanonical(definition)}`;
  return sha256Hex(new TextEncoder().encode(text));
}
