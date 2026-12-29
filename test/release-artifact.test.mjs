// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {expect,test} from 'vitest';
import {UTILS_VERSION,CORE_VERSION,CORE_PEER_RANGE,CORE_INTEGRITY,sha256,integrity,registryArchive,validateArtifact,validateRelease} from '../scripts/release-artifact.mjs';
function fixture(){
 const bytes=Buffer.from('release gate fixture, not a real tarball');
 const identity={name:'runetree-utils',version:UTILS_VERSION,archive:'package.tgz',sha256:sha256(bytes),integrity:integrity(bytes),commit:'qualified-source'};
 const report={package:identity.name,version:identity.version,commit:identity.commit,sha256:identity.sha256,integrity:identity.integrity,
  node:'v24.16.0',platform:'linux-x64',core:{packageVersion:CORE_VERSION,runtimeVersion:CORE_VERSION,integrity:CORE_INTEGRITY},
  runtime:{core:CORE_VERSION,optionalPeersAbsent:true,workerNode:true,neutralEntries:['boundary','builder','runesets','authoring','codegen','search','filter-facade','conversion/json','conversion/to-json-schema','errors','worker']},
  browser:['chromium','firefox','webkit'].map(name=>({name,passed:true})),declarations:'passed without optional peers, then all entries',optionalEntries:'passed',clientDirectives:'preserved',license:'Apache-2.0'};
 const manifest={name:identity.name,version:identity.version,repository:{type:'git',url:'https://github.com/runetree/runetree-ts-utils'},
  peerDependencies:{runetree:CORE_PEER_RANGE},devDependencies:{runetree:CORE_VERSION},publishConfig:{tag:'beta',access:'public',registry:'https://registry.npmjs.org/'}};
 return {identity,bytes,report,manifest,options:{version:identity.version,commit:identity.commit,repositoryPrivate:'false'}};
}
test('accepts the exact qualified archive and normalized packed repository',()=>{
 const f=fixture();expect(()=>validateArtifact(f.identity,f.bytes,f.report)).not.toThrow();
 expect(()=>validateRelease(f.identity,f.bytes,f.report,f.manifest,f.options)).not.toThrow();
});
test.each(['bytes','report','core','browser','private','commit','version','peer','exactPeer','repository','tag','platform'])('rejects invalid %s',fault=>{
 const f=fixture();
 if(fault==='bytes')f.bytes=Buffer.from('changed');
 if(fault==='report')f.report.sha256='different';
 if(fault==='core')f.report.core.integrity='different';
 if(fault==='browser')f.report.browser[0].passed=false;
 if(fault==='private')f.options.repositoryPrivate='true';
 if(fault==='commit')f.options.commit='other';
 if(fault==='version')f.options.version='0.9.5-beta.4';
 if(fault==='peer')f.manifest.peerDependencies.runetree='file:../runetree-ts';
 if(fault==='exactPeer')f.manifest.peerDependencies.runetree=CORE_VERSION;
 if(fault==='repository')f.manifest.repository.url='https://github.com/other/runetree-ts-utils';
 if(fault==='tag')f.manifest.publishConfig.tag='latest';
 if(fault==='platform')f.report.platform='win32-x64';
 expect(()=>validateRelease(f.identity,f.bytes,f.report,f.manifest,f.options)).toThrow();
});

test('downloads the original scoped registry package and verifies its bytes',async()=>{
 const bytes=Buffer.from('original registry archive');const urls=[];
 const fetcher=async url=>{urls.push(url);return urls.length===1?
  {ok:true,json:async()=>({name:'@types/react',version:'19.0.0',dist:{tarball:'https://registry.npmjs.org/@types/react/-/react-19.0.0.tgz',integrity:integrity(bytes)}})}:
  {ok:true,arrayBuffer:async()=>bytes};};
 expect((await registryArchive('@types/react','19.0.0',fetcher)).bytes).toEqual(bytes);
 expect(urls[0]).toContain('%40types%2Freact');
});
test('rejects corrupted optional-peer registry bytes',async()=>{
 let calls=0;const fetcher=async()=>++calls===1?
  {ok:true,json:async()=>({name:'react',version:'19.0.0',dist:{tarball:'https://registry.npmjs.org/react/-/react-19.0.0.tgz',integrity:integrity(Buffer.from('original'))}})}:
  {ok:true,arrayBuffer:async()=>Buffer.from('changed')};
 await expect(registryArchive('react','19.0.0',fetcher)).rejects.toThrow(/Registry integrity mismatch/);
});

test.each(['0.9.4-alpha.1','0.9.5-beta.0','0.9.5-beta.02','0.9.5','0.9.6-beta.1'])('rejects unsupported release line %s',version=>{
 const f=fixture();f.identity.version=version;f.report.version=version;
 expect(()=>validateArtifact(f.identity,f.bytes,f.report)).toThrow();
});

test('utils releases independently while rejecting archives from another utils version',()=>{
 const f=fixture();
 expect(CORE_PEER_RANGE).toBe('^'+CORE_VERSION);
 expect(()=>validateArtifact(f.identity,f.bytes,f.report)).not.toThrow();
 for(const version of ['0.9.8','0.9.6-beta.1']){
  f.identity.version=version;f.report.version=version;
  expect(()=>validateArtifact(f.identity,f.bytes,f.report)).toThrow(/utils release version|Expected/);
 }
});

test('rejects stale core versions even with the expected integrity',()=>{
 const f=fixture();f.report.core.packageVersion='0.9.4-alpha.1';
 expect(()=>validateArtifact(f.identity,f.bytes,f.report)).toThrow();
});
