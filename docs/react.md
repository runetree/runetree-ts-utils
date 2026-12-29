# Use a live RuneTree in React

Use `runetree-utils/react` to render values from a tree your application owns. Selectors subscribe to core notifications so components can update after tree changes without copying the whole tree into React state.

Install React 19 if your application does not already provide it:

```sh
npm install react@^19.0.0
```

## Provide the tree and select a value

```tsx
import type {IRuneTree} from "runetree";
import {createRuneTreeContext, useTreeSelector} from "runetree-utils/react";

// Create the context once, at module scope.
const {Provider, useTree} = createRuneTreeContext<IRuneTree>("Editor");

function RootCount() {
  const tree = useTree();
  const count = useTreeSelector(tree, current => current.data.length);
  return <span>{count} root nodes</span>;
}

// Supply an existing, stable tree instance.
export function Editor({tree}: {tree: IRuneTree}) {
  return <Provider tree={tree}><RootCount /></Provider>;
}
```

The provider does not create, clone, or dispose of the tree. Nested providers use the nearest tree; `useTree()` throws an ordinary Error outside its provider.

## Selectors and rendering

| Hook | Subscription |
| --- | --- |
| `useTreeSelector(tree, select, options?)` | Tree commit batches |
| `useStaveSelector(node, select, options?)` | Node changes; descendants are excluded by default; set `children: true` to include descendant notifications |

Both use `useSyncExternalStore`. Selectors must be pure. The default equality check is `Object.is`; scalar projections are straightforward. If a selector creates a fresh object or array on each call, supply `isEqual` that recognizes equivalent output. Otherwise the snapshot can keep changing even when the underlying data has not changed. Conversely, returning a mutable node itself may hide changes because its identity stays the same.

```tsx
const counts = useTreeSelector(
  tree,
  current => ({roots: current.data.length}),
  {isEqual: (a, b) => a.roots === b.roots}
);
```

For server rendering, provide `getServerSnapshot: () => selectedValue`. It must return a stable value that agrees between server rendering and initial hydration. Without it, selectors are client-only and React throws when rendered on the server. The compiled React entry preserves `"use client"`; that directive does not supply a server snapshot.

## Transactions and effects

`useTreeTransaction(tree)` returns a callback, stable while the tree stays the same, that invokes `tree.manage(scopeFn)`. The scope is synchronous and receives a core draft. The callback returns core's Result, so handle `.ok` or unwrap it; it does not turn failed transactions into React state.

`useTreeCommitEffect(tree, onCommit, {enabled = true}?)` invokes `onCommit(batch)` after each committed batch observed by its subscription. Use it to trigger persistence or other application work. It starts after mount, replays no earlier commits, and uses the latest committed callback. It unsubscribes when disabled, unmounted, or given a different tree. Debouncing, asynchronous error handling, and save ordering remain application responsibilities.

See the repository's [editor example](../examples/editor.mjs) for a larger integration.

[Back to the package guide](../README.md)
