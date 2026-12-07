// SPDX-FileCopyrightText: 2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {RUNETREE_SCHEMA, type Info, type RuneDataJD, type RuneSetJD, type RuneTreeJD} from "runetree";
import {encodeRuneSet} from "../src/runesets/definition-codec.js";
import {DEFINITION_EPOCH, DEFINITION_RUNESET_INFO, definitionVocabulary} from "../src/runesets/vocabulary.js";

export const DEFINITION_DOCUMENT_INFO: Info = {
  name: "RuneSetDefinitionDraft.rtj",
  uniqId: "c0ffee00-0000-4000-8000-0000000000d2",
  created: DEFINITION_EPOCH,
  modified: DEFINITION_EPOCH
};

export function definitionDraftRuneSet(): RuneSetJD {
  return definitionVocabulary(DEFINITION_RUNESET_INFO);
}

/** Drop node metadata so a definition record can sit in a portable document. */
export function definitionDocumentRecord(definition: RuneSetJD): RuneDataJD {
  const record = encodeRuneSet(definition);
  delete record.rtInfo;
  return record;
}

export function definitionDraftDocument(): RuneTreeJD {
  const runeSet = definitionDraftRuneSet();
  return {
    $id: RUNETREE_SCHEMA[0] ?? "",
    rtInfo: {...DEFINITION_DOCUMENT_INFO},
    runeSet,
    data: [definitionDocumentRecord(runeSet)]
  };
}

export function definitionDraftRuneSetJson(): string {
  return `${JSON.stringify({$id: RUNETREE_SCHEMA[0], rtInfo: {...DEFINITION_DOCUMENT_INFO}, runeSet: definitionDraftRuneSet(), data: []}, null, 2)}\n`;
}

export function definitionDraftDocumentJson(): string {
  return `${JSON.stringify(definitionDraftDocument(), null, 2)}\n`;
}
