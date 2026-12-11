// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {act, createElement, useLayoutEffect} from "react";
import {create} from "react-test-renderer";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {RuneTree} from "runetree";
import fixture from "./fixtures/test-file-a.json";
import {useStaveSelector, useTreeSelector} from "../../src/react/index.ts";

const path = "/home/home_page1/article1";
const title = node => node.getKey("title").value;
const at = (tree, path) => tree.getBranch(path).value;
const readPath = tree => title(at(tree, path));
let renderer;

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(async () => {
  try {
    await act(() => renderer?.unmount());
    renderer = undefined;
  } finally {
    vi.unstubAllGlobals();
  }
});

test("tree selection rebinds at the same path while Stave selection follows identity", async () => {
  const tree = new RuneTree(structuredClone(fixture)), original = at(tree, path);
  function View() {
    const selected = useTreeSelector(tree, readPath);
    const retained = useStaveSelector(original, title);
    return createElement("output", null, [selected, retained].join("|"));
  }
  await act(() => { renderer = create(createElement(View)); });
  await act(() => {
    expect(tree.manage(draft => {
      const removed = draft.deleteBranch(path);
      expect(removed).toBe(original);
      draft.addBranch("/home/home_page1", {...original.toRTJ(true), title: "Replacement"});
    }).ok).toBe(true);
  });
  expect(at(tree, path)).not.toBe(original);
  expect(renderer.toJSON().children).toEqual(["Replacement|" + title(original)]);
  await act(() => { expect(original.setKey("title", "Detached").ok).toBe(true); });
  expect(renderer.toJSON().children).toEqual(["Replacement|Detached"]);
});

test("a cached projection survives unrelated edits and sees updates before subscription", async () => {
  const tree = new RuneTree(structuredClone(fixture)), node = at(tree, path), snapshots = [];
  const select = current => Object.freeze({title: title(current)});
  const isEqual = (a, b) => a.title === b.title;
  function View({selector = select, comparator = isEqual}) {
    const value = useStaveSelector(node, selector, {isEqual: comparator});
    snapshots.push(value);
    useLayoutEffect(() => { node.setKey("title", "Layout edit"); }, []);
    return createElement("output", null, value.title);
  }
  await act(() => { renderer = create(createElement(View)); });
  expect(renderer.toJSON().children).toEqual(["Layout edit"]);
  const cached = snapshots.at(-1), renders = snapshots.length;
  await act(() => { expect(tree.setNameLang("renamed.json").ok).toBe(true); });
  expect(snapshots).toHaveLength(renders);
  await act(() => renderer.update(createElement(View)));
  expect(snapshots.at(-1)).toBe(cached);
  const uppercase = current => Object.freeze({title: title(current).toUpperCase()});
  await act(() => renderer.update(createElement(View, {selector: uppercase})));
  expect(renderer.toJSON().children).toEqual(["LAYOUT EDIT"]);
});

test("children scope invalidates a branch projection and honors comparator changes", async () => {
  const tree = new RuneTree(structuredClone(fixture)), node = at(tree, path), parent = node.parent;
  const select = current => Object.freeze(current.branches.map(title));
  const sameRows = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
  const ignoreUpdates = () => true;
  function View({isEqual}) {
    const rows = useStaveSelector(parent, select, {children: true, isEqual});
    return createElement("output", null, rows.join("|"));
  }
  await act(() => { renderer = create(createElement(View, {isEqual: ignoreUpdates})); });
  const initial = renderer.toJSON().children;
  await act(() => { expect(node.setKey("title", "Child edit").ok).toBe(true); });
  expect(renderer.toJSON().children).toEqual(initial);
  await act(() => renderer.update(createElement(View, {isEqual: sameRows})));
  expect(renderer.toJSON().children[0]).toContain("Child edit");
  await act(() => { expect(node.setKey("title", "Next edit").ok).toBe(true); });
  expect(renderer.toJSON().children[0]).toContain("Next edit");
});
