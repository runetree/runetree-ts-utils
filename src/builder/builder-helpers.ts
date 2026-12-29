// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Local copies of private `runetree` core helpers the shorthand builder needs. Core does not export them,
// and core must not depend on runetree-utils, so the builder duplicates them (interim cross-package error
// contract, runetree-ts journal/ag.utils.buidler.move.plan.md, Section 3).
//
// Mirrors, as of runetree 0.9.4-alpha.2 (working tree of 2026-12-09, before the builder left core):
//   - src/util/error.ts:       excerpt, ruleMessage, ruleError, createValidError (message format and bounds)
//   - src/core/restrict.ts:    assertAllowedKeys, isConstraintObj (with its entry and type-compatibility checks)
//   - src/core/value-checks.ts: isFiniteNumber, isOrdinaryPrimitive, hasCodePointLength, isDataDescriptor
//   - src/util/std-funcs.ts:   jsonEqual, isPlainRecord
// Errors are instances of the public RuneTreeError, which bounds the message, path and arguments and
// freezes the context itself. test/builder/helpers-drift.test.ts fails when core's behavior moves away
// from these copies; update both in the same release window.

import {RUNESET_LIMITS, RuneTreeError, RuneTreeErrorCode, type ErrorArgs, type ErrorContext} from "runetree";

// Captured once at module load, as core does, so later tampering with Object or Array does not change the checks.
const {getOwnPropertyDescriptor, getPrototypeOf, hasOwn, keys: objectKeys} = Object,
  {isArray} = Array,
  MAX_EXCERPT_CODE_UNITS = 120;

type ErrorCode = typeof RuneTreeErrorCode[keyof typeof RuneTreeErrorCode];

/** Bounded excerpt of a caller-supplied value, as core's `excerpt`. */
export function excerpt(value: unknown, max: number = MAX_EXCERPT_CODE_UNITS): string {
  let text: string;
  try {
    text = typeof value === "string" ? value : String(value);
  } catch {
    return "[unprintable]";
  }
  if (text.length <= max) {
    return text;
  }
  // Do not split a surrogate pair.
  const end = (text.charCodeAt(max - 1) & 0xFC00) === 0xD800 ? max - 1 : max;
  return `${text.slice(0, end)}...(+${text.length - end})`;
}

const BARE_ARG = /^[\w.$/:-]+$/,
  // Control, line-separator and direction characters that JSON.stringify leaves as is.
  UNSAFE_TEXT = /[\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;

/**
 * Document text in a message: plain identifiers stay bare; anything else is quoted, with unsafe characters escaped.
 * The excerpt limit applies to the escaped text, so escaping cannot lengthen a message past its bound.
 */
function quoteText(value: string): string {
  const max = MAX_EXCERPT_CODE_UNITS, head = excerpt(value);
  if (BARE_ARG.test(head)) {
    return head;
  }
  let text = "", used = 0;
  for (const char of value.slice(0, max + 1)) {
    const escaped = JSON.stringify(char).slice(1, -1)
      .replace(UNSAFE_TEXT, (unsafe) => "\\u" + unsafe.charCodeAt(0).toString(16).padStart(4, "0"));
    if (used + char.length > max || text.length + escaped.length > max) {
      break;
    }
    text += escaped;
    used += char.length;
  }
  return `"${text}${used < value.length ? `...(+${value.length - used})` : ""}"`;
}

function formatArg(value: string | number | boolean): string {
  return typeof value === "string" ? quoteText(value) : String(value);
}

/** Compact rule message: `[runetree] <rule>[ at <path>][: name=value ...]`. */
export function ruleMessage(rule: string, args?: ErrorArgs, path?: ReadonlyArray<string | number>): string {
  const location = path && path.length > 0 ? " at " + path.map((segment) => quoteText(String(segment))).join(".") : "",
    names = args ? objectKeys(args) : [],
    values = names.length > 0
      ? ": " + names.map((name) => `${name}=${formatArg(<string | number | boolean>args?.[name])}`).join(" ") : "";
  return `[runetree] ${rule}${location}${values}`;
}

/** Rule ID, arguments and context in, a core-identical RuneTreeError out. */
export function ruleError(code: ErrorCode, rule: string, args?: ErrorArgs,
  context?: Omit<ErrorContext, "rule" | "args">, cause?: unknown): RuneTreeError {
  return new RuneTreeError(code, ruleMessage(rule, args, context?.path), {
    ...(cause !== undefined ? {cause} : {}),
    context: {...context, rule, ...(args ? {args} : {})}
  });
}

export function createValidError(rule: string, args: ErrorArgs | undefined, type: string, cause?: unknown): RuneTreeError {
  return ruleError(RuneTreeErrorCode.INVALID_JD, rule, args, {operation: "Verify", jdType: type}, cause);
}

export function assertAllowedKeys(type: string, goodKeys: readonly string[], jsObj: Readonly<Record<string, unknown>>): void {
  const otherKeys: string[] = [];
  for (const key of objectKeys(jsObj)) {
    if (!goodKeys.includes(key)) {
      otherKeys.push(key);
    }
  }
  if (otherKeys.length > 0) {
    throw createValidError("definition.keys.unknown", {keys: excerpt(otherKeys.join(","))}, type);
  }
}

type PlainRecord = Record<string, unknown>;

export function isPlainRecord(value: unknown): value is PlainRecord {
  if (value === null || typeof value !== "object") {
    return false;
  }
  const proto: unknown = getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Structural JSON equality: key order is ignored, array order is not, NaN equals NaN and -0 equals 0. */
export function jsonEqual(alpha: unknown, beta: unknown): boolean {
  if (alpha === beta) {
    return true;
  }
  if (typeof alpha === "number" && typeof beta === "number") {
    return Number.isNaN(alpha) && Number.isNaN(beta);
  }
  if (isArray(alpha)) {
    if (!isArray(beta) || alpha.length !== beta.length) {
      return false;
    }
    for (let idx = 0; idx < alpha.length; idx += 1) {
      if (!jsonEqual(alpha[idx], beta[idx])) {
        return false;
      }
    }
    return true;
  }
  if (!isPlainRecord(alpha) || !isPlainRecord(beta)) {
    return false;
  }
  const alphaKeys = objectKeys(alpha);
  if (alphaKeys.length !== objectKeys(beta).length) {
    return false;
  }
  for (const key of alphaKeys) {
    if (!hasOwn(beta, key) || !jsonEqual(alpha[key], beta[key])) {
      return false;
    }
  }
  return true;
}

/** `String.prototype.isWellFormed` (ES2024, which core also requires at runtime); utils compiles against ES2022 typings. */
const isWellFormed = (value: string): boolean => (<{isWellFormed(): boolean}><unknown>value).isWellFormed(),

  isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value),

  /** Strings must be well-formed: unpaired UTF-16 surrogates are not Unicode scalar values. */
  isOrdinaryPrimitive = (value: unknown): boolean =>
    (typeof value === "string" && isWellFormed(value)) || typeof value === "boolean" || isFiniteNumber(value);

/** True for a well-formed string of at most `max` Unicode code points. */
function hasCodePointLength(value: string, max: number): boolean {
  if (!isWellFormed(value)) {
    return false;
  }
  if (value.length <= max) {
    return true;
  }
  let length = 0;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  for (const _point of value) {
    length += 1;
    if (length > max) {
      return false;
    }
  }
  return true;
}

const isDataDescriptor = (descriptor: PropertyDescriptor | undefined): descriptor is PropertyDescriptor =>
  Boolean(descriptor && descriptor.enumerable && hasOwn(descriptor, "value"));

function isConstraintEnum(value: unknown): boolean {
  if (!isArray(value) || getPrototypeOf(value) !== Array.prototype) {
    return false;
  }
  const length: unknown = getOwnPropertyDescriptor(value, "length")?.value;
  if (typeof length !== "number" || !Number.isSafeInteger(length) || length === 0 || length > RUNESET_LIMITS.maxEnumValues
      || length < 0 || Reflect.ownKeys(value).length !== length + 1) {
    return false;
  }
  for (let index = 0; index < length; index += 1) {
    const descriptor = getOwnPropertyDescriptor(value, String(index));
    if (!isDataDescriptor(descriptor) || !isOrdinaryPrimitive(descriptor.value)
        || (typeof descriptor.value === "string" && !hasCodePointLength(descriptor.value, RUNESET_LIMITS.maxEnumStringLength))) {
      return false;
    }
  }
  return true;
}

function isConstraintConstant(value: unknown): boolean {
  return isOrdinaryPrimitive(value) && (typeof value !== "string"
    || hasCodePointLength(value, RUNESET_LIMITS.maxConstStringLength));
}

function isConstraintEntry(key: string, value: unknown): boolean {
  switch (key) {
    case "minimum":
    case "maximum":
    case "exclusiveMinimum":
    case "exclusiveMaximum":
      return isFiniteNumber(value);
    case "multipleOf":
      return typeof value === "number" && Number.isFinite(value) && value > 0;
    case "minLength":
    case "maxLength":
    case "minItems":
    case "maxItems":
    case "minProperties":
    case "maxProperties":
      return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
    case "uniqueItems":
      return typeof value === "boolean";
    case "enum":
      return isConstraintEnum(value);
    case "const":
      return isConstraintConstant(value);
    default:
      return false;
  }
}

const NUMERIC_FIELD_TYPES = new Set<string>(["numb", "int32", "uint32", "safe-int", "enum-int", "timestamp-ms"]),
  STRING_FIELD_TYPES = new Set<string>(["str", "uuid", "uuid-v7", "date", "hex", "base64url"]),
  // Vectors and the system types rune/stave accept no constraint keywords.
  UNCONSTRAINED_FIELD_TYPES = new Set<string>(["vec2", "vec3", "vec4", "rune", "stave"]),
  ARRAY_FIELD_TYPES = new Set<string>(["vec2", "vec3", "vec4", "ary-safe-int", "ary-bool", "ary-num", "ary-str"]),
  OBJECT_FIELD_TYPES = new Set<string>(["obj-safe-int", "obj-str", "obj-bool", "obj-num"]);

function isConstraintCompatible(key: string, fieldType?: string): boolean {
  if (fieldType === undefined) {
    return true;
  }
  if (UNCONSTRAINED_FIELD_TYPES.has(fieldType)) {
    return false;
  }
  switch (key) {
    case "minimum":
    case "maximum":
    case "exclusiveMinimum":
    case "exclusiveMaximum":
    case "multipleOf":
      return NUMERIC_FIELD_TYPES.has(fieldType);
    case "minLength":
    case "maxLength":
      return STRING_FIELD_TYPES.has(fieldType);
    case "minItems":
    case "maxItems":
    case "uniqueItems":
      return ARRAY_FIELD_TYPES.has(fieldType);
    case "minProperties":
    case "maxProperties":
      return OBJECT_FIELD_TYPES.has(fieldType);
    case "enum":
      return !["ary-bool", "obj-bool", "vec2", "vec3", "vec4"].includes(fieldType);
    case "const":
      return !ARRAY_FIELD_TYPES.has(fieldType) && !OBJECT_FIELD_TYPES.has(fieldType);
    default:
      return false;
  }
}

/**
 * Shape and type-compatibility check of a field constraint, as core's `isConstraintObj`: a nonempty plain
 * object of own enumerable data properties, each a known keyword with a well-formed value for `fieldType`.
 * Satisfiability is still checked by core when the RuneSet is created.
 */
export function isConstraintObj(inConstObj: unknown, fieldType?: string): boolean {
  try {
    if (inConstObj === null || typeof inConstObj !== "object" || isArray(inConstObj)) {
      return false;
    }
    const prototype: unknown = getPrototypeOf(inConstObj);
    if (prototype !== Object.prototype && prototype !== null) {
      return false;
    }
    const keys = Reflect.ownKeys(inConstObj);
    if (keys.length === 0) {
      return false;
    }
    for (const key of keys) {
      if (typeof key !== "string") {
        return false;
      }
      const descriptor = getOwnPropertyDescriptor(inConstObj, key);
      if (!isDataDescriptor(descriptor) || !isConstraintEntry(key, descriptor.value) || !isConstraintCompatible(key, fieldType)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}
