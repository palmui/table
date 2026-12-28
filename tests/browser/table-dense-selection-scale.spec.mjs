import {test,expect} from '@playwright/test'

// Timings are diagnostics, never the CI gate. The stable gate measures large
// array membership scan opportunities while applying selection synchronously.
// It detects repeated includes/indexOf scans, not arbitrary future algorithms.
test('dense visible and off-page selection avoid repeated linear membership scans',async({page})=>{
  test.setTimeout(120000)
  await page.goto('/tests/browser/fixture.html')
  await expect(page.locator('body')).toHaveAttribute('data-ready','true')
  const result=await page.evaluate(()=>{
    const sizes=[1000,3000,10000],out=[]
    function measureWork(count,apply){
      let longArrayCalls=0,potentialScanSlots=0,indexedLookups=0
      const descriptors=['includes','indexOf'].map(key=>[key,Object.getOwnPropertyDescriptor(Array.prototype,key)])
      const setDescriptor=Object.getOwnPropertyDescriptor(Set.prototype,'has')
      const isVisibleKey=key=>Number.isInteger(key)&&key>=0&&key<count
      try{
        for(const [key,descriptor] of descriptors)Object.defineProperty(Array.prototype,key,{...descriptor,value:function(...args){
          if(Array.isArray(this)&&this.length>=count/2&&isVisibleKey(args[0])){
            longArrayCalls++;potentialScanSlots+=this.length
          }
          return Reflect.apply(descriptor.value,this,args)
        }})
        Object.defineProperty(Set.prototype,'has',{...setDescriptor,value:function(...args){
          if(this.size>=count/2&&isVisibleKey(args[0]))indexedLookups++
          return Reflect.apply(setDescriptor.value,this,args)
        }})
        apply()
      }finally{
        for(const [key,descriptor] of descriptors)Object.defineProperty(Array.prototype,key,descriptor)
        Object.defineProperty(Set.prototype,'has',setDescriptor)
      }
      return {longArrayCalls,potentialScanSlots,indexedLookups}
    }
    for(const count of sizes){
      const host=document.createElement('main');document.body.append(host)
      const rows=Array.from({length:count},(_,id)=>({id,value:count-id}))
      const visible=Array.from({length:count},(_,id)=>id)
      const offPage=visible.map(id=>id+count)
      const workloads=[
        {name:'sparse',keys:['hidden',0,count-1],visible:[0,count-1]},
        {name:'dense-visible',keys:['hidden',...visible],visible},
        {name:'dense-off-page',keys:['hidden',...offPage],visible:[]}
      ]
      const failures=[],samples=Object.fromEntries(workloads.map(w=>[w.name,[]])),work={}
      let binding
      const identical=(actual,expected)=>actual.length===expected.length&&actual.every((key,i)=>Object.is(key,expected[i]))
      try{
        binding=window.api.mountTable(host,{caption:'Dense selection benchmark',rows,rowKey:r=>r.id,
          columns:[{key:'value',label:'Value',value:r=>r.value}],selectable:true})
        const body=host.querySelector('tbody'),original=[...body.rows],header=host.querySelector('input[data-table-select-all]')
        const verify=(w,stage)=>{
          const s=binding.getSnapshot(),rendered=[...body.rows],wanted=new Set(w.visible)
          const checks={
            selected:identical(s.selectedKeys,w.keys),
            visible:identical(s.visibleSelectedRows.map(r=>r.id),w.visible),
            modelOrder:s.orderedRows.length===count&&s.orderedRows.every((e,i)=>e.key===i&&e.row===rows[i]),
            rowIdentity:rendered.length===count&&rendered.every((tr,i)=>tr===original[i]&&tr.dataset.tableRowKey==='number:'+i),
            checks:rendered.every((tr,i)=>tr.querySelector('input[data-table-select-row]').checked===wanted.has(i)&&tr.hasAttribute('data-selected')===wanted.has(i)),
            header:header.checked===(w.visible.length===count)&&header.indeterminate===(w.visible.length>0&&w.visible.length<count),
            modelMixed:s.indeterminate===(w.visible.length>0&&w.visible.length<count)
          }
          for(const [name,passed] of Object.entries(checks))if(!passed)failures.push({stage,workload:w.name,name})
        }
        const reset=()=>{
          binding.setSelectedKeys([])
          if(binding.getSnapshot().selectedKeys.length||header.checked||header.indeterminate)failures.push({stage:'reset',name:'clear'})
        }
        // Calibrate the oracle against two intentional long array lookups and
        // one indexed lookup using the same numeric key domain.
        const indexed=new Set(visible)
        const calibration=measureWork(count,()=>{offPage.includes(0);visible.indexOf(count-1);indexed.has(0)})
        for(let cycle=0;cycle<9;cycle++){
          for(let offset=0;offset<workloads.length;offset++){
            const w=workloads[(cycle+offset)%workloads.length]
            reset()
            const start=performance.now()
            binding.setSelectedKeys(w.keys)
            const ms=performance.now()-start
            verify(w,cycle<2?'warmup':'sample')
            if(cycle>=2)samples[w.name].push(ms)
          }
        }
        // Count separately from timing so instrumentation cannot bias the
        // performance diagnostic. Restore the native methods before assertions.
        for(const w of workloads){
          reset()
          work[w.name]=measureWork(count,()=>binding.setSelectedKeys(w.keys))
          verify(w,'work')
        }
        binding.destroy();binding=undefined
        out.push({count,calibration,samples,work,failures,clean:host.children.length===0})
      }finally{binding?.destroy();host.remove()}
    }
    return out
  })
  expect(result.map(r=>r.count)).toEqual([1000,3000,10000])
  const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)]
  for(const sample of result){
    console.log('TABLE_DENSE_SELECTION '+JSON.stringify({count:sample.count,
      medians:Object.fromEntries(Object.entries(sample.samples).map(([name,times])=>[name,median(times)])),samples:sample.samples,work:sample.work}))
    expect(sample.failures).toEqual([])
    expect(sample.clean).toBe(true)
    expect(sample.calibration).toEqual({longArrayCalls:2,potentialScanSlots:2*sample.count,indexedLookups:1})
    for(const values of Object.values(sample.samples))expect(values).toHaveLength(7)
  }
  for(const sample of result)for(const workload of ['dense-visible','dense-off-page']){
    // Permit a constant number of full-size scans per update, but not one
    // per visible row. This is a work budget, not a millisecond threshold.
    expect(sample.work[workload].potentialScanSlots,`${sample.count} rows, ${workload}`).toBeLessThanOrEqual(8*sample.count)
  }
})
