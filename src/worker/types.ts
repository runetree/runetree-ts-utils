/*! SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
 * SPDX-License-Identifier: Apache-2.0
 */

import type {JDValue, RuneDataInput, RuneDataJD, RuneDataPatch, RuneTreeJD, RuneTreeParsePortableOptions} from "runetree";

export const WORKER_PROTOCOL_VERSION = 1;
export const WORKER_PROTOCOL = "runetree-utils/worker";

/** A transport owns its subscriptions, never the application-created worker. */
export interface WorkerTransport {
  postMessage(message: unknown): void;
  subscribe(message: (value: unknown) => void, failure: (cause: unknown) => void): () => void;
}

export interface WorkerStamp {readonly session: string; readonly revision: number}
export interface WorkerFailure {
  readonly source: "adapter" | "core";
  readonly code: string;
  readonly message: string;
  readonly session?: string;
  readonly revision?: number;
  readonly requestId?: number;
  readonly rule?: string;
  readonly path?: ReadonlyArray<string | number>;
}
export type WorkerResult<T> = {readonly ok: true; readonly value: T} | {readonly ok: false; readonly error: WorkerFailure};

export type WorkerCommand =
  | {readonly op: "set"; readonly path: string; readonly key: string; readonly value: JDValue}
  | {readonly op: "deleteKey"; readonly path: string; readonly key: string}
  | {readonly op: "update"; readonly path: string; readonly patch: RuneDataPatch; readonly overwrite?: boolean}
  | {readonly op: "addBranch"; readonly path: string; readonly data: RuneDataInput}
  | {readonly op: "deleteBranch"; readonly path: string}
  | {readonly op: "move"; readonly path: string; readonly parentPath: string; readonly index?: number}
  | {readonly op: "rename"; readonly path: string; readonly key: string}
  | {readonly op: "reorder"; readonly path: string; readonly index: number}
  | {readonly op: "setNameLang"; readonly name: string; readonly lang?: string};

export type WorkerEdit = {readonly commands: readonly WorkerCommand[]} &
  ({readonly expectedRevision: number; readonly unconditional?: never} |
   {readonly unconditional: true; readonly expectedRevision?: never});

export interface WorkerCallOptions {readonly signal?: AbortSignal}
export interface WorkerClientOptions {
  readonly maxPendingRequests?: number;
  readonly timeoutMs?: number;
  readonly onListenerError?: (cause: unknown) => void;
}
export interface WorkerHostOptions extends RuneTreeParsePortableOptions {
  readonly maxCommands?: number;
  readonly maxEditBytes?: number;
  readonly maxDocumentBytes?: number;
  readonly maxQueuedRequests?: number;
  readonly onError?: (cause: unknown) => void;
}

export interface RuneTreeWorkerClient {
  open(input: {readonly input: string | Uint8Array}, options?: WorkerCallOptions): Promise<WorkerResult<WorkerStamp>>;
  getNode(input: {readonly path: string}, options?: WorkerCallOptions): Promise<WorkerResult<WorkerStamp & {readonly node: RuneDataJD}>>;
  getField(input: {readonly path: string; readonly key: string}, options?: WorkerCallOptions):
    Promise<WorkerResult<WorkerStamp & {readonly present: boolean; readonly value?: JDValue}>>;
  getChildren(input: {readonly path: string}, options?: WorkerCallOptions):
    Promise<WorkerResult<WorkerStamp & {readonly staves: readonly string[]}>>;
  snapshot(options?: WorkerCallOptions): Promise<WorkerResult<WorkerStamp & {readonly document: RuneTreeJD}>>;
  edit(input: WorkerEdit, options?: WorkerCallOptions): Promise<WorkerResult<WorkerStamp>>;
  subscribe(listener: (stamp: WorkerStamp) => void): () => void;
  dispose(): void;
}
