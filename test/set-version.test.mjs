// SPDX-FileCopyrightText: 2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {expect,test} from 'vitest';
import {cpSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {addReleaseAgeExclusion,releaseChangelog,setCoreIntegrity,setPackageVersion,setRegistryCoreVersion,setReleaseDefault,setVersion} from '../scripts/set-version.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),
 integrity='sha512-'+'A'.repeat(86)+'==';

test('package.json moves version and both runetree pins together, peer as a ^ range',()=>{
 const text=JSON.stringify({name:'runetree-utils',version:'0.9.5-beta.3',peerDependencies:{runetree:'^0.9.5-beta.3'},devDependencies:{runetree:'0.9.5-beta.3'}},null,2)+'\n';
 const out=JSON.parse(setPackageVersion(text,'0.9.6'));
 expect(out.version).toBe('0.9.6');
 expect(out.devDependencies.runetree).toBe('0.9.6');
 expect(out.peerDependencies.runetree).toBe('^0.9.6');
 expect(()=>setPackageVersion(JSON.stringify({version:'1'}),'0.9.6')).toThrow();
});

test('JSON edits keep CRLF, key order and refuse non-canonical formatting',()=>{
 const text=JSON.stringify({coreLimits:{package:'runetree',version:'0.9.3',runeIdSlots:64}},null,2).replace(/\n/g,'\r\n')+'\r\n';
 const out=setRegistryCoreVersion(text,'0.9.6');
 expect(out).toBe(text.replace('"0.9.3"','"0.9.6"'));
 expect(()=>setRegistryCoreVersion('{"coreLimits": {"package": "runetree", "version": "0.9.3"}}','0.9.6')).toThrow(/canonical/);
});

test('core integrity, release default and age exclusion are single, exact edits',()=>{
 expect(setCoreIntegrity("x\nexport const CORE_INTEGRITY='sha512-old';\ny",integrity)).toBe(`x\nexport const CORE_INTEGRITY='${integrity}';\ny`);
 expect(()=>setCoreIntegrity("export const CORE_INTEGRITY='a';",'sha1-bad')).toThrow();
 const yml='on:\n  workflow_dispatch:\n    inputs:\n      version:\n        description: d\n        required: true\n        default: 0.9.5-beta.3\n        type: string\n      channel:\n        default: beta\n';
 expect(setReleaseDefault(yml,'0.9.6')).toBe(yml.replace('default: 0.9.5-beta.3','default: 0.9.6'));
 const ws='minimumReleaseAgeExclude:\r\n  - runetree@0.9.5-beta.2 || 0.9.5-beta.3\r\n';
 expect(addReleaseAgeExclusion(ws,'0.9.6')).toBe('minimumReleaseAgeExclude:\r\n  - runetree@0.9.5-beta.2 || 0.9.5-beta.3 || 0.9.6\r\n');
 expect(addReleaseAgeExclusion(ws,'0.9.5-beta.3')).toBe(ws);
});

test('changelog release needs Unreleased entries and a new version',()=>{
 const log='# Changelog\n\n## [Unreleased]\n\n- Entry\n\n## [0.9.5-beta.3] - 2026-12-11\n';
 expect(releaseChangelog(log,'0.9.6','2026-12-13')).toBe('# Changelog\n\n## [Unreleased]\n\n## [0.9.6] - 2026-12-13\n\n- Entry\n\n## [0.9.5-beta.3] - 2026-12-11\n');
 expect(()=>releaseChangelog(log,'0.9.5-beta.3','2026-12-13')).toThrow(/already/);
 expect(()=>releaseChangelog('## [Unreleased]\n\n## [0.9.5] - x\n','0.9.6','2026-12-13')).toThrow(/no Unreleased entries/);
});

test('a full run on a copy of this repository leaves it consistent for the lockstep checks',async()=>{
 const work=mkdtempSync(path.join(tmpdir(),'utils-set-version-'));
 try{
  for(const entry of ['package.json','contracts','scripts','src/runesets','.github','pnpm-workspace.yaml','CHANGELOG.md']){
   cpSync(path.join(root,entry),path.join(work,entry),{recursive:true});
  }
  // A version the repository is never at, so every file must change.
  const target='0.99.0',result=await setVersion(work,target,{coreIntegrity:integrity});
  expect(result.changed).toContain('package.json');
  const manifest=JSON.parse(readFileSync(path.join(work,'package.json'),'utf8')),
   registry=JSON.parse(readFileSync(path.join(work,'contracts/runesets/id-registry.json'),'utf8'));
  expect([manifest.version,manifest.devDependencies.runetree,manifest.peerDependencies.runetree,registry.coreLimits.version])
   .toEqual([target,target,'^'+target,target]);
  expect(readFileSync(path.join(work,'src/runesets/contract.generated.ts'),'utf8')).toContain(`"version": "${target}"`);
  expect(readFileSync(path.join(work,'scripts/release-artifact.mjs'),'utf8')).toContain(integrity);
  expect(readFileSync(path.join(work,'.github/workflows/release.yml'),'utf8')).toContain(`default: ${target}`);
  expect(readFileSync(path.join(work,'pnpm-workspace.yaml'),'utf8')).toContain(`|| ${target}`);
  await expect(setVersion(work,'0.9.6.1',{coreIntegrity:integrity})).rejects.toThrow(/Not a release version/);
 }finally{
  rmSync(work,{recursive:true,force:true});
 }
});
