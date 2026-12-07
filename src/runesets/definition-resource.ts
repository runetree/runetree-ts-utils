// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import type {RuneDataJD, RuneSetJD} from "runetree";
import {encodeRuneSet} from "./definition-codec.js";
export function definitionDocumentRecord(definition: RuneSetJD): RuneDataJD {
  const record = encodeRuneSet(definition); delete record.rtInfo; return record;
}
