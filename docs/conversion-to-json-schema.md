# Export a RuneSet as JSON Schema

Use `runetree-utils/conversion/to-json-schema` to describe RTJ documents or individual RTJ nodes to JSON Schema tooling. For example, generate a schema for an external validator or editor that does not understand RuneSets directly.

The output describes RuneTree's stored node format, including `rune`, `stave`, and `branches`. It does not recreate a domain JSON payload previously used for inference.

```ts
import {defineRuneSet} from "runetree-utils/builder";
import {runeSetToJsonSchema} from "runetree-utils/conversion/to-json-schema";

const runeSet = defineRuneSet("events", [
  {event: {rule: "req", fields: {eventId: "uuid-v7", title: "string"}}}
]);

const result = runeSetToJsonSchema(runeSet, {draft: "2020-12"});
console.log(result.schema);
console.log(result.lossy); // Rules that still need core validation.
```

No Ajv dependency is needed to generate the schema. Validating data against it is a separate operation using a validator of your choice.

Version 0.9.7 corrects optional node metadata acceptance. The immutable published 0.9.6 exporter still rejects metadata on untracked Runes; use core validation as the authority, and do not use that older exporter output to reject otherwise valid incoming RTJ.

## API and options

`runeSetToJsonSchema(runeSet: IRuneSet | RuneSetJD, options?): RuneSetJsonSchemaResult` validates the input through core and returns `{schema, draft, lossy}`. Invalid inputs throw the re-exported `ContractError`.

| Option | Default | Use |
| --- | --- | --- |
| `draft` | `"2020-12"` | Choose `"2020-12"` or `"draft-07"`. Draft-07 loses child counts. |
| `target` | `"document"` | Describe a full RTJ envelope, or choose `"records"` for a node schema and its definitions. |
| `rootRune` | Any root-placeable Rune | For `target: "records"` only, select a Rune by ID or name. |
| `annotations` | `true` | Include `x-runetree-rulesDigest`, `x-runetree-rune`, and `x-runetree-schema` annotations. |
| `bindRuneSet` | `false` | For documents only, require source RuneSet `uniqId` and `version`. |
| `id` | Generated URN | Set an absolute URI as `$id`. Default: `urn:runetree:runeset:<uniqId\|rulesDigest>:v<version>`. |

Passing `rootRune` for a document or `bindRuneSet: true` for `target: "records"` is rejected. Output is deterministic for the same source and options.

## Read the loss report

Passing the emitted schema is a preliminary check, not proof that core will accept a document. JSON Schema cannot express every RuneTree rule. Each `lossy` entry provides a `code`, JSON Pointer `path`, and explanatory `message`.

| Loss code | What still needs core |
| --- | --- |
| `SIBLING_STAVE_UNIQUE` | Staves must be unique among siblings. |
| `INDEXED_SEQUENCE` | Indexed children must use contiguous `rtIdx0…N` keys matching array order. |
| `CHILD_COUNTS_DRAFT07` | Child minimum/maximum counts in draft-07 output. |
| `DATE_CALENDAR` | Month lengths and leap years; the schema checks date spelling. |
| `WELL_FORMED_UNICODE` | Rejection of lone UTF-16 surrogates in strings and node keys. |
| `PARSER_LIMITS` | Byte limits, duplicate member rejection, and processing budgets. |
| `RECORD_METADATA` | Metadata identity semantics and equality of metadata name to node stave. |
| `RUNESET_IDENTITY` | Core schema equivalence and version policy. Binding only checks `uniqId` and `version`. |

Document output always has a nonempty loss report. Validators registered through `runetree/extend` are not visible in a RuneSet and cannot be exported by this API.

## Field and node details

Core rejects contradictory definitions before export, including optional or unused fields. Valid definitions with no usable values are preserved rather than widened.

`uuid` represents v4 or the all-zero UUID in core. `uuid-v7` is exported with length 36 and an explicit ASCII hex version/variant pattern; it does not depend on JSON Schema's general `format: "uuid"` handling. Generated patterns use library constants without lookaround or backreferences.

Node `rtInfo` is required on Runes with `dataInfo: true`, as RTJ v1 requires for stored nodes, and optional on other Runes. Core validates supplied metadata on every Rune and discards it on untracked Runes when exporting. Metadata identity validity and equality of metadata name to stave still require core validation (see `RECORD_METADATA` in the loss report). Indexed children share one position sequence across mixed child types.

[JSON Schema import](conversion-json-schema.md) is an independent one-way conversion. Its supported subset does not provide a round trip for exported schemas.

[Back to the package guide](../README.md)
