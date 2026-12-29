// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {rulesCanonical,rulesDigest,resourceSha256} from '../src/runesets/index.js';
import {algorithms,identities} from '../src/runesets/contract.generated.js';

it.each(['stave', 'rune'])('fingerprints application fields of type %s', (type)=>{
 const definition={fields:[{id:2,key:'destination',type}],runes:[]};
 const canonical=`{"fields":[{"id":2,"key":"destination","required":false,"type":"${type}"}],"runes":[]}`;
 expect(rulesCanonical(definition)).toBe(canonical);
 expect(rulesDigest(definition)).toBe(createHash('sha256')
  .update(`runetree-rules-digest-v1\n${canonical}`).digest('hex'));
 expect(rulesDigest(definition)).not.toBe(rulesDigest({
  fields:[{id:2,key:'destination',type:type==='stave'?'str':'uint32'}],runes:[]
 }));
});

it('matches independent SHA-256 across padding boundaries, multiple blocks, and byte views',()=>{
 for(const length of [0,1,55,56,63,64,65,119,120,127,128,129,1024]){
  const backing=Uint8Array.from({length:length+9},(_,index)=>(index*37+11)%256);
  const bytes=backing.subarray(5,5+length),before=backing.slice();
  expect(resourceSha256(bytes),`length ${length}`).toBe(createHash('sha256').update(bytes).digest('hex'));
  expect(backing).toEqual(before);
 }
});

it('matches independent rules-digest vectors without loading family codecs',()=>{
 const fixture=JSON.parse(readFileSync(new URL('./fixtures/runesets/vectors/rules.json',import.meta.url),'utf8'));
 expect(fixture.domain).toBe(algorithms.rulesDigest.domain);
 for(const entry of fixture.cases){
  expect(rulesCanonical(entry.input),entry.id).toBe(entry.canonical);
  expect(rulesDigest(entry.input),entry.id).toBe(entry.sha256);
 }
 expect(identities.families.map(f=>f.family)).toEqual(['runeset-definition']);
});

it('matches exact-byte resource vectors and an independent SHA-256 implementation',()=>{
 const fixture=JSON.parse(readFileSync(new URL('./fixtures/runesets/vectors/resource.json',import.meta.url),'utf8'));
 for(const entry of fixture.cases){
  const bytes=new TextEncoder().encode(entry.utf8);
  expect(resourceSha256(bytes)).toBe(entry.sha256);
  expect(resourceSha256(bytes)).toBe(createHash('sha256').update(bytes).digest('hex'));
 }
});
