// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Unified sync/async filter contract: awaited callbacks, output-only filters, read-only facades, cancellation,
// generation invalidation and disposal, safe failure reasons, staged atomic writes, and lazy decryption.

import {describe, expect, it} from "vitest";
import {RuneTree, RuneTreeError, resultError, resultOk, type IRuneData, type IRuneTree} from "runetree";
import {defineRuneSet} from "../src/builder/index.js";
import {
  FilterFacadeError,
  createFilterFacade,
  defineFilter,
  filterRejection,
  isFilterReason,
  type AnyFilterOptions,
  type FacadeResult,
  type FilterContext,
  type FilterFacadeOptions,
  type FilteredNode
} from "../src/filter-facade/index.js";

const runes = defineRuneSet("vault", [
  {account: {branches: ["entry"], fields: {code: "str", enc_secret: {type: "str", required: false}, note: {type: "str", required: false}}}},
  {entry: {parents: ["account"], fields: {enc_body: {type: "str", required: false}, label: {type: "str", required: false}}}}
]);

/** Deferred promise helper for controlling when an async callback settles. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return {promise, resolve};
}

/** Fake reversible "cipher" bound to the field path, standing in for an application authenticator. */
function seal(plain: string, path: string): string {
  return `ct:${path}:${[...plain].reverse().join("")}`;
}

function open(stored: string, path: string): FacadeResult<string> {
  const prefix = `ct:${path}:`;
  if (!stored.startsWith(prefix)) {
    return filterRejection("authenticationFailed", "Envelope is not bound to this field.");
  }
  const plain = [...stored.slice(prefix.length)].reverse().join("");
  return plain.length > 0 ? resultOk(plain) : filterRejection("invalidValue");
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function makeTree(): IRuneTree {
  const tree = <IRuneTree><unknown>new RuneTree(runes);
  tree.addBranch("/", {rune: "account", stave: "acct1", code: "A1", enc_secret: seal("hunter2", "/acct1")}).unwrap();
  tree.addBranch("/acct1", {rune: "entry", stave: "e1", enc_body: seal("hello", "/acct1/e1"), label: "first"}).unwrap();
  return tree;
}

function setup(filters: readonly AnyFilterOptions[] = [asyncDecrypt()], options?: FilterFacadeOptions) {
  const tree = makeTree(),
    facade = createFilterFacade(tree, filters, options).unwrap(),
    account = <FilteredNode>facade.getBranch("/acct1").unwrap(),
    entry = account.getBranch("e1").unwrap();
  return {tree, facade, account, entry};
}

function asyncDecrypt(calls: FilterContext[] = []) {
  return defineFilter({
    id: "enc-str", type: "str", pattern: /^enc_/,
    output: async (value, ctx) => {
      calls.push(ctx);
      await tick();
      return open(value, ctx.path);
    }
  });
}

function asyncCodec(calls: string[] = []) {
  return defineFilter({
    id: "enc-codec", type: "str", pattern: /^enc_/,
    input: async (value: string, ctx) => {
      calls.push(`in:${ctx.fieldKey}`);
      await tick();
      return resultOk(seal(value, ctx.path));
    },
    output: async (value, ctx) => {
      calls.push(`out:${ctx.fieldKey}`);
      await tick();
      return open(value, ctx.path);
    }
  });
}

function errorOf(result: FacadeResult<unknown>): FilterFacadeError {
  expect(result.ok).toBe(false);
  expect(result.error).toBeInstanceOf(FilterFacadeError);
  return <FilterFacadeError>result.error;
}

function rawNode(tree: IRuneTree, path: string): IRuneData {
  return <IRuneData>tree.getBranch(path).unwrap();
}

describe("unified sync/async callbacks", () => {
  it("awaits async output, keeps reads lazy, and never stores decoded values", async () => {
    const calls: FilterContext[] = [];
    const {facade, account, entry} = setup([asyncDecrypt(calls)]);
    const before = JSON.stringify(facade.toRTJ());
    expect(calls).toHaveLength(0);
    expect(facade.getRuneSetMetadata().filters[0]?.outputOnly).toBe(true);
    expect((await account.getKey("enc_secret")).unwrap()).toBe("hunter2");
    expect((await entry.getKey("enc_body")).unwrap()).toBe("hello");
    expect((await entry.getKey("label")).unwrap()).toBe("first");
    expect(JSON.stringify(facade.toRTJ())).toBe(before);
    expect(calls.map((ctx) => ctx.path)).toEqual(["/acct1", "/acct1/e1"]);
    expect(calls[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(Object.isFrozen(calls[0])).toBe(true);
  });

  it("accepts sync and async callbacks through one definition and infers types for both", async () => {
    const sync = defineFilter({
      id: "sync-upper", type: "str", pattern: /^code$/,
      input: (value: string) => resultOk(value.toUpperCase()),
      output: (value) => resultOk(value.toLowerCase())
    });
    const {account} = setup([sync, asyncCodec()]);
    expect((await account.setKey("code", "zz")).unwrap()).toBe(true);
    expect((await account.getKey("code")).unwrap()).toBe("zz");
    expect((await account.setKey("enc_secret", "s3cret")).unwrap()).toBe(true);
    expect(account.toRTJ()["enc_secret"]).toBe(seal("s3cret", "/acct1"));
    expect((await account.getKey("enc_secret")).unwrap()).toBe("s3cret");

    defineFilter({
      id: "bad-async-return", type: "str", pattern: /^code$/,
      // @ts-expect-error number is not assignable to StoredFieldValue<"str"> even when returned asynchronously
      input: async (value: bigint) => resultOk(Number(value)),
      output: async (value) => resultOk(BigInt(value))
    });
  });

  it("preserves absent optional fields as successful undefined without calling the callback", async () => {
    const calls: FilterContext[] = [];
    const {tree, account} = setup([asyncDecrypt(calls)]);
    rawNode(tree, "/acct1").deleteKey("enc_secret").unwrap();
    expect(await account.getKey("enc_secret")).toMatchObject({ok: true, value: undefined});
    expect(calls).toHaveLength(0);
  });

  it("fails decryption with a safe reason instead of successful undefined, and relocated ciphertext fails", async () => {
    const {tree, account} = setup();
    const moved = seal("hunter2", "/elsewhere");
    rawNode(tree, "/acct1").setKey("enc_secret", moved).unwrap();
    const error = errorOf(await account.getKey("enc_secret"));
    expect(error.code).toBe("VALIDATION");
    expect(error.reason).toBe("authenticationFailed");
    expect(error.message).toBe("Envelope is not bound to this field.");
    expect(error.cause).toBeUndefined();
    expect(error.message).not.toContain("hunter2");
  });
});

describe("output-only filters and read-only facades", () => {
  it("rejects writes, deletes and patches to output-only fields before any callback", async () => {
    const calls: FilterContext[] = [];
    const {account} = setup([asyncDecrypt(calls)]);
    for (const result of [
      await account.setKey("enc_secret", "plain"),
      await account.setKey("enc_secret", undefined),
      account.deleteKey("enc_secret"),
      await account.updateKeys({note: "ok", enc_secret: "plain"})
    ]) {
      const error = errorOf(result);
      expect(error.code).toBe("UNSUPPORTED");
      expect(error.reason).toBe("outputOnly");
      expect(error.fieldKey).toBe("enc_secret");
    }
    expect(calls).toHaveLength(0);
    expect(account.toRTJ()["enc_secret"]).toBe(seal("hunter2", "/acct1"));
    expect((await account.setKey("note", "fine")).unwrap()).toBe(true);
  });

  it("rejects an overwrite that would remove a present output-only field", async () => {
    const {account} = setup();
    expect(errorOf(await account.updateKeys({code: "B2"}, {overwrite: true})).reason).toBe("outputOnly");
    expect(account.toRTJ()["code"]).toBe("A1");
  });

  it("rejects every mutation on a read-only facade while reads still decode", async () => {
    let inputCalls = 0;
    const codec = defineFilter({
      id: "codec", type: "str", pattern: /^enc_/,
      input: (value: string) => {
        inputCalls += 1;
        return resultOk(value);
      },
      output: (value, ctx) => open(value, ctx.path)
    });
    const {facade, account} = setup([codec], {readOnly: true});
    expect(facade.readOnly).toBe(true);
    for (const result of [
      await account.setKey("note", "x"),
      await account.setKey("enc_secret", "x"),
      account.deleteKey("note"),
      await account.updateKeys({})
    ]) {
      const error = errorOf(result);
      expect(error.code).toBe("UNSUPPORTED");
      expect(error.reason).toBe("readOnly");
    }
    expect(inputCalls).toBe(0);
    expect((await account.getKey("enc_secret")).unwrap()).toBe("hunter2");
  });

  it("validates facade options and the optional input callback", () => {
    const tree = makeTree();
    for (const options of [null, [], {readOnly: "yes"}, {extra: true}, {retainCauses: 1}]) {
      expect(errorOf(createFilterFacade(tree, [], <never>options)).code).toBe("CONFIGURATION");
    }
    const badInput = {id: "x", type: "str", pattern: /^code$/, input: "nope", output: () => resultOk("")};
    expect(errorOf(createFilterFacade(tree, [<never>badInput])).message).toMatch(/input callback must be a function/);
    const noOutput = {id: "x", type: "str", pattern: /^code$/, input: () => resultOk("")};
    expect(errorOf(createFilterFacade(tree, [<never>noOutput])).message).toMatch(/output callback/);
  });
});

describe("cancellation, invalidation and disposal", () => {
  it("rejects an already-aborted signal before invoking callbacks", async () => {
    const calls: FilterContext[] = [];
    const {account} = setup([asyncDecrypt(calls)]);
    const controller = new AbortController();
    controller.abort();
    expect(errorOf(await account.getKey("enc_secret", {signal: controller.signal})).code).toBe("CANCELLED");
    expect(calls).toHaveLength(0);
  });

  it("cancels during an await, exposes the abort to the callback, and discards a late result", async () => {
    const gate = deferred<FacadeResult<string>>();
    let seen: AbortSignal | undefined;
    const slow = defineFilter({
      id: "slow", type: "str", pattern: /^enc_/,
      output: (_value, ctx) => {
        seen = ctx.signal;
        return gate.promise;
      }
    });
    const {account} = setup([slow]);
    const controller = new AbortController(),
      pending = account.getKey("enc_secret", {signal: controller.signal});
    await tick();
    controller.abort();
    expect(seen?.aborted).toBe(true);
    expect(errorOf(await pending).code).toBe("CANCELLED");
    gate.resolve(resultOk("too late"));
    await tick();
  });

  it("never delivers success from an old generation, and new work uses the new generation", async () => {
    const gate = deferred<FacadeResult<string>>();
    let first = true;
    const slowOnce = defineFilter({
      id: "slow-once", type: "str", pattern: /^enc_/,
      output: (value, ctx) => {
        if (first) {
          first = false;
          return gate.promise;
        }
        return open(value, ctx.path);
      }
    });
    const {facade, account} = setup([slowOnce]);
    const pending = account.getKey("enc_secret");
    await tick();
    facade.invalidate();
    expect(facade.generation).toBe(1);
    gate.resolve(resultOk("stale plaintext"));
    expect(errorOf(await pending).code).toBe("INVALIDATED");
    expect((await account.getKey("enc_secret")).unwrap()).toBe("hunter2");
  });

  it("disposal is terminal and idempotent and rejects navigation and operations", async () => {
    const gate = deferred<FacadeResult<string>>();
    const slow = defineFilter({id: "slow", type: "str", pattern: /^enc_/, output: () => gate.promise});
    const {facade, account} = setup([slow]);
    const pending = account.getKey("enc_secret");
    await tick();
    facade.dispose();
    facade.dispose();
    facade.invalidate();
    expect(facade.disposed).toBe(true);
    expect(errorOf(await pending).code).toBe("DISPOSED");
    expect(errorOf(await account.getKey("note")).code).toBe("DISPOSED");
    expect(errorOf(account.deleteKey("note")).code).toBe("DISPOSED");
    expect(errorOf(facade.getBranch("/acct1")).code).toBe("DISPOSED");
    expect(errorOf(account.getBranch("e1")).code).toBe("DISPOSED");
    expect(errorOf(await facade.validateAll()).code).toBe("DISPOSED");
    expect(() => facade.toRTJ()).not.toThrow();
  });

  it("keeps separate facades over the same tree independent", async () => {
    const tree = makeTree(),
      one = createFilterFacade(tree, [asyncDecrypt()]).unwrap(),
      two = createFilterFacade(tree, [asyncDecrypt()]).unwrap();
    one.dispose();
    const node = <FilteredNode>two.getBranch("/acct1").unwrap();
    expect((await node.getKey("enc_secret")).unwrap()).toBe("hunter2");
  });
});

describe("staged atomic writes", () => {
  it("converts patches sequentially in field-ID order and commits once", async () => {
    const calls: string[] = [];
    const {account} = setup([asyncCodec(calls)]);
    expect((await account.updateKeys({note: "n", enc_secret: "new"})).unwrap()).toBe(true);
    expect(calls).toEqual(["in:enc_secret"]);
    expect(account.toRTJ()).toMatchObject({note: "n", enc_secret: seal("new", "/acct1")});
  });

  it("commits nothing when a later conversion fails, is cancelled, or the facade is invalidated", async () => {
    const gate = deferred<FacadeResult<string>>();
    const gated = defineFilter({
      id: "gated", type: "str", pattern: /^enc_/,
      input: () => gate.promise,
      output: (value) => resultOk(value)
    });
    const {facade, account} = setup([gated]);
    const pending = account.updateKeys({note: "should-not-apply", enc_secret: "x"});
    await tick();
    facade.invalidate();
    gate.resolve(resultOk("ciphertext"));
    expect(errorOf(await pending).code).toBe("INVALIDATED");
    expect(account.toRTJ()["note"]).toBeUndefined();

    const rejecting = defineFilter({
      id: "rejecting", type: "str", pattern: /^enc_/,
      input: async () => filterRejection("keyUnavailable"),
      output: (value) => resultOk(value)
    });
    const second = setup([rejecting]);
    const failed = errorOf(await second.account.updateKeys({note: "nope", enc_secret: "x"}));
    expect(failed.reason).toBe("keyUnavailable");
    expect(second.account.toRTJ()["note"]).toBeUndefined();
  });

  it("rejects a commit when the node moved or was removed during conversion", async () => {
    const gate = deferred<FacadeResult<string>>();
    const gated = defineFilter({
      id: "gated", type: "str", pattern: /^enc_/,
      input: () => gate.promise,
      output: (value) => resultOk(value)
    });
    const {tree, entry} = setup([gated]);
    const pending = entry.setKey("enc_body", "x");
    await tick();
    tree.renameBranch("/acct1/e1", "e2").unwrap();
    gate.resolve(resultOk("ciphertext-for-old-path"));
    const error = errorOf(await pending);
    expect(error.code).toBe("INVALIDATED");
    expect(error.reason).toBe("identityChanged");
    expect(entry.toRTJ()["enc_body"]).toBe(seal("hello", "/acct1/e1"));

    const gate2 = deferred<FacadeResult<string>>();
    const second = setup([defineFilter({
      id: "gated2", type: "str", pattern: /^enc_/, input: () => gate2.promise, output: (value) => resultOk(value)
    })]);
    const pending2 = second.entry.setKey("enc_body", "x");
    await tick();
    second.tree.deleteBranch("/acct1/e1").unwrap();
    gate2.resolve(resultOk("c"));
    expect((await pending2).error).toBeInstanceOf(RuneTreeError);
  });

  it("returns the captured value for a read concurrent with a raw move", async () => {
    const gate = deferred<void>();
    const gated = defineFilter({
      id: "gated", type: "str", pattern: /^enc_/,
      output: async (value, ctx) => {
        await gate.promise;
        return open(value, ctx.path);
      }
    });
    const {tree, entry} = setup([gated]);
    const pending = entry.getKey("enc_body");
    await tick();
    tree.renameBranch("/acct1/e1", "e2").unwrap();
    gate.resolve();
    expect((await pending).unwrap()).toBe("hello");
  });
});

describe("failure normalization", () => {
  it("keeps approved reasons, drops unknown reasons, and keeps causes only when asked", async () => {
    expect(isFilterReason("app.vault.leaseRevoked")).toBe(true);
    for (const bad of ["readOnly", "app.", "app.Bad", "custom", `app.${"a".repeat(80)}`, 5]) {
      expect(isFilterReason(bad)).toBe(false);
    }
    const appReason = defineFilter({
      id: "app-reason", type: "str", pattern: /^enc_secret$/,
      output: async () => filterRejection("app.vault.leaseRevoked")
    });
    expect(errorOf(await setup([appReason]).account.getKey("enc_secret")).reason).toBe("app.vault.leaseRevoked");

    const unknownReason = defineFilter({
      id: "unknown", type: "str", pattern: /^enc_secret$/,
      output: () => filterRejection(<never>"secret-leaking reason")
    });
    expect(errorOf(await setup([unknownReason]).account.getKey("enc_secret")).reason).toBeUndefined();

    const manual = defineFilter({
      id: "manual", type: "str", pattern: /^enc_secret$/,
      output: () => resultError(new FilterFacadeError("VALIDATION", "SECRET plaintext in message", {reason: "schemaMismatch"}))
    });
    const manualError = errorOf(await setup([manual]).account.getKey("enc_secret"));
    expect(manualError.reason).toBe("schemaMismatch");
    expect(manualError.message).toBe("Output filter rejected the stored value.");
    expect(manualError.cause).toBeUndefined();

    const thrower = defineFilter({
      id: "thrower", type: "str", pattern: /^enc_secret$/,
      output: async () => {
        throw new Error("SECRET");
      }
    });
    expect(errorOf(await setup([thrower]).account.getKey("enc_secret")).cause).toBeUndefined();
    const debug = errorOf(await setup([thrower], {retainCauses: true}).account.getKey("enc_secret"));
    expect(debug.code).toBe("CALLBACK");
    expect(debug.cause).toBeInstanceOf(Error);
  });
});

describe("validateAll with async filters", () => {
  it("scans sequentially, reports reasons, and does not mutate stored values", async () => {
    const {tree, facade} = setup();
    rawNode(tree, "/acct1/e1").setKey("enc_body", seal("hello", "/wrong")).unwrap();
    const before = JSON.stringify(facade.toRTJ());
    const report = (await facade.validateAll()).unwrap();
    expect(report).toMatchObject({valid: false, complete: true, checkedValues: 2});
    expect(report.diagnostics).toHaveLength(1);
    expect(report.diagnostics[0]).toMatchObject({path: "/acct1/e1", fieldKey: "enc_body", reason: "authenticationFailed"});
    expect(JSON.stringify(facade.toRTJ())).toBe(before);
  });

  it("returns a failed Result, not a report, when cancelled or invalidated mid-scan", async () => {
    const gate = deferred<FacadeResult<string>>();
    const slow = defineFilter({id: "slow", type: "str", pattern: /^enc_/, output: () => gate.promise});
    const {facade} = setup([slow]);
    const controller = new AbortController(),
      cancelled = facade.validateAll({signal: controller.signal});
    await tick();
    controller.abort();
    expect(errorOf(await cancelled).code).toBe("CANCELLED");

    const invalidated = facade.validateAll();
    await tick();
    facade.invalidate();
    expect(errorOf(await invalidated).code).toBe("INVALIDATED");
    expect(errorOf(await facade.validateAll(<never>{signal: {}})).code).toBe("CONFIGURATION");
  });
});

describe("synchronous operations for synchronous filters", () => {
  function syncCodec(calls: string[] = []) {
    return defineFilter({
      id: "enc-sync", type: "str", pattern: /^enc_/,
      input: (value: string, ctx) => {
        calls.push(`in:${ctx.fieldKey}`);
        return resultOk(seal(value, ctx.path));
      },
      output: (value, ctx) => {
        calls.push(`out:${ctx.fieldKey}`);
        return open(value, ctx.path);
      }
    });
  }

  it("reads, writes and patches without awaiting, sharing the awaited contract", () => {
    const calls: string[] = [];
    const {account, entry} = setup([syncCodec(calls)]);
    expect(account.getKeySync("enc_secret").unwrap()).toBe("hunter2");
    expect(entry.getKeySync("label").unwrap()).toBe("first");
    expect(account.getKeySync("note")).toMatchObject({ok: true, value: undefined});
    expect(account.setKeySync("enc_secret", "s3cret").unwrap()).toBe(true);
    expect(account.toRTJ()["enc_secret"]).toBe(seal("s3cret", "/acct1"));
    expect(entry.updateKeysSync({label: "second", enc_body: "bye"}).unwrap()).toBe(true);
    expect(entry.toRTJ()).toMatchObject({label: "second", enc_body: seal("bye", "/acct1/e1")});
    expect(entry.getKeySync("enc_body").unwrap()).toBe("bye");
    expect(calls).toEqual(["out:enc_secret", "in:enc_secret", "in:enc_body", "out:enc_body"]);
    expect(account.setKeySync("enc_secret", undefined).unwrap()).toBe(true);
    expect(account.toRTJ()["enc_secret"]).toBeUndefined();
  });

  it("fails with asyncCallback and writes nothing when a callback returns a Promise", async () => {
    const {account, entry} = setup([asyncCodec()]);
    const before = JSON.stringify(account.toRTJ(true));
    for (const result of [
      account.getKeySync("enc_secret"),
      account.setKeySync("enc_secret", "x"),
      entry.updateKeysSync({label: "changed", enc_body: "x"})
    ]) {
      const error = errorOf(result);
      expect(error.code).toBe("UNSUPPORTED");
      expect(error.reason).toBe("asyncCallback");
      expect(error.fieldKey).toMatch(/^enc_/);
    }
    expect(JSON.stringify(account.toRTJ(true))).toBe(before);
    // The awaited operation still works for the same filter.
    expect((await account.getKey("enc_secret")).unwrap()).toBe("hunter2");
  });

  it("absorbs the rejection of an abandoned async callback", async () => {
    const rejecting = defineFilter({
      id: "rejecting", type: "str", pattern: /^enc_/,
      output: () => Promise.reject(new Error("secret detail"))
    });
    const {account} = setup([rejecting]);
    expect(errorOf(account.getKeySync("enc_secret")).reason).toBe("asyncCallback");
    await tick();
  });

  it("keeps lifecycle, read-only, output-only and option checks", () => {
    const {facade, account} = setup([syncCodec()], {readOnly: true});
    expect(errorOf(account.setKeySync("enc_secret", "x")).reason).toBe("readOnly");
    expect(errorOf(account.updateKeysSync({label: "x"})).reason).toBe("readOnly");
    const controller = new AbortController();
    controller.abort();
    expect(errorOf(account.getKeySync("enc_secret", {signal: controller.signal})).code).toBe("CANCELLED");
    expect(errorOf(account.getKeySync("enc_secret", <never>{bogus: true})).code).toBe("UNSUPPORTED");
    facade.dispose();
    expect(errorOf(account.getKeySync("enc_secret")).code).toBe("DISPOSED");
    expect(errorOf(facade.validateAllSync()).code).toBe("DISPOSED");

    const outputOnly = setup([asyncDecrypt()]);
    expect(errorOf(outputOnly.account.setKeySync("enc_secret", "x")).reason).toBe("outputOnly");
  });

  it("fails INVALIDATED when a callback invalidates the facade mid-operation", () => {
    let target: {invalidate(): void} | undefined;
    const invalidating = defineFilter({
      id: "invalidating", type: "str", pattern: /^enc_/,
      input: (value: string) => {
        target?.invalidate();
        return resultOk(value);
      },
      output: (value) => resultOk(value)
    });
    const {facade, account} = setup([invalidating]);
    target = facade;
    const before = account.toRTJ()["enc_secret"];
    expect(errorOf(account.setKeySync("enc_secret", "x")).code).toBe("INVALIDATED");
    expect(account.toRTJ()["enc_secret"]).toBe(before);
  });

  it("validateAllSync reports like validateAll and refuses async callbacks", async () => {
    const {facade, tree} = setup([syncCodec()]);
    rawNode(tree, "/acct1/e1").setKey("enc_body", "tampered").unwrap();
    const report = facade.validateAllSync().unwrap();
    expect(report).toEqual((await facade.validateAll()).unwrap());
    expect(report).toMatchObject({valid: false, complete: true, checkedValues: 2});
    expect(report.diagnostics[0]).toMatchObject({fieldKey: "enc_body", reason: "authenticationFailed"});

    const asyncFacade = setup([asyncDecrypt()]).facade,
      error = errorOf(asyncFacade.validateAllSync());
    expect(error.code).toBe("UNSUPPORTED");
    expect(error.reason).toBe("asyncCallback");
  });
});
