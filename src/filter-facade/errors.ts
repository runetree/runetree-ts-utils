// SPDX-FileCopyrightText: 2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {resultError, resultOk, type Result} from "runetree";
import type {
  FacadeFailure,
  FacadeResult,
  FilterContext,
  FilterDiagnostic,
  FilterDirection,
  FilterFacadeErrorCode,
  FilterFacadeErrorDetails
} from "./types.js";

/** Agreed UTF-16 code-unit limits for filter-facade configuration and diagnostics. */
export const DIAGNOSTIC_LIMITS = Object.freeze({
  maxMessageLength: 512,
  maxFilterIdLength: 64,
  maxLabelLength: 120,
  maxPathLength: 1024,
  defaultMaxDiagnostics: 100,
  maxDiagnosticsCeiling: 1000
});

const ELLIPSIS = "...",
  HIGH_SURROGATE_MIN = 0xd800,
  HIGH_SURROGATE_MAX = 0xdbff,
  LOW_SURROGATE_MIN = 0xdc00,
  LOW_SURROGATE_MAX = 0xdfff;

/** Truncate text to at most `maxUnits` UTF-16 code units, keeping ellipsis within budget without splitting surrogates. */
export function truncateUtf16(text: string, maxUnits: number): {text: string; truncated: boolean} {
  if (text.length <= maxUnits) {
    return {text, truncated: false};
  }
  let cut = Math.max(0, maxUnits - ELLIPSIS.length);
  if (cut > 0) {
    const prev = text.charCodeAt(cut - 1),
      next = text.charCodeAt(cut);
    if (prev >= HIGH_SURROGATE_MIN && prev <= HIGH_SURROGATE_MAX
      && next >= LOW_SURROGATE_MIN && next <= LOW_SURROGATE_MAX) {
      cut -= 1;
    }
  }
  return {text: text.slice(0, cut) + ELLIPSIS, truncated: true};
}

function truncateOptionalLabel(value: string | undefined): string | undefined {
  return value === undefined ? undefined : truncateUtf16(value, DIAGNOSTIC_LIMITS.maxLabelLength).text;
}

/** Error returned inside a `FacadeResult` for filter-facade configuration, validation, callback, or scope failures. */
export class FilterFacadeError extends Error {
  override readonly name = "FilterFacadeError";
  readonly code: FilterFacadeErrorCode;
  readonly filterId?: string | undefined;
  readonly conflictingFilterId?: string | undefined;
  readonly direction?: FilterDirection | undefined;
  readonly runeId?: number | undefined;
  readonly runeName?: string | undefined;
  readonly fieldId?: number | undefined;
  readonly fieldKey?: string | undefined;
  readonly path?: string | undefined;
  readonly pathTruncated?: boolean | undefined;

  constructor(code: FilterFacadeErrorCode, message: string, details?: FilterFacadeErrorDetails) {
    const boundedMessage = truncateUtf16(message, DIAGNOSTIC_LIMITS.maxMessageLength).text;
    super(boundedMessage, details && Object.hasOwn(details, "cause") ? {cause: details.cause} : undefined);
    this.code = code;
    if (details) {
      this.filterId = truncateOptionalLabel(details.filterId);
      this.conflictingFilterId = truncateOptionalLabel(details.conflictingFilterId);
      this.direction = details.direction;
      this.runeId = details.runeId;
      this.runeName = truncateOptionalLabel(details.runeName);
      this.fieldId = details.fieldId;
      this.fieldKey = truncateOptionalLabel(details.fieldKey);
      if (details.path !== undefined) {
        const boundedPath = truncateUtf16(details.path, DIAGNOSTIC_LIMITS.maxPathLength);
        this.path = boundedPath.text;
        this.pathTruncated = details.pathTruncated === true || boundedPath.truncated;
      }
    }
  }
}

export function facadeError(code: FilterFacadeErrorCode, message: string,
  details?: FilterFacadeErrorDetails): Result<never, FacadeFailure> {
  return resultError<FacadeFailure>(new FilterFacadeError(code, message, details));
}

function contextErrorDetails(context: FilterContext, cause?: unknown): FilterFacadeErrorDetails {
  return {
    filterId: context.filterId,
    direction: context.direction,
    runeId: context.runeId,
    runeName: context.runeName,
    fieldId: context.fieldId,
    fieldKey: context.fieldKey,
    path: context.path,
    ...(cause !== undefined ? {cause} : {})
  };
}

function directionLabel(direction: FilterDirection): string {
  return direction === "input" ? "Input" : "Output";
}

function validationSummary(direction: FilterDirection): string {
  return direction === "input"
    ? "Input filter rejected the supplied value."
    : "Output filter rejected the stored value.";
}

function isThenable(value: unknown): boolean {
  if (value instanceof Promise) {
    return true;
  }
  if (value !== null && (typeof value === "object" || typeof value === "function")) {
    return typeof (<{then?: unknown}>value).then === "function";
  }
  return false;
}

/**
 * Invoke a filter callback and strictly inspect its returned Result without calling callback-supplied `unwrap`.
 * Rejects throws, Promises/thenables, malformed Results, and `undefined` input-conversion outputs.
 */
export function runFilterCallback(
  callback: (value: unknown, context: FilterContext) => unknown,
  argument: unknown,
  context: FilterContext
): FacadeResult<unknown> {
  const dir = directionLabel(context.direction);
  let raw: unknown;
  try {
    raw = callback(argument, context);
  } catch (cause) {
    return facadeError("CALLBACK", `${dir} filter callback threw an exception.`, contextErrorDetails(context, cause));
  }
  try {
    if (isThenable(raw)) {
      return facadeError("CALLBACK", `${dir} filter callback returned an unsupported async result.`, contextErrorDetails(context));
    }
    if (raw === null || typeof raw !== "object") {
      return facadeError("CALLBACK", `${dir} filter callback returned a malformed Result.`, contextErrorDetails(context));
    }
    const candidate = <Record<string, unknown>>raw,
      ok = candidate["ok"],
      unwrap = candidate["unwrap"];
    if (typeof ok !== "boolean" || typeof unwrap !== "function") {
      return facadeError("CALLBACK", `${dir} filter callback returned a malformed Result.`, contextErrorDetails(context));
    }
    if (ok) {
      if (!Object.hasOwn(candidate, "value") || Object.hasOwn(candidate, "error")) {
        return facadeError("CALLBACK", `${dir} filter callback returned a malformed Result.`, contextErrorDetails(context));
      }
      const value = candidate["value"];
      if (context.direction === "input" && value === undefined) {
        return facadeError("VALIDATION",
          "Input filter returned undefined; use deleteKey or an explicit undefined patch to remove a field.",
          contextErrorDetails(context));
      }
      return resultOk(value);
    }
    if (!Object.hasOwn(candidate, "error") || Object.hasOwn(candidate, "value") || candidate["error"] === undefined) {
      return facadeError("CALLBACK", `${dir} filter callback returned a malformed Result.`, contextErrorDetails(context));
    }
    return facadeError("VALIDATION", validationSummary(context.direction), contextErrorDetails(context, candidate["error"]));
  } catch (cause) {
    return facadeError("CALLBACK", `${dir} filter callback Result inspection threw an exception.`, contextErrorDetails(context, cause));
  }
}

/** Convert an output filter failure into a bounded, value-free diagnostic record for `validateAll()`. */
export function toOutputDiagnostic(context: FilterContext, error: FilterFacadeError): FilterDiagnostic {
  const boundedPath = truncateUtf16(context.path, DIAGNOSTIC_LIMITS.maxPathLength),
    boundedRune = truncateUtf16(context.runeName, DIAGNOSTIC_LIMITS.maxLabelLength).text,
    boundedField = truncateUtf16(context.fieldKey, DIAGNOSTIC_LIMITS.maxLabelLength).text,
    boundedFilter = truncateUtf16(context.filterId, DIAGNOSTIC_LIMITS.maxLabelLength).text,
    boundedSummary = truncateUtf16(error.message, DIAGNOSTIC_LIMITS.maxMessageLength).text;
  return Object.freeze({
    path: boundedPath.text,
    pathTruncated: boundedPath.truncated,
    runeId: context.runeId,
    runeName: boundedRune,
    fieldId: context.fieldId,
    fieldKey: boundedField,
    filterId: boundedFilter,
    direction: "output",
    code: error.code,
    summary: boundedSummary
  });
}
