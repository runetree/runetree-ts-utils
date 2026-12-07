// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, it, expect} from 'vitest';

import {RuneFieldType} from "runetree";
import {checkTypeName, USER_FIELD_TYPES} from "../src/authoring/type-name.js";

describe("checkTypeName", () => {
  it("maps friendly names onto RuneTree field types", () => {
    expect(checkTypeName("string")).toBe("str");
    expect(checkTypeName("number")).toBe("numb");
    expect(checkTypeName("float")).toBe("numb");
    expect(checkTypeName("boolean")).toBe("bool");
    expect(checkTypeName("integer")).toBe("int32");
    expect(checkTypeName("uint")).toBe("uint32");
  });

  it("accepts canonical types, including the new ones", () => {
    for (const type of ["str", "date", "uuid", "vec3", "timestamp-ms", "enum-int", "obj-safe-int"]) {
      expect(checkTypeName(type)).toBe(type);
    }
  });

  it("rejects unknown names, retired types, and the reserved built-ins", () => {
    for (const name of ["utc", "sd-index", "nope", "", "stave", "rune"]) {
      expect(checkTypeName(name)).toBeUndefined();
    }
  });

  it("lists every field type except the reserved built-ins", () => {
    expect(USER_FIELD_TYPES).toHaveLength(Object.values(RuneFieldType).length - 2);
    expect(USER_FIELD_TYPES).not.toContain("stave");
  });
});
