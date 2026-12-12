const sourceKindLabels={original:'原图','selected-visual':'已选用视觉稿',candidate:'视觉候选',revision:'返修稿'};
const textTypeLabels={fixed:'普通文字',variable:'动态值',uncertain:'用途待核对'};
const productionLabels={pending:'待生成','in-progress':'制作中',qualified:'合格','needs-attention':'需处理',
 reviewed:'已审核 · 可复用',candidate:'待审候选',adopted:'已审核 · 本页已采用',invalid:'失效 · 需核对'};
const artifactLabels={candidate:'待审候选','reviewed-candidate':'已审候选',rejected:'失败候选',intermediate:'备用中间图',qualified:'合格 PNG'};
const reviewIntents={'list-only':'交付组件清单',reuse:'复用已审核 PNG',production:'制作组件 PNG'};
const positionBox=(box,source,[left,top,right,bottom])=>Object.assign(box.style,{
 left:`${100*left/source.width}%`,top:`${100*top/source.height}%`,
 width:`${100*(right-left)/source.width}%`,height:`${100*(bottom-top)/source.height}%`
});

function canvasProductionStatus(value,reason){
 const label=document.createElement('p');label.className='canvas-production-status';label.dataset.status=value;
 label.textContent=productionLabels[value];
 if(!reason)return [label];
 const detail=document.createElement('p');detail.textContent=reason;
 return [label,detail];
}

function compareComponentPng(source,referenceBBox,artifact,name,onError){
 const pair=document.createElement('div');pair.className='canvas-asset-pair';
 const figure=(caption)=>{
  const item=document.createElement('figure'),label=document.createElement('figcaption');
  label.textContent=caption;item.append(label);pair.append(item);return item;
 };
 const png=document.createElement('img');
 png.className='canvas-reviewed-png';png.alt=name;png.loading='lazy';png.onerror=onError;png.setAttribute('src',artifact.imageUrl);
 figure('独立 PNG').append(png);
 if(referenceBBox){
  const [left,top,right,bottom]=referenceBBox,width=right-left,height=bottom-top;
  const crop=document.createElement('div'),original=document.createElement('img');
  crop.className='canvas-asset-original';crop.style.aspectRatio=String(width/height);
  crop.style.width=`min(100%, ${Math.round(156*width/height)}px)`;
  original.alt=`${name} · 源图对应区域`;original.loading='lazy';original.setAttribute('src',source.imageUrl);
  Object.assign(original.style,{width:`${100*source.width/width}%`,left:`${-100*left/width}%`,top:`${-100*top/height}%`});
  crop.append(original);figure('源图对应区域').append(crop);
 }else{
  const original=document.createElement('a');original.href=source.imageUrl;original.target='_blank';original.textContent='查看完整源图';
  figure('位置待核对').append(original);
 }
 return pair;
}

function archivedPng(source,box,asset,row,label){
 const detail=document.createElement('details'),summary=document.createElement('summary'),provenance=document.createElement('p');
 summary.textContent=label;detail.append(summary);
 const comparison=compareComponentPng(source,box,asset,row.name,()=>{summary.textContent=label+' · 文件待核对';});
 provenance.textContent=[asset.sha256,asset.path,asset.recordPath,asset.decision?.note??asset.review?.note??asset.reason].filter(Boolean).join(' · ');
 detail.append(comparison,provenance);
 return detail;
}

async function copyText(row,value,button,label='当前聊天指令'){
 try{await navigator.clipboard.writeText(value);button.textContent='已复制';}
 catch{
  const input=document.createElement('input');input.value=value;input.readOnly=true;input.setAttribute('aria-label',label);
  row.append(input);input.select();
 }
}

function renderProduction(root,source,list,runs,reviews,assembly){
 const handoff=(run,artifact)=>({requestId:run.requestId,artifactId:artifact.id});
 const eligible=(run,member,artifact)=>!run.authorityError&&member.status==='qualified'&&artifact.kind==='qualified';
 assembly?.updateAvailable(runs.flatMap(run=>run.members.flatMap(member=>member.artifacts
  .filter(artifact=>eligible(run,member,artifact)).map(artifact=>handoff(run,artifact)))));
 for(const row of list?.rows??[]){
  const card=root.querySelector(`#canvas-observation-row-${row.id}`);
  if(!card)continue;
  card.querySelector('.canvas-production-members')?.remove();
  const entries=runs.flatMap(run=>run.members.filter(member=>member.componentId===row.id).map(member=>({run,member})));
  const production=document.createElement('section');production.className='canvas-production-members';
  const review=reviews.find(member=>member.id===row.id),box=list.observations.find(item=>item.componentId===row.id)?.referenceBBox;
  if(!entries.length||review?.status&&review.status!=='pending')
   production.append(...canvasProductionStatus(review?.status??'pending',review?.reason));
  if(review?.adopted){
   const {adopted}=review;
   production.append(archivedPng(source,box,adopted,row,'本页采用的 PNG · '+adopted.requestId));
   for(const historical of review.history.slice(0,-1).reverse())
    production.append(archivedPng(source,box,historical,row,'早期复用 PNG · '+historical.requestId));
  }
  for(const origin of review?.origin??[]){
   if(!origin.artifacts.length&&!origin.reason)continue;
   const details=document.createElement('details'),summary=document.createElement('summary');
   summary.textContent=`原批次审核 · ${origin.name}`;details.append(summary);
   if(origin.reason){
    const reason=document.createElement('p');reason.textContent=origin.reason;details.append(reason);
   }
   for(const asset of origin.artifacts){
    if(asset.kind==='reviewed-candidate'&&origin.artifacts.some(value=>value.kind==='qualified'&&value.sha256===asset.sha256))continue;
    const label=asset.decision?.verdict==='reject'?'原审核未通过':artifactLabels[asset.kind];
    details.append(archivedPng(source,box,asset,row,label));
   }
   const original=document.createElement('a');
   original.href=`/batch-workbench?batchId=${origin.batchId}&restoreItem=${origin.itemId}#batch-component-review`;
   original.target='_blank';original.textContent='查看原审核记录';details.append(original);
   production.append(details);
  }
  for(const {run,member} of entries.toReversed()){
   production.append(...canvasProductionStatus(run.authorityError?'invalid':member.status,run.authorityError??member.reason));
   const details=document.createElement('details'),summary=document.createElement('summary');
   summary.textContent='原制作记录';details.append(summary);
   const budget=document.createElement('p');
   budget.textContent=`已预留 ${run.summary.reserved_calls} / ${run.summary.call_limit} · 已记录返回 ${run.summary.call_evidence.recorded_return_receipts}`;
   const request=document.createElement('p'),copy=document.createElement('button');
   request.textContent='原请求 · '+run.requestId;
   copy.type='button';copy.textContent='复制原请求标识';
   copy.onclick=()=>copyText(request,run.requestId,copy,'原请求标识');
   details.append(budget,request,copy);
   const ledger=document.createElement('p');ledger.textContent=run.contractPath;details.append(ledger);
   for(const stage of member.stages){
    const record=document.createElement('p');record.textContent=`${stage.phase} · ${stage.recordPath}`;
    details.append(record);
   }
   production.append(details);
   for(const artifact of member.artifacts){
    if(artifact.kind==='reviewed-candidate'&&member.artifacts.some(item=>item.sha256===artifact.sha256&&
     item.attemptId===artifact.attemptId&&['qualified','intermediate'].includes(item.kind)))continue;
    const label=run.authorityError&&artifact.kind==='qualified'?'原交付 PNG · 待核对':artifactLabels[artifact.kind];
    production.append(archivedPng(source,box,artifact,row,label));
    if(assembly&&eligible(run,member,artifact))production.append(assembly.card(handoff(run,artifact),row));
   }
  }
  card.append(production);
 }
}

export function renderComponentObservation(root,{source,list,componentId,onSelect,onImageError,onRow,onBox}){
 const find=id=>root.querySelector('#'+id),image=find(root.id+'-image'),boxes=find(root.id+'-boxes');
 const rows=find(root.id+'-rows'),ordinary=find(root.id+'-ordinary'),artwork=find(root.id+'-artwork');
 const picture=find(root.id+'-picture'),ordinarySection=find(root.id+'-ordinary-section'),artworkSection=find(root.id+'-artwork-section');
 for(const node of [boxes,rows,ordinary,artwork])node.replaceChildren();
 picture.hidden=!source;
 if(source){
  picture.style.width=root.id==='canvas-observation'?`min(100%, ${56*source.width/source.height}vh)`:`${source.width}px`;
  image.alt=source.name;
  image.onerror=onImageError;
  if(image.getAttribute('src')!==source.imageUrl)image.setAttribute('src',source.imageUrl);
 }
 ordinarySection.hidden=!list?.ordinaryTexts.length;
 artworkSection.hidden=!list?.artworkTexts.length;
 if(!list)return;
 const observations=new Map(list.observations.map(value=>[value.componentId,value]));
 const buttons=new Map();
 for(const row of list.rows){
  const card=document.createElement('article'),button=document.createElement('button'),description=document.createElement('p'),output=document.createElement('p');
  const observation=observations.get(row.id),label=`${row.id} ${row.name}`;
  card.id=root.id+'-row-'+row.id;
  const positioned=observation||list.annotations?.some(value=>value.componentId===row.id);
  button.type='button';button.textContent=positioned?label:`${label} · 位置待补充`;
  button.onclick=()=>onSelect(row.id,button);
  if(onRow)button.id=root.id+'-select-'+row.id;
  description.textContent=row.description;
  output.className='muted';output.textContent=`${row.outputType} · ${row.englishName}`;
  card.append(button,description,output);rows.append(card);
  buttons.set(row.id,{card:button});
  if(observation){
   for(const [name,value] of [['包含',observation.includes],['排除',observation.excludes]]){
    const boundary=document.createElement('p');boundary.textContent=`${name}　${value}`;card.append(boundary);
   }
  }
  if(list.boundaries&&!observation){
   const boundary=list.boundaries.find(value=>value.componentId===row.id);
   const anchor=list.annotations.find(value=>value.componentId===row.id);
   const issues=[anchor?.evidence?null:'位置待核对',boundary?.includes&&boundary?.excludes?null:'拆分边界待核对'].filter(Boolean);
   if(issues.length){const pending=document.createElement('p');pending.textContent=issues.join(' · ');card.append(pending);}
  }
  onRow?.(row,card,observation);
 }
 const area=([x1,y1,x2,y2])=>(x2-x1)*(y2-y1);
 for(const observation of [...list.observations,...(list.annotations??[])].sort((a,b)=>area(b.referenceBBox)-area(a.referenceBBox))){
  const {componentId:id,referenceBBox}=observation,row=list.rows.find(item=>item.id===id);
  const box=document.createElement('button');
  box.type='button';box.className='canvas-observation-box';box.textContent=id;
  if(onBox)box.id=root.id+'-box-'+id;
  if(observation.status==='pending')box.dataset.status='pending';
  box.setAttribute('aria-label',`${id} ${row.name}`);
  positionBox(box,source,referenceBBox);
  box.onclick=()=>onSelect(id,box);
  boxes.append(box);buttons.get(id).box=box;
  onBox?.(observation,box);
 }
 for(const item of list.ordinaryTexts){
  const entry=document.createElement('li');
  entry.textContent=[`${item.content??'内容待核对'}（${textTypeLabels[item.classification]}）`,
   item.purpose??(item.classification==='uncertain'?null:'用途待核对'),item.referenceBBox?.join('、')??'位置待核对',
   item.evidence??'观察依据待核对'].filter(Boolean).join(' · ');
  ordinary.append(entry);
 }
 for(const item of list.artworkTexts){
  const entry=document.createElement('li'),shape=observations.get(item.componentId);
  entry.textContent=[`${item.content??'内容待核对'}（艺术字，${item.componentId}）`,item.purpose,
   (item.referenceBBox??shape?.referenceBBox)?.join('、')??'位置待核对',shape?null:'拆分边界待核对',
   item.evidence??shape?.evidence??'观察依据待核对'].filter(Boolean).join(' · ');
  artwork.append(entry);
 }
 function updateSelection(selected){
  for(const [id,{box,card}] of buttons){
   card.setAttribute('aria-pressed',String(id===selected));
   box?.setAttribute('aria-pressed',String(id===selected));
  }
 }
 updateSelection(componentId);
 return updateSelection;
}

export const canvasObservationParams=['componentSource','componentRevision','componentId','componentApproval','componentNode','componentNodeVersion'];

function canvasListConfirmation(get,api,address){
 const find=suffix=>get('canvas-observation-'+suffix);
 const root=find('confirmation'),basis=find('confirm-basis'),scope=find('scope'),controls=find('confirm-controls');
 const intent=find('intent'),limit=find('limit'),stop=find('stop'),submit=find('confirm'),status=find('confirm-status');
 const reuseField=find('reuse-field'),reuseChoice=find('reuse-choice'),approvals=find('approvals');
 let current;
 function activeRows(){return current.list.rows.filter(row=>current.selected.has(row.id));}
 function productionScope(rows,limits,total,policy){
  const members=rows.map(row=>{
   const route=row.outputType==='透明PNG'?'透明PNG · 透明优先':row.outputType;
   return `${row.id} ${row.name}（${route} · 上限 ${limits[row.id]} 次）`;
  });
  const stop=policy==='stop-on-first-failure'?'首次制作失败即停':'额度内按原技能处理失败';
  return `${members.join('、')} · 制作组件 PNG · 本批最多新增生图 ${total} 次 · 范围完成、额度用尽或结果未知即停 · ${stop}`;
 }
 function refresh(){
  if(!current)return;
  const rows=activeRows(),action=intent.value,production=action==='production',reuse=action==='reuse';
  const {list,choices}=current;
  const match=reuseChoice.value===''?null:choices?.[Number(reuseChoice.value)];
  reuseField.hidden=!reuse;
  const versions=find('reuse-versions'),assets=find('reuse-assets');
  versions.hidden=!reuse||!match||!rows.length;
  assets.replaceChildren();
  if(!versions.hidden)for(const row of rows){
   const asset=match.assets.find(value=>value.componentId===row.id);
   const item=document.createElement('li');
   item.textContent=`${row.id} ${row.name} · `;
   if(asset){
    const version=document.createElement('code');
    version.textContent=asset.artifactId;
    const digest=document.createElement('span');
    digest.textContent=' · SHA-256 '+asset.sha256;
    item.textContent+='版本 ';
    item.append(version,digest);
   }else item.textContent+='缺少合格 PNG，请更换原批次或调整所选成员。';
   assets.append(item);
  }
  find('limit-field').hidden=find('stop-field').hidden=!production;
  const limits=Object.fromEntries(rows.map(row=>[row.id,stop.value==='stop-on-first-failure'?1:row.outputType==='单图'?4:6]));
  const summary=production?productionScope(rows,limits,limit.value||'待填写',stop.value):
   `${rows.map(row=>`${row.id} ${row.name}（${row.outputType}）`).join('、')||'清单无独立制作项'} · ${reviewIntents[action]} · 新增生图 0 次`;
  scope.textContent=`选定 ${rows.length} 项 · ${summary}`;
  submit.textContent=action==='list-only'?'确认并交付清单':'冻结制作范围';
  const supportsProduction=row=>['透明PNG','单图'].includes(row.outputType)&&list.observations.some(value=>value.componentId===row.id);
  const max=Object.values(limits).reduce((sum,value)=>sum+value,0);
  limit.max=String(max);
  let warning='';
  if((list.rows.length||action!=='list-only')&&!rows.length)warning='请选择本次确认的组件。';
  else if(production&&rows.some(row=>!supportsProduction(row)))warning='请核对所选组件的位置、拆分边界和制作类型。';
  else if(production&&(!Number.isInteger(Number(limit.value))||Number(limit.value)<1||Number(limit.value)>max))warning=`请选择 1 至 ${max} 次的调用上限。`;
  else if(reuse)warning=choices===null?'正在核对原批次已审核 PNG…':!match?'请选择有审核 PNG 的原批次范围。':
   rows.some(row=>!match.assets.some(asset=>asset.componentId===row.id))?'该批次未提供全部所选项的可复用 PNG。':'';
  status.textContent=warning;
  submit.disabled=!!warning||current.working;
 }
 function checkbox(row,card){
  if(!current?.onSave)return;
  const label=document.createElement('label'),input=document.createElement('input'),copy=document.createElement('span');
  label.className='canvas-observation-member';input.type='checkbox';input.id='canvas-observation-member-'+row.id;
  input.checked=current.selected.has(row.id);copy.textContent='纳入本次范围';
  input.onchange=()=>{if(input.checked)current.selected.add(row.id);else current.selected.delete(row.id);refresh();};
  label.append(input,copy);card.append(label);
 }
 function show(source,list,target,onSave){
  root.hidden=!list;
  if(!list){current=null;return;}
  controls.hidden=!onSave;
  scope.hidden=!onSave;
  if(!onSave)find('reuse-versions').hidden=true;
  const params={...target,sourceVersionId:source.id,componentRevision:list.id};
  const id=new URLSearchParams(params).toString();
  if(current?.id!==id){
   current={id,list,selected:new Set(list.rows.map(row=>row.id)),choices:null,working:false};
   intent.value='list-only';limit.value='1';stop.value='stop-on-first-failure';
  }
  Object.assign(current,{list,onSave});
  basis.textContent=`图版 ${source.name} · 清单第 ${list.version} 版`;
  const download=find('download');download.href='/api/canvas/component-observation/download?'+id;
  approvals.replaceChildren();
  for(const approval of list.approvals.toReversed()){
   const row=document.createElement('p');
   const names=approval.componentIds.map((id,index)=>`${id} ${approval.componentNames[index]}`).join('、');
   const summary=approval.intent==='production'&&approval.members&&approval.componentCallLimits?
    productionScope(approval.members.map(member=>member.row),approval.componentCallLimits,approval.callLimit,approval.attemptPolicy):
    `${names||'空差异清单'} · ${reviewIntents[approval.intent]} · 新增生图 ${approval.callLimit} 次`;
   row.textContent=`已确认 · ${source.name} · 清单第 ${approval.listVersion} 版 · ${summary}`;
   if(!source.removed&&!list.archived&&!list.fileIssue&&approval.intent!=='list-only'){
    const button=document.createElement('button');button.type='button';button.textContent='复制继续指令';
    button.onclick=()=>{
     const url=new URL(address.href);
     url.searchParams.set('componentSource',source.id);url.searchParams.set('componentRevision',list.id);
     url.searchParams.delete('componentId');
     url.searchParams.delete('componentApproval');
     if(approval.intent==='production')url.searchParams.set('componentApproval',approval.id);
     const command=approval.intent==='reuse'?`@叠境 打开此界面的复用确认。工程画布 ${url.href} 批次 ${approval.batchId} 复用范围 ${approval.reuseId}`:
      `@叠境 按工程画布 ${url.href} 已冻结的组件制作范围继续。`;
     return copyText(row,command,button);
    };
    row.append(button);
   }
   approvals.append(row);
  }
  if(!onSave){status.textContent='';return;}
  intent.onchange=async()=>{
   refresh();
   if(intent.value!=='reuse'||current.choices!==null||current.loading)return;
   const state=current;state.loading=true;
   try{
    const {choices}=await api('/api/canvas/component-observation/reuse-choices?'+id);
    if(current!==state)return;
    state.choices=choices;
    reuseChoice.replaceChildren();
    if(choices.length!==1){
     const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='选择原批次范围';reuseChoice.append(placeholder);
    }
    for(const [index,choice] of choices.entries()){
     const option=document.createElement('option');option.value=String(index);
     option.textContent=`${choice.name} · ${choice.assets.length} 件可复用 · ${choice.batchId}`;
     reuseChoice.append(option);
    }
    reuseChoice.value=choices.length===1?'0':'';refresh();
   }catch(error){if(current===state)status.textContent=error.message;}
   finally{state.loading=false;}
  };
  limit.oninput=stop.onchange=reuseChoice.onchange=refresh;
  submit.onclick=async()=>{
   if(submit.disabled)return;
   const state=current,action=intent.value,componentIds=activeRows().map(row=>row.id);
   const input={intent:action,componentIds};
   if(action==='production')Object.assign(input,{callLimit:Number(limit.value),attemptPolicy:stop.value});
   if(action==='reuse')Object.assign(input,{reuse:state.choices[Number(reuseChoice.value)],callLimit:0});
   state.working=true;refresh();
   try{
    if(await state.onSave('confirm',input)&&current===state)
     status.textContent=`已确认 ${componentIds.length} 项 · ${reviewIntents[action]} · 新增生图 ${input.callLimit??0} 次。`;
   }catch(error){if(current===state)status.textContent=error.message;}
   finally{
    state.working=false;
    if(current===state){const message=status.textContent;refresh();if(!status.textContent)status.textContent=message;}
   }
  };
  refresh();
 }
 return {show,checkbox};
}

function observationEditor(get){
 const root=get('canvas-observation-edit'),title=get('canvas-observation-edit-title');
 const fields=['left','top','width','height'].map(key=>get('canvas-observation-'+key));
 const evidence=get('canvas-observation-evidence'),feedback=get('canvas-observation-edit-status');
 const order=get('canvas-observation-layer-order');
 const name=get('canvas-observation-name'),output=get('canvas-observation-output');
 const includes=get('canvas-observation-includes'),excludes=get('canvas-observation-excludes');
 const save=get('canvas-observation-save-position'),split=get('canvas-observation-save-boundaries');
 const coordinates=()=>{
  const [left,top,width,height]=fields.map(field=>field.value.trim()?Number(field.value):NaN);
  return [left,top,left+width,top+height];
 };
 function putBox([left,top,right,bottom]=[]){
  [left,top,right-left,bottom-top].forEach((part,index)=>fields[index].value=Number.isFinite(part)?String(part):'');
 }
 function valid(source,[left,top,right,bottom]){
  return [left,top,right,bottom].every(Number.isInteger)&&left>=0&&top>=0&&right>left&&bottom>top&&
   right<=source.width&&bottom<=source.height;
 }
 function show(source,list,componentId,onSave){
  const row=list?.rows.find(row=>row.id===componentId);
  root.hidden=!row||!onSave;
  if(root.hidden)return;
  const observed=list.observations.find(value=>value.componentId===row.id)??list.annotations?.find(value=>value.componentId===row.id);
  const boundary=list.boundaries.find(value=>value.componentId===row.id);
  title.textContent=`观察框 · ${row.id} ${row.name}`;
  putBox(observed?.referenceBBox);evidence.value=observed?.evidence??'';order.value=observed?.z??'';feedback.textContent='';
  name.value=row.name;output.value=row.outputType;
  includes.value=boundary?.includes??'';excludes.value=boundary?.excludes??'';
  const box=get('canvas-observation-box-'+row.id);
  for(const field of fields)field.oninput=()=>{
   const coords=coordinates();
   if(box&&valid(source,coords))positionBox(box,source,coords);
  };
  async function submit(action,input,message){
   if(save.disabled)return;
   save.disabled=split.disabled=true;
   try{if(await onSave(action,{componentId:row.id,...input}))feedback.textContent=message;}
   catch(error){feedback.textContent=error.message;}
   finally{save.disabled=split.disabled=false;}
  }
  save.onclick=()=>{
   const referenceBBox=coordinates();
   if(!valid(source,referenceBBox)){feedback.textContent='请填写原图边界内有效的像素位置与尺寸。';return;}
   const z=order.value.trim()?Number(order.value):null;
   if(z!==null&&(!Number.isInteger(z)||Math.abs(z)>10000)){feedback.textContent='请填写有效的整数层序。';return;}
   return submit('save-position',{referenceBBox,evidence:evidence.value.trim()||null,z},'已保存观察框。');
  };
  split.onclick=()=>submit('revise-boundaries',{name:name.value.trim(),outputType:output.value,includes:includes.value.trim(),excludes:excludes.value.trim()},'已保存拆分修订。');
 }
 function bindDrag(source,picture,button,observation,onSelect){
  let drag;
  button.dataset.editable='true';
  button.onpointerdown=event=>{
   if(event.button!==0)return;
   onSelect(observation.componentId);
   const bounds=picture.getBoundingClientRect(),edge=button.getBoundingClientRect(),box=coordinates();
   const width=bounds.right-bounds.left,height=bounds.bottom-bounds.top;
   if(!width||!height||!valid(source,box))return;
   drag={box,width,height,pointerId:event.pointerId,x:event.clientX,y:event.clientY,
    resize:event.clientX>=edge.right-13&&event.clientY>=edge.bottom-13};
   button.setPointerCapture(event.pointerId);
  };
  button.onpointermove=event=>{
   if(!drag||drag.pointerId!==event.pointerId)return;
   const [left,top,right,bottom]=drag.box;
   const dx=Math.round((event.clientX-drag.x)*source.width/drag.width);
   const dy=Math.round((event.clientY-drag.y)*source.height/drag.height);
   const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
   const x=clamp(dx,-left,source.width-right),y=clamp(dy,-top,source.height-bottom);
   const next=drag.resize?[left,top,clamp(right+dx,left+1,source.width),clamp(bottom+dy,top+1,source.height)]:[left+x,top+y,right+x,bottom+y];
   positionBox(button,source,next);putBox(next);
  };
  button.onpointerup=()=>{drag=null;};
  button.onpointercancel=()=>{
   if(drag){positionBox(button,source,drag.box);putBox(drag.box);}
   drag=null;
  };
 }
 return {show,bindDrag};
}

export function initCanvasComponentObservation({address,api,visible,showProjectEntry,projectPage,assembly,labelVersion,showVersion,onReuse,onReviewScope,applyRestoration,onRestorationApplied,onReturnToNode}){
 const get=id=>document.getElementById(id),root=get('canvas-component-review'),trigger=get('canvas-component-observations');
 const sourceChoice=get('canvas-observation-source'),revisionChoice=get('canvas-observation-revision');
 const status=get('canvas-observation-status'),listPath=get('canvas-observation-path'),addressField=get('canvas-observation-address');
 const body=get('canvas-observation-body');
 const close=get('canvas-observation-close'),copy=get('canvas-observation-copy'),refreshButton=get('canvas-production-refresh');
 const reuseButton=get('canvas-observation-reuse');
 const productionStatus=get('canvas-production-status'),observation=get('canvas-observation');
 const restorePanel=get('canvas-component-restoration'),restoreStatus=get('canvas-restoration-status');
 const generate=get('canvas-restoration-generate'),original=get('canvas-restoration-original');
 const versions=get('canvas-restoration-versions'),issues=get('canvas-restoration-issues'),issueList=get('canvas-restoration-issues-list');
 const backdrop=get('canvas-component-backdrop');
 backdrop.onchange=()=>{root.dataset.backdrop=backdrop.value;};
 const identity=get('canvas-observation-identity'),startAnalysis=get('canvas-observation-start-analysis');
 const analysis=get('canvas-observation-analysis'),copyStatus=get('canvas-observation-copy-status');
 function cancelAnalysis(){
  if(analysis.open)analysis.close();
  startAnalysis.focus();
 }
 get('canvas-observation-analysis-cancel').onclick=cancelAnalysis;
 analysis.oncancel=event=>{event.preventDefault();cancelAnalysis();};
 const editor=observationEditor(get);
 const confirmation=canvasListConfirmation(get,api,address),analyze=get('canvas-observation-analyze');
 let owner,state,reading,selectionUpdater,shownRevision,opener,returnNodeId,session=0;
 let productionScope,productionRuns=[],reviewedMembers=[],restoration,productionReading,productionUpdating=false,reviewReadAt=0;
 const query=()=>address.searchParams;
 const getSource=()=>{
  const requested=query().get('componentSource');
  const active=state?.sources.find(source=>source.id===(requested??state.defaultSourceId));
  const ref=imageVersion();
  if(ref&&ref.versionId!==requested)return null;
  return active??(requested&&state?.historicalSource?.id===requested?state.historicalSource:null);
 };
 const getList=source=>{
  const revision=query().get('componentRevision')??(!query().has('componentSource')?state?.defaultComponentRevision:null);
  return source?.lists.find(list=>list.id===revision)??source?.lists.at(-1);
 };
 const imageVersion=()=>{
  const nodeId=query().get('componentNode'),versionId=query().get('componentNodeVersion');
  return nodeId&&versionId?{nodeId,versionId}:null;
 };
 function setAddress(values,ref=imageVersion()){
  values={...values,componentNode:ref?.nodeId,componentNodeVersion:ref?.versionId};
  for(const key of canvasObservationParams){
   if(values[key])query().set(key,values[key]);else query().delete(key);
  }
  if(location.href!==address.href)history.replaceState(null,'',address.href);
  addressField.value=address.href;
 }
 function select(source,list,id){
  setAddress({componentSource:source.id,componentRevision:list.id,componentId:id});
  revisionChoice.value=list.id;
  selectionUpdater?.(id);
 }
 async function saveReview(source,list,action,input){
  const key=owner,turn=session,target=projectPage();
  const active=()=>owner===key&&turn===session&&!root.hidden&&getSource()?.id===source.id&&getList(getSource())?.id===list.id;
  let result;
  try{
   result=await api('/api/canvas/component-observation/'+action,{...target,sourceVersionId:source.id,sourceSha256:source.sha256,
    componentRevision:list.id,listSha256:list.listSha256,observationVersion:list.observationVersion,...input});
  }catch(error){if(active())throw error;return false;}
  if(!active())return false;
  await reading;
  if(!active())return false;
  if(result.revisionId!==list.id)setAddress({componentSource:source.id,componentRevision:result.revisionId,componentId:input.componentId});
  shownRevision=null;
  await refresh();
  return owner===key&&turn===session&&!root.hidden&&getSource()?.id===source.id&&getList(getSource())?.id===result.revisionId;
 }
 function options(element,entries,value){
  element.replaceChildren();
  for(const [id,label] of entries){
   const option=document.createElement('option');option.value=id;option.textContent=label;element.append(option);
  }
  element.value=value??'';
 }
 function renderRestoration(list,input){
  restorePanel.hidden=!list;
  generate.hidden=restoration?.status!=='ready';
  original.hidden=!restoration?.canReturnToOriginal;
  versions.replaceChildren();issueList.replaceChildren();
  const available=restoration?.issues??[];
  issues.hidden=!available.length;
  async function apply(action,versionId){
   const key=productionScope,turn=session;
   restoreStatus.textContent='正在保存分层版本…';
   try{
    const result=await applyRestoration(action,{...input,versionId});
    if(key!==productionScope||turn!==session)return;
    returnToCanvas();
    await onRestorationApplied(result);
   }catch(error){if(key===productionScope&&turn===session)restoreStatus.textContent=error.message;}
  }
  generate.onclick=()=>apply('generate',restoration.versionId);
  original.onclick=()=>apply('select','manual');
  for(const version of restoration?.versions??[]){
   const line=document.createElement('p');
   line.textContent=`还原稿 ${version.id} · ${version.layerCount} 层${version.current?' · 当前采用':''}`;
   if(!version.current){
    const button=document.createElement('button');
    button.type='button';button.textContent='打开此还原稿';button.onclick=()=>apply('select',version.nodeId??version.id);line.append(button);
   }
   versions.append(line);
  }
  for(const issue of available){
   const line=document.createElement('li');line.textContent=`${issue.name} · ${issue.reason}`;
   if(issue.componentId){
    const locate=document.createElement('button');locate.type='button';locate.textContent='定位组件';
    locate.onclick=()=>{
     const row=get('canvas-observation-select-'+issue.componentId);
     row?.onclick();row?.scrollIntoView({block:'nearest'});row?.focus();
    };
    line.append(locate);
   }
   if(issue.textIndex!==undefined){
    const locate=document.createElement('button');locate.type='button';locate.textContent='查看文字观察';
    locate.onclick=()=>get('canvas-observation-ordinary').scrollIntoView({block:'nearest'});line.append(locate);
    const text=list?.ordinaryTexts[issue.textIndex],source=getSource();
    if(issue.layerOrder&&text?.referenceBBox&&list.id===source?.lists.at(-1)?.id){
     const label=document.createElement('label'),field=document.createElement('input'),save=document.createElement('button');
     label.textContent='层序（数字小的在底层）';field.type='number';field.min='-10000';field.max='10000';field.step='1';
     field.value=text.z??'';label.append(field);
     save.type='button';save.textContent='保存文字层序';
     save.onclick=async()=>{
      const z=field.value.trim()?Number(field.value):NaN;
      if(!Number.isInteger(z)||Math.abs(z)>10000){restoreStatus.textContent='请填写有效的整数层序。';return;}
      try{await saveReview(source,list,'save-position',{textIndex:issue.textIndex,z});}
      catch(error){restoreStatus.textContent=error.message;}
     };
     line.append(label,save);
    }
   }
   issueList.append(line);
  }
 }
 function refreshProduction(source=getSource(),list=getList(source)){
  const target=projectPage(),parent=imageVersion();
  const readOnly=!!(source?.removed||list?.fileIssue);
  const activeAssembly=!parent&&!readOnly?assembly:null;
  const key=target&&source&&list?`${target.projectId}:${target.pageId}:${source.id}:${list.id}:${parent?.nodeId??''}:${parent?.versionId??''}:${readOnly}`:null;
  const input={...target,sourceVersionId:source?.id,componentRevision:list?.id,
   ...(parent?{nodeId:parent.nodeId,imageVersionId:parent.versionId}:{})};
  if(key!==productionScope||(!key&&!restorePanel.hidden)){
   productionScope=key;productionRuns=[];reviewedMembers=[];restoration=null;productionReading=null;
   reviewReadAt=0;
   productionStatus.textContent=restoreStatus.textContent='';
   refreshButton.disabled=true;
   assembly?.setScope(key&&activeAssembly?{...target,sourceVersionId:source.id,revisionId:list.id}:null);
   renderProduction(observation,source,list,productionRuns,reviewedMembers,activeAssembly);
   renderRestoration(readOnly?null:list,input);
  }
  if(!key||root.hidden||productionReading)return productionReading;
  const params=new URLSearchParams(input);
  const turn=session;
  const readReview=Date.now()>=reviewReadAt;
  if(readReview)reviewReadAt=Date.now()+10000;
  const read=Promise.allSettled([api('/api/canvas/component-production/state?'+params),
   readReview?api('/api/canvas/component-restoration/state?'+params):null]).then(([production,review])=>{
   if(key!==productionScope||turn!==session||root.hidden)return;
   const runs=production.value?.runs??[],members=review.value?.members??reviewedMembers;
   if(JSON.stringify(runs)!==JSON.stringify(productionRuns)||JSON.stringify(members)!==JSON.stringify(reviewedMembers)){
    productionRuns=runs;reviewedMembers=members;renderProduction(observation,source,list,runs,members,activeAssembly);
   }
   if(review.value&&JSON.stringify(restoration)!==JSON.stringify(review.value.restoration)){
    restoration=review.value?.restoration;renderRestoration(readOnly?null:list,input);
   }
   if(production.reason||readReview)productionStatus.textContent=production.reason?.message??review.reason?.message??'';
   refreshButton.disabled=productionUpdating;
  }).catch(error=>{if(key===productionScope&&turn===session&&!root.hidden)productionStatus.textContent=error.message;})
   .finally(()=>{if(productionReading===read)productionReading=null;});
  productionReading=read;return read;
 }
 function renderReview(){
  const source=getSource(),list=getList(source),selected=query().get('componentId');
  const current=source?.lists.at(-1),selectedId=list?.rows.some(row=>row.id===selected)?selected:null;
  const sources=state.sources.map(item=>[item.id,`${labelVersion(item)??sourceKindLabels[item.kind]} · ${item.name}`]);
  if(sources.length&&(!state.defaultSourceId||source?.removed))sources.unshift(['','选择图片版本']);
  options(sourceChoice,sources,source?.id);
  sourceChoice.disabled=!!imageVersion()||!state.sources.length;
  options(revisionChoice,source?.lists.length?[['','当前修订'],...source.lists.toReversed().map(record=>[record.id,`修订 ${record.version}${record.id===current?.id?'（当前）':''}`])]:[],query().get('componentRevision'));
  revisionChoice.disabled=!source?.lists.length;
  if(source?.removed||list?.fileIssue)onReviewScope();
  else onReviewScope(source,list);
  reuseButton.hidden=!source||source.removed||!!list?.fileIssue||list?.archived===true;
  reuseButton.onclick=()=>onReuse(source,list,reuseButton);
  listPath.textContent=list?.filePath??'';
  if(analysis.open)analysis.close();
  identity.hidden=!source;
  copyStatus.replaceChildren();
  const fallback=get('canvas-observation-copy-fallback');
  fallback.replaceChildren();
  if(source){
   get('canvas-observation-summary').textContent=`${source.width} × ${source.height} · 图版 ${source.id.slice(0,8)} · 查看版次与摘要`;
   get('canvas-observation-version-id').textContent='图片版次 · '+source.id;
   get('canvas-observation-source-sha').textContent='图片 SHA-256 · '+source.sha256;
   get('canvas-observation-list-sha').textContent=list?'清单 SHA-256 · '+list.listSha256:'';
   for(const [id,value,label] of [['copy-sha',source.sha256,'图片摘要'],['copy-list-sha',list?.listSha256,'清单摘要']]){
    const button=get('canvas-observation-'+id);
    button.hidden=!value;button.textContent='复制'+label;
    button.onclick=()=>{fallback.replaceChildren();return copyText(fallback,value,button,label);};
   }
  }
  startAnalysis.hidden=analyze.hidden=!source||!!source.removed||!!list?.fileIssue;
  startAnalysis.onclick=()=>{
   get('canvas-observation-analysis-target').textContent=`${source.name} · 图版 ${source.id} · ${list?'清单第 '+list.version+' 版':'首次分析'}`;
   analysis.showModal();
  };
  analyze.textContent='复制组件分析指令';
  analyze.onclick=()=>{
   cancelAnalysis();
   copyStatus.textContent='请将指令提交到聊天，收到清单后可在这里核对。';
   setAddress({componentSource:source.id,componentRevision:list?.id,componentId:query().get('componentId')});
   return copyText(copyStatus,`@叠境 识别此图版的组件，并将清单登记到本工程页。工程画布 ${address.href}`,analyze);
  };
  if(!source)status.textContent=sources.length?'请选择用于组件分析的图片版本。':'当前界面暂无可观察图片。';
  else if(source.removed)status.textContent=list?`图版已删除 · 只读查看历史清单第 ${list.version} 版和制作记录`:'图版已删除 · 当前没有登记的组件清单';
  else if(list?.fileIssue)status.textContent=`${list.fileIssue} · 只读查看清单第 ${list.version} 版。请核对原文件后重新打开。`;
  else if(!list)status.textContent='清单待登记 · 选择组件分析，在聊天中提交指令。';
  else{
   const revision=list.archived?'归档清单':list.id===current.id?'当前清单':`历史清单 · 当前为第 ${current.version} 版，继续前请复核`;
   status.textContent=`清单第 ${list.version} 版 · ${list.rows.length} 项 · ${revision}`;
  }
  addressField.value=address.href;
  const editable=list&&!source.removed&&!list.fileIssue&&!list.archived&&list.id===current?.id;
  const save=editable?(action,input)=>saveReview(source,list,action,input):null;
  confirmation.show(source,list,projectPage(),save);
  get('canvas-observation-download').hidden=!list||!!list.fileIssue;
  function pick(id,from){
   const previous=query().get('componentId');
   select(source,list,id);
   if(previous!==id)editor.show(source,list,id,save);
   if(from){
    const next=get('canvas-observation-'+(from.className==='canvas-observation-box'?'select-':'box-')+id);
    next?.focus();next?.scrollIntoView({block:'nearest',inline:'nearest'});
   }
  }
  selectionUpdater=renderComponentObservation(observation,{source,list,componentId:selectedId,
   onSelect:pick,onRow:confirmation.checkbox,onBox:(value,box)=>{
    if(editable)editor.bindDrag(source,get('canvas-observation-picture'),box,value,pick);
   },onImageError:()=>{status.textContent='源图暂时无法显示，请核对工程内的原图文件。';}});
  editor.show(source,list,selectedId,save);
  renderProduction(observation,source,list,productionRuns,reviewedMembers,imageVersion()||source?.removed||list?.fileIssue?null:assembly);
  reviewReadAt=0;
  return refreshProduction(source,list);
 }
 function refresh(){
  const target=projectPage();
  if(!visible()||root.hidden||!target||reading)return reading;
  const key=owner,turn=session,params=new URLSearchParams(target);
  params.set('verifyCurrent','true');
  if(query().has('componentSource'))params.set('sourceVersionId',query().get('componentSource'));
  if(shownRevision!==null&&shownRevision!==undefined)params.set('projectRevision',shownRevision);
  const read=api('/api/canvas/component-observation/state?'+params).then(value=>{
   if(key!==owner||turn!==session||root.hidden)return;
   if(value.unchanged)return refreshProduction();
   const priorState=state,hadPanel=shownRevision!=null,previousSource=getSource(),previousList=getList(previousSource),oldId=query().get('componentId');
   state=value;shownRevision=value.projectRevision;
   if(hadPanel&&priorState?.defaultSourceId===state.defaultSourceId&&JSON.stringify(priorState.sources)===JSON.stringify(state.sources)&&
    JSON.stringify(priorState.historicalSource)===JSON.stringify(state.historicalSource))
    return refreshProduction();
   const nextSource=getSource(),latest=nextSource?.lists.at(-1);
   if(!nextSource?.removed&&!query().has('canvasComponentBatchFrom')&&oldId&&previousList&&previousList.id===previousSource?.lists.at(-1)?.id&&latest&&previousList.id!==latest.id){
    const old=previousList.rows.find(row=>row.id===oldId);
    const next=old&&latest.rows.find(row=>row.englishName===old.englishName);
    setAddress({componentSource:nextSource.id,componentRevision:next?latest.id:null,componentId:next?.id});
   }
   const missingSource=query().has('componentSource')&&!nextSource,revision=query().get('componentRevision');
   const missingRevision=revision&&nextSource&&!nextSource.lists.some(list=>list.id===revision);
   if(missingSource&&!imageVersion())setAddress({});
   else if(missingRevision)setAddress({componentSource:nextSource.id});
   const production=renderReview();
   if(missingSource)status.textContent=imageVersion()?'图版与组件观察的源图不符，请返回图版重新选择。':'原定位的历史图片版本已不可用，请重新选择。';
   else if(missingRevision)status.textContent='原定位的清单修订已不可用，现显示所选图片的当前清单。';
   return production;
  }).catch(error=>{if(key===owner&&turn===session&&!root.hidden)status.textContent=error.message;})
   .finally(()=>{if(reading===read)reading=null;});
  reading=read;return read;
 }
 async function open(from,returnToNode){
  const turn=++session,key=owner;
  reading=null;shownRevision=null;productionReading=null;reviewReadAt=0;
  state={sources:[]};renderReview();
  opener=from;
  returnNodeId=returnToNode;
  root.hidden=false;
  if(!root.open){root.showModal();body.scrollTo(0,0);}
  trigger.setAttribute('aria-expanded','true');
  close.focus();status.textContent='正在读取图片版本与组件清单…';
  await refresh();
  if(key!==owner||turn!==session||root.hidden)return;
  const source=getSource();
  if(source&&query().has('componentSource')&&!imageVersion())showVersion(source);
 }
 function hide(){
  session++;reading=null;
  if(analysis.open)analysis.close();
  identity.open=false;
  root.hidden=true;
  if(root.open)root.close();
  trigger.setAttribute('aria-expanded','false');
  reuseButton.hidden=true;reuseButton.onclick=null;onReviewScope();
  assembly?.setScope(null);
  productionScope=null;productionReading=null;productionRuns=[];reviewedMembers=[];restoration=null;
  confirmation.show(null,null);
 }
 function returnToCanvas(){
  if(!root.hidden)hide();
  if(canvasObservationParams.some(key=>query().has(key)))setAddress({},null);
 }
 trigger.onclick=()=>root.hidden?open(trigger):(hide(),trigger.focus());
 close.onclick=()=>{
  const ref=imageVersion();
  if(ref){
   returnToCanvas();
   if(opener?.isConnected)opener.focus();
   else onReturnToNode?.(returnNodeId??ref.nodeId,opener?.id);
   return;
  }
  hide();
  (opener?.isConnected?opener:get('canvas-current-action')).focus();
 };
 root.onkeydown=event=>{if(event.key==='Escape')event.stopPropagation();};
 root.oncancel=event=>{event.preventDefault();close.onclick();};
 sourceChoice.onchange=()=>{
  if(imageVersion())return;
  setAddress({componentSource:sourceChoice.value});renderReview();
 };
 revisionChoice.onchange=()=>{
  setAddress({componentSource:getSource()?.id,componentRevision:revisionChoice.value});renderReview();
 };
 refreshButton.onclick=async()=>{
  const key=productionScope,turn=session,runs=productionRuns,historical=getSource()?.removed;
  productionUpdating=true;refreshButton.disabled=true;productionStatus.textContent='正在核对原制作记录…';
  try{
   await productionReading;
   if(!historical){
    for(const {requestId} of runs){
     if(key!==productionScope||turn!==session)return;
     await api('/api/canvas/component-production/sync',{requestId});
    }
   }
   if(key!==productionScope||turn!==session)return;
   reviewReadAt=0;
   await refreshProduction();
  }catch(error){if(key===productionScope)productionStatus.textContent=error.message;}
  finally{productionUpdating=false;refreshButton.disabled=!productionScope;}
 };
 copy.onclick=async()=>{
  addressField.value=address.href;
  try{
   if(!globalThis.navigator?.clipboard)throw new Error();
   await globalThis.navigator.clipboard.writeText(address.href);
   get('canvas-observation-copy-status').textContent='已复制。可将这个定位发送到聊天。';
  }catch{
   addressField.select();get('canvas-observation-copy-status').textContent='已选中定位，可复制到聊天。';
  }
 };
 return {
  openAt(sourceVersionId,revisionId,componentId,from,ref){
   setAddress({componentSource:sourceVersionId,componentRevision:revisionId,componentId},ref??null);
   return open(from,ref?.returnNodeId);
  },
  render(){
   const target=visible()&&projectPage();
   trigger.hidden=!target||!showProjectEntry();
   const key=target?`${target.projectId}:${target.pageId}`:null;
   if(key===owner)return;
   owner=key;state=null;reading=null;hide();
   if(target&&query().has('componentSource'))void open();
  },
  poll:refresh,
  close:hide,
  returnToCanvas
 };
}
