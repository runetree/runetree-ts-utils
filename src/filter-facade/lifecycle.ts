// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {RuneTreeError, resultError, resultOk, type IRuneTree} from "runetree";
import {isPlainRecord, type CompiledSelectorTable} from "./compiler.js";
import {
  CALLBACK_ASYNC,
  asyncCallbackError,
  facadeError,
  runFilterCallback,
  runFilterCallbackSync,
  type CallbackOutcome
} from "./errors.js";
import type {FacadeFailure, FacadeResult, FilterContext, FilterFacadeErrorDetails, FilterFacadeOptions} from "./types.js";

/** Generation and disposal state shared by one facade and all of its node wrappers. */
export class FacadeLifecycle {
  #generation = 0;
  #disposed = false;
  #controller = new AbortController();

  get generation(): number {
    return this.#generation;
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  /** Signal aborted when the current generation ends (invalidation or disposal). */
  get generationSignal(): AbortSignal {
    return this.#controller.signal;
  }

  invalidate(): void {
    if (this.#disposed) {
      return;
    }
    const previous = this.#controller;
    this.#generation += 1;
    this.#controller = new AbortController();
    previous.abort();
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#controller.abort();
  }
}

/** Everything an operation needs from its owning facade. */
export interface FacadeRuntime {
  readonly tree: IRuneTree;
  readonly table: CompiledSelectorTable;
  readonly readOnly: boolean;
  readonly retainCauses: boolean;
  readonly lifecycle: FacadeLifecycle;
}

/** Captured state of one in-flight operation. */
export interface OperationToken {
  readonly generation: number;
  readonly callerSignal?: AbortSignal | undefined;
  /** Effective signal exposed to callbacks. */
  readonly signal: AbortSignal;
}

type Location = Pick<FilterFacadeErrorDetails, "runeId" | "runeName" | "path">;

/** Fail with `DISPOSED` when the facade has been disposed. */
export function checkNotDisposed(lifecycle: FacadeLifecycle, location?: Location): FacadeResult<void> {
  return lifecycle.disposed
    ? facadeError("DISPOSED", "Filter facade has been disposed.", location)
    : resultOk(undefined);
}

/** Start an operation: reject when disposed or already cancelled, and capture generation and effective signal. */
export function beginOperation(lifecycle: FacadeLifecycle, callerSignal: AbortSignal | undefined,
  location?: Location): FacadeResult<OperationToken> {
  const live = checkNotDisposed(lifecycle, location);
  if (!live.ok) {
    return live;
  }
  if (callerSignal?.aborted) {
    return facadeError("CANCELLED", "Operation was cancelled.", location);
  }
  const generationSignal = lifecycle.generationSignal;
  return resultOk(Object.freeze({
    generation: lifecycle.generation,
    callerSignal,
    signal: callerSignal ? AbortSignal.any([callerSignal, generationSignal]) : generationSignal
  }));
}

/** Checkpoint: the operation may continue only while the facade is live, its generation current and not cancelled. */
export function checkOperation(lifecycle: FacadeLifecycle, token: OperationToken, location?: Location): FacadeResult<void> {
  if (lifecycle.disposed) {
    return facadeError("DISPOSED", "Filter facade was disposed during the operation.", location);
  }
  if (lifecycle.generation !== token.generation) {
    return facadeError("INVALIDATED", "Filter facade was invalidated during the operation.", location);
  }
  if (token.callerSignal?.aborted) {
    return facadeError("CANCELLED", "Operation was cancelled.", location);
  }
  return resultOk(undefined);
}

/**
 * Read an optional options object as own enumerable data properties restricted to `allowed` keys.
 * `signal`, when present and defined, must be an `AbortSignal`.
 */
export function readOptionsRecord(options: unknown, allowed: ReadonlySet<string>, label: string,
  code: "CONFIGURATION" | "UNSUPPORTED" = "CONFIGURATION"): FacadeResult<Readonly<Record<string, unknown>>> {
  const record: Record<string, unknown> = {};
  if (options === undefined) {
    return resultOk(record);
  }
  if (!isPlainRecord(options)) {
    return facadeError(code, `${label} options must be a plain object.`);
  }
  for (const key of Reflect.ownKeys(options)) {
    if (typeof key !== "string" || !allowed.has(key)) {
      return facadeError(code, `${label} options contains an unsupported property.`);
    }
    const descriptor = Object.getOwnPropertyDescriptor(options, key);
    if (!descriptor?.enumerable || !("value" in descriptor)) {
      return facadeError(code, `${label} options must contain only enumerable data properties.`);
    }
    record[key] = descriptor.value;
  }
  const signal = record["signal"];
  if (signal !== undefined && !(signal instanceof AbortSignal)) {
    return facadeError(code, `${label} option signal must be an AbortSignal.`);
  }
  return resultOk(record);
}

const FACADE_OPTION_KEYS = new Set(["readOnly", "retainCauses"]);

/** Validate `createFilterFacade` options. */
export function parseFacadeOptions(options: unknown): FacadeResult<{readOnly: boolean; retainCauses: boolean}> {
  const read = readOptionsRecord(options, FACADE_OPTION_KEYS, "createFilterFacade");
  if (!read.ok) {
    return read;
  }
  const {readOnly, retainCauses} = <FilterFacadeOptions>read.value;
  if ((readOnly !== undefined && typeof readOnly !== "boolean")
    || (retainCauses !== undefined && typeof retainCauses !== "boolean")) {
    return facadeError("CONFIGURATION", "createFilterFacade options readOnly and retainCauses must be booleans.");
  }
  return resultOk({readOnly: readOnly === true, retainCauses: retainCauses === true});
}

/** One filter callback invocation requested by an operation body. */
export interface CallbackRequest {
  readonly callback: (value: unknown, context: FilterContext) => unknown;
  readonly value: unknown;
  /** Callback context; its `signal` is the operation's effective signal. */
  readonly context: FilterContext;
}

/**
 * An operation written once for both drivers: it yields each callback request and receives the outcome.
 * {@link driveAsync} awaits callbacks; {@link driveSync} runs them inline.
 */
export type OperationBody<T> = Generator<CallbackRequest, FacadeResult<T>, CallbackOutcome>;

function unexpectedFailure<T>(cause: unknown, message: string, retainCauses: boolean): FacadeResult<T> {
  if (cause instanceof RuneTreeError) {
    return resultError<FacadeFailure>(cause);
  }
  return facadeError("CALLBACK", message, retainCauses ? {cause} : undefined);
}

/** Run an operation body, awaiting each callback. Unexpected exceptions become a failed Result; never rejects. */
export async function driveAsync<T>(body: () => OperationBody<T>, retainCauses: boolean,
  unexpectedMessage: string): Promise<FacadeResult<T>> {
  try {
    const operation = body();
    let step = operation.next();
    while (!step.done) {
      const {callback, value, context} = step.value;
      step = operation.next(await runFilterCallback(callback, value, context, {retainCauses, signal: context.signal}));
    }
    return step.value;
  } catch (cause) {
    return unexpectedFailure(cause, unexpectedMessage, retainCauses);
  }
}

/**
 * Run an operation body synchronously. The first callback that returns a Promise stops the operation before
 * anything is committed, with `UNSUPPORTED` and reason `asyncCallback`. Unexpected exceptions become a failed Result.
 */
export function driveSync<T>(body: () => OperationBody<T>, retainCauses: boolean,
  unexpectedMessage: string): FacadeResult<T> {
  try {
    const operation = body();
    let step = operation.next();
    while (!step.done) {
      const {callback, value, context} = step.value,
        outcome = runFilterCallbackSync(callback, value, context, {retainCauses, signal: context.signal});
      if (outcome === CALLBACK_ASYNC) {
        return asyncCallbackError(context);
      }
      step = operation.next(outcome);
    }
    return step.value;
  } catch (cause) {
    return unexpectedFailure(cause, unexpectedMessage, retainCauses);
  }
}
