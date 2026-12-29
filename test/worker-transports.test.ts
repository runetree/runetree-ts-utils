// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {expect, test} from "vitest";
import {EventEmitter} from "node:events";
import {browserWorkerTransport, nodeWorkerTransport} from "../src/worker/index.js";

test("browser transport forwards messages and deserialization failures and removes its listeners", () => {
  const target = new EventTarget(), sent: unknown[] = [], received: unknown[] = [], failed: unknown[] = [];
  const port = {postMessage: (value: unknown) => sent.push(value),
    addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target)};
  const transport = browserWorkerTransport(port);
  const detach = transport.subscribe((value) => received.push(value), (cause) => failed.push(cause));
  transport.postMessage("outbound");
  target.dispatchEvent(new MessageEvent("message", {data: "inbound"}));
  target.dispatchEvent(new Event("messageerror"));
  target.dispatchEvent(new Event("error"));
  expect(sent).toEqual(["outbound"]);
  expect(received).toEqual(["inbound"]);
  expect(failed).toHaveLength(2);
  detach();
  target.dispatchEvent(new MessageEvent("message", {data: "late"}));
  target.dispatchEvent(new Event("messageerror"));
  expect(received).toEqual(["inbound"]);
  expect(failed).toHaveLength(2);
});

test("Node transport maps errors, messageerror, exit and close without owning termination", () => {
  const emitter = new EventEmitter(), received: unknown[] = [], failed: unknown[] = [];
  const port = {postMessage: () => undefined, on: emitter.on.bind(emitter), off: emitter.off.bind(emitter)};
  const detach = nodeWorkerTransport(port).subscribe((value) => received.push(value), (cause) => failed.push(cause));
  emitter.emit("message", "inbound");
  emitter.emit("messageerror", new Error("clone failure"));
  emitter.emit("error", new Error("worker failure"));
  emitter.emit("exit", 1);
  emitter.emit("close");
  expect(received).toEqual(["inbound"]);
  expect(failed).toHaveLength(4);
  detach();
  expect(emitter.eventNames()).toEqual([]);
});
