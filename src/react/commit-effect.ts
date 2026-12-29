// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

"use client";

import {useEffect, useRef} from "react";
import type {RuneTreeCommitBatch} from "runetree";
import type {TreeSource} from "./selectors.js";

export interface CommitEffectOptions {
  /** Subscribe only while true. Defaults to true. */
  enabled?: boolean;
}

/**
 * Run a side effect, such as autosave, after each tree commit. The subscription starts after mount, replays
 * nothing, and is released on unmount, when the tree changes, or when `enabled` becomes false. Each commit
 * calls the most recently committed `onCommit`, so the callback may close over current props and state
 * without resubscribing.
 */
export function useTreeCommitEffect<TTree extends TreeSource>(
  tree: TTree,
  onCommit: (batch: RuneTreeCommitBatch) => void,
  {enabled = true}: CommitEffectOptions = {}
): void {
  const latest = useRef(onCommit);
  useEffect(() => {
    latest.current = onCommit;
  });
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    return tree.subscribe((batch) => latest.current(batch));
  }, [tree, enabled]);
}
