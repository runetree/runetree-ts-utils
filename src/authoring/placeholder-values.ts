// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {RuneFieldType, type FieldConstraint, type JDPrimitive, type JDValue} from "runetree";
import {ContractError} from "../shared/error.js";

const PLACEHOLDER_TEXT = "_placeholder",
  UUID_NIL = "00000000-0000-0000-0000-000000000000",
  UUID_V7_SAMPLE = "017f22e2-79b0-7cc3-98c4-dc0c0c07398f",
  DATE_EPOCH = "1970-01-01",
  INT32_MIN = -2147483648,
  INT32_MAX = 2147483647,
  UINT32_MAX = 0xffffffff,
  TIMESTAMP_MS_LIMIT = 8640000000000000,
  LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

interface NumericRange {
  min: number;
  max: number;
  integer: boolean;
}

interface NumericBounds {
  low: number;
  lowExcl: boolean;
  high: number;
  highExcl: boolean;
}

export interface PlaceholderFieldSpec {
  readonly key: string;
  readonly type: string;
  readonly constraint?: FieldConstraint | undefined;
}

const NUMERIC_RANGES: Record<string, NumericRange> = {
  [RuneFieldType.NUMBER]: {min: -Infinity, max: Infinity, integer: false},
  [RuneFieldType.INT32]: {min: INT32_MIN, max: INT32_MAX, integer: true},
  [RuneFieldType.UINT32]: {min: 0, max: UINT32_MAX, integer: true},
  [RuneFieldType.SAFE_INT]: {min: Number.MIN_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER, integer: true},
  [RuneFieldType.TIMESTAMP_MS]: {min: -TIMESTAMP_MS_LIMIT, max: TIMESTAMP_MS_LIMIT, integer: true},
  [RuneFieldType.ENUM_INT]: {min: Number.MIN_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER, integer: true}
};

function fieldContextLabel(field: PlaceholderFieldSpec, runeName?: string): string {
  return runeName
    ? `field '${field.key}' (type '${field.type}') on rune '${runeName}'`
    : `field '${field.key}' (type '${field.type}')`;
}

function gcd(left: number, right: number): number {
  let a = Math.abs(left),
    b = Math.abs(right);
  while (b !== 0) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a;
}

function fractionalDigits(value: number): number {
  if (!Number.isFinite(value) || Number.isInteger(value)) {
    return 0;
  }
  const text = String(value),
    dot = text.indexOf(".");
  if (dot < 0 || text.includes("e")) {
    return 0;
  }
  return text.length - dot - 1;
}

function padStringByPosition(prefix: string, targetLength: number): string {
  if (prefix.length >= targetLength) {
    return prefix.slice(0, targetLength);
  }
  let output = prefix;
  for (let index = prefix.length; index < targetLength; index += 1) {
    output += String(index % 10);
  }
  return output;
}

function chooseStringValue(constraint: FieldConstraint | undefined, maxStringCodeUnits: number, label: string): string {
  const minLength = constraint?.minLength ?? 0,
    maxLength = constraint?.maxLength;
  if (minLength > maxStringCodeUnits) {
    throw new ContractError("LIMIT", `Minimum length ${minLength} for ${label} exceeds string limit ${maxStringCodeUnits}.`);
  }
  if (maxLength === 0) {
    return "";
  }
  if (maxLength !== undefined && maxLength < PLACEHOLDER_TEXT.length) {
    return padStringByPosition("_", Math.max(minLength, 1));
  }
  if (minLength > PLACEHOLDER_TEXT.length) {
    return padStringByPosition(PLACEHOLDER_TEXT, minLength);
  }
  return PLACEHOLDER_TEXT;
}

function chooseHexValue(constraint: FieldConstraint | undefined, maxStringCodeUnits: number, label: string): string {
  const minLength = constraint?.minLength ?? 0,
    maxLength = constraint?.maxLength;
  let targetLength: number;
  if (minLength === 0) {
    targetLength = maxLength !== undefined && maxLength < 2 ? 0 : 2;
  } else {
    targetLength = minLength % 2 === 0 ? minLength : minLength + 1;
  }
  if (maxLength !== undefined && targetLength > maxLength) {
    throw new ContractError("INVALID_VALUE",
      `No placeholder value satisfies ${label}: hex strings must have even length within ${minLength}–${maxLength}.`);
  }
  if (targetLength > maxStringCodeUnits) {
    throw new ContractError("LIMIT", `Minimum length ${targetLength} for ${label} exceeds string limit ${maxStringCodeUnits}.`);
  }
  return "0".repeat(targetLength);
}

function chooseBase64UrlValue(constraint: FieldConstraint | undefined, maxStringCodeUnits: number, label: string): string {
  const minLength = constraint?.minLength ?? 0,
    maxLength = constraint?.maxLength;
  let targetLength: number;
  if (minLength === 0) {
    targetLength = maxLength !== undefined && maxLength < 2 ? 0 : 2;
  } else {
    targetLength = minLength % 4 === 1 ? minLength + 1 : minLength;
  }
  if (maxLength !== undefined && targetLength > maxLength) {
    throw new ContractError("INVALID_VALUE",
      `No placeholder value satisfies ${label}: base64url strings cannot have length 1 (mod 4) within ${minLength}–${maxLength}.`);
  }
  if (targetLength > maxStringCodeUnits) {
    throw new ContractError("LIMIT", `Minimum length ${targetLength} for ${label} exceeds string limit ${maxStringCodeUnits}.`);
  }
  return "A".repeat(targetLength);
}

function computeNumericBounds(range: NumericRange, constraint?: FieldConstraint): NumericBounds {
  let low = range.min,
    lowExcl = false,
    high = range.max,
    highExcl = false;
  if (constraint?.minimum !== undefined && constraint.minimum > low) {
    low = constraint.minimum;
    lowExcl = false;
  }
  if (constraint?.exclusiveMinimum !== undefined
    && (constraint.exclusiveMinimum > low || (constraint.exclusiveMinimum === low && !lowExcl))) {
    low = constraint.exclusiveMinimum;
    lowExcl = true;
  }
  if (constraint?.maximum !== undefined && constraint.maximum < high) {
    high = constraint.maximum;
    highExcl = false;
  }
  if (constraint?.exclusiveMaximum !== undefined
    && (constraint.exclusiveMaximum < high || (constraint.exclusiveMaximum === high && !highExcl))) {
    high = constraint.exclusiveMaximum;
    highExcl = true;
  }
  return {low, lowExcl, high, highExcl};
}

function pickIntegerMultiple(intLow: number, intHigh: number, step: number, scale: number, label: string): number {
  const safeMax = Math.floor(Number.MAX_SAFE_INTEGER / scale),
    low = Math.max(intLow, -safeMax),
    high = Math.min(intHigh, safeMax);
  let kLow = Math.ceil(low / step),
    kHigh = Math.floor(high / step);
  while (kLow * step < low) {
    kLow += 1;
  }
  while (kHigh * step > high) {
    kHigh -= 1;
  }
  if (kLow > kHigh) {
    throw new ContractError("INVALID_VALUE", `No placeholder value satisfies ${label}: no integer multiple fits the bounds.`);
  }
  let chosenK: number;
  if (kLow <= 0 && kHigh >= 0) {
    chosenK = 0;
  } else {
    chosenK = kLow > 0 ? kLow : kHigh;
  }
  const value = chosenK * step;
  return value === 0 ? 0 : value;
}

function chooseIntegerValue(bounds: NumericBounds, multipleOf: number | undefined, label: string): number {
  const intLow = bounds.lowExcl ? Math.floor(bounds.low) + 1 : Math.ceil(bounds.low),
    intHigh = bounds.highExcl ? Math.ceil(bounds.high) - 1 : Math.floor(bounds.high);
  if (intLow > intHigh) {
    throw new ContractError("INVALID_VALUE", `No placeholder value satisfies ${label}: no integer lies within the declared bounds.`);
  }
  if (multipleOf === undefined) {
    if (intLow <= 0 && intHigh >= 0) {
      return 0;
    }
    const clamped = intLow > 0 ? intLow : intHigh;
    return clamped === 0 ? 0 : clamped;
  }
  const digits = fractionalDigits(multipleOf),
    scale = 10 ** digits,
    scaledDivisor = Math.round(multipleOf * scale);
  if (!Number.isSafeInteger(scaledDivisor) || scaledDivisor <= 0) {
    throw new ContractError("INVALID_VALUE", `No placeholder value satisfies ${label}: unsupported multipleOf ${multipleOf}.`);
  }
  const step = scaledDivisor / gcd(scaledDivisor, scale);
  return pickIntegerMultiple(intLow, intHigh, step, scale, label);
}

function satisfiesBounds(value: number, bounds: NumericBounds): boolean {
  const aboveLow = bounds.lowExcl ? value > bounds.low : value >= bounds.low,
    belowHigh = bounds.highExcl ? value < bounds.high : value <= bounds.high;
  return Number.isFinite(value) && aboveLow && belowHigh;
}

function chooseContinuousMultiple(bounds: NumericBounds, multipleOf: number, label: string): number {
  const digits = fractionalDigits(multipleOf),
    scale = 10 ** digits,
    scaledDivisor = Math.round(multipleOf * scale);
  if (!Number.isSafeInteger(scaledDivisor) || scaledDivisor <= 0) {
    throw new ContractError("INVALID_VALUE", `No placeholder value satisfies ${label}: unsupported multipleOf ${multipleOf}.`);
  }
  const maxAbsK = Math.floor(Number.MAX_SAFE_INTEGER / scaledDivisor),
    toValue = (k: number): number => {
      const result = (k * scaledDivisor) / scale;
      return result === 0 ? 0 : result;
    },
    lowerOnly: NumericBounds = {low: bounds.low, lowExcl: bounds.lowExcl, high: Infinity, highExcl: false},
    upperOnly: NumericBounds = {low: -Infinity, lowExcl: false, high: bounds.high, highExcl: bounds.highExcl};
  let kLow = bounds.low === -Infinity ? -maxAbsK : Math.max(-maxAbsK, Math.floor((bounds.low * scale) / scaledDivisor) - 1),
    kHigh = bounds.high === Infinity ? maxAbsK : Math.min(maxAbsK, Math.ceil((bounds.high * scale) / scaledDivisor) + 1);
  while (kLow <= kHigh && !satisfiesBounds(toValue(kLow), lowerOnly)) {
    kLow += 1;
  }
  while (kHigh >= kLow && !satisfiesBounds(toValue(kHigh), upperOnly)) {
    kHigh -= 1;
  }
  if (kLow > kHigh) {
    throw new ContractError("INVALID_VALUE",
      `No placeholder value satisfies ${label}: no multiple of ${multipleOf} lies within the declared bounds.`);
  }
  let chosenK: number;
  if (kLow <= 0 && kHigh >= 0) {
    chosenK = 0;
  } else {
    chosenK = kLow > 0 ? kLow : kHigh;
  }
  return toValue(chosenK);
}

function continuousCandidates(bounds: NumericBounds): number[] {
  const candidates: number[] = [];
  if (bounds.low > 0 || (bounds.low === 0 && bounds.lowExcl)) {
    if (!bounds.lowExcl) {
      candidates.push(bounds.low);
    } else {
      candidates.push(Math.floor(bounds.low) + 1);
      if (Number.isFinite(bounds.high)) {
        candidates.push(bounds.low + (bounds.high - bounds.low) / 2);
        if (!bounds.highExcl) {
          candidates.push(bounds.high);
        }
      } else {
        candidates.push(bounds.low + Math.max(1, Math.abs(bounds.low) * Number.EPSILON * 2));
      }
    }
    return candidates;
  }
  if (!bounds.highExcl) {
    candidates.push(bounds.high);
    return candidates;
  }
  candidates.push(Math.ceil(bounds.high) - 1);
  if (Number.isFinite(bounds.low)) {
    candidates.push(bounds.low + (bounds.high - bounds.low) / 2);
    if (!bounds.lowExcl) {
      candidates.push(bounds.low);
    }
  } else {
    candidates.push(bounds.high - Math.max(1, Math.abs(bounds.high) * Number.EPSILON * 2));
  }
  return candidates;
}

function chooseContinuousValue(bounds: NumericBounds, multipleOf: number | undefined, label: string): number {
  if (multipleOf !== undefined) {
    return chooseContinuousMultiple(bounds, multipleOf, label);
  }
  if (satisfiesBounds(0, bounds)) {
    return 0;
  }
  for (const candidate of continuousCandidates(bounds)) {
    if (satisfiesBounds(candidate, bounds)) {
      return candidate === 0 ? 0 : candidate;
    }
  }
  throw new ContractError("INVALID_VALUE", `No placeholder value satisfies ${label}: no finite number fits the declared bounds.`);
}

function validCollectionChoices(type: string, choices: JDPrimitive[]): JDPrimitive[] {
  if (type === RuneFieldType.STRING_ARRAY || type === RuneFieldType.STRING_RECORD) {
    return choices.filter((choice): choice is string => typeof choice === "string" && !LONE_SURROGATE.test(choice));
  }
  if (type === RuneFieldType.SAFE_INT_ARRAY || type === RuneFieldType.SAFE_INT_RECORD) {
    return choices.filter((choice): choice is number => typeof choice === "number" && Number.isSafeInteger(choice));
  }
  return choices.filter((choice): choice is number => typeof choice === "number" && Number.isFinite(choice));
}

function chooseEnumArray(type: string, choices: JDPrimitive[], count: number, unique: boolean, label: string): JDPrimitive[] {
  const valid = validCollectionChoices(type, choices),
    first = valid[0];
  if (first === undefined) {
    throw new ContractError("INVALID_VALUE", `No placeholder value satisfies ${label}: no valid enum element is available.`);
  }
  if (!unique) {
    return Array.from({length: count}, () => first);
  }
  const seen = new Set<string>(),
    distinct: JDPrimitive[] = [];
  for (const item of valid) {
    const key = JSON.stringify(item);
    if (!seen.has(key)) {
      seen.add(key);
      distinct.push(item);
    }
  }
  if (distinct.length < count) {
    throw new ContractError("INVALID_VALUE",
      `No placeholder value satisfies ${label}: requires ${count} unique enum items but only ${distinct.length} exist.`);
  }
  return distinct.slice(0, count);
}

function chooseArrayValue(type: string, constraint: FieldConstraint | undefined, maxEntries: number, label: string): JDValue {
  const count = constraint?.minItems ?? 0,
    unique = constraint?.uniqueItems === true;
  if (count > maxEntries) {
    throw new ContractError("LIMIT", `Minimum items ${count} for ${label} exceeds collection limit ${maxEntries}.`);
  }
  if (count === 0) {
    return [];
  }
  if (constraint?.enum !== undefined) {
    return chooseEnumArray(type, constraint.enum, count, unique, label);
  }
  if (type === RuneFieldType.BOOLEAN_ARRAY) {
    if (unique && count > 2) {
      throw new ContractError("INVALID_VALUE",
        `No placeholder value satisfies ${label}: unique boolean arrays can hold at most 2 items.`);
    }
    return unique ? [false, true].slice(0, count) : Array.from({length: count}, () => false);
  }
  if (type === RuneFieldType.STRING_ARRAY) {
    if (!unique) {
      return Array.from({length: count}, () => PLACEHOLDER_TEXT);
    }
    return count === 1 ? [PLACEHOLDER_TEXT] : Array.from({length: count}, (_entry, index) => `${PLACEHOLDER_TEXT}_${index + 1}`);
  }
  return unique ? Array.from({length: count}, (_entry, index) => index) : Array.from({length: count}, () => 0);
}

function chooseObjectValue(type: string, constraint: FieldConstraint | undefined, maxEntries: number, label: string): JDValue {
  const count = constraint?.minProperties ?? 0;
  if (count > maxEntries) {
    throw new ContractError("LIMIT", `Minimum properties ${count} for ${label} exceeds collection limit ${maxEntries}.`);
  }
  if (count === 0) {
    return {};
  }
  let memberValue: JDPrimitive;
  if (constraint?.enum !== undefined) {
    const first = validCollectionChoices(type, constraint.enum)[0];
    if (first === undefined) {
      throw new ContractError("INVALID_VALUE", `No placeholder value satisfies ${label}: no valid enum property value is available.`);
    }
    memberValue = first;
  } else if (type === RuneFieldType.BOOLEAN_RECORD) {
    memberValue = false;
  } else if (type === RuneFieldType.STRING_RECORD) {
    memberValue = PLACEHOLDER_TEXT;
  } else {
    memberValue = 0;
  }
  const result: Record<string, JDValue> = {};
  for (let index = 1; index <= count; index += 1) {
    result[`key_${index}`] = memberValue;
  }
  return result;
}

function chooseScalarDefault(field: PlaceholderFieldSpec, maxStringCodeUnits: number, label: string): JDValue {
  const numericRange = NUMERIC_RANGES[field.type];
  if (numericRange) {
    const bounds = computeNumericBounds(numericRange, field.constraint);
    return numericRange.integer
      ? chooseIntegerValue(bounds, field.constraint?.multipleOf, label)
      : chooseContinuousValue(bounds, field.constraint?.multipleOf, label);
  }
  switch (field.type) {
    case RuneFieldType.STRING:
      return chooseStringValue(field.constraint, maxStringCodeUnits, label);
    case RuneFieldType.BOOLEAN:
      return false;
    case RuneFieldType.DATE:
      return DATE_EPOCH;
    case RuneFieldType.UUID:
      return UUID_NIL;
    case RuneFieldType.UUID_V7:
      return UUID_V7_SAMPLE;
    case RuneFieldType.HEX:
      return chooseHexValue(field.constraint, maxStringCodeUnits, label);
    case RuneFieldType.BASE64URL:
      return chooseBase64UrlValue(field.constraint, maxStringCodeUnits, label);
    case RuneFieldType.VEC2:
      return [0, 0];
    case RuneFieldType.VEC3:
      return [0, 0, 0];
    case RuneFieldType.VEC4:
      return [0, 0, 0, 0];
    default:
      throw new ContractError("UNSUPPORTED", `Unsupported field type '${field.type}' for ${label}.`);
  }
}

export function generateFieldValue(field: PlaceholderFieldSpec, validate: (value: JDValue) => boolean,
  maxStringCodeUnits: number, maxCollectionEntries: number, runeName?: string): JDValue {
  const label = fieldContextLabel(field, runeName),
    constraint = field.constraint,
    isCollection = field.type.startsWith("ary-") || field.type.startsWith("obj-");
  let candidate: JDValue;
  if (isCollection) {
    candidate = field.type.startsWith("ary-")
      ? chooseArrayValue(field.type, constraint, maxCollectionEntries, label)
      : chooseObjectValue(field.type, constraint, maxCollectionEntries, label);
  } else if (constraint && Object.hasOwn(constraint, "const") && constraint.const !== undefined) {
    candidate = constraint.const;
  } else if (constraint?.enum !== undefined) {
    const match = constraint.enum.find((choice) => validate(choice));
    if (match === undefined) {
      throw new ContractError("INVALID_VALUE", `No placeholder value satisfies ${label}: no enum choice passes validation.`);
    }
    candidate = match;
  } else {
    candidate = chooseScalarDefault(field, maxStringCodeUnits, label);
  }
  if (!validate(candidate)) {
    throw new ContractError("INVALID_VALUE", `No placeholder value satisfies ${label}.`);
  }
  return candidate;
}
