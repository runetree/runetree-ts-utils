/*! SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
 * SPDX-License-Identifier: Apache-2.0
 */

import type {WorkerTransport} from "./types.js";

/** Structural types deliberately avoid Node and DOM ambient declarations. */
export interface BrowserWorkerEvent {readonly type: string; readonly data?: unknown}
export interface BrowserWorkerPort {
  postMessage(message: unknown): void;
  addEventListener(type: string, listener: (event: BrowserWorkerEvent) => void): void;
  removeEventListener(type: string, listener: (event: BrowserWorkerEvent) => void): void;
}

export function browserWorkerTransport(port: BrowserWorkerPort): WorkerTransport {
  return {
    postMessage: (message) => port.postMessage(message),
    subscribe: (message, failure) => {
      const receive = (event: BrowserWorkerEvent) => message(event.data), fail = (event: BrowserWorkerEvent) => failure(event);
      port.addEventListener("message", receive);
      port.addEventListener("error", fail);
      port.addEventListener("messageerror", fail);
      return () => {
        port.removeEventListener("message", receive);
        port.removeEventListener("error", fail);
        port.removeEventListener("messageerror", fail);
      };
    }
  };
}

export const browserWorkerHostTransport = browserWorkerTransport;

export interface NodeWorkerPort {
  postMessage(message: unknown): void;
  on(type: "message" | "error" | "messageerror" | "exit" | "close", listener: (...args: unknown[]) => void): unknown;
  off(type: "message" | "error" | "messageerror" | "exit" | "close", listener: (...args: unknown[]) => void): unknown;
}

export function nodeWorkerTransport(port: NodeWorkerPort | null): WorkerTransport {
  if (!port) {
    throw new TypeError("A Node Worker or non-null parentPort is required."); 
  }
  return {
    postMessage: (message) => port.postMessage(message),
    subscribe: (message, failure) => {
      const fail = (...args: unknown[]) => failure(args[0]), exit = () => failure(new Error("Worker port closed."));
      port.on("message", message);
      port.on("error", fail);
      port.on("messageerror", fail);
      port.on("exit", exit);
      port.on("close", exit);
      return () => {
        port.off("message", message);
        port.off("error", fail);
        port.off("messageerror", fail);
        port.off("exit", exit);
        port.off("close", exit);
      };
    }
  };
}
