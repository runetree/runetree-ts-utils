// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {type IRune, type IRuneData, type IRuneField, type IRuneSet, type IRuneTree,
  type RuneProps} from "runetree";

import {commonRule, getRuleList, type CommonRule} from "../shared/rune-rules.js";

/** Rune query. The first recognized criterion wins, in the order listed here. */
export interface RuneSearch {
  id?: number;
  name?: string;
  rule?: CommonRule;
  minCount?: number;
  maxCount?: number;
  childKeys?: "named" | "indexed";
  parentIds?: number[];
  extendIds?: number[];
  fields?: number[];
  childIds?: number[];
  /** Subset match, or exact match when `checkData` is set. */
  props?: RuneProps;
  /** In data queries, also require the node to satisfy the relationship or field criterion. */
  checkData?: boolean;
}

/** Field query. The first recognized criterion wins, in the order listed here. */
export interface FieldSearch {
  id?: number;
  key?: string;
  type?: string;
  required?: boolean;
}

const isIdList = (value: unknown): value is number[] =>
    Array.isArray(value) && value.length > 0 && value.every((entry) => Number.isInteger(entry) && entry >= 0),
  isRule = (value: unknown): value is CommonRule => getRuleList().some((entry) => entry.ruleConst === value),
  sameProps = (left: RuneProps, right: RuneProps): boolean => {
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every((key) => Object.hasOwn(right, key) && left[key] === right[key]);
  };

/** Runes that list any of `ids` through `pick`; duplicates are kept, one pass per id. */
function relatedRunes(runes: IRune[], ids: number[], pick: (rune: IRune) => number[] | undefined): IRune[] {
  return ids.flatMap((id) => runes.filter((rune) => rune.id !== 0 && pick(rune)?.includes(id)));
}

function propsMatch(rune: IRune, query: RuneProps, exact: boolean): boolean {
  const props = rune.props;
  if (!props) {
    return false;
  }
  return exact ? sameProps(props, query) : Object.keys(query).every((key) => Object.hasOwn(props, key) && props[key] === query[key]);
}

export function searchRunes(runeSet: IRuneSet, search: RuneSearch): IRune[] {
  const runes = runeSet.runes;
  if (typeof search.id === "number") {
    const rune = runeSet.getRune(search.id);
    return rune ? [rune] : [];
  }
  if (typeof search.name === "string") {
    const rune = runeSet.getRune(search.name);
    return rune ? [rune] : [];
  }
  if (isRule(search.rule)) {
    return runes.filter((rune) => rune.id !== 0 && commonRule(rune) === search.rule);
  }
  if (search.minCount !== undefined || search.maxCount !== undefined || search.childKeys !== undefined) {
    return runes.filter((rune) => rune.id !== 0 && (search.minCount === undefined || rune.minCount === search.minCount)
      && (search.maxCount === undefined || rune.maxCount === search.maxCount)
      && (search.childKeys === undefined || rune.childKeys === search.childKeys));
  }
  if (isIdList(search.parentIds)) {
    return relatedRunes(runes, search.parentIds, (rune) => rune.parentIds);
  }
  if (isIdList(search.extendIds)) {
    return relatedRunes(runes, search.extendIds, (rune) => rune.extendIds);
  }
  if (isIdList(search.fields)) {
    return relatedRunes(runes, search.fields, (rune) => rune.fields);
  }
  if (isIdList(search.childIds)) {
    return relatedRunes(runes, search.childIds, (rune) => rune.childIds);
  }
  if (search.props && typeof search.props === "object") {
    const query = search.props;
    return runes.filter((rune) => rune.id !== 0 && propsMatch(rune, query, search.checkData === true));
  }
  return [];
}

export function searchFields(runeSet: IRuneSet, search: FieldSearch): IRuneField[] {
  if (typeof search.id === "number") {
    const field = runeSet.getField(search.id);
    return field ? [field] : [];
  }
  if (typeof search.key === "string") {
    const field = runeSet.getField(search.key);
    return field ? [field] : [];
  }
  if (typeof search.type === "string" && search.type !== "") {
    return runeSet.fields.filter((field) => field.type === search.type);
  }
  if (typeof search.required === "boolean") {
    return runeSet.fields.filter((field) => field.required === search.required);
  }
  return [];
}

function startingNodes(tree: IRuneTree, dataPath?: string): IRuneData[] {
  if (!dataPath) {
    return tree.data;
  }
  const result = tree.getBranch(dataPath);
  if (!result.ok) {
    return [];
  }
  return Array.isArray(result.value) ? result.value : [result.value];
}

function visitAll(nodes: IRuneData[], visit: (node: IRuneData) => void): void {
  for (const node of nodes) {
    visit(node);
    visitAll(node.branches, visit);
  }
}

/** Does the node itself, not just its rune, have the queried child, parent or field? */
function satisfiesData(search: RuneSearch, node: IRuneData, rune: IRune, runeSet: IRuneSet): boolean {
  if (search.childIds) {
    return node.branches.some((branch) => search.childIds?.includes(branch.runeId));
  }
  if (search.parentIds) {
    return node.parent !== null && search.parentIds.includes(node.parent.runeId);
  }
  if (search.fields) {
    const fieldId = search.fields[0],
      field = fieldId === undefined ? undefined : runeSet.getFieldsByRune(rune.id).find((entry) => entry.id === fieldId),
      result = field ? node.getKey(field.key) : undefined;
    return result?.ok === true && result.value !== undefined;
  }
  return true;
}

/** Data nodes (roots and descendants) whose rune matches the query. */
export function dataByRune(tree: IRuneTree, search: RuneSearch, dataPath?: string): IRuneData[] {
  const matched = searchRunes(tree.runeSet, search),
    found: IRuneData[] = [];
  visitAll(startingNodes(tree, dataPath), (node) => {
    const rune = matched.find((entry) => entry.id === node.runeId);
    if (rune && (!search.checkData || satisfiesData(search, node, rune, tree.runeSet))) {
      found.push(node);
    }
  });
  return found;
}

/** Data nodes whose rune declares a matching field. Declared, not populated: a missing value still counts. */
export function dataByField(tree: IRuneTree, search: FieldSearch, dataPath?: string): IRuneData[] {
  const matched = searchFields(tree.runeSet, search),
    found: IRuneData[] = [];
  visitAll(startingNodes(tree, dataPath), (node) => {
    const declared = tree.runeSet.getFieldsByRune(node.runeId);
    if (matched.some((field) => declared.some((entry) => entry.id === field.id))) {
      found.push(node);
    }
  });
  return found;
}

