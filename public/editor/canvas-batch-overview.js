import {createCanvasBatchExportView} from './canvas-batch-export.js';

const labels={pending:'待导入',imported:'新建',reused:'复用',failed:'需处理'};
const availabilityLabels={available:'摘要一致',changed:'原文件已变化',missing:'原文件缺失',unreadable:'原文件无法读取',unverified:'缺少原文件摘要'};

export function initCanvasBatchOverview({address,api,onImported,onSelect,onRestyle,getExportRevision,onSaved,fontAvailable}){
 const $=selector=>document.querySelector(selector);
 const root=$('#canvas-batch-overview'),scope=$('#canvas-batch-scope'),summary=$('#canvas-batch-summary'),items=$('#canvas-batch-items');
 const closeButton=$('#canvas-batch-close'),startButton=$('#canvas-batch-start'),feedback=$('#canvas-batch-feedback');
 const onlyButton=$('#canvas-batch-only'),retryAllButton=$('#canvas-batch-retry-all'),continueStyleButton=$('#canvas-batch-continue-style');
 const resultActions=[startButton,onlyButton,retryAllButton,continueStyleButton];
 const confirmRecurse=$('#canvas-batch-confirm-recurse'),confirmRecursive=$('#canvas-batch-confirm-recursive');
 const directory=$('#canvas-batch-retry-directory'),directoryLabel=$('#canvas-batch-retry-location');
 const sourceForm=$('#canvas-batch-source-form'),sourceKind=$('#canvas-batch-source-kind'),sourcePaths=$('#canvas-batch-source-paths');
 const sourceDirectory=$('#canvas-batch-source-directory'),sourceRecursive=$('#canvas-batch-source-recursive');
 const sourceState=$('#canvas-batch-source-business-state'),prepareButton=$('#canvas-batch-prepare');
 const pendingSection=$('#canvas-batch-pending'),pendingItems=$('#canvas-batch-pending-items');
 const includeSelected=$('#canvas-batch-include-selected'),folderRanges=$('#canvas-batch-folder-ranges'),folderHistory=$('#canvas-batch-folder-history');
 const relocation=$('#canvas-batch-relocation'),relocateToggle=$('#canvas-batch-relocate-toggle'),relocateFields=$('#canvas-batch-relocate-fields');
 const relocateDirectory=$('#canvas-batch-relocate-directory'),relocatePreview=$('#canvas-batch-relocate-preview'),relocateConfirm=$('#canvas-batch-relocate-confirm');
 const relocateSummary=$('#canvas-batch-relocate-summary'),relocateItems=$('#canvas-batch-relocate-items');
 const behind=[document.querySelector('header'),$('#home'),$('#editor'),$('#workflow-panel')];
 let active,returnFocus,busy=false,relocationPreview,selectedPending=[],previewChoices=[];
 const checkedIds=()=>previewChoices.filter(check=>check.checked).map(check=>check.value);
 function updateChoices(){
  startButton.disabled=onlyButton.disabled=busy||previewChoices.length>0&&!checkedIds().length;
 }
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
   const rangeControls=folderRanges.hidden?[]:[folderHistory];
   const relocationControls=relocation.hidden?[]:[relocateToggle,...(relocateFields.hidden?[]:[relocateDirectory,relocatePreview,...relocateItems.querySelectorAll('button'),relocateConfirm])];
   const pendingControls=pendingSection.hidden?[]:[...pendingItems.querySelectorAll('input'),...pendingItems.querySelectorAll('button'),includeSelected];
   const controls=[closeButton,...sourceControls,...(confirmRecurse.hidden?[]:[confirmRecursive]),...rangeControls,...relocationControls,directory,...items.querySelectorAll('input'),...items.querySelectorAll('button'),...pendingControls,...exports.controls(),...resultActions]
    .filter(control=>!control.disabled&&!control.hidden&&(control!==directory||!directoryLabel.hidden));
   if(controls.length===0||event.shiftKey&&document.activeElement===controls[0]||!event.shiftKey&&document.activeElement===controls.at(-1)){
    event.preventDefault();(event.shiftKey?controls.at(-1):controls[0])?.focus();
   }
  }
 };
 function setBusy(value){
  busy=value;
  for(const control of [...resultActions,closeButton,prepareButton,confirmRecursive,folderHistory,relocateToggle,relocateDirectory,relocatePreview,relocateConfirm,
    directory,...items.querySelectorAll('input'),...items.querySelectorAll('button'),...relocateItems.querySelectorAll('button'),...pendingItems.querySelectorAll('button')])control.disabled=value;
  updateChoices();refreshPending();
  exports.refreshExportControls();
  root.setAttribute('aria-busy',String(value));
 }
 function message(parent,tag,text){
  const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
 }
 function refreshPending(){
  for(const {check,state} of selectedPending){check.disabled=busy;state.disabled=busy||!check.checked;}
  includeSelected.disabled=busy||!selectedPending.some(({check})=>check.checked);
 }
 function clearRelocationPreview(){
  relocationPreview=null;relocateSummary.textContent='';relocateItems.replaceChildren();relocateConfirm.hidden=true;
 }
 function showRelocationFields(visible){
  relocateFields.hidden=!visible;relocateToggle.setAttribute('aria-expanded',String(visible));
  if(visible)relocateDirectory.focus();
 }
 relocateToggle.onclick=()=>showRelocationFields(relocateFields.hidden);
 relocateDirectory.oninput=clearRelocationPreview;
 relocateDirectory.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();return relocatePreview.onclick();}};
 relocatePreview.onclick=async()=>{
  if(!active||busy)return;
  clearRelocationPreview();setBusy(true);feedback.textContent='正在核对新素材目录…';
  try{
   const next=await api(endpoint()+'/relocate-preview',{projectId:active.projectId,directory:relocateDirectory.value.trim()});
   relocationPreview=next;
   const count=status=>next.items.filter(item=>item.availability===status).length;
   const other=count('unreadable')+count('unverified');
   relocateSummary.textContent=`一致 ${count('available')} · 变更 ${count('changed')} · 缺失 ${count('missing')}${other?` · 待核对 ${other}`:''} · 待纳入 ${next.pending.length}`;
   for(const item of next.items){
    const row=message(relocateItems,'li',`${item.relativePath} · ${availabilityLabels[item.availability]}${item.availability==='changed'?'（同名文件内容不同）':''}${item.businessState?` · ${item.businessState}`:''}`);
    if(item.sha256)message(row,'p','原 SHA-256 '+item.sha256);
    if(item.currentSha256)message(row,'p','当前 SHA-256 '+item.currentSha256);
    if(item.pageAvailable){
     row.dataset.pageId=item.pageId;
     const button=message(row,'button','打开界面 · '+item.pageName);button.type='button';
     button.onclick=()=>selectPage(next.projectId,item.pageId);
    }
   }
   for(const item of next.pending)message(relocateItems,'li',item.relativePath+' · '+(item.sha256?'待纳入':availabilityLabels[item.availability]));
   relocateConfirm.hidden=false;feedback.textContent='';
  }catch(error){feedback.textContent=error.message;}
  finally{setBusy(false);(relocateConfirm.hidden?relocatePreview:relocateConfirm).focus();}
 };
 relocateConfirm.onclick=async()=>{
  if(!active||busy||!relocationPreview)return;
  setBusy(true);feedback.textContent='正在保存新素材目录…';
  try{
   const {projectId}=active;
   await api(endpoint()+'/relocate',{projectId,relocationId:relocationPreview.id});
   await onImported({projectId});
   const result=await api(endpoint()+'?'+new URLSearchParams({projectId}));
   clearRelocationPreview();showRelocationFields(false);
   render(result);feedback.textContent='新素材目录已保存';
  }catch(error){feedback.textContent=error.message;}
  finally{setBusy(false);relocateToggle.focus();}
 };
 folderHistory.onchange=()=>open(folderHistory.value,active.projectId);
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
 const usablePages=result=>[...new Set(result.items.filter(item=>item.pageAvailable&&['imported','reused'].includes(item.status)).map(item=>item.pageId))];
 const allUsable=result=>result.items.every(item=>item.pageAvailable&&['imported','reused'].includes(item.status));
 function continueWithStyle(result){
  const pageIds=usablePages(result);if(!pageIds.length)return;
  close(true);return onRestyle?.(result,pageIds);
 }
 function render(result){
  const {source,items:members,status,purpose,pending=[],scopeError,folders=[]}=result;
  const awaiting=status==='preview';
  scope.textContent=source.kind==='folder'?`${source.recursive?'包含子目录':'当前目录'} · ${source.directory}`:
   source.kind==='files'?'所选本机原图':`${source.kind==='mixed'?'本机原图与聊天附件':'聊天附件'} · 附件保存到 ${source.materialsDirectory}`;
  const count=kind=>members.filter(item=>item.status===kind).length;
  summary.textContent=awaiting?`确认本次纳入的 ${members.length} 张图片`:
   `共 ${members.length} 张 · 新建 ${count('imported')} · 复用 ${count('reused')} · 需处理 ${count('failed')}${count('pending')?` · 待导入 ${count('pending')}`:''}`;
  if(awaiting)summary.textContent+=result.projectName?` · 工程 ${result.projectName}`:' · 将建立工程';
  startButton.hidden=status==='completed';
  startButton.textContent=awaiting?(purpose==='restyle'?'导入并选风格':'仅导入'):'继续导入';
  startButton.className=awaiting&&!purpose?'':'primary';
  startButton.onclick=()=>mutate('start',awaiting?{purpose:purpose??'import',itemIds:checkedIds()}:{});
  onlyButton.hidden=!awaiting||!!purpose;
  onlyButton.onclick=()=>mutate('start',{purpose:'restyle',itemIds:checkedIds()});
  retryAllButton.hidden=awaiting||!count('failed');
  retryAllButton.onclick=()=>mutate('start',{retryFailed:true});
  const pageIds=usablePages(result);
  continueStyleButton.hidden=awaiting||purpose!=='restyle'||!pageIds.length;
  continueStyleButton.textContent=`用这 ${pageIds.length} 页选风格`;
  continueStyleButton.onclick=()=>continueWithStyle(result);
  confirmRecurse.hidden=!result.canChangeRecursion;
  confirmRecursive.checked=!!source.recursive;
  confirmRecursive.onchange=()=>{
   const directoryStates=members.filter(member=>member.businessState&&(confirmRecursive.checked||!member.relativePath.includes('/')))
    .map(({relativePath,businessState})=>({relativePath,businessState}));
   return prepare(result.projectId,result.pageId,{directory:source.directory,recursive:confirmRecursive.checked,directoryStates,...(purpose?{purpose}:{})});
  };
  const canChangeDirectory=!awaiting&&members.some(item=>item.status==='failed'&&(source.kind==='attachments'||item.attachment));
  directoryLabel.hidden=!canChangeDirectory;
  folderRanges.hidden=awaiting||!(folders.length>(source.kind==='folder'?1:0));
  folderHistory.replaceChildren();
  if(!folderRanges.hidden){
   if(source.kind!=='folder'){const selected=message(folderHistory,'option','当前图片导入批次');selected.value=result.operationId;}
   for(const folder of folders){
    const date=new Date(folder.createdAt).toLocaleString('zh-CN',{hour12:false});
    const option=message(folderHistory,'option',`${folder.directory} · ${date} · ${folder.count} 张`);
    option.value=folder.operationId;
   }
   folderHistory.value=result.operationId;
  }
  relocation.hidden=awaiting||source.kind!=='folder';
  pendingSection.hidden=!pending.length;
  pendingItems.replaceChildren();
  selectedPending=[];
  for(const [index,item] of pending.entries()){
   const caption=`${item.relativePath}${item.sha256?` · SHA-256 ${item.sha256}`:` · ${availabilityLabels[item.availability]}`}`;
   const row=message(pendingItems,'li');
   row.dataset.relativePath=item.relativePath;
   const available=result.projectId&&status==='completed'&&item.sha256;
   if(available&&source.kind==='folder'){
    const label=message(row,'label'),check=message(label,'input');
    check.type='checkbox';check.checked=false;check.setAttribute('aria-label','纳入 '+item.relativePath);check.onchange=refreshPending;
    message(label,'span',caption);
    const state=message(row,'input');state.type='text';state.maxLength=120;state.placeholder='业务状态（可选）';state.setAttribute('aria-label',item.relativePath+' 的业务状态');
    selectedPending.push({item,check,state});
   }else row.textContent=caption;
   if(available&&!result.relocationId){
    const button=message(row,'button','核对导入');button.type='button';button.id='canvas-batch-pending-import-'+index;
    button.onclick=()=>openSource(result.projectId,result.pageId,item.filePath,{item,directory:source.directory,recursive:result.scopeRecursive??source.recursive});
   }
  }
  includeSelected.hidden=!selectedPending.length;
  includeSelected.onclick=()=>{
   const selectedFiles=selectedPending.filter(({check})=>check.checked).map(({item,state})=>({
    relativePath:item.relativePath,sha256:item.sha256,businessState:state.value.trim()||null}));
   if(selectedFiles.length)return prepare(result.projectId,result.pageId,{directory:source.directory,recursive:result.scopeRecursive??source.recursive,selectedFiles});
  };
  refreshPending();
  if(scopeError){message(pendingItems,'li',scopeError);pendingSection.hidden=false;}
  active.projectId=result.projectId;
  exports.setBatch(active);
  items.replaceChildren();previewChoices=[];
  for(const item of members){
   const row=document.createElement('li');
   if(awaiting){
    const label=message(row,'label'),check=message(label,'input');label.className='batch-import-checkbox';
    check.type='checkbox';check.value=item.id;check.checked=true;check.id='canvas-batch-choice-'+item.id;
    check.onchange=()=>{updateChoices();summary.textContent=`确认本次纳入的 ${checkedIds().length} / ${members.length} 张图片`;};
    message(label,'span',item.relativePath);previewChoices.push(check);
   }else{message(row,'strong',item.name);message(row,'span',labels[item.status]);}
   if(awaiting&&item.dimensions&&!item.error)message(row,'p',item.dimensions.width+' × '+item.dimensions.height+' 像素');
   const proposed=item.proposed;
   if(proposed?.kind==='reuse')message(row,'p',`拟复用界面 · ${proposed.pageName}`);
   if(proposed?.kind==='reuse-in-batch')message(row,'p',`拟与同批来源共用界面 · ${proposed.name}`);
   if(proposed?.kind==='create')message(row,'p','拟新建界面');
   if(item.businessState)message(row,'p',`业务状态 · ${item.businessState}`);
   message(row,'p',item.originalSourcePath?'原登记 '+item.originalSourcePath:item.sourcePath);
   if(item.originalSourcePath)message(row,'p',item.filePath?'新目录 '+item.filePath:'新目录待核对 '+item.candidatePath);
   else if(!awaiting&&item.filePath!==item.sourcePath)message(row,'p','附件保存于 '+item.filePath);
   if(item.sha256)message(row,'p',`SHA-256 ${item.sha256}`);
   if(item.availability!=='available'||item.originalSourcePath){
    if(availabilityLabels[item.availability])message(row,'p',availabilityLabels[item.availability]);
   }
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
  exports.render();updateChoices();
 }
 async function mutate(action,fields={}){
  if(!active||busy)return;
  if(fields.itemIds&&!fields.itemIds.length)return;
  setBusy(true);feedback.textContent='正在准备导入…';
  const running=active,path=endpoint(),query=running.projectId?'?'+new URLSearchParams({projectId:running.projectId}):'';
  let polling=true,timer,lastProgress;
  const poll=async()=>{
   try{
    const {progress}=await api(path+'/progress'+query);
    if(polling&&active===running&&progress){
     lastProgress=progress;
     feedback.textContent=`正在${progress.phase==='reading'?'读取':'写入'} ${progress.file??''}（已处理 ${progress.done} / ${progress.total} 张）`;
    }
   }catch{}
   if(polling)timer=setTimeout(poll,120);
  };
  const request=api(path+'/'+action,{projectId:running.projectId,...fields});
  timer=setTimeout(poll,0);
  try{
   const result=await request;
   polling=false;
   running.projectId=result.projectId;
   await onImported(result);
   render(result);
   feedback.textContent=lastProgress?`已处理 ${lastProgress.total} / ${lastProgress.total} 张`:'';
   if(result.purpose==='restyle'&&allUsable(result))await continueWithStyle(result);
  }catch(error){feedback.textContent=error.message;}
  finally{
   polling=false;clearTimeout(timer);setBusy(false);
   if(!root.hidden)(retryAllButton.hidden?closeButton:retryAllButton).focus();
  }
 }
 function show(operationId){
  returnFocus=root.hidden?document.activeElement:returnFocus;
  root.hidden=false;setAddress(operationId);
  for(const element of behind)element.inert=true;
  scope.textContent='';summary.textContent='';items.replaceChildren();
  pendingItems.replaceChildren();pendingSection.hidden=true;
  folderRanges.hidden=relocation.hidden=true;relocateDirectory.value='';clearRelocationPreview();showRelocationFields(false);
  exports.setBatch(null);
  for(const control of [...resultActions,confirmRecurse,directoryLabel])control.hidden=true;
  previewChoices=[];directory.value='';
  feedback.textContent='';
 }
 sourceKind.onchange=()=>{
  const folder=sourceKind.value==='folder';
  $('#canvas-batch-source-files').hidden=$('#canvas-batch-source-state').hidden=folder;
  $('#canvas-batch-source-folder').hidden=$('#canvas-batch-source-recurse').hidden=!folder;
 };
 function openSource(projectId=null,pageId=null,filePath='',pendingSource,purpose){
  if(busy)return;
  active={projectId,pageId,pendingSource,purpose};show();sourceForm.hidden=false;
  sourceKind.value='files';sourcePaths.value=filePath;sourceDirectory.value=sourceState.value='';sourceRecursive.checked=false;
  sourceKind.onchange();sourcePaths.focus();
 }
 async function prepare(projectId,pageId,selection){
  if(busy)return;
  const operationId=crypto.randomUUID();
  setBusy(true);feedback.textContent='正在扫描素材并核对图片范围…';
  try{
   const result=await api('/api/canvas/image-batches/prepare',{projectId,pageId,operationId,createProject:!projectId,...selection});
   active={operationId,projectId};sourceForm.hidden=true;setAddress(operationId);
   render(result);feedback.textContent='';
  }catch(error){feedback.textContent=error.message;}
  finally{setBusy(false);(active?.operationId===operationId?startButton:sourceForm.hidden?includeSelected:prepareButton).focus();}
 }
 sourceForm.onsubmit=event=>{
  event.preventDefault();
  const {projectId,pageId,pendingSource,purpose}=active,businessState=sourceState.value.trim();
  if(sourceKind.value==='files'&&pendingSource&&sourcePaths.value.trim()===pendingSource.item.filePath){
   const {directory,recursive,item}=pendingSource;
   return prepare(projectId,pageId,{directory,recursive,selectedFiles:[{relativePath:item.relativePath,sha256:item.sha256,businessState:businessState||null}]});
  }
  const selection=sourceKind.value==='folder'?{directory:sourceDirectory.value.trim(),recursive:sourceRecursive.checked}:
   {files:sourcePaths.value.split(/\r?\n/).map(path=>path.trim()).filter(Boolean).map(filePath=>({filePath,...(businessState?{businessState}:{})}))};
  return prepare(projectId,pageId,{...selection,...(purpose?{purpose}:{})});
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
