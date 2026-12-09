import {test,expect} from './coverage-fixture.mjs';

test.beforeEach(async({page})=>{
 await page.goto('/tests/browser/fixture.html');
 await expect(page.locator('body')).toHaveAttribute('data-ready','true');
});

// Real Table and Popover bindings: the selected action must never describe
// an older incarnation of the row while the event refers to the current one.
for(const mode of ['document','open','closed']){
 for(const stage of ['groups','select','stale']){
  for(const action of stage==='stale'?['replace','remove','destroy','menu']:['normal','replace','remove','destroy','menu']){
   test('table context action '+stage+' respects '+action+' in '+mode,async({page})=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    const result=await page.evaluate(({mode,stage,action})=>{
     const outer=document.createElement('div');outer.style.cssText='position:fixed;left:40px;top:80px;width:500px';document.body.append(outer);
     const root=mode==='document'?outer:outer.attachShadow({mode});
     const style=document.createElement('style');style.textContent='.palm-ui-dropdown-menu{position:fixed;inset:auto;margin:0;padding:0;border:1px solid;box-sizing:border-box}.palm-ui-dropdown-menu__content{display:block;width:180px}.palm-ui-dropdown-menu__item{display:block;width:100%;height:34px}.palm-ui-dropdown-menu[hidden]{display:none!important}.palm-ui-table table{width:100%}';root.append(style);
     const host=document.createElement('div');root.append(host);
     const original=[{id:1,value:'old'},{id:2,value:'other'}],replacement=[{id:1,value:'new'},original[1]];
     let binding,armed=false,entered=0,dead=false,events=[];
     function handoff(){
      if(!armed)return;armed=false;entered++;
      if(action==='replace')binding.update({rows:replacement});
      if(action==='remove')binding.update({rows:[original[1]]});
      if(action==='destroy'){binding.destroy();dead=true;}
      if(action==='menu')binding.update({rowMenu:row=>[{id:'g',items:[{id:'updated-'+row.value,label:'Updated '+row.value}]}]});
     }
     binding=window.api.mountTable(host,{caption:'Records',rows:original,rowKey:r=>r.id,columns:[{key:'value',label:'Value',value:r=>r.value}],
      rowMenu:r=>{if(stage==='groups')handoff();return [{id:'g',items:[{id:r.value,label:'Act '+r.value}]}];},
      onRowAction:({row,item})=>events.push([row.id,row.value,item.id])});
     const row=()=>host.querySelector('tbody tr[data-table-row-key="number:1"]');
     const panel=()=>host.querySelector('[role=menu]');
     const open=()=>{const el=row();el.focus();el.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}));};
     const visible=()=>Boolean(panel()&&!panel().hidden&&panel().matches(':popover-open'));
     let error=null;
     try{
      if(stage!=='groups'){open();if(!visible())throw Error('baseline open failed');}
      if(stage==='select')row().addEventListener('focus',handoff,{once:true});
      armed=true;
      try{
       if(stage==='groups')open();
       else if(stage==='select')panel().querySelector('[role=menuitem]').click();
       else{const stale=panel().querySelector('[role=menuitem]');handoff();stale.click();}
      }catch(e){error=e.message;}
      const after={visible:visible(),expanded:row()?.getAttribute('aria-expanded')??null,
       rows:binding.getSnapshot().orderedRows.map(e=>e.row.value),
       dom:[...host.querySelectorAll('tbody tr[data-table-row-key]')].map(e=>e.lastElementChild.textContent),events:events.slice(),entered,error};
      let recovered=null;
      if(!dead&&row()){
       if(visible())panel().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
       open();const item=panel()?.querySelector('[role=menuitem]');
       recovered={visible:visible(),item:item?.textContent??null};
       if(item)item.click();
       recovered.events=events.slice();
      }
      return {after,recovered,clean:dead?host.children.length===0:null};
     }finally{binding.destroy();outer.remove();}
    },{mode,stage,action});
    expect(result.after).toMatchObject({entered:1,error:null});
    if(action==='destroy'){
     expect(result).toMatchObject({after:{visible:false,expanded:null,rows:['old','other'],dom:[],events:[]},recovered:null,clean:true});
    }else if(action==='remove'){
     expect(result).toMatchObject({after:{visible:false,expanded:null,rows:['other'],dom:['other'],events:[]},recovered:null});
    }else{
     const rows=action==='replace'?['new','other']:['old','other'];
     const value=rows[0],item=action==='menu'?'updated-'+value:value;
     const normalOpen=action==='normal'&&stage==='groups';
     const events=action==='normal'&&stage==='select'?[[1,'old','old']]:[];
     expect(result.after).toMatchObject({visible:normalOpen,expanded:String(normalOpen),rows,dom:rows,events});
     expect(result.recovered).toEqual({visible:true,item:action==='menu'?'Updated '+value:'Act '+value,events:[...events,[1,value,item]]});
    }
    expect(errors).toEqual([]);
   });
  }
 }
}
