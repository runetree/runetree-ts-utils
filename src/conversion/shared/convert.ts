// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

/* eslint-disable max-lines-per-function, complexity --
   The converter is one closure over shared name, field and rune state; splitting it is a later cleanup. */

import {DEFAULT_PROCESSING_LIMITS, RUNESET_LIMITS, tryCreateRuneSet, type FieldConstraint, type RuneFieldJD,
  type RuneFieldType, type RuneJD, type RuneSetJD} from "runetree";
import {ContractError} from "../../shared/error.js";
import {explainRuneTreeError} from "../../shared/error-format.js";
import {createRuneSetJD} from "../../shared/runeset-factory.js";

const RESERVED_NAMES = ["$id", "rtRootBase", "stave", "rune", "branches", "rtInfo", "__proto__", "constructor", "prototype"],
  RESERVED_PREFIX = "rtIdx",
  FIRST_FIELD_ID = 2,
  MAX_NAME_LENGTH = 64,
  /** Deepest nesting accepted in text or object input. */
  MAX_DEPTH = 64,
  /** Most JSON values visited in object input, counting shared references once per path. Matches core. */
  MAX_INPUT_NODES = DEFAULT_PROCESSING_LIMITS.maxValueNodes;

export {MAX_DEPTH};

export type ConversionMode = "json" | "schema";
export interface ConversionResult {
  /** The validated RuneSet (normalized by runetree), ready for `tryCreateRuneTree` or the editor. */
  runeSet: RuneSetJD;
  warnings: string[];
  preview: string;
}
interface Shape {
  type: string;
  fields?: Record<string, Shape>;
  required?: Set<string>;
  element?: Shape | undefined;
  variants?: Shape[];
  format?: string;
  constraint?: FieldConstraint;
}
type Schema = Record<string, unknown>;
const record = (value: unknown): value is Schema => value !== null && typeof value === "object" && !Array.isArray(value),
  isPrimitive = (value: unknown): value is string | number | boolean =>
    typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)),

  /** Keywords carried into FieldConstraint, by the Shape type that can hold them. */
  preservedByType: Record<string, readonly string[]> = {
    string: ["minLength", "maxLength", "enum", "const"],
    integer: ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "enum", "const"],
    number: ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "enum", "const"],
    array: ["minItems", "maxItems", "uniqueItems"]
  },
  constraintKeywords = ["enum", "const", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum",
    "multipleOf", "pattern", "minLength", "maxLength", "minItems", "maxItems", "uniqueItems",
    "additionalProperties", "minProperties", "maxProperties", "dependencies", "dependentRequired", "contains",
    "unevaluatedProperties", "unevaluatedItems"];

/**
 * Walk object input once before any other work: bounded depth, bounded total visits and no cycles. A value
 * reached through several references counts once per path, so a small object graph that would expand
 * exponentially stops at the visit limit instead of running.
 */
function measureInput(input: unknown): void {
  let visits = 0;
  const ancestors = new Set<unknown>(),
    visit = (value: unknown, depth: number): void => {
      visits += 1;
      if (visits > MAX_INPUT_NODES) {
        throw new ContractError("LIMIT", `Input exceeds ${MAX_INPUT_NODES} values (shared references count per path).`);
      }
      if (value === null || typeof value !== "object") {
        return;
      }
      if (depth >= MAX_DEPTH) {
        throw new ContractError("LIMIT", `Input nesting exceeds ${MAX_DEPTH} levels.`);
      }
      if (ancestors.has(value)) {
        throw new ContractError("MALFORMED", "Input contains a cycle.");
      }
      ancestors.add(value);
      for (const entry of Array.isArray(value) ? value : Object.values(value)) {
        visit(entry, depth + 1);
      }
      ancestors.delete(value);
    };
  visit(input, 0);
}

/** Deliberately describes structure, not a lossless JSON Schema validator. */
export async function convertInput(input: unknown, mode: ConversionMode,
  validateSchema?: (schema: Schema) => Promise<void>): Promise<ConversionResult> {
  const warnings = new Set<string>(),
    fields: RuneFieldJD[] = [],
    runes: RuneJD[] = [],
    runeBySignature = new Map<string, RuneJD>(),
    fieldBySignature = new Map<string, RuneFieldJD>(),
    /** Field key -> `rune.property` it came from, for error messages. */
    fieldSources = new Map<string, string>(),
    runeNames = new Set<string>(),
    fieldKeys = new Set<string>(),
    // A schema object reached through several $refs converts once; its Shape is shared, never mutated.
    schemaShapes = new Map<Schema, Shape>(),
    signatures = new WeakMap<Shape, string>(),
    longSignatures = new Map<string, number>();

  /** Short id for a long signature text, stable within one conversion. */
  function signatureIds(text: string): number {
    let id = longSignatures.get(text);
    if (id === undefined) {
      id = longSignatures.size;
      longSignatures.set(text, id);
    }
    return id;
  }

  function key(name: string, used: Set<string>, minimum: number): string {
    let base = name.replace(/[^A-Za-z0-9_$-]/g, "_");
    if (!/^[A-Za-z_$]/.test(base)) {
      base = "_" + base;
    }
    base = base.slice(0, MAX_NAME_LENGTH - 4).replace(/-$/, "_").padEnd(minimum, "_");
    if (RESERVED_NAMES.includes(base) || base.startsWith(RESERVED_PREFIX)) {
      base = "field_" + base;
    }
    let result = base,
      suffix = 2;
    while (used.has(result)) {
      result = base.slice(0, MAX_NAME_LENGTH - 8) + "_" + suffix;
      suffix += 1;
    }
    used.add(result);
    if (result !== name) {
      warnings.add(`Name '${name}' becomes '${result}' to satisfy RuneTree naming rules or avoid a collision.`);
    }
    return result;
  }

  function merge(shapes: Shape[], path: string): Shape {
    const useful = shapes.filter((shape) => shape.type !== "null");
    if (useful.length !== shapes.length) {
      warnings.add(`Null values at ${path} are ignored; RuneTree has no null field type.`);
    }
    const first = useful[0];
    if (!first) {
      throw new ContractError("INVALID_VALUE",
        `Cannot infer a type at ${path}: only null values or an empty array. Supply a schema.`);
    }
    const types = new Set(useful.map((shape) => shape.type));
    if ([...types].every((type) => type === "integer" || type === "number")) {
      return {type: types.has("number") ? "number" : "integer"};
    }
    if (types.size !== 1) {
      throw new ContractError("UNSUPPORTED", `Mixed types at ${path} cannot be represented by a single RuneTree field.`);
    }
    if (first.type === "object") {
      const merged: Record<string, Shape> = Object.create(null),
        names = new Set(useful.flatMap((shape) => Object.keys(shape.fields ?? {})));
      for (const name of names) {
        const values = useful.flatMap((shape) => {
          const own = shape.fields,
            field = own && Object.hasOwn(own, name) ? own[name] : undefined;
          return field === undefined ? [] : [field];
        });
        merged[name] = merge(values, `${path}.${name}`);
      }
      const required = new Set([...names].filter((name) =>
        useful.every((shape) => shape.required?.has(name))));
      return {type: "object", fields: merged, required};
    }
    if (first.type === "array") {
      const elements = useful.flatMap((shape) => (shape.element ? [shape.element] : []));
      return {type: "array", element: merge(elements, path + "[]")};
    }
    return first;
  }

  function infer(value: unknown, path: string, depth = 0, asField = false): Shape {
    if (depth > MAX_DEPTH) {
      throw new ContractError("LIMIT", `Input nesting exceeds ${MAX_DEPTH} levels at ${path}.`);
    }
    if (value === null || value === undefined) {
      return {type: "null"};
    }
    if (Array.isArray(value)) {
      if (value.length && value.every(record)) {
        return {type: "array", variants: value.map((entry) => infer(entry, path + "[]", depth + 1))};
      }
      const present = value.filter((entry) => entry !== null && entry !== undefined);
      if (present.some((entry) => typeof entry === "object") || new Set(present.map((entry) => typeof entry)).size > 1) {
        return {type: "array",
          variants: value.map((entry) => (record(entry) ? infer(entry, path + "[]", depth + 1) :
            {type: "object",
              fields: {value: infer(entry, path + "[].value", depth + 1, true)},
              required: new Set(["value"])}))};
      }
      const element = value.length ? merge(value.map((entry) => infer(entry, path + "[]", depth + 1)), path + "[]") : undefined;
      return {type: "array", element};
    }
    if (record(value)) {
      const values = Object.values(value);
      if (asField && values.length && values.every((entry) =>
        typeof entry === "string" || typeof entry === "number" || typeof entry === "boolean") &&
        new Set(values.map((entry) => typeof entry)).size === 1) {
        return {type: "record", element: merge(values.map((entry) => infer(entry, path, depth + 1)), path)};
      }
      const shapes: Record<string, Shape> = Object.create(null);
      for (const [name, entry] of Object.entries(value)) {
        shapes[name] = infer(entry, path + "." + name, depth + 1, true);
      }
      // A sample states every key it contains, so every key is required for that sample.
      return {type: "object", fields: shapes, required: new Set(Object.keys(shapes))};
    }
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new ContractError("INVALID_VALUE", `Non-finite number at ${path}.`);
    }
    if (typeof value === "number") {
      return {type: Number.isInteger(value) ? "integer" : "number"};
    }
    return {type: typeof value};
  }

  /** Copy the keywords this Shape type can hold into a FieldConstraint, warning about the rest. */
  function schemaConstraint(value: Schema, type: string, path: string): FieldConstraint | undefined {
    const keep = preservedByType[type] ?? [],
      constraint: Record<string, unknown> = {};
    for (const keyword of constraintKeywords) {
      if (!Object.hasOwn(value, keyword)) {
        continue;
      }
      const entry = value[keyword];
      if (!keep.includes(keyword)) {
        warnings.add(`Schema constraint '${keyword}' at ${path} is not preserved in the RuneSet.`);
      } else if (keyword === "enum" ? !Array.isArray(entry) || !entry.every(isPrimitive) : keyword === "const" && !isPrimitive(entry)) {
        warnings.add(`Schema '${keyword}' at ${path} holds non-primitive values and is not preserved in the RuneSet.`);
      } else {
        constraint[keyword] = entry;
      }
    }
    return Object.keys(constraint).length ? <FieldConstraint>constraint : undefined;
  }

  function fromSchema(value: unknown, path: string, stack = new Set<unknown>()): Shape {
    if (stack.size > MAX_DEPTH) {
      throw new ContractError("LIMIT", `Schema nesting exceeds ${MAX_DEPTH} levels at ${path}.`);
    }
    if (!record(value)) {
      throw new ContractError("UNSUPPORTED",
        `Unconstrained or boolean schema at ${path} needs an explicit type for RuneSet conversion.`);
    }
    const known = schemaShapes.get(value);
    if (known) {
      return known;
    }
    if (stack.has(value)) {
      throw new ContractError("UNSUPPORTED", `Recursive schema at ${path} is not supported yet.`);
    }
    const next = new Set(stack).add(value),
      describe = (): Shape => {
        if (typeof value["$ref"] === "string") {
          const ref = value["$ref"];
          if (ref !== "#" && !ref.startsWith("#/")) {
            throw new ContractError("UNSUPPORTED", `Only local JSON Pointer references are supported: ${ref.slice(0, 200)}.`);
          }
          let target: unknown = input;
          for (const part of ref === "#" ? [] : ref.slice(2).split("/")) {
            let decoded: string;
            try {
              decoded = decodeURIComponent(part).replace(/~1/g, "/").replace(/~0/g, "~");
            } catch (cause) {
              throw new ContractError("MALFORMED", `Malformed reference ${ref.slice(0, 200)} at ${path}.`, {cause});
            }
            target = (record(target) || Array.isArray(target)) && Object.hasOwn(target, decoded) ?
              (<Record<string, unknown>>target)[decoded] : undefined;
          }
          if (target === undefined) {
            throw new ContractError("MALFORMED", `Unresolved reference ${ref.slice(0, 200)} at ${path}.`);
          }
          if (Object.keys(value).some((name) => name !== "$ref" && name !== "description" && name !== "title")) {
            throw new ContractError("UNSUPPORTED", `Schema reference siblings at ${path} need explicit handling before conversion.`);
          }
          return fromSchema(target, path, next);
        }
        for (const keyword of ["oneOf", "anyOf", "allOf", "not", "if", "then", "else", "patternProperties", "prefixItems",
          "dependentSchemas", "$dynamicRef", "$recursiveRef"]) {
          if (Object.hasOwn(value, keyword)) {
            throw new ContractError("UNSUPPORTED", `Schema keyword '${keyword}' at ${path} is not supported by this converter yet.`);
          }
        }
        let type = value["type"];
        if (Array.isArray(type)) {
          throw new ContractError("UNSUPPORTED", `Union types at ${path} are not supported yet.`);
        }
        if (type === undefined && value["properties"]) {
          type = "object";
        }
        if (type === undefined && value["items"]) {
          type = "array";
        }
        if (type === "object") {
          const shapes: Record<string, Shape> = Object.create(null),
            properties = value["properties"],
            required = value["required"];
          if (properties !== undefined && !record(properties)) {
            throw new ContractError("MALFORMED", `Invalid properties at ${path}.`);
          }
          for (const [name, schema] of Object.entries(properties ?? {})) {
            shapes[name] = fromSchema(schema, path + "." + name, next);
          }
          schemaConstraint(value, "object", path);
          return {type,
            fields: shapes,
            required: new Set(
              (Array.isArray(required) ? required : []).filter((name): name is string =>
                typeof name === "string" && Object.hasOwn(shapes, name)))};
        }
        if (type === "array") {
          const element = fromSchema(value["items"], path + "[]", next),
            constraint = element.type === "object" ? undefined : schemaConstraint(value, "array", path);
          if (element.type !== "object" && (element.constraint || element.format)) {
            warnings.add(`Constraints on the items of the array at ${path} are not preserved in the RuneSet.`);
          }
          if (element.type === "object") {
            schemaConstraint(value, "object", path);
          }
          return {type, element, ...(constraint ? {constraint} : {})};
        }
        if (typeof type !== "string" || !["string", "boolean", "integer", "number"].includes(type)) {
          throw new ContractError("UNSUPPORTED", `Missing or unsupported type at ${path}.`);
        }
        if (type === "string" && (value["format"] === "uuid-v7" || (value["format"] === "uuid" && value["pattern"] !== undefined))) {
          throw new ContractError("UNSUPPORTED", `Restricted UUID schema at ${path} cannot be imported exactly.`);
        }
        const constraint = schemaConstraint(value, type, path),
          format = typeof value["format"] === "string" ? value["format"] : undefined;
        if (format && !(type === "string" && (format === "date" || format === "uuid"))) {
          warnings.add(`Schema format '${format}' at ${path} is not preserved in the RuneSet.`);
        }
        return {type,
          ...(constraint ? {constraint} : {}),
          ...(type === "string" && (format === "date" || format === "uuid") ? {format} : {})};
      },
      shape = describe();
    schemaShapes.set(value, shape);
    return shape;
  }

  /** Structural identity of a Shape. Cached, and nested signatures are hashed so the text stays short. */
  function signature(shape: Shape): string {
    const known = signatures.get(shape);
    if (known !== undefined) {
      return known;
    }
    let text: string;
    if (shape.type === "object") {
      text = JSON.stringify(Object.entries(shape.fields ?? {}).sort(([a], [b]) => a.localeCompare(b))
        .map(([name, field]) => [name, signature(field), shape.required?.has(name) === true]));
    } else if (shape.variants) {
      text = shape.type + JSON.stringify([...new Set(shape.variants.map(signature))].sort());
    } else {
      text = shape.type + JSON.stringify([shape.format ?? null, shape.constraint ?? null]) +
        (shape.element ? "(" + signature(shape.element) + ")" : "");
    }
    const result = text.length > 128 ? "#" + signatureIds(text) : text;
    signatures.set(shape, result);
    return result;
  }

  const formatTypes: Record<string, RuneFieldType> = {date: "date", uuid: "uuid"},
    scalarTypes: Record<string, RuneFieldType> = {string: "str", boolean: "bool", number: "numb"},
    arrayTypes: Record<string, RuneFieldType> =
      {string: "ary-str", boolean: "ary-bool", integer: "ary-safe-int", number: "ary-num"},
    recordTypes: Record<string, RuneFieldType> =
      {string: "obj-str", boolean: "obj-bool", integer: "obj-safe-int", number: "obj-num"};

  /** Pick the narrowest RuneFieldType a schema can state for an integer; samples cannot state a range. */
  function integerType(constraint: FieldConstraint | undefined): RuneFieldType {
    if (constraint?.enum?.length && constraint.enum.every(Number.isInteger)) {
      return "enum-int";
    }
    const {minimum, maximum} = constraint ?? {};
    if (minimum !== undefined && maximum !== undefined) {
      if (minimum >= -2147483648 && maximum <= 2147483647) {
        return "int32";
      }
      if (minimum >= 0 && maximum <= 0xffffffff) {
        return "uint32";
      }
    }
    return "safe-int";
  }

  function fieldFor(shape: Shape, fieldName: string): {type: RuneFieldType; constraint?: FieldConstraint} {
    let type: RuneFieldType | undefined,
      constraint = shape.constraint;
    if (shape.type === "integer") {
      type = integerType(constraint);
      if (type !== "enum-int" && constraint?.multipleOf === 1 && Object.keys(constraint).length === 1) {
        constraint = undefined;
      }
    } else if (shape.type === "string") {
      type = formatTypes[shape.format ?? ""] ?? "str";
      if (type !== "str" && constraint) {
        const {enum: choices, const: fixed} = constraint;
        constraint = choices || fixed !== undefined ? {...(choices ? {enum: choices} : {}),
          ...(fixed !== undefined ? {const: fixed} : {})} : undefined;
      }
    } else if (shape.type === "array") {
      type = arrayTypes[shape.element?.type ?? ""];
    } else if (shape.type === "record") {
      type = recordTypes[shape.element?.type ?? ""];
    } else {
      type = scalarTypes[shape.type];
    }
    if (!type) {
      throw new ContractError("UNSUPPORTED",
        `Cannot represent '${fieldName}': empty or nested arrays and mixed types need a schema or restructuring.`);
    }
    return {type, ...(constraint ? {constraint} : {})};
  }

  function add(shape: Shape, name: string, parent?: RuneJD): void {
    if (shape.variants) {
      shape.variants.forEach((variant) => add(variant, name, parent)); return;
    }
    if (shape.type === "array" && shape.element?.type === "object") {
      add(shape.element, name, parent); return;
    }
    if (shape.type !== "object") {
      throw new ContractError("INVALID_VALUE", "The root must be an object or an array of objects.");
    }
    const sig = signature(shape);
    let rune = runeBySignature.get(sig);
    if (!rune) {
      if (runes.length >= RUNESET_LIMITS.maxRunes) {
        throw new ContractError("LIMIT", `Conversion exceeds the limit of ${RUNESET_LIMITS.maxRunes} runes. No content was imported.`);
      }
      rune = {id: runes.length + 1, name: key(name, runeNames, 3), parentIds: [], childIds: [], fields: []};
      runes.push(rune);
      runeBySignature.set(sig, rune);
      for (const [fieldName, field] of Object.entries(shape.fields ?? {})) {
        if (field.type === "object" || field.variants || field.type === "array" && field.element?.type === "object") {
          add(field, fieldName, rune);
          continue;
        }
        if (field.type === "null") {
          warnings.add(`Null/undefined-only attribute '${fieldName}' was omitted; its type cannot be inferred.`); continue;
        }
        const {type, constraint} = fieldFor(field, fieldName),
          required = shape.required?.has(fieldName) === true,
          fieldSig = JSON.stringify([fieldName, type, constraint ?? null]);
        let existing = fieldBySignature.get(fieldSig);
        if (existing) {
          // One field serves every rune that shares it, so it is only required if every rune requires it.
          if (!required) {
            delete existing.required;
          }
        } else {
          if (fields.length + FIRST_FIELD_ID >= RUNESET_LIMITS.fieldIdSlots) {
            throw new ContractError("LIMIT",
              `Conversion exceeds the limit of ${RUNESET_LIMITS.maxFields} fields. No content was imported.`);
          }
          existing = {id: fields.length + FIRST_FIELD_ID,
            key: key(fieldName, fieldKeys, 2),
            type,
            ...(required ? {required: true} : {}),
            ...(constraint ? {constraint} : {})};
          fields.push(existing);
          fieldSources.set(existing.key, `${rune.name}.${fieldName}`);
          fieldBySignature.set(fieldSig, existing);
        }
        rune.fields?.push(existing.id);
      }
    }
    const parentId = parent?.id ?? 0;
    if (!rune.parentIds?.includes(parentId)) {
      rune.parentIds?.push(parentId);
    }
    if (parent && !parent.childIds?.includes(rune.id)) {
      parent.childIds?.push(rune.id);
    }
  }

  measureInput(input);
  if (mode === "schema") {
    if (!record(input)) {
      throw new ContractError("MALFORMED", "Paste a JSON Schema document with an explicit object or array type.");
    }
    if (!validateSchema) {
      throw new ContractError("INVALID_VALUE", "JSON Schema validation is required.");
    }
    await validateSchema(input);
    add(fromSchema(input, "$root"), "root");
  } else if (Array.isArray(input) && input.length && input.every(record)) {
    input.forEach((value, index) => add(infer(value, `$root[${index}]`), "entry"));
  } else {
    const shape = infer(record(input) ? input : {value: input}, "$root"),
      entries = Object.entries(shape.fields ?? {}),
      hasFields = entries.some(([, field]) => field.type !== "object" && !field.variants &&
          !(field.type === "array" && field.element?.type === "object") && field.type !== "null");
    if (hasFields) {
      add(shape, "rootData");
    } else {
      for (const [name, field] of entries) {
        if (field.type === "null") {
          warnings.add(`Null/undefined-only attribute '${name}' was omitted; its type cannot be inferred.`);
        } else {
          add(field, name);
        }
      }
    }
  }
  const draft = createRuneSetJD("converted_runeset");
  draft.fields = fields;
  draft.runes = runes;
  const built = tryCreateRuneSet(draft);
  if (!built.ok) {
    // Core rejects contradictory constraints (for example minLength above maxLength). The root cause's rule
    // arguments name the field; map it back to the source property.
    const root = explainRuneTreeError(built.error), detail = root.message,
      source = typeof root.args["key"] === "string" ? root.args["key"] : undefined;
    throw new ContractError("INVALID_VALUE", source && fieldSources.has(source)
      ? `Source property '${fieldSources.get(source)}' cannot become a RuneTree field: ${detail}`
      : "The converted RuneSet is not valid: " + detail, {cause: built.error});
  }
  const runeSet = built.value.toRTJ();
  warnings.add("RuneTree strings and collections have processing limits; this RuneSet may not accept every original value.");
  warnings.add("Structures outside RuneTree field value shapes become rune links; " +
    "property aliases and object/array cardinality are not preserved.");
  return {runeSet, warnings: [...warnings], preview: JSON.stringify(runeSet, null, 2)};
}

