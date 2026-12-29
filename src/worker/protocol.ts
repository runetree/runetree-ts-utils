// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {WORKER_PROTOCOL, WORKER_PROTOCOL_VERSION, type WorkerFailure, type WorkerResult} from "./types.js";

export const DEFAULT_WORKER_LIMITS = Object.freeze({maxCommands: 256,
  maxEditBytes: 1024 * 1024,
  maxDocumentBytes: 16 * 1024 * 1024,
  maxQueuedRequests: 64,
  maxPendingRequests: 64,
  timeoutMs: 30_000});

export function positive(value: number | undefined, fallback: number): number {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < 1 || result > 0x7fffffff) {
    throw new TypeError("Worker limits must be positive safe integers at most 2147483647.");
  }
  return result;
}
export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
export function exact(value: Record<string, unknown>, required: string[], optional: string[] = []): boolean {
  return required.every((key) => Object.hasOwn(value, key)) &&
      Object.keys(value).every((key) => required.includes(key) || optional.includes(key));
}
export const integer = (value: unknown): value is number => Number.isSafeInteger(value) && <number>value >= 0;
export const path = (value: unknown): value is string => typeof value === "string" && value.startsWith("/") && value.length <= 4096;
export const text = (value: unknown): value is string => typeof value === "string" && value.length <= 4096;

/** Bound a JSON-shaped value without first producing a second full JSON string. */
export function measure(value: unknown, maxBytes: number): void {
  const stack: Array<{value: unknown; depth: number; exit?: boolean}> = [{value, depth: 0}],
    seen = new Set<WeakKey>();
  let bytes = 0, nodes = 0;
  while (stack.length) {
    const entry = stack.pop();
    if (!entry) {
      break; 
    }
    if (entry.exit) {
      seen.delete(<WeakKey>entry.value);
      continue;
    }
    nodes += 1;
    if (nodes > 200_000 || entry.depth > 128) {
      throw new Error("Payload complexity limit exceeded.");
    }
    const item = entry.value;
    if (typeof item === "string") {
      // Six bytes per UTF-16 code unit bounds JSON escapes and UTF-8, without allocating an encoded copy.
      bytes += 2 + item.length * 6;
    } else if (item === null || typeof item === "boolean" || (typeof item === "number" && Number.isFinite(item))) {
      bytes += 32;
    } else if (Array.isArray(item) || record(item)) {
      if (seen.has(item)) {
        throw new Error("Payload must be an acyclic JSON value.");
      }
      seen.add(item);
      stack.push({value: item, depth: entry.depth, exit: true});
      bytes += 2;
      const keys = Object.keys(item);
      if (keys.length > 100_000 || (Array.isArray(item) && keys.length !== item.length)) {
        throw new Error("Invalid collection.");
      }
      for (const key of keys) {
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (!descriptor || !("value" in descriptor)) {
          throw new Error("Payload accessors are unsupported.");
        }
        bytes += key.length * 6 + 4;
        if (bytes > maxBytes) {
          throw new Error("Payload byte budget exceeded."); 
        }
        stack.push({value: descriptor.value, depth: entry.depth + 1});
      }
    } else {
      throw new Error("Payload must contain only JSON data.");
    }
    if (bytes > maxBytes) {
      throw new Error("Payload byte budget exceeded.");
    }
  }
}

export interface Request {
  protocol: typeof WORKER_PROTOCOL;
  version: number;
  kind: "request";
  id: number;
  session: string | null;
  operation: string;
  payload: unknown;
}
export function request(value: unknown): value is Request {
  return record(value) && exact(value, ["protocol", "version", "kind", "id", "session", "operation", "payload"]) &&
    value.protocol === WORKER_PROTOCOL && value.kind === "request" && integer(value.id) && value.id > 0 &&
    integer(value.version) && (value.session === null || text(value.session)) && text(value.operation);
}
export function envelope(kind: "response" | "event", session: string, fields: Record<string, unknown>): Record<string, unknown> {
  return {protocol: WORKER_PROTOCOL, version: WORKER_PROTOCOL_VERSION, kind, session, ...fields};
}
export function failure(code: string, message: string, extra: Partial<WorkerFailure> = {}): WorkerResult<never> {
  return {ok: false, error: {source: "adapter", code, message, ...extra}};
}

export function validCommand(value: unknown): boolean {
  if (!record(value) || !text(value.op)) {
    return false;
  }
  if (value.op === "setNameLang") {
    return exact(value, ["op", "name"], ["lang"]) && text(value.name) &&
    (value.lang === undefined || text(value.lang));
  }
  if (!path(value.path)) {
    return false;
  }
  switch (value.op) {
    case "set": return exact(value, ["op", "path", "key", "value"]) && text(value.key);
    case "deleteKey": return exact(value, ["op", "path", "key"]) && text(value.key);
    case "update": return exact(value, ["op", "path", "patch"], ["overwrite"]) && record(value.patch) &&
      (value.overwrite === undefined || typeof value.overwrite === "boolean");
    case "addBranch": return exact(value, ["op", "path", "data"]) && record(value.data);
    case "deleteBranch": return exact(value, ["op", "path"]);
    case "move": return exact(value, ["op", "path", "parentPath"], ["index"]) && path(value.parentPath) &&
      (value.index === undefined || integer(value.index));
    case "rename": return exact(value, ["op", "path", "key"]) && text(value.key);
    case "reorder": return exact(value, ["op", "path", "index"]) && integer(value.index);
    default: return false;
  }
}
