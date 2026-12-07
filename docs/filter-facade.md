# Convert and validate field values at the application boundary

Use `runetree-utils/filter-facade` when application values differ from stored JSON values, or when selected fields need application-specific checks. For example, store a large counter as decimal text while exposing it as `bigint`.

The facade wraps an existing tree. Reads decode stored values; writes encode application values and submit them to core validation. Serialization still returns ordinary stored JSON.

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

`pattern` selects a **field key**, not a field value. A filter matches when its stored field `type`, key pattern, and optional `rune` ID/name all match. Inherited fields are included. Two filters matching the same rune/field pair cause a `CONFIGURATION` error; filters are not chained.

`defineFilter` preserves callback type inference when combining filters with different application values. Runtime node `getKey` returns `unknown`, and `setKey` accepts `unknown`; the facade does not generate a statically typed node API. Callbacks should handle invalid application values appropriately.

## Read and write

Facade operations use `FacadeResult<T>`, a core Result containing either a `RuneTreeError` or `FilterFacadeError`. Handle `.ok` in application flows; `.unwrap()` is useful when failure should throw.

`facade.getBranch(path)` returns a filtered node, except `"/"` returns an array of root wrappers. Narrow that union before using node methods. For example, select a node through the root array:

```ts
const roots = facade.getBranch("/").unwrap();
if (Array.isArray(roots)) {
  const account = roots[0];
  if (account) {
    account.setKey("counter", 9007199254740993n).unwrap();
    const count = account.getKey("counter").unwrap(); // unknown; bigint when filtered
    console.log(count);
  }
}
```

These snippets assume the tree has the indicated field and node. See the repository's [email filter helper](../examples/filter-facade-email.mjs) for a validation-only filter using the same check for reads and writes.

| Operation | Behavior |
| --- | --- |
| `node.getKey(key)` | Decode present matched fields; return `undefined` for absent optional fields; pass unmatched values through. |
| `node.setKey(key, value)` | Encode matched fields, then validate/write through core. `undefined` delegates to deletion. |
| `node.deleteKey(key)` | Delete through core's presence rules. |
| `node.updateKeys(patch, overwrite = false)` | Preflight the patch, convert in ascending field-ID order, then issue one atomic core update. |
| `facade.toRTJ()` / `node.toRTJ(withBranches?)` | Serialize stored JSON without decoded application objects or filters. |
| `facade.getRuneSetMetadata()` / `node.getFieldsMetadata()` | Return detached frozen metadata without raw core objects or executable callbacks. |

Reserved members `rune`, `stave`, `branches`, and `rtInfo` cannot be edited through these field methods. Patch preflight rejects accessors, symbols, reserved members, and undeclared keys before calling filters.

## Validate existing values

`facade.validateAll({maxDiagnostics?})` reads present filtered values in document preorder and ascending field-ID order. Its Result contains `{valid, complete, checkedValues, diagnostics}`. Check both `valid` and `complete`; an incomplete scan does not establish document-wide validity.

The default diagnostic cap is 100 and the maximum is 1000. Diagnostics contain bounded summaries without stored values. `DIAGNOSTIC_LIMITS` also exposes message, ID, label, and path bounds.

Filters must have unique IDs of 1–64 UTF-16 code units and cannot use regex flags `g` or `y`. Accepted regexes are cloned. Both callbacks are required and must be synchronous, deterministic, and side-effect-free. Throws, thenables, and malformed Results become `CALLBACK` failures. Returning a successful `undefined` from input is a `VALIDATION` failure, not deletion.

The facade omits structural edits, drafts, subscriptions, and traversal callbacks. Keep the raw tree for those operations; raw writes bypass filters. Reads validate the current stored value. Wrappers are cached by node identity, follow node moves and renames, and return core `MISSING_REFERENCE` after removal. Regex and callback execution have no time budget, so configure filters from trusted application code.

[Back to the package guide](../README.md)
