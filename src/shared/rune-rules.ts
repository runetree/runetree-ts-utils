// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import type {ChildKeys, RuneJD} from "runetree";
import {ContractError} from "./error.js";

/** Presentation choices only. Rune definitions store the three structural properties. */
export type CommonRule = "rune" | "req" | "single" | "req_single" | "list" | "req_list" | "single_list" | "req_single_list";
export interface DisplayRule {
  ruleConst: CommonRule;
  displayName: string;
  hint: string;
  minCount: number;
  maxCount: number;
  childKeys: ChildKeys;
}
type Structure = Pick<RuneJD, "minCount" | "maxCount" | "childKeys">;
const rules: readonly DisplayRule[] = [
  {ruleConst: "rune",
    displayName: "Rune",
    minCount: 0,
    maxCount: 0,
    childKeys: "named",
    hint: "Zero or more instances per parent; named children"},
  {ruleConst: "req",
    displayName: "Required Rune",
    minCount: 1,
    maxCount: 0,
    childKeys: "named",
    hint: "One or more instances per parent; named children"},
  {ruleConst: "single",
    displayName: "Single Rune",
    minCount: 0,
    maxCount: 1,
    childKeys: "named",
    hint: "At most one instance per parent; named children"},
  {ruleConst: "req_single",
    displayName: "Required Single Rune",
    minCount: 1,
    maxCount: 1,
    childKeys: "named",
    hint: "Exactly one instance per parent; named children"},
  {ruleConst: "list",
    displayName: "List Rune",
    minCount: 0,
    maxCount: 0,
    childKeys: "indexed",
    hint: "Zero or more list containers per parent; indexed children"},
  {ruleConst: "req_list",
    displayName: "Required List Rune",
    minCount: 1,
    maxCount: 0,
    childKeys: "indexed",
    hint: "One or more list containers per parent; indexed children"},
  {ruleConst: "single_list",
    displayName: "Single List Rune",
    minCount: 0,
    maxCount: 1,
    childKeys: "indexed",
    hint: "At most one list container per parent; indexed children"},
  {ruleConst: "req_single_list",
    displayName: "Required Single List Rune",
    minCount: 1,
    maxCount: 1,
    childKeys: "indexed",
    hint: "Exactly one list container per parent; indexed children"}
];
export const getRuleList = (): DisplayRule[] => rules.map((rule) => {
  return {...rule};
});
export function commonRule(rune: Structure): CommonRule | undefined {
  return rules.find((rule) => rule.minCount === (rune.minCount ?? 0) && rule.maxCount === (rune.maxCount ?? 0)
    && rule.childKeys === (rune.childKeys ?? "named"))?.ruleConst;
}
export function ruleDisplayName(rune: Structure): string {
  const choice = rules.find((rule) => rule.ruleConst === commonRule(rune));
  return choice?.displayName ?? `Custom (${rune.minCount ?? 0}–${rune.maxCount || "unlimited"}, ${rune.childKeys ?? "named"})`;
}
export function applyCommonRule(rune: RuneJD, choice: CommonRule): void {
  const rule = rules.find((entry) => entry.ruleConst === choice);
  if (!rule) {
    throw new ContractError("INVALID_VALUE", "Unknown common Rune rule.");
  }
  delete rune.minCount;
  delete rune.maxCount;
  delete rune.childKeys;
  if (rule.minCount) {
    rune.minCount = rule.minCount;
  }
  if (rule.maxCount) {
    rune.maxCount = rule.maxCount;
  }
  if (rule.childKeys === "indexed") {
    rune.childKeys = "indexed";
  }
}
