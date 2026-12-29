// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {cp, mkdir, mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
assert.ok(process.env.npm_execpath,'Run through npm run test:pack');
const parent=path.join(root,'tmp/pack-lifecycle');
await mkdir(parent,{recursive:true});
const work=await mkdtemp(path.join(parent,'run-')),fixture=path.join(work,'checkout');
await mkdir(fixture);
for(const file of ['src','contracts','scripts','docs','examples','package.json','tsconfig.json','README.md','LICENSE','COPYRIGHT']){
 await cp(path.join(root,file),path.join(fixture,file),{recursive:true});
}
// Seed obsolete output to prove the prepack build cleans it and emits current exports.
await mkdir(path.join(fixture,'dist'));
await writeFile(path.join(fixture,'dist/obsolete.js'),'throw new Error("stale output");\n');
function pack(){
 // npm 10+ runs pack lifecycle output in the foreground by default, even with --json.
 // Buffer script output so successful pack metadata remains machine-readable.
 return spawnSync(process.execPath,[process.env.npm_execpath,'pack','--json','--foreground-scripts=false','--pack-destination',work],
  {cwd:fixture,encoding:'utf8',timeout:120000,windowsHide:true});
}
const result=pack();
assert.ifError(result.error);
assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
const [packed]=JSON.parse(result.stdout),files=new Set(packed.files.map(file=>file.path));
const manifest=JSON.parse(await readFile(path.join(fixture,'package.json'),'utf8'));
for(const entry of Object.values(manifest.exports)){
 for(const target of typeof entry==='string'?[entry]:Object.values(entry)){
  assert.ok(files.has(target.replace(/^\.\//,'')),`Missing export target: ${target}`);
 }
}
assert.ok(!files.has('dist/obsolete.js'),'A pack must not retain obsolete output');
for(const directory of ['docs','examples'])assert.ok([...files].some(file=>file.startsWith(directory+'/')));
for(const file of files){
 if(!file.endsWith('.md'))continue;
 const markdown=await readFile(path.join(fixture,file),'utf8');
 for(const [,link] of markdown.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)){
  if(/^[a-z]+:|^#/i.test(link))continue;
  const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),link.split('#')[0]));
  assert.ok(files.has(target),`${file} links to missing packaged file ${target}`);
 }
}
const archive=path.join(work,packed.filename),before=await readFile(archive);
const contract=path.join(fixture,'contracts/runesets/algorithms.json');
const algorithms=JSON.parse(await readFile(contract,'utf8'));
algorithms.rulesDigest.domain='deliberate-contract-drift';
await writeFile(contract,JSON.stringify(algorithms));
const rejected=pack();
assert.ifError(rejected.error);
assert.notEqual(rejected.status,0,'Contract drift must prevent packing');
assert.match(rejected.stdout+rejected.stderr,/Contract drift/);
assert.deepEqual(await readFile(archive),before,'Failed prepack must not replace the artifact');
console.log('Pack lifecycle passed: rebuilds exports, removes stale output, includes guides, rejects contract drift.');
