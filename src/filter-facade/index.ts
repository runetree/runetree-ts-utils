// SPDX-FileCopyrightText: 2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {resultOk, type IRuneTree, type RuneTreeJD} from "runetree";
import {compileSelectorTable, defineFilter} from "./compiler.js";
import {DIAGNOSTIC_LIMITS, FilterFacadeError} from "./errors.js";
import {createNodeWrapper} from "./node.js";
import {runValidateAll} from "./validate.js";
import type {
  AnyFilterOptions,
  FacadeFailure,
  FacadeResult,
  FieldMetadata,
  FilterContext,
  FilterDiagnostic,
  FilterDirection,
  FilterFacade,
  FilterFacadeErrorCode,
  FilterFacadeErrorDetails,
  FilterFieldType,
  FilterOptions,
  FilterSummary,
  FilteredNode,
  RuneMetadata,
  RuneSetMetadata,
  StoredFieldValue,
  ValidateAllOptions,
  ValidationReport
} from "./types.js";

/**
 * Create a focused field-access filter facade over an existing RuneTree.
 * Validates filter configuration and rejects overlapping selectors on actual rune/field pairs.
 */
export function createFilterFacade(
  tree: IRuneTree,
  filters: readonly AnyFilterOptions[]
): FacadeResult<FilterFacade> {
  const compiled = compileSelectorTable(tree, filters);
  if (!compiled.ok) {
    return compiled;
  }
  const table = compiled.value,
    wrapNode = createNodeWrapper(tree, table),
    facade: FilterFacade = Object.freeze({
      get name(): string {
        return tree.rtInfo.name;
      },
      get lang(): string {
        return tree.lang;
      },
      getBranch(path: string): FacadeResult<FilteredNode | readonly FilteredNode[]> {
        const result = tree.getBranch(path);
        if (!result.ok) {
          return result;
        }
        return Array.isArray(result.value)
          ? resultOk(Object.freeze(result.value.map(wrapNode)))
          : resultOk(wrapNode(result.value));
      },
      getRuneSetMetadata(): RuneSetMetadata {
        return table.metadata;
      },
      toRTJ(): RuneTreeJD {
        return tree.toRTJ();
      },
      validateAll(options?: ValidateAllOptions): FacadeResult<ValidationReport> {
        return runValidateAll(tree, table, options);
      }
    });
  return resultOk(facade);
}

export {DIAGNOSTIC_LIMITS, FilterFacadeError, defineFilter};
export type {
  AnyFilterOptions,
  FacadeFailure,
  FacadeResult,
  FieldMetadata,
  FilterContext,
  FilterDiagnostic,
  FilterDirection,
  FilterFacade,
  FilterFacadeErrorCode,
  FilterFacadeErrorDetails,
  FilterFieldType,
  FilterOptions,
  FilterSummary,
  FilteredNode,
  RuneMetadata,
  RuneSetMetadata,
  StoredFieldValue,
  ValidateAllOptions,
  ValidationReport
};
