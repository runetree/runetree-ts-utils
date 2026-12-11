// SPDX-FileCopyrightText: 2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, it, expect} from 'vitest';
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";

import {createInfoJD, RuneTreeErrorCode, tryCreateRuneSet, tryParsePortableRuneTree, VERSION, type RuneSetJD} from "runetree";
import {
  BUILDER_RULE_MESSAGES, CORE_RULE_MESSAGES, defaultDocsBaseUrl, describeRule, explainRuneTreeError, formatRuneTreeError,
  RULE_MESSAGES, ruleDocsUrl, type RuleArgs
} from "../src/errors/index.js";
// @ts-expect-error untyped build script
import {manifest as builderManifest, mirroredRules} from "../scripts/generate-builder-rules.mjs";

interface ManifestRule {code?: string; class?: string; args: string[]}
const manifest = <{rules: Record<string, ManifestRule>}>JSON.parse(readFileSync(
    createRequire(import.meta.url).resolve("runetree/error-rules.json"), "utf8")),
  builderRules = <{rules: Record<string, ManifestRule>}>JSON.parse(readFileSync(
    new URL("../src/builder/error-rules.json", import.meta.url), "utf8"));

/** Calls a catalog entry with sample values and records which argument names it read. */
function readArgs(rule: string): {names: string[]; text: string} {
  const names = new Set<string>(), args = new Proxy<Record<string, string>>({}, {
    get: (_target, name) => {
      if (typeof name === "string") {
        names.add(name);
      }
      return typeof name === "string" ? `<${name}>` : undefined;
    }
  });
  const text = (<(a: RuleArgs) => string>RULE_MESSAGES[rule])(args);
  return {names: [...names].sort(), text};
}

function contradictory(): RuneSetJD {
  return {
    $id: "https://schemas.runetree.dev/rtj/v1/rune-set-schema.json",
    rtInfo: createInfoJD("contradictions"),
    fields: [{id: 2, key: "title", type: "str", constraint: {minLength: 5, maxLength: 3}}],
    runes: [{id: 1, name: "entry", fields: [2], parentIds: [0]}]
  };
}

describe("RULE_MESSAGES catalog", () => {
  it("has exactly one core entry for every rule in core's error-rules.json", () => {
    expect(Object.keys(CORE_RULE_MESSAGES).sort()).toEqual(Object.keys(manifest.rules).sort());
  });

  it("has exactly one builder entry for every rule in runetree-utils/builder's error-rules.json", () => {
    expect(Object.keys(BUILDER_RULE_MESSAGES).sort()).toEqual(Object.keys(builderRules.rules).sort());
  });

  it("merges both into RULE_MESSAGES", () => {
    expect(Object.keys(RULE_MESSAGES).sort())
      .toEqual([...Object.keys(CORE_RULE_MESSAGES), ...Object.keys(BUILDER_RULE_MESSAGES)].sort());
  });

  it("reads exactly the argument names core and the builder send for each rule", () => {
    for (const [rule, entry] of [...Object.entries(manifest.rules), ...Object.entries(builderRules.rules)]) {
      expect(readArgs(rule).names, rule).toEqual([...entry.args].sort());
    }
  });

  it("writes short sentences in current terminology", () => {
    for (const rule of Object.keys(RULE_MESSAGES)) {
      const {text} = readArgs(rule);
      expect(text, rule).toMatch(/[.]$/);
      expect(text.length, rule).toBeLessThanOrEqual(140);
      expect(text, rule).not.toMatch(/\b(?:description|item|entity|graph|jix)\b/i);
      expect(text.startsWith("Internal:"), rule).toBe(rule.startsWith("internal."));
    }
  });
});

describe("rule ownership", () => {
  it("keeps the builder manifest in step with the builder source", () => {
    expect(builderManifest()).toEqual(builderRules);
  });

  it("splits rules between core and the builder without overlap", () => {
    expect(Object.keys(builderRules.rules).filter((rule) => Object.hasOwn(manifest.rules, rule))).toEqual([]);
  });

  it("lets the builder raise a core-owned rule only with core's code and arguments", () => {
    for (const [rule, entry] of Object.entries(<Record<string, ManifestRule>>mirroredRules())) {
      expect(manifest.rules[rule], rule).toEqual(entry);
    }
  });

  it("explains and formats every core and builder rule from its compact message", () => {
    for (const [rule, entry] of [...Object.entries(manifest.rules), ...Object.entries(builderRules.rules)]) {
      const args = entry.args.map((name) => `${name}=x`).join(" "),
        compact = `[runetree] ${rule}${args ? ": " + args : ""}`,
        explained = explainRuneTreeError(new Error(compact));
      expect(explained.rule, rule).toBe(rule);
      expect(explained.message, rule).not.toBe(compact);
      expect(formatRuneTreeError(new Error(compact), {chain: false}), rule).toBe(`${explained.message} [${rule}]`);
    }
  });
});

describe("describeRule", () => {
  it("fills a rule's sentence from its arguments", () => {
    expect(describeRule("structure.count.min", {rune: "taskList", child: "task", min: 1}))
      .toBe("Rune 'taskList' needs at least 1 'task' children.");
  });

  it("returns undefined for a rule the catalog does not know", () => {
    expect(describeRule("future.rule")).toBeUndefined();
    expect(describeRule("toString")).toBeUndefined();
  });
});

describe("docs links", () => {
  it("defaults to core's docs/errors.md at the installed release tag", () => {
    expect(defaultDocsBaseUrl()).toBe(`https://github.com/runetree/runetree-ts/blob/v${VERSION}/docs/errors.md`);
  });

  it("anchors a rule by replacing dots with hyphens", () => {
    expect(ruleDocsUrl("rune.count.order")).toBe(`${defaultDocsBaseUrl()}#rune-count-order`);
    expect(ruleDocsUrl("rune.count.order", "https://runetree.dev/errors")).toBe("https://runetree.dev/errors#rune-count-order");
  });
});

describe("explainRuneTreeError", () => {
  it("reports the root cause first with its rule, code, arguments and docs link, then the wrapping errors", () => {
    const created = tryCreateRuneSet(contradictory());
    expect(created.ok).toBe(false);
    if (created.ok) {
      return;
    }
    const explained = explainRuneTreeError(created.error);
    expect(explained.rule).toBe("constraint.count.order");
    expect(explained.code).toBe(RuneTreeErrorCode.INVALID_JD);
    expect(explained.args).toMatchObject({key: "title", min: 5, max: 3});
    expect(explained.message).toBe("Field 'title': minLength 5 is greater than maxLength 3.");
    expect(explained.compact).toMatch(/^\[runetree\] constraint\.count\.order: /);
    expect(explained.docs).toBe(`${defaultDocsBaseUrl()}#constraint-count-order`);
    expect(explained.causes.length).toBeGreaterThan(0);
    expect(explained.causes.at(-1)?.rule).toBe((<{context: {rule: string}}><unknown>created.error).context.rule);
  });

  it("reads the rule, path and arguments from the message of a plain Error", () => {
    const explained = explainRuneTreeError(new TypeError('[runetree] tree.move.index at doc.list: max=4'));
    expect(explained).toMatchObject({rule: "tree.move.index", code: "TypeError", path: ["doc", "list"], args: {max: 4}});
    expect(explained.message).toBe("The final sibling index must be between 0 and 4.");
    const quoted = explainRuneTreeError(new Error('[runetree] record.child.exists: stave="a b" ok=true'));
    expect(quoted.args).toEqual({stave: "a b", ok: true});
  });

  it("falls back to the original message for unknown rules, plain errors and non-errors", () => {
    expect(explainRuneTreeError(new Error("[runetree] future.rule: n=1")).message).toBe("[runetree] future.rule: n=1");
    expect(explainRuneTreeError(new RangeError("plain"))).toMatchObject({rule: undefined, code: "RangeError", message: "plain"});
    expect(explainRuneTreeError("text")).toMatchObject({rule: undefined, code: "string", message: "text", docs: undefined});
  });

  it("stops on cyclic causes", () => {
    const first = new Error("[runetree] json.syntax"), second = new Error("[runetree] portable.parse", {cause: first});
    (<{cause?: unknown}>first).cause = second;
    expect(explainRuneTreeError(second).causes).toHaveLength(1);
  });
});

describe("formatRuneTreeError", () => {
  it("prints the root cause first, then each wrapping error", () => {
    const parsed = tryParsePortableRuneTree('{"data": [], "data": []}');
    expect(parsed.ok).toBe(false);
    if (parsed.ok) {
      return;
    }
    const lines = formatRuneTreeError(parsed.error).split("\n");
    expect(lines[0]).toMatch(/\[json\.[a-z-]+\]$/);
    for (const line of lines.slice(1)) {
      expect(line).toMatch(/^ {2}in: .+ \[[a-z.-]+( at .+)?\]$/);
      expect(line).not.toMatch(/see the cause/);
    }
  });

  it("can leave out the chain and add a docs link", () => {
    const error = new Error("[runetree] doc.build: name=a.rtj", {cause: new Error("[runetree] record.build: stave=x")});
    expect(formatRuneTreeError(error, {chain: false})).toBe("Record 'x' does not fit its RuneSet. [record.build]");
    expect(formatRuneTreeError(error, {chain: false, docs: true, docsBaseUrl: "https://example.test/errors"}))
      .toBe("Record 'x' does not fit its RuneSet. [record.build]\n  docs: https://example.test/errors#record-build");
    expect(formatRuneTreeError(error)).toBe("Record 'x' does not fit its RuneSet. [record.build]\n" +
      "  in: Document 'a.rtj' has records that do not fit its RuneSet. [doc.build]");
  });

  it("never throws", () => {
    expect(formatRuneTreeError(undefined)).toBe("undefined");
    expect(formatRuneTreeError(null)).toBe("null");
  });

  it("handles hostile thrown values and error getters without throwing", () => {
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const poisoned = new Error("original");
    Object.defineProperty(poisoned, "cause", {get() {throw new Error("getter failed");}});
    for (const value of [Object.create(null), revoked.proxy, {toString() {throw new Error("conversion failed");}}, poisoned]) {
      expect(typeof formatRuneTreeError(value)).toBe("string");
      expect(typeof explainRuneTreeError(value).message).toBe("string");
    }
    expect(formatRuneTreeError(Object.create(null))).toBe("[unprintable value]");
  });
});
