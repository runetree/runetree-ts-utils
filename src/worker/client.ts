// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {DEFAULT_WORKER_LIMITS, exact, failure, integer, measure, positive, record, text} from "./protocol.js";
import {WORKER_PROTOCOL, WORKER_PROTOCOL_VERSION, type RuneTreeWorkerClient, type WorkerCallOptions,
  type WorkerClientOptions, type WorkerResult, type WorkerStamp, type WorkerTransport} from "./types.js";

interface Pending {
  operation: string;
  dispatched: boolean;
  finish(result: WorkerResult<unknown>): void;
}

function validResult(result: unknown, operation: string, session: string): result is WorkerResult<unknown> {
  if (!record(result) || typeof result.ok !== "boolean") {
    return false;
  }
  if (!result.ok) {
    if (!exact(result, ["ok", "error"]) || !record(result.error)) {
      return false;
    }
    const error = result.error;
    return exact(error, ["source", "code", "message"], ["session", "revision", "requestId", "rule", "path"]) &&
      (error.source === "adapter" || error.source === "core") && text(error.code) && text(error.message) &&
      (error.session === undefined || error.session === session) && (error.revision === undefined || integer(error.revision)) &&
      (error.requestId === undefined || integer(error.requestId)) && (error.rule === undefined || text(error.rule)) &&
      (error.path === undefined || (Array.isArray(error.path) &&
      error.path.length <= 64 &&
      error.path.every((part) => text(part) || integer(part))));
  }
  if (!exact(result, ["ok", "value"]) || !record(result.value)) {
    return false;
  }
  const value = result.value;
  if (value.session !== session || !integer(value.revision)) {
    return false;
  }
  switch (operation) {
    case "hello": case "open": case "edit": return exact(value, ["session", "revision"]);
    case "snapshot": return exact(value, ["session", "revision", "document"]) && record(value.document) &&
      typeof value.document.$id === "string" && record(value.document.runeSet) && record(value.document.rtInfo);
    case "getNode": return exact(value, ["session", "revision", "node"]) && record(value.node) &&
      text(value.node.stave) && integer(value.node.rune);
    case "getChildren": return exact(value, ["session", "revision", "staves"]) && Array.isArray(value.staves) && value.staves.every(text);
    case "getField": return typeof value.present === "boolean" &&
      exact(value, value.present ? ["session", "revision", "present", "value"] : ["session", "revision", "present"]);
    default: return false;
  }
}

export function connectRuneTreeWorker(transport: WorkerTransport, options: WorkerClientOptions = {}): RuneTreeWorkerClient {
  const maxPending = positive(options.maxPendingRequests, DEFAULT_WORKER_LIMITS.maxPendingRequests),
    timeoutMs = positive(options.timeoutMs, DEFAULT_WORKER_LIMITS.timeoutMs), pending = new Map<number, Pending>(),
    listeners = new Set<(stamp: WorkerStamp) => void>();
  let nextId = 0, session: string | null = null, closed = false, queued = 0, notification: WorkerStamp | undefined,
    detach: () => void = () => undefined;
  const local = (code: string, message: string, id?: number) => failure(code, message, {
    ...(session === null ? {} : {session}), ...(id === undefined ? {} : {requestId: id})});
  function uncertain(entry: Pending, code: string, id: number): WorkerResult<never> {
    return entry.operation === "edit" && entry.dispatched ? local("outcome_unknown",
      "Dispatched edit outcome is unknown; reconcile before retrying.", id) :
      local(code, "Worker request did not complete.", id);
  }
  function close(code: string): void {
    if (closed) {
      return;
    }
    closed = true;
    detach();
    listeners.clear();
    for (const [id, entry] of pending) {
      entry.finish(uncertain(entry, code, id));
    }
  }
  function dispatch(operation: string, payload: unknown, callOptions?: WorkerCallOptions): Promise<WorkerResult<unknown>> {
    if (closed) {
      return Promise.resolve(local("closed", "Connection is closed."));
    }
    if (callOptions?.signal?.aborted) {
      return Promise.resolve(local("aborted", "Request aborted before dispatch."));
    }
    if (nextId === Number.MAX_SAFE_INTEGER) {
      close("closed"); return Promise.resolve(local("closed", "Request IDs exhausted."));
    }
    nextId += 1;
    const id = nextId;
    return new Promise((resolve) => {
      const signal = callOptions?.signal;
      let settled = false, timer: ReturnType<typeof setTimeout> | undefined, abort: () => void = () => undefined;
      const finish = (result: WorkerResult<unknown>) => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timer);
          signal?.removeEventListener("abort", abort);
          pending.delete(id);
          resolve(result);
        },
        entry: Pending = {operation, dispatched: false, finish};
      abort = () => finish(uncertain(entry, "aborted", id));
      timer = setTimeout(() => finish(uncertain(entry, "timeout", id)), timeoutMs);
      signal?.addEventListener("abort", abort, {once: true});
      pending.set(id, entry);
      // A transport can throw after accepting a post, so even a throwing post makes edit outcome uncertain.
      entry.dispatched = true;
      try {
        transport.postMessage({protocol: WORKER_PROTOCOL,
          version: WORKER_PROTOCOL_VERSION,
          kind: "request",
          id,
          session,
          operation,
          payload});
      } catch {
        close("transport");
      }
    });
  }
  detach = transport.subscribe((message) => {
    if (closed || !record(message) || message.protocol !== WORKER_PROTOCOL) {
      return;
    }
    if (session !== null && message.session !== session) {
      return;
    }
    if (message.version !== WORKER_PROTOCOL_VERSION || !text(message.session)) {
      close("protocol"); return;
    }
    if (message.kind === "event") {
      if (!exact(message, ["protocol", "version", "kind", "session", "revision", "requestId"]) ||
        !integer(message.revision) || !integer(message.requestId) || session === null) {
        close("protocol"); return;
      }
      const stamp = {session, revision: message.revision};
      if (notification) {
        if (stamp.revision > notification.revision) {
          notification = stamp;
        }
        return;
      }
      notification = stamp;
      queueMicrotask(() => {
        const latest = notification;
        notification = undefined;
        if (closed || !latest) {
          return;
        }
        for (const listener of [...listeners]) {
          try {
            listener(latest);
          } catch (cause) {
            try {
              options.onListenerError?.(cause);
            } catch { /* Isolated. */ }
          }
        }
      });
      return;
    }
    if (message.kind !== "response" || !exact(message, ["protocol", "version", "kind", "session", "id", "result"]) ||
      !integer(message.id)) {
      close("protocol"); return;
    }
    const entry = pending.get(message.id);
    if (!entry) {
      return;
    }
    try {
      measure(message.result, DEFAULT_WORKER_LIMITS.maxDocumentBytes * 8);
    } catch {
      close("protocol"); return;
    }
    if (!validResult(message.result, entry.operation, message.session)) {
      close("protocol"); return;
    }
    if (entry.operation === "hello" && message.result.ok) {
      session = message.session;
    }
    entry.finish(message.result);
  }, () => close("transport"));
  const ready = dispatch("hello", {});
  async function call<T>(operation: string, input: unknown, callOptions?: WorkerCallOptions): Promise<WorkerResult<T>> {
    if (closed) {
      return local("closed", "Connection is closed.");
    }
    if (callOptions?.signal?.aborted) {
      return local("aborted", "Request aborted before dispatch.");
    }
    if (queued >= maxPending) {
      return local("limit", "Too many pending requests.");
    }
    let copy: unknown;
    try {
      copy = operation === "open" && record(input) && input.input instanceof Uint8Array ?
        {...input, input: new Uint8Array(input.input)} : structuredClone(input);
    } catch {
      return local("invalid_request", "Request input cannot be cloned.");
    }
    queued += 1;
    try {
      const signal = callOptions?.signal,
        negotiated = signal ? await new Promise<WorkerResult<unknown>>((resolve) => {
          const abort = () => {
            signal.removeEventListener("abort", abort);
            resolve(local("aborted", "Request aborted before dispatch."));
          };
          signal.addEventListener("abort", abort, {once: true});
          void ready.then((result) => {
            signal.removeEventListener("abort", abort); resolve(result); 
          });
          if (signal.aborted) {
            abort(); 
          }
        }) : await ready;
      if (!negotiated.ok) {
        return negotiated;
      }
      return <WorkerResult<T>>await dispatch(operation, copy, callOptions);
    } finally {
      queued -= 1;
    }
  }
  return {
    open: (input, opts) => call("open", input, opts),
    getNode: (input, opts) => call("getNode", input, opts),
    getField: (input, opts) => call("getField", input, opts),
    getChildren: (input, opts) => call("getChildren", input, opts),
    snapshot: (opts) => call("snapshot", {}, opts),
    edit: (input, opts) => call("edit", input, opts),
    subscribe: (listener) => {
      if (closed) {
        return () => undefined;
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose: () => close("closed")
  };
}
