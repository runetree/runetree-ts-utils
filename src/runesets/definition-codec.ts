// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {
  DEFAULT_PROCESSING_LIMITS, isStave, makeIndexedStave, resultError, resultOk,
  RUNESET_LIMITS, tryCreateRuneSet,
  type Result, type RuneDataJD, type RuneSetJD
} from "runetree";
import {idRegistry} from "./contract.generated.js";
import {ContractError, readRecord} from "../shared/error.js";
import {readArray, requireKeys, finiteNumber, uint32, text, flag, valueKind, valueSlot, primitive, copyInfo, idList,
  children, indexed, presentFlag}
  from "./definition-values.js";
import {explainRuneTreeError} from "../shared/error-format.js";

const NUMERIC_KEYWORDS = new Set(["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf",
    "minLength", "maxLength", "minItems", "maxItems", "minProperties", "maxProperties"]),
  INTEGER_KEYWORDS = new Set(["minLength", "maxLength", "minItems", "maxItems", "minProperties", "maxProperties"]),
  FIELD_KEYS = new Set(["id", "key", "type", "required", "constraint"]),
  RUNE_KEYS = new Set(["id", "name", "fields", "extendIds", "parentIds", "childIds", "minCount", "maxCount",
    "childKeys", "props", "dataInfo"]),
  SET_KEYS = new Set(["$id", "rtInfo", "fields", "runes", "version", "lang"]);

export const DEFINITION_WRAPPER_DEPTH = 4;

const runeByName = new Map<string, {readonly id: number; readonly childKeys: string}>(
  idRegistry.definition.runes.map((rune) => [rune.name, rune])
);

function dataKeys(runeName: string): string[] {
  return idRegistry.definition.fields
    .filter((field) => field.runes.some((owner) => owner === runeName))
    .map((field) => field.key);
}

function runeNamed(name: string): {id: number; childKeys: string} {
  const rune = runeByName.get(name);
  if (!rune) {
    throw new ContractError("INVALID_VALUE", `Missing definition rune ${name}.`);
  }
  return rune;
}

function constraintValue(kind: "string" | "number" | "boolean", value: string | number | boolean, index: number): RuneDataJD {
  const record: RuneDataJD = {
    stave: makeIndexedStave(index),
    rune: runeNamed("ConstraintValue").id,
    valueKind: kind
  };
  if (kind === "string") {
    record["stringValue"] = text(value, "value");
  } else if (kind === "boolean") {
    record["booleanValue"] = flag(value, "value");
  } else {
    record["numberValue"] = finiteNumber(value, "value");
  }
  return record;
}

function encodeConstraint(constraint: Record<string, unknown>, label: string): RuneDataJD[] {
  const keywords = Object.keys(constraint);
  if (keywords.length > NUMERIC_KEYWORDS.size + 3) {
    throw new ContractError("LIMIT", `${label} has too many keywords.`);
  }
  return keywords.map((keyword, index) => {
    const entry = constraint[keyword],
      children: RuneDataJD[] = [];
    if (keyword === "enum") {
      const values = readArray(entry, `${label}.enum`);
      if (values.length === 0 || values.length > RUNESET_LIMITS.maxEnumValues) {
        throw new ContractError("LIMIT", `${label}.enum must have 1..${RUNESET_LIMITS.maxEnumValues} values.`);
      }
      values.forEach((value, valueIndex) => {
        const literal = primitive(value, `${label}.enum[${valueIndex}]`);
        children.push(constraintValue(valueKind(literal), literal, valueIndex));
      });
    } else if (keyword === "const") {
      const literal = primitive(entry, `${label}.const`);
      children.push(constraintValue(valueKind(literal), literal, 0));
    } else if (keyword === "uniqueItems") {
      children.push(constraintValue("boolean", flag(entry, `${label}.uniqueItems`), 0));
    } else if (NUMERIC_KEYWORDS.has(keyword)) {
      const number = finiteNumber(entry, `${label}.${keyword}`);
      if (keyword === "multipleOf" && number <= 0) {
        throw new ContractError("INVALID_VALUE", `${label}.multipleOf must be greater than zero.`);
      }
      if (INTEGER_KEYWORDS.has(keyword) && (!Number.isInteger(number) || number < 0)) {
        throw new ContractError("INVALID_VALUE", `${label}.${keyword} must be a non-negative integer.`);
      }
      children.push(constraintValue("number", number, 0));
    } else {
      throw new ContractError("UNKNOWN_MEMBER", `${label}.${keyword} is not a constraint keyword.`);
    }
    return {
      stave: makeIndexedStave(index),
      rune: runeNamed("FieldConstraint").id,
      keyword,
      branches: children
    };
  });
}

function encodeProperties(props: Record<string, unknown>, label: string): RuneDataJD[] {
  const keys = Object.keys(props);
  if (keys.length > RUNESET_LIMITS.maxProps) {
    throw new ContractError("LIMIT", `${label} exceeds ${RUNESET_LIMITS.maxProps} properties.`);
  }
  return keys.map((key, index) => {
    const literal = primitive(props[key], `${label}.${key}`),
      record = constraintValue(valueKind(literal), literal, index);
    record.rune = runeNamed("RuneProperty").id;
    record["propertyKey"] = key;
    return record;
  });
}

function encodeField(value: unknown, index: number): RuneDataJD {
  const label = `fields[${index}]`,
    record = readRecord(value, label);
  requireKeys(record, FIELD_KEYS, label);
  const encoded: RuneDataJD = {
    stave: `field${index}`,
    rune: runeNamed("FieldDefinition").id,
    fieldId: uint32(record["id"], `${label}.id`),
    fieldKey: text(record["key"], `${label}.key`),
    fieldType: text(record["type"], `${label}.type`)
  };
  if (Object.hasOwn(record, "required")) {
    encoded["fieldRequired"] = flag(record["required"], `${label}.required`);
  }
  if (Object.hasOwn(record, "constraint")) {
    const constraint = readRecord(record["constraint"], `${label}.constraint`);
    encoded["constraintPresent"] = true;
    const branches = encodeConstraint(constraint, `${label}.constraint`);
    if (branches.length > 0) {
      encoded.branches = branches;
    }
  }
  return encoded;
}

function encodeRune(value: unknown, index: number): RuneDataJD {
  const label = `runes[${index}]`,
    record = readRecord(value, label);
  requireKeys(record, RUNE_KEYS, label);
  const encoded: RuneDataJD = {
      stave: `rune${index}`,
      rune: runeNamed("RuneDefinition").id,
      runeId: uint32(record["id"], `${label}.id`),
      runeName: text(record["name"], `${label}.name`)
    },
    lists: ReadonlyArray<readonly [string, string, number, number, number]> = [
      ["fields", "fieldIds", 2, RUNESET_LIMITS.fieldIdSlots - 1, RUNESET_LIMITS.maxFields],
      ["parentIds", "parentIds", 0, RUNESET_LIMITS.runeIdSlots - 1, RUNESET_LIMITS.runeIdSlots],
      ["childIds", "childIds", 1, RUNESET_LIMITS.runeIdSlots - 1, RUNESET_LIMITS.maxRunes],
      ["extendIds", "extendIds", 1, RUNESET_LIMITS.runeIdSlots - 1, RUNESET_LIMITS.maxBases]
    ];
  for (const [source, target, minimum, maximum, count] of lists) {
    if (Object.hasOwn(record, source)) {
      encoded[target] = idList(record[source], `${label}.${source}`, minimum, maximum, count);
    }
  }
  if (Object.hasOwn(record, "minCount")) {
    encoded["minCount"] = uint32(record["minCount"], `${label}.minCount`);
  }
  if (Object.hasOwn(record, "maxCount")) {
    encoded["maxCount"] = uint32(record["maxCount"], `${label}.maxCount`);
  }
  if (Object.hasOwn(record, "childKeys")) {
    const mode = text(record["childKeys"], `${label}.childKeys`);
    if (mode !== "named" && mode !== "indexed") {
      throw new ContractError("INVALID_VALUE", `${label}.childKeys must be named or indexed.`);
    }
    encoded["childKeys"] = mode;
  }
  if (Object.hasOwn(record, "dataInfo")) {
    encoded["dataInfo"] = flag(record["dataInfo"], `${label}.dataInfo`);
  }
  if (Object.hasOwn(record, "props")) {
    encoded["propsPresent"] = true;
    const branches = encodeProperties(readRecord(record["props"], `${label}.props`), `${label}.props`);
    if (branches.length > 0) {
      encoded.branches = branches;
    }
  }
  return encoded;
}

function assertCore(definition: RuneSetJD): void {
  const created = tryCreateRuneSet(definition);
  if (!created.ok) {
    // Keep the outer context and the innermost reason (for example a contradictory constraint naming the field).
    const explained = explainRuneTreeError(created.error), outer = explained.causes.at(-1),
      detail = outer ? `${outer.message} ${explained.message}` : explained.message;
    throw new ContractError("INVALID_VALUE", detail, {cause: created.error});
  }
}

export interface DefinitionSize {
  readonly records: number;
  readonly depth: number;
  readonly utf8Bytes: number;
}

export function measureDefinitionRecord(record: RuneDataJD): DefinitionSize {
  let records = 0;
  const visit = (node: RuneDataJD, depth: number): number => {
    records += 1;
    let max = depth;
    for (const child of node.branches ?? []) {
      max = Math.max(max, visit(child, depth + 1));
    }
    return max;
  };
  return {
    records,
    depth: visit(record, 1),
    utf8Bytes: new TextEncoder().encode(JSON.stringify(record)).length
  };
}

/** Upper bound implied by the core rune, field, keyword, enum, and property ceilings. */
export function maximumDefinitionRecords(): number {
  const fields = RUNESET_LIMITS.maxFields,
    runes = RUNESET_LIMITS.maxRunes,
    keywords = NUMERIC_KEYWORDS.size + 3;
  return 1 + fields + runes + (fields * keywords) + (fields * RUNESET_LIMITS.maxEnumValues) + (runes * RUNESET_LIMITS.maxProps);
}

/** Encode a portable RuneSet as one RuneSetDefinition record, preserving supplied presence and order. */
export function encodeRuneSet(definition: RuneSetJD): RuneDataJD {
  const root = readRecord(definition, "RuneSet");
  requireKeys(root, SET_KEYS, "RuneSet");
  const fields = readArray(root["fields"], "fields"),
    runes = readArray(root["runes"], "runes");
  if (fields.length > RUNESET_LIMITS.maxFields || runes.length > RUNESET_LIMITS.maxRunes) {
    throw new ContractError("LIMIT", "Definition exceeds the core rune or field ceiling.");
  }
  const encoded: RuneDataJD = {
    stave: "definition",
    rune: runeNamed("RuneSetDefinition").id,
    schemaId: text(root["$id"], "$id"),
    rtInfo: copyInfo(root["rtInfo"]),
    branches: [
      ...fields.map((field, index) => encodeField(field, index)),
      ...runes.map((rune, index) => encodeRune(rune, index))
    ]
  };
  if (Object.hasOwn(root, "version")) {
    encoded["definitionVersion"] = uint32(root["version"], "version");
  }
  if (Object.hasOwn(root, "lang")) {
    encoded["definitionLang"] = text(root["lang"], "lang");
  }
  const size = measureDefinitionRecord(encoded);
  if (size.depth > DEFINITION_WRAPPER_DEPTH || size.records > maximumDefinitionRecords()
    || size.utf8Bytes > DEFAULT_PROCESSING_LIMITS.maxStringCodeUnits) {
    throw new ContractError("LIMIT", "Encoded definition exceeds the wrapper budget.");
  }
  assertCore(definition);
  return encoded;
}

function readSlot(record: Record<string, unknown>, label: string): {
  kind: "string" | "number" | "boolean";
  value: string | number | boolean;
} {
  const kind = text(record["valueKind"], `${label}.valueKind`);
  if (kind !== "string" && kind !== "number" && kind !== "boolean") {
    throw new ContractError("INVALID_VALUE", `${label}.valueKind must be string, number, or boolean.`);
  }
  const slots = ["stringValue", "numberValue", "booleanValue"],
    present = slots.filter((slot) => Object.hasOwn(record, slot));
  if (present.length !== 1 || present[0] !== valueSlot(kind)) {
    throw new ContractError("INVALID_VALUE", `${label} must have exactly the ${valueSlot(kind)} slot.`);
  }
  const slot = valueSlot(kind);
  if (kind === "string") {
    return {kind, value: text(record[slot], `${label}.${slot}`)};
  }
  if (kind === "boolean") {
    return {kind, value: flag(record[slot], `${label}.${slot}`)};
  }
  return {kind, value: finiteNumber(record[slot], `${label}.${slot}`)};
}

function structuralKeys(record: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const structural = new Set(["stave", "rune", "branches", "rtInfo", ...allowed]);
  for (const key of Object.keys(record)) {
    if (!structural.has(key)) {
      throw new ContractError("UNKNOWN_MEMBER", `${label}.${key} is not a definition field.`);
    }
  }
}

function decodeConstraintValue(record: Record<string, unknown>, label: string): ReturnType<typeof readSlot> {
  structuralKeys(record, dataKeys("ConstraintValue"), label);
  if (record["rune"] !== runeNamed("ConstraintValue").id) {
    throw new ContractError("MALFORMED", `${label} must be a ConstraintValue.`);
  }
  return readSlot(record, label);
}

function decodeConstraint(record: Record<string, unknown>, index: number): [string, unknown] {
  const label = `constraint[${index}]`;
  structuralKeys(record, dataKeys("FieldConstraint"), label);
  if (record["rune"] !== runeNamed("FieldConstraint").id) {
    throw new ContractError("MALFORMED", `${label} must be a FieldConstraint.`);
  }
  const keyword = text(record["keyword"], `${label}.keyword`),
    values = children(record, label);
  indexed(values, label);
  if (keyword === "enum") {
    if (values.length === 0 || values.length > RUNESET_LIMITS.maxEnumValues) {
      throw new ContractError("LIMIT", `${label}.enum has an invalid number of values.`);
    }
    return [keyword, values.map((value, valueIndex) => decodeConstraintValue(value, `${label}[${valueIndex}]`).value)];
  }
  if (values.length !== 1) {
    throw new ContractError("INVALID_VALUE", `${label} must have one value.`);
  }
  const slot = decodeConstraintValue(values[0] ?? {}, `${label}[0]`);
  if (keyword === "uniqueItems") {
    if (slot.kind !== "boolean") {
      throw new ContractError("INVALID_VALUE", `${label}.uniqueItems must be boolean.`);
    }
    return [keyword, slot.value];
  }
  if (keyword === "const") {
    return [keyword, slot.value];
  }
  if (!NUMERIC_KEYWORDS.has(keyword) || slot.kind !== "number") {
    throw new ContractError("INVALID_VALUE", `${label} keyword ${keyword} does not match its value.`);
  }
  if (keyword === "multipleOf") {
    if (typeof slot.value !== "number" || slot.value <= 0) {
      throw new ContractError("INVALID_VALUE", `${label}.multipleOf must be greater than zero.`);
    }
  }
  if (INTEGER_KEYWORDS.has(keyword) && (typeof slot.value !== "number" || !Number.isInteger(slot.value) || slot.value < 0)) {
    throw new ContractError("INVALID_VALUE", `${label}.${keyword} must be a non-negative integer.`);
  }
  return [keyword, slot.value];
}

function decodeField(record: Record<string, unknown>, index: number): Record<string, unknown> {
  const label = `fields[${index}]`;
  structuralKeys(record, dataKeys("FieldDefinition"), label);
  if (record["rune"] !== runeNamed("FieldDefinition").id) {
    throw new ContractError("MALFORMED", `${label} must be a FieldDefinition.`);
  }
  const field: Record<string, unknown> = {
    id: uint32(record["fieldId"], `${label}.fieldId`),
    key: text(record["fieldKey"], `${label}.fieldKey`),
    type: text(record["fieldType"], `${label}.fieldType`)
  };
  if (Object.hasOwn(record, "fieldRequired")) {
    field["required"] = flag(record["fieldRequired"], `${label}.fieldRequired`);
  }
  const branches = children(record, label);
  indexed(branches, label);
  const marked = presentFlag(record, "constraintPresent", label);
  if (branches.length > 0 && !marked) {
    throw new ContractError("INVALID_VALUE", `${label} constraints require constraintPresent.`);
  }
  if (marked) {
    const constraint: Record<string, unknown> = {};
    for (const [keywordIndex, branch] of branches.entries()) {
      const [keyword, value] = decodeConstraint(branch, keywordIndex);
      if (Object.hasOwn(constraint, keyword)) {
        throw new ContractError("DUPLICATE_ID", `${label} repeats constraint ${keyword}.`);
      }
      constraint[keyword] = value;
    }
    field["constraint"] = constraint;
  }
  return field;
}

function decodeProperty(record: Record<string, unknown>, index: number): [string, string | number | boolean] {
  const label = `props[${index}]`;
  structuralKeys(record, dataKeys("RuneProperty"), label);
  if (record["rune"] !== runeNamed("RuneProperty").id) {
    throw new ContractError("MALFORMED", `${label} must be a RuneProperty.`);
  }
  const key = text(record["propertyKey"], `${label}.propertyKey`);
  return [key, readSlot(record, label).value];
}

function decodeProperties(record: Record<string, unknown>, label: string): Record<string, string | number | boolean> | undefined {
  const branches = children(record, label);
  indexed(branches, label);
  const marked = presentFlag(record, "propsPresent", label);
  if (branches.length > 0 && !marked) {
    throw new ContractError("INVALID_VALUE", `${label} properties require propsPresent.`);
  }
  if (!marked) {
    return undefined;
  }
  const props: Record<string, string | number | boolean> = {};
  for (const [propIndex, branch] of branches.entries()) {
    const [key, value] = decodeProperty(branch, propIndex);
    if (Object.hasOwn(props, key)) {
      throw new ContractError("DUPLICATE_ID", `${label} repeats property ${key}.`);
    }
    props[key] = value;
  }
  return props;
}

function decodeRune(record: Record<string, unknown>, index: number): Record<string, unknown> {
  const label = `runes[${index}]`;
  structuralKeys(record, dataKeys("RuneDefinition"), label);
  if (record["rune"] !== runeNamed("RuneDefinition").id) {
    throw new ContractError("MALFORMED", `${label} must be a RuneDefinition.`);
  }
  const rune: Record<string, unknown> = {
      id: uint32(record["runeId"], `${label}.runeId`),
      name: text(record["runeName"], `${label}.runeName`)
    },
    lists: ReadonlyArray<readonly [string, string, number, number, number]> = [
      ["fieldIds", "fields", 2, RUNESET_LIMITS.fieldIdSlots - 1, RUNESET_LIMITS.maxFields],
      ["parentIds", "parentIds", 0, RUNESET_LIMITS.runeIdSlots - 1, RUNESET_LIMITS.runeIdSlots],
      ["childIds", "childIds", 1, RUNESET_LIMITS.runeIdSlots - 1, RUNESET_LIMITS.maxRunes],
      ["extendIds", "extendIds", 1, RUNESET_LIMITS.runeIdSlots - 1, RUNESET_LIMITS.maxBases]
    ];
  for (const [source, target, minimum, maximum, count] of lists) {
    if (Object.hasOwn(record, source)) {
      rune[target] = idList(record[source], `${label}.${source}`, minimum, maximum, count);
    }
  }
  if (Object.hasOwn(record, "minCount")) {
    rune["minCount"] = uint32(record["minCount"], `${label}.minCount`);
  }
  if (Object.hasOwn(record, "maxCount")) {
    rune["maxCount"] = uint32(record["maxCount"], `${label}.maxCount`);
  }
  if (Object.hasOwn(record, "childKeys")) {
    const mode = text(record["childKeys"], `${label}.childKeys`);
    if (mode !== "named" && mode !== "indexed") {
      throw new ContractError("INVALID_VALUE", `${label}.childKeys must be named or indexed.`);
    }
    rune["childKeys"] = mode;
  }
  if (Object.hasOwn(record, "dataInfo")) {
    rune["dataInfo"] = flag(record["dataInfo"], `${label}.dataInfo`);
  }
  const props = decodeProperties(record, label);
  if (props) {
    rune["props"] = props;
  }
  return rune;
}

function reconstruct(value: unknown): RuneSetJD {
  const root = readRecord(value, "RuneSetDefinition");
  if (root["rune"] !== runeNamed("RuneSetDefinition").id) {
    throw new ContractError("MALFORMED", "The record must be a RuneSetDefinition.");
  }
  if (!isStave(text(root["stave"], "stave"))) {
    throw new ContractError("MALFORMED", "RuneSetDefinition stave is not a key.");
  }
  const fieldKeys = idRegistry.definition.fields
    .filter((field) => field.runes.some((owner) => owner === "RuneSetDefinition"))
    .map((field) => field.key);
  structuralKeys(root, fieldKeys, "RuneSetDefinition");
  const branches = children(root, "RuneSetDefinition"),
    staves = new Set<string>();
  for (const branch of branches) {
    const stave = text(branch["stave"], "stave");
    if (!isStave(stave) || staves.has(stave)) {
      throw new ContractError("MALFORMED", `Child stave ${stave} is missing or repeated.`);
    }
    staves.add(stave);
  }
  const definition: RuneSetJD = {
    $id: text(root["schemaId"], "schemaId"),
    rtInfo: copyInfo(root["rtInfo"]),
    fields: branches
      .filter((branch) => branch["rune"] === runeNamed("FieldDefinition").id)
      .map((branch, index) => <RuneSetJD["fields"][number]>decodeField(branch, index)),
    runes: branches
      .filter((branch) => branch["rune"] === runeNamed("RuneDefinition").id)
      .map((branch, index) => <RuneSetJD["runes"][number]>decodeRune(branch, index))
  };
  for (const branch of branches) {
    const id = branch["rune"];
    if (id !== runeNamed("FieldDefinition").id && id !== runeNamed("RuneDefinition").id) {
      throw new ContractError("MALFORMED", "RuneSetDefinition has a child of the wrong rune.");
    }
  }
  if (Object.hasOwn(root, "definitionVersion")) {
    definition.version = uint32(root["definitionVersion"], "definitionVersion");
  }
  if (Object.hasOwn(root, "definitionLang")) {
    definition.lang = text(root["definitionLang"], "definitionLang");
  }
  const size = measureDefinitionRecord(<RuneDataJD>value);
  if (size.depth > DEFINITION_WRAPPER_DEPTH || size.records > maximumDefinitionRecords()) {
    throw new ContractError("LIMIT", "Definition record exceeds the wrapper budget.");
  }
  return definition;
}

/** Decode a RuneSetDefinition record and validate the reconstructed portable definition through core. */
export function decodeRuneSet(record: RuneDataJD): Result<RuneSetJD, ContractError> {
  try {
    const definition = reconstruct(record);
    assertCore(definition);
    return resultOk(definition);
  } catch (error) {
    return resultError(error instanceof ContractError
      ? error
      : new ContractError("MALFORMED", error instanceof Error ? error.message : "Cannot decode RuneSet definition."));
  }
}
