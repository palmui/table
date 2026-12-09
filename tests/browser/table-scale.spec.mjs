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
       const body=host.querySelector('tbody'),originals=[...body.rows];
       const sortMs=measure(()=>binding.setSort({key:'value',direction:'ascending'}));
       const ordered=binding.getSnapshot().orderedRows;
       const selectionMs=measure(()=>binding.setSelectedKeys([-1,0,count-1]));
       const state=binding.getSnapshot(),rendered=[...body.rows];
       const invariants={rows:rendered.length,first:ordered[0].key,last:ordered.at(-1).key,
         retained:rendered.length===count&&rendered.every((row,i)=>row===originals[count-1-i]),
         order:ordered.length===count&&ordered.every((entry,i)=>entry.key===count-1-i&&entry.row===rows[count-1-i]),
         renderedValues:rendered.length===count&&rendered.every((row,i)=>row.lastElementChild.textContent===String(i+1)),
         accessorReads:reads,selected:[...state.selectedKeys],
         visibleSelected:state.visibleSelectedRows.map(row=>row.id),mixed:state.indeterminate,
         checked:rendered.filter(row=>row.querySelector('input[data-table-select-row]').checked).map(row=>row.dataset.tableRowKey),
         headerMixed:host.querySelector('input[data-table-select-all]').indeterminate};
       const destroyMs=measure(()=>binding.destroy());binding=undefined;
       samples.push({count,mountMs,sortMs,selectionMs,destroyMs,...invariants,remainingNodes:host.children.length});
     }finally{binding?.destroy();host.remove();}
   }
   return samples;
 });
 for(const sample of results){
   const {count,mountMs,sortMs,selectionMs,destroyMs,...invariants}=sample;
   expect(invariants).toEqual({rows:count,first:count-1,last:0,retained:true,accessorReads:count,
     order:true,renderedValues:true,selected:[-1,0,count-1],visibleSelected:[0,count-1],mixed:true,
     checked:['number:'+String(count-1),'number:0'],headerMixed:true,remainingNodes:0});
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
   const menu=host.querySelector('[role=menu]');
   const firstOpen=first.getAttribute('aria-expanded')==='true'&&first.getAttribute('aria-controls')===menu?.id&&menu.matches(':popover-open');
   invoke(second);const switched=observer.takeRecords();
   const secondOpen=second.getAttribute('aria-expanded')==='true'&&second.getAttribute('aria-controls')===menu?.id&&menu.matches(':popover-open')&&first.getAttribute('aria-expanded')==='false'&&!first.hasAttribute('aria-controls');
   const changed=[...new Set(switched.map(record=>record.target))];
   const expanded=body.querySelectorAll('tr[aria-expanded=true]').length;
   binding.destroy();
   const clean=host.children.length===0&&!first.hasAttribute('aria-haspopup')&&!second.hasAttribute('aria-haspopup')&&!last.hasAttribute('aria-haspopup');
   const released=[first,second,last].every(row=>!row.hasAttribute('aria-expanded')&&!row.hasAttribute('aria-controls')&&!row.hasAttribute('aria-haspopup'));
   return {mountMs,calls,initial:initial.length,firstOpen,secondOpen,changed:changed.length,onlyTouched:changed.every(node=>node===first||node===second),expanded,clean,released};
  }finally{observer.disconnect();binding.destroy();host.remove();}
 });
 console.log('TABLE_CONTEXT_SCALE '+JSON.stringify(result));
 expect(result).toMatchObject({calls:2,firstOpen:true,secondOpen:true,changed:2,onlyTouched:true,expanded:1,clean:true,released:true});
 expect(result.initial).toBeGreaterThan(0);
 expect(result.initial).toBeLessThanOrEqual(3);
});


test('moving the first row to the end does not disturb an unchanged focused input',async({page})=>{
 await page.goto('/tests/browser/fixture.html');
 await expect(page.locator('body')).toHaveAttribute('data-ready','true');
 const result=await page.evaluate(()=>{
  const host=document.createElement('div');document.body.append(host);
  const rows=Array.from({length:3000},(_,id)=>({id,value:id}));
  const binding=window.api.mountTable(host,{caption:'Reorder test',rows,rowKey:row=>row.id,
   columns:[{key:'value',label:'Value',value:row=>row.value}],selectable:true,selectedKeys:['hidden',2],
   renderCell:({row,document})=>{const input=document.createElement('input');input.value=String(row.value);return input;}});
  const body=host.querySelector('tbody'),originals=[...body.rows],target=originals[2].querySelector('td:last-child input');
  let blur=0,focus=0;target.focus();target.setSelectionRange(0,1);
  target.addEventListener('blur',()=>blur++);target.addEventListener('focus',()=>focus++);
  const observer=new MutationObserver(()=>{});observer.observe(body,{childList:true});
  try{
   const next=[...rows.slice(1),rows[0]];
   binding.update({rows:next});
   const records=observer.takeRecords(),removed=records.flatMap(r=>[...r.removedNodes]),added=records.flatMap(r=>[...r.addedNodes]);
   return {removed:removed.length,added:added.length,onlyMoved:removed[0]===originals[0]&&added[0]===originals[0],
    ordered:[...body.rows].every((row,i)=>row===originals[next[i].id])&&body.rows.length===rows.length,
    snapshot:binding.getSnapshot().orderedRows.every((row,i)=>row.key===next[i].id),
    focused:document.activeElement===target,selection:[target.selectionStart,target.selectionEnd],blur,focus,
    selected:binding.getSnapshot().selectedKeys,visibleSelected:binding.getSnapshot().visibleSelectedRows.map(row=>row.id)};
  }finally{observer.disconnect();binding.destroy();host.remove();}
 });
 expect(result).toEqual({removed:1,added:1,onlyMoved:true,ordered:true,snapshot:true,focused:true,selection:[0,1],
  blur:0,focus:0,selected:['hidden',2],visibleSelected:[2]});
});

test('keyed row updates use only the necessary moves across mixed insertions, removals and permutations',async({page})=>{
 await page.goto('/tests/browser/fixture.html');
 await expect(page.locator('body')).toHaveAttribute('data-ready','true');
 const result=await page.evaluate(()=>{
  const host=document.createElement('div');document.body.append(host);
  let seed=0x5aa5a55a;const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  const pool=[...Array.from({length:24},(_,id)=>({id,value:id})),{id:'1',value:'text one'},{id:'',value:'empty'}];
  const shuffle=items=>{const values=[...items];for(let i=values.length-1;i>0;i--){const j=random(i+1);[values[i],values[j]]=[values[j],values[i]];}return values;};
  let current=pool.slice(0,12);
  const binding=window.api.mountTable(host,{caption:'Reconcile test',rows:current,rowKey:row=>row.id,
   columns:[{key:'value',label:'Value',value:row=>row.value}],selectable:true,selectedKeys:['hidden',1,'1']});
  const body=host.querySelector('tbody'),observer=new MutationObserver(()=>{});observer.observe(body,{childList:true});
  const identity=key=>typeof key+':'+String(key);
  // Independent quadratic LCS reference over typed keys, not the production LIS.
  function common(a,b){
   const lengths=Array.from({length:a.length+1},()=>Array(b.length+1).fill(0));
   for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)
    lengths[i][j]=a[i-1]===b[j-1]?lengths[i-1][j-1]+1:Math.max(lengths[i-1][j],lengths[i][j-1]);
   return lengths[a.length][b.length];
  }
  const failures=[];let totalMoves=0,minimumMoves=0;
  try{
   for(let round=0;round<1000;round++){
    const next=round%4===0?shuffle(current):shuffle(pool).slice(0,random(pool.length+1));
    const oldKeys=current.map(row=>row.id),keys=next.map(row=>row.id);
    const prior=new Map([...body.querySelectorAll('tr[data-table-row-key]')].map(row=>[row.dataset.tableRowKey,row]));
    const minimum=keys.filter(key=>oldKeys.includes(key)).length-common(oldKeys,keys);
    observer.takeRecords();binding.update({rows:next});
    const records=observer.takeRecords(),removed=new Set(records.flatMap(r=>[...r.removedNodes]));
    const moves=records.flatMap(r=>[...r.addedNodes]).filter(node=>removed.has(node)&&node.hasAttribute('data-table-row-key')).length;
    const rendered=[...body.querySelectorAll('tr[data-table-row-key]')];
    const state=binding.getSnapshot();
    const retained=rendered.every(row=>!prior.has(row.dataset.tableRowKey)||prior.get(row.dataset.tableRowKey)===row);
    const order=JSON.stringify(rendered.map(row=>row.dataset.tableRowKey))===JSON.stringify(keys.map(identity));
    const correctModel=JSON.stringify(state.orderedRows.map(row=>row.key))===JSON.stringify(keys);
    const expected=keys.filter(key=>key===1||key==='1');
    const selection=JSON.stringify(state.visibleSelectedRows.map(row=>row.id))===JSON.stringify(expected)&&
     JSON.stringify(state.selectedKeys)===JSON.stringify(['hidden',1,'1'])&&
     rendered.every((row,i)=>row.querySelector('input[data-table-select-row]').checked===(keys[i]===1||keys[i]==='1'))&&
     host.querySelector('input[data-table-select-all]').indeterminate===(expected.length>0&&expected.length<keys.length)&&
     host.querySelector('input[data-table-select-all]').checked===(keys.length>0&&expected.length===keys.length);
    totalMoves+=moves;minimumMoves+=minimum;
    if(!retained||!order||!correctModel||!selection||moves!==minimum)
     failures.push({round,retained,order,correctModel,selection,moves,minimum,oldKeys,keys});
    current=next;
   }
   binding.destroy();
   return {totalMoves,minimumMoves,failures,clean:host.children.length===0};
  }finally{observer.disconnect();binding.destroy();host.remove();}
 });
 expect(result.failures).toEqual([]);
 expect(result.totalMoves).toBe(result.minimumMoves);
 expect(result.clean).toBe(true);
});
