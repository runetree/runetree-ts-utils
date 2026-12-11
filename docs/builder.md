# Code-first RuneSet builder

`runetree-utils/builder` declares a RuneSet in code with short field types, aliases and presets, then returns the
same frozen core `RuneSet` that `tryCreateRuneSet` returns. It moved here from the `runetree` core package in
`runetree@0.9.5-beta.1`; its behavior, errors and inferred types did not change. It depends only on `runetree`.

Core keeps the canonical ways to make a RuneSet: `tryCreateRuneSet(json)`, `typedRuneSet(literal)` and loading a
schema `.rtj` file. Use the builder when you would rather write names and shorthands than numeric IDs.

```ts
import {RuneTree} from "runetree";
import {defineRuneSet} from "runetree-utils/builder";

const runes = defineRuneSet("projectRules", [
  {project: {branches: ["task"], fields: {title: "str"}}},
  {task: {parents: ["project"], fields: {
    title: "str",
    done: "bool",
    note: {type: "str", required: false, minLength: 0, maxLength: 200},
    priority: {type: "int32", minimum: 1, maximum: 3},
  }}},
]);
const tree = new RuneTree(runes);
tree.addBranch("/", {rune: "project", stave: "launch", title: "Launch"}).unwrap();
tree.addBranch("/launch", {rune: "task", stave: "writeDocs", title: "Write docs", done: false, priority: 2}).unwrap();
```

`new RuneTree(runes)` infers rune names, field types, required and optional fields, enum values, inheritance and
allowed branches from the declaration, across the package boundary.

## Moving from `runetree`

Before `0.9.5-beta.1` the builder was exported by core. Only the import changes:

```ts
// before
import {defineRuneSet, normalizeFieldType, compileFieldConstraints, type FieldDefinitionOptions} from "runetree";
// after
import {defineRuneSet, normalizeFieldType, compileFieldConstraints, type FieldDefinitionOptions} from "runetree-utils/builder";
```

| Export | Kind |
| --- | --- |
| `defineRuneSet(name, entries, lang = "en")` | Builds and validates a RuneSet; throws `RuneTreeError` on invalid declarations. |
| `normalizeFieldType(type)` | Maps a friendly type name (`string`, `number`, `integer`, ...) to the core field type. |
| `compileFieldConstraints(options, type)` | Compiles builder field options to a core constraint object, without defaults. |
| `RuneRulesShorthand`, `FieldType`, `FieldDefinitionOptions`, `RuneDeclaration`, `RuneEntries`, `DeclarationOfEntries`, `RuneSetDeclaration`, `ModelOfDeclaration` | Types. |

The returned value is a core `RuneSet` (`instanceof RuneSet` is `true`), so it works everywhere a RuneSet does,
including `{expect: runes}` when loading files.

## Builder defaults vs. raw RuneSet JSON

- **Required by default:** fields are required unless marked `required: false`. In raw RuneSet JSON (or `typedRuneSet`), an omitted `required` means `false`.
- **String and collection defaults:** `str`-like types default to lengths 1–64, arrays (`ary-*`) to at most 64 entries and records (`obj-*`) to at most 64 properties. Numeric types get no extra bounds. Defaults are not adjusted to fit: `{type: "str", max: 0}` throws `builder.field.length-default`; declare `min: 0` too.
- **Shared field keys:** a key used on several runes is one field; its type, presence and constraints must match.
- **Aliases and presets:** `canContain`/`branches`, `mustBeInside`/`parents` (use one of each pair), `extends`, and `rule` presets (`req`, `single`, `req_single`, `list`, `req_list`, `single_list`, `req_single_list`).

## How IDs are assigned

Rune IDs start at 1 and field IDs at 2, in JavaScript string sort order of their names. Reordering entries keeps
every ID; adding or renaming a rune or field key that sorts earlier shifts later IDs. Retain the exported RuneSet
(`runes.toRTJ()`) as a versioned artifact rather than rebuilding old definitions from edited declarations; use
`typedRuneSet` or raw JSON when you need fixed IDs.

## Errors

Builder errors are core `RuneTreeError` instances with core's codes and message format, so one
`instanceof RuneTreeError` / `error.context.rule` check covers both packages. The builder owns the `builder.*` rules
and `internal.builder.incomplete`, listed in `src/builder/error-rules.json`; everything core validates after
building keeps core's rule IDs. `runetree-utils/errors` explains both: see [Readable core errors](errors.md).
