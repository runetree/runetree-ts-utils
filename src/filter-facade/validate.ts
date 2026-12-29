// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {resultError, resultOk, type IRuneData} from "runetree";
import {cloneStoredValue} from "./compiler.js";
import {
  CALLBACK_ABORTED,
  DIAGNOSTIC_LIMITS,
  FilterFacadeError,
  facadeError,
  toOutputDiagnostic,
  type CallbackOutcome
} from "./errors.js";
import {
  beginOperation,
  checkOperation,
  driveAsync,
  driveSync,
  readOptionsRecord,
  type CallbackRequest,
  type FacadeRuntime,
  type OperationBody,
  type OperationToken
} from "./lifecycle.js";
import {createFilterContext} from "./node.js";
import type {FacadeFailure, FacadeResult, FilterDiagnostic, ValidateAllOptions, ValidationReport} from "./types.js";

const VALIDATE_OPTION_KEYS = new Set(["maxDiagnostics", "signal"]);

interface ParsedValidateOptions {
  readonly maxDiagnostics: number;
  readonly signal?: AbortSignal | undefined;
}

function parseValidateOptions(options?: ValidateAllOptions): FacadeResult<ParsedValidateOptions> {
  const read = readOptionsRecord(options, VALIDATE_OPTION_KEYS, "validateAll");
  if (!read.ok) {
    return read;
  }
  const value = read.value["maxDiagnostics"],
    signal = <AbortSignal | undefined>read.value["signal"];
  if (value === undefined) {
    return resultOk({maxDiagnostics: DIAGNOSTIC_LIMITS.defaultMaxDiagnostics, signal});
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value)
    || value < 1 || value > DIAGNOSTIC_LIMITS.maxDiagnosticsCeiling) {
    return facadeError("CONFIGURATION",
      `maxDiagnostics must be a positive safe integer no greater than ${DIAGNOSTIC_LIMITS.maxDiagnosticsCeiling}.`);
  }
  return resultOk({maxDiagnostics: value, signal});
}

interface ScanState {
  stopped: boolean;
  checkedValues: number;
  failure?: FacadeFailure;
}

function* scanNodeFields(runtime: FacadeRuntime, node: IRuneData, token: OperationToken, maxDiagnostics: number,
  diagnostics: FilterDiagnostic[], state: ScanState): Generator<CallbackRequest, void, CallbackOutcome> {
  const runeTable = runtime.table.runesById.get(node.runeId);
  if (!runeTable) {
    return;
  }
  for (const binding of runeTable.filtered) {
    const filter = binding.filter;
    if (!filter) {
      continue;
    }
    const read = node.getKey(binding.field.key);
    if (!read.ok) {
      state.failure = read.error;
      state.stopped = true;
      return;
    }
    if (read.value === undefined) {
      continue;
    }
    const context = createFilterContext(binding, "output", node, token.signal),
      decoded = yield {callback: filter.output, value: cloneStoredValue(read.value), context},
      live = checkOperation(runtime.lifecycle, token);
    if (!live.ok || decoded === CALLBACK_ABORTED) {
      state.failure = live.ok ? new FilterFacadeError("CANCELLED", "Operation was cancelled.") : live.error;
      state.stopped = true;
      return;
    }
    state.checkedValues += 1;
    if (!decoded.ok) {
      const error = decoded.error;
      diagnostics.push(toOutputDiagnostic(context, error instanceof FilterFacadeError
        ? error
        : new FilterFacadeError("VALIDATION", "Output filter rejected the stored value.", {filterId: filter.id, direction: "output"})));
      if (diagnostics.length >= maxDiagnostics) {
        state.stopped = true;
        return;
      }
    }
  }
}

function pushReverse(stack: IRuneData[], nodes: readonly IRuneData[]): void {
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const entry = nodes[index];
    if (entry) {
      stack.push(entry);
    }
  }
}

function* validateBody(runtime: FacadeRuntime, options?: ValidateAllOptions): OperationBody<ValidationReport> {
  const parsed = parseValidateOptions(options);
  if (!parsed.ok) {
    return parsed;
  }
  const begun = beginOperation(runtime.lifecycle, parsed.value.signal);
  if (!begun.ok) {
    return begun;
  }
  const {maxDiagnostics} = parsed.value,
    diagnostics: FilterDiagnostic[] = [],
    state: ScanState = {stopped: false, checkedValues: 0},
    stack: IRuneData[] = [];
  pushReverse(stack, runtime.tree.data);
  while (stack.length > 0 && !state.stopped) {
    const node = stack.pop();
    if (!node) {
      break;
    }
    yield* scanNodeFields(runtime, node, begun.value, maxDiagnostics, diagnostics, state);
    if (!state.stopped) {
      pushReverse(stack, node.branches);
    }
  }
  if (state.failure) {
    return resultError<FacadeFailure>(state.failure);
  }
  const live = checkOperation(runtime.lifecycle, begun.value);
  if (!live.ok) {
    return live;
  }
  const complete = !state.stopped;
  return resultOk(Object.freeze({
    valid: complete && diagnostics.length === 0,
    complete,
    checkedValues: state.checkedValues,
    diagnostics: Object.freeze(diagnostics)
  }));
}

const UNEXPECTED_SCAN_ERROR = "Validation scan encountered an unexpected runtime error.";

/**
 * Sequentially decode all present filtered values in document preorder and ascending field-ID order.
 * Returns bounded diagnostics without mutating the tree or retaining decoded values. Cancellation, invalidation and
 * disposal produce a failed Result rather than a partial report. Never rejects.
 */
export function runValidateAll(runtime: FacadeRuntime,
  options?: ValidateAllOptions): Promise<FacadeResult<ValidationReport>> {
  return driveAsync(() => validateBody(runtime, options), runtime.retainCauses, UNEXPECTED_SCAN_ERROR);
}

/** Synchronous {@link runValidateAll}; a callback returning a Promise fails the scan with reason `asyncCallback`. */
export function runValidateAllSync(runtime: FacadeRuntime, options?: ValidateAllOptions): FacadeResult<ValidationReport> {
  return driveSync(() => validateBody(runtime, options), runtime.retainCauses, UNEXPECTED_SCAN_ERROR);
}
