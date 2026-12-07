// SPDX-FileCopyrightText: 2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import type {
  ChildKeys,
  JDValue,
  Result,
  RuneDataJD,
  RuneFieldType,
  RuneFieldTypeMap,
  RuneTreeError,
  RuneTreeJD
} from "runetree";

import type {FilterFacadeError} from "./errors.js";

/** Built-in RuneTree value field types eligible for filters (excludes reserved identity fields `rune` and `stave`). */
export type FilterFieldType = Exclude<RuneFieldType, "stave" | "rune">;

/** Stored JSON-compatible TypeScript type corresponding to a RuneTree value field type. */
export type StoredFieldValue<TType extends FilterFieldType> = RuneFieldTypeMap[TType];

/** Conversion direction passed to filter callbacks and diagnostics. */
export type FilterDirection = "input" | "output";

/** Error codes produced by the filter facade itself. */
export type FilterFacadeErrorCode = "CONFIGURATION" | "VALIDATION" | "CALLBACK" | "UNSUPPORTED";

/** Details attached to a {@link FilterFacadeError}. */
export interface FilterFacadeErrorDetails {
  readonly filterId?: string | undefined;
  readonly conflictingFilterId?: string | undefined;
  readonly direction?: FilterDirection | undefined;
  readonly runeId?: number | undefined;
  readonly runeName?: string | undefined;
  readonly fieldId?: number | undefined;
  readonly fieldKey?: string | undefined;
  readonly path?: string | undefined;
  readonly pathTruncated?: boolean | undefined;
  readonly cause?: unknown;
}

/** Failure union returned by filter-facade operations and callbacks. */
export type FacadeFailure = RuneTreeError | FilterFacadeError;

/** Standard RuneTree Result specialized for filter-facade operations. */
export type FacadeResult<T> = Result<T, FacadeFailure>;

/** Immutable field, rune, direction, and diagnostic path metadata passed to filter callbacks. */
export interface FilterContext {
  readonly filterId: string;
  readonly direction: FilterDirection;
  readonly runeId: number;
  readonly runeName: string;
  readonly fieldId: number;
  readonly fieldKey: string;
  readonly fieldType: FilterFieldType;
  readonly required: boolean;
  readonly path: string;
}

/** Typed definition of one bidirectional field filter. */
export interface FilterOptions<TType extends FilterFieldType, AppValue> {
  readonly id: string;
  readonly type: TType;
  readonly pattern: RegExp;
  readonly rune?: number | string | undefined;
  readonly input: (value: AppValue, context: FilterContext) => FacadeResult<StoredFieldValue<TType>>;
  readonly output: (value: StoredFieldValue<TType>, context: FilterContext) => FacadeResult<AppValue>;
}

/** Heterogeneous filter entry accepted by {@link createFilterFacade}. */
export interface AnyFilterOptions {
  readonly id: string;
  readonly type: FilterFieldType;
  readonly pattern: RegExp;
  readonly rune?: number | string | undefined;
  readonly input: (value: never, context: FilterContext) => FacadeResult<JDValue>;
  readonly output: (value: never, context: FilterContext) => FacadeResult<unknown>;
}

/** One bounded validation finding returned by `validateAll()`. */
export interface FilterDiagnostic {
  readonly path: string;
  readonly pathTruncated: boolean;
  readonly runeId: number;
  readonly runeName: string;
  readonly fieldId: number;
  readonly fieldKey: string;
  readonly filterId: string;
  readonly direction: "output";
  readonly code: FilterFacadeErrorCode;
  readonly summary: string;
}

/** Options controlling `FilterFacade.validateAll()`. */
export interface ValidateAllOptions {
  readonly maxDiagnostics?: number | undefined;
}

/** Bounded report returned by `FilterFacade.validateAll()`. */
export interface ValidationReport {
  readonly valid: boolean;
  readonly complete: boolean;
  readonly checkedValues: number;
  readonly diagnostics: readonly FilterDiagnostic[];
}

/** Detached read-only description of a user value field on a rune. */
export interface FieldMetadata {
  readonly id: number;
  readonly key: string;
  readonly type: FilterFieldType;
  readonly required: boolean;
  readonly filterId?: string | undefined;
}

/** Detached read-only description of a rune and its effective user fields. */
export interface RuneMetadata {
  readonly id: number;
  readonly name: string;
  readonly minCount: number;
  readonly maxCount: number;
  readonly childKeys: ChildKeys;
  readonly fields: readonly FieldMetadata[];
}

/** Detached read-only summary of one configured filter (without executable callbacks or RegExp objects). */
export interface FilterSummary {
  readonly id: string;
  readonly type: FilterFieldType;
  readonly pattern: string;
  readonly flags: string;
  readonly rune?: number | string | undefined;
}

/** Detached read-only metadata for the wrapped RuneSet and configured filters. */
export interface RuneSetMetadata {
  readonly name: string;
  readonly version: number;
  readonly lang: string;
  readonly runes: readonly RuneMetadata[];
  readonly filters: readonly FilterSummary[];
}

/** Focused field-access wrapper for one live RuneData node. */
export interface FilteredNode {
  readonly stave: string;
  readonly rune: string;
  readonly runeId: number;
  readonly path: string;
  getBranch(child: string | number): FacadeResult<FilteredNode>;
  getKey(key: string): FacadeResult<unknown>;
  setKey(key: string, value: unknown): FacadeResult<boolean>;
  deleteKey(key: string): FacadeResult<boolean>;
  updateKeys(patch: Readonly<Record<string, unknown>>, overwrite?: boolean): FacadeResult<boolean>;
  getFieldsMetadata(): readonly FieldMetadata[];
  toRTJ(withBranches?: boolean): RuneDataJD;
}

/** Focused field-access facade wrapping an existing RuneTree. */
export interface FilterFacade {
  readonly name: string;
  readonly lang: string;
  getBranch(path: string): FacadeResult<FilteredNode | readonly FilteredNode[]>;
  getRuneSetMetadata(): RuneSetMetadata;
  toRTJ(): RuneTreeJD;
  validateAll(options?: ValidateAllOptions): FacadeResult<ValidationReport>;
}
