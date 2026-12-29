# Create definitions and initial editor data

Use `runetree-utils/authoring` when building schema editors or a “new document” flow. It provides empty definition factories, labels for common structural rules, and valid placeholder data for required nodes and fields.

## Create data when the schema requires root nodes

A schema can require root nodes, so an empty data document is not always valid. Load the schema through core's schema-only API, generate its required data, then instantiate a data document:

```ts
import {
  RUNETREE_SCHEMA,
  createInfoJD,
  tryInstantiateDataDocument,
  tryLoadSchemaDocument
} from "runetree";
import {defineRuneSet} from "runetree-utils/builder";
import {placeHolderData, placeHolderRune} from "runetree-utils/authoring";

const runeSet = defineRuneSet("library", [
  {library: {rule: "req_list", branches: ["book"]}},
  {book: {rule: "req", parents: ["library"], fields: {title: "string"}}}
]);

const schema = tryLoadSchemaDocument({
  $id: RUNETREE_SCHEMA,
  rtInfo: createInfoJD("library.rtj"),
  runeSet: runeSet.toRTJ(),
  data: []
}).unwrap();

const initial = placeHolderData(runeSet);
const tree = tryInstantiateDataDocument(schema, initial.value).unwrap();

// Use this metadata to mark fields that users should replace.
console.log(initial.placeholders); // {path, key, value}[]

// Prepare one new book node; inserting it is a separate core operation.
const draftBook = placeHolderRune(runeSet, "book");
```

For storing or exchanging a schema without data, use core's schema-only APIs instead of generating filler data. When real initial values are available, pass them directly to `tryInstantiateDataDocument`.

## Placeholder API

| Function | Purpose |
| --- | --- |
| `placeHolderData(runeSet, options?)` | Prepare JSON for required root nodes and their required descendants; returns `{value: RuneDataJD[], placeholders}`. Returns an empty array when no root node is required. |
| `placeHolderRune(runeSet, rune, options?)` | Prepare JSON for one node governed by the selected Rune, with required descendants and field values; returns `{value: RuneDataJD, placeholders}`. The system root cannot be selected. |
| `placeHolderValue(field: RuneFieldJD)` | Generate one valid `JDValue` from a standalone field definition. |

The node builders accept either a loaded `IRuneSet` or a JSON `RuneSetJD`, validate through core, and leave their inputs unchanged. They prepare node JSON; they do not create live nodes in your existing tree.

Options are `{limits?, maxNodes?}`. `limits` forwards partial core processing limits; `maxNodes` caps generated nodes and defaults to the effective `limits.maxRecords`. Exceeding a budget throws `ContractError("LIMIT")`.

Placeholder values favor `const`, then a usable `enum` member, then a type-specific default. They are valid filler, not business data. In particular, UUID defaults are deterministic: `uuid` uses the all-zero UUID and `uuid-v7` uses `017f22e2-79b0-7cc3-98c4-dc0c0c07398f`. They provide no uniqueness, randomness, or current timestamp.

Core rejects contradictory definitions before generation, including optional or unused fields. A definition that is valid but offers no usable placeholder can fail when that value is needed. For example, a `numb` field with `minimum: 1`, `maximum: 4`, and `multipleOf: 5` has no usable value. An integer interval between 0.2 and 0.8 is instead rejected at declaration, even for an optional or unused field. These failures throw `ContractError("INVALID_VALUE")`, with core errors retained as causes when applicable.

## Build a schema editor

`createRuneSetJD(name: string)` creates an empty JSON definition with fresh metadata. It does not define any application Runes or fields.

`USER_FIELD_TYPES` lists the 24 assignable value field types, excluding reserved `rune` and `stave`. `checkTypeName(name)` returns a canonical field type or `undefined`; it accepts aliases such as `string`, `number`, `float`, `boolean`, `integer`, `int`, and `uint`.

Structural presets provide editor choices over `minCount`, `maxCount`, and `childKeys`:

| Function | Behavior |
| --- | --- |
| `getRuleList()` | Detached list of eight presets with display labels. |
| `commonRule(rune)` | Matching preset, or `undefined` for custom rules. |
| `ruleDisplayName(rune)` | Preset label or a description of custom rules. |
| `applyCommonRule(rune, choice)` | Mutates those three structural properties on a `RuneJD`. |

Preset names are `rune`, `req`, `single`, `req_single`, `list`, `req_list`, `single_list`, and `req_single_list`. They are authoring conveniences; core stores the resulting structural properties. This entry re-exports `ContractError`.

[Back to the package guide](../README.md)
