// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {expect,test,afterAll} from 'vitest';
import {mkdir,mkdtemp,realpath,rm,symlink} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertInstalledPackageFiles} from '../scripts/release-artifact.mjs';
const parent=fileURLToPath(new URL('../tmp/',import.meta.url));
await mkdir(parent,{recursive:true});
const root=await mkdtemp(path.join(parent,'installed-package-test-'));
afterAll(async()=>{
 const canonical=await realpath(root),expected=await realpath(parent);
 if(path.dirname(canonical)!==expected)throw new Error('Refusing cleanup outside test directory');
 await rm(root,{recursive:true,force:true});
});

test('accepts a real package through an aliased consumer root',async()=>{
 const consumer=path.join(root,'consumer'),alias=path.join(root,'consumer-alias');
 await mkdir(path.join(consumer,'node_modules','runetree'),{recursive:true});
 await symlink(consumer,alias,process.platform==='win32'?'junction':'dir');
 // Reproduces the original check's mistake without requiring 8.3 names to be enabled.
 expect(await realpath(path.join(alias,'node_modules','runetree'))).not.toBe(path.join(alias,'node_modules','runetree'));
 await expect(assertInstalledPackageFiles(alias,'runetree')).resolves.toBeUndefined();
});

test('rejects an actual development package link',async()=>{
 const consumer=path.join(root,'linked-consumer'),development=path.join(root,'development');
 await mkdir(path.join(consumer,'node_modules'),{recursive:true});await mkdir(development);
 await symlink(development,path.join(consumer,'node_modules','runetree'),process.platform==='win32'?'junction':'dir');
 await expect(assertInstalledPackageFiles(consumer,'runetree')).rejects.toThrow(/development symlink/);
});

test('rejects a linked node_modules directory',async()=>{
 const consumer=path.join(root,'linked-modules-consumer'),modules=path.join(root,'shared-modules');
 await mkdir(consumer);await mkdir(path.join(modules,'runetree'),{recursive:true});
 await symlink(modules,path.join(consumer,'node_modules'),process.platform==='win32'?'junction':'dir');
 await expect(assertInstalledPackageFiles(consumer,'runetree')).rejects.toThrow(/outside the canonical consumer/);
});
