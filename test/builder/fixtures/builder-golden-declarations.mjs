// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Representative defineRuneSet declarations for test/builder/builder-golden.test.mjs.
// The expected output in builder-golden.json was recorded from the builder before it emitted
// symbolic RuneSet input; IDs and reference order must not change.

const manyFields = Object.fromEntries(Array.from({length: 14}, (_, index) => [`f${index}`, index % 2 ? "int32" : "str"]));

export const goldenDeclarations = {
  readme: ["taskRunes", [
    {taskList: {childKeys: "indexed", branches: ["task"], fields: {name: "str"}}},
    {task: {parents: ["taskList"], fields: {title: "str", done: "bool"}}},
  ]],
  compatibilityNotes: ["notes", [
    {page: {childKeys: "indexed", branches: ["paragraph", "image"]}},
    {paragraph: {parents: ["page"], fields: {text: "str"}}},
    {image: {parents: ["page"], fields: {url: "str"}}},
  ]],
  compatibilityCustom: ["custom", [{entry: {fields: {title: "str"}}}]],
  rtjFormatDue: ["taskRunes", [
    {taskList: {childKeys: "indexed", branches: ["task"], fields: {name: "str"}}},
    {task: {parents: ["taskList"], fields: {title: "str", done: "bool", due: "date"}}},
  ]],
  ruleMatrix: ["boards", [
    {board: {rule: "req_single_list", canContain: ["row"]}},
    {row: {rule: "req_list", mustBeInside: ["board"], canContain: ["cell"]}},
    {cell: {rule: "req", mustBeInside: ["row"]}},
  ]],
  structuresQuick: ["quick", [
    {summary: {rule: "req_single"}},
    {queue: {rule: "req_single_list", canContain: ["entry"]}},
    {entry: {rule: "req", mustBeInside: ["queue"]}},
  ]],
  structuresReading: ["reading", [
    {queue: {minCount: 1, maxCount: 1, childKeys: "indexed", canContain: ["entry"]}},
    {entry: {minCount: 1, mustBeInside: ["queue"], fields: {title: "str"}}},
  ]],
  inheritance: ["inherit", [
    {zeta: {fields: {label: "str", weight: "int32"}}},
    {alpha: {extends: ["zeta", "beta"], fields: {label: "str", weight: "int32", flag: "bool", extra: "str"}}},
    {beta: {fields: {flag: "bool"}}},
  ]],
  multiParent: ["sections", [
    {doc: {branches: ["sec", "para"], fields: {title: "str"}}},
    {sec: {parents: ["doc"], branches: ["para"], fields: {title: "str"}}},
    {para: {parents: ["sec", "doc"], fields: {text: "str", note: {type: "str", required: false}}}},
  ]],
  rootAliases: ["aliases", [
    {top: {parents: ["root"], branches: ["leaf"]}},
    {other: {parents: ["0", "top"]}},
    {leaf: {fields: {value: "numb"}}},
  ]],
  codeUnitOrder: ["ordering", [
    {Zulu: {fields: {Beta: "str", alpha: "str"}}},
    {alpha: {branches: ["Zulu", "_under"], fields: {$cash: "numb", alpha: "str"}}},
    {_under: {parents: ["alpha"], fields: {_hidden: "bool"}}},
    {$dollar: {fields: {"beta-2": "str"}}},
  ]],
  manyFields: ["wideRunes", [{wide: {fields: manyFields}}]],
  sharedConstraints: ["shared", [
    {left: {fields: {score: {type: "int32", min: 0, max: 10}, tag: {type: "str", enum: ["a", "b"]}}}},
    {right: {fields: {score: {type: "int32", min: 0, max: 10}, tag: {type: "str", enum: ["a", "b"]}, memo: {type: "str", required: false}}}},
  ]],
  propsAndInfo: ["meta", [
    {folder: {childKeys: "indexed", branches: ["file"], dataInfo: true, props: {icon: "folder", order: 2}}},
    {file: {parents: ["folder"], fields: {name: "str"}, props: {icon: "file"}}},
  ]],
};
