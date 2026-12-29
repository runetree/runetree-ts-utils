// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {RUNETREE_SCHEMA, type Info, type RuneDataJD, type RuneSetJD, type RuneTreeJD} from "runetree";
import {definitionDocumentRecord as encodeDocumentRecord} from "../src/runesets/definition-resource.js";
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

/** Fixed record metadata for the published draft: the RuneSetDefinition rune requires record rtInfo (dataInfo: true). */
export const DEFINITION_RECORD_INFO: Info = {
  name: "definition",
  uniqId: "wP_uAAAAQACAAAAAAAAA0w",
  created: DEFINITION_EPOCH,
  modified: DEFINITION_EPOCH
};

/** The published definitionDocumentRecord with fixed record metadata, so the draft document is deterministic. */
export function definitionDocumentRecord(definition: RuneSetJD): RuneDataJD {
  return encodeDocumentRecord(definition, DEFINITION_RECORD_INFO);
}

export function definitionDraftDocument(): RuneTreeJD {
  const runeSet = definitionDraftRuneSet();
  return {
    $id: RUNETREE_SCHEMA,
    rtInfo: {...DEFINITION_DOCUMENT_INFO},
    runeSet,
    data: [definitionDocumentRecord(runeSet)]
  };
}

export function definitionDraftRuneSetJson(): string {
  return `${JSON.stringify({$id: RUNETREE_SCHEMA, rtInfo: {...DEFINITION_DOCUMENT_INFO}, runeSet: definitionDraftRuneSet(), data: []}, null, 2)}\n`;
}

export function definitionDraftDocumentJson(): string {
  return `${JSON.stringify(definitionDraftDocument(), null, 2)}\n`;
}
