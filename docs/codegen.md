# Generate TypeScript interfaces

Use `runetree-utils/codegen` when application code needs types for the JSON nodes stored in a RuneTree, or when an editor needs a TypeScript preview of a RuneSet.

```ts
import {tryCreateRuneSet} from "runetree";
import {inferRuneSetFromJson} from "runetree-utils/conversion/json";
import {runeSetTypeScript} from "runetree-utils/codegen";

const inferred = await inferRuneSetFromJson({title: "First task", done: false});
const runeSet = tryCreateRuneSet(inferred.runeSet).unwrap();
const source = runeSetTypeScript(runeSet);
// Write source to a .ts file in build tooling, or display it in an editor.
console.log(source);
```

## API

`runeSetTypeScript(runeSet: IRuneSet, runeId?: number): string` returns exported interfaces. Omit `runeId` to include every user Rune. Supply it to include that Rune and its reachable child types. Pass a loaded core `IRuneSet`, rather than a raw `RuneSetJD`.

The generator includes inherited fields, required/optional properties, and reciprocal child-type unions. It escapes field keys and disambiguates interface names that collide or are TypeScript reserved words. Acyclic child graphs are emitted leaf-first, and recursive (self- or mutually recursive) child graphs are emitted as recursive interfaces. Output is deterministic for a given schema and ordering.

## What the types guarantee

The interfaces describe node shapes, not the full validation contract. Dates and UUIDs remain strings; numeric ranges, string lengths, child counts, and sibling uniqueness still need core validation. `rune` is emitted as `number`, rather than a literal ID, and `branches` is optional even when the schema requires children.

JSDoc on `rune`, `stave` and `branches` marks named and indexed keys, so editors show it on hover and in completions. The `stave` note follows the parents a Rune may sit under (root collections are named): `Named Rune` for a fixed stave that must be unique among siblings, `Indexed Rune` for a position key assigned by core (`rtIdx0`, `rtIdx1`, …), or `Named or Indexed Rune` when both kinds of parent are allowed. The `branches` note follows the Rune's `childKeys`. These emitted labels describe the keys of nodes, rather than separate categories of Rune.

A Rune that may sit only under indexed parents has `stave` typed as `` `rtIdx${number}` ``, because stored nodes always carry a concrete position key; a named key in such a node is a compile error. Named and mixed placements keep `stave: string`. These interfaces describe stored nodes, so they do not type the `rtIdxN` append token: use it only under an indexed parent.

Scalar `const` and `enum` constraints narrow string, numeric, and boolean properties to literal types, and collection `enum` constraints narrow array items and `Record<string, T>` values. Other field types use their built-in representation, such as vector tuples, arrays, and `Record<string, T>` objects. When `dataInfo` is enabled, `rtInfo` matches core's four-key `Info` shape.

Passing a non-`IRuneSet` value throws `ContractError("MALFORMED")`, and an unavailable requested Rune throws `ContractError("INVALID_VALUE")`. `ContractError` is re-exported by this entry.

[Back to the package guide](../README.md)
