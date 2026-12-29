// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {afterAll, beforeAll, expect, test} from "vitest";
import {Worker} from "node:worker_threads";
import {mkdtemp, writeFile, mkdir} from "node:fs/promises";
import {createServer} from "node:http";
import path from "node:path";
import {build} from "esbuild";
import {chromium, firefox, webkit} from "playwright";
import {connectRuneTreeWorker, nodeWorkerTransport} from "../src/worker/index.js";
import {document} from "./worker-fixtures.js";

let work: string;
const {snapshot} = document();
beforeAll(async () => {
  await mkdir("tmp", {recursive: true});
  work = await mkdtemp(path.resolve("tmp/worker-platforms-"));
  const entry = path.join(work, "node-host.mjs");
  await writeFile(entry, `import {parentPort,workerData} from 'node:worker_threads';
import {hostRuneTreeWorker,nodeWorkerTransport} from '../../src/worker/index.ts';
hostRuneTreeWorker(nodeWorkerTransport(parentPort),{expect:workerData.expect});`);
  await build({entryPoints: [entry], outfile: path.join(work, "host.mjs"), bundle: true, packages: "external", platform: "node", format: "esm"});
});

test("actual Node ESM worker performs atomic edits, conflicts, rollback and cleanup", async () => {
  const worker = new Worker(path.join(work, "host.mjs"), {workerData: {expect: snapshot.runeSet}});
  const client = connectRuneTreeWorker(nodeWorkerTransport(worker));
  try {
    const opened = await client.open({input: JSON.stringify(snapshot)});
    expect(opened).toMatchObject({ok: true, value: {revision: 0}});
    expect(await client.edit({expectedRevision: 0, commands: [
      {op: "setNameLang", name: "Worker document", lang: "en"},
      {op: "move", path: "/left/first", parentPath: "/right"}
    ]})).toMatchObject({ok: true, value: {revision: 1}});
    expect(await client.getChildren({path: "/right"})).toMatchObject({ok: true, value: {staves: ["first"]}});
    const before = await client.snapshot();
    expect(await client.edit({expectedRevision: 1, commands: [
      {op: "rename", path: "/right/first", key: "changed"},
      {op: "set", path: "/right/changed", key: "title", value: false}
    ]})).toMatchObject({ok: false, error: {source: "core"}});
    expect(await client.snapshot()).toEqual(before);
    expect(await client.edit({expectedRevision: 0, commands: []})).toMatchObject({ok: false, error: {code: "conflict"}});
    expect(await client.edit({expectedRevision: 1, commands: []})).toMatchObject({ok: true, value: {revision: 1}});
    client.dispose();
    expect(worker.listenerCount("message")).toBe(0);
  } finally {client.dispose(); await worker.terminate();}
});

test("Node worker exit settles pending requests", async () => {
  const worker = new Worker("setInterval(()=>{},1000)", {eval: true});
  const client = connectRuneTreeWorker(nodeWorkerTransport(worker));
  const opening = client.open({input: JSON.stringify(snapshot)});
  await worker.terminate();
  expect(await opening).toMatchObject({ok: false, error: {code: "transport"}});
  client.dispose();
});

test("Node null parentPort fails configuration explicitly", () => {
  expect(() => nodeWorkerTransport(null)).toThrow(/non-null parentPort/);
});

test("browser module workers load and edit in Chromium, Firefox and WebKit", async () => {
  const workerEntry = path.join(work, "browser-host.mjs"), callerEntry = path.join(work, "browser-caller.mjs");
  await writeFile(workerEntry, `import {hostRuneTreeWorker,browserWorkerHostTransport} from '../../src/worker/index.ts';
hostRuneTreeWorker(browserWorkerHostTransport(self),{expect:${JSON.stringify(snapshot.runeSet)}});`);
  await writeFile(callerEntry, `import {connectRuneTreeWorker,browserWorkerTransport} from '../../src/worker/index.ts';
const worker=new Worker('/worker.js',{type:'module'}),client=connectRuneTreeWorker(browserWorkerTransport(worker));
function check(result){if(!result.ok)throw Error(JSON.stringify(result.error));return result.value;}
try{
check(await client.open({input:${JSON.stringify(JSON.stringify(snapshot))}}));
let revision=0;client.subscribe(stamp=>{revision=stamp.revision;});
check(await client.edit({expectedRevision:0,commands:[{op:'set',path:'/left/first',key:'title',value:'Browser'},{op:'setNameLang',name:'Browser document'}]}));
const before=check(await client.snapshot());
const invalid=await client.edit({expectedRevision:1,commands:[{op:'rename',path:'/left/first',key:'renamed'},{op:'set',path:'/left/renamed',key:'title',value:42}]});
if(invalid.ok)throw Error('invalid edit accepted');
if(JSON.stringify(before)!==JSON.stringify(check(await client.snapshot())))throw Error('rollback failed');
const stale=await client.edit({expectedRevision:0,commands:[]});if(stale.ok||stale.error.code!=='conflict')throw Error('conflict missing');
check(await client.edit({expectedRevision:1,commands:[{op:'move',path:'/left/first',parentPath:'/right'}]}));
if(check(await client.getChildren({path:'/right'})).staves[0]!=='first')throw Error('move failed');
if(check(await client.edit({expectedRevision:2,commands:[]})).revision!==2||revision!==2)throw Error('revision failed');
globalThis.workerResult={passed:true};
}catch(error){globalThis.workerResult={error:String(error)};}finally{client.dispose();worker.terminate();}`);
  const [hostBundle, callerBundle] = await Promise.all([workerEntry, callerEntry].map((entry) => build({
    entryPoints: [entry], bundle: true, platform: "browser", format: "esm", write: false
  })));
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", req.url === "/" ? "text/html" : "text/javascript");
    res.end(req.url === "/worker.js" ? hostBundle.outputFiles[0].text : req.url === "/caller.js" ? callerBundle.outputFiles[0].text :
      '<script type="module" src="/caller.js"></script>');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected server port");
    for (const engine of [chromium, firefox, webkit]) {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage();
        await page.goto(`http://127.0.0.1:${address.port}`);
        await page.waitForFunction(() => Boolean((<any>globalThis).workerResult));
        expect(await page.evaluate(() => (<any>globalThis).workerResult)).toEqual({passed: true});
      } finally {await browser.close();}
    }
  } finally {await new Promise<void>((resolve) => server.close(() => resolve()));}
}, 60_000);

afterAll(() => { /* Retain generated worker bundles in tmp for diagnosis. */ });
