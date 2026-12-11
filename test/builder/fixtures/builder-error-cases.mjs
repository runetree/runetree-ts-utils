// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Inputs that make the shorthand builder throw. Captured against the pre-move core builder
// (`runetree` 0.9.4-alpha.2 source, 2026-12-09) into builder-error-oracle.json; the ported
// `runetree-utils/builder` must reproduce every recorded error byte for byte.

const task = {fields: {title: "str"}};

/** [id, call] pairs. `call` is "define" (name, entries) or "compile" (options, type). */
export const builderErrorCases = [
  ["name.format.short", "define", ["x", [{task}]]],
  ["name.format.number", "define", [42, [{task}]]],
  ["entries.empty", "define", ["tasks", []]],
  ["entries.not-array", "define", ["tasks", {task}]],
  ["entry.shape.null", "define", ["tasks", [null]]],
  ["entry.shape.array", "define", ["tasks", [[task]]]],
  ["entry.shape.string", "define", ["tasks", ["task"]]],
  ["entry.multiple.two", "define", ["tasks", [{task, note: task}]]],
  ["entry.multiple.none", "define", ["tasks", [{}]]],
  ["rune.declaration.null", "define", ["tasks", [{task: null}]]],
  ["rune.declaration.array", "define", ["tasks", [{task: []}]]],
  ["rune.duplicate", "define", ["tasks", [{task}, {task}]]],
  ["definition.keys.unknown", "define", ["tasks", [{task: {fields: {title: "str"}, bogus: 1, other: 2}}]]],
  ["relation-conflict.branches", "define", ["tasks", [{task: {canContain: [], branches: []}}]]],
  ["relation-conflict.parents", "define", ["tasks", [{task: {mustBeInside: [], parents: []}}]]],
  ["rule.unknown.name", "define", ["tasks", [{task: {rule: "nope"}}]]],
  ["rule.unknown.type", "define", ["tasks", [{task: {rule: 5}}]]],
  ["rule.conflict.min", "define", ["tasks", [{task: {rule: "req", minCount: 0}}]]],
  ["rule.conflict.keys", "define", ["tasks", [{task: {rule: "list", childKeys: "named"}}]]],
  ["rune.reserved.root", "define", ["tasks", [{root: task}]]],
  ["rune.reserved.zero", "define", ["tasks", [{0: task}]]],
  ["rune.format.empty", "define", ["tasks", [{"": task}]]],
  ["rune.format.space", "define", ["tasks", [{"a task": task}]]],
  ["unknown-ref.branch", "define", ["tasks", [{task: {canContain: ["ghost"]}}]]],
  ["unknown-ref.parent", "define", ["tasks", [{task: {parents: ["ghost"]}}]]],
  ["unknown-ref.extends", "define", ["tasks", [{task: {extends: ["ghost"]}}]]],
  ["field.type-conflict", "define", ["tasks", [{task: {fields: {title: "str"}}}, {note: {fields: {title: "int"}}}]]],
  ["field.required-conflict", "define", ["tasks", [{task: {fields: {title: "str"}}},
    {note: {fields: {title: {type: "str", required: false}}}}]]],
  ["field.constraint-conflict", "define", ["tasks", [{task: {fields: {title: {max: 10}}}}, {note: {fields: {title: {max: 20}}}}]]],
  ["field.length-default", "define", ["tasks", [{task: {fields: {title: {type: "str", max: 0}}}}]]],
  ["constraint.type.min-on-bool", "define", ["tasks", [{task: {fields: {done: {type: "bool", min: 1}}}}]]],
  ["constraint.type.unknown-keyword", "define", ["tasks", [{task: {fields: {title: {constraint: {bogus: 1}}}}}]]],
  ["constraint.type.empty-object", "define", ["tasks", [{task: {fields: {title: {constraint: {}}}}}]]],
  ["constraint.type.enum-on-vec", "define", ["tasks", [{task: {fields: {pos: {type: "vec2", enum: [1]}}}}]]],
  ["constraint.type.bad-multiple", "define", ["tasks", [{task: {fields: {n: {type: "int", multipleOf: 0}}}}]]],
  ["constraint.type.long-enum-string", "define", ["tasks", [{task: {fields: {s: {enum: ["x".repeat(5000)]}}}}]]],
  ["field.null-options", "define", ["tasks", [{task: {fields: {title: null}}}]]],
  ["core.constraint.order", "define", ["tasks", [{task: {fields: {title: {type: "str", min: 10, max: 5}}}}]]],
  ["core.extends.cycle", "define", ["tasks", [{alpha: {extends: ["beta"]}}, {beta: {extends: ["alpha"]}}]]],
  ["core.count.order", "define", ["tasks", [{task: {minCount: 3, maxCount: 1}}]]],
  ["core.child-keys", "define", ["tasks", [{task: {childKeys: "weird"}}]]],
  ["core.unknown-type", "define", ["tasks", [{task: {fields: {title: "nonsense"}}}]]],
  ["compile.min-on-bool", "compile", [{min: 1}, "bool"]],
  ["compile.bad-constraint", "compile", [{constraint: {minLength: -1}}, "str"]],
  ["compile.enum-on-vec", "compile", [{enum: [1]}, "vec3"]]
];

/** Calls that succeed; their results are recorded alongside the errors. */
export const builderValueCases = [
  ["normalize", ["String", "number", "FLOAT", "boolean", "integer", "int", "uint", "uuid", "Date", "whatever"]],
  ["compile", [[{}, "str"], [{min: 2}, "str"], [{max: 9}, "int32"], [{enum: ["a", "b"]}, "str"],
    [{minItems: 1, uniqueItems: true}, "ary-str"], [{maxProperties: 3}, "obj-num"], [{const: 4, multipleOf: 2}, "numb"],
    [{constraint: {maximum: 5}, min: 1}, "uint32"]]]
];
