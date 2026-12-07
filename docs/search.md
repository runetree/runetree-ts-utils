# Find schema members and data nodes

Use `runetree-utils/search` to populate an editor's field list, find node types with indexed children, or find data nodes of a particular type.

```ts
import {tryCreateRuneSet} from "runetree";
import {inferRuneSetFromJson} from "runetree-utils/conversion/json";
import {searchFields, searchRunes} from "runetree-utils/search";

const {runeSet: definition} = await inferRuneSetFromJson({title: "Welcome"});
const runeSet = tryCreateRuneSet(definition).unwrap();
const requiredFields = searchFields(runeSet, {required: true});
const title = searchFields(runeSet, {key: "title"});
const indexedTypes = searchRunes(runeSet, {childKeys: "indexed"});
```

## Schema queries

`searchRunes(runeSet: IRuneSet, query: RuneSearch): IRune[]` finds rune definitions. `searchFields(runeSet: IRuneSet, query: FieldSearch): IRuneField[]` finds field definitions. Results are live core objects, not detached JSON copies.

Queries select the **first recognized criterion**, rather than combining every property:

| Query | Precedence, highest first |
| --- | --- |
| `RuneSearch` | `id`, `name`, `rule`, structural properties, `parentIds`, `extendIds`, `fields`, `childIds`, `props` |
| `FieldSearch` | `id`, `key`, `type`, `required` |

Structural properties `minCount`, `maxCount`, and `childKeys` are combined when that group is selected. For example, `{name: "book", childKeys: "indexed"}` searches by name alone. To combine other conditions, explicitly filter the returned array.

Relationship arrays match any listed ID. Schema relationship searches make one pass per ID and can return a rune more than once. `props` normally matches a subset; `checkData: true` changes it to exact property matching, including in `searchRunes`.

## Data queries

Given an existing `IRuneTree` named `tree`:

```ts
import {dataByField, dataByRune} from "runetree-utils/search";

const books = dataByRune(tree, {name: "book"});
const libraryBooks = dataByRune(tree, {name: "book"}, "/library_1");
const nodesDeclaringTitle = dataByField(tree, {key: "title"});
```

Both return `IRuneData[]` in preorder, including matching roots and descendants. A `dataPath` scopes traversal to the resolved node or nodes, including the starting node itself. An unresolved path returns `[]`. Data results contain each visited node at most once even when schema matching has duplicates.

`dataByField` checks declarations, including inherited fields. A node can match even when an optional field has no stored value.

`dataByRune` normally checks the node's schema type. With `checkData: true`, it also checks an actual child, parent, or populated field. For `fields`, this extra check uses only the first supplied ID. Extra checks are evaluated from the supplied query independently of schema criterion precedence, so prefer one criterion per query.

An empty or unrecognized query returns `[]`. This entry does not export `ContractError` or turn an empty result into a failure.

[Back to the package guide](../README.md)
