// SPDX-FileCopyrightText: 2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {
  RuneTreeError,
  RuneTreeErrorCode,
  resultError,
  resultOk,
  type IRuneData,
  type IRuneTree,
  type JDValue,
  type RuneDataJD,
  type RuneDataPatch
} from "runetree";
import {
  buildFieldMetadataList,
  cloneStoredValue,
  isReservedFieldMember,
  type CompiledFieldBinding,
  type CompiledRuneTable,
  type CompiledSelectorTable
} from "./compiler.js";
import {facadeError, runFilterCallback} from "./errors.js";
import type {
  FacadeFailure,
  FacadeResult,
  FieldMetadata,
  FilterContext,
  FilterDirection,
  FilteredNode
} from "./types.js";

const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function createFilterContext(binding: CompiledFieldBinding, direction: FilterDirection,
  rawNode: IRuneData): FilterContext {
  const filterId = binding.filter?.id ?? "";
  return Object.freeze({
    filterId,
    direction,
    runeId: rawNode.runeId,
    runeName: rawNode.rune,
    fieldId: binding.field.id,
    fieldKey: binding.field.key,
    fieldType: binding.fieldType,
    required: binding.field.required,
    path: rawNode.path
  });
}

function isPlainPatch(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isNodeAttached(tree: IRuneTree, rawNode: IRuneData): boolean {
  return tree.data.includes(rawNode.root);
}

function detachedError(rawNode: IRuneData, operation: string): FacadeResult<never> {
  return resultError<FacadeFailure>(new RuneTreeError(
    RuneTreeErrorCode.MISSING_REFERENCE,
    "Node is no longer attached to the wrapped RuneTree.",
    {context: {operation: `FilterFacade.${operation}`, stave: rawNode.stave, runeId: rawNode.runeId, runeName: rawNode.rune}}
  ));
}

function unknownFieldError(rawNode: IRuneData, key: string): FacadeResult<never> {
  return resultError<FacadeFailure>(new RuneTreeError(
    RuneTreeErrorCode.MISSING_REFERENCE,
    `Rune '${rawNode.rune}' does not declare field '${key}'.`,
    {
      context: {
        operation: "RuneData.updateKeys",
        stave: rawNode.stave,
        runeId: rawNode.runeId,
        runeName: rawNode.rune,
        path: [rawNode.path]
      }
    }
  ));
}

function preflightPatch(patch: unknown, runeTable: CompiledRuneTable | undefined,
  rawNode: IRuneData): FacadeResult<Record<string, unknown>> {
  const loc = {runeId: rawNode.runeId, runeName: rawNode.rune, path: rawNode.path};
  if (!isPlainPatch(patch)) {
    return facadeError("UNSUPPORTED", "Field update patch must be a plain object.", loc);
  }
  const captured: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(patch)) {
    if (typeof key !== "string") {
      return facadeError("UNSUPPORTED", "Field update patch cannot contain symbol keys.", loc);
    }
    const descriptor = Object.getOwnPropertyDescriptor(patch, key);
    if (!descriptor?.enumerable || !("value" in descriptor)) {
      return facadeError("UNSUPPORTED", "Field update patch must contain only own enumerable data properties.", {...loc, fieldKey: key});
    }
    if (isReservedFieldMember(key) || PROTOTYPE_KEYS.has(key)) {
      return facadeError("UNSUPPORTED", `Reserved member '${key}' cannot be modified through updateKeys.`, {...loc, fieldKey: key});
    }
    if (!runeTable?.byKey.has(key)) {
      return unknownFieldError(rawNode, key);
    }
    captured[key] = descriptor.value;
  }
  return resultOk(captured);
}

function stagePatchValues(captured: Record<string, unknown>, runeTable: CompiledRuneTable | undefined,
  rawNode: IRuneData): FacadeResult<Record<string, JDValue | undefined>> {
  const staged: Record<string, JDValue | undefined> = {};
  for (const binding of runeTable?.ordered ?? []) {
    const key = binding.field.key;
    if (!Object.hasOwn(captured, key)) {
      continue;
    }
    const rawValue = captured[key];
    if (rawValue === undefined) {
      staged[key] = undefined;
    } else if (binding.filter) {
      const converted = runFilterCallback(binding.filter.input, rawValue, createFilterContext(binding, "input", rawNode));
      if (!converted.ok) {
        return converted;
      }
      staged[key] = <JDValue>converted.value;
    } else {
      staged[key] = <JDValue>rawValue;
    }
  }
  return resultOk(staged);
}

function readNodeKey(tree: IRuneTree, rawNode: IRuneData, runeTable: CompiledRuneTable | undefined,
  key: string): FacadeResult<unknown> {
  if (!isNodeAttached(tree, rawNode)) {
    return detachedError(rawNode, "getKey");
  }
  if (typeof key !== "string") {
    return facadeError("UNSUPPORTED", "Field key must be a string.", {
      runeId: rawNode.runeId, runeName: rawNode.rune, path: rawNode.path
    });
  }
  const read = rawNode.getKey(key);
  if (!read.ok || read.value === undefined) {
    return read;
  }
  const binding = runeTable?.byKey.get(key);
  if (!binding?.filter) {
    return resultOk(read.value);
  }
  return runFilterCallback(binding.filter.output, cloneStoredValue(read.value),
    createFilterContext(binding, "output", rawNode));
}

function writeNodeKey(tree: IRuneTree, rawNode: IRuneData, runeTable: CompiledRuneTable | undefined,
  key: string, value: unknown): FacadeResult<boolean> {
  if (!isNodeAttached(tree, rawNode)) {
    return detachedError(rawNode, "setKey");
  }
  const loc = {runeId: rawNode.runeId, runeName: rawNode.rune, path: rawNode.path};
  if (typeof key !== "string") {
    return facadeError("UNSUPPORTED", "Field key must be a string.", loc);
  }
  if (isReservedFieldMember(key) || PROTOTYPE_KEYS.has(key)) {
    return facadeError("UNSUPPORTED", `Reserved member '${key}' cannot be modified through setKey.`, {...loc, fieldKey: key});
  }
  const binding = runeTable?.byKey.get(key);
  if (!binding) {
    return rawNode.setKey(key, undefined);
  }
  if (value === undefined) {
    return rawNode.deleteKey(key);
  }
  if (binding.filter) {
    const converted = runFilterCallback(binding.filter.input, value, createFilterContext(binding, "input", rawNode));
    return converted.ok ? rawNode.setKey(key, <JDValue>converted.value) : converted;
  }
  return rawNode.setKey(key, <JDValue>value);
}

function deleteNodeKey(tree: IRuneTree, rawNode: IRuneData, key: string): FacadeResult<boolean> {
  if (!isNodeAttached(tree, rawNode)) {
    return detachedError(rawNode, "deleteKey");
  }
  const loc = {runeId: rawNode.runeId, runeName: rawNode.rune, path: rawNode.path};
  if (typeof key !== "string") {
    return facadeError("UNSUPPORTED", "Field key must be a string.", loc);
  }
  if (isReservedFieldMember(key) || PROTOTYPE_KEYS.has(key)) {
    return facadeError("UNSUPPORTED", `Reserved member '${key}' cannot be removed through deleteKey.`, {...loc, fieldKey: key});
  }
  return rawNode.deleteKey(key);
}

function updateNodeKeys(tree: IRuneTree, rawNode: IRuneData, runeTable: CompiledRuneTable | undefined,
  patch: Readonly<Record<string, unknown>>, overwrite: boolean): FacadeResult<boolean> {
  if (!isNodeAttached(tree, rawNode)) {
    return detachedError(rawNode, "updateKeys");
  }
  if (typeof overwrite !== "boolean") {
    return facadeError("UNSUPPORTED", "The overwrite argument must be a boolean.", {
      runeId: rawNode.runeId, runeName: rawNode.rune, path: rawNode.path
    });
  }
  const checked = preflightPatch(patch, runeTable, rawNode);
  if (!checked.ok) {
    return checked;
  }
  const staged = stagePatchValues(checked.value, runeTable, rawNode);
  return staged.ok ? rawNode.updateKeys(<RuneDataPatch>staged.value, overwrite) : staged;
}

/** Factory returning a per-facade node wrapper backed by a WeakMap for stable live-node identity. */
export function createNodeWrapper(tree: IRuneTree, table: CompiledSelectorTable): (rawNode: IRuneData) => FilteredNode {
  const cache = new WeakMap<IRuneData, FilteredNode>();
  function wrapNode(rawNode: IRuneData): FilteredNode {
    const existing = cache.get(rawNode);
    if (existing) {
      return existing;
    }
    const runeTable = table.runesById.get(rawNode.runeId),
      wrapper: FilteredNode = Object.freeze({
        get stave(): string {
          return rawNode.stave;
        },
        get rune(): string {
          return rawNode.rune;
        },
        get runeId(): number {
          return rawNode.runeId;
        },
        get path(): string {
          return rawNode.path;
        },
        getBranch(child: string | number): FacadeResult<FilteredNode> {
          if (!isNodeAttached(tree, rawNode)) {
            return detachedError(rawNode, "getBranch");
          }
          const result = rawNode.getBranch(child);
          return result.ok ? resultOk(wrapNode(result.value)) : result;
        },
        getKey: (key: string): FacadeResult<unknown> => readNodeKey(tree, rawNode, runeTable, key),
        setKey: (key: string, value: unknown): FacadeResult<boolean> => writeNodeKey(tree, rawNode, runeTable, key, value),
        deleteKey: (key: string): FacadeResult<boolean> => deleteNodeKey(tree, rawNode, key),
        updateKeys: (patch: Readonly<Record<string, unknown>>, overwrite = false): FacadeResult<boolean> =>
          updateNodeKeys(tree, rawNode, runeTable, patch, overwrite),
        getFieldsMetadata: (): readonly FieldMetadata[] => buildFieldMetadataList(runeTable?.ordered ?? []),
        toRTJ: (withBranches?: boolean): RuneDataJD => rawNode.toRTJ(withBranches)
      });
    cache.set(rawNode, wrapper);
    return wrapper;
  }
  return wrapNode;
}
