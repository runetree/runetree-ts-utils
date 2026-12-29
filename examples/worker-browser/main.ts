// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {connectRuneTreeWorker, browserWorkerTransport} from "runetree-utils/worker";
import {workerDocument} from "../worker-document.mjs";
const worker = new Worker(new URL("./worker.ts", import.meta.url), {type: "module"});
const remote = connectRuneTreeWorker(browserWorkerTransport(worker));
const status = document.querySelector<HTMLParagraphElement>("#status")!;
const button = document.querySelector<HTMLButtonElement>("#done")!;
const opened = await remote.open({input: JSON.stringify(workerDocument)});
if (opened.ok) {
  let revision = opened.value.revision;
  status.textContent = "Task loaded in the worker.";
  button.disabled = false;
  button.onclick = async () => {
    button.disabled = true;
    const edited = await remote.edit({expectedRevision: revision, commands: [
      {op: "set", path: "/tasks/rtIdx0", key: "done", value: true}
    ]});
    if (edited.ok) {revision = edited.value.revision; status.textContent = `Completed at revision ${revision}.`;}
    else {status.textContent = edited.error.message;}
  };
} else {status.textContent = opened.error.message;}
window.addEventListener("pagehide", () => {remote.dispose(); worker.terminate();}, {once: true});
