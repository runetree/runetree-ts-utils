// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {readFileSync} from "node:fs";
import {describe, expect, it} from "vitest";
import Ajv from "ajv";
import Ajv2020 from "ajv/dist/2020.js";
import {
  RUNETREE_SCHEMA,
  RUNE_SET_SCHEMA,
  createInfoJD,
  tryCreatePortableRuneTree,
  tryCreateRuneSet,
  type IRuneSet,
  type RuneFieldJD,
  type RuneJD,
  type RuneSetJD
} from "runetree";
import {defineRuneSet} from "../src/builder/index.js";
import {
  ContractError,
  runeSetToJsonSchema,
  type JsonSchemaDraft,
  type RuneSetJsonSchemaOptions
} from "../src/conversion/to-json-schema/index.js";
import {EMITTED_PATTERNS} from "../src/conversion/to-json-schema/patterns.js";
import {placeHolderData} from "../src/authoring/index.js";
import {canonicalJson, rulesDigest} from "../src/runesets/index.js";

const DRAFTS: readonly JsonSchemaDraft[] = ["2020-12", "draft-07"];
const RFC_V7_UPPER = "017F22E2-79B0-7CC3-98C4-DC0C0C07398F";
const RFC_V7_LOWER = "017f22e2-79b0-7cc3-98c4-dc0c0c07398f";
const RFC_V7_MIXED = "017F22e2-79b0-7Cc3-98c4-DC0c0c07398f";
const UUID_V4 = "550e8400-e29b-41d4-a716-446655440000";
const UUID_NIL = "00000000-0000-0000-0000-000000000000";
const UUID_MAX = "ffffffff-ffff-ffff-ffff-ffffffffffff";

function compileValidator(schema: Record<string, unknown>, draft: JsonSchemaDraft) {
  // Disable format validation so pattern/length rules are verified independently of format plugins.
  const ajv = draft === "2020-12"
    ? new Ajv2020({strict: false, validateFormats: false})
    : new Ajv({strict: false, validateFormats: false});
  return ajv.compile(schema);
}

function makeRuneSet(name: string, fields: RuneFieldJD[], runes: RuneJD[], version = 1): RuneSetJD {
  return {
    $id: RUNE_SET_SCHEMA,
    rtInfo: createInfoJD(name),
    fields,
    runes,
    version
  };
}

function makeDoc(runeSet: RuneSetJD, data: unknown[], lang?: string): Record<string, unknown> {
  return {
    $id: RUNETREE_SCHEMA,
    rtInfo: createInfoJD("test.rtj"),
    runeSet,
    data,
    ...(lang !== undefined ? {lang} : {})
  };
}

function collectPatterns(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const item of node) {
      collectPatterns(item, out);
    }
  } else if (node !== null && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "pattern" && typeof value === "string") {
        out.push(value);
      } else {
        collectPatterns(value, out);
      }
    }
  }
  return out;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const entry of Object.values(value)) {
      deepFreeze(entry);
    }
  }
  return value;
}

function expectContractError(fn: () => unknown, code?: ContractError["code"]): ContractError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ContractError);
    const err = error as ContractError;
    if (code !== undefined) {
      expect(err.code).toBe(code);
    }
    return err;
  }
  throw new Error("Expected ContractError.");
}

describe("1. field mapping across all 24 user types in both drafts", () => {
  const allTypesRuneSet = makeRuneSet(
    "all_types",
    [
      {id: 2, key: "fBool", type: "bool", required: true},
      {id: 3, key: "fNumb", type: "numb", required: true, constraint: {exclusiveMinimum: 0, maximum: 10, multipleOf: 0.5}},
      {id: 4, key: "fInt32", type: "int32", required: true, constraint: {minimum: -10, maximum: 100}},
      {id: 5, key: "fUint32", type: "uint32", required: true, constraint: {maximum: 50}},
      {id: 6, key: "fSafeInt", type: "safe-int", required: true},
      {id: 7, key: "fEnumInt", type: "enum-int", required: true, constraint: {enum: [1, 2, 3]}},
      {id: 8, key: "fTs", type: "timestamp-ms", required: true},
      {id: 9, key: "fStr", type: "str", required: true, constraint: {minLength: 2, maxLength: 8}},
      {id: 10, key: "fDate", type: "date", required: true},
      {id: 11, key: "fUuid", type: "uuid", required: true},
      {id: 12, key: "fUuidV7", type: "uuid-v7", required: true},
      {id: 13, key: "fHex", type: "hex", required: true, constraint: {minLength: 2, maxLength: 6}},
      {id: 14, key: "fB64", type: "base64url", required: true, constraint: {minLength: 2}},
      {id: 15, key: "fVec2", type: "vec2", required: true},
      {id: 16, key: "fVec3", type: "vec3", required: true},
      {id: 17, key: "fVec4", type: "vec4", required: true},
      {id: 18, key: "fAryBool", type: "ary-bool", required: true, constraint: {minItems: 1, uniqueItems: true}},
      {id: 19, key: "fAryNum", type: "ary-num", required: true, constraint: {enum: [1, 2.5]}},
      {id: 20, key: "fAryStr", type: "ary-str", required: true, constraint: {enum: ["aa", "bb"], minItems: 1}},
      {id: 21, key: "fArySafe", type: "ary-safe-int", required: true, constraint: {minItems: 1}},
      {id: 22, key: "fObjBool", type: "obj-bool", required: true, constraint: {minProperties: 1}},
      {id: 23, key: "fObjNum", type: "obj-num", required: true, constraint: {enum: [1, 2]}},
      {id: 24, key: "fObjStr", type: "obj-str", required: true, constraint: {enum: ["ok"], minProperties: 1}},
      {id: 25, key: "fObjSafe", type: "obj-safe-int", required: true}
    ],
    [{
      id: 1,
      name: "record",
      parentIds: [0],
      fields: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]
    }]
  );

  const validRecord = {
    rune: 1,
    stave: "rec_1",
    fBool: true,
    fNumb: 2.5,
    fInt32: 42,
    fUint32: 10,
    fSafeInt: -9007199254740991,
    fEnumInt: 2,
    fTs: 1700000000000,
    fStr: "hello",
    fDate: "2026-12-05",
    fUuid: UUID_V4,
    fUuidV7: RFC_V7_LOWER,
    fHex: "0aFF",
    fB64: "AA",
    fVec2: [1, 2],
    fVec3: [1, 2, 3],
    fVec4: [1, 2, 3, 4],
    fAryBool: [true, false],
    fAryNum: [1, 2.5],
    fAryStr: ["aa"],
    fArySafe: [0],
    fObjBool: {key_1: false},
    fObjNum: {key_1: 2},
    fObjStr: {key_1: "ok"},
    fObjSafe: {key_1: 123}
  };

  for (const draft of DRAFTS) {
    it(`maps every field type accurately in ${draft}`, () => {
      const exported = runeSetToJsonSchema(allTypesRuneSet, {draft, target: "records", rootRune: "record"});
      const validate = compileValidator(exported.schema, draft);
      expect(validate(validRecord)).toBe(true);

      // Core accepts this exact document too (necessary-schema check).
      expect(tryCreatePortableRuneTree(makeDoc(allTypesRuneSet, [validRecord])).ok).toBe(true);

      // Spot-check invalid values per field type.
      expect(validate({...validRecord, fBool: "true"})).toBe(false);
      expect(validate({...validRecord, fNumb: 0})).toBe(false);
      expect(validate({...validRecord, fInt32: 1.5})).toBe(false);
      expect(validate({...validRecord, fUint32: -1})).toBe(false);
      expect(validate({...validRecord, fSafeInt: 9007199254740992})).toBe(false);
      expect(validate({...validRecord, fEnumInt: 9})).toBe(false);
      expect(validate({...validRecord, fStr: "x"})).toBe(false);
      expect(validate({...validRecord, fDate: "0000-01-01"})).toBe(false);
      expect(validate({...validRecord, fHex: "abc"})).toBe(false);
      expect(validate({...validRecord, fB64: "AB"})).toBe(false); // trailing non-zero bits rejected
      expect(validate({...validRecord, fVec2: [1, 2, 3]})).toBe(false);
      expect(validate({...validRecord, fAryBool: [true, true]})).toBe(false);
      expect(validate({...validRecord, fAryStr: ["zz"]})).toBe(false);
      expect(validate({...validRecord, fObjStr: {toJSON: "ok"}})).toBe(false);
      expect(validate({...validRecord, fObjStr: {key_1: "bad"}})).toBe(false);
    });
  }
});

describe("2. soundness over maintained core examples and generated documents", () => {
  const exampleFiles = [
    "node_modules/runetree/examples/projectWorkspace.rtj",
    "node_modules/runetree/examples/indexedReadingQueue.rtj",
    "node_modules/runetree/examples/runeStructures.rtj"
  ];

  for (const file of exampleFiles) {
    it(`accepts maintained core example ${file} in both drafts`, () => {
      const doc = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      const loaded = tryCreatePortableRuneTree(doc);
      expect(loaded.ok).toBe(true);
      if (!loaded.ok) {
        return;
      }
      for (const draft of DRAFTS) {
        const exported = runeSetToJsonSchema(loaded.value.runeSet, {draft});
        const validate = compileValidator(exported.schema, draft);
        expect(validate(doc)).toBe(true);
        expect(validate(loaded.value.toRTJ())).toBe(true);
      }
    });
  }

  it("accepts placeholder-instantiated required-root documents in both drafts", () => {
    const rs = defineRuneSet("library_rs", [
      {library: {rule: "req_list", branches: ["book"]}},
      {book: {rule: "req", parents: ["library"], fields: {title: "string", eventId: "uuid-v7"}}}
    ]);
    const generated = placeHolderData(rs);
    const doc = makeDoc(rs.toRTJ(), generated.value, "en-US");
    expect(tryCreatePortableRuneTree(doc).ok).toBe(true);
    for (const draft of DRAFTS) {
      const exported = runeSetToJsonSchema(rs, {draft});
      const validate = compileValidator(exported.schema, draft);
      expect(validate(doc)).toBe(true);
    }
  });
});

describe("3. known losses: one fixture per loss code", () => {
  it("reports and demonstrates every documented loss code", () => {
    const rs = makeRuneSet(
      "loss_rs",
      [
        {id: 2, key: "when", type: "date", required: false},
        {id: 3, key: "note", type: "str", required: false}
      ],
      [
        {id: 1, name: "shelf", parentIds: [0], childIds: [2], childKeys: "indexed"},
        {id: 2, name: "item", parentIds: [0, 1], fields: [2, 3], minCount: 1, maxCount: 2}
      ]
    );

    const exp2020 = runeSetToJsonSchema(rs, {draft: "2020-12"});
    const exp07 = runeSetToJsonSchema(rs, {draft: "draft-07"});
    const val2020 = compileValidator(exp2020.schema, "2020-12");
    const val07 = compileValidator(exp07.schema, "draft-07");

    // 1. SIBLING_STAVE_UNIQUE: duplicate sibling staves accepted by schema, rejected by core.
    expect(exp2020.lossy.some((l) => l.code === "SIBLING_STAVE_UNIQUE")).toBe(true);
    const dupStaveDoc = makeDoc(rs, [{stave: "dup_1", rune: 2}, {stave: "dup_1", rune: 2}]);
    expect(tryCreatePortableRuneTree(dupStaveDoc).ok).toBe(false);
    expect(val2020(dupStaveDoc)).toBe(true);

    // 2. INDEXED_SEQUENCE: lexically valid but misordered/gapped indexed keys accepted by schema, rejected by core.
    expect(exp2020.lossy.some((l) => l.code === "INDEXED_SEQUENCE")).toBe(true);
    const gappedIndexedDoc = makeDoc(rs, [
      {stave: "item_1", rune: 2},
      {stave: "shelf_1", rune: 1, branches: [{stave: "rtIdx2", rune: 2}, {stave: "rtIdx0", rune: 2}]}
    ]);
    expect(tryCreatePortableRuneTree(gappedIndexedDoc).ok).toBe(false);
    expect(val2020(gappedIndexedDoc)).toBe(true);

    // 3. CHILD_COUNTS_DRAFT07: draft-07 accepts missing required child while 2020-12 & core reject it.
    expect(exp07.lossy.some((l) => l.code === "CHILD_COUNTS_DRAFT07")).toBe(true);
    expect(exp2020.lossy.some((l) => l.code === "CHILD_COUNTS_DRAFT07")).toBe(false);
    const missingReqRootDoc = makeDoc(rs, []);
    expect(tryCreatePortableRuneTree(missingReqRootDoc).ok).toBe(false);
    expect(val2020(missingReqRootDoc)).toBe(false);
    expect(val07(missingReqRootDoc)).toBe(true);

    // 4. DATE_CALENDAR: Feb 30 matches YYYY-MM-DD shape, rejected by core.
    expect(exp2020.lossy.some((l) => l.code === "DATE_CALENDAR")).toBe(true);
    const feb30Doc = makeDoc(rs, [{stave: "item_1", rune: 2, when: "2026-02-30"}]);
    expect(tryCreatePortableRuneTree(feb30Doc).ok).toBe(false);
    expect(val2020(feb30Doc)).toBe(true);

    // 5. WELL_FORMED_UNICODE: lone surrogate passes JS JSON Schema validator, rejected by core.
    expect(exp2020.lossy.some((l) => l.code === "WELL_FORMED_UNICODE")).toBe(true);
    const loneSurrogateDoc = makeDoc(rs, [{stave: "item_1", rune: 2, note: "bad\uD800"}]);
    expect(tryCreatePortableRuneTree(loneSurrogateDoc).ok).toBe(false);
    expect(val2020(loneSurrogateDoc)).toBe(true);

    // 6. PARSER_LIMITS: reported document-wide.
    expect(exp2020.lossy.some((l) => l.code === "PARSER_LIMITS")).toBe(true);

    // 7. RUNESET_IDENTITY: different embedded RuneSet accepted when bindRuneSet is false (and loss still reported when true).
    expect(exp2020.lossy.some((l) => l.code === "RUNESET_IDENTITY")).toBe(true);
    const otherRs = makeRuneSet("different_rs", [], [], 9);
    const wrongEmbeddedDoc = makeDoc(otherRs, [{stave: "item_1", rune: 2}]);
    expect(val2020(wrongEmbeddedDoc)).toBe(true);
    const bound = runeSetToJsonSchema(rs, {bindRuneSet: true});
    expect(bound.lossy.some((l) => l.code === "RUNESET_IDENTITY")).toBe(true);
  });
});

describe("4. rejections, indexed parent scoping, dataInfo regression, and bindRuneSet", () => {
  it("rejects structural, cardinality, stave, and field violations", () => {
    const rs = makeRuneSet(
      "strict_rs",
      [
        {id: 2, key: "title", type: "str", required: true},
        {id: 3, key: "meta", type: "obj-str", required: false}
      ],
      [
        {id: 1, name: "indexedBox", parentIds: [0], childIds: [3], childKeys: "indexed"},
        {id: 2, name: "namedBox", parentIds: [0], childIds: [3], dataInfo: true},
        {id: 3, name: "entry", parentIds: [1, 2], fields: [2, 3], minCount: 1, maxCount: 2}
      ]
    );
    const exported = runeSetToJsonSchema(rs, {draft: "2020-12"});
    const validate = compileValidator(exported.schema, "2020-12");

    // Valid: entry has named stave under namedBox and rtIdx0 under indexedBox (same rune definition!).
    const validDoc = makeDoc(rs, [
      {stave: "box_1", rune: 1, branches: [{stave: "rtIdx0", rune: 3, title: "ok"}]},
      {stave: "named_1", rune: 2, rtInfo: createInfoJD("named_1", true), branches: [{stave: "my_entry", rune: 3, title: "ok"}]}
    ]);
    expect(tryCreatePortableRuneTree(validDoc).ok).toBe(true);
    expect(validate(validDoc)).toBe(true);

    // Rejections:
    // Missing required field
    expect(validate(makeDoc(rs, [{stave: "named_1", rune: 2, rtInfo: createInfoJD("named_1", true), branches: [{stave: "my_entry", rune: 3}]}]))).toBe(false);
    // Unknown field
    expect(validate(makeDoc(rs, [{stave: "named_1", rune: 2, rtInfo: createInfoJD("named_1", true), branches: [{stave: "my_entry", rune: 3, title: "ok", extra: 1}]}]))).toBe(false);
    // Disallowed child rune (entry placed directly at root)
    expect(validate(makeDoc(rs, [{stave: "entry_1", rune: 3, title: "ok"}]))).toBe(false);
    // Count under (missing required child) & missing branches property
    expect(validate(makeDoc(rs, [{stave: "named_1", rune: 2, rtInfo: createInfoJD("named_1", true), branches: []}]))).toBe(false);
    expect(validate(makeDoc(rs, [{stave: "named_1", rune: 2, rtInfo: createInfoJD("named_1", true)}]))).toBe(false);
    // Count over (3 > maxCount 2)
    expect(validate(makeDoc(rs, [{
      stave: "named_1",
      rune: 2,
      rtInfo: createInfoJD("named_1", true),
      branches: [
        {stave: "e_1", rune: 3, title: "a"},
        {stave: "e_2", rune: 3, title: "b"},
        {stave: "e_3", rune: 3, title: "c"}
      ]
    }]))).toBe(false);
    // Bad named stave (prototype name, 1 char, trailing hyphen)
    expect(validate(makeDoc(rs, [{stave: "constructor", rune: 2, branches: [{stave: "e_1", rune: 3, title: "a"}]}]))).toBe(false);
    expect(validate(makeDoc(rs, [{stave: "a", rune: 2, branches: [{stave: "e_1", rune: 3, title: "a"}]}]))).toBe(false);
    expect(validate(makeDoc(rs, [{stave: "bad-", rune: 2, branches: [{stave: "e_1", rune: 3, title: "a"}]}]))).toBe(false);
    // Malformed indexed staves under indexed parent
    for (const badIndexed of ["named_entry", "rtIdx01", "rtIdxN", "rtIdx-1", "rtIdx0\n"]) {
      expect(validate(makeDoc(rs, [{stave: "box_1", rune: 1, branches: [{stave: badIndexed, rune: 3, title: "a"}]}]))).toBe(false);
    }
    // Reserved record key on obj-str
    expect(validate(makeDoc(rs, [{
      stave: "named_1",
      rune: 2,
      rtInfo: createInfoJD("named_1", true),
      branches: [{stave: "e_1", rune: 3, title: "a", meta: {toJSON: "nope"}}]
    }]))).toBe(false);
    // Tracked records require metadata; other records may omit it.
    const untracked = makeDoc(rs, [{stave: "named_1", rune: 2, branches: [{stave: "my_entry", rune: 3, title: "ok"}]}]);
    expect(validate(untracked)).toBe(false);
    expect(tryCreatePortableRuneTree(untracked).ok).toBe(false);
    expect(validate(makeDoc(rs, [{
      stave: "named_1",
      rune: 2,
      rtInfo: createInfoJD("named_1", true),
      branches: [{stave: "e_1", rune: 3, title: "a"}]
    }]))).toBe(true);
    // Valid optional metadata is accepted, then discarded by core on untracked records.
    const recordWithStrayRtInfo = makeDoc(rs, [{
      stave: "box_1",
      rune: 1,
      rtInfo: createInfoJD("box_1", true),
      branches: [{stave: "rtIdx0", rune: 3, title: "a"}]
    }]);
    expect(validate(recordWithStrayRtInfo)).toBe(true);
    expect(tryCreatePortableRuneTree(recordWithStrayRtInfo).ok).toBe(true);
  });

  for (const draft of DRAFTS) {
    for (const dataInfo of [false, true]) {
      it(`accepts metadata in document and records targets (${draft}, dataInfo=${dataInfo})`, () => {
        const rs = makeRuneSet("metadata_rs", [], [{id: 1, name: "entry", dataInfo}]);
        const record = {rune: 1, stave: "entry_1", rtInfo: createInfoJD("entry_1", true)};
        const document = makeDoc(rs, [record]);
        const loaded = tryCreatePortableRuneTree(document).unwrap();
        expect(loaded.toRTJ().data[0]?.rtInfo).toEqual(dataInfo ? record.rtInfo : undefined);
        for (const target of ["document", "records"] as const) {
          const exported = runeSetToJsonSchema(rs, {draft, target});
          const validate = compileValidator(exported.schema, draft);
          expect(validate(target === "document" ? document : record)).toBe(true);
          const absent = {rune: 1, stave: "entry_1"};
          expect(validate(target === "document" ? makeDoc(rs, [absent]) : absent)).toBe(!dataInfo);
          expect(validate(target === "document" ? makeDoc(rs, [{...record, rtInfo: {}}]) : {...record, rtInfo: {}}))
            .toBe(false);
          expect(exported.lossy.some((loss) => loss.code === "RECORD_METADATA")).toBe(true);
          // Cross-property equality is deliberately left to core and identified in the loss report.
          const mismatched = {...record, rtInfo: {...record.rtInfo, name: "other_entry"}};
          expect(validate(target === "document" ? makeDoc(rs, [mismatched]) : mismatched)).toBe(true);
          expect(tryCreatePortableRuneTree(makeDoc(rs, [mismatched])).ok).toBe(false);
        }
      });
    }
  }

  it("enforces bindRuneSet on document target and rejects bindRuneSet on records target", () => {
    const rs = makeRuneSet("bound_rs", [], [{id: 1, name: "item", parentIds: [0]}], 3);
    const bound = runeSetToJsonSchema(rs, {bindRuneSet: true});
    const validate = compileValidator(bound.schema, "2020-12");

    expect(validate(makeDoc(rs, [{stave: "item_1", rune: 1}]))).toBe(true);
    // Mismatched version rejected
    const wrongVer = {...rs, version: 4};
    expect(validate(makeDoc(wrongVer, [{stave: "item_1", rune: 1}]))).toBe(false);
    // Mismatched uniqId rejected
    const wrongId = {...rs, rtInfo: createInfoJD("bound_rs")};
    expect(validate(makeDoc(wrongId, [{stave: "item_1", rune: 1}]))).toBe(false);
    // Missing nested identity/version rejected
    const missingNested = makeDoc(rs, [{stave: "item_1", rune: 1}]);
    missingNested["runeSet"] = {};
    expect(validate(missingNested)).toBe(false);

    expectContractError(() => runeSetToJsonSchema(rs, {target: "records", bindRuneSet: true}), "INVALID_VALUE");
    expectContractError(() => runeSetToJsonSchema(rs, {target: "document", rootRune: "item"}), "INVALID_VALUE");
  });
});

describe("5 & 6. patterns, worst-case size, determinism, and $id generation", () => {
  it("emits only known linear RE2-safe patterns and stays fast on 100k adversarial strings", () => {
    const rs = makeRuneSet(
      "pattern_rs",
      [
        {id: 2, key: "fDate", type: "date"},
        {id: 3, key: "fUuid", type: "uuid"},
        {id: 4, key: "fUuidV7", type: "uuid-v7"},
        {id: 5, key: "fHex", type: "hex"},
        {id: 6, key: "fB64", type: "base64url"}
      ],
      [
        {id: 1, name: "box", parentIds: [0], childIds: [2], childKeys: "indexed"},
        {id: 2, name: "item", parentIds: [1], fields: [2, 3, 4, 5, 6]}
      ]
    );
    const known = new Set<string>(Object.values(EMITTED_PATTERNS));
    const patterns = collectPatterns(runeSetToJsonSchema(rs).schema);
    expect(patterns.length).toBeGreaterThan(0);
    for (const pat of patterns) {
      expect(known.has(pat)).toBe(true);
      expect(pat).not.toContain("(?");
      expect(pat).not.toMatch(/\\[1-9]/);
      const regex = new RegExp(pat);
      const start = performance.now();
      regex.test("a".repeat(100_000) + "!");
      regex.test("a-".repeat(50_000) + "!");
      regex.test("0".repeat(100_000) + "!");
      expect(performance.now() - start).toBeLessThan(200);
    }
  });

  it("produces deterministic output, matching rulesDigest, bounded max-size output, and valid $id rules", () => {
    const rs = defineRuneSet("det_rs", [{note: {fields: {title: "string"}}}]);
    const first = runeSetToJsonSchema(rs);
    const second = runeSetToJsonSchema(rs.toRTJ());
    expect(canonicalJson(first.schema)).toBe(canonicalJson(second.schema));
    expect(JSON.stringify(first.schema)).toBe(JSON.stringify(second.schema));
    expect(first.schema["x-runetree-rulesDigest"]).toBe(rulesDigest(rs.toRTJ()));
    expect(String(first.schema["$id"])).toMatch(/^urn:runetree:runeset:[A-Za-z0-9_-]+:v1$/);

    const noAnn = runeSetToJsonSchema(rs, {annotations: false, id: "https://example.com/schemas/det.json"});
    expect(noAnn.schema["$id"]).toBe("https://example.com/schemas/det.json");
    expect(noAnn.schema["x-runetree-rulesDigest"]).toBeUndefined();

    // Relative or malformed id rejected.
    expectContractError(() => runeSetToJsonSchema(rs, {id: "/relative/path.json"}), "INVALID_VALUE");
    expectContractError(() => runeSetToJsonSchema(rs, {id: "not a uri"}), "INVALID_VALUE");

    // Worst-case bounded RuneSet (63 runes, 126 fields, 64 enum values) stays bounded.
    const fields: RuneFieldJD[] = Array.from({length: 126}, (_, i) => ({
      id: i + 2,
      key: `field_${i + 2}`,
      type: "str",
      ...(i === 0 ? {constraint: {enum: Array.from({length: 64}, (__, j) => `choice_${j}`)}} : {})
    }));
    const runes: RuneJD[] = Array.from({length: 63}, (_, i) => ({
      id: i + 1,
      name: `rune_${i + 1}`,
      parentIds: [0],
      fields: [i + 2]
    }));
    const maxRs = makeRuneSet("max_bounded", fields, runes);
    const maxBytes = JSON.stringify(runeSetToJsonSchema(maxRs).schema).length;
    expect(maxBytes).toBeGreaterThan(1000);
    expect(maxBytes).toBeLessThan(200_000);
  });
});

describe("7. recursion and inheritance", () => {
  it("handles self-recursion, mutual recursion, depth-8 extendIds, and local childIds (not inherited)", () => {
    const fields: RuneFieldJD[] = Array.from({length: 9}, (_, i) => ({
      id: i + 2,
      key: `f_${i}`,
      type: "str",
      required: true
    }));
    const runes: RuneJD[] = [
      // Inheritance chain depth 8: r1 <- r2 <- ... <- r9, where r1 allows child r10 (task)
      {id: 1, name: "base0", parentIds: [0], fields: [2], childIds: [10]},
      ...Array.from({length: 8}, (_, i) => ({
        id: i + 2,
        name: `ext${i + 1}`,
        parentIds: [0],
        extendIds: [i + 1],
        fields: [i + 3]
      })),
      // Task only allowed inside base0, NOT inherited by ext8!
      {id: 10, name: "task", parentIds: [1]},
      // Self-recursive node + mutual recursion (alpha <-> beta)
      {id: 11, name: "treeNode", parentIds: [0, 11], childIds: [11]},
      {id: 12, name: "alpha", parentIds: [0, 13], childIds: [13]},
      {id: 13, name: "beta", parentIds: [12], childIds: [12]}
    ];
    const rs = makeRuneSet("rec_inh", fields, runes);

    for (const draft of DRAFTS) {
      const exported = runeSetToJsonSchema(rs, {draft});
      const validate = compileValidator(exported.schema, draft);

      // ext8 inherits all 9 fields f_0..f_8, and does NOT inherit base0's childIds ([10]).
      const ext8Valid: Record<string, unknown> = {stave: "leaf_1", rune: 9};
      for (let i = 0; i < 9; i += 1) {
        ext8Valid[`f_${i}`] = `val_${i}`;
      }
      expect(tryCreatePortableRuneTree(makeDoc(rs, [ext8Valid])).ok).toBe(true);
      expect(validate(makeDoc(rs, [ext8Valid]))).toBe(true);

      // Missing an inherited field fails.
      const missingInherited = {...ext8Valid};
      delete missingInherited["f_0"];
      expect(validate(makeDoc(rs, [missingInherited]))).toBe(false);

      // Putting task under ext8 fails (childIds are local, not inherited), while under base0 succeeds.
      expect(validate(makeDoc(rs, [{...ext8Valid, branches: [{stave: "t_1", rune: 10}]}]))).toBe(false);
      expect(validate(makeDoc(rs, [{stave: "b_1", rune: 1, f_0: "x", branches: [{stave: "t_1", rune: 10}]}]))).toBe(true);

      // Self-recursion and mutual recursion validate cleanly.
      const recursiveDoc = makeDoc(rs, [
        {stave: "n_1", rune: 11, branches: [{stave: "n_2", rune: 11, branches: [{stave: "n_3", rune: 11}]}]},
        {stave: "a_1", rune: 12, branches: [{stave: "b_1", rune: 13, branches: [{stave: "a_2", rune: 12}]}]}
      ]);
      expect(tryCreatePortableRuneTree(recursiveDoc).ok).toBe(true);
      expect(validate(recursiveDoc)).toBe(true);
    }
  });
});

describe("8. UUID v7 and existing UUID contract in both drafts (no format plugin)", () => {
  it("validates UUID v7 exact representation, constraints, case sensitivity, and keeps uuid separate", () => {
    const rs = makeRuneSet(
      "uuid_rs",
      [
        {id: 2, key: "v7Req", type: "uuid-v7", required: true, constraint: {minLength: 10, maxLength: 50}},
        {id: 3, key: "v7Opt", type: "uuid-v7", required: false},
        {id: 4, key: "v7Const", type: "uuid-v7", required: false, constraint: {const: RFC_V7_UPPER}},
        {id: 5, key: "v7Enum", type: "uuid-v7", required: false, constraint: {enum: [RFC_V7_MIXED]}},
        {id: 6, key: "legacy", type: "uuid", required: false}
      ],
      [{id: 1, name: "ev", parentIds: [0], fields: [2, 3, 4, 5, 6]}]
    );

    for (const draft of DRAFTS) {
      const exported = runeSetToJsonSchema(rs, {draft, target: "records", rootRune: "ev"});
      // No new loss code for uuid-v7; no format: "uuid" dependency.
      const defsKey = draft === "2020-12" ? "$defs" : "definitions";
      const evDef = (exported.schema[defsKey] as Record<string, Record<string, Record<string, Record<string, unknown>>>>)["r1_ev"]!;
      const v7ReqSchema = evDef["properties"]!["v7Req"]!;
      expect(v7ReqSchema["minLength"]).toBe(36);
      expect(v7ReqSchema["maxLength"]).toBe(36);
      expect(v7ReqSchema["format"]).toBeUndefined();

      const validate = compileValidator(exported.schema, draft);

      // Accepted v7 vectors: RFC A.6, upper/lower/mixed, all valid variants 8/9/a/b/A/B, timestamp extremes.
      for (const good of [
        RFC_V7_UPPER,
        RFC_V7_LOWER,
        RFC_V7_MIXED,
        "00000000-0000-7000-8000-000000000000",
        "ffffffff-ffff-7fff-9fff-ffffffffffff",
        "017f22e2-79b0-7cc3-a8c4-dc0c0c07398f",
        "017f22e2-79b0-7cc3-b8c4-dc0c0c07398f",
        "017f22e2-79b0-7cc3-A8c4-dc0c0c07398f",
        "017f22e2-79b0-7cc3-B8c4-dc0c0c07398f"
      ]) {
        expect(validate({rune: 1, stave: "e_1", v7Req: good})).toBe(true);
      }

      // Rejected v7 values: v4, nil, max, wrong version/variant, braces, URN, compact, non-ASCII, trailing newline/ws, non-string.
      for (const bad of [
        UUID_V4,
        UUID_NIL,
        UUID_MAX,
        "017f22e2-79b0-6cc3-98c4-dc0c0c07398f",
        "017f22e2-79b0-8cc3-98c4-dc0c0c07398f",
        "017f22e2-79b0-7cc3-08c4-dc0c0c07398f",
        "017f22e2-79b0-7cc3-78c4-dc0c0c07398f",
        "017f22e2-79b0-7cc3-c8c4-dc0c0c07398f",
        "017f22e2-79b0-7cc3-f8c4-dc0c0c07398f",
        `{${RFC_V7_LOWER}}`,
        `urn:uuid:${RFC_V7_LOWER}`,
        "AX8i4nmwfMOYxNwMDAd5jw",
        "017f22e2-79b0-7cc3-98c4-dc0c0c07398\uFF46",
        `${RFC_V7_LOWER}\n`,
        ` ${RFC_V7_LOWER}`,
        12345
      ]) {
        expect(validate({rune: 1, stave: "e_1", v7Req: bad})).toBe(false);
      }

      // Required vs optional & case-sensitive const/enum.
      expect(validate({rune: 1, stave: "e_1"})).toBe(false);
      expect(validate({rune: 1, stave: "e_1", v7Req: RFC_V7_LOWER, v7Const: RFC_V7_UPPER})).toBe(true);
      expect(validate({rune: 1, stave: "e_1", v7Req: RFC_V7_LOWER, v7Const: RFC_V7_LOWER})).toBe(false);
      expect(validate({rune: 1, stave: "e_1", v7Req: RFC_V7_LOWER, v7Enum: RFC_V7_MIXED})).toBe(true);
      expect(validate({rune: 1, stave: "e_1", v7Req: RFC_V7_LOWER, v7Enum: RFC_V7_LOWER})).toBe(false);

      // Existing uuid accepts v4 and nil, rejects v7.
      expect(validate({rune: 1, stave: "e_1", v7Req: RFC_V7_LOWER, legacy: UUID_V4})).toBe(true);
      expect(validate({rune: 1, stave: "e_1", v7Req: RFC_V7_LOWER, legacy: UUID_NIL})).toBe(true);
      expect(validate({rune: 1, stave: "e_1", v7Req: RFC_V7_LOWER, legacy: RFC_V7_LOWER})).toBe(false);
    }
  });
});

describe("9 & 10. tier 1 rejection vs tier 2 preservation", () => {
  it("rejects tier 1 contradictions across drafts, targets, RuneSetJD, and IRuneSet without mutating frozen inputs", () => {
    const tier1Fields: RuneFieldJD[] = [
      {id: 2, key: "badStr", type: "str", constraint: {minLength: 5, maxLength: 3}},
      {id: 2, key: "badNum", type: "numb", constraint: {exclusiveMinimum: 0, exclusiveMaximum: 0}},
      {id: 2, key: "badDate", type: "date", constraint: {minLength: 20}},
      {id: 2, key: "badUuid", type: "uuid", constraint: {maxLength: 10}},
      {id: 2, key: "badV7Len", type: "uuid-v7", constraint: {minLength: 40}},
      {id: 2, key: "badV7Enum", type: "uuid-v7", constraint: {enum: [UUID_NIL, UUID_V4]}},
      {id: 2, key: "badConst", type: "str", constraint: {const: "ab", minLength: 3}},
      {id: 2, key: "badColEnum", type: "ary-str", constraint: {enum: [123], minItems: 1}}
    ];

    for (const field of tier1Fields) {
      // Optional, unused field still rejects in all draft/target combinations.
      const rs = deepFreeze(makeRuneSet("tier1_rs", [{...field, required: false}], [{id: 1, name: "item", parentIds: [0]}]));
      const spoofed = {toRTJ: () => rs} as unknown as IRuneSet;
      for (const draft of DRAFTS) {
        for (const target of ["document", "records"] as const) {
          const opts: RuneSetJsonSchemaOptions = {draft, target};
          const errJd = expectContractError(() => runeSetToJsonSchema(rs, opts), "INVALID_VALUE");
          expect(errJd.message).toContain(field.key);
          expect(errJd.cause).toBeInstanceOf(Error);
          expectContractError(() => runeSetToJsonSchema(spoofed, opts), "INVALID_VALUE");
        }
      }
    }

    // Builder max: 0 rejects; explicit min: 0, max: 0 accepts empty string.
    expect(() => defineRuneSet("bad_empty", [{item: {fields: {empty: {type: "string", max: 0}}}}])).toThrow();
    const okEmpty = defineRuneSet("ok_empty", [{item: {fields: {empty: {type: "string", min: 0, max: 0}}}}]);
    const valEmpty = compileValidator(runeSetToJsonSchema(okEmpty, {target: "records", rootRune: "item"}).schema, "2020-12");
    expect(valEmpty({rune: 1, stave: "i_1", empty: ""})).toBe(true);
    expect(valEmpty({rune: 1, stave: "i_1", empty: "a"})).toBe(false);
  });

  it("preserves the remaining valid-but-unusable definitions and rejects former tier 2 ones before conversion", () => {
    // Since rtj-v1-2026-12-08 core rejects these at declaration, so the converter never sees them.
    const formerTier2: RuneFieldJD[] = [
      {id: 2, key: "emptyInt", type: "int32", required: false, constraint: {minimum: 0.2, maximum: 0.8}},
      {id: 2, key: "oddHex", type: "hex", required: false, constraint: {minLength: 3, maxLength: 3}},
      {id: 2, key: "oneB64", type: "base64url", required: false, constraint: {minLength: 1, maxLength: 1}},
      {id: 2, key: "threeBools", type: "ary-bool", required: false, constraint: {uniqueItems: true, minItems: 3}},
      {id: 2, key: "mixedEnum", type: "numb", required: false, constraint: {enum: [1, "1"]}},
      {id: 2, key: "zeroMinCol", type: "ary-str", required: false, constraint: {enum: [123], minItems: 0}}
    ];
    for (const field of formerTier2) {
      const former = makeRuneSet("former_tier2", [field], [{id: 1, name: "item", parentIds: [0], fields: [2]}]);
      expect(tryCreateRuneSet(former).ok, field.key).toBe(false);
      expect(() => runeSetToJsonSchema(former, {target: "records", rootRune: "item"}), field.key).toThrow();
    }

    const rs = deepFreeze(makeRuneSet(
      "tier2_rs",
      [
        {id: 2, key: "emptyMult", type: "numb", required: false, constraint: {minimum: 1, maximum: 4, multipleOf: 5}},
        {id: 3, key: "equalStr", type: "str", required: true, constraint: {minLength: 3, maxLength: 3}}
      ],
      [{id: 1, name: "item", parentIds: [0], fields: [2, 3]}]
    ));
    expect(tryCreateRuneSet(rs).ok).toBe(true);

    for (const draft of DRAFTS) {
      const exported = runeSetToJsonSchema(rs, {draft, target: "records", rootRune: "item"});
      const validate = compileValidator(exported.schema, draft);

      // Optional absence passes while required equalStr is enforced.
      expect(validate({rune: 1, stave: "i_1", equalStr: "abc"})).toBe(true);
      expect(validate({rune: 1, stave: "i_1"})).toBe(false);
      expect(validate({rune: 1, stave: "i_1", equalStr: "ab"})).toBe(false);

      // The empty multipleOf range rejects values without widening.
      expect(validate({rune: 1, stave: "i_1", equalStr: "abc", emptyMult: 5})).toBe(false);
      expect(validate({rune: 1, stave: "i_1", equalStr: "abc", emptyMult: 2})).toBe(false);
    }
  });
});
