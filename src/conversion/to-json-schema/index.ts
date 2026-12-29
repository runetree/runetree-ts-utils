// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {
  RUNETREE_SCHEMA,
  RUNE_SET_SCHEMA,
  RuneTreeError,
  tryCreateRuneSet,
  type IRune,
  type IRuneSet,
  type RuneSetJD
} from "runetree";
import {canonicalJson} from "../../runesets/canonical.js";
import {rulesDigest} from "../../runesets/rules-digest.js";
import {ContractError, readRecord} from "../../shared/error.js";
import {mapFieldToJsonSchema} from "./fields.js";
import {EMITTED_PATTERNS, RESERVED_STAVE_KEYS} from "./patterns.js";
import type {
  JsonSchemaDraft,
  JsonSchemaLoss,
  JsonSchemaLossCode,
  RuneSetJsonSchemaOptions,
  RuneSetJsonSchemaResult,
  RuneSetJsonSchemaTarget
} from "./types.js";

const DRAFT_URIS: Record<JsonSchemaDraft, string> = {
    "2020-12": "https://json-schema.org/draft/2020-12/schema",
    "draft-07": "http://json-schema.org/draft-07/schema#"
  },
  OPTION_KEYS = new Set(["draft", "target", "rootRune", "annotations", "bindRuneSet", "id"]),
  RESERVED_ROOT_TARGETS = new Set<number | string>([0, "rtRootBase", "root"]),
  CANONICAL_BASE64URL = new RegExp(EMITTED_PATTERNS.base64url),
  URI_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

interface ResolvedOptions {
  readonly draft: JsonSchemaDraft;
  readonly target: RuneSetJsonSchemaTarget;
  readonly rootRune?: number | string | undefined;
  readonly annotations: boolean;
  readonly bindRuneSet: boolean;
  readonly id?: string | undefined;
}

interface BuildContext {
  readonly runeSet: IRuneSet;
  readonly snapshot: RuneSetJD;
  readonly options: ResolvedOptions;
  readonly defsKey: "$defs" | "definitions";
  readonly defsPointer: string;
  readonly defsRef: string;
  readonly lossy: JsonSchemaLoss[];
}

function escapePointer(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function isIRuneSet(value: unknown): value is IRuneSet {
  return value !== null && typeof value === "object" && "toRTJ" in value && typeof value.toRTJ === "function";
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function extractContextLabel(jdType: unknown, prefix: string): string | undefined {
  if (typeof jdType !== "string" || !jdType.startsWith(prefix)) {
    return undefined;
  }
  const candidate = jdType.slice(prefix.length).trim();
  return candidate && candidate !== "identity" ? candidate : undefined;
}

function wrapCoreValidationError(error: unknown): ContractError {
  let current: unknown = error,
    fieldKey: string | undefined,
    runeName: string | undefined;
  const visited = new Set<unknown>();
  while (current instanceof Error && !visited.has(current)) {
    visited.add(current);
    if (current instanceof RuneTreeError) {
      fieldKey = extractContextLabel(current.context?.jdType, "RuneField.") ?? fieldKey;
      runeName = extractContextLabel(current.context?.jdType, "Rune.") ?? runeName;
      const ctxRune = current.context?.runeName;
      if (typeof ctxRune === "string" && ctxRune.length > 0) {
        runeName = ctxRune;
      }
    }
    if (!(current.cause instanceof Error)) {
      break;
    }
    current = current.cause;
  }
  const detail = current instanceof Error ? current.message : String(error),
    fieldMatch = /^Field '([^']+)'/.exec(detail);
  if (fieldMatch?.[1]) {
    fieldKey = fieldMatch[1];
  }
  const parts: string[] = [];
  if (runeName) {
    parts.push(`rune '${runeName}'`);
  }
  if (fieldKey) {
    parts.push(`field '${fieldKey}'`);
  }
  const ctx = parts.length > 0 ? ` (${parts.join(", ")})` : "";
  return new ContractError("INVALID_VALUE", `Invalid RuneSet definition${ctx}: ${detail}`, {cause: error});
}

function validateAbsoluteUri(value: unknown): string {
  if (typeof value !== "string" || !URI_SCHEME.test(value)) {
    throw new ContractError("INVALID_VALUE", "Option 'id' must be an absolute URI.");
  }
  try {
    void new URL(value);
    return value;
  } catch (cause) {
    throw new ContractError("INVALID_VALUE", "Option 'id' must be a valid absolute URI.", {cause});
  }
}

function readBooleanOption(value: unknown, name: string, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "boolean") {
    throw new ContractError("INVALID_VALUE", `Option '${name}' must be a boolean.`);
  }
  return value;
}

function validateRootRuneOption(rootRune: unknown, target: RuneSetJsonSchemaTarget): number | string | undefined {
  if (rootRune === undefined) {
    return undefined;
  }
  if (target === "document") {
    throw new ContractError("INVALID_VALUE", "Option 'rootRune' is only supported when target is 'records'.");
  }
  if (typeof rootRune !== "number" && typeof rootRune !== "string") {
    throw new ContractError("INVALID_VALUE", "Option 'rootRune' must be a rune id or name.");
  }
  if (RESERVED_ROOT_TARGETS.has(rootRune)) {
    throw new ContractError("INVALID_VALUE", "System root (id 0) is not a valid 'rootRune' target.");
  }
  return rootRune;
}

function resolveOptions(options?: RuneSetJsonSchemaOptions): ResolvedOptions {
  if (options === undefined) {
    return {draft: "2020-12", target: "document", annotations: true, bindRuneSet: false};
  }
  const record = readRecord(options, "RuneSetJsonSchemaOptions");
  for (const key of Object.keys(record)) {
    if (!OPTION_KEYS.has(key)) {
      throw new ContractError("UNKNOWN_MEMBER", `RuneSetJsonSchemaOptions has unknown member '${key}'.`);
    }
  }
  const draft = record["draft"] ?? "2020-12";
  if (draft !== "2020-12" && draft !== "draft-07") {
    throw new ContractError("INVALID_VALUE", "Option 'draft' must be '2020-12' or 'draft-07'.");
  }
  const target = record["target"] ?? "document";
  if (target !== "document" && target !== "records") {
    throw new ContractError("INVALID_VALUE", "Option 'target' must be 'document' or 'records'.");
  }
  const annotations = readBooleanOption(record["annotations"], "annotations", true),
    bindRuneSet = readBooleanOption(record["bindRuneSet"], "bindRuneSet", false);
  if (bindRuneSet && target === "records") {
    throw new ContractError("INVALID_VALUE", "Option 'bindRuneSet' is only supported when target is 'document'.");
  }
  const rootRune = validateRootRuneOption(record["rootRune"], target),
    id = record["id"] !== undefined ? validateAbsoluteUri(record["id"]) : undefined;
  return {draft, target, rootRune, annotations, bindRuneSet, id};
}

function validateRuneSetInput(runeSet: IRuneSet | RuneSetJD): {validated: IRuneSet; snapshot: RuneSetJD} {
  let raw: unknown;
  if (isIRuneSet(runeSet)) {
    raw = runeSet.toRTJ();
  } else if (isPlainRecord(runeSet)) {
    raw = structuredClone(runeSet);
  } else {
    throw new ContractError("MALFORMED", "RuneSet must be an IRuneSet or plain RuneSetJD object.");
  }
  const built = tryCreateRuneSet(<RuneSetJD>raw);
  if (!built.ok) {
    throw wrapCoreValidationError(built.error);
  }
  return {validated: built.value, snapshot: built.value.toRTJ()};
}

function runeDefName(rune: IRune): string {
  return `r${rune.id}_${rune.name}`;
}

function allowedChildrenOf(runeSet: IRuneSet, parent: IRune | null): IRune[] {
  if (parent === null) {
    return runeSet.runes
      .filter((rune) => rune.id !== 0 && rune.parentIds.includes(0))
      .sort((left, right) => left.id - right.id);
  }
  const children: IRune[] = [];
  for (const childId of [...(parent.childIds ?? [])].sort((left, right) => left - right)) {
    const child = runeSet.getRune(childId);
    if (child && child.parentIds.includes(parent.id)) {
      children.push(child);
    }
  }
  return children;
}

function buildChildCountChecks(context: BuildContext, allowed: readonly IRune[],
  arrayPointer: string): Array<Record<string, unknown>> {
  const countChecks: Array<Record<string, unknown>> = [];
  for (const child of allowed) {
    if (child.minCount === 0 && child.maxCount === 0) {
      continue;
    }
    if (context.options.draft === "2020-12") {
      const check: Record<string, unknown> = {
        contains: {properties: {rune: {const: child.id}}, required: ["rune"]},
        minContains: child.minCount
      };
      if (child.maxCount > 0) {
        check["maxContains"] = child.maxCount;
      }
      countChecks.push(check);
    } else {
      const maxLabel = child.maxCount > 0 ? String(child.maxCount) : "unlimited";
      context.lossy.push({
        code: "CHILD_COUNTS_DRAFT07",
        path: arrayPointer,
        message: `Draft-07 cannot express child cardinality (${child.minCount}–${maxLabel}) for rune '${child.name}' (${child.id}).`
      });
    }
  }
  return countChecks;
}

function buildRecordArray(context: BuildContext, allowed: readonly IRune[], indexed: boolean,
  arrayPointer: string): Record<string, unknown> {
  context.lossy.push({
    code: "SIBLING_STAVE_UNIQUE",
    path: arrayPointer,
    message: "Sibling stave uniqueness is enforced by RuneTree and cannot be expressed in JSON Schema."
  });
  const schema: Record<string, unknown> = {type: "array"};
  if (allowed.length === 0) {
    schema["maxItems"] = 0;
    return schema;
  }
  const refs = allowed.map((child) => {
    return {$ref: `${context.defsRef}/${runeDefName(child)}`};
  });
  if (indexed) {
    context.lossy.push({
      code: "INDEXED_SEQUENCE",
      path: arrayPointer,
      message: "Indexed children require contiguous rtIdx0..N staves matching array order; JSON Schema checks lexical spelling only."
    });
    schema["items"] = {
      allOf: [{anyOf: refs}, {properties: {stave: {$ref: `${context.defsRef}/indexedStave`}}}]
    };
  } else {
    schema["items"] = {anyOf: refs};
  }
  const countChecks = buildChildCountChecks(context, allowed, arrayPointer);
  if (countChecks.length > 0) {
    schema["allOf"] = countChecks;
  }
  return schema;
}

function buildRuneDef(context: BuildContext, rune: IRune): Record<string, unknown> {
  const defPointer = `${context.defsPointer}/${escapePointer(runeDefName(rune))}`,
    properties: Record<string, unknown> = {
      rune: {const: rune.id},
      stave: {$ref: `${context.defsRef}/stave`},
      rtInfo: {$ref: `${context.defsRef}/info`}
    },
    required: string[] = ["rune", "stave"];
  if (rune.dataInfo === true) {
    // RTJ v1: stored records of a dataInfo rune must carry their own metadata.
    required.push("rtInfo");
  }
  context.lossy.push({
    code: "RECORD_METADATA",
    path: `${defPointer}/properties/rtInfo`,
    message: "Core validates compact metadata identities, timestamp bounds, and equality of metadata name to stave; " +
      "untracked metadata is discarded on export."
  });
  const fields = context.runeSet.getFieldsByRune(rune.id)
    .filter((field) => field.id >= 2)
    .sort((left, right) => left.id - right.id);
  for (const field of fields) {
    properties[field.key] = mapFieldToJsonSchema(field, `${defPointer}/properties/${escapePointer(field.key)}`, context.lossy);
    if (field.required) {
      required.push(field.key);
    }
  }
  const allowedChildren = allowedChildrenOf(context.runeSet, rune);
  if (allowedChildren.length > 0) {
    properties["branches"] = buildRecordArray(context, allowedChildren, rune.childKeys === "indexed",
      `${defPointer}/properties/branches`);
    if (allowedChildren.some((child) => child.minCount > 0)) {
      required.push("branches");
    }
  }
  const record: Record<string, unknown> = {
    type: "object",
    properties,
    required,
    additionalProperties: false
  };
  if (context.options.annotations) {
    record["x-runetree-rune"] = rune.name;
  }
  return record;
}

function buildSharedDefs(context: BuildContext, userRunes: readonly IRune[]): Record<string, unknown> {
  const defs: Record<string, unknown> = {};
  if (context.options.target === "document" || userRunes.length > 0) {
    defs["info"] = {
      type: "object",
      properties: {
        name: {type: "string"},
        uniqId: {type: "string"},
        created: {type: "integer"},
        modified: {type: "integer"}
      },
      required: ["name", "uniqId", "created", "modified"],
      additionalProperties: false
    };
  }
  if (userRunes.length > 0) {
    defs["stave"] = {
      type: "string",
      minLength: 2,
      maxLength: 64,
      pattern: EMITTED_PATTERNS.stave,
      not: {enum: [...RESERVED_STAVE_KEYS]}
    };
  }
  if (userRunes.some((rune) => rune.childKeys === "indexed" && allowedChildrenOf(context.runeSet, rune).length > 0)) {
    defs["indexedStave"] = {
      type: "string",
      minLength: 6,
      maxLength: 64,
      pattern: EMITTED_PATTERNS.indexedStave,
      not: {pattern: EMITTED_PATTERNS.noLineBreak}
    };
  }
  for (const rune of userRunes) {
    defs[runeDefName(rune)] = buildRuneDef(context, rune);
  }
  return defs;
}

function buildRuneSetProperty(context: BuildContext): Record<string, unknown> {
  const prop: Record<string, unknown> = {type: "object"};
  if (context.options.annotations) {
    prop["x-runetree-schema"] = RUNE_SET_SCHEMA;
  }
  if (context.options.bindRuneSet) {
    prop["properties"] = {
      rtInfo: {
        type: "object",
        properties: {uniqId: {const: context.runeSet.rtInfo.uniqId}},
        required: ["uniqId"]
      },
      version: {const: context.runeSet.version}
    };
    prop["required"] = ["rtInfo", "version"];
    context.lossy.push({
      code: "RUNESET_IDENTITY",
      path: "/properties/runeSet",
      message: "bindRuneSet checks runeSet.rtInfo.uniqId and version only; full definition equality requires core expect."
    });
  } else {
    context.lossy.push({
      code: "RUNESET_IDENTITY",
      path: "/properties/runeSet",
      message: "Embedded runeSet identity, version policy, and rule equivalence require RuneTree expect validation."
    });
  }
  return prop;
}

function generateSchemaId(runeSet: IRuneSet, digest: string, overrideId?: string): string {
  if (overrideId !== undefined) {
    return overrideId;
  }
  const uniqId = runeSet.rtInfo.uniqId,
    token = uniqId.length > 0 && CANONICAL_BASE64URL.test(uniqId) ? uniqId : digest;
  return `urn:runetree:runeset:${token}:v${runeSet.version}`;
}

function buildDocumentSchema(context: BuildContext, defs: Record<string, unknown>, digest: string): Record<string, unknown> {
  const rootRunes = allowedChildrenOf(context.runeSet, null),
    schema: Record<string, unknown> = {
      $schema: DRAFT_URIS[context.options.draft],
      $id: generateSchemaId(context.runeSet, digest, context.options.id),
      type: "object",
      properties: {
        $id: {type: "string", const: RUNETREE_SCHEMA},
        rtInfo: {$ref: `${context.defsRef}/info`},
        runeSet: buildRuneSetProperty(context),
        data: buildRecordArray(context, rootRunes, false, "/properties/data"),
        lang: {type: "string", maxLength: 64, pattern: EMITTED_PATTERNS.lang}
      },
      required: ["$id", "runeSet", "rtInfo", "data"],
      additionalProperties: false,
      [context.defsKey]: defs
    };
  if (context.options.annotations) {
    schema["x-runetree-rulesDigest"] = digest;
  }
  return schema;
}

function buildRecordsSchema(context: BuildContext, defs: Record<string, unknown>, digest: string): Record<string, unknown> {
  const schema: Record<string, unknown> = {
    $schema: DRAFT_URIS[context.options.draft],
    $id: generateSchemaId(context.runeSet, digest, context.options.id)
  };
  if (context.options.annotations) {
    schema["x-runetree-rulesDigest"] = digest;
  }
  if (context.options.rootRune !== undefined) {
    const target = context.runeSet.getRune(context.options.rootRune);
    if (!target || target.id === 0) {
      throw new ContractError("INVALID_VALUE",
        `Unknown rootRune '${String(context.options.rootRune)}' in RuneSet '${context.runeSet.name}'.`);
    }
    const ref = {$ref: `${context.defsRef}/${runeDefName(target)}`};
    if (context.options.draft === "draft-07") {
      schema["allOf"] = [ref];
    } else {
      schema["$ref"] = ref.$ref;
    }
  } else {
    const rootRunes = allowedChildrenOf(context.runeSet, null);
    if (rootRunes.length === 0) {
      schema["not"] = {};
    } else {
      schema["anyOf"] = rootRunes.map((rune) => {
        return {$ref: `${context.defsRef}/${runeDefName(rune)}`};
      });
    }
  }
  schema[context.defsKey] = defs;
  return schema;
}

/**
 * Export a RuneSet to a deterministic JSON Schema (2020-12 or draft-07) describing valid RuneTree documents or records.
 * Throws {@link ContractError} for invalid RuneSets or options.
 */
export function runeSetToJsonSchema(runeSet: IRuneSet | RuneSetJD,
  options?: RuneSetJsonSchemaOptions): RuneSetJsonSchemaResult {
  const resolved = resolveOptions(options),
    {validated, snapshot} = validateRuneSetInput(runeSet),
    digest = rulesDigest(snapshot),
    defsKey = resolved.draft === "2020-12" ? "$defs" : "definitions",
    context: BuildContext = {
      runeSet: validated,
      snapshot,
      options: resolved,
      defsKey,
      defsPointer: `/${defsKey}`,
      defsRef: `#/${defsKey}`,
      lossy: []
    },
    userRunes = validated.runes.filter((rune) => rune.id !== 0).sort((left, right) => left.id - right.id),
    defs = buildSharedDefs(context, userRunes),
    rawSchema = resolved.target === "document"
      ? buildDocumentSchema(context, defs, digest)
      : buildRecordsSchema(context, defs, digest);
  context.lossy.push({
    code: "WELL_FORMED_UNICODE",
    path: "",
    message: "JSON Schema does not reject lone UTF-16 surrogates in strings or record keys."
  });
  context.lossy.push({
    code: "PARSER_LIMITS",
    path: "",
    message: "Raw byte limits, duplicate JSON member rejection, and processing budgets are enforced by RuneTree parsers."
  });
  return {
    schema: <Record<string, unknown>>JSON.parse(canonicalJson(rawSchema)),
    draft: resolved.draft,
    lossy: context.lossy
  };
}

export {ContractError};
export type {
  JsonSchemaDraft,
  JsonSchemaLoss,
  JsonSchemaLossCode,
  RuneSetJsonSchemaOptions,
  RuneSetJsonSchemaResult,
  RuneSetJsonSchemaTarget
};
