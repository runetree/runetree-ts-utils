# Start a RuneSet from sample JSON

Use `runetree-utils/conversion/json` to draft a schema from an existing payload. Supply representative data, inspect the inferred definition and warnings, then refine the rules for your application.

```ts
import {tryCreateRuneSet} from "runetree";
import {parseJsonToRuneSet} from "runetree-utils/conversion/json";

const result = await parseJsonToRuneSet(
  '{"title":"Welcome","count":3,"tags":["docs","intro"]}',
  {maxBytes: 64 * 1024}
);

console.log(result.preview); // Pretty-printed RuneSet JSON, not sample data.
console.log(result.warnings);
const runeSet = tryCreateRuneSet(result.runeSet).unwrap();
```

## Choose the input API

| Function | Input | Result |
| --- | --- | --- |
| `inferRuneSetFromJson(input)` | An already parsed JSON-like value | `Promise<ConversionResult>` |
| `parseJsonToRuneSet(text, options?)` | JSON text, including uploads | `Promise<ConversionResult>` |

Both return `{runeSet, warnings, preview}`. `runeSet` is a core-validated `RuneSetJD`; `preview` is its formatted JSON. Ajv is not needed. Failures reject with `ContractError`, re-exported by this entry.

## Review the inferred model

Observed properties are initially required for their sample shape. The converter cannot infer which omitted properties might exist in other payloads, or what business constraints should apply.

Primitive values become fields where possible. Nested structures that do not fit RuneTree field types become linked runes. Names may be sanitized or disambiguated; original property aliases and object/array cardinality are not preserved. Null-only attributes can be omitted with warnings, and inputs without enough type information can fail. Review every warning before adopting the definition.

The result contains a schema only. It does not contain converted records or preserve the original payload for a round trip. Mapping original data into the inferred model is separate application work.

## Input limits

The text parser rejects duplicate member names, invalid JSON, and nesting beyond 64 levels. Its UTF-8 byte limit defaults to core's `DEFAULT_RAW_MAX_BYTES` and cannot exceed `RAW_MAX_BYTES_CEILING`. Set `options.maxBytes` from application policy, not uploaded content.

Conversion also checks object inputs for cycles, nesting, and core's `DEFAULT_PROCESSING_LIMITS.maxValueNodes` visit budget. Shared objects count once per path. Parsed objects cannot retain evidence of duplicate JSON keys. These checks do not make arbitrary JavaScript objects safe to execute: use JSON text for untrusted external input rather than objects with accessors or proxies.

If you have a JSON Schema, use [JSON Schema import](conversion-json-schema.md) to carry supported explicit constraints instead of inferring them from examples.

[Back to the package guide](../README.md)
