// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";
import ts from "typescript";
import {RUNESET_LIMITS, tryCreateRuneSet, type IRuneSet, type RuneFieldJD, type RuneJD, type RuneSetJD} from "runetree";
import {createRuneSetJD} from "../src/authoring/index.js";
import {ContractError, runeSetTypeScript} from "../src/codegen/index.js";
import {idRegistry} from "../src/runesets/contract.generated.js";

function buildRuneSet(fields: RuneFieldJD[], runes: RuneJD[], name = "generated_schema"): IRuneSet {
  const definition = createRuneSetJD(name);
  definition.fields = fields;
  definition.runes = runes;
  const built = tryCreateRuneSet(definition);
  if (!built.ok) {
    throw built.error;
  }
  return built.value;
}

function compileTypeScript(source: string, options: {withRunetreeTypes?: boolean} = {}): string[] {
  const virtualFile = join(process.cwd(), "__virtual_codegen_test__.ts"),
    compilerOptions: ts.CompilerOptions = {
      noEmit: true,
      strict: true,
      exactOptionalPropertyTypes: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      ...(options.withRunetreeTypes ? {} : {types: []})
    },
    host = ts.createCompilerHost(compilerOptions),
    origGetSourceFile = host.getSourceFile.bind(host),
    origFileExists = host.fileExists.bind(host),
    origReadFile = host.readFile.bind(host),
    matchesVirtual = (fileName: string): boolean => fileName.replace(/\\/g, "/") === virtualFile.replace(/\\/g, "/");
  host.fileExists = (fileName) => matchesVirtual(fileName) || origFileExists(fileName);
  host.readFile = (fileName) => (matchesVirtual(fileName) ? source : origReadFile(fileName));
  host.getSourceFile = (fileName, languageVersion) => (
    matchesVirtual(fileName)
      ? ts.createSourceFile(fileName, source, languageVersion)
      : origGetSourceFile(fileName, languageVersion)
  );
  const program = ts.createProgram([virtualFile], compilerOptions, host);
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => (
    `TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`
  ));
}

function expectContractError(fn: () => unknown, code: ContractError["code"]): ContractError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ContractError);
    const contractError = error as ContractError;
    expect(contractError.code).toBe(code);
    return contractError;
  }
  throw new Error(`Expected ContractError(${code}).`);
}

it("keeps the definition registry within the installed core capacities", () => {
  const corePin = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")).devDependencies.runetree;
  expect(idRegistry.coreLimits.version).toBe(corePin);
  expect(idRegistry.coreLimits.maxUserRunes).toBeLessThanOrEqual(RUNESET_LIMITS.maxRunes);
  expect(idRegistry.coreLimits.maxUserFields).toBeLessThanOrEqual(RUNESET_LIMITS.maxFields);
});

describe("runeSetTypeScript", () => {
  it("compiles module keywords, helper type names, hyphenated names, and colliding escaped names", () => {
    const runeSet = buildRuneSet(
      [
        {id: 2, key: "mapping", type: "obj-str"},
        {id: 3, key: "my-field", type: "str", required: true},
        {id: 4, key: "class", type: "bool"},
        {id: 5, key: "default", type: "numb"}
      ],
      [
        "await", "yield", "Record", "_Record", "class", "_class", "package",
        "arguments", "eval", "debugger", "undefined", "my-rune", "my_rune"
      ].map((name, index) => ({id: index + 1, name, fields: [2, 3, 4, 5]}))
    );
    const source = runeSetTypeScript(runeSet);
    expect(source).toContain("export interface _Record");
    expect(source).toContain("export interface _Record_2");
    expect(source).toContain("export interface my_rune");
    expect(source).toContain("export interface my_rune_2");
    expect(source).toContain("\"my-field\": string;");
    expect(source).toContain("class?: boolean;");
    expect(source).toContain("default?: number;");
    expect(compileTypeScript(source)).toEqual([]);
  });

  it("supports self-recursive runes (full set and single-rune export)", () => {
    const runeSet = buildRuneSet(
      [
        {id: 2, key: "title", type: "str", required: true},
        {id: 3, key: "count", type: "numb"}
      ],
      [{id: 1, name: "entry", parentIds: [0, 1], childIds: [1], fields: [2, 3], dataInfo: true}]
    );
    const full = runeSetTypeScript(runeSet),
      single = runeSetTypeScript(runeSet, 1);
    expect(full).toBe(single);
    expect(full).toContain("export interface entry");
    expect(full).toContain("branches?: entry[];");
    const sample = `${full}
const nested: entry = {
  rune: 1,
  stave: "root",
  title: "top",
  branches: [{rune: 1, stave: "child", title: "nested", count: 2, branches: []}]
};
void nested;`;
    expect(compileTypeScript(sample)).toEqual([]);
  });

  it("supports mutually recursive runes and scopes single-rune export to reachable types", () => {
    const runeSet = buildRuneSet(
      [{id: 2, key: "label", type: "str", required: true}],
      [
        {id: 1, name: "folder", parentIds: [0, 3], childIds: [2], fields: [2]},
        {id: 2, name: "section", parentIds: [1], childIds: [3, 4], fields: [2]},
        {id: 3, name: "group", parentIds: [2], childIds: [1], fields: [2]},
        {id: 4, name: "leaf", parentIds: [2], fields: [2]},
        {id: 5, name: "unrelated", parentIds: [0], fields: [2]}
      ]
    );
    const full = runeSetTypeScript(runeSet);
    expect(full).toContain("export interface folder");
    expect(full).toContain("export interface section");
    expect(full).toContain("export interface group");
    expect(full).toContain("export interface leaf");
    expect(full).toContain("export interface unrelated");
    expect(full).toContain("branches?: (group | leaf)[];");
    expect(compileTypeScript(`${full}
const doc: folder = {
  rune: 1,
  stave: "f1",
  label: "Folder",
  branches: [{
    rune: 2,
    stave: "s1",
    label: "Section",
    branches: [
      {rune: 4, stave: "l1", label: "Leaf"},
      {rune: 3, stave: "g1", label: "Group", branches: [{rune: 1, stave: "f2", label: "Nested"}]}
    ]
  }]
};
void doc;`)).toEqual([]);

    const scoped = runeSetTypeScript(runeSet, 2);
    expect(scoped).toContain("export interface section");
    expect(scoped).toContain("export interface group");
    expect(scoped).toContain("export interface folder");
    expect(scoped).toContain("export interface leaf");
    expect(scoped).not.toContain("export interface unrelated");
    expect(compileTypeScript(scoped)).toEqual([]);
  });

  it("emits diamond child DAGs once in leaf-first order", () => {
    const runeSet = buildRuneSet(
      [{id: 2, key: "name", type: "str"}],
      [
        {id: 1, name: "top", parentIds: [0], childIds: [2, 3], fields: [2]},
        {id: 2, name: "left", parentIds: [1], childIds: [4], fields: [2]},
        {id: 3, name: "right", parentIds: [1], childIds: [4], fields: [2]},
        {id: 4, name: "shared", parentIds: [2, 3], fields: [2]}
      ]
    );
    const source = runeSetTypeScript(runeSet);
    expect(source.match(/export interface shared/g)).toHaveLength(1);
    expect(source.indexOf("interface shared")).toBeLessThan(source.indexOf("interface left"));
    expect(source.indexOf("interface shared")).toBeLessThan(source.indexOf("interface right"));
    expect(source.indexOf("interface left")).toBeLessThan(source.indexOf("interface top"));
    expect(source.indexOf("interface right")).toBeLessThan(source.indexOf("interface top"));
    expect(compileTypeScript(source)).toEqual([]);
  });

  it("filters unidirectional childIds that lack a reciprocal parentId", () => {
    const runeSet = buildRuneSet(
      [{id: 2, key: "title", type: "str"}],
      [
        {id: 1, name: "parent", parentIds: [0], childIds: [2, 3], fields: [2]},
        {id: 2, name: "allowedChild", parentIds: [1], fields: [2]},
        {id: 3, name: "rootOnly", parentIds: [0], fields: [2]}
      ]
    );
    const full = runeSetTypeScript(runeSet);
    expect(full).toContain("branches?: allowedChild[];");
    expect(full).not.toContain("allowedChild | rootOnly");
    const scoped = runeSetTypeScript(runeSet, 1);
    expect(scoped).toContain("export interface parent");
    expect(scoped).toContain("export interface allowedChild");
    expect(scoped).not.toContain("export interface rootOnly");
    expect(compileTypeScript(full)).toEqual([]);
  });

  it("emits rtInfo compatible with runetree Info and rejects extra properties", () => {
    const runeSet = buildRuneSet(
      [{id: 2, key: "title", type: "str", required: true}],
      [{id: 1, name: "item", fields: [2], dataInfo: true}]
    );
    const source = runeSetTypeScript(runeSet);
    expect(source).toContain("rtInfo?: { name: string; uniqId: string; created: number; modified: number };");
    expect(compileTypeScript(`
import type {Info} from "runetree";
${source}
declare const info: Info;
const ok: item = {rune: 1, stave: "one", title: "hi", rtInfo: info};
void ok;`, {withRunetreeTypes: true})).toEqual([]);

    const extraKeyDiagnostics = compileTypeScript(`${source}
const bad: item = {
  rune: 1,
  stave: "one",
  title: "hi",
  rtInfo: {name: "one", uniqId: "abc", created: 1, modified: 2, extra: true}
};
void bad;`);
    expect(extraKeyDiagnostics.some((message) => message.includes("TS2353"))).toBe(true);
  });

  it("maps all 24 user field types and compiles sample records under strict mode", () => {
    const runeSet = buildRuneSet(
      [
        {id: 2, key: "fStr", type: "str", required: true},
        {id: 3, key: "fNumb", type: "numb", required: true},
        {id: 4, key: "fBool", type: "bool", required: true},
        {id: 5, key: "fDate", type: "date", required: true},
        {id: 6, key: "fUuid", type: "uuid", required: true},
        {id: 7, key: "fUuidV7", type: "uuid-v7", required: true},
        {id: 8, key: "fHex", type: "hex", required: true},
        {id: 9, key: "fB64", type: "base64url", required: true},
        {id: 10, key: "fTs", type: "timestamp-ms", required: true},
        {id: 11, key: "fInt32", type: "int32", required: true},
        {id: 12, key: "fUint32", type: "uint32", required: true},
        {id: 13, key: "fSafeInt", type: "safe-int", required: true},
        {id: 14, key: "fEnumInt", type: "enum-int", required: true, constraint: {enum: [1, 2, 3]}},
        {id: 15, key: "fVec2", type: "vec2", required: true},
        {id: 16, key: "fVec3", type: "vec3", required: true},
        {id: 17, key: "fVec4", type: "vec4", required: true},
        {id: 18, key: "fAryStr", type: "ary-str", required: true},
        {id: 19, key: "fAryNum", type: "ary-num", required: true},
        {id: 20, key: "fAryBool", type: "ary-bool", required: true},
        {id: 21, key: "fArySafe", type: "ary-safe-int", required: true},
        {id: 22, key: "fObjStr", type: "obj-str", required: true},
        {id: 23, key: "fObjNum", type: "obj-num", required: true},
        {id: 24, key: "fObjBool", type: "obj-bool", required: true},
        {id: 25, key: "fObjSafe", type: "obj-safe-int", required: true}
      ],
      [{id: 1, name: "allTypes", fields: Array.from({length: 24}, (_, index) => index + 2)}]
    );
    const source = runeSetTypeScript(runeSet);
    expect(source).toContain("fVec2: [number, number];");
    expect(source).toContain("fVec3: [number, number, number];");
    expect(source).toContain("fVec4: [number, number, number, number];");
    expect(source).toContain("fEnumInt: 1 | 2 | 3;");
    expect(source).toContain("fAryBool: boolean[];");
    expect(source).toContain("fObjBool: Record<string, boolean>;");
    expect(compileTypeScript(`${source}
const sample: allTypes = {
  rune: 1, stave: "full",
  fStr: "a", fNumb: 1.5, fBool: true,
  fDate: "2024-02-29", fUuid: "550e8400-e29b-41d4-a716-446655440000",
  fUuidV7: "017f22e2-79b0-7cc3-98c4-dc0c0c07398f", fHex: "deadbeef", fB64: "SGVsbG8",
  fTs: 1700000000000, fInt32: -5, fUint32: 5, fSafeInt: 42, fEnumInt: 2,
  fVec2: [1, 2], fVec3: [1, 2, 3], fVec4: [1, 2, 3, 4],
  fAryStr: ["x"], fAryNum: [1.5], fAryBool: [false], fArySafe: [1],
  fObjStr: {a: "x"}, fObjNum: {a: 1.5}, fObjBool: {a: true}, fObjSafe: {a: 1}
};
void sample;`)).toEqual([]);
  });

  it("narrows scalar const/enum and collection enum consistently with core and deduplicates literals", () => {
    const runeSet = buildRuneSet(
      [
        {id: 2, key: "count", type: "numb", constraint: {enum: [1]}},
        {id: 3, key: "status", type: "str", constraint: {enum: ["open", "open", "closed"]}},
        {id: 4, key: "fixedDate", type: "date", constraint: {const: "2024-02-29"}},
        {id: 5, key: "fixedHex", type: "hex", constraint: {enum: ["aa", "bb", "aa"]}},
        {id: 6, key: "fixedBool", type: "bool", constraint: {const: true}},
        {id: 7, key: "onlyFalse", type: "bool", constraint: {enum: [false, false]}},
        {id: 8, key: "fixedTs", type: "timestamp-ms", constraint: {const: 1700000000000}},
        {id: 9, key: "uintChoice", type: "uint32", constraint: {enum: [5, 10, 5]}},
        {id: 10, key: "constAndEnum", type: "str", constraint: {const: "alpha", enum: ["alpha"]}},
        {id: 11, key: "tags", type: "ary-str", constraint: {enum: ["red", "blue", "red"]}},
        {id: 12, key: "singleTag", type: "ary-str", constraint: {enum: ["only"]}},
        {id: 13, key: "safeList", type: "ary-safe-int", constraint: {enum: [1, 3, 1]}},
        // RTJ v1 requires every enum choice to match its field type, so no definition can leave a collection enum empty.
        {id: 14, key: "scores", type: "obj-num", constraint: {enum: [0, 0.5, 1]}}
      ],
      [{id: 1, name: "class", fields: Array.from({length: 13}, (_, index) => index + 2)}]
    );
    const source = runeSetTypeScript(runeSet);
    expect(source).toContain("export interface _class");
    expect(source).toContain("count?: 1;");
    expect(source).not.toContain("\"one\"");
    expect(source).toContain("status?: \"open\" | \"closed\";");
    expect(source).toContain("fixedDate?: \"2024-02-29\";");
    expect(source).toContain("fixedHex?: \"aa\" | \"bb\";");
    expect(source).toContain("fixedBool?: true;");
    expect(source).toContain("onlyFalse?: false;");
    expect(source).toContain("fixedTs?: 1700000000000;");
    expect(source).toContain("uintChoice?: 5 | 10;");
    expect(source).toContain("constAndEnum?: \"alpha\";");
    expect(source).toContain("tags?: (\"red\" | \"blue\")[];");
    expect(source).toContain("singleTag?: \"only\"[];");
    expect(source).toContain("safeList?: (1 | 3)[];");
    expect(source).toContain("scores?: Record<string, 0 | 0.5 | 1>;");
    expect(compileTypeScript(`${source}
const ok: _class = {
  rune: 1, stave: "ok",
  count: 1, status: "open", fixedDate: "2024-02-29", fixedHex: "aa",
  fixedBool: true, onlyFalse: false, fixedTs: 1700000000000, uintChoice: 5,
  constAndEnum: "alpha", tags: ["red", "blue"], singleTag: ["only"],
  safeList: [1, 3], scores: {a: 0.5}
};
void ok;`)).toEqual([]);
  });

  it("includes inherited fields across multi-level extendIds", () => {
    const runeSet = buildRuneSet(
      [
        {id: 2, key: "id", type: "uuid", required: true},
        {id: 3, key: "title", type: "str", required: true},
        {id: 4, key: "body", type: "str"}
      ],
      [
        {id: 1, name: "base", fields: [2]},
        {id: 2, name: "titled", extendIds: [1], fields: [3]},
        {id: 3, name: "article", extendIds: [2], fields: [4]}
      ]
    );
    const source = runeSetTypeScript(runeSet, 3);
    expect(source).toContain("export interface article");
    expect(source).not.toContain("export interface base");
    expect(source).toContain("id: string;");
    expect(source).toContain("title: string;");
    expect(source).toContain("body?: string;");
    expect(compileTypeScript(source)).toEqual([]);
  });

  it("handles empty RuneSets and throws ContractError for invalid inputs and rune IDs", () => {
    const empty = buildRuneSet([], []);
    expect(runeSetTypeScript(empty)).toBe("");

    const single = buildRuneSet([{id: 2, key: "title", type: "str"}], [{id: 1, name: "note", fields: [2]}]);
    expectContractError(() => runeSetTypeScript(single, 0), "INVALID_VALUE");
    expectContractError(() => runeSetTypeScript(single, -1), "INVALID_VALUE");
    expectContractError(() => runeSetTypeScript(single, 99), "INVALID_VALUE");
    expectContractError(() => runeSetTypeScript(single, Number.NaN), "INVALID_VALUE");
    expectContractError(() => runeSetTypeScript(single, 1.5), "INVALID_VALUE");
    expectContractError(() => runeSetTypeScript(single, "note" as unknown as number), "INVALID_VALUE");

    const rawSnapshot: RuneSetJD = single.toRTJ();
    expectContractError(() => runeSetTypeScript(rawSnapshot as unknown as IRuneSet), "MALFORMED");
    expectContractError(() => runeSetTypeScript(null as unknown as IRuneSet), "MALFORMED");
    expectContractError(() => runeSetTypeScript(undefined as unknown as IRuneSet), "MALFORMED");
    expectContractError(() => runeSetTypeScript("bad" as unknown as IRuneSet), "MALFORMED");
  });

  it("compiles all maintained core example RuneSets and accepts their sample data", () => {
    for (const example of ["indexedReadingQueue.rtj", "projectWorkspace.rtj", "runeStructures.rtj"]) {
      const document = JSON.parse(readFileSync(join(process.cwd(), "node_modules/runetree/examples", example), "utf8")),
        built = tryCreateRuneSet(document.runeSet);
      if (!built.ok) {
        throw built.error;
      }
      const source = runeSetTypeScript(built.value),
        rootNames = built.value.runes
          .filter((rune) => rune.id !== 0 && rune.parentIds.includes(0))
          .map((rune) => rune.name),
        union = rootNames.join(" | "),
        checkSource = `${source}\nconst sampleData: (${union})[] = ${JSON.stringify(document.data)};\nvoid sampleData;`;
      expect(compileTypeScript(checkSource), example).toEqual([]);
    }
  });
});

describe("runeSetTypeScript named and indexed keys", () => {
  const runeSet = (): IRuneSet => buildRuneSet(
    [{id: 2, key: "title", type: "str"}],
    [
      {id: 1, name: "folder", parentIds: [0, 1], childIds: [1, 2, 3], fields: [2]},
      {id: 2, name: "queue", parentIds: [0, 1], childIds: [3, 4], childKeys: "indexed", fields: [2]},
      {id: 3, name: "item", parentIds: [1, 2], fields: [2]},
      {id: 4, name: "task", parentIds: [2], fields: [2]}
    ]
  );
  const block = (source: string, name: string): string =>
    source.slice(source.indexOf(`export interface ${name} {`)).split("\n}")[0] ?? "";

  it("documents rune and stave with JSDoc chosen by the parents a rune may sit under", () => {
    const source = runeSetTypeScript(runeSet());
    expect(source).not.toContain("//");
    expect(block(source, "folder")).toContain("  /** Fixed system value, must match the rune id. */\n  rune: number;");
    expect(block(source, "folder")).toContain("  /** Named Rune: fixed stave name must be unique among siblings. */\n  stave: string;");
    expect(block(source, "queue")).toContain("  /** Named Rune: fixed stave name must be unique among siblings. */\n  stave: string;");
    expect(block(source, "task")).toContain(
      "  /** Indexed Rune: Auto assigned index name (\"rtIdx0\", \"rtIdx1\", etc). Append with \"rtIdxN\". */\n  stave: `rtIdx${number}`;");
    expect(block(source, "item")).toContain("  /** Named or Indexed Rune: depends on the parent");
    expect(block(source, "item")).toContain("  stave: string;");
    expect(compileTypeScript(source)).toEqual([]);
  });

  it("documents branches by the rune's own childKeys", () => {
    const source = runeSetTypeScript(runeSet());
    expect(block(source, "folder")).toContain("  /** Named Rune: children have fixed staves that must be unique among siblings. */\n  branches?: (folder | queue | item)[];");
    expect(block(source, "queue")).toContain("  /** Indexed Rune: children get auto-assigned staves");
    expect(block(source, "queue")).toContain("  branches?: (item | task)[];");
    expect(block(source, "item")).not.toContain("branches");
  });

  it("types indexed-only staves as rtIdx position keys", () => {
    const source = runeSetTypeScript(runeSet());
    expect(compileTypeScript(`${source}
const ok: queue = {rune: 2, stave: "inbox", branches: [
  {rune: 4, stave: "rtIdx0"}, {rune: 3, stave: "rtIdx1"}]};
const anyName: item = {rune: 3, stave: "loose"};
void ok; void anyName;`)).toEqual([]);
    const diagnostics = compileTypeScript(`${source}
const bad: task = {rune: 4, stave: "weekend"};
void bad;`);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toContain("TS2322");
    expect(diagnostics[0]).toContain("rtIdx${number}");
  });
});
