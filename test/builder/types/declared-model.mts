// SPDX-FileCopyrightText: 2023-2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0

// Builder section of runetree-ts test/types/typed-model.mts, moved with the builder to runetree-utils/builder.
// Checked by test/builder/typescript-consumer.test.mjs, with strict and with exactOptionalPropertyTypes.
import {RuneFieldType, RuneSet, type ModelOfRuneSet, type RuneFields, type TypedRuneData} from 'runetree';
import {defineRuneSet, type RuneRulesShorthand} from 'runetree-utils/builder';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
const assertType = <T extends true>(): T | void => undefined;

// ModelOfDeclaration aligns with RuneFieldTypeMap, extends inheritance, and symmetric mustBeInside.
const declared = defineRuneSet('DeclaredSchema', [
  {BaseNode: {
    fields: {
      title: {type: 'string', required: true},
      pos: {type: 'vec3', required: false},
      flags: {type: 'obj-bool', required: true},
      level: {type: 'enum-int', required: false}
    },
    mustBeInside: []
  }},
  {Folder: {
    extends: ['BaseNode']
  }},
  {Task: {
    extends: ['BaseNode'],
    fields: {
      done: {type: 'boolean', required: false}
    },
    mustBeInside: ['Folder']
  }}
]);

type DeclaredModel = ModelOfRuneSet<typeof declared>;
assertType<Equal<RuneFields<DeclaredModel, 'Folder'>['title'], string>>();
assertType<Equal<RuneFields<DeclaredModel, 'Folder'>['pos'], [number, number, number] | undefined>>();
assertType<Equal<RuneFields<DeclaredModel, 'Folder'>['flags'], Record<string, boolean>>>();
assertType<Equal<RuneFields<DeclaredModel, 'Folder'>['level'], number | undefined>>();
assertType<Equal<RuneFields<DeclaredModel, 'Task'>['title'], string>>();
assertType<Equal<RuneFields<DeclaredModel, 'Task'>['done'], boolean | undefined>>();
assertType<Equal<DeclaredModel['runes']['Folder']['branches'], 'Task'>>();
assertType<Equal<DeclaredModel['runes']['Task']['root'], false>>();

const profileSet = defineRuneSet('newRuneSet', [
  {userProfile: {fields: {displayName: 'str', email: {type: 'string', required: false}}}},
  {preferences: {fields: {alerts: {type: 'boolean'}}}}
]);
type ProfileModel = ModelOfRuneSet<typeof profileSet>;
assertType<Equal<keyof ProfileModel['runes'], 'userProfile' | 'preferences'>>();
assertType<Equal<RuneFields<ProfileModel, 'userProfile'>['displayName'], string>>();
assertType<Equal<RuneFields<ProfileModel, 'userProfile'>['email'], string | undefined>>();
assertType<Equal<RuneFields<ProfileModel, 'preferences'>['alerts'], boolean>>();

// @ts-expect-error The builder requires positional name and rune entries.
defineRuneSet({name: 'oldStyle', runes: {item: {}}});

const structural = defineRuneSet('structural', [
  {queue: {minCount: 2, maxCount: 5, childKeys: 'indexed', canContain: ['entry', 'picture']}},
  {entry: {mustBeInside: ['queue']}},
  {picture: {mustBeInside: ['queue'], fields: {url: 'str'}}}
]);
type Structural = ModelOfRuneSet<typeof structural>;
assertType<Equal<Structural['runes']['queue']['minCount'], 2>>();
assertType<Equal<Structural['runes']['queue']['maxCount'], 5>>();
assertType<Equal<Structural['runes']['queue']['childKeys'], 'indexed'>>();
assertType<Equal<Structural['runes']['queue']['branches'], 'entry' | 'picture'>>();
assertType<Equal<Structural['runes']['entry']['maxCount'], 0>>();
assertType<Equal<Structural['runes']['entry']['childKeys'], 'named'>>();

const quickRules = defineRuneSet('quickRules', [
  {summary: {rule: 'req_single'}},
  {queue: {rule: 'req_single_list', canContain: ['entry']}},
  {entry: {mustBeInside: ['queue']}}
]);
type QuickRules = ModelOfRuneSet<typeof quickRules>;
assertType<Equal<QuickRules['runes']['summary']['minCount'], 1>>();
assertType<Equal<QuickRules['runes']['summary']['maxCount'], 1>>();
assertType<Equal<QuickRules['runes']['summary']['childKeys'], 'named'>>();
assertType<Equal<QuickRules['runes']['queue']['childKeys'], 'indexed'>>();
// @ts-expect-error shorthand names are a closed union
defineRuneSet('badRules', [{entry: {rule: 'required_single'}}]);
const quickRuleName: RuneRulesShorthand = 'req_single';

const v7Set = defineRuneSet('v7', [{entry: {fields: {
  eventId: {type: RuneFieldType.UUID_V7, min: 36, max: 36},
  optionalId: {type: 'uuid-v7', required: false}
}}}]);
type V7Model = ModelOfRuneSet<typeof v7Set>;
assertType<Equal<RuneFields<V7Model, 'entry'>['eventId'], string>>();
assertType<Equal<RuneFields<V7Model, 'entry'>['optionalId'], string | undefined>>();
declare const v7Entry: TypedRuneData<V7Model, 'entry'>;
v7Entry.setKey('eventId', '017f22e2-79b0-7cc3-98c4-dc0c0c07398f');
// @ts-expect-error uuid-v7 is a string
v7Entry.setKey('eventId', 7);

// The builder returns the core RuneSet class across the package boundary.
const isCoreRuneSet: boolean = declared instanceof RuneSet;
const coreRuneSet: RuneSet = profileSet;
void [isCoreRuneSet, coreRuneSet, quickRuleName];
