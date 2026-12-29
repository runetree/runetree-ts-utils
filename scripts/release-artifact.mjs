// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
// Local artifact handoff and verification only. Never builds, tags or publishes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {mkdir,readFile,writeFile,realpath,lstat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

// Utils versions independently. Core compatibility is checked against the exact development pin.
const packageManifest=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
export const UTILS_VERSION=packageManifest.version;
export const CORE_VERSION=packageManifest.devDependencies.runetree;
export const CORE_PEER_RANGE='^'+CORE_VERSION;
export const CORE_INTEGRITY='sha512-LOvAPjF7mYbrpaVI9G/HMf/Y/MZxvj154EQQNe0gBJdR9iW6CMnhjAyiml9PPM3gpJsMJefX8cgdQ1b0Nh8rzQ==';
export const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
export const integrity=bytes=>'sha512-'+createHash('sha512').update(bytes).digest('base64');
const json=async file=>JSON.parse(await readFile(file,'utf8'));

// Retrieve immutable registry versions instead of repacking installed dependencies.
export async function registryArchive(name,version,fetcher=fetch){
 const metadataResponse=await fetcher(`https://registry.npmjs.org/${encodeURIComponent(name)}/${encodeURIComponent(version)}`,{signal:AbortSignal.timeout(30000)});
 assert.ok(metadataResponse.ok,`Registry metadata failed: ${name}@${version}`);
 const metadata=await metadataResponse.json();
 assert.equal(metadata.name,name);assert.equal(metadata.version,version);
 assert.equal(new URL(metadata.dist.tarball).origin,'https://registry.npmjs.org');
 const response=await fetcher(metadata.dist.tarball,{signal:AbortSignal.timeout(30000)});
 assert.ok(response.ok,`Registry tarball failed: ${name}@${version}`);
 const bytes=Buffer.from(await response.arrayBuffer());
 assert.equal(integrity(bytes),metadata.dist.integrity,`Registry integrity mismatch: ${name}@${version}`);
 return {bytes,integrity:metadata.dist.integrity};
}

// Canonicalize the fixture root: Windows TEMP can use an 8.3 alias such as RUNNER~1.
// Still reject linked package directories and linked node_modules roots.
export async function assertInstalledPackageFiles(consumer,name){
 const canonicalConsumer=await realpath(consumer);
 const installed=path.join(canonicalConsumer,'node_modules',name);
 assert.ok(!(await lstat(installed)).isSymbolicLink(),`${name} must be package files, not a development symlink`);
 assert.equal(await realpath(installed),installed,`${name} resolves outside the canonical consumer installation`);
}

export function validateArtifact(identity,bytes,report){
 assert.equal(identity.name,'runetree-utils');
 assert.equal(identity.archive,'package.tgz');
 assert.match(identity.version,/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.[1-9]\d*)?$/);
 assert.equal(identity.version,UTILS_VERSION,'Archive must match the utils release version');
 assert.equal(sha256(bytes),identity.sha256,'Archive digest mismatch');
 assert.equal(integrity(bytes),identity.integrity,'Archive integrity mismatch');
 assert.equal(report.sha256,identity.sha256,'Report/archive mismatch');
 assert.equal(report.integrity,identity.integrity);
 assert.equal(report.version,identity.version);
 assert.equal(report.package,identity.name);
 assert.equal(report.commit,identity.commit,'Report/source mismatch');
 assert.equal(report.core.packageVersion,CORE_VERSION);
 assert.equal(report.core.runtimeVersion,CORE_VERSION);
 assert.equal(report.core.integrity,CORE_INTEGRITY,'Wrong published core archive');
 assert.equal(report.runtime.core,CORE_VERSION);
 assert.equal(report.runtime.optionalPeersAbsent,true);
 assert.equal(report.runtime.workerNode,true,'Node worker consumer check required');
 assert.deepEqual([...report.runtime.neutralEntries].sort(),['boundary','builder','runesets','authoring','codegen','search','filter-facade','conversion/json','conversion/to-json-schema','errors','worker'].sort());
 assert.equal(report.declarations,'passed without optional peers, then all entries');
 assert.equal(report.optionalEntries,'passed');
 assert.equal(report.clientDirectives,'preserved');
 assert.equal(report.license,'Apache-2.0');
 assert.deepEqual(report.browser.map(row=>row.name).sort(),['chromium','firefox','webkit']);
 assert.ok(report.browser.every(row=>row.passed===true),'Browser qualification failed');
}

export function validateRelease(identity,bytes,report,manifest,{version,commit,repositoryPrivate}){
 validateArtifact(identity,bytes,report);
 assert.equal(repositoryPrivate,'false','Publication requires a public repository');
 assert.ok(commit,'Missing workflow commit');
 assert.equal(identity.commit,commit,'Wrong release commit');
 assert.equal(identity.version,version,'Wrong release version');
 assert.equal(manifest.name,identity.name);
 assert.equal(manifest.version,version);
 assert.equal(typeof manifest.repository==='string'?manifest.repository:manifest.repository?.url,'https://github.com/runetree/runetree-ts-utils');
 for(const group of ['dependencies','peerDependencies','devDependencies']){
  for(const spec of Object.values(manifest[group]??{}))assert.ok(!/^(file:|link:|workspace:)/.test(spec),'Local dependency in package');
 }
 assert.equal(manifest.peerDependencies.runetree,CORE_PEER_RANGE);
 assert.equal(manifest.devDependencies.runetree,CORE_VERSION);
 assert.equal(manifest.publishConfig.tag,'beta');
 assert.equal(manifest.publishConfig.access,'public');
 assert.equal(manifest.publishConfig.registry,'https://registry.npmjs.org/');
 assert.equal(report.platform,'linux-x64','Publish the Linux-qualified archive');
 assert.match(report.node,/^v24\./,'Publish the Node 24-qualified archive');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const [command,input,output]=process.argv.slice(2);
 if(command==='export'){
  assert.ok(input&&output,'Usage: release-artifact.mjs export REPORT OUT');
  const report=await json(input),bytes=await readFile(report.archive);
  const identity={name:report.package,version:report.version,archive:'package.tgz',sha256:sha256(bytes),integrity:integrity(bytes),commit:report.commit};
  validateArtifact(identity,bytes,report);
  await mkdir(output,{recursive:true});
  await writeFile(path.join(output,'package.tgz'),bytes);
  await writeFile(path.join(output,'identity.json'),JSON.stringify(identity,null,2)+'\n');
  await writeFile(path.join(output,'qualification.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(identity,null,2));
 }else if(command==='verify'){
  assert.ok(input&&!output,'Usage: release-artifact.mjs verify ARTIFACT');
  const identity=await json(path.join(input,'identity.json')),bytes=await readFile(path.join(input,'package.tgz')),report=await json(path.join(input,'qualification.json'));
  const packed=spawnSync('tar',['-xOf',path.resolve(input,'package.tgz'),'package/package.json'],{encoding:'utf8',timeout:30000,windowsHide:true});
  assert.ifError(packed.error);assert.equal(packed.status,0,packed.stderr);
  validateRelease(identity,bytes,report,JSON.parse(packed.stdout),{version:process.env.RELEASE_VERSION,commit:process.env.GITHUB_SHA,repositoryPrivate:process.env.REPOSITORY_PRIVATE});
  console.log(JSON.stringify({...identity,published:false},null,2));
 }else throw new Error('Usage: release-artifact.mjs export REPORT OUT | verify ARTIFACT');
}
