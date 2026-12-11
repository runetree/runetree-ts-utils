# RuneTree utilities

`runetree-utils` helps you build tools and applications on top of RuneTree: create initial data for an editor, infer a schema from JSON, generate TypeScript types, query a tree, or connect it to React.

RuneTree owns schema validation, data validation, and tree mutations. This package adds helpers around those APIs. A **RuneSet** describes available node types (**runes**), their fields, and their relationships. A tree contains instances of those types; **RTJ** is their JSON representation.

> This checkout targets `runetree-utils@0.9.5-beta.2` and core `runetree@0.9.5-beta.2`, aligned with the frozen [RTJ v1 file contract](https://github.com/runetree/public-schemas/blob/main/spec/rtj/v1/specification.md) `rtj-v1-2026-12-12`. Qualification reports apply to their exact archives and environments; contract status alone does not qualify a package or establish publication.

## Install and import

```sh
npm install runetree@0.9.5-beta.2 runetree-utils@0.9.5-beta.2
```

The command above requires the beta.2 utils archive to have been published. To use this checkout before publication, run `npm run build` and `npm pack --ignore-scripts`, then install the resulting `.tgz` alongside `runetree@0.9.5-beta.2`. See [publishing](docs/publishing.md) for the historical alpha.1 release. All API examples here target beta.2.

The library is ESM-only and declares Node.js 22.13 or later. Its entry points can also be bundled for browsers. The definition format retains its core 0.9.3 baseline. Qualification pins `runetree@0.9.5-beta.2`, including its readable-error rule catalog; the package report records the exact core package and runtime versions.

Import the entry you need. There is no root `runetree-utils` entry.

| I want to… | Import from | Guide |
| --- | --- | --- |
| Declare a RuneSet in code with shorthand types (`defineRuneSet`) | `runetree-utils/builder` | [Builder](docs/builder.md) |
| Create an empty definition or initial editor data | `runetree-utils/authoring` | [Authoring](docs/authoring.md) |
| Generate TypeScript interfaces for stored records | `runetree-utils/codegen` | [Code generation](docs/codegen.md) |
| Find node types, fields, or data nodes | `runetree-utils/search` | [Search](docs/search.md) |
| Convert application values when reading and writing fields | `runetree-utils/filter-facade` | [Field filters](docs/filter-facade.md) |
| Infer a RuneSet from sample JSON | `runetree-utils/conversion/json` | [JSON inference](docs/conversion-json.md) |
| Import the structure of a JSON Schema | `runetree-utils/conversion/json-schema` | [JSON Schema import](docs/conversion-json-schema.md) |
| Export a RuneSet as JSON Schema | `runetree-utils/conversion/to-json-schema` | [JSON Schema export](docs/conversion-to-json-schema.md) |
| Subscribe to a live tree from React components | `runetree-utils/react` | [React](docs/react.md) |
| Store definitions as records or compare validation rules | `runetree-utils/runesets` | [Definition codecs and digests](docs/runesets.md) |
| Turn compact core errors into readable messages | `runetree-utils/errors` | [Readable core errors](docs/errors.md) |

Only the React entry needs React (`^19.0.0`). Only JSON Schema import needs Ajv (`^8.20.0`). Install those peers when using the corresponding entry; other entries do not need them.

## Example: turn sample JSON into TypeScript interfaces

```ts
import {tryCreateRuneSet} from "runetree";
import {inferRuneSetFromJson} from "runetree-utils/conversion/json";
import {runeSetTypeScript} from "runetree-utils/codegen";

const {runeSet, warnings} = await inferRuneSetFromJson({
  title: "Write the getting-started guide",
  done: false
});

// Inference returns a JSON definition. Core loads it into the live schema API.
const schema = tryCreateRuneSet(runeSet).unwrap();
console.log(runeSetTypeScript(schema));
console.log(warnings);
```

Inference gives you a starting definition to review. It does not import the sample's values into a tree. Generated interfaces describe stored records; core remains responsible for runtime validation.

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

Use pnpm 12.18.0 with `pnpm install --frozen-lockfile` to install development dependencies. Core is installed from npm at the exact supported beta.2 version; no sibling checkout or core build is required.

`verify` runs type checking, lint, tests, a build, and the pack lifecycle checks. `test:package` builds and qualifies a real npm consumer without optional peers, then with React and Ajv, and runs browser checks. See [Publishing readiness](docs/publishing.md) for setup, generated contracts, and release gates.

The [editor example](examples/editor.mjs) and [email filter helper](examples/filter-facade-email.mjs) are repository examples, not installed command-line tools.

Licensed under [Apache-2.0](LICENSE).
