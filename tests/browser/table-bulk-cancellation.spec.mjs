import {test,expect} from './coverage-fixture.mjs'

const initial={
  selected:['hidden',1],visible:[1],ordered:[1,2],checked:[true,false],mixed:true,
  bulkHidden:false,sort:null,ariaSort:null
}
const cleared={...initial,selected:[],visible:[],checked:[false,false],mixed:false,bulkHidden:true}
const sorted={...initial,ordered:[2,1],checked:[false,true],sort:{key:'value',direction:'ascending'},ariaSort:'ascending'}

async function setup(page,controlled,control){
  await page.goto('/tests/browser/fixture.html')
  await expect(page.locator('body')).toHaveAttribute('data-ready','true')
  await page.evaluate(({controlled,control})=>{
    const host=document.createElement('div')
    host.id='bulk-cancellation-host';document.body.append(host)
    const events=[],notifications=[],clicks=[]
    let binding
    binding=window.api.mountTable(host,{
      caption:'Bulk cancellation',rows:[{id:1,value:20},{id:2,value:10}],
      columns:[{key:'value',label:'Value',sortable:true,value:r=>r.value}],rowKey:r=>r.id,
      selectable:true,selectedKeys:['hidden',1],controlledSelection:controlled,
      bulkActions:[{id:'inspect',label:'Inspect'}],bulkActionsOptions:{position:'inline'},
      clearSelectionLabel:'Clear selection',
      onSelectionChange:keys=>{events.push(['selection',[...keys]]);if(controlled)binding.setSelectedKeys(keys)},
      onBulkAction:(action,context)=>{events.push(['bulk',action.id,[...context.selectedKeys]]);context.clearSelection()},
      onSortChange:sort=>events.push(['sort',sort])
    })
    const prior=binding.getSnapshot()
    const read=()=>{
      const s=binding.getSnapshot()
      return {selected:[...s.selectedKeys],visible:s.visibleSelectedRows.map(r=>r.id),ordered:s.orderedRows.map(e=>e.key),
        checked:[...host.querySelectorAll('input[data-table-select-row]')].map(e=>e.checked),
        mixed:host.querySelector('input[data-table-select-all]').indeterminate,
        bulkHidden:host.querySelector('.palm-ui-table-bulk-actions').hidden,
        sort:s.sort,ariaSort:host.querySelector('th[aria-sort]')?.getAttribute('aria-sort')??null}
    }
    const selector={bulk:'.palm-ui-table-bulk-actions__controls button',clear:'.palm-ui-table-bulk-actions__clear',sort:'button[data-sort-key]'}[control]
    const stop=binding.subscribe(()=>notifications.push(read()))
    let cancel=true
    host.addEventListener('click',event=>{
      if(event.target.closest('button')!==host.querySelector(selector))return
      if(cancel){cancel=false;event.preventDefault()}
      clicks.push({trusted:event.isTrusted,canceled:event.defaultPrevented})
    },true)
    window.bulkCancelProbe={
      state:()=>({state:read(),events,notifications,clicks,same:binding.getSnapshot()===prior}),
      clear:()=>binding.clearSelection(),
      destroy:()=>{stop();binding.destroy();host.remove()}
    }
  },{controlled,control})
}

for(const controlled of [false,true])for(const method of ['pointer','Space'])for(const control of ['bulk','clear','sort']){
  test(`canceled ${control} ${method} activation (${controlled?'controlled':'uncontrolled'})`,async({page})=>{
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await setup(page,controlled,control)
    try{
      const host=page.locator('#bulk-cancellation-host')
      const target=control==='bulk'?host.getByRole('button',{name:'Inspect'}):control==='clear'?host.getByRole('button',{name:'Clear selection'}):host.getByRole('button',{name:'Value'})
      await expect(target).toBeEnabled()
      const activate=async()=>{
        if(method==='pointer')await target.click()
        else{await target.focus();await page.keyboard.press('Space')}
      }
      await activate()
      expect(await page.evaluate(()=>window.bulkCancelProbe.state())).toEqual({
        state:initial,events:[],notifications:[],clicks:[{trusted:true,canceled:true}],same:true
      })
      await activate()
      const end=control==='sort'?sorted:cleared
      const events=control==='bulk'?[['bulk','inspect',['hidden',1]],['selection',[]]]:control==='clear'?[['selection',[]]]:[['sort',sorted.sort]]
      expect(await page.evaluate(()=>window.bulkCancelProbe.state())).toEqual({
        state:end,events,notifications:[end],clicks:[{trusted:true,canceled:true},{trusted:true,canceled:false}],same:false
      })
      expect(errors).toEqual([])
    }finally{await page.evaluate(()=>window.bulkCancelProbe.destroy())}
  })
}

for(const controlled of [false,true]){
  test(`programmatic clear does not require click activation (${controlled?'controlled':'uncontrolled'})`,async({page})=>{
    await setup(page,controlled,'clear')
    try{
      await page.evaluate(()=>window.bulkCancelProbe.clear())
      expect(await page.evaluate(()=>window.bulkCancelProbe.state())).toEqual({
        state:cleared,events:[['selection',[]]],notifications:[cleared],clicks:[],same:false
      })
    }finally{await page.evaluate(()=>window.bulkCancelProbe.destroy())}
  })
}
