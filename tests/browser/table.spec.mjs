import {test,expect} from './coverage-fixture.mjs';
test.beforeEach(async({page})=>{await page.goto('/tests/browser/fixture.html');await expect(page.locator('body')).toHaveAttribute('data-ready','true');});
test('native table uses stable local sorting and preserves row DOM and typed identity',async({page})=>{
 const table=page.getByRole('table',{name:'Records'}),sort=table.getByRole('button',{name:'Value',exact:true});
 const original=await table.locator('tbody').evaluateHandle(body=>new Map([...body.rows].map(row=>[row.dataset.tableRowKey,row])));
 const check=async(keys,direction)=>{
  const result=await table.locator('tbody').evaluate((body,initial)=>{
   const rows=[...body.rows];
   return {model:window.api.binding.getSnapshot().orderedRows.map(entry=>entry.key),
    dom:rows.map(row=>row.dataset.tableRowKey),values:rows.map(row=>row.cells[1].textContent),
    sameNodes:rows.every(row=>initial.get(row.dataset.tableRowKey)===row)};
  },original);
  const values=new Map([[1,'item10'],['1','item2'],[3,'—'],[4,'<img src=x onerror=alert(1)>']]);
  expect(result).toEqual({model:keys,dom:keys.map(key=>typeof key+':'+String(key)),values:keys.map(key=>values.get(key)),sameNodes:true});
  if(direction)await expect(table.locator('th[aria-sort]')).toHaveAttribute('aria-sort',direction);
  else await expect(table.locator('th[aria-sort]')).toHaveCount(0);
 };
 try{
  await check([1,'1',3,4],null);
  await sort.click();await check([4,'1',1,3],'ascending');
  await expect(table.locator('tbody img')).toHaveCount(0);
  await sort.click();await check([1,'1',4,3],'descending');
  // Keyboard activation starts with actual focus on every engine; a native
  // pointer click does not necessarily give focus to a button in WebKit.
  await sort.focus();await expect(sort).toBeFocused();
  await page.keyboard.press('Space');await check([1,'1',3,4],null);await expect(sort).toBeFocused();
  await page.evaluate(()=>window.api.binding.update({sortMode:'manual'}));await sort.click();
  await check([1,'1',3,4],'ascending');
  expect(await page.evaluate(()=>window.api.events)).toEqual([
   ['sort',{key:'value',direction:'ascending'}],['sort',{key:'value',direction:'descending'}],['sort',null],['sort',{key:'value',direction:'ascending'}],
  ]);
 }finally{await original.dispose();}
});
test('selection preserves hidden keys, mixed checkbox state, ignores interactive descendants and supports bulk actions',async({page})=>{
 const table=page.getByRole('table',{name:'Records'}),all=table.getByRole('checkbox',{name:'Выбрать все видимые строки'});
 const row=table.locator('tbody tr[data-table-row-key="number:1"]');
 await row.getByRole('checkbox').check();await expect(all).toHaveJSProperty('indeterminate',true);
 await row.getByRole('button',{name:'Inspect 1'}).click({modifiers:['Control']});await expect(row.getByRole('checkbox')).toBeChecked();
 await row.locator('td,th').nth(1).click({modifiers:['Control']});await expect(row.getByRole('checkbox')).not.toBeChecked();
 await all.check();await expect(all).toBeChecked();
 expect(await page.evaluate(()=>window.api.binding.getSnapshot().selectedKeys)).toEqual([99,1,'1',3,4]);
 await all.uncheck();expect(await page.evaluate(()=>window.api.binding.getSnapshot().selectedKeys)).toEqual([99]);
 const bulk=page.getByRole('button',{name:'Hide',exact:true});
 await bulk.focus();await expect(bulk).toBeFocused();await page.keyboard.press('Space');
 expect(await page.evaluate(()=>window.api.events.at(-2))).toEqual(['bulk','hide',[99]]);
 await expect(page.getByRole('region',{name:'Действия с выбранными строками'})).toHaveCount(0);
 await expect(page.getByRole('region',{name:'Records'})).toBeFocused();
});
test('context menu uses shared keyboard navigation, closes when row removed, and keeps typed action keys',async({page})=>{
 const row=page.locator('tbody tr[data-table-row-key="string:1"]');
 await row.focus();await page.keyboard.press('Shift+F10');
 await expect(page.getByRole('menu')).toBeVisible();await expect(page.getByRole('menuitem',{name:'Edit 1'})).toBeFocused();
 await page.keyboard.press('Enter');await expect(row).toBeFocused();
 expect(await page.evaluate(()=>window.api.events.at(-1))).toEqual(['row','1','edit']);
 await row.click({button:'right'});await expect(page.getByRole('menu')).toBeVisible();
 await page.evaluate(()=>window.api.binding.update({rows:window.api.rows.filter(r=>typeof r.id!=='string')}));
 await expect(page.getByRole('menu')).toHaveCount(0);
 await expect(row).toHaveCount(0);
});
test('controlled models reconcile UI, reject duplicate data atomically, and clean up mount ownership',async({page})=>{
 const region=page.getByRole('region',{name:'Records'}),table=region.getByRole('table'),all=table.getByRole('checkbox',{name:'Выбрать все видимые строки'});
 await page.evaluate(()=>window.api.binding.update({controlledSelection:true,controlledSort:true}));
 await all.click();await expect(all).not.toBeChecked();
 expect(await page.evaluate(()=>window.api.binding.getSnapshot().selectedKeys)).toEqual([99]);
 await table.getByRole('button',{name:'Value'}).click();await expect(table.locator('th[aria-sort]')).toHaveCount(0);
 expect(await page.evaluate(()=>window.api.events)).toEqual([['selection',[99,1,'1',3,4]],['sort',{key:'value',direction:'ascending'}]]);
 await page.evaluate(()=>{window.api.binding.setSelectedKeys([1]);window.api.binding.setSort({key:'value',direction:'ascending'});});
 await expect(all).toHaveJSProperty('indeterminate',true);
 const rejected=await page.evaluate(()=>{
  const {binding,rows}=window.api,prior=binding.getSnapshot(),body=binding.region.querySelector('tbody'),original=[...body.rows],notifications=[];
  const stop=binding.subscribe(()=>notifications.push(binding.getSnapshot()));
  let error;
  try{binding.update({rows:[rows[0],rows[0]],caption:'Rejected'});}catch(e){error=e.message;}finally{stop();}
  const current=binding.region.querySelector('tbody');
  return {error,sameSnapshot:binding.getSnapshot()===prior,sameBody:current===body,
   sameRows:current.rows.length===original.length&&[...current.rows].every((row,i)=>row===original[i]),caption:binding.region.querySelector('caption').textContent,notifications:notifications.length};
 });
 expect(rejected).toEqual({error:'Duplicate table row key: number:1',sameSnapshot:true,sameBody:true,sameRows:true,caption:'Records',notifications:0});
 await expect(table.locator('tbody tr')).toHaveCount(4);
 expect(await page.evaluate(()=>window.api.events)).toEqual([['selection',[99,1,'1',3,4]],['sort',{key:'value',direction:'ascending'}]]);
 await page.evaluate(()=>{
  const {binding}=window.api;
  binding.update({onSelectionChange:keys=>{window.api.events.push(['selection',keys]);binding.setSelectedKeys(keys);},
   onSortChange:sort=>{window.api.events.push(['sort',sort]);binding.setSort(sort);}});
 });
 await all.click();await expect(all).toBeChecked();
 expect(await page.evaluate(()=>window.api.binding.getSnapshot().selectedKeys)).toEqual([1,'1',3,4]);
 await table.getByRole('button',{name:'Value'}).click();
 await expect(table.locator('th[aria-sort]')).toHaveAttribute('aria-sort','descending');
 expect(await page.evaluate(()=>window.api.events.slice(-2))).toEqual([['selection',[1,'1',3,4]],['sort',{key:'value',direction:'descending'}]]);
 await page.evaluate(()=>window.api.binding.update({bulkActionsPending:true}));
 await expect(all).toBeDisabled();await expect(page.getByRole('button',{name:'Hide'})).toBeDisabled();
 expect(await page.evaluate(()=>{const a=window.api,host=document.getElementById('host');let guard=false;try{a.mountTable(host,a.options)}catch{guard=true}a.binding.destroy();a.binding.destroy();const b=a.mountTable(host,a.options);b.destroy();return guard;})).toBe(true);
 await expect(region).toHaveCount(0);await expect(page.locator('#keep')).toHaveText('Keep');
});

test('external sort changes dismiss menus and custom bulk content remains text-safe',async({page})=>{
 const row=page.locator('tbody tr[data-table-row-key="number:1"]');await row.focus();await page.keyboard.press('Shift+F10');
 await expect(page.getByRole('menu')).toBeVisible();
 await page.evaluate(()=>window.api.binding.update({sort:{key:'value',direction:'descending'},renderBulkAction:()=>'<img src=x onerror=alert(1)>'}));
 await expect(page.getByRole('menu')).toHaveCount(0);
 const bulk=page.getByRole('button',{name:'Hide'});await expect(bulk).toContainText('<img');await expect(bulk.locator('img')).toHaveCount(0);
 await bulk.focus();await page.evaluate(()=>window.api.binding.setSelectedKeys([]));await expect(page.getByRole('region',{name:'Records'})).toBeFocused();
});

test('native table sort indicators retain their SVG identity and match shared outlines',async({page})=>{
  const sort=page.getByRole('table',{name:'Records'}).getByRole('button',{name:'Value',exact:true})
  const icon=sort.locator('svg')
  const paths=()=>icon.locator('path').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('d')))
  await expect(icon).toHaveAttribute('aria-hidden','true')
  const original=await icon.elementHandle();
  try{
   expect(await paths()).toEqual(["M3 9l4 -4l4 4m-4 -4v14","M21 15l-4 4l-4 -4m4 4v-14"]);
   await sort.focus();await expect(sort).toBeFocused();
   for(const expected of [
    ["M12 5l0 14","M18 11l-6 -6","M6 11l6 -6"],
    ["M12 5l0 14","M18 13l-6 6","M6 13l6 6"],
    ["M3 9l4 -4l4 4m-4 -4v14","M21 15l-4 4l-4 -4m4 4v-14"],
   ]){
    await page.keyboard.press('Space');expect(await paths()).toEqual(expected);
    expect(await icon.evaluate((node,initial)=>node===initial,original)).toBe(true);
    await expect(sort).toBeFocused();
   }
  }finally{await original.dispose()}
})

test('synchronous table subscribers can supersede local sort and selection without stale proposals',async({page})=>{
 await page.evaluate(()=>{
   const {binding}=window.api;
   binding.subscribe(()=>{
     const state=binding.getSnapshot();
     if(state.sort?.direction==='ascending')binding.setSort({key:'value',direction:'descending'});
     if(state.selectedKeys.includes(1))binding.setSelectedKeys([99,4]);
   });
 });
 const table=page.getByRole('table',{name:'Records'});
 await table.getByRole('button',{name:'Value',exact:true}).click();
 await expect(table.locator('th[aria-sort]')).toHaveAttribute('aria-sort','descending');
 await table.locator('tbody tr[data-table-row-key="number:1"]').getByRole('checkbox').click();
 await expect(table.locator('tbody tr[data-table-row-key="number:1"]').getByRole('checkbox')).not.toBeChecked();
 expect(await page.evaluate(()=>window.api.binding.getSnapshot().selectedKeys)).toEqual([99,4]);
 expect(await page.evaluate(()=>window.api.events)).toEqual([]);
});
test('selection callback may destroy the table without further presentation callbacks',async({page})=>{
 const result=await page.evaluate(()=>{
   const {binding}=window.api;
   let afterDestroy=0,dead=false;
   binding.update({rowSelectionLabel:()=>{if(dead)afterDestroy++;return 'Select';},onSelectionChange:()=>{binding.destroy();dead=true;}});
   binding.region.querySelector('input[data-table-select-row]').click();
   return afterDestroy;
 });
 expect(result).toBe(0);
 await expect(page.getByRole('table',{name:'Records'})).toHaveCount(0);
});

test('changing one selected key does not mutate an unrelated row',async({page})=>{
 const result=await page.evaluate(()=>{
  const {binding}=window.api;
  const row=binding.region.querySelector('tbody tr[data-table-row-key="string:1"]');
  const observer=new MutationObserver(()=>{});
  observer.observe(row,{subtree:true,attributes:true,childList:true,characterData:true});
  binding.setSelectedKeys([99,1]);
  const untouched=observer.takeRecords().length;
  binding.update({bulkActionsPending:true});
  const disabled=row.querySelector('input').disabled;
  observer.disconnect();
  return {untouched,disabled};
 });
 expect(result).toEqual({untouched:0,disabled:true});
 await expect(page.locator('tbody tr[data-table-row-key="number:1"] input')).toBeChecked();
});

test('native selection renders once and ignores unrelated cell change events',async({page})=>{
 const result=await page.evaluate(()=>{
  const {binding}=window.api;
  let reads=0;
  binding.update({rowSelectionLabel:row=>{reads++;return 'Select '+row.id;}});
  reads=0;
  const row=binding.region.querySelector('tbody tr[data-table-row-key="number:1"]');
  const input=document.createElement('input');row.lastElementChild.append(input);
  input.dispatchEvent(new Event('change',{bubbles:true}));
  const unrelated=reads;
  row.querySelector('input[data-table-select-row]').click();
  const accepted=reads;
  const selected=binding.getSnapshot().selectedKeys;
  binding.update({controlledSelection:true});
  reads=0;
  row.querySelector('input[data-table-select-row]').click();
  return {unrelated,accepted,selected,rejected:reads,checked:row.querySelector('input[data-table-select-row]').checked,after:binding.getSnapshot().selectedKeys};
 });
 expect(result).toEqual({unrelated:0,accepted:4,selected:[99,1],rejected:0,checked:true,after:[99,1]});
});
test('rejected controlled select-all restores the mixed native state',async({page})=>{
 await page.evaluate(()=>window.api.binding.update({controlledSelection:true,selectedKeys:[99,1]}));
 const all=page.getByRole('checkbox',{name:'Выбрать все видимые строки'});
 await expect(all).toHaveJSProperty('indeterminate',true);
 await all.click();
 await expect(all).toHaveJSProperty('indeterminate',true);
 await expect(all).not.toBeChecked();
 expect(await page.evaluate(()=>window.api.binding.getSnapshot().selectedKeys)).toEqual([99,1]);
});

for (const mode of ['open','closed']) {
 test('table retains focused controls through sorting in '+mode+' nested shadow roots',async({page})=>{
  const result=await page.evaluate(mode=>{
   const {mountTable}=window.api;
   const outer=document.createElement('div');document.body.prepend(outer);
   const inner=document.createElement('div');outer.attachShadow({mode:'closed'}).append(inner);
   const root=inner.attachShadow({mode}),host=document.createElement('div'),sibling=document.createElement('button');root.append(host,sibling);
   const rows=Array.from({length:20},(_,id)=>({id,value:20-id}));
   const binding=mountTable(host,{caption:'Shadow table',rows,rowKey:row=>row.id,columns:[{key:'value',label:'Value',sortable:true,value:row=>row.value}],selectable:true,rowMenu:()=>[{id:'g',items:[{id:'one',label:'Inspect'}]}]});
   try{
    const row=host.querySelector('tbody tr[data-table-row-key="number:19"]'),input=row.querySelector('input');
    input.focus();const before=root.activeElement===input;
    binding.setSort({key:'value',direction:'ascending'});
    const sorted=root.activeElement===input&&host.querySelector('tbody tr')===row;
    row.focus();const key=new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,composed:true,cancelable:true});row.dispatchEvent(key);
    const menu=host.querySelector('[role=menu]'),item=menu.querySelector('[role=menuitem]');
    const opened=menu.matches(':popover-open')&&root.activeElement===item;
    item.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,composed:true,cancelable:true}));
    const restored=root.activeElement===row;
    input.focus();binding.update({rows:rows.filter(r=>r.id!==19)});
    const removed=root.activeElement===binding.region;
    sibling.focus();binding.setSort(null);const untouched=root.activeElement===sibling;
    return {before,sorted,opened,restored,removed,untouched};
   }finally{binding.destroy();outer.remove();}
  },mode);
  expect(result).toEqual({before:true,sorted:true,opened:true,restored:true,removed:true,untouched:true});
 });
}


for(const mode of ['document','open','closed']){
 for(const action of ['remove','clear','controlledClear']){
  for(const handoff of ['outer','sibling','none']){
   test('table focus recovery respects '+handoff+' focus after '+action+' in '+mode,async({page})=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    const result=await page.evaluate(({mode,action,handoff})=>{
     const outside=document.createElement('button');outside.textContent='Outside';document.body.append(outside);
     const outer=document.createElement('div');document.body.append(outer);
     let root=outer;
     if(mode!=='document'){
      const inner=document.createElement('div');outer.attachShadow({mode:'closed'}).append(inner);
      root=inner.attachShadow({mode});
      for(const style of document.head.querySelectorAll('style'))root.append(style.cloneNode(true));
     }
     const host=document.createElement('div'),sibling=document.createElement('button');
     sibling.textContent='Sibling';root.append(host,sibling);
     const target=handoff==='outer'?outside:handoff==='sibling'?sibling:null;
     const rows=[{id:1,value:'one'},{id:2,value:'two'}],events=[];
     let focusedCell,disconnects=0,removedAtReaction=false;
     // Handoff is a consumer reaction to removal, not a promise that a browser
     // will emit blur on an input whose entire subtree is being detached.
     if(action==='remove'&&target)customElements.define('x-table-focus-handoff',class extends HTMLElement{
      disconnectedCallback(){if(this===focusedCell){disconnects++;removedAtReaction=!this.isConnected;target.focus();}}
     });
     const binding=window.api.mountTable(host,{caption:'Focus contract',rows,rowKey:row=>row.id,
      columns:[{key:'value',label:'Value',sortable:true,value:row=>row.value}],
      selectable:true,selectedKeys:[1],controlledSelection:action==='controlledClear',
      bulkActions:[{id:'inspect',label:'Inspect'}],
      renderCell:({row,document})=>{
       const el=document.createElement('input');el.value=row.value;
       if(action!=='remove'||!target)return el;
       const wrapper=document.createElement('x-table-focus-handoff');wrapper.append(el);return wrapper;
      },
      onSelectionChange:keys=>{
       events.push([...keys]);
       if(action==='controlledClear')binding.setSelectedKeys(keys);
       target?.focus();
      }});
     try{
      const isFocused=el=>el.getRootNode().activeElement===el;
      const current=action==='remove'?host.querySelector('tbody tr[data-table-row-key="number:1"] td:last-child input'):host.querySelector('.palm-ui-table-bulk-actions__clear');
      if(action==='remove'&&target)focusedCell=current.parentElement;
      current.focus();const before=isFocused(current);
      if(action==='remove')binding.update({rows:[rows[1]]});
      else binding.clearSelection();
      const state=binding.getSnapshot();
      return {before,focused:isFocused(target??binding.region),disconnects,removedAtReaction,
       retired:action==='remove'?!current.isConnected:null,events,keys:state.selectedKeys,order:state.orderedRows.map(entry=>entry.key),
       dom:[...host.querySelectorAll('tbody tr[data-table-row-key]')].map(entry=>entry.dataset.tableRowKey)};
     }finally{binding.destroy();outer.remove();outside.remove();}
    },{mode,action,handoff});
    // The no-handoff removal case intentionally has no lifecycle hook: it
    // independently proves the native region fallback.
    const removing=action==='remove',reacting=removing&&handoff!=='none';
    expect(result).toEqual({before:true,focused:true,disconnects:reacting?1:0,removedAtReaction:reacting,
     retired:removing?true:null,events:removing?[]:[[]],keys:removing?[1]:[],order:removing?[2]:[1,2],
     dom:removing?['number:2']:['number:1','number:2']});
    expect(errors).toEqual([]);
   });
  }
 }
}


// Expected model, rendered rows, selection and emitted events are independent
// of the implementation's transaction/reconciliation strategy.
const originalTableState={keys:[1,2,3],sort:null,selected:['hidden',1],visible:[1],caption:'Initial',
 dom:['number:1','number:2','number:3'],header:null};
const replacementTableState={keys:[7,8],sort:null,selected:['hidden',7],visible:[7],caption:'Newer',
 dom:['number:7','number:8'],header:null};
const ascendingTableState={...originalTableState,keys:[2,3,1],sort:'ascending',header:'ascending',
 dom:['number:2','number:3','number:1']};
const descendingTableState={...originalTableState,keys:[1,3,2],sort:'descending',header:'descending',
 dom:['number:1','number:3','number:2']};
const outerTableState={keys:[4,5],sort:null,selected:[4],visible:[4],caption:'Outer',
 dom:['number:4','number:5'],header:null};
const destroyedTableState={...originalTableState,caption:null,dom:[]};
const recoveredTableState={...originalTableState,selected:[],visible:[],caption:'Recovered'};
const preparationCases=[
 ['sort-replace',replacementTableState],
 ['sort-other-sort',descendingTableState],
 ['sort-same-sort',ascendingTableState],
 ['sort-destroy',destroyedTableState],
 ['sort-throw',originalTableState],
 ['key-replace',replacementTableState],
 ['key-selection',{...originalTableState,selected:['hidden',2],visible:[2]}],
 ['key-destroy',destroyedTableState],
 ['key-throw',originalTableState],
 ['update-sort-replace',replacementTableState],
 ['update-sort-throw',originalTableState],
 ['sort-normal',ascendingTableState],
 ['key-normal',outerTableState],
];
for(const [kind,expected] of preparationCases){
 test('table preparation preserves authoritative state: '+kind,async({page})=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const result=await page.evaluate(kind=>{
   const host=document.createElement('div'),keep=document.createElement('span');host.append(keep);document.body.append(host);
   const original=[{id:1,value:30},{id:2,value:10},{id:3,value:20}];
   const replacement=[{id:7,value:70},{id:8,value:10}],outer=[{id:4,value:40},{id:5,value:5}];
   const ascending={key:'value',direction:'ascending'},descending={key:'value',direction:'descending'};
   let binding,armed=false,action=()=>{},notifications=[],events=[];
   const invoke=()=>{if(armed){armed=false;action();}};
   const columns=[{key:'value',label:'Value',sortable:true,value:row=>row.value,
    sortValue:row=>{if(kind.startsWith('sort')||kind.startsWith('update-sort'))invoke();return row.value;}}];
   binding=window.api.mountTable(host,{caption:'Initial',rows:original,rowKey:row=>{if(kind.startsWith('key'))invoke();return row.id;},
    columns,selectable:true,selectedKeys:['hidden',1],onSortChange:value=>events.push(value?.direction??null)});
   const prior=binding.getSnapshot(),body=host.querySelector('tbody'),nodes=[...body.rows];
   const read=()=>{const state=binding.getSnapshot();return {keys:state.orderedRows.map(x=>x.key),sort:state.sort?.direction??null,
    selected:state.selectedKeys,visible:state.visibleSelectedRows.map(x=>x.id),caption:host.querySelector('caption')?.textContent??null,
    dom:[...host.querySelectorAll('tbody tr[data-table-row-key]')].map(x=>x.dataset.tableRowKey),
    header:host.querySelector('[aria-sort]')?.getAttribute('aria-sort')??null};};
   const stop=binding.subscribe(()=>notifications.push(read()));
   let error=null;
   try{
    const actions={
     'sort-replace':()=>binding.update({rows:replacement,caption:'Newer',selectedKeys:['hidden',7]}),
     'sort-other-sort':()=>binding.setSort(descending),
     'sort-same-sort':()=>binding.setSort(ascending),
     'sort-destroy':()=>binding.destroy(),
     'sort-throw':()=>{throw Error('accessor failed');},
     'key-replace':()=>binding.update({rows:replacement,caption:'Newer',selectedKeys:['hidden',7]}),
     'key-selection':()=>binding.setSelectedKeys(['hidden',2]),
     'key-destroy':()=>binding.destroy(),
     'key-throw':()=>{throw Error('accessor failed');},
     'update-sort-replace':()=>binding.update({rows:replacement,caption:'Newer',selectedKeys:['hidden',7]}),
     'update-sort-throw':()=>{throw Error('accessor failed');},
     'sort-normal':()=>{},
     'key-normal':()=>{},
    };
    action=actions[kind];armed=true;
    try{
     if(kind.startsWith('key'))binding.update({rows:outer,caption:'Outer',selectedKeys:[4]});
     else if(kind.startsWith('update-sort'))binding.update({rows:outer,sort:ascending,caption:'Outer'});
     else if(kind==='sort-same-sort')host.querySelector('button[data-sort-key]').click();
     else binding.setSort(ascending);
    }catch(cause){error=cause.message;}
    const state=read(),sameSnapshot=prior===binding.getSnapshot(),sameNodes=nodes.length===body.rows.length&&nodes.every((x,i)=>x===body.rows[i]);
    const clean=host.children.length===1&&host.firstChild===keep;
    const committed=[...notifications];
    if(!kind.endsWith('destroy'))binding.update({rows:original,sort:null,caption:'Recovered',selectedKeys:[]});
    const recovery=kind.endsWith('destroy')?null:read();
    return {state,error,events,notifications:committed,sameSnapshot,sameNodes,clean,recovery};
   }finally{stop();binding.destroy();host.remove();}
  },kind);
  const destroyed=kind.endsWith('destroy'),thrown=kind.endsWith('throw'),unchanged=destroyed||thrown;
  expect(result).toMatchObject({state:expected,error:thrown?'accessor failed':null,events:[],
   notifications:unchanged?[]:[expected],sameSnapshot:unchanged,clean:destroyed,
   recovery:destroyed?null:recoveredTableState});
  if(unchanged)expect(result.sameNodes).toBe(true);
  expect(errors).toEqual([]);
 });
}
