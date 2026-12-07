# Import a JSON Schema's structure

Use `runetree-utils/conversion/json-schema` when you have a JSON Schema and want a starting RuneSet for the same domain. It maps supported structures and field constraints and reports losses as warnings. It does not reproduce a general JSON Schema validator or convert data records.

Install the optional peer for this entry:

```sh
npm install ajv@^8.20.0
```

```ts
import {convertJsonSchemaToRuneSet} from "runetree-utils/conversion/json-schema";

const {runeSet, warnings, preview} = await convertJsonSchemaToRuneSet({
  type: "object",
  properties: {
    title: {type: "string", minLength: 1},
    count: {type: "integer", minimum: 0}
  },
  required: ["title"]
});

console.log(preview); // Pretty-printed RuneSet definition.
console.log(warnings); // Review before adopting the model.
```

## API and dialects

`convertJsonSchemaToRuneSet(input: unknown): Promise<ConversionResult>` accepts an object. `parseJsonSchemaToRuneSet(text, options?)` accepts JSON text and applies the [same parsing limits as JSON inference](conversion-json.md#input-limits), including an optional `maxBytes`.

The result is `{runeSet: RuneSetJD, warnings: string[], preview: string}`. The definition is validated by core; load it with `tryCreateRuneSet(runeSet)`.

Draft-07, 2019-09, and 2020-12 meta-schema checks are supported. Omit `$schema` to use Ajv's default draft-07 validator. Unsupported dialect identifiers fail rather than fetching schemas from the network.

## Supported subset and losses

Objects, properties, required fields, arrays, and string/boolean/integer/number shapes form the supported subset. Depending on the field shape, string length, numeric bounds and multiples, primitive enum/const, and array size/uniqueness constraints can be carried. Other constraints can produce warnings; successful conversion does not establish equivalent validation.

Only local JSON Pointer `$ref` references (`#` or `#/…`) are resolved. Remote references, recursion, union types, `oneOf`, `anyOf`, `allOf`, conditional schemas, and several other composition keywords are rejected as `UNSUPPORTED`. References with validation siblings are also rejected. Some array item constraints are dropped with warnings.

`format: "uuid-v7"` and `format: "uuid"` combined with a pattern are rejected as `UNSUPPORTED`. General string patterns are not preserved. Contradictory field constraints rejected by core cause `INVALID_VALUE`, with the source property identified where available and the core error retained as `cause`.

Names may change, nested structures may become rune links, and original property aliases and object/array cardinality are not preserved. [JSON Schema export](conversion-to-json-schema.md) is a separate one-way conversion; importing an exported schema is not a supported round trip.

## Errors and browser use

Failures reject the promise, normally with the re-exported `ContractError`. A missing Ajv installation can fail during dynamic module loading instead. Install the peer before calling this entry.

Ajv checks the input schema as data against a trusted dialect meta-schema. The converter never compiles the user's schema or executes its patterns. Ajv does compile its own meta-schema, so browser use requires a CSP that permits `unsafe-eval`. Applications with a stricter CSP should perform conversion outside that browser context.

[Back to the package guide](../README.md)
