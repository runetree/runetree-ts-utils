// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Documentation/presentation presets only; production contracts use the three properties.
export const structuralPresets = [
  {name: 'Rune', minCount: 0, maxCount: 0, childKeys: 'named'},
  {name: 'Required Rune', minCount: 1, maxCount: 0, childKeys: 'named'},
  {name: 'Single Rune', minCount: 0, maxCount: 1, childKeys: 'named'},
  {name: 'Required Single Rune', minCount: 1, maxCount: 1, childKeys: 'named'},
  {name: 'List Rune', minCount: 0, maxCount: 0, childKeys: 'indexed'},
  {name: 'Required List Rune', minCount: 1, maxCount: 0, childKeys: 'indexed'},
  {name: 'Single List Rune', minCount: 0, maxCount: 1, childKeys: 'indexed'},
  {name: 'Required Single List Rune', minCount: 1, maxCount: 1, childKeys: 'indexed'}
];
export const structuralOptions = ({minCount, maxCount, childKeys}) => ({minCount, maxCount, childKeys});
