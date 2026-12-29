# Worker adapter

`runetree-utils/worker` keeps one authoritative document in an application-created browser dedicated worker or Node ESM worker. Reads and edits return plain-data Results. The worker runs core operations synchronously in receive order; an edit's command list runs inside one `manage()` call and rolls back completely if a command fails.

This moves document work off the calling thread. It does not parallelize one core operation. Message copying and scheduling add latency, particularly for small edits. The application owns the worker URL, bundling, CSP, trusted RuneSet, and termination.

```ts
import {connectRuneTreeWorker, browserWorkerTransport} from "runetree-utils/worker";

export async function completeFirstTask(worker: Worker, rtjText: string) {
  const remote = connectRuneTreeWorker(browserWorkerTransport(worker));
  try {
    const opened = await remote.open({input: rtjText});
    if (!opened.ok) return opened;
    return await remote.edit({
      expectedRevision: opened.value.revision,
      commands: [{op: "set", path: "/tasks/rtIdx0", key: "done", value: true}]
    });
  } finally {
    remote.dispose();
  }
}
```

Configure the host inside the worker with an application-owned RuneSet. The host parses original RTJ text or `Uint8Array` bytes through `tryParsePortableRuneTree`; it accepts core's `expect`, `expectMode`, `versionPolicy`, `limits`, and `maxBytes` options. Derive expected identity from trusted application configuration, rather than the uploaded document.

```ts
import {hostRuneTreeWorker, browserWorkerHostTransport} from "runetree-utils/worker";
// trustedRuneSetJD is the RuneSet shipped by your application.
hostRuneTreeWorker(browserWorkerHostTransport(self), {expect: trustedRuneSetJD});
```

Run the [Node example](../examples/worker-node.mjs) after building with `node examples/worker-node.mjs`. Run the browser Vite example with `npm run example:worker:browser` in the source checkout. Its [caller](../examples/worker-browser/main.ts) creates a module worker; its [host](../examples/worker-browser/worker.ts) pins the example RuneSet. Node applications import `Worker` and `parentPort` from `node:worker_threads` themselves and use `nodeWorkerTransport`. A null `parentPort` throws during configuration. Importing this endpoint creates no workers or listeners; the factories install listeners only when a client or host subscribes.

## Reads and revisions

All data operations resolve to `{ok: true, value}` or `{ok: false, error}`. There is no transported `unwrap()` method. Every successful value includes `session` and `revision`. `open({input})` negotiates the protocol before parsing and starts revision zero. A failed open permits corrected input; a successful open cannot be replaced on that host.

| Method | Additional successful data |
| --- | --- |
| `getNode({path})` | `node`: detached RTJ for the node and its descendants |
| `getField({path, key})` | `present` and, when present, `value` |
| `getChildren({path})` | `staves`: ordered direct-child keys |
| `snapshot()` | `document`: complete detached RTJ |
| `edit({expectedRevision, commands})` | Final revision; use explicit reads for final paths and data |

Paths must start with `/`. Only `getChildren({path: "/"})` addresses the root collection; `/` never means one node. Field absence is distinct from a present `null`. Returned values share no mutable state with the host tree. Inputs are copied; passing bytes does not transfer or detach the caller's buffer.

The adapter counts public committed batches, including metadata-only changes. An empty edit or same-position reorder publishes no batch and leaves the revision unchanged. A same-value field write can publish a batch and advance the revision. Successful boolean core returns alone do not establish that a revision changed.

An edit must specify either `expectedRevision` or `unconditional: true`. A stale expectation returns `conflict` with the current revision and changes nothing. Unconditional edits bypass only the revision check. No operation retries or rebases automatically.

`subscribe(listener)` returns an unsubscribe function. Notifications contain `{session, revision}` and invalidate cached reads; they are not replayable patches. A commit event is sent before its edit response. The client coalesces pending invalidations to the latest revision and isolates listener exceptions through `onListenerError`. Register before editing. After a snapshot, discard notifications for its revision or earlier; refresh explicitly when a later revision invalidates a cached view.

## Atomic command mapping

Commands execute in order against the state produced by preceding commands. In indexed collections, a move or reorder changes the paths used by subsequent commands. Edit responses deliberately contain only the committed revision, avoiding stale paths for nodes later moved or deleted within the same edit.

| Command | Fields | Core mapping inside `manage()` |
| --- | --- | --- |
| `set` | `path`, `key`, `value` | `draft.set(path, key, value)` |
| `deleteKey` | `path`, `key` | `draft.set(path, key, undefined)` |
| `update` | `path`, `patch`, optional `overwrite` | `draft.update(path, patch, overwrite)` |
| `addBranch` | Parent `path`, `data` | `draft.addBranch(path, data)` |
| `deleteBranch` | `path` | `draft.deleteBranch(path)` |
| `move` | `path`, `parentPath`, optional final `index` | `draft.move(path, parentPath, index)` |
| `rename` | `path`, new `key` | `draft.rename(path, key)` |
| `reorder` | `path`, final `index` | `draft.reorder(path, index)` |
| `setNameLang` | `name`, optional `lang` | `draft.tree.setNameLang(name, lang).unwrap()` |

Required-field deletion fails core validation. `update` changes fields; it does not replace a branch. Document metadata participates in the same transaction and rolls back if a later command fails. No callbacks, live nodes, arbitrary method dispatch, worker imports from document input, or automatic local mirror are supported.

## Limits, failures, and disposal

Client options are `maxPendingRequests` (64), `timeoutMs` (30,000), and `onListenerError`. Host options add `maxCommands` (256), `maxEditBytes` (1 MiB), `maxDocumentBytes` (16 MiB), `maxQueuedRequests` (64), and `onError`. Configured numeric limits must be positive safe integers no greater than 2,147,483,647. Core processing limits still apply.

Raw input uses core's UTF-8 byte preflight. Edit and output budgets use a conservative JSON-size bound: six bytes per UTF-16 string/key code unit, 32 per primitive, plus container overhead. This avoids serializing the whole value just to measure it and can refuse a value whose actual encoding is smaller than the budget. The client also refuses responses whose conservative size bound exceeds 128 MiB. JSON-shaped messages have fixed complexity bounds of 128 levels, 200,000 visited values, and 100,000 members per collection. Accessors, non-JSON values, and cycles are refused. Transport deserialization and some result copying occur before these checks; the limits do not prevent allocations made by structured clone. Read output refusal never undoes an earlier committed edit. Compact edit replies do not depend on the edited document's output size.

`error.source` distinguishes `core` and `adapter`. Core errors retain `code`, bounded `rule` and `path`, and a fixed message. Causes, stacks, arbitrary context, and uploaded field values are omitted. Adapter codes include `protocol`, `not_ready`, `invalid_request`, `conflict`, `limit`, `aborted`, `timeout`, `transport`, `closed`, and `outcome_unknown`. Dispatched uncertain edits also identify their request and session.

Every operation accepts a final `{signal}` option. An abort before dispatch guarantees that the operation was not sent. After dispatch, abort cancels only local waiting. A dispatched edit that loses its reply through abort, timeout, transport failure, or disposal returns `outcome_unknown`: it may already have committed. Reconcile with a surviving session and snapshot before deciding what to do. Never blindly retry it. A synchronous core operation cannot be interrupted by a later cancel message.

`remote.dispose()` is terminal, detaches owned listeners, settles pending calls, and does not terminate the application-owned worker. `host.dispose()` releases its document and subscriptions. Closing a connection does not roll back committed work. Browser failure detection uses `error`, `messageerror`, and timeouts; Node additionally reports `exit` and port `close`. There are no heartbeats, persistence, automatic restart, multi-client coordination, shared memory, or cross-session delivery guarantees. A new host creates a new session. Request IDs are never reused; the host's high-water mark rejects duplicates without retaining an unbounded history.

## Performance measurement

In the source checkout, `npm run benchmark:worker -- --fixtures-root <conformance-rtj/field-corpus> --samples 15` measures all six historical Tier 2 workloads and one Tier 3 workload (`t3-05-state-large`, 3,500 nodes). It excludes Tier 4. Inputs are read without modifying the fixture repository or running its qualification suites. Reports under `tmp/worker-benchmark/` identify hardware, runtime, input bytes, node counts, warmups and sample distributions, worker startup/open, single and batched edits, branch reads, snapshots, event-loop delay, and sampled memory. Worker timings include communication and copying. RSS is process-wide; unforced-GC heap samples and encoded payload sizes do not establish allocation counts or peak memory. Treat results as local workload observations, not a portable speedup claim.
