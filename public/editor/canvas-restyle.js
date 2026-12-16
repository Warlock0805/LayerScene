import {visualPageState,visualVersionNumber,isVisualCandidateRemoved} from './page-state.js';

const pageKinds={loading:'加载页',full_screen_base:'完整底图',shared_frame_page:'共用框架页',same_family_variant:'状态变体',modal_panel:'弹窗',floating_reward_overlay:'奖励浮层',guide_overlay:'引导浮层'};
const canvasRestyleStatusLabels={cancelled:'已取消',pending:'准备中',prompt_ready:'提示词就绪',generating:'等待原调用结果',submitted:'等待原调用结果',returned:'候选待审',
  reviewed:'候选已审查',components_pending:'等待组件记录或正式晋级',accepted:'正式视觉稿',needs_repair:'需返修',blocked:'受阻',
  failed:'原调用失败',unrecoverable:'原调用结果待核对',historical:'历史候选',needs_review:'需核对证据',rejected:'已驳回'};

export function initCanvasRestyleCandidates({root,api,getTarget,acceptProject,onPreview,onLegacy,onBatch}){
 const refresh=root.querySelector('#canvas-restyle-refresh'),feedback=root.querySelector('#canvas-restyle-feedback');
 const gallery=root.querySelector('#canvas-restyle-candidates');
 let scope='',fingerprint='',busy=false;
 const element=(tag,label)=>{const node=document.createElement(tag);if(label)node.textContent=label;return node;};
 const current=target=>{const active=getTarget();return active?.project?.id===target.project.id&&active.page.id===target.page.id;};
 async function action(target,submit,success){
  if(busy)return;
  busy=true;refresh.disabled=true;feedback.textContent='正在核对原请求…';
  try{const project=await submit();if(current(target)){acceptProject(project);render();feedback.textContent=success;}}
  catch(error){if(current(target))feedback.textContent=error.message;}
  finally{busy=false;refresh.disabled=false;}
 }
 refresh.onclick=()=>{
  const target=getTarget();
  if(target)return action(target,()=>api(`/api/projects/${target.project.id}`),'已刷新当前界面的换风格候选。');
 };
 function render(){
  const target=getTarget();
  if(!target){root.hidden=true;return;}
  const {project,page}=target,key=`${project.id}:${page.id}`,state=visualPageState(project,page.id);
  const requests=(state.canvasRestyleRequests??[]).filter(request=>request.pageId===page.id);
  const candidates=state.candidates.filter(candidate=>!isVisualCandidateRemoved(project,page,candidate.id));
  root.hidden=!requests.length&&!candidates.some(candidate=>candidate.skill);
  if(key!==scope){scope=key;root.open=!!requests.length;feedback.textContent='';fingerprint='';}
  const signature=JSON.stringify([state.selection?.candidateId,requests,candidates]);
  if(signature===fingerprint)return;
  fingerprint=signature;
  const batches=new Set();
  const summaries=requests.flatMap(request=>{
   const title=`${request.stem} · ${canvasRestyleStatusLabels[request.status]??request.status}`;
   const summary=element('p',[title,request.reason,request.workflow?.version,
    request.budget&&`本页剩余 ${request.budget.remaining} 次`].filter(Boolean).join(' · '));
   if(!request.batchId||batches.has(request.batchId))return [summary];
   batches.add(request.batchId);
   const button=element('button','查看原换风格批次');button.type='button';button.id=`canvas-restyle-batch-link-${request.batchId}`;
   button.onclick=()=>onBatch(request.batchId);
   return [summary,button];
  });
  const cards=candidates.map(candidate=>{
   const article=element('article'),title=`视觉稿 ${visualVersionNumber(state.candidates,candidate.id)}`;
   const loaded=candidate.id===state.selection?.candidateId;
   const status=loaded?'已采用':candidate.skill?canvasRestyleStatusLabels[candidate.skillStatus]??candidate.skillStatus:'既有视觉稿';
   article.append(element('p',`${title} · ${status}`));
   if(candidate.reason)article.append(element('p',candidate.reason));
   const url=`/api/projects/${project.id}/visual-original-images/${candidate.id}`;
   const preview=element('button','查看视觉稿');preview.type='button';preview.id=`canvas-restyle-preview-${candidate.id}`;
   preview.onclick=()=>onPreview({name:title,filePath:candidate.sourceFilePath??candidate.file,imageUrl:url});
   article.append(preview);
   const select=element('button',loaded?'已采用为视觉依据':candidate.skill?'采用为视觉依据':'在界面设计中选用');
   select.type='button';select.id=`canvas-restyle-select-${candidate.id}`;
   select.disabled=loaded||!!candidate.skill&&candidate.skillStatus!=='accepted';
   select.onclick=()=>candidate.skill?action(target,()=>api('/api/canvas/restyle/adopt',{
    projectId:project.id,pageId:page.id,candidateId:candidate.id,expectedSelectionId:state.selection?.candidateId??null,
   }),'已采用，可从组件分析入口使用这张视觉稿。'):onLegacy(candidate.id);
   article.append(select);
   return article;
  });
  gallery.replaceChildren(...(summaries.length||cards.length?[...summaries,...cards]:[element('p','暂无换风格候选。')]));
 }
 return {render};
}

export function initCanvasRestyleBatch({address,api,onPreview,onPage,onSynced}){
 const $=selector=>document.querySelector(selector);
 const root=$('#canvas-restyle-batch'),summary=$('#canvas-restyle-batch-summary'),scope=$('#canvas-restyle-batch-scope');
 const list=$('#canvas-restyle-batch-items'),feedback=$('#canvas-restyle-batch-feedback');
 const closeButton=$('#canvas-restyle-batch-close'),refresh=$('#canvas-restyle-batch-refresh');
 const behind=[document.querySelector('header'),$('#home'),$('#editor'),$('#workflow-panel')];
 const markBehind=value=>{for(const element of behind)element.inert=value;};
 let active=null,returnFocus=null,busy=false;
 function close(focusCanvas=false){
  root.hidden=true;active=null;markBehind(false);
  address.searchParams.delete('canvasRestyleBatch');history.replaceState(null,'',address.href);
  (focusCanvas?$('#fit-button'):returnFocus?.isConnected&&returnFocus!==document.body?returnFocus:$('#editor').hidden?$('.brand'):$('#fit-button')).focus();
  returnFocus=null;
 }
 closeButton.onclick=()=>close();
 root.onkeydown=event=>{
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!busy)close();}
  if(event.key==='Tab'){
   const controls=[closeButton,...list.querySelectorAll('button'),refresh].filter(control=>!control.disabled);
   if(event.shiftKey&&document.activeElement===controls[0]||!event.shiftKey&&document.activeElement===controls.at(-1)){
    event.preventDefault();(event.shiftKey?controls.at(-1):controls[0])?.focus();
   }
  }
 };
 function node(parent,tag,value){
  const element=document.createElement(tag);element.textContent=value;parent.append(element);return element;
 }
 function render(batch){
  scope.textContent=[batch.scope.recursive?'包含子目录':'当前目录',batch.scope.directory,
   `风格参考 ${batch.styleReferencePath}`,batch.workflow&&`换风格工作流 ${batch.workflow.version} · ${batch.workflow.fingerprint.slice(0,12)}`]
   .filter(Boolean).join(' · ');
  const count=(...statuses)=>batch.workItems.filter(item=>statuses.includes(item.status)).length;
  summary.textContent=`${batch.items.length} 个来源 · ${batch.workItems.length} 个制作目标 · 正式稿 ${count('accepted')} · 候选待审 ${count('returned','components_pending')}`;
  feedback.textContent=[batch.workflowIssue,batch.duplicateCalls.length?'原清单中有重复来源已登记调用，请在原 skill 核对调用记录。':''].filter(Boolean).join(' ');
  list.replaceChildren();
  for(const [index,item] of batch.items.entries()){
   const row=document.createElement('li');
   node(row,'strong',item.stem);
   const state=[canvasRestyleStatusLabels[item.status]??item.status,item.waitingFor.length?'等待底图 '+item.waitingFor.join('、'):null,
    item.workStem&&item.stem!==item.workStem?'复用 '+item.workStem:null,item.reason].filter(Boolean).join(' · ');
   node(row,'p',state);
   node(row,'p',item.sourcePath);
   if(item.kind||item.family)node(row,'p',[pageKinds[item.kind]??item.kind,item.family&&'界面族 '+item.family,
    item.baseStem&&'底图 '+item.baseStem].filter(Boolean).join(' · '));
   for(const [position,candidate] of item.candidates.entries()){
    const title=canvasRestyleStatusLabels[candidate.status]??candidate.status,adopted=candidate.id===item.selectedCandidateId;
    node(row,'p',`${title}${adopted?' · 已采用':''} · ${candidate.sourceFilePath}`);
    if(candidate.reason&&candidate.reason!==item.reason)node(row,'p',candidate.reason);
    const button=node(row,'button',candidate.status==='accepted'?'查看正式稿':`查看候选 ${position+1}`);
    button.type='button';button.id=`canvas-restyle-batch-preview-${index}-${position}`;
    button.onclick=()=>{
     root.hidden=true;
     return onPreview({name:`${item.stem} · ${title}`,filePath:candidate.sourceFilePath,imageUrl:candidate.imageUrl},()=>{
      root.hidden=false;markBehind(true);button.focus();
     });
    };
   }
   for(const call of item.calls){
    if(call.reason&&call.reason!==item.reason&&!item.candidates.some(candidate=>candidate.reason===call.reason))node(row,'p',call.reason);
   }
   if(item.pageAvailable){
    const button=node(row,'button',`打开界面 ${item.pageName}`);
    button.type='button';button.id=`canvas-restyle-batch-page-${index}`;
    button.onclick=async()=>{
     try{if(await onPage(batch.projectId,item.pageId))close(true);}
     catch(error){feedback.textContent=error.message;}
    };
   }else if(item.pageId)node(row,'p','原工程界面当前不可用');
   list.append(row);
  }
 }
 async function sync(){
  if(!active||busy)return;
  busy=true;closeButton.disabled=refresh.disabled=true;list.inert=true;
  feedback.textContent='正在核对原制作记录…';
  try{
   const batch=await api('/api/canvas/restyle/batches/sync',{batchId:active});
   await onSynced(batch);
   render(batch);
  }catch(error){feedback.textContent=error.message;}
  finally{busy=false;closeButton.disabled=refresh.disabled=false;list.inert=false;closeButton.focus();}
 }
 refresh.onclick=sync;
 function open(batchId){
  if(busy)return;
  if(root.hidden)returnFocus=document.activeElement;
  active=batchId;root.hidden=false;markBehind(true);
  address.searchParams.set('canvasRestyleBatch',batchId);history.replaceState(null,'',address.href);
  scope.textContent=summary.textContent='';list.replaceChildren();
  closeButton.focus();
  return sync();
 }
 return {open};
}
