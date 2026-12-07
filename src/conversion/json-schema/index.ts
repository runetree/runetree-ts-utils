// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {ContractError} from "../../shared/error.js";
import {convertInput, MAX_DEPTH, type ConversionResult} from "../shared/convert.js";
import {parseStrictJson, type ParseTextOptions} from "../shared/strict-json.js";

export {ContractError} from "../../shared/error.js";
export type {ConversionResult} from "../shared/convert.js";
export type {ParseTextOptions} from "../shared/strict-json.js";

interface MetaSchemaValidator {
  validateSchema(schema: unknown): unknown;
  errorsText(errors?: unknown): string;
  errors?: unknown;
}

/**
 * Choose the Ajv class for the schema dialect; loaded lazily so Ajv stays out of other bundles.
 * Only the dialect's meta-schema (trusted, shipped with Ajv) is ever compiled. The input schema is checked
 * against it as data and never compiled, so its `pattern`, `format` and other keywords never run as code.
 */
async function createValidator(dialect: unknown): Promise<MetaSchemaValidator> {
  const options = {allErrors: false, strict: false, validateFormats: false};
  if (typeof dialect === "string" && dialect.includes("2020-12")) {
    return new (await import("ajv/dist/2020.js")).Ajv2020(options);
  }
  if (typeof dialect === "string" && dialect.includes("2019-09")) {
    return new (await import("ajv/dist/2019.js")).Ajv2019(options);
  }
  return new (await import("ajv")).Ajv(options);
}

async function checkAgainstMetaSchema(schema: Record<string, unknown>): Promise<void> {
  const validator = await createValidator(schema["$schema"]);
  let valid: unknown;
  try {
    valid = validator.validateSchema(schema);
  } catch (cause) {
    const dialect = typeof schema["$schema"] === "string" ? schema["$schema"].slice(0, 200) : "(none)";
    throw new ContractError("UNSUPPORTED", `Cannot check JSON Schema dialect ${dialect}.`, {cause});
  }
  if (!valid) {
    throw new ContractError("MALFORMED", "Invalid JSON Schema: " + validator.errorsText(validator.errors));
  }
}

/**
 * Convert a parsed JSON Schema into a RuneSet describing its structure, with warnings for what is not carried.
 * Throws ContractError. Requires the optional Ajv 8 peer.
 */
export const convertJsonSchemaToRuneSet = (input: unknown): Promise<ConversionResult> =>
  convertInput(input, "schema", checkAgainstMetaSchema);

/** Parse untrusted JSON Schema text (size, depth and duplicate names checked), then convert it. */
export const parseJsonSchemaToRuneSet = async (text: string, options?: ParseTextOptions): Promise<ConversionResult> =>
  convertJsonSchemaToRuneSet(parseStrictJson(text, MAX_DEPTH, options));
