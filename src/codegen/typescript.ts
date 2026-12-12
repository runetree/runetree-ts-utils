// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import type {IRune, IRuneField, IRuneSet, JDPrimitive} from "runetree";
import {ContractError} from "../shared/error.js";

const INT32_MIN = -2147483648,
  INT32_MAX = 2147483647,
  UINT32_MAX = 4294967295,
  TIMESTAMP_MS_LIMIT = 8640000000000000,
  builtinTypes: Record<string, string> = {
    stave: "string",
    rune: "number",
    str: "string",
    numb: "number",
    bool: "boolean",
    date: "string",
    uuid: "string",
    "uuid-v7": "string",
    hex: "string",
    base64url: "string",
    "timestamp-ms": "number",
    int32: "number",
    uint32: "number",
    "safe-int": "number",
    "enum-int": "number",
    vec2: "[number, number]",
    vec3: "[number, number, number]",
    vec4: "[number, number, number, number]",
    "ary-str": "string[]",
    "ary-num": "number[]",
    "ary-bool": "boolean[]",
    "ary-safe-int": "number[]",
    "obj-str": "Record<string, string>",
    "obj-num": "Record<string, number>",
    "obj-bool": "Record<string, boolean>",
    "obj-safe-int": "Record<string, number>"
  },
  isString = (value: unknown): value is string => typeof value === "string",
  isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value),
  isInteger = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value),
  isSafeInt = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value),
  isBoolean = (value: unknown): value is boolean => typeof value === "boolean",
  /** Scalar types whose `enum` / `const` constraint narrows the emitted type to literals. */
  scalarMatchers: Record<string, (value: unknown) => boolean> = {
    str: isString,
    date: isString,
    uuid: isString,
    "uuid-v7": isString,
    hex: isString,
    base64url: isString,
    numb: isFiniteNumber,
    int32: (value) => isInteger(value) && value >= INT32_MIN && value <= INT32_MAX,
    uint32: (value) => isInteger(value) && value >= 0 && value <= UINT32_MAX,
    "safe-int": isSafeInt,
    "enum-int": isInteger,
    "timestamp-ms": (value) => isInteger(value) && Math.abs(value) <= TIMESTAMP_MS_LIMIT,
    bool: isBoolean
  },
  /** Collection types whose `enum` constraint narrows array items or record values. */
  collectionMatchers: Record<string, (value: unknown) => boolean> = {
    "ary-str": isString,
    "ary-num": isFiniteNumber,
    "ary-safe-int": isSafeInt,
    "obj-str": isString,
    "obj-num": isFiniteNumber,
    "obj-safe-int": isSafeInt
  },
  identifier = /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u,
  reservedNames = new Set(["class", "interface", "enum", "type", "namespace", "function", "default", "export",
    "import", "extends", "implements", "new", "var", "let", "const", "return", "if", "else", "switch", "case",
    "break", "continue", "for", "while", "do", "try", "catch", "finally", "throw", "with", "delete", "typeof",
    "void", "instanceof", "in", "this", "super", "null", "true", "false", "number", "string", "boolean",
    "symbol", "any", "unknown", "never", "object", "bigint", "await", "yield", "eval", "arguments",
    "package", "private", "protected", "public", "static", "debugger", "undefined", "Record"]);

function uniqueLiterals(values: readonly JDPrimitive[], matches: (value: unknown) => boolean): string[] {
  const seen = new Set<string>(),
    literals: string[] = [];
  for (const value of values) {
    if (!matches(value)) {
      continue;
    }
    const rendered = JSON.stringify(value);
    if (!seen.has(rendered)) {
      seen.add(rendered);
      literals.push(rendered);
    }
  }
  return literals;
}

function fieldType(field: IRuneField): string {
  const constraint = field.constraint,
    scalarMatch = Object.hasOwn(scalarMatchers, field.type) ? scalarMatchers[field.type] : undefined;
  if (scalarMatch && constraint) {
    if (constraint.const !== undefined) {
      const allowedByEnum = constraint.enum === undefined || constraint.enum.includes(constraint.const);
      return scalarMatch(constraint.const) && allowedByEnum ? JSON.stringify(constraint.const) : "never";
    }
    if (constraint.enum !== undefined) {
      const literals = uniqueLiterals(constraint.enum, scalarMatch);
      return literals.length > 0 ? literals.join(" | ") : "never";
    }
  }
  const collectionMatch = Object.hasOwn(collectionMatchers, field.type) ? collectionMatchers[field.type] : undefined;
  if (collectionMatch && constraint?.enum !== undefined) {
    const literals = uniqueLiterals(constraint.enum, collectionMatch),
      member = literals.length > 0 ? literals.join(" | ") : "never";
    if (field.type.startsWith("ary-")) {
      return literals.length > 1 ? `(${member})[]` : `${member}[]`;
    }
    return `Record<string, ${member}>`;
  }
  return Object.hasOwn(builtinTypes, field.type) ? builtinTypes[field.type] ?? "unknown" : "unknown";
}

function assertRuneSet(runeSet: unknown): asserts runeSet is IRuneSet {
  if (runeSet === null || typeof runeSet !== "object") {
    throw new ContractError("MALFORMED", "RuneSet must be a loaded IRuneSet instance.");
  }
  const candidate = <Partial<IRuneSet>>runeSet;
  if (!Array.isArray(candidate.runes) || typeof candidate.getRune !== "function"
    || typeof candidate.getFieldsByRune !== "function") {
    throw new ContractError("MALFORMED", "RuneSet must be a loaded IRuneSet instance.");
  }
}

function allowedChildIds(runeSet: IRuneSet, rune: IRune): number[] {
  const seen = new Set<number>(),
    children: number[] = [];
  for (const childId of rune.childIds ?? []) {
    if (seen.has(childId)) {
      continue;
    }
    const child = runeSet.getRune(childId);
    if (!child || child.id === 0) {
      throw new ContractError("INVALID_VALUE", `Rune ${childId} is unavailable for TypeScript preview.`);
    }
    if (child.parentIds.includes(rune.id)) {
      seen.add(childId);
      children.push(childId);
    }
  }
  return children;
}

function uniqueNames(runes: IRune[]): Map<number, string> {
  const names = new Map<number, string>(),
    used = new Set<string>();
  for (const rune of runes) {
    let base = rune.name.replace(/[^\w$]/g, "_");
    if (/^\d/.test(base) || reservedNames.has(base)) {
      base = "_" + base;
    }
    let name = base,
      suffix = 2;
    while (used.has(name)) {
      name = `${base}_${suffix}`; suffix += 1;
    }
    used.add(name);
    names.set(rune.id, name);
  }
  return names;
}

const RUNE_DOC = "Fixed system value, must match the rune id.",
  NAMED_STAVE = "Named Rune: fixed stave name must be unique among siblings.",
  INDEXED_STAVE = "Indexed Rune: Auto assigned index name (\"rtIdx0\", \"rtIdx1\", etc). Append with \"rtIdxN\".",
  MIXED_STAVE = "Named or Indexed Rune: depends on the parent (unique fixed name, or \"rtIdx0\", \"rtIdx1\", etc).",
  NAMED_BRANCHES = "Named Rune: children have fixed staves that must be unique among siblings.",
  INDEXED_BRANCHES = "Indexed Rune: children get auto-assigned staves (\"rtIdx0\", \"rtIdx1\", etc). Append with \"rtIdxN\".";

/** Child-key modes of the parents a rune may sit under. Root collections are named. */
function parentKeyModes(runeSet: IRuneSet, rune: IRune): Set<"named" | "indexed"> {
  const modes = new Set<"named" | "indexed">();
  for (const parentId of rune.parentIds) {
    if (parentId === 0) {
      modes.add("named");
      continue;
    }
    const parent = runeSet.getRune(parentId);
    if (parent && (parent.childIds ?? []).includes(rune.id)) {
      modes.add(parent.childKeys === "indexed" ? "indexed" : "named");
    }
  }
  return modes;
}

/** Stored staves under indexed parents are always concrete position keys; named and mixed placements stay string. */
function staveProperty(runeSet: IRuneSet, rune: IRune): {doc: string; type: string} {
  const modes = parentKeyModes(runeSet, rune);
  if (modes.size > 1) {
    return {doc: MIXED_STAVE, type: "string"};
  }
  return modes.has("indexed") ? {doc: INDEXED_STAVE, type: "`rtIdx${number}`"} : {doc: NAMED_STAVE, type: "string"};
}

function renderRune(runeSet: IRuneSet, rune: IRune, names: Map<number, string>): string {
  const stave = staveProperty(runeSet, rune),
    lines = [
      `  /** ${RUNE_DOC} */`,
      "  rune: number;",
      `  /** ${stave.doc} */`,
      `  stave: ${stave.type};`
    ],
    childIds = allowedChildIds(runeSet, rune);
  for (const field of runeSet.getFieldsByRune(rune.id)) {
    if (field.id === 0 || field.id === 1) {
      continue;
    }
    const key = identifier.test(field.key) ? field.key : JSON.stringify(field.key);
    lines.push(`  ${key}${field.required ? "" : "?"}: ${fieldType(field)};`);
  }
  if (childIds.length > 0) {
    const children = childIds.map((id) => names.get(id)).join(" | ");
    lines.push(`  /** ${rune.childKeys === "indexed" ? INDEXED_BRANCHES : NAMED_BRANCHES} */`);
    lines.push(`  branches?: ${childIds.length === 1 ? children : `(${children})`}[];`);
  }
  if (rune.dataInfo) {
    lines.push("  rtInfo?: { name: string; uniqId: string; created: number; modified: number };");
  }
  return `export interface ${names.get(rune.id)} {\n${lines.join("\n")}\n}`;
}

/** Render resolved rune fields as TypeScript interfaces, leaf runes first, supporting recursive child graphs. */
export function runeSetTypeScript(runeSet: IRuneSet, runeId?: number): string {
  assertRuneSet(runeSet);
  if (runeId !== undefined && (typeof runeId !== "number" || !Number.isInteger(runeId))) {
    throw new ContractError("INVALID_VALUE", `Rune ${String(runeId)} is unavailable for TypeScript preview.`);
  }
  const runes = runeSet.runes.filter((rune) => rune.id !== 0),
    names = uniqueNames(runes),
    ordered: IRune[] = [],
    visited = new Set<number>(),
    visit = (id: number): void => {
      if (visited.has(id)) {
        return;
      }
      const rune = runeSet.getRune(id);
      if (!rune || !names.has(id)) {
        throw new ContractError("INVALID_VALUE", `Rune ${id} is unavailable for TypeScript preview.`);
      }
      visited.add(id);
      for (const child of allowedChildIds(runeSet, rune)) {
        visit(child);
      }
      ordered.push(rune);
    };
  for (const id of runeId === undefined ? runes.map((rune) => rune.id) : [runeId]) {
    visit(id);
  }
  return ordered.map((rune) => renderRune(runeSet, rune, names)).join("\n\n");
}
