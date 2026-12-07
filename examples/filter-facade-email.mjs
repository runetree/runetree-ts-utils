// SPDX-FileCopyrightText: 2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Example validation-only filter matching any `str` field whose key ends with `_email`.
// Both `input` and `output` are required by `filter-facade` so the same check validates
// writes (`setKey`/`updateKeys`), reads (`getKey`), and whole-document scans (`validateAll`).
import {resultError, resultOk} from "runetree";
import {FilterFacadeError, createFilterFacade, defineFilter} from "../src/filter-facade/index.ts";

/** Linear-time email format check (no nested quantifiers). */
export const EMAIL_VALUE_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

const MAX_EMAIL_LENGTH = 254;

/** Shared validation helper reused for both `input` (writes) and `output` (reads / `validateAll`). */
export function validateEmailValue(value) {
  if (typeof value !== "string" || value.length > MAX_EMAIL_LENGTH || !EMAIL_VALUE_PATTERN.test(value)) {
    return resultError(new FilterFacadeError("VALIDATION", "Value is not a valid email address."));
  }
  return resultOk(value);
}

/** Matches any `str` field whose key ends with `_email` and validates its string value. */
export const emailFieldFilter = defineFilter({
  id: "email-suffix-str",
  type: "str",
  pattern: /_email$/,
  input: validateEmailValue,
  output: validateEmailValue
});

/** Convenience helper wrapping a RuneTree with the `*_email` string filter. */
export function createEmailFilterFacade(tree) {
  return createFilterFacade(tree, [emailFieldFilter]);
}
