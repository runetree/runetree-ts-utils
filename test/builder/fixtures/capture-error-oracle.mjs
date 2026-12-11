// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Usage: node capture-error-oracle.mjs <module exporting the builder> [out.json]
// Records each case's error (message, code, rule, args and cause chain) or result.
import {writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {builderErrorCases, builderValueCases} from "./builder-error-cases.mjs";

export function describeError(error, depth = 0) {
  if (!(error instanceof Error) || depth > 8) {
    return {value: String(error)};
  }
  const out = {name: error.name, message: error.message};
  if (error.code !== undefined) out.code = error.code;
  if (error.context !== undefined) {
    out.rule = error.context.rule;
    if (error.context.args !== undefined) out.args = {...error.context.args};
    const {rule: _r, args: _a, ...rest} = error.context;
    if (Object.keys(rest).length > 0) out.context = JSON.parse(JSON.stringify(rest));
    out.frozen = Object.isFrozen(error.context) && (error.context.args === undefined || Object.isFrozen(error.context.args));
  }
  if (error.cause !== undefined) out.cause = describeError(error.cause, depth + 1);
  return out;
}

export function runCases(api) {
  const errors = {}, values = {};
  for (const [id, kind, args] of builderErrorCases) {
    try {
      if (kind === "define") api.defineRuneSet(...args);
      else api.compileFieldConstraints(...args);
      errors[id] = {threw: false};
    } catch (error) {
      errors[id] = describeError(error);
    }
  }
  for (const [kind, list] of builderValueCases) {
    values[kind] = kind === "normalize"
      ? list.map((t) => api.normalizeFieldType(t))
      : list.map(([options, type]) => api.compileFieldConstraints(options, type) ?? null);
  }
  return {errors, values};
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const api = await import(pathToFileURL(process.argv[2]).href),
    result = runCases(api), text = JSON.stringify(result, null, 2) + "\n";
  if (process.argv[3]) writeFileSync(process.argv[3], text); else process.stdout.write(text);
}
