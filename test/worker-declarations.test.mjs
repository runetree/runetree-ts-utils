// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {test,expect} from 'vitest';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';

test('actual browser Worker, worker global, Node Worker and MessagePort satisfy portable transport interfaces',async()=>{
 await mkdir('tmp',{recursive:true});
 const work=await mkdtemp(path.resolve('tmp/worker-declarations-'));
 const cases=[
  {name:'browser',lib:['ES2022','DOM'],types:[],source:`import {browserWorkerTransport,connectRuneTreeWorker} from '../../src/worker/index.js';
declare const worker:Worker;connectRuneTreeWorker(browserWorkerTransport(worker));`},
  {name:'host',lib:['ES2022','WebWorker'],types:[],source:`import {browserWorkerHostTransport,hostRuneTreeWorker} from '../../src/worker/index.js';
hostRuneTreeWorker(browserWorkerHostTransport(self));`},
  {name:'node',lib:['ES2022'],types:['node'],source:`import {Worker,MessageChannel} from 'node:worker_threads';
import {nodeWorkerTransport,connectRuneTreeWorker,hostRuneTreeWorker} from '../../src/worker/index.js';
declare const worker:Worker;connectRuneTreeWorker(nodeWorkerTransport(worker));
const channel=new MessageChannel();hostRuneTreeWorker(nodeWorkerTransport(channel.port1));`}
 ];
 for(const row of cases){
  await writeFile(path.join(work,`${row.name}.mts`),row.source);
  const config=path.join(work,`${row.name}.json`);
  await writeFile(config,JSON.stringify({compilerOptions:{strict:true,noEmit:true,skipLibCheck:false,target:'ES2022',module:'NodeNext',moduleResolution:'NodeNext',lib:row.lib,types:row.types},files:[`${row.name}.mts`]}));
  const result=spawnSync(process.execPath,['node_modules/typescript/bin/tsc','-p',config],{encoding:'utf8',windowsHide:true});
  expect(result.status,`${row.name}\n${result.stdout}\n${result.stderr}`).toBe(0);
 }
},60_000);
