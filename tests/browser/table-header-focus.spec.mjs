import {test,expect} from './coverage-fixture.mjs'

const modes=['document','open','closed']
const scenarios=['replace','row','sort','remove','pending','empty','handoff-outer','handoff-sibling']

for(const mode of modes)for(const scenario of scenarios){
  test(`table header focus: ${mode} ${scenario}`,async({page,browserName})=>{
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.goto('/tests/browser/fixture.html')
    await expect(page.locator('body')).toHaveAttribute('data-ready','true')
    await page.evaluate(({mode,scenario})=>{
      const outside=document.createElement('button'),outer=document.createElement('div')
      outside.textContent='Outside';document.body.append(outside,outer)
      let root=outer
      if(mode!=='document'){
        const inner=document.createElement('div');outer.attachShadow({mode:'closed'}).append(inner)
        root=inner.attachShadow({mode})
        for(const style of document.head.querySelectorAll('style'))root.append(style.cloneNode(true))
      }
      const host=document.createElement('div'),sibling=document.createElement('button')
      sibling.textContent='Sibling';root.append(host,sibling)
      const rows=[{id:1,value:'one'},{id:2,value:'two'}],columns=[{key:'value',label:'Value',sortable:true,value:row=>row.value}]
      const events=[]
      const binding=window.api.mountTable(host,{caption:'Focus contract',rows,columns,rowKey:row=>row.id,selectable:true,selectedKeys:['hidden',1],onSelectionChange:keys=>events.push([...keys])})
      const active=()=>mode==='document'?document.activeElement:root.activeElement
      const all=()=>host.querySelector('input[data-table-select-all]')
      const row=()=>host.querySelector('tr[data-table-row-key="number:1"] input[data-table-select-row]')
      const sort=()=>host.querySelector('button[data-sort-key="value"]')
      const target=()=>scenario==='row'?row():scenario==='sort'?sort():all()
      const focusName=()=>{
        if(document.activeElement===outside)return 'outside'
        const element=active()
        return element===all()?'all':element===row()?'row':element===sort()?'sort':element===sibling?'sibling':element===binding.region?'region':'other'
      }
      const state=()=>{
        const s=binding.getSnapshot()
        return {focus:focusName(),keys:s.orderedRows.map(e=>e.key),selected:[...s.selectedKeys],events:[...events],
          header:all()?{checked:all().checked,mixed:all().indeterminate,disabled:all().disabled}:null,
          rowChecks:[...host.querySelectorAll('input[data-table-select-row]')].map(e=>e.checked)}
      }
      let old
      window.tableFocusProbe={
        start:keyboard=>{
          if(keyboard)binding.region.focus()
          else target().focus()
          old=target()
        },
        state,
        rebuild:()=>{
          const next={columns:columns.map(c=>({...c,label:'Updated value'}))}
          if(scenario==='remove')next.selectable=false
          if(scenario==='pending')next.bulkActionsPending=true
          if(scenario==='empty')next.rows=[]
          if(scenario.startsWith('handoff')){
            const destination=scenario==='handoff-outer'?outside:sibling
            customElements.define('x-table-header-handoff',class extends HTMLElement{
              connectedCallback(){destination.focus()}
            })
            next.renderHeader=()=>{
              const el=document.createElement('x-table-header-handoff')
              el.textContent='Updated value'
              return el
            }
          }
          binding.update(next)
          return {state:state(),oldConnected:old.isConnected,replaced:target()!==old}
        },
        destroy:()=>{binding.destroy();outer.remove();outside.remove()}
      }
    },{mode,scenario})
    try{
      const keyboard=scenario==='replace'&&browserName==='chromium'
      await page.evaluate(keyboard=>window.tableFocusProbe.start(keyboard),keyboard)
      if(keyboard)await page.keyboard.press('Tab')
      const initial=await page.evaluate(()=>window.tableFocusProbe.state())
      expect(initial).toEqual({focus:scenario==='row'?'row':scenario==='sort'?'sort':'all',keys:[1,2],selected:['hidden',1],events:[],header:{checked:false,mixed:true,disabled:false},rowChecks:[true,false]})
      const result=await page.evaluate(()=>window.tableFocusProbe.rebuild())
      const retained=scenario==='replace'||scenario==='row'||scenario==='sort'||scenario.startsWith('handoff')
      const expectedFocus=scenario==='replace'?'all':scenario==='row'?'row':scenario==='sort'?'sort':scenario==='handoff-outer'?'outside':scenario==='handoff-sibling'?'sibling':'region'
      expect(result.state).toEqual({
        focus:expectedFocus,keys:scenario==='empty'?[]:[1,2],selected:['hidden',1],events:[],
        header:scenario==='remove'?null:{checked:false,mixed:scenario!=='empty',disabled:!retained},
        rowChecks:scenario==='remove'||scenario==='empty'?[]:[true,false]
      })
      // Header is rebuilt; only the logical equivalent, not the retired input,
      // can receive focus. Other focused row/sort controls are comparisons.
      if(scenario!=='row'){expect(result.oldConnected).toBe(false);expect(result.replaced).toBe(true)}
      if(scenario==='replace'){
        await page.keyboard.press('Space')
        expect(await page.evaluate(()=>window.tableFocusProbe.state())).toEqual({
          focus:'all',keys:[1,2],selected:['hidden',1,2],events:[['hidden',1,2]],
          header:{checked:true,mixed:false,disabled:false},rowChecks:[true,true]
        })
        if(browserName==='chromium'){
          await page.keyboard.press('Tab')
          expect((await page.evaluate(()=>window.tableFocusProbe.state())).focus).toBe('sort')
        }
      }
      expect(errors).toEqual([])
    }finally{await page.evaluate(()=>window.tableFocusProbe.destroy())}
  })
}
