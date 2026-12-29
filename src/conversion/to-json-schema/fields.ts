// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {RuneFieldType, type FieldConstraint, type IRuneField} from "runetree";
import {ContractError} from "../../shared/error.js";
import {EMITTED_PATTERNS, RESERVED_RECORD_KEYS} from "./patterns.js";
import type {JsonSchemaLoss} from "./types.js";

const INT32_MIN = -2147483648,
  INT32_MAX = 2147483647,
  UINT32_MAX = 4294967295,
  TIMESTAMP_MS_LIMIT = 8640000000000000,
  SAFE_INT_MIN = -9007199254740991,
  SAFE_INT_MAX = 9007199254740991;

interface NumericSpec {
  readonly schemaType: "number" | "integer";
  readonly min?: number;
  readonly max?: number;
}

const NUMERIC_SPECS: Record<string, NumericSpec> = {
  [RuneFieldType.NUMBER]: {schemaType: "number"},
  [RuneFieldType.INT32]: {schemaType: "integer", min: INT32_MIN, max: INT32_MAX},
  [RuneFieldType.UINT32]: {schemaType: "integer", min: 0, max: UINT32_MAX},
  [RuneFieldType.SAFE_INT]: {schemaType: "integer", min: SAFE_INT_MIN, max: SAFE_INT_MAX},
  [RuneFieldType.ENUM_INT]: {schemaType: "integer"},
  [RuneFieldType.TIMESTAMP_MS]: {schemaType: "integer", min: -TIMESTAMP_MS_LIMIT, max: TIMESTAMP_MS_LIMIT}
};

function applyLowerBound(schema: Record<string, unknown>, baseMin: number | undefined, constraint?: FieldConstraint): void {
  const userMin = constraint?.minimum,
    userExclMin = constraint?.exclusiveMinimum;
  let effectiveMin = baseMin;
  if (userMin !== undefined) {
    effectiveMin = effectiveMin === undefined ? userMin : Math.max(effectiveMin, userMin);
  }
  if (userExclMin !== undefined && (effectiveMin === undefined || userExclMin >= effectiveMin)) {
    schema["exclusiveMinimum"] = userExclMin;
  } else if (effectiveMin !== undefined) {
    schema["minimum"] = effectiveMin;
  }
}

function applyUpperBound(schema: Record<string, unknown>, baseMax: number | undefined, constraint?: FieldConstraint): void {
  const userMax = constraint?.maximum,
    userExclMax = constraint?.exclusiveMaximum;
  let effectiveMax = baseMax;
  if (userMax !== undefined) {
    effectiveMax = effectiveMax === undefined ? userMax : Math.min(effectiveMax, userMax);
  }
  if (userExclMax !== undefined && (effectiveMax === undefined || userExclMax <= effectiveMax)) {
    schema["exclusiveMaximum"] = userExclMax;
  } else if (effectiveMax !== undefined) {
    schema["maximum"] = effectiveMax;
  }
}

function applyNumericConstraints(schema: Record<string, unknown>, spec: NumericSpec, constraint?: FieldConstraint): void {
  applyLowerBound(schema, spec.min, constraint);
  applyUpperBound(schema, spec.max, constraint);
  if (constraint?.multipleOf !== undefined) {
    schema["multipleOf"] = constraint.multipleOf;
  }
  if (constraint && Object.hasOwn(constraint, "const") && constraint.const !== undefined) {
    schema["const"] = constraint.const;
  }
  if (constraint?.enum !== undefined) {
    schema["enum"] = [...constraint.enum];
  }
}

function applyStringLengthBounds(schema: Record<string, unknown>, constraint: FieldConstraint | undefined,
  fixedLength?: number): void {
  let minLength = fixedLength,
    maxLength = fixedLength;
  if (constraint?.minLength !== undefined) {
    minLength = minLength === undefined ? constraint.minLength : Math.max(minLength, constraint.minLength);
  }
  if (constraint?.maxLength !== undefined) {
    maxLength = maxLength === undefined ? constraint.maxLength : Math.min(maxLength, constraint.maxLength);
  }
  if (minLength !== undefined) {
    schema["minLength"] = minLength;
  }
  if (maxLength !== undefined) {
    schema["maxLength"] = maxLength;
  }
}

function applyScalarChoices(schema: Record<string, unknown>, constraint?: FieldConstraint): void {
  if (constraint && Object.hasOwn(constraint, "const") && constraint.const !== undefined) {
    schema["const"] = constraint.const;
  }
  if (constraint?.enum !== undefined) {
    schema["enum"] = [...constraint.enum];
  }
}

function mapStringField(field: IRuneField, fieldPointer: string, lossy: JsonSchemaLoss[]): Record<string, unknown> {
  const schema: Record<string, unknown> = {type: "string"},
    constraint = field.constraint;
  switch (field.type) {
    case RuneFieldType.STRING:
      applyStringLengthBounds(schema, constraint);
      break;
    case RuneFieldType.DATE:
      schema["format"] = "date";
      schema["pattern"] = EMITTED_PATTERNS.date;
      applyStringLengthBounds(schema, constraint, 10);
      lossy.push({
        code: "DATE_CALENDAR",
        path: fieldPointer,
        message: "JSON Schema checks YYYY-MM-DD shape only; calendar month lengths and leap years require RuneTree."
      });
      break;
    case RuneFieldType.UUID:
      schema["pattern"] = EMITTED_PATTERNS.uuid;
      applyStringLengthBounds(schema, constraint, 36);
      break;
    case RuneFieldType.UUID_V7:
      schema["pattern"] = EMITTED_PATTERNS.uuidV7;
      applyStringLengthBounds(schema, constraint, 36);
      break;
    case RuneFieldType.HEX:
      schema["pattern"] = EMITTED_PATTERNS.hex;
      applyStringLengthBounds(schema, constraint);
      break;
    case RuneFieldType.BASE64URL:
      schema["pattern"] = EMITTED_PATTERNS.base64url;
      applyStringLengthBounds(schema, constraint);
      break;
    default:
      throw new ContractError("UNSUPPORTED", `Unsupported string field type '${field.type}' for field '${field.key}'.`);
  }
  applyScalarChoices(schema, constraint);
  return schema;
}

function collectionItemSchema(fieldType: string): Record<string, unknown> {
  if (fieldType.endsWith("-bool")) {
    return {type: "boolean"};
  }
  if (fieldType.endsWith("-str")) {
    return {type: "string"};
  }
  if (fieldType.endsWith("-safe-int")) {
    return {type: "integer", minimum: SAFE_INT_MIN, maximum: SAFE_INT_MAX};
  }
  return {type: "number"};
}

function mapArrayField(field: IRuneField): Record<string, unknown> {
  const items = collectionItemSchema(field.type),
    constraint = field.constraint;
  if (constraint?.enum !== undefined) {
    items["enum"] = [...constraint.enum];
  }
  const schema: Record<string, unknown> = {type: "array", items};
  if (constraint?.minItems !== undefined) {
    schema["minItems"] = constraint.minItems;
  }
  if (constraint?.maxItems !== undefined) {
    schema["maxItems"] = constraint.maxItems;
  }
  if (constraint?.uniqueItems === true) {
    schema["uniqueItems"] = true;
  }
  return schema;
}

function mapObjectField(field: IRuneField): Record<string, unknown> {
  const additionalProperties = collectionItemSchema(field.type),
    constraint = field.constraint;
  if (constraint?.enum !== undefined) {
    additionalProperties["enum"] = [...constraint.enum];
  }
  const schema: Record<string, unknown> = {
    type: "object",
    additionalProperties,
    propertyNames: {not: {enum: [...RESERVED_RECORD_KEYS]}}
  };
  if (constraint?.minProperties !== undefined) {
    schema["minProperties"] = constraint.minProperties;
  }
  if (constraint?.maxProperties !== undefined) {
    schema["maxProperties"] = constraint.maxProperties;
  }
  return schema;
}

/** Map one validated RuneTree user field definition to its JSON Schema property schema. */
export function mapFieldToJsonSchema(field: IRuneField, fieldPointer: string,
  lossy: JsonSchemaLoss[]): Record<string, unknown> {
  const numericSpec = NUMERIC_SPECS[field.type];
  if (numericSpec) {
    const schema: Record<string, unknown> = {type: numericSpec.schemaType};
    applyNumericConstraints(schema, numericSpec, field.constraint);
    return schema;
  }
  if (field.type === RuneFieldType.BOOLEAN) {
    const schema: Record<string, unknown> = {type: "boolean"};
    applyScalarChoices(schema, field.constraint);
    return schema;
  }
  if (field.type === RuneFieldType.VEC2 || field.type === RuneFieldType.VEC3 || field.type === RuneFieldType.VEC4) {
    const width = Number(field.type.slice(3));
    return {type: "array", items: {type: "number"}, minItems: width, maxItems: width};
  }
  if (field.type.startsWith("ary-")) {
    return mapArrayField(field);
  }
  if (field.type.startsWith("obj-")) {
    return mapObjectField(field);
  }
  return mapStringField(field, fieldPointer, lossy);
}
