import {test,expect} from './coverage-fixture.mjs';
test.beforeEach(async({page})=>{await page.goto('/tests/browser/fixture.html');await expect(page.locator('body')).toHaveAttribute('data-ready','true');});
test('native table uses stable local sorting and preserves row DOM and typed identity',async({page})=>{
 const table=page.getByRole('table',{name:'Records'}),first=table.locator('tbody tr[data-table-row-key="number:1"]');
 await first.evaluate(el=>el.dataset.identity='stable');
 const sort=table.getByRole('button',{name:'Value',exact:true});await sort.click();
 await expect(table.locator('th[aria-sort]')).toHaveAttribute('aria-sort','ascending');
 const order=()=>page.evaluate(()=>window.api.binding.getSnapshot().orderedRows.map(x=>x.key));
 expect(await order()).toEqual([4,'1',1,3]);
 await expect(first).toHaveAttribute('data-identity','stable');await expect(table.locator('tbody img')).toHaveCount(0);
 await sort.click();expect(await order()).toEqual([1,'1',4,3]);
 await sort.click();expect(await order()).toEqual([1,'1',3,4]);await expect(sort).toBeFocused();
 await page.evaluate(()=>window.api.binding.update({sortMode:'manual'}));await sort.click();
 expect(await order()).toEqual([1,'1',3,4]);await expect(table.locator('th[aria-sort]')).toHaveAttribute('aria-sort','ascending');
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
 await page.getByRole('button',{name:'Hide',exact:true}).click();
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
 await page.evaluate(()=>{window.api.binding.setSelectedKeys([1]);window.api.binding.setSort({key:'value',direction:'ascending'});});
 await expect(all).toHaveJSProperty('indeterminate',true);
 expect(await page.evaluate(()=>{try{window.api.binding.update({rows:[window.api.rows[0],window.api.rows[0]]});return false;}catch{return true;}})).toBe(true);
 await expect(table.locator('tbody tr')).toHaveCount(4);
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
  await icon.evaluate(el=>el.setAttribute('data-identity','stable'))
  expect(await paths()).toEqual(["M3 9l4 -4l4 4m-4 -4v14","M21 15l-4 4l-4 -4m4 4v-14"])
  await sort.click();expect(await paths()).toEqual(["M12 5l0 14","M18 11l-6 -6","M6 11l6 -6"])
  await sort.click();expect(await paths()).toEqual(["M12 5l0 14","M18 13l-6 6","M6 13l6 6"])
  await sort.click();expect(await paths()).toEqual(["M3 9l4 -4l4 4m-4 -4v14","M21 15l-4 4l-4 -4m4 4v-14"])
  await expect(icon).toHaveAttribute('data-identity','stable')
  await expect(sort).toBeFocused()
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
     const binding=window.api.mountTable(host,{caption:'Focus contract',rows,rowKey:row=>row.id,
      columns:[{key:'value',label:'Value',sortable:true,value:row=>row.value}],
      selectable:true,selectedKeys:[1],controlledSelection:action==='controlledClear',
      bulkActions:[{id:'inspect',label:'Inspect'}],
      renderCell:({row,document})=>{const el=document.createElement('input');el.value=row.value;return el;},
      onSelectionChange:keys=>{
       events.push([...keys]);
       if(action==='controlledClear')binding.setSelectedKeys(keys);
       target?.focus();
      }});
     try{
      const isFocused=el=>el.getRootNode().activeElement===el;
      const current=action==='remove'?host.querySelector('tbody tr[data-table-row-key="number:1"] td:last-child input'):host.querySelector('.palm-ui-table-bulk-actions__clear');
      current.focus();const before=isFocused(current);
      let blur=0;
      if(action==='remove')current.addEventListener('blur',()=>{blur++;target?.focus();});
      if(action==='remove')binding.update({rows:[rows[1]]});
      else binding.clearSelection();
      const state=binding.getSnapshot();
      return {before,focused:isFocused(target??binding.region),blur,events,keys:state.selectedKeys,order:state.orderedRows.map(entry=>entry.key)};
     }finally{binding.destroy();outer.remove();outside.remove();}
    },{mode,action,handoff});
    expect(result).toEqual({before:true,focused:true,blur:action==='remove'?1:0,
     events:action==='remove'?[]:[[]],keys:action==='remove'?[1]:[],order:action==='remove'?[2]:[1,2]});
    expect(errors).toEqual([]);
   });
  }
 }
}
