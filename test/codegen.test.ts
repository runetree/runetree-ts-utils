// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {expect,it} from 'vitest';
import {tryCreateRuneSet} from 'runetree';
import {createRuneSetJD} from '../src/authoring/index.js';
import {runeSetTypeScript} from '../src/codegen/index.js';
import ts from 'typescript';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {RUNESET_LIMITS} from 'runetree';
import {idRegistry} from '../src/runesets/contract.generated.js';

it('keeps the definition registry within the installed core capacities',()=>{
 expect(idRegistry.coreLimits.version).toBe('0.9.3');
 expect(idRegistry.coreLimits.maxUserRunes).toBeLessThanOrEqual(RUNESET_LIMITS.maxRunes);
 expect(idRegistry.coreLimits.maxUserFields).toBeLessThanOrEqual(RUNESET_LIMITS.maxFields);
});

it('compiles module keywords, helper type names and colliding escaped names',()=>{
 const definition=createRuneSetJD('generated_schema');
 definition.fields=[{id:2,key:'mapping',type:'obj-str'}];
 definition.runes=['await','yield','Record','_Record','class','_class','package','arguments','eval','debugger','undefined'].map((name,index)=>
  ({id:index+1,name,fields:[2]}));
 const built=tryCreateRuneSet(definition);
 if(!built.ok)throw built.error;
 const directory=mkdtempSync(join(tmpdir(),'runetree-codegen-'));
 try{
  const file=join(directory,'generated.ts');
  writeFileSync(file,runeSetTypeScript(built.value));
  const program=ts.createProgram([file],{noEmit:true,strict:true,skipLibCheck:true,types:[],target:ts.ScriptTarget.ES2022,
   module:ts.ModuleKind.ESNext});
  expect(ts.getPreEmitDiagnostics(program).map(d=>ts.flattenDiagnosticMessageText(d.messageText,' '))).toEqual([]);
 }finally{rmSync(directory,{recursive:true,force:true});}
});

it('emits legal interface names and keeps scalar choice types consistent with core',()=>{
 const definition=createRuneSetJD('generated_schema');
 definition.fields=[{id:2,key:'count',type:'numb',constraint:{enum:[1,'one',false]}}];
 definition.runes=[{id:1,name:'class',fields:[2]}];
 const built=tryCreateRuneSet(definition);
 expect(built.ok).toBe(true);
 if(!built.ok)throw built.error;
 const text=runeSetTypeScript(built.value);
 expect(text).toContain('export interface _class');
 expect(text).toContain('count?: 1;');
 expect(text).not.toContain('"one"');
});
