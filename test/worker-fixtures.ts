// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {RuneTree, RUNETREE_SCHEMA, RUNE_SET_SCHEMA, createInfoJD, tryParsePortableRuneTree, type IRuneData} from "runetree";

export function document(indexed = false) {
  const tree = new RuneTree({
    $id: RUNETREE_SCHEMA, rtInfo: createInfoJD("workerProbe"),
    runeSet: {
      $id: RUNE_SET_SCHEMA, rtInfo: createInfoJD("workerProbeRunes"),
      fields: [{id: 2, key: "title", type: "str", required: true}, {id: 3, key: "notes", type: "str"}],
      runes: [
        {id: 1, name: "folder", childIds: [2], fields: [2], childKeys: indexed ? "indexed" : "named"},
        {id: 2, name: "entry", parentIds: [1], fields: [2, 3], dataInfo: true}
      ]
    },
    data: [
      {rune: 1, stave: "left", title: "Left", branches: [
        {rune: 2, stave: indexed ? "rtIdx0" : "first", title: "First", notes: "optional"},
        {rune: 2, stave: indexed ? "rtIdx1" : "second", title: "Second"}
      ]},
      {rune: 1, stave: "right", title: "Right"}
    ]
  });
  const snapshot = tree.toRTJ();
  return {snapshot, tree: tryParsePortableRuneTree(JSON.stringify(snapshot), {expect: snapshot.runeSet}).unwrap()};
}

export function node(tree: ReturnType<typeof document>["tree"], path: string): IRuneData {
  const found = tree.getBranch(path).unwrap();
  if (Array.isArray(found)) throw new Error("Expected one node");
  return found;
}

