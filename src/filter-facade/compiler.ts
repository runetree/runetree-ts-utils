// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {
  RuneFieldType,
  resultOk,
  type IRune,
  type IRuneField,
  type IRuneSet,
  type IRuneTree,
  type JDValue
} from "runetree";
import {DIAGNOSTIC_LIMITS, facadeError} from "./errors.js";
import type {
  AnyFilterOptions,
  FacadeResult,
  FieldMetadata,
  FilterContext,
  FilterFieldType,
  FilterOptions,
  FilterSummary,
  RuneMetadata,
  RuneSetMetadata
} from "./types.js";

const VALID_FIELD_TYPES = new Set<string>(
    Object.values(RuneFieldType).filter((type) => type !== RuneFieldType.KEY && type !== RuneFieldType.ID)
  ),
  RESERVED_FIELD_KEYS = new Set(["rune", "stave", "branches", "rtInfo"]),
  ALLOWED_FILTER_KEYS = new Set(["id", "type", "pattern", "rune", "input", "output"]),
  RESERVED_ROOT_SELECTORS = new Set<number | string>([0, "rtRootBase", "root"]);

export interface CompiledFilter {
  readonly id: string;
  readonly type: FilterFieldType;
  readonly pattern: RegExp;
  readonly rune?: number | string | undefined;
  readonly input?: ((value: unknown, context: FilterContext) => unknown) | undefined;
  readonly output: (value: unknown, context: FilterContext) => unknown;
}

export interface CompiledFieldBinding {
  readonly field: IRuneField;
  readonly fieldType: FilterFieldType;
  readonly filter?: CompiledFilter | undefined;
}

export interface CompiledRuneTable {
  readonly rune: IRune;
  readonly byKey: ReadonlyMap<string, CompiledFieldBinding>;
  readonly ordered: readonly CompiledFieldBinding[];
  readonly filtered: readonly CompiledFieldBinding[];
}

export interface CompiledSelectorTable {
  readonly runesById: ReadonlyMap<number, CompiledRuneTable>;
  readonly filters: readonly CompiledFilter[];
  readonly metadata: RuneSetMetadata;
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function readSafeFilterRecord(entry: unknown): FacadeResult<Record<string, unknown>> {
  if (!isPlainRecord(entry)) {
    return facadeError("CONFIGURATION", "Each filter option entry must be a plain object.");
  }
  const record: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(entry)) {
    if (typeof key !== "string" || !ALLOWED_FILTER_KEYS.has(key)) {
      return facadeError("CONFIGURATION", "Filter option entry contains an unsupported property.");
    }
    const descriptor = Object.getOwnPropertyDescriptor(entry, key);
    if (!descriptor?.enumerable || !("value" in descriptor)) {
      return facadeError("CONFIGURATION", "Filter option entry must contain only enumerable data properties.");
    }
    record[key] = descriptor.value;
  }
  return resultOk(record);
}

function validateFilterId(id: unknown, seenIds: Set<string>): FacadeResult<string> {
  if (typeof id !== "string" || id.length === 0) {
    return facadeError("CONFIGURATION", "Filter id must be a non-empty string.");
  }
  if (id.length > DIAGNOSTIC_LIMITS.maxFilterIdLength) {
    return facadeError("CONFIGURATION",
      `Filter id exceeds the ${DIAGNOSTIC_LIMITS.maxFilterIdLength} UTF-16 code-unit limit.`, {filterId: id});
  }
  if (seenIds.has(id)) {
    return facadeError("CONFIGURATION", `Duplicate filter id '${id}'.`, {filterId: id});
  }
  seenIds.add(id);
  return resultOk(id);
}

function validateFilterEntry(entry: unknown, seenIds: Set<string>): FacadeResult<CompiledFilter> {
  const safe = readSafeFilterRecord(entry);
  if (!safe.ok) {
    return safe;
  }
  const record = safe.value,
    checkedId = validateFilterId(record["id"], seenIds);
  if (!checkedId.ok) {
    return checkedId;
  }
  const id = checkedId.value,
    type = record["type"];
  if (typeof type !== "string" || !VALID_FIELD_TYPES.has(type)) {
    return facadeError("CONFIGURATION", "Filter type must be a supported user RuneTree field type.", {filterId: id});
  }
  const pattern = record["pattern"];
  if (!(pattern instanceof RegExp)) {
    return facadeError("CONFIGURATION", "Filter pattern must be a RegExp.", {filterId: id});
  }
  if (pattern.global || pattern.sticky) {
    return facadeError("CONFIGURATION", "Filter pattern must not use global (g) or sticky (y) flags.", {filterId: id});
  }
  const rune = record["rune"];
  if (rune !== undefined) {
    const validNum = typeof rune === "number" && Number.isInteger(rune) && rune > 0,
      validName = typeof rune === "string" && rune.length > 0 && !RESERVED_ROOT_SELECTORS.has(rune);
    if (!validNum && !validName) {
      return facadeError("CONFIGURATION", "Filter rune selector must be a valid rune name or positive integer id.", {filterId: id});
    }
  }
  const input = record["input"],
    output = record["output"];
  if (typeof output !== "function") {
    return facadeError("CONFIGURATION", "Filter must define an output callback.", {filterId: id});
  }
  if (input !== undefined && typeof input !== "function") {
    return facadeError("CONFIGURATION", "Filter input callback must be a function when provided.", {filterId: id});
  }
  return resultOk({
    id,
    type: <FilterFieldType>type,
    pattern: new RegExp(pattern.source, pattern.flags),
    rune: <number | string | undefined>rune,
    ...(input !== undefined ? {input: <(value: unknown, context: FilterContext) => unknown>input} : {}),
    output: <(value: unknown, context: FilterContext) => unknown>output
  });
}

function runeMatchesFilter(filter: CompiledFilter, rune: IRune): boolean {
  if (filter.rune === undefined) {
    return true;
  }
  return typeof filter.rune === "number" ? rune.id === filter.rune : rune.name === filter.rune;
}

function compileRuneBindings(rune: IRune, runeSet: IRuneSet,
  filters: readonly CompiledFilter[]): FacadeResult<CompiledRuneTable> {
  const rawFields = runeSet.getFieldsByRune(rune.id)
      .filter((field) => field.id >= 2 && !RESERVED_FIELD_KEYS.has(field.key) && VALID_FIELD_TYPES.has(field.type))
      .sort((left, right) => left.id - right.id),
    byKey = new Map<string, CompiledFieldBinding>(),
    ordered: CompiledFieldBinding[] = [],
    filtered: CompiledFieldBinding[] = [];
  for (const field of rawFields) {
    let matched: CompiledFilter | undefined;
    for (const filter of filters) {
      if (filter.type === field.type && runeMatchesFilter(filter, rune) && filter.pattern.test(field.key)) {
        if (matched !== undefined) {
          return facadeError("CONFIGURATION",
            `Overlapping filters '${matched.id}' and '${filter.id}' both match rune '${rune.name}' field '${field.key}'.`,
            {
              filterId: matched.id,
              conflictingFilterId: filter.id,
              runeId: rune.id,
              runeName: rune.name,
              fieldId: field.id,
              fieldKey: field.key
            });
        }
        matched = filter;
      }
    }
    const binding: CompiledFieldBinding = {field, fieldType: <FilterFieldType>field.type, filter: matched};
    byKey.set(field.key, binding);
    ordered.push(binding);
    if (matched !== undefined) {
      filtered.push(binding);
    }
  }
  return resultOk({rune, byKey, ordered, filtered});
}

export function buildFieldMetadataList(bindings: readonly CompiledFieldBinding[]): readonly FieldMetadata[] {
  return Object.freeze(bindings.map((entry) => Object.freeze({
    id: entry.field.id,
    key: entry.field.key,
    type: entry.fieldType,
    required: entry.field.required,
    ...(entry.filter ? {filterId: entry.filter.id} : {})
  })));
}

function buildRuneSetMetadata(runeSet: IRuneSet, runesById: ReadonlyMap<number, CompiledRuneTable>,
  filters: readonly CompiledFilter[]): RuneSetMetadata {
  const runes: RuneMetadata[] = [...runesById.values()]
      .sort((left, right) => left.rune.id - right.rune.id)
      .map((table) => Object.freeze({
        id: table.rune.id,
        name: table.rune.name,
        minCount: table.rune.minCount,
        maxCount: table.rune.maxCount,
        childKeys: table.rune.childKeys,
        fields: buildFieldMetadataList(table.ordered)
      })),
    summaries: FilterSummary[] = filters.map((filter) => Object.freeze({
      id: filter.id,
      type: filter.type,
      pattern: filter.pattern.source,
      flags: filter.pattern.flags,
      outputOnly: filter.input === undefined,
      ...(filter.rune !== undefined ? {rune: filter.rune} : {})
    }));
  return Object.freeze({
    name: runeSet.name,
    version: runeSet.version,
    lang: runeSet.lang,
    runes: Object.freeze(runes),
    filters: Object.freeze(summaries)
  });
}

/** Validate the tree and filters and compile a detached selector table over the tree's fixed RuneSet. */
export function compileSelectorTable(tree: IRuneTree, filters: readonly AnyFilterOptions[]): FacadeResult<CompiledSelectorTable> {
  if (!tree || typeof tree !== "object" || !tree.runeSet || typeof tree.getBranch !== "function"
    || typeof tree.toRTJ !== "function" || !Array.isArray(tree.data)) {
    return facadeError("CONFIGURATION", "createFilterFacade requires a RuneTree instance.");
  }
  if (!Array.isArray(filters)) {
    return facadeError("CONFIGURATION", "createFilterFacade requires a filters array.");
  }
  const seenIds = new Set<string>(),
    compiledFilters: CompiledFilter[] = [];
  for (const entry of filters) {
    const validated = validateFilterEntry(entry, seenIds);
    if (!validated.ok) {
      return validated;
    }
    compiledFilters.push(validated.value);
  }
  const runesById = new Map<number, CompiledRuneTable>(),
    userRunes = tree.runeSet.runes.filter((rune) => rune.id !== 0).sort((left, right) => left.id - right.id);
  for (const rune of userRunes) {
    const compiled = compileRuneBindings(rune, tree.runeSet, compiledFilters);
    if (!compiled.ok) {
      return compiled;
    }
    runesById.set(rune.id, compiled.value);
  }
  return resultOk({
    runesById,
    filters: Object.freeze(compiledFilters),
    metadata: buildRuneSetMetadata(tree.runeSet, runesById, compiledFilters)
  });
}

/** Typed helper for defining one filter with full `AppValue` and `StoredFieldValue<TType>` inference. */
export function defineFilter<TType extends FilterFieldType, AppValue>(
  options: FilterOptions<TType, AppValue>
): FilterOptions<TType, AppValue> {
  return options;
}

export function isReservedFieldMember(key: string): boolean {
  return RESERVED_FIELD_KEYS.has(key);
}

export function cloneStoredValue(value: JDValue): JDValue {
  return typeof value === "object" ? structuredClone(value) : value;
}
