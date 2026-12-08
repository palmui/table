import {test,expect} from '@playwright/test';

test('large semantic tables retain row identity, sorting and selection across mount and teardown',async({page})=>{
 test.setTimeout(120000);
 await page.goto('/tests/browser/fixture.html');
 await expect(page.locator('body')).toHaveAttribute('data-ready','true');
 const results=await page.evaluate(()=>{
   const {mountTable}=window.api;
   const samples=[];
   for(const count of [100,1000,10000]){
     const host=document.createElement('div');document.body.append(host);
     const rows=Array.from({length:count},(_,id)=>({id,value:count-id}));
     let binding,reads=0;
     const measure=fn=>{const start=performance.now();fn();return performance.now()-start;};
     try{
       const mountMs=measure(()=>{binding=mountTable(host,{caption:'Scale test',rows,rowKey:row=>row.id,
         columns:[{key:'value',label:'Value',sortable:true,value:row=>row.value,sortValue:row=>{reads++;return row.value;}}],
         selectable:true,selectedKeys:[-1]});});
       const body=host.querySelector('tbody'),retained=body.firstElementChild;
       const sortMs=measure(()=>binding.setSort({key:'value',direction:'ascending'}));
       const ordered=binding.getSnapshot().orderedRows;
       const selectionMs=measure(()=>binding.setSelectedKeys([-1,0,count-1]));
       const state=binding.getSnapshot();
       const invariants={rows:body.children.length,first:ordered[0].key,last:ordered.at(-1).key,
         retained:body.lastElementChild===retained,accessorReads:reads,selected:[...state.selectedKeys],
         visibleSelected:state.visibleSelectedRows.length,mixed:state.indeterminate};
       const destroyMs=measure(()=>binding.destroy());binding=undefined;
       samples.push({count,mountMs,sortMs,selectionMs,destroyMs,...invariants,remainingNodes:host.children.length});
     }finally{binding?.destroy();host.remove();}
   }
   return samples;
 });
 for(const sample of results){
   const {count,mountMs,sortMs,selectionMs,destroyMs,...invariants}=sample;
   expect(invariants).toEqual({rows:count,first:count-1,last:0,retained:true,accessorReads:count,
     selected:[-1,0,count-1],visibleSelected:2,mixed:true,remainingNodes:0});
   // Record timings without machine-dependent pass/fail thresholds.
   console.log('TABLE_SCALE '+JSON.stringify({count,mountMs,sortMs,selectionMs,destroyMs}));
 }
});

test('large context-menu tables update only the affected triggers and release their bindings',async({page})=>{
 test.setTimeout(120000);
 await page.goto('/tests/browser/fixture.html');await expect(page.locator('body')).toHaveAttribute('data-ready','true');
 const result=await page.evaluate(()=>{
  const host=document.createElement('div');host.style.cssText='position:fixed;top:24px;left:24px;width:440px;height:340px;overflow:auto';document.body.append(host);
  const rows=Array.from({length:3000},(_,id)=>({id,value:id}));
  let calls=0;
  const start=performance.now();
  const binding=window.api.mountTable(host,{caption:'Context scale',rows,rowKey:row=>row.id,columns:[{key:'value',label:'Value',value:row=>row.value}],
   rowMenu:()=>{calls++;return [{id:'g',items:[{id:'inspect',label:'Inspect'}]}]}});
  const mountMs=performance.now()-start,body=host.querySelector('tbody'),first=body.firstElementChild,second=first.nextElementSibling,last=body.lastElementChild;
  const observer=new MutationObserver(()=>{});
  observer.observe(body,{subtree:true,attributes:true,attributeFilter:['aria-expanded','aria-controls','aria-haspopup']});
  const invoke=row=>row.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}));
  try{
   invoke(first);const initial=observer.takeRecords();
   invoke(second);const switched=observer.takeRecords();
   const changed=[...new Set(switched.map(record=>record.target))];
   const expanded=body.querySelectorAll('tr[aria-expanded=true]').length;
   binding.destroy();
   const clean=host.children.length===0&&!first.hasAttribute('aria-haspopup')&&!second.hasAttribute('aria-haspopup')&&!last.hasAttribute('aria-haspopup');
   return {mountMs,calls,initial:initial.length,changed:changed.length,onlyTouched:changed.every(node=>node===first||node===second),expanded,clean};
  }finally{observer.disconnect();binding.destroy();host.remove();}
 });
 console.log('TABLE_CONTEXT_SCALE '+JSON.stringify(result));
 expect(result).toMatchObject({calls:2,changed:2,onlyTouched:true,expanded:1,clean:true});
 expect(result.initial).toBeLessThanOrEqual(3);
});
