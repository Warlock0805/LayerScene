import {layerReviewSource} from './page-state.js';
import {renderPagePreview} from './export-panel.js';

export function initLayerLayoutReview({api,getProject,getPage,onSaved,canOpen}){
 const find=id=>document.querySelector('#layer-layout-'+id);
 const trigger=find('review'),dialog=find('dialog'),status=find('status'),details=find('details'),images=find('images');
 const revisionSource=find('revision'),skippedItems=find('skipped');
 const apply=find('apply'),cancel=find('cancel'),source=find('source');
 let session=0,saving=false,request;
 const candidates=()=>getProject().visualDrafts?.candidates?.filter(c=>c.pageId===getPage().id&&
  c.canvasReview?.status==='failed'&&layerReviewSource(getProject(),getPage(),c.id)).reverse()??[];
 const active=turn=>session===turn&&dialog.open;
 const valid=()=>request&&getProject()?.id===request.projectId&&getPage()?.id===request.pageId&&getProject().revision===request.input.revision;
 function picture(title,png){
  const box=document.createElement('figure'),caption=document.createElement('figcaption'),image=document.createElement('img');
  caption.textContent=title;image.alt=title;image.src='data:image/png;base64,'+png;
  box.append(caption,image);images.append(box);
 }
 async function preview(revisionId){
  const turn=++session,projectId=getProject().id,pageId=getPage().id;
  const path='/api/projects/'+projectId+'/pages/'+pageId+'/layer-layout-review';
  const input={revision:getProject().revision,candidateId:source.value};
  if(revisionId!==undefined)input.revisionCandidateId=revisionId;
  skippedItems.replaceChildren();skippedItems.parentElement.hidden=true;
  request=null;apply.disabled=true;images.replaceChildren();details.replaceChildren();status.textContent='正在核对结构参考和图层轮廓…';
  try{
   const {snapshot,reference,matches,previewDigest,skipped,revisions,revisionCandidateId}=await api(path+'/preview',input);
   if(!active(turn))return;
   revisionSource.replaceChildren();
   for(const item of [{id:'',label:'仅关联原任务'},...revisions]){
    const option=document.createElement('option');option.value=item.id;
    option.textContent=item.label??(item.id.slice(0,8)+' · '+item.description);
    revisionSource.append(option);
   }
   revisionSource.value=revisionCandidateId??'';
   revisionSource.parentElement.hidden=!revisions.length;
   input.revisionCandidateId=revisionCandidateId;
   for(const {name,reason} of skipped){
    const item=document.createElement('li');item.textContent=name+' · 跳过，'+reason;
    skippedItems.append(item);
   }
   skippedItems.parentElement.hidden=!skipped.length;
   const adjusted=structuredClone(snapshot.layout);
   for(const match of matches)Object.assign(adjusted.layers.find(l=>l.id===match.instanceId),match.after);
   const before=await renderPagePreview(snapshot);
   if(!active(turn))return;
   const changed=matches.some(m=>m.before.x!==m.after.x||m.before.y!==m.after.y);
   const after=changed?await renderPagePreview({...snapshot,layout:adjusted}):before;
   if(!active(turn))return;
   picture('结构参考',reference);picture('当前分层',before);picture('纠偏预览',after);
   if(!matches.length){
    status.textContent='未找到可核对的独立图层。请检查结构参考是否为简单背景，图片图层须可见、解锁、未旋转且透明轮廓尺寸一致。';
    return;
   }
   for(const {name,before,after,overlap} of matches){
    const item=document.createElement('li'),dx=after.x-before.x,dy=after.y-before.y;
    item.textContent=name+' · ('+before.x+', '+before.y+') → ('+after.x+', '+after.y+') · '+
     (dx||dy?'移动 ('+dx+', '+dy+') 像素':'已对齐')+' · 轮廓重合度 '+(overlap*100).toFixed(1)+'%';
    details.append(item);
   }
   status.textContent='请核对这 '+matches.length+' 层的位置。确认后保存工程并登记这些图层的复验结果。原生图审核、正式交付资格和用量各自保留。';
   request={projectId,pageId,input:{...input,previewDigest,confirmed:true},path};
   apply.textContent=changed?'确认应用并登记分层复验':'确认登记分层复验';
   apply.disabled=false;
  }catch(error){if(active(turn))status.textContent=error.message;}
 }
 trigger.onclick=()=>{
  if(dialog.open||!canOpen())return;
  source.replaceChildren();
  for(const {candidate,ref} of candidates().map(c=>layerReviewSource(getProject(),getPage(),c.id))){
   const option=document.createElement('option');option.value=candidate.id;
   option.textContent=ref.name+' · '+new Date(candidate.createdAt).toLocaleString()+' · '+candidate.id.slice(0,8);
   source.append(option);
  }
  if(!source.children.length)return;
  source.value=source.children[0].value;
  dialog.showModal();
  return preview();
 };
 source.onchange=()=>preview();
 revisionSource.onchange=()=>preview(revisionSource.value||null);
 cancel.onclick=()=>{if(!saving)dialog.close();};
 dialog.oncancel=event=>{if(saving)event.preventDefault();};
 dialog.onclose=()=>{if(dialog.open)return;session++;request=null;images.replaceChildren();trigger.focus();};
 apply.onclick=async()=>{
  if(saving||apply.disabled||!request)return;
  if(!valid()){apply.disabled=true;status.textContent='工程已更新，请关闭后重新预览。';return;}
  saving=revisionSource.disabled=source.disabled=cancel.disabled=apply.disabled=true;
  try{
   const project=await api(request.path+'/apply',request.input);
   dialog.close();onSaved(project);
  }catch(error){
   status.textContent=error.message;apply.disabled=error.status===409;
  }finally{saving=revisionSource.disabled=source.disabled=cancel.disabled=false;}
 };
 return {render(open){trigger.hidden=!open||!getPage().instances.some(l=>l.type==='image')||!candidates().length;}};
}
