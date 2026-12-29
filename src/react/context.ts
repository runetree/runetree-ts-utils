// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

"use client";

import {createContext, createElement, useContext, type ReactElement, type ReactNode} from "react";

export interface RuneTreeProviderProps<TTree> {
  /** The tree owned by the app. The provider never creates, clones, or disposes it. */
  tree: TTree;
  children?: ReactNode;
}

export interface RuneTreeContext<TTree> {
  Provider: (props: RuneTreeProviderProps<TTree>) => ReactElement;
  /** The nearest provider's tree. Throws a descriptive error outside a provider. */
  useTree: () => TTree;
}

/**
 * Create a typed Provider and `useTree()` pair for prop-free reads from a supplied tree. Call it once at module
 * scope, not inside a component. Providers nest, and the nearest one wins.
 */
export function createRuneTreeContext<TTree>(displayName = "RuneTree"): RuneTreeContext<TTree> {
  const missing = Symbol(`${displayName} provider missing`),
    context = createContext<TTree | typeof missing>(missing);
  context.displayName = displayName;
  return {
    Provider: ({tree, children}) => createElement(context.Provider, {value: tree}, children),
    useTree: () => {
      const tree = useContext(context);
      if (tree === missing) {
        throw new Error(`useTree() was called outside a ${displayName} Provider. `
          + "Wrap the component in the Provider from createRuneTreeContext().");
      }
      return tree;
    }
  };
}
