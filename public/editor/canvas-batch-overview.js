import {createCanvasBatchExportView} from './canvas-batch-export.js';

const labels={pending:'待导入',imported:'新建',reused:'复用',failed:'需处理'};
const availabilityLabels={changed:'原文件已变化',missing:'原文件缺失',unreadable:'原文件无法读取'};

export function initCanvasBatchOverview({address,api,onImported,onSelect,getExportRevision,onSaved,fontAvailable}){
 const $=selector=>document.querySelector(selector);
 const root=$('#canvas-batch-overview'),scope=$('#canvas-batch-scope'),summary=$('#canvas-batch-summary'),items=$('#canvas-batch-items');
 const closeButton=$('#canvas-batch-close'),startButton=$('#canvas-batch-start'),feedback=$('#canvas-batch-feedback');
 const directory=$('#canvas-batch-retry-directory'),directoryLabel=$('#canvas-batch-retry-location');
 const sourceForm=$('#canvas-batch-source-form'),sourceKind=$('#canvas-batch-source-kind'),sourcePaths=$('#canvas-batch-source-paths');
 const sourceDirectory=$('#canvas-batch-source-directory'),sourceRecursive=$('#canvas-batch-source-recursive');
 const sourceState=$('#canvas-batch-source-business-state'),prepareButton=$('#canvas-batch-prepare');
 const pendingSection=$('#canvas-batch-pending'),pendingItems=$('#canvas-batch-pending-items');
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
   const sourceControls=sourceForm.hidden?[]:[sourceKind,...(sourceKind.value==='folder'?[sourceDirectory,sourceRecursive]:[sourcePaths,sourceState]),prepareButton];
   const controls=[...sourceControls,directory,...items.querySelectorAll('input'),...items.querySelectorAll('button'),...pendingItems.querySelectorAll('button'),...exports.controls(),closeButton,startButton]
    .filter(control=>!control.disabled&&!control.hidden&&(control!==directory||!directoryLabel.hidden));
   if(controls.length===0||event.shiftKey&&document.activeElement===controls[0]||!event.shiftKey&&document.activeElement===controls.at(-1)){
    event.preventDefault();(event.shiftKey?controls.at(-1):controls[0])?.focus();
   }
  }
 };
 function setBusy(value){
  busy=value;
  for(const button of [startButton,closeButton,prepareButton,...items.querySelectorAll('button'),...pendingItems.querySelectorAll('button')])button.disabled=value;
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
  const {source,items:members,status,pending=[],scopeError}=result;
  const awaiting=status==='preview';
  scope.textContent=source.kind==='folder'?`${source.recursive?'包含子目录':'当前目录'} · ${source.directory}`:
   source.kind==='files'?'所选本机原图':`${source.kind==='mixed'?'本机原图与聊天附件':'聊天附件'} · 附件保存到 ${source.materialsDirectory}`;
  const count=kind=>members.filter(item=>item.status===kind).length;
  summary.textContent=awaiting?`确认本次纳入的 ${members.length} 张图片`:
   `共 ${members.length} 张 · 新建 ${count('imported')} · 复用 ${count('reused')} · 需处理 ${count('failed')}${count('pending')?` · 待导入 ${count('pending')}`:''}`;
  if(awaiting)summary.textContent+=result.projectName?` · 工程 ${result.projectName}`:' · 将建立工程';
  startButton.hidden=status==='completed';
  startButton.textContent=awaiting?'开始导入':'继续导入';
  const canChangeDirectory=!awaiting&&members.some(item=>item.status==='failed'&&(source.kind==='attachments'||item.attachment));
  directoryLabel.hidden=!canChangeDirectory;
  pendingSection.hidden=!pending.length;
  pendingItems.replaceChildren();
  for(const [index,item] of pending.entries()){
   const row=message(pendingItems,'li',`${item.relativePath}${item.sha256?` · SHA-256 ${item.sha256}`:` · ${availabilityLabels[item.availability]}`}`);
   if(result.projectId&&status==='completed'&&item.sha256){
    const button=message(row,'button','核对导入');button.type='button';button.id='canvas-batch-pending-import-'+index;
    button.onclick=()=>openSource(result.projectId,result.pageId,item.filePath);
   }
  }
  if(scopeError)message(pendingItems,'li',scopeError);
  if(scopeError)pendingSection.hidden=false;
  active.projectId=result.projectId;
  exports.setBatch(active);
  items.replaceChildren();
  for(const item of members){
   const row=document.createElement('li');
   message(row,'strong',item.name);
   if(!awaiting)message(row,'span',labels[item.status]);
   const proposed=item.proposed;
   if(proposed?.kind==='reuse')message(row,'p',`拟复用界面 · ${proposed.pageName}`);
   if(proposed?.kind==='reuse-in-batch')message(row,'p',`拟与同批来源共用界面 · ${proposed.name}`);
   if(proposed?.kind==='create')message(row,'p','拟新建界面');
   if(item.businessState)message(row,'p',`业务状态 · ${item.businessState}`);
   message(row,'p',item.sourcePath);
   if(!awaiting&&item.filePath!==item.sourcePath)message(row,'p','附件保存于 '+item.filePath);
   if(item.sha256)message(row,'p',`SHA-256 ${item.sha256}`);
   if(availabilityLabels[item.availability])message(row,'p',availabilityLabels[item.availability]);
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
    button.onclick=()=>mutate('retry',{itemId:item.id,...((source.kind==='attachments'||item.attachment)&&directory.value.trim()?{materialsDirectory:directory.value.trim()}:{})});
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
 function show(operationId){
  returnFocus=root.hidden?document.activeElement:returnFocus;
  root.hidden=false;setAddress(operationId);
  for(const element of behind)element.inert=true;
  scope.textContent='';summary.textContent='';items.replaceChildren();
  pendingItems.replaceChildren();pendingSection.hidden=true;
  exports.setBatch(null);startButton.hidden=directoryLabel.hidden=true;directory.value='';
  feedback.textContent='';
 }
 sourceKind.onchange=()=>{
  const folder=sourceKind.value==='folder';
  $('#canvas-batch-source-files').hidden=$('#canvas-batch-source-state').hidden=folder;
  $('#canvas-batch-source-folder').hidden=$('#canvas-batch-source-recurse').hidden=!folder;
 };
 function openSource(projectId=null,pageId=null,filePath=''){
  if(busy)return;
  active={projectId,pageId};show();sourceForm.hidden=false;
  sourceKind.value='files';sourcePaths.value=filePath;sourceDirectory.value=sourceState.value='';sourceRecursive.checked=false;
  sourceKind.onchange();sourcePaths.focus();
 }
 sourceForm.onsubmit=async event=>{
  event.preventDefault();if(busy)return;
  const {projectId,pageId}=active,operationId=crypto.randomUUID(),businessState=sourceState.value.trim();
  const selection=sourceKind.value==='folder'?{directory:sourceDirectory.value.trim(),recursive:sourceRecursive.checked}:
   {files:sourcePaths.value.split(/\r?\n/).map(path=>path.trim()).filter(Boolean).map(filePath=>({filePath,...(businessState?{businessState}:{})}))};
  setBusy(true);feedback.textContent='正在核对图片范围…';
  try{
   const result=await api('/api/canvas/image-batches/prepare',{projectId,pageId,operationId,createProject:!projectId,...selection});
   active={operationId,projectId};sourceForm.hidden=true;setAddress(operationId);
   render(result);feedback.textContent='';
  }catch(error){feedback.textContent=error.message;}
  finally{setBusy(false);(sourceForm.hidden?startButton:prepareButton).focus();}
 };
 async function open(operationId,projectId){
  if(busy)return;
  if(projectId&&returnBatch(projectId)===operationId){
   sessionStorage.removeItem(returnKey(projectId));$('#canvas-batch-button').textContent='图片导入批次';
  }
  active={operationId,projectId};const request=active;
  sourceForm.hidden=true;show(operationId);closeButton.focus();
  feedback.textContent='正在读取图片范围…';
  try{
   const url=endpoint()+(projectId?'?'+new URLSearchParams({projectId}):'');
   const result=await api(url);
   if(active===request){render(result);feedback.textContent='';}
  }catch(error){if(active===request)feedback.textContent=error.message;}
 }
 return {open,openSource,returnBatch,isOpen:()=>!root.hidden};
}
