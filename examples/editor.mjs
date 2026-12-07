// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// A small editor built from the public adapter API. It is also exercised by test/editor-example.test.mjs.
// Pattern: select through the tree (paths can resolve to replacement nodes), write through one transaction,
// and autosave from commits.
import {createElement} from "react";
import {createRuneTreeContext, useStaveSelector, useTreeCommitEffect, useTreeSelector, useTreeTransaction} from "../src/react/index.ts";

export const {Provider: EditorProvider, useTree: useEditorTree} = createRuneTreeContext("Editor");

const sameList = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]),
  titleOf = (node) => node.getKey("title").value;

/** Lists the titles of a branch's children. Selecting through the tree survives node replacement. */
export function TitleList({parentPath}) {
  const tree = useEditorTree(),
    titles = useTreeSelector(tree, (current) => Object.freeze(current.getBranch(parentPath).value.branches.map(titleOf)),
      {isEqual: sameList});
  return createElement("ul", null, titles.map((title) => createElement("li", {key: title}, title)));
}

/** Shows one node's title. A node reference follows that exact node, so it is for nodes that stay put. */
export function NodeTitle({node}) {
  return createElement("output", null, useStaveSelector(node, titleOf));
}

/** Renames a node in one transaction and reports a rejected write instead of throwing. */
export function RenameButton({path, nextTitle, onRejected}) {
  const tree = useEditorTree(), run = useTreeTransaction(tree);
  return createElement("button", {
    onClick: () => {
      const result = run(() => tree.getBranch(path).value.setKey("title", nextTitle));
      if (!result.ok) {
        onRejected?.(result);
      }
    }
  }, "Rename");
}

/** Saves the serialized tree after every commit; nothing is replayed on mount. */
export function Autosave({onSave}) {
  const tree = useEditorTree();
  useTreeCommitEffect(tree, () => onSave(tree.toRTJ()));
  return null;
}

