// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {describe, expect, it} from "vitest";
import {tryCreateRuneSet} from "runetree";
import {composeVocabulary} from "../src/runesets/vocabulary.js";

describe("vocabulary composition parents", () => {
  it("links a child declared under two family runes to both parents, in ascending order", () => {
    // SampleOther (18) is declared before SampleRecord (17), so the linked parents need sorting.
    const runeSet = composeVocabulary({
      fields: [{id: 50, key: "sampleLabel", type: "str"}],
      runes: [
        {id: 18, name: "SampleOther", fields: [50], childIds: [19]},
        {id: 17, name: "SampleRecord", fields: [50], childIds: [19]},
        {id: 19, name: "SampleChild", parentIds: [0], fields: [50]}
      ]
    });
    expect(runeSet.runes.find((rune) => rune.id === 19)?.parentIds).toEqual([17, 18]);
    expect(tryCreateRuneSet(runeSet).ok).toBe(true);
  });
});
