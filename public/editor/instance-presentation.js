// 作用范围只包括用户选中的位置。图层锁定、宿主关系、文字内容均不决定游戏交互。
export function presentationTargets(list){
 return [...list.observations.flatMap(o=>{
  const row=list.rows.find(r=>r.id===o.componentId);
  return [o.referenceBBox,...(o.repeatBoxes??[])].map((box,instance)=>({
   key:row.id+'-'+instance,ref:{componentId:row.id,instance},detail:o.instanceDetails?.[instance]??{},
   name:row.name+' · 实例 '+(instance+1)+' ('+box.slice(0,2).join(', ')+')'}));
 }),...list.ordinaryTexts.flatMap((text,textIndex)=>text.content&&text.referenceBBox?
  [{key:'text-'+textIndex,ref:{textIndex},detail:text,name:'文字 · '+text.content}]:[])];
}

export function inversePresentation(list,changes){
 const targets=presentationTargets(list);
 return changes.map(({componentId,instance,textIndex})=>{
  const {ref,detail}=targets.find(({ref:r})=>r.componentId===componentId&&r.instance===instance&&r.textIndex===textIndex);
  const {presentation,interactable,condition,actionHint,restoreWhen,controlId}=detail;
  return {...ref,replaceState:true,presentation,interactable,condition,actionHint,restoreWhen,controlId};
 });
}

export function presentationDraft(host){
 const scopes=[...host.querySelectorAll('details')].map(scope=>scope.open);
 const fields=['input','select'].flatMap(tag=>[...host.querySelectorAll(tag)])
  .map(field=>[field.id,field.type==='checkbox'?'checked':'value',field.type==='checkbox'?field.checked:field.value]);
 return ()=>{
  [...host.querySelectorAll('details')].forEach((scope,i)=>{
   if(scopes[i]){scope.open=true;scope.ontoggle();}
  });
  for(const [id,key,value] of fields){
   const field=host.querySelector('#'+id);
   if(field)field[key]=value;
  }
  for(const scope of host.querySelectorAll('details'))scope.querySelector('input')?.onchange?.();
 };
}

export function showPresentation(host,list,id,submit){
 const rowTargets=presentationTargets(list);
 const selected=rowTargets.filter(item=>item.ref.componentId===id);
 host.hidden=!selected.length;
 const body=host.querySelector('section');
 body.replaceChildren();
 const add=(parent,tag,text,key)=>{
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  if(key)node.id='presentation-'+key;
  parent.append(node);
  return node;
 };
 add(body,'p','每个位置单独保存。只勾选与当前层共用外观和交互的图层。').className='muted';
 for(const target of selected){
  const {detail,ref:{instance:i}}=target;
  const gray=detail.presentation?.grayscale??0;
  const row=add(body,'fieldset');
  add(row,'legend',target.name);
  if(detail.presentationReview)add(row,'p',detail.presentationReview);
  const controls=add(row,'div');
  controls.className='canvas-observation-controls';
  const field=(title,key,value,options)=>{
   const label=add(controls,'label',title);
   const input=add(label,options?'select':'input',null,key+'-'+i);
   if(options)for(const [v,name] of options)add(input,'option',name).value=v;
   else input.maxLength=1000;
   input.value=String(value??'');
   return input;
  };
  const appearance=field('外观','gray',gray,[[0,'正常'],[1,'程序置灰'],...(gray>0&&gray<1?[[gray,'当前灰度 '+gray]]:[])]);
  const click=field('点击行为','click',detail.interactable,[['','待核对'],['true','可点击'],['false','不可点击']]);
  const condition=field('触发条件','condition',detail.condition);
  const action=field('动作说明','action',detail.actionHint);
  const restore=field('恢复条件','restore',detail.restoreWhen);
  const scope=add(row,'details');
  const linked=t=>!!detail.controlId&&t.detail.controlId===detail.controlId;
  const summary=add(scope,'summary','作用图层 · '+rowTargets.filter(t=>t===target||linked(t)).length,'scope-'+i);
  const checks=new Map();
  scope.ontoggle=()=>{
   if(!scope.open||checks.size)return;
   const choices=add(scope,'div');
   for(const other of rowTargets){
    const label=add(choices,'label');
    const input=add(label,'input',null,i+'-'+other.key);
    input.type='checkbox';input.checked=other===target||linked(other);input.disabled=other===target;
    input.onchange=()=>summary.textContent='作用图层 · '+[...checks.values()].filter(el=>el.checked).length;
    add(label,'span',other.name);
    checks.set(other,input);
   }
  };
  const save=add(row,'button','保存实例状态','save-'+i);
  save.type='button';
  save.onclick=async()=>{
   const controlId=detail.controlId??crypto.randomUUID();
   const presentationChanges=[];
   for(const other of rowTargets){
    const ref={...other.ref,placementId:other.detail.placementId};
    if(other===target||(checks.get(other)?.checked??linked(other))){
     presentationChanges.push({...ref,controlId,presentation:{...other.detail.presentation,grayscale:Number(appearance.value)},
      interactable:click.value===''?null:click.value==='true',condition:condition.value.trim(),
      actionHint:action.value.trim(),restoreWhen:restore.value.trim()});
    }else if(linked(other))presentationChanges.push({...ref,replaceState:true,presentation:{...other.detail.presentation,grayscale:0},interactable:null});
   }
   save.disabled=true;
   try{await submit('save-position',{presentationChanges},'已保存实例状态。');}
   finally{save.disabled=false;}
  };
 }
}
