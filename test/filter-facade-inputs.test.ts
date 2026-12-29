// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Input guards of the filter facade: validateAll options, output filters that reject with a non-facade
// error, and the per-node key, overwrite, reserved-member and detached-node checks.

import {describe, expect, it} from "vitest";
import {RuneTree, RuneTreeError, RuneTreeErrorCode, resultError, resultOk, type IRuneData, type IRuneTree} from "runetree";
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
  const configuration = async (options: unknown) => facadeFailure(await setup().facade.validateAll(<never>options));

  it.each([["null", null], ["an array", []], ["a number", 5], ["a string", "max"]])("rejects %s", async (_label, options) => {
    const error = await configuration(options);
    expect(error.code).toBe("CONFIGURATION");
    expect(error.message).toMatch(/plain object/);
  });

  it("rejects an object with a non-plain prototype", async () => {
    expect((await configuration(Object.create({maxDiagnostics: 1}))).message).toMatch(/plain object/);
    expect((await configuration(new (class Options {})())).message).toMatch(/plain object/);
  });

  it("rejects a getter or a non-enumerable maxDiagnostics", async () => {
    const getter = {};
    Object.defineProperty(getter, "maxDiagnostics", {get: () => 1, enumerable: true});
    const hidden = {};
    Object.defineProperty(hidden, "maxDiagnostics", {value: 1, enumerable: false});
    for (const options of [getter, hidden]) {
      expect((await configuration(options)).message).toMatch(/enumerable data properties/);
    }
  });

  it("treats maxDiagnostics: undefined as the default and accepts a null-prototype object", async () => {
    const {facade} = setup(), bare = Object.assign(Object.create(null), {maxDiagnostics: 2});
    expect((await facade.validateAll({maxDiagnostics: undefined})).unwrap()).toMatchObject({valid: true, complete: true});
    expect((await facade.validateAll(bare)).unwrap()).toMatchObject({valid: true, complete: true});
  });
});

describe("validateAll output rejections", () => {
  it("reports a rejection that is not a FilterFacadeError as a VALIDATION diagnostic", async () => {
    const rejecting = defineFilter({
      id: "core-style-rejection", type: "str", pattern: /^code$/,
      input: (value: string) => resultOk(value),
      output: () => resultError(new RuneTreeError(RuneTreeErrorCode.INVALID_JD, "[runetree] test.rejected"))
    });
    const report = (await setup([rejecting]).facade.validateAll()).unwrap();
    expect(report).toMatchObject({valid: false, complete: true});
    expect(report.diagnostics).toHaveLength(1);
    expect(report.diagnostics[0]).toMatchObject({code: "VALIDATION", fieldKey: "code", filterId: "core-style-rejection"});
  });
});

describe("node key guards", () => {
  it.each([
    ["getKey", async (node: FilteredNode) => node.getKey(<never>5)],
    ["setKey", async (node: FilteredNode) => node.setKey(<never>5, "x")],
    ["deleteKey", async (node: FilteredNode) => node.deleteKey(<never>5)]
  ])("%s rejects a non-string key", async (_label, call) => {
    const error = facadeFailure(await call(setup().account));
    expect(error.code).toBe("UNSUPPORTED");
    expect(error.message).toMatch(/must be a string/);
  });

  it.each(["rune", "stave", "branches", "rtInfo", "__proto__", "constructor"])("deleteKey refuses the reserved member %s", async (key) => {
    const {account} = setup(), error = facadeFailure(account.deleteKey(key));
    expect(error.code).toBe("UNSUPPORTED");
    expect(error.message).toContain(`'${key}'`);
  });

  it("deleteKey removes an optional field through core", async () => {
    const {tree, account} = setup();
    (await account.setKey("note", "kept")).unwrap();
    expect(account.deleteKey("note").unwrap()).toBe(true);
    expect((<IRuneData>tree.getBranch("/acct1").unwrap()).getKey("note").unwrap()).toBeUndefined();
  });

  it("setKey on a field without a filter stores the value unchanged", async () => {
    const {tree, account} = setup();
    expect((await account.setKey("note", "Plain text")).unwrap()).toBe(true);
    expect((<IRuneData>tree.getBranch("/acct1").unwrap()).getKey("note").unwrap()).toBe("Plain text");
  });

  it("setKey on an undeclared key is rejected by core", async () => {
    const result = (await setup().account.setKey("colour", "red"));
    expect(result.ok).toBe(false);
    expect(result.error).toBeInstanceOf(RuneTreeError);
  });

  it("updateKeys rejects a non-boolean overwrite option", async () => {
    const error = facadeFailure(await setup().account.updateKeys({note: "x"}, {overwrite: <never>"yes"}));
    expect(error.code).toBe("UNSUPPORTED");
    expect(error.message).toMatch(/overwrite option must be a boolean/);
  });

  it("updateKeys rejects the former positional boolean with a migration hint", async () => {
    const error = facadeFailure(await setup().account.updateKeys({note: "x"}, <never>true));
    expect(error.code).toBe("UNSUPPORTED");
    expect(error.message).toMatch(/pass \{overwrite: true\}/);
  });

  it.each([
    ["getKey", (node: FilteredNode) => node.getKey("code", <never>{signal: "nope"})],
    ["setKey", (node: FilteredNode) => node.setKey("code", "x", <never>{extra: 1})],
    ["updateKeys", (node: FilteredNode) => node.updateKeys({}, <never>[])]
  ])("%s rejects malformed operation options", async (_label, call) => {
    expect(facadeFailure(await call(setup().account)).code).toBe("UNSUPPORTED");
  });
});

describe("detached nodes", () => {
  it.each([
    ["getKey", async (node: FilteredNode) => node.getKey("code")],
    ["setKey", async (node: FilteredNode) => node.setKey("code", "def")],
    ["deleteKey", async (node: FilteredNode) => node.deleteKey("note")],
    ["updateKeys", async (node: FilteredNode) => node.updateKeys({note: "x"})],
    ["getBranch", async (node: FilteredNode) => node.getBranch("first1")]
  ])("%s fails once the node has been removed from the tree", async (operation, call) => {
    const {tree, account} = setup();
    tree.deleteBranch("/acct1").unwrap();
    const result = await call(account);
    expect(result.ok).toBe(false);
    expect(result.error).toBeInstanceOf(RuneTreeError);
    expect((<RuneTreeError>result.error).code).toBe(RuneTreeErrorCode.MISSING_REFERENCE);
    expect((<RuneTreeError>result.error).context.operation).toBe(`FilterFacade.${operation}`);
  });

  it("getBranch on an attached node wraps the child", async () => {
    const child = <FilteredNode>setup().account.getBranch("first1").unwrap();
    expect((await child.getKey("amount")).unwrap()).toBe("10");
  });
});
