// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {expect, test} from "vitest";
import {ESLint} from "eslint";
import tseslint from "typescript-eslint";
import {defineRuneSet, compileFieldConstraints} from "../../src/builder/index.js";

test("sorted slot allocation and alias unification are independent of entry order", () => {
  const entries = [
    {zeta: {fields: {zulu: "str", title: "string", alpha: "int"}}},
    {alpha: {fields: {title: "str"}}}
  ], before = structuredClone(entries);
  const left = defineRuneSet("sorted_builder", entries), right = defineRuneSet("sorted_builder", [...entries].reverse());
  expect(left.toRTJ().fields.map(({id, key}) => [id, key])).toEqual([[2, "alpha"], [3, "title"], [4, "zulu"]]);
  expect(left.toRTJ().runes.map(({id, name}) => [id, name])).toEqual([[1, "alpha"], [2, "zeta"]]);
  expect(left.toRTJ().fields).toEqual(right.toRTJ().fields);
  expect(left.toRTJ().runes).toEqual(right.toRTJ().runes);
  expect(Object.isFrozen(left)).toBe(true);
  expect(entries).toEqual(before);
});

test("shared fields preserve the existing omitted-constraint rule", () => {
  const set = defineRuneSet("shared_builder", [
    {alpha: {fields: {value: {type: "numb", minimum: 0}}}}, {zeta: {fields: {value: "numb"}}}
  ]);
  expect(set.getField("value").constraint).toEqual({minimum: 0});
  expect(() => defineRuneSet("shared_builder", [
    {alpha: {fields: {value: "numb"}}}, {zeta: {fields: {value: {type: "numb", minimum: 0}}}}
  ])).toThrow("builder.field.constraint-conflict");
});

test("relationship aliases reject conflicts and keep symmetry and parent normalization", () => {
  expect(() => defineRuneSet("conflict_branches", [
    {parent: {canContain: [], branches: ["missing"]}}
  ])).toThrow("builder.rune.relation-conflict");
  expect(() => defineRuneSet("conflict_parents", [
    {parent: {}},
    {child: {mustBeInside: ["parent"], parents: ["missing"]}}
  ])).toThrow("builder.rune.relation-conflict");
  const set = defineRuneSet("relationship_builder", [
    {parent: {canContain: []}},
    {child: {mustBeInside: ["parent"]}},
    {sealed: {parents: []}}
  ]);
  const parent = set.getRune("parent"), child = set.getRune("child"), sealed = set.getRune("sealed");
  expect(parent.childIds).toEqual([child.id]);
  expect(child.parentIds).toEqual([parent.id]);
  expect(parent.parentIds).toEqual([0]);
  // Preserve the existing Rune constructor's normalization of empty parents to root.
  expect(sealed.parentIds).toEqual([0]);
});

test("unknown references are rejected before field-default contradictions", () => {
  expect(() => defineRuneSet("error_priority", [
    {entry: {branches: ["missing"], fields: {title: {type: "str", max: 0}}}}
  ])).toThrow("builder.rune.unknown-ref");
  expect(() => defineRuneSet("error_priority", [{entry: {fields: {title: {type: "str", max: 0}}}}]))
    .toThrow("builder.field.length-default");
});

test("constraint families retain override precedence, zero/false and enum detachment", () => {
  const choices = ["one"], input = {
    constraint: {minLength: 2, maxLength: 20}, minLength: 3, min: 0, max: 10, enum: choices
  };
  const result = compileFieldConstraints(input, "str");
  expect(result).toEqual({minLength: 0, maxLength: 10, enum: ["one"]});
  expect(input.constraint).toEqual({minLength: 2, maxLength: 20});
  choices.push("two");
  expect(result.enum).toEqual(["one"]);
  expect(compileFieldConstraints({minItems: 0, maxItems: 0, uniqueItems: false}, "ary-num"))
    .toEqual({minItems: 0, maxItems: 0, uniqueItems: false});
  expect(compileFieldConstraints({const: false}, "bool")).toEqual({const: false});
  expect(() => compileFieldConstraints({enum: []}, "numb")).toThrow("builder.constraint.type");
  for (const vec of ["vec2", "vec3", "vec4"]) {
    expect(() => defineRuneSet("vec_min", [{entry: {fields: {pos: {type: vec, min: 0}}}}])).toThrow("builder.constraint.type");
    expect(() => defineRuneSet("vec_max", [{entry: {fields: {pos: {type: vec, max: 10}}}}])).toThrow("builder.constraint.type");
    expect(() => defineRuneSet("vec_enum", [{entry: {fields: {pos: {type: vec, enum: []}}}}])).toThrow("builder.constraint.type");
    expect(() => defineRuneSet("vec_items", [{entry: {fields: {pos: {type: vec, minItems: 2}}}}])).toThrow("builder.constraint.type");
  }
});

test("builder phases stay within the existing unsuppressed complexity and length thresholds", async () => {
  const linter = new ESLint({overrideConfigFile: true, allowInlineConfig: false, overrideConfig: [{
    files: ["**/*.ts"], languageOptions: {parser: tseslint.parser}, rules: {
      complexity: ["error", 20],
      "max-lines-per-function": ["error", {max: 50, skipBlankLines: true, skipComments: true}],
      "max-lines": ["error", {max: 500, skipBlankLines: true, skipComments: true}]
    }
  }]});
  const results = await linter.lintFiles(["src/builder/builder.ts", "src/builder/builder-constraints.ts", "src/builder/builder-declarations.ts",
    "src/builder/builder-helpers.ts"]);
  expect(results.flatMap(({filePath, messages}) => messages.map(message => ({filePath, ...message})))).toEqual([]);
});
