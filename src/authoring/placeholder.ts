// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {
  DEFAULT_PROCESSING_LIMITS, PROCESSING_LIMIT_CEILINGS, RUNETREE_SCHEMA, RUNE_SET_SCHEMA, RUNESET_LIMITS,
  RuneTreeError, RuneTreeErrorCode, createInfoJD, isStave, makeIndexedStave, tryCreateRuneSet,
  tryInstantiateDataDocument, tryLoadSchemaDocument, type IRune, type IRuneData, type IRuneField,
  type IRuneSet, type JDValue, type RuneDataJD, type RuneFieldJD, type RuneSetJD,
  type RuneTreeProcessingLimits, type SchemaDocument
} from "runetree";
import {ContractError, readRecord} from "../shared/error.js";
import {generateFieldValue} from "./placeholder-values.js";

const MAX_STAVE_LENGTH = 64,
  RESERVED_ROOT_TARGETS = new Set<number | string>([0, "rtRootBase", "root"]);

/** Processing and size bounds for placeholder generation. */
export interface PlaceHolderOptions {
  /** Validation limits forwarded to core; `maxRecords` also supplies the default `maxNodes` cap. */
  limits?: Partial<RuneTreeProcessingLimits>;
  /** Maximum number of generated nodes (defaults to the effective `limits.maxRecords`). */
  maxNodes?: number;
}

/** One placeholder field value generated inside a node tree. */
export interface PlaceHolderEntry {
  path: string;
  key: string;
  value: JDValue;
}

/** Generated placeholder data along with metadata for every placeholder field value. */
export interface PlaceHolderResult<T> {
  value: T;
  placeholders: PlaceHolderEntry[];
}

interface EffectiveOptions {
  limits?: Partial<RuneTreeProcessingLimits> | undefined;
  resolvedLimits: RuneTreeProcessingLimits;
  maxNodes: number;
}

interface ProbeContext {
  schemaDoc: SchemaDocument;
  runeSet: IRuneSet;
  validateFieldValue: (fieldKey: string, value: JDValue) => boolean;
}

interface BuildState {
  count: number;
  maxNodes: number;
  maxDepth: number;
  maxStringCodeUnits: number;
  maxCollectionEntries: number;
  placeholders: PlaceHolderEntry[];
}

interface ErrorSummary {
  detail: string;
  isLimit: boolean;
  fieldKey?: string | undefined;
  runeName?: string | undefined;
}

function isIRuneSet(value: unknown): value is IRuneSet {
  return value !== null && typeof value === "object" && "toRTJ" in value && typeof value.toRTJ === "function";
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function cloneValue(value: JDValue): JDValue {
  return typeof value === "object" ? structuredClone(value) : value;
}

function extractNamedContext(jdType: unknown, prefix: string): string | undefined {
  if (typeof jdType !== "string" || !jdType.startsWith(prefix)) {
    return undefined;
  }
  const candidate = jdType.slice(prefix.length).trim();
  return candidate && candidate !== "identity" ? candidate : undefined;
}

function deepestError(error: unknown): ErrorSummary {
  let current: unknown = error,
    isLimit = false,
    fieldKey: string | undefined,
    runeName: string | undefined;
  const visited = new Set<unknown>();
  while (current instanceof Error && !visited.has(current)) {
    visited.add(current);
    if (current instanceof RuneTreeError) {
      isLimit = isLimit || current.code === RuneTreeErrorCode.PROCESSING_LIMIT;
      fieldKey = extractNamedContext(current.context?.jdType, "RuneField.") ?? fieldKey;
      runeName = extractNamedContext(current.context?.jdType, "Rune.") ?? runeName;
      const ctxRune = current.context?.runeName;
      if (typeof ctxRune === "string" && ctxRune.length > 0) {
        runeName = ctxRune;
      }
    }
    if (!(current.cause instanceof Error)) {
      break;
    }
    current = current.cause;
  }
  const detail = current instanceof Error ? current.message : String(error),
    fieldMatch = /^Field '([^']+)'/.exec(detail);
  if (fieldMatch?.[1]) {
    fieldKey = fieldMatch[1];
  }
  return {detail, isLimit, fieldKey, runeName};
}

function findRuneForField(rawRuneSet: unknown, fieldKey: string): string | undefined {
  if (!isPlainRecord(rawRuneSet) || !Array.isArray(rawRuneSet["fields"]) || !Array.isArray(rawRuneSet["runes"])) {
    return undefined;
  }
  const fieldEntry = rawRuneSet["fields"].find((entry) => isPlainRecord(entry) && entry["key"] === fieldKey),
    fieldId = isPlainRecord(fieldEntry) ? fieldEntry["id"] : undefined;
  if (typeof fieldId !== "number") {
    return undefined;
  }
  const owner = rawRuneSet["runes"].find((entry) =>
    isPlainRecord(entry) && Array.isArray(entry["fields"]) && entry["fields"].includes(fieldId));
  return isPlainRecord(owner) && typeof owner["name"] === "string" ? owner["name"] : undefined;
}

function wrapCoreError(error: unknown, scope: string, rawRuneSet?: unknown, fallbackField?: string): ContractError {
  const info = deepestError(error),
    field = info.fieldKey ?? fallbackField,
    rune = info.runeName ?? (field && rawRuneSet ? findRuneForField(rawRuneSet, field) : undefined),
    parts: string[] = [];
  if (rune) {
    parts.push(`rune '${rune}'`);
  }
  if (field) {
    parts.push(`field '${field}'`);
  }
  const context = parts.length > 0 ? ` (${parts.join(", ")})` : "",
    code = info.isLimit ? "LIMIT" : "INVALID_VALUE";
  return new ContractError(code, `${scope}${context}: ${info.detail}`, {cause: error});
}

function resolveOptions(options?: PlaceHolderOptions): EffectiveOptions {
  if (options === undefined) {
    return {resolvedLimits: DEFAULT_PROCESSING_LIMITS, maxNodes: DEFAULT_PROCESSING_LIMITS.maxRecords};
  }
  const record = readRecord(options, "PlaceHolderOptions");
  for (const key of Object.keys(record)) {
    if (key !== "limits" && key !== "maxNodes") {
      throw new ContractError("UNKNOWN_MEMBER", `PlaceHolderOptions has unknown member '${key}'.`);
    }
  }
  const resolved: Record<string, number> = {...DEFAULT_PROCESSING_LIMITS};
  let limits: Partial<RuneTreeProcessingLimits> | undefined;
  if (record["limits"] !== undefined) {
    const rawLimits = readRecord(record["limits"], "PlaceHolderOptions.limits"),
      copy: Record<string, number> = {};
    for (const [key, value] of Object.entries(rawLimits)) {
      if (!Object.hasOwn(DEFAULT_PROCESSING_LIMITS, key)) {
        throw new ContractError("UNKNOWN_MEMBER", `PlaceHolderOptions.limits has unknown member '${key}'.`);
      }
      const ceiling = PROCESSING_LIMIT_CEILINGS[<keyof RuneTreeProcessingLimits>key];
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > ceiling) {
        throw new ContractError("INVALID_VALUE", `PlaceHolderOptions.limits.${key} is outside supported range.`);
      }
      copy[key] = value;
      resolved[key] = value;
    }
    limits = copy;
  }
  const resolvedLimits = <RuneTreeProcessingLimits><unknown>resolved,
    rawMaxNodes = record["maxNodes"];
  let maxNodes = resolvedLimits.maxRecords;
  if (rawMaxNodes !== undefined) {
    if (typeof rawMaxNodes !== "number" || !Number.isSafeInteger(rawMaxNodes) || rawMaxNodes < 0) {
      throw new ContractError("INVALID_VALUE", "PlaceHolderOptions.maxNodes must be a non-negative safe integer.");
    }
    maxNodes = Math.min(rawMaxNodes, resolvedLimits.maxRecords);
  }
  return {limits, resolvedLimits, maxNodes};
}

function buildFieldProbe(validatedSet: IRuneSet, rawRuneSet: unknown): (fieldKey: string, value: JDValue) => boolean {
  const snapshot = validatedSet.toRTJ(),
    probeFields: RuneFieldJD[] = snapshot.fields.map((field) => {
      const optionalField: RuneFieldJD = {id: field.id, key: field.key, type: field.type};
      if (field.constraint !== undefined) {
        optionalField.constraint = field.constraint;
      }
      return optionalField;
    }),
    probeDef: RuneSetJD = {
      $id: RUNE_SET_SCHEMA,
      rtInfo: createInfoJD("placeholder_probe"),
      fields: probeFields,
      runes: [{id: 1, name: "probeNode", fields: probeFields.map((field) => field.id)}]
    },
    probeBuilt = tryCreateRuneSet(probeDef);
  if (!probeBuilt.ok) {
    throw wrapCoreError(probeBuilt.error, "Invalid RuneSet definition", rawRuneSet);
  }
  const probeRune = probeBuilt.value.getRune(1);
  if (!probeRune) {
    throw new ContractError("INVALID_VALUE", "Failed to initialize field validation probe.");
  }
  return (fieldKey: string, value: JDValue): boolean =>
    probeRune.validateData({stave: "probe_1", rune: 1, [fieldKey]: value}).ok;
}

function loadValidatedContext(runeSet: IRuneSet | RuneSetJD, limits?: Partial<RuneTreeProcessingLimits>): ProbeContext {
  let rawRuneSet: unknown;
  if (isIRuneSet(runeSet)) {
    rawRuneSet = runeSet.toRTJ();
  } else if (isPlainRecord(runeSet)) {
    rawRuneSet = runeSet;
  } else {
    throw new ContractError("MALFORMED", "RuneSet must be an IRuneSet or plain RuneSetJD object.");
  }
  const envelope = {
      $id: RUNETREE_SCHEMA,
      rtInfo: createInfoJD("placeholder.rtj"),
      runeSet: rawRuneSet,
      data: []
    },
    loaded = tryLoadSchemaDocument(envelope, limits ? {limits} : undefined);
  if (!loaded.ok) {
    throw wrapCoreError(loaded.error, "Invalid RuneSet definition", rawRuneSet);
  }
  return {
    schemaDoc: loaded.value,
    runeSet: loaded.value.runeSet,
    validateFieldValue: buildFieldProbe(loaded.value.runeSet, rawRuneSet)
  };
}

function namedStave(rune: IRune, ordinal: number, used: Set<string>): string {
  let index = ordinal;
  for (;;) {
    const suffix = `_${index}`,
      maxPrefix = Math.max(1, MAX_STAVE_LENGTH - suffix.length),
      prefix = rune.name.length <= maxPrefix ? rune.name : rune.name.slice(0, maxPrefix),
      candidate = `${prefix}${suffix}`;
    if (!used.has(candidate) && isStave(candidate)) {
      used.add(candidate);
      return candidate;
    }
    index += 1;
  }
}

function requiredChildRunes(runeSet: IRuneSet, parent: IRune | null): IRune[] {
  if (parent === null) {
    return runeSet.runes.filter((rune) => rune.id !== 0 && rune.minCount > 0 && rune.parentIds.includes(0));
  }
  const result: IRune[] = [];
  for (const childId of parent.childIds ?? []) {
    const child = runeSet.getRune(childId);
    if (child && child.minCount > 0 && child.parentIds.includes(parent.id)) {
      result.push(child);
    }
  }
  return result;
}

function buildNode(context: ProbeContext, rune: IRune, stave: string, parentPath: string, depth: number,
  state: BuildState): RuneDataJD {
  state.count += 1;
  if (state.count > state.maxNodes) {
    throw new ContractError("LIMIT", `Placeholder generation exceeded maxNodes (${state.maxNodes}).`);
  }
  if (depth > state.maxDepth) {
    throw new ContractError("LIMIT", `Placeholder generation exceeded maxDepth (${state.maxDepth}).`);
  }
  const nodePath = parentPath ? `${parentPath}/${stave}` : `/${stave}`,
    record: RuneDataJD = {stave, rune: rune.id},
    requiredFields = context.runeSet.getFieldsByRune(rune.id).filter((field) => field.id >= 2 && field.required);
  // RTJ v1 requires stored records of a dataInfo rune to carry their own metadata, named by the stave.
  if (rune.dataInfo === true) {
    record.rtInfo = createInfoJD(stave, true);
  }
  for (const field of requiredFields) {
    const value = generateFieldValue(field, (candidate) => context.validateFieldValue(field.key, candidate),
      state.maxStringCodeUnits, state.maxCollectionEntries, rune.name);
    record[field.key] = value;
    state.placeholders.push({path: nodePath, key: field.key, value: cloneValue(value)});
  }
  const reqChildren = requiredChildRunes(context.runeSet, rune);
  if (reqChildren.length > 0) {
    const branches: RuneDataJD[] = [],
      indexed = rune.childKeys === "indexed",
      usedStaves = new Set<string>();
    let indexedPos = 0;
    for (const childRune of reqChildren) {
      for (let ordinal = 1; ordinal <= childRune.minCount; ordinal += 1) {
        const childStave = indexed ? makeIndexedStave(indexedPos) : namedStave(childRune, ordinal, usedStaves);
        indexedPos += 1;
        branches.push(buildNode(context, childRune, childStave, nodePath, depth + 1, state));
      }
    }
    record.branches = branches;
  }
  return record;
}

function buildRequiredRoots(context: ProbeContext, state: BuildState): RuneDataJD[] {
  const roots: RuneDataJD[] = [],
    usedStaves = new Set<string>();
  for (const rootRune of requiredChildRunes(context.runeSet, null)) {
    for (let ordinal = 1; ordinal <= rootRune.minCount; ordinal += 1) {
      const stave = namedStave(rootRune, ordinal, usedStaves);
      roots.push(buildNode(context, rootRune, stave, "", 1, state));
    }
  }
  return roots;
}

function findAncestorChain(runeSet: IRuneSet, target: IRune): IRune[] | undefined {
  if (target.parentIds.includes(0)) {
    return [];
  }
  const visited = new Set<number>([0]),
    queue: Array<{rune: IRune; chain: IRune[]}> = [];
  for (const rune of runeSet.runes) {
    if (rune.id !== 0 && rune.parentIds.includes(0)) {
      visited.add(rune.id);
      queue.push({rune, chain: [rune]});
    }
  }
  let index = 0;
  while (index < queue.length) {
    const current = queue[index];
    index += 1;
    if (!current) {
      break;
    }
    const {rune, chain} = current;
    if (target.parentIds.includes(rune.id) && rune.childIds?.includes(target.id)) {
      return chain;
    }
    for (const childId of rune.childIds ?? []) {
      const child = runeSet.getRune(childId);
      if (child && child.parentIds.includes(rune.id) && !visited.has(child.id)) {
        visited.add(child.id);
        queue.push({rune: child, chain: [...chain, child]});
      }
    }
  }
  return undefined;
}

function allEligibleParentsIndexed(runeSet: IRuneSet, target: IRune): boolean {
  if (target.parentIds.includes(0)) {
    return false;
  }
  let eligibleCount = 0;
  for (const parentId of target.parentIds) {
    const parent = runeSet.getRune(parentId);
    if (parent && parent.childIds?.includes(target.id)) {
      eligibleCount += 1;
      if (parent.childKeys !== "indexed") {
        return false;
      }
    }
  }
  return eligibleCount > 0;
}

function createBuildState(limits: RuneTreeProcessingLimits, maxNodes: number): BuildState {
  return {
    count: 0,
    maxNodes,
    maxDepth: limits.maxDepth,
    maxStringCodeUnits: limits.maxStringCodeUnits,
    maxCollectionEntries: limits.maxCollectionEntries,
    placeholders: []
  };
}

function ensureChainNode(context: ProbeContext, siblings: RuneDataJD[], parentRune: IRune | null, childRune: IRune,
  depth: number, probeState: BuildState): RuneDataJD {
  const existing = siblings.find((entry) => entry.rune === childRune.id);
  if (existing) {
    return existing;
  }
  const used = new Set(siblings.map((entry) => entry.stave)),
    stave = parentRune?.childKeys === "indexed" ? makeIndexedStave(siblings.length) : namedStave(childRune, 1, used),
    created = buildNode(context, childRune, stave, "", depth, probeState);
  siblings.push(created);
  return created;
}

function addProbeToTree(context: ProbeContext, rootData: RuneDataJD[], chain: IRune[], parentRune: IRune | null,
  target: IRune, clone: RuneDataJD, options: EffectiveOptions): void {
  const baseTree = tryInstantiateDataDocument(context.schemaDoc, rootData, options.limits ? {limits: options.limits} : undefined);
  if (!baseTree.ok) {
    throw wrapCoreError(baseTree.error, `Failed to build probe document for rune '${target.name}'`);
  }
  if (parentRune === null) {
    const used = new Set(baseTree.value.getRootStaves());
    if (used.has(clone.stave)) {
      clone.stave = namedStave(target, 1, used);
    }
    const added = baseTree.value.addBranch("/", clone);
    if (!added.ok) {
      throw wrapCoreError(added.error, `Generated placeholder for rune '${target.name}' failed probe add`);
    }
    return;
  }
  let cursor: IRuneData | undefined;
  for (const [step, ancestor] of chain.entries()) {
    const pool = step === 0 ? baseTree.value.data : (cursor?.branches ?? []);
    cursor = pool.find((entry) => entry.runeId === ancestor.id);
  }
  if (!cursor) {
    throw new ContractError("INVALID_VALUE", `Failed to locate probe parent for rune '${target.name}'.`);
  }
  if (parentRune.childKeys === "indexed") {
    clone.stave = makeIndexedStave(cursor.branches.length);
  } else {
    const used = new Set(cursor.getBranchStaves());
    if (used.has(clone.stave)) {
      clone.stave = namedStave(target, 1, used);
    }
  }
  const added = cursor.addBranch(clone);
  if (!added.ok) {
    throw wrapCoreError(added.error, `Generated placeholder for rune '${target.name}' failed probe add`);
  }
}

function probeRuneInDocument(context: ProbeContext, target: IRune, node: RuneDataJD, options: EffectiveOptions): void {
  const chain = findAncestorChain(context.runeSet, target);
  if (chain === undefined) {
    throw new ContractError("INVALID_VALUE",
      `Rune '${target.name}' has no reachable parent in RuneSet '${context.runeSet.name}'.`);
  }
  const probeState = createBuildState(options.resolvedLimits, options.resolvedLimits.maxRecords),
    rootData = buildRequiredRoots(context, probeState);
  let parentRune: IRune | null = null,
    siblings = rootData,
    lastHost: RuneDataJD | undefined;
  for (const [step, ancestor] of chain.entries()) {
    const host = ensureChainNode(context, siblings, parentRune, ancestor, step + 1, probeState);
    host.branches ??= [];
    lastHost = host;
    parentRune = ancestor;
    siblings = host.branches;
  }
  const clone = structuredClone(node),
    atCap = target.maxCount > 0 && siblings.filter((entry) => entry.rune === target.id).length >= target.maxCount;
  if (atCap) {
    const replaceIndex = siblings.findIndex((entry) => entry.rune === target.id),
      existing = replaceIndex >= 0 ? siblings[replaceIndex] : undefined;
    if (!existing) {
      throw new ContractError("INVALID_VALUE", `Rune '${target.name}' cannot be placed in a valid document.`);
    }
    clone.stave = existing.stave;
    siblings[replaceIndex] = clone;
    const instantiated = tryInstantiateDataDocument(context.schemaDoc, rootData, options.limits ? {limits: options.limits} : undefined);
    if (!instantiated.ok) {
      throw wrapCoreError(instantiated.error, `Generated placeholder for rune '${target.name}' failed validation`);
    }
    return;
  }
  if (lastHost?.branches && lastHost.branches.length === 0) {
    delete lastHost.branches;
  }
  addProbeToTree(context, rootData, chain, parentRune, target, clone, options);
}

/** A value that satisfies the field's type and constraints. */
export function placeHolderValue(field: RuneFieldJD): JDValue {
  if (!isPlainRecord(field)) {
    throw new ContractError("MALFORMED", "Field definition must be a plain object.");
  }
  const clonedField = structuredClone(field),
    rawKey = typeof clonedField.key === "string" ? clonedField.key : undefined,
    rawId = clonedField.id,
    validSlot = typeof rawId === "number" && Number.isInteger(rawId) && rawId >= 2 && rawId < RUNESET_LIMITS.fieldIdSlots,
    wrapper: RuneSetJD = {
      $id: RUNE_SET_SCHEMA,
      rtInfo: createInfoJD("placeholder_field"),
      fields: [<RuneFieldJD><unknown>clonedField],
      runes: [{id: 1, name: "placeholderNode", fields: validSlot ? [rawId] : []}]
    },
    built = tryCreateRuneSet(wrapper);
  if (!built.ok) {
    throw wrapCoreError(built.error, "Invalid field definition", undefined, rawKey);
  }
  const validatedRune = built.value.getRune(1),
    validatedField: IRuneField | undefined = validSlot ? built.value.getField(rawId) : undefined;
  if (!validatedRune || !validatedField) {
    throw new ContractError("INVALID_VALUE", `Invalid field definition${rawKey ? ` (field '${rawKey}')` : ""}.`);
  }
  const validate = (candidate: JDValue): boolean =>
    validatedRune.validateData({stave: "probe_1", rune: 1, [validatedField.key]: candidate}).ok;
  return generateFieldValue(validatedField, validate,
    DEFAULT_PROCESSING_LIMITS.maxStringCodeUnits, DEFAULT_PROCESSING_LIMITS.maxCollectionEntries);
}

/** The required root nodes for `runeSet`: a complete initial data array for `tryInstantiateDataDocument`. */
export function placeHolderData(runeSet: IRuneSet | RuneSetJD, options?: PlaceHolderOptions): PlaceHolderResult<RuneDataJD[]> {
  const effective = resolveOptions(options),
    context = loadValidatedContext(runeSet, effective.limits),
    state = createBuildState(effective.resolvedLimits, effective.maxNodes),
    value = buildRequiredRoots(context, state),
    validated = tryInstantiateDataDocument(context.schemaDoc, value, effective.limits ? {limits: effective.limits} : undefined);
  if (!validated.ok) {
    throw wrapCoreError(validated.error, "Generated placeholder data failed validation");
  }
  return {value, placeholders: state.placeholders};
}

/** One new node of `rune`, with its required descendants and placeholder values. */
export function placeHolderRune(runeSet: IRuneSet | RuneSetJD, rune: number | string,
  options?: PlaceHolderOptions): PlaceHolderResult<RuneDataJD> {
  const effective = resolveOptions(options),
    context = loadValidatedContext(runeSet, effective.limits);
  if (typeof rune !== "number" && typeof rune !== "string") {
    throw new ContractError("MALFORMED", "Rune target must be a rune id or name.");
  }
  if (RESERVED_ROOT_TARGETS.has(rune)) {
    throw new ContractError("INVALID_VALUE", "System root (id 0) is not a valid placeHolderRune target; use placeHolderData.");
  }
  const target = context.runeSet.getRune(rune);
  if (!target || target.id === 0) {
    throw new ContractError("INVALID_VALUE", `Unknown rune '${String(rune)}' in RuneSet '${context.runeSet.name}'.`);
  }
  const state = createBuildState(effective.resolvedLimits, effective.maxNodes),
    initialStave = allEligibleParentsIndexed(context.runeSet, target) ? makeIndexedStave(0) : namedStave(target, 1, new Set()),
    value = buildNode(context, target, initialStave, "", 1, state);
  probeRuneInDocument(context, target, value, effective);
  return {value, placeholders: state.placeholders};
}
