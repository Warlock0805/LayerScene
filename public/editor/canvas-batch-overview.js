import {renderPagePreview} from './export-panel.js';

const labels={pending:'待导入',imported:'新建',reused:'复用',failed:'需处理'};

export function initCanvasBatchOverview({address,api,onImported,onSelect,getExportRevision,onSaved,fontAvailable}){
 const $=selector=>document.querySelector(selector);
 const root=$('#canvas-batch-overview'),scope=$('#canvas-batch-scope'),summary=$('#canvas-batch-summary'),items=$('#canvas-batch-items');
 const closeButton=$('#canvas-batch-close'),startButton=$('#canvas-batch-start'),feedback=$('#canvas-batch-feedback');
 const directory=$('#canvas-batch-retry-directory'),directoryLabel=$('#canvas-batch-retry-location');
 const exportPanel=$('#canvas-batch-export'),exportAll=$('#canvas-batch-export-all'),exportClear=$('#canvas-batch-export-clear');
 const exportRun=$('#canvas-batch-export-run'),exportFeedback=$('#canvas-batch-export-feedback'),exportErrors=$('#canvas-batch-export-errors');
 const openDelivery=$('#canvas-batch-export-open'),deliveryDirectory=$('#canvas-batch-export-directory');
 const behind=[document.querySelector('header'),$('#home'),$('#editor'),$('#workflow-panel')];
 const exportStates=new Map();
 let active,returnFocus,busy=false,membersByPage=new Map(),exportState=null;
 const returnKey=projectId=>`layerscene-canvas-batch-return:${address.searchParams.get('canvas')}:${projectId}`;
 const returnBatch=projectId=>sessionStorage.getItem(returnKey(projectId));
 const selectionKey=()=>`layerscene-canvas-batch-selection:${address.searchParams.get('canvas')}:${active.projectId}:${active.operationId}`;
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
    ...(!exportPanel.hidden?[exportAll,exportClear,exportRun,...exportErrors.querySelectorAll('button'),openDelivery]:[]),closeButton,startButton]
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
  refreshExportControls();
  root.setAttribute('aria-busy',String(value));
 }
 function message(parent,tag,text){
  const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
 }
 function refreshExportControls(){
  if(!exportState)return;
  const {selected,delivery}=exportState;
  for(const checkbox of items.querySelectorAll('input')){
   checkbox.checked=selected.has(checkbox.value);checkbox.disabled=busy;
  }
  exportAll.disabled=busy||![...membersByPage.values()].some(item=>item.pageAvailable&&!selected.has(item.pageId));
  exportRun.disabled=exportClear.disabled=busy||selected.size===0;
  exportRun.textContent=selected.size?`导出所选界面 · ${selected.size}`:'导出所选界面';
  for(const button of exportErrors.querySelectorAll('button'))button.disabled=busy;
  openDelivery.hidden=deliveryDirectory.hidden=!delivery;openDelivery.disabled=busy;
  openDelivery.textContent=exportState.errors.length?'打开上次交付目录':'打开交付目录';
  deliveryDirectory.textContent=delivery?.directory??'';
 }
 function renderExportErrors(){
  exportErrors.replaceChildren();
  for(const {pageId,pageName} of exportState.errors){
   if(membersByPage.get(pageId)?.pageAvailable){
    const button=message(exportErrors,'button',`打开界面 · ${pageName}`);
    button.id='canvas-batch-export-fix-'+pageId;button.type='button';button.onclick=()=>selectPage(active.projectId,pageId);
   }else message(exportErrors,'p',`${pageName} · 界面当前不可用`);
  }
 }
 function changeSelection(change){
  if(busy)return;
  change(exportState.selected);sessionStorage.setItem(selectionKey(),JSON.stringify([...exportState.selected]));
  refreshExportControls();
 }
 exportAll.onclick=()=>changeSelection(selected=>{for(const item of membersByPage.values())if(item.pageAvailable)selected.add(item.pageId);});
 exportClear.onclick=()=>changeSelection(selected=>selected.clear());
 async function selectPage(projectId,pageId){
  if(!active||busy)return;
  const {operationId}=active;
  setBusy(true);
  try{
   if(!await onSelect(projectId,pageId))return;
   if(exportState.selected.size){
    sessionStorage.setItem(returnKey(projectId),operationId);
    $('#canvas-batch-button').textContent='返回图片导入批次';
   }
   close(true);
  }catch(error){feedback.textContent=error.message;}
  finally{setBusy(false);}
 }
 function exportEndpoint(projectId,action){return `/api/projects/${projectId}/canvas-batch-exports/${action}`;}
 exportRun.onclick=async()=>{
  if(busy||!exportState.selected.size)return;
  const {operationId,projectId}=active,state=exportState;
  const pageIds=[...membersByPage.keys()].filter(pageId=>state.selected.has(pageId));
  const post=(action,input)=>api(exportEndpoint(projectId,action),input);
  let exportId,current;
  setBusy(true);state.errors=[];renderExportErrors();exportFeedback.textContent='正在保存工程并核对所选界面…';
  try{
   const revision=await getExportRevision(projectId);
   ({exportId}=await post('start',{operationId,pageIds,revision}));
   onSaved(projectId,revision);
   for(const [index,pageId] of pageIds.entries()){
    current=membersByPage.get(pageId);
    exportFeedback.textContent=`正在导出 ${index+1}/${pageIds.length} · ${current.pageName}`;
    const snapshot=await post('prepare-page',{exportId,pageId});
    const fonts=snapshot.layout.layers.filter(layer=>layer.type==='text').map(({id,style})=>({
     instanceId:id,fontFamily:style.fontFamily,available:fontAvailable(style.fontFamily)
    }));
    const png=await renderPagePreview(snapshot);
    await post('write-page',{exportId,pageId,png,fonts});
   }
   current=null;
   try{state.delivery=await post('finish',{exportId});}
   catch(error){if(error.status)throw error;state.delivery=await post('finish',{exportId});}
   const partial=state.delivery.pages.filter(page=>page.quality==='partial').length;
   state.message=`已导出 ${state.delivery.pages.length} 个界面。${partial?` ${partial} 个界面的交付清单中有待核对事项。`:''}`;
  }catch(error){
   if(exportId)await post('cancel',{exportId}).catch(()=>{});
   state.errors=error.batchExportPages?.length?error.batchExportPages:current?[current]:[];
   state.message=`${error.message} 可保留当前勾选并重试。`;
   renderExportErrors();
  }finally{
   exportFeedback.textContent=state.message;setBusy(false);(openDelivery.hidden?exportRun:openDelivery).focus();
  }
 };
 openDelivery.onclick=async()=>{
  if(!active||busy||!exportState?.delivery)return;
  setBusy(true);
  try{await api(exportEndpoint(active.projectId,'open'),{exportId:exportState.delivery.exportId});exportFeedback.textContent=exportState.message;}
  catch(error){exportFeedback.textContent=error.message;}
  finally{setBusy(false);openDelivery.focus();}
 };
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
  const key=selectionKey();
  if(!exportStates.has(key)){
   let selected;
   try{selected=JSON.parse(sessionStorage.getItem(key)??'[]');}catch{selected=[];}
   exportStates.set(key,{selected:new Set(Array.isArray(selected)?selected:[]),errors:[],message:''});
  }
  exportState=exportStates.get(key);membersByPage=new Map();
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
    if(!membersByPage.has(item.pageId)&&(item.pageAvailable||exportState.selected.has(item.pageId))){
     membersByPage.set(item.pageId,item);
     const label=document.createElement('label'),check=document.createElement('input');
     check.type='checkbox';check.id='canvas-batch-export-check-'+item.pageId;check.value=item.pageId;
     check.onchange=()=>changeSelection(selected=>check.checked?selected.add(item.pageId):selected.delete(item.pageId));
     label.append(check);message(label,'span',`导出 · ${item.pageName}`);row.append(label);
    }
   }
   if(item.status==='failed'){
    const button=message(row,'button','重试此项');
    button.id='canvas-batch-retry-'+item.id;button.type='button';
    button.onclick=()=>mutate('retry',{itemId:item.id,...(canChangeDirectory&&directory.value.trim()?{materialsDirectory:directory.value.trim()}:{})});
   }
   items.append(row);
  }
  exportPanel.hidden=!membersByPage.size;
  exportFeedback.textContent=exportState.message;
  renderExportErrors();refreshExportControls();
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
  startButton.hidden=directoryLabel.hidden=exportPanel.hidden=true;directory.value='';closeButton.focus();
  feedback.textContent='正在读取图片范围…';
  try{
   const url=endpoint()+(projectId?'?'+new URLSearchParams({projectId}):'');
   const result=await api(url);
   if(active===request){render(result);feedback.textContent='';}
  }catch(error){if(active===request)feedback.textContent=error.message;}
 }
 return {open,returnBatch,isOpen:()=>!root.hidden};
}
