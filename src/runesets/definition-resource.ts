// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {createInfoJD, type Info, type RuneDataJD, type RuneSetJD} from "runetree";
import {encodeRuneSet} from "./definition-codec.js";

/**
 * Encode a definition as a record for a containing document. The RuneSetDefinition rune tracks record metadata
 * (`dataInfo: true`), so a stored record must carry valid record `rtInfo`: compact identity and `name` equal to the
 * `definition` stave. Pass `rtInfo` for deterministic output; otherwise new metadata is generated. The RuneSet's own
 * metadata is not reused, so the record keeps an identity distinct from the definition it encodes.
 */
export function definitionDocumentRecord(definition: RuneSetJD, rtInfo?: Info): RuneDataJD {
  const record = encodeRuneSet(definition);
  // Replacing the existing member keeps its position in the encoded record.
  record.rtInfo = rtInfo ? {...rtInfo} : createInfoJD(record.stave, true);
  return record;
}
