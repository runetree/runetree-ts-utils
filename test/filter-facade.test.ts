// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from "vitest";
import {
  RUNETREE_SCHEMA,
  RUNE_SET_SCHEMA,
  RuneTree,
  RuneTreeError,
  RuneTreeErrorCode,
  createInfoJD,
  resultError,
  resultOk,
  type RuneSetJD
} from "runetree";
import {defineRuneSet} from "../src/builder/index.js";
import {
  DIAGNOSTIC_LIMITS,
  FilterFacadeError,
  createFilterFacade,
  defineFilter,
  type AnyFilterOptions,
  type FilterContext,
  type FilteredNode
} from "../src/filter-facade/index.js";
import {createEmailFilterFacade, emailFieldFilter} from "../examples/filter-facade-email.mjs";

const DECIMAL_INT_RE = /^-?\d+$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function makeBigIntFilter(pattern = /^counter$/, rune?: number | string) {
  return defineFilter({
    id: "bigint-decimal",
    type: "str",
    pattern,
    ...(rune !== undefined ? {rune} : {}),
    input: (value: bigint) => {
      if (typeof value !== "bigint") {
        return resultError(new FilterFacadeError("VALIDATION", "Expected a bigint."));
      }
      return resultOk(value.toString(10));
    },
    output: (value) => {
      if (!DECIMAL_INT_RE.test(value)) {
        return resultError(new FilterFacadeError("VALIDATION", "Stored string is not decimal integer text."));
      }
      return resultOk(BigInt(value));
    }
  });
}

function makeSlugFilter(pattern = /^slug$/) {
  return defineFilter({
    id: "slug-validator",
    type: "str",
    pattern,
    input: (value: string) => {
      if (typeof value !== "string" || !SLUG_RE.test(value)) {
        return resultError(new FilterFacadeError("VALIDATION", "Invalid slug."));
      }
      return resultOk(value);
    },
    output: (value) => {
      if (!SLUG_RE.test(value)) {
        return resultError(new FilterFacadeError("VALIDATION", "Stored slug is invalid."));
      }
      return resultOk(value);
    }
  });
}

function makeSampleTree() {
  const rs: RuneSetJD = {
    $id: RUNE_SET_SCHEMA,
    rtInfo: createInfoJD("ledger_schema"),
    fields: [
      {id: 2, key: "counter", type: "str", required: true, constraint: {minLength: 1, maxLength: 32}},
      {id: 3, key: "slug", type: "str", required: false, constraint: {minLength: 1, maxLength: 32}},
      {id: 4, key: "title", type: "str", required: true},
      {id: 5, key: "tags", type: "ary-str", required: false},
      {id: 6, key: "optionalNote", type: "str", required: false}
    ],
    runes: [
      {id: 1, name: "baseItem", parentIds: [0], fields: [2]},
      {id: 2, name: "account", parentIds: [0], extendIds: [1], childIds: [3], fields: [3, 4, 5, 6]},
      {id: 3, name: "entry", parentIds: [2], fields: [2, 3]}
    ]
  };
  return new RuneTree({
    $id: RUNETREE_SCHEMA,
    rtInfo: createInfoJD("ledger.rtj"),
    runeSet: rs,
    data: [
      {
        stave: "acct_1",
        rune: 2,
        counter: "9007199254740993123456",
        slug: "primary-acct",
        title: "Main Account",
        tags: ["alpha", "beta"],
        branches: [
          {stave: "entry_1", rune: 3, counter: "-42", slug: "first-entry"},
          {stave: "entry_2", rune: 3, counter: "0"}
        ]
      }
    ]
  });
}

describe("filter-facade vertical slice and codecs", () => {
  it("converts exact integer text <-> bigint, validates slugs, preserves unmatched fields, and keeps RTJ JSON-only", async () => {
    const tree = makeSampleTree();
    const contexts: FilterContext[] = [];
    const bigintFilter = defineFilter({
      id: "bigint-str",
      type: "str",
      pattern: /^counter$/,
      input: (value: bigint, ctx) => {
        contexts.push(ctx);
        if (typeof value !== "bigint") {
          return resultError(new FilterFacadeError("VALIDATION", "not bigint"));
        }
        return resultOk(value.toString(10));
      },
      output: (value, ctx) => {
        contexts.push(ctx);
        if (!DECIMAL_INT_RE.test(value)) {
          return resultError(new FilterFacadeError("VALIDATION", "not integer"));
        }
        return resultOk(BigInt(value));
      }
    });
    const slugFilter = makeSlugFilter();
    const tagsFilter = defineFilter({
      id: "tags-readonly",
      type: "ary-str",
      pattern: /^tags$/,
      input: (value: readonly string[]) => resultOk([...value]),
      output: (value) => {
        // Mutating the passed stored collection must not affect the underlying tree.
        value.push("mutated-in-callback");
        return resultOk(value.slice(0, -1));
      }
    });

    const created = createFilterFacade(tree, [bigintFilter, slugFilter, tagsFilter]);
    expect(created.ok).toBe(true);
    const facade = created.unwrap();
    expect(facade.name).toBe("ledger.rtj");
    expect(facade.lang).toBe("en");

    // Tree getBranch("/") returns wrapped root array; path lookup returns wrapped node with WeakMap identity.
    const roots = facade.getBranch("/").unwrap();
    expect(Array.isArray(roots)).toBe(true);
    const acct = facade.getBranch("/acct_1").unwrap() as FilteredNode;
    expect(acct).toBe((roots as readonly FilteredNode[])[0]);
    expect(acct.stave).toBe("acct_1");
    expect(acct.rune).toBe("account");
    expect(acct.runeId).toBe(2);
    expect(acct.path).toBe("/acct_1");

    // Read inherited filtered bigint field, slug, unmatched field, absent optional field, and detached array.
    expect((await acct.getKey("counter")).unwrap()).toBe(9007199254740993123456n);
    expect((await acct.getKey("slug")).unwrap()).toBe("primary-acct");
    expect((await acct.getKey("title")).unwrap()).toBe("Main Account");
    expect((await acct.getKey("optionalNote")).unwrap()).toBeUndefined();
    expect((await acct.getKey("tags")).unwrap()).toEqual(["alpha", "beta"]);
    expect(tree.getBranch("/acct_1").unwrap() && (acct.toRTJ()["tags"])).toEqual(["alpha", "beta"]);

    // Context is frozen and contains no raw tree/node references.
    expect(Object.isFrozen(contexts[0])).toBe(true);
    expect(contexts[0]).toEqual({
      filterId: "bigint-str",
      direction: "output",
      runeId: 2,
      runeName: "account",
      fieldId: 2,
      fieldKey: "counter",
      fieldType: "str",
      required: true,
      path: "/acct_1",
      signal: expect.any(AbortSignal)
    });

    // Write bigint and verify stored RTJ remains pure JSON string.
    const nextCounter = 123456789012345678901234567890n;
    expect((await acct.setKey("counter", nextCounter)).unwrap()).toBe(true);
    expect((await acct.getKey("counter")).unwrap()).toBe(nextCounter);
    expect(acct.toRTJ()["counter"]).toBe("123456789012345678901234567890");
    expect(() => JSON.stringify(facade.toRTJ())).not.toThrow();

    // Validation-only filter rejects bad slug without mutating stored value.
    const badSlug = (await acct.setKey("slug", "Not A Slug!"));
    expect(badSlug.ok).toBe(false);
    if (!badSlug.ok) {
      expect(badSlug.error).toBeInstanceOf(FilterFacadeError);
      expect(badSlug.error.code).toBe("VALIDATION");
      expect((badSlug.error as FilterFacadeError).filterId).toBe("slug-validator");
      expect((badSlug.error as FilterFacadeError).direction).toBe("input");
    }
    expect((await acct.getKey("slug")).unwrap()).toBe("primary-acct");

    // Core constraints remain authoritative after filter conversion (maxLength: 32).
    const tooLong = (await acct.setKey("counter", BigInt("9".repeat(40))));
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.error).toBeInstanceOf(RuneTreeError);
    }

    // Node getBranch returns wrapped child with stable identity.
    const childByKey = acct.getBranch("entry_1").unwrap();
    const childByIdx = acct.getBranch(0).unwrap();
    expect(childByKey).toBe(childByIdx);
    expect((await childByKey.getKey("counter")).unwrap()).toBe(-42n);
  });

  it("enforces static type safety on defineFilter without allowing unsafe stored-type mismatches", async () => {
    const valid = defineFilter({
      id: "typed-str",
      type: "str",
      pattern: /^counter$/,
      input: (value: bigint) => resultOk(value.toString()),
      output: (value) => resultOk(BigInt(value))
    });
    const list: readonly AnyFilterOptions[] = [valid, makeSlugFilter()];
    expect(list).toHaveLength(2);

    // Compile-time checks: returning number for type "str" or wrong AppValue must fail typecheck.
    defineFilter({
      id: "bad-return",
      type: "str",
      pattern: /^counter$/,
      // @ts-expect-error number is not assignable to StoredFieldValue<"str"> (string)
      input: (value: bigint) => resultOk(Number(value)),
      output: (value) => resultOk(BigInt(value))
    });
    defineFilter({
      id: "bad-app-type",
      type: "str",
      pattern: /^counter$/,
      input: (value: bigint) => resultOk(value.toString()),
      // @ts-expect-error string does not match inferred AppValue (bigint)
      output: (value) => resultOk(value)
    });
  });

  it("exposes detached read-only metadata and omits deferred RuneTree surfaces", async () => {
    const tree = makeSampleTree();
    const facade = createFilterFacade(tree, [makeBigIntFilter(), makeSlugFilter()]).unwrap();
    const meta = facade.getRuneSetMetadata();
    expect(Object.isFrozen(meta)).toBe(true);
    expect(meta.name).toBe("ledger_schema");
    expect(meta.filters).toEqual([
      {id: "bigint-decimal", type: "str", pattern: "^counter$", flags: "", outputOnly: false},
      {id: "slug-validator", type: "str", pattern: "^slug$", flags: "", outputOnly: false}
    ]);
    const accountMeta = meta.runes.find((entry) => entry.name === "account");
    expect(accountMeta?.fields.find((field) => field.key === "counter")?.filterId).toBe("bigint-decimal");
    expect(accountMeta?.fields.find((field) => field.key === "title")?.filterId).toBeUndefined();

    const acct = facade.getBranch("/acct_1").unwrap() as FilteredNode;
    const nodeFields = acct.getFieldsMetadata();
    expect(Object.isFrozen(nodeFields)).toBe(true);
    expect(nodeFields.map((field) => field.key)).toEqual(["counter", "slug", "title", "tags", "optionalNote"]);

    // Deferred structural/traversal/subscription/transaction surfaces are absent.
    const rawFacade = facade as unknown as Record<string, unknown>;
    for (const absent of [
      "addBranch", "updateBranch", "deleteBranch", "renameBranch", "moveBranch",
      "reorderBranch", "walk", "filter", "find", "findAll", "subscribe", "manage", "data", "runeSet"
    ]) {
      expect(rawFacade[absent]).toBeUndefined();
    }
    const rawNode = acct as unknown as Record<string, unknown>;
    for (const absent of [
      "addBranch", "updateBranch", "deleteBranch", "remove", "walk", "filter",
      "find", "findAll", "subscribe", "parent", "branches", "runeDefinition"
    ]) {
      expect(rawNode[absent]).toBeUndefined();
    }
  });
});

describe("configuration, selector rules, and overlap rejection", () => {
  it("rejects malformed configuration, duplicate IDs, long IDs, forbidden regex flags, and reserved types", async () => {
    const tree = makeSampleTree();

    const badTree = createFilterFacade(null as unknown as RuneTree, []);
    expect(badTree.ok).toBe(false);
    if (!badTree.ok) {
      expect(badTree.error).toBeInstanceOf(FilterFacadeError);
      expect(badTree.error.code).toBe("CONFIGURATION");
    }

    const badList = createFilterFacade(tree, "not-an-array" as unknown as AnyFilterOptions[]);
    expect(badList.ok).toBe(false);

    // Filter ID boundary: 64 passes, 65 rejects.
    const exact64 = createFilterFacade(tree, [defineFilter({
      id: "a".repeat(64),
      type: "str",
      pattern: /^slug$/,
      input: (v: string) => resultOk(v),
      output: (v) => resultOk(v)
    })]);
    expect(exact64.ok).toBe(true);

    const over64 = createFilterFacade(tree, [defineFilter({
      id: "a".repeat(65),
      type: "str",
      pattern: /^slug$/,
      input: (v: string) => resultOk(v),
      output: (v) => resultOk(v)
    })]);
    expect(over64.ok).toBe(false);
    if (!over64.ok) {
      expect(over64.error.code).toBe("CONFIGURATION");
    }

    // Duplicate IDs.
    const dup = createFilterFacade(tree, [
      defineFilter({id: "dup", type: "str", pattern: /^counter$/, input: (v: string) => resultOk(v), output: (v) => resultOk(v)}),
      defineFilter({id: "dup", type: "str", pattern: /^slug$/, input: (v: string) => resultOk(v), output: (v) => resultOk(v)})
    ]);
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.error.code).toBe("CONFIGURATION");
    }

    // Global (g) and sticky (y) regex flags rejected.
    for (const badPattern of [/counter/g, /counter/y, /counter/gi]) {
      const res = createFilterFacade(tree, [defineFilter({
        id: "flag-check",
        type: "str",
        pattern: badPattern,
        input: (v: string) => resultOk(v),
        output: (v) => resultOk(v)
      })]);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("CONFIGURATION");
      }
    }

    // Reserved field types ("stave", "rune") and invalid rune selectors rejected.
    for (const invalidEntry of [
      {id: "stave-f", type: "stave", pattern: /.*/, input: (v: string) => resultOk(v), output: (v: string) => resultOk(v)},
      {id: "rune-f", type: "rune", pattern: /.*/, input: (v: number) => resultOk(v), output: (v: number) => resultOk(v)},
      {id: "root-num", type: "str", pattern: /^slug$/, rune: 0, input: (v: string) => resultOk(v), output: (v: string) => resultOk(v)},
      {id: "root-name", type: "str", pattern: /^slug$/, rune: "rtRootBase", input: (v: string) => resultOk(v), output: (v: string) => resultOk(v)},
      {id: "extra-key", type: "str", pattern: /^slug$/, storedPattern: /a/, input: (v: string) => resultOk(v), output: (v: string) => resultOk(v)}
    ]) {
      const res = createFilterFacade(tree, [invalidEntry as unknown as AnyFilterOptions]);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("CONFIGURATION");
      }
    }
  });

  it("rejects overlapping selectors on actual rune/field pairs (including inherited fields) and allows non-overlapping pairs", async () => {
    const tree = makeSampleTree();

    // Overlap on inherited field 'counter' on rune 'account' (inherited from 'baseItem').
    const overlap = createFilterFacade(tree, [
      defineFilter({id: "first-counter", type: "str", pattern: /^count/, input: (v: string) => resultOk(v), output: (v) => resultOk(v)}),
      defineFilter({id: "second-counter", type: "str", pattern: /er$/, input: (v: string) => resultOk(v), output: (v) => resultOk(v)})
    ]);
    expect(overlap.ok).toBe(false);
    if (!overlap.ok) {
      const err = overlap.error as FilterFacadeError;
      expect(err).toBeInstanceOf(FilterFacadeError);
      expect(err.code).toBe("CONFIGURATION");
      expect(err.filterId).toBe("first-counter");
      expect(err.conflictingFilterId).toBe("second-counter");
      expect(err.fieldKey).toBe("counter");
      expect(err.runeName).toBeDefined();
    }

    // Theoretically overlapping regexes that never both match an actual pair in this tree are accepted.
    const theoreticalOnly = createFilterFacade(tree, [
      defineFilter({id: "acct-counter", type: "str", pattern: /^count/, rune: "account", input: (v: string) => resultOk(v), output: (v) => resultOk(v)}),
      defineFilter({id: "entry-counter", type: "str", pattern: /er$/, rune: 3, input: (v: string) => resultOk(v), output: (v) => resultOk(v)}),
      defineFilter({id: "unused-a", type: "str", pattern: /^never/, input: (v: string) => resultOk(v), output: (v) => resultOk(v)}),
      defineFilter({id: "unused-b", type: "str", pattern: /MatchesNothing$/, input: (v: string) => resultOk(v), output: (v) => resultOk(v)})
    ]);
    expect(theoreticalOnly.ok).toBe(true);
  });

  it("isolates selector regexes from caller mutation", async () => {
    const tree = makeSampleTree();
    const callerPattern = /^counter$/;
    const facade = createFilterFacade(tree, [makeBigIntFilter(callerPattern)]).unwrap();
    callerPattern.lastIndex = 99;
    const acct = facade.getBranch("/acct_1").unwrap() as FilteredNode;
    expect((await acct.getKey("counter")).unwrap()).toBe(9007199254740993123456n);
  });
});

describe("callback boundary safety", () => {
  it("catches throws, rejects Promises/thenables and malformed Results, never calls callback unwrap, and rejects input undefined", async () => {
    const tree = makeSampleTree();
    let unwrapInvoked = false;

    const throwingFacade = createFilterFacade(tree, [defineFilter({
      id: "thrower",
      type: "str",
      pattern: /^slug$/,
      input: () => {
        throw new Error("SECRET_VALUE_LEAK");
      },
      output: () => {
        throw new Error("SECRET_STORED_LEAK");
      }
    })]).unwrap();
    const acctThrow = throwingFacade.getBranch("/acct_1").unwrap() as FilteredNode;
    const readErr = (await acctThrow.getKey("slug"));
    expect(readErr.ok).toBe(false);
    if (!readErr.ok) {
      expect(readErr.error).toBeInstanceOf(FilterFacadeError);
      expect(readErr.error.code).toBe("CALLBACK");
      expect(readErr.error.message).not.toContain("SECRET_STORED_LEAK");
      expect(readErr.error.cause).toBeUndefined();
    }
    const writeErr = (await acctThrow.setKey("slug", "ok-slug"));
    expect(writeErr.ok).toBe(false);
    if (!writeErr.ok) {
      expect(writeErr.error.code).toBe("CALLBACK");
      expect(writeErr.error.message).not.toContain("SECRET_VALUE_LEAK");
    }

    // Rejected Promises and thenables whose `then` throws become CALLBACK failures (async success is covered in
    // filter-facade-async.test.ts).
    const asyncFacade = createFilterFacade(tree, [defineFilter({
      id: "async-cb",
      type: "str",
      pattern: /^slug$/,
      input: (() => Promise.reject(new Error("SECRET_REJECTION"))) as unknown as (v: string) => ReturnType<typeof resultOk<string>>,
      output: (() => ({get then() {
        throw new Error("then getter boom");
      }})) as unknown as (v: string) => ReturnType<typeof resultOk<string>>
    })]).unwrap();
    const acctAsync = asyncFacade.getBranch("/acct_1").unwrap() as FilteredNode;
    const rejected = await acctAsync.setKey("slug", "x");
    expect(rejected).toMatchObject({ok: false, error: {code: "CALLBACK"}});
    expect(rejected.ok ? undefined : rejected.error.message).not.toContain("SECRET_REJECTION");
    expect((await acctAsync.getKey("slug"))).toMatchObject({ok: false, error: {code: "CALLBACK"}});

    // Malformed Results and getter exceptions rejected with CALLBACK; valid Result never invokes callback unwrap.
    const badResults: unknown[] = [
      null,
      "string",
      {ok: true, value: "x"},
      {ok: true, unwrap: () => "x"},
      {ok: false, unwrap: () => { throw new Error("nope"); }},
      {ok: true, value: "x", error: new Error("both"), unwrap: () => "x"},
      Object.defineProperty({ok: true, unwrap: () => "x"}, "value", {
        enumerable: true,
        get() {
          throw new Error("getter boom");
        }
      })
    ];
    for (const bad of badResults) {
      const f = createFilterFacade(tree, [defineFilter({
        id: "malformed-cb",
        type: "str",
        pattern: /^slug$/,
        input: (() => bad) as unknown as (v: string) => ReturnType<typeof resultOk<string>>,
        output: (v) => resultOk(v)
      })]).unwrap();
      const node = f.getBranch("/acct_1").unwrap() as FilteredNode;
      expect((await node.setKey("slug", "x"))).toMatchObject({ok: false, error: {code: "CALLBACK"}});
    }

    // Valid custom-shaped Result: facade inspects unwrap without calling it and rebuilds via core resultOk.
    const customResultFacade = createFilterFacade(tree, [defineFilter({
      id: "no-unwrap-call",
      type: "str",
      pattern: /^slug$/,
      input: (v: string) => ({
        ok: true as const,
        value: v,
        unwrap() {
          unwrapInvoked = true;
          return v;
        }
      }),
      output: (v) => ({
        ok: true as const,
        value: v,
        unwrap() {
          unwrapInvoked = true;
          return v;
        }
      })
    })]).unwrap();
    const nodeCustom = customResultFacade.getBranch("/acct_1").unwrap() as FilteredNode;
    const readRes = (await nodeCustom.getKey("slug"));
    expect(readRes.ok).toBe(true);
    expect(readRes.unwrap()).toBe("primary-acct");
    expect(unwrapInvoked).toBe(false);

    // Input callback returning ok: true, value: undefined fails with VALIDATION (cannot silently delete).
    const undefFacade = createFilterFacade(tree, [defineFilter({
      id: "undef-input",
      type: "str",
      pattern: /^slug$/,
      input: (() => resultOk(undefined)) as unknown as (v: string) => ReturnType<typeof resultOk<string>>,
      output: (v) => resultOk(v)
    })]).unwrap();
    const nodeUndef = undefFacade.getBranch("/acct_1").unwrap() as FilteredNode;
    const undefRes = (await nodeUndef.setKey("slug", "anything"));
    expect(undefRes.ok).toBe(false);
    if (!undefRes.ok) {
      expect(undefRes.error.code).toBe("VALIDATION");
    }
    expect((await nodeUndef.getKey("slug")).unwrap()).toBe("primary-acct");
  });
});

describe("updateKeys, setKey, deleteKey, and atomicity", () => {
  it("enforces the complete merge/overwrite/deletion table and converts in ascending field-ID order", async () => {
    const tree = makeSampleTree();
    const conversionOrder: string[] = [];
    const trackedBigInt = defineFilter({
      id: "tracked-counter",
      type: "str",
      pattern: /^counter$/,
      input: (value: bigint) => {
        conversionOrder.push("counter");
        return resultOk(value.toString(10));
      },
      output: (value) => resultOk(BigInt(value))
    });
    const trackedSlug = defineFilter({
      id: "tracked-slug",
      type: "str",
      pattern: /^slug$/,
      input: (value: string) => {
        conversionOrder.push("slug");
        if (!SLUG_RE.test(value)) {
          return resultError(new FilterFacadeError("VALIDATION", "bad slug"));
        }
        return resultOk(value);
      },
      output: (value) => resultOk(value)
    });

    const facade = createFilterFacade(tree, [trackedBigInt, trackedSlug]).unwrap();
    const acct = facade.getBranch("/acct_1").unwrap() as FilteredNode;

    // Merge with null-prototype patch: converts in ascending field-ID order (counter=2 before slug=3),
    // skips callback for explicit undefined deletion, preserves omitted fields.
    const nullProto = Object.create(null) as Record<string, unknown>;
    nullProto["slug"] = "updated-slug";
    nullProto["counter"] = 100n;
    nullProto["optionalNote"] = undefined;
    expect((await acct.updateKeys(nullProto)).unwrap()).toBe(true);
    expect(conversionOrder).toEqual(["counter", "slug"]);
    expect((await acct.getKey("counter")).unwrap()).toBe(100n);
    expect((await acct.getKey("slug")).unwrap()).toBe("updated-slug");
    expect((await acct.getKey("title")).unwrap()).toBe("Main Account");

    // Merge deleting optional filtered field via undefined skips its callback.
    conversionOrder.length = 0;
    expect((await acct.updateKeys({slug: undefined})).unwrap()).toBe(true);
    expect(conversionOrder).toEqual([]);
    expect((await acct.getKey("slug")).unwrap()).toBeUndefined();

    // Empty merge retains core behavior without mutation.
    expect((await acct.updateKeys({})).unwrap()).toBe(true);
    expect((await acct.getKey("counter")).unwrap()).toBe(100n);

    // Explicit deletion of required field rejects entire update without partial mutation.
    const reqDel = (await acct.updateKeys({slug: "should-not-apply", counter: undefined}));
    expect(reqDel.ok).toBe(false);
    if (!reqDel.ok) {
      expect(reqDel.error).toBeInstanceOf(RuneTreeError);
      expect(reqDel.error.code).toBe(RuneTreeErrorCode.REQUIRED_VALUE);
    }
    expect((await acct.getKey("slug")).unwrap()).toBeUndefined();
    expect((await acct.getKey("counter")).unwrap()).toBe(100n);

    // Overwrite: replaces editable field set, removes omitted optional fields, rejects if required field omitted.
    const badOverwrite = (await acct.updateKeys({slug: "only-optional"}, {overwrite: true}));
    expect(badOverwrite.ok).toBe(false);
    if (!badOverwrite.ok) {
      expect(badOverwrite.error).toBeInstanceOf(RuneTreeError);
      expect(badOverwrite.error.code).toBe(RuneTreeErrorCode.REQUIRED_VALUE);
    }
    expect((await acct.getKey("tags")).unwrap()).toEqual(["alpha", "beta"]);

    // Full overwrite succeeds and removes omitted optional fields ('tags', 'slug').
    expect((await acct.updateKeys({counter: 200n, title: "Replaced Title"}, {overwrite: true})).unwrap()).toBe(true);
    expect((await acct.getKey("counter")).unwrap()).toBe(200n);
    expect((await acct.getKey("title")).unwrap()).toBe("Replaced Title");
    expect((await acct.getKey("tags")).unwrap()).toBeUndefined();
    expect((await acct.getKey("slug")).unwrap()).toBeUndefined();

    // Failure on second field leaves first field unchanged (atomic).
    const failSecond = (await acct.updateKeys({counter: 999n, slug: "INVALID SLUG"}));
    expect(failSecond.ok).toBe(false);
    expect((await acct.getKey("counter")).unwrap()).toBe(200n);

    // Empty overwrite on rune with only optional fields clears them.
    const optRs = defineRuneSet("opt_only", [
      {note: {fields: {alpha: {type: "string", required: false}, beta: {type: "string", required: false}}}}
    ]);
    const optTree = new RuneTree({
      $id: RUNETREE_SCHEMA,
      rtInfo: createInfoJD("opt.rtj"),
      runeSet: optRs.toRTJ(),
      data: [{stave: "note_1", rune: 1, alpha: "x", beta: "y"}]
    });
    const optNode = createFilterFacade(optTree, []).unwrap().getBranch("/note_1").unwrap() as FilteredNode;
    expect((await optNode.updateKeys({}, {overwrite: true})).unwrap()).toBe(true);
    expect((await optNode.getKey("alpha")).unwrap()).toBeUndefined();
    expect((await optNode.getKey("beta")).unwrap()).toBeUndefined();
  });

  it("preflights reserved members, unknown keys, symbols, and accessors before invoking any callback", async () => {
    const tree = makeSampleTree();
    let callbacksRun = 0;
    const spyFilter = defineFilter({
      id: "spy",
      type: "str",
      pattern: /^counter$/,
      input: (value: bigint) => {
        callbacksRun += 1;
        return resultOk(value.toString(10));
      },
      output: (value) => resultOk(BigInt(value))
    });
    const facade = createFilterFacade(tree, [spyFilter]).unwrap();
    const acct = facade.getBranch("/acct_1").unwrap() as FilteredNode;

    // Reserved members (even as undefined) reject as UNSUPPORTED.
    for (const member of ["rune", "stave", "branches", "rtInfo"]) {
      expect((await acct.updateKeys({counter: 1n, [member]: undefined}))).toMatchObject({ok: false, error: {code: "UNSUPPORTED"}});
      expect((await acct.setKey(member, "x"))).toMatchObject({ok: false, error: {code: "UNSUPPORTED"}});
      expect(acct.deleteKey(member)).toMatchObject({ok: false, error: {code: "UNSUPPORTED"}});
    }

    // Unknown field key rejects with public RuneTreeError MISSING_REFERENCE before callbacks.
    const unknownRes = (await acct.updateKeys({counter: 1n, undeclaredField: "x"}));
    expect(unknownRes.ok).toBe(false);
    if (!unknownRes.ok) {
      expect(unknownRes.error).toBeInstanceOf(RuneTreeError);
      expect(unknownRes.error.code).toBe(RuneTreeErrorCode.MISSING_REFERENCE);
    }

    // Accessor getter must NOT be evaluated.
    let getterEvaluated = false;
    const withGetter: Record<string, unknown> = {counter: 1n};
    Object.defineProperty(withGetter, "slug", {
      enumerable: true,
      get() {
        getterEvaluated = true;
        return "ok";
      }
    });
    expect((await acct.updateKeys(withGetter))).toMatchObject({ok: false, error: {code: "UNSUPPORTED"}});
    expect(getterEvaluated).toBe(false);

    // Symbol key rejected without evaluating getters.
    const withSymbol: Record<PropertyKey, unknown> = {counter: 1n, [Symbol("meta")]: 1};
    expect((await acct.updateKeys(withSymbol as Record<string, unknown>))).toMatchObject({ok: false, error: {code: "UNSUPPORTED"}});

    // Non-plain patch rejected.
    expect((await acct.updateKeys([] as unknown as Record<string, unknown>))).toMatchObject({ok: false, error: {code: "UNSUPPORTED"}});
    expect(callbacksRun).toBe(0);

    // setKey(key, undefined) delegates to deleteKey (skips input callback).
    expect((await acct.setKey("slug", undefined)).unwrap()).toBe(true);
    expect((await acct.getKey("slug")).unwrap()).toBeUndefined();
    expect((await acct.setKey("counter", undefined))).toMatchObject({ok: false, error: {code: RuneTreeErrorCode.REQUIRED_VALUE}});
    expect(callbacksRun).toBe(0);
  });
});

describe("external mutations, wrapper lifetime, and validateAll reports", () => {
  it("handles external raw writes, moves/renames, and removed/recreated nodes", async () => {
    const tree = makeSampleTree();
    const facade = createFilterFacade(tree, [makeBigIntFilter(), makeSlugFilter()]).unwrap();
    const acct = facade.getBranch("/acct_1").unwrap() as FilteredNode;
    const entry = acct.getBranch("entry_1").unwrap();

    // External raw write bypasses facade -> read fails lazily with VALIDATION.
    const rawEntry = tree.getBranch("/acct_1/entry_1").unwrap();
    if (Array.isArray(rawEntry)) {
      throw new Error("Expected node");
    }
    expect(rawEntry.setKey("counter", "not-a-bigint").unwrap()).toBe(true);
    expect((await entry.getKey("counter"))).toMatchObject({ok: false, error: {code: "VALIDATION"}});

    // External rename keeps same WeakMap wrapper identity and updates path/stave dynamically.
    expect(tree.renameBranch("/acct_1/entry_1", "entry_renamed").unwrap()).toBe(true);
    expect(entry.stave).toBe("entry_renamed");
    expect(entry.path).toBe("/acct_1/entry_renamed");
    expect(facade.getBranch("/acct_1/entry_renamed").unwrap()).toBe(entry);

    // External removal detaches old wrapper; recreated node at same path gets a fresh wrapper.
    expect(tree.deleteBranch("/acct_1/entry_renamed").unwrap()).toBeDefined();
    expect((await entry.getKey("counter"))).toMatchObject({ok: false, error: {code: RuneTreeErrorCode.MISSING_REFERENCE}});
    expect((await entry.setKey("counter", 1n))).toMatchObject({ok: false, error: {code: RuneTreeErrorCode.MISSING_REFERENCE}});
    expect((await entry.updateKeys({counter: 1n}))).toMatchObject({ok: false, error: {code: RuneTreeErrorCode.MISSING_REFERENCE}});

    const added = tree.addBranch("/acct_1", {stave: "entry_renamed", rune: 3, counter: "7"}).unwrap();
    expect(added).toBe(tree.getBranch("/acct_1/entry_renamed").unwrap());
    const recreated = facade.getBranch("/acct_1/entry_renamed").unwrap() as FilteredNode;
    expect(recreated).not.toBe(entry);
    expect((await recreated.getKey("counter")).unwrap()).toBe(7n);
  });

  it("produces bounded preorder/field-ID-ordered validateAll reports without mutating or leaking values", async () => {
    const tree = makeSampleTree();
    let inputCalls = 0;
    const facade = createFilterFacade(tree, [
      defineFilter({
        id: "counter-check",
        type: "str",
        pattern: /^counter$/,
        input: (v: bigint) => {
          inputCalls += 1;
          return resultOk(v.toString(10));
        },
        output: (v) => (DECIMAL_INT_RE.test(v)
          ? resultOk(BigInt(v))
          : resultError(new FilterFacadeError("VALIDATION", `LEAKED:${v}`)))
      }),
      makeSlugFilter()
    ]).unwrap();

    // Clean document: 5 present filtered values (acct: counter+slug, entry_1: counter+slug, entry_2: counter).
    const clean = (await facade.validateAll()).unwrap();
    expect(clean).toEqual({valid: true, complete: true, checkedValues: 5, diagnostics: []});
    expect(inputCalls).toBe(0);

    // Inject 3 invalid stored values via raw tree.
    const rawAcct = tree.getBranch("/acct_1").unwrap();
    const rawE1 = tree.getBranch("/acct_1/entry_1").unwrap();
    const rawE2 = tree.getBranch("/acct_1/entry_2").unwrap();
    if (Array.isArray(rawAcct) || Array.isArray(rawE1) || Array.isArray(rawE2)) {
      throw new Error("Expected nodes");
    }
    rawAcct.setKey("slug", "BAD SLUG 1").unwrap();
    rawE1.setKey("counter", "SECRET_BAD_COUNTER").unwrap();
    rawE2.setKey("counter", "BAD_COUNTER_2").unwrap();

    // Full report preserves preorder + ascending field-ID order and never leaks values or callback messages.
    const full = (await facade.validateAll()).unwrap();
    expect(full.valid).toBe(false);
    expect(full.complete).toBe(true);
    expect(full.checkedValues).toBe(5);
    expect(full.diagnostics).toHaveLength(3);
    expect(full.diagnostics.map((d) => `${d.path}:${d.fieldKey}`)).toEqual([
      "/acct_1:slug",
      "/acct_1/entry_1:counter",
      "/acct_1/entry_2:counter"
    ]);
    for (const diagnostic of full.diagnostics) {
      expect(diagnostic.direction).toBe("output");
      expect(diagnostic.code).toBe("VALIDATION");
      expect(diagnostic.summary).toBe("Output filter rejected the stored value.");
      expect(diagnostic.summary).not.toContain("SECRET_BAD_COUNTER");
      expect(diagnostic.summary).not.toContain("LEAKED");
      expect(diagnostic.pathTruncated).toBe(false);
    }

    // maxDiagnostics cap stops at 2 and conservatively marks complete: false even when capping on the last value.
    const capped2 = (await facade.validateAll({maxDiagnostics: 2})).unwrap();
    expect(capped2.valid).toBe(false);
    expect(capped2.complete).toBe(false);
    expect(capped2.diagnostics).toHaveLength(2);
    expect(capped2.checkedValues).toBe(3);

    const capped3 = (await facade.validateAll({maxDiagnostics: 3})).unwrap();
    expect(capped3.valid).toBe(false);
    expect(capped3.complete).toBe(false);
    expect(capped3.diagnostics).toHaveLength(3);

    // Invalid maxDiagnostics returns outer CONFIGURATION error.
    for (const badOpt of [{maxDiagnostics: 0}, {maxDiagnostics: -1}, {maxDiagnostics: 1.5}, {maxDiagnostics: 1001}, {extra: true}]) {
      const res = (await facade.validateAll(badOpt as unknown as {maxDiagnostics?: number}));
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("CONFIGURATION");
      }
    }

    // Empty / no-matching-values scan is complete and valid with checkedValues: 0.
    const emptyFacade = createFilterFacade(tree, []).unwrap();
    expect((await emptyFacade.validateAll()).unwrap()).toEqual({valid: true, complete: true, checkedValues: 0, diagnostics: []});
  });

  it("enforces UTF-16 diagnostic bounds without splitting surrogate pairs and flags truncated paths", async () => {
    // Surrogate-pair safe truncation on message (512) and label (120).
    const emojiMessage = "ðŸ˜€".repeat(300); // 600 UTF-16 code units
    const emojiLabel = "ðŸ˜€".repeat(80); // 160 UTF-16 code units
    const err = new FilterFacadeError("VALIDATION", emojiMessage, {
      fieldKey: emojiLabel,
      path: "a".repeat(1200)
    });
    expect(err.message.length).toBeLessThanOrEqual(DIAGNOSTIC_LIMITS.maxMessageLength);
    expect(err.message.endsWith("...")).toBe(true);
    expect(err.message.isWellFormed()).toBe(true);
    expect(err.fieldKey?.length).toBeLessThanOrEqual(DIAGNOSTIC_LIMITS.maxLabelLength);
    expect(err.fieldKey?.isWellFormed()).toBe(true);
    expect(err.path?.length).toBe(DIAGNOSTIC_LIMITS.maxPathLength);
    expect(err.path?.endsWith("...")).toBe(true);
    expect(err.pathTruncated).toBe(true);

    // Deeply nested tree producing a diagnostic path > 1,024 UTF-16 code units in validateAll().
    const deepRs: RuneSetJD = {
      $id: RUNE_SET_SCHEMA,
      rtInfo: createInfoJD("deep_schema"),
      fields: [{id: 2, key: "counter", type: "str", required: false}],
      runes: [{id: 1, name: "folder", parentIds: [0, 1], childIds: [1], fields: [2]}]
    };
    const seg = "s".repeat(60);
    let leaf: {stave: string; rune: number; counter?: string; branches?: unknown[]} = {
      stave: seg,
      rune: 1,
      counter: "not-an-int"
    };
    for (let depth = 0; depth < 20; depth += 1) {
      leaf = {stave: seg, rune: 1, branches: [leaf]};
    }
    const deepTree = new RuneTree({
      $id: RUNETREE_SCHEMA,
      rtInfo: createInfoJD("deep.rtj"),
      runeSet: deepRs,
      data: [leaf as never]
    });
    const deepFacade = createFilterFacade(deepTree, [makeBigIntFilter()]).unwrap();
    const report = (await deepFacade.validateAll()).unwrap();
    expect(report.valid).toBe(false);
    expect(report.complete).toBe(true);
    expect(report.diagnostics).toHaveLength(1);
    const diag = report.diagnostics[0];
    expect(diag?.pathTruncated).toBe(true);
    expect(diag?.path.length).toBe(DIAGNOSTIC_LIMITS.maxPathLength);
    expect(diag?.path.endsWith("...")).toBe(true);
    expect(diag?.runeId).toBe(1);
    expect(diag?.fieldId).toBe(2);
  });
});

describe("email suffix validation-only example filter", () => {
  it("matches only str fields ending with _email and validates writes, reads, and validateAll()", async () => {
    const rs: RuneSetJD = {
      $id: RUNE_SET_SCHEMA,
      rtInfo: createInfoJD("contacts_schema"),
      fields: [
        {id: 2, key: "primary_email", type: "str", required: true},
        {id: 3, key: "backup_email", type: "str", required: false},
        {id: 4, key: "email", type: "str", required: false},
        {id: 5, key: "flags_email", type: "ary-str", required: false}
      ],
      runes: [{id: 1, name: "contact", parentIds: [0], fields: [2, 3, 4, 5]}]
    };
    const tree = new RuneTree({
      $id: RUNETREE_SCHEMA,
      rtInfo: createInfoJD("contacts.rtj"),
      runeSet: rs,
      data: [{
        stave: "alice",
        rune: 1,
        primary_email: "alice@example.com",
        email: "not-matched-no-underscore",
        flags_email: ["not-matched-ary-str"]
      }]
    });

    const facade = createEmailFilterFacade(tree).unwrap();
    const fields = facade.getRuneSetMetadata().runes[0]?.fields ?? [];
    expect(fields.find((f) => f.key === "primary_email")?.filterId).toBe(emailFieldFilter.id);
    expect(fields.find((f) => f.key === "backup_email")?.filterId).toBe(emailFieldFilter.id);
    expect(fields.find((f) => f.key === "email")?.filterId).toBeUndefined();
    expect(fields.find((f) => f.key === "flags_email")?.filterId).toBeUndefined();

    const alice = facade.getBranch("/alice").unwrap() as FilteredNode;
    expect((await alice.getKey("primary_email")).unwrap()).toBe("alice@example.com");
    expect((await alice.getKey("email")).unwrap()).toBe("not-matched-no-underscore");
    expect((await alice.getKey("flags_email")).unwrap()).toEqual(["not-matched-ary-str"]);

    // Valid write succeeds; invalid write is rejected without mutating stored value.
    expect((await alice.setKey("backup_email", "alice.alt+news@sub.example.org")).unwrap()).toBe(true);
    expect((await alice.getKey("backup_email")).unwrap()).toBe("alice.alt+news@sub.example.org");
    expect((await alice.setKey("backup_email", "not-an-email"))).toMatchObject({
      ok: false,
      error: {code: "VALIDATION", filterId: "email-suffix-str", direction: "input"}
    });
    expect((await alice.getKey("backup_email")).unwrap()).toBe("alice.alt+news@sub.example.org");
    expect((await facade.validateAll()).unwrap()).toEqual({valid: true, complete: true, checkedValues: 2, diagnostics: []});

    // External raw write of a bad email is caught on both read (output) and validateAll().
    const rawAlice = tree.getBranch("/alice").unwrap();
    if (Array.isArray(rawAlice)) {
      throw new Error("Expected node");
    }
    rawAlice.setKey("primary_email", "bad@@example").unwrap();
    expect((await alice.getKey("primary_email"))).toMatchObject({
      ok: false,
      error: {code: "VALIDATION", filterId: "email-suffix-str", direction: "output"}
    });
    const report = (await facade.validateAll()).unwrap();
    expect(report.valid).toBe(false);
    expect(report.complete).toBe(true);
    expect(report.checkedValues).toBe(2);
    expect(report.diagnostics).toHaveLength(1);
    expect(report.diagnostics[0]).toMatchObject({
      path: "/alice",
      fieldKey: "primary_email",
      filterId: "email-suffix-str",
      direction: "output",
      code: "VALIDATION"
    });
  });

  it("handles dispose during validateAll final callback and nodes without filtered fields", async () => {
    const tree = makeSampleTree();
    let facadeRef: ReturnType<typeof createFilterFacade> extends {ok: true; value: infer T} ? T : never;
    const disposeOnLastFilter = defineFilter({
      id: "dispose-on-output",
      type: "str",
      pattern: /^counter$/,
      input: (value: string) => resultOk(value),
      output: async (value: string) => {
        await Promise.resolve();
        facadeRef.dispose();
        return resultOk(value);
      }
    });
    const created = createFilterFacade(tree, [disposeOnLastFilter]);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    facadeRef = created.value;
    const res = await facadeRef.validateAll();
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("DISPOSED");
    }
  });
});
