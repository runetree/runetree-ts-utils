// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Where placeHolderRune places a record to prove it valid: deep ancestor chains, reuse of required
// ancestors, replacement at maxCount, unreachable runes, and the generation depth limit.

import {describe, expect, it} from "vitest";
import {RUNE_SET_SCHEMA, createInfoJD, tryCreateRuneSet, type RuneSetJD} from "runetree";
import {defineRuneSet} from "../src/builder/index.js";
import {ContractError, placeHolderData, placeHolderRune} from "../src/authoring/index.js";

function contractError(action: () => unknown): ContractError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(ContractError);
    return <ContractError>error;
  }
  throw new Error("Expected a ContractError.");
}

describe("ancestor chains", () => {
  const catalog = defineRuneSet("catalogPlacement", [
    {library: {branches: ["shelf"], fields: {name: "str"}}},
    {shelf: {parents: ["library"], branches: ["book"], fields: {label: "str"}}},
    {book: {parents: ["shelf"], branches: ["author"], fields: {title: "str"}}},
    {author: {parents: ["book"], fields: {name: "str"}}}
  ]);

  it("places a rune three levels below the root", () => {
    const result = placeHolderRune(catalog, "author");
    expect(result.value).toMatchObject({rune: catalog.getRune("author")?.id, name: "_placeholder"});
    expect(result.placeholders).toEqual([{path: `/${result.value.stave}`, key: "name", value: "_placeholder"}]);
  });

  it("places each rune of the chain", () => {
    for (const name of ["library", "shelf", "book"]) {
      expect(placeHolderRune(catalog, name).value.rune).toBe(catalog.getRune(name)?.id);
    }
  });
});

describe("required ancestors", () => {
  it("reuses a required root instead of adding a second one", () => {
    const runes = defineRuneSet("requiredRoot", [
      {settings: {rule: "req_single", branches: ["option"], fields: {title: "str"}}},
      {option: {parents: ["settings"], fields: {label: "str"}}}
    ]);
    const data = placeHolderData(runes).value;
    expect(data.filter((record) => record.rune === runes.getRune("settings")?.id)).toHaveLength(1);
    expect(placeHolderRune(runes, "option").value).toMatchObject({rune: runes.getRune("option")?.id, label: "_placeholder"});
  });

  it("replaces the required child when the rune is already at its maxCount", () => {
    const runes = defineRuneSet("cappedChild", [
      {profile: {branches: ["avatar"], fields: {name: "str"}}},
      {avatar: {rule: "req_single", parents: ["profile"], fields: {url: "str"}}}
    ]);
    const avatar = runes.getRune("avatar");
    expect(avatar?.minCount).toBe(1);
    expect(avatar?.maxCount).toBe(1);
    expect(placeHolderRune(runes, "avatar").value).toMatchObject({rune: avatar?.id, url: "_placeholder"});
  });
});

describe("unplaceable runes", () => {
  it("rejects a rune whose parents cannot be reached from a document root", () => {
    const definition: RuneSetJD = {
      $id: RUNE_SET_SCHEMA, rtInfo: createInfoJD("islandRunes"),
      fields: [{id: 2, key: "label", type: "str", required: true}],
      runes: [
        {id: 1, name: "root", fields: [2]},
        {id: 2, name: "island", parentIds: [3], childIds: [3], fields: [2]},
        {id: 3, name: "islet", parentIds: [2], childIds: [2], fields: [2]}
      ]
    };
    // Core accepts the pair (each is the other's parent); only authoring finds that neither can be placed.
    const runeSet = tryCreateRuneSet(definition).unwrap(),
      error = contractError(() => placeHolderRune(runeSet, "island"));
    expect(error.code).toBe("INVALID_VALUE");
    expect(error.message).toContain("no reachable parent");
  });
});

describe("generation limits", () => {
  const nested = defineRuneSet("requiredChain", [
    {level1: {rule: "req_single", branches: ["level2"], fields: {name: "str"}}},
    {level2: {rule: "req_single", parents: ["level1"], branches: ["level3"], fields: {name: "str"}}},
    {level3: {rule: "req_single", parents: ["level2"], branches: ["level4"], fields: {name: "str"}}},
    {level4: {rule: "req_single", parents: ["level3"], fields: {name: "str"}}}
  ]);

  it("builds a required chain within the depth limit", () => {
    const data = placeHolderData(nested).value;
    expect(data).toHaveLength(1);
    expect(data[0]?.branches?.[0]?.branches?.[0]?.branches).toHaveLength(1);
  });

  it("stops at limits.maxDepth", () => {
    const error = contractError(() => placeHolderData(nested, {limits: {maxDepth: 2}}));
    expect(error.code).toBe("LIMIT");
    expect(error.message).toContain("maxDepth (2)");
  });
});
