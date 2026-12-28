import {test,expect} from './coverage-fixture.mjs'

async function crop(page,item){
  const png=await item.screenshot({animations:'disabled',scale:'css'})
  return page.evaluate(async data=>{
    const img=new Image();img.src='data:image/png;base64,'+data;await img.decode()
    const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0)
    return {width:img.width,height:img.height,pixels:Array.from(ctx.getImageData(0,0,img.width,img.height).data)}
  },png.toString('base64'))
}
function changes(a,b){
  expect([a.width,a.height]).toEqual([b.width,b.height])
  let total=0,end=0
  for(let i=0;i<a.pixels.length;i+=4){
    if(Math.max(...[0,1,2].map(n=>Math.abs(a.pixels[i+n]-b.pixels[i+n])))<24)continue
    total++
    if(i/4%a.width>=a.width-32)end++
  }
  return {total,end}
}
for(const forced of [false,true]){
  test(`row menu exposes radio selection paint (${forced?'forced colors':'ordinary'})`,async({page,browserName},info)=>{
    test.skip(forced&&browserName!=='chromium','Forced-colors emulation requires Chromium')
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.emulateMedia({forcedColors:forced?'active':'none',reducedMotion:'reduce'})
    await page.goto('/tests/browser/table-radio-menu.html')
    await expect(page.locator('body')).toHaveAttribute('data-ready','true')
    const region=page.getByRole('region',{name:'Radio table',exact:true})
    const alpha=page.getByRole('row').filter({hasText:'Alpha'})
    const beta=page.getByRole('row').filter({hasText:'Beta'})
    const menu=page.getByRole('menu')
    const edit=menu.getByRole('menuitem',{name:'Edit',exact:true})
    const low=menu.getByRole('menuitemradio',{name:'Low',exact:true})
    const high=menu.getByRole('menuitemradio',{name:'High',exact:true})
    const counts=[]
    const open=async(row,selected)=>{
      await expect(row).toBeFocused()
      await page.keyboard.press('Shift+F10')
      await expect(menu).toBeVisible();await expect(edit).toBeFocused()
      await expect(row).toHaveAttribute('aria-expanded','true')
      await expect(low).toHaveAttribute('aria-checked',String(selected==='low'))
      await expect(high).toHaveAttribute('aria-checked',String(selected==='high'))
      await expect(edit).not.toHaveAttribute('aria-checked')
      expect(await low.evaluate(e=>e.matches(':focus,:hover'))).toBe(false)
      expect(await high.evaluate(e=>e.matches(':focus,:hover'))).toBe(false)
      return {edit:await crop(page,edit),low:await crop(page,low),high:await crop(page,high)}
    }
    try{
      expect(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches)).toBe(forced)
      await page.mouse.move(0,0)
      await page.getByRole('button',{name:'Outside',exact:true}).focus()
      await page.keyboard.press('Tab');await expect(region).toBeFocused()
      await page.keyboard.press('Tab');await expect(page.getByRole('checkbox',{name:'Select page'})).toBeFocused()
      await page.keyboard.press('Tab')
      const a=await open(alpha,'low')
      await page.keyboard.press('Escape');await expect(menu).toBeHidden();await expect(alpha).toBeFocused()
      await page.keyboard.press('Tab');await expect(page.getByRole('checkbox',{name:'Select Alpha'})).toBeFocused()
      await page.keyboard.press('Tab')
      const b=await open(beta,'high')
      for(const name of ['low','high']){
        const delta=changes(a[name],b[name]);counts.push({name,...delta})
        expect.soft(delta.end,name+' checked mark pixels').toBeGreaterThanOrEqual(8)
      }
      expect(changes(a.edit,b.edit).total,'ordinary item unchanged').toBe(0)
      await page.keyboard.press('ArrowDown');await expect(low).toBeFocused()
      const focus=changes(b.low,await crop(page,low));counts.push({name:'focus',...focus})
      expect(focus.total).toBeGreaterThanOrEqual(8)
      await page.keyboard.press('End');await expect(high).toBeFocused()
      await page.keyboard.press('Enter');await expect(menu).toBeHidden();await expect(beta).toBeFocused()
      expect(await page.evaluate(()=>window.radioTable.state())).toEqual({events:[['b','high',true]],selection:[],keys:['hidden']})
      expect(errors).toEqual([])
    }finally{
      await info.attach('row-radio-pixel-counts',{body:JSON.stringify(counts),contentType:'application/json'})
      await page.evaluate(()=>window.radioTable.destroy())
    }
  })
}
