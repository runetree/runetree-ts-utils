// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Code-first shorthand RuneSet builder ("runetree-utils/builder"). Moved out of the `runetree` core in
// 0.9.5-beta.1; behavior, errors and inferred types are unchanged. Depends only on `runetree`.

export {defineRuneSet, normalizeFieldType, compileFieldConstraints} from "./builder.js";
export type {RuneRulesShorthand} from "./builder-rules.js";
export type {
  FieldType,
  FieldDefinitionOptions,
  RuneDeclaration,
  RuneEntries,
  DeclarationOfEntries,
  RuneSetDeclaration,
  ModelOfDeclaration
} from "./builder-interfaces.js";
