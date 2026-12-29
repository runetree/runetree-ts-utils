// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
/// <reference lib="webworker" />
import {hostRuneTreeWorker, browserWorkerHostTransport} from "runetree-utils/worker";
import {workerDocument} from "../worker-document.mjs";
hostRuneTreeWorker(browserWorkerHostTransport(self), {expect: workerDocument.runeSet});
