import type { TableColumn, TableRowEntry, TableRowKey, TableSelection, TableSort, TableValue } from './types.js';

/** Stable key identity even when a string and numeric key have identical text. */
export function tableRowIdentity(key:TableRowKey):string {
  return typeof key+':'+String(key);
}
export function createTableEntries<Row>(rows:readonly Row[], rowKey:(row:Row)=>TableRowKey):TableRowEntry<Row>[] {
  const keys=new Set<TableRowKey>();
  return rows.map(row=>{
    const key=rowKey(row);
    if(typeof key!=='string'&&(typeof key!=='number'||!Number.isFinite(key)))throw new TypeError('Invalid table row key');
    if(keys.has(key))throw new TypeError('Duplicate table row key: '+tableRowIdentity(key));
    keys.add(key);
    return {key,row};
  });
}
export function tableCollator(locale='ru'):Intl.Collator {
  try{return new Intl.Collator(locale,{numeric:true,sensitivity:'base'});}
  catch(error){if(!(error instanceof RangeError))throw error;return new Intl.Collator('en',{numeric:true,sensitivity:'base'});}
}
const missing=(value:TableValue)=>value==null||typeof value==='number'&&Number.isNaN(value);
/** Missing values are last in both directions. Equal values retain source order. */
export function compareTableValues(a:TableValue,b:TableValue,direction:TableSort['direction'],collator:Intl.Collator):number {
  if(missing(a)||missing(b))return Number(missing(a))-Number(missing(b));
  const sign=direction==='ascending'?1:-1;
  if(typeof a==='number'){
    if(typeof b!=='number')return -sign;
    return (a===b?0:a<b?-1:1)*sign;
  }
  if(typeof b==='number')return sign;
  return collator.compare(String(a),String(b))*sign;
}
export function sortTableRows<Row>(entries:readonly TableRowEntry<Row>[],columns:readonly TableColumn<Row>[],sort:TableSort|null|undefined,mode:'local'|'manual'='local',collator=tableCollator()):readonly TableRowEntry<Row>[] {
  const column=sort&&columns.find(candidate=>candidate.key===sort.key&&candidate.sortable);
  if(!sort||!column||mode==='manual')return entries;
  const get=column.sortValue??column.value;
  return entries.map(entry=>({entry,value:get(entry.row)})).sort((a,b)=>compareTableValues(a.value,b.value,sort.direction,collator)).map(item=>item.entry);
}
export function nextTableSort(current:TableSort|null|undefined,key:string):TableSort|null {
  if(current?.key!==key)return {key,direction:'ascending'};
  return current.direction==='ascending'?{key,direction:'descending'}:null;
}
export function updateTableSelection(selected:Iterable<TableRowKey>,keys:Iterable<TableRowKey>,checked:boolean):TableRowKey[]{
  const next=new Set(selected);
  for(const key of keys){if(checked)next.add(key);else next.delete(key);}
  return [...next];
}
/** Keys outside the current page remain selected and count towards bulk actions. */
export function tableSelection<Row>(entries:readonly TableRowEntry<Row>[],selected:Iterable<TableRowKey>):TableSelection<Row>{
  const keys=new Set(selected);
  const visible=entries.filter(entry=>keys.has(entry.key));
  const allSelected=entries.length>0&&visible.length===entries.length;
  return {keys:[...keys],visible,count:keys.size,allSelected,indeterminate:visible.length>0&&!allSelected};
}
