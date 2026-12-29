// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {chromium,firefox,webkit} from 'playwright';
import {VERSION as installedCoreVersion} from 'runetree';
import {checkDocExamples} from './check-doc-examples.mjs';
import {CORE_VERSION,CORE_PEER_RANGE,CORE_INTEGRITY,integrity,assertInstalledPackageFiles,registryArchive} from './release-artifact.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),manifest=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
const parent=path.join(root,'tmp/package-qualification');await mkdir(parent,{recursive:true});
const work=await mkdtemp(path.join(parent,'run-')),consumerRoot=await mkdtemp(path.join(tmpdir(),'runetree-utils-qualification-')),consumer=path.join(consumerRoot,'consumer');
await mkdir(consumer);
function run(command,args,cwd=consumer){
 const r=spawnSync(command,args,{cwd,encoding:'utf8',timeout:120000,windowsHide:true,env:{...process.env,NODE_PATH:''}});
 assert.ifError(r.error);assert.equal(r.status,0,`${command} ${args.join(' ')}\n${r.stdout}\n${r.stderr}`);return r.stdout;
}
assert.equal(manifest.license,'Apache-2.0');assert.ok(manifest.peerDependencies.runetree);
assert.notEqual(manifest.private,true,'runetree-utils must be publishable for downstream dependencies');
assert.equal(manifest.exports['.'],undefined);assert.equal(manifest.dependencies,undefined);
assert.ok(process.env.npm_execpath,'Run through npm run test:package');
const [packed]=JSON.parse(run(process.execPath,[process.env.npm_execpath,'pack','--ignore-scripts','--json','--pack-destination',work],root));
const archive=path.join(work,packed.filename);
const requireFromRoot=createRequire(path.join(root,'package.json'));
const coreDirectory=await realpath(path.dirname(requireFromRoot.resolve('runetree/package.json')));
const coreManifest=JSON.parse(await readFile(path.join(coreDirectory,'package.json'),'utf8'));
assert.equal(manifest.peerDependencies.runetree,CORE_PEER_RANGE);
assert.equal(manifest.devDependencies.runetree,CORE_VERSION);
assert.equal(coreManifest.version,CORE_VERSION);
assert.equal(installedCoreVersion,CORE_VERSION);
// Consume the original published bytes, never a sibling checkout or a repacked installation.
const coreResponse=await fetch(`https://registry.npmjs.org/runetree/-/runetree-${CORE_VERSION}.tgz`,{signal:AbortSignal.timeout(30000)});
assert.ok(coreResponse.ok,`Core download failed: ${coreResponse.status}`);
const coreBytes=Buffer.from(await coreResponse.arrayBuffer());
assert.equal(integrity(coreBytes),CORE_INTEGRITY,'Published core integrity mismatch');
const coreArchive=path.join(work,`runetree-${CORE_VERSION}.tgz`);
await writeFile(coreArchive,coreBytes);
const packedPaths=new Set(packed.files.map(file=>file.path));
for(const entry of Object.values(manifest.exports)){
 for(const target of typeof entry==='string'?[entry]:Object.values(entry)){
  assert.ok(packedPaths.has(target.replace(/^\.\//,'')),`Missing export target: ${target}`);
 }
}
for(const directory of ['docs','examples'])assert.ok([...packedPaths].some(file=>file.startsWith(`${directory}/`)),`Missing ${directory}`);
for(const file of packedPaths){
 if(!file.endsWith('.md'))continue;
 const markdown=await readFile(path.join(root,file),'utf8');
 for(const [,link] of markdown.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)){
  if(/^[a-z]+:|^#/i.test(link))continue;
  const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),link.split('#')[0]));
  assert.ok(packedPaths.has(target),`${file} links to missing packaged file ${target}`);
 }
}
await writeFile(path.join(consumer,'package.json'),JSON.stringify({type:'module',private:true}));
// Registry core bytes and the utils archive are installed offline with strict peer resolution.
const installFlags=['--ignore-scripts','--offline','--no-audit','--no-fund','--package-lock=false','--legacy-peer-deps=false','--strict-peer-deps=true','--omit=optional','--install-links=true'];
run(process.execPath,[process.env.npm_execpath,'install',...installFlags,coreArchive,archive]);
for(const name of ['runetree','runetree-utils']){
 await assertInstalledPackageFiles(consumer,name);
}
const neutral=['boundary','builder','runesets','authoring','codegen','search','filter-facade','conversion/json','conversion/to-json-schema','errors','worker'];
const neutralCode=`import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {VERSION,tryLoadSchemaDocument,RuneSet,RuneTreeError} from 'runetree';
import {defineRuneSet,normalizeFieldType,compileFieldConstraints} from 'runetree-utils/builder';
import {validateRune,validRune,assertRune} from 'runetree-utils/boundary';
import {definitionVocabulary,rulesDigest,encodeRuneSet,decodeRuneSet} from 'runetree-utils/runesets';
import {createRuneSetJD,USER_FIELD_TYPES,getRuleList,applyCommonRule} from 'runetree-utils/authoring';
import {runeSetTypeScript} from 'runetree-utils/codegen';
import {searchFields,searchRunes} from 'runetree-utils/search';
import {createFilterFacade,defineFilter} from 'runetree-utils/filter-facade';
import {inferRuneSetFromJson} from 'runetree-utils/conversion/json';
import {runeSetToJsonSchema} from 'runetree-utils/conversion/to-json-schema';
import {formatRuneTreeError,CORE_RULE_MESSAGES,BUILDER_RULE_MESSAGES} from 'runetree-utils/errors';
import {connectRuneTreeWorker,hostRuneTreeWorker,WORKER_PROTOCOL_VERSION} from 'runetree-utils/worker';
assert.equal(typeof connectRuneTreeWorker,'function');assert.equal(typeof hostRuneTreeWorker,'function');assert.equal(WORKER_PROTOCOL_VERSION,1);
const require=createRequire(import.meta.url);
for(const peer of ['react','@types/react','ajv'])assert.throws(()=>require.resolve(peer));
assert.equal(VERSION,${JSON.stringify(installedCoreVersion)});
await assert.rejects(import('runetree-utils'),{code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
await assert.rejects(import('runetree-utils/src/shared/error.js'),{code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
const smokeSet=defineRuneSet('smoke_set',[{entry:{fields:{title:'str'}}}]);
assert.ok(smokeSet instanceof RuneSet);assert.ok(Object.isFrozen(smokeSet));assert.equal(smokeSet.getRune('entry').name,'entry');
assert.equal(normalizeFieldType('string'),'str');assert.deepEqual(compileFieldConstraints({min:1},'str'),{minLength:1});
assert.throws(()=>defineRuneSet('smoke_set',[]),(error)=>error instanceof RuneTreeError&&error.context.rule==='builder.entries.empty'
 &&formatRuneTreeError(error).endsWith('[builder.entries.empty]'));
const boundaryRune=smokeSet.getRune('entry');assert.deepEqual(validRune(boundaryRune,{title:'One'}),{rune:boundaryRune.id,title:'One'});
assert.equal(validateRune(boundaryRune,{title:1}).error.context.rule,'record.field.invalid');assert.throws(()=>assertRune(boundaryRune,{title:1}),RuneTreeError);
const definition=definitionVocabulary(),decoded=decodeRuneSet(encodeRuneSet(definition));
assert.ok(decoded.ok);assert.equal(rulesDigest(decoded.value),rulesDigest(definition));
assert.equal(getRuleList().length,8);assert.equal(USER_FIELD_TYPES.length,24);
assert.equal(createRuneSetJD('fresh_schema').runes.length,0);
const preset={id:1,name:'entry'};applyCommonRule(preset,'req_list');assert.equal(preset.minCount,1);assert.equal(preset.childKeys,'indexed');
const inferred=await inferRuneSetFromJson({title:'One',count:1});assert.ok(inferred.runeSet.runes.length);
const {tryCreateRuneSet}=await import('runetree');const built=tryCreateRuneSet(inferred.runeSet);assert.ok(built.ok);
assert.ok(runeSetTypeScript(built.value).includes('export interface'));
const generated = createRuneSetJD('generated_schema');
generated.fields=[{id:2,key:'count',type:'numb',constraint:{enum:[1,2,3]}}];
generated.runes=[{id:1,name:'class',fields:[2]}];
const generatedSet=tryCreateRuneSet(generated);assert.ok(generatedSet.ok);
await (await import('node:fs/promises')).writeFile(new URL('./generated.ts',import.meta.url),runeSetTypeScript(generatedSet.value));
assert.equal(searchFields(built.value,{key:'title'}).length,1);assert.equal(searchRunes(built.value,{name:'rootData'}).length,1);
const {RuneTree,resultOk}=await import('runetree');const fTree=new RuneTree(built.value);
const fFacade=createFilterFacade(fTree,[defineFilter({id:'title-pass',type:'str',pattern:/^title$/,input:(v)=>resultOk(String(v)),output:(v)=>resultOk(v)})]);
assert.ok(fFacade.ok);assert.equal((await fFacade.value.validateAll()).unwrap().valid,true);
const exportedSchema=runeSetToJsonSchema(built.value);assert.equal(exportedSchema.draft,'2020-12');assert.ok(exportedSchema.lossy.length>0);
const errorRules=JSON.parse(await (await import('node:fs/promises')).readFile(require.resolve('runetree/error-rules.json'),'utf8')).rules;
assert.deepEqual(Object.keys(CORE_RULE_MESSAGES).sort(),Object.keys(errorRules).sort());
assert.ok(Object.keys(BUILDER_RULE_MESSAGES).every((rule)=>!Object.hasOwn(errorRules,rule)));
assert.ok(formatRuneTreeError(new Error('[runetree] json.syntax')).endsWith('[json.syntax]'));
console.log(JSON.stringify({core:VERSION,neutralEntries:${JSON.stringify(neutral)},optionalPeersAbsent:true}));`;
await writeFile(path.join(consumer,'neutral.mjs'),neutralCode);
const runtime=JSON.parse(run(process.execPath,['neutral.mjs']));
run(process.execPath,[path.join(consumer,'node_modules/runetree-utils/examples/worker-node.mjs')]);
runtime.workerNode=true;
const typeCode=`import {defineRuneSet} from 'runetree-utils/builder';
import {encodeRuneSet,decodeRuneSet} from 'runetree-utils/runesets';
import {createRuneSetJD} from 'runetree-utils/authoring';
import {runeSetTypeScript} from 'runetree-utils/codegen';
import {searchFields} from 'runetree-utils/search';
import {createFilterFacade,defineFilter} from 'runetree-utils/filter-facade';
import {inferRuneSetFromJson} from 'runetree-utils/conversion/json';
import {runeSetToJsonSchema} from 'runetree-utils/conversion/to-json-schema';
import {formatRuneTreeError} from 'runetree-utils/errors';
import {browserWorkerTransport,nodeWorkerTransport,connectRuneTreeWorker} from 'runetree-utils/worker';
export function browserDeclarationCheck(worker:Worker){return connectRuneTreeWorker(browserWorkerTransport(worker));}
void nodeWorkerTransport;
const typedSet=defineRuneSet('typed_set',[{entry:{fields:{title:'str'}}}]);
void [typedSet,formatRuneTreeError,encodeRuneSet,decodeRuneSet,createRuneSetJD,runeSetTypeScript,searchFields,createFilterFacade,defineFilter,inferRuneSetFromJson,runeSetToJsonSchema];`;
await writeFile(path.join(consumer,'consumer.mts'),typeCode);
const config={compilerOptions:{strict:true,noEmit:true,skipLibCheck:false,module:'NodeNext',moduleResolution:'NodeNext',target:'ES2022',lib:['ES2022','DOM'],types:[]},files:['consumer.mts','generated.ts']};
await writeFile(path.join(consumer,'tsconfig.json'),JSON.stringify(config));
run(process.execPath,[path.join(root,'node_modules/typescript/bin/tsc'),'-p',path.join(consumer,'tsconfig.json')]);
const sizes={};
for(const entry of neutral){
 const entryFile=path.join(consumer,'entry.mjs');await writeFile(entryFile,`export * from 'runetree-utils/${entry}';`);
 const result=await build({entryPoints:[entryFile],bundle:true,format:'esm',platform:'browser',write:false,metafile:true,logLevel:'silent'});
 for(const input of Object.keys(result.metafile.inputs)){assert.ok(!/node_modules[\\/](react|ajv)|node:/.test(input),`${entry} leaked ${input}`);if(entry!=='worker')assert.ok(!/runetree-utils[\\/]dist[\\/]worker[\\/]/.test(input),`${entry} leaked the worker adapter`);}
 sizes[entry]=result.outputFiles[0].contents.length;
}
const browserSource=`import {definitionVocabulary,encodeRuneSet,decodeRuneSet,rulesDigest} from 'runetree-utils/runesets';
import {inferRuneSetFromJson} from 'runetree-utils/conversion/json';
import {tryLoadSchemaDocument,RUNETREE_SCHEMA,createInfoJD} from 'runetree';
const rules=definitionVocabulary(),decoded=decodeRuneSet(encodeRuneSet(rules));
if(!decoded.ok||rulesDigest(decoded.value)!==rulesDigest(rules))throw Error('definition/digest mismatch');
const envelope={$id:RUNETREE_SCHEMA,rtInfo:createInfoJD('schema.rtj'),runeSet:rules,data:[]};
if(!tryLoadSchemaDocument(envelope).ok)throw Error('schema load failed');
const inferred=await inferRuneSetFromJson({title:'browser'});if(!inferred.runeSet.runes.length)throw Error('inference failed');
const {connectRuneTreeWorker,browserWorkerTransport}=await import('runetree-utils/worker');
const {workerDocument}=await import('./node_modules/runetree-utils/examples/worker-document.mjs');
const worker=new Worker('/worker.js',{type:'module'}),remote=connectRuneTreeWorker(browserWorkerTransport(worker));
try{
 const opened=await remote.open({input:JSON.stringify(workerDocument)});if(!opened.ok)throw Error(JSON.stringify(opened.error));
 const edited=await remote.edit({expectedRevision:0,commands:[{op:'set',path:'/tasks/rtIdx0',key:'done',value:true}]});
 if(!edited.ok||edited.value.revision!==1)throw Error('worker edit failed');
 const snapshot=await remote.snapshot();if(!snapshot.ok||!snapshot.value.document.data[0].branches[0].done)throw Error('worker snapshot failed');
}finally{remote.dispose();worker.terminate();}
globalThis.result={passed:true};`;
await writeFile(path.join(consumer,'browser.mjs'),browserSource);
const browserBundle=await build({entryPoints:[path.join(consumer,'browser.mjs')],bundle:true,format:'esm',platform:'browser',write:false,logLevel:'silent'});
await writeFile(path.join(consumer,'browser-worker.mjs'),`import {hostRuneTreeWorker,browserWorkerHostTransport} from 'runetree-utils/worker';
import {workerDocument} from './node_modules/runetree-utils/examples/worker-document.mjs';
hostRuneTreeWorker(browserWorkerHostTransport(self),{expect:workerDocument.runeSet});`);
const workerBundle=await build({entryPoints:[path.join(consumer,'browser-worker.mjs')],bundle:true,format:'esm',platform:'browser',write:false,logLevel:'silent'});
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/'?'text/html':'text/javascript');res.end(req.url==='/worker.js'?workerBundle.outputFiles[0].text:req.url==='/bundle.js'?browserBundle.outputFiles[0].text:'<script type="module" src="/bundle.js"></script>');});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const browsers=[];
try{for(const [name,engine]of Object.entries({chromium,firefox,webkit})){
 const browser=await engine.launch({headless:true});try{const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>globalThis.result?.passed,{timeout:20000});assert.deepEqual(errors,[]);browsers.push({name,version:browser.version(),passed:true});}finally{await browser.close();}
}}finally{await new Promise(resolve=>server.close(resolve));}
// Download original registry peers at the installed versions and verify their integrity.
// npm 11 can abort when repacking installed dependencies; do not repack those directories.
const peerArchives=new Map();
async function packPeer(name,requireFrom=requireFromRoot){
 const metadata=requireFrom.resolve(`${name}/package.json`),pkg=JSON.parse(await readFile(metadata,'utf8'));
 if(peerArchives.has(name)){assert.equal(peerArchives.get(name).version,pkg.version);return;}
 const peer=await registryArchive(name,pkg.version);
 const peerArchive=path.join(work,name.replace('/','-')+'-'+pkg.version+'.tgz');
 await writeFile(peerArchive,peer.bytes);
 peerArchives.set(name,{version:pkg.version,archive:peerArchive,integrity:peer.integrity});
 for(const dependency of Object.keys(pkg.dependencies??{}))await packPeer(dependency,createRequire(metadata));
}
for(const name of ['react','react-dom','ajv','@types/react'])await packPeer(name);
run(process.execPath,[process.env.npm_execpath,'install',...installFlags,...[...peerArchives.values()].map(peer=>peer.archive)]);
for(const file of packed.files){
 if(/\.(ts|js|mjs)$/.test(file.path)&&!file.path.endsWith('.d.ts')&&!file.path.endsWith('.map')){
  const text=await readFile(path.join(consumer,'node_modules/runetree-utils',file.path),'utf8');
  assert.ok(text.includes('SPDX-License-Identifier: Apache-2.0'),`Missing Apache header: ${file.path}`);
  assert.ok(!/UNLICENSED|proprietary|MPL-2\.0/.test(text),`Incorrect license: ${file.path}`);
 }
 if(file.path.startsWith('dist/react/')&&file.path.endsWith('.js'))assert.match(await readFile(path.join(consumer,'node_modules/runetree-utils',file.path),'utf8'),/["']use client["']/);
}
await writeFile(path.join(consumer,'optional.mjs'),`import assert from 'node:assert/strict';
import {createElement} from 'react';import {renderToString} from 'react-dom/server';
import {createRuneTreeContext,useTreeSelector} from 'runetree-utils/react';
import {convertJsonSchemaToRuneSet} from 'runetree-utils/conversion/json-schema';
const context=createRuneTreeContext('Packed');const source={subscribe:()=>()=>{},value:'server'};
function View(){const tree=context.useTree();return createElement('p',null,useTreeSelector(tree,t=>t.value,{getServerSnapshot:()=>source.value}));}
assert.equal(renderToString(createElement(context.Provider,{tree:source},createElement(View))),'<p>server</p>');
const result=await convertJsonSchemaToRuneSet({type:'object',properties:{title:{type:'string'}},required:['title']});assert.ok(result.runeSet.runes.length);console.log('optional entries passed');`);
run(process.execPath,['optional.mjs']);
await writeFile(path.join(consumer,'consumer.mts'),typeCode+`\nimport {createRuneTreeContext} from 'runetree-utils/react';\nimport {convertJsonSchemaToRuneSet} from 'runetree-utils/conversion/json-schema';\nvoid [createRuneTreeContext,convertJsonSchemaToRuneSet];`);
run(process.execPath,[path.join(root,'node_modules/typescript/bin/tsc'),'-p',path.join(consumer,'tsconfig.json')]);
const documentation=await checkDocExamples({packageRoot:path.join(consumer,'node_modules/runetree-utils'),consumer,run,tsc:path.join(root,'node_modules/typescript/bin/tsc')});
const report={documentation,package:manifest.name,version:manifest.version,commit:process.env.GITHUB_SHA??null,node:process.version,platform:process.platform+'-'+process.arch,integrity:integrity(await readFile(archive)),archive,sha256:createHash('sha256').update(await readFile(archive)).digest('hex'),core:{archive:coreArchive,integrity:CORE_INTEGRITY,packageVersion:coreManifest.version,runtimeVersion:installedCoreVersion,sha256:createHash('sha256').update(await readFile(coreArchive)).digest('hex')},consumer,installation:'npm offline tarball installs with strict peer resolution',runtime,declarations:'passed without optional peers, then all entries',browser:browsers,entryBundleBytes:sizes,clientDirectives:'preserved',license:'Apache-2.0',optionalEntries:'passed'};
await writeFile(path.join(parent,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
