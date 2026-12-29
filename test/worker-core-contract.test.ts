// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Public-core behavior required by the planned worker host. No sibling core or fixture qualification.
import {describe, expect, test} from "vitest";
import {tryParsePortableRuneTree} from "runetree";
import {document, node} from "./worker-fixtures.js";


describe("worker host public-core prerequisites", () => {
  test("loads original text and bytes with a host-owned expected RuneSet; failed load can be retried", () => {
    const {snapshot} = document();
    expect(tryParsePortableRuneTree("{", {expect: snapshot.runeSet}).ok).toBe(false);
    const input = new TextEncoder().encode(JSON.stringify(snapshot));
    const copy = input.slice();
    const loaded = tryParsePortableRuneTree(input, {expect: snapshot.runeSet}).unwrap();
    expect(loaded.toRTJ()).toEqual(snapshot);
    expect(input).toEqual(copy);
    expect(tryParsePortableRuneTree(input, {expect: snapshot.runeSet, maxBytes: 1}).ok).toBe(false);
  });

  test("root lookup is an array; a draft rejects it as a single-node path", () => {
    const {tree} = document();
    expect(tree.getBranch("/").unwrap()).toHaveLength(2);
    const read = tree.manage((draft) => draft.get("/"));
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.error.context.rule).toBe("draft.path.multiple");
  });

  test("publishes one synchronous batch for an ordered multi-command edit", () => {
    const {tree} = document(), order: string[] = [];
    let revision = 0;
    const observed: unknown[] = [];
    tree.subscribe((batch) => {
      revision++;
      observed.push([batch.kind, node(tree, "/left/first").getKey("title").unwrap(),
        node(tree, "/left/second").getKey("notes").unwrap()]);
      order.push("notification");
    });
    const result = tree.manage((draft) => {
      draft.set("/left/first", "title", "Updated");
      draft.update("/left/second", {notes: "Second note"});
      expect(revision).toBe(0);
    });
    order.push("response");
    expect(result.ok).toBe(true);
    expect(revision).toBe(1);
    expect(observed).toEqual([["transaction", "Updated", "Second note"]]);
    expect(order).toEqual(["notification", "response"]);
  });

  test("rolls back fields, structure, and metadata when a later command fails", () => {
    const {tree} = document(), before = tree.toRTJ();
    let batches = 0;
    tree.subscribe(() => batches++);
    const result = tree.manage((draft) => {
      draft.set("/left/first", "title", "Changed");
      draft.move("/left/first", "/right");
      draft.addBranch("/left", {rune: "entry", stave: "newEntry", title: "New"});
      draft.set("/left/second", "title", 42);
    });
    expect(result.ok).toBe(false);
    expect(tree.toRTJ()).toEqual(before);
    expect(batches).toBe(0);
    if (!result.ok) expect(result.error.context.rule).toBeTruthy();
  });

  test("distinguishes empty and positional no-ops from accepted same-value field writes", () => {
    const {tree} = document();
    let batches = 0;
    tree.subscribe(() => batches++);
    expect(tree.manage(() => undefined).ok).toBe(true);
    expect(tree.manage((draft) => draft.reorder("/left/first", 0)).ok).toBe(true);
    expect(batches).toBe(0);
    expect(tree.manage((draft) => draft.set("/left/first", "title", "First")).unwrap()).toBe(true);
    expect(batches).toBe(1);
  });

  test("maps rename, reorder, move, add and delete against preceding command state", () => {
    const {tree} = document();
    const result = tree.manage((draft) => {
      draft.rename("/left/first", "renamed");
      draft.reorder("/left/renamed", 1);
      expect(draft.get("/left").getBranchStaves()).toEqual(["second", "renamed"]);
      draft.move("/left/renamed", "/right", 0);
      const added = draft.addBranch("/right", {rune: "entry", stave: "added", title: "Added"});
      draft.deleteBranch("/right/added");
      expect(added.parent).toBeNull();
    });
    expect(result.ok).toBe(true);
    expect(node(tree, "/left").getBranchStaves()).toEqual(["second"]);
    expect(node(tree, "/right").getBranchStaves()).toEqual(["renamed"]);
  });

  test("resolves indexed paths after each command rather than against the initial snapshot", () => {
    const {tree} = document(true);
    expect(tree.manage((draft) => {
      draft.reorder("/left/rtIdx0", 1);
      draft.set("/left/rtIdx0", "title", "Was second");
      draft.move("/left/rtIdx1", "/right");
    }).ok).toBe(true);
    expect(node(tree, "/left/rtIdx0").getKey("title").unwrap()).toBe("Was second");
    expect(node(tree, "/right/rtIdx0").getKey("title").unwrap()).toBe("First");
  });

  test("supports atomic field deletion through draft.set with undefined", () => {
    const {tree} = document();
    expect(tree.manage((draft) => draft.set("/left/first", "notes", undefined)).unwrap()).toBe(true);
    expect(node(tree, "/left/first").getKey("notes").unwrap()).toBeUndefined();
    const before = tree.toRTJ();
    expect(tree.manage((draft) => draft.set("/left/first", "title", undefined)).ok).toBe(false);
    expect(tree.toRTJ()).toEqual(before);
  });

  test("observes metadata-only commits and rolls metadata back within manage", () => {
    const {tree} = document();
    let batches = 0;
    tree.subscribe(() => batches++);
    expect(tree.manage((draft) => draft.tree.setNameLang("renamedDocument", "en").unwrap()).ok).toBe(true);
    expect(tree.rtInfo.name).toBe("renamedDocument");
    expect(tree.lang).toBe("en");
    expect(batches).toBe(1);
    const before = tree.toRTJ();
    expect(tree.manage((draft) => {
      draft.tree.setNameLang("rolledBack", "fr").unwrap();
      draft.set("/left/first", "title", false);
    }).ok).toBe(false);
    expect(tree.toRTJ()).toEqual(before);
    expect(batches).toBe(1);
    expect(tree.setNameLang("renamedDocument", "en").unwrap()).toBe(true);
    expect(batches).toBe(1);
  });

  test("snapshot and node exports are detached from the authoritative tree", () => {
    const {tree} = document(), before = tree.toRTJ(), exported = tree.toRTJ();
    const branch = node(tree, "/left").toRTJ(true);
    exported.rtInfo.name = "callerMutation";
    exported.runeSet.fields.length = 0;
    branch.branches![0]!.title = "callerMutation";
    expect(tree.toRTJ()).toEqual(before);
  });
});
