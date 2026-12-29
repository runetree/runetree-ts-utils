# Store RuneSet definitions and compare their rules

Use `runetree-utils/runesets` when a RuneTree document needs to contain schema definitions as structured nodes, or when you need a digest to compare validation rules. Ordinary schema loading and validation still belong to core.

<a id="encode-a-definition-as-a-record"></a>

## Encode a definition as a node

```ts
import {
  decodeRuneSet,
  definitionVocabulary,
  encodeRuneSet,
  rulesDigest
} from "runetree-utils/runesets";

// The built-in vocabulary describes nodes that store RuneSet definitions.
const definition = definitionVocabulary();
const record = encodeRuneSet(definition);
const decoded = decodeRuneSet(record).unwrap();

console.log(rulesDigest(decoded) === rulesDigest(definition)); // true
```

`encodeRuneSet(definition: RuneSetJD): RuneDataJD` validates a definition through core and encodes it as node JSON. `decodeRuneSet(record): Result<RuneSetJD>` decodes and validates it. Inspect the decode Result before using its value; `.unwrap()` opts into throwing.

`definitionDocumentRecord(definition, rtInfo?)` encodes the definition for use in a containing document. The RuneSetDefinition Rune tracks node metadata (`dataInfo: true`), so the node carries valid node `rtInfo` (compact identity, `name` equal to the `definition` stave): pass one for deterministic output, or omit it to generate new metadata. RTJ readers reject such a node without `rtInfo`. These functions return node JSON, not complete RTJ document envelopes.

## Compose a vocabulary

`definitionVocabulary()` returns the built-in RuneSet for the structured definition format. `definitionDeclarations()` exposes its declarations; `composeVocabulary(family: DeclarationBlock, info?)` combines one family declaration block with the built-in definition declarations. Family Rune and field IDs must be contiguous within their reserved family ranges.

Use `reservedDefinitionFields()` and `reservedDefinitionRunes()` when allocating your own declarations alongside the definition vocabulary. Reserved IDs are part of the format contract, not free application IDs. `DEFINITION_EPOCH` and `DEFINITION_RUNESET_INFO` identify that vocabulary's version and metadata.

## Choose the right digest

| Function | What it represents |
| --- | --- |
| `rulesCanonical(definition)` | Canonical projection of validation rules, ignoring metadata such as `rtInfo`, `$id`, `version`, and `lang`. |
| `rulesDigest(definition)` | Domain-separated SHA-256 hex digest of that rules projection. |
| `resourceSha256(bytes: Uint8Array)` | SHA-256 hex digest of exact resource bytes. |
| `canonicalJson(value)` | Deterministic serialization using sorted object keys and preserved array order. |

Use `rulesDigest` to compare rule content across metadata changes. Use `resourceSha256` to verify exact bytes; changing whitespace in a resource changes its hash. Neither digest authenticates the source or applies an application's version policy.

The rules projection accepts all built-in field types, including `stave` and `rune` on application fields. It preserves these types as distinct from `str` and `uint32` in the fingerprint.

`canonicalJson` is the library's canonical serializer, not a drop-in `JSON.stringify` replacement for arbitrary JSON. It rejects `null`, `undefined`, non-finite numbers, and sparse arrays. It has no input depth or cycle budget; validate and bound inputs before using it on externally supplied structures.

<a id="account-for-record-budgets"></a>

## Account for node budgets

`measureDefinitionRecord(record)` returns a `DefinitionSize`. `maximumDefinitionRecords()` returns an upper bound implied by core's definition-size ceilings. `DEFINITION_WRAPPER_DEPTH` is 4, accounting for the format's wrapper nesting. Use these helpers when embedding definitions in a bounded document.

Validation and encoding failures throw the re-exported `ContractError`; decoding returns a Result. Core rejects contradictory field definitions even when those fields are optional or unused.

[Back to the package guide](../README.md)
