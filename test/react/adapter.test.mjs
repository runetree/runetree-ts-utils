// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {act, Component, createElement, StrictMode} from "react";
import {renderToString} from "react-dom/server";
import {create} from "react-test-renderer";
import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {RuneTree} from "runetree";
import fixture from "./fixtures/test-file-a.json";
import {useStaveSelector, useTreeSelector, useTreeTransaction} from "../../src/react/index.ts";

const path = "/home/home_page1/article1";
const at = tree => tree.getBranch(path).value;
const title = node => node.getKey("title").value;
const readTitle = tree => title(at(tree));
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

function trackSubscriptions(target) {
  const state = {active: 0, total: 0}, original = target.subscribe.bind(target);
  target.subscribe = (...args) => {
    const unsubscribe = original(...args);
    state.active++; state.total++;
    let live = true;
    return () => { if (live) { live = false; state.active--; } unsubscribe(); };
  };
  return state;
}

test("a transaction callback is stable per tree, returns the typed result, and drives selectors", async () => {
  const first = new RuneTree(structuredClone(fixture)), second = new RuneTree(structuredClone(fixture)), seen = [];
  function View({tree}) {
    const run = useTreeTransaction(tree);
    seen.push(run);
    const value = useTreeSelector(tree, readTitle);
    return createElement("output", {onClick: () => run(() => { at(tree).setKey("title", "Edited"); return 42; })}, value);
  }
  await act(() => { renderer = create(createElement(View, {tree: first})); });
  await act(() => renderer.update(createElement(View, {tree: first})));
  expect(seen.at(-1)).toBe(seen[0]);
  let result;
  await act(() => { result = seen[0](() => { at(first).setKey("title", "Edited"); return 42; }); });
  expect(result.ok).toBe(true);
  expect(result.value).toBe(42);
  expect(renderer.toJSON().children).toEqual(["Edited"]);
  await act(() => renderer.update(createElement(View, {tree: second})));
  expect(seen.at(-1)).not.toBe(seen[0]);
});

test("a rejected transaction returns the error result, rolls back, and leaves rendering untouched", async () => {
  const tree = new RuneTree(structuredClone(fixture)), original = readTitle(tree), snapshots = [];
  let run;
  function View() {
    run = useTreeTransaction(tree);
    const value = useTreeSelector(tree, readTitle);
    snapshots.push(value);
    return createElement("output", null, value);
  }
  await act(() => { renderer = create(createElement(View)); });
  let result;
  await act(() => {
    result = run(() => { at(tree).setKey("title", "Partial"); throw new Error("reject this write"); });
  });
  expect(result.ok).toBe(false);
  expect(readTitle(tree)).toBe(original);
  expect(renderer.toJSON().children).toEqual([original]);
  expect(snapshots).not.toContain("Partial");
});

test("selectors release every subscription on unmount under Strict Mode, including source changes", async () => {
  const first = new RuneTree(structuredClone(fixture)), second = new RuneTree(structuredClone(fixture));
  const firstSubs = trackSubscriptions(first), secondSubs = trackSubscriptions(second);
  const node = at(first), nodeSubs = trackSubscriptions(node);
  function View({tree}) {
    const value = useTreeSelector(tree, readTitle), own = useStaveSelector(node, title);
    return createElement("output", null, `${value}|${own}`);
  }
  await act(() => { renderer = create(createElement(StrictMode, null, createElement(View, {tree: first}))); });
  expect(firstSubs.active).toBe(1);
  expect(nodeSubs.active).toBe(1);
  await act(() => renderer.update(createElement(StrictMode, null, createElement(View, {tree: second}))));
  expect(firstSubs.active).toBe(0);
  expect(secondSubs.active).toBe(1);
  await act(() => renderer.unmount());
  renderer = undefined;
  expect(secondSubs.active).toBe(0);
  expect(nodeSubs.active).toBe(0);
});

test("server rendering uses getServerSnapshot, and a selector without one is client-only", () => {
  const tree = new RuneTree(structuredClone(fixture)), serverValue = "Server title";
  const getServerSnapshot = () => serverValue;
  function WithServer() {
    return createElement("output", null, useTreeSelector(tree, readTitle, {getServerSnapshot}));
  }
  function ClientOnly() {
    return createElement("output", null, useTreeSelector(tree, readTitle));
  }
  expect(renderToString(createElement(WithServer))).toContain(serverValue);
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(() => renderToString(createElement(ClientOnly))).toThrow();
  } finally {
    errors.mockRestore();
  }
});

test("snapshot caching: a selector that allocates needs isEqual, and then stays stable across unrelated renders", async () => {
  const tree = new RuneTree(structuredClone(fixture)), snapshots = [];
  const allocate = current => ({title: readTitle(current)});
  class Boundary extends Component {
    state = {failed: false};
    static getDerivedStateFromError() { return {failed: true}; }
    render() { return this.state.failed ? createElement("output", null, "failed") : this.props.children; }
  }
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    function Unstable() { return createElement("output", null, useTreeSelector(tree, allocate).title); }
    await act(() => { renderer = create(createElement(Boundary, null, createElement(Unstable))); });
    expect(JSON.stringify(renderer.toJSON())).toContain("failed");
    await act(() => renderer.unmount());
    renderer = undefined;
  } finally {
    errors.mockRestore();
  }
  const isEqual = (a, b) => a.title === b.title;
  function Stable({tick}) {
    const value = useTreeSelector(tree, allocate, {isEqual});
    snapshots.push(value);
    return createElement("output", null, `${value.title}${tick}`);
  }
  await act(() => { renderer = create(createElement(Stable, {tick: 0})); });
  await act(() => renderer.update(createElement(Stable, {tick: 1})));
  expect(new Set(snapshots).size).toBe(1);
});

test("selectors observe successful count-bound edits and preserve rejected mutations", async () => {
  const input = structuredClone(fixture);
  input.runeSet.fields = [];
  input.runeSet.runes = [{id: 1, name: "entry", minCount: 2, maxCount: 5}];
  input.data = [{rune: 1, stave: "first"}, {rune: 1, stave: "second"}];
  const tree = new RuneTree(input); let run;
  function View() {
    run = useTreeTransaction(tree);
    const count = useTreeSelector(tree, value => value.data.length);
    return createElement("output", null, String(count));
  }
  await act(() => { renderer = create(createElement(View)); });
  expect(renderer.toJSON().children).toEqual(["2"]);
  await act(() => { run(() => tree.addBranch("/", {rune: 1, stave: "third"})).unwrap(); });
  expect(renderer.toJSON().children).toEqual(["3"]);
  await act(() => { run(() => tree.deleteBranch("/first")).unwrap(); });
  expect(renderer.toJSON().children).toEqual(["2"]);
  const before = tree.toRTJ();
  await act(() => { expect(run(() => tree.deleteBranch("/second")).ok).toBe(false); });
  expect(tree.toRTJ()).toEqual(before);
  expect(renderer.toJSON().children).toEqual(["2"]);
});
