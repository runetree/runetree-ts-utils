# RuneTree utilities

`runetree-utils` helps you build tools and applications on top of RuneTree: create initial data for an editor, infer a schema from JSON, generate TypeScript types, query a tree, or connect it to React.

RuneTree owns schema validation, data validation, and tree mutations. This package adds helpers around those APIs. A **RuneSet** is the document schema, containing **Runes** and shared field definitions. Each Rune governs the shape, valid values, and structural rules of nodes in the tree; **RTJ** carries the schema and stored nodes as JSON. See the [core vocabulary](https://github.com/runetree/runetree-ts/blob/main/docs/reference/vocabulary.md).

> This checkout targets `runetree-utils@0.9.7` and core `runetree@0.9.7` (utils versions independently; the core peer range is `^0.9.7`), aligned with the frozen [RTJ v1 file contract](https://github.com/runetree/public-schemas/blob/main/spec/rtj/v1/specification.md) `rtj-v1-2026-12-12`. Qualification reports apply to their exact archives and environments; contract status alone does not qualify a package or establish publication.

The optional [worker adapter](docs/worker.md) runs reads and atomic edits in an application-created browser or Node worker through `runetree-utils/worker`.

## Install and import

```sh
npm install --save-exact runetree@0.9.7 runetree-utils@0.9.7
```



The library is ESM-only and declares Node.js 22.13 or later. Its entry points can also be bundled for browsers.  There is no root `runetree-utils` entry. Import the entry you need.

| I want to… | Import from | Guide / Example |
| --- | --- | --- |
| Declare a RuneSet in code with shorthand types (`defineRuneSet`) | `runetree-utils/builder` | [Builder](docs/builder.md) / [Example](#builder) |
| Create an empty definition or initial editor data | `runetree-utils/authoring` | [Authoring](docs/authoring.md) / [Example](#authoring) |
| Generate TypeScript interfaces for stored nodes | `runetree-utils/codegen` | [Code generation](docs/codegen.md) / [Example](#typescript-interface-generation) |
| Find Runes, fields, or nodes | `runetree-utils/search` | [Search](docs/search.md) / [Example](#search) |
| Convert application values when reading and writing fields | `runetree-utils/filter-facade` | [Field filters](docs/filter-facade.md) / [Example](#field-filters) |
| Infer a RuneSet from sample JSON | `runetree-utils/conversion/json` | [JSON inference](docs/conversion-json.md) / [Example](#json-inference) |
| Import the structure of a JSON Schema | `runetree-utils/conversion/json-schema` | [JSON Schema import](docs/conversion-json-schema.md) / [Example](#json-schema-import) |
| Export a RuneSet as JSON Schema | `runetree-utils/conversion/to-json-schema` | [JSON Schema export](docs/conversion-to-json-schema.md) / [Example](#json-schema-export) |
| Subscribe to a live tree from React components | `runetree-utils/react` | [React](docs/react.md) / [Example](#react) |
| Store definitions as nodes or compare validation rules | `runetree-utils/runesets` | [Definition codecs and digests](docs/runesets.md) / [Example](#definition-codecs-and-digests) |
| Turn compact core errors into readable messages | `runetree-utils/errors` | [Readable core errors](docs/errors.md) / [Example](#readable-errors) |
| Check a JSON message against the Rune you expect, branches included | `runetree-utils/boundary` | [Boundary checks](docs/boundary.md) / [Example](#boundary-checks) |

Only the React entry needs React (`^19.0.0`). Only JSON Schema import needs Ajv (`^8.20.0`). Install those peers when using the corresponding entry; other entries do not need them.

## Examples

The examples share one document: [`bookCatalog.rtj`](https://github.com/runetree/public-schemas/blob/main/conformance/fixtures/rtj/v1/examples/bookCatalog.rtj) from the RTJ v1 conformance examples. Libraries (`bookCatalog`) hold books (`book`), and each book holds `author` and `location` nodes. Rune ids in that file: `bookCatalog` = 1, `book` = 2, `author` = 3, `location` = 4.

```ts
import {tryParsePortableRuneTree} from "runetree";

// bookCatalogBytes holds the file's bytes: readFileSync("bookCatalog.rtj") in Node,
// or new Uint8Array(await (await fetch(url)).arrayBuffer()) in a browser.
const catalog = tryParsePortableRuneTree(bookCatalogBytes).unwrap();
```

### Builder

Declare a RuneSet in code with short field types and name-based references instead of writing RuneSet JSON. This declares the catalog's Runes and fields:

```ts
import {RuneTree} from "runetree";
import {defineRuneSet} from "runetree-utils/builder";

const runes = defineRuneSet("bookCatalog_desc", [
  {bookCatalog: {branches: ["book"], fields: {libraryId: "str"}}},
  {book: {parents: ["bookCatalog"], branches: ["author", "location"], fields: {
    isbn: "str", title: "str", genres: "ary-str", publicationYear: "numb", available: "bool"}}},
  {author: {parents: ["book"], fields: {name: "str", birthYear: "numb"}}},
  {location: {parents: ["book"], fields: {floor: "numb", shelf: "str"}}}
]);
const library = new RuneTree(runes);
library.addBranch("/", {rune: "bookCatalog", stave: "central_library", libraryId: "LIB-01-001"}).unwrap();
library.addBranch("/central_library", {rune: "book", stave: "field_guide", isbn: "9780000000019",
  title: "Field Guide to Coastal Birds", genres: ["Nature", "Reference"], publicationYear: 2020, available: true}).unwrap();
library.addBranch("/central_library/field_guide", {rune: "author", stave: "lead_author", name: "Avery Morgan", birthYear: 1970}).unwrap();
```

The builder numbers Runes in name order and adds default string and list limits, so its ids and constraints differ from the file's. Use the file's RuneSet JSON, or `typedRuneSet`, when ids must match stored data.

Guide: [Builder](docs/builder.md)

### Authoring

Create starter nodes and initial data for an editor, with placeholder values for users to replace. A starter `book` node:

```ts
import {placeHolderRune} from "runetree-utils/authoring";

const draft = placeHolderRune(catalog.runeSet, "book").value;
// {stave: "book_1", rune: 2, isbn: "_placeholder", title: "_placeholder", genres: [], publicationYear: 0, available: false}
```

Guide: [Authoring](docs/authoring.md)

### TypeScript interface generation

Generate TypeScript interfaces for the nodes a RuneSet stores, for use in application code:

```ts
import {runeSetTypeScript} from "runetree-utils/codegen";

console.log(runeSetTypeScript(catalog.runeSet));
```

It prints one interface per Rune (`author`, `location`, `book`, `bookCatalog`). The `book` interface (including the generated JSDoc):

```ts
export interface book {
  /** Fixed system value, must match the rune id. */
  rune: number;
  /** Named Rune: fixed stave name must be unique among siblings. */
  stave: string;
  isbn: string;
  title: string;
  genres: string[];
  publicationYear: number;
  available: boolean;
  /** Named Rune: children have fixed staves that must be unique among siblings. */
  branches?: (author | location)[];
}
```

Guide: [Code generation](docs/codegen.md)

### Search

Find definitions in a RuneSet by name, key or type, and data nodes in a tree by Rune or field, optionally under one path:

```ts
import {dataByField, dataByRune, searchFields} from "runetree-utils/search";

dataByRune(catalog, {name: "book"}, "/branch_library").map((book) => book.getKey("title").unwrap());
// ["Field Guide to Coastal Birds", "A Journey Along the Coast", "Poems of the Harbor"]
dataByField(catalog, {key: "birthYear"}).length;                 // 20 author records
searchFields(catalog.runeSet, {type: "numb"}).map((f) => f.key); // ["birthYear", "publicationYear", "floor"]
```

Guide: [Search](docs/search.md)

### Field filters

Convert field values between their stored form and the form your application uses, in both directions, with synchronous or asynchronous callbacks; field reads and writes are awaited. Here, years are read and written as `Date`:

```ts
import {resultOk} from "runetree";
import {createFilterFacade, defineFilter} from "runetree-utils/filter-facade";

const yearAsDate = defineFilter({
  id: "year-as-date", type: "numb", pattern: /Year$/,
  input: (date: Date) => resultOk(date.getUTCFullYear()),
  output: (year) => resultOk(new Date(Date.UTC(year, 0, 1)))
});
const guide = createFilterFacade(catalog, [yearAsDate]).unwrap().getBranch("/central_library/field_guide").unwrap();
(await guide.getKey("publicationYear")).unwrap();                         // Date 2020-01-01
(await guide.setKey("publicationYear", new Date("2022-03-15"))).unwrap(); // stored as 2022
```

Guide: [Field filters](docs/filter-facade.md)

### JSON inference

Infer a starting RuneSet from a sample JSON value; properties holding objects or arrays of objects become Runes named after their keys:

```ts
import {inferRuneSetFromJson} from "runetree-utils/conversion/json";

const {runeSet, warnings} = await inferRuneSetFromJson({
  bookCatalog: {
    libraryId: "LIB-01-001",
    book: [{
      isbn: "9780000000019", title: "Field Guide to Coastal Birds", genres: ["Nature", "Reference"],
      publicationYear: 2020, available: true,
      author: [{name: "Avery Morgan", birthYear: 1970}],
      location: [{floor: 1, shelf: "REF-01"}]
    }]
  }
});
// runes: bookCatalog > book > author, location (whole-number samples infer safe-int rather than numb)
```

Inference gives you a starting definition to review; it does not import the sample's values into a tree.

Guide: [JSON inference](docs/conversion-json.md)

### JSON Schema import

Convert the structure of a JSON Schema into a starting RuneSet, with warnings for rules that do not carry over. Needs the `ajv` peer:

```ts
import {convertJsonSchemaToRuneSet} from "runetree-utils/conversion/json-schema";

const {runeSet, warnings} = await convertJsonSchemaToRuneSet({
  type: "object",
  properties: {
    book: {
      type: "array",
      items: {
        type: "object",
        properties: {
          isbn: {type: "string"},
          title: {type: "string"},
          genres: {type: "array", items: {type: "string"}},
          publicationYear: {type: "number"},
          available: {type: "boolean"},
          author: {type: "array", items: {type: "object",
            properties: {name: {type: "string"}, birthYear: {type: "number"}}, required: ["name", "birthYear"]}},
          location: {type: "array", items: {type: "object",
            properties: {floor: {type: "number"}, shelf: {type: "string"}}, required: ["floor", "shelf"]}}
        },
        required: ["isbn", "title", "genres", "publicationYear", "available"]
      }
    }
  }
});
// runes: root > book > author, location; warnings list what JSON Schema rules were not carried over
```

Guide: [JSON Schema import](docs/conversion-json-schema.md)

### JSON Schema export

Export a RuneSet as a JSON Schema for tools that read JSON Schema, with a list of the RuneTree rules it cannot express:

```ts
import {runeSetToJsonSchema} from "runetree-utils/conversion/to-json-schema";

const {schema, lossy} = runeSetToJsonSchema(catalog.runeSet, {draft: "2020-12"});
// schema.$defs: r1_bookCatalog, r2_book, r3_author, r4_location, ...
// lossy lists rules JSON Schema cannot express, such as SIBLING_STAVE_UNIQUE
```

Guide: [JSON Schema export](docs/conversion-to-json-schema.md)

### React

Read a live tree from React components; a selector re-renders its component when the selected value changes:

```tsx
import type {IRuneTree} from "runetree";
import {createRuneTreeContext, useTreeSelector} from "runetree-utils/react";

const {Provider, useTree} = createRuneTreeContext<IRuneTree>("Catalog");
function BookCount() {
  const count = useTreeSelector(useTree(), (tree) => tree.findAll("book").length);
  return <span>{count} books</span>;   // "7 books"; re-renders after edits
}
export const App = () => <Provider tree={catalog}><BookCount /></Provider>;
```

Guide: [React](docs/react.md)

### Definition codecs and digests

Store a RuneSet definition as a node, read it back, and compare definitions by their validation rules rather than their metadata:

```ts
import {decodeRuneSet, encodeRuneSet, rulesDigest} from "runetree-utils/runesets";

const record = encodeRuneSet(catalog.runeSet.toRTJ());
const restored = decodeRuneSet(record).unwrap();
rulesDigest(restored) === rulesDigest(catalog.runeSet.toRTJ());   // true
```

Guide: [Definition codecs and digests](docs/runesets.md)

### Readable errors

Turn RuneTree's compact error messages into readable sentences, root cause first:

```ts
import {formatRuneTreeError} from "runetree-utils/errors";

const result = catalog.getBranch("/central_library/field_guide").unwrap().setKey("publicationYear", 2020.5);
if (!result.ok) console.log(formatRuneTreeError(result.error));
// The value of field 'publicationYear' is not a valid numb. [field.value.invalid at /central_library/field_guide]
// Here the numb value fails its multipleOf: 1 constraint; the field wrapper reports the declared type.
```

Guide: [Readable core errors](docs/errors.md)

### Boundary checks

Check that a JSON value from outside your application, such as a request or a message, is a valid node of the Rune you expect, every branch below it included, before you add it to a tree. Incoming JSON:

```jsonc
{
  "rune": "book",           // name or number (2); optional at the top
  "isbn": "9780000000088",
  "title": "Tides and Shorelines",
  "genres": ["Nature", "Travel"],
  "publicationYear": 2021,
  "available": true,
  "branches": [
    {"rune": 3, "stave": "lead_author", "name": "Avery Morgan", "birthYear": 1970},  // 3 = author (numbers only below the top)
    {"rune": 4, "stave": "main_collection", "floor": 1, "shelf": "REF-01"}           // 4 = location
  ]
}
```

```ts
import {validateRune} from "runetree-utils/boundary";

const checked = validateRune(catalog.runeSet.getRune("book"), JSON.parse(body));   // body: the incoming JSON text
if (checked.ok) {
  catalog.addBranch("/central_library", {...checked.value, stave: "tides"}).unwrap();   // checked.value has "rune": 2
} else {
  console.warn(checked.error.context.rule, checked.error.context.path);   // e.g. record.field.required ["branches", 0]
}
```

Guide: [Boundary checks](docs/boundary.md)

## Errors and input handling

Authoring, code generation, definition encoding/digests, and conversion report validation failures with `ContractError`. The throwing entries re-export it. Codes are `MALFORMED`, `UNKNOWN_MEMBER`, `UNKNOWN_TYPE`, `DUPLICATE_ID`, `INVALID_VALUE`, `LIMIT`, and `UNSUPPORTED`. Async conversion functions reject their promises on failure.

`decodeRuneSet` and field facade operations return core-style Results; inspect `.ok` or call `.unwrap()` to throw on failure. Search returns arrays, including an empty array for an unrecognized query or unresolved data path. React uses ordinary React errors and returns core Results from transaction callbacks. See each guide for its error behavior.

Core errors are compact (`[runetree] structure.count.min: rune=taskList child=task min=1`) and carry a rule ID in `error.context.rule`. Pass one to `formatRuneTreeError` from `runetree-utils/errors` for readable text, root cause first. See [Readable core errors](docs/errors.md).

For uploaded JSON, use `parseJsonToRuneSet` or `parseJsonSchemaToRuneSet` and set `maxBytes` from application policy. They check UTF-8 size, nesting, and duplicate property names. See [JSON inference](docs/conversion-json.md) for limits and [JSON Schema import](docs/conversion-json-schema.md) for its browser CSP requirement.

## Working on this repository

```sh
npm run verify
npm run test:package
```

Use pnpm 12.18.0 with `pnpm install --frozen-lockfile` to install development dependencies. Core is installed from npm at the exact development dependency pin; no sibling checkout or core build is required.

`verify` runs type checking, lint, tests, a build, and the pack lifecycle checks. `test:package` builds and qualifies a real npm consumer without optional peers, then with React and Ajv, and runs browser checks. See [Development checks](docs/development.md) for setup, generated contracts, and package checks.

The [editor example](examples/editor.mjs) and [email filter helper](examples/filter-facade-email.mjs) are repository examples, not installed command-line tools.

The supported starting point is `0.9.7` with frozen RTJ v1 `rtj-v1-2026-12-12`; earlier package and contract revisions are unsupported.

Licensed under [Apache-2.0](LICENSE).
