import {renderPagePreview} from './export-panel.js';

export function createCanvasBatchExportView({root,items,prefix,address,api,onSelect,getExportRevision,onSaved,fontAvailable,isBusy,setBusy}){
 const $=selector=>root.querySelector(selector);
 const exportPanel=$('#'+prefix+'-export'),exportAll=$('#'+prefix+'-export-all'),exportClear=$('#'+prefix+'-export-clear');
 const exportRun=$('#'+prefix+'-export-run'),exportFeedback=$('#'+prefix+'-export-feedback'),exportErrors=$('#'+prefix+'-export-errors');
 const originals=$('#'+prefix+'-export-originals');
 const openDelivery=$('#'+prefix+'-export-open'),deliveryDirectory=$('#'+prefix+'-export-directory');
 const exportStates=new Map();
 let active,exportState,membersByPage;
 const selectionKey=()=>`layerscene-${prefix}-selection:${address.searchParams.get('canvas')}:${active.projectId}:${active.operationId}`;
 function message(parent,tag,text){
  const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
 }
 function refreshExportControls(){
  if(!exportState)return;
  const {selected,delivery}=exportState;
  for(const checkbox of items.querySelectorAll('.canvas-export-selection')){
   checkbox.checked=selected.has(checkbox.value);checkbox.disabled=isBusy();
  }
  exportAll.disabled=isBusy()||![...membersByPage.values()].some(item=>item.pageAvailable&&!selected.has(item.pageId));
  exportRun.disabled=exportClear.disabled=isBusy()||selected.size===0;
  originals.disabled=isBusy();
  exportRun.textContent=selected.size?`导出所选界面 · ${selected.size}`:'导出所选界面';
  for(const button of exportErrors.querySelectorAll('button'))button.disabled=isBusy();
  openDelivery.hidden=deliveryDirectory.hidden=!delivery;openDelivery.disabled=isBusy();
  openDelivery.textContent=exportState.errors.length?'打开上次交付目录':'打开交付目录';
  deliveryDirectory.textContent=delivery?.directory??'';
 }
 function renderExportErrors(){
  exportErrors.replaceChildren();
  for(const {pageId,pageName} of exportState.errors){
   if(membersByPage.get(pageId)?.pageAvailable){
    const button=message(exportErrors,'button',`打开界面 · ${pageName}`);
    button.id=prefix+'-export-fix-'+pageId;button.type='button';button.onclick=()=>onSelect(active.projectId,pageId);
   }else message(exportErrors,'p',`${pageName} · 界面当前不可用`);
  }
 }
 function changeSelection(change){
  if(isBusy())return;
  change(exportState.selected);sessionStorage.setItem(selectionKey(),JSON.stringify([...exportState.selected]));
  refreshExportControls();
 }
 exportAll.onclick=()=>changeSelection(selected=>{for(const item of membersByPage.values())if(item.pageAvailable)selected.add(item.pageId);});
 exportClear.onclick=()=>changeSelection(selected=>selected.clear());
 function exportEndpoint(projectId,action){return `/api/projects/${projectId}/canvas-batch-exports/${action}`;}
 exportRun.onclick=async()=>{
  if(isBusy()||!exportState.selected.size)return;
  const {operationId,projectId,batchKind}=active,state=exportState,includeOriginals=originals.checked;
  const pageIds=[...membersByPage.keys()].filter(pageId=>state.selected.has(pageId));
  const post=(action,input)=>api(exportEndpoint(projectId,action),input);
  let exportId,current;
  setBusy(true);state.errors=[];renderExportErrors();exportFeedback.textContent='正在保存工程并核对所选界面…';
  try{
   const revision=await getExportRevision(projectId);
   ({exportId}=await post('start',{operationId,batchKind,pageIds,revision,includeOriginals}));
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
  if(!active||isBusy()||!exportState?.delivery)return;
  setBusy(true);
  try{await api(exportEndpoint(active.projectId,'open'),{exportId:exportState.delivery.exportId});exportFeedback.textContent=exportState.message;}
  catch(error){exportFeedback.textContent=error.message;}
  finally{setBusy(false);openDelivery.focus();}
 };
 function setBatch(batch){
  active=batch;exportPanel.hidden=true;
  if(!batch){exportState=null;return;}
  const key=selectionKey();
  if(!exportStates.has(key)){
   let selected;
   try{selected=JSON.parse(sessionStorage.getItem(key)??'[]');}catch{selected=[];}
   exportStates.set(key,{selected:new Set(Array.isArray(selected)?selected:[]),errors:[],message:''});
  }
  exportState=exportStates.get(key);membersByPage=new Map();
 }
 function renderPage(row,item){
  if(!item.pageId||membersByPage.has(item.pageId)||!item.pageAvailable&&!exportState.selected.has(item.pageId))return;
  membersByPage.set(item.pageId,item);
  const label=document.createElement('label'),check=document.createElement('input');
  check.type='checkbox';check.className='canvas-export-selection';check.id=prefix+'-export-check-'+item.pageId;check.value=item.pageId;
  check.onchange=()=>changeSelection(selected=>check.checked?selected.add(item.pageId):selected.delete(item.pageId));
  label.append(check);message(label,'span',`导出 · ${item.pageName}`);row.append(label);
 }
 function render(){
  exportPanel.hidden=!membersByPage.size;
  exportFeedback.textContent=exportState.message;
  renderExportErrors();refreshExportControls();
 }
 return {setBatch,renderPage,render,refreshExportControls,hasSelection:()=>!!exportState?.selected.size,
  controls:()=>exportPanel.hidden?[]:[exportAll,exportClear,exportRun,...exportErrors.querySelectorAll('button'),openDelivery]};
}
