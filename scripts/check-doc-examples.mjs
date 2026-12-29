// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {transform} from 'esbuild';

// The README examples share bookCatalog.rtj from the RTJ v1 conformance examples (public-schemas,
// conformance/fixtures/rtj/v1/examples/). A byte-identical copy lives in test/fixtures/rtj/; it is not packaged.
const BOOK_CATALOG=new URL('../test/fixtures/rtj/bookCatalog.rtj',import.meta.url);

/** Values a guide's first example uses without defining, as the guide's text describes them. */
async function preludeFor(guide){
 if(guide==='docs/errors.md'){
  return 'const uploadBytes = new TextEncoder().encode("{}");\n';
 }
 if(guide==='README.md'){
  return `const bookCatalogBytes = new TextEncoder().encode(${JSON.stringify(await readFile(BOOK_CATALOG,'utf8'))});\n`;
 }
 return '';
}

// Check the actual published Markdown examples against the installed consumer packages.
export async function checkDocExamples({packageRoot,consumer,run,tsc}){
 const guides=['README.md','docs/authoring.md','docs/builder.md','docs/codegen.md',
  'docs/conversion-json.md','docs/conversion-json-schema.md','docs/conversion-to-json-schema.md',
  'docs/runesets.md','docs/search.md','docs/filter-facade.md','docs/react.md','docs/errors.md','docs/worker.md'];
 const files=[];
 for(const [index,guide] of guides.entries()){
  const markdown=await readFile(path.join(packageRoot,guide),'utf8');
  const snippet=/```(ts|tsx)\r?\n([\s\S]*?)```/.exec(markdown);
  assert.ok(snippet,`Missing example in ${guide}`);
  const extension=snippet[1]==='tsx'?'tsx':'mts';
  const filename=`doc-example-${index}.${extension}`;
  const prelude=await preludeFor(guide);
  const source=prelude+snippet[2];
  await writeFile(path.join(consumer,filename),source);
  files.push(filename);
  if(extension!=='tsx'&&guide!=='docs/worker.md'){
   const compiled=await transform(source,{loader:'ts',format:'esm',target:'es2022'});
   const executable=`doc-example-${index}.mjs`;
   await writeFile(path.join(consumer,executable),compiled.code);
   run(process.execPath,[executable]);
  }
 }
 await writeFile(path.join(consumer,'tsconfig.docs.json'),JSON.stringify({compilerOptions:{
  strict:true,noEmit:true,skipLibCheck:false,module:'NodeNext',moduleResolution:'NodeNext',
  target:'ES2022',lib:['ES2022','DOM'],types:[],jsx:'react-jsx'
 },files}));
 run(process.execPath,[tsc,'-p',path.join(consumer,'tsconfig.docs.json')]);
 return {typechecked:guides,executed:guides.filter(guide=>guide!=='docs/react.md'&&guide!=='docs/worker.md')};
}
