// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {RuneFieldType} from "runetree";
import {normalizeFieldType} from "../builder/builder-constraints.js";

/** Field types a user may assign; `stave` and `rune` are reserved built-in fields. */
export const USER_FIELD_TYPES: readonly RuneFieldType[] = Object.freeze(
  Object.values(RuneFieldType).filter((type) => type !== RuneFieldType.KEY && type !== RuneFieldType.ID));

const userTypes = new Set<string>(USER_FIELD_TYPES);

/**
 * Returns the canonical RuneTree field type for a known spelling, or undefined.
 * Accepts runetree's friendly names (`string`, `number`, `float`, `boolean`, `integer`, `int`, `uint`).
 */
export function checkTypeName(name: string): RuneFieldType | undefined {
  const type = normalizeFieldType(name);
  return userTypes.has(type) ? type : undefined;
}
