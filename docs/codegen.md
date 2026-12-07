# Generate TypeScript interfaces

Use `runetree-utils/codegen` when application code needs types for the JSON records stored in a RuneTree, or when an editor needs a TypeScript preview of a RuneSet.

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

`runeSetTypeScript(runeSet: IRuneSet, runeId?: number): string` returns exported interfaces. Omit `runeId` to include every user rune. Supply it to include that rune and its reachable child types. Pass a loaded core `IRuneSet`, rather than a raw `RuneSetJD`.

The generator includes inherited fields, required/optional properties, and child-type unions. It escapes field keys and disambiguates interface names that collide or are TypeScript reserved words. Children are emitted before parents. Output is deterministic for a given schema and ordering.

## What the types guarantee

The interfaces describe record shapes, not the full validation contract. Dates and UUIDs remain strings; numeric ranges, string lengths, child counts, and sibling uniqueness still need core validation. `rune` is emitted as `number`, rather than a literal ID, and `branches` is optional even when the schema requires children.

String and numeric scalar `const`/`enum` constraints narrow the corresponding properties to literals. Other field types use their built-in representation, such as vector tuples, arrays, and `Record<string, T>` objects.

Recursive child graphs currently throw `ContractError("UNSUPPORTED")`, even though TypeScript can express recursive interfaces. An unavailable requested rune throws `INVALID_VALUE`. `ContractError` is re-exported by this entry.

[Back to the package guide](../README.md)
