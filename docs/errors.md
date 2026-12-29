# Readable core errors

RuneTree core keeps its error messages compact so the runtime stays small. Every core error carries a rule ID
(`error.context.rule`), the values that rule reports (`error.context.args`) and a message of the form
`[runetree] <rule>[ at <path>][: name=value ...]`. Use `runetree-utils/errors` to turn that into text for people.

```ts
import {tryParsePortableRuneTree} from "runetree";
import {explainRuneTreeError, formatRuneTreeError} from "runetree-utils/errors";

const loaded = tryParsePortableRuneTree(uploadBytes);
if (!loaded.ok) {
  console.error(formatRuneTreeError(loaded.error, {docs: true}));
}
```

For a document whose `task` record has `done: "no"`, this prints the root cause first, then each wrapping error:

```text
Record of rune 'task': field 'done' is not a valid bool. [record.field.invalid]
  docs: https://github.com/runetree/runetree-ts/blob/v0.9.7/docs/reference/errors.md#record-field-invalid
  in: Record 'rtIdx0' does not fit its RuneSet. [record.build]
  in: Document 'taskRunes.json' has records that do not fit its RuneSet. [doc.build]
```

Version 0.9.7 corrects how documentation links are routed. The published 0.9.6 archive keeps its original link code; upgrade, or pass `docsBaseUrl` to choose the target yourself.

The guides use “node” for document data; exact error messages and `record.*` rule IDs retain their runtime spelling. See the [shared vocabulary](https://github.com/runetree/runetree-ts/blob/main/docs/reference/vocabulary.md#exact-names-in-the-api-and-specification).

## API

| Export | Purpose |
| --- | --- |
| `formatRuneTreeError(error, options?)` | Multi-line text: root cause first, then the wrapping errors. |
| `explainRuneTreeError(error, options?)` | The same information as data (`rule`, `code`, `message`, `compact`, `path`, `args`, `docs`, `causes`) for UIs and logs. |
| `describeRule(rule, args?)` | The sentence for one rule, or `undefined` when the catalog does not know the rule. |
| `ruleDocsUrl(rule, docsBaseUrl?)` | Link to core's `docs/reference/errors.md` or the utilities builder catalog; the anchor is the rule ID with dots replaced by hyphens. An explicit base overrides either default. |
| `defaultDocsBaseUrl()` | Core's `docs/reference/errors.md` at the release tag of the installed core (`v<VERSION>`). |
| `RULE_MESSAGES` | The catalog: one sentence builder per rule ID. |
| `CORE_RULE_MESSAGES`, `BUILDER_RULE_MESSAGES` | The core and builder parts of the catalog. |

Options: `chain` (default `true`) includes the wrapping errors; `docs` (default `false`) adds the root cause's docs link;
`docsBaseUrl` replaces the default link base, for example with a hosted copy of the page.

## Behavior

- Both functions accept any value and never throw. A non-error value is shown as text.
- A plain `Error` or `TypeError` from core has no `context`; its rule, path and arguments are read from the message.
- A rule the catalog does not know (core newer than this package) keeps core's compact message.
- Branch on `error.code` and `error.context.rule` in code. The sentences are for people and can change in any release.

The catalog has two parts. `CORE_RULE_MESSAGES` covers every rule in `runetree/error-rules.json`, the machine-readable
rule list shipped with core. `BUILDER_RULE_MESSAGES` covers the rules `runetree-utils/builder` owns (the `builder.*`
rules and `internal.builder.incomplete`), listed in `src/builder/error-rules.json`. `RULE_MESSAGES` merges both. Tests
fail when a rule is missing, when an entry reads different argument names than its manifest, or when a rule appears in
both manifests. Core rules link to core's reference catalog. Builder rules link to the [builder rule catalog](builder.md#rule-catalog) in this package. Defaults target the matching release tag; a corrected source link will become publicly available when that source is released. Use `docsBaseUrl` for a deployed copy of the documentation.
