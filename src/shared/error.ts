// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

/**
 * The error every runetree-utils entry throws for bad input.
 *
 * - MALFORMED: input is not well-formed (bad JSON, wrong shape, unresolved reference, duplicate JSON name).
 * - UNKNOWN_MEMBER / UNKNOWN_TYPE / DUPLICATE_ID: definition-contract violations.
 * - INVALID_VALUE: well-formed input whose value is out of range or not allowed.
 * - LIMIT: input exceeds a size, depth or count limit.
 * - UNSUPPORTED: valid input this library cannot represent or convert.
 */
export class ContractError extends Error {
  readonly code: "MALFORMED" | "UNKNOWN_MEMBER" | "UNKNOWN_TYPE" | "DUPLICATE_ID" | "INVALID_VALUE" | "LIMIT"
    | "UNSUPPORTED";

  constructor(code: ContractError["code"], message: string, options?: {cause?: unknown}) {
    super(message, options);
    this.name = "ContractError";
    this.code = code;
  }
}

const PROTOTYPE_NAMES = new Set(["__proto__", "constructor", "prototype"]);

export function rejectPrototypeName(key: string, label: string): void {
  if (PROTOTYPE_NAMES.has(key)) {
    throw new ContractError("UNKNOWN_MEMBER", `${label} uses a reserved member name.`);
  }
}

/** Own enumerable data properties of a plain object, in enumeration order. */
export function readRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new ContractError("MALFORMED", `${label} must be an object.`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new ContractError("MALFORMED", `${label} must be a plain object.`);
  }
  const record: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") {
      throw new ContractError("UNKNOWN_MEMBER", `${label} has a non-string member.`);
    }
    rejectPrototypeName(key, label);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor?.enumerable !== true || !("value" in descriptor)) {
      throw new ContractError("MALFORMED", `${label} has a non-data member.`);
    }
    record[key] = descriptor.value;
  }
  return record;
}
