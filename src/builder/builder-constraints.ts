// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {RuneTreeErrorCode, type FieldConstraint, type JDPrimitive, type RuneFieldType} from "runetree";
import type {FieldDefinitionOptions} from "./builder-interfaces.js";
import {createValidError, isConstraintObj, ruleError} from "./builder-helpers.js";

const {isArray} = Array,
  STRING_BOUNDS = new Set(["str", "uuid", "uuid-v7", "date", "hex", "base64url"]),
  NUMERIC_BOUNDS = new Set(["numb", "int32", "uint32", "safe-int", "enum-int", "timestamp-ms"]);

export function normalizeFieldType(type: string): RuneFieldType {
  switch (type.toLowerCase()) {
    case "string": return "str";
    case "number":
    case "float": return "numb";
    case "boolean": return "bool";
    case "integer":
    case "int": return "int32";
    case "uint": return "uint32";
    default: return <RuneFieldType>type;
  }
}

type NumericOption = "minLength" | "maxLength" | "minimum" | "maximum" |
  "exclusiveMinimum" | "exclusiveMaximum" | "minItems" | "minProperties";

function copyNumericOptions(constraint: FieldConstraint, options: FieldDefinitionOptions,
  keys: readonly NumericOption[]): boolean {
  let changed = false;
  for (const key of keys) {
    if (options[key] !== undefined) {
      constraint[key] = <number>options[key];
      changed = true;
    }
  }
  return changed;
}

function applyStringBounds(constraint: FieldConstraint, options: FieldDefinitionOptions,
  type: RuneFieldType, useDefaults: boolean, fieldKey?: string): boolean {
  const declaredMin = options.min ?? constraint.minLength,
    min = declaredMin ?? (useDefaults ? 1 : undefined),
    max = options.max ?? constraint.maxLength ?? (useDefaults ? 64 : undefined);
  // Defaults are not adjusted to fit an explicit contradictory maximum.
  if (declaredMin === undefined && min !== undefined && max !== undefined && min > max) {
    throw createValidError("builder.field.length-default", {key: fieldKey ?? type, min, max},
      "RuneField." + (fieldKey ?? type));
  }
  if (min !== undefined) {
    constraint.minLength = min;
  }
  if (max !== undefined) {
    constraint.maxLength = max;
  }
  return min !== undefined || max !== undefined;
}

function applyNumericBounds(constraint: FieldConstraint, options: FieldDefinitionOptions): boolean {
  // Numeric types receive only explicit bounds, never the string 1–64 defaults.
  const min = options.min ?? constraint.minimum,
    max = options.max ?? constraint.maximum;
  if (min !== undefined) {
    constraint.minimum = min;
  }
  if (max !== undefined) {
    constraint.maximum = max;
  }
  return min !== undefined || max !== undefined;
}

function applyChoices(constraint: FieldConstraint, options: FieldDefinitionOptions): boolean {
  let changed = false;
  if (options.enum !== undefined) {
    constraint.enum = isArray(options.enum) ? [...options.enum] : <JDPrimitive[]><unknown>options.enum;
    changed = true;
  }
  if (options.const !== undefined) {
    constraint.const = options.const;
    changed = true;
  }
  if (options.multipleOf !== undefined) {
    constraint.multipleOf = options.multipleOf;
    changed = true;
  }
  return changed;
}

function assertMinMaxSupported(options: FieldDefinitionOptions, type: RuneFieldType): void {
  if (!STRING_BOUNDS.has(type) && !NUMERIC_BOUNDS.has(type)
      && (options.min !== undefined || options.max !== undefined)) {
    throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.constraint.type", {type}, {operation: "defineRuneSet"});
  }
}

function applyCollectionBounds(constraint: FieldConstraint, options: FieldDefinitionOptions,
  type: RuneFieldType, useDefaults: boolean): boolean {
  let changed = copyNumericOptions(constraint, options, ["minItems"]);
  const maxItems = options.maxItems ?? constraint.maxItems ??
    (useDefaults && type.startsWith("ary-") ? 64 : undefined);
  if (maxItems !== undefined) {
    constraint.maxItems = maxItems;
    changed = true;
  }
  if (options.uniqueItems !== undefined) {
    constraint.uniqueItems = options.uniqueItems;
    changed = true;
  }
  changed = copyNumericOptions(constraint, options, ["minProperties"]) || changed;
  const maxProperties = options.maxProperties ?? constraint.maxProperties ??
    (useDefaults && type.startsWith("obj-") ? 64 : undefined);
  if (maxProperties !== undefined) {
    constraint.maxProperties = maxProperties;
    changed = true;
  }
  return changed;
}

/** Apply option families in their original precedence and evaluation order. */
export function compileConstraints(options: FieldDefinitionOptions, type: RuneFieldType, useDefaults: boolean,
  fieldKey?: string): FieldConstraint | undefined {
  const constraint: FieldConstraint = {};
  let hasConstraint = false;
  if (options.constraint) {
    if (!isConstraintObj(options.constraint, type)) {
      throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.constraint.type", {type}, {operation: "defineRuneSet"});
    }
    Object.assign(constraint, options.constraint);
    hasConstraint = true;
  }
  hasConstraint = copyNumericOptions(constraint, options, ["minLength", "maxLength"]) || hasConstraint;
  if (STRING_BOUNDS.has(type)) {
    hasConstraint = applyStringBounds(constraint, options, type, useDefaults, fieldKey) || hasConstraint;
  }
  hasConstraint = copyNumericOptions(constraint, options,
    ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum"]) || hasConstraint;
  if (NUMERIC_BOUNDS.has(type)) {
    hasConstraint = applyNumericBounds(constraint, options) || hasConstraint;
  }
  assertMinMaxSupported(options, type);
  hasConstraint = applyChoices(constraint, options) || hasConstraint;
  hasConstraint = applyCollectionBounds(constraint, options, type, useDefaults) || hasConstraint;
  if (hasConstraint && !isConstraintObj(constraint, type)) {
    throw ruleError(RuneTreeErrorCode.INVALID_JD, "builder.constraint.type", {type}, {operation: "defineRuneSet"});
  }
  return hasConstraint ? constraint : undefined;
}

export function compileFieldConstraints(options: FieldDefinitionOptions, type: RuneFieldType): FieldConstraint | undefined {
  return compileConstraints(options, type, false);
}
