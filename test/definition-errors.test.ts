// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from "vitest";
import {RUNE_SET_SCHEMA, RUNESET_LIMITS, makeIndexedStave, type Info, type RuneDataJD, type RuneSetJD} from "runetree";
import {canonicalJson} from "../src/runesets/canonical.js";
import {decodeRuneSet, encodeRuneSet} from "../src/runesets/definition-codec.js";
import {copyInfo, idList} from "../src/runesets/definition-values.js";
import {composeVocabulary, type DeclarationBlock} from "../src/runesets/vocabulary.js";
import {ContractError, readRecord} from "../src/shared/error.js";

const EPOCH = 1732147200000;

function info(name: string): Info {
  return {name, uniqId: "00000000-0000-4000-8000-000000000021", created: EPOCH, modified: EPOCH};
}

/** A small definition with a constrained field (stave field1) and a rune with properties (stave rune1). */
function sample(): RuneSetJD {
  return {
    $id: RUNE_SET_SCHEMA,
    rtInfo: info("CodecErrors"),
    fields: [
      {id: 2, key: "title", type: "str", required: true},
      {id: 3, key: "rank", type: "numb", constraint: {minimum: 0, maximum: 10}}
    ],
    runes: [
      {id: 1, name: "root", fields: [2], childIds: [2]},
      {id: 2, name: "item", parentIds: [1], fields: [3], props: {alpha: 1, beta: "two"}}
    ]
  };
}

type Mutable = Record<string, unknown> & {branches?: Mutable[]};

function encoded(definition: RuneSetJD = sample()): Mutable {
  return <Mutable>structuredClone(encodeRuneSet(definition));
}

function branch(record: Mutable, stave: string): Mutable {
  const found = record.branches?.find((entry) => entry["stave"] === stave);
  if (!found) {
    throw new Error(`No branch ${stave}`);
  }
  return found;
}

function child(record: Mutable, index: number): Mutable {
  const found = record.branches?.[index];
  if (!found) {
    throw new Error(`No child ${index}`);
  }
  return found;
}

function expectEncodeError(mutate: (definition: Record<string, any>) => void, code: ContractError["code"]): void {
  const definition = <Record<string, any>>sample();
  mutate(definition);
  let thrown: unknown;
  try {
    encodeRuneSet(<RuneSetJD>definition);
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(ContractError);
  expect((<ContractError>thrown).code).toBe(code);
}

function expectDecodeError(mutate: (record: Mutable) => void, code: ContractError["code"], message?: RegExp): void {
  const record = encoded();
  mutate(record);
  const decoded = decodeRuneSet(<RuneDataJD>record);
  expect(decoded.ok).toBe(false);
  if (!decoded.ok) {
    expect(decoded.error).toBeInstanceOf(ContractError);
    expect(decoded.error.code).toBe(code);
    if (message) {
      expect(decoded.error.message).toMatch(message);
    }
  }
}

describe("RuneSet definition encoding", () => {
  it("round-trips version, lang, and uniqueItems constraints", () => {
    const definition = sample();
    definition.version = 3;
    definition.lang = "en";
    definition.fields.push({id: 4, key: "tags", type: "ary-num", constraint: {minItems: 1, uniqueItems: true}});
    definition.runes[1]?.fields?.push(4);
    const record = encodeRuneSet(definition);
    expect(record["definitionVersion"]).toBe(3);
    expect(record["definitionLang"]).toBe("en");
    const decoded = decodeRuneSet(record);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(canonicalJson(decoded.value)).toBe(canonicalJson(definition));
    }
  });

  it.each<[string, (definition: Record<string, any>) => void, ContractError["code"]]>([
    ["unknown set member", (d) => { d["extra"] = 1; }, "UNKNOWN_MEMBER"],
    ["fields not an array", (d) => { d["fields"] = {}; }, "MALFORMED"],
    ["a hole in fields", (d) => { d["fields"] = [d["fields"][0], , d["fields"][1]]; }, "MALFORMED"],
    ["too many fields", (d) => { d["fields"] = Array.from({length: RUNESET_LIMITS.maxFields + 1}, () => d["fields"][0]); }, "LIMIT"],
    ["unknown field member", (d) => { d["fields"][0].extra = true; }, "UNKNOWN_MEMBER"],
    ["negative field id", (d) => { d["fields"][0].id = -1; }, "INVALID_VALUE"],
    ["numeric field key", (d) => { d["fields"][0].key = 5; }, "INVALID_VALUE"],
    ["non-boolean required", (d) => { d["fields"][0].required = "yes"; }, "INVALID_VALUE"],
    ["non-finite constraint", (d) => { d["fields"][1].constraint.minimum = Number.POSITIVE_INFINITY; }, "INVALID_VALUE"],
    ["too many constraint keywords", (d) => {
      d["fields"][1].constraint = Object.fromEntries(Array.from({length: 15}, (_, index) => [`k${index}`, 1]));
    }, "LIMIT"],
    ["empty enum", (d) => { d["fields"][1].constraint = {enum: []}; }, "LIMIT"],
    ["zero multipleOf", (d) => { d["fields"][1].constraint = {multipleOf: 0}; }, "INVALID_VALUE"],
    ["fractional minLength", (d) => { d["fields"][0].constraint = {minLength: 1.5}; }, "INVALID_VALUE"],
    ["negative maxItems", (d) => { d["fields"][0].constraint = {maxItems: -1}; }, "INVALID_VALUE"],
    ["unknown constraint keyword", (d) => { d["fields"][0].constraint = {pattern: "x"}; }, "UNKNOWN_MEMBER"],
    ["non-boolean uniqueItems", (d) => { d["fields"][0].constraint = {uniqueItems: 1}; }, "INVALID_VALUE"],
    ["too many props", (d) => {
      d["runes"][1].props = Object.fromEntries(Array.from({length: RUNESET_LIMITS.maxProps + 1}, (_, index) => [`p${index}`, index]));
    }, "LIMIT"],
    ["bad childKeys", (d) => { d["runes"][0].childKeys = "sorted"; }, "INVALID_VALUE"],
    ["field id below the field range", (d) => { d["runes"][0].fields = [1]; }, "INVALID_VALUE"],
    ["too many bases", (d) => { d["runes"][1].extendIds = Array.from({length: RUNESET_LIMITS.maxBases + 1}, () => 1); }, "LIMIT"],
    ["non-boolean dataInfo", (d) => { d["runes"][0].dataInfo = 1; }, "INVALID_VALUE"],
    ["missing rtInfo member", (d) => { delete d["rtInfo"].uniqId; }, "MALFORMED"],
    ["a definition core rejects", (d) => { d["runes"][0].fields = [9]; }, "INVALID_VALUE"]
  ])("rejects %s", (_name, mutate, code) => {
    expectEncodeError(mutate, code);
  });
});

describe("RuneSet definition decoding", () => {
  it.each<[string, (record: Mutable) => void, ContractError["code"]]>([
    ["a record of the wrong rune", (r) => { r["rune"] = 999; }, "MALFORMED"],
    ["a stave that is not a key", (r) => { r["stave"] = "bad stave"; }, "MALFORMED"],
    ["an unknown root member", (r) => { r["extra"] = 1; }, "UNKNOWN_MEMBER"],
    ["a repeated child stave", (r) => { branch(r, "rune1")["stave"] = "field0"; }, "MALFORMED"],
    ["a child of the wrong rune", (r) => { branch(r, "rune1")["rune"] = 999; }, "MALFORMED"],
    ["a non-uint32 version", (r) => { r["definitionVersion"] = -2; }, "INVALID_VALUE"],
    ["a non-string lang", (r) => { r["definitionLang"] = 7; }, "INVALID_VALUE"],
    ["constraints without constraintPresent", (r) => { delete branch(r, "field1")["constraintPresent"]; }, "INVALID_VALUE"],
    ["a false constraintPresent", (r) => { branch(r, "field1")["constraintPresent"] = false; }, "INVALID_VALUE"],
    ["a repeated constraint keyword", (r) => {
      const field = branch(r, "field1"), copy = structuredClone(child(field, 0));
      copy["stave"] = makeIndexedStave(2);
      field.branches?.push(copy);
    }, "DUPLICATE_ID"],
    ["a constraint stave out of order", (r) => { child(branch(r, "field1"), 0)["stave"] = "zz"; }, "MALFORMED"],
    ["a constraint of the wrong rune", (r) => { child(branch(r, "field1"), 0)["rune"] = 999; }, "MALFORMED"],
    ["an unknown constraint member", (r) => { child(branch(r, "field1"), 0)["extra"] = 1; }, "UNKNOWN_MEMBER"],
    ["an empty enum", (r) => {
      const constraint = child(branch(r, "field1"), 0);
      constraint["keyword"] = "enum";
      constraint.branches = [];
    }, "LIMIT"],
    ["a keyword with two values", (r) => {
      const constraint = child(branch(r, "field1"), 0), copy = structuredClone(child(constraint, 0));
      copy["stave"] = makeIndexedStave(1);
      constraint.branches?.push(copy);
    }, "INVALID_VALUE"],
    ["a value of the wrong rune", (r) => { child(child(branch(r, "field1"), 0), 0)["rune"] = 999; }, "MALFORMED"],
    ["a numeric uniqueItems", (r) => { child(branch(r, "field1"), 0)["keyword"] = "uniqueItems"; }, "INVALID_VALUE"],
    ["an unknown keyword", (r) => { child(branch(r, "field1"), 0)["keyword"] = "pattern"; }, "INVALID_VALUE"],
    ["a string minimum", (r) => {
      const value = child(child(branch(r, "field1"), 0), 0);
      delete value["numberValue"];
      value["valueKind"] = "string";
      value["stringValue"] = "zero";
    }, "INVALID_VALUE"],
    ["a zero multipleOf", (r) => { child(branch(r, "field1"), 0)["keyword"] = "multipleOf"; }, "INVALID_VALUE"],
    ["a fractional minLength", (r) => {
      const constraint = child(branch(r, "field1"), 0);
      constraint["keyword"] = "minLength";
      child(constraint, 0)["numberValue"] = 1.5;
    }, "INVALID_VALUE"],
    ["an unknown value kind", (r) => { child(child(branch(r, "field1"), 0), 0)["valueKind"] = "date"; }, "INVALID_VALUE"],
    ["two value slots", (r) => { child(child(branch(r, "field1"), 0), 0)["stringValue"] = "0"; }, "INVALID_VALUE"],
    ["props without propsPresent", (r) => { delete branch(r, "rune1")["propsPresent"]; }, "INVALID_VALUE"],
    ["a repeated property", (r) => { child(branch(r, "rune1"), 1)["propertyKey"] = "alpha"; }, "DUPLICATE_ID"],
    ["a property of the wrong rune", (r) => { child(branch(r, "rune1"), 0)["rune"] = 999; }, "MALFORMED"],
    ["bad childKeys", (r) => { branch(r, "rune0")["childKeys"] = "sorted"; }, "INVALID_VALUE"],
    ["too many child ids", (r) => {
      branch(r, "rune0")["childIds"] = Array.from({length: RUNESET_LIMITS.maxRunes + 1}, () => 2);
    }, "LIMIT"],
    ["a field id outside the range", (r) => { branch(r, "rune0")["fieldIds"] = [RUNESET_LIMITS.fieldIdSlots]; }, "INVALID_VALUE"],
    ["a record deeper than the wrapper", (r) => {
      const value = child(child(branch(r, "field1"), 0), 0);
      value.branches = [{stave: "deep", rune: 1}];
    }, "LIMIT"],
    ["a definition core rejects", (r) => { branch(r, "rune0")["fieldIds"] = [9]; }, "INVALID_VALUE"]
  ])("rejects %s", (_name, mutate, code) => {
    expectDecodeError(mutate, code);
  });

  it("decodes optional rune members and keeps unmarked props absent", () => {
    const definition = sample();
    definition.runes[0] = {...definition.runes[0]!, minCount: 0, maxCount: 4, childKeys: "indexed", dataInfo: true};
    delete definition.runes[1]?.props;
    const decoded = decodeRuneSet(encodeRuneSet(definition));
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.value.runes[0]).toMatchObject({minCount: 0, maxCount: 4, childKeys: "indexed", dataInfo: true});
      expect(Object.hasOwn(decoded.value.runes[1]!, "props")).toBe(false);
    }
  });

  it("wraps failures that are not contract errors", () => {
    const thrower = (reason: unknown) => <RuneDataJD><unknown>new Proxy({}, {getPrototypeOf: () => { throw reason; }});
    const fromError = decodeRuneSet(thrower(new Error("boom")));
    expect(fromError.ok).toBe(false);
    if (!fromError.ok) {
      expect(fromError.error).toMatchObject({code: "MALFORMED", message: "boom"});
    }
    const fromValue = decodeRuneSet(thrower("not an error"));
    expect(fromValue.ok).toBe(false);
    if (!fromValue.ok) {
      expect(fromValue.error).toMatchObject({code: "MALFORMED", message: "Cannot decode RuneSet definition."});
    }
  });
});

describe("definition value helpers", () => {
  it("rejects id lists that are too long or out of range and incomplete rtInfo", () => {
    expect(idList([2, 3], "ids", 2, 5, 2)).toEqual([2, 3]);
    expect(() => idList([2, 3, 4], "ids", 2, 5, 2)).toThrow(/exceeds 2 entries/);
    expect(() => idList([6], "ids", 2, 5, 2)).toThrow(/outside 2\.\.5/);
    expect(() => idList([2.5], "ids", 2, 5, 2)).toThrow(/uint32/);
    expect(() => copyInfo({name: "x", uniqId: "y", created: 1})).toThrow(/rtInfo\.modified is required/);
    expect(() => copyInfo({name: "x", uniqId: "y", created: 1, modified: 1, extra: 1})).toThrow(ContractError);
  });
});

describe("canonical JSON", () => {
  it("sorts keys and normalises negative zero", () => {
    expect(canonicalJson({b: [true, false, -0], a: "x"})).toBe('{"a":"x","b":[true,false,0]}');
  });

  it.each<[string, unknown, RegExp]>([
    ["null", {a: null}, /is null/],
    ["a non-finite number", [Number.NaN], /not a finite number/],
    ["an array hole", [1, , 2], /contains a hole/],
    ["an undefined member", {a: undefined}, /is undefined/],
    ["a function", {a: () => 1}, /is not JSON/],
    ["a bigint", 1n, /is not JSON/]
  ])("rejects %s", (_name, value, message) => {
    expect(() => canonicalJson(value)).toThrow(message);
  });
});

describe("plain record reading", () => {
  it.each<[string, unknown, ContractError["code"]]>([
    ["an array", [], "MALFORMED"],
    ["null", null, "MALFORMED"],
    ["a class instance", new Date(0), "MALFORMED"],
    ["a reserved member name", JSON.parse('{"__proto__": 1}'), "UNKNOWN_MEMBER"],
    ["a symbol member", {[Symbol("s")]: 1}, "UNKNOWN_MEMBER"],
    ["an accessor", Object.defineProperty({}, "a", {get: () => 1, enumerable: true}), "MALFORMED"],
    ["a non-enumerable member", Object.defineProperty({}, "a", {value: 1, enumerable: false}), "MALFORMED"]
  ])("rejects %s", (_name, value, code) => {
    expect(() => readRecord(value, "value")).toThrow(expect.objectContaining({code}));
  });

  it("accepts null-prototype objects", () => {
    const value = Object.assign(Object.create(null), {a: 1});
    expect(readRecord(value, "value")).toEqual({a: 1});
  });
});

describe("vocabulary composition", () => {
  const base = (): DeclarationBlock => ({
    fields: [{id: 50, key: "sampleLabel", type: "str"}],
    runes: [{id: 17, name: "SampleRecord", fields: [50]}]
  });

  it("links declared children to their parents", () => {
    const runeSet = composeVocabulary({
      fields: base().fields,
      runes: [{id: 17, name: "SampleRecord", fields: [50], childIds: [18]}, {id: 18, name: "SampleChild", parentIds: [0]}]
    });
    expect(runeSet.runes.find((rune) => rune.id === 18)?.parentIds).toEqual([17]);
  });

  it.each<[string, (family: {fields: any[]; runes: any[]}) => void, ContractError["code"]]>([
    ["a rune id gap", (f) => { f.runes[0].id = 18; }, "INVALID_VALUE"],
    ["a field id below the family range", (f) => { f.fields[0].id = 49; }, "INVALID_VALUE"],
    ["a repeated field key", (f) => { f.fields[0].key = "fieldKey"; }, "DUPLICATE_ID"],
    ["a repeated rune name", (f) => { f.runes[0].name = "RuneDefinition"; }, "DUPLICATE_ID"],
    ["a missing child", (f) => { f.runes[0].childIds = [40]; }, "INVALID_VALUE"],
    ["a declaration core rejects", (f) => { f.runes[0].fields = [51]; }, "INVALID_VALUE"]
  ])("rejects %s", (_name, mutate, code) => {
    const family = <{fields: any[]; runes: any[]}>structuredClone(base());
    mutate(family);
    expect(() => composeVocabulary(family)).toThrow(expect.objectContaining({code}));
  });
});
