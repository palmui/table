import {test,expect} from './coverage-fixture.mjs'

const keys=['a','b','c']
async function interior(page,header){
  // Decode the actual screenshot, cropped inside the square (no borders,
  // focus rings or surrounding row backgrounds). CSS opacity is not the oracle.
  const png=await header.screenshot({animations:'disabled',scale:'css'})
  return page.evaluate(async data=>{
    const img=new Image()
    img.src='data:image/png;base64,'+data
    await img.decode()
    if(img.width<14||img.height<14)throw Error('Checkbox interior too small to sample')
    const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0)
    return Array.from(ctx.getImageData(Math.floor((img.width-10)/2),Math.floor((img.height-10)/2),10,10).data)
  },png.toString('base64'))
}
function changed(a,b){
  let count=0
  for(let i=0;i<a.length;i+=4)if(Math.max(...[0,1,2].map(n=>Math.abs(a[i+n]-b[i+n])))>=24)count++
  return count
}

for(const forced of [false,true])for(const gridLines of [false,true]){
  test(`mixed select-all dash is painted (${forced?'forced colors':'ordinary'}, ${gridLines?'grid':'no grid'})`,async({page,browserName},info)=>{
    test.skip(forced&&browserName!=='chromium','Forced-colors emulation requires Chromium')
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.emulateMedia({forcedColors:forced?'active':'none',reducedMotion:'reduce'})
    await page.goto('/tests/browser/fixture.html')
    await expect(page.locator('body')).toHaveAttribute('data-ready','true')
    await page.evaluate(gridLines=>{
      const {mountTable,binding:fixture}=window.api
      fixture.destroy()
      const outside=document.createElement('button');outside.type='button';outside.textContent='Outside'
      const host=document.createElement('main');host.id='mixed-paint-host';document.body.append(outside,host)
      const events=[],notifications=[],trusted=[]
      const binding=mountTable(host,{caption:'Mixed paint',rows:[{id:'a',label:'Alpha',value:1},{id:'b',label:'Beta',value:2},{id:'c',label:'Gamma',value:3}],
        columns:[{key:'label',label:'Name',value:r=>r.label,sortable:true},{key:'value',label:'Value',value:r=>r.value,sortable:true}],
        rowKey:r=>r.id,selectable:true,striped:true,gridLines,selectAllLabel:'Select page',
        onSelectionChange:k=>events.push([...k])})
      const header=host.querySelector('input[data-table-select-all]')
      const read=()=>{
        const s=binding.getSnapshot()
        return {keys:[...s.selectedKeys],visible:s.visibleSelectedRows.map(r=>r.id),
          checked:header.checked,mixed:header.indeterminate,modelChecked:s.allSelected,modelMixed:s.indeterminate,
          rowChecked:[...host.querySelectorAll('input[data-table-select-row]')].map(e=>e.checked),
          rowFlags:[...host.querySelectorAll('tbody tr')].map(e=>e.hasAttribute('data-selected')),
          sameHeader:header===host.querySelector('input[data-table-select-all]')}
      }
      const stop=binding.subscribe(()=>notifications.push(read()))
      host.addEventListener('change',e=>{if(e.target===header)trusted.push(e.isTrusted)},true)
      window.paintProbe={read,events,notifications,trusted,set:keys=>binding.setSelectedKeys(keys),
        focus:()=>({focused:document.activeElement===header,visible:header.matches(':focus-visible')}),
        destroy:()=>{stop();binding.destroy();host.remove();outside.remove()}}
    },gridLines)
    const header=page.getByRole('checkbox',{name:'Select page',exact:true})
    const state=selected=>{
      const count=selected.length,checked=count===3,mixed=count===1
      return {keys:selected,visible:selected,checked,mixed,modelChecked:checked,modelMixed:mixed,
        rowChecked:keys.map(k=>selected.includes(k)),rowFlags:keys.map(k=>selected.includes(k)),sameHeader:true}
    }
    const set=async selected=>{
      await page.evaluate(selected=>window.paintProbe.set(selected),selected)
      expect(await page.evaluate(()=>window.paintProbe.read())).toEqual(state(selected))
    }
    const counts=[]
    const compare=(name,empty,mixed,full)=>{
      const dash=changed(empty,mixed),tick=changed(empty,full),different=changed(mixed,full)
      counts.push({name,dash,tick,different})
      // Both glyphs need visible interior pixels and distinct paint.
      expect.soft(dash,name+' dash vs empty').toBeGreaterThanOrEqual(4)
      expect.soft(tick,name+' tick vs empty').toBeGreaterThanOrEqual(4)
      expect.soft(different,name+' tick vs dash').toBeGreaterThanOrEqual(4)
    }
    try{
      expect(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches)).toBe(forced)
      const outside=page.getByRole('button',{name:'Outside'})
      await outside.focus()
      await page.mouse.move(0,0)
      await set([])
      const empty=await interior(page,header)
      await set(['a'])
      const mixed=await interior(page,header)
      await set(keys)
      const full=await interior(page,header)
      await set([])
      expect(changed(empty,await interior(page,header)),'return to empty paint').toBe(0)
      compare('unfocused',empty,mixed,full)
      expect(await page.evaluate(()=>window.paintProbe.events)).toEqual([])
      // Tab from a real external focus target through the table region to the header.
      await expect(outside).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(page.getByRole('region',{name:'Mixed paint',exact:true})).toBeFocused()
      await page.keyboard.press('Tab')
      expect(await page.evaluate(()=>window.paintProbe.focus())).toEqual({focused:true,visible:true})
      const focusedEmpty=await interior(page,header)
      await set(['a'])
      const focusedMixed=await interior(page,header)
      await page.keyboard.press('Space')
      expect(await page.evaluate(()=>window.paintProbe.read())).toEqual(state(keys))
      const focusedFull=await interior(page,header)
      compare('focused',focusedEmpty,focusedMixed,focusedFull)
      expect(await page.evaluate(()=>({events:window.paintProbe.events,trusted:window.paintProbe.trusted,
        notifications:window.paintProbe.notifications}))).toEqual({
          events:[keys],trusted:[true],notifications:[state(['a']),state(keys),state([]),state(['a']),state(keys)]})
      expect(await page.evaluate(()=>window.paintProbe.focus())).toEqual({focused:true,visible:true})
      await set([])
      expect(changed(focusedEmpty,await interior(page,header)),'focused return to empty paint').toBe(0)
      expect(errors).toEqual([])
    }finally{
      await info.attach('interior-pixel-counts',{body:JSON.stringify(counts),contentType:'application/json'})
      await page.evaluate(()=>window.paintProbe.destroy())
    }
  })
}
