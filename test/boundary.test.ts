// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {readFileSync} from "node:fs";
import {describe, expect, expectTypeOf, it} from "vitest";
import {createInfoJD, RUNE_SET_SCHEMA, RuneTreeError, tryCreateRuneSet, tryInstantiateDataDocument,
  tryParseSchemaDocument, type IRune, type IRuneData, type IRuneTree, type RuneDataJD} from "runetree";
import {Rune} from "runetree/extend";
import {assertRune, ContractError, validateRune, validRune} from "../src/boundary/index.js";

const schema = tryParseSchemaDocument(readFileSync(new URL("../examples/messages.rtj", import.meta.url))).unwrap();
const newTree = (): IRuneTree => tryInstantiateDataDocument(schema, []).unwrap();
const rune = (name: string): IRune => {
  const found = newTree().runeSet.getRune(name);
  if (!found) {
    throw new Error(`Fixture has no Rune ${name}`);
  }
  return found;
};

type Value = Record<string, unknown>;
const note = (extra: Value = {}): Value => ({rune: 3, stave: "note1", text: "Leave at door", ...extra});
const line = (index: number, extra: Value = {}): Value =>
  ({rune: 2, stave: `rtIdx${index}`, sku: "ABC-1", qty: 2, tags: ["gift"], ...extra});
const order = (extra: Value = {}): Value =>
  ({rune: "orderPlaced", title: "Order", placed: true, attrs: {channel: "web"}, branches: [line(0), line(1)], ...extra});

/** Rule and path of a failed check. */
function failure(target: IRune, value: unknown): {rule: string | undefined; path: unknown} {
  const result = validateRune(target, value);
  if (result.ok) {
    throw new Error("Expected the check to fail.");
  }
  expect(result.error).toBeInstanceOf(RuneTreeError);
  return {rule: result.error.context.rule, path: result.error.context.path ?? []};
}

/** Innermost rule ID of an error chain (plain Error causes carry it in their message). */
function innermostRule(error: unknown): string | undefined {
  let rule: string | undefined, at: unknown = error;
  while (at instanceof Error) {
    const context = (<{context?: {rule?: string}}>at).context;
    rule = context?.rule ?? /^\[runetree\] ([a-z0-9.-]+)/.exec(at.message)?.[1] ?? rule;
    at = at.cause;
  }
  return rule;
}

describe("caller errors", () => {
  const lookalike = (): IRune => <IRune>{...rune("orderPlaced")};
  const unbound = (): IRune => <IRune><unknown>new Rune({id: 1, name: "unbound"});

  it.each([["undefined", () => undefined], ["a copied lookalike", lookalike], ["a Rune outside any RuneSet", unbound]])(
    "throw ContractError for %s from every form", (_label, make) => {
      for (const call of [validateRune, validRune, assertRune]) {
        expect(() => call(make(), order())).toThrow(ContractError);
      }
    });
});

describe("result", () => {
  it("is a new clean record with numeric Rune ids that shares nothing with the input", () => {
    const input = order(), before = structuredClone(input), result = assertRune(rune("orderPlaced"), input);
    expect(input).toEqual(before);
    expect(result).not.toBe(input);
    expect(result).toEqual({rune: 1, title: "Order", placed: true, attrs: {channel: "web"},
      branches: [{rune: 2, stave: "rtIdx0", sku: "ABC-1", qty: 2, tags: ["gift"]},
        {rune: 2, stave: "rtIdx1", sku: "ABC-1", qty: 2, tags: ["gift"]}]});
    expect(result["attrs"]).not.toBe(input["attrs"]);
    expect((<RuneDataJD[]>result.branches)[0]?.["tags"]).not.toBe((<Value[]>input["branches"])[0]?.["tags"]);
  });

  it("matches the record RuneTree stores once inserted", () => {
    const tree = newTree(), result = assertRune(rune("orderPlaced"), order({stave: "order1"}));
    tree.addBranch("/", result).unwrap();
    expect((<IRuneData>tree.getBranch("/order1").unwrap()).toRTJ(true)).toEqual(result);
  });

  it("keeps a valid top stave and omits a missing one", () => {
    expect(assertRune(rune("orderPlaced"), order({stave: "order1"})).stave).toBe("order1");
    expect("stave" in assertRune(rune("orderPlaced"), order())).toBe(false);
  });
});

describe("top record", () => {
  it.each([["absent", undefined], ["the id", 1], ["the name", "orderPlaced"]])("accepts rune given as %s", (_label, named) => {
    const value = order();
    if (named === undefined) {
      delete value["rune"];
    } else {
      value["rune"] = named;
    }
    expect(validRune(rune("orderPlaced"), value)?.rune).toBe(1);
  });

  it.each([["another name", "line"], ["another id", 2]])("rejects rune naming %s", (_label, named) => {
    expect(failure(rune("orderPlaced"), order({rune: named}))).toEqual({rule: "record.rune.mismatch", path: []});
  });

  it.each([["an invalid stave", "1bad", "definition.key.format"], ["a non-string stave", 5, "definition.key.missing"]])(
    "rejects %s through core's identity check", (_label, stave, rule) => {
      expect(failure(rune("orderPlaced"), order({stave}))).toEqual({rule, path: []});
    });

  it.each([["null", null], ["an array", []], ["a class instance", new Date()], ["a string", "order"]])(
    "rejects %s", (_label, value) => {
      expect(failure(rune("orderPlaced"), value).rule).toBe("record.shape");
    });

  it("rejects an accessor member", () => {
    const value = order();
    Object.defineProperty(value, "title", {get: () => "Order", enumerable: true});
    expect(failure(rune("orderPlaced"), value).rule).toBe("record.shape");
  });
});

describe("top record edge cases", () => {
  it("names the type of a top rune that is neither a string nor a number", () => {
    const result = validateRune(rune("orderPlaced"), order({rune: true}));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.context.rule).toBe("record.rune.mismatch");
      expect(result.error.context.args).toEqual({rune: "boolean", expected: "orderPlaced"});
    }
  });

  it("checks a top record without a stave whose rtInfo name is not a string", () => {
    const result = validateRune(rune("auditEvent"), {title: "Audit", rtInfo: {...createInfoJD("event1", true), name: 5}});
    expect(result.ok).toBe(false);
    expect(result.ok ? undefined : result.error.context.rule).toMatch(/^record\.info\./);
  });

  it("drops an empty branches array from the result", () => {
    const result = assertRune(rune("orderCancelled"), {title: "Cancelled", reason: "Late", branches: []});
    expect(result).toEqual({rune: 5, title: "Cancelled", reason: "Late"});
  });
});

describe("stand-in parent", () => {
  // draftBox is declared as a parent of letter but does not list letter among its children; outbox does.
  const oneSided = tryCreateRuneSet({
    $id: RUNE_SET_SCHEMA, rtInfo: createInfoJD("oneSidedRunes"),
    fields: [{id: 2, key: "label", type: "str", required: true}],
    runes: [
      {id: 1, name: "draftBox", fields: [2]},
      {id: 2, name: "outbox", fields: [2], childIds: [3]},
      {id: 3, name: "letter", parentIds: [1, 2], fields: [2]},
      {id: 4, name: "orphan", parentIds: [1], fields: [2]}
    ]
  }).unwrap();
  const named = (name: string): IRune => <IRune>oneSided.getRune(name);

  it("uses a declared parent that accepts the Rune", () => {
    expect(validRune(named("letter"), {label: "Hi"})).toEqual({rune: 3, label: "Hi"});
  });

  it("still rejects a Rune that no declared parent accepts", () => {
    expect(failure(named("orphan"), {label: "Hi"})).toEqual({rule: "structure.parent.child", path: []});
  });
});

describe("record metadata", () => {
  const event = (extra: Value = {}): Value => ({rune: 6, title: "Audit", ...extra});

  it("accepts a dataInfo record without rtInfo (insertion creates it)", () => {
    expect(validRune(rune("auditEvent"), event())).toEqual({rune: 6, title: "Audit"});
  });

  it("keeps valid compact rtInfo on a dataInfo record", () => {
    const info = createInfoJD("event1", true);
    expect(assertRune(rune("auditEvent"), event({stave: "event1", rtInfo: info}))).toEqual(
      {rune: 6, stave: "event1", title: "Audit", rtInfo: info});
    expect(assertRune(rune("auditEvent"), event({rtInfo: info})).rtInfo).toEqual(info);
  });

  it.each([
    ["full (not compact) Info", {stave: "event1", rtInfo: createInfoJD("event1")}, "record.info.invalid"],
    ["a name that differs from the stave", {stave: "event1", rtInfo: createInfoJD("other1", true)}, "record.info.stave-mismatch"]
  ])("rejects %s", (_label, extra, rule) => {
    const result = validateRune(rune("auditEvent"), event(extra));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      // The rule is reported on the error itself, also when core raised it as a plain Error (record.info.invalid).
      expect(result.error.context.rule).toBe(rule);
      expect(result.error.context.path).toEqual([]);
    }
  });

  it("reports record.info.invalid with its stave argument, keeping core's error as the cause", () => {
    const result = validateRune(rune("auditEvent"), event({stave: "event1", rtInfo: createInfoJD("event1")}));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.context).toMatchObject({rule: "record.info.invalid", args: {stave: "event1"}});
      expect(result.error.message).toBe("[runetree] record.info.invalid: stave=event1");
      expect((<RuneTreeError>result.error.cause).context.rule).toBe("validate.threw");
    }
  });

  it("accepts valid rtInfo on a Rune without dataInfo and drops it, as insertion does", () => {
    const result = assertRune(rune("orderPlaced"), order({stave: "order1", rtInfo: createInfoJD("order1", true)}));
    expect("rtInfo" in result).toBe(false);
  });
});

describe("fields", () => {
  it.each([
    ["a missing required field", {title: undefined}, "record.field.required", "delete"],
    ["an invalid value", {title: ""}, "record.field.invalid", ""],
    ["an undeclared field", {colour: "red"}, "record.field.undeclared", ""],
    ["a member set to undefined", {note: undefined}, "rune.validate.ordinary", ""]
  ])("rejects %s", (_label, extra, rule, mode) => {
    const value = order(extra);
    if (mode === "delete") {
      delete value["title"];
    }
    expect(innermostRule((<{error: unknown}>validateRune(rune("orderPlaced"), value)).error)).toBe(rule);
  });

  // Core's per-record check rejects it as non-ordinary data (insertion rejects it too, as value.accessor).
  it("rejects an own __proto__ member from parsed JSON", () => {
    const value = JSON.parse('{"title":"Order","placed":true,"branches":[{"rune":2,"stave":"rtIdx0","sku":"ABC-1","qty":1}],'
      + '"__proto__":{"x":1}}');
    expect(failure(rune("orderPlaced"), value).rule).toBe("rune.validate.ordinary");
  });

  it("checks inherited fields", () => {
    expect(validRune(rune("orderCancelled"), {title: "Cancelled", reason: "Changed mind"})).toBeDefined();
    expect(innermostRule((<{error: unknown}>validateRune(rune("orderCancelled"), {title: "Cancelled"})).error))
      .toBe("record.field.required");
  });
});

describe("structure at every level", () => {
  it.each<[string, Value, string, unknown[]]>([
    ["a child Rune the parent does not allow", order({branches: [note({stave: "rtIdx0"})]}), "structure.child.not-allowed", []],
    ["a gap in indexed keys", order({branches: [line(0), line(2)]}), "structure.index.order", []],
    ["a named key under an indexed parent", order({branches: [line(0, {stave: "first1"})]}), "structure.index.order", []],
    ["the rtIdxN append token", order({branches: [line(0, {stave: "rtIdxN"})]}), "structure.index.order", []],
    ["too few children", order({branches: []}), "structure.count.min", []],
    ["too many children one level down", order({branches: [line(0, {branches: [note(), note({stave: "note2"})]})]}),
      "structure.count.max", ["branches", 0]],
    ["duplicate sibling staves", order({branches: [line(0, {branches: [note(), note()]})]}),
      "record.children.duplicate", ["branches", 0]],
    ["an invalid child stave", order({branches: [line(0, {branches: [note({stave: "1bad"})]})]}),
      "definition.key.format", ["branches", 0, "branches", 0]],
    ["a field error two levels down", order({branches: [line(0, {branches: [note({text: undefined})]})]}),
      "rune.validate.ordinary", ["branches", 0, "branches", 0]],
    ["a child below a Rune without children, three levels down", order({branches: [line(0, {branches: [note({branches: [note()]})]})]}),
      "structure.child.unknown", ["branches", 0, "branches", 0]],
    ["a Rune name below the top", order({branches: [line(0, {rune: "line"})]}), "record.identity.missing", ["branches", 0]],
    ["a branch without a stave", order({branches: [{rune: 2, sku: "ABC-1", qty: 1}]}), "record.identity.missing", ["branches", 0]],
    ["branches that are not an array", order({branches: {0: line(0)}}), "record.branches.array", []],
    ["a branch that is not a plain object", order({branches: [[line(0)]]}), "record.shape", ["branches", 0]]
  ])("rejects %s with its path", (_label, value, rule, path) => {
    const result = validateRune(rune("orderPlaced"), value);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(innermostRule(result.error)).toBe(rule);
      expect(result.error.context.path ?? []).toEqual(path);
    }
  });

  it("checks a Rune that requires a parent on its own, children and counts included", () => {
    expect(validRune(rune("line"), {sku: "ABC-1", qty: 1, branches: [note()]})).toBeDefined();
    expect(failure(rune("line"), {sku: "ABC-1", qty: 1, branches: [note(), note({stave: "note2"})]}))
      .toEqual({rule: "structure.count.max", path: []});
  });

  it("walks deep values without recursion", () => {
    const deep = tryCreateRuneSet({
      $id: RUNE_SET_SCHEMA, rtInfo: createInfoJD("deepRunes"),
      fields: [{id: 2, key: "label", type: "str"}],
      runes: [{id: 1, name: "node", parentIds: [0, 1], childIds: [1], fields: [2]}]
    }).unwrap(), top: Value = {label: "top"};
    let at = top;
    for (let depth = 0; depth < 20000; depth += 1) {
      const child: Value = {rune: 1, stave: "child"};
      at["branches"] = [child];
      at = child;
    }
    const nodeRune = deep.getRune("node");
    expect(nodeRune && validRune(nodeRune, top)).toBeDefined();
  });
});

describe("forms", () => {
  it("validateRune, validRune and assertRune report the same failure", () => {
    const value = order({title: ""}), result = validateRune(rune("orderPlaced"), value);
    expect(result.ok).toBe(false);
    expect(validRune(rune("orderPlaced"), value)).toBeUndefined();
    expect(() => assertRune(rune("orderPlaced"), value)).toThrow(result.ok ? Error : result.error.message);
  });

  it("wraps core's error with the failing path and keeps it as the cause", () => {
    const result = validateRune(rune("orderPlaced"), order({branches: [line(0, {qty: 0})]}));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.context).toMatchObject({jdType: "RuneBoundary", operation: "validateRune",
        rule: "record.field.invalid", path: ["branches", 0]});
      expect(result.error.message).toContain("at branches.0");
      expect(result.error.cause).toBeInstanceOf(RuneTreeError);
    }
  });

  it("types the result as the caller's type", () => {
    interface OrderMessage {rune: number; title: string}
    expectTypeOf(validRune<OrderMessage>(rune("orderPlaced"), order())).toEqualTypeOf<OrderMessage | undefined>();
    expectTypeOf(assertRune<OrderMessage>(rune("orderPlaced"), order())).toEqualTypeOf<OrderMessage>();
    expectTypeOf(validRune(rune("orderPlaced"), order())).toEqualTypeOf<RuneDataJD | undefined>();
  });
});

it("accepts every record of a valid tree for its own Rune", () => {
  const tree = newTree();
  tree.addBranch("/", assertRune(rune("orderPlaced"), order({stave: "order1",
    branches: [line(0, {branches: [note()]}), line(1)]}))).unwrap();
  tree.addBranch("/", {rune: "auditEvent", stave: "event1", title: "Audit"}).unwrap();
  tree.addBranch("/", {rune: "orderCancelled", stave: "cancel1", title: "Cancelled", reason: "Late"}).unwrap();
  let count = 0;
  tree.walk((node) => {
    const record = node.toRTJ(true);
    expect(validRune(node.runeDefinition, record)).toEqual(record);
    count += 1;
  });
  expect(count).toBe(6);
});
