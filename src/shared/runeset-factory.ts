// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {createInfoJD, type RuneSetJD} from "runetree";

/** An empty RuneSet JD with fresh metadata (no runes or fields yet). */
export function createRuneSetJD(name: string): RuneSetJD {
  return {$id: "https://schemas.runetree.dev/rtj/v1/rune-set-schema.json", rtInfo: createInfoJD(name), fields: [], runes: []};
}
