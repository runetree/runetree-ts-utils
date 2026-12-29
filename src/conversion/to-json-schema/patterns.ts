// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

/**
 * Library-authored RE2-compatible linear patterns emitted by `runeSetToJsonSchema`.
 * Every pattern contains no lookaround (`(?`) and no backreferences.
 */
export const EMITTED_PATTERNS = Object.freeze({
  date: "^([0-9]{3}[1-9]|[0-9]{2}[1-9][0-9]|[0-9][1-9][0-9]{2}|[1-9][0-9]{3})-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$",
  uuid: "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}"
    + "|00000000-0000-0000-0000-000000000000)$",
  uuidV7: "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-7[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$",
  hex: "^([0-9a-fA-F]{2})*$",
  base64url: "^([A-Za-z0-9_-]{4})*([A-Za-z0-9_-][AQgw]|[A-Za-z0-9_-]{2}[AEIMQUYcgkosw048])?$",
  stave: "^[A-Za-z_$][A-Za-z0-9_$-]{0,62}[A-Za-z0-9_$]$",
  indexedStave: "^rtIdx(0|[1-9][0-9]*)$",
  noLineBreak: "[\\r\\n]",
  lang: "^(([A-Za-z]{2,3}(-[A-Za-z]{3}){0,3}|[A-Za-z]{4,8})(-[A-Za-z]{4})?(-([A-Za-z]{2}|[0-9]{3}))?"
    + "(-([A-Za-z0-9]{5,8}|[0-9][A-Za-z0-9]{3}))*(-[A-WYZa-wyz0-9](-[A-Za-z0-9]{2,8})+)*"
    + "(-[Xx](-[A-Za-z0-9]{1,8})+)?|[Xx](-[A-Za-z0-9]{1,8})+)?$"
});

export const RESERVED_RECORD_KEYS = Object.freeze(["toJSON", "__proto__", "constructor", "prototype"]);
export const RESERVED_STAVE_KEYS = Object.freeze(["__proto__", "constructor", "prototype"]);
