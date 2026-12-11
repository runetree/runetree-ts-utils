// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import type {ChildKeys, FieldConstraint, JDPrimitive, RuneFieldTypeMap} from "runetree";
import type {BuilderStructure, RuneRulesShorthand} from "./builder-rules.js";

/** Field type names and aliases accepted by the RuneSet builder. */
export type FieldType =
  | "string" | "str"
  | "number" | "numb" | "float"
  | "boolean" | "bool"
  | "integer" | "int" | "int32"
  | "uint" | "uint32"
  | "safe-int"
  | "enum-int"
  | "date"
  | "uuid" | "uuid-v7"
  | "hex"
  | "base64url"
  | "timestamp-ms"
  | "vec2" | "vec3" | "vec4"
  | "ary-bool" | "ary-num" | "ary-str" | "ary-safe-int"
  | "obj-bool" | "obj-num" | "obj-str" | "obj-safe-int";

/** Type, presence, and validation options for a field in a rune declaration. */
export interface FieldDefinitionOptions {
  type?: FieldType;
  /** Whether an instance must supply the field. Defaults to true when using the RuneSet builder. */
  required?: boolean;
  /** Inclusive lower bound on a numeric value or string length, depending on the field type. */
  min?: number;
  /** Inclusive upper bound on a numeric value or string length, depending on the field type. */
  max?: number;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  enum?: readonly JDPrimitive[] | JDPrimitive[];
  const?: JDPrimitive;
  multipleOf?: number;
  minItems?: number;
  /** Maximum number of array items. Defaults to 64 in the builder. */
  maxItems?: number;
  uniqueItems?: boolean;
  minProperties?: number;
  /** Maximum number of record properties. Defaults to 64 in the builder. */
  maxProperties?: number;
  constraint?: FieldConstraint;
}

/** Declares the fields, properties, and structural rules for one rune. */
export interface RuneDeclaration {
  /** Maps field keys to a shorthand field type or a full set of field options. */
  fields?: Record<string, FieldDefinitionOptions | FieldType>;
  props?: Record<string, JDPrimitive>;
  canContain?: readonly string[] | string[];
  mustBeInside?: readonly string[] | string[];
  parents?: readonly string[] | string[];
  branches?: readonly string[] | string[];
  extends?: readonly string[] | string[];
  /** Builder-only complete structural preset. Explicit structural options must agree. */
  rule?: RuneRulesShorthand;
  minCount?: number;
  maxCount?: number;
  childKeys?: ChildKeys;
  dataInfo?: boolean;
}

/** Declaration shape used to infer the RuneSet model. */
export interface RuneSetDeclaration {
  name: string;
  /** Schema version. Defaults to 1. */
  version?: number;
  /** Language identifier. Defaults to `"en"`. */
  lang?: string;
  /** Maps each rune name to its declaration. */
  runes: Record<string, RuneDeclaration>;
}

/** Input to the name-first builder, with exactly one uniquely named rune per entry. */
export type RuneEntries = ReadonlyArray<Record<string, RuneDeclaration>>;

type KeysOfEntry<Entry> = Entry extends unknown ? keyof Entry : never;
type RuneFromEntry<Entry, Name> = Entry extends Record<Name & string, infer Rune> ? Rune : never;

/**
 * Maps name-first entries to the declaration shape used for type inference.
 *
 * @typeParam Entries - The array of named rune declarations.
 */
export interface DeclarationOfEntries<Entries extends RuneEntries> {
  name: string;
  runes: {
    [Name in KeysOfEntry<Entries[number]> & string]: RuneFromEntry<Entries[number], Name>;
  };
}

// ---------------------------------------------------------------------------------------------
// Type Inference Helpers

type NormalizeFieldAlias<T> =
  T extends "string" ? "str" :
    T extends "number" | "float" ? "numb" :
    T extends "boolean" ? "bool" :
    T extends "integer" | "int" ? "int32" :
    T extends "uint" ? "uint32" :
    T;

type ResolveFieldType<T, Enum> =
  [Enum] extends [never]
    ? (NormalizeFieldAlias<T> extends keyof RuneFieldTypeMap
      ? RuneFieldTypeMap[NormalizeFieldAlias<T>]
      : unknown)
    : (Enum extends ReadonlyArray<infer E> ? E : unknown);

type IsRequired<Field, RequiredByDefault extends boolean> =
  Field extends { required: infer Required }
    ? [Required] extends [true] ? true : false
    : RequiredByDefault;

type ResolveFields<Fields, RequiredByDefault extends boolean> = {
  [K in keyof Fields as IsRequired<Fields[K], RequiredByDefault> extends true ? K : never]:
  ResolveFieldType<
    Fields[K] extends { type: infer T } ? T : Fields[K] extends string ? Fields[K] : "str",
    Fields[K] extends { enum: infer E } ? E : never
  >;
} & {
  [K in keyof Fields as IsRequired<Fields[K], RequiredByDefault> extends true ? never : K]?:
  ResolveFieldType<
    Fields[K] extends { type: infer T } ? T : Fields[K] extends string ? Fields[K] : "str",
    Fields[K] extends { enum: infer E } ? E : never
  >;
};

type UnionToIntersection<U> =
  (U extends unknown ? (k: U) => void : never) extends (k: infer I) => void ? I : never;

type OwnFields<Rune> = Rune extends { fields: infer F } ? F : Record<never, never>;

type InheritedFields<Runes, R extends keyof Runes, RequiredByDefault extends boolean, Depth extends readonly unknown[] = []> =
  Depth["length"] extends 8 ? Record<never, never> :
    ResolveFields<OwnFields<Runes[R]>, RequiredByDefault> & (
      Runes[R] extends { extends: ReadonlyArray<infer Base extends keyof Runes> }
        ? UnionToIntersection<Base extends keyof Runes
          ? InheritedFields<Runes, Base, RequiredByDefault, [...Depth, unknown]> : Record<never, never>>
        : Record<never, never>
    );

type ResolveBranches<Rune> =
  Rune extends { canContain: ReadonlyArray<infer C> } ? (C & string) :
    Rune extends { branches: ReadonlyArray<infer C> } ? (C & string) :
    never;

type DirectParents<Rune> =
  Rune extends { mustBeInside: ReadonlyArray<infer P> } ? (P & string) :
    Rune extends { parents: ReadonlyArray<infer P> } ? (P & string) :
    never;

type SymmetricBranches<Runes, R extends string> =
  ResolveBranches<Runes[R & keyof Runes]> | {
    [C in keyof Runes & string]: R extends DirectParents<Runes[C]> ? C : never;
  }[keyof Runes & string];

type IncomingParents<Runes, R extends string> = {
  [P in keyof Runes & string]: R extends ResolveBranches<Runes[P]> ? P : never
}[keyof Runes & string];

type ExplicitRoot<P, Incoming> = "root" extends P ? true : "0" extends P ? true
: [P | Incoming] extends [never] ? true : false;

type IsRoot<Runes, R extends keyof Runes & string> =
  Runes[R] extends { mustBeInside: ReadonlyArray<infer P> } ? ExplicitRoot<P, IncomingParents<Runes, R>> :
    Runes[R] extends { parents: ReadonlyArray<infer P> } ? ExplicitRoot<P, IncomingParents<Runes, R>> : true;

/**
 * Infers rune names, field types, and structural relationships from a builder declaration.
 *
 * @typeParam D - The builder declaration.
 * @typeParam RequiredByDefault - Whether fields with no explicit presence option are required.
 */
export interface ModelOfDeclaration<D extends RuneSetDeclaration, RequiredByDefault extends boolean = false> {
  runes: {
    [R in keyof D["runes"] & string]: {
      id: number;
      minCount: D["runes"][R] extends {readonly minCount: infer Value extends number} ? Value : BuilderStructure<D["runes"][R]>[0];
      maxCount: D["runes"][R] extends {readonly maxCount: infer Value extends number} ? Value : BuilderStructure<D["runes"][R]>[1];
      childKeys: D["runes"][R] extends {readonly childKeys: infer Value extends ChildKeys} ? Value : BuilderStructure<D["runes"][R]>[2];
      fields: InheritedFields<D["runes"], R, RequiredByDefault>;
      branches: SymmetricBranches<D["runes"], R>;
      root: IsRoot<D["runes"], R>;
    };
  };
}
