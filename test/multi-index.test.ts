import {expect, test} from 'vitest';
import {RuneSet, createInfoJD} from 'runetree';
import {encodeRuneSet, decodeRuneSet, rulesDigest} from '../src/runesets/index.js';
import {runeSetTypeScript} from '../src/codegen/index.js';
import ts from 'typescript';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('mixed indexed definitions retain all types through codecs and generated unions compile', () => {
 const set=new RuneSet({rtInfo:createInfoJD('mixed'),fields:[{id:2,key:'text',type:'str',required:true},{id:3,key:'url',type:'str',required:true}],runes:[
  {id:1,name:'list',childKeys:'indexed',childIds:[2,3]},
  {id:2,name:'paragraph',parentIds:[1],fields:[2]},
  {id:3,name:'image',parentIds:[1],fields:[3]}
 ]});
 const decoded=decodeRuneSet(encodeRuneSet(set.toRTJ()));expect(decoded.ok).toBe(true);
 if(!decoded.ok)throw decoded.error;
 expect(rulesDigest(decoded.value)).toBe(rulesDigest(set.toRTJ()));
 const source=runeSetTypeScript(set);expect(source).toContain('(paragraph | image)[]');
 const dir=mkdtempSync(join(tmpdir(),'mixed-codegen-'));
 try {
  const file=join(dir,'generated.ts');writeFileSync(file,source+'\nconst data: list = {rune:1,stave:"list",branches:[{rune:2,stave:"rtIdx0",text:"hello"},{rune:3,stave:"rtIdx1",url:"image"}]};\nvoid data;');
  const program=ts.createProgram([file],{noEmit:true,strict:true,types:[],skipLibCheck:true,target:ts.ScriptTarget.ES2022});
  expect(ts.getPreEmitDiagnostics(program).map(d=>ts.flattenDiagnosticMessageText(d.messageText,' '))).toEqual([]);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
