# Convert and validate field values at the application boundary

Use `runetree-utils/filter-facade` when application values differ from stored JSON values, or when selected fields need application-specific checks. For example, store a large counter as decimal text while exposing it as `bigint`.

The facade wraps an existing tree. Reads decode stored values; writes encode application values and submit them to core validation. Serialization still returns ordinary stored JSON. Filter callbacks may be synchronous or asynchronous (for example, lazy decryption). Field operations are awaited by default; when every filter you use is synchronous, the `Sync` variants return the Result directly.

## Define a filter and wrap a tree

The following function accepts an existing tree with a string field named `counter`:

```ts
import {resultError, resultOk, type IRuneTree} from "runetree";
import {
  FilterFacadeError,
  createFilterFacade,
  defineFilter
} from "runetree-utils/filter-facade";

const counterFilter = defineFilter({
  id: "bigint-counter",
  type: "str",
  pattern: /^counter$/,
  input: (value: bigint) => resultOk(value.toString(10)),
  output: value => (/^-?\d+$/.test(value)
    ? resultOk(BigInt(value))
    : resultError(new FilterFacadeError("VALIDATION", "Not decimal integer text.")))
});

export function wrapCounters(tree: IRuneTree) {
  return createFilterFacade(tree, [counterFilter]);
}
```

`pattern` selects a **field key**, not a field value. A filter matches when its stored field `type`, key pattern, and optional `rune` ID/name all match. Inherited fields are included. Two filters matching the same Rune/field pair cause a `CONFIGURATION` error; filters are not chained.

`defineFilter` preserves callback type inference, for synchronous and `async` callbacks alike, when combining filters with different application values. Runtime node `getKey` resolves to `unknown`, and `setKey` accepts `unknown`; the facade does not generate a statically typed node API. Expose validated helpers (such as a `readString` that checks the type) rather than asserting a type on `getKey`. Callbacks should handle invalid application values appropriately.

Omit `input` to make a filter **output-only**: matched fields decode on read, but `setKey`, `deleteKey`, `updateKeys` and an overwrite that would remove a present value fail with `UNSUPPORTED` and reason `outputOnly` before any callback runs. Pass `{readOnly: true}` as the third `createFilterFacade` argument to reject every field mutation (reason `readOnly`). The raw tree is not restricted; the facade is an application API boundary, not a security boundary against holders of raw references.

## Read and write

Facade operations use `FacadeResult<T>`, a core Result containing either a `RuneTreeError` or `FilterFacadeError`. `getKey`, `setKey`, `updateKeys` and `validateAll` return a Promise of that Result and never reject. Handle `.ok` in application flows; `.unwrap()` is useful when failure should throw.

`facade.getBranch(path)` returns a filtered node, except `"/"` returns an array of root wrappers. Narrow that union before using node methods. For example, select a node through the root array:

```ts
const roots = facade.getBranch("/").unwrap();
if (Array.isArray(roots)) {
  const account = roots[0];
  if (account) {
    (await account.setKey("counter", 9007199254740993n)).unwrap();
    const count = (await account.getKey("counter")).unwrap(); // unknown; bigint when filtered
    console.log(count);
  }
}
```

These snippets assume the tree has the indicated field and node. See the repository's [email filter helper](../examples/filter-facade-email.mjs) for a validation-only filter using the same check for reads and writes.

| Operation | Behavior |
| --- | --- |
| `await node.getKey(key, {signal?})` | Decode present matched fields; resolve to `undefined` for absent optional fields (no callback); pass unmatched values through. |
| `await node.setKey(key, value, {signal?})` | Encode matched fields, then validate/write through core. `undefined` delegates to deletion. |
| `node.getKeySync` / `setKeySync` / `updateKeysSync` | Same as the awaited methods, returning the Result directly; see [Synchronous operations](#synchronous-operations). |
| `node.deleteKey(key)` | Synchronous; delete through core's presence rules. |
| `await node.updateKeys(patch, {overwrite?, signal?})` | Preflight the patch, convert in ascending field-ID order (one callback at a time), then issue one atomic core update. |
| `facade.toRTJ()` / `node.toRTJ(withBranches?)` | Serialize stored JSON without decoded application objects or filters. |
| `facade.getRuneSetMetadata()` / `node.getFieldsMetadata()` | Return detached frozen metadata without raw core objects or executable callbacks. |

## Synchronous operations

When your filters are synchronous, use `getKeySync`, `setKeySync`, `updateKeysSync` and `facade.validateAllSync` to get a `FacadeResult` without `await`. They accept the same arguments and follow the same rules as the awaited methods: preflight, read-only and output-only checks, signals, generation and disposal checks, and a single atomic commit.

```ts
const count = account.getKeySync("counter").unwrap(); // unknown; bigint when filtered
account.setKeySync("counter", 42n).unwrap();
```

The facade cannot tell ahead of time whether a callback is asynchronous. If a `Sync` method reaches a callback that returns a Promise, the operation stops with `UNSUPPORTED` and reason `asyncCallback`, and nothing is written. `validateAllSync` returns that failure instead of a report. The callback has already started by then. Its eventual result or rejection is discarded, but side effects it already began cannot be undone. Use the awaited methods for any facade that may include asynchronous filters.

Reserved members `rune`, `stave`, `branches`, and `rtInfo` cannot be edited through these field methods. Patch preflight rejects accessors, symbols, reserved members, and undeclared keys before calling filters.

Writes capture the patch, convert every value, and only then commit once. A conversion failure, cancellation, invalidation, disposal or detached node commits nothing. Just before committing the facade also checks that the node still has the same Rune and path; if it moved or was renamed during an asynchronous conversion, the write fails with `INVALIDATED` and reason `identityChanged`, so output produced for the old path (for example, path-bound encryption) is never stored. Concurrent writes are not merged or retried: the last commit wins under core's overwrite rules. Do not mutate a value passed to `setKey` or `updateKeys` until its Promise settles. Callback side effects outside the tree cannot be rolled back.

A read that overlaps a raw move returns the value captured when it started, as long as the facade generation is unchanged.

## Cancel, invalidate and dispose

Every awaited operation accepts an `AbortSignal`. The facade checks it, its own generation and disposal before starting, after each callback settles, and before returning a value or committing. Callbacks receive the effective signal as `context.signal`, which also aborts on invalidation and disposal; pass it to cancellable work. A callback that finishes after cancellation has its result discarded; this cannot erase plaintext already computed or guarantee memory erasure.

| Facade member | Behavior |
| --- | --- |
| `facade.invalidate()` | Advance `facade.generation`. In-flight operations fail with `INVALIDATED`; new operations use the new generation. |
| `facade.dispose()` | Terminal and idempotent. In-flight and future operations, `getBranch` and `validateAll` fail with `DISPOSED`; `toRTJ()` and metadata remain available. |
| `facade.disposed`, `facade.readOnly` | Current state. |

The facade performs no implicit network calls, renewals or caching. When application context changes (a new bundle, account or grant), create a fresh facade bound to it and dispose the old one; separate facades over one tree are independent.

## Failure reasons

Callback failures become `VALIDATION` (a failed Result) or `CALLBACK` (a throw, rejection or malformed Result). By default neither the callback's error nor its message is kept, so secrets in exception text do not leak; set `retainCauses: true` while debugging to keep the original as `cause`. To report a machine-readable reason, return `filterRejection(reason, message?)` from a callback. Reasons may be `keyUnavailable`, `leaseExpired`, `unsupportedEnvelope`, `schemaMismatch`, `authenticationFailed`, `invalidValue`, or an application reason such as `app.vault.leaseRevoked` (at most 64 code units); other reasons are dropped. The reason survives on `FilterFacadeError.reason` and `FilterDiagnostic.reason`, and the bounded `filterRejection` message becomes the error message. Do not put values or secrets in messages.

For a protected field, return a failure rather than a successful `undefined` when decoding fails; successful `undefined` means the field is absent.

## Validate existing values

`await facade.validateAll({maxDiagnostics?, signal?})` decodes present filtered values one at a time in document preorder and ascending field-ID order, so it may decrypt every protected field. It is an explicit scan, not an initialization step, and it says nothing about transport validity; check that separately with core or `runetree-utils/boundary`. Its Result contains `{valid, complete, checkedValues, diagnostics}`. Check both `valid` and `complete`; an incomplete scan does not establish document-wide validity. Cancellation, invalidation or disposal during the scan returns a failed Result instead of a report.

The default diagnostic cap is 100 and the maximum is 1000. Diagnostics contain bounded summaries without stored values. `DIAGNOSTIC_LIMITS` also exposes message, ID, label, and path bounds.

Filters must have unique IDs of 1–64 UTF-16 code units and cannot use regex flags `g` or `y`. Accepted regexes are cloned. `output` is required; `input` is optional. Callbacks may return a Result or a Promise of one and should be deterministic. Throws, rejections, and malformed Results become `CALLBACK` failures. Returning a successful `undefined` from input is a `VALIDATION` failure, not deletion.

The facade omits structural edits, drafts, subscriptions, and traversal callbacks. Keep the raw tree for those operations; raw writes bypass filters. Reads validate the current stored value and never write decoded values back. Wrappers are cached by node identity, follow node moves and renames, and return core `MISSING_REFERENCE` after removal. Regex and callback execution have no time budget, so configure filters from trusted application code.

[Back to the package guide](../README.md)
