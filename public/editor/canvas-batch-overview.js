import {createCanvasBatchExportView} from './canvas-batch-export.js';

const labels={pending:'待导入',imported:'新建',reused:'复用',failed:'需处理'};

export function initCanvasBatchOverview({address,api,onImported,onSelect,getExportRevision,onSaved,fontAvailable}){
 const $=selector=>document.querySelector(selector);
 const root=$('#canvas-batch-overview'),scope=$('#canvas-batch-scope'),summary=$('#canvas-batch-summary'),items=$('#canvas-batch-items');
 const closeButton=$('#canvas-batch-close'),startButton=$('#canvas-batch-start'),feedback=$('#canvas-batch-feedback');
 const directory=$('#canvas-batch-retry-directory'),directoryLabel=$('#canvas-batch-retry-location');
 const behind=[document.querySelector('header'),$('#home'),$('#editor'),$('#workflow-panel')];
 let active,returnFocus,busy=false;
 const exports=createCanvasBatchExportView({root,items,prefix:'canvas-batch',address,api,onSelect:selectPage,
  getExportRevision,onSaved,fontAvailable,isBusy:()=>busy,setBusy});
 const returnKey=projectId=>`layerscene-canvas-batch-return:${address.searchParams.get('canvas')}:${projectId}`;
 const returnBatch=projectId=>sessionStorage.getItem(returnKey(projectId));
 const setAddress=(operationId)=>{
  if(operationId)address.searchParams.set('canvasBatch',operationId);
  else address.searchParams.delete('canvasBatch');
  history.replaceState(null,'',address.href);
 };
 const endpoint=()=>'/api/canvas/image-batches/'+active.operationId;
 function close(focusCanvas=false){
  active=null;root.hidden=true;setAddress();
  for(const element of behind)element.inert=false;
  if(focusCanvas)$('#fit-button').focus();
  else if(returnFocus?.isConnected)returnFocus.focus();
  else $($('#editor').hidden?'.brand':'#canvas-batch-button').focus();
 }
 closeButton.onclick=()=>close();
 root.onkeydown=event=>{
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!busy)close();}
  if(event.key==='Tab'){
   const controls=[directory,...items.querySelectorAll('input'),...items.querySelectorAll('button'),
    ...exports.controls(),closeButton,startButton]
    .filter(control=>!control.disabled&&!control.hidden&&(control!==directory||!directoryLabel.hidden));
   if(controls.length===0||event.shiftKey&&document.activeElement===controls[0]||!event.shiftKey&&document.activeElement===controls.at(-1)){
    event.preventDefault();(event.shiftKey?controls.at(-1):controls[0])?.focus();
   }
  }
 };
 function setBusy(value){
  busy=value;
  for(const button of [startButton,closeButton,...items.querySelectorAll('button')])button.disabled=value;
  directory.disabled=value;
  exports.refreshExportControls();
  root.setAttribute('aria-busy',String(value));
 }
 function message(parent,tag,text){
  const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
 }
 async function selectPage(projectId,pageId){
  if(!active||busy)return;
  const {operationId}=active;
  setBusy(true);
  try{
   if(!await onSelect(projectId,pageId))return;
   if(exports.hasSelection()){
    sessionStorage.setItem(returnKey(projectId),operationId);
    $('#canvas-batch-button').textContent='返回图片导入批次';
   }
   close(true);
  }catch(error){feedback.textContent=error.message;}
  finally{setBusy(false);}
 }
 function render(result){
  const {source,items:members,status}=result;
  const awaiting=status==='preview';
  scope.textContent=source.kind==='folder'?`${source.recursive?'包含子目录':'当前目录'} · ${source.directory}`:`聊天附件 · 保存到 ${source.materialsDirectory}`;
  const count=kind=>members.filter(item=>item.status===kind).length;
  summary.textContent=awaiting?`确认本次纳入的 ${members.length} 张图片`:
   `共 ${members.length} 张 · 新建 ${count('imported')} · 复用 ${count('reused')} · 需处理 ${count('failed')}${count('pending')?` · 待导入 ${count('pending')}`:''}`;
  startButton.hidden=status==='completed';
  startButton.textContent=awaiting?'开始导入':'继续导入';
  const canChangeDirectory=!awaiting&&source.kind==='attachments'&&count('failed')>0;
  directoryLabel.hidden=!canChangeDirectory;
  active.projectId=result.projectId;
  exports.setBatch(active);
  items.replaceChildren();
  for(const item of members){
   const row=document.createElement('li');
   message(row,'strong',item.name);
   if(!awaiting)message(row,'span',labels[item.status]);
   message(row,'p',item.sourcePath);
   if(!awaiting&&item.filePath!==item.sourcePath)message(row,'p','附件保存于 '+item.filePath);
   if(item.error)message(row,'p',item.error);
   if(item.pageId){
    if(item.pageAvailable){
     const button=message(row,'button','打开界面 · '+item.pageName);
     button.id='canvas-batch-page-'+item.id;button.type='button';
     button.onclick=()=>selectPage(result.projectId,item.pageId);
    }else message(row,'p','原界面当前不可用 · '+item.pageName);
    exports.renderPage(row,item);
   }
   if(item.status==='failed'){
    const button=message(row,'button','重试此项');
    button.id='canvas-batch-retry-'+item.id;button.type='button';
    button.onclick=()=>mutate('retry',{itemId:item.id,...(canChangeDirectory&&directory.value.trim()?{materialsDirectory:directory.value.trim()}:{})});
   }
   items.append(row);
  }
  exports.render();
 }
 async function mutate(action,fields={}){
  if(!active||busy)return;
  setBusy(true);feedback.textContent=action==='start'?'正在导入图片…':'正在重试该图片…';
  try{
   const result=await api(endpoint()+'/'+action,{projectId:active.projectId,...fields});
   active.projectId=result.projectId;
   await onImported(result);
   render(result);feedback.textContent='';
  }catch(error){feedback.textContent=error.message;}
  finally{setBusy(false);closeButton.focus();}
 }
 startButton.onclick=()=>mutate('start');
 async function open(operationId,projectId){
  if(busy)return;
  if(projectId&&returnBatch(projectId)===operationId){
   sessionStorage.removeItem(returnKey(projectId));$('#canvas-batch-button').textContent='聊天导入批次';
  }
  returnFocus=root.hidden?document.activeElement:returnFocus;
  active={operationId,projectId};const request=active;
  root.hidden=false;setAddress(operationId);
  for(const element of behind)element.inert=true;
  scope.textContent='';summary.textContent='';items.replaceChildren();
  exports.setBatch(null);startButton.hidden=directoryLabel.hidden=true;directory.value='';closeButton.focus();
  feedback.textContent='正在读取图片范围…';
  try{
   const url=endpoint()+(projectId?'?'+new URLSearchParams({projectId}):'');
   const result=await api(url);
   if(active===request){render(result);feedback.textContent='';}
  }catch(error){if(active===request)feedback.textContent=error.message;}
 }
 return {open,returnBatch,isOpen:()=>!root.hidden};
}
