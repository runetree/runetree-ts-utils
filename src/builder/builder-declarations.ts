// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {isStave, RuneTreeErrorCode, type FieldConstraint, type RuneFieldInput, type RuneFieldType,
  type RuneInput} from "runetree";
import type {FieldDefinitionOptions, RuneEntries, RuneSetDeclaration} from "./builder-interfaces.js";
import {assertAllowedKeys, jsonEqual, ruleError, ruleMessage} from "./builder-helpers.js";
import {BUILDER_RULES, type RuneRulesShorthand} from "./builder-rules.js";
import {compileConstraints, normalizeFieldType} from "./builder-constraints.js";

const {hasOwn, entries: objectEntries, keys: objectKeys} = Object,
  {isArray} = Array,
  RESERVED_RUNE_NAMES = new Set(["root", "0"]);
type Runes = RuneSetDeclaration["runes"];
interface FieldMeta {type: RuneFieldType; required: boolean; constraint?: FieldConstraint;}
interface Relationships {
  runeBranches: Map<string, Set<string>>;
  runeParents: Map<string, Set<string>>;
  runeExplicitParents: Set<string>;
}
interface RuneCompilation extends Relationships {
  runes: Runes;
  runeFieldKeys: Map<string, string[]>;
}

function assertNoRelationConflict(key: string, rune: Record<string, unknown>): void {
  if (hasOwn(rune, "canContain") && hasOwn(rune, "branches")) {
    throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.rune.relation-conflict", {rune: key, pair: "canContain/branches"},
      {runeName: key, operation: "defineRuneSet"});
  }
  if (hasOwn(rune, "mustBeInside") && hasOwn(rune, "parents")) {
    throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.rune.relation-conflict", {rune: key, pair: "mustBeInside/parents"},
      {runeName: key, operation: "defineRuneSet"});
  }
}

function collectRunes(name: string, entries: RuneEntries): RuneSetDeclaration["runes"] {
  if (!isStave(name)) {
    throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.name.format");
  }
  if (!isArray(entries) || entries.length === 0) {
    throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.entries.empty");
  }

  const runes: RuneSetDeclaration["runes"] = Object.create(null);
  for (const entry of entries) {
    if (entry === null || typeof entry !== "object" || isArray(entry)) {
      throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.entry.shape");
    }
    const keys = objectKeys(entry),
      key = keys[0];
    if (keys.length !== 1 || key === undefined) {
      throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.entry.multiple");
    }
    const rune = entry[key];
    if (rune === null || typeof rune !== "object" || isArray(rune)) {
      throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.rune.declaration", {rune: key});
    }
    if (hasOwn(runes, key)) {
      throw ruleError(RuneTreeErrorCode.DUPLICATE_KEY, "builder.rune.duplicate", {rune: key});
    }
    assertAllowedKeys("Rune declaration " + key, ["fields", "props", "canContain", "mustBeInside", "parents",
      "branches", "extends", "rule", "minCount", "maxCount", "childKeys", "dataInfo"], rune);
    assertNoRelationConflict(key, <Record<string, unknown>>rune);
    if (hasOwn(rune, "rule")) {
      if (typeof rune.rule !== "string" || !hasOwn(BUILDER_RULES, rune.rule)) {
        throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.rule.unknown", {rune: key});
      }
      const [minCount, maxCount, childKeys] = BUILDER_RULES[<RuneRulesShorthand>rune.rule],
        structure = {minCount, maxCount, childKeys};
      for (const option of <const>["minCount", "maxCount", "childKeys"]) {
        if (hasOwn(rune, option) && rune[option] !== structure[option]) {
          throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.rule.conflict", {rune: key, option, rule: rune.rule});
        }
      }
      runes[key] = {...rune, ...structure};
    } else {
      runes[key] = rune;
    }
  }

  return runes;
}

function assertKnownRuneRef(name: string, sourceRune: string,
  runes: RuneSetDeclaration["runes"]): void {
  if (name === "root" || name === "0") {
    return;
  }
  if (!hasOwn(runes, name)) {
    throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.rune.unknown-ref", {rune: name, from: sourceRune},
      {runeName: sourceRune, operation: "defineRuneSet"});
  }
}

function constraintsEqual(left?: FieldConstraint, right?: FieldConstraint): boolean {
  return jsonEqual(left ?? {}, right ?? {});
}

function assertRuneNames(runeNames: readonly string[]): void {
  for (const key of runeNames) {
    if (RESERVED_RUNE_NAMES.has(key)) {
      throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.rune.reserved", {rune: key}, {runeName: key, operation: "defineRuneSet"});
    }
    if (!isStave(key)) {
      throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.rune.format", {rune: key}, {runeName: key, operation: "defineRuneSet"});
    }
  }
}

/**
 * Rune references in ID order. The RuneSet constructor numbers unslotted runes by code-unit name order
 * from 1 and the root is 0, so sorting names this way matches the numeric order it produces.
 */
function sortedRuneRefs(refs: Iterable<string>): string[] {
  const rank = (ref: string): string => (ref === "root" ? "" : ref);
  return Array.from(refs, (ref) => (ref === "0" ? "root" : ref)).sort((a, b) => {
    if (rank(a) === rank(b)) {
      return 0;
    }
    return rank(a) < rank(b) ? -1 : 1;
  });
}

function validateReferences(runeNames: readonly string[], runes: Runes): void {
  for (const name of runeNames) {
    const decl = runes[name];
    for (const ref of [...(decl?.canContain ?? decl?.branches ?? []),
      ...(decl?.mustBeInside ?? decl?.parents ?? []), ...(decl?.extends ?? [])]) {
      assertKnownRuneRef(ref, name, runes);
    }
  }
}

function compileField(fieldVal: FieldDefinitionOptions | string, key: string): FieldMeta {
  const typeStr = typeof fieldVal === "string" ? fieldVal : (fieldVal.type ?? "str"),
    type = normalizeFieldType(typeStr),
    options = typeof fieldVal === "object" ? fieldVal : undefined,
    constraint = compileConstraints(options ?? {}, type, true, key),
    required = options?.required !== false;
  return {type, required, ...(constraint ? {constraint} : {})};
}

function assertSharedField(key: string, existing: FieldMeta, incoming: FieldMeta): void {
  if (existing.type !== incoming.type) {
    throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.field.type-conflict", {key}, {operation: "defineRuneSet"});
  }
  if (existing.required !== incoming.required) {
    throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.field.required-conflict", {key}, {operation: "defineRuneSet"});
  }
  if (incoming.constraint !== undefined && !constraintsEqual(existing.constraint, incoming.constraint)) {
    throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.field.constraint-conflict", {key}, {operation: "defineRuneSet"});
  }
}

function collectFields(runeNames: readonly string[], runes: Runes): {
  unifiedFields: Map<string, FieldMeta>; runeFieldKeys: Map<string, string[]>;
} {
  const unifiedFields = new Map<string, FieldMeta>(), runeFieldKeys = new Map<string, string[]>();
  for (const name of runeNames) {
    const runeDecl = runes[name], keys: string[] = [];
    if (runeDecl?.fields) {
      for (const [key, value] of objectEntries(runeDecl.fields)) {
        keys.push(key);
        const incoming = compileField(value, key), existing = unifiedFields.get(key);
        if (!existing) {
          unifiedFields.set(key, incoming);
        } else {
          assertSharedField(key, existing, incoming);
        }
      }
    }
    runeFieldKeys.set(name, keys);
  }
  return {unifiedFields, runeFieldKeys};
}

/** Fields sorted by key and left unnumbered: the RuneSet constructor numbers them from 2 in this order. */
function compileFieldList(unifiedFields: Map<string, FieldMeta>): RuneFieldInput[] {
  return Array.from(unifiedFields.keys()).sort().map((key) => {
    const def = <FieldMeta>unifiedFields.get(key), entry: RuneFieldInput = {key, type: def.type};
    if (def.required) {
      entry.required = true;
    }
    if (def.constraint) {
      entry.constraint = def.constraint;
    }
    return entry;
  });
}

function declareRelationships(runeNames: readonly string[], runes: Runes): Relationships {
  const runeBranches = new Map<string, Set<string>>(), runeParents = new Map<string, Set<string>>(),
    runeExplicitParents = new Set<string>();
  for (const name of runeNames) {
    const decl = runes[name], branchSet = new Set<string>(), parentSet = new Set<string>(),
      rawBranches = decl ? decl.canContain ?? decl.branches : undefined;
    if (rawBranches) {
      for (const branch of rawBranches) {
        branchSet.add(branch);
      }
    }
    const rawParents = decl?.mustBeInside ?? decl?.parents;
    if (rawParents) {
      runeExplicitParents.add(name);
      for (const parent of rawParents) {
        parentSet.add(parent);
      }
    }
    runeBranches.set(name, branchSet);
    runeParents.set(name, parentSet);
  }
  return {runeBranches, runeParents, runeExplicitParents};
}

function propagateRelationships(name: string, relationships: Relationships): void {
  const {runeBranches, runeParents, runeExplicitParents} = relationships,
    branches = runeBranches.get(name) || [];
  for (const childName of branches) {
    if (childName !== "root" && runeParents.has(childName)) {
      const child = runeParents.get(childName);
      if (child) {
        child.add(name);
      }
    }
  }
  const parents = runeParents.get(name);
  if (parents) {
    for (const parentName of parents) {
      if (parentName !== "root" && parentName !== "0" && runeBranches.has(parentName)) {
        const parent = runeBranches.get(parentName);
        if (parent) {
          parent.add(name);
        }
      }
    }
  }
  if (parents && !runeExplicitParents.has(name)) {
    parents.add("root");
  }
}

function runeInputs(name: string, context: RuneCompilation) {
  const decl = context.runes[name],
    fKeys = context.runeFieldKeys.get(name), branches = context.runeBranches.get(name), parents = context.runeParents.get(name);
  if (!decl || !fKeys || !branches || !parents) {
    throw new Error(ruleMessage("internal.builder.incomplete", {rune: name}));
  }
  return {decl, fKeys, branches, parents};
}

/** Symbolic rune input; validateReferences has already rejected unknown references. */
function compileRune(name: string, context: RuneCompilation): RuneInput {
  const {decl, fKeys, branches, parents} = runeInputs(name, context),
    entry: RuneInput = {name,
      ...(hasOwn(decl, "minCount") && {minCount: decl.minCount}),
      ...(hasOwn(decl, "maxCount") && {maxCount: decl.maxCount}),
      ...(hasOwn(decl, "childKeys") && {childKeys: decl.childKeys})};
  if (fKeys.length > 0) {
    entry.fields = [...fKeys].sort();
  }
  if (parents.size > 0 || context.runeExplicitParents.has(name)) {
    entry.parents = sortedRuneRefs(parents);
  }
  if (branches.size > 0) {
    entry.branches = sortedRuneRefs(branches);
  }
  if (decl.extends && decl.extends.length > 0) {
    entry.extends = sortedRuneRefs(decl.extends);
  }
  if (decl.props && objectKeys(decl.props).length > 0) {
    entry.props = {...decl.props};
  }
  if (decl.dataInfo) {
    entry.dataInfo = true;
  }
  return entry;
}

/**
 * Compile in the original phase order so sharing and error priority remain stable. The output is symbolic:
 * the RuneSet constructor assigns every ID and resolves every name.
 */
export function compileRuneEntries(name: string, entries: RuneEntries): {fields: RuneFieldInput[]; runes: RuneInput[]} {
  const declarations = collectRunes(name, entries), names = objectKeys(declarations).sort();
  assertRuneNames(names);
  validateReferences(names, declarations);
  const {unifiedFields, runeFieldKeys} = collectFields(names, declarations),
    fields = compileFieldList(unifiedFields), relationships = declareRelationships(names, declarations);
  for (const runeName of names) {
    propagateRelationships(runeName, relationships);
  }
  const context: RuneCompilation = {runes: declarations, runeFieldKeys, ...relationships},
    runes = names.map((runeName) => compileRune(runeName, context));
  return {fields, runes};
}
