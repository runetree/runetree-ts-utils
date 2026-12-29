// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {
  RUNE_SET_SCHEMA, tryCreateRuneSet,
  type Info, type RuneFieldJD, type RuneJD, type RuneSetJD
} from "runetree";
import {idRegistry, identities} from "./contract.generated.js";
import {ContractError} from "../shared/error.js";
import {formatRuneTreeError} from "../shared/error-format.js";

const DEFINITION_RUNE = "RuneSetDefinition";

export interface DeclarationBlock {
  readonly fields: readonly RuneFieldJD[];
  readonly runes: readonly RuneJD[];
}

export const DEFINITION_EPOCH = 1732147200000;

export const DEFINITION_RUNESET_INFO: Info = {
  name: "RuneSetDefinition",
  uniqId: identities.families.find((family) => family.family === "runeset-definition")?.uniqId
    ?? identities.families[0].uniqId,
  created: DEFINITION_EPOCH,
  modified: DEFINITION_EPOCH
};

function runeId(name: string): number {
  const rune = idRegistry.definition.runes.find((entry) => entry.name === name);
  if (!rune) {
    throw new ContractError("INVALID_VALUE", `Definition rune ${name} is not in the registry.`);
  }
  return rune.id;
}

function fieldsFor(name: string): RuneFieldJD[] {
  const fields: RuneFieldJD[] = [];
  for (const field of idRegistry.definition.fields) {
    if (!field.runes.some((owner) => owner === name)) {
      continue;
    }
    const declared: RuneFieldJD = {id: field.id, key: field.key, type: field.type};
    if (field.required) {
      declared.required = true;
    }
    fields.push(declared);
  }
  return fields;
}

function runeDeclaration(name: string): RuneJD {
  const source = idRegistry.definition.runes.find((entry) => entry.name === name);
  if (!source) {
    throw new ContractError("INVALID_VALUE", `Definition rune ${name} is not in the registry.`);
  }
  const declared: RuneJD = {id: source.id, name: source.name},
    fieldIds = fieldsFor(name).map((field) => field.id);
  if (fieldIds.length > 0) {
    declared.fields = fieldIds;
  }
  const childIds = source.children.map((child) => runeId(child));
  if (childIds.length > 0) {
    declared.childIds = childIds;
  }
  const parentIds = idRegistry.definition.runes
    .filter((entry) => entry.children.some((child) => child === name))
    .map((entry) => entry.id);
  if (parentIds.length > 0) {
    declared.parentIds = parentIds;
  }
  if (source.childKeys === "indexed") {
    declared.childKeys = "indexed";
  }
  if (name === DEFINITION_RUNE) {
    declared.dataInfo = true;
    declared.minCount = 1;
    declared.maxCount = 1;
  }
  return declared;
}

/** Shared rune and field declarations for the standalone and composed vocabularies. */
export function definitionDeclarations(): DeclarationBlock {
  const fields: RuneFieldJD[] = [],
    seen = new Set<number>();
  for (const field of idRegistry.definition.fields) {
    if (seen.has(field.id)) {
      continue;
    }
    seen.add(field.id);
    const declared: RuneFieldJD = {id: field.id, key: field.key, type: field.type};
    if (field.required) {
      declared.required = true;
    }
    fields.push(declared);
  }
  return {
    fields,
    runes: idRegistry.definition.runes.map((rune) => runeDeclaration(rune.name))
  };
}

/** Inert fields that keep a composed vocabulary's field IDs contiguous through the reserved block. */
export function reservedDefinitionFields(): RuneFieldJD[] {
  const assigned = idRegistry.definition.fields.map((field) => field.id),
    lastAssigned = assigned.reduce((max, id) => Math.max(max, id), 1),
    reserved: RuneFieldJD[] = [];
  for (let id = lastAssigned + 1; id < idRegistry.familyBlock.fieldIdRange[0]; id += 1) {
    reserved.push({id, key: `reservedField${String(id).padStart(2, "0")}`, type: "str"});
  }
  return reserved;
}

/** Inert runes that keep a composed vocabulary's rune IDs contiguous through the reserved block. */
export function reservedDefinitionRunes(): RuneJD[] {
  const assigned = idRegistry.definition.runes.map((rune) => rune.id),
    lastAssigned = assigned.reduce((max, id) => Math.max(max, id), 0),
    reserved: RuneJD[] = [];
  for (let id = lastAssigned + 1; id < idRegistry.familyBlock.runeIdRange[0]; id += 1) {
    reserved.push({id, name: `ReservedRune${String(id).padStart(2, "0")}`});
  }
  return reserved;
}

function linkDeclaredParents(runes: RuneJD[]): void {
  const byId = new Map(runes.map((rune) => [rune.id, rune]));
  for (const rune of runes) {
    for (const childId of rune.childIds ?? []) {
      const child = byId.get(childId);
      if (!child) {
        throw new ContractError("INVALID_VALUE", `Rune ${rune.name} names missing child ${String(childId)}.`);
      }
      const parents = new Set(child.parentIds ?? []);
      parents.delete(0);
      parents.add(rune.id);
      child.parentIds = [...parents].sort((left, right) => left - right);
    }
  }
}

function assertContiguousRunes(runes: readonly RuneJD[]): void {
  const ids = [...runes].map((rune) => rune.id).sort((left, right) => left - right);
  for (let index = 0; index < ids.length; index += 1) {
    if (ids[index] !== index + 1) {
      throw new ContractError("INVALID_VALUE", "Composed rune IDs must be exactly 1..n with no gaps.");
    }
  }
}

function portableRuneSet(input: RuneSetJD): RuneSetJD {
  const created = tryCreateRuneSet(input);
  if (!created.ok) {
    throw new ContractError("INVALID_VALUE", formatRuneTreeError(created.error, {chain: false}), {cause: created.error});
  }
  return created.value.toRTJ();
}

function assertFamilyIds(entries: ReadonlyArray<{id: number}>, range: readonly [number, number], kind: "rune" | "field"): void {
  const [start, end] = range,
    ids = entries.map((entry) => entry.id).sort((left, right) => left - right);
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index];
    if (id !== start + index || id < start || id > end) {
      throw new ContractError("INVALID_VALUE", `Family ${kind} IDs must be contiguous from ${start}.`);
    }
  }
}

/**
 * Definition declarations, reserved runes, and a family block whose rune IDs start at the family range.
 * The returned value is the portable RuneSet core exports.
 */
export function composeVocabulary(family: DeclarationBlock, info: Info = DEFINITION_RUNESET_INFO): RuneSetJD {
  const definition = definitionDeclarations(),
    reserved = reservedDefinitionRunes();
  assertFamilyIds(family.runes, idRegistry.familyBlock.runeIdRange, "rune");
  assertFamilyIds(family.fields, idRegistry.familyBlock.fieldIdRange, "field");
  const reservedFields = reservedDefinitionFields(),
    seenFields = new Set([...definition.fields, ...reservedFields].map((field) => field.id));
  for (const field of family.fields) {
    if (seenFields.has(field.id)) {
      throw new ContractError("INVALID_VALUE", `Family field ${field.id} collides with a definition field.`);
    }
    seenFields.add(field.id);
  }
  const fieldKeys = new Set<string>();
  for (const field of [...definition.fields, ...reservedFields, ...family.fields]) {
    if (fieldKeys.has(field.key)) {
      throw new ContractError("DUPLICATE_ID", `Field key ${field.key} is repeated.`);
    }
    fieldKeys.add(field.key);
  }
  const names = new Set<string>();
  for (const rune of [...definition.runes, ...reserved, ...family.runes]) {
    if (names.has(rune.name)) {
      throw new ContractError("DUPLICATE_ID", `Rune name ${rune.name} is repeated.`);
    }
    names.add(rune.name);
  }
  const runes = [...definition.runes, ...reserved, ...family.runes];
  linkDeclaredParents(runes);
  assertContiguousRunes(runes);
  return portableRuneSet({
    $id: RUNE_SET_SCHEMA,
    rtInfo: {...info},
    fields: [...definition.fields, ...reservedFields, ...family.fields],
    runes
  });
}

export function definitionVocabulary(info: Info = DEFINITION_RUNESET_INFO): RuneSetJD {
  const declarations = definitionDeclarations();
  return portableRuneSet({
    $id: RUNE_SET_SCHEMA,
    rtInfo: {...info},
    fields: [...declarations.fields],
    runes: [...declarations.runes],
    version: 1
  });
}
