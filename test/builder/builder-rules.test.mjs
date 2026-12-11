// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {expect, test} from 'vitest';
import {RuneSet, createInfoJD} from 'runetree';
import {defineRuneSet} from '../../src/builder/index.js';
import {structuralPresets, structuralOptions} from './fixtures/structural-presets.mjs';
const names=['req','single','req_single','list','req_list','single_list','req_single_list'];
const make=(options)=>defineRuneSet('shorthands',[
 {queue:{...options,canContain:['entry']}}, {entry:{mustBeInside:['queue']}}
]);
test.each(names.map((name,i)=>[name,structuralPresets[i+1]]))('rule=%s resolves to the matching common preset',(rule,preset)=>{
 const input={rule},before=structuredClone(input),set=make(input);
 expect(structuralOptions(set.getRune('queue'))).toEqual(structuralOptions(preset));
 expect(set.toRTJ().runes).toEqual(make(structuralOptions(preset)).toRTJ().runes);
 expect(input).toEqual(before);
 for(const rune of set.toRTJ().runes)expect(rune).not.toHaveProperty('rule');
 expect(new RuneSet(set.toRTJ()).getRune('queue').childKeys).toBe(preset.childKeys);
});
test('omission keeps default Rune behavior',()=>{
 expect(structuralOptions(make({}).getRune('queue'))).toEqual(structuralOptions(structuralPresets[0]));
});
test.each(names.map((name,i)=>[name,structuralPresets[i+1]]))('%s accepts matching explicit options and rejects all conflicting axes',(rule,preset)=>{
 const expected=structuralOptions(preset);
 expect(()=>make({rule,...expected})).not.toThrow();
 for(const option of ['minCount','maxCount','childKeys']){
  const value=option==='childKeys'?(expected[option]==='indexed'?'named':'indexed'):(expected[option]===0?1:0);
  expect(()=>make({rule,[option]:value})).toThrow(/builder\.rule\.conflict/);
 }
});
test.each([null,undefined,false,0,'','rune','minCount','req-single','zero_plus',[],{},'toString','__proto__'])('rejects invalid rule shorthand %j',rule=>{
 expect(()=>make({rule})).toThrow(/builder\.rule\.unknown/);
});
test('rule does not bypass indexed shape or minCount-cycle validation',()=>{
 expect(()=>defineRuneSet('badlist',[{queue:{rule:'list'}}])).toThrow();
 expect(()=>defineRuneSet('badcycle',[{entry:{rule:'req',canContain:['entry']}}])).toThrow();
});
test('rule is builder-only, not an alias in RuneSet data',()=>{
 expect(()=>new RuneSet({rtInfo:createInfoJD('shorthands'),fields:[],runes:[{id:1,name:'entry',rule:'req'}]})).toThrow();
});

test('plural rules is rejected rather than retained as an alias',()=>{
 expect(()=>make({rules:'req_single'})).toThrow();
 expect(()=>make({rule:'req_single',rules:'req_single'})).toThrow();
 for(const rune of make({rule:'req_single'}).toRTJ().runes){
  expect(rune).not.toHaveProperty('rule');expect(rune).not.toHaveProperty('rules');
 }
});
