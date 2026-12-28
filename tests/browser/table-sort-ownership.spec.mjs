import {test,expect} from './coverage-fixture.mjs'

const original=[3,1,'1',4],valueAscending=[3,'1',4,1],valueDescending=[1,'1',4,3]
const identifierAscending=['1',3,4,1],identifierDescending=[1,4,3,'1']
const paths={
  none:['M3 9l4 -4l4 4m-4 -4v14','M21 15l-4 4l-4 -4m4 4v-14'],
  ascending:['M12 5l0 14','M18 11l-6 -6','M6 11l6 -6'],
  descending:['M12 5l0 14','M18 13l-6 6','M6 13l6 6']
}
const makeSort=(key,direction)=>({key,direction})

for(const mode of ['local','manual','controlled']){
  test(`exactly one sortable header owns aria-sort and its glyph (${mode})`,async({page})=>{
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.goto('/tests/browser/fixture.html')
    await expect(page.locator('body')).toHaveAttribute('data-ready','true')
    await page.evaluate(mode=>{
      const host=document.createElement('main');host.id='sort-ownership-host';document.body.append(host)
      const rows=[{id:3,identifier:2,value:10,note:'A'},{id:1,identifier:4,value:30,note:'B'},
        {id:'1',identifier:1,value:20,note:'C'},{id:4,identifier:3,value:20,note:'D'}]
      const events=[],notifications=[],clicks=[]
      let binding,reject=false
      binding=window.api.mountTable(host,{caption:'Sort ownership',rows,rowKey:r=>r.id,
        columns:[{key:'value',label:'Value',sortable:true,value:r=>r.value},
          {key:'identifier',label:'Identifier',sortable:true,value:r=>r.identifier},
          {key:'note',label:'Note',value:r=>r.note}],
        selectable:true,selectedKeys:['hidden',1],sortMode:mode==='manual'?'manual':'local',controlledSort:mode==='controlled',
        onSortChange:sort=>{events.push(sort);if(mode==='controlled'&&!reject)binding.setSort(sort);reject=false}})
      const initialRows=new Map([...host.querySelectorAll('tbody tr[data-table-row-key]')].map(tr=>[tr.dataset.tableRowKey,tr]))
      const initialIcons=new Map([...host.querySelectorAll('button[data-sort-key]')].map(b=>[b.dataset.sortKey,b.querySelector('svg')]))
      const read=()=>{
        const s=binding.getSnapshot()
        const rendered=[...host.querySelectorAll('tbody tr[data-table-row-key]')]
        const buttons=[...host.querySelectorAll('button[data-sort-key]')]
        return {sort:s.sort,ordered:s.orderedRows.map(e=>e.key),selected:[...s.selectedKeys],
          dom:rendered.map(tr=>tr.dataset.tableRowKey),checked:rendered.filter(tr=>tr.querySelector('input[data-table-select-row]').checked).map(tr=>tr.dataset.tableRowKey),
          sameRows:rendered.length===initialRows.size&&rendered.every(tr=>tr===initialRows.get(tr.dataset.tableRowKey)),
          ariaOwners:[...host.querySelectorAll('th[aria-sort]')].map(th=>[th.querySelector('button[data-sort-key]')?.dataset.sortKey??null,th.getAttribute('aria-sort')]),
          glyphs:buttons.map(b=>{const svg=b.querySelector('svg');return {key:b.dataset.sortKey,paths:[...svg.querySelectorAll('path')].map(p=>p.getAttribute('d')),
            hidden:svg.getAttribute('aria-hidden'),sameNode:svg===initialIcons.get(b.dataset.sortKey)}})}
      }
      const stop=binding.subscribe(()=>notifications.push(read()))
      host.addEventListener('click',event=>{const b=event.target.closest('button[data-sort-key]');if(b)clicks.push([b.dataset.sortKey,event.isTrusted])},true)
      window.sortOwnership={state:read,events,notifications,clicks,rejectNext:()=>{reject=true},set:sort=>binding.setSort(sort),
        destroy:()=>{stop();binding.destroy();host.remove()}}
    },mode)
    const table=page.getByRole('table',{name:'Sort ownership'}),value=table.getByRole('button',{name:'Value',exact:true})
    const identifier=table.getByRole('button',{name:'Identifier',exact:true})
    const expectedEvents=[],expectedNotifications=[],expectedClicks=[]
    const expected=(sort,keys)=>{
      const ordered=mode==='manual'?original:keys
      return {sort,ordered,selected:['hidden',1],dom:ordered.map(k=>typeof k+':'+String(k)),checked:['number:1'],sameRows:true,
        ariaOwners:sort?[[sort.key,sort.direction]]:[],
        glyphs:['value','identifier'].map(key=>({key,paths:paths[sort?.key===key?sort.direction:'none'],hidden:'true',sameNode:true}))}
    }
    const verify=async(sort,keys,committed=false,proposal=undefined,clicked=undefined)=>{
      const state=expected(sort,keys)
      if(committed)expectedNotifications.push(state)
      if(proposal!==undefined)expectedEvents.push(proposal)
      if(clicked!==undefined)expectedClicks.push([clicked,true])
      const result=await page.evaluate(()=>({state:window.sortOwnership.state(),events:window.sortOwnership.events,notifications:window.sortOwnership.notifications,clicks:window.sortOwnership.clicks}))
      expect(result).toEqual({state,events:expectedEvents,notifications:expectedNotifications,clicks:expectedClicks})
    }
    try{
      await verify(null,original)
      await value.click()
      const vAsc=makeSort('value','ascending'),iAsc=makeSort('identifier','ascending'),iDesc=makeSort('identifier','descending'),vDesc=makeSort('value','descending')
      await verify(vAsc,valueAscending,true,vAsc,'value')
      await identifier.focus()
      if(mode==='controlled'){
        await page.evaluate(()=>window.sortOwnership.rejectNext())
        await page.keyboard.press('Space')
        await verify(vAsc,valueAscending,false,iAsc,'identifier')
      }
      await page.keyboard.press('Space')
      await verify(iAsc,identifierAscending,true,iAsc,'identifier')
      await expect(identifier).toBeFocused()
      await page.keyboard.press('Space')
      await verify(iDesc,identifierDescending,true,iDesc,'identifier')
      await page.keyboard.press('Space')
      await verify(null,original,true,null,'identifier')
      await expect(identifier).toBeFocused()
      await value.click()
      await verify(vAsc,valueAscending,true,vAsc,'value')
      // Programmatic writes transfer sort ownership without gesture callbacks.
      await page.evaluate(sort=>window.sortOwnership.set(sort),iDesc)
      await verify(iDesc,identifierDescending,true)
      await page.evaluate(sort=>window.sortOwnership.set(sort),vDesc)
      await verify(vDesc,valueDescending,true)
      await page.evaluate(()=>window.sortOwnership.set(null))
      await verify(null,original,true)
      expect(errors).toEqual([])
    }finally{await page.evaluate(()=>window.sortOwnership.destroy())}
  })
}
