// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Versions runetree-utils independently; preserves the core pin unless --core-version is supplied.
// The selected core version must be published; its archive integrity is recorded.
//
//   node scripts/set-version.mjs <version> [--changelog [YYYY-MM-DD]] [--core-version <version>] [--core-integrity <sha512-...>] [--dry-run]
//
// It changes, keeping each file's line endings and formatting:
//   package.json                         version, devDependencies.runetree (exact), peerDependencies.runetree (^coreVersion)
//   contracts/runesets/id-registry.json  coreLimits.version, then regenerates src/runesets/contract.generated.ts
//   scripts/release-artifact.mjs         CORE_INTEGRITY of the published runetree archive
//   .github/workflows/release.yml        default of the version input
//   pnpm-workspace.yaml                  minimumReleaseAgeExclude entry for the new runetree version
//   CHANGELOG.md                         with --changelog, moves the Unreleased entries under the new version
// Documentation that names the published version changes only after publication.

import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const VERSION=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.[1-9]\d*)?$/,
 INTEGRITY=/^sha512-[A-Za-z0-9+/]{86}==$/,
 DATE=/^\d{4}-\d{2}-\d{2}$/,
 // The `default:` line of the `version:` input in release.yml.
 RELEASE_DEFAULT=/^(\s+version:\r?\n(?:\s+(?!default:)[A-Za-z_]+:.*\r?\n)*\s+default:\s*)([^\r\n]*)()/m,
 CORE_INTEGRITY=/^(export const CORE_INTEGRITY=')([^']*)(';)$/m,
 AGE_EXCLUDE=/^(\s*-\s*runetree@)([^\r\n]*)$/m;

const eolOf=text=>(text.includes('\r\n')?'\r\n':'\n');

function single(text,pattern,where){
 const matches=text.match(new RegExp(pattern.source,pattern.flags+'g'))??[];
 assert.equal(matches.length,1,`Expected exactly one match in ${where}, found ${matches.length}`);
}

/** Rewrites JSON while keeping key order, two-space indentation, line endings and the final newline. */
function rewriteJson(text,where,change){
 const eol=eolOf(text),render=value=>JSON.stringify(value,null,2).replace(/\n/g,eol)+(text.endsWith(eol)?eol:'');
 const value=JSON.parse(text);
 assert.equal(render(value),text,`${where} is not in canonical two-space JSON form; edit it by hand`);
 change(value);
 return render(value);
}

export function setPackageVersion(text,version,coreVersion){
 return rewriteJson(text,'package.json',manifest=>{
  assert.ok(manifest.devDependencies?.runetree,'package.json has no devDependencies.runetree');
  assert.ok(manifest.peerDependencies?.runetree,'package.json has no peerDependencies.runetree');
  manifest.version=version;
  if(coreVersion!==undefined){
   manifest.devDependencies.runetree=coreVersion;
   manifest.peerDependencies.runetree='^'+coreVersion;
  }
 });
}

export function setRegistryCoreVersion(text,version){
 return rewriteJson(text,'id-registry.json',registry=>{
  assert.equal(registry.coreLimits?.package,'runetree','id-registry.json coreLimits must describe runetree');
  registry.coreLimits.version=version;
 });
}

export function setCoreIntegrity(text,coreIntegrity){
 assert.match(coreIntegrity,INTEGRITY,'Expected an npm sha512 integrity string');
 single(text,CORE_INTEGRITY,'release-artifact.mjs');
 return text.replace(CORE_INTEGRITY,(_all,before,_old,after)=>before+coreIntegrity+after);
}

export function setReleaseDefault(text,version){
 single(text,RELEASE_DEFAULT,'release.yml');
 return text.replace(RELEASE_DEFAULT,(_all,before)=>before+version);
}

/** Adds the version to the runetree minimumReleaseAgeExclude entry, so pnpm installs a just-published core. */
export function addReleaseAgeExclusion(text,version){
 single(text,AGE_EXCLUDE,'pnpm-workspace.yaml');
 return text.replace(AGE_EXCLUDE,(all,before,list)=>{
  const versions=list.split('||').map(entry=>entry.trim());
  return versions.includes(version)?all:before+[...versions,version].join(' || ');
 });
}

export function releaseChangelog(text,version,date){
 assert.match(date,DATE,'Expected a YYYY-MM-DD date');
 const eol=eolOf(text),lines=text.split(eol);
 assert.ok(!lines.some(line=>line.startsWith(`## [${version}]`)),`CHANGELOG already has a section for ${version}`);
 const heading=lines.indexOf('## [Unreleased]');
 assert.ok(heading>=0,"CHANGELOG has no '## [Unreleased]' heading");
 const next=lines.findIndex((line,index)=>index>heading&&line.startsWith('## ['));
 assert.ok(lines.slice(heading+1,next<0?undefined:next).some(line=>line.trim()!==''),'CHANGELOG has no Unreleased entries to release');
 lines.splice(heading+1,0,'',`## [${version}] - ${date}`);
 return lines.join(eol);
}

async function publishedCoreIntegrity(version){
 const response=await fetch(`https://registry.npmjs.org/runetree/${encodeURIComponent(version)}`,{signal:AbortSignal.timeout(30000)});
 assert.ok(response.ok,`runetree@${version} is not on npm yet (HTTP ${response.status}). Publish runetree first, or pass --core-integrity.`);
 const metadata=await response.json();
 assert.equal(metadata.version,version);
 return metadata.dist.integrity;
}

export async function setVersion(root,version,{changelogDate,coreVersion,coreIntegrity,dryRun=false}={}){
 assert.match(version??'',VERSION,`Not a release version: ${version}`);
 const file=name=>path.join(root,name),read=name=>readFileSync(file(name),'utf8');
 coreVersion??=JSON.parse(read('package.json')).devDependencies.runetree;
 assert.match(coreVersion??'',VERSION,'Not a core release version');
 const integrity=coreIntegrity??await publishedCoreIntegrity(coreVersion),
  changes=[
   ['package.json',text=>setPackageVersion(text,version,coreVersion)],
   ['contracts/runesets/id-registry.json',text=>setRegistryCoreVersion(text,coreVersion)],
   ['scripts/release-artifact.mjs',text=>setCoreIntegrity(text,integrity)],
   ['.github/workflows/release.yml',text=>setReleaseDefault(text,version)],
   ['pnpm-workspace.yaml',text=>addReleaseAgeExclusion(text,coreVersion)],
   ...(changelogDate?[['CHANGELOG.md',text=>releaseChangelog(text,version,changelogDate)]]:[])
  ],
  // Compute every edit before writing any, so a failed check leaves the tree unchanged.
  results=changes.map(([name,change])=>{
   const before=read(name);
   return [name,before,change(before)];
  });
 const changed=results.filter(([,before,after])=>before!==after).map(([name])=>name);
 if(!dryRun){
  for(const [name,,after] of results)writeFileSync(file(name),after);
  const generated=spawnSync(process.execPath,[file('scripts/contracts.mjs')],{cwd:root,encoding:'utf8',windowsHide:true});
  assert.equal(generated.status,0,`Contract regeneration failed:\n${generated.stdout}${generated.stderr}`);
  changed.push('src/runesets/contract.generated.ts');
 }
 return {version,coreVersion,coreIntegrity:integrity,changed,dryRun};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const args=process.argv.slice(2),version=args[0],option=name=>{
  const index=args.indexOf(name);
  return index<0?undefined:args[index+1]&&!args[index+1].startsWith('--')?args[index+1]:'';
 };
 assert.ok(version&&!version.startsWith('--'),'Usage: node scripts/set-version.mjs <version> [--changelog [YYYY-MM-DD]] [--core-version <version>] [--core-integrity <sha512-...>] [--dry-run]');
 const changelog=option('--changelog'),
  changelogDate=changelog===undefined?undefined:(changelog||new Date().toISOString().slice(0,10)),
  result=await setVersion(fileURLToPath(new URL('../',import.meta.url)),version,{changelogDate,
   coreVersion:option('--core-version')||undefined,coreIntegrity:option('--core-integrity')||undefined,dryRun:args.includes('--dry-run')});
 console.log(JSON.stringify(result,null,2));
 console.log('Next: pnpm install, npm run verify, npm run test:package. Documentation naming the published version changes only after publication.');
}
