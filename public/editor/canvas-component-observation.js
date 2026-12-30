import {assemblyList,productionMembers} from './creative-scope.js';
import {renderPagePreview,downloadSelection} from './export-panel.js';
import {showPresentation,inversePresentation,presentationDraft} from './instance-presentation.js';
import {bindSubscriptionAnalysisChoices} from './subscription-settings.js';
import {componentInheritance,inheritedStatus,inheritedMaterial} from './component-inheritance.js';
import {observedPlacement,sourceToCanvas,visualCanvasFit} from './page-state.js';
import {createComponentProgress,projectedCanvasProgress} from './component-production-progress.js';

const sourceKindLabels={original:'原图','selected-visual':'已选用视觉稿',candidate:'视觉候选',revision:'返修稿'};
const textTypeLabels={fixed:'普通文字',variable:'动态值',uncertain:'用途待核对'};
const productionLabels={pending:'待生成','in-progress':'制作中',qualified:'合格','needs-attention':'需处理',
 reviewed:'已审核 · 可复用',candidate:'待审候选',saved:'已导入组件',adopted:'已审核 · 本页已采用',invalid:'失效 · 需核对'};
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

function observationCrop(source,referenceBBox,name,other){
  const [left,top,right,bottom]=referenceBBox,width=right-left,height=bottom-top;
  const crop=document.createElement('div'),original=document.createElement('img');
  crop.className='canvas-asset-original';crop.style.aspectRatio=String(width/height);
  // 两个框使用同一缩放比例，让图标本身保持等大。
  const maxWidth=other?Math.max(width,other[2]-other[0]):width;
  const maxHeight=other?Math.max(height,other[3]-other[1]):height;
  crop.style.width=`min(${100*width/maxWidth}%, ${156*width/maxHeight}px)`;
  original.alt=`${name} · 源图对应区域`;original.loading='lazy';original.setAttribute('src',source.imageUrl);
  Object.assign(original.style,{width:`${100*source.width/width}%`,left:`${-100*left/width}%`,top:`${-100*top/height}%`});
  crop.append(original);return crop;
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
  figure('源图对应区域').append(observationCrop(source,referenceBBox,name));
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

function productionFailed(run,member){
 return !run.authorityError&&member.status!=='qualified'&&
  (run.summary?.failed?.includes(member.stageComponentId)||['failed','rejected_content'].includes(member.stages?.at(-1)?.status));
}
function paletteGroup(run,member,review){
 const id=member.componentId,variants=run.variants.filter(item=>item.baseId===id);
 const group=document.createElement('section'),heading=document.createElement('strong'),status=document.createElement('p');
 group.id='canvas-palette-'+run.requestId+'-'+id;
 heading.textContent=variants[0].group+' · 母版与本机改色 · 派生调用 0 次';
 group.append(heading);
 const base=member.artifacts.find(a=>a.kind==='qualified');
 for(const item of [base,...variants]){
  if(!item)continue;
  const label=document.createElement('p');
  label.textContent=item===base?id+' 母版':item.id+' '+item.target+' · '+(item.reason??'本机改色');
  group.append(label);
  if(item.imageUrl){
   const image=document.createElement('img');
   image.alt=label.textContent;image.src=item.imageUrl;image.className='canvas-reviewed-png';group.append(image);
  }
 }
 const verdict=run.colorReviews?.[id]?.verdict;
 status.textContent=run.authorityError??(verdict==='adopt'?'已采用整组':verdict==='reject'?'已退回整组':'待整组审核');
 group.append(status);
 if(review&&!run.authorityError&&variants.every(v=>v.status==='ready')){
  for(const [action,text] of [['adopt','采用整组'],['reject','退回整组']]){
   const button=document.createElement('button');
   button.type='button';button.id='canvas-palette-'+action+'-'+run.requestId+'-'+id;button.textContent=text;
   button.disabled=verdict===action;
   button.onclick=async()=>{
    button.disabled=true;
    try{await review({requestId:run.requestId,baseId:id,planDigest:run.colorPlan.digest,versionIds:variants.map(v=>v.versionId),verdict:action});}
    catch(error){status.textContent=error.message;button.disabled=false;}
   };
   group.append(button);
  }
 }
 return group;
}
function renderProduction(root,source,list,runs,reviews,assembly,resolve,reviewPalette){
 const handoff=(run,artifact)=>({requestId:run.requestId,artifactId:artifact.id});
 const eligible=(run,member,artifact)=>!run.authorityError&&member.status==='qualified'&&artifact.kind==='qualified';
 assembly?.updateAvailable(runs.flatMap(run=>run.members.flatMap(member=>member.artifacts
  .filter(artifact=>eligible(run,member,artifact)).map(artifact=>handoff(run,artifact)))));
 for(const row of list?.rows??[]){
  const card=root.querySelector(`#canvas-observation-row-${row.id}`);
  if(!card)continue;
  const entries=runs.flatMap(run=>run.members.filter(member=>member.componentId===row.id).map(member=>({run,member})));
  const review=reviews.find(member=>member.id===row.id),box=list.observations.find(item=>item.componentId===row.id)?.referenceBBox;
  const inherited=list.inheritance?.items.find(item=>item.key===row.englishName);
  const previous=card.querySelector('.canvas-production-members');
  const stamp=JSON.stringify([entries.map(({run,member})=>[run.requestId,run.authorityError,member]),runs.map(r=>[r.variants,r.colorReviews]),review,inherited,!!assembly,!!resolve]);
  if(previous?.productionStamp===stamp){
   for(const {run} of entries){
    const budget=previous.querySelector('#canvas-budget-'+run.requestId+'-'+row.id);
    if(budget)budget.textContent=productionBudget(run);
   }
   continue;
  }
  const production=document.createElement('section');production.className='canvas-production-members';
  production.productionStamp=stamp;
  if(inherited){
   const note=document.createElement('p'),asset=inherited.asset;
   const failed=entries.length&&productionFailed(entries.at(-1).run,entries.at(-1).member);
   const done=entries.some(({run,member})=>!run.authorityError&&member.status==='qualified');
   const label=done?'已生成':failed?'生成失败':inherited.kind==='added'&&inherited.action==='generate'?'新增待生成':inheritedStatus[inherited.action];
   note.textContent=[label,inherited.manual?'已手动修改':null,asset?inheritedMaterial[asset.kind]:null].filter(Boolean).join(' · ');
   production.append(note);
   if(resolve&&!done&&['review','missing'].includes(inherited.action)){
    for(const [action,label] of [['reuse','确认复用'],['generate','标记待生成']]){
     if(action==='reuse'&&!asset)continue;
     const button=document.createElement('button');button.type='button';button.textContent=label;
     button.onclick=()=>resolve('change-members',{operation:'resolve',action,componentId:row.id});
     production.append(button);
    }
   }
   if(asset)production.append(archivedPng(source,box,{...asset,imageUrl:'/api/projects/'+list.inheritance.projectId+'/image-version-canvas/assets/'+asset.sha256+'.png'},
    row,['reuse','layout'].includes(inherited.action)?'查看继承的 PNG':'查看原素材参考'));
  }
  const variant=runs.flatMap(run=>run.variants??[]).findLast(v=>v.id===row.id);
  if(variant){
   const label=document.createElement('p');
   label.textContent='本机改色 · 母版 '+variant.baseId+' · '+(variant.reason??variant.target);
   production.append(label);
   if(variant.imageUrl)production.append(archivedPng(source,box,variant,row,'核对派生 PNG'));
  }
  if(!variant&&!entries.length&&!inherited||review?.status&&review.status!=='pending')
   production.append(...canvasProductionStatus(review?.status??'pending',review?.reason));
  if(review?.imported)production.append(archivedPng(source,box,review.imported,row,'叠境工程中的组件 PNG'));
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
   if(run.variants?.some(v=>v.baseId===row.id))production.append(paletteGroup(run,member,reviewPalette));
   production.append(...canvasProductionStatus(run.authorityError?'invalid':member.status,run.authorityError??member.reason));
   const details=document.createElement('details'),summary=document.createElement('summary');
   summary.textContent='原制作记录';details.append(summary);
   const budget=document.createElement('p');
   budget.id='canvas-budget-'+run.requestId+'-'+row.id;
   budget.textContent=productionBudget(run);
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
  if(previous){
   const opened=[...previous.querySelectorAll('details')].filter(d=>d.open).map(d=>d.querySelector('summary')?.textContent);
   for(const d of production.querySelectorAll('details'))if(opened.includes(d.querySelector('summary')?.textContent))d.open=true;
   previous.remove();
  }
  card.append(production);
 }
}

function productionBudget(run){
 return `已预留 ${run.summary.reserved_calls} / ${run.summary.call_limit} · 已记录返回 ${run.summary.call_evidence.recorded_return_receipts}`;
}

function revealObservationRow(rows,card){
 if(!card)return;
 const bounds=rows.getBoundingClientRect(),rect=card.getBoundingClientRect();
 if(rect.top<bounds.top||rect.bottom>bounds.bottom)rows.scrollTop+=rect.top-bounds.top;
}

function observationValues(box,conversion,integerSize=true){
 if(!box)return [];
 if(!conversion)return [box[0],box[1],box[2]-box[0],box[3]-box[1]];
 const {x,y,width,height}=observedPlacement(box,conversion,{integerSize,source:conversion.source,canvas:conversion.canvas});
 return [x,y,width,height];
}
function observationLabel(box,conversion,integerSize=true){
 const [x,y,w,h]=observationValues(box,conversion,integerSize);
 return `${conversion?'设计':'原图'} · X ${x}　Y ${y} · ${w} × ${h} px`;
}

function observedTypography({style,z},conversion){
 const order=z===undefined?null:'层序 '+z;
 if(!style)return [order,'样式待核对'];
 const {fontFamily,fontSize,fontWeight,textAlign,color,stroke,shadow,appearance}=style;
 const measure=value=>value+' px'+(conversion&&conversion.scale!==1?'（设计 '+Math.round(value*conversion.scale*100)/100+' px）':'');
 return [order,appearance,fontFamily??'字体待核对',fontSize?'原图字号 '+measure(fontSize):'字号待核对',
  fontWeight?'字重 '+fontWeight:'字重待核对',({left:'左对齐',center:'居中',right:'右对齐'})[textAlign]??'对齐待核对',color??'字色待核对',
  stroke===null?'无描边':stroke?'描边 '+measure(stroke.width)+' '+stroke.color:'描边待核对',
  shadow===null?'无阴影':shadow?'阴影 '+shadow.color+'，偏移 '+measure(shadow.offsetX)+'、'+measure(shadow.offsetY)+'，模糊 '+measure(shadow.blur):'阴影待核对'];
}

function appearanceNotes(item){
 const {appearance,question,overlays,fill,progress,instanceDetails}=item??{};
 const directions={'left-to-right':'向右','right-to-left':'向左','top-to-bottom':'向下','bottom-to-top':'向上'};
 const states=instanceDetails?.map((detail,i)=>detail.progress??(i===0?progress:null))??[progress];
 return [appearance&&[appearance.structure,appearance.color,appearance.material,appearance.direction,appearance.effects,appearance.bounds].join(' · '),
  fill&&'满条 · 底槽 '+fill.track,
  ...states.map((state,i)=>state&&'实例 '+(i+1)+' · '+directions[state.direction]+' '+Math.round(state.value*1000)/10+'% · 原图亮段 '+
   (state.visibleBBox?'['+state.visibleBBox.join(', ')+']':'空')),
  overlays?.length&&'独立覆盖物 '+overlays.join('、'),question&&'待核对 '+question].filter(Boolean);
}

function bindObservationPointer(button,source,picture,begin){
 let drag,suppressClick=false;
 const click=button.onclick;
 function finish(){
  drag=null;
  window.removeEventListener('keydown',escape,true);
  window.removeEventListener('blur',cancel);
  document.removeEventListener('lostpointercapture',cancel,true);
 }
 function restore(target){
  if(!target.button.isConnected)return;
  positionBox(target.button,source,target.box);
  if(target.restore)target.restore();
  else target.preview(target.box);
 }
 function cancel(event){
  if(!drag||event?.pointerId!=null&&event.pointerId!==drag.pointerId)return;
  const {target,next}=drag;
  suppressClick=true;
  finish();
  if(next)restore(target);
 }
 function escape(event){
  if(event.key!=='Escape')return;
  event.preventDefault();event.stopPropagation();cancel();
 }
 button.onclick=event=>{
  if(suppressClick&&event?.detail){event.preventDefault();return;}
  return click();
 };
 button.onpointerdown=event=>{
  if(event.button!==0||event.isPrimary===false||drag)return;
  // 单击由清单定位处理焦点，拖动时保留原来的输入焦点。
  event.preventDefault?.();
  suppressClick=false;
  const rect=picture.getBoundingClientRect();
  const target=begin(),edge=target?.button.getBoundingClientRect();
  drag={target,pointerId:event.pointerId,x:event.clientX,y:event.clientY,
   width:rect.right-rect.left,height:rect.bottom-rect.top,
   resize:target?.button===button&&event.clientX>=edge.right-13&&event.clientY>=edge.bottom-13};
  button.setPointerCapture(event.pointerId);
  window.addEventListener('keydown',escape,true);
  window.addEventListener('blur',cancel);
  document.addEventListener('lostpointercapture',cancel,true);
 };
 button.onpointermove=event=>{
  if(!drag||event.pointerId!==drag.pointerId)return;
  const {target,width,height}=drag;
  const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
  if(Math.hypot(dx,dy)>=3)suppressClick=true;
  if(!suppressClick||!target||!target.button.isConnected||!width||!height)return;
  const [left,top,right,bottom]=target.box;
  const px=Math.round(dx*source.width/width),py=Math.round(dy*source.height/height);
  const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
  const x=clamp(px,-left,source.width-right),y=clamp(py,-top,source.height-bottom);
  drag.next=drag.resize?[left,top,clamp(right+px,left+1,source.width),clamp(bottom+py,top+1,source.height)]:
   [left+x,top+y,right+x,bottom+y];
  positionBox(target.button,source,drag.next);target.preview(drag.next);
 };
 button.onpointerup=async event=>{
  if(!drag||event&&event.pointerId!==drag.pointerId)return;
  if(Number.isFinite(event?.clientX)&&Number.isFinite(event.clientY))button.onpointermove(event);
  const {target,next}=drag;
  finish();
  if(!next||!target.button.isConnected)return;
  if(next.every((value,i)=>value===target.box[i]))return restore(target);
  if(target.commit&&!await target.commit(next))restore(target);
 };
 button.onpointercancel=button.onlostpointercapture=cancel;
}

export function renderComponentObservation(root,{source,list,componentId,conversion,onSelect,onImageError,onRow,startDrag}){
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
 const metrics=(box,integerSize=true)=>!box?'位置待核对':conversion?
  observationLabel(box,conversion,integerSize)+' ｜ '+observationLabel(box):box.join('、');
 const observations=new Map(list.observations.map(value=>[value.componentId,value]));
 const buttons=new Map();
 for(const row of list.rows){
  const card=document.createElement('article'),button=document.createElement('button'),description=document.createElement('p'),output=document.createElement('p');
  const observation=observations.get(row.id),label=`${row.id} ${row.name}`;
  card.id=root.id+'-row-'+row.id;
  const positioned=observation??list.annotations?.find(value=>value.componentId===row.id);
  button.type='button';button.textContent=positioned?label:`${label} · 位置待补充`;
  button.onclick=()=>onSelect(row.id,button);
  if(onRow)button.id=root.id+'-select-'+row.id;
  description.textContent=row.description;
  output.className='muted';output.textContent=`${row.outputType} · ${row.englishName}`;
  card.append(button,description,output);rows.append(card);
  if(conversion&&positioned){
   const positions=[positioned.referenceBBox,...(positioned.repeatBoxes??[])];
   for(const [index,box] of positions.entries()){
    const detail=positioned.instanceDetails?.[index],z=detail?.z??positioned.z;
    const info=document.createElement('p');
    info.className='muted';
    info.textContent=[positions.length>1?'实例 '+(index+1):null,metrics(box),
     detail?.presentationReview??(detail?.presentation?.grayscale?'程序置灰':'正常'),
     detail?.interactable==null?'点击待核对':detail.interactable?'可点击':'不可点击',
     detail?.owner?'归属 '+detail.owner+' · '+((detail.ownerInstance??0)+1):null,
     positions.length>1&&z!==undefined?'层序 '+z:null].filter(Boolean).join(' ｜ ');
    card.append(info);
   }
  }
  buttons.set(row.id,{card:button,frames:[]});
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
  for(const textContent of appearanceNotes(positioned))card.append(Object.assign(document.createElement('p'),{textContent}));
  if(observation?.kind!=='shared')onRow?.(row,card,observation);
 }
 const area=([x1,y1,x2,y2])=>(x2-x1)*(y2-y1);
 const frames=[...list.observations,...(list.annotations??[])].flatMap(observation=>
  [observation.referenceBBox,...(observation.repeatBoxes??[])].map((referenceBBox,index)=>({observation,referenceBBox,index})));
 for(const {observation,referenceBBox,index} of frames.sort((a,b)=>area(b.referenceBBox)-area(a.referenceBBox))){
  const id=observation.componentId,row=list.rows.find(item=>item.id===id);
  const box=document.createElement('button');
  box.type='button';box.className='canvas-observation-box';box.textContent=id;
  if(onRow)box.id=root.id+'-box-'+id+(index?'-'+(index+1):'');
  if(observation.status==='pending')box.dataset.status='pending';
  box.setAttribute('aria-label',`${id} ${row.name}`+(index?' · 实例 '+(index+1):''));
  positionBox(box,source,referenceBBox);
  box.onclick=()=>onSelect(id,box);
  boxes.append(box);buttons.get(id).frames.push(box);
  if(onRow){
   if(!index&&startDrag&&observation.kind!=='shared'){buttons.get(id).main=box;box.dataset.editable='true';}
   bindObservationPointer(box,source,picture,()=>{
    if(index&&id===componentId)return;
    const main=buttons.get(componentId)?.main;
    return main&&startDrag(main);
   });
  }
 }
 for(const item of list.ordinaryTexts){
  const entry=document.createElement('li');
  entry.textContent=[`${item.content??'内容待核对'}（${textTypeLabels[item.classification]}）`,
   item.purpose??(item.classification==='uncertain'?null:'用途待核对'),metrics(item.referenceBBox,false),
   ...observedTypography(item,conversion),item.evidence??'观察依据待核对'].filter(Boolean).join(' · ');
  ordinary.append(entry);
 }
 for(const item of list.artworkTexts){
  const entry=document.createElement('li'),shape=observations.get(item.componentId);
  entry.textContent=[`${item.content??'内容待核对'}（艺术字，${item.componentId}）`,item.purpose,
   metrics(item.referenceBBox??shape?.referenceBBox),shape?null:'拆分边界待核对',
   item.evidence??shape?.evidence??'观察依据待核对'].filter(Boolean).join(' · ');
  artwork.append(entry);
 }
 function updateSelection(selected){
  componentId=selected;
  for(const [id,{frames,card}] of buttons){
   card.setAttribute('aria-pressed',String(id===selected));
   for(const box of frames)box.setAttribute('aria-pressed',String(id===selected));
  }
 }
 updateSelection(componentId);
 return updateSelection;
}

export const canvasObservationParams=['componentSource','componentRevision','componentId','componentApproval','componentNode','componentNodeVersion'];

const selectedChange=(list,item)=>item?.action==='generate'&&(!list.inheritance?.barReview||list.inheritance.barReview.keys.includes(item.key));
const needsRecognition=item=>item.action==='generate'&&!item.recognitionId;
function canvasListConfirmation(get,api,address){
 const find=suffix=>get('canvas-observation-'+suffix);
 const root=find('confirmation'),basis=find('confirm-basis'),scope=find('scope'),controls=find('confirm-controls');
 const intent=find('intent'),limit=find('limit'),stop=find('stop'),submit=find('confirm'),status=find('confirm-status');
 const reuseField=find('reuse-field'),reuseChoice=find('reuse-choice'),approvals=find('approvals');
 let current;
 function activeRows(){
  return current.list.rows.filter(row=>current.selected.has(row.id)&&
   (intent.value!=='production'||!current.reasons.has(row.id)));
 }
 function updateCheckbox(input,id){
  input.disabled=intent.value==='production'&&current.reasons.has(id);
  input.checked=!input.disabled&&current.selected.has(id);
  input.title=input.disabled?current.reasons.get(id):'';
 }
 function productionScope(rows,limits,total,policy,threshold=true){
  const members=rows.map(row=>{
   const route=row.outputType==='透明PNG'?'透明PNG · 透明优先':row.outputType;
   return `${row.id} ${row.name}（${route} · 上限 ${limits[row.id]} 次）`;
  });
  const stop=policy==='stop-on-first-failure'?'首次制作失败即停（内容审核）':'额度内按原技能处理失败';
  return `${members.join('、')} · 制作组件 PNG · 本批最多新增生图 ${total} 次 · 范围完成、额度用尽或${threshold?'连续 5 次基础设施异常时停止，前 4 次暂跳过异常组件，收到图片后重新计数':'结果未知即停'} · ${stop}`;
 }
 function refresh(){
  if(!current)return;
  const rows=activeRows(),action=intent.value,production=action==='production',reuse=action==='reuse';
  const {list,choices}=current;
  for(const item of current.members){
   const field=find('member-'+item.id);
   if(field)updateCheckbox(field,item.id);
  }
  const available=production?list.rows.filter(row=>!current.reasons.has(row.id)).length:list.rows.length;
  find('select-count').textContent='已选 '+rows.length+' / '+available;
  find('select-all').disabled=current.working||rows.length===available;
  find('select-none').disabled=current.working||!rows.length;
  find('prepare-selected').disabled=current.working||!rows.length||!!list.inheritance?.items.some(i=>selectedChange(list,i)&&needsRecognition(i));
  const cancel=find('cancel-production');
  cancel.hidden=!production||!list.inheritance?.barReview;
  cancel.disabled=current.working;
  cancel.onclick=()=>{
   intent.value='list-only';
   refresh();
   find('changes').focus();
  };
  find('making').hidden=!production;
  if(production)find('making').textContent='已选 '+rows.length+' 项 · 本批最多新增生图 '+(limit.value||'待填写')+' 次。确认后可复制制作指令，确认本身不会生图。发送指令即授权每张源图交给一名独立子代理持续制作，透明处理阶段每次另用全新执行者。';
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
  let scopeText=`选定 ${rows.length} 项 · ${summary}`;
  if(production){
   const total=key=>current.members.reduce((sum,m)=>sum+m[key],0);
   const count=type=>current.members.filter(m=>m.action===type).length;
   scopeText='全页实例 '+total('instances')+' · 复用 '+count('reuse')+' 件 · 需生成基础件 '+count('generate')+
    ' 件'+(count('recolor')?' · 本机改色 '+count('recolor')+' 件':'')+' · 程序置灰 '+total('gray')+' 处 · 待核对 '+count('review')+' 件 · '+scopeText;
   if(current.reasons.size)scopeText+=' · '+[...current.reasons.values()].join(' ');
  }
  if(production&&list.inheritance){
   const groups={generate:[],reuse:[],missing:[],review:[]};
   for(const row of list.rows){
    if(current.completed.has(row.id))continue;
    const item=list.inheritance.items.find(member=>member.key===row.englishName);
    const group=!item||needsRecognition(item)?'review':item.action==='layout'?'reuse':item.action;
    (groups[group]??groups.review).push(row.id+' '+row.name);
   }
   if(list.inheritance.barReview)
    scopeText+=` · 复用 ${groups.reuse.length} 项 · 待核对 ${groups.review.length} 项 · 缺素材 ${groups.missing.length} 项`;
   for(const [key,label] of [['generate','需制作'],['reuse','已复用'],['missing','缺素材'],['review','待确认']])
    scopeText+=' · '+label+' '+(groups[key].join('、')||'无');
  }
  if(scope.textContent!==scopeText){scope.textContent=scopeText;scope.scrollTop=0;}
  submit.textContent=action==='list-only'?'确认并交付清单':production&&list.inheritance?'确认制作范围和额度':'冻结制作范围';
  const supportsProduction=row=>['透明PNG','单图'].includes(row.outputType)&&list.observations.some(value=>value.componentId===row.id);
  const max=Object.values(limits).reduce((sum,value)=>sum+value,0);
  limit.max=String(max);
  let warning='';
  if(production&&!available)warning='无可制作的基础件，新增生图 0 次。请核对复用或原色依据。';
  else if((list.rows.length||action!=='list-only')&&!rows.length)warning='请选择本次确认的组件。';
  else if(production&&rows.some(row=>list.inheritance?.items.some(item=>item.key===row.englishName&&needsRecognition(item))))warning='请先重新识别变化组件并应用结果。';
  else if(production&&rows.some(row=>list.inheritance?.items.some(item=>item.key===row.englishName&&item.action==='review')))warning='请先核对待确认组件。';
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
  updateCheckbox(input,row.id);copy.textContent='纳入本次范围';
  input.onchange=()=>{if(input.checked)current.selected.add(row.id);else current.selected.delete(row.id);refresh();};
  label.append(input,copy);card.append(label);
 }
 function show(source,list,target,onSave){
  root.hidden=!list;
  find('selection').hidden=!onSave||!list?.rows.length;
  find('incremental').hidden=!list?.inheritance||!onSave;
  if(current?.expanded&&(!list||list.id!==current.list.id||!onSave)){
   root.remove();get('canvas-production-status').before(root);current.expanded=false;
  }
  if(!list){current=null;return;}
  controls.hidden=!onSave;
  scope.hidden=!onSave;
  if(!onSave)find('reuse-versions').hidden=true;
  const params={...target,sourceVersionId:source.id,componentRevision:list.id};
  const id=new URLSearchParams(params).toString();
  if(current?.id!==id||current.list.inheritance?.items.some((item,index)=>item.recognitionId!==list.inheritance?.items[index]?.recognitionId)){
   current={id,list,selected:new Set(list.rows.filter(row=>!list.inheritance||list.inheritance.items.some(item=>item.key===row.englishName&&selectedChange(list,item)&&item.recognitionId)).map(row=>row.id)),
    choices:null,working:false,completed:new Set(),failed:new Set()};
   intent.value='list-only';limit.value='1';stop.value='stop-on-first-failure';
  }
  const members=productionMembers(list);
  const reasons=new Map(members.filter(item=>item.reason).map(item=>[item.id,item.reason]));
  Object.assign(current,{list,onSave,members,reasons});
  if(list.inheritance){
   find('changes').onclick=()=>selectWork('changes');
   find('all-pending').onclick=()=>selectWork('pending');
   find('retry').onclick=()=>selectWork('retry');
   progress(list,[]);
  }
  basis.textContent=`图版 ${source.name} · 清单第 ${list.version} 版`;
  const download=find('download');download.href='/api/canvas/component-observation/download?'+id;
  approvals.replaceChildren();
  for(const approval of list.approvals.toReversed()){
   const row=document.createElement('p');
   const names=approval.componentIds.map((id,index)=>`${id} ${approval.componentNames[index]}`).join('、');
   const summary=approval.intent==='production'&&approval.members&&approval.componentCallLimits?
    productionScope(approval.members.map(member=>member.row),approval.componentCallLimits,approval.callLimit,approval.attemptPolicy,approval.stopConditions?.includes('five-consecutive-infrastructure-failures')??false):
    `${names||'空差异清单'} · ${reviewIntents[approval.intent]} · 新增生图 ${approval.callLimit} 次`;
   row.dataset.approvalId=approval.id;
   const colors=approval.colorPlan?.items.filter(m=>m.action==='recolor').map(m=>m.baseId+' → '+m.id+' '+m.target);
   row.textContent=`已确认 · ${source.name} · 清单第 ${approval.listVersion} 版 · ${summary}`+(colors?.length?' · 本机改色 '+colors.join('、'):'');
   if(!source.removed&&!list.archived&&!list.fileIssue&&approval.intent!=='list-only'){
    const button=document.createElement('button');button.type='button';button.textContent=approval.intent==='production'&&list.inheritance?'复制制作指令，发送到聊天':'复制继续指令';
    button.onclick=()=>{
     const url=new URL(address.href);
     url.searchParams.set('componentSource',source.id);url.searchParams.set('componentRevision',list.id);
     url.searchParams.delete('componentId');
     url.searchParams.delete('componentApproval');
     if(approval.intent==='production')url.searchParams.set('componentApproval',approval.id);
     const command=approval.intent==='reuse'?`@叠境 打开此界面的复用确认。工程画布 ${url.href} 批次 ${approval.batchId} 复用范围 ${approval.reuseId}`:
      `@叠境 按工程画布 ${url.href} 已冻结的组件制作范围继续。我授权委派图片级子代理，每张源图由一名全新上下文的子代理持续处理全部已授权成员。先调用 layerscene_component_production 的 handoff，只传任务包路径、SHA-256、taskId 和必要操作。每次 alpha 调用另派全新上下文的执行者。沿用原确认、预算和停止条件，保留原调用，禁止重发未核实的请求。`;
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
     status.textContent=`已确认 ${componentIds.length} 项 · ${reviewIntents[action]} · 最多新增生图 ${input.callLimit??0} 次。`;
   }catch(error){if(current===state)status.textContent=error.message;}
   finally{
    state.working=false;
    if(current===state){const message=status.textContent;refresh();if(!status.textContent)status.textContent=message;}
   }
  };
  refresh();
 }
 function setSelection(choose){
  if(!current?.onSave||current.working)return;
  current.selected.clear();
  for(const row of current.list.rows){
   const checked=choose(row);
   if(checked)current.selected.add(row.id);
   const checkbox=find('member-'+row.id);if(checkbox)checkbox.checked=checked;
  }
  refresh();
 }
 find('select-all').onclick=()=>setSelection(()=>true);
 find('select-none').onclick=()=>setSelection(()=>false);
 find('prepare-selected').onclick=()=>selectWork('selected');
 function selectWork(mode){
  if(!current?.onSave||current.working)return;
  const {list,failed,completed}=current;
  if(list.inheritance?.items.some(i=>selectedChange(list,i)&&needsRecognition(i)))return;
  if(mode!=='selected')setSelection(row=>{
   const item=list.inheritance.items.find(item=>item.key===row.englishName);
   if(mode==='retry')return failed.has(row.id);
   return !completed.has(row.id)&&(selectedChange(list,item)||mode==='pending'&&item?.action==='missing');
  });
  if(!current.selected.size)return;
  intent.value='production';limit.value=String(activeRows().length);refresh();
  if(!current.expanded){
   root.remove();
   if(list.inheritance)find('incremental').after(root);
   else get('canvas-observation').before(root);
   current.expanded=true;
  }
  find('body').scrollTop=0;
  limit.focus({preventScroll:true});
 }
 function progress(list,runs,reviews=[]){
  for(const label of approvals.querySelectorAll('[data-approval-id]')){
   const run=runs.find(r=>r.target?.approvalId===label.dataset.approvalId&&r.summary?.policy_sha256);
   if(!run)continue;
   const approval=list.approvals.find(a=>a.id===label.dataset.approvalId);
   const {reserved_calls,call_limit,consecutive_infrastructure_failures,next,circuit_open}=run.summary;
   const action=run.authorityError?'原任务待核对':circuit_open?'已暂停新增派发':next?'下一项 '+next.component_id:'请核对交付结果';
   label.firstChild.nodeValue=`已确认 · 清单第 ${approval.listVersion} 版 · ${approval.componentIds.length} 项 · 已预留 ${reserved_calls} / ${call_limit} · 剩余 ${call_limit-reserved_calls} 次 · 连续基础设施异常 ${consecutive_infrastructure_failures} / 5 · ${action}。前 4 次暂跳过，收到图片后重新计数，第 5 次暂停。`;
  }
  if(!list?.inheritance||current?.list!==list)return;
  const {completed,failed,selected}=current;
  const markDone=id=>{
   if(completed.has(id))return;
   completed.add(id);failed.delete(id);selected.delete(id);
   const box=find('member-'+id);if(box)box.checked=false;
  };
  for(const review of reviews)if(review.status==='adopted')markDone(review.id);
  for(const run of runs)for(const m of run.members){
   if(!run.authorityError&&m.status==='qualified')markDone(m.componentId);
   else if(!completed.has(m.componentId)){
    if(productionFailed(run,m))failed.add(m.componentId);
    else failed.delete(m.componentId);
   }
  }
  const items=list.inheritance.items;
  const finished=new Set(list.rows.filter(row=>completed.has(row.id)).map(row=>row.englishName));
  const pending=items.filter(i=>!finished.has(i.key));
  const needed=pending.filter(i=>selectedChange(list,i)).length;
  const missing=pending.filter(i=>i.action==='missing').length;
  const review=pending.filter(i=>i.action==='review').length;
  const reused=pending.filter(i=>['reuse','layout'].includes(i.action)).length;
  find('counts').textContent=['已继承清单 '+list.rows.length+' 项','复用图片 '+reused+' 张',needed+' 项新增或变化',
   missing&&missing+' 项缺图',review&&review+' 项待确认',completed.size&&'已制作 '+completed.size+' 项',failed.size&&'失败 '+failed.size+' 项'].filter(Boolean).join(' · ');
  const locked=items.some(i=>selectedChange(list,i)&&needsRecognition(i));
  find('all-pending').hidden=!missing;
  find('all-pending').textContent=(needed?'制作变化和缺图组件':'制作缺图组件')+'（'+(needed+missing)+' 项）';
  find('all-pending').disabled=find('changes').disabled=find('retry').disabled=locked;
  find('changes').hidden=!needed;
  find('changes').textContent=(list.inheritance.barReview?'确认重制进度条':'仅制作新增和变化组件')+'（'+needed+' 项）';
  find('next').textContent=locked?'先重新识别变化组件，核对并应用新结果后即可制作。':
   needed&&missing?'仅制作变化项会跳过 '+missing+' 个缺图组件。想一起制作，请选「制作变化和缺图组件」。':
   needed||missing?'核对制作范围和额度后再确认。':review?'请先在组件清单中处理待确认项。':'没有需要重新制作的组件。';
  find('retry').hidden=!failed.size;
  if(runs.length||reviews.length)refresh();
 }
 return {show,checkbox,progress};
}

function barCard(parent,item,source,list,conversion,update){
 const {id,trackId,trackBox,visibleBBox,asset}=item;
 const make=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
 const section=make('section'),label=make('label'),checkbox=make('input');
 const old=list.observations.find(o=>o.componentId===id);
 checkbox.type='checkbox';checkbox.id='bar-'+id;checkbox.checked=false;
 checkbox.disabled=item.status!=='review'||!trackId||!old;
 checkbox.onchange=update;
 label.append(checkbox,make('strong',' '+id+' '+item.name+' · '+(trackId?'底槽 '+trackId:'待核对')));
 const note=make('p',(item.manual?'含人工调整 · ':'')+item.reason);
 section.append(label,note);parent.append(section);
 const metric=b=>observationLabel(b)+' · '+observationLabel(b,conversion);
 if(old)section.append(make('p','旧框 · '+metric(old.referenceBBox)));
 if(trackBox)section.append(make('p','底槽 · '+metric(trackBox)));
 const pair=make('div');pair.className='canvas-asset-pair';section.append(pair);
 const figure=(caption,node)=>{
  const fig=make('figure');fig.append(make('figcaption',caption),node);pair.append(fig);
 };
 const bounds=trackBox??old?.referenceBBox;
 const crop=bounds&&observationCrop(source,bounds,item.name);
 if(crop)figure('原图 · 黄框亮段，青框满条',crop);
 if(asset){
  const image=make('img');image.className='canvas-reviewed-png';image.alt=item.name;
  image.setAttribute('src',asset.imageUrl);
  image.onerror=()=>{note.textContent='原素材文件待核对';};
  figure((asset.kind==='manual'?'人工替换':'旧 PNG')+' · '+asset.sha256.slice(0,12),image);
 }else figure('旧 PNG',make('p','尚无可核实的独立素材'));
 if(!crop)return {checkbox};
 const line=color=>{
  const box=make('span');Object.assign(box.style,{position:'absolute',outline:'1px solid '+color});crop.append(box);
  return b=>{
   box.hidden=!b;
   if(b)positionBox(box,{width:bounds[2]-bounds[0],height:bounds[3]-bounds[1]},b.map((v,i)=>v-bounds[i%2]));
  };
 };
 const fullBox=line('#46ffda'),brightBox=line('#ffce46');
 const proposal=source.recognition?.barReview?.includes(id)&&source.recognition.result?.components.find(c=>c.id===id);
 const track=list.rows.find(r=>r.id===trackId);
 const suggestion=proposal&&!proposal.question&&proposal.fill?.track===track?.englishName?proposal:item;
 const progress=suggestion.progress??suggestion.instanceDetails?.[0]?.progress;
 if(checkbox.disabled){
  brightBox(visibleBBox);fullBox(item.referenceBBox);
  if(item.referenceBBox)section.append(make('p','满条 · '+metric(item.referenceBBox)+(progress?' · '+Math.round(progress.value*100)+'%':'')));
  return {checkbox};
 }
 if(proposal)note.textContent+=proposal.question?' · '+proposal.question:suggestion===item?' · 识别的底槽不符，请手动核对':' · 已填入分析建议，请逐项核实';
 function fields(suffix){
  const controls=make('div');controls.className='canvas-observation-controls';section.append(controls);
  return (key,name,value,tag='input')=>{
   const l=make('label'),n=make(tag);n.id='bar-'+key+'-'+id+suffix;n.value=value??'';
   l.append(make('span',name),n);controls.append(l);return n;
  };
 }
 const shared=fields('');
 const ends=shared('ends','两端造型',suggestion.fill?.ends);
 const texture=shared('texture','纹理与颜色',suggestion.fill?.texture);
 const basis=shared('basis','内沿与补全依据',suggestion.fill?.basis);
 const box=field=>{
  const b=field.value.trim().split(/[,，\s]+/).map(Number);
  return b.length===4&&b.every(Number.isInteger)&&b[0]<b[2]&&b[1]<b[3]?b:null;
 };
 const readers=[old.referenceBBox,...(old.repeatBoxes??[])].map((prior,i)=>{
  const suffix=i?'-'+(i+1):'',state=i?suggestion.instanceDetails?.[i]?.progress??old.instanceDetails?.[i]?.progress:progress;
  const measured=i?suggestion.repeatBoxes?.[i-1]??(old.fill?prior:null):suggestion.referenceBBox;
  const visible=state?state.visibleBBox:i?prior:visibleBBox;
  if(old.repeatBoxes?.length)section.append(make('p','实例 '+(i+1)+' · 旧框 · '+metric(prior)));
  const field=fields(suffix);
  const full=field('full','满条内沿',measured?.join(','));
  const bright=field('visible','亮段（空值填 0）',visible===null?'0':visible?.join(','));
  const direction=field('direction','进度方向','','select');
  for(const [value,text] of [['','核对方向'],['left-to-right','向右'],['right-to-left','向左'],['top-to-bottom','向下'],['bottom-to-top','向上']]){
   const option=make('option',text);option.value=value;direction.append(option);
  }
  direction.value=state?.direction??'';
  const result=make('p');result.id='bar-result-'+id+suffix;section.append(result);
  function measure(){
   const b=box(full),v=box(bright),axis=direction.value.includes('top')?1:0;
   if(!i){brightBox(v);fullBox(b);}
   const value=b&&direction.value?(v?(v[axis+2]-v[axis])/(b[axis+2]-b[axis]):bright.value.trim()==='0'?0:null):null;
   const ready=value!==null&&value<=1&&ends.value.trim()&&texture.value.trim()&&basis.value.trim();
   result.textContent=(b?'满条 · '+metric(b)+' · ':'')+(v?'亮段 · '+metric(v)+' · ':'')+
    (value!==null?Math.round(value*10000)/100+'% · ':'')+(ready?'需要重制':'待核对');
   if(ready)return {referenceBBox:b,progress:{visibleBBox:v,direction:direction.value,value}};
  }
  for(const field of [full,bright,direction])field.oninput=measure;
  return measure;
 });
 function read(){
  const all=readers.map(measure=>measure());
  if(all.some(value=>!value))return null;
  const [first,...rest]=all;
  return {id,trackId,referenceBBox:first.referenceBBox,
   ...(rest.length?{repeatBoxes:rest.map(item=>item.referenceBBox),instanceDetails:all.map(({progress})=>({progress}))}:{progress:first.progress}),
   fill:{track:track.englishName,ends:ends.value.trim(),texture:texture.value.trim(),basis:basis.value.trim()}};
 }
 for(const field of [ends,texture,basis])field.oninput=read;
 read();
 return {checkbox,read,id,trackId};
}

function observationEditor(get){
 const root=get('canvas-observation-edit'),title=get('canvas-observation-edit-title');
 const fields=['left','top','width','height'].map(key=>get('canvas-observation-'+key));
 const evidence=get('canvas-observation-evidence'),feedback=get('canvas-observation-edit-status');
 const order=get('canvas-observation-layer-order');
 const name=get('canvas-observation-name'),output=get('canvas-observation-output');
 const includes=get('canvas-observation-includes'),excludes=get('canvas-observation-excludes');
 const save=get('canvas-observation-save-position'),split=get('canvas-observation-save-boundaries');
 const space=get('canvas-observation-coordinates'),comparison=get('canvas-observation-comparison');
 let conversion,original,design,commitMove;
 const inputValues=()=>fields.map(field=>field.value.trim()?Number(field.value):NaN);
 function coordinates(){
  const values=inputValues();
  if(values.some(value=>!Number.isFinite(value)||value<0)||!values.slice(2).every(value=>Number.isInteger(value)&&value>0))return [];
  // 显示宽高已按装配规则取整。只反算用户改过的项，保留其他原图像素。
  const raw=observationValues(original),shown=observationValues(original,conversion);
  const {offsetX,offsetY,scale,source,canvas}=conversion,offsets=[offsetX,offsetY,0,0];
  if(design&&values[0]===0&&values[1]===0&&values[2]===canvas.width&&values[3]===canvas.height
   &&values.some((value,i)=>value!==shown[i])&&visualCanvasFit(canvas,source).mode!=='contain')
   return [0,0,source.width,source.height];
  const [left,top,width,height]=design?values.map((value,i)=>{
   if(value===shown[i])return raw[i];
   const pixels=Math.round((value-offsets[i])/scale);
   return i<2?pixels:Math.max(1,pixels);
  }):values;
  return [left,top,left+width,top+height];
 }
 function compare(box){
  comparison.textContent=box?observationLabel(box,design?null:conversion):'位置待核对';
  if(box&&design){
   const values=inputValues();
   if(observationValues(box,conversion).some((value,i)=>values[i]!==value))
    comparison.textContent+=' ｜ 保存后'+observationLabel(box,conversion);
  }
 }
 function putBox(box){
  original=box;
  const values=observationValues(box,design?conversion:null);
  fields.forEach((field,index)=>{
   field.step=design&&index<2?'0.01':'1';
   field.value=String(values[index]??'');
  });
  compare(box);
 }
 function valid(source,[left,top,right,bottom]){
  return [left,top,right,bottom].every(Number.isInteger)&&left>=0&&top>=0&&right>left&&bottom>top&&
   right<=source.width&&bottom<=source.height;
 }
 function show(source,list,componentId,onSave,designSize,transform){
  const row=list?.rows.find(row=>row.id===componentId);
  root.hidden=!row||!onSave;
  if(root.hidden)return;
  conversion=transform;
  design=space.value!=='source';
  const observed=list.observations.find(value=>value.componentId===row.id)??list.annotations?.find(value=>value.componentId===row.id);
  const boundary=list.boundaries.find(value=>value.componentId===row.id);
  const shared=observed?.kind==='shared';
  for(const group of root.children)if(group.className==='canvas-observation-controls')group.hidden=shared;
  title.textContent=shared?'共用实例 · '+row.name:`观察框 · ${row.id} ${row.name}`;
  const inherited=list.inheritance?.items.find(item=>item.key===row.englishName);
  const resize=get('canvas-observation-resize'),images=get('canvas-observation-resize-images');
  const before=inherited?.referenceBBox,after=observed?.referenceBBox;
  resize.hidden=!inherited?.recognitionId||!before||!after;
  images.replaceChildren();
  if(!resize.hidden){
   const size=box=>observationValues(box,conversion).slice(2).join(' × ');
   get('canvas-observation-resize-summary').textContent='设计尺寸 · 继承时 '+size(before)+' → 当前 '+size(after)+' px · 展开对比';
   for(const [label,rect] of [['继承时',before],['当前',after]]){
    const figure=document.createElement('figure'),caption=document.createElement('figcaption');
    caption.textContent=label+' · '+observationValues(rect).slice(2).join(' × ')+' 原图像素';
    figure.append(caption,observationCrop(source,rect,row.name,rect===before?after:before));
    images.append(figure);
   }
  }
  putBox(observed?.referenceBBox);evidence.value=observed?.evidence??'';order.value=observed?.z??'';feedback.textContent='';
  name.value=row.name;output.value=row.outputType;
  includes.value=boundary?.includes??'';excludes.value=boundary?.excludes??'';
  const box=get('canvas-observation-box-'+row.id);
  const invalidPosition='请填写原图范围内的有效坐标和整数宽高。';
  space.onchange=()=>{
   const coords=fields.some(field=>field.value!=='')?coordinates():null;
   if(coords&&!valid(source,coords)){
    space.value=design?'design':'source';feedback.textContent=invalidPosition;return;
   }
   design=space.value==='design';putBox(coords);feedback.textContent='';
  };
  for(const field of fields)field.oninput=()=>{
   const coords=coordinates();
   const ok=valid(source,coords);
   feedback.textContent='';
   compare(ok?coords:null);
   if(box&&ok)positionBox(box,source,coords);
  };
  async function submit(action,input,message){
   if(save.disabled)return;
   save.disabled=split.disabled=true;
   try{
    const saved=await onSave(action,{componentId:row.id,...input});
    if(saved)feedback.textContent=message;
    return saved;
   }
   catch(error){feedback.textContent=error.message;}
   finally{save.disabled=split.disabled=false;}
  }
  showPresentation(get('canvas-presentation'),list,row.id,submit);
  save.onclick=()=>{
   const referenceBBox=coordinates();
   if(!valid(source,referenceBBox)){feedback.textContent=invalidPosition;return;}
   const z=order.value.trim()?Number(order.value):null;
   if(z!==null&&(!Number.isInteger(z)||Math.abs(z)>10000)){feedback.textContent='请填写有效的整数层序。';return;}
   return submit('save-position',{referenceBBox,designSize,evidence:evidence.value.trim()||null,z},'已保存观察框。');
  };
  split.onclick=()=>submit('revise-boundaries',{name:name.value.trim(),outputType:output.value,includes:includes.value.trim(),excludes:excludes.value.trim()},'已保存拆分修订。');
  commitMove=async function move(referenceBBox){
   if(commitMove!==move||!box?.isConnected||save.disabled)return false;
   const saved=await submit('save-position',{referenceBBox,designSize,
    evidence:observed?.evidence??null,z:observed?.z??null},'已保存观察框。');
   if(!saved&&commitMove===move&&box.isConnected){
    const retry=document.createElement('button');
    retry.type='button';retry.id='canvas-observation-retry-move';
    retry.textContent='重试保存观察框 · '+observationLabel(referenceBBox);
    retry.onclick=()=>{retry.remove();return move(referenceBBox);};
    feedback.append(retry);
   }
   return saved;
  };
 }
 function startDrag(source,button){
  if(save.disabled)return;
  const box=coordinates();
  if(!valid(source,box))return;
  const baseline=original,values=fields.map(field=>field.value);
  return {button,box,preview:putBox,commit:commitMove,restore(){
   original=baseline;
   fields.forEach((field,i)=>field.value=values[i]);
   compare(box);
  }};
 }
 return {show,startDrag};
}

function observationSelection(preview){
 const open=document.createElement('button'),dialog=document.createElement('dialog');
 open.id='restoration-export-open';open.textContent='导出选件';open.type='button';open.hidden=true;
 dialog.id='restoration-export-dialog';dialog.setAttribute('aria-label','导出选件');
 preview.before(open);preview.before(dialog);
 return (plan,input,current)=>{
  if(dialog.open)dialog.close();
  open.hidden=!plan?.exportable?.length;
  open.onclick=()=>{
   const selected=new Set(),feedback=document.createElement('p'),save=document.createElement('button'),back=document.createElement('button');
   save.id='restoration-export';save.type=back.type='button';save.disabled=true;save.textContent='下载选件包 ZIP';
   feedback.id='restoration-export-status';feedback.setAttribute('role','status');
   back.textContent='返回观察';back.onclick=()=>dialog.close();
   dialog.replaceChildren('选取组件，按当前观察框导出图片、布局、程序实现说明和清单。');
   const option=(id,name)=>{
    const line=document.createElement('label'),check=document.createElement('input');
    check.id='restoration-select-'+id;check.type='checkbox';line.append(check,name);dialog.append(line);
    return check;
   };
   for(const {id,name} of plan.exportable){
    const check=option(id,id+' · '+name);
    check.onchange=()=>{
     if(check.checked)selected.add(id);else selected.delete(id);
     save.disabled=!selected.size;
    };
   }
   const originals=option('originals','附带高清原件');
   dialog.append(feedback,save,back);
   save.onclick=async()=>{
    save.disabled=true;
    const active=()=>current()&&dialog.open&&save.isConnected;
    try{
     await downloadSelection('/api/canvas/component-restoration/export-selection',{...input,componentIds:[...selected],
      selectionDigest:plan.selectionDigest,includeOriginals:originals.checked},active);
     if(active())feedback.textContent='已开始下载选件包。';
    }catch(error){if(active())feedback.textContent=error.message;}
    finally{save.disabled=!selected.size;}
   };
   dialog.showModal();
  };
 };
}

export function initCanvasComponentObservation({address,api,visible,showProjectEntry,projectPage,assembly,labelVersion,showVersion,onReuse,onReviewScope,applyRestoration,onRestorationApplied,onReturnToNode}){
 const get=id=>document.getElementById(id),root=get('canvas-component-review'),trigger=get('canvas-component-observations');
 const sourceChoice=get('canvas-observation-source'),revisionChoice=get('canvas-observation-revision');
 const status=get('canvas-observation-status'),listPath=get('canvas-observation-path'),addressField=get('canvas-observation-address');
 const body=get('canvas-observation-body');
 const close=get('canvas-observation-close'),copy=get('canvas-observation-copy'),refreshButton=get('canvas-production-refresh');
 const reuseButton=get('canvas-observation-reuse');
 const productionStatus=get('canvas-production-status'),observation=get('canvas-observation');
 const showProgress=createComponentProgress(get('canvas-component-progress'),requestId=>
  api('/api/canvas/component-production/usage?'+new URLSearchParams({requestId})));
 const restorePanel=get('canvas-component-restoration'),restoreStatus=get('canvas-restoration-status');
 const generate=get('canvas-restoration-generate'),original=get('canvas-restoration-original');
 const versions=get('canvas-restoration-versions'),issues=get('canvas-restoration-issues'),issueList=get('canvas-restoration-issues-list');
 const bar=get('restoration-bar'),summary=get('restoration-summary'),autoOrder=get('restoration-analyze');
 const preview=get('restoration-preview'),dialog=get('restoration-dialog'),compare=get('restoration-compare');
 const renderSelection=observationSelection(preview);
 const image=get('restoration-image'),detail=get('restoration-detail'),confirm=get('restoration-confirm'),locateIssues=get('restoration-locate');
 let restoring=false;
 get('restoration-back').onclick=()=>dialog.close();
 dialog.onclose=()=>{image.removeAttribute('src');compare.onclick=null;confirm.onclick=null;};
 const backdrop=get('canvas-component-backdrop');
 backdrop.onchange=()=>{root.dataset.backdrop=backdrop.value;};
 const identity=get('canvas-observation-identity'),startAnalysis=get('canvas-observation-start-analysis');
 const barsButton=get('canvas-observation-bars'),barsDialog=get('bar-dialog');
 async function reviewBars(source,list,conversion,analyzeSelected){
  const info=get('bar-status'),save=get('bar-save'),analyze=get('bar-analyze'),items=get('bar-items');
  const input={...projectPage(),sourceVersionId:source.id,sourceSha256:source.sha256,componentRevision:list.id,
   listSha256:list.listSha256,observationVersion:list.observationVersion};
  const current=()=>barsDialog.open&&getSource()?.id===source.id&&getList(getSource())?.id===list.id;
  items.replaceChildren();save.disabled=analyze.disabled=true;
  info.textContent='正在核对底槽和原素材…';
  get('bar-cancel').onclick=()=>barsDialog.close();
  barsDialog.showModal();
  try{
   const data=await api('/api/canvas/component-observation/review-bars',input);
   if(!current())return;
   const cards=data.items.map(item=>barCard(items,item,source,list,conversion,update));
   const selected=()=>cards.filter(c=>c.checkbox.checked&&!c.checkbox.disabled);
   function update(){
    const count=selected().length;
    save.disabled=!count;analyze.disabled=!count||['queued','running'].includes(source.recognition?.status);
    info.textContent=!cards.length?'当前清单没有待复核的填充组件。':'已选 '+count+' 项 · 只更新勾选的填充，底槽仅作参考。';
   }
   update();
   analyze.onclick=()=>{
    const chosen=selected();
    barsDialog.close();
    return analyzeSelected(chosen);
   };
   save.onclick=async()=>{
    const changes=selected().map(card=>card.read());
    if(!changes.length||changes.some(c=>!c)){info.textContent='请补全勾选项的内沿、亮段、方向、两端、纹理与依据。';return;}
    info.textContent='正在保存…';save.disabled=analyze.disabled=true;
    if(await applyEdit('review-bars',{changes,digest:data.digest,componentId:changes[0].id})){
     barsDialog.close();status.textContent='已保存进度条新修订，生图 0 次。请单独确认重制范围。';
     body.scrollTop=0;
    }else{update();info.textContent=status.textContent;}
   };
  }catch(error){info.textContent=error.message;}
 }
 const analysis=get('canvas-observation-analysis'),copyStatus=get('canvas-observation-copy-status');
 function cancelAnalysis(){
  if(analysis.open)analysis.close();
  (startAnalysis.hidden?get('canvas-observation-recognize'):startAnalysis).focus();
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
  updateTools();
  selectionUpdater?.(id);
 }
 const tools=get('canvas-observation-tools'),add=get('canvas-observation-add'),remove=get('canvas-observation-remove');
 const undo=get('canvas-observation-undo'),redo=get('canvas-observation-redo');
 const inheritButton=get('canvas-observation-inherit'),layoutMode=get('canvas-restoration-mode');
 const inheritance=componentInheritance({api,copyText,openButton:inheritButton,owner:()=>({...projectPage(),sourceVersionId:getSource().id}),
  apply:async payload=>(await applyEdit('inherit',payload))?null:status.textContent});
 layoutMode.onchange=()=>{reviewReadAt=0;return refreshProduction();};
 const past=[],future=[];
 let editing=false,historyKey,queuedReplay;
 const editKey=(source,list)=>[owner,source?.id,list?.id,list?.observationVersion,state?.designSize?.width,state?.designSize?.height].join('/');
 function updateTools(){
  const source=getSource(),list=getList(source);
  tools.hidden=!source||source.removed||list?.fileIssue||list?.archived||list!==source.lists.at(-1);
  const key=editKey(source,list);
  if(!editing&&historyKey!==key){
   past.length=future.length=0;
   historyKey=key;
  }
  updateRestorationTools();
  inheritButton.disabled=editing;
  add.disabled=editing||list?.rows.length>=200;
  remove.disabled=editing||!list?.rows.some(row=>row.id===query().get('componentId'));
  undo.disabled=editing||!past.length;
  redo.disabled=editing||!future.length;
  sourceChoice.disabled=editing||!!imageVersion()||!state?.sources.length;
  revisionChoice.disabled=editing||!source?.lists.length;
 }
 function inverseEdit(list,action,input){
  if(input.presentationChanges)return {action,input:{componentId:input.componentId,presentationChanges:inversePresentation(assemblyList(list),input.presentationChanges)}};
  if(action==='change-order')return {action,input:{changes:input.changes.map(({from,to,...ref})=>({...ref,from:to,to:from}))}};
  const componentId=action==='save-position'?input.componentId:query().get('componentId');
  if(action==='save-position'){
   const value=list.observations.find(item=>item.componentId===componentId)??list.annotations.find(item=>item.componentId===componentId);
   return {action,input:{componentId,designSize:state.designSize,...(value?
    {referenceBBox:value.referenceBBox,evidence:value.evidence??null,z:value.z??null}:{clearPosition:true})}};
  }
  return {action:'change-members',input:list?{operation:'restore',restoreRevisionId:list.id,componentId}:
   action==='inherit'||input.operation==='recognize'?{operation:'undo-first'}:{operation:'remove',componentId:'C01'}};
 }
 async function applyEdit(action,input,direction){
  if(editing||tools.hidden)return false;
  const source=getSource(),list=getList(source),prior=editKey(source,list);
  const inverse=inverseEdit(list,action,input);
  const restorePresentation=action==='save-position'&&!input.presentationChanges&&input.componentId===query().get('componentId')?
   presentationDraft(get('canvas-presentation')):null;
  // 保存位置后会重建编辑区，保留同一组件尚未提交的字段。
  const draft=action==='save-position'&&input.componentId===query().get('componentId')?
   ['name','output','includes','excludes'].map(key=>get('canvas-observation-'+key)).map(field=>[field,field.value]):[];
  if(draft.length){
   if(input.presentationChanges)for(const key of ['left','top','width','height']){
    const field=get('canvas-observation-'+key);
    draft.push([field,field.value]);
   }
   const previous=[...list.observations,...list.annotations].find(item=>item.componentId===input.componentId);
   for(const [id,value] of [['layer-order',previous?.z],['evidence',previous?.evidence]]){
    const field=get('canvas-observation-'+id);
    if(field.value!==String(value??''))draft.push([field,field.value]);
   }
  }
  const turn=session;
  editing=true;updateTools();
  status.textContent='正在保存组件编辑…';
  try{
   await reading;
   if(turn!==session)return false;
   if(prior!==editKey(getSource(),getList(getSource())))throw new Error('清单已更新，请核对当前组件后重试。');
   if(!await saveReview(source,list,action,input))return false;
   const current=getList(getSource());
   if(current?.id===list?.id&&input.componentId===query().get('componentId')){
    for(const [field,value] of draft)field.value=value;
    restorePresentation?.();
   }
   historyKey=editKey(getSource(),current);
   if(historyKey!==prior){
    if(direction==='undo')past.pop();
    else if(direction==='redo')future.pop();
    else future.length=0;
    const stack=direction==='undo'?future:past;
    stack.push(inverse);
    if(stack.length>100)stack.shift();
   }
   if(direction)status.textContent=direction==='undo'?'已撤销组件编辑。':'已重做组件编辑。';
   else if(action==='change-order'){
    status.textContent=`已补全 ${input.changes.length} 项层序，已设置的层序保持不变。可撤销或手动调整。`;
   }
   else if(action==='inherit'){
    status.textContent='继承完成，清单已保存。本次未消耗生图额度。';
    get('canvas-observation-body').scrollTop=0;
   }
   else if(input.operation==='recognize'){
    status.textContent=current.id===list?.id?'识别与当前清单一致，已记录核对结果。':'已应用识别结果并保存新修订，可撤销。';
    get('canvas-observation-body').scrollTop=0;
   }
   else if(input.operation==='resolve')status.textContent='已保存组件处理方式。';
   else if(input.operation==='add')status.textContent='已新增组件。拖动调整位置，拖动右下角调整大小，可在图下修改名称和拆分范围。';
   else if(input.operation==='remove')status.textContent='已删除组件，可撤销。';
   const selected=query().get('componentId');
   if(selected)revealObservationRow(get('canvas-observation-rows'),get('canvas-observation-row-'+selected));
   const focus=selected&&(get('canvas-observation-box-'+selected)??get('canvas-observation-select-'+selected));
   (focus||close).focus({preventScroll:true});
   return true;
  }catch(error){
   if(turn===session){
    queuedReplay=null;
    if(action==='save-position'&&direction)renderReview();
    const message=error.message==='Failed to fetch'?'未收到保存结果，请检查编辑器连接并重新核对当前清单。':error.message;
    get('canvas-observation-edit-status').textContent=message;
    status.textContent=message;
   }
   return false;
  }finally{
   editing=false;
   const queued=queuedReplay;queuedReplay=null;
   if(!root.hidden)updateTools();
   if(queued&&turn===session&&historyKey!==prior)void replay(queued);
  }
 }
 function replay(direction){
  const step=(direction==='undo'?past:future).at(-1);
  if(step)return applyEdit(step.action,step.input,direction);
 }
 undo.onclick=()=>replay('undo');
 redo.onclick=()=>replay('redo');
 add.onclick=()=>applyEdit('change-members',{operation:'add'});
 remove.onclick=()=>applyEdit('change-members',{operation:'remove',componentId:query().get('componentId')});
 async function saveReview(source,list,action,input){
  const key=owner,turn=session,target=projectPage();
  const active=()=>owner===key&&turn===session&&!root.hidden&&getSource()?.id===source.id&&getList(getSource())?.id===list?.id;
  let result;
  try{
   result=action==='inherit'?await api('/api/canvas/component-inheritance/apply',input):await api('/api/canvas/component-observation/'+action,{...target,sourceVersionId:source.id,sourceSha256:source.sha256,
    componentRevision:list?.id,listSha256:list?.listSha256,observationVersion:list?.observationVersion,...input});
  }catch(error){if(active())throw error;return false;}
  if(!active())return false;
  await reading;
  if(!active())return false;
  if(result.revisionId!==list?.id||action==='save-position'&&input.componentId){
   const componentId=input.operation==='add'?'C'+String((list?.rows.length??0)+1).padStart(2,'0'):
    input.operation==='remove'?null:input.componentId;
   setAddress({componentSource:source.id,componentRevision:result.revisionId,componentId});
  }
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
 function updateRestorationTools(){
  const busy=editing||restoring;
  const generated=restoration?.status==='generated';
  autoOrder.disabled=busy||tools.hidden||!restoration?.orderChanges?.length;
  preview.disabled=busy||restoration?.status!=='ready';
  generate.disabled=busy||!generated&&restoration?.status!=='ready';
  generate.textContent=generated?'打开分层还原稿':'生成分层还原稿';
  layoutMode.disabled=busy;
 }
 function renderRestoration(list,input){
  bar.hidden=generate.hidden=restorePanel.hidden=!list;
  const plan=restoration,changes=plan?.orderChanges??[],blocking=plan?.blockingCount??0;
  if(dialog.open)dialog.close();
  updateRestorationTools();
  summary.textContent=plan?`组件素材 ${plan.available} / ${plan.total} · ${changes.length?changes.length+' 项层序可补全':blocking?blocking+' 项待处理':plan.status==='generated'?'已有分层还原稿':'可生成分层还原稿'}`:'正在核对还原条件…';
  const warnings=(plan?.issues.length??0)-blocking;
  restoreStatus.textContent=!plan?'':changes.length&&!tools.hidden?'自动分析只补空缺，可撤销。已有层序和观察框保持不变。':
   blocking?plan.issues[0].reason:plan.status==='generated'?'打开已有版本继续编辑。':
   (plan.retainedVersionId?'新稿将保留手动调整、换图、删除和分组。':'预览不保存新稿。')+(warnings?`有 ${warnings} 项文字可在生成后核对。`:'');
  locateIssues.hidden=!blocking;
  locateIssues.onclick=()=>{issues.open=true;issues.scrollIntoView({block:'center'});};
  autoOrder.onclick=()=>applyEdit('change-order',{changes});
  original.hidden=!restoration?.canReturnToOriginal;
  versions.replaceChildren();issueList.replaceChildren();
  const available=restoration?.issues??[];
  issues.hidden=!available.length;
  const key=productionScope,turn=session;
  const active=()=>key===productionScope&&turn===session&&!root.hidden;
  renderSelection(list&&plan,input,active);
  preview.onclick=async()=>{
   if(restoring||preview.disabled)return;
   restoring=true;updateRestorationTools();
   const message=restoreStatus.textContent;
   restoreStatus.textContent='正在核对素材并装配预览…';
   try{
    const snapshot=await api('/api/canvas/component-restoration/preview',{...input,versionId:plan.versionId});
    const png='data:image/png;base64,'+await renderPagePreview(snapshot);
    if(!active()||plan!==restoration)return;
    const {width,height,layers}=snapshot.layout,source=getSource();
    let comparing=false;
    image.src=png;image.alt='分层还原预览';
    compare.textContent='查看原图';
    compare.onclick=()=>{
     comparing=!comparing;
     image.src=comparing?source.imageUrl:png;
     image.alt=comparing?'原图':'分层还原预览';
     compare.textContent=comparing?'返回还原效果':'查看原图';
     get('restoration-title').textContent=comparing?'原图对比':'预览还原效果';
    };
    get('restoration-title').textContent='预览还原效果';
    detail.textContent=`${width} × ${height} · ${layers.length} 层 · 预览尚未保存`;
    confirm.onclick=()=>{dialog.close();return apply('generate',plan.versionId);};
    restoreStatus.textContent=message;
    dialog.showModal();
   }catch(error){if(active())restoreStatus.textContent=error.message;}
   finally{restoring=false;updateRestorationTools();}
  };
  const conflicts=get('canvas-manual-conflicts');
  conflicts.replaceChildren();
  conflicts.hidden=!plan?.manualConflicts?.length;
  if(!conflicts.hidden){
   for(const change of plan.manualConflicts){
    const text=document.createElement('p');
    text.textContent=change.name+' · 实例 '+(change.placementId??change.instanceId)+' 有新图，默认保留手修。';
    conflicts.append(text);
    for(const [label,url,digest] of [['手修',change.previousUrl,change.sha256],['新图',change.incomingUrl,change.incomingSha256]]){
     const figure=document.createElement('figure'),caption=document.createElement('figcaption');
     caption.textContent=label+' · '+digest.slice(0,10);
     if(url){
      const image=document.createElement('img');
      image.src=url;image.alt=change.name+' · '+label;figure.append(image);
     }
     figure.append(caption);conflicts.append(figure);
    }
   }
   for(const [key,label] of [['keep','保留手修'],['branch','新图另存分支'],['replace','确认用新图替换']]){
    const button=document.createElement('button');
    button.type='button';button.id='canvas-manual-'+key;
    button.textContent=label+'（'+plan.manualConflicts.length+'）';
    button.onclick=()=>apply('generate',plan.resolutions[key],key);
    conflicts.append(button);
   }
  }
  async function apply(action,versionId,manualDecision){
   if(restoring||!active())return;
   restoring=true;updateRestorationTools();
   restoreStatus.textContent='正在保存分层版本…';
   try{
    const result=await applyRestoration(action,{...input,versionId,...(manualDecision?{manualDecision}:{})});
    if(key!==productionScope||turn!==session)return;
    returnToCanvas();
    await onRestorationApplied(result);
   }catch(error){if(active())restoreStatus.textContent=error.message;}
   finally{restoring=false;updateRestorationTools();}
  }
  generate.onclick=()=>{
   if(generate.disabled)return;
   if(plan.status==='generated'){
    const found=plan.versions.find(v=>v.id===plan.versionId);
    return apply('select',found.nodeId??found.id);
   }
   return apply('generate',plan.versionId);
  };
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
  issues.querySelector('summary').textContent=blocking?`查看待处理项（${blocking}）`:'查看文字提示';
  for(const [index,issue] of available.entries()){
   const line=document.createElement('li');line.textContent=`${index>=blocking?'生成后核对 · ':''}${issue.name} · ${issue.reason}`;
   if(issue.componentId){
    const locate=document.createElement('button');locate.type='button';locate.textContent='定位组件';
    locate.onclick=()=>{
     const row=get('canvas-observation-select-'+issue.componentId);
     row?.onclick();
     revealObservationRow(get('canvas-observation-rows'),get('canvas-observation-row-'+issue.componentId));
     row?.focus({preventScroll:true});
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
  const resolve=!readOnly&&!list?.archived&&list===source?.lists.at(-1)?applyEdit:null;
  get('canvas-restoration-mode-field').hidden=!list?.inheritance?.layout;
  if(layoutMode.dataset.revision!==list?.id){layoutMode.value='update';layoutMode.dataset.revision=list?.id??'';}
  const key=target&&source&&list?`${target.projectId}:${target.pageId}:${source.id}:${list.id}:${list.observationVersion}:${parent?.nodeId??''}:${parent?.versionId??''}:${readOnly}:${layoutMode.value}`:null;
  const input={...target,sourceVersionId:source?.id,componentRevision:list?.id,...(list?.inheritance?.layout?{layoutMode:layoutMode.value}:{}),
   ...(parent?{nodeId:parent.nodeId,imageVersionId:parent.versionId}:{})};
  if(key!==productionScope||(!key&&!restorePanel.hidden)){
   productionScope=key;productionRuns=[];reviewedMembers=[];restoration=null;productionReading=null;
   showProgress([]);
   reviewReadAt=0;
   productionStatus.textContent=restoreStatus.textContent='';
   refreshButton.disabled=true;
   assembly?.setScope(key&&activeAssembly?{...target,sourceVersionId:source.id,revisionId:list.id}:null);
   renderProduction(observation,source,list,productionRuns,reviewedMembers,activeAssembly,resolve);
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
   const runs=production.value?.runs??productionRuns,members=review.value?.members??reviewedMembers;
   confirmation.progress(list,runs,members);
   if(JSON.stringify(runs)!==JSON.stringify(productionRuns)||JSON.stringify(members)!==JSON.stringify(reviewedMembers)){
    productionRuns=runs;reviewedMembers=members;
    showProgress(runs.toReversed().map(projectedCanvasProgress));
    renderProduction(observation,source,list,runs,members,activeAssembly,resolve,resolve&&asyncReview);
    async function asyncReview(decision){
     await api('/api/canvas/component-production/review',decision);
     if(turn!==session||key!==productionScope)return;
     reviewReadAt=0;await refreshProduction();
    }
   }
   if(review.value&&JSON.stringify(restoration)!==JSON.stringify(review.value.restoration)){
    restoration=review.value?.restoration;renderRestoration(readOnly?null:list,input);
   }
   if(review.reason){
    restoration=null;renderRestoration(readOnly?null:list,input);
    summary.textContent='还原条件核对失败';
    restoreStatus.textContent=review.reason.message;
   }
   if(production.reason||readReview)productionStatus.textContent=production.reason?.message??review.reason?.message??'';
   refreshButton.disabled=productionUpdating;
  }).catch(error=>{if(key===productionScope&&turn===session&&!root.hidden)productionStatus.textContent=error.message;})
   .finally(()=>{if(productionReading===read)productionReading=null;});
  productionReading=read;return read;
 }
 let refreshAnalysisSubmit=()=>{};
 const analysisChoices=bindSubscriptionAnalysisChoices({modelSelect:get('canvas-observation-analysis-model'),
  effortSelect:get('canvas-observation-analysis-effort'),onChange:()=>refreshAnalysisSubmit()});
 function renderRecognition(source,list,conversion){
  const find=name=>get('canvas-observation-'+name);
  const changed=find('recognize'),feedback=find('recognition-status'),task=source?.recognition?.barReview?null:source?.recognition;
  const scope=source?.recognitionScope,changes=scope?.changes,incremental=!!changes;
  const busy=['queued','running'].includes(task?.status),result=task?.result;
  const ready=!!source&&!tools.hidden&&(!incremental||changes.length>0);
  const button=incremental?changed:startAnalysis;
  startAnalysis.hidden=!ready||incremental;
  changed.hidden=!ready||!incremental;
  feedback.hidden=!ready||!task;
  barsButton.hidden=!list||source.removed||!!list.fileIssue;
  const current=source?.lists.at(-1);
  const editable=list&&!list.archived&&list.id===current?.id;
  barsButton.textContent=editable?'复核旧进度条':'返回当前修订复核旧进度条';
  barsButton.disabled=!editable&&list?.id===current?.id;
  barsButton.onclick=()=>{
   if(!editable){revisionChoice.value='';return revisionChoice.onchange();}
   return reviewBars(source,list,conversion,chosen=>openAnalysis(null,chosen));
  };
  if(source?.recognition?.barReview&&editable){
   feedback.hidden=false;
   feedback.textContent=source.recognition.result?'旧条分析已完成，请打开「复核旧进度条」核对范围。':source.recognition.message;
  }
  if(!ready)return;
  const label=incremental?'重新识别变化组件':'组件分析';
  button.disabled=busy;
  button.textContent=(busy?'正在识别…':result?'核对识别结果':label)+(incremental?'（'+(task?.changes??changes).length+' 项）':'');
  if(!source.recognition?.barReview)feedback.textContent=busy?'已提交订阅分析，完成后可在这里核对结果。':result?'识别完成。请核对位置、大小和拆分信息，应用后将变更保存为新修订。':
   task?'识别未完成。'+task.message+' 请重新识别。':'';
  button.onclick=()=>openAnalysis(result);
  async function openAnalysis(result,chosen){
   const changes=chosen?chosen.map(({id})=>({id,englishName:list.rows.find(row=>row.id===id).englishName})):scope.changes;
   const incremental=!!changes;
   if(busy||editing)return;
   const submit=find('analysis-submit'),notice=find('analysis-notice'),preview=find('analysis-preview');
   const checkButton=find('analysis-check');
   checkButton.hidden=true;
   const again=find('analysis-again');
   again.hidden=!result;
   again.onclick=()=>openAnalysis(null);
   let canSubmitAnalysis=false;
   const selected=new Set((chosen?changes:task?.changes??changes??[]).map(row=>row.id));
   const selectedRows=()=>changes?.filter(row=>selected.has(row.id));
   const labelFor=({id})=>id+' '+list.rows.find(row=>row.id===id).name;
   refreshAnalysisSubmit=()=>{
    const {accountId,model}=analysisChoices.selection();
    if(active()&&!result)submit.disabled=!canSubmitAnalysis||!accountId||!model||incremental&&!selected.size;
   };
   find('analysis-title').textContent=chosen?'确认组件分析 · 复核旧进度条':result?'核对识别结果':label;
   find('analysis-target').textContent=source.name+' · 图版 '+source.id.slice(0,8)+' · '+(list?'修订 '+list.version:'首次分析');
   function describeSelection(){
    const names=selectedRows()?.map(labelFor).join('、');
    find('analysis-info').textContent=(incremental?names?'仅更新 '+names+'。其余组件保持原样。':'请勾选要重新识别的组件。':'识别整张图版的组件和文字。')+
     (result?'变更可撤销。':'将当前图版发送到 ChatGPT，使用订阅分析用量，生图 0 次。')+
     (scope.excluded?.length?' 已排除 '+scope.excluded.map(row=>row.name??row.englishName).join('、')+'。':'');
   }
   describeSelection();
   if(chosen)find('analysis-info').textContent+=' 仅参考底槽 '+chosen.map(c=>c.trackId).join('、')+'，保留底槽记录。';
   preview.replaceChildren();
   if(incremental&&!result)for(const row of changes){
    const option=document.createElement('label'),box=document.createElement('input');
    option.className='canvas-observation-member';
    box.type='checkbox';box.id='canvas-observation-analysis-member-'+row.id;box.checked=selected.has(row.id);
    box.onchange=()=>{
     if(box.checked)selected.add(row.id);else selected.delete(row.id);
     describeSelection();refreshAnalysisSubmit();
    };
    option.append(box,Object.assign(document.createElement('span'),{textContent:labelFor(row)}));preview.append(option);
   }
   analyze.hidden=incremental||!!result;
   const plugin=find('analysis-plugin');
   plugin.hidden=analyze.hidden;
   analyze.disabled=!analyze.hidden;
   plugin.textContent='正在核对聊天组件观察工具…';
   find('analysis-settings').hidden=!!result;
   const layer=find('analysis-layer'),exclude=find('analysis-exclude');
   find('analysis-range').hidden=!!result||incremental;
   layer.value=task?.target?.layer??list?.analysisTarget?.layer??'';
   exclude.value=(task?.target?.exclude??list?.analysisTarget?.exclude??[]).join('、');
   if(result){
    if(task.target)find('analysis-info').textContent+=' 范围 '+(task.target.layer||'整图')+'，排除 '+(task.target.exclude.join('、')||'无')+'。';
    if(task.workflow)find('analysis-target').textContent+=' · '+task.workflow.version+' · '+task.workflow.fingerprint.slice(0,12);
   }
   submit.disabled=!result;
   submit.textContent=result?'应用识别结果':'确认并开始识别';
   notice.textContent=result?'':'正在读取订阅设置…';
   if(!analysis.open)analysis.showModal();
   analysis.scrollTop=0;
   const active=()=>analysis.open&&submit.onclick===send;
   async function send(){
    if(submit.disabled||!active())return;
    submit.disabled=true;
    if(result){
     again.disabled=true;
     notice.textContent='正在保存新修订…';
     const saved=await applyEdit('change-members',{operation:'recognize',taskId:task.id,componentId:result.components[0].id});
     again.disabled=false;
     if(active()){
      if(saved)analysis.close();
      else{notice.textContent=status.textContent;submit.disabled=false;}
     }
     return;
    }
    canSubmitAnalysis=false;
    analysisChoices.setDisabled(true);
    notice.textContent='正在提交识别…';
    const {accountId,model,reasoningEffort}=analysisChoices.selection();
    try{
     const target=analysisRange();
     const canvas=chosen?{...scope,changes,barReview:chosen.map(c=>c.id)}:incremental?{...scope,changes:selectedRows()}:(target.layer||target.exclude.length)?{...scope,target}:scope;
     await api('/api/canvas/component-observation/recognize',{...projectPage(),canvas,operationId:crypto.randomUUID(),
      analysisAccountId:accountId,model,...(reasoningEffort?{reasoningEffort}:{})});
     if(active())cancelAnalysis();
     await reading;
     if(!root.hidden){shownRevision=null;await refresh();}
    }catch(error){if(active()){notice.textContent=error.message;canSubmitAnalysis=true;refreshAnalysisSubmit();}}
    finally{analysisChoices.setDisabled(false);}
   }
   submit.onclick=send;
   if(result){
    for(const row of result.components){
     const entry=document.createElement('section');
     const prior=incremental&&(list.observations.find(b=>b.componentId===row.id)??list.annotations?.find(b=>b.componentId===row.id));
     const detail=(title,item,box,art)=>{
      const cell=document.createElement('div');
      const header=document.createElement('strong');
      header.textContent=title+' · '+item.id+' '+item.name;
      cell.append(header);
      if(box?.referenceBBox)cell.append(observationCrop(source,box.referenceBBox,item.name,box===row?prior?.referenceBBox:row.referenceBBox));
      for(const line of [box?.referenceBBox?observationLabel(box.referenceBBox,conversion):'尚未定位',
       box?.referenceBBox&&observationLabel(box.referenceBBox),item.outputType+' · '+item.description,
       box?.includes&&'包含 '+box.includes,box?.excludes&&'排除 '+box.excludes,box?.evidence,...appearanceNotes(box),
       art.length&&'艺术字 '+art.map(a=>a.content).join('、')]){
       if(line)cell.append(Object.assign(document.createElement('p'),{textContent:line}));
      }
      entry.append(cell);
     };
     if(incremental)detail('原记录',list.rows.find(r=>r.id===row.id),
      prior,
      list.artworkTexts.filter(a=>a.componentId===row.id));
     detail('新识别',row,row,row.artworkTexts);
     preview.append(entry);
    }
    for(const item of result.ordinaryTexts)preview.append(Object.assign(document.createElement('p'),{
     textContent:['独立文字 '+item.content,textTypeLabels[item.classification],item.purpose,observationLabel(item.referenceBBox),
      ...observedTypography(item,conversion),item.evidence].filter(Boolean).join(' · ')}));
    return;
   }
   async function readSubscription(check){
    submit.disabled=true;
    checkButton.disabled=true;
    analysisChoices.setOptions();
    if(check)notice.textContent='正在检查当前账号的授权和模型目录…';
    try{
     const value=check?await api('/api/subscription/check',{}):await api('/api/subscription');
     if(!active())return;
     analysisChoices.setOptions(value.analysisOptions);
     const {model}=analysisChoices.selection();
     canSubmitAnalysis=!!value.analysis?.ready;
     refreshAnalysisSubmit();
     checkButton.hidden=canSubmitAnalysis||!['connected','expired'].includes(value.status);
     notice.textContent=value.status==='expired'?
      'LayerScene 的 ChatGPT 授权已过期。'+(check?'请在「更多 → ChatGPT 订阅」中重新授权所选账号。':'请先检查授权和模型。若仍过期，请在「更多 → ChatGPT 订阅」中重新授权所选账号。'):
      value.status!=='connected'?'请前往「更多 → ChatGPT 订阅」连接账号。'+value.message:
      !value.analysisOptions.models.length?'请检查当前账号的模型目录。':!model?'请选择可用的订阅模型。':value.usage?.message??'';
    }catch(error){if(active())notice.textContent=error.message;}
    finally{if(active())checkButton.disabled=false;}
   }
   checkButton.onclick=()=>readSubscription(true);
   async function checkObservation(){
    if(plugin.hidden)return;
    const status=await api('/api/canvas/plugin-compatibility').catch(()=>null);
    if(!active())return;
    plugin.textContent=status?.observation.message??'聊天组件观察工具待核对，请从「更多」重查叠境插件。';
    analyze.disabled=false;
   }
   await Promise.all([readSubscription(false),checkObservation()]);
  };
 }
 function analysisRange(){
  const layer=get('canvas-observation-analysis-layer'),exclude=get('canvas-observation-analysis-exclude');
  return {layer:layer.value.trim(),exclude:[...new Set(exclude.value.split(/[、，,]/).map(key=>key.trim()).filter(Boolean))]};
 }
 function renderReview(){
  const source=getSource(),list=getList(source),selected=query().get('componentId');
  const designSize=state.designSize??source,conversion=source&&{...sourceToCanvas(designSize,source),source,canvas:designSize};
  const displayed=assemblyList(list);
  const current=source?.lists.at(-1),selectedId=displayed?.rows.some(row=>row.id===selected)?selected:null;
  const sources=state.sources.map(item=>[item.id,`${labelVersion(item)??sourceKindLabels[item.kind]} · ${item.name}`]);
  if(sources.length&&(!state.defaultSourceId||source?.removed))sources.unshift(['','选择图片版本']);
  options(sourceChoice,sources,source?.id);

  options(revisionChoice,source?.lists.length?[['','当前修订'],...source.lists.toReversed().map(record=>[record.id,`修订 ${record.version}${record.id===current?.id?'（当前）':''}`])]:[],query().get('componentRevision'));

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
   get('canvas-observation-summary').textContent=`设计尺寸 ${designSize.width} × ${designSize.height} · 原图尺寸 ${source.width} × ${source.height} · 图版 ${source.id.slice(0,8)} · 查看版次与摘要`;
   get('canvas-observation-version-id').textContent='图片版次 · '+source.id;
   get('canvas-observation-source-sha').textContent='图片 SHA-256 · '+source.sha256;
   get('canvas-observation-list-sha').textContent=list?'清单 SHA-256 · '+list.listSha256:'';
   for(const [id,value,label] of [['copy-sha',source.sha256,'图片摘要'],['copy-list-sha',list?.listSha256,'清单摘要']]){
    const button=get('canvas-observation-'+id);
    button.hidden=!value;button.textContent='复制'+label;
    button.onclick=()=>{fallback.replaceChildren();return copyText(fallback,value,button,label);};
   }
  }
  analyze.hidden=true;

  analyze.textContent='复制组件分析指令';
  analyze.onclick=()=>{
   const range=analysisRange();
   const scope=range.layer||range.exclude.length?'prepare 时传 analysisTarget '+JSON.stringify(range)+'。':'';
   cancelAnalysis();
   copyStatus.textContent='请将指令提交到聊天，收到清单后可在这里核对。';
   setAddress({componentSource:source.id,componentRevision:list?.id,componentId:query().get('componentId')});
   return copyText(copyStatus,`@叠境 识别此图版的组件，并将清单登记到本工程页。${scope}先核对当前聊天实际提供的 layerscene_component_observation 及请求摘要、外观、范围、层序、实例、进度和文字样式参数，缺少所需字段时保留观察依据并提示更新插件。工程画布 ${address.href}`,analyze);
  };
  if(!source)status.textContent=sources.length?'请选择用于组件分析的图片版本。':'当前界面暂无可观察图片。';
  else if(source.removed)status.textContent=list?`图版已删除 · 只读查看历史清单第 ${list.version} 版和制作记录`:'图版已删除 · 当前没有登记的组件清单';
  else if(list?.fileIssue)status.textContent=`${list.fileIssue} · 只读查看清单第 ${list.version} 版。请核对原文件后重新打开。`;
  else if(!list)status.textContent='清单待登记 · 点击「组件分析」，使用 ChatGPT 订阅识别此图版。';
  else{
   const revision=list.archived?'归档清单':list.id===current.id?'当前清单':`历史清单 · 当前为第 ${current.version} 版，继续前请复核`;
   status.textContent=`清单第 ${list.version} 版 · ${list.rows.length} 项 · ${revision}`;
  }
  addressField.value=address.href;
  const editable=list&&!source.removed&&!list.fileIssue&&!list.archived&&list.id===current?.id;
  updateTools();
  const save=editable?(action,input)=>action==='confirm'?saveReview(source,list,action,input):applyEdit(action,input):null;
  confirmation.show(source,list,projectPage(),save);
  renderRecognition(source,list,conversion);
  get('canvas-observation-download').hidden=!list||!!list.fileIssue;
  function pick(id,from){
   if(editing)return;
   const previous=query().get('componentId');
   select(source,list,id);
   if(previous!==id)editor.show(source,displayed,id,save,designSize,conversion);
   if(from){
    const next=get('canvas-observation-'+(from.className==='canvas-observation-box'?'select-':'box-')+id);
    next?.focus({preventScroll:true});
    if(from.className==='canvas-observation-box')revealObservationRow(get('canvas-observation-rows'),get('canvas-observation-row-'+id));
   }
  }
  selectionUpdater=renderComponentObservation(observation,{source,list:displayed,componentId:selectedId,conversion,
   onSelect:pick,onRow:confirmation.checkbox,
   startDrag:editable?button=>editing?null:editor.startDrag(source,button):null,
   onImageError:()=>{status.textContent='源图暂时无法显示，请核对工程内的原图文件。';}});
  editor.show(source,displayed,selectedId,save,designSize,conversion);
  renderProduction(observation,source,list,productionRuns,reviewedMembers,imageVersion()||source?.removed||list?.fileIssue?null:assembly,save);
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
   if(hadPanel&&priorState?.defaultSourceId===state.defaultSourceId&&priorState.designSize?.width===state.designSize?.width&&
    priorState.designSize?.height===state.designSize?.height&&JSON.stringify(priorState.sources)===JSON.stringify(state.sources)&&
    JSON.stringify(priorState.historicalSource)===JSON.stringify(state.historicalSource))
    return refreshProduction();
   const nextSource=getSource(),latest=nextSource?.lists.at(-1);
   if(!editing&&!nextSource?.removed&&!query().has('canvasComponentBatchFrom')&&oldId&&previousList&&previousList.id===previousSource?.lists.at(-1)?.id&&latest&&previousList.id!==latest.id){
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
  get('canvas-observation-coordinates').value='design';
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
  inheritance.hide();
  if(barsDialog.open)barsDialog.close();
  if(dialog.open)dialog.close();
  if(analysis.open)analysis.close();
  identity.open=false;
  root.hidden=true;
  if(root.open)root.close();
  trigger.setAttribute('aria-expanded','false');
  reuseButton.hidden=true;reuseButton.onclick=null;onReviewScope();
  assembly?.setScope(null);
  productionScope=null;productionReading=null;productionRuns=[];reviewedMembers=[];restoration=null;
  showProgress([]);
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
 root.onkeydown=event=>{
  if(event.key==='Escape'){event.stopPropagation();return;}
  if(dialog.open||analysis.open||barsDialog.open||tools.hidden||event.isComposing||event.altKey)return;
  const key=event.key.toLowerCase(),modifier=event.ctrlKey||event.metaKey;
  const action=modifier&&key==='z'?(event.shiftKey?redo:undo):modifier&&key==='y'?redo:
   !modifier&&key==='delete'?remove:null;
  if(!action)return;
  event.stopPropagation();
  if(['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)||event.target.isContentEditable)return;
  event.preventDefault();
  if(event.repeat)return;
  if(editing&&action!==remove){queuedReplay=action===undo?'undo':'redo';return;}
  if(!action.disabled)return action.onclick();
 };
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
  poll:()=>editing||inheritance.busy()?undefined:refresh(),
  close:hide,
  returnToCanvas
 };
}
