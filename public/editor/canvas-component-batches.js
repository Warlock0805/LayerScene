import {createCanvasBatchExportView} from './canvas-batch-export.js';
import {createCanvasBatchLayoutView} from './canvas-batch-layout.js';
import {createComponentProgress,projectedCanvasProgress} from './component-production-progress.js';

const canvasComponentBatchBase='/api/canvas/component-batches';
const batchComponentStatuses={
 reused:'复用同页', 'needs-analysis':'待分析', 'needs-attention':'需处理', empty:'清单无独立制作项',
 ready:'清单已登记 · 待确认制作', 'awaiting-registration':'待登记原目录',
 pending:'待生成', 'in-progress':'制作中', qualified:'全部合格'
};
const batchComponentSourceKinds={original:'原图','selected-visual':'已选用视觉稿',candidate:'视觉候选',revision:'返修稿'};
const batchComponentArtifacts={candidate:'待审候选','reviewed-candidate':'已审候选',rejected:'失败候选',
 intermediate:'备用中间图',qualified:'合格 PNG'};

export function initCanvasComponentBatches({address,api,onPage,applyLayout,onApplied,getExportRevision,onSaved,fontAvailable}){
 const $=selector=>document.querySelector(selector);
 const root=$('#canvas-component-batches'),heading=$('#canvas-component-batches-title'),items=$('#canvas-component-batch-items');
 const feedback=$('#canvas-component-batch-feedback'),approval=$('#canvas-component-batch-approval');
 const close=$('#canvas-component-batches-close'),refresh=$('#canvas-component-batches-refresh'),back=$('#canvas-component-batch-list');
 const behind=[$('header'),$('#home'),$('#editor'),$('#workflow-panel')];
 let active,returnFocus,busy=false;
 let watched=[],watchTimer;
 function element(parent,tag,text){
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  parent.append(node);
  return node;
 }
 function button(parent,id,label,action){
  const node=element(parent,'button',label);
  node.id=id;node.type='button';node.onclick=action;return node;
 }
 const layout=createCanvasBatchLayoutView({api,root,items,feedback,element,button,withBusy,applyLayout,onApplied,
  openPage:(member,componentId)=>openPage({...member,source:member.sourceVersionId&&{id:member.sourceVersionId}},member.revisionId,componentId),
  refresh:()=>load(false)});
 const exports=createCanvasBatchExportView({root,items,prefix:'canvas-component-batch',address,api,
  getExportRevision,onSaved,fontAvailable,isBusy:()=>busy,setBusy,
  onSelect:(_projectId,pageId)=>openPage({pageId})});
 function updateAddress(batchId){
  if(batchId)address.searchParams.set('canvasComponentBatch',batchId);
  else address.searchParams.delete('canvasComponentBatch');
  history.replaceState(null,'',address.href);
 }
 function hide(restoreFocus=true){
  stopWatching();
  active=null;root.hidden=true;updateAddress();
  for(const node of behind)node.inert=false;
  if(restoreFocus)(returnFocus?.isConnected?returnFocus:$('#canvas-component-batches-button')).focus();
 }
 close.onclick=()=>hide();
 root.onkeydown=event=>{
  if(event.key==='Escape'){
   event.preventDefault();event.stopPropagation();
   if(!busy){if(layout.isPreview())layout.returnToOverview();else hide();}
  }
  if(event.key==='Tab'){
   const usable=node=>!node.disabled&&!node.hidden&&(node===root||!node.parentElement||usable(node.parentElement));
   const controls=[];
   function visit(parent){
    for(const node of parent.children){
     if(!usable(node))continue;
     if(['BUTTON','INPUT','A','SUMMARY'].includes(node.tagName))controls.push(node);
     if(node.tagName!=='DETAILS'||node.open)visit(node);
    }
   }
   visit(root);
   const first=controls[0],last=controls.at(-1);
   if(event.shiftKey&&document.activeElement===first||!event.shiftKey&&document.activeElement===last){
    event.preventDefault();(event.shiftKey?last:first)?.focus();
   }
  }
 };
 function renderList(result){
  heading.textContent='组件批次';
  back.hidden=true;refresh.textContent='刷新列表';approval.textContent='';
  exports.setBatch(null);items.replaceChildren();
  if(!result.batches.length)element(items,'li','从聊天按一批已导入的图片或明确选定的界面发起组件分析。');
  for(const member of result.batches){
   const row=element(items,'li');
   button(row,'canvas-component-batch-open-'+member.batchId,member.names.join('、'),()=>open(result.projectId,member.batchId));
  }
 }
 async function openPage(member,revisionId,componentId){
  if(busy)return;
  try{
   const {projectId,batchId}=active;
   if(await onPage({projectId,pageId:member.pageId,sourceVersionId:member.source?.id,revisionId,componentId,batchId})){
    hide(false);
    (componentId?$('#canvas-observation-row-'+componentId)?.querySelector('button'):member.source?$('#canvas-component-observations'):$('#fit-button'))?.focus();
   }
  }catch(error){feedback.textContent=error.message;}
 }
 function renderRun(parent,member,run){
  const runInfo=element(parent,'details');
  element(runInfo,'summary','原制作范围与记录');
  element(runInfo,'p',`修订 ${run.target.listVersion} · 路线 ${run.route}`);
  element(runInfo,'p',`已预留 ${run.summary.reserved_calls} / ${run.summary.call_limit} · 实际调用 ${run.summary.actual_calls??'待核对'}`);
  for(const [phase,limit] of Object.entries(run.summary.phase_call_limits??{}))element(runInfo,'p',`${phase} 上限 ${limit}`);
  if(run.summary.stop_reason)element(runInfo,'p',`原停止原因 ${run.summary.stop_reason}`);
  if(run.summary.next_action)element(runInfo,'p',`原下一步 ${run.summary.next_action}`);
  element(runInfo,'p',run.summary.workflow_ended?'原执行期已结束':run.summary.can_finish?'原执行期可以结束':'原执行期仍有待处理项');
  element(runInfo,'p',run.contractPath);
  if(run.authorityError)element(runInfo,'p',run.authorityError);
  for(const item of run.members){
   const card=element(parent,'div');
   button(card,'canvas-component-batch-card-'+member.id+'-'+item.componentId,`${item.componentId} ${item.row.name} · ${run.authorityError?'需核对':item.status==='qualified'?'合格':batchComponentStatuses[item.status]}`,
    ()=>openPage(member,run.target.revisionId,item.componentId));
   if(item.reason)element(card,'p',item.reason);
   for(const artifact of item.artifacts){
    const line=element(card,'p');
    const label=run.authorityError&&artifact.kind==='qualified'?'原交付 PNG · 待核对':batchComponentArtifacts[artifact.kind];
    const link=element(line,'a',label);
    link.href=artifact.imageUrl;link.target='_blank';link.rel='noopener';
    element(line,'span',artifact.path);
    if(artifact.reason)element(card,'p',artifact.reason);
   }
  }
 }
 function stopWatching(){
  watched=[];clearTimeout(watchTimer);
 }
 function attachRun(row,member,status,run){
  const progress=element(row,'div'),cards=element(row,'div');
  const show=createComponentProgress(progress,requestId=>api('/api/canvas/component-production/usage?'+new URLSearchParams({requestId})));
  let rendered;
  function update(next){
   show([projectedCanvasProgress(next)]);
   const signature=JSON.stringify(next);
   if(rendered===signature||cards.contains(document.activeElement)||cards.querySelector('details')?.open)return;
   if(rendered){
    const attention=next.authorityError||next.members.some(m=>m.status==='needs-attention');
    const state=attention?'needs-attention':next.members.every(m=>m.status==='qualified')?'qualified':
     next.members.some(m=>m.status==='in-progress')?'in-progress':'pending';
    status.textContent=batchComponentStatuses[state];
   }
   rendered=signature;
   cards.replaceChildren();
   renderRun(cards,member,next);
  }
  update(run);
  const {projectId,pageId,sourceVersionId,revisionId}=run.target;
  const query=new URLSearchParams({projectId,pageId,sourceVersionId,componentRevision:revisionId});
  watched.push(async()=>{
   const result=await api('/api/canvas/component-production/state?'+query);
   const next=result.runs.find(r=>r.requestId===run.requestId);
   if(next&&row.isConnected&&!busy)update(next);
  });
 }
 async function pollRuns(queue){
  if(queue!==watched||root.hidden||!queue.length)return;
  if(!document.hidden&&!busy&&!layout.isPreview()){
   const pending=queue.splice(0,2);
   queue.push(...pending);
   await Promise.allSettled(pending.map(check=>check()));
  }
  if(queue===watched)watchTimer=setTimeout(()=>pollRuns(queue),3500);
 }
 function renderSeries(row,member){
  const {list,componentCount,seriesIndex}=member;
  if(seriesIndex===undefined||!list)return;
  const details=element(row,'details');
  details.id='canvas-component-series-'+member.id;
  const order=seriesIndex?'系列第 '+(seriesIndex+1)+' 图':'基准图';
  const counts=list.rows.length+' 行 · '+(componentCount===undefined?'件数待校验':componentCount+' 件');
  const entries=list.seriesReview??[];
  const labels={new:'新增',changed:'状态变化',shared:'共用'};
  const totals=Object.keys(labels).map(kind=>labels[kind]+' '+entries.filter(e=>e.kind===kind).length);
  element(details,'summary',[order,counts,...(entries.length?totals:[])].join(' · '));
  for(const [index,entry] of entries.entries()){
   const {componentId,source,kind,englishName,subject,color,material,fixedText,decoration,state}=entry;
   const observation=kind==='shared'?entry:list.observations.find(o=>o.componentId===componentId);
   const reference=source?' · 来源 '+source.name+' '+source.componentId:'';
   element(details,'p',labels[kind]+' · '+englishName+reference+' · '+[subject,color,material,'固定画面文字 '+fixedText,decoration,state].join('、'));
   if(observation){
    element(details,'p','本图位置 '+[observation.referenceBBox,...(observation.repeatBoxes??[])].map(box=>'['+box.join(',')+']').join('、'));
    if(observation.question)element(details,'p','待核对 · '+observation.question);
   }
   if(source)button(details,'canvas-component-series-source-'+member.id+'-'+index,'查看来源 '+source.name+' '+source.componentId,
    ()=>openPage({pageId:source.pageId,source:{id:source.sourceVersionId}},source.revisionId,source.componentId));
  }
 }
 function renderBatch(batch){
  stopWatching();
  heading.textContent='批量组件总览';back.hidden=false;refresh.textContent='核对原批次';
  approval.textContent=batch.approval?`原整批确认 ${batch.approval.confirmation_id} · ${batch.approval.batch_size} 份清单 · ${batch.approval.evidence_ref}`:
   '在聊天中按原 skill 核对清单、路线和额度并确认制作。';
  if(batch.workflow)approval.textContent+=' · '+batch.workflow.version+' · '+(batch.seriesValidated?'逐图与系列校验通过':batch.analysisIssue??'待核对系列清单');
  exports.setBatch({projectId:batch.projectId,operationId:batch.batchId,batchKind:'component'});
  const work=new Map(batch.workItems.map(member=>[member.id,member]));
  items.replaceChildren();
  for(const member of batch.items){
   const row=element(items,'li');
   element(row,'strong',member.name);
   const status=element(row,'span',batchComponentStatuses[member.status]);
   exports.renderPage(row,member);
   if(member.status==='reused'){
    const original=work.get(member.workItemId);
    if(original?.source){
     element(row,'p',`与 ${original.name} 共用 ${original.source.name} · ${batchComponentStatuses[original.status]}`);
     button(row,'canvas-component-batch-page-'+member.id,'查看共用界面',()=>openPage(original,original.list?.id));
    }else if(original?.reason)element(row,'p',original.reason);
    continue;
   }
   if(member.reason)element(row,'p',member.reason);
   if(member.analysisIssue&&member.analysisIssue!==member.reason)element(row,'p',member.analysisIssue);
   if(member.importPath&&member.importPath!==member.filePath)element(row,'p',member.importPath);
   if(member.source){
    element(row,'p',`${batchComponentSourceKinds[member.source.kind]} · ${member.source.name} · ${member.source.width} × ${member.source.height}`);
    element(row,'p',member.filePath);
    if(member.list){
     const {version,rows,observations,filePath}=member.list;
     element(row,'p',`清单修订 ${version} · ${rows.length} 行 · 已观察 ${observations.length} 件 · ${filePath}`);
     renderSeries(row,member);
    }
   }
   if(member.pageId)button(row,'canvas-component-batch-page-'+member.id,member.source?'查看源图与清单':'打开界面',()=>openPage(member,member.list?.id));
   layout.renderRow(row,member.id);
   if(member.list&&!member.runs.length){
    for(const item of member.list.rows){
     const observed=member.list.observations.some(observation=>observation.componentId===item.id);
     button(row,'canvas-component-batch-card-'+member.id+'-'+item.id,`${item.id} ${item.name}${observed?'':' · 位置待补充'}`,
      ()=>openPage(member,member.list.id,item.id));
    }
   }
   if(member.outputDirectory&&!member.runs.length)element(row,'p',member.outputDirectory);
   for(const run of member.runs)attachRun(row,member,status,run);
  }
  const queue=watched;
  if(queue.length)watchTimer=setTimeout(()=>pollRuns(queue),3500);
  exports.render();
 }
 function setBusy(value){
  busy=value;root.setAttribute('aria-busy',String(value));
  for(const node of [...root.querySelectorAll('button'),...root.querySelectorAll('input')])node.disabled=value;
  layout.sync(value);exports.refreshExportControls();
 }
 async function withBusy(action){
  if(busy)return;
  setBusy(true);feedback.textContent='';
  try{await action();}catch(error){feedback.textContent=error.message;}
  finally{setBusy(false);}
 }
 async function load(sync){
  const request=active;
  feedback.textContent=sync?'正在核对原制作记录…':'正在读取组件批次…';
  const result=sync?await api(canvasComponentBatchBase+'/sync',request):
   await api(canvasComponentBatchBase+'/state?'+new URLSearchParams(request));
  if(!request.batchId){renderList(result);feedback.textContent='';return;}
  let layoutData,message='';
  try{
   layoutData=await layout.load(request);
  }catch(error){message=error.message;}
  layout.setBatch(request,layoutData);renderBatch(result);feedback.textContent=message;
 }
 back.onclick=()=>open(active.projectId);
 refresh.onclick=()=>withBusy(()=>load(!!active?.batchId));
 async function open(projectId,batchId){
  if(busy)return;
  stopWatching();
  if(root.hidden)returnFocus=document.activeElement;
  active=batchId?{projectId,batchId}:{projectId};
  layout.setBatch(active);exports.setBatch(null);
  root.hidden=false;updateAddress(batchId);
  for(const node of behind)node.inert=true;
  heading.textContent=batchId?'批量组件总览':'组件批次';items.replaceChildren();approval.textContent='';
  back.hidden=!batchId;close.focus();
  await withBusy(()=>load(false));
  close.focus();
 }
 return {open};
}
