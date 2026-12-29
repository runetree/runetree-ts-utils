// SPDX-FileCopyrightText: 2026 RuneTree, LLC, Will Rudolph
// SPDX-License-Identifier: Apache-2.0
import {RUNETREE_SCHEMA,RUNE_SET_SCHEMA} from 'runetree';
// An application-owned example RuneSet; do not derive trust policy from an uploaded document.
const info=name=>({name,uniqId:'11111111-1111-4111-8111-111111111111',created:1797292800000,modified:1797292800000});
export const workerDocument={
 $id:RUNETREE_SCHEMA,rtInfo:info('workerTasks'),
 runeSet:{$id:RUNE_SET_SCHEMA,rtInfo:info('workerTaskRunes'),fields:[
  {id:2,key:'title',type:'str',required:true},{id:3,key:'done',type:'bool',required:true}
 ],runes:[{id:1,name:'tasks',childKeys:'indexed',childIds:[2]},
  {id:2,name:'task',parentIds:[1],fields:[2,3]}]},
 data:[{rune:1,stave:'tasks',branches:[{rune:2,stave:'rtIdx0',title:'Try the worker adapter',done:false}]}]
};
