// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Boundary check of one detached record of an expected Rune, including every branch below it. Every record
// rule (fields, metadata, child Runes, keys, counts, sibling staves) comes from core's per-record checks,
// IRune.validateData and IRune.validateStruct, run on each node with its parent as IRuneData.isValid() does.
// This entry only reads the caller's value into clean records, walks them, and reports where a check failed.

import {resultError, resultOk, RuneTreeError, RuneTreeErrorCode, type ErrorArgs, type IRune,
  type JDValue, type Result, type RuneDataJD} from "runetree";
import {isNativeDefinition} from "runetree/extend";
import {ContractError} from "../shared/error.js";
import {ruleError} from "../builder/builder-helpers.js";

export {ContractError} from "../shared/error.js";

type Path = Array<string | number>;
type ErrorCode = typeof RuneTreeErrorCode[keyof typeof RuneTreeErrorCode];

/** Members that are record structure rather than field values. */
const STRUCTURE_KEYS = new Set(["rune", "stave", "rtInfo", "branches"]),
  /** Check-only stave for a top record that brings no stave of its own. */
  TOP_STAVE = "message",
  /** Check-only stave of the stand-in parent of a top record whose Rune requires a parent. */
  PARENT_STAVE = "boundaryParent",
  OPERATION = "validateRune",
  {defineProperty, getOwnPropertyDescriptor, getPrototypeOf, keys: objectKeys} = Object,
  {isArray} = Array;

/** Thrown for a failure of the caller's value; carries the rule ID, arguments and path. */
class BoundaryFailure extends Error {
  constructor(readonly failure: RuneTreeError) {
    super(failure.message);
  }
}

function fail(code: ErrorCode, rule: string, args: ErrorArgs | undefined, path: Path, cause?: unknown): never {
  throw new BoundaryFailure(ruleError(code, rule, args, {jdType: "RuneBoundary", operation: OPERATION, path}, cause));
}

/**
 * Sets an own member. Plain assignment of a member named `__proto__` (an ordinary own member of parsed JSON)
 * would change the copy's prototype instead, and the member would never reach core's checks.
 */
function setOwn(target: Record<string, unknown>, key: string, value: unknown): void {
  defineProperty(target, key, {value, enumerable: true, writable: true, configurable: true});
}

/** Own data members of a plain object; anything else is not a record. `path` is built only on failure. */
function readRecord(value: unknown, path: () => Path): Record<string, unknown> {
  if (value === null || typeof value !== "object" || isArray(value)) {
    fail(RuneTreeErrorCode.INVALID_JD, "record.shape", undefined, path());
  }
  const prototype: unknown = getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    fail(RuneTreeErrorCode.INVALID_JD, "record.shape", undefined, path());
  }
  const record: Record<string, unknown> = {};
  for (const key of objectKeys(value)) {
    const descriptor = getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor)) {
      fail(RuneTreeErrorCode.INVALID_JD, "record.shape", undefined, path());
    }
    setOwn(record, key, descriptor.value);
  }
  return record;
}

/** Copy of a value core has accepted as ordinary JSON data, sharing nothing with the input. */
function copyJson(value: JDValue): JDValue {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (isArray(value)) {
    return value.map((entry) => copyJson(entry));
  }
  const copy: Record<string, JDValue> = {};
  for (const key of objectKeys(value)) {
    setOwn(copy, key, copyJson(<JDValue>(<Record<string, JDValue>>value)[key]));
  }
  return copy;
}

interface Node {
  /** The clean record handed to core and, after the checks, returned. */
  record: RuneDataJD;
  /** Branches still to read, from the caller's value. */
  rawBranches: unknown;
  /** Parent node and this node's index in its branches; the path is built from them only when a check fails. */
  parent?: Node;
  index?: number;
}

/** Path of a node in core's array style: [] for the top record, then "branches", index per level. */
function pathOf(node: Node | undefined): Path {
  const path: Path = [];
  for (let at = node; at?.parent && at.index !== undefined; at = at.parent) {
    path.unshift("branches", at.index);
  }
  return path;
}

/** Fields, identity and metadata of one read caller record, as a clean record (branches added later). */
function readNode(source: Record<string, unknown>, rune: number, stave: unknown, path: () => Path,
  at: {parent?: Node; index?: number}): Node {
  const record = <RuneDataJD><unknown>{rune, stave};
  for (const key of objectKeys(source)) {
    if (!STRUCTURE_KEYS.has(key)) {
      setOwn(record, key, source[key]);
    }
  }
  if (source["rtInfo"] !== undefined) {
    record.rtInfo = <NonNullable<RuneDataJD["rtInfo"]>>source["rtInfo"];
  }
  if (source["branches"] !== undefined && !isArray(source["branches"])) {
    fail(RuneTreeErrorCode.INVALID_JD, "record.branches.array", undefined, path());
  }
  return {record, rawBranches: source["branches"], ...at};
}

/** The Rune a top record names, if it names one: id or name, and it must be the expected Rune. */
function checkTopRune(rune: IRune, named: unknown, path: Path): void {
  if (named !== undefined && named !== rune.id && named !== rune.name) {
    fail(RuneTreeErrorCode.OPERATION_ILLEGAL, "record.rune.mismatch",
      {rune: typeof named === "string" || typeof named === "number" ? named : typeof named, expected: rune.name}, path);
  }
}

/**
 * Stave used to check the top record: its own stave when given (core checks its format), else its metadata
 * name, else a check-only stave.
 */
function topStave(source: Record<string, unknown>): unknown {
  if (source["stave"] !== undefined) {
    return source["stave"];
  }
  const info = source["rtInfo"];
  if (info !== null && typeof info === "object" && !isArray(info)) {
    const name: unknown = (<Record<string, unknown>>info)["name"];
    if (typeof name === "string") {
      return name;
    }
  }
  return TOP_STAVE;
}

/**
 * Identity of a parent for a top record whose Rune cannot be a document root; placement is not checked here.
 * A RuneSet may declare a parent that does not list the Rune among its children, so the stand-in is the first
 * declared parent that accepts it (core then reports a Rune no parent accepts).
 */
function standInParent(rune: IRune): RuneDataJD | undefined {
  if (rune.parentIds.includes(0)) {
    return undefined;
  }
  const accepting = rune.parentIds.find((parentId) => rune.runeSet.getRune(parentId)?.childIds?.includes(rune.id)),
    parentId = accepting ?? rune.parentIds[0];
  if (parentId === undefined) {
    return undefined;
  }
  const parent: RuneDataJD = {rune: parentId, stave: PARENT_STAVE};
  return parent;
}

/** Compact core message: `[runetree] <rule>[ at <path>][: name=value ...]`. */
const COMPACT = /^\[runetree\] ([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+)(?: at \S+)?(?:: (.*))?$/s,
  COMPACT_ARG = /([A-Za-z_$][\w$]*)=("(?:[^"\\]|\\.)*"|\S+)/g;

/**
 * The rule that describes a failure. Core's per-record checks wrap a rule raised as a plain Error (for example
 * `record.info.invalid`) in `validate.threw`; the wrapped rule, with its arguments, is the one to report.
 */
function failureRule(error: RuneTreeError): {rule: string; args: ErrorArgs | undefined} {
  const own = {rule: error.context.rule ?? "validate.failed", args: error.context.args};
  if (own.rule !== "validate.threw") {
    return own;
  }
  for (let cause: unknown = error.cause, depth = 0; cause instanceof Error && depth < 8; cause = cause.cause, depth += 1) {
    if (cause instanceof RuneTreeError && cause.context.rule) {
      return {rule: cause.context.rule, args: cause.context.args};
    }
    const match = COMPACT.exec(cause.message);
    if (match?.[1]) {
      const args: Record<string, string> = {};
      for (const [, name, value] of (match[2] ?? "").matchAll(COMPACT_ARG)) {
        if (name !== undefined && value !== undefined) {
          args[name] = value.startsWith("\"") ? <string>JSON.parse(value) : value;
        }
      }
      return {rule: match[1], args: objectKeys(args).length > 0 ? args : undefined};
    }
  }
  return own;
}

/** Core's failure, at the failing node's path, reported under the rule that describes it. */
function atPath(error: RuneTreeError, path: Path): never {
  const {rule, args} = failureRule(error);
  fail(<ErrorCode>error.code, rule, args, path, error);
}

function assertInstantiated(rune: IRune | undefined): asserts rune is IRune {
  let runeSet: IRune["runeSet"] | undefined;
  try {
    runeSet = rune?.runeSet;
  } catch {
    // A Rune that was never placed in a RuneSet has none to read.
    runeSet = undefined;
  }
  if (!rune || !runeSet || !isNativeDefinition(runeSet) || runeSet.getRune(rune.id) !== rune) {
    throw new ContractError("INVALID_VALUE", "validateRune needs a Rune from an instantiated RuneSet or RuneTree.");
  }
}

/** Reads a node's branches into clean records; throws BoundaryFailure for a malformed branch. */
function readBranches(node: Node): Node[] {
  const children: Node[] = [];
  if (isArray(node.rawBranches)) {
    const branches: RuneDataJD[] = [];
    for (const [index, raw] of node.rawBranches.entries()) {
      const path = (): Path => [...pathOf(node), "branches", index],
        source = readRecord(raw, path),
        childRune = source["rune"], childStave = source["stave"];
      if (typeof childRune !== "number" || childStave === undefined) {
        fail(RuneTreeErrorCode.INVALID_JD, "record.identity.missing", undefined, path());
      }
      const child = readNode(source, childRune, childStave, path, {parent: node, index});
      branches.push(child.record);
      children.push(child);
    }
    node.record.branches = branches;
  }
  return children;
}

/**
 * The two per-record checks IRuneData.isValid() runs on each node. Core gets this node's own data, and its
 * children only as identities: deeper levels are checked when the walk reaches them, so each record is read once.
 */
function checkNode(node: Node, rune: IRune, parent: RuneDataJD | undefined): void {
  // Core reads only a parent's identity; the rest of the parent's subtree is checked at its own nodes.
  const {branches, ...own} = node.record,
    identities = branches?.map(({rune: childId, stave}): RuneDataJD => {
      return {rune: childId, stave};
    }),
    structure: RuneDataJD = identities ? {...own, branches: identities} : own;
  for (const result of [rune.validateData(own), rune.validateStruct(structure, parent)]) {
    if (!result.ok) {
      atPath(result.error, pathOf(node));
    }
  }
}

/**
 * Turns the checked records into the result: field values and metadata are copied so the result shares
 * nothing with the input, and metadata of Runes without dataInfo is dropped, as insertion does.
 */
function finish(checked: ReadonlyArray<{node: Node; rune: IRune}>): void {
  for (const {node, rune} of checked) {
    const record = node.record;
    for (const key of objectKeys(record)) {
      if (key === "rtInfo") {
        if (rune.dataInfo) {
          record.rtInfo = <NonNullable<RuneDataJD["rtInfo"]>><unknown>copyJson(<JDValue><unknown>record.rtInfo);
        } else {
          delete record.rtInfo;
        }
      } else if (!STRUCTURE_KEYS.has(key)) {
        setOwn(record, key, copyJson(<JDValue>record[key]));
      }
    }
    if (record.branches && record.branches.length === 0) {
      delete record.branches;
    }
  }
}

/** Reads, checks and copies the caller's value; throws BoundaryFailure for it. */
function check(rune: IRune, value: unknown): RuneDataJD {
  const runeSet = rune.runeSet,
    top = readRecord(value, () => []);
  checkTopRune(rune, top["rune"], []);
  const root = readNode(top, rune.id, topStave(top), () => [], {}),
    pending: Array<{node: Node; rune: IRune; parent: RuneDataJD | undefined}> = [{node: root, rune, parent: standInParent(rune)}],
    checked: Array<{node: Node; rune: IRune}> = [];

  // Depth-first with an explicit stack, so deep values cannot overflow the call stack.
  for (let next = pending.pop(); next; next = pending.pop()) {
    const children = readBranches(next.node);
    checkNode(next.node, next.rune, next.parent);
    checked.push({node: next.node, rune: next.rune});
    // The structure check placed each child, so each id names one of this Rune's child Runes.
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = <Node>children[index],
        childRune = runeSet.getRune(child.record.rune);
      if (!childRune) {
        fail(RuneTreeErrorCode.MISSING_REFERENCE, "rune.unknown", {rune: child.record.rune, runeset: runeSet.name}, pathOf(child));
      }
      const parentIdentity: RuneDataJD = {rune: next.node.record.rune, stave: next.node.record.stave};
      pending.push({node: child, rune: childRune, parent: parentIdentity});
    }
  }
  finish(checked);
  if (top["stave"] === undefined) {
    delete (<Partial<RuneDataJD>>root.record).stave;
  }
  return root.record;
}

/**
 * Checks that `value` is a valid record of `rune`, including every branch below it, and returns a new clean
 * copy (`rune` as the numeric id) or the first failure with the failing node's path. Placement in a real
 * tree is not checked: adding the record to a RuneTree still applies those rules.
 *
 * The value must be ordinary JSON data in RuneDataJD form (as `RuneData.toRTJ(true)` writes it): numeric
 * `rune` ids and real staves on every branch. The top record may give `rune` as this Rune's id or name, or
 * omit it, and may omit `stave`. Size and depth limits are the caller's.
 *
 * @throws ContractError when `rune` is not a Rune of an instantiated RuneSet or RuneTree.
 */
export function validateRune<T = RuneDataJD>(rune: IRune | undefined, value: unknown): Result<T> {
  assertInstantiated(rune);
  try {
    return resultOk(<T><unknown>check(rune, value));
  } catch (error: unknown) {
    if (error instanceof BoundaryFailure) {
      return resultError(error.failure);
    }
    throw error;
  }
}

/** `validateRune`, returning the clean copy or `undefined`. */
export function validRune<T = RuneDataJD>(rune: IRune | undefined, value: unknown): T | undefined {
  const result = validateRune<T>(rune, value);
  return result.ok ? result.value : undefined;
}

/** `validateRune`, returning the clean copy or throwing its `RuneTreeError`. */
export function assertRune<T = RuneDataJD>(rune: IRune | undefined, value: unknown): T {
  const result = validateRune<T>(rune, value);
  if (!result.ok) {
    throw result.error;
  }
  return result.value;
}
