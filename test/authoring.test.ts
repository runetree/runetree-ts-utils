// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe,it,expect} from 'vitest';
import {getRuleList,commonRule,ruleDisplayName,applyCommonRule,createRuneSetJD} from '../src/authoring/index.js';
import type {RuneJD} from 'runetree';

describe('authoring presets',()=>{
 it('applies each preset as ordinary structure and returns detached display choices',()=>{
  for(const preset of getRuleList()){
   const rune: RuneJD={id:1,name:'entry',minCount:5,maxCount:9,childKeys:'named'};
   applyCommonRule(rune,preset.ruleConst);
   expect(commonRule(rune)).toBe(preset.ruleConst);
   expect(ruleDisplayName(rune)).toBe(preset.displayName);
  }
  const first=getRuleList();first[0]!.displayName='changed';
  expect(getRuleList()[0]!.displayName).toBe('Rune');
  expect(ruleDisplayName({minCount:3,maxCount:5,childKeys:'indexed'})).toContain('Custom');
 });
 it('creates independent blank definitions without sharing metadata',()=>{
  const first=createRuneSetJD('first_schema'),second=createRuneSetJD('second_schema');
  expect(first.rtInfo.uniqId).not.toBe(second.rtInfo.uniqId);
  expect(first.fields).not.toBe(second.fields);
  expect(first.runes).toEqual([]);
 });
});
