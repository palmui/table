import {test,expect} from './coverage-fixture.mjs'

const hidden='off-page', rowKeys=[1,'1']
const state=keys=>{
  const checked=rowKeys.map(k=>keys.includes(k)),count=checked.filter(Boolean).length
  return {keys,visible:rowKeys.filter(k=>keys.includes(k)),checked,flags:checked,
    headerChecked:count===2,headerMixed:count===1,allSelected:count===2,indeterminate:count===1,
    bulkHidden:keys.length===0,summary:String(keys.length)}
}

for(const rootMode of ['document','open','closed'])for(const resetMode of ['owned','canceled','unrelated'])for(const controlled of [false,true]){
  test(`native form reset preserves committed selection (${rootMode}, ${resetMode}, ${controlled?'controlled':'uncontrolled'})`,async({page})=>{
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.goto('/tests/browser/fixture.html')
    await expect(page.locator('body')).toHaveAttribute('data-ready','true')
    await page.evaluate(({rootMode,resetMode,controlled})=>{
      const {mountTable,binding:fixture}=window.api
      fixture.destroy()
      const shell=document.createElement('section');document.body.append(shell)
      const root=rootMode==='document'?shell:shell.attachShadow({mode:rootMode})
      const form=document.createElement('form'),host=document.createElement('div')
      const reset=document.createElement('button');reset.type='reset';reset.textContent='Reset'
      const independent=document.createElement('input');independent.name='entry';independent.defaultValue='initial'
      form.append(reset,independent);root.append(form)
      if(resetMode==='unrelated')root.append(host);else form.append(host)
      const events=[],notifications=[],resets=[],changes=[]
      let binding,reject=false,prior
      binding=mountTable(host,{caption:'Reset test',rows:[{id:1,value:'Numeric'},{id:'1',value:'String'}],
        columns:[{key:'value',label:'Value',value:r=>r.value}],rowKey:r=>r.id,
        selectable:true,selectedKeys:['off-page',1],controlledSelection:controlled,
        bulkActions:[{id:'inspect',label:'Inspect'}],bulkActionsOptions:{position:'inline'},
        selectedCountLabel:String,
        onSelectionChange:keys=>{events.push([...keys]);if(controlled&&!reject)binding.setSelectedKeys(keys);reject=false}})
      const rowInputs=()=>[...host.querySelectorAll('input[data-table-select-row]')]
      const header=()=>host.querySelector('input[data-table-select-all]')
      const read=()=>{
        const s=binding.getSnapshot()
        return {keys:[...s.selectedKeys],visible:s.visibleSelectedRows.map(r=>r.id),
          checked:rowInputs().map(e=>e.checked),flags:rowInputs().map(e=>e.closest('tr').hasAttribute('data-selected')),
          headerChecked:header().checked,headerMixed:header().indeterminate,allSelected:s.allSelected,indeterminate:s.indeterminate,
          bulkHidden:host.querySelector('.palm-ui-table-bulk-actions').hidden,
          summary:host.querySelector('.palm-ui-table-bulk-actions__summary').textContent}
      }
      const stop=binding.subscribe(()=>notifications.push(read()))
      form.addEventListener('reset',e=>{if(resetMode==='canceled')e.preventDefault();resets.push([e.isTrusted,e.defaultPrevented])})
      host.addEventListener('change',e=>{if(e.target.matches('input[type=checkbox]'))changes.push(e.isTrusted)},true)
      const originalInputs=[header(),...rowInputs()]
      const point=node=>{const r=node.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}}
      window.resetProbe={
        prepare:keys=>{binding.setSelectedKeys(keys);independent.value='edited';prior=binding.getSnapshot();events.length=notifications.length=resets.length=changes.length=0},
        read:()=>({state:read(),events,notifications,resets,changes,sameSnapshot:prior===binding.getSnapshot(),
          sameInputs:[header(),...rowInputs()].every((e,i)=>e===originalInputs[i]),
          independent:independent.value,formData:[...new FormData(form)],owned:originalInputs.every(e=>e.form===(resetMode==='unrelated'?null:form))}),
        resetPoint:()=>point(reset),rowPoint:()=>point(rowInputs()[0]),headerPoint:()=>point(header()),
        rejectNext:()=>{reject=true},
        destroy:()=>{stop();binding.destroy();shell.remove()}
      }
    },{rootMode,resetMode,controlled})
    const activate=async target=>{const {x,y}=await page.evaluate(target=>window.resetProbe[target](),target);await page.mouse.click(x,y)}
    const read=()=>page.evaluate(()=>window.resetProbe.read())
    const resetRecords=[[true,resetMode==='canceled']]
    try{
      // All states are adopted via public writes, not just initial defaults.
      for(const keys of [[hidden,1],[hidden,1,'1'],[hidden],[]]){
        await page.evaluate(keys=>window.resetProbe.prepare(keys),keys)
        const before=state(keys)
        const independent=resetMode==='canceled'?'edited':'initial'
        expect(await read()).toEqual({state:before,events:[],notifications:[],resets:[],changes:[],
          sameSnapshot:true,sameInputs:true,independent:'edited',formData:[['entry','edited']],owned:true})
        await activate('resetPoint')
        expect.soft(await read(),`reset preserves ${JSON.stringify(keys)}`).toEqual({state:before,events:[],notifications:[],resets:resetRecords,changes:[],
          sameSnapshot:true,sameInputs:true,independent,formData:[['entry',independent]],owned:true})
        const proposed=keys.includes(1)?keys.filter(k=>k!==1):[...keys,1]
        if(controlled){
          await page.evaluate(()=>window.resetProbe.rejectNext())
          await activate('rowPoint')
          expect.soft(await read(),'rejected proposal remains committed').toEqual({state:before,events:[proposed],notifications:[],resets:resetRecords,changes:[true],
            sameSnapshot:true,sameInputs:true,independent,formData:[['entry',independent]],owned:true})
        }
        await activate('rowPoint')
        const after=state(proposed),events=controlled?[proposed,proposed]:[proposed],changes=controlled?[true,true]:[true]
        expect.soft(await read(),'next trusted row activation').toEqual({state:after,events,notifications:[after],resets:resetRecords,changes,
          sameSnapshot:false,sameInputs:true,independent,formData:[['entry',independent]],owned:true})
        // Another reset after a trusted change must use the new committed state.
        await activate('resetPoint')
        expect.soft(await read(),'repeated reset after activation').toEqual({state:after,events,notifications:[after],resets:[...resetRecords,...resetRecords],changes,
          sameSnapshot:false,sameInputs:true,independent,formData:[['entry',independent]],owned:true})
      }
      // A checked header persists through reset; the next click deselects only the visible page.
      await page.evaluate(()=>window.resetProbe.prepare(['off-page',1,'1']))
      await activate('resetPoint')
      await activate('headerPoint')
      const after=state([hidden])
      const independent=resetMode==='canceled'?'edited':'initial'
      expect.soft(await read()).toEqual({state:after,events:[[hidden]],notifications:[after],resets:resetRecords,changes:[true],
        sameSnapshot:false,sameInputs:true,independent,formData:[['entry',independent]],owned:true})
      expect(errors).toEqual([])
    }finally{await page.evaluate(()=>window.resetProbe.destroy())}
  })
}
