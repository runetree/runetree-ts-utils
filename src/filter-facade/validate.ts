// SPDX-FileCopyrightText: 2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {RuneTreeError, resultError, resultOk, type IRuneData, type IRuneTree} from "runetree";
import {cloneStoredValue, type CompiledSelectorTable} from "./compiler.js";
import {DIAGNOSTIC_LIMITS, FilterFacadeError, facadeError, runFilterCallback, toOutputDiagnostic} from "./errors.js";
import {createFilterContext} from "./node.js";
import type {FacadeFailure, FacadeResult, FilterDiagnostic, ValidateAllOptions, ValidationReport} from "./types.js";

function parseMaxDiagnostics(options?: ValidateAllOptions): FacadeResult<number> {
  if (options === undefined) {
    return resultOk(DIAGNOSTIC_LIMITS.defaultMaxDiagnostics);
  }
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    return facadeError("CONFIGURATION", "validateAll options must be a plain object.");
  }
  const proto = Object.getPrototypeOf(options);
  if (proto !== Object.prototype && proto !== null) {
    return facadeError("CONFIGURATION", "validateAll options must be a plain object.");
  }
  let maxDiagnostics: number = DIAGNOSTIC_LIMITS.defaultMaxDiagnostics;
  for (const key of Reflect.ownKeys(options)) {
    if (key !== "maxDiagnostics") {
      return facadeError("CONFIGURATION", "validateAll options contains an unsupported property.");
    }
    const descriptor = Object.getOwnPropertyDescriptor(options, key);
    if (!descriptor?.enumerable || !("value" in descriptor)) {
      return facadeError("CONFIGURATION", "validateAll options must contain only enumerable data properties.");
    }
    const value = descriptor.value;
    if (value !== undefined) {
      if (typeof value !== "number" || !Number.isSafeInteger(value)
        || value < 1 || value > DIAGNOSTIC_LIMITS.maxDiagnosticsCeiling) {
        return facadeError("CONFIGURATION",
          `maxDiagnostics must be a positive safe integer no greater than ${DIAGNOSTIC_LIMITS.maxDiagnosticsCeiling}.`);
      }
      maxDiagnostics = value;
    }
  }
  return resultOk(maxDiagnostics);
}

interface ScanOutcome {
  stopped: boolean;
  checkedValues: number;
  coreFailure?: RuneTreeError;
}

function scanNodeFields(node: IRuneData, table: CompiledSelectorTable, maxDiagnostics: number,
  diagnostics: FilterDiagnostic[], state: ScanOutcome): void {
  const runeTable = table.runesById.get(node.runeId);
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
      state.coreFailure = read.error;
      state.stopped = true;
      return;
    }
    if (read.value === undefined) {
      continue;
    }
    state.checkedValues += 1;
    const context = createFilterContext(binding, "output", node),
      decoded = runFilterCallback(filter.output, cloneStoredValue(read.value), context);
    if (!decoded.ok) {
      const error = decoded.error;
      if (error instanceof FilterFacadeError) {
        diagnostics.push(toOutputDiagnostic(context, error));
      } else {
        diagnostics.push(toOutputDiagnostic(context, new FilterFacadeError("VALIDATION",
          "Output filter rejected the stored value.", {filterId: filter.id, direction: "output"})));
      }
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

/**
 * Validate all present filtered values across the tree in document preorder and ascending field-ID order.
 * Returns bounded diagnostics without mutating the tree or retaining decoded application values.
 */
export function runValidateAll(tree: IRuneTree, table: CompiledSelectorTable,
  options?: ValidateAllOptions): FacadeResult<ValidationReport> {
  const parsed = parseMaxDiagnostics(options);
  if (!parsed.ok) {
    return parsed;
  }
  const maxDiagnostics = parsed.value,
    diagnostics: FilterDiagnostic[] = [],
    state: ScanOutcome = {stopped: false, checkedValues: 0};
  try {
    const stack: IRuneData[] = [];
    pushReverse(stack, tree.data);
    while (stack.length > 0 && !state.stopped) {
      const node = stack.pop();
      if (!node) {
        break;
      }
      scanNodeFields(node, table, maxDiagnostics, diagnostics, state);
      if (!state.stopped) {
        pushReverse(stack, node.branches);
      }
    }
  } catch (cause) {
    if (cause instanceof RuneTreeError) {
      return resultError<FacadeFailure>(cause);
    }
    return facadeError("CALLBACK", "Validation scan encountered an unexpected runtime error.", {cause});
  }
  if (state.coreFailure) {
    return resultError<FacadeFailure>(state.coreFailure);
  }
  const complete = !state.stopped;
  return resultOk(Object.freeze({
    valid: complete && diagnostics.length === 0,
    complete,
    checkedValues: state.checkedValues,
    diagnostics: Object.freeze(diagnostics)
  }));
}
