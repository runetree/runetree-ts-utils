import {readFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {describe, expect, it} from "vitest";
import {
  DEFAULT_PROCESSING_LIMITS, RUNE_SET_SCHEMA, RUNETREE_SCHEMA, tryCreatePortableRuneTree, tryCreateRuneSet, tryLoadSchemaDocument,
  type Info, type RuneSetJD
} from "runetree";
import {canonicalJson} from "../src/runesets/canonical.js";
import {
  DEFINITION_WRAPPER_DEPTH, decodeRuneSet, encodeRuneSet, maximumDefinitionRecords, measureDefinitionRecord
} from "../src/runesets/definition-codec.js";
import {definitionDraftDocumentJson, definitionDraftRuneSetJson, definitionDocumentRecord} from "./definition-fixtures.js";
import {rulesDigest} from "../src/runesets/rules-digest.js";
import {composeVocabulary, definitionVocabulary} from "../src/runesets/vocabulary.js";
import {ContractError} from "../src/shared/error.js";

const draftDir = fileURLToPath(new URL("./fixtures/runesets/draft/", import.meta.url));
const EPOCH = 1732147200000;

function info(name: string, uniqId: string): Info {
  return {name, uniqId, created: EPOCH, modified: EPOCH};
}

function sample(): RuneSetJD {
  return {
    $id: RUNE_SET_SCHEMA,
    rtInfo: info("SampleNotes", "00000000-0000-4000-8000-000000000011"),
    fields: [
      {id: 2, key: "title", type: "str", required: false, constraint: {}},
      {id: 3, key: "rank", type: "numb", constraint: {minimum: 0, enum: [1, "1", false]}},
      {id: 4, key: "note", type: "str"}
    ],
    runes: [
      {id: 1, name: "baseNote", fields: [2], childIds: [3, 2], props: {}},
      {
        id: 2, name: "leftNote", parentIds: [1], extendIds: [1], fields: [],
        minCount: 0, maxCount: 0, childKeys: "named", dataInfo: false
      },
      {id: 3, name: "rightNote", parentIds: [1], fields: [4, 3], props: {zeta: false, alpha: 0}}
    ]
  };
}

describe("RuneSet Definition vocabulary", () => {
  it("publishes a draft rune set and a self-describing document core accepts", () => {
    const schema = JSON.parse(definitionDraftRuneSetJson()), runeSet = schema.runeSet as RuneSetJD;
    expect(tryLoadSchemaDocument(schema).ok).toBe(true);
    const document = JSON.parse(definitionDraftDocumentJson());
    expect(tryCreateRuneSet(runeSet).ok).toBe(true);
    expect(tryCreatePortableRuneTree(document).ok).toBe(true);
    expect(readFileSync(path.join(draftDir, "schema.rtj"), "utf8")).toBe(definitionDraftRuneSetJson());
    expect(readFileSync(path.join(draftDir, "definition.rtj"), "utf8")).toBe(definitionDraftDocumentJson());
    expect(document.data[0]?.rtInfo).toBeUndefined();
    const decoded = decodeRuneSet(encodeRuneSet(runeSet));
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(canonicalJson(decoded.value)).toBe(canonicalJson(runeSet));
      expect(rulesDigest(decoded.value)).toBe(rulesDigest(runeSet));
    }
  });

  it("keeps the encoded wrapper inside the core depth and record budgets", () => {
    const encoded = encodeRuneSet(sample());
    const size = measureDefinitionRecord(encoded);
    expect(size.depth).toBe(DEFINITION_WRAPPER_DEPTH);
    expect(size.depth).toBeLessThanOrEqual(DEFAULT_PROCESSING_LIMITS.maxDepth);
    expect(maximumDefinitionRecords()).toBeLessThan(DEFAULT_PROCESSING_LIMITS.maxRecords);
    expect(size.records).toBeLessThanOrEqual(maximumDefinitionRecords());
    expect(size.utf8Bytes).toBeGreaterThan(100);
    expect(size.utf8Bytes).toBeLessThan(DEFAULT_PROCESSING_LIMITS.maxStringCodeUnits);
  });

  it("round-trips presence, order, inheritance, and props without flattening", () => {
    const source = sample();
    const decoded = decodeRuneSet(encodeRuneSet(source));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) {
      return;
    }
    expect(canonicalJson(decoded.value)).toBe(canonicalJson(source));
    expect(decoded.value.runes[1]?.fields).toEqual([]);
    expect(decoded.value.runes[1]?.extendIds).toEqual([1]);
    expect(decoded.value.runes[0]?.childIds).toEqual([3, 2]);
    expect(decoded.value.fields[0]?.required).toBe(false);
    expect(decoded.value.fields[0]?.constraint).toEqual({});
    expect(decoded.value.runes[0]?.props).toEqual({});
    expect(decoded.value.fields[1]?.constraint).toEqual({minimum: 0, enum: [1, "1", false]});
    expect(rulesDigest(decoded.value)).toBe(rulesDigest(source));
    const omitted = structuredClone(source);
    delete omitted.fields[0]?.required;
    delete omitted.fields[0]?.constraint;
    expect(canonicalJson(omitted)).not.toBe(canonicalJson(source));
    expect(rulesDigest(omitted)).toBe(rulesDigest(source));
  });

  it("rejects malformed references and inconsistent value slots", () => {
    const broken = sample();
    broken.runes[2]?.parentIds?.push(9);
    expect(() => encodeRuneSet(broken)).toThrow(ContractError);
    const encoded = encodeRuneSet(sample());
    const constraint = encoded.branches?.[1]?.branches?.[0];
    expect(constraint).toBeDefined();
    if (!constraint?.branches?.[0]) {
      throw new Error("expected a constraint value");
    }
    constraint.branches[0].valueKind = "string";
    constraint.branches[0].numberValue = 1;
    delete constraint.branches[0].stringValue;
    const decoded = decodeRuneSet(encoded);
    expect(decoded.ok).toBe(false);
  });

  it("validates a composed vocabulary and a document that uses it", () => {
    const runeSet = composeVocabulary({
      fields: [{id: 50, key: "sampleLabel", type: "str"}],
      runes: [{id: 17, name: "SampleRecord", fields: [50]}]
    });
    expect(tryCreateRuneSet(runeSet).ok).toBe(true);
    expect(runeSet.runes.map((rune) => rune.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
    const described = definitionVocabulary();
    const loaded = tryCreatePortableRuneTree({
      $id: RUNETREE_SCHEMA[0],
      rtInfo: info("ComposedDraft.rtj", "00000000-0000-4000-8000-000000000012"),
      runeSet,
      data: [
        definitionDocumentRecord(described),
        {rune: 17, stave: "sample", sampleLabel: "one"}
      ]
    });
    expect(loaded.ok).toBe(true);
  });
});
