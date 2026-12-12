// SPDX-FileCopyrightText: 2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Input guards of the filter facade: validateAll options, output filters that reject with a non-facade
// error, and the per-node key, overwrite, reserved-member and detached-node checks.

import {describe, expect, it} from "vitest";
import {RuneTree, RuneTreeError, RuneTreeErrorCode, resultError, resultOk, type IRuneTree} from "runetree";
import {defineRuneSet} from "../src/builder/index.js";
import {FilterFacadeError, createFilterFacade, defineFilter, type FilteredNode} from "../src/filter-facade/index.js";

const runes = defineRuneSet("ledgerInputs", [
  {account: {branches: ["entry"], fields: {code: "str", note: {type: "str", required: false}}}},
  {entry: {parents: ["account"], fields: {amount: "str"}}}
]);

/** Stored codes are upper case; the application reads and writes lower case. */
const codeFilter = defineFilter({
  id: "code-case", type: "str", pattern: /^code$/,
  input: (value: string) => resultOk(value.toUpperCase()),
  output: (value) => resultOk(value.toLowerCase())
});

function setup(filters = [codeFilter]) {
  const tree: IRuneTree = new RuneTree(runes);
  tree.addBranch("/", {rune: "account", stave: "acct1", code: "ABC"}).unwrap();
  tree.addBranch("/acct1", {rune: "entry", stave: "first1", amount: "10"}).unwrap();
  const facade = createFilterFacade(tree, filters).unwrap(),
    account = <FilteredNode>facade.getBranch("/acct1").unwrap();
  return {tree, facade, account};
}

function facadeFailure(result: {ok: boolean; error?: unknown}): FilterFacadeError {
  expect(result.ok).toBe(false);
  expect(result.error).toBeInstanceOf(FilterFacadeError);
  return <FilterFacadeError>result.error;
}

describe("validateAll options", () => {
  const configuration = (options: unknown) => facadeFailure(setup().facade.validateAll(<never>options));

  it.each([["null", null], ["an array", []], ["a number", 5], ["a string", "max"]])("rejects %s", (_label, options) => {
    const error = configuration(options);
    expect(error.code).toBe("CONFIGURATION");
    expect(error.message).toMatch(/plain object/);
  });

  it("rejects an object with a non-plain prototype", () => {
    expect(configuration(Object.create({maxDiagnostics: 1})).message).toMatch(/plain object/);
    expect(configuration(new (class Options {})()).message).toMatch(/plain object/);
  });

  it("rejects a getter or a non-enumerable maxDiagnostics", () => {
    const getter = {};
    Object.defineProperty(getter, "maxDiagnostics", {get: () => 1, enumerable: true});
    const hidden = {};
    Object.defineProperty(hidden, "maxDiagnostics", {value: 1, enumerable: false});
    for (const options of [getter, hidden]) {
      expect(configuration(options).message).toMatch(/enumerable data properties/);
    }
  });

  it("treats maxDiagnostics: undefined as the default and accepts a null-prototype object", () => {
    const {facade} = setup(), bare = Object.assign(Object.create(null), {maxDiagnostics: 2});
    expect(facade.validateAll({maxDiagnostics: undefined}).unwrap()).toMatchObject({valid: true, complete: true});
    expect(facade.validateAll(bare).unwrap()).toMatchObject({valid: true, complete: true});
  });
});

describe("validateAll output rejections", () => {
  it("reports a rejection that is not a FilterFacadeError as a VALIDATION diagnostic", () => {
    const rejecting = defineFilter({
      id: "core-style-rejection", type: "str", pattern: /^code$/,
      input: (value: string) => resultOk(value),
      output: () => resultError(new RuneTreeError(RuneTreeErrorCode.INVALID_JD, "[runetree] test.rejected"))
    });
    const report = setup([rejecting]).facade.validateAll().unwrap();
    expect(report).toMatchObject({valid: false, complete: true});
    expect(report.diagnostics).toHaveLength(1);
    expect(report.diagnostics[0]).toMatchObject({code: "VALIDATION", fieldKey: "code", filterId: "core-style-rejection"});
  });
});

describe("node key guards", () => {
  it.each([
    ["getKey", (node: FilteredNode) => node.getKey(<never>5)],
    ["setKey", (node: FilteredNode) => node.setKey(<never>5, "x")],
    ["deleteKey", (node: FilteredNode) => node.deleteKey(<never>5)]
  ])("%s rejects a non-string key", (_label, call) => {
    const error = facadeFailure(call(setup().account));
    expect(error.code).toBe("UNSUPPORTED");
    expect(error.message).toMatch(/must be a string/);
  });

  it.each(["rune", "stave", "branches", "rtInfo", "__proto__", "constructor"])("deleteKey refuses the reserved member %s", (key) => {
    const {account} = setup(), error = facadeFailure(account.deleteKey(key));
    expect(error.code).toBe("UNSUPPORTED");
    expect(error.message).toContain(`'${key}'`);
  });

  it("deleteKey removes an optional field through core", () => {
    const {tree, account} = setup();
    account.setKey("note", "kept").unwrap();
    expect(account.deleteKey("note").unwrap()).toBe(true);
    expect((<FilteredNode><unknown>tree.getBranch("/acct1").unwrap()).getKey("note").unwrap()).toBeUndefined();
  });

  it("setKey on a field without a filter stores the value unchanged", () => {
    const {tree, account} = setup();
    expect(account.setKey("note", "Plain text").unwrap()).toBe(true);
    expect((<FilteredNode><unknown>tree.getBranch("/acct1").unwrap()).getKey("note").unwrap()).toBe("Plain text");
  });

  it("setKey on an undeclared key is rejected by core", () => {
    const result = setup().account.setKey("colour", "red");
    expect(result.ok).toBe(false);
    expect(result.error).toBeInstanceOf(RuneTreeError);
  });

  it("updateKeys rejects a non-boolean overwrite", () => {
    const error = facadeFailure(setup().account.updateKeys({note: "x"}, <never>"yes"));
    expect(error.code).toBe("UNSUPPORTED");
    expect(error.message).toMatch(/overwrite argument must be a boolean/);
  });
});

describe("detached nodes", () => {
  it.each([
    ["getKey", (node: FilteredNode) => node.getKey("code")],
    ["setKey", (node: FilteredNode) => node.setKey("code", "def")],
    ["deleteKey", (node: FilteredNode) => node.deleteKey("note")],
    ["updateKeys", (node: FilteredNode) => node.updateKeys({note: "x"})],
    ["getBranch", (node: FilteredNode) => node.getBranch("first1")]
  ])("%s fails once the node has been removed from the tree", (operation, call) => {
    const {tree, account} = setup();
    tree.deleteBranch("/acct1").unwrap();
    const result = call(account);
    expect(result.ok).toBe(false);
    expect(result.error).toBeInstanceOf(RuneTreeError);
    expect((<RuneTreeError>result.error).code).toBe(RuneTreeErrorCode.MISSING_REFERENCE);
    expect((<RuneTreeError>result.error).context.operation).toBe(`FilterFacade.${operation}`);
  });

  it("getBranch on an attached node wraps the child", () => {
    const child = <FilteredNode>setup().account.getBranch("first1").unwrap();
    expect(child.getKey("amount").unwrap()).toBe("10");
  });
});
