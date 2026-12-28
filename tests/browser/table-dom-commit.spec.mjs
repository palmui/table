import {test,expect} from './coverage-fixture.mjs';

test.beforeEach(async({page})=>{
 await page.goto('/tests/browser/fixture.html');
 await expect(page.locator('body')).toHaveAttribute('data-ready','true');
});

// Native DOM reactions are not mocked. Check the visible table and public
// snapshot at every notification, including intermediate committed states.
for(const site of ['header-connect','header-disconnect','cell-connect','cell-disconnect','bulk-connect','bulk-disconnect','focused-cell-disconnect']){
 for(const action of ['replace','selection','sort','destroy','multiple']){
  test('table commit respects '+action+' from '+site,async({page})=>{
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   const result=await page.evaluate(({site,action})=>{
    const host=document.createElement('div'),keep=document.createElement('span');host.append(keep);document.body.append(host);
    const original=[{id:1,value:30},{id:2,value:10},{id:3,value:20}],replacement=[{id:7,value:70},{id:8,value:10}],outer=[{id:4,value:40},{id:5,value:5}];
    const columns=[{key:'value',label:'Value',sortable:true,value:r=>r.value}],actions=[{id:'one',label:'Inspect'}],name='x-table-commit-probe';
    let binding,armed=false,entered=0,afterDestroy=0,dead=false,innerError=null,focusedCell,focusedBefore=false,removedAtReaction=false;
    const notifications=[],events=[];
    function handoff(){
     if(dead){afterDestroy++;return;}
     if(!armed)return;
     armed=false;entered++;
     try{
      if(action==='replace'||action==='multiple')binding.update({caption:'Newer',rows:replacement,columns,selectedKeys:['hidden',7],bulkActions:actions,sort:null});
      if(action==='selection')binding.setSelectedKeys([5]);
      if(action==='sort'||action==='multiple')binding.setSort({key:'value',direction:'ascending'});
      if(action==='multiple')binding.setSelectedKeys([8]);
      if(action==='destroy'){binding.destroy();dead=true;}
     }catch(e){innerError=e.message;}
    }
    customElements.define(name,class extends HTMLElement{
     connectedCallback(){if(this.dataset.site+'-connect'===site||dead)handoff();}
     disconnectedCallback(){
      // Browsers need not dispatch blur when removing a focused subtree.
      // Use the real removal reaction of the particular focused cell instead.
      if(site==='focused-cell-disconnect'&&this===focusedCell&&armed)removedAtReaction=!this.isConnected;
      if(site==='focused-cell-disconnect'?this===focusedCell:this.dataset.site+'-disconnect'===site)handoff();
     }
    });
    function node(type,text){const el=document.createElement(name);el.dataset.site=type;el.textContent=text;return el;}
    const config={caption:'Initial',rows:original,columns,rowKey:r=>r.id,selectable:true,selectedKeys:['hidden',1],bulkActions:actions,
     renderHeader:({column})=>node('header','Header '+column.label),
     renderCell:({row,value})=>{
      if(site!=='focused-cell-disconnect')return node('cell','Cell '+row.id+':'+value);
      const wrapper=node('focused-cell',''),input=document.createElement('input');
      input.value=String(row.id);wrapper.append(input);return wrapper;
     },
     renderBulkAction:a=>node('bulk','Action '+a.label),
     selectedCountLabel:n=>'Count '+n,onSortChange:s=>events.push(['sort',s?.direction??null]),onSelectionChange:keys=>events.push(['selection',keys])};
    binding=window.api.mountTable(host,config);
    const prior=binding.getSnapshot();
    const read=()=>{const s=binding.getSnapshot();return {keys:s.orderedRows.map(e=>e.key),sort:s.sort?.direction??null,selected:[...s.selectedKeys],visible:s.visibleSelectedRows.map(r=>r.id),caption:host.querySelector('caption')?.textContent??null,
     headers:[...host.querySelectorAll('thead th:not(.palm-ui-table__selection)')].map(e=>e.textContent),
     dom:[...host.querySelectorAll('tbody tr[data-table-row-key]')].map(e=>({key:e.dataset.tableRowKey,checked:e.querySelector('input[data-table-select-row]')?.checked??null,
      text:site==='focused-cell-disconnect'?e.lastElementChild?.querySelector('input')?.value??null:e.lastElementChild?.textContent??null})),
     bulk:[...host.querySelectorAll('.palm-ui-table-bulk-actions__controls button')].map(e=>e.textContent),
     count:host.querySelector('.palm-ui-table-bulk-actions__summary')?.textContent??null,headerSort:host.querySelector('[aria-sort]')?.getAttribute('aria-sort')??null};};
    const stop=binding.subscribe(()=>notifications.push(read()));
    if(site==='focused-cell-disconnect'){
     const input=host.querySelector('tbody td:last-child input');
     focusedCell=input.parentElement;input.focus();focusedBefore=document.activeElement===input;
    }
    let error=null;
    try{
     armed=true;
     try{binding.update({caption:'Outer',rows:outer,columns:columns.map(c=>({...c,label:'New value'})),selectedKeys:[4],bulkActions:[{id:'two',label:'Export'}]});}catch(e){error=e.message;}
     const after=read(),saved=notifications.slice(),sameSnapshot=prior===binding.getSnapshot(),clean=host.children.length===1&&host.firstChild===keep;
     let recovery=null;if(!dead){binding.update({...config,caption:'Recovered',rows:original,selectedKeys:[],sort:null});recovery=read();}
     return {entered,error,innerError,afterDestroy,after,notifications:saved,events,sameSnapshot,clean,recovery,
      focusedBefore,removedAtReaction,focusedCellRetired:focusedCell?!focusedCell.isConnected:null};
    }finally{stop();binding.destroy();host.remove();}
   },{site,action});
   const cellText={1:'Cell 1:30',2:'Cell 2:10',3:'Cell 3:20',4:'Cell 4:40',5:'Cell 5:5',7:'Cell 7:70',8:'Cell 8:10'};
   const state=(keys,sort,selected,visible,caption,header,bulk)=>({keys,sort,selected,visible,caption,headers:[header],
    dom:keys.map(key=>({key:'number:'+key,checked:selected.includes(key),text:site==='focused-cell-disconnect'?String(key):cellText[key]})),bulk:[bulk],count:'Count '+selected.length,headerSort:sort});
   const outer=state([4,5],null,[4],[4],'Outer','Header New value','Action Export');
   const replacement=state([7,8],null,['hidden',7],[7],'Newer','Header Value','Action Inspect');
   const selection=state([4,5],null,[5],[5],'Outer','Header New value','Action Export');
   const sorted=state([5,4],'ascending',[4],[4],'Outer','Header New value','Action Export');
   const replacementSorted=state([8,7],'ascending',['hidden',7],[7],'Newer','Header Value','Action Inspect');
   const replacementSelected=state([8,7],'ascending',[8],[8],'Newer','Header Value','Action Inspect');
   const recovered=state([1,2,3],null,[],[],'Recovered','Header Value','Action Inspect');
   const expected={replace:[outer,replacement],selection:[outer,selection],sort:[outer,sorted],multiple:[outer,replacement,replacementSorted,replacementSelected]};
   expect(result).toMatchObject({entered:1,error:null,innerError:null,afterDestroy:0,events:[]});
   if(site==='focused-cell-disconnect')expect(result).toMatchObject({focusedBefore:true,removedAtReaction:true,focusedCellRetired:true});
   if(action==='destroy'){
    expect(result).toMatchObject({after:{keys:[1,2,3],sort:null,selected:['hidden',1],visible:[1],caption:null,headers:[],dom:[],bulk:[],count:null,headerSort:null},
     notifications:[],sameSnapshot:true,clean:true,recovery:null});
   }else{
    expect(result.notifications).toEqual(expected[action]);
    expect(result.after).toEqual(expected[action].at(-1));
    expect(result.recovery).toEqual(recovered);
   }
   expect(errors).toEqual([]);
  });
 }
}

for(const kind of ['failure','subscriber','destroy']){
 test('table deferred commits preserve ordering and recovery: '+kind,async({page})=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const result=await page.evaluate(kind=>{
   const host=document.createElement('div'),keep=document.createElement('span');host.append(keep);document.body.append(host);
   const original=[{id:1,value:30},{id:2,value:10}],outer=[{id:4,value:40},{id:5,value:5}],replacement=[{id:7,value:70},{id:8,value:10}];
   const columns=[{key:'value',label:'Value',sortable:true,value:r=>r.value}],name='x-table-queue-probe';
   let binding,armed=false,entered=0,innerError=null,outerError=null,subscriberQueued=false;
   customElements.define(name,class extends HTMLElement{connectedCallback(){
    if(!armed)return;armed=false;entered++;
    try{
     if(kind==='failure'){binding.update({rows:[replacement[0],replacement[0]]});binding.setSelectedKeys([5]);}
     else if(kind==='subscriber'){binding.update({rows:replacement,caption:'Queued'});binding.setSort({key:'value',direction:'ascending'});}
     else if(kind==='destroy'){binding.update({rows:replacement,caption:'Queued'});binding.destroy();binding.setSelectedKeys([8]);}
    }catch(e){innerError=e.message;}
   }});
   binding=window.api.mountTable(host,{caption:'Initial',rows:original,columns,rowKey:r=>r.id,selectable:true,selectedKeys:[1],
    renderCell:({row,document})=>{const el=document.createElement(name);el.textContent=String(row.id);return el;}});
   const prior=binding.getSnapshot(),snapshots=[];
   const read=()=>{const s=binding.getSnapshot();return {keys:s.orderedRows.map(e=>e.key),sort:s.sort?.direction??null,selected:[...s.selectedKeys],caption:host.querySelector('caption')?.textContent??null,
    dom:[...host.querySelectorAll('tbody tr[data-table-row-key]')].map(e=>Number(e.dataset.tableRowKey.slice(7))),
    checked:[...host.querySelectorAll('tbody tr[data-table-row-key]')].filter(e=>e.querySelector('input')?.checked).map(e=>Number(e.dataset.tableRowKey.slice(7)))};};
   const unsubscribe=binding.subscribe(()=>{
    const current=read();snapshots.push(current);
    if(kind==='subscriber'&&current.caption==='Outer'&&!subscriberQueued){subscriberQueued=true;binding.update({caption:'Subscriber',rows:[{id:9,value:90}],sort:null,selectedKeys:[9]});}
   });
   try{
    armed=true;try{binding.update({caption:'Outer',rows:outer,selectedKeys:[4]});}catch(e){outerError=e.message;}
    const state=read(),sameSnapshot=prior===binding.getSnapshot(),clean=host.children.length===1&&host.firstChild===keep,committed=snapshots.slice();
    let recovery=null;if(kind!=='destroy'){binding.update({caption:'Recovered',rows:original,selectedKeys:[2],sort:null});recovery=read();}
    return {entered,innerError,outerError,state,snapshots:committed,sameSnapshot,clean,recovery};
   }finally{unsubscribe();binding.destroy();host.remove();}
  },kind);
  const state=(keys,sort,selected,caption,checked)=>({keys,sort,selected,caption,dom:keys,checked});
  const outer=state([4,5],null,[4],'Outer',[4]);
  const recovered=state([1,2],null,[2],'Recovered',[2]);
  expect(result).toMatchObject({entered:1,innerError:null});
  if(kind==='destroy'){
   expect(result).toMatchObject({outerError:null,state:{keys:[1,2],sort:null,selected:[1],caption:null,dom:[],checked:[]},snapshots:[],sameSnapshot:true,clean:true,recovery:null});
  }else if(kind==='failure'){
   const final=state([4,5],null,[5],'Outer',[5]);
   expect(result).toMatchObject({outerError:'Duplicate table row key: number:7',state:final,snapshots:[outer,final],recovery:recovered});
  }else{
   const final=state([9],null,[9],'Subscriber',[9]);
   expect(result).toMatchObject({outerError:null,state:final,snapshots:[outer,state([7,8],null,[4],'Queued',[]),state([8,7],'ascending',[4],'Queued',[]),final],recovery:recovered});
  }
  expect(errors).toEqual([]);
 });
}
