// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

/** Supported JSON Schema output drafts. */
export type JsonSchemaDraft = "2020-12" | "draft-07";

/** Output target mode for {@link runeSetToJsonSchema}. */
export type RuneSetJsonSchemaTarget = "document" | "records";

/** Options controlling RuneSet to JSON Schema export. */
export interface RuneSetJsonSchemaOptions {
  /** Default `"2020-12"`. `"draft-07"` cannot express child counts (reported as lossy). */
  draft?: JsonSchemaDraft;
  /** `"document"`: a full RTJ envelope. `"records"`: `$defs` only, plus a root for one or any root rune. Default `"document"`. */
  target?: RuneSetJsonSchemaTarget;
  /** With target `"records"`: the rune (id or name) the root schema describes. Default: any root-placeable rune. */
  rootRune?: number | string;
  /** Emit `x-runetree-*` annotations. Default `true`. */
  annotations?: boolean;
  /** Bind documents to this RuneSet by requiring `runeSet.rtInfo.uniqId` and `runeSet.version`. Default `false`. */
  bindRuneSet?: boolean;
  /** Override the generated `$id`. Must be an absolute URI. */
  id?: string;
}

/** Codes identifying RuneTree core rules that JSON Schema cannot express completely. */
export type JsonSchemaLossCode =
  | "SIBLING_STAVE_UNIQUE"
  | "INDEXED_SEQUENCE"
  | "CHILD_COUNTS_DRAFT07"
  | "DATE_CALENDAR"
  | "WELL_FORMED_UNICODE"
  | "PARSER_LIMITS"
  | "RECORD_METADATA"
  | "RUNESET_IDENTITY";

/** One rule enforced by core that the emitted JSON Schema cannot express. */
export interface JsonSchemaLoss {
  code: JsonSchemaLossCode;
  /** JSON Pointer into the emitted schema, or `""` for document-wide items. */
  path: string;
  message: string;
}

/** Result returned by {@link runeSetToJsonSchema}. */
export interface RuneSetJsonSchemaResult {
  schema: Record<string, unknown>;
  draft: JsonSchemaDraft;
  /** Rules core enforces that the schema cannot. Always nonempty for `"document"`. */
  lossy: JsonSchemaLoss[];
}
