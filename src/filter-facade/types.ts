// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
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

/** A value or a promise-like of it; filter callbacks may be synchronous or asynchronous. */
export type Awaitable<T> = T | PromiseLike<T>;

/**
 * Error codes produced by the filter facade itself. `CANCELLED`: the caller's signal aborted. `INVALIDATED`: the
 * facade generation advanced or the node's identity changed during the operation. `DISPOSED`: the facade is disposed.
 */
export type FilterFacadeErrorCode = "CONFIGURATION" | "VALIDATION" | "CALLBACK" | "UNSUPPORTED"
  | "CANCELLED" | "INVALIDATED" | "DISPOSED";

/** Well-known safe reasons that trusted filter callbacks may report. */
export type WellKnownFilterReason = "keyUnavailable" | "leaseExpired" | "unsupportedEnvelope" | "schemaMismatch"
  | "authenticationFailed" | "invalidValue";

/**
 * Safe machine-readable reason a filter callback may attach with `filterRejection`: a well-known reason or an
 * application reason `app.<camelCase>[.<camelCase>...]` of at most 64 UTF-16 code units (checked at runtime).
 */
export type FilterReason = WellKnownFilterReason | `app.${string}`;

/**
 * Reasons assigned by the facade: read-only facade, output-only field, node identity changed before commit, or a
 * synchronous operation reached a callback that returned a Promise.
 */
export type FacadeReason = "readOnly" | "outputOnly" | "identityChanged" | "asyncCallback";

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
  readonly reason?: FacadeReason | FilterReason | undefined;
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
  /** Full node path captured before the callback runs; never truncated. */
  readonly path: string;
  /** Effective signal; aborts on caller cancellation, facade invalidation or disposal. */
  readonly signal: AbortSignal;
}

/** Typed definition of one field filter. Omit `input` for an output-only filter whose fields reject writes. */
export interface FilterOptions<TType extends FilterFieldType, AppValue> {
  readonly id: string;
  readonly type: TType;
  readonly pattern: RegExp;
  readonly rune?: number | string | undefined;
  readonly input?: ((value: AppValue, context: FilterContext) => Awaitable<FacadeResult<StoredFieldValue<TType>>>) | undefined;
  readonly output: (value: StoredFieldValue<TType>, context: FilterContext) => Awaitable<FacadeResult<AppValue>>;
}

/** Heterogeneous filter entry accepted by {@link createFilterFacade}. */
export interface AnyFilterOptions {
  readonly id: string;
  readonly type: FilterFieldType;
  readonly pattern: RegExp;
  readonly rune?: number | string | undefined;
  readonly input?: ((value: never, context: FilterContext) => Awaitable<FacadeResult<JDValue>>) | undefined;
  readonly output: (value: never, context: FilterContext) => Awaitable<FacadeResult<unknown>>;
}

/** Options accepted by `createFilterFacade`. */
export interface FilterFacadeOptions {
  /** Reject `setKey`, `deleteKey` and `updateKeys` before invoking callbacks. Default `false`. */
  readonly readOnly?: boolean | undefined;
  /** Debug aid: keep original callback errors and exceptions as `cause`. Default `false`. */
  readonly retainCauses?: boolean | undefined;
}

/** Per-operation options for awaited field operations. */
export interface OperationOptions {
  /** Cancels the operation; checked before start, after each callback settles and before delivery or commit. */
  readonly signal?: AbortSignal | undefined;
}

/** Options for `FilteredNode.updateKeys`. */
export interface UpdateKeysOptions extends OperationOptions {
  /** Replace all user fields instead of merging. Default `false`. */
  readonly overwrite?: boolean | undefined;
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
  readonly reason?: FacadeReason | FilterReason | undefined;
}

/** Options controlling `FilterFacade.validateAll()`. */
export interface ValidateAllOptions extends OperationOptions {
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
  /** True when the filter has no input callback, so matched fields reject writes. */
  readonly outputOnly: boolean;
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
  /** Read and decode a field. Never rejects; absent optional fields resolve to successful `undefined`. */
  getKey(key: string, options?: OperationOptions): Promise<FacadeResult<unknown>>;
  /**
   * Synchronous `getKey` for filters known to be synchronous. A callback that returns a Promise fails the read with
   * `UNSUPPORTED` and reason `asyncCallback`. Never throws.
   */
  getKeySync(key: string, options?: OperationOptions): FacadeResult<unknown>;
  /** Encode and write a field; `undefined` deletes. Never rejects. */
  setKey(key: string, value: unknown, options?: OperationOptions): Promise<FacadeResult<boolean>>;
  /**
   * Synchronous `setKey` for filters known to be synchronous. A callback that returns a Promise fails with
   * `UNSUPPORTED` and reason `asyncCallback`, and nothing is written. Never throws.
   */
  setKeySync(key: string, value: unknown, options?: OperationOptions): FacadeResult<boolean>;
  deleteKey(key: string): FacadeResult<boolean>;
  /** Preflight, convert in ascending field-ID order, then commit one atomic core update. Never rejects. */
  updateKeys(patch: Readonly<Record<string, unknown>>, options?: UpdateKeysOptions): Promise<FacadeResult<boolean>>;
  /**
   * Synchronous `updateKeys` for filters known to be synchronous. A callback that returns a Promise fails with
   * `UNSUPPORTED` and reason `asyncCallback`, and nothing is written. Never throws.
   */
  updateKeysSync(patch: Readonly<Record<string, unknown>>, options?: UpdateKeysOptions): FacadeResult<boolean>;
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
  /** Decode every present filtered value. Interruption yields a failed Result, never a partial report. */
  validateAll(options?: ValidateAllOptions): Promise<FacadeResult<ValidationReport>>;
  /**
   * Synchronous `validateAll` for filters known to be synchronous. A callback that returns a Promise fails the scan
   * with `UNSUPPORTED` and reason `asyncCallback` instead of producing a report. Never throws.
   */
  validateAllSync(options?: ValidateAllOptions): FacadeResult<ValidationReport>;
  /** True when created with `readOnly: true`. */
  readonly readOnly: boolean;
  /** Current generation; advanced by `invalidate()`. */
  readonly generation: number;
  /** True after `dispose()`. */
  readonly disposed: boolean;
  /** Advance the generation so outstanding operations cannot succeed; new operations use the new generation. */
  invalidate(): void;
  /** Terminal and idempotent: abort outstanding operations and reject all future field operations and navigation. */
  dispose(): void;
}
