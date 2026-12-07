// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import type {IRune, IRuneField, IRuneSet} from "runetree";
import {ContractError} from "../shared/error.js";

const builtinTypes: Record<string, string> = {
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
  /** Scalar types whose `enum` / `const` constraint narrows the emitted type to literals. */
  literalTypes = new Set(["str", "numb", "int32", "uint32", "safe-int", "enum-int"]),
  identifier = /^[$_\p{ID_Start}][$‌‍\p{ID_Continue}]*$/u,
  reservedNames = new Set(["class", "interface", "enum", "type", "namespace", "function", "default", "export",
    "import", "extends", "implements", "new", "var", "let", "const", "return", "if", "else", "switch", "case",
    "break", "continue", "for", "while", "do", "try", "catch", "finally", "throw", "with", "delete", "typeof",
    "void", "instanceof", "in", "this", "super", "null", "true", "false", "number", "string", "boolean",
    "symbol", "any", "unknown", "never", "object", "bigint", "await", "yield", "eval", "arguments",
    "package", "private", "protected", "public", "static", "debugger", "undefined", "Record"]);

function fieldType(field: IRuneField): string {
  const constraint = field.constraint;
  if (literalTypes.has(field.type) && constraint) {
    const kind = field.type === "str" ? "string" : "number";
    if (constraint.const !== undefined) {
      return typeof constraint.const === kind ? JSON.stringify(constraint.const) : "never";
    }
    if (constraint.enum?.length) {
      return constraint.enum.filter((value) => typeof value === kind).map((value) => JSON.stringify(value)).join(" | ") || "never";
    }
  }
  return Object.hasOwn(builtinTypes, field.type) ? builtinTypes[field.type] ?? "unknown" : "unknown";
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

function renderRune(runeSet: IRuneSet, rune: IRune, names: Map<number, string>): string {
  const lines = [
    "  rune: number; // fixed system value, must match the rune id",
    "  stave: string; // fixed system value, unique among siblings"
  ];
  for (const field of runeSet.getFieldsByRune(rune.id)) {
    if (field.id === 0 || field.id === 1) {
      continue;
    }
    const key = identifier.test(field.key) ? field.key : JSON.stringify(field.key);
    lines.push(`  ${key}${field.required ? "" : "?"}: ${fieldType(field)};`);
  }
  if (rune.childIds?.length) {
    const children = rune.childIds.map((id) => names.get(id)).join(" | ");
    lines.push(`  branches?: ${rune.childIds.length === 1 ? children : `(${children})`}[];`);
  }
  if (rune.dataInfo) {
    lines.push("  rtInfo?: { name: string; uniqId: string; created: number;"
      + " modified: number; [key: string]: string | number | boolean | object };");
  }
  return `export interface ${names.get(rune.id)} {\n${lines.join("\n")}\n}`;
}

/** Render resolved rune fields as TypeScript interfaces, leaf runes first. Throws on a recursive child graph. */
export function runeSetTypeScript(runeSet: IRuneSet, runeId?: number): string {
  const runes = runeSet.runes.filter((rune) => rune.id !== 0),
    names = uniqueNames(runes),
    ordered: IRune[] = [],
    visiting = new Set<number>(),
    visited = new Set<number>(),
    visit = (id: number): void => {
      const rune = runeSet.getRune(id);
      if (!rune || !names.has(id)) {
        throw new ContractError("INVALID_VALUE", `Rune ${id} is unavailable for TypeScript preview.`);
      }
      if (visiting.has(id)) {
        throw new ContractError("UNSUPPORTED", `Cannot order interfaces: recursive child relationship at '${rune.name}'.`);
      }
      if (visited.has(id)) {
        return;
      }
      visiting.add(id);
      for (const child of rune.childIds ?? []) {
        visit(child);
      }
      visiting.delete(id);
      visited.add(id);
      ordered.push(rune);
    };
  for (const id of runeId === undefined ? runes.map((rune) => rune.id) : [runeId]) {
    visit(id);
  }
  return ordered.map((rune) => renderRune(runeSet, rune, names)).join("\n\n");
}
