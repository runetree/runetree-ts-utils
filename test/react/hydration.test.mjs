// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment jsdom
import {act, createElement} from "react";
import {hydrateRoot} from "react-dom/client";
import {renderToString} from "react-dom/server";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {RuneTree} from "runetree";
import fixture from "./fixtures/test-file-a.json";
import {useTreeSelector} from "../../src/react/index.ts";

const path = "/home/home_page1/article1";
const readTitle = tree => tree.getBranch(path).value.getKey("title").value;
let root, container;

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(async () => {
  try {
    if (root) await act(() => root.unmount());
    container?.remove();
  } finally {
    root = container = undefined;
    vi.unstubAllGlobals();
  }
});

// The server and the client both start from the same serialized initial state.
const serialized = JSON.stringify(fixture);
const initialTitle = readTitle(new RuneTree(JSON.parse(serialized)));
const getServerSnapshot = () => initialTitle;
const View = ({tree}) => createElement("output", null, useTreeSelector(tree, readTitle, {getServerSnapshot}));

test("hydration with the same serialized state matches, then follows later commits", async () => {
  const serverTree = new RuneTree(JSON.parse(serialized)), clientTree = new RuneTree(JSON.parse(serialized));
  container = document.createElement("div");
  container.innerHTML = renderToString(createElement(View, {tree: serverTree}));
  document.body.append(container);
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await act(() => { root = hydrateRoot(container, createElement(View, {tree: clientTree})); });
    expect(errors).not.toHaveBeenCalled();
  } finally {
    errors.mockRestore();
  }
  expect(container.textContent).toBe(initialTitle);
  await act(() => { clientTree.getBranch(path).value.setKey("title", "After hydration"); });
  expect(container.textContent).toBe("After hydration");
});
