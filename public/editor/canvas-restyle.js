import {visualPageState,visualVersionNumber} from './page-state.js';

export function initCanvasRestyleCandidates({root,api,getTarget,acceptProject,onPreview,onLegacy}){
 const refresh=root.querySelector('#canvas-restyle-refresh'),feedback=root.querySelector('#canvas-restyle-feedback');
 const gallery=root.querySelector('#canvas-restyle-candidates');
 const statusLabels={pending:'准备中',prompt_ready:'提示词就绪',generating:'等待原调用结果',submitted:'等待原调用结果',returned:'候选待审',
  reviewed:'候选已审查',components_pending:'等待组件记录或正式晋级',accepted:'正式视觉稿',needs_repair:'需返修',blocked:'受阻',
  failed:'原调用失败',unrecoverable:'原调用结果待核对',historical:'历史候选'};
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
  root.hidden=false;
  const {project,page}=target,key=`${project.id}:${page.id}`,state=visualPageState(project,page.id);
  const requests=(state.canvasRestyleRequests??[]).filter(request=>request.pageId===page.id);
  const candidates=state.candidates.filter(candidate=>!project.visualSourceTrash?.includes(candidate.id));
  if(key!==scope){scope=key;root.open=!!requests.length;feedback.textContent='';fingerprint='';}
  const signature=JSON.stringify([state.selection?.candidateId,requests,candidates]);
  if(signature===fingerprint)return;
  fingerprint=signature;
  const summaries=requests.map(request=>{
   const title=`${request.stem} · ${statusLabels[request.status]??request.status}`;
   return element('p',request.reason?`${title} · ${request.reason}`:title);
  });
  const cards=candidates.map(candidate=>{
   const article=element('article'),title=`视觉稿 ${visualVersionNumber(state.candidates,candidate.id)}`;
   const loaded=candidate.id===state.selection?.candidateId;
   const status=loaded?'已采用':candidate.skill?statusLabels[candidate.skillStatus]??candidate.skillStatus:'既有视觉稿';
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
