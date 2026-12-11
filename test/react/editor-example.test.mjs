// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {act, createElement} from "react";
import {create} from "react-test-renderer";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {RuneTree} from "runetree";
import fixture from "./fixtures/test-file-a.json";
import {Autosave, EditorProvider, NodeTitle, RenameButton, TitleList} from "../../examples/editor.mjs";

const parent = "/home/home_page1", path = parent + "/article1";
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

const texts = tree => JSON.stringify(tree.toJSON());

test("an editor composed from the adapter renders, edits, autosaves and survives node replacement", async () => {
  const tree = new RuneTree(structuredClone(fixture)), saves = [], rejected = [];
  const node = tree.getBranch(path).value;
  function App() {
    return createElement(EditorProvider, {tree},
      createElement(TitleList, {parentPath: parent}),
      createElement(NodeTitle, {node}),
      createElement(RenameButton, {path, nextTitle: "Renamed", onRejected: result => rejected.push(result)}),
      createElement(RenameButton, {path, nextTitle: 123, onRejected: result => rejected.push(result)}),
      createElement(Autosave, {onSave: json => saves.push(json)}));
  }
  await act(() => { renderer = create(createElement(App)); });
  expect(saves).toHaveLength(0);
  const buttons = renderer.root.findAllByType("button");
  await act(() => buttons[0].props.onClick());
  expect(texts(renderer)).toContain("Renamed");
  expect(saves).toHaveLength(1);
  expect(rejected).toHaveLength(0);
  const before = tree.toRTJ();
  await act(() => buttons[1].props.onClick());
  expect(rejected).toHaveLength(1);
  expect(rejected[0].ok).toBe(false);
  expect(saves).toHaveLength(1);
  expect(tree.toRTJ()).toEqual(before);
  await act(() => {
    expect(tree.manage(draft => {
      const removed = draft.deleteBranch(path);
      draft.addBranch(parent, {...removed.toRTJ(true), title: "Replacement"});
    }).ok).toBe(true);
  });
  expect(texts(renderer)).toContain("Replacement");
  expect(saves).toHaveLength(2);
});
