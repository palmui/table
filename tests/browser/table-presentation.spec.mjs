import {test,expect} from './coverage-fixture.mjs';

test.beforeEach(async({page})=>{
 await page.goto('/tests/browser/fixture.html');
 await expect(page.locator('body')).toHaveAttribute('data-ready','true');
});

// Independent expected results, including the actual DOM and the snapshot
// observed synchronously by subscribers. The fixture uses the public binding.
const initial={
 state:{keys:[1,2,3],sort:null,selected:['hidden',1],visible:[1],all:false,mixed:true},
 caption:'Initial',headers:['Header Value'],
 rows:[
  {key:'number:1',text:'Cell 1:30',checked:true,label:'Choose 1'},
  {key:'number:2',text:'Cell 2:10',checked:false,label:'Choose 2'},
  {key:'number:3',text:'Cell 3:20',checked:false,label:'Choose 3'},
 ],
 empty:null,bulk:['Action Inspect'],count:'Count 2',sort:null,
};
const newer={
 state:{keys:[7,8],sort:null,selected:['hidden',7],visible:[7],all:false,mixed:true},
 caption:'Newer',headers:['Header Value'],
 rows:[
  {key:'number:7',text:'Cell 7:70',checked:true,label:'Choose 7'},
  {key:'number:8',text:'Cell 8:10',checked:false,label:'Choose 8'},
 ],
 empty:null,bulk:['Action Inspect'],count:'Count 2',sort:null,
};
const recovered={...initial,caption:'Recovered',state:{...initial.state,selected:[],visible:[],mixed:false},
 rows:initial.rows.map(row=>({...row,checked:false})),count:'Count 0'};
const outer={
 state:{keys:[4,5],sort:null,selected:[4],visible:[4],all:false,mixed:true},
 caption:'Outer',headers:['Header New value'],
 rows:[{key:'number:4',text:'Cell 4:40',checked:true,label:'Choose 4'},{key:'number:5',text:'Cell 5:5',checked:false,label:'Choose 5'}],
 empty:null,bulk:['Action Export'],count:'Count 1',sort:null,
};
const empty={...outer,state:{...outer.state,keys:[],visible:[],mixed:false},rows:[],empty:'No rows'};
const selected={...initial,state:{...initial.state,selected:[2],visible:[2]},count:'Count 1',
 rows:[{...initial.rows[0],checked:false},{...initial.rows[1],checked:true},initial.rows[2]]};
const sorted={...initial,state:{...initial.state,keys:[2,3,1],sort:'ascending'},
 rows:[initial.rows[1],initial.rows[2],initial.rows[0]],sort:'ascending'};
const cases=[
 ...['header','value','cell','empty','bulk','row-label','count-label'].flatMap(kind=>['throw','replace','destroy'].map(mode=>({kind,mode,operation:'update'}))),
 ...['row-label','count-label'].flatMap(kind=>['selection','sort'].flatMap(operation=>['throw','replace','destroy'].map(mode=>({kind,mode,operation})))),
 {kind:'cell',mode:'normal',operation:'update'},
 {kind:'empty',mode:'normal',operation:'update'},
 {kind:'count-label',mode:'normal',operation:'selection'},
 {kind:'count-label',mode:'normal',operation:'sort'},
];
for(const scenario of cases){
 const {kind,mode,operation}=scenario;
 test('table presentation: '+operation+' '+kind+' '+mode,async({page})=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const result=await page.evaluate(({kind,mode,operation})=>{
   const host=document.createElement('div'),keep=document.createElement('span');keep.textContent='keep';host.append(keep);document.body.append(host);
   const original=[{id:1,value:30},{id:2,value:10},{id:3,value:20}],replacement=[{id:7,value:70},{id:8,value:10}],outer=[{id:4,value:40},{id:5,value:5}];
   let armed=false,dead=false,callsAfterDestroy=0,notifications=[],binding;
   const invoke=name=>{
    if(dead)callsAfterDestroy++;
    if(!armed||name!==kind)return;
    armed=false;
    if(mode==='throw')throw Error('presentation failed');
    if(mode==='replace')binding.update({caption:'Newer',rows:replacement,columns,selectedKeys:['hidden',7],bulkActions,sort:null});
    if(mode==='destroy'){binding.destroy();dead=true;}
   };
   const columns=[{key:'value',label:'Value',sortable:true,value:row=>{invoke('value');return row.value;},sortValue:row=>row.value}];
   const bulkActions=[{id:'one',label:'Inspect'}];
   const options={caption:'Initial',rows:original,columns,rowKey:row=>row.id,selectable:true,selectedKeys:['hidden',1],bulkActions,
    renderHeader:({column})=>{invoke('header');return 'Header '+column.label;},
    renderCell:({row,document,value})=>{invoke('cell');const node=document.createElement('span');node.textContent='Cell '+row.id+':'+value;return node;},
    renderBulkAction:action=>{invoke('bulk');return 'Action '+action.label;},
    renderEmpty:()=>{invoke('empty');return 'No rows';},
    rowSelectionLabel:row=>{invoke('row-label');return 'Choose '+row.id;},
    selectedCountLabel:count=>{invoke('count-label');return 'Count '+count;},
   };
   binding=window.api.mountTable(host,options);
   const state=()=>{const s=binding.getSnapshot();return {keys:s.orderedRows.map(e=>e.key),sort:s.sort?.direction??null,selected:[...s.selectedKeys],visible:s.visibleSelectedRows.map(r=>r.id),all:s.allSelected,mixed:s.indeterminate};};
   const read=()=>({state:state(),caption:host.querySelector('caption')?.textContent??null,headers:[...host.querySelectorAll('thead th:not(.palm-ui-table__selection)')].map(e=>e.textContent),
    rows:[...host.querySelectorAll('tbody tr[data-table-row-key]')].map(e=>({key:e.dataset.tableRowKey,text:e.lastElementChild.textContent,checked:e.querySelector('input').checked,label:e.querySelector('input').getAttribute('aria-label')})),
    empty:host.querySelector('.palm-ui-table__empty')?.textContent??null,bulk:[...host.querySelectorAll('.palm-ui-table-bulk-actions__controls button')].map(e=>e.textContent),
    count:host.querySelector('.palm-ui-table-bulk-actions__summary')?.textContent??null,sort:host.querySelector('[aria-sort]')?.getAttribute('aria-sort')??null});
   const before=read(),prior=binding.getSnapshot(),body=host.querySelector('tbody'),nodes=[...body.children],header=host.querySelector('thead tr'),button=host.querySelector('.palm-ui-table-bulk-actions__controls button');
   const stop=binding.subscribe(()=>notifications.push(read()));
   let error=null;
   try{
    armed=true;
    try{
     if(operation==='update')binding.update({caption:'Outer',rows:kind==='empty'?[]:outer,columns:columns.map(c=>({...c,label:'New value'})),selectedKeys:[4],bulkActions:[{id:'two',label:'Export'}]});
     else if(operation==='selection')binding.setSelectedKeys([2]);
     else binding.setSort({key:'value',direction:'ascending'});
    }catch(e){error=e.message;}
    const after=read(),sameSnapshot=prior===binding.getSnapshot(),sameBody=host.querySelector('tbody')===body,sameNodes=nodes.length===body.children.length&&nodes.every((x,i)=>x===body.children[i]),sameHeader=host.querySelector('thead tr')===header,sameButton=host.querySelector('.palm-ui-table-bulk-actions__controls button')===button;
    const clean=host.children.length===1&&host.firstChild===keep;
    const committed=notifications.slice();
    if(!dead)binding.update({...options,caption:'Recovered',selectedKeys:[],sort:null});
    const recovery=dead?null:read();
    return {before,after,error,sameSnapshot,sameBody,sameNodes,sameHeader,sameButton,clean,notifications:committed,recovery,callsAfterDestroy};
   }finally{stop();binding.destroy();host.remove();}
  },scenario);
  expect(result.before).toEqual(initial);
  if(mode==='throw'){
   expect(result).toMatchObject({after:initial,error:'presentation failed',sameSnapshot:true,sameBody:true,sameNodes:true,sameHeader:true,sameButton:true,notifications:[],recovery:recovered});
  }else if(mode==='destroy'){
   expect(result).toMatchObject({after:{state:initial.state,caption:null,headers:[],rows:[],empty:null,bulk:[],count:null,sort:null},
    error:null,sameSnapshot:true,sameBody:false,sameNodes:true,clean:true,notifications:[],recovery:null,callsAfterDestroy:0});
  }else{
   const expected=mode==='replace'?newer:operation==='selection'?selected:operation==='sort'?sorted:kind==='empty'?empty:outer;
   expect(result).toMatchObject({after:expected,error:null,notifications:[expected],recovery:recovered});
  }
  expect(errors).toEqual([]);
 });
}
