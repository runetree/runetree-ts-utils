// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {RuneTreeError, tryParsePortableRuneTree, type IRuneTree, type IRuneData} from "runetree";
import {DEFAULT_WORKER_LIMITS, envelope, exact, failure, integer, measure, path, positive, record, request, text, validCommand,
  type Request} from "./protocol.js";
import {WORKER_PROTOCOL, WORKER_PROTOCOL_VERSION, type WorkerCommand, 
  type WorkerHostOptions, type WorkerResult, type WorkerTransport} from "./types.js";

/** Own one document for the lifetime of a dedicated connection. */
export function hostRuneTreeWorker(transport: WorkerTransport, options: WorkerHostOptions = {}): {dispose(): void} {
  const maxCommands = positive(options.maxCommands, DEFAULT_WORKER_LIMITS.maxCommands),
    maxEditBytes = positive(options.maxEditBytes, DEFAULT_WORKER_LIMITS.maxEditBytes),
    maxDocumentBytes = positive(options.maxDocumentBytes, DEFAULT_WORKER_LIMITS.maxDocumentBytes),
    maxQueue = positive(options.maxQueuedRequests, DEFAULT_WORKER_LIMITS.maxQueuedRequests),
    session = crypto.randomUUID(), queue: Request[] = [];
  let tree: IRuneTree | undefined, revision = 0, highWater = 0, negotiated = false, disposed = false, scheduled = false, activeRequest = 0,
    detach: () => void = () => undefined, unsubscribe: () => void = () => undefined;
  const report = (cause: unknown) => {
      try {
        options.onError?.(cause);
      } catch { /* Error callbacks are isolated. */ }
    },
    dispose = () => {
      if (disposed) {
        return;
      }
      disposed = true;
      queue.length = 0;
      unsubscribe();
      detach();
      tree = undefined;
    },
    post = (message: unknown) => {
      try {
        transport.postMessage(message);
      } catch (cause) {
        report(cause); dispose();
      }
    },
    stamp = () => {
      return {session, revision};
    },
    fail = (code: string, message: string) => failure(code, message, stamp()),
    success = (payload: Record<string, unknown> = {}): WorkerResult<unknown> => {
      return {ok: true, value: {...stamp(), ...payload}};
    };
  function oneNode(pathValue: string): IRuneData {
    if (!tree) {
      throw new Error("Document unavailable."); 
    }
    const result = tree.getBranch(pathValue).unwrap();
    if (Array.isArray(result)) {
      throw new TypeError("This operation requires a node path, not the root collection.");
    }
    return result;
  }
  function execute(input: Request): WorkerResult<unknown> {
    const payload = input.payload;
    if (input.version !== WORKER_PROTOCOL_VERSION) {
      return fail("protocol", "Unsupported worker protocol version.");
    }
    if (input.operation === "hello") {
      if (input.session !== null || !record(payload) || !exact(payload, [])) {
        return fail("protocol", "Malformed negotiation.");
      }
      if (negotiated) {
        return fail("protocol", "This host already has a client.");
      }
      negotiated = true;
      return success();
    }
    if (!negotiated || input.session !== session) {
      return fail("protocol", "Session negotiation is required.");
    }
    if (!record(payload)) {
      return fail("invalid_request", "Payload must be a record.");
    }
    if (input.operation === "open") {
      if (tree) {
        return fail("invalid_request", "A document is already open.");
      }
      if (!exact(payload, ["input"]) || !(typeof payload.input === "string" || payload.input instanceof Uint8Array)) {
        return fail("invalid_request", "Open requires original RTJ text or Uint8Array bytes.");
      }
      const parsed = tryParsePortableRuneTree(payload.input, {
        ...(options.expect === undefined ? {} : {expect: options.expect}),
        ...(options.expectMode === undefined ? {} : {expectMode: options.expectMode}),
        ...(options.versionPolicy === undefined ? {} : {versionPolicy: options.versionPolicy}),
        ...(options.limits === undefined ? {} : {limits: options.limits}),
        maxBytes: Math.min(options.maxBytes ?? maxDocumentBytes, maxDocumentBytes)
      });
      if (!parsed.ok) {
        throw parsed.error;
      }
      tree = parsed.value;
      unsubscribe = tree.subscribe(() => {
        if (revision === Number.MAX_SAFE_INTEGER) {
          dispose(); return;
        }
        revision += 1;
        post(envelope("event", session, {revision, requestId: activeRequest}));
      });
      return success();
    }
    if (!tree) {
      return fail("not_ready", "Open a document first.");
    }
    switch (input.operation) {
      case "getNode": {
        if (!exact(payload, ["path"]) || !path(payload.path) || payload.path === "/") {
          break;
        }
        const result = oneNode(payload.path).toRTJ(true);
        try {
          measure(result, maxDocumentBytes);
        } catch {
          return fail("limit", "Node output exceeds the budget.");
        }
        return success({node: result});
      }
      case "getField": {
        if (!exact(payload, ["path", "key"]) || !path(payload.path) || payload.path === "/" || !text(payload.key)) {
          break;
        }
        const value = oneNode(payload.path).getKey(payload.key).unwrap();
        if (value === undefined) {
          return success({present: false});
        }
        try {
          measure(value, maxDocumentBytes);
        } catch {
          return fail("limit", "Field output exceeds the budget.");
        }
        return success({present: true, value: structuredClone(value)});
      }
      case "getChildren": {
        if (!exact(payload, ["path"]) || !path(payload.path)) {
          break;
        }
        const staves = payload.path === "/" ? tree.getRootStaves() : oneNode(payload.path).getBranchStaves();
        try {
          measure(staves, maxDocumentBytes);
        } catch {
          return fail("limit", "Children output exceeds the budget.");
        }
        return success({staves});
      }
      case "snapshot": {
        if (!exact(payload, [])) {
          break;
        }
        const document = tree.toRTJ();
        try {
          measure(document, maxDocumentBytes);
        } catch {
          return fail("limit", "Snapshot output exceeds the budget.");
        }
        return success({document});
      }
      case "edit": {
        if (!exact(payload, ["commands"], ["expectedRevision", "unconditional"]) || !Array.isArray(payload.commands) ||
          !((integer(payload.expectedRevision) && !Object.hasOwn(payload, "unconditional")) ||
            (payload.unconditional === true && !Object.hasOwn(payload, "expectedRevision")))) {
          break;
        }
        if (payload.commands.length > maxCommands) {
          return fail("limit", "Too many edit commands.");
        }
        try {
          measure(payload, maxEditBytes);
        } catch {
          return fail("limit", "Edit payload exceeds its budget or JSON complexity limits.");
        }
        if (!payload.commands.every(validCommand)) {
          break;
        }
        if (payload.unconditional !== true && payload.expectedRevision !== revision) {
          return fail("conflict", "Expected revision does not match.");
        }
        if (revision === Number.MAX_SAFE_INTEGER) {
          dispose(); return fail("closed", "Session revision exhausted.");
        }
        const commands = <WorkerCommand[]>payload.commands,
          edited = tree.manage((draft) => {
            for (const command of commands) {
              switch (command.op) {
                case "set": draft.set(command.path, command.key, command.value); break;
                case "deleteKey": draft.set(command.path, command.key, undefined); break;
                case "update": draft.update(command.path, command.patch, command.overwrite); break;
                case "addBranch": draft.addBranch(command.path, command.data); break;
                case "deleteBranch": draft.deleteBranch(command.path); break;
                case "move": draft.move(command.path, command.parentPath, command.index); break;
                case "rename": draft.rename(command.path, command.key); break;
                case "reorder": draft.reorder(command.path, command.index); break;
                case "setNameLang": draft.tree.setNameLang(command.name, command.lang).unwrap(); break;
                default: throw new Error("Unsupported command.");
              }
            }
          });
        if (!edited.ok) {
          throw edited.error;
        }
        return success();
      }
      default: break;
    }
    return fail("invalid_request", "Unsupported operation or malformed payload.");
  }
  function drain(): void {
    scheduled = false;
    while (queue.length) {
      if (disposed) {
        break; 
      }
      const input = queue.shift();
      if (!input) {
        break; 
      }
      activeRequest = input.id;
      let result: WorkerResult<unknown>;
      try {
        result = execute(input);
      } catch (cause) {
        if (cause instanceof RuneTreeError) {
          const rule = typeof cause.context.rule === "string" ? cause.context.rule.slice(0, 256) : undefined,
            location = cause.context.path;
          result = {ok: false,
            error: {source: "core",
              code: cause.code,
              message: "Core operation failed.",
              ...stamp(),
              ...(rule === undefined ? {} : {rule}),
              ...(Array.isArray(location) ? {path: location.slice(0, 64).map((part) =>
                (typeof part === "number" && Number.isFinite(part) ? part : String(part).slice(0, 256)))} : {})}};
        } else {
          result = fail("invalid_request", "Operation refused.");
        }
      }
      if (!disposed) {
        post(envelope("response", session, {id: input.id, result}));
      }
    }
  }
  detach = transport.subscribe((value) => {
    if (disposed || !record(value) || value.protocol !== WORKER_PROTOCOL) {
      return;
    }
    if (!request(value)) {
      if (integer(value.id) && value.id > 0) {
        post(envelope("response", session, {id: value.id, result: fail("protocol", "Malformed request envelope.")}));
      }
      return;
    }
    if (value.id <= highWater) {
      post(envelope("response", session, {id: value.id, result: fail("invalid_request", "Request ID was already consumed.")}));
      return;
    }
    highWater = value.id;
    if (queue.length >= maxQueue) {
      post(envelope("response", session, {id: value.id, result: fail("limit", "Host queue is full.")}));
      return;
    }
    queue.push(value);
    if (!scheduled) {
      scheduled = true; queueMicrotask(drain);
    }
  }, (cause) => {
    report(cause); dispose();
  });
  return {dispose};
}
