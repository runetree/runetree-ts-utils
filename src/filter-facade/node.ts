// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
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
  type CompiledRuneTable
} from "./compiler.js";
import {CALLBACK_ABORTED, facadeError} from "./errors.js";
import {
  beginOperation,
  checkNotDisposed,
  checkOperation,
  driveAsync,
  driveSync,
  readOptionsRecord,
  type FacadeRuntime,
  type OperationBody,
  type OperationToken
} from "./lifecycle.js";
import type {
  FacadeFailure,
  FacadeResult,
  FieldMetadata,
  FilterContext,
  FilterDirection,
  FilteredNode,
  OperationOptions,
  UpdateKeysOptions
} from "./types.js";

const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]),
  OPERATION_OPTION_KEYS = new Set(["signal"]),
  UPDATE_OPTION_KEYS = new Set(["overwrite", "signal"]);

export function createFilterContext(binding: CompiledFieldBinding, direction: FilterDirection,
  rawNode: IRuneData, signal: AbortSignal): FilterContext {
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
    path: rawNode.path,
    signal
  });
}

interface NodeLocation {
  readonly runeId: number;
  readonly runeName: string;
  readonly path: string;
}

function locationOf(rawNode: IRuneData): NodeLocation {
  return {runeId: rawNode.runeId, runeName: rawNode.rune, path: rawNode.path};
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


function isOutputOnly(binding: CompiledFieldBinding | undefined): boolean {
  return binding?.filter !== undefined && binding.filter.input === undefined;
}

function readOnlyError(location: NodeLocation, operation: string): FacadeResult<never> {
  return facadeError("UNSUPPORTED", `Filter facade is read-only; ${operation} is not permitted.`,
    {...location, reason: "readOnly"});
}

function outputOnlyError(location: NodeLocation, binding: CompiledFieldBinding): FacadeResult<never> {
  return facadeError("UNSUPPORTED", `Field '${binding.field.key}' is output-only and cannot be modified.`, {
    ...location,
    filterId: binding.filter?.id,
    fieldId: binding.field.id,
    fieldKey: binding.field.key,
    reason: "outputOnly"
  });
}

/** Run one conversion callback, then checkpoint the operation before its outcome is used. */
function* convertValue(runtime: FacadeRuntime, callback: (value: unknown, context: FilterContext) => unknown,
  value: unknown, context: FilterContext, token: OperationToken, location: NodeLocation): OperationBody<unknown> {
  const outcome = yield {callback, value, context},
    live = checkOperation(runtime.lifecycle, token, location);
  if (!live.ok) {
    return live;
  }
  return outcome === CALLBACK_ABORTED ? facadeError("CANCELLED", "Operation was cancelled.", location) : outcome;
}

/** Final checkpoint before a write: live generation, attached node, unchanged rune and path identity. */
function checkCommit(runtime: FacadeRuntime, rawNode: IRuneData, token: OperationToken, captured: NodeLocation,
  operation: string): FacadeResult<void> {
  const live = checkOperation(runtime.lifecycle, token, captured);
  if (!live.ok) {
    return live;
  }
  if (!isNodeAttached(runtime.tree, rawNode)) {
    return detachedError(rawNode, operation);
  }
  if (rawNode.runeId !== captured.runeId || rawNode.path !== captured.path) {
    return facadeError("INVALIDATED", "Node identity changed during the operation; nothing was written.",
      {...captured, reason: "identityChanged"});
  }
  return resultOk(undefined);
}

const UNEXPECTED_OPERATION_ERROR = "Filter facade operation encountered an unexpected runtime error.";

function signalOf(record: Readonly<Record<string, unknown>>): AbortSignal | undefined {
  return <AbortSignal | undefined>record["signal"];
}

function* stagePatchValues(runtime: FacadeRuntime, captured: Record<string, unknown>,
  runeTable: CompiledRuneTable | undefined, rawNode: IRuneData, token: OperationToken,
  location: NodeLocation): OperationBody<Record<string, JDValue | undefined>> {
  const staged: Record<string, JDValue | undefined> = {};
  for (const binding of runeTable?.ordered ?? []) {
    const key = binding.field.key;
    if (!Object.hasOwn(captured, key)) {
      continue;
    }
    const rawValue = captured[key];
    if (rawValue === undefined) {
      staged[key] = undefined;
    } else if (binding.filter?.input) {
      const converted = yield* convertValue(runtime, binding.filter.input, rawValue,
        createFilterContext(binding, "input", rawNode, token.signal), token, location);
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

function* readNodeKey(runtime: FacadeRuntime, rawNode: IRuneData, runeTable: CompiledRuneTable | undefined,
  key: string, options: OperationOptions | undefined): OperationBody<unknown> {
  const location = locationOf(rawNode),
    parsed = readOptionsRecord(options, OPERATION_OPTION_KEYS, "getKey", "UNSUPPORTED");
  if (!parsed.ok) {
    return parsed;
  }
  const begun = beginOperation(runtime.lifecycle, signalOf(parsed.value), location);
  if (!begun.ok) {
    return begun;
  }
  if (!isNodeAttached(runtime.tree, rawNode)) {
    return detachedError(rawNode, "getKey");
  }
  if (typeof key !== "string") {
    return facadeError("UNSUPPORTED", "Field key must be a string.", location);
  }
  const read = rawNode.getKey(key);
  if (!read.ok || read.value === undefined) {
    return read;
  }
  const binding = runeTable?.byKey.get(key);
  if (!binding?.filter) {
    return resultOk(read.value);
  }
  return yield* convertValue(runtime, binding.filter.output, cloneStoredValue(read.value),
    createFilterContext(binding, "output", rawNode, begun.value.signal), begun.value, location);
}

function* writeNodeKey(runtime: FacadeRuntime, rawNode: IRuneData, runeTable: CompiledRuneTable | undefined,
  key: string, value: unknown, options: OperationOptions | undefined): OperationBody<boolean> {
  const location = locationOf(rawNode),
    parsed = readOptionsRecord(options, OPERATION_OPTION_KEYS, "setKey", "UNSUPPORTED");
  if (!parsed.ok) {
    return parsed;
  }
  const begun = beginOperation(runtime.lifecycle, signalOf(parsed.value), location);
  if (!begun.ok) {
    return begun;
  }
  if (!isNodeAttached(runtime.tree, rawNode)) {
    return detachedError(rawNode, "setKey");
  }
  if (typeof key !== "string") {
    return facadeError("UNSUPPORTED", "Field key must be a string.", location);
  }
  if (isReservedFieldMember(key) || PROTOTYPE_KEYS.has(key)) {
    return facadeError("UNSUPPORTED", `Reserved member '${key}' cannot be modified through setKey.`, {...location, fieldKey: key});
  }
  if (runtime.readOnly) {
    return readOnlyError(location, "setKey");
  }
  const binding = runeTable?.byKey.get(key);
  if (!binding) {
    return rawNode.setKey(key, undefined);
  }
  if (isOutputOnly(binding)) {
    return outputOnlyError(location, binding);
  }
  if (value === undefined) {
    return rawNode.deleteKey(key);
  }
  if (binding.filter?.input) {
    const converted = yield* convertValue(runtime, binding.filter.input, value,
      createFilterContext(binding, "input", rawNode, begun.value.signal), begun.value, location);
    if (!converted.ok) {
      return converted;
    }
    const commit = checkCommit(runtime, rawNode, begun.value, location, "setKey");
    return commit.ok ? rawNode.setKey(key, <JDValue>converted.value) : commit;
  }
  return rawNode.setKey(key, <JDValue>value);
}

function deleteNodeKey(runtime: FacadeRuntime, rawNode: IRuneData, runeTable: CompiledRuneTable | undefined,
  key: string): FacadeResult<boolean> {
  const location = locationOf(rawNode),
    live = checkNotDisposed(runtime.lifecycle, location);
  if (!live.ok) {
    return live;
  }
  if (!isNodeAttached(runtime.tree, rawNode)) {
    return detachedError(rawNode, "deleteKey");
  }
  if (typeof key !== "string") {
    return facadeError("UNSUPPORTED", "Field key must be a string.", location);
  }
  if (isReservedFieldMember(key) || PROTOTYPE_KEYS.has(key)) {
    return facadeError("UNSUPPORTED", `Reserved member '${key}' cannot be removed through deleteKey.`, {...location, fieldKey: key});
  }
  if (runtime.readOnly) {
    return readOnlyError(location, "deleteKey");
  }
  const binding = runeTable?.byKey.get(key);
  if (binding && isOutputOnly(binding)) {
    return outputOnlyError(location, binding);
  }
  return rawNode.deleteKey(key);
}

/** Reject patches touching output-only fields, including present ones an overwrite would remove. */
function checkPatchWritable(rawNode: IRuneData, runeTable: CompiledRuneTable | undefined,
  captured: Record<string, unknown>, overwrite: boolean, location: NodeLocation): FacadeResult<void> {
  for (const binding of runeTable?.ordered ?? []) {
    if (!isOutputOnly(binding)) {
      continue;
    }
    if (Object.hasOwn(captured, binding.field.key)) {
      return outputOnlyError(location, binding);
    }
    if (overwrite) {
      const present = rawNode.getKey(binding.field.key);
      if (!present.ok) {
        return present;
      }
      if (present.value !== undefined) {
        return outputOnlyError(location, binding);
      }
    }
  }
  return resultOk(undefined);
}

function* updateNodeKeys(runtime: FacadeRuntime, rawNode: IRuneData, runeTable: CompiledRuneTable | undefined,
  patch: Readonly<Record<string, unknown>>, options: UpdateKeysOptions | undefined): OperationBody<boolean> {
  const location = locationOf(rawNode);
  if (typeof options === "boolean") {
    return facadeError("UNSUPPORTED", "updateKeys takes an options object; pass {overwrite: true} instead of a boolean.", location);
  }
  const parsed = readOptionsRecord(options, UPDATE_OPTION_KEYS, "updateKeys", "UNSUPPORTED");
  if (!parsed.ok) {
    return parsed;
  }
  const overwrite = parsed.value["overwrite"];
  if (overwrite !== undefined && typeof overwrite !== "boolean") {
    return facadeError("UNSUPPORTED", "The overwrite option must be a boolean.", location);
  }
  const begun = beginOperation(runtime.lifecycle, signalOf(parsed.value), location);
  if (!begun.ok) {
    return begun;
  }
  if (!isNodeAttached(runtime.tree, rawNode)) {
    return detachedError(rawNode, "updateKeys");
  }
  if (runtime.readOnly) {
    return readOnlyError(location, "updateKeys");
  }
  const checked = preflightPatch(patch, runeTable, rawNode);
  if (!checked.ok) {
    return checked;
  }
  const writable = checkPatchWritable(rawNode, runeTable, checked.value, overwrite === true, location);
  if (!writable.ok) {
    return writable;
  }
  const staged = yield* stagePatchValues(runtime, checked.value, runeTable, rawNode, begun.value, location);
  if (!staged.ok) {
    return staged;
  }
  const commit = checkCommit(runtime, rawNode, begun.value, location, "updateKeys");
  return commit.ok ? rawNode.updateKeys(<RuneDataPatch>staged.value, overwrite === true) : commit;
}

type FieldOperations = Pick<FilteredNode, "getKey" | "getKeySync" | "setKey" | "setKeySync" | "updateKeys"
  | "updateKeysSync">;

/** Awaited and synchronous field operations; each pair shares one operation body. */
function fieldOperations(runtime: FacadeRuntime, rawNode: IRuneData,
  runeTable: CompiledRuneTable | undefined): FieldOperations {
  const {retainCauses} = runtime,
    awaited = <T>(body: () => OperationBody<T>): Promise<FacadeResult<T>> =>
      driveAsync(body, retainCauses, UNEXPECTED_OPERATION_ERROR),
    sync = <T>(body: () => OperationBody<T>): FacadeResult<T> => driveSync(body, retainCauses, UNEXPECTED_OPERATION_ERROR);
  return {
    getKey: (key, options) => awaited(() => readNodeKey(runtime, rawNode, runeTable, key, options)),
    getKeySync: (key, options) => sync(() => readNodeKey(runtime, rawNode, runeTable, key, options)),
    setKey: (key, value, options) => awaited(() => writeNodeKey(runtime, rawNode, runeTable, key, value, options)),
    setKeySync: (key, value, options) => sync(() => writeNodeKey(runtime, rawNode, runeTable, key, value, options)),
    updateKeys: (patch, options) => awaited(() => updateNodeKeys(runtime, rawNode, runeTable, patch, options)),
    updateKeysSync: (patch, options) => sync(() => updateNodeKeys(runtime, rawNode, runeTable, patch, options))
  };
}

/** Factory returning a per-facade node wrapper backed by a WeakMap for stable live-node identity. */
export function createNodeWrapper(runtime: FacadeRuntime): (rawNode: IRuneData) => FilteredNode {
  const cache = new WeakMap<IRuneData, FilteredNode>(),
    {tree, table} = runtime;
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
          const live = checkNotDisposed(runtime.lifecycle, locationOf(rawNode));
          if (!live.ok) {
            return live;
          }
          if (!isNodeAttached(tree, rawNode)) {
            return detachedError(rawNode, "getBranch");
          }
          const result = rawNode.getBranch(child);
          return result.ok ? resultOk(wrapNode(result.value)) : result;
        },
        ...fieldOperations(runtime, rawNode, runeTable),
        deleteKey: (key: string): FacadeResult<boolean> => deleteNodeKey(runtime, rawNode, runeTable, key),
        getFieldsMetadata: (): readonly FieldMetadata[] => buildFieldMetadataList(runeTable?.ordered ?? []),
        toRTJ: (withBranches?: boolean): RuneDataJD => rawNode.toRTJ(withBranches)
      });
    cache.set(rawNode, wrapper);
    return wrapper;
  }
  return wrapNode;
}
