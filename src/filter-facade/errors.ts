// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {resultError, resultOk, type Result} from "runetree";
import type {
  FacadeFailure,
  FacadeReason,
  FacadeResult,
  FilterContext,
  FilterDiagnostic,
  FilterDirection,
  FilterFacadeErrorCode,
  FilterFacadeErrorDetails,
  FilterReason
} from "./types.js";

/** Agreed UTF-16 code-unit limits for filter-facade configuration and diagnostics. */
export const DIAGNOSTIC_LIMITS = Object.freeze({
  maxMessageLength: 512,
  maxFilterIdLength: 64,
  maxLabelLength: 120,
  maxPathLength: 1024,
  defaultMaxDiagnostics: 100,
  maxDiagnosticsCeiling: 1000,
  maxReasonLength: 64
});

/** Well-known reasons a trusted filter callback may attach through {@link filterRejection}. */
export const WELL_KNOWN_FILTER_REASONS: readonly FilterReason[] = Object.freeze([
  "keyUnavailable",
  "leaseExpired",
  "unsupportedEnvelope",
  "schemaMismatch",
  "authenticationFailed",
  "invalidValue"
]);

/** Reasons assigned by the facade itself; callbacks cannot return these. */
export const FACADE_REASONS: readonly FacadeReason[] = Object.freeze([
  "readOnly", "outputOnly", "identityChanged", "asyncCallback"
]);

const WELL_KNOWN_REASON_SET = new Set<string>(WELL_KNOWN_FILTER_REASONS),
  FACADE_REASON_SET = new Set<string>(FACADE_REASONS),
  APP_REASON_RE = /^app\.[a-z][A-Za-z0-9]*(?:\.[a-z][A-Za-z0-9]*)*$/;

/** True when `value` is a reason callbacks may return: a well-known reason or `app.<camelCase>[.<camelCase>]...`. */
export function isFilterReason(value: unknown): value is FilterReason {
  return typeof value === "string" && value.length <= DIAGNOSTIC_LIMITS.maxReasonLength
    && (WELL_KNOWN_REASON_SET.has(value) || APP_REASON_RE.test(value));
}

function acceptedReason(value: unknown): FacadeReason | FilterReason | undefined {
  if (isFilterReason(value)) {
    return value;
  }
  return typeof value === "string" && FACADE_REASON_SET.has(value) ? <FacadeReason>value : undefined;
}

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
  /** Safe machine-readable reason: a facade reason or an approved callback reason. */
  readonly reason?: FacadeReason | FilterReason | undefined;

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
      this.reason = acceptedReason(details.reason);
      if (details.path !== undefined) {
        const boundedPath = truncateUtf16(details.path, DIAGNOSTIC_LIMITS.maxPathLength);
        this.path = boundedPath.text;
        this.pathTruncated = details.pathTruncated === true || boundedPath.truncated;
      }
    }
  }
}

/** Errors produced by {@link filterRejection}; only these keep their caller-supplied message through normalization. */
const REJECTIONS = new WeakSet<FilterFacadeError>();

/**
 * Build a failed callback Result carrying a safe machine-readable reason, for use inside trusted filter callbacks.
 * The optional message is bounded and kept as the normalized error message; do not put secrets or values in it.
 * Reasons that are not well-known or `app.*` identifiers are dropped.
 */
export function filterRejection(reason: FilterReason, message?: string): Result<never, FacadeFailure> {
  const error = new FilterFacadeError("VALIDATION",
    typeof message === "string" && message.length > 0 ? message : "Filter rejected the value.",
    isFilterReason(reason) ? {reason} : undefined);
  REJECTIONS.add(error);
  return resultError<FacadeFailure>(error);
}

function rejectionInfo(error: unknown): {message?: string; reason?: FilterReason} {
  if (!(error instanceof FilterFacadeError)) {
    return {};
  }
  const reason = isFilterReason(error.reason) ? error.reason : undefined,
    message = REJECTIONS.has(error) ? error.message : undefined;
  return {...(message !== undefined ? {message} : {}), ...(reason !== undefined ? {reason} : {})};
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

function isThenable(value: unknown): value is PromiseLike<unknown> {
  if (value instanceof Promise) {
    return true;
  }
  if (value !== null && (typeof value === "object" || typeof value === "function")) {
    return typeof (<{then?: unknown}>value).then === "function";
  }
  return false;
}

/** Per-call settings for {@link runFilterCallback}. */
export interface CallbackRunSettings {
  /** Keep original callback errors and exceptions as `cause`. */
  readonly retainCauses: boolean;
  /** Effective operation signal; when it aborts, the pending callback outcome is discarded. */
  readonly signal: AbortSignal;
}

/** Marker returned by {@link runFilterCallback} when the operation signal aborted before the callback settled. */
export const CALLBACK_ABORTED: unique symbol = Symbol("filter-facade.callbackAborted");

type Settled = {readonly kind: "value"; readonly value: unknown}
  | {readonly kind: "rejected"; readonly cause: unknown}
  | {readonly kind: "aborted"};

/** Await a thenable, resolving early (without waiting for it) if the signal aborts. Never rejects. */
function settleWithSignal(thenable: PromiseLike<unknown>, signal: AbortSignal): Promise<Settled> {
  return new Promise<Settled>((resolve) => {
    let done = false;
    const onAbort = (): void => {
      if (!done) {
        done = true;
        resolve({kind: "aborted"});
      }
    };
    if (signal.aborted) {
      onAbort();
    } else {
      signal.addEventListener("abort", onAbort, {once: true});
    }
    // Promise.resolve never throws; a throwing `then` accessor becomes a rejection.
    Promise.resolve(thenable).then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        if (!done) {
          done = true;
          resolve({kind: "value", value});
        }
      },
      (cause: unknown) => {
        signal.removeEventListener("abort", onAbort);
        if (!done) {
          done = true;
          resolve({kind: "rejected", cause});
        }
      }
    );
  });
}

function keptCause(settings: CallbackRunSettings, cause: unknown): unknown {
  return settings.retainCauses ? cause : undefined;
}

function inspectCallbackResult(raw: unknown, context: FilterContext, settings: CallbackRunSettings): FacadeResult<unknown> {
  const dir = directionLabel(context.direction);
  try {
    if (raw === null || typeof raw !== "object" || isThenable(raw)) {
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
    const rejected = candidate["error"],
      rejection = rejectionInfo(rejected);
    return facadeError("VALIDATION", rejection.message ?? validationSummary(context.direction), {
      ...contextErrorDetails(context, keptCause(settings, rejected)),
      ...(rejection.reason !== undefined ? {reason: rejection.reason} : {})
    });
  } catch (cause) {
    return facadeError("CALLBACK", `${dir} filter callback Result inspection threw an exception.`,
      contextErrorDetails(context, keptCause(settings, cause)));
  }
}

/** Outcome of one filter callback: an inspected Result, or {@link CALLBACK_ABORTED}. */
export type CallbackOutcome = FacadeResult<unknown> | typeof CALLBACK_ABORTED;

/** Invoke a callback; settle immediately unless it returned a thenable, which is handed back unsettled. */
function startFilterCallback(
  callback: (value: unknown, context: FilterContext) => unknown,
  argument: unknown,
  context: FilterContext,
  settings: CallbackRunSettings
): {readonly settled: CallbackOutcome} | {readonly pending: PromiseLike<unknown>} {
  const dir = directionLabel(context.direction);
  let raw: unknown;
  try {
    raw = callback(argument, context);
  } catch (cause) {
    return {settled: facadeError("CALLBACK", `${dir} filter callback threw an exception.`,
      contextErrorDetails(context, keptCause(settings, cause)))};
  }
  let thenable: boolean;
  try {
    thenable = isThenable(raw);
  } catch (cause) {
    return {settled: facadeError("CALLBACK", `${dir} filter callback Result inspection threw an exception.`,
      contextErrorDetails(context, keptCause(settings, cause)))};
  }
  if (thenable) {
    return {pending: <PromiseLike<unknown>>raw};
  }
  return {settled: settings.signal.aborted ? CALLBACK_ABORTED : inspectCallbackResult(raw, context, settings)};
}

/**
 * Invoke a synchronous or asynchronous filter callback and strictly inspect its Result without calling
 * callback-supplied `unwrap`. Throws, rejections, malformed Results and `undefined` input outputs become failed
 * Results. Resolves to {@link CALLBACK_ABORTED} when `settings.signal` aborts first; the late outcome is discarded.
 * Never rejects.
 */
export async function runFilterCallback(
  callback: (value: unknown, context: FilterContext) => unknown,
  argument: unknown,
  context: FilterContext,
  settings: CallbackRunSettings
): Promise<CallbackOutcome> {
  const started = startFilterCallback(callback, argument, context, settings);
  if ("settled" in started) {
    return started.settled;
  }
  const settled = await settleWithSignal(started.pending, settings.signal);
  if (settled.kind === "aborted") {
    return CALLBACK_ABORTED;
  }
  if (settled.kind === "rejected") {
    return facadeError("CALLBACK", `${directionLabel(context.direction)} filter callback rejected.`,
      contextErrorDetails(context, keptCause(settings, settled.cause)));
  }
  return settings.signal.aborted ? CALLBACK_ABORTED : inspectCallbackResult(settled.value, context, settings);
}

/** Marker returned by {@link runFilterCallbackSync} when the callback returned a thenable. */
export const CALLBACK_ASYNC: unique symbol = Symbol("filter-facade.callbackAsync");

/**
 * Synchronous counterpart of {@link runFilterCallback}. A callback that returns a thenable cannot be settled here:
 * its eventual rejection is absorbed and {@link CALLBACK_ASYNC} is returned so the operation can stop.
 */
export function runFilterCallbackSync(
  callback: (value: unknown, context: FilterContext) => unknown,
  argument: unknown,
  context: FilterContext,
  settings: CallbackRunSettings
): CallbackOutcome | typeof CALLBACK_ASYNC {
  const started = startFilterCallback(callback, argument, context, settings);
  if ("settled" in started) {
    return started.settled;
  }
  // Promise.resolve never throws; a throwing `then` accessor becomes an absorbed rejection.
  Promise.resolve(started.pending).then(undefined, () => undefined);
  return CALLBACK_ASYNC;
}

/** Failure for a synchronous operation that reached a callback returning a Promise. */
export function asyncCallbackError(context: FilterContext): FacadeResult<never> {
  return facadeError("UNSUPPORTED",
    `${directionLabel(context.direction)} filter callback returned a Promise; use the awaited operation instead.`,
    {...contextErrorDetails(context), reason: "asyncCallback"});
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
    summary: boundedSummary,
    ...(error.reason !== undefined ? {reason: error.reason} : {})
  });
}
