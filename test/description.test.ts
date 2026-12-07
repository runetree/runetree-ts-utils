// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, it, expect} from 'vitest';

import {createInfoJD, tryCreateRuneSet, type IRuneSet} from "runetree";
import {inferRuneSetFromJson, parseJsonToRuneSet} from "../src/conversion/json/index.js";
import {convertJsonSchemaToRuneSet, parseJsonSchemaToRuneSet} from "../src/conversion/json-schema/index.js";
import {runeSetTypeScript} from "../src/codegen/index.js";

function fieldMap<Field extends {key: string}>(runeSet: {fields: Field[]}): Record<string, Field | undefined> {
  return Object.fromEntries(runeSet.fields.map((field) => [field.key, field]));
}
function build(runeSet: unknown): IRuneSet {
  const result = tryCreateRuneSet(runeSet);
  if (!result.ok) {
    throw result.error;
  }
  return result.value;
}

describe("sample JSON inference", () => {
  const sample = {name: "a", age: 3, ratio: 1.5, tags: ["x"], scores: {a: 1, b: 2}, items: [{id: 1}, {id: 2, extra: true}]};

  it("infers RuneTree field types and a valid RuneSet", async () => {
    const {runeSet} = await inferRuneSetFromJson(sample),
      fields = fieldMap(runeSet);
    expect(tryCreateRuneSet(runeSet).ok).toBe(true);
    expect(fields["name"]).toMatchObject({type: "str", required: true});
    expect(fields["age"]).toMatchObject({type: "safe-int"});
    expect(fields["ratio"]).toMatchObject({type: "numb"});
    expect(fields["tags"]).toMatchObject({type: "ary-str"});
    expect(fields["scores"]).toMatchObject({type: "obj-safe-int"});
  });

  it("creates child runes for arrays of objects and warns about renamed duplicates", async () => {
    const result = await inferRuneSetFromJson(sample),
      root = result.runeSet.runes.find((rune) => rune.name === "rootData");
    expect(root?.childIds).toHaveLength(2);
    expect(result.warnings.some((warning) => warning.includes("'items_2'"))).toBe(true);
  });

  it("reports names it had to change", async () => {
    const result = await inferRuneSetFromJson({"bad name": 1, "x": true});
    expect(result.warnings.join("\n")).toContain("'bad name' becomes 'bad_name'");
    expect(fieldMap(result.runeSet)["bad_name"]).toBeDefined();
  });

  it("omits null-only attributes with a warning and rejects inputs it cannot type", async () => {
    const result = await inferRuneSetFromJson({keep: 1, gone: null});
    expect(fieldMap(result.runeSet)["gone"]).toBeUndefined();
    expect(result.warnings.join("\n")).toContain("'gone' was omitted");
    await expect(inferRuneSetFromJson({list: []})).rejects.toThrow(/empty or nested arrays/);
  });

  it("parses JSON text", async () => {
    expect((await parseJsonToRuneSet("{\"a\": 1, \"b\": \"x\"}")).runeSet.fields).toHaveLength(2);
    await expect(parseJsonToRuneSet("{nope")).rejects.toThrow();
  });
});

const schema = {
  type: "object",
  required: ["id", "when"],
  properties: {
    id: {type: "string", format: "uuid"},
    when: {type: "string", format: "date"},
    level: {type: "integer", minimum: 0, maximum: 100},
    wide: {type: "integer", minimum: 0, maximum: 4000000000},
    big: {type: "integer"},
    kind: {type: "integer", enum: [1, 2, 3]},
    title: {type: "string", minLength: 2, maxLength: 9, pattern: "^x"},
    tags: {type: "array", items: {type: "string"}, minItems: 1},
    note: {type: "string", format: "email"}
  }
};

describe("convertToRuneSet from a JSON Schema", () => {
  it("emits the richer RuneTree types where the schema states them", async () => {
    const result = await convertJsonSchemaToRuneSet(schema),
      fields = fieldMap(result.runeSet);
    expect(fields["id"]).toMatchObject({type: "uuid", required: true});
    expect(fields["when"]).toMatchObject({type: "date", required: true});
    expect(fields["level"]).toMatchObject({type: "int32", constraint: {minimum: 0, maximum: 100}});
    expect(fields["wide"]).toMatchObject({type: "uint32"});
    expect(fields["big"]).toMatchObject({type: "safe-int"});
    expect(fields["kind"]).toMatchObject({type: "enum-int", constraint: {enum: [1, 2, 3]}});
    expect(fields["title"]).toMatchObject({type: "str", constraint: {minLength: 2, maxLength: 9}});
    expect(fields["tags"]).toMatchObject({type: "ary-str", constraint: {minItems: 1}});
    expect(fields["note"]).toMatchObject({type: "str"});
    expect(fields["level"]?.required).toBeUndefined();
  });

  it("warns about constraints and formats it does not carry", async () => {
    const text = (await convertJsonSchemaToRuneSet(schema)).warnings.join("\n");
    expect(text).toContain("'pattern'");
    expect(text).toContain("format 'email'");
  });

  it("keeps a shared field required only when every rune requires it", async () => {
    const child = (required: string[]) => {
        return {type: "object",
          required,
          properties: {id: {type: "integer"}, tag: {type: "string"}}}; 
      },
      both = await convertJsonSchemaToRuneSet({type: "object", properties: {a: child(["id"]), b: child(["id", "tag"])}}),
      one = await convertJsonSchemaToRuneSet({type: "object", properties: {a: child(["id"]), b: child([])}});
    expect(fieldMap(both.runeSet)["id"]).toMatchObject({required: true});
    expect(fieldMap(one.runeSet)["id"]?.required).toBeUndefined();
  });

  it("supports local $ref and the 2020-12 dialect", async () => {
    const result = await convertJsonSchemaToRuneSet({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {child: {$ref: "#/$defs/child"}},
      $defs: {child: {type: "object", properties: {label: {type: "string"}}}}
    });
    expect(result.runeSet.runes).toHaveLength(2);
  });

  it("rejects invalid or unsupported schemas", async () => {
    await expect(convertJsonSchemaToRuneSet({type: "nonsense"})).rejects.toThrow(/Invalid JSON Schema/);
    await expect(convertJsonSchemaToRuneSet({type: "object", properties: {a: {anyOf: [{type: "string"}]}}}))
      .rejects.toThrow(/anyOf/);
    await expect(convertJsonSchemaToRuneSet({type: "object", properties: {a: {$ref: "http://x/y"}}}))
      .rejects.toThrow(/reference/);
    await expect(convertJsonSchemaToRuneSet(true)).rejects.toThrow(/Paste a JSON Schema/);
  });
});

describe("runeSetTypeScript", () => {
  const runeSet = build({
    rtInfo: createInfoJD("ts_check"),
    fields: [
      {id: 2, key: "title", type: "str", required: true},
      {id: 3, key: "when", type: "date"},
      {id: 4, key: "pos", type: "vec3"},
      {id: 5, key: "kind", type: "enum-int", constraint: {enum: [1, 2]}},
      {id: 6, key: "ids", type: "ary-safe-int"},
      {id: 7, key: "counts", type: "obj-safe-int"},
      {id: 8, key: "mode", type: "str", constraint: {enum: ["a", "b"]}}
    ],
    runes: [
      {id: 1, name: "folder", fields: [2, 3, 8], parentIds: [0], childIds: [2], dataInfo: true},
      {id: 2, name: "entry", fields: [2, 4, 5, 6, 7], parentIds: [1]}
    ]
  });

  it("maps every field type and orders leaf runes first", () => {
    const text = runeSetTypeScript(runeSet);
    expect(text.indexOf("interface entry")).toBeLessThan(text.indexOf("interface folder"));
    expect(text).toContain("title: string;");
    expect(text).toContain("when?: string;");
    expect(text).toContain("pos?: [number, number, number];");
    expect(text).toContain("kind?: 1 | 2;");
    expect(text).toContain("ids?: number[];");
    expect(text).toContain("counts?: Record<string, number>;");
    expect(text).toContain("mode?: \"a\" | \"b\";");
    expect(text).toContain("branches?: entry[];");
    expect(text).toContain("rtInfo?:");
  });

  it("renders a single rune and its descendants", () => {
    const text = runeSetTypeScript(runeSet, 2);
    expect(text).toContain("interface entry");
    expect(text).not.toContain("interface folder");
  });

  it("rejects an unknown rune", () => {
    expect(() => runeSetTypeScript(runeSet, 99)).toThrow(/unavailable/);
  });
});

it("parses schema text through the schema entry point", async () => {
  const result = await parseJsonSchemaToRuneSet(JSON.stringify({type: "object", properties: {title: {type: "string"}}}));
  expect(result.runeSet.runes.length).toBeGreaterThan(0);
});
