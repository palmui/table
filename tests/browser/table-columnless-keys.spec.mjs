import {test,expect} from './coverage-fixture.mjs'

test.beforeEach(async({page})=>{
  await page.goto('/tests/browser/fixture.html')
  await expect(page.locator('body')).toHaveAttribute('data-ready','true')
})

for(const kind of ['duplicate','invalid','throw']){
  test('columnless mount validates row keys: '+kind,async({page})=>{
    const result=await page.evaluate(kind=>{
      const host=document.createElement('div'),keep=document.createElement('span')
      keep.textContent='keep';host.append(keep);document.body.append(host)
      const rows=kind==='duplicate'?[{id:1},{id:1}]:kind==='invalid'?[{id:1},{id:Infinity}]:[{id:1},{id:2}]
      let binding,error,calls=0
      try{
        try{binding=window.api.mountTable(host,{caption:'Invalid',rows,columns:[],rowKey:row=>{
          calls++;if(kind==='throw'&&row.id===2)throw Error('key failed');return row.id
        }})}catch(e){error=e.message}
        const untouched=host.children.length===1&&host.firstChild===keep
        binding?.destroy()
        // Failure must not keep the host bound or leave orphaned DOM.
        binding=window.api.mountTable(host,{caption:'Valid',rows:[{id:1},{id:'1'}],columns:[],rowKey:row=>row.id})
        const columnless={keys:binding.getSnapshot().orderedRows.map(e=>e.key),header:host.querySelectorAll('thead th').length,rows:host.querySelectorAll('tr[data-table-row-key]').length}
        binding.update({columns:[{key:'id',label:'ID',value:row=>String(row.id)}]})
        const restored=[...host.querySelectorAll('tr[data-table-row-key]')].map(e=>e.dataset.tableRowKey)
        return {error,calls,untouched,columnless,restored}
      }finally{binding?.destroy();host.remove()}
    },kind)
    expect(result).toEqual({error:kind==='duplicate'?'Duplicate table row key: number:1':kind==='invalid'?'Invalid table row key':'key failed',calls:2,untouched:true,columnless:{keys:[],header:0,rows:0},restored:['number:1','string:1']})
  })

  for(const initialColumns of [true,false]){
    test('columnless update rejects '+kind+' atomically; initial columns='+initialColumns,async({page})=>{
      const result=await page.evaluate(({kind,initialColumns})=>{
        const host=document.createElement('div'),keep=document.createElement('span')
        keep.textContent='keep';host.append(keep);document.body.append(host)
        const rows=[{id:1,name:'First'},{id:2,name:'Second'}]
        const columns=[{key:'name',label:'Name',value:row=>row.name}]
        let badCalls=0,notifications=[]
        const binding=window.api.mountTable(host,{caption:'Committed',rows,columns:initialColumns?columns:[],rowKey:row=>row.id,selectable:true,selectedKeys:['hidden',1]})
        const read=()=>{
          const s=binding.getSnapshot()
          return {caption:host.querySelector('caption').textContent,keys:s.orderedRows.map(e=>e.key),selected:[...s.selectedKeys],visible:s.visibleSelectedRows.map(r=>r.id),
            header:host.querySelectorAll('thead th').length,rows:[...host.querySelectorAll('tr[data-table-row-key]')].map(e=>[e.dataset.tableRowKey,e.lastElementChild.textContent])}
        }
        const original=binding.getSnapshot(),before=read(),html=host.innerHTML,children=[...host.querySelectorAll('*')]
        const stop=binding.subscribe(()=>notifications.push(read()))
        try{
          let error=null
          const badRows=kind==='duplicate'?[{id:9},{id:9}]:kind==='invalid'?[{id:9},{id:NaN}]:[{id:9},{id:10}]
          try{binding.update({caption:'Pending invalid',rows:badRows,columns:[],selectedKeys:[9],rowKey:row=>{
            badCalls++;if(kind==='throw'&&row.id===10)throw Error('key failed');return row.id
          }})}catch(e){error=e.message}
          const after=read(),sameSnapshot=original===binding.getSnapshot(),sameHtml=host.innerHTML===html,now=[...host.querySelectorAll('*')],sameNodes=now.length===children.length&&now.every((node,i)=>node===children[i]),published=notifications.slice()
          const attempts=badCalls;let recovery=null,recoveryError=null
          try{binding.update({columns});recovery=read()}catch(e){recoveryError=e.message}
          return {error,badCalls:attempts,before,after,sameSnapshot,sameHtml,sameNodes,published,recovery,recoveryError}
        }finally{stop();binding.destroy();host.remove()}
      },{kind,initialColumns})
      const before={caption:'Committed',keys:initialColumns?[1,2]:[],selected:['hidden',1],visible:initialColumns?[1]:[],header:initialColumns?2:0,
        rows:initialColumns?[['number:1','First'],['number:2','Second']]:[]}
      expect(result.before).toEqual(before)
      expect(result).toMatchObject({
        error:kind==='duplicate'?'Duplicate table row key: number:9':kind==='invalid'?'Invalid table row key':'key failed',
        badCalls:2,after:before,sameSnapshot:true,sameHtml:true,sameNodes:true,published:[],recoveryError:null,
        recovery:{caption:'Committed',keys:[1,2],selected:['hidden',1],visible:[1],header:2,rows:[['number:1','First'],['number:2','Second']]}
      })
    })
  }
}

test('valid columnless rows remain hidden and are restored without resupplying data',async({page})=>{
  const result=await page.evaluate(()=>{
    const host=document.createElement('div');document.body.append(host)
    const calls={key:0,value:0},rows=[{id:1,name:'Old'}],columns=[{key:'name',label:'Name',value:row=>{calls.value++;return row.name}}]
    const rowKey=row=>{calls.key++;return row.id}
    const binding=window.api.mountTable(host,{caption:'Old',rows,columns,rowKey,selectable:true,selectedKeys:['hidden',1]})
    try{
      calls.key=0;calls.value=0
      binding.update({caption:'Columnless',columns:[],rows:[{id:1,name:'New number'},{id:'1',name:'New string'}]})
      const s=binding.getSnapshot()
      const hidden={calls:{...calls},keys:s.orderedRows.map(x=>x.key),selected:[...s.selectedKeys],visible:s.visibleSelectedRows.length,
        caption:host.querySelector('caption').textContent,header:host.querySelectorAll('thead th').length,rows:host.querySelectorAll('tr[data-table-row-key]').length}
      binding.update({columns})
      return {hidden,shown:{keys:binding.getSnapshot().orderedRows.map(x=>x.key),selected:[...binding.getSnapshot().selectedKeys],rows:[...host.querySelectorAll('tr[data-table-row-key]')].map(e=>[e.dataset.tableRowKey,e.lastElementChild.textContent])}}
    }finally{binding.destroy();host.remove()}
  })
  expect(result).toEqual({hidden:{calls:{key:2,value:0},keys:[],selected:['hidden',1],visible:0,caption:'Columnless',header:0,rows:0},
    shown:{keys:[1,'1'],selected:['hidden',1],rows:[['number:1','New number'],['string:1','New string']]}})
})
