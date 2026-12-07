// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {act, Component, createElement, StrictMode, useState} from "react";
import {create} from "react-test-renderer";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {RuneTree} from "runetree";
import fixture from "./fixtures/test-file-a.json";
import {createRuneTreeContext, useTreeCommitEffect} from "../../src/react/index.ts";

const path = "/home/home_page1/article1";
const at = tree => tree.getBranch(path).value;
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

function track(target) {
  const state = {active: 0}, original = target.subscribe.bind(target);
  target.subscribe = (...args) => {
    const unsubscribe = original(...args);
    state.active++;
    let live = true;
    return () => { if (live) { live = false; state.active--; } unsubscribe(); };
  };
  return state;
}

test("commit effects start after mount without replay and deliver typed batches", async () => {
  const tree = new RuneTree(structuredClone(fixture)), batches = [];
  tree.setNameLang("before.json");
  function View() {
    useTreeCommitEffect(tree, batch => batches.push(batch));
    return null;
  }
  await act(() => { renderer = create(createElement(View)); });
  expect(batches).toHaveLength(0);
  await act(() => { expect(at(tree).setKey("title", "Committed").ok).toBe(true); });
  expect(batches).toHaveLength(1);
  expect(batches[0]).toBeTypeOf("object");
});

test("commit effects call the latest callback and honor enabled, tree changes and unmount", async () => {
  const first = new RuneTree(structuredClone(fixture)), second = new RuneTree(structuredClone(fixture));
  const firstSubs = track(first), secondSubs = track(second), calls = [];
  let setLabel;
  function View({tree, enabled}) {
    const [label, set] = useState("one");
    setLabel = set;
    useTreeCommitEffect(tree, () => calls.push(label), {enabled});
    return null;
  }
  const mount = (tree, enabled = true) => createElement(StrictMode, null, createElement(View, {tree, enabled}));
  await act(() => { renderer = create(mount(first)); });
  expect(firstSubs.active).toBe(1);
  await act(() => { setLabel("two"); });
  expect(firstSubs.active).toBe(1);
  await act(() => { at(first).setKey("title", "A"); });
  expect(calls).toEqual(["two"]);
  await act(() => renderer.update(mount(first, false)));
  expect(firstSubs.active).toBe(0);
  await act(() => { at(first).setKey("title", "B"); });
  expect(calls).toEqual(["two"]);
  await act(() => renderer.update(mount(second)));
  expect(secondSubs.active).toBe(1);
  await act(() => { at(second).setKey("title", "C"); });
  expect(calls).toEqual(["two", "two"]);
  await act(() => renderer.unmount());
  renderer = undefined;
  expect(secondSubs.active).toBe(0);
});

test("context supplies the nearest tree, supports nesting, and fails clearly without a provider", async () => {
  const outer = new RuneTree(structuredClone(fixture)), inner = new RuneTree(structuredClone(fixture));
  const {Provider, useTree} = createRuneTreeContext("Doc");
  const names = [];
  function Reader({tag}) { const tree = useTree(); names.push(`${tag}:${tree === outer ? "outer" : tree === inner ? "inner" : "other"}`); return null; }
  await act(() => {
    renderer = create(createElement(Provider, {tree: outer},
      createElement(Reader, {tag: "a"}),
      createElement(Provider, {tree: inner}, createElement(Reader, {tag: "b"})),
      createElement(Reader, {tag: "c"})));
  });
  expect([...new Set(names)].sort()).toEqual(["a:outer", "b:inner", "c:outer"]);
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    class Boundary extends Component {
      state = {message: null};
      static getDerivedStateFromError(error) { return {message: error.message}; }
      render() { return this.state.message ? createElement("output", null, this.state.message) : this.props.children; }
    }
    await act(() => { renderer = create(createElement(Boundary, null, createElement(Reader, {tag: "x"}))); });
    expect(JSON.stringify(renderer.toJSON())).toMatch(/outside a Doc Provider/);
  } finally {
    errors.mockRestore();
  }
});
