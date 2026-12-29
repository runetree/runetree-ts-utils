// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {afterEach, describe, expect, test} from "vitest";
import {connectRuneTreeWorker, hostRuneTreeWorker, WORKER_PROTOCOL, WORKER_PROTOCOL_VERSION,
  type WorkerHostOptions, type WorkerClientOptions, type WorkerTransport, type WorkerResult} from "../src/worker/index.js";
import {document} from "./worker-fixtures.js";

function pair() {
  let receiveHost: (value: unknown) => void = () => undefined, receiveClient: (value: unknown) => void = () => undefined;
  let failClient: (cause: unknown) => void = () => undefined;
  const requests: any[] = [], replies: any[] = [];
  let drop = false, attached = 0;
  const client: WorkerTransport = {
    postMessage: (value) => {requests.push(structuredClone(value)); receiveHost(structuredClone(value));},
    subscribe: (message, failure) => {
      receiveClient = message; failClient = failure; attached++;
      return () => {receiveClient = () => undefined; attached--;};
    }
  };
  const host: WorkerTransport = {
    postMessage: (value) => {replies.push(structuredClone(value)); if (!drop) receiveClient(structuredClone(value));},
    subscribe: (message) => {receiveHost = message; attached++; return () => {receiveHost = () => undefined; attached--;};}
  };
  return {client, host, requests, replies, send: (value: unknown) => receiveHost(structuredClone(value)),
    sendRaw: (value: unknown) => receiveHost(value),
    reply: (value: unknown) => receiveClient(structuredClone(value)),
    replyRaw: (value: unknown) => receiveClient(value),
    fail: () => failClient(new Error("lost worker")),
    drop: () => {drop = true;}, attached: () => attached};
}
const cleanups: (() => void)[] = [];
afterEach(() => {for (const dispose of cleanups.splice(0)) dispose();});

function setup(hostOptions: WorkerHostOptions = {}, clientOptions: WorkerClientOptions = {}) {
  const wire = pair(), {snapshot} = document();
  const host = hostRuneTreeWorker(wire.host, {expect: snapshot.runeSet, ...hostOptions});
  const client = connectRuneTreeWorker(wire.client, clientOptions);
  cleanups.push(() => client.dispose(), () => host.dispose());
  return {wire, client, host, input: JSON.stringify(snapshot)};
}
function ok<T>(result: WorkerResult<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}
const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve));

describe("worker protocol over a cloned in-memory transport", () => {
  test("negotiates, retries invalid open, refuses replacement, and detaches reads", async () => {
    const {client, input} = setup();
    expect((await client.open({input: "{"})).ok).toBe(false);
    expect(ok(await client.open({input})).revision).toBe(0);
    expect((await client.open({input})).ok).toBe(false);
    const snapshot = ok(await client.snapshot());
    snapshot.document.data![0]!.title = "caller mutation";
    expect(ok(await client.getField({path: "/left", key: "title"}))).toMatchObject({present: true, value: "Left"});
    expect(ok(await client.getField({path: "/left/second", key: "notes"}))).toMatchObject({present: false});
    expect(ok(await client.getChildren({path: "/"})).staves).toEqual(["left", "right"]);
    expect((await client.getNode({path: "/"})).ok).toBe(false);
    expect(ok(await client.getNode({path: "/left"})).node.branches).toHaveLength(2);
  });

  test("rolls back invalid batches, detects conflicts, permits explicit unconditional edits", async () => {
    const {client, input} = setup();
    await client.open({input});
    const before = ok(await client.snapshot());
    const failed = await client.edit({expectedRevision: 0, commands: [
      {op: "set", path: "/left/first", key: "title", value: "Changed"},
      {op: "set", path: "/left/second", key: "title", value: 42}
    ]});
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error).toMatchObject({source: "core", revision: 0});
    expect(ok(await client.snapshot())).toEqual(before);
    expect(ok(await client.edit({expectedRevision: 0, commands: [{op: "rename", path: "/left/first", key: "renamed"}]})).revision).toBe(1);
    const conflict = await client.edit({expectedRevision: 0, commands: []});
    expect(conflict).toMatchObject({ok: false, error: {code: "conflict", revision: 1}});
    expect(ok(await client.edit({unconditional: true, commands: [{op: "move", path: "/left/renamed", parentPath: "/right"}]})).revision).toBe(2);
  });

  test("uses commit batches for revisions, including metadata and same-value writes", async () => {
    const {client, input} = setup(); await client.open({input});
    expect(ok(await client.edit({expectedRevision: 0, commands: []})).revision).toBe(0);
    expect(ok(await client.edit({expectedRevision: 0, commands: [{op: "reorder", path: "/left/first", index: 0}]})).revision).toBe(0);
    expect(ok(await client.edit({expectedRevision: 0, commands: [{op: "set", path: "/left/first", key: "title", value: "First"}]})).revision).toBe(1);
    expect(ok(await client.edit({expectedRevision: 1, commands: [{op: "setNameLang", name: "New name", lang: "en"}]})).revision).toBe(2);
    expect(ok(await client.snapshot()).document.rtInfo.name).toBe("New name");
  });

  test("runs structural batches and field deletion through one draft", async () => {
    const {client, input} = setup(); await client.open({input});
    expect(ok(await client.edit({expectedRevision: 0, commands: [
      {op: "addBranch", path: "/right", data: {rune: "entry", stave: "newEntry", title: "New"}},
      {op: "update", path: "/right/newEntry", patch: {notes: "temporary"}},
      {op: "deleteKey", path: "/right/newEntry", key: "notes"},
      {op: "deleteBranch", path: "/left/second"}
    ]})).revision).toBe(1);
    expect(ok(await client.getChildren({path: "/left"})).staves).toEqual(["first"]);
    expect(ok(await client.getField({path: "/right/newEntry", key: "notes"})).present).toBe(false);
  });

  test("coalesces invalidations, isolates listeners, and publishes before the edit reply", async () => {
    const errors: unknown[] = [], {wire, client, input} = setup({}, {onListenerError: (error) => errors.push(error)});
    await client.open({input});
    const revisions: number[] = [];
    const unsubscribe = client.subscribe((stamp) => revisions.push(stamp.revision));
    client.subscribe(() => {throw new Error("listener failed");});
    const edits = [0, 1].map((expectedRevision) => client.edit({expectedRevision,
      commands: [{op: "set", path: "/left/first", key: "title", value: `Change ${expectedRevision}`}]}));
    const results = await Promise.all(edits);
    expect(results.every((result) => result.ok)).toBe(true);
    expect(revisions.at(-1)).toBe(2);
    expect(errors.length).toBeGreaterThan(0);
    const eventIndex = wire.replies.findIndex((reply) => reply.kind === "event");
    const event = wire.replies[eventIndex];
    expect(wire.replies[eventIndex + 1]).toMatchObject({kind: "response", id: event.requestId});
    unsubscribe();
  });

  test("duplicate IDs never replay an edit; stale sessions never mutate", async () => {
    const {wire, client, input} = setup(); await client.open({input});
    await client.edit({expectedRevision: 0, commands: [{op: "set", path: "/left/first", key: "title", value: "Once"}]});
    const sent = wire.requests.at(-1);
    wire.send(sent);
    wire.send({...sent, id: sent.id + 1, session: "old-session"});
    await tick();
    expect(wire.replies.at(-1).result.error.code).toBe("protocol");
    // The manual request consumed the next ID; advance beyond it for this test-only raw-wire injection.
    await client.snapshot();
    expect(ok(await client.snapshot()).revision).toBe(1);
    expect(wire.replies.filter((reply) => reply.kind === "event")).toHaveLength(1);
  });

  test("checks command and payload limits before mutation", async () => {
    const {client, input} = setup({maxCommands: 1, maxEditBytes: 1024}); await client.open({input});
    const command = {op: "set" as const, path: "/left/first", key: "title", value: "changed"};
    expect(await client.edit({expectedRevision: 0, commands: [command, command]})).toMatchObject({ok: false, error: {code: "limit"}});
    expect(await client.edit({expectedRevision: 0, commands: [{...command, value: "x".repeat(2000)}]})).toMatchObject({ok: false, error: {code: "limit"}});
    expect(ok(await client.snapshot()).revision).toBe(0);
  });

  test("bounds pending requests and host queued work", async () => {
    const {client, input} = setup({maxQueuedRequests: 1}, {maxPendingRequests: 2}); await client.open({input});
    const results = await Promise.all([client.snapshot(), client.snapshot(), client.snapshot()]);
    expect(results.filter((result) => !result.ok && result.error.code === "limit")).toHaveLength(2);
  });

  test("pre-dispatch abort never executes; dispatched timeout and abort disclose uncertainty", async () => {
    const {client, wire, input} = setup({}, {timeoutMs: 30}); await client.open({input});
    const controller = new AbortController(); controller.abort();
    expect(await client.edit({expectedRevision: 0, commands: []}, {signal: controller.signal})).toMatchObject({ok: false, error: {code: "aborted"}});
    expect(wire.requests.filter((request) => request.operation === "edit")).toHaveLength(0);
    wire.drop();
    expect(await client.edit({expectedRevision: 0, commands: []})).toMatchObject({ok: false, error: {code: "outcome_unknown", requestId: 3}});
    const second = new AbortController();
    const waiting = client.edit({expectedRevision: 0, commands: []}, {signal: second.signal});
    await tick(); second.abort();
    expect(await waiting).toMatchObject({ok: false, error: {code: "outcome_unknown"}});
  });

  test("transport loss and repeated disposal settle work and detach owned subscriptions", async () => {
    const {client, wire, host, input} = setup(); await client.open({input});
    wire.drop();
    const waiting = client.edit({expectedRevision: 0, commands: []}); await tick(); wire.fail();
    expect(await waiting).toMatchObject({ok: false, error: {code: "outcome_unknown"}});
    client.dispose(); client.dispose(); host.dispose(); host.dispose();
    expect(wire.attached()).toBe(0);
    expect(await client.snapshot()).toMatchObject({ok: false, error: {code: "closed"}});
  });

  test("rejects malformed payloads and unsupported versions before parsing input", async () => {
    const {wire} = setup(); await tick();
    wire.send({protocol: WORKER_PROTOCOL, version: WORKER_PROTOCOL_VERSION + 1, kind: "request", id: 100,
      session: null, operation: "open", payload: {input: "not JSON"}});
    await tick();
    expect(wire.replies.at(-1).result.error.code).toBe("protocol");
    wire.send({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id: 101});
    expect(wire.replies.at(-1).result.error.code).toBe("protocol");
  });

  test("copies byte input, including shared backing memory, before awaiting negotiation", async () => {
    const {client, input} = setup();
    const bytes = new TextEncoder().encode(input);
    const shared = new Uint8Array(new SharedArrayBuffer(bytes.length));
    shared.set(bytes);
    const opening = client.open({input: shared});
    shared.fill(0);
    expect(await opening).toMatchObject({ok: true, value: {revision: 0}});
    expect(bytes.byteLength).toBeGreaterThan(0);
  });

  test("an abort while negotiation is pending prevents dispatch", async () => {
    const wire = pair(), client = connectRuneTreeWorker(wire.client, {timeoutMs: 20});
    cleanups.push(() => client.dispose());
    const controller = new AbortController();
    const opening = client.open({input: "{}"}, {signal: controller.signal});
    controller.abort();
    await opening;
    expect(wire.requests).toHaveLength(1);
    expect(wire.requests[0].operation).toBe("hello");
  });

  test("ignores stale-session replies but closes on malformed current-session replies", async () => {
    const {wire, client, input} = setup(); await client.open({input});
    wire.drop();
    const waiting = client.snapshot(); await tick();
    const request = wire.requests.at(-1);
    wire.reply({protocol: WORKER_PROTOCOL, version: 1, kind: "response", id: request.id, session: "old", result: {ok: true}});
    wire.reply({protocol: WORKER_PROTOCOL, version: 1, kind: "response", id: request.id, session: request.session, result: {ok: true, value: 42}});
    expect(await waiting).toMatchObject({ok: false, error: {code: "protocol"}});
    expect(await client.snapshot()).toMatchObject({ok: false, error: {code: "closed"}});
  });

  test("read output limits do not roll back committed edits", async () => {
    const {client, input} = setup({maxDocumentBytes: 4096}); await client.open({input});
    expect(await client.edit({expectedRevision: 0, commands: [{op: "set", path: "/left/first", key: "title", value: "x".repeat(2000)}]}))
      .toMatchObject({ok: true, value: {revision: 1}});
    expect(await client.snapshot()).toMatchObject({ok: false, error: {code: "limit", revision: 1}});
    expect(await client.getChildren({path: "/"})).toMatchObject({ok: true, value: {revision: 1}});
  });

  test("unknown commands and extra discriminant fields fail before any mutation", async () => {
    const {wire, client, input} = setup(); await client.open({input});
    const session = wire.requests.at(-1).session;
    wire.send({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id: 100, session, operation: "edit", payload: {
      expectedRevision: 0, commands: [{op: "set", path: "/left/first", key: "title", value: "bad", extra: true}]
    }});
    await tick();
    expect(wire.replies.at(-1).result.error.code).toBe("invalid_request");
    wire.send({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id: 101, session, operation: "snapshot", payload: {}});
    await tick();
    expect(wire.replies.at(-1).result.value.revision).toBe(0);
    expect(wire.replies.at(-1).result.value.document.data[0].branches[0].title).toBe("First");
  });

  test("projects core failures without arbitrary causes, stacks or field contents", async () => {
    const {client, input} = setup(); await client.open({input});
    const result = await client.edit({expectedRevision: 0, commands: [{op: "set", path: "/left/first", key: "title", value: {secret: "never transport this"}}]});
    expect(result).toMatchObject({ok: false, error: {source: "core", rule: expect.any(String)}});
    expect(JSON.stringify(result)).not.toMatch(/never transport|stack|cause/);
  });

  test("rejects invalid configured limits", () => {
    for (const maxCommands of [0, -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER]) {
      expect(() => hostRuneTreeWorker(pair().host, {maxCommands})).toThrow(TypeError);
    }
    expect(() => connectRuneTreeWorker(pair().client, {timeoutMs: 0})).toThrow(TypeError);
  });

  test("enforces protocol measure limits and command shape guards", async () => {
    const {wire, client, input} = setup({maxEditBytes: 2048}); await client.open({input});
    const session = wire.requests.at(-1).session;
    // Deeply nested value (> 128 levels)
    let deep: Record<string, unknown> = {leaf: 1};
    for (let i = 0; i < 130; i++) deep = {nested: deep};
    expect(await client.edit({expectedRevision: 0, commands: [{op: "set", path: "/left/first", key: "title", value: deep}]}))
      .toMatchObject({ok: false, error: {code: "limit"}});

    // Long key exceeding maxEditBytes
    expect(await client.edit({expectedRevision: 0, commands: [{op: "set", path: "/left/first", key: "k".repeat(500), value: "v"}]}))
      .toMatchObject({ok: false, error: {code: "limit"}});

    // Cyclic, sparse array, accessor, and non-JSON values via raw transport
    const cyclic: Record<string, unknown> = {}; cyclic.self = cyclic;
    // eslint-disable-next-line no-sparse-arrays
    const sparse = [, 1];
    const accessor = Object.defineProperty({}, "x", {enumerable: true, get: () => 1});
    let id = 100;
    for (const badValue of [cyclic, sparse, accessor, Number.NaN]) {
      id += 1;
      wire.sendRaw({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id, session, operation: "edit",
        payload: {expectedRevision: 0, commands: [{op: "set", path: "/left/first", key: "title", value: badValue}]}});
      await tick();
      expect(wire.replies.at(-1).result.error.code).toBe("limit");
    }

    // Invalid commands in validCommand
    for (const badCmd of [null, {op: 123}, {op: "set", path: "no-slash", key: "title", value: "x"}, {op: "unknown", path: "/left"}]) {
      id += 1;
      wire.sendRaw({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id, session, operation: "edit",
        payload: {expectedRevision: 0, commands: [badCmd]}});
      await tick();
      expect(wire.replies.at(-1).result.error.code).toBe("invalid_request");
    }
  });

  test("handles host negotiation, not_ready, malformed payloads, read limits, and mid-drain disposal", async () => {
    const {wire, client, input} = setup({maxDocumentBytes: 128});
    // Before open -> not_ready
    expect(await client.snapshot()).toMatchObject({ok: false, error: {code: "not_ready"}});
    const session = wire.requests.at(-1).session;

    // Duplicate hello and malformed hello
    wire.send({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id: 100, session: null, operation: "hello", payload: {}});
    await tick();
    expect(wire.replies.at(-1).result.error.code).toBe("protocol");
    wire.send({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id: 101, session: "extra", operation: "hello", payload: {}});
    await tick();
    expect(wire.replies.at(-1).result.error.code).toBe("protocol");

    // Non-record payload & bad open input
    wire.send({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id: 102, session, operation: "open", payload: "bad"});
    await tick();
    expect(wire.replies.at(-1).result.error.code).toBe("invalid_request");
    wire.send({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id: 103, session, operation: "open", payload: {input: 123}});
    await tick();
    expect(wire.replies.at(-1).result.error.code).toBe("invalid_request");

    // Ignores non-record/other-protocol and malformed request with id 0
    wire.send("not-a-record");
    wire.send({protocol: "other", version: 1, kind: "request", id: 104});
    const repliesBefore = wire.replies.length;
    wire.send({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id: 0});
    await tick();
    expect(wire.replies.length).toBe(repliesBefore);

    // Open with a normal host to test read limits & malformed operation payloads
    const small = setup({maxDocumentBytes: 4096});
    expect(await small.client.open({input})).toMatchObject({ok: true});
    const s2 = small.wire.requests.at(-1).session;
    expect(await small.client.getField({path: "/left", key: "title"})).toMatchObject({ok: true, value: {present: true, value: "Left"}});
    expect(await small.client.edit({expectedRevision: 0, commands: [{op: "set", path: "/left/first", key: "title", value: "z".repeat(1000)}]}))
      .toMatchObject({ok: true, value: {revision: 1}});
    expect(await small.client.getNode({path: "/left"})).toMatchObject({ok: false, error: {code: "limit"}});
    expect(await small.client.getField({path: "/left/first", key: "title"})).toMatchObject({ok: false, error: {code: "limit"}});
    expect(await small.client.getNode({path: "/missing"})).toMatchObject({ok: false, error: {source: "core"}});

    // Malformed payloads for getNode, getField, getChildren, snapshot, edit, and unknown operation
    let rid = 200;
    for (const [operation, payload] of [
      ["getNode", {path: "bad"}],
      ["getField", {path: "/", key: "title"}],
      ["getChildren", {path: "bad"}],
      ["snapshot", {extra: 1}],
      ["edit", {expectedRevision: 0, unconditional: true, commands: []}],
      ["bogus", {}]
    ] as const) {
      rid += 1;
      small.wire.send({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id: rid, session: s2, operation, payload});
      await tick();
      expect(small.wire.replies.at(-1).result.error.code).toBe("invalid_request");
    }

    // Host postMessage throwing + onError throwing isolates error and disposes mid-drain
    const throwingWire = pair();
    let count = 0;
    const throwingHost = hostRuneTreeWorker({
      subscribe: throwingWire.host.subscribe,
      postMessage: (msg) => {
        count += 1;
        if (count >= 2) throw new Error("post failed");
        throwingWire.host.postMessage(msg);
      }
    }, {onError: () => {throw new Error("onError boom");}});
    const c3 = connectRuneTreeWorker(throwingWire.client);
    cleanups.push(() => c3.dispose(), () => throwingHost.dispose());
    await tick();
    const s3 = throwingWire.requests.at(-1).session;
    throwingWire.send({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id: 2, session: s3, operation: "snapshot", payload: {}});
    throwingWire.send({protocol: WORKER_PROTOCOL, version: 1, kind: "request", id: 3, session: s3, operation: "snapshot", payload: {}});
    await tick();
    expect(count).toBe(2);
    c3.dispose();
    expect(throwingWire.attached()).toBe(0);
  });

  test("client validates response shapes, handles uncloneable inputs, event edge cases, and hello failure", async () => {
    // Non-cloneable input
    const {wire, client, input} = setup({}, {onListenerError: () => {throw new Error("isolated");}});
    await client.open({input});
    expect(await client.edit({expectedRevision: 0, commands: [{op: "set", path: "/left/first", key: "title", value: (() => 1) as unknown as string}]}))
      .toMatchObject({ok: false, error: {code: "invalid_request"}});

    // Event coalescing with non-increasing revision and listener error isolation, plus unknown response ID
    const session = wire.requests.at(-1).session;
    const seen: number[] = [];
    client.subscribe((stamp) => seen.push(stamp.revision));
    client.subscribe(() => {throw new Error("bad listener");});
    wire.reply({protocol: WORKER_PROTOCOL, version: 1, kind: "event", session, revision: 5, requestId: 1});
    wire.reply({protocol: WORKER_PROTOCOL, version: 1, kind: "event", session, revision: 3, requestId: 1});
    wire.reply({protocol: WORKER_PROTOCOL, version: 1, kind: "response", session, id: 9999, result: {ok: true, value: {session, revision: 0}}});
    await tick();
    expect(seen).toEqual([5]);

    // Dispose before queued event microtask runs, and subscribe after closed
    wire.reply({protocol: WORKER_PROTOCOL, version: 1, kind: "event", session, revision: 6, requestId: 1});
    client.dispose();
    const unsubAfter = client.subscribe(() => seen.push(999));
    unsubAfter();
    await tick();
    expect(seen).toEqual([5]);

    // Malformed results / envelopes close client with protocol error
    const badReplies: unknown[] = [
      {protocol: WORKER_PROTOCOL, version: 99, kind: "response", session: "s", id: 2, result: {ok: true}},
      {protocol: WORKER_PROTOCOL, version: 1, kind: "bogus", session: "s"},
      {protocol: WORKER_PROTOCOL, version: 1, kind: "event", session: "s", revision: "bad", requestId: 1},
      {protocol: WORKER_PROTOCOL, version: 1, kind: "response", session: "s", id: 2, result: "not-obj"},
      {protocol: WORKER_PROTOCOL, version: 1, kind: "response", session: "s", id: 2, result: {ok: false, error: {source: "bad", code: "x", message: "m"}}},
      {protocol: WORKER_PROTOCOL, version: 1, kind: "response", session: "s", id: 2, result: {ok: true, value: {session: "s", revision: 0, extra: 1}}},
      {protocol: WORKER_PROTOCOL, version: 1, kind: "response", session: "s", id: 2, result: {ok: true, value: {session: "s", revision: 0, document: "bad"}}}
    ];
    for (const bad of badReplies) {
      const w = pair();
      const h = hostRuneTreeWorker(w.host);
      const c = connectRuneTreeWorker(w.client);
      cleanups.push(() => c.dispose(), () => h.dispose());
      await tick();
      w.drop();
      const pending = c.snapshot();
      await tick();
      const req = w.requests.at(-1);
      const msg = structuredClone(bad) as Record<string, unknown>;
      if (msg.session === "s") msg.session = req.session;
      if ("id" in msg) msg.id = req.id;
      w.reply(msg);
      expect(await pending).toMatchObject({ok: false, error: {code: "protocol"}});
    }

    // Event before session negotiated closes client with protocol error
    {
      const w = pair();
      const c = connectRuneTreeWorker(w.client);
      cleanups.push(() => c.dispose());
      const pending = c.snapshot();
      w.reply({protocol: WORKER_PROTOCOL, version: 1, kind: "event", session: "s", revision: 1, requestId: 1});
      expect(await pending).toMatchObject({ok: false, error: {code: "protocol"}});
    }

    // Non-JSON result (NaN) in replyRaw triggers measure failure -> protocol close
    {
      const w = pair();
      const h = hostRuneTreeWorker(w.host);
      const c = connectRuneTreeWorker(w.client);
      cleanups.push(() => c.dispose(), () => h.dispose());
      await tick();
      w.drop();
      const pending = c.snapshot();
      await tick();
      const req = w.requests.at(-1);
      w.replyRaw({protocol: WORKER_PROTOCOL, version: 1, kind: "response", session: req.session, id: req.id,
        result: {ok: true, value: {session: req.session, revision: 0, document: {$id: "x", runeSet: {}, rtInfo: {}, bad: Number.NaN}}}});
      expect(await pending).toMatchObject({ok: false, error: {code: "protocol"}});
    }

    // Hello failure propagates to queued open
    {
      const w = pair();
      const c = connectRuneTreeWorker(w.client, {timeoutMs: 20});
      cleanups.push(() => c.dispose());
      w.drop();
      expect(await c.open({input})).toMatchObject({ok: false, error: {code: "timeout"}});
    }
  });
});
