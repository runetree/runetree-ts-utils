// SPDX-FileCopyrightText: 2023-2026 Will Rudolph
// SPDX-License-Identifier: Apache-2.0

import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url),schema=new URL('contracts/runesets/',root);
const read=async name=>JSON.parse(await readFile(new URL(name,schema),'utf8'));
if(process.argv.includes('--all'))throw new Error('This package generates only its own bindings. Update sibling packages in their own repositories.');
const [algorithms,identities,idRegistry]=await Promise.all(
  ['algorithms.json','identities.json','id-registry.json'].map(read));
const header='// SPDX-FileCopyrightText: 2023-2026 Will Rudolph\n// SPDX-License-Identifier: Apache-2.0\n\n';
const emit=items=>header+'// Generated from contracts/runesets; do not edit.\n'+items.map(([n,v])=>`export const ${n} = ${JSON.stringify(v,null,2)} as const;\n`).join('\n');
const targets=[
 ['src/runesets/contract.generated.ts',[
  ['algorithms',{rulesDigest:algorithms.rulesDigest,resourceHash:algorithms.resourceHash}],
  ['identities',{...identities,families:identities.families.filter(f=>f.family==='runeset-definition')}],['idRegistry',idRegistry]]]
];
for(const [name,items] of targets){
 const url=new URL(name,root),text=emit(items);
 if(process.argv.includes('--check')){
  if(await readFile(url,'utf8')!==text)throw new Error(`Contract drift: ${name}`);
 }else await writeFile(url,text);
}
console.log('Definition bindings match the checked-in contracts.');
