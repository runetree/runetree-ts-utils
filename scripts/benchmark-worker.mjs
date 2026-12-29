// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises';
import {Worker} from 'node:worker_threads';
import {cpus,totalmem} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setImmediate as yieldLoop} from 'node:timers/promises';
import {tryParsePortableRuneTree} from 'runetree';
import {connectRuneTreeWorker,nodeWorkerTransport} from 'runetree-utils/worker';

const root=fileURLToPath(new URL('../',import.meta.url));
const args=process.argv.slice(2),argument=name=>args[args.indexOf(name)+1];
if(!args.includes('--fixtures-root'))throw Error('Usage: npm run benchmark:worker -- --fixtures-root <conformance-rtj/field-corpus> [--samples 15]');
const fixtures=path.resolve(argument('--fixtures-root')),samples=args.includes('--samples')?Number(argument('--samples')):15;
if(!Number.isSafeInteger(samples)||samples<3||samples>1000)throw Error('samples must be between 3 and 1000');
const parent=path.join(root,'tmp/worker-benchmark');await mkdir(parent,{recursive:true});
const work=await mkdtemp(path.join(parent,'run-')),hostFile=path.join(work,'host.mjs');
await writeFile(hostFile,`import {parentPort,workerData} from 'node:worker_threads';
import {hostRuneTreeWorker,nodeWorkerTransport} from '../../../dist/worker/index.js';
hostRuneTreeWorker(nodeWorkerTransport(parentPort),{expect:workerData.expect});
parentPort.on('message',m=>{if(m?.benchmark==='memory')parentPort.postMessage({benchmark:'memory',memory:process.memoryUsage()});});`);
const manifest=JSON.parse(await readFile(path.join(fixtures,'manifest.json'),'utf8'));
const selected=manifest.entries.filter(row=>row.tier===2||row.id==='t3-05-state-large');
function value(result){if(!result.ok)throw Error(JSON.stringify(result.error));return result.value;}
function distribution(values){const sorted=[...values].sort((a,b)=>a-b);return {samples:values,min:sorted[0],median:sorted[Math.floor(sorted.length/2)],p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1)};}
async function timed(action){const start=performance.now();await action();return performance.now()-start;}
async function series(action){for(let i=0;i<3;i++)await action();const values=[];for(let i=0;i<samples;i++)values.push(await timed(action));return distribution(values);}
async function heartbeat(action){const delays=[];let prior=performance.now();const timer=setInterval(()=>{const now=performance.now();delays.push(Math.max(0,now-prior-5));prior=now;},5);try{const result=await action();await new Promise(resolve=>setTimeout(resolve,10));return {result,heartbeatDelayMs:distribution(delays)};}finally{clearInterval(timer);}}
const rows=[];
for(const entry of selected){
 const input=await readFile(path.join(fixtures,entry.file),'utf8'),source=JSON.parse(input),expect=source.runeSet;
 let tree;
 const directLoad=await series(()=>{tree=tryParsePortableRuneTree(input,{expect}).unwrap();});
 const first=tree.data[0],key=Object.keys(first.runeDefinition.fieldRefs).find(key=>!['rune','stave','rtInfo','branches'].includes(key)&&first.getKey(key).unwrap()!==undefined),original=first.getKey(key).unwrap();
 const change=value=>typeof value==='number'?value+1:typeof value==='boolean'?!value:typeof value==='string'?value+'!':Array.isArray(value)?value.map((v,i)=>i===0&&typeof v==='number'?v+.01:v):Object.fromEntries(Object.entries(value).map(([k,v],i)=>[k,i===0&&typeof v==='number'?v+.5:v]));
 const changed=change(original),commands=[{op:'set',path:first.path,key,value:changed}],batch=Array.from({length:16},(_,i)=>({...commands[0],value:i%2?original:changed}));
 const direct=await heartbeat(async()=>({
  loadMs:directLoad,
  singleEditMs:await series(()=>tree.manage(draft=>{for(const command of commands)draft.set(command.path,key,command.value);}).unwrap()),
  batch16Ms:await series(()=>tree.manage(draft=>{for(const command of batch)draft.set(command.path,key,command.value);}).unwrap()),
  branchReadMs:await series(()=>first.toRTJ(true)),snapshotMs:await series(()=>tree.toRTJ())
 }));
 const memoryBefore=process.memoryUsage(),start=performance.now();
 const worker=new Worker(hostFile,{workerData:{expect}}),remote=connectRuneTreeWorker(nodeWorkerTransport(worker));
 let revision=0;
 try{
  const notReady=await remote.getChildren({path:'/'});if(notReady.ok||notReady.error.code!=='not_ready')throw Error('startup negotiation failed');
  const startupMs=performance.now()-start;
  const openMs=await timed(async()=>{revision=value(await remote.open({input})).revision;});
  const threaded=await heartbeat(async()=>({
   singleEditMs:await series(async()=>{revision=value(await remote.edit({expectedRevision:revision,commands})).revision;}),
   batch16Ms:await series(async()=>{revision=value(await remote.edit({expectedRevision:revision,commands:batch})).revision;}),
   branchReadMs:await series(async()=>value(await remote.getNode({path:first.path}))),
   snapshotMs:await series(async()=>value(await remote.snapshot()))
  }));
  const workerMemory=await new Promise(resolve=>{const listen=message=>{if(message?.benchmark==='memory'){worker.off('message',listen);resolve(message.memory);}};worker.on('message',listen);worker.postMessage({benchmark:'memory'});});
  let nodeCount=0;tree.walk(()=>{nodeCount++;});
  rows.push({id:entry.id,tier:entry.tier,inputBytes:Buffer.byteLength(input),nodeCount,snapshotBytes:Buffer.byteLength(JSON.stringify(tree.toRTJ())),direct,worker:{startupMs,openMs,...threaded},memory:{processBefore:memoryBefore,processAfter:process.memoryUsage(),worker:workerMemory}});
 }finally{remote.dispose();await worker.terminate();}
}
const report={date:new Date().toISOString(),node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,logicalCpus:cpus().length,totalMemory:totalmem(),samples,warmups:3,units:'milliseconds',scope:'Local worker performance measurements using historical tier workloads; not fixture qualification or interoperability evidence. One startup/open sample per case. RSS is process-wide and heap figures are unforced-GC samples. JSON byte sizes describe copy payloads, not allocation counts. Heartbeat is a 5 ms interval over each operation series.',rows};
await writeFile(path.join(work,'report.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({report:path.join(work,'report.json'),cases:rows.map(row=>({id:row.id,nodes:row.nodeCount,bytes:row.inputBytes,startupMs:row.worker.startupMs,openMs:row.worker.openMs,singleEditMedianMs:row.worker.result.singleEditMs.median,snapshotMedianMs:row.worker.result.snapshotMs.median}))},null,2));
