// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {mkdir,writeFile} from 'node:fs/promises';
import {RUNETREE_SCHEMA,tryLoadSchemaDocument,tryCreatePortableRuneTree} from 'runetree';
import {definitionVocabulary,definitionDocumentRecord,DEFINITION_EPOCH} from '../dist/runesets/index.js';

const directory=new URL('../test/fixtures/runesets/draft/',import.meta.url);
const rtInfo={name:'RuneSetDefinitionDraft.rtj',uniqId:'c0ffee00-0000-4000-8000-0000000000d2',
 created:DEFINITION_EPOCH,modified:DEFINITION_EPOCH};
const schema={$id:RUNETREE_SCHEMA,rtInfo,runeSet:definitionVocabulary(),data:[]};
// The RuneSetDefinition rune requires record rtInfo (dataInfo: true); fixed for a deterministic draft.
const recordInfo={name:'definition',uniqId:'wP_uAAAAQACAAAAAAAAA0w',created:DEFINITION_EPOCH,modified:DEFINITION_EPOCH};
const definition={...schema,data:[definitionDocumentRecord(schema.runeSet,recordInfo)]};
tryLoadSchemaDocument(schema).unwrap();tryCreatePortableRuneTree(definition).unwrap();
await mkdir(directory,{recursive:true});
for(const [file,value]of [['schema.rtj',schema],['definition.rtj',definition]]){
 await writeFile(new URL(file,directory),JSON.stringify(value,null,2)+'\n');
}
