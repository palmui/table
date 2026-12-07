import test from 'node:test';
import assert from 'node:assert/strict';
import {createTableEntries,tableRowIdentity,tableCollator,sortTableRows,nextTableSort,updateTableSelection,tableSelection} from '../dist/index.js';
const collator=tableCollator('en');
test('typed row keys are unique and reject non-finite numeric keys',()=>{
 const rows=[{id:1},{id:'1'}],entries=createTableEntries(rows,row=>row.id);
 assert.deepEqual(entries.map(row=>tableRowIdentity(row.key)),['number:1','string:1']);
 assert.throws(()=>createTableEntries([{id:1},{id:1}],row=>row.id),/Duplicate/);
 assert.throws(()=>createTableEntries([{id:NaN}],row=>row.id),/Invalid/);
});
test('sort evaluates sortValue once per row, keeps stable ties and missing values last',()=>{
 const values=[3,null,1,1,NaN,Infinity,-Infinity,'x2','x10',undefined];
 const entries=createTableEntries(values.map((value,id)=>({value,id})),row=>row.id);
 let reads=0;
 const columns=[{key:'value',label:'Value',sortable:true,value:()=>{throw Error('wrong accessor')},sortValue:row=>{reads++;return row.value}}];
 const sorted=sortTableRows(entries,columns,{key:'value',direction:'ascending'},'local',collator);
 assert.deepEqual(sorted.map(item=>item.key),[6,2,3,0,5,7,8,1,4,9]);assert.equal(reads,entries.length);
 const descending=sortTableRows(entries,columns,{key:'value',direction:'descending'},'local',collator);
 assert.deepEqual(descending.map(item=>item.key),[8,7,5,0,2,3,6,1,4,9]);
 assert.equal(sortTableRows(entries,columns,{key:'value',direction:'ascending'},'manual',collator),entries);
 assert.equal(sortTableRows(entries,columns,{key:'missing',direction:'ascending'}),entries);
 assert.equal(entries[0].key,0);
});

test('sort cycle, hidden selections and partial-page select-all semantics',()=>{
 assert.deepEqual(nextTableSort(null,'a'),{key:'a',direction:'ascending'});
 assert.deepEqual(nextTableSort({key:'a',direction:'ascending'},'a'),{key:'a',direction:'descending'});
 assert.equal(nextTableSort({key:'a',direction:'descending'},'a'),null);
 const entries=createTableEntries([{id:1},{id:2}],row=>row.id);
 const first=tableSelection(entries,[1,99,99]);
 assert.equal(first.count,2);assert.equal(first.allSelected,false);assert.equal(first.indeterminate,true);
 const all=updateTableSelection(first.keys,[1,2],true);
 assert.deepEqual(all,[1,99,2]);assert.equal(tableSelection(entries,all).allSelected,true);
 assert.deepEqual(updateTableSelection(all,[1,2],false),[99]);
 assert.equal(tableSelection([],all).allSelected,false);
 assert.equal(tableSelection(entries,[99]).indeterminate,false);
});
