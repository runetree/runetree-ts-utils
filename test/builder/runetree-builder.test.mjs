// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, expect, test} from "vitest";
import {RuneSet, RuneTree, tryCreateRuneTree, createInfoJD} from "runetree";
import {defineRuneSet, normalizeFieldType, compileFieldConstraints} from "../../src/builder/index.js";

describe("Phase 4: Declarative defineRuneSet", () => {
  test("name-first declarations default fields to required and bound string lengths only", () => {
    const schema = defineRuneSet("newRuneSet", [
      {userProfile: {fields: {
        displayName: "str",
        email: {type: "string", required: false, maxLength: 120},
        level: {type: "integer", minimum: 0},
        active: "bool"
      }}},
      {preferences: {}}
    ]);
    expect(schema.name).toBe("newRuneSet");
    expect(schema.version).toBe(1);
    expect(schema.lang).toBe("en");
    expect(schema.getRune("userProfile")).toBeDefined();
    expect(schema.getRune("preferences")).toBeDefined();
    expect(schema.getField("displayName")).toMatchObject({
      required: true, constraint: {minLength: 1, maxLength: 64}
    });
    expect(schema.getField("email")?.required).not.toBe(true);
    expect(schema.getField("email")?.constraint).toEqual({minLength: 1, maxLength: 120});
    // Numeric types get no default value bounds; only the explicit minimum remains.
    expect(schema.getField("level")?.constraint).toEqual({minimum: 0});
    expect(schema.getField("active")?.required).toBe(true);
    expect(schema.getField("active")?.constraint).toBeUndefined();
  });

  test("collections can be empty and default to a maximum of 64", () => {
    const schema = defineRuneSet("collections", [{item: {fields: {
      tags: "ary-str",
      labels: "obj-str",
      numbers: {type: "ary-num", maxItems: 2},
      flags: {type: "obj-bool", constraint: {maxProperties: 0}}
    }}}], "fr");

    expect(schema.lang).toBe("fr");
    expect(schema.getField("tags")?.constraint).toEqual({maxItems: 64});
    expect(schema.getField("labels")?.constraint).toEqual({maxProperties: 64});
    expect(schema.getField("numbers")?.constraint).toEqual({maxItems: 2});
    expect(schema.getField("flags")?.constraint).toEqual({maxProperties: 0});

    const tree = new RuneTree(schema);
    expect(tree.addBranch("/", {stave: "empty", rune: 1, tags: [], labels: {}, numbers: [], flags: {}}).ok).toBe(true);
    const tags = Array.from({length: 65}, () => "tag");
    const labels = Object.fromEntries(tags.map((tag, index) => [`key${index}`, tag]));
    expect(tree.addBranch("/", {stave: "tooManyTags", rune: 1, tags, labels: {}, numbers: [], flags: {}}).ok).toBe(false);
    expect(tree.addBranch("/", {stave: "tooManyLabels", rune: 1, tags: [], labels, numbers: [], flags: {}}).ok).toBe(false);
  });

  test("numeric fields accept real-world values without implicit 1-64 bounds", () => {
    const schema = defineRuneSet("events", [
      {event: {fields: {when: "timestamp-ms", count: {type: "number", required: false}}}}
    ]);
    expect(schema.getField("when")?.constraint).toBeUndefined();
    expect(schema.getField("count")?.constraint).toBeUndefined();
    const tree = new RuneTree(schema);
    expect(tree.addBranch("/", {stave: "e1", rune: 1, when: Date.now(), count: 100}).ok).toBe(true);
    expect(tree.addBranch("/", {stave: "e2", rune: 1, when: -5, count: 0}).ok).toBe(true);
  });

  test("addBranch resolves symbolic runes without mutating the caller's input", () => {
    const schema = defineRuneSet("holder", [{entry: {fields: {label: {type: "string", required: false}}}}]),
      tree = new RuneTree(schema),
      input = {stave: "first", rune: "entry", label: "aa"},
      snapshot = structuredClone(input);
    expect(tree.addBranch("/", input).ok).toBe(true);
    expect(input).toEqual(snapshot);
  });

  test("name-first declarations reject invalid names and ambiguous entries", () => {
    expect(() => defineRuneSet({name: "oldStyle", runes: {item: {}}})).toThrow(/builder\.name\.format/);
    expect(() => defineRuneSet("invalid name", [{userProfile: {}}])).toThrow(/builder\.name\.format/);
    expect(() => defineRuneSet("newRuneSet", [])).toThrow(/builder\.entries\.empty/);
    expect(() => defineRuneSet("newRuneSet", [{userProfile: {}, preferences: {}}])).toThrow(/builder\.entry\.multiple/);
    expect(() => defineRuneSet("newRuneSet", [{userProfile: {}}, {userProfile: {}}])).toThrow(/builder\.rune\.duplicate/);
  });

  test("normalizeFieldType maps friendly names to canonical SDJ value types", () => {
    expect(normalizeFieldType("string")).toBe("str");
    expect(normalizeFieldType("str")).toBe("str");
    expect(normalizeFieldType("number")).toBe("numb");
    expect(normalizeFieldType("float")).toBe("numb");
    expect(normalizeFieldType("boolean")).toBe("bool");
    expect(normalizeFieldType("bool")).toBe("bool");
    expect(normalizeFieldType("integer")).toBe("int32");
    expect(normalizeFieldType("int")).toBe("int32");
    expect(normalizeFieldType("uint")).toBe("uint32");
    expect(normalizeFieldType("uuid")).toBe("uuid");
    expect(normalizeFieldType("date")).toBe("date");
  });

  test("compileFieldConstraints normalizes min, max, and enum options", () => {
    const strConstraints = compileFieldConstraints({min: 2, max: 50}, "str");
    expect(strConstraints).toEqual({minLength: 2, maxLength: 50});

    const numConstraints = compileFieldConstraints({min: 10, max: 100}, "numb");
    expect(numConstraints).toEqual({minimum: 10, maximum: 100});

    const enumConstraints = compileFieldConstraints({enum: ["open", "closed"]}, "str");
    expect(enumConstraints).toEqual({enum: ["open", "closed"]});

    const empty = compileFieldConstraints({}, "str");
    expect(empty).toBeUndefined();
  });

  test("defineRuneSet compiles a declarative schema definition into a valid RuneSet", () => {
    const appSchema = defineRuneSet("WorkspaceSchema", [
      {Folder: {
        fields: {
          title: {type: "string", min: 1, max: 120, required: true},
          color: {type: "string", enum: ["red", "blue", "green"]}
        },
        props: {
          icon: "folder",
          collapsible: true
        },
        canContain: ["Folder", "Task"]
      }},
      {Task: {
        fields: {
          title: {type: "string", max: 120, required: true},
          completed: {type: "boolean", default: false},
          priority: {type: "integer", min: 1, max: 5}
        },
        props: {
          icon: "check-circle"
        },
        mustBeInside: ["Folder"]
      }}
    ]);

    expect(appSchema).toBeInstanceOf(RuneSet);
    expect(appSchema.name).toBe("WorkspaceSchema");

    // Deterministic auto-slotting: Runes sorted alphabetically
    // Folder -> id 1, Task -> id 2
    const folder = appSchema.getRune("Folder");
    expect(folder).toBeDefined();
    expect(folder?.id).toBe(1);
    expect(folder?.name).toBe("Folder");
    expect(folder?.props).toEqual({icon: "folder", collapsible: true});

    const task = appSchema.getRune("Task");
    expect(task).toBeDefined();
    expect(task?.id).toBe(2);
    expect(task?.name).toBe("Task");
    expect(task?.props).toEqual({icon: "check-circle"});

    // Relationship symmetry:
    // Folder allows root (id 0) and Folder (id 1)
    expect(folder?.parentIds).toContain(0);
    expect(folder?.parentIds).toContain(1);
    // Folder can contain Folder (id 1) and Task (id 2)
    expect(folder?.childIds).toContain(1);
    expect(folder?.childIds).toContain(2);

    // Task must be inside Folder (id 1)
    expect(task?.parentIds).toEqual([1]);

    // Fields: unified across runes and assigned IDs starting from 2
    expect(appSchema.getField("title")?.id).toBeDefined();
    expect(appSchema.getField("title")?.required).toBe(true);
    expect(appSchema.getField("color")?.id).toBeDefined();
    expect(appSchema.getField("completed")?.id).toBeDefined();
    expect(appSchema.getField("priority")?.id).toBeDefined();

    // Verify constraints on compiled fields
    const titleItem = appSchema.getField("title");
    expect(titleItem?.constraint).toEqual({minLength: 1, maxLength: 120});

    const priorityItem = appSchema.getField("priority");
    expect(priorityItem?.constraint).toEqual({minimum: 1, maximum: 5});

    const colorItem = appSchema.getField("color");
    expect(colorItem?.constraint).toEqual({minLength: 1, maxLength: 64, enum: ["red", "blue", "green"]});
  });

  test("RuneSet compiled from defineRuneSet drives a live RuneTree with data", () => {
    const appSchema = defineRuneSet("ProjectSchema", [
      {Folder: {
        fields: {
          title: {type: "string", required: true}
        },
        canContain: ["Task"]
      }},
      {Task: {
        fields: {
          title: {type: "string", required: true},
          priority: {type: "integer"}
        },
        mustBeInside: ["Folder"]
      }}
    ]);

    const tree = new RuneTree({
      rtInfo: {name: "project_data.rtj"},
      runeSet: appSchema.toRTJ(),
      data: [
        {
          stave: "root_folder",
          rune: "Folder",
          title: "Main Project",
          branches: [
            {
              stave: "task_1",
              rune: "Task",
              title: "Write Spec",
              priority: 1
            }
          ]
        }
      ]
    });

    expect(tree.data).toHaveLength(1);
    const rootNode = tree.data[0];
    expect(rootNode.stave).toBe("root_folder");
    expect(rootNode.rune).toBe("Folder");
    expect(rootNode.getKey("title").value).toBe("Main Project");

    const taskNode = tree.getBranch("/root_folder/task_1").value;
    expect(taskNode.stave).toBe("task_1");
    expect(taskNode.rune).toBe("Task");
    expect(taskNode.getKey("title").value).toBe("Write Spec");
    expect(taskNode.getKey("priority").value).toBe(1);

    // Add another task dynamically
    const addResult = rootNode.addBranch({stave: "task_2", rune: "Task", title: "Review Spec", priority: 2});
    expect(addResult.ok).toBe(true);
    expect(rootNode.branches).toHaveLength(2);
  });

  test("defineRuneSet compiles rich schemas with extends, props, and array fields", () => {
    const schema = defineRuneSet("ComplexSchema", [
      {BaseItem: {
        fields: {
          title: {type: "string", required: true, max: 120},
          tags: {type: "ary-str"}
        },
        props: {isAbstract: true}
      }},
      {Folder: {
        extends: ["BaseItem"],
        props: {icon: "folder"},
        canContain: ["Folder", "Task"]
      }},
      {Task: {
        extends: ["BaseItem"],
        fields: {
          completed: {type: "boolean", default: false}
        },
        mustBeInside: ["Folder"]
      }}
    ]);

    expect(schema).toBeInstanceOf(RuneSet);
    expect(schema.name).toBe("ComplexSchema");

    const folder = schema.getRune("Folder");
    expect(folder).toBeDefined();
    expect(folder?.props).toEqual({isAbstract: true, icon: "folder"});
    expect(folder?.childIds).toContain(schema.getRune("Task")?.id);

    const task = schema.getRune("Task");
    expect(task).toBeDefined();
    expect(task?.parentIds).toContain(schema.getRune("Folder")?.id);

    // Serialization to RTJ produces valid payload
    const rtj = schema.toRTJ();
    expect(rtj.runes).toHaveLength(3);
    expect(rtj.fields.length).toBeGreaterThanOrEqual(3);
  });

  test("tryCreateRuneTree factory accepts defineRuneSet definition", () => {
    const schema = defineRuneSet("SimpleSchema", [
      {Document: {
        fields: {
          title: {type: "string", required: true}
        }
      }}
    ]);

    const result = tryCreateRuneTree({
      rtInfo: createInfoJD("simple.rtj"),
      runeSet: schema.toRTJ(),
      data: [{stave: "my_doc", rune: 1, title: "Hello World"}]
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.data[0].stave).toBe("my_doc");
    expect(result.value.data[0].rune).toBe("Document");
  });

  test("defineRuneSet rejects conflicting field types, constraints, and required settings", () => {
    expect(() => defineRuneSet("ConflictTypeSchema", [
      {RuneA: {fields: {count: {type: "string"}}}},
      {RuneB: {fields: {count: {type: "integer"}}}}
    ])).toThrow(/builder\.field\.type-conflict/i);

    expect(() => defineRuneSet("ConflictConstraintSchema", [
      {RuneA: {fields: {score: {type: "integer", max: 10}}}},
      {RuneB: {fields: {score: {type: "integer", max: 50}}}}
    ])).toThrow(/builder\.field\.constraint-conflict/i);

    expect(() => defineRuneSet("ConflictConstraintFromUnconstrainedSchema", [
      {RuneA: {fields: {score: {type: "integer"}}}},
      {RuneB: {fields: {score: {type: "integer", max: 50}}}}
    ])).toThrow(/builder\.field\.constraint-conflict/i);

    expect(() => defineRuneSet("ConflictRequiredSchema", [
      {RuneA: {fields: {title: {type: "string", required: true}}}},
      {RuneB: {fields: {title: {type: "string", required: false}}}}
    ])).toThrow(/builder\.field\.required-conflict/i);
  });

  test("defineRuneSet rejects reserved rune names and unknown rune references", () => {
    expect(() => defineRuneSet("ReservedRootSchema", [
      {root: {fields: {title: "string"}}}
    ])).toThrow(/reserved/i);

    expect(() => defineRuneSet("ReservedZeroSchema", [
      {"0": {fields: {title: "string"}}}
    ])).toThrow(/reserved/i);

    expect(() => defineRuneSet("UnknownChildSchema", [
      {Folder: {canContain: ["MissingChild"]}}
    ])).toThrow(/builder\.rune\.unknown-ref: rune=MissingChild/);

    expect(() => defineRuneSet("UnknownParentSchema", [
      {Task: {mustBeInside: ["NonExistent"]}}
    ])).toThrow(/builder\.rune\.unknown-ref: rune=NonExistent/);

    expect(() => defineRuneSet("UnknownExtendsSchema", [
      {Task: {extends: ["MissingBase"]}}
    ])).toThrow(/builder\.rune\.unknown-ref: rune=MissingBase/);
  });

  test("defineRuneSet returns a frozen RuneSet that works directly in new RuneTree and tryCreateRuneTree", () => {
    const schema = defineRuneSet("DirectUseSchema", [
      {Item: {
        fields: {
          title: {type: "string", required: true}
        }
      }}
    ]);

    expect(Object.isFrozen(schema)).toBe(true);

    const directTree = new RuneTree(schema);
    expect(directTree.runeSet.name).toBe("DirectUseSchema");
    const addRes = directTree.addBranch(".", {stave: "first", rune: "Item", title: "First"});
    expect(addRes.ok).toBe(true);

    const tryRes = tryCreateRuneTree(schema);
    expect(tryRes.ok).toBe(true);
    if (!tryRes.ok) return;
    expect(tryRes.value.runeSet.name).toBe("DirectUseSchema");
    expect(tryRes.value.addBranch(".", {stave: "second", rune: "Item", title: "Second"}).ok).toBe(true);
  });
});
