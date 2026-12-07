// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {convertInput, MAX_DEPTH, type ConversionResult} from "../shared/convert.js";
import {parseStrictJson, type ParseTextOptions} from "../shared/strict-json.js";

export {ContractError} from "../../shared/error.js";
export type {ConversionResult} from "../shared/convert.js";
export type {ParseTextOptions} from "../shared/strict-json.js";

/** Infer a RuneSet from a sample value. Throws ContractError. */
export const inferRuneSetFromJson = (input: unknown): Promise<ConversionResult> => convertInput(input, "json");

/** Parse untrusted JSON text (size, depth and duplicate names checked), then infer a RuneSet from it. */
export const parseJsonToRuneSet = async (text: string, options?: ParseTextOptions): Promise<ConversionResult> =>
  inferRuneSetFromJson(parseStrictJson(text, MAX_DEPTH, options));
