// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {parentPort} from 'node:worker_threads';
import {hostRuneTreeWorker,nodeWorkerTransport} from 'runetree-utils/worker';
import {workerDocument} from './worker-document.mjs';
hostRuneTreeWorker(nodeWorkerTransport(parentPort),{expect:workerDocument.runeSet});
