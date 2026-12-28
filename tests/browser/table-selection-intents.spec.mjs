import {test,expect} from './coverage-fixture.mjs'

const hidden=['hidden']
const selected1=['hidden',1]
const selected2=['hidden',2]
const selectedAll=['hidden',1,2]
const original=[1,2],replacement=[2,3]
const state=(keys,selected,disabled=false)=>({
  keys,selected,visible:keys.filter(key=>selected.includes(key)),
  rows:keys.map(key=>({key:'number:'+key,checked:selected.includes(key),selected:selected.includes(key),disabled})),
  header:{checked:keys.every(key=>selected.includes(key)),mixed:keys.some(key=>selected.includes(key))&&!keys.every(key=>selected.includes(key)),disabled},
  count:'Count '+selected.length
})
const plan={
  'add-add':{initial:hidden,proposals:[selected1,selectedAll],snapshots:[state(original,selected1),state(original,selectedAll)]},
  'remove-add':{initial:selected1,proposals:[hidden,selected2],snapshots:[state(original,hidden),state(original,selected2)]},
  'add-remove':{initial:selected1,proposals:[selectedAll,selected2],snapshots:[state(original,selectedAll),state(original,selected2)]},
  'explicit-between':{initial:hidden,proposals:[selected1,['hidden','external',2]],snapshots:[state(original,selected1),state(original,['hidden','external']),state(original,['hidden','external',2])]},
  'retire':{initial:hidden,proposals:[selected2],snapshots:[state(replacement,hidden),state(replacement,selected2)]},
  'retire-reinsert':{initial:hidden,proposals:[selected2],snapshots:[state(replacement,hidden),state(original,hidden),state(original,selected2)]},
  'modifier-toggle':{initial:hidden,proposals:[selected1,hidden],snapshots:[state(original,selected1),state(original,hidden)]},
  'clear-page-remove-row':{initial:selectedAll,proposals:[hidden,hidden],snapshots:[state(original,hidden)]},
  'captured-page':{initial:hidden,proposals:[selected2],snapshots:[state(replacement,hidden),state(replacement,selected2)]},
  'reject-first':{initial:hidden,proposals:[selected1,selected2],snapshots:[state(original,selected2)]},
  'ordinary':{initial:hidden,proposals:[selected1,selectedAll],snapshots:[state(original,selected1),state(original,selectedAll)]},
  'destroy':{initial:hidden,proposals:[],snapshots:[]}
}

for(const controlled of [false,true])for(const [scenario,expected] of Object.entries(plan)){
  if(scenario==='reject-first'&&!controlled)continue
  test(`relative selection intents: ${scenario} (${controlled?'controlled':'uncontrolled'})`,async({page})=>{
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.goto('/tests/browser/fixture.html')
    await expect(page.locator('body')).toHaveAttribute('data-ready','true')
    await page.evaluate(({scenario,controlled,initial})=>{
      const host=document.createElement('div'),keep=document.createElement('span')
      host.id='selection-intent-host';host.append(keep);document.body.append(host)
      const one={id:1,value:'One'},two={id:2,value:'Two'},three={id:3,value:'Three'}
      const rows=[one,two],columns=[{key:'value',label:'Value',value:r=>r.value}]
      let binding,armed=false,entered=0,dead=false
      const proposals=[],snapshots=[],activations=[]
      const row=key=>host.querySelector(`tr[data-table-row-key="number:${key}"]`)
      const checkbox=key=>row(key).querySelector('input')
      const header=()=>host.querySelector('input[data-table-select-all]')
      function read(){
        const s=binding.getSnapshot(),all=header()
        return {keys:s.orderedRows.map(e=>e.key),selected:[...s.selectedKeys],visible:s.visibleSelectedRows.map(r=>r.id),
          rows:[...host.querySelectorAll('tbody tr[data-table-row-key]')].map(tr=>({key:tr.dataset.tableRowKey,checked:tr.querySelector('input').checked,selected:tr.hasAttribute('data-selected'),disabled:tr.querySelector('input').disabled})),
          header:all?{checked:all.checked,mixed:all.indeterminate,disabled:all.disabled}:null,
          count:host.querySelector('.palm-ui-table-bulk-actions__summary')?.textContent??null}
      }
      binding=window.api.mountTable(host,{caption:'Selection intents',rows,columns,rowKey:r=>r.id,selectable:true,selectedKeys:initial,controlledSelection:controlled,
        bulkActions:[{id:'inspect',label:'Inspect'}],bulkActionsOptions:{position:'inline'},selectedCountLabel:n=>'Count '+n,
        onSelectionChange:keys=>{
          proposals.push([...keys])
          if(controlled&&!(scenario==='reject-first'&&proposals.length===1))binding.setSelectedKeys(keys)
        }})
      const prior=binding.getSnapshot(),oldRows=[row(1),row(2)],oldChecks=[checkbox(1),checkbox(2)]
      const stop=binding.subscribe(()=>snapshots.push(read()))
      host.addEventListener('change',event=>{
        if(event.target.matches('input[data-table-select-row],input[data-table-select-all]'))activations.push({trusted:event.isTrusted})
      },true)
      const name='x-table-relative-selection'
      customElements.define(name,class extends HTMLElement{
        connectedCallback(){
          if(!armed)return
          armed=false;entered++
          const click=key=>checkbox(key).click()
          switch(scenario){
            case 'add-add':case 'remove-add':case 'reject-first': click(1);click(2);break
            case 'add-remove': click(2);click(1);break
            case 'explicit-between': click(1);binding.setSelectedKeys(['hidden','external']);click(2);break
            case 'retire':case 'retire-reinsert':
              binding.update({rows:[two,three]})
              if(scenario==='retire-reinsert')binding.update({rows})
              click(1);click(2);break
            case 'modifier-toggle':
              for(let i=0;i<2;i++)row(1).lastElementChild.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,composed:true,button:0,ctrlKey:true}))
              break
            case 'clear-page-remove-row': header().click();click(1);break
            case 'captured-page': binding.update({rows:[two,three]});header().click();break
            case 'destroy': click(1);click(2);binding.destroy();dead=true;break
          }
        }
      })
      const content=()=>{const el=document.createElement(name);el.textContent='Updated';return el}
      window.intentProbe={
        run:()=>{
          armed=true
          // A bulk connection preserves the already-synchronized header checkbox.
          if(scenario==='clear-page-remove-row'||scenario==='captured-page')binding.update({renderBulkAction:content})
          else binding.update({renderHeader:content})
        },
        result:()=>({entered,proposals,snapshots,activations,final:dead?null:read(),sameSnapshot:prior===binding.getSnapshot(),
          clean:host.children.length===1&&host.firstChild===keep,
          rowIdentity:[row(1)===oldRows[0],row(2)===oldRows[1]],inputIdentity:[row(1)?.querySelector('input')===oldChecks[0],row(2)?.querySelector('input')===oldChecks[1]]}),
        destroy:()=>{stop();binding.destroy();host.remove()}
      }
    },{scenario,controlled,initial:expected.initial})
    try{
      if(scenario==='ordinary'){
        await page.locator('#selection-intent-host tr[data-table-row-key="number:1"] label').click()
        await page.locator('#selection-intent-host tr[data-table-row-key="number:2"] label').click()
      }else await page.evaluate(()=>window.intentProbe.run())
      const result=await page.evaluate(()=>window.intentProbe.result())
      expect(result.entered).toBe(scenario==='ordinary'?0:1)
      expect(result.proposals).toEqual(expected.proposals)
      expect(result.snapshots).toEqual(expected.snapshots)
      if(scenario==='destroy'){
        expect(result).toMatchObject({final:null,sameSnapshot:true,clean:true})
      }else{
        expect(result.final).toEqual(expected.snapshots.at(-1))
        const firstRetired=['retire','retire-reinsert','captured-page'].includes(scenario)
        expect(result.rowIdentity).toEqual([!firstRetired,true])
        expect(result.inputIdentity).toEqual([!firstRetired,true])
      }
      const changeCount=scenario==='modifier-toggle'?0:scenario==='captured-page'?1:2
      expect(result.activations).toHaveLength(changeCount)
      if(scenario==='ordinary')expect(result.activations.every(event=>event.trusted)).toBe(true)
      expect(errors).toEqual([])
    }finally{await page.evaluate(()=>window.intentProbe.destroy())}
  })
}
