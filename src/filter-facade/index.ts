// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {resultOk, type IRuneTree, type RuneTreeJD} from "runetree";
import {compileSelectorTable, defineFilter} from "./compiler.js";
import {
  DIAGNOSTIC_LIMITS,
  FACADE_REASONS,
  FilterFacadeError,
  WELL_KNOWN_FILTER_REASONS,
  filterRejection,
  isFilterReason
} from "./errors.js";
import {FacadeLifecycle, checkNotDisposed, parseFacadeOptions, type FacadeRuntime} from "./lifecycle.js";
import {createNodeWrapper} from "./node.js";
import {runValidateAll, runValidateAllSync} from "./validate.js";
import type {
  AnyFilterOptions,
  Awaitable,
  FacadeFailure,
  FacadeReason,
  FacadeResult,
  FieldMetadata,
  FilterContext,
  FilterDiagnostic,
  FilterDirection,
  FilterFacade,
  FilterFacadeErrorCode,
  FilterFacadeErrorDetails,
  FilterFacadeOptions,
  FilterFieldType,
  FilterOptions,
  FilterReason,
  FilterSummary,
  FilteredNode,
  OperationOptions,
  RuneMetadata,
  RuneSetMetadata,
  StoredFieldValue,
  UpdateKeysOptions,
  ValidateAllOptions,
  ValidationReport,
  WellKnownFilterReason
} from "./types.js";

function buildFacade(runtime: FacadeRuntime): FilterFacade {
  const {tree, lifecycle} = runtime,
    wrapNode = createNodeWrapper(runtime);
  return Object.freeze({
    get name(): string {
      return tree.rtInfo.name;
    },
    get lang(): string {
      return tree.lang;
    },
    get readOnly(): boolean {
      return runtime.readOnly;
    },
    get generation(): number {
      return lifecycle.generation;
    },
    get disposed(): boolean {
      return lifecycle.disposed;
    },
    getBranch(path: string): FacadeResult<FilteredNode | readonly FilteredNode[]> {
      const live = checkNotDisposed(lifecycle);
      if (!live.ok) {
        return live;
      }
      const result = tree.getBranch(path);
      if (!result.ok) {
        return result;
      }
      return Array.isArray(result.value)
        ? resultOk(Object.freeze(result.value.map(wrapNode)))
        : resultOk(wrapNode(result.value));
    },
    getRuneSetMetadata(): RuneSetMetadata {
      return runtime.table.metadata;
    },
    toRTJ(): RuneTreeJD {
      return tree.toRTJ();
    },
    validateAll: (validateOptions?: ValidateAllOptions): Promise<FacadeResult<ValidationReport>> =>
      runValidateAll(runtime, validateOptions),
    validateAllSync: (validateOptions?: ValidateAllOptions): FacadeResult<ValidationReport> =>
      runValidateAllSync(runtime, validateOptions),
    invalidate: (): void => lifecycle.invalidate(),
    dispose: (): void => lifecycle.dispose()
  });
}

/**
 * Create a focused field-access filter facade over an existing RuneTree.
 * Validates filter configuration and rejects overlapping selectors on actual rune/field pairs.
 * Creation, navigation, metadata and serialization are synchronous and never invoke filter callbacks.
 */
export function createFilterFacade(
  tree: IRuneTree,
  filters: readonly AnyFilterOptions[],
  options?: FilterFacadeOptions
): FacadeResult<FilterFacade> {
  const parsedOptions = parseFacadeOptions(options);
  if (!parsedOptions.ok) {
    return parsedOptions;
  }
  const compiled = compileSelectorTable(tree, filters);
  if (!compiled.ok) {
    return compiled;
  }
  const lifecycle = new FacadeLifecycle();
  return resultOk(buildFacade(Object.freeze({tree, table: compiled.value, lifecycle, ...parsedOptions.value})));
}

export {
  DIAGNOSTIC_LIMITS,
  FACADE_REASONS,
  FilterFacadeError,
  WELL_KNOWN_FILTER_REASONS,
  defineFilter,
  filterRejection,
  isFilterReason
};
export type {
  AnyFilterOptions,
  Awaitable,
  FacadeFailure,
  FacadeReason,
  FacadeResult,
  FieldMetadata,
  FilterContext,
  FilterDiagnostic,
  FilterDirection,
  FilterFacade,
  FilterFacadeErrorCode,
  FilterFacadeErrorDetails,
  FilterFacadeOptions,
  FilterFieldType,
  FilterOptions,
  FilterReason,
  FilterSummary,
  FilteredNode,
  OperationOptions,
  RuneMetadata,
  RuneSetMetadata,
  StoredFieldValue,
  UpdateKeysOptions,
  ValidateAllOptions,
  ValidationReport,
  WellKnownFilterReason
};
