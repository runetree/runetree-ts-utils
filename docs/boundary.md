# Boundary checks

`runetree-utils/boundary` checks one JSON value against the Rune you expect, before it becomes part of a tree:
a request or event arriving at your application, or a message you are about to send. If your messages are
described as Runes in a RuneSet you already load (for example a schema-only `.rtj` with `"data": []`), you do
not need a second schema language for them.

```ts
import {readFileSync} from "node:fs";
import {tryInstantiateDataDocument, tryParseSchemaDocument} from "runetree";
import {validRune, validateRune} from "runetree-utils/boundary";

const messages = tryInstantiateDataDocument(tryParseSchemaDocument(readFileSync("messages.rtj")).unwrap(), []).unwrap();

const order = validRune(messages.runeSet.getRune("orderPlaced"), JSON.parse(body));   // clean copy or undefined

const checked = validateRune(messages.runeSet.getRune("orderPlaced"), JSON.parse(body));
if (!checked.ok) {
  console.warn(checked.error.context.rule, checked.error.context.path);   // e.g. record.field.invalid ["branches", 0]
}
```

[examples/messages.rtj](../examples/messages.rtj) is a small schema-only RuneSet of message Runes (an order with
indexed line items and an optional note per line, an inherited field set and a Rune with record metadata).

## Forms

| Export | Returns |
| --- | --- |
| `validateRune<T>(rune, value)` | Core `Result<T>`: the clean copy, or the first failure as a `RuneTreeError`. |
| `validRune<T>(rune, value)` | The clean copy, or `undefined`. |
| `assertRune<T>(rune, value)` | The clean copy, or throws the `RuneTreeError`. |

`rune` is any Rune of an instantiated RuneSet or RuneTree (`runeSet.getRune(nameOrId)`, `tree.runeSet.getRune(...)`).
Anything else, including `undefined` from a failed lookup, throws `ContractError` from all three forms: that is a
programming error, not bad data.

The clean copy is a new RuneDataJD built from the value: `rune` is the numeric id on every record, field values
and metadata are copied, and nothing is shared with the input. It is exactly what was checked, so later changes
to the input cannot affect it. `T` is your assertion about its type (default `RuneDataJD`); for checked types use
core's typed model (`RuneRecordData<M, "orderPlaced">` from a typed RuneSet) or
[generated interfaces](codegen.md).

## Input contract

The value must be ordinary JSON data (what `JSON.parse` produces) in RuneDataJD form, the shape
`RuneData.toRTJ(true)` writes:

- Every record is a plain object of field values plus `rune` and `stave`; children are records in `branches`.
- Every branch gives `rune` as the numeric Rune id and `stave` as its real key: a named key, or `rtIdx0`,
  `rtIdx1`, ... in order under an indexed parent. Rune names and the `rtIdxN` append token are not accepted below
  the top record.
- The top record may give `rune` as the expected Rune's id or name, or leave it out. It may leave out `stave`; a
  given stave must be a valid record stave and is kept in the copy. It is not a placement key: any valid record
  stave passes, including an indexed key such as `rtIdx5` or the `rtIdxN` append token, because where the record
  goes is checked when it is added to a tree.
- `rtInfo` is optional. When present it must be compact Info whose `name` is the record's stave. It is kept for
  Runes with `dataInfo: true` and dropped for other Runes, as insertion does; RuneTree creates it on insertion
  when it is missing. A top record with `rtInfo` but no `stave` is checked with `rtInfo.name` as its stave, and
  the copy keeps that `rtInfo`: add the copy under that same stave, or remove its `rtInfo` and let RuneTree
  create new metadata; adding it under another stave fails with `record.info.stave-mismatch`.
- A member set to `undefined` is not JSON and is rejected; leave a field out instead.

Size, depth and parsing are yours, as with Zod and similar validators: limit request sizes before parsing, and
use core's portable loaders (`tryParsePortableRuneTree`) for untrusted `.rtj` files, which have their own byte,
depth and value budgets.

## What is checked

Every record, at every level, gets the same two per-record checks that `IRuneData.isValid()` runs on a live tree:

- `IRune.validateData`: the record's identity (`stave`, `rune`), field values (required, type, constraints,
  undeclared members, inherited fields) and `rtInfo`.
- `IRune.validateStruct`: its direct children against its Rune: allowed child Runes, unique staves, indexed key
  order, `minCount`/`maxCount`.

The first failure stops the check. Its error carries core's rule ID and arguments, the failing record's path in
`error.context.path` (`[]` for the top record, then `"branches", <index>` per level) and core's own error as its
`cause`. Where core's per-record check wraps a rule it raises as a plain `Error` (currently `record.info.invalid`)
in `validate.threw`, the boundary reports the wrapped rule. Pass the error to [`formatRuneTreeError`](errors.md)
for readable text.

A record is checked on its own, not at a place in a tree. A Rune that requires a parent can be checked without
one; its children and counts are still checked. For that check the record stands under one declared parent that
lists the Rune among its children; which one does not change the result, and a Rune no parent accepts is
rejected. Adding the copy to a RuneTree applies the placement rules (allowed parent, sibling keys already in the
tree, document limits) as usual.

## When to use something else

- One-shot payloads that are not described as Runes, or that need coercion, defaults, transforms or unions: use
  Zod, Valibot, TypeBox or Ajv.
- Whole `.rtj` documents, especially untrusted uploads: use core's portable loaders with `expect`.
