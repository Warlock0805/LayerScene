import {renderComponentObservation} from './canvas-component-observation.js';

export function renderBatchListReview({entry,section,sourceUrl,rawUrl,selectedId,element,onSelect,onSave}){
 const {review,basis,artifact}=entry,editable=!entry.backupPath&&(entry.canConfirm||entry.status==='confirmed');
 const root=element('section',undefined,'batch-observation');root.id='batch-observation';
 const make=(tag,suffix,className)=>{
  const node=element(tag,undefined,className);
  node.id='batch-observation-'+suffix;
  return node;
 };
 const newButton=(label,suffix,action,style)=>{
  const button=make('button',suffix,style);
  button.textContent=label;button.type='button';button.onclick=action;
  return button;
 };
 const field=(label,suffix,parent,{tag='input',type='text',value='',options}={})=>{
  const node=make(tag,suffix),wrapper=element('label',label);
  if(tag==='input')node.type=type;
  if(tag==='select')for(const [key,text] of options){
   const option=element('option',text);option.value=key;node.append(option);
  }
  node.value=value;
  wrapper.append(node);parent.append(wrapper);
  return node;
 };
 const summary=(label,value)=>element('p',label+' · '+value,'muted');
 const raw=element('a','查看五列清单原件');
 raw.href=rawUrl;raw.target='_blank';raw.rel='noopener';
 const picture=make('div','picture','canvas-observation-picture');
 const boxes=make('div','boxes','canvas-observation-boxes');
 const rows=make('div','rows','canvas-observation-rows');
 const status=make('p','status');status.setAttribute('role','status');
 const ordinarySection=make('section','ordinary-section'),artworkSection=make('section','artwork-section');
 ordinarySection.append(element('h4','普通文字与动态显示'),make('ul','ordinary'));
 artworkSection.append(make('ul','artwork'));
 picture.append(make('img','image'),boxes);
 root.append(summary('五列清单修订',String(review.listVersion)),raw,status,picture,rows,ordinarySection,artworkSection);
 if(entry.backupPath)root.append(summary('本版清单备份',entry.backupPath));
 section.append(root);

 const region=make('div','edit','batch-observation-edit');
 const name=make('h4','component'),coordinates=make('div','coordinates','batch-observation-fields');
 const boundaries=make('div','boundaries','batch-observation-fields');
 region.append(name,coordinates,boundaries);
 const coordinatesAt=(parent,prefix='')=>[['左','x'],['上','y'],['宽','width'],['高','height']].map(([label,key])=>
  field(label+'（源图 px）',prefix+key,parent,{type:'number'}));
 const componentFields=coordinatesAt(coordinates);
 const toBox=fields=>{
  const [x,y,w,h]=fields.map(node=>node.value.trim()===''?NaN:Number(node.value));
  return [x,y,x+w,y+h];
 };
 const putBox=(fields,box)=>{
  const [left,top,right,bottom]=box??[];
  [left,top,right-left,bottom-top].forEach((value,index)=>fields[index].value=Number.isFinite(value)?String(value):'');
 };
 const validEdit=box=>box.every(Number.isInteger)&&box[0]>=0&&box[1]>=0&&box[2]>box[0]&&box[3]>box[1]&&box[2]<=basis.width&&box[3]<=basis.height;
 const evidence=field('位置观察依据','evidence',region,{tag:'textarea'});
 const includes=field('包含内容','includes',boundaries);
 const excludes=field('排除内容','excludes',boundaries);
 let selection=null,updateSelection,working=false;
 let refreshPlan,reusableIds=null;
 const notes=new Map(review.pending.map(value=>[value.componentId,value]));
 const choices=[];
 async function save(input){
  if(working)return;
  working=true;
  try{await onSave(input,selection);}
  finally{working=false;}
 }
 if(editable){
  for(const input of componentFields)input.oninput=()=>{
   const box=root.querySelector('#batch-observation-box-'+selection),coords=toBox(componentFields);
   if(box&&validEdit(coords))positionBox(box,coords);
  };
  region.append(newButton('保存观察框','save',()=>save({action:'save-observation',
   componentId:selection,referenceBBox:toBox(componentFields),evidence:evidence.value.trim()||null})),
  newButton('保存拆分边界','save-boundaries',()=>save({action:'revise-boundaries',componentId:selection,
   includes:includes.value.trim(),excludes:excludes.value.trim()})));
  root.append(region);
 }
 const anyPosition=id=>review.observations.find(item=>item.componentId===id)??review.annotations.find(item=>item.componentId===id);
 function select(id,from){
  if(id!==selection){
   selection=id;onSelect(id);
   const row=entry.rows.find(value=>value.id===id),observation=anyPosition(id);
   updateSelection?.(id);
   if(editable&&row){
    name.textContent=row.id+' '+row.name;
    putBox(componentFields,observation?.referenceBBox);
    includes.value=row.includes??'';excludes.value=row.excludes??'';evidence.value=observation?.evidence??'';
   }
  }
  if(from){
   const counterpart=root.querySelector('#batch-observation-'+(from.className==='canvas-observation-box'?'select-':'box-')+id);
   counterpart?.focus();
   counterpart?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
 }
 function positionBox(button,[left,top,right,bottom]){
  Object.assign(button.style,{left:100*left/basis.width+'%',top:100*top/basis.height+'%',
   width:100*(right-left)/basis.width+'%',height:100*(bottom-top)/basis.height+'%'});
 }
 function bindDrag(observation,button){
  if(!editable)return;
  let drag;
  button.onpointerdown=event=>{
   if(event.button!==0)return;
   select(observation.componentId);
   const rect=picture.getBoundingClientRect(),edge=button.getBoundingClientRect(),box=toBox(componentFields);
   if(!validEdit(box))return;
   drag={box,pointerId:event.pointerId,x:event.clientX,y:event.clientY,
    width:rect.right-rect.left,height:rect.bottom-rect.top,
    resize:event.clientX>=edge.right-13&&event.clientY>=edge.bottom-13};
   if(!drag.width||!drag.height){drag=null;return;}
   button.setPointerCapture(event.pointerId);
  };
  button.onpointermove=event=>{
   if(!drag||drag.pointerId!==event.pointerId)return;
   const [left,top,right,bottom]=drag.box;
   const dx=Math.round((event.clientX-drag.x)*basis.width/drag.width),dy=Math.round((event.clientY-drag.y)*basis.height/drag.height);
   const clamp=(value,min,max)=>Math.min(max,Math.max(value,min));
   const moveX=clamp(dx,-left,basis.width-right),moveY=clamp(dy,-top,basis.height-bottom);
   const box=drag.resize?[left,top,clamp(right+dx,left+1,basis.width),clamp(bottom+dy,top+1,basis.height)]:
    [left+moveX,top+moveY,right+moveX,bottom+moveY];
   positionBox(button,box);putBox(componentFields,box);
  };
  button.onpointerup=()=>{drag=null;};
  button.onpointercancel=()=>{
   if(drag){positionBox(button,drag.box);putBox(componentFields,drag.box);}
   drag=null;
  };
 }
 updateSelection=renderComponentObservation(root,{
  source:{...basis,name:basis.path.split(/[\\/]/).at(-1),imageUrl:sourceUrl},
  list:{rows:entry.rows,observations:review.observations,annotations:review.annotations,ordinaryTexts:review.ordinaryTexts,artworkTexts:[]},
  onSelect:select,onBox:bindDrag,
  onImageError:()=>{status.textContent='确认图版暂无法显示，请核对文件版本。';},
  onRow:(row,card,observation)=>{
   const pending=notes.get(row.id);
   if(pending)card.append(element('p',[pending.position?'位置待核对':null,pending.boundary?'边界待核对':null].filter(Boolean).join(' · '),'batch-warning'));
   const observedPosition=observation??anyPosition(row.id);
   if(observedPosition?.evidence)card.append(summary('观察依据',observedPosition.evidence));
   if(!observation)card.append(summary('包含',row.includes??'待核对'),summary('排除',row.excludes??'待核对'));
   if(editable){
    const label=element('label',undefined,'batch-check'),checkbox=make('input','include-'+row.id);
    checkbox.type='checkbox';checkbox.checked=(entry.review.approval?.componentIds??entry.confirmation?.componentIds)?.includes(row.id)??true;
    label.append(checkbox,element('span','纳入本次确认'));card.append(label);choices.push({id:row.id,checkbox});
   }
  }
 });
 region.hidden=!entry.rows.length;
 if(entry.rows.length)select(entry.rows.some(row=>row.id===selectedId)?selectedId:entry.rows[0].id);
 const textRows=root.querySelector('#batch-observation-ordinary');
 for(const [index,text] of review.ordinaryTexts.entries()){
  const item=textRows.children[index],kind={fixed:'固定文字',variable:'动态显示',uncertain:'待核对'};
  item.append(summary(kind[text.classification],text.purpose+' · '+text.referenceBBox.join(', ')),
   summary('样式',text.style?.appearance??'待核对'),summary('观察依据',text.evidence));
 }
 if(editable){
  const textEditor=make('details','text-editor');
  textEditor.append(element('summary','记录普通文字或动态显示'));
  const textFields=make('div','text-fields','batch-observation-fields');
  const content=field('显示文字','text-content',textFields);
  const classification=field('类别','text-classification',textFields,{tag:'select',value:'fixed',
   options:[['fixed','固定文字'],['variable','动态显示'],['uncertain','待核对']]});
  const purpose=field('用途','text-purpose',textFields);
  const appearance=field('可辨认样式','text-appearance',textFields);
  const textCoordinates=coordinatesAt(textFields,'text-'),textEvidence=field('实际观察依据','text-evidence',textFields);
  let editing=null;
  function editText(index){
   const text=review.ordinaryTexts[index];
   editing=index;textEditor.open=true;
   content.value=text.content;classification.value=text.classification;purpose.value=text.purpose;
   appearance.value=text.style?.appearance??'';textEvidence.value=text.evidence;putBox(textCoordinates,text.referenceBBox);
   content.focus();
  }
  for(const index of review.ordinaryTexts.keys()){
   textRows.children[index].append(newButton('修订','text-edit-'+index,()=>editText(index)));
  }
  textEditor.append(textFields,newButton('保存文字观察','text-save',()=>{
   const prior=review.ordinaryTexts[editing],fields={...prior?.style};
   if(appearance.value.trim())fields.appearance=appearance.value.trim();
   else delete fields.appearance;
   const style=Object.keys(fields).length?fields:null;
   const text={content:content.value.trim(),classification:classification.value,purpose:purpose.value.trim(),
    evidence:textEvidence.value.trim(),style,referenceBBox:toBox(textCoordinates),...(prior?.z!==undefined?{z:prior.z}:{})};
   const ordinaryTexts=review.ordinaryTexts.slice();
   if(editing===null)ordinaryTexts.push(text);
   else ordinaryTexts[editing]=text;
   return save({action:'save-texts',ordinaryTexts});
  }));
  root.append(textEditor);
 }
 if(review.approval||entry.confirmation){
  const approved=review.approval??entry.confirmation,confirmed=make('section','confirmed');
  confirmed.append(element('h4','已确认范围'),summary('成员',approved.componentIds.join('、')||'空差异清单'));
  if(approved.callLimit!==undefined)confirmed.append(summary('调用上限',approved.callLimit+' 次'));
  if(approved.intent==='list-only')confirmed.append(summary('停止条件','交付五列清单'));
  if(approved.intent==='reuse')confirmed.append(summary('复用已审核 PNG',`${approved.assets.length} 件`),
   summary('交付阶段',approved.endAt==='layout'?'组件齐备后进入还原':'组件 PNG'));
  if(approved.intent==='production')confirmed.append(summary('停止条件',
   '选定成员完成、额度用完、'+(approved.stopConditions?.includes('five-consecutive-infrastructure-failures')?'连续 5 次基础设施异常':'调用结果待核对')+(approved.attemptPolicy==='stop-on-first-failure'?'，或首次内容审核失败':'，或原 skill 暂停')),
   summary('交付阶段',approved.endAt==='layout'?'组件齐备后进入还原':'组件 PNG'));
  else if(!approved.intent)confirmed.append(summary('原确认依据',approved.evidence));
  root.append(confirmed);
 }
 if(editable){
  const plan=make('section','plan'),fields=make('div','plan-fields','batch-observation-fields');
  const count=make('p','selected-scope'),details=make('div','production-fields'),reuseNote=make('p','reuse-status');
  const intent=field('确认后达到的阶段','intent',fields,{tag:'select',value:'list-only',
   options:[['list-only','交付组件清单'],['production','交付组件 PNG'],['layout','制作组件并还原界面']]});
  const limit=field('本次制作调用上限','call-limit',details,{type:'number'});
  limit.min='1';limit.step='1';
  const attempts=field('制作停止条件','attempt-policy',details,{tag:'select',value:'stop-on-first-failure',
   options:[['stop-on-first-failure','首次内容审核失败即停止'],['within-approved-retries','额度内按原 skill 处理失败']]});
  const perMember=make('p','member-limits','muted');
  details.append(perMember,element('p','选定成员完成、额度用完或连续 5 次基础设施异常时停止。前 4 次暂跳过异常组件，收到图片后重新计数。','muted'));
  details.append(element('p','在原聊天发送制作指令时，授权每张源图由一名独立子代理持续制作已确认的全部成员，每次 alpha 调用另派全新执行者。仅传任务包路径、SHA-256、任务标识和必要操作。','muted'));
  const members=()=>choices.filter(row=>row.checkbox.checked).map(row=>row.id);
  const canReuse=ids=>ids.length>0&&ids.every(id=>reusableIds?.has(id));
  const approve=newButton('确认所选清单范围','approve',()=>{
   const componentIds=members(),listOnly=intent.value==='list-only',reuse=!listOnly&&canReuse(componentIds);
   const endAt=intent.value==='layout'?'layout':'components';
   return save({action:'confirm-review',componentIds,intent:listOnly?'list-only':reuse?'reuse':'production',
    ...(listOnly?{}:reuse?{endAt,callLimit:0}:{endAt,callLimit:Number(limit.value),attemptPolicy:attempts.value})});
  },'primary');
  refreshPlan=()=>{
   const continueWork=intent.value!=='list-only',ids=members();
   const reuse=continueWork&&canReuse(ids);
   details.hidden=!continueWork||reusableIds===null||reuse;
   reuseNote.hidden=!continueWork||(!reuse&&reusableIds!==null);
   reuseNote.textContent=reuse?`复用 ${ids.length} 件审核通过的 PNG，新增生图 0 次。`:'正在核对已有审核 PNG…';
   const selected=entry.rows.filter(row=>ids.includes(row.id));
   count.textContent='本次确认成员 · '+(selected.map(row=>row.id+' '+row.name).join('、')||'无');
   perMember.textContent=attempts.value==='stop-on-first-failure'?'每件最多 1 次。':'透明组件每件最多 6 次，单图每件最多 4 次。';
   approve.textContent=continueWork?'确认并继续':'确认所选清单范围';
   approve.disabled=(!!entry.rows.length&&!ids.length)||continueWork&&(!ids.length||reusableIds===null||
    (!reuse||intent.value==='layout')&&ids.some(id=>notes.has(id)));
  };
  for(const {checkbox} of choices)checkbox.onchange=refreshPlan;
  intent.onchange=attempts.onchange=refreshPlan;refreshPlan();
  plan.append(element('h4','确认图版与组件清单'),summary('确认图版',basis.path),
   summary('图版 SHA-256',basis.sha256),summary('五列清单修订',String(review.listVersion)),
   summary('清单 SHA-256',artifact.sha256),count,fields,reuseNote,details,approve);
  root.append(plan);
 }
 return ids=>{reusableIds=new Set(ids);refreshPlan?.();};
}
