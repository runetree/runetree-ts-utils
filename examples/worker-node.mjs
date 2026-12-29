// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {connectRuneTreeWorker,nodeWorkerTransport} from 'runetree-utils/worker';
import {workerDocument} from './worker-document.mjs';
const worker=new Worker(new URL('./worker-node-host.mjs',import.meta.url));
const remote=connectRuneTreeWorker(nodeWorkerTransport(worker));
function value(result){if(!result.ok)throw Error(JSON.stringify(result.error));return result.value;}
try{
 const opened=value(await remote.open({input:JSON.stringify(workerDocument)}));
 const edited=value(await remote.edit({expectedRevision:opened.revision,commands:[
  {op:'set',path:'/tasks/rtIdx0',key:'done',value:true}
 ]}));
 const snapshot=value(await remote.snapshot());
 assert.equal(snapshot.revision,edited.revision);
 assert.equal(snapshot.document.data[0].branches[0].done,true);
 console.log(JSON.stringify({revision:snapshot.revision,done:true}));
}finally{remote.dispose();await worker.terminate();}
