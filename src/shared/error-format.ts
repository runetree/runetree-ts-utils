// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {VERSION} from "runetree";

import {RULE_MESSAGES, type RuleArgs} from "./error-catalog.js";

/** Options shared by the RuneTree error formatters. */
export interface RuneTreeErrorFormatOptions {
  /** Include the wrapping errors after the root cause. Default `true`. */
  chain?: boolean;
  /** Add a link to the rule's documentation. Default `false`. */
  docs?: boolean;
  /** Override the rule-documentation base URL. Defaults to the matching package's release documentation. */
  docsBaseUrl?: string;
}

/** One error of a chain, as `explainRuneTreeError` reports it. */
export interface ExplainedErrorLink {
  /** Rule ID, or `undefined` for an error that carries none. */
  rule: string | undefined;
  /** Core error code (`invalid_jd`, ...), or the error class name for a plain error. */
  code: string;
  /** Readable sentence for a known rule; otherwise the original message. */
  message: string;
  /** The error's original message. */
  compact: string;
  path: ReadonlyArray<string | number> | undefined;
  args: RuleArgs;
  /** Link to the rule's documentation, when the error has a rule. */
  docs: string | undefined;
}

/** The root cause of an error chain, with the wrapping errors from innermost to outermost. */
export interface ExplainedError extends ExplainedErrorLink {
  causes: ExplainedErrorLink[];
}

const PREFIX = /^\[runetree\] ([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+)(?: at (.+?))?(?:: (.*))?$/s,
  ARG = /([A-Za-z_$][\w$]*)=("(?:[^"\\]|\\.)*"|\S+)/g,
  MAX_CHAIN = 32,
  SEE_CAUSE = /; see the cause\.$/,
  // Control, line-separator and direction characters, which document text could use to forge or disguise output.
  // eslint-disable-next-line no-control-regex
  UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;

/** One line of output for one error: unsafe characters from document text become \uXXXX escapes. */
function oneLine(text: string): string {
  return text.replace(UNSAFE_TEXT, (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
}

/** Default base URL: core's error page at the release tag matching the installed core. */
export function defaultDocsBaseUrl(): string {
  return `https://github.com/runetree/runetree-ts/blob/v${VERSION}/docs/reference/errors.md`;
}

/** Link to one rule in the error page. The anchor is the rule ID with dots replaced by hyphens. */
export function ruleDocsUrl(rule: string, docsBaseUrl?: string): string {
  const base = docsBaseUrl ?? (rule.startsWith("builder.") || rule === "internal.builder.incomplete"
    ? `https://github.com/runetree/runetree-ts-utils/blob/v${VERSION}/docs/builder.md`
    : defaultDocsBaseUrl());
  return `${base}#${rule.replace(/\./g, "-")}`;
}

/** Readable sentence for a rule, or `undefined` when the catalog has no entry (core newer than utils). */
export function describeRule(rule: string, args: RuleArgs = {}): string | undefined {
  const message = Object.hasOwn(RULE_MESSAGES, rule) ? RULE_MESSAGES[rule] : undefined;
  if (!message) {
    return undefined;
  }
  try {
    return message(args);
  } catch {
    return undefined;
  }
}

function parseArgs(text: string | undefined): Record<string, string | number | boolean> {
  const args: Record<string, string | number | boolean> = {};
  for (const [, name, raw] of (text ?? "").matchAll(ARG)) {
    if (name === undefined || raw === undefined) {
      continue;
    }
    let value: string | number | boolean = raw;
    if (raw.startsWith("\"")) {
      try {
        value = <string>JSON.parse(raw);
      } catch {
        value = raw;
      }
    } else if (raw === "true" || raw === "false") {
      value = raw === "true";
    } else if (/^-?\d+(?:\.\d+)?$/.test(raw)) {
      value = Number(raw);
    }
    args[name] = value;
  }
  return args;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" ? <Record<string, unknown>>value : undefined;
}

function link(error: unknown, options: RuneTreeErrorFormatOptions): ExplainedErrorLink {
  if (!(error instanceof Error)) {
    const text = typeof error === "string" ? error : String(error);
    return {rule: undefined, code: typeof error, message: text, compact: text, path: undefined, args: {}, docs: undefined};
  }
  const context = record((<{context?: unknown}>error).context),
    contextRule = typeof context?.["rule"] === "string" ? context["rule"] : undefined,
    parsed = PREFIX.exec(error.message),
    rule = contextRule ?? parsed?.[1],
    args: RuleArgs = record(context?.["args"]) ? <RuleArgs>context?.["args"] : parseArgs(parsed?.[3]),
    path = Array.isArray(context?.["path"]) ? <ReadonlyArray<string | number>>context["path"] : parsed?.[2]?.split("."),
    rawCode = (<{code?: unknown}>error).code,
    code = typeof rawCode === "string" ? rawCode : error.name,
    sentence = rule === undefined ? undefined : describeRule(rule, args);
  return {
    rule,
    code,
    path,
    args,
    // The chain is reported alongside, so a pointer to "the cause" adds nothing here.
    message: sentence?.replace(SEE_CAUSE, ".") ?? error.message,
    compact: error.message,
    docs: rule === undefined ? undefined : ruleDocsUrl(rule, options.docsBaseUrl)
  };
}

/** Structured view of a RuneTree error chain for UIs and logs. Never throws; any value is accepted. */
function explain(error: unknown, options: RuneTreeErrorFormatOptions): ExplainedError {
  const chain: ExplainedErrorLink[] = [], seen = new Set<unknown>();
  let current: unknown = error;
  do {
    seen.add(current);
    chain.push(link(current, options));
    current = current instanceof Error ? current.cause : undefined;
  } while (current !== undefined && !seen.has(current) && chain.length < MAX_CHAIN);
  const [root, ...causes] = chain.reverse();
  return {...<ExplainedErrorLink>root, causes};
}

function fallback(error: unknown): ExplainedError {
  let message: string;
  try {
    message = String(error);
  } catch {
    message = "[unprintable value]";
  }
  return {rule: undefined, code: typeof error, message, compact: message, path: undefined, args: {}, docs: undefined, causes: []};
}

/** Structured view of an error, including values with throwing getters or string conversion. */
export function explainRuneTreeError(error: unknown, options: RuneTreeErrorFormatOptions = {}): ExplainedError {
  try {
    return explain(error, options);
  } catch {
    return fallback(error);
  }
}

function line(entry: ExplainedErrorLink): string {
  const where = entry.path && entry.path.length > 0 ? ` at ${entry.path.join(".")}` : "";
  return entry.rule === undefined ? entry.message : oneLine(`${entry.message} [${entry.rule}${where}]`);
}

/**
 * Readable text for any RuneTree error: the root cause first, then each wrapping error on its own line.
 * Unknown rules fall back to core's compact message. Never throws; any value is accepted.
 */
function format(error: unknown, options: RuneTreeErrorFormatOptions): string {
  const explained = explainRuneTreeError(error, options), chain = options.chain ?? true,
    lines = [line(explained)];
  if (options.docs && explained.docs !== undefined) {
    lines.push(`  docs: ${explained.docs}`);
  }
  if (chain) {
    for (const cause of explained.causes) {
      lines.push(`  in: ${line(cause)}`);
    }
  }
  return lines.join("\n");
}

/** Readable error text. Falls back safely when inspecting an arbitrary thrown value fails. */
export function formatRuneTreeError(error: unknown, options: RuneTreeErrorFormatOptions = {}): string {
  try {
    return format(error, options);
  } catch {
    return fallback(error).message;
  }
}
