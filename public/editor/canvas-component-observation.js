const sourceKindLabels={original:'原图','selected-visual':'已选用视觉稿',candidate:'视觉候选',revision:'返修稿'};
const textTypeLabels={fixed:'固定',variable:'可变',uncertain:'待核对'};
const productionLabels={pending:'待生成','in-progress':'制作中',qualified:'合格','needs-attention':'需处理'};
const artifactLabels={candidate:'待审候选','reviewed-candidate':'已审候选',rejected:'失败候选',intermediate:'备用中间图',qualified:'合格 PNG'};

function renderProduction(root,list,runs,assembly){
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
  const status=(value,reason)=>{
   const label=document.createElement('p');label.className='canvas-production-status';label.dataset.status=value;
   label.textContent=productionLabels[value];production.append(label);
   if(reason){const detail=document.createElement('p');detail.textContent=reason;production.append(detail);}
  };
  if(!entries.length)status('pending');
  for(const {run,member} of entries.toReversed()){
   status(run.authorityError?'needs-attention':member.status,run.authorityError??member.reason);
   const details=document.createElement('details'),summary=document.createElement('summary');
   summary.textContent='原制作记录';details.append(summary);
   const budget=document.createElement('p');
   budget.textContent=`已预留 ${run.summary.reserved_calls} / ${run.summary.call_limit} · 已记录返回 ${run.summary.call_evidence.recorded_return_receipts}`;
   details.append(budget);
   const ledger=document.createElement('p');ledger.textContent=run.contractPath;details.append(ledger);
   for(const stage of member.stages){
    const record=document.createElement('p');record.textContent=`${stage.phase} · ${stage.recordPath}`;
    details.append(record);
   }
   production.append(details);
   for(const artifact of member.artifacts){
    if(artifact.kind==='reviewed-candidate'&&member.artifacts.some(item=>item.sha256===artifact.sha256&&
     item.attemptId===artifact.attemptId&&['qualified','intermediate'].includes(item.kind)))continue;
    const preview=document.createElement('details'),label=document.createElement('summary'),image=document.createElement('img');
    label.textContent=run.authorityError&&artifact.kind==='qualified'?'原交付 PNG · 待核对':artifactLabels[artifact.kind];
    preview.append(label);
    if(artifact.reason){const reason=document.createElement('p');reason.textContent=artifact.reason;preview.append(reason);}
    image.alt=`${row.name} · ${label.textContent}`;image.loading='lazy';
    image.onerror=()=>{image.hidden=true;label.textContent=`${artifactLabels[artifact.kind]} · 文件待核对`;};
    image.setAttribute('src',artifact.imageUrl);
    const file=document.createElement('p');file.textContent=artifact.path;
    preview.append(image,file);production.append(preview);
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
  picture.style.width=`${source.width}px`;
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
  onRow?.(row,card,observation);
 }
 const area=([x1,y1,x2,y2])=>(x2-x1)*(y2-y1);
 for(const observation of [...list.observations,...(list.annotations??[])].sort((a,b)=>area(b.referenceBBox)-area(a.referenceBBox))){
  const {componentId:id,referenceBBox:[x1,y1,x2,y2]}=observation,row=list.rows.find(item=>item.id===id);
  const box=document.createElement('button');
  box.type='button';box.className='canvas-observation-box';box.textContent=id;
  if(onBox)box.id=root.id+'-box-'+id;
  if(observation.status==='pending')box.dataset.status='pending';
  box.setAttribute('aria-label',`${id} ${row.name}`);
  Object.assign(box.style,{left:`${100*x1/source.width}%`,top:`${100*y1/source.height}%`,
   width:`${100*(x2-x1)/source.width}%`,height:`${100*(y2-y1)/source.height}%`});
  box.onclick=()=>onSelect(id,box);
  boxes.append(box);buttons.get(id).box=box;
  onBox?.(observation,box);
 }
 for(const item of list.ordinaryTexts){
  const entry=document.createElement('li');entry.textContent=`${item.content}（${textTypeLabels[item.classification]}）`;ordinary.append(entry);
 }
 for(const item of list.artworkTexts){
  const entry=document.createElement('li');entry.textContent=`${item.content}（${item.componentId}）`;artwork.append(entry);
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

export const canvasObservationParams=['componentSource','componentRevision','componentId'];

export function initCanvasComponentObservation({address,api,visible,projectPage,assembly}){
 const get=id=>document.getElementById(id),root=get('canvas-component-review'),trigger=get('canvas-component-observations');
 const sourceChoice=get('canvas-observation-source'),revisionChoice=get('canvas-observation-revision');
 const status=get('canvas-observation-status'),listPath=get('canvas-observation-path'),addressField=get('canvas-observation-address');
 const close=get('canvas-observation-close'),copy=get('canvas-observation-copy'),refreshButton=get('canvas-production-refresh');
 const productionStatus=get('canvas-production-status'),observation=get('canvas-observation');
 let owner,state,reading,selectionUpdater,shownRevision;
 let productionScope,productionRuns=[],productionReading,productionUpdating=false;
 const query=()=>address.searchParams;
 const getSource=()=>state?.sources.find(source=>source.id===(query().get('componentSource')??state.defaultSourceId));
 const getList=source=>source?.lists.find(list=>list.id===query().get('componentRevision'))??source?.lists.at(-1);
 function setAddress(values){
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
 function options(element,entries,value){
  element.replaceChildren();
  for(const [id,label] of entries){
   const option=document.createElement('option');option.value=id;option.textContent=label;element.append(option);
  }
  element.value=value??'';
 }
 function refreshProduction(source=getSource(),list=getList(source)){
  const target=projectPage(),key=target&&source&&list?`${target.projectId}:${target.pageId}:${source.id}:${list.id}`:null;
  if(key!==productionScope){
   productionScope=key;productionRuns=[];productionReading=null;productionStatus.textContent='';
   refreshButton.disabled=true;
   assembly?.setScope(key?{...target,sourceVersionId:source.id,revisionId:list.id}:null);
   renderProduction(observation,list,productionRuns,assembly);
  }
  if(!key||root.hidden||productionReading)return productionReading;
  const input={...target,sourceVersionId:source.id,componentRevision:list.id};
  const read=api('/api/canvas/component-production/state?'+new URLSearchParams(input)).then(({runs})=>{
   if(key!==productionScope||root.hidden)return;
   if(JSON.stringify(runs)!==JSON.stringify(productionRuns)){
    productionRuns=runs;renderProduction(observation,list,runs,assembly);
   }
   refreshButton.disabled=productionUpdating||!runs.length;
  }).catch(error=>{if(key===productionScope&&!root.hidden)productionStatus.textContent=error.message;})
   .finally(()=>{if(productionReading===read)productionReading=null;});
  productionReading=read;return read;
 }
 function renderReview(){
  const source=getSource(),list=getList(source),selected=query().get('componentId');
  const current=source?.lists.at(-1),selectedId=list?.rows.some(row=>row.id===selected)?selected:null;
  const sources=state.sources.map(item=>[item.id,`${sourceKindLabels[item.kind]} · ${item.name}`]);
  if(sources.length&&!state.defaultSourceId)sources.unshift(['','选择图片版本']);
  options(sourceChoice,sources,source?.id);
  sourceChoice.disabled=!state.sources.length;
  options(revisionChoice,source?.lists.length?[['','当前修订'],...source.lists.toReversed().map(record=>[record.id,`修订 ${record.version}${record.id===current?.id?'（当前）':''}`])]:[],query().get('componentRevision'));
  revisionChoice.disabled=!source?.lists.length;
  listPath.textContent=list?.filePath??'';
  status.textContent=source?(list?(list.rows.length?'':'这份组件清单没有独立制作项。'):'在聊天中使用组件分析，登记后会在此显示。'):
   sources.length?'请选择用于组件分析的图片版本。':'当前界面暂无可观察图片。';
  addressField.value=address.href;
  selectionUpdater=renderComponentObservation(observation,{source,list,componentId:selectedId,
   onSelect:id=>select(source,list,id),onImageError:()=>{status.textContent='源图暂时无法显示，请核对工程内的原图文件。';}});
  renderProduction(observation,list,productionRuns,assembly);
  return refreshProduction(source,list);
 }
 function refresh(){
  const target=projectPage();
  if(!visible()||root.hidden||!target||reading)return reading;
  const key=owner,params=new URLSearchParams(target);
  if(shownRevision!==null&&shownRevision!==undefined)params.set('projectRevision',shownRevision);
  const read=api('/api/canvas/component-observation/state?'+params).then(value=>{
   if(key!==owner||root.hidden)return;
   if(value.unchanged)return refreshProduction();
   const previousSource=getSource(),previousList=getList(previousSource),oldId=query().get('componentId');
   state=value;shownRevision=value.projectRevision;
   const nextSource=getSource(),latest=nextSource?.lists.at(-1);
   if(!query().has('canvasComponentBatchFrom')&&oldId&&previousList&&previousList.id===previousSource?.lists.at(-1)?.id&&latest&&previousList.id!==latest.id){
    const old=previousList.rows.find(row=>row.id===oldId);
    const next=old&&latest.rows.find(row=>row.englishName===old.englishName);
    setAddress({componentSource:nextSource.id,componentRevision:next?latest.id:null,componentId:next?.id});
   }
   const missingSource=query().has('componentSource')&&!nextSource,revision=query().get('componentRevision');
   const missingRevision=revision&&nextSource&&!nextSource.lists.some(list=>list.id===revision);
   if(missingSource)setAddress({});
   else if(missingRevision)setAddress({componentSource:nextSource.id});
   const production=renderReview();
   if(missingSource)status.textContent='原定位的历史图片版本已不可用，请重新选择。';
   else if(missingRevision)status.textContent='原定位的清单修订已不可用，现显示所选图片的当前清单。';
   return production;
  }).catch(error=>{if(key===owner&&!root.hidden)status.textContent=error.message;})
   .finally(()=>{if(reading===read)reading=null;});
  reading=read;return read;
 }
 function open(){
  root.hidden=false;trigger.setAttribute('aria-expanded','true');shownRevision=null;
  trigger.focus();status.textContent='正在读取图片版本与组件清单…';return refresh();
 }
 function hide(){
  root.hidden=true;trigger.setAttribute('aria-expanded','false');
  assembly?.setScope(null);
  productionScope=null;productionReading=null;productionRuns=[];
 }
 trigger.onclick=()=>root.hidden?open():(hide(),trigger.focus());
 close.onclick=()=>{hide();trigger.focus();};
 sourceChoice.onchange=()=>{
  setAddress({componentSource:sourceChoice.value});renderReview();
 };
 revisionChoice.onchange=()=>{
  setAddress({componentSource:sourceChoice.value,componentRevision:revisionChoice.value});renderReview();
 };
 refreshButton.onclick=async()=>{
  const key=productionScope,runs=productionRuns;
  productionUpdating=true;refreshButton.disabled=true;productionStatus.textContent='正在核对原制作记录…';
  try{
   await productionReading;
   for(const {requestId} of runs)await api('/api/canvas/component-production/sync',{requestId});
   await refreshProduction();
   if(key===productionScope)productionStatus.textContent='';
  }catch(error){if(key===productionScope)productionStatus.textContent=error.message;}
  finally{productionUpdating=false;refreshButton.disabled=!productionRuns.length;}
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
  openAt(sourceVersionId,revisionId,componentId){
   setAddress({componentSource:sourceVersionId,componentRevision:revisionId,componentId});
   return open();
  },
  render(){
   const target=visible()&&projectPage();
   trigger.hidden=!target;
   const key=target?`${target.projectId}:${target.pageId}`:null;
   if(key===owner)return;
   owner=key;state=null;reading=null;hide();
   if(target&&query().has('componentSource'))void open();
  },
  poll:refresh,
  close:hide
 };
}
