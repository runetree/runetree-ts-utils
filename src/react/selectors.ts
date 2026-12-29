// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

"use client";

import {useCallback, useEffect, useMemo, useRef, useSyncExternalStore} from "react";
import type {Result, RuneTreeCommitBatch, RuneTreeDraft} from "runetree";

type Unsubscribe = () => void;
type Equality<T> = (previous: T, next: T) => boolean;

/** Anything with RuneTree's tree-level commit subscription, such as a `RuneTree`. */
export interface TreeSource {
  subscribe(listener: (batch: RuneTreeCommitBatch) => void): Unsubscribe;
}

/** Anything with RuneTree's node-level subscription, such as a `RuneData` node. */
export interface StaveSource {
  subscribe(listener: () => void, options?: {children?: boolean}): Unsubscribe;
}

/** Anything with RuneTree's transaction entry point, such as a `RuneTree`. */
export interface ManageSource {
  manage<T>(scopeFn: (draft: RuneTreeDraft) => T): Result<T>;
}

export interface SelectorOptions<TSelected> {
  /** Compares the previous and next selected values. Defaults to `Object.is`. */
  isEqual?: Equality<TSelected>;
  /**
   * The selected value to use for server rendering and hydration. It must return the same, stable
   * result on the server and for the first hydration render. Without it, selectors are client-only
   * and React throws if one is rendered on the server.
   */
  getServerSnapshot?: () => TSelected;
}

export interface StaveSelectorOptions<TSelected> extends SelectorOptions<TSelected> {
  /** Also reevaluate when descendants change. Defaults to the node's own notifications only. */
  children?: boolean;
}

function useSelector<TSource, TSelected>(
  source: TSource,
  subscribe: (listener: () => void) => Unsubscribe,
  select: (source: TSource) => TSelected,
  isEqual: Equality<TSelected> = Object.is,
  getServerSnapshot?: () => TSelected
): TSelected {
  const committed = useRef<{value: TSelected} | null>(null),
    getSnapshot = useMemo(() => {
      let cached = committed.current;
      return (): TSelected => {
        const value = select(source);
        if (cached && isEqual(cached.value, value)) {
          return cached.value;
        }
        cached = {value};
        return value;
      };
    }, [source, select, isEqual]),
    value = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  useEffect(() => {
    committed.current = {value};
  }, [value]);
  return value;
}

/** Read a value selected from a node, reevaluated on the node's notifications. */
export function useStaveSelector<TNode extends StaveSource, TSelected>(
  node: TNode,
  select: (node: TNode) => TSelected,
  {children = false, isEqual, getServerSnapshot}: StaveSelectorOptions<TSelected> = {}
): TSelected {
  const subscribe = useCallback((listener: () => void) => node.subscribe(listener, {children}), [node, children]);
  return useSelector(node, subscribe, select, isEqual, getServerSnapshot);
}

/** Read a value selected from a tree, reevaluated on tree commits. */
export function useTreeSelector<TTree extends TreeSource, TSelected>(
  tree: TTree,
  select: (tree: TTree) => TSelected,
  {isEqual, getServerSnapshot}: SelectorOptions<TSelected> = {}
): TSelected {
  const subscribe = useCallback((listener: () => void) => tree.subscribe(listener), [tree]);
  return useSelector(tree, subscribe, select, isEqual, getServerSnapshot);
}

/**
 * Return a stable callback that runs a synchronous draft function through `tree.manage` and returns its
 * `Result`. Validation failures and rollbacks come back as an error result, exactly as from `manage`.
 */
export function useTreeTransaction<TTree extends ManageSource>(
  tree: TTree
): <T>(scopeFn: (draft: RuneTreeDraft) => T) => Result<T> {
  return useCallback(<T>(scopeFn: (draft: RuneTreeDraft) => T): Result<T> => tree.manage(scopeFn), [tree]);
}
