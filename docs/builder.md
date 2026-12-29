# Code-first RuneSet builder

`runetree-utils/builder` declares a RuneSet in code with short field types, aliases and presets, then returns the
same frozen core `RuneSet` that `tryCreateRuneSet` returns. Import the builder from this subpath; it depends only on `runetree`. These docs start at `0.9.7`.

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

`new RuneTree(runes)` infers Rune names, field types, required and optional fields, enum values, inheritance and
allowed branches from the declaration, across the package boundary.

## Builder API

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
- **String and collection defaults:** `str`-like types default to lengths 1–64, arrays (`ary-*`) to at most 64 entries and dictionaries (`obj-*`) to at most 64 properties. Numeric types get no extra bounds. Defaults are not adjusted to fit: `{type: "str", max: 0}` throws `builder.field.length-default`; declare `min: 0` too.
- **Shared field keys:** a key used on several Runes is one field; its type, presence and constraints must match.
- **Aliases and presets:** `canContain`/`branches`, `mustBeInside`/`parents` (use one of each pair), `extends`, and `rule` presets (`req`, `single`, `req_single`, `list`, `req_list`, `single_list`, `req_single_list`).

## How IDs are assigned

Rune IDs start at 1 and field IDs at 2, in JavaScript string sort order of their names. Reordering entries keeps
every ID; adding or renaming a Rune or field key that sorts earlier shifts later IDs. Retain the exported RuneSet
(`runes.toRTJ()`) as a versioned artifact rather than rebuilding old definitions from edited declarations; use
`typedRuneSet` or raw JSON when you need fixed IDs.

## Errors

Builder errors are core `RuneTreeError` instances with core's codes and message format, so one
`instanceof RuneTreeError` / `error.context.rule` check covers both packages. The builder owns the `builder.*` rules
and `internal.builder.incomplete`, listed in `src/builder/error-rules.json`; everything core validates after
building keeps core's rule IDs. `runetree-utils/errors` explains both: see [Readable core errors](errors.md).

## Rule catalog

Each entry identifies its core error code and reported arguments. These rules belong to the builder; core validation keeps core rule IDs.

<a id="builder-constraint-type"></a>

### `builder.constraint.type`

Code: `invalid_jd`. Arguments: `type`.

<a id="builder-entries-empty"></a>

### `builder.entries.empty`

Code: `invalid_jd`. Arguments: none.

<a id="builder-entry-multiple"></a>

### `builder.entry.multiple`

Code: `invalid_jd`. Arguments: none.

<a id="builder-entry-shape"></a>

### `builder.entry.shape`

Code: `invalid_jd`. Arguments: none.

<a id="builder-field-constraint-conflict"></a>

### `builder.field.constraint-conflict`

Code: `invalid_jd`. Arguments: `key`.

<a id="builder-field-length-default"></a>

### `builder.field.length-default`

Code: `invalid_jd`. Arguments: `key`, `min`, `max`.

<a id="builder-field-required-conflict"></a>

### `builder.field.required-conflict`

Code: `invalid_jd`. Arguments: `key`.

<a id="builder-field-type-conflict"></a>

### `builder.field.type-conflict`

Code: `invalid_jd`. Arguments: `key`.

<a id="builder-name-format"></a>

### `builder.name.format`

Code: `invalid_jd`. Arguments: none.

<a id="builder-rule-conflict"></a>

### `builder.rule.conflict`

Code: `invalid_jd`. Arguments: `rune`, `option`, `rule`.

<a id="builder-rule-unknown"></a>

### `builder.rule.unknown`

Code: `invalid_jd`. Arguments: `rune`.

<a id="builder-rune-declaration"></a>

### `builder.rune.declaration`

Code: `invalid_jd`. Arguments: `rune`.

<a id="builder-rune-duplicate"></a>

### `builder.rune.duplicate`

Code: `duplicate_key`. Arguments: `rune`.

<a id="builder-rune-format"></a>

### `builder.rune.format`

Code: `invalid_jd`. Arguments: `rune`.

<a id="builder-rune-relation-conflict"></a>

### `builder.rune.relation-conflict`

Code: `invalid_jd`. Arguments: `rune`, `pair`.

<a id="builder-rune-reserved"></a>

### `builder.rune.reserved`

Code: `invalid_jd`. Arguments: `rune`.

<a id="builder-rune-unknown-ref"></a>

### `builder.rune.unknown-ref`

Code: `invalid_jd`. Arguments: `rune`, `from`.

<a id="internal-builder-incomplete"></a>

### `internal.builder.incomplete`

Code: `Error`. Arguments: `rune`.
