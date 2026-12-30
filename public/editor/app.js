import {initPluginUpdates} from './plugin-updates.js';
import {initFeedback} from './feedback.js';
import {initProjectCreative} from './project-creative.js';
import {imageEditTaskUrl,registerImageVersionEdits,selectImageVersionRegions} from './image-version-edits.js';
import {initImageVersionCanvas} from './image-version-canvas.js';
import {initImageVersionCompare} from './image-version-compare.js';
import {initLayeredImageEditor,loadImageVersionPreview,renderLayeredImageVersion} from './image-version-layered.js';
import { initAssetsManagement } from './assets-management.js';
import { initCanvasBatchOverview } from './canvas-batch-overview.js';
import { initProjectBatchAttachment } from './project-batch-attachment.js';
import { initProjectRestorationReview } from './project-restoration-review.js';
import { initProjectDelivery } from './project-delivery.js';
import { initProjectStyleSample } from './project-style-sample.js';
import { initProjectScreenReview, screenVersionName } from './project-screen-review.js';
import { initDataLocationSettings } from './data-location-settings.js';
import { initProductionExperience } from './production-experience.js';
import { analysisFeedback, analysisResultIssue } from './analysis-feedback.js';
import { initBatchImageImport } from './batch-image-import.js';
import { initClientSettings } from './client-settings.js';
import { initSubscriptionSettings } from './subscription-settings.js';
import { initProjectDialogue } from './project-dialogue.js';
import { dialogueProductionAdvice } from './dialogue-production.js';
import { initRuntimeSettings } from './runtime-settings.js';
import { initBatchComponentProduction } from './batch-component-production.js';
import { initBatchVisualCreation } from './batch-visual-creation.js';
import {initLayerLayoutReview} from './layer-layout-review.js';
import { initBatchTaskManagement } from './batch-task-management.js';
import { layoutAdoption, currentImageAdoption, designSizeNotice, canvasLayerName, canvasPageInputPath, canvasPageSources, latestCanvasVisual, latestPageSourceReference, visualPageState, visualVersionNumber, pageDraft, belongsToCurrentVersion, currentPageAssemblies, pageSourceImage, orderedPages, COMPONENT_PAGE_SCOPE } from './page-state.js';
import {createBatchProjectDeletion,createBatchResourceDeletion,confirmedProjectPurge,rememberProjectPurge,forgetProjectPurge,canRetryProjectDeletion} from './batch-resource-deletion.js';
import {createBatchReadinessWorkbench} from './batch-readiness.js';
import { createConversationWorkbench } from './conversation-workbench.js';
import { initProjectOnboarding } from './project-onboarding.js';
import {businessOperationKind,componentAnalysisOperation,continuousProductionOperation,preparationFeedback,workflowPreflightDetails} from './business-operation.js';
import {mountPreflightActions} from './preflight-actions.js';
import {createPendingDraftWorkbench} from './pending-drafts.js';
import { initPortableProject } from './portable-project.js';
import { initSuitePlan } from './suite-plan.js';
import { initVersionSync } from './version-sync.js';
import { initRestylePages } from './restyle-pages.js';
import { initSceneVisuals } from './scene-visuals.js';
import { initExportPanel, downloadLayerPng, setupLayerExportMode } from './export-panel.js';
import { initSceneRedesign } from './scene-redesign.js';
import { initSceneAssembly } from './scene-assembly.js';
import { initStyleVersions } from './style-versions.js';
import { createGlobalStyleCatalog, initGlobalStyleLibrary } from './global-style-library.js';
import { initStylePages } from './style-pages.js';
import {openRevisionDialog,rememberLayerOriginal,revisionNotice} from './manual-revision.js';
import { createLayerImagePicker, createLayerControls, targetFor, isLocked, isVisible, readLayerTextStyle, renderLayerProperties, createLayerCanvas, offerLayerMove, renderLayer, placeLayer, handleLayerShortcut } from './layer-controls.js';
import { initCodexPanel } from './codex-panel.js';
import { initReferencePlanning } from './reference-planning.js';
import { initTaskRecovery, reuseReceiptLabels, taskProgressLabels } from './task-recovery.js';
import { initComponentGeneration } from './component-generation.js';
import { initVisualDrafts } from './visual-drafts.js';
import { initCanvasRestyleBatch,initCanvasRestyleCandidates } from './canvas-restyle.js';
import { fontAvailable, renderTextContent } from './text-renderer.js';
import { readEditorPng, readPngBase64 } from './scoped-references.js';
import { createWorkspaceNavigation } from './workspace-navigation.js';
import { canvasObservationParams,initCanvasComponentObservation,renderComponentObservation } from './canvas-component-observation.js';
import { initCanvasAssembly } from './canvas-assembly.js';
const $=selector=>document.querySelector(selector);
const token=$('meta[name="editor-token"]').content;
const entryAddress=new URL(location.href);
const canvasAddress=entryAddress.searchParams.has('canvas')?entryAddress:null;
const workspaceAddress=canvasAddress??new URL(entryAddress.href);
if(!canvasAddress)workspaceAddress.searchParams.set('canvas',crypto.randomUUID());
const canvasIdPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const canvasPositionKey=id=>`layerscene-canvas-position-${id}`;
const imageVersionLocationParams=['nodeId','versionId','imageEdit','comparison'];
function clearImageVersionLocation(){
 for(const key of imageVersionLocationParams)workspaceAddress.searchParams.delete(key);
}
const restorationBatch=entryAddress.searchParams.get('restorationBatch'),restorationItem=entryAddress.searchParams.get('restorationItem');
const restorationTarget=project=>canvasIdPattern.test(restorationBatch)&&canvasIdPattern.test(restorationItem)&&
 workspaceAddress.searchParams.get('restorationBatch')===restorationBatch&&workspaceAddress.searchParams.get('restorationItem')===restorationItem&&
 project?.restorationOrigin?.batchId===restorationBatch&&project?.restorationOrigin?.itemId===restorationItem;
let project=null, selectedId=null, activePageId=null, dirty=false, pending=false, dragging=false, deferredProject=null, inlineEditor=null;
initPluginUpdates({api:editorRequest,token,onActivated:()=>{dirty=false;},inspectWindow:()=>({
 projectId:project?.id,revision:project?.revision,
 blocked:!!(pending||dragging||inlineEditor||deferredProject||saveError||pageCreation||pageRename||activePanelContext||
  (!$('#home').hidden&&[...$('#create-form').querySelectorAll('input')].some(field=>field.value!==field.defaultValue))||
  [...drafts.values()].some(forms=>Object.values(forms).some(fields=>Object.keys(fields).length)))
})});
const feedback=initFeedback({api:editorRequest,getProjectId:()=>project?.id});
let candidatePreview=null,conversations=null,pendingDraftWorkbench=null,batchReadinessWorkbench=null;
let canvasVersionView=null,canvasEditing=false,showImageVersions=false,returnToImageVersions=false,saveError=null;
let saveSequence=0;
const drafts=new Map(), draftRevisions=new WeakMap(), pageViews=new Map();
const assemblyProgress=new Map();
let pageCreation=null;
let workspaceNavigation=null;
let imageEntry=null;
const entryNames={screenshot:'当前原图创作',text:'文字创作',analysis:'组件分析'};
const currentPage=()=>project?.pages.find(p=>p.id===activePageId)??project?.pages[0];
function updateCanvasAddress(projectId,pageId){
 workspaceAddress.searchParams.delete('resume');
 const ids=workspaceAddress.searchParams.getAll('canvas');
 if(ids.length!==1||!canvasIdPattern.test(ids[0]))workspaceAddress.searchParams.set('canvas',crypto.randomUUID());
 if(workspaceAddress.searchParams.get('projectId')!==(projectId??null)){
  workspaceAddress.searchParams.delete('canvasComponentBatch');
  workspaceAddress.searchParams.delete('canvasComponentBatchFrom');
 }
 if(workspaceAddress.searchParams.get('projectId')!==(projectId??null)||workspaceAddress.searchParams.get('pageId')!==(pageId??null)){
  for(const key of canvasObservationParams)workspaceAddress.searchParams.delete(key);
  workspaceAddress.searchParams.delete('deliveryReceipt');
  workspaceAddress.searchParams.delete('screenReview');
  workspaceAddress.searchParams.delete('screenReviewBatch');
  if(workspaceAddress.searchParams.get('projectId')!==(projectId??null)||workspaceAddress.searchParams.has('pageId')){
   clearImageVersionLocation();
   for(const key of ['view','restorationBatch','restorationItem'])workspaceAddress.searchParams.delete(key);
  }
  canvasObservation?.close();
 }
 for(const [key,value] of [['projectId',projectId],['pageId',pageId]]){
  if(value)workspaceAddress.searchParams.set(key,value);
  else workspaceAddress.searchParams.delete(key);
 }
 if(!canvasAddress&&!new URL(location.href).searchParams.has('canvas')){
  if(entryAddress.searchParams.has('projectId')){
   const address=new URL(workspaceAddress);
   address.searchParams.delete('canvas');
   if(location.href!==address.href)history.replaceState(null,'',address.href);
  }
  return;
 }
 if(location.href!==workspaceAddress.href)history.replaceState(null,'',workspaceAddress.href);
 try{
  const key=canvasPositionKey(workspaceAddress.searchParams.get('canvas'));
  if(projectId&&pageId)localStorage.setItem(key,JSON.stringify({projectId,pageId}));
  if(!projectId)localStorage.setItem(key,'null');
 }catch{}
}
function recentCanvasPosition(id){
 try{
  const raw=localStorage.getItem(canvasPositionKey(id));
  if(raw==='null')return {projectId:null,pageId:null};
  const position=JSON.parse(raw);
  if(canvasIdPattern.test(position?.projectId)&&canvasIdPattern.test(position?.pageId))return position;
 }catch{}
 return null;
}
function canvasOpenTarget(address){
 const query=address.searchParams;
 for(const key of ['canvas','projectId','pageId','canvasPreview','canvasBatch','canvasRestyleBatch','canvasComponentBatch','canvasComponentBatchFrom','canvasSkillResults']){
  const values=query.getAll(key);
  if(values.length&&(values.length!==1||!canvasIdPattern.test(values[0])))throw new Error('画布目标地址无效。可从工程列表重新选择。');
 }
 const resume=query.get('resume')==='1';
 const recent=query.has('canvas')&&(resume||query.size===1)?recentCanvasPosition(query.get('canvas')):null;
 const {projectId,pageId}=recent??{projectId:query.get('projectId'),pageId:query.get('pageId')};
 if(pageId&&!projectId)throw new Error('画布目标缺少界面所属工程。可从工程列表重新选择。');
 const receipts=query.getAll('deliveryReceipt'),deliveryReceipt=receipts[0];
 if(receipts.length&&(receipts.length!==1||!pageId||!/^[a-f0-9]{32}$/.test(deliveryReceipt)))
  throw new Error('请核对正式交付回执所属的界面。');
 return {projectId,pageId,deliveryReceipt,resume:resume||!!recent,previewId:query.get('canvasPreview'),batchId:query.get('canvasBatch'),restyleBatchId:query.get('canvasRestyleBatch'),componentBatchId:query.get('canvasComponentBatch'),skillResultsId:query.get('canvasSkillResults')};
}
function batchWorkbenchAddress({fromPage=false,pageId,restoration,attachment}={}){
 const url=new URL('/batch-workbench',location.href);
 for(const key of fromPage?['canvas','projectId','pageId']:['canvas']){
  const id=workspaceAddress.searchParams.get(key);
  if(canvasIdPattern.test(id))url.searchParams.set(key,id);
 }
 if(pageId)url.searchParams.set('pageId',pageId);
 if(restoration){
  url.searchParams.set('batchId',restoration.batchId);
  url.searchParams.set('restoreItem',restoration.itemId);
  url.searchParams.set('layoutView','adaptation');
  url.hash='batch-layout';
 }
 if(attachment){
  url.searchParams.set('batchId',attachment.batchId);
  url.searchParams.set('restoreItem',attachment.itemId);
  url.hash='batch-resume';
 }
 return url.href;
}
const projectAdaptation=$('#project-adaptation'),projectAdaptationButton=$('#project-adaptation-button');
const styleManagement=$('#style-management');
const projectDeliveryButton=$('#project-delivery-open');
const projectAdaptationPages=$('#project-adaptation-pages'),projectAdaptationClose=$('#project-adaptation-close');
let adaptationPageId,adaptationLookup,adaptationOrigin,projectDeliveryState;
const adaptationPage=()=>project?.pages.find(page=>page.id===adaptationPageId);
const projectDelivery=initProjectDelivery({dialog:$('#project-delivery'),trigger:projectDeliveryButton,request:rawApi,token,
 getProject:()=>project,getPage:currentPage,onDelivered:()=>refreshProjectDelivery(true),
 onLocate:pageId=>{closePanel(false);showStylePage(pageId);focusCanvasView();},canOpen:()=>{
  if(pending||dragging||inlineEditor){notice('请先完成当前画布编辑。','error');return false;}
  return !!project;
 }});
const projectRestorationReview=initProjectRestorationReview({root:$('#project-restoration-review'),request:rawApi,token,
 getProject:()=>project,getPage:adaptationPage,onSaved:(saved,{layout,pageId})=>{
  if(project?.id!==saved.id||saved.revision<project.revision)return;
  project=saved;
  if(pageId===currentPage().id)markDirty(false);
  if(layout){closeProjectAdaptation();showStylePage(pageId);showSavedCanvasLayout();}
  render();
  if(layout){fit();canvasStepTrigger().focus();}
 },onLocate:(pageId,id)=>{closeProjectAdaptation();showStylePage(pageId);select(id);},onStatus:()=>{
  if(adaptationPageId===currentPage().id)return refreshProjectDelivery(true);
  layeredProgress.delete(adaptationPageId);
  repaintPageProgress(adaptationPageId);
 }});
const canvasAdaptationRecheck=$('#canvas-adaptation-recheck'),canvasDeliveryReceipts=$('#canvas-delivery-receipts');
const canvasCurrentAction=$('#canvas-current-action'),canvasDeliveryAction=$('#canvas-project-delivery-action');
const canvasDeliveryActions=$('#canvas-project-delivery-actions');
const canvasStepTrigger=()=>!canvasCurrentAction.hidden?canvasCurrentAction:
 !canvasDeliveryActions.hidden?canvasDeliveryAction:!canvasAdaptationRecheck.hidden?canvasAdaptationRecheck:canvasVersionMore;
function currentDeliveryPreview(page){
 const scope=projectDeliveryState?.key===deliveryContextKey(project,page)?projectDeliveryState.formalPage:null;
 return scope?deliveryVersion(page,scope):null;
}
function deliveryVersion(page,scope){
 return {id:scope.deliveryId,versionId:scope.versionId,confirmationId:scope.confirmationId,
  status:scope.archived?'归档定稿':'交付定稿',name:new Date(scope.createdAt).toLocaleString('zh-CN'),
  label:scope.confirmationId.slice(0,8),
  imageUrl:base()+'/pages/'+page.id+'/restoration/versions/'+scope.versionId+'/adaptation/'+scope.confirmationId+'/design.png'};
}

const deliveryContextKey=(project,page)=>[project.id,page.id,project.revision,
 adoptedImageVersion(page)?.versionId??page.canvasLayoutVersions?.current].join(':');
const layeredProgress=new Map();
function repaintPageProgress(pageId){
 const button=Array.from($('#page-list').children).find(row=>row.dataset.pageId===pageId);
 const page=project?.pages.find(item=>item.id===pageId);
 if(button&&page){
  paintPageListEntry(button,page);
  if($('#project-screen-review-filter').checked)projectScreenReview.refreshFilter();
 }
}
function layeredPageProgress(page){
 const key=deliveryContextKey(project,page);
 let entry=layeredProgress.get(page.id);
 if(entry?.key!==key){
  entry={key};
  layeredProgress.set(page.id,entry);
 }
 // 当前页复用交付栏的读取结果，其余已采用分层稿的页面按版次读取一次。
 if(page.id!==currentPage().id&&!entry.requested&&entry.adaptationConfirmed===undefined){
  entry.requested=true;
  projectDelivery.readPage(project,page).then(state=>{
   if(layeredProgress.get(page.id)!==entry)return;
   entry.adaptationConfirmed=state.adaptationConfirmed;
   repaintPageProgress(page.id);
  },()=>{if(layeredProgress.get(page.id)===entry)layeredProgress.delete(page.id);});
 }
 if(entry.adaptationConfirmed===undefined)return {label:'分层稿已采用'};
 return entry.adaptationConfirmed?{label:'屏幕适配已确认'}:{label:'屏幕适配待确认',needsReview:true};
}
function refreshProjectDelivery(force=false,poll=false){
 if(!project||$('#editor').hidden)return;
 const page=currentPage(),key=deliveryContextKey(project,page);
 return projectDelivery.refreshPage(project,page,state=>{
  if($('#editor').hidden||!project||deliveryContextKey(project,currentPage())!==key)return;
  const previous=projectDeliveryState?.formalPage?.confirmationId;
  projectDeliveryState={...state,key};
  if(adoptedImageVersion(currentPage())?.kind==='layered'){
   layeredProgress.set(page.id,{key,adaptationConfirmed:state.adaptationConfirmed});
   repaintPageProgress(page.id);
  }
  if(canvasVersionView?.kind==='delivery'&&previous!==state.formalPage?.confirmationId)render();
  else renderCanvasStep(currentPage());
 },{force,poll});
}
canvasAdaptationRecheck.onclick=event=>projectAdaptationButton.onclick(event);
canvasDeliveryAction.onclick=()=>projectDelivery.open({origin:canvasDeliveryAction});
function closeProjectAdaptation(restoreFocus=false){
 if(!projectAdaptation.open)return;
 const origin=adaptationOrigin;
 adaptationLookup=adaptationPageId=adaptationOrigin=null;
 projectRestorationReview.close();
 projectAdaptation.close();
 if(restoreFocus)(origin?.isConnected&&!origin.hidden?origin:canvasStepTrigger()).focus();
}
async function previewAdaptationPage(pageId){
 if(!projectAdaptation.open||pageId===adaptationPageId)return;
 const page=project.pages.find(item=>item.id===pageId);
 if(!page)return;
 adaptationPageId=pageId;
 const lookup=adaptationLookup=Symbol(),{id:projectId,restorationOrigin}=project;
 projectRestorationReview.close();
 $('#project-adaptation-page-title').textContent=page.name;
 $('#project-adaptation-content').scrollTop=0;
 for(const button of projectAdaptationPages.children)button.setAttribute('aria-current',String(button.dataset.pageId===pageId));
 const feedback=$('#project-adaptation-status'),link=$('#project-adaptation-open');
 const adoption=adoptedImageVersion(page),adopted=adoption?adoption.kind==='layered':!!page.canvasLayoutVersions;
 feedback.hidden=link.hidden=adopted;
 if(adopted)return projectRestorationReview.open();
 if(adoption){
  link.hidden=true;
  feedback.textContent='采用分层稿后，即可预览布局在不同屏幕尺寸下的效果。';
  return;
 }
 link.href=batchWorkbenchAddress({fromPage:true,pageId});
 link.textContent='选择已有还原的批次';
 feedback.textContent='此界面暂无可预览的分层稿。可在已有还原的批次中选择对应界面。';
 const batchId=restorationOrigin?.batchId;
 if(!canvasIdPattern.test(batchId))return;
 try{
  const layout=await rawApi(`/api/batch-workbench/${batchId}/layout`);
  if(adaptationLookup!==lookup)return;
  const entry=layout.pages.find(item=>item.projectId===projectId&&item.pageId===pageId);
  if(!canvasIdPattern.test(entry?.itemId))return;
  link.href=batchWorkbenchAddress({fromPage:true,pageId,restoration:{batchId,itemId:entry.itemId}});
  link.textContent='打开此界面的适配';
  feedback.textContent=`${page.name} · 预览原还原版本在不同屏幕尺寸下的布局。`;
 }catch(error){if(adaptationLookup===lookup)feedback.textContent=`原还原批次暂不可用：${error.message}`;}
}
projectAdaptationButton.onclick=event=>{
 if(!project||projectAdaptation.open)return;
 if(pending||dragging||inlineEditor){notice('请先完成当前画布编辑。','error');return;}
 adaptationOrigin=event?.currentTarget??event?.target??projectAdaptationButton;
 projectAdaptationPages.replaceChildren(...orderedPages(project,$('#page-sort').value).map(page=>{
  const button=document.createElement('button');
  button.id='project-adaptation-page-'+page.id;button.type='button';
  button.textContent=page.name;button.dataset.pageId=page.id;
  button.onclick=()=>previewAdaptationPage(page.id);
  return button;
 }));
 projectAdaptation.showModal();
 projectAdaptationClose.focus();
 return previewAdaptationPage(currentPage().id);
};
projectAdaptationClose.onclick=()=>closeProjectAdaptation(true);
projectAdaptation.oncancel=event=>{event.preventDefault();closeProjectAdaptation(true);};
$('#project-adaptation-open').onclick=event=>{if(!leave())event.preventDefault();};
const projectReusePanel=$('#project-canvas-reuse'),projectReuseButton=$('#project-canvas-reuse-button');
const projectReuseResults=$('#project-canvas-reuse-results'),projectReuseRefresh=$('#project-canvas-reuse-refresh');
const projectReuseReturn=$('#project-canvas-reuse-close');
const observationReuseArea=$('#canvas-observation-reuse-area');
let projectReuseLocation;
function closeProjectReuse(){
 projectReuseLocation?.opener?.setAttribute('aria-expanded','false');
 projectReuseLocation=null;
 projectReusePanel.hidden=true;
 if(projectReusePanel.parentElement===observationReuseArea){
  observationReuseArea.hidden=true;
  $('#art-delivery-dialog').before(projectReusePanel);
 }
}
async function refreshProjectReuse(){
 const scope=projectReuseLocation;
 if(!scope||scope.reading)return;
 scope.reading=true;
 projectReuseRefresh.disabled=true;
 projectReuseResults.replaceChildren();
 projectReuseResults.textContent='正在读取当前界面的复用确认…';
 try{
  const {records}=await rawApi('/api/canvas/project-reuse?'+new URLSearchParams({projectId:scope.projectId,pageId:scope.pageId}));
  if(projectReuseLocation!==scope)return;
  const matching=records.filter(({target,receipt,reuseId})=>
   (!scope.requestId||receipt?.requestId===scope.requestId)&&(!scope.reuseId||reuseId===scope.reuseId)&&
   (!scope.batchId||target.batchId===scope.batchId)&&(!scope.sourceVersionId||
    target.sourceVersionId===scope.sourceVersionId&&target.sourceSha256===scope.sourceSha256&&
    (!target.revisionId||target.revisionId===scope.revisionId)&&(!scope.listSha256||target.listSha256===scope.listSha256)));
  projectReuseResults.textContent=matching.length?'':scope.sourceVersionId?'所选图版和清单暂无已登记的复用范围。':'当前界面暂无已登记的复用范围。';
  for(const {target,assets,receipt,busy,callLimit,reuseId} of matching){
   const row=document.createElement('p'),copy=document.createElement('button');
   const names=assets.map(asset=>asset.componentId+' '+asset.name).join('、');
   const progress=receipt?`${reuseReceiptLabels[receipt.status]} · ${receipt.requestId}`:
    busy?`批次正在处理原请求 · ${busy.requestId}`:'待确认';
   row.textContent=`${target.sourceName} · 清单第 ${target.listVersion} 版 · ${names} · 新增生图 ${callLimit} 次 · ${progress}${receipt?.reason?' · '+receipt.reason:''} `;
   copy.type='button';
   copy.textContent='复制打开指令';
   copy.onclick=async()=>{
    const url=new URL(workspaceAddress);
    for(const key of canvasObservationParams)url.searchParams.delete(key);
    url.searchParams.set('componentSource',target.sourceVersionId);
    if(target.revisionId)url.searchParams.set('componentRevision',target.revisionId);
    const instruction=`@叠境 打开此界面的复用确认。工程画布 ${url.href} 批次 ${target.batchId}${reuseId?' 复用范围 '+reuseId:''}`;
    try{
     await navigator.clipboard.writeText(instruction);
     copy.textContent='已复制到剪贴板';
    }catch{
     const field=document.createElement('input');
     field.value=instruction;field.readOnly=true;field.setAttribute('aria-label','在当前聊天发送的打开指令');
     row.append(field);field.select();
    }
   };
   row.append(copy);
   const details=document.createElement('details'),summary=document.createElement('summary'),basis=document.createElement('p'),list=document.createElement('ul');
   summary.textContent='来源和摘要';
   basis.textContent=`原批次 ${target.batchId} · 原清单 ${target.listEntryId}`;
   for(const [label,sha256] of [['图版',target.sourceSha256],['清单',target.listSha256],...assets.map(asset=>[`${asset.componentId} ${asset.name}`,asset.sha256])]){
    const item=document.createElement('li'),value=document.createElement('code');
    item.textContent=label+' ';value.textContent=sha256;item.append(value);list.append(item);
   }
   details.append(summary,basis,list);
   projectReuseResults.append(row,details);
  }
 }catch(error){if(projectReuseLocation===scope)projectReuseResults.textContent=error.message;}
 finally{
  scope.reading=false;
  if(projectReuseLocation===scope)projectReuseRefresh.disabled=false;
 }
}
function openProjectReuse(scope,opener){
 if(projectReuseLocation?.opener===opener&&opener){closeProjectReuse();return;}
 closeProjectReuse();
 projectReuseLocation={projectId:project.id,pageId:currentPage().id,...scope,opener};
 if(opener?.id==='canvas-observation-reuse'){
  observationReuseArea.append(projectReusePanel);
  observationReuseArea.hidden=false;
 }
 projectReusePanel.hidden=false;
 opener?.setAttribute('aria-expanded','true');
 projectReuseReturn.textContent=scope.sourceVersionId?'返回组件观察':'返回画布';
 projectReuseReturn.focus();
 return refreshProjectReuse();
}
projectReuseButton.onclick=()=>openProjectReuse({},projectReuseButton);
projectReuseRefresh.onclick=refreshProjectReuse;
projectReuseReturn.onclick=()=>{
 const opener=projectReuseLocation?.opener??canvasStepTrigger();
 closeProjectReuse();opener.focus();
};
const viewScope=canvasAddress?.searchParams.get('canvas')??'browser';
// 独立网页优先恢复本窗口，关闭窗口后仍可从本机最近位置接续。
const positionStorage=canvasAddress?localStorage:{
 getItem(key){return sessionStorage.getItem(key)??localStorage.getItem(key);},
 setItem(key,value){sessionStorage.setItem(key,value);localStorage.setItem(key,value);},
 removeItem(key){sessionStorage.removeItem(key);localStorage.removeItem(key);}
};
const activePageKey=id=>viewScope==='browser'?`layerscene-page-${id}`:`layerscene-page-${id}:${viewScope}`;
function rememberActivePage(){
 try{positionStorage.setItem(activePageKey(project.id),currentPage().id);}catch{}
}
function lastPage(id){
 try{return positionStorage.getItem(activePageKey(id));}catch{return null;}
}
const draftKey=()=>`${project.id}:${currentPage().id}:${selectedId}`;
for(const id of ['properties-form','text-form'])$('#'+id).oninput=event=>{
  if(!project||!selectedId||!event.target.name)return;
  const key=draftKey(),draft=drafts.get(key)??{};
  const fields=draft[id]??={};
  if(!draftRevisions.has(fields))draftRevisions.set(fields,project.revision);
  fields[event.target.name]=event.target.value;drafts.set(key,draft);
};
async function reviewProjectConflict(error,fields,onReview,cancelLabel){
 if(error.errorCode!=='project_revision_conflict')throw error;
 const latest=await rawApi(base());
 if(project?.id!==latest.id)return;
 const page=latest.pages.find(p=>p.id===activePageId),layer=page&&targetFor(page,selectedId);
 const dialog=$('#project-conflict');
 let description=`工程最新修订 ${latest.revision}。`;
 if(layer){
  description+=`${layer.name} · X ${layer.x}，Y ${layer.y}，尺寸 ${layer.width} × ${layer.height}，旋转 ${layer.rotation}°。`;
  if(layer.type==='text')description+=`文字（${layer.style.fontFamily}，字号 ${layer.style.fontSize}）：${layer.content}`;
 }else if(fields)description+='当前图层已移除，输入保留在原图层的草稿中。';
 $('#project-conflict-latest').textContent=description;
 const review=$('#project-conflict-review'),cancel=$('#project-conflict-cancel');
 cancel.textContent=cancelLabel??(onReview?'取消本次换图':'保留输入并返回');
 const close=()=>{review.onclick=cancel.onclick=dialog.oncancel=null;dialog.close();};
 cancel.onclick=dialog.oncancel=close;
 review.onclick=()=>{
  close();
  if(project?.id!==latest.id)return;
  if(fields)draftRevisions.set(fields,latest.revision);
  saveError=null;acceptProject(latest);renderSaveState();
  notice('请核对最新内容与保留的输入，确认后重新应用或保存。');
  onReview?.();
 };
 if(!dialog.open)dialog.showModal();
}
async function applyLayerForm(id,path,body){
 const key=draftKey(),fields=drafts.get(key)?.[id];
 try{
  project=await api(path,{...body,expectedRevision:draftRevisions.get(fields)??project.revision});
 }catch(error){
  await reviewProjectConflict(error,fields);return false;
 }
 clearDraft(id,key);markDirty(true);render();return true;
}
function clearDraft(id,key=draftKey()){const draft=drafts.get(key);if(draft)delete draft[id];}
const missing=new Set(), selectedIds=new Set();
const historyBar=document.createElement('div');
historyBar.className='history-tools';
$('#history-actions').append(historyBar);
const layerControls=createLayerControls({list:$('#layer-list'),historyBar,prefix:'project-layer-',removeId:'delete-layer',getPage:currentPage,
 getSelection:()=>[...selectedIds],select,mutate:layerCommand,history:historyCommand,
 name:layer=>canvasLayerName(project,currentPage().id,layer)});

let noticeTimer;
function notice(message,kind=''){
 const status=$('#notice');
 clearTimeout(noticeTimer);
 status.hidden=false;status.textContent=message;status.className=kind;
 if(kind==='error')feedback.errorEntry(status);
 if(kind==='success')noticeTimer=setTimeout(()=>{status.hidden=true;},3200);
}
async function rawApi(path,body){return feedback.request(path,body);}
async function editorRequest(path,body,signal){const response=await fetch(path,{signal,method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 if(response.ok&&path==='/api/feedback/download'){
  const name=response.headers.get('Content-Disposition')?.match(/^attachment; filename="(LayerScene-[a-f0-9-]+\.zip)"$/)?.[1];
  if(!name||response.headers.get('Content-Type')!=='application/zip')throw Error('反馈包格式不符，请重新预览。');
  return {name,blob:await response.blob()};
 }
 const data=await response.json();if(!response.ok)throw Object.assign(new Error(data.error),{status:response.status,errorCode:data.errorCode,conversationWait:data.conversationWait,preflight:data.preflight,draftChanges:data.draftChanges,batchExportPages:data.batchExportPages});return data;}
const assemblyViewport=$('#viewport'),assemblyCanvas=$('#canvas-observation-assembly-canvas');
const assemblyArea=$('#canvas-observation-assembly'),viewportHome=assemblyViewport.parentElement;
let assemblyPreviousScroll;
const canvasAssembly=initCanvasAssembly({api:rawApi,stage:$('#stage'),
 getRevision:()=>project.revision,getZoom:()=>layerCanvas.zoom,
 fit(){
  fit();
  if(assemblyViewport.parentElement===assemblyCanvas)assemblyCanvas.scrollIntoView({block:'nearest'});
 },
 onAvailable(available){
  assemblyArea.hidden=!available;
  const inObservation=assemblyViewport.parentElement===assemblyCanvas;
  if(inObservation===available)return;
  if(available){
   assemblyPreviousScroll=[assemblyViewport.scrollLeft,assemblyViewport.scrollTop];
   assemblyCanvas.append(assemblyViewport);
  }else{
   viewportHome.append(assemblyViewport);
   assemblyViewport.scrollTo(...assemblyPreviousScroll);
  }
 },
 withEdit(action){
  if(pending||dragging||inlineEditor||candidatePreview)throw new Error('请完成当前编辑或候选比较后再采用组件。');
  return run(action,{propagate:true});
 },
 onApplied(result){
  project=result.project;showCurrentCanvasLayout();
  select(result.instanceIds.at(-1));markDirty(false);render();
  notice(`已采用并保存 ${result.instanceIds.length} 件组件。`,'success');
 }});
const canvasObservation=initCanvasComponentObservation({address:workspaceAddress,api:rawApi,
 visible:()=>!$('#editor').hidden,
 showProjectEntry:()=>!showImageVersions,
 projectPage:()=>project&&currentPage()?{projectId:project.id,pageId:currentPage().id}:null,assembly:canvasAssembly,
 labelVersion(source){
  const adopted=adoptedCanvasVersion(currentPage());
  if(adopted?.sourceId===source.id&&adopted.sha256===source.sha256)return '已采用整图 · '+screenVersionName(adopted);
  const candidate=projectScreenReview.page(currentPage().id)?.candidates.find(item=>item.id===source.id&&item.sha256===source.sha256);
  if(candidate)return '候选 · '+screenVersionName(candidate);
 },
 showVersion(source){
  const adopted=adoptedCanvasVersion(currentPage());
  if(adopted?.sourceId===source.id&&adopted.sha256===source.sha256&&(canvasVersionView?.kind!=='adopted'||canvasEditing))
   setCanvasVersion({kind:'adopted'});
 },
 onReuse(source,list,opener){
  return openProjectReuse({sourceVersionId:source.id,sourceSha256:source.sha256,revisionId:list?.id,listSha256:list?.listSha256},opener);
 },
 onReviewScope(source,list){
  const scope=projectReuseLocation;
  if(scope?.sourceVersionId&&(source?.id!==scope.sourceVersionId||source?.sha256!==scope.sourceSha256||
    list?.id!==scope.revisionId||list?.listSha256!==scope.listSha256))closeProjectReuse();
 },
 async applyRestoration(action,input){
  if(pending||dragging||inlineEditor||candidatePreview)throw new Error('请完成当前画布编辑后再打开分层稿。');
  if(input.nodeId){
   if(action==='select')return {nodeId:input.versionId,projectId:input.projectId,pageId:input.pageId};
   let result;
   await run(async()=>{
    const {revision}=await rawApi('/api/projects/'+input.projectId);
    result=await rawApi('/api/canvas/component-restoration/generate-node',{...input,revision});
   },{propagate:true});
   return {...result,projectId:input.projectId,pageId:input.pageId};
  }
  await run(async()=>{
   const {revision}=await rawApi('/api/projects/'+input.projectId);
   const {project:updated}=await rawApi('/api/canvas/component-restoration/'+action,{...input,revision});
   if(project.id!==input.projectId||currentPage().id!==input.pageId)return;
   project=updated;markDirty(false);showSavedCanvasLayout();render();fit();
   notice(action==='generate'?'分层还原稿已生成并保存。':'已打开所选分层版本。','success');
  },{propagate:true});
 },
 onReturnToNode(nodeId,openerId){
  if(!imageVersions.select(nodeId,{openDetail:true,focusActionId:openerId}))canvasStepTrigger()?.focus();
  else if(!openerId)$('#image-version-node-'+nodeId)?.focus();
 },
 async onRestorationApplied(result){
  if(!result)return focusCanvasView();
  const active=()=>project?.id===result.projectId&&currentPage()?.id===result.pageId&&showImageVersions;
  if(!active())return;
  await imageVersions.refresh();
  if(!active())return;
  if(imageVersions.locateVersion(result.nodeId,{openDetail:true,focus:true}))notice('分层还原稿已就绪，可从图版详情编辑。','success');
 }
});
const canvasExportOptions={
 fontAvailable,
 async getExportRevision(projectId){
  if(project?.id!==projectId||pending||dragging||inlineEditor)throw new Error('请先打开本工程并完成当前画布编辑。');
  const latest=await rawApi('/api/projects/'+projectId);acceptProject(latest);
  return project.revision;
 },
 onSaved(projectId,revision){if(project?.id===projectId&&project.revision===revision)markDirty(false);},
};
function canvasTool(file,initialize,options){
 let controller,loading,attempt=0;
 async function open(...args){
  const id=project?.id,page=currentPage()?.id;
  const current=()=>args[0]===id&&project?.id===id&&currentPage()?.id===page&&!$('#editor').hidden;
  if(!controller){
   try{
    const url=attempt?file+'?retry='+attempt:file;
    loading??=import(url).then(module=>module[initialize](options));
    controller=await loading;
   }catch{
    loading=null;attempt++;
    if(!current())return;
    notice('工具加载失败，请检查本地服务后重试。','error');
    const retry=document.createElement('button');
    retry.textContent='重试';
    retry.onclick=()=>current()&&open(...args);
    $('#notice').append(retry);
    return;
   }
  }
  if(current()){
   if(attempt){$('#notice').hidden=true;attempt=0;}
   return controller.open(...args);
  }
 }
 return {open};
}
const canvasComponentBatchesButton=$('#canvas-component-batches-button');
const canvasComponentBatches=canvasTool('./canvas-component-batches.js','initCanvasComponentBatches',{address:workspaceAddress,api:rawApi,
 ...canvasExportOptions,
 async applyLayout(action){
  if(pending||dragging||inlineEditor||candidatePreview)
   throw Object.assign(new Error('请完成当前编辑或候选比较后再采用布局。'),{status:409});
  let result;
  await run(async()=>{result=await action();},{propagate:true});
  return result;
 },
 async onApplied(projectId){acceptProject(await rawApi('/api/projects/'+projectId));},
 async onPage({projectId,pageId,sourceVersionId,revisionId,componentId,batchId}){
  if(!leave())return false;
  if(project?.id===projectId&&!$('#editor').hidden){closePanel(false);showStylePage(pageId);}
  else await open(projectId,pageId);
  workspaceAddress.searchParams.set('canvasComponentBatchFrom',batchId);
  history.replaceState(null,'',workspaceAddress.href);
  canvasComponentBatchesButton.textContent='返回组件批次';
  if(sourceVersionId)await canvasObservation.openAt(sourceVersionId,revisionId,componentId);
  return true;
 }
});
canvasComponentBatchesButton.onclick=()=>canvasComponentBatches.open(project.id,workspaceAddress.searchParams.get('canvasComponentBatchFrom'));
const latestCanvasBatch=p=>p?.imageImport?.batches.findLast(batch=>batch.input?.canvasIntake);
const canvasBatchButton=$('#canvas-batch-button');
const canvasBatchOverview=initCanvasBatchOverview({address:workspaceAddress,api:rawApi,
 ...canvasExportOptions,
 onRestyle(result,pageIds){
  const batch=project?.imageImport?.batches.find(batch=>batch.id===result.batchId);
  if(batch)return openImportedStyle(batch,{
   success:result.items.filter(item=>item.status==='imported').length,
   skipped:result.items.filter(item=>item.status==='reused').length,
   failed:result.items.filter(item=>['failed','pending'].includes(item.status)).length
  },pageIds);
 },
 async onImported({projectId,pageId}){
  if(project?.id===projectId&&!$('#editor').hidden)acceptProject(await rawApi('/api/projects/'+projectId));
  else if(pageId)await open(projectId,pageId);
  else{updateCanvasAddress(projectId);await list();}
 },
 async onSelect(projectId,pageId){
  if(!leave())return false;
  if(project?.id===projectId&&!$('#editor').hidden){acceptProject(await rawApi('/api/projects/'+projectId));closePanel(false);showStylePage(pageId);}
  else await open(projectId,pageId);
  return true;
 }
});
canvasBatchButton.onclick=()=>canvasBatchOverview.open(canvasBatchOverview.returnBatch(project.id)??latestCanvasBatch(project).operationId,project.id);
const homeMaterials=$('#home-materials');
const materialsHome=new URL('/',location.href);
materialsHome.searchParams.set('canvas',workspaceAddress.searchParams.get('canvas'));
materialsHome.hash='materials';homeMaterials.href=materialsHome.href;
homeMaterials.onclick=event=>{if(canvasBatchOverview){event?.preventDefault();canvasBatchOverview.openSource(undefined,undefined,'',undefined,materialPurpose());}};
const canvasSkillResultsButton=$('#canvas-skill-results-button');
const canvasSkillResults=canvasTool('./canvas-skill-results.js','initCanvasSkillResults',{address:workspaceAddress,api:rawApi,
 onPreview:(load,onClose)=>showCanvasFilePreview(load,undefined,onClose),canOpenPage:leave,
 async readText(path){
  const response=await fetch(path,{headers:{'X-LayerScene-Token':token}});
  if(!response.ok)throw new Error('原文件暂时不可用，请返回后核对原文件。');
  return response.text();
 },
 async onPage(target){
  await open(target.projectId,target.pageId);
  if(target.candidateId){$('#project-more').open=true;$('#canvas-restyle').open=true;}
  else await canvasObservation.openAt(target.sourceVersionId,target.revisionId);
 }});
canvasSkillResultsButton.onclick=()=>canvasSkillResults.open(project.id);
const canvasRestyleBatch=initCanvasRestyleBatch({address:workspaceAddress,api:rawApi,
 onPreview(preview,onClose){return showCanvasFilePreview(()=>preview,undefined,onClose);},
 async onPage(projectId,pageId){
  if(!leave())return false;
  if(project?.id===projectId&&!$('#editor').hidden){closePanel(false);showStylePage(pageId);}
  else await open(projectId,pageId);
  return true;
 },
 async onSynced({projectId}){
  if(projectId&&project?.id===projectId&&!$('#editor').hidden)acceptProject(await rawApi('/api/projects/'+projectId));
 },
});
const canvasPreview=$('#canvas-file-preview'),canvasPreviewClose=$('#canvas-file-preview-close');
let canvasPreviewFocus=null,canvasPreviewReturn=null;
function closeCanvasFilePreview(){
 canvasPreview.hidden=true;
 for(const element of [$('#home'),$('#editor'),document.querySelector('header')])element.inert=false;
 workspaceAddress.searchParams.delete('canvasPreview');
 history.replaceState(null,'',workspaceAddress.href);
 $('#canvas-file-preview-image').src='';
 $('#canvas-file-observation-image').src='';
 const returnTo=canvasPreviewReturn;canvasPreviewReturn=null;
 if(returnTo){canvasPreviewFocus=null;return returnTo();}
 const fallback=$('#editor').hidden?$('.brand'):$('#fit-button');
 (canvasPreviewFocus?.isConnected&&canvasPreviewFocus!==document.body?canvasPreviewFocus:fallback).focus();
 canvasPreviewFocus=null;
}
canvasPreviewClose.onclick=closeCanvasFilePreview;
canvasPreview.onkeydown=event=>{
 if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeCanvasFilePreview();}
 if(event.key==='Tab'){
  const controls=[...canvasPreview.querySelectorAll('button, a[href], [tabindex="0"]')]
   .filter(control=>!control.disabled&&!control.closest('[hidden]'));
  const first=controls[0],last=controls.at(-1);
  if(event.shiftKey&&document.activeElement===first||!event.shiftKey&&document.activeElement===last){
   event.preventDefault();(event.shiftKey?last:first)?.focus();
  }
 }
};
function openCanvasFilePreview(id){
 return showCanvasFilePreview(()=>rawApi('/api/canvas/preview/'+id),()=>workspaceAddress.searchParams.get('canvasPreview')===id);
}
async function showCanvasFilePreview(load,current=()=>!canvasPreview.hidden,onClose=null){
 const title=$('#canvas-file-preview-title'),status=$('#canvas-file-preview-status'),image=$('#canvas-file-preview-image'),text=$('#canvas-file-preview-text');
 const observation=$('#canvas-file-observation');
 canvasPreviewFocus=document.activeElement;
 canvasPreviewReturn=onClose;
 for(const element of [$('#home'),$('#editor'),document.querySelector('header')])element.inert=true;
 for(const element of [image,text,observation])element.hidden=true;
 title.textContent='文件预览';$('#canvas-file-preview-path').textContent='';
 canvasPreview.hidden=false;canvasPreviewClose.focus();status.textContent='正在读取文件预览…';
 try{
  const preview=await load();
  if(!current())return;
  title.textContent=preview.name;$('#canvas-file-preview-path').textContent=preview.filePath;status.textContent='';
  if(preview.componentObservation){
   const {source,list}=preview.componentObservation;
   $('#canvas-file-observation-path').textContent=list.filePath;
   $('#canvas-file-observation-download').setAttribute('href',list.downloadUrl);
   let select;
   select=renderComponentObservation(observation,{source,list,onSelect:id=>select(id),
    onImageError:()=>{if(current())status.textContent='图片暂时无法显示，可在聊天中重新打开原文件。';}});
   observation.hidden=false;
  }else if(preview.imageUrl){
   image.alt=preview.name;
   image.onerror=()=>{if(current())status.textContent='图片暂时无法显示，可在聊天中重新打开原文件。';};
   image.src=preview.imageUrl;image.hidden=false;
  }else{text.textContent=preview.text;text.hidden=false;}
 }catch(error){if(current())status.textContent=error.message;}
}
async function api(path,body){
 if(body!==undefined&&body.enabled!==false&&pendingDraftWorkbench&&/^\/api\/projects\/[^/]+\/(?:continuous-analysis|continuous-create|suite-request|advance-assembly|advance-scene-visuals|(?:style|restyle)-page-(?:analysis|create)|batch-components\/(?:analyze|advance)|batch-visual\/advance)$/.test(path)){
  const role=componentAnalysisOperation(path)||/(?:create|assembly|scene-visuals|batch-components\/advance)$/.test(path)?'editing':'planning';
  const handoff=dialogueHandoffOptions(path,body);
  return submitWorkflowDraft(path,body,{role},handoff);
 }
 const source=activeWorkflow();
 if(source&&body!==undefined){
  const trigger=document.activeElement;
  if(workflowFeedback?.path===path)clearWorkflowFeedback();
  try{return await rawApi(path,body);}catch(error){
   if(activeWorkflow()===source&&(error.conversationWait||error.preflight)){
    if(error.conversationWait)Object.assign(error,{preparationRequired:true,cancelled:true});
    showWorkflowPreflight(source,error,trigger,path,body);
   }
   throw error;
  }
 }
 return conversations?conversations.request(path,body):rawApi(path,body);
}
const styleCatalog=createGlobalStyleCatalog(rawApi);
const projectCreative=initProjectCreative({api:rawApi,token,catalog:styleCatalog,getProject:()=>project,getPage:currentPage,acceptProject,onReview:()=>projectScreenReview.invalidate(),
 checkSaved(){
  if(dirty||inlineEditor||pending||dragging||[...drafts.values()].some(value=>Object.keys(value).length))throw Error('请先完成编辑并保存工程。');
 }});
const globalStyleLibrary=initGlobalStyleLibrary({canApply:()=>project&&!$('#editor').hidden,apply:projectCreative.openStyle,root:$('#global-style-library'),api:rawApi,catalog:styleCatalog,trigger:$('#global-style-button')});
const subscriptionSettings=initSubscriptionSettings({root:$('#subscription-settings'),api:rawApi,onClose:options=>projectDialogue.refresh(options)});
$('#subscription-settings-button').onclick=()=>subscriptionSettings.open();
const clientSettings=initClientSettings({root:$('#client-settings'),api:rawApi});
$('#client-settings-button').onclick=()=>clientSettings.open();
const runtimeSettings=initRuntimeSettings({getProjectId:()=>project?.id,root:$('#runtime-settings'),api:rawApi,onBack:()=>$('#runtime-settings-button').focus()});
const openRuntimeSettings=()=>runtimeSettings.open();
$('#runtime-settings-button').onclick=openRuntimeSettings;
for(const button of $('#history-actions').querySelectorAll('button'))button.disabled=true;
const batchDeleter=createBatchResourceDeletion({api,getProject:()=>project,async onTask(requestId){
  await openTaskRecords({scope:'project'},taskRecordsButton);
  const row=document.getElementById('task-progress-'+requestId);
  if(row){row.tabIndex=-1;row.focus();row.scrollIntoView({block:'center'});}
  else notice('原任务状态已变化，请在工程任务中核对。','error');
},onSaved:(result,scope)=>{
  project=result;if(scope.kind==='page'){closePanel(false);if(scope.mode==='restore'){activePageId=[...scope.selected][0];$('#project-screen-review-filter').checked=false;}selectedIds.clear();selectedId=null;}
  markDirty(false);render();if(scope.kind==='page'){rememberActivePage();fit();}
  notice(`已${scope.mode==='purge'?'永久删除':scope.mode==='restore'?'恢复':'删除'} ${scope.selected.size} 项并保存。${scope.mode==='delete'?(scope.kind==='reference'?'可在已删除素材恢复。':'可在已删除列表恢复，或撤销本批操作。'):''}`,'success');
}});
function openImageDeletion(kind,id,refresh){
 return run(async()=>{if(inlineEditor)throw new Error('请先完成或取消当前文字编辑');await batchDeleter.open(kind,'delete',[id],refresh);});
}
for(const [id,kind,mode] of [['batch-delete-pages','page','delete'],['batch-purge-pages','page','purge'],['batch-restore-pages','page','restore'],['batch-delete-components','version','delete']])$('#'+id).onclick=()=>run(async()=>{if(inlineEditor)throw new Error('请先完成或取消当前文字编辑');await batchDeleter.open(kind,mode);});
function base(){return `/api/projects/${project.id}`;}
function renderSaveState(){
 const state=$('#save-state');
 state.textContent=saveError?'保存失败':dirty?'有未保存的修改':'已保存';
 state.title=saveError??'';
 $('#save-button').hidden=!(canvasEditing||dirty||saveError);
 $('#history-actions').hidden=!(canvasEditing||showImageVersions);
}
function markDirty(value){dirty=value;renderSaveState();}
const projectStyleSample=initProjectStyleSample({api:rawApi,getProject:()=>project,getPage:currentPage});
const projectScreenReview=initProjectScreenReview({api:rawApi,address:workspaceAddress,getProject:()=>project,getPage:currentPage,
 isVisible:()=>!$('#editor').hidden,canLeave:leave,onProgress:refreshPageProgress,
 async onChange(id,receipt,returnPageId){
  if(project?.id!==id)return;
  const updated=await rawApi('/api/projects/'+id);
  if(project?.id!==id)return;
  const adopted=receipt?.action==='adopt'&&returnPageId===currentPage().id&&receipt.pages.some(row=>row.pageId===returnPageId);
  if(adopted){
   canvasVersionView={kind:'adopted'};canvasEditing=false;
   saveCanvasVersionView();
  }
  acceptProject(updated);
  if(adopted)render();
 },
 onPage(id){
  if(pending||dragging||inlineEditor)return false;
  closePanel(false);showStylePage(id);return true;
 },
 onAnalysis(sourceId){
  if(canvasObservation){
   setCanvasVersion({kind:'adopted'});
   return canvasObservation.openAt(sourceId);
  }
  return $('#reference-button').onclick();
 }});
const projectBatchAttachment=initProjectBatchAttachment({api:rawApi,getProject:()=>project,getPage:currentPage,
 workbenchHref:attachment=>batchWorkbenchAddress({fromPage:true,attachment}),
 canOpen:()=>{
  if(pending||dragging||inlineEditor){notice('请完成当前画布编辑后再打开旧批次。','error');return false;}
  return true;
 },
 onSaved:(saved,{layout=false}={})=>{
  if(project?.id!==saved.id||saved.revision<project.revision)return;
  project=saved;markDirty(!!saved.editorDirty);
  if(layout){canvasObservation.returnToCanvas();showSavedCanvasLayout();}
  render();
  if(layout){fit();focusCanvasView();notice('已切换并保存当前分层版本。','success');}
 }});
const dataLocationSettings=initDataLocationSettings({root:$('#data-location-settings'),api:rawApi,canSelect:()=>{
 if(dirty||inlineEditor||[...drafts.values()].some(value=>Object.keys(value).length))throw new Error('当前工程有未保存的修改或正在编辑的内容，请先保存并完成编辑。');
 if(pending||dragging)throw new Error('请等待当前操作完成后选择数据目录。');
}});
$('#settings-button').onclick=()=>dataLocationSettings.open();
async function run(action,{propagate=false}={}){if(pending||dragging)return;pending=true;$('#project-archive-file').disabled=$('#workspace-import-image').disabled=$('#page-source-choose').disabled=$('#page-source-file').disabled=true;try{await action();}catch(error){if(propagate)throw error;notice(error.message,'error');}finally{pending=false;$('#project-archive-file').disabled=$('#workspace-import-image').disabled=$('#page-source-choose').disabled=$('#page-source-file').disabled=false;flushProject();}}
for(const [id,kind,label] of [['open-projects-folder','projects','工程'],['open-backups-folder','backups','备份']])$('#'+id).onclick=()=>run(async()=>{notice('正在打开'+label+'文件夹…');await api('/api/local-folders/open',{kind});notice('已打开'+label+'文件夹。','success');});
let projectDeletion=null,deleteReturnFocus=null;
let listedProjects=[];
function askProjectDeletion(item,permanent=false){
 const continuation=permanent&&confirmedProjectPurge(item);
 projectDeletion={...(continuation||{id:item.id,revision:item.revision,archiveId:item.archiveId,
  operationId:crypto.randomUUID(),deleteBackups:item.deleteBackups===true}),permanent,scopeLocked:!!(continuation||item.purgePending)};deleteReturnFocus=document.activeElement;
 $('#project-delete-title').textContent=permanent?'永久删除工程':'删除工程';
 $('#project-delete-backups-label').hidden=!permanent;$('#project-delete-backups-note').hidden=!permanent;$('#project-delete-backups').checked=projectDeletion.deleteBackups;$('#project-delete-backups').disabled=projectDeletion.scopeLocked||!permanent;
 $('#project-delete-summary').textContent=permanent?'永久删除“'+item.name+'”？工程内的全部页面、原始素材和历史文件将从本机清除，无法恢复。未勾选下方选项时保留备份，Codex聊天保留。':'删除“'+item.name+'”？工程将移入已删除工程，可恢复全部页面、素材和聊天绑定。';
 $('#project-delete-warning').textContent=permanent?'已发出的任务不会取消；迟到结果不能写入此工程。':'已发出的任务不会取消。工程移入「已删除工程」后，须先恢复才能核对原任务。';
 $('#project-delete-apply').textContent=permanent?'永久删除':'确认删除工程';$('#project-delete-apply').classList.toggle('danger',permanent);
 $('#project-delete-error').hidden=true;$('#project-delete-confirm').hidden=false;
 $('#home').inert=true;document.querySelector('header').inert=true;$('#project-delete-cancel').focus();
}
function closeProjectDeletion(){
 projectDeletion=null;$('#project-delete-confirm').hidden=true;$('#home').inert=false;document.querySelector('header').inert=false;
 if(deleteReturnFocus?.isConnected)deleteReturnFocus.focus();else $('#refresh-list').focus();
}
const recentProjectsKey='layerscene-recent-project-pages';
function recentProjects(){
 try{
  const entries=JSON.parse(localStorage.getItem(recentProjectsKey));
  if(Array.isArray(entries))return entries.filter(item=>canvasIdPattern.test(item?.projectId)&&canvasIdPattern.test(item?.pageId));
 }catch{}
 return [];
}
function rememberRecentProject(projectId,pageId){
 const entries=recentProjects();
 if(entries[0]?.projectId===projectId&&entries[0]?.pageId===pageId)return;
 const previous=entries.filter(item=>item.projectId!==projectId).slice(0,4);
 try{localStorage.setItem(recentProjectsKey,JSON.stringify([{projectId,pageId},...previous]));}catch{}
}
function renderRecentProjects(projects){
 const root=$('#recent-projects');
 root.replaceChildren();
 for(const {projectId,pageId} of recentProjects()){
  const item=projects.find(project=>project.id===projectId&&!project.deleted);
  if(!item)continue;
  const button=document.createElement('button');
  button.type='button';button.textContent=item.name;
  button.onclick=()=>run(async()=>{
   if(!leave())return;
   await open(projectId,pageId,{allowMissingPage:true});
  });
  root.append(button);
 }
 $('#recent-projects-section').hidden=!root.children.length;
}
$('#canvas-copy-link').onclick=async()=>{
 if(!project||$('#editor').hidden)return;
 const url=new URL('/',workspaceAddress.href);
 url.search=new URLSearchParams({canvas:workspaceAddress.searchParams.get('canvas'),projectId:project.id,pageId:currentPage().id});
 const field=$('#canvas-link-field'),fallback=$('#canvas-link-fallback');
 field.value=url.href;fallback.hidden=true;
 try{
  await window.navigator.clipboard.writeText(url.href);
  notice('已复制当前工程和界面的画布地址。','success');
 }catch{
  fallback.hidden=false;field.select();
 }
};
async function list(retry=false){
 let entries;
 try{entries=await api('/api/projects?includeDeleted=1'+(retry?'&retry=1':''));}
 catch(error){
  $('#projects').textContent='工程列表读取失败。请检查数据位置后点击“刷新列表”。';
  $('#deleted-projects').hidden=true;
  $('#batch-delete-projects').disabled=$('#batch-purge-projects').disabled=true;
  listedProjects=[];
  throw error;
 }
 if(retry)$('#notice').hidden=true;
 renderRecentProjects(entries);$('#projects').replaceChildren();$('#deleted-project-list').replaceChildren();$('#deleted-projects').hidden=!entries.some(p=>p.deleted);
 listedProjects=entries;
 $('#batch-delete-projects').disabled=!entries.some(item=>!item.deleted);
 $('#batch-purge-projects').disabled=!entries.some(item=>item.deleted);
 if(!entries.some(p=>!p.deleted))$('#projects').textContent='还没有本地工程。';
 for(const item of entries){const row=document.createElement('div');row.className='project-row';const label=document.createElement('span');label.textContent=item.name;const file=document.createElement('small');file.className='project-file';file.textContent=item.projectFileMissing?'工程文件已清除，待完成剩余清理':'工程文件：'+(item.projectFile??item.id+'/project.json');label.append(file);const button=document.createElement('button');
 if(item.deleted){button.textContent='恢复工程';button.id='restore-project-'+item.id;button.disabled=!!item.purgePending;button.onclick=()=>run(async()=>{await api('/api/projects/'+item.id+'/restore-project',{operationId:crypto.randomUUID()});await list();notice('工程已恢复，原页面、素材和聊天绑定保留。','success');});const remove=document.createElement('button');remove.textContent=item.purgePending?'重试删除':'删除';remove.id='purge-project-'+item.id;remove.className='danger';remove.onclick=()=>askProjectDeletion(item,true);row.append(label,button,remove);$('#deleted-project-list').append(row);}
 else{button.textContent='打开';button.onclick=()=>run(async()=>{if(!leave())return;await open(item.id);});const remove=document.createElement('button');remove.textContent='删除工程';remove.id='delete-project-'+item.id;remove.onclick=()=>askProjectDeletion(item);row.append(label,button,remove);$('#projects').append(row);}}
}
async function deleteProjectEntry({id,permanent:_permanent,scopeLocked:_scopeLocked,...input},permanent){
 const {revision,operationId}=input;
 const result=await api('/api/projects/'+id+(permanent?'/purge-project':'/delete-project'),permanent?{...input,confirmed:true}:{revision,operationId});
 if(!permanent&&result.deleted!==true)throw Object.assign(new Error('工程已恢复，请刷新列表后重新选择。'),{status:409});
 if(project?.id===id){project=null;deferredProject=null;positionStorage.removeItem('layerscene-last-project');codexPanel.selectionChanged();}
 return result;
}
const previewProjectBackups=({id,revision,archiveId})=>api('/api/projects/'+id+'/preview-project-purge',{revision,archiveId});
const batchProjectDeletion=createBatchProjectDeletion({
 previewBackups:previewProjectBackups,
 remove:deleteProjectEntry,refresh:list,run
});
for(const [id,permanent] of [['batch-delete-projects',false],['batch-purge-projects',true]]){
 const trigger=$('#'+id);
 trigger.onclick=()=>{
  if(pending||dragging)return;
  batchProjectDeletion.open(listedProjects.filter(item=>Boolean(item.deleted)===permanent),permanent,trigger);
 };
}
$('#project-delete-cancel').onclick=()=>{if(!$('#project-delete-apply').disabled)closeProjectDeletion();};
$('#project-delete-confirm').onkeydown=event=>{
 if(event.key==='Escape'){event.preventDefault();if(!$('#project-delete-apply').disabled)closeProjectDeletion();}
 if(event.key==='Tab'){const buttons=[...Array.from($('#project-delete-confirm').querySelectorAll('input')),...Array.from($('#project-delete-confirm').querySelectorAll('button'))].filter(b=>!b.hidden&&!b.disabled),first=buttons[0],last=buttons.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}
};
$('#project-delete-apply').onclick=()=>run(async()=>{
 const frozen=projectDeletion;if(!frozen)return;if(!frozen.scopeLocked)frozen.deleteBackups=$('#project-delete-backups').checked;$('#project-delete-backups').disabled=true;$('#project-delete-apply').disabled=true;$('#project-delete-error').hidden=true;
 try{
  if(frozen.permanent&&!frozen.scopeLocked&&frozen.deleteBackups){
   const {files,unidentified}=await previewProjectBackups(frozen);
   frozen.backupFiles=files;frozen.backupUnidentified=unidentified;
  }
  if(frozen.permanent){
   const {permanent,scopeLocked,...input}=frozen;
   rememberProjectPurge(input);
  }
  const result=await deleteProjectEntry(frozen,frozen.permanent);
  if(frozen.permanent)forgetProjectPurge(frozen);
  await list();closeProjectDeletion();notice(frozen.permanent?(frozen.deleteBackups?'工程已永久删除，已清理 '+result.backupsDeleted+' 份关联备份。'+(result.unidentifiedBackups?'另有 '+result.unidentifiedBackups+' 个文件无法确认归属，已保留。':'')+'外部另存副本与Codex聊天保留。':'工程已永久删除。备份和Codex聊天保留。'):'工程已移入已删除工程，可恢复；原素材与聊天保留。','success');
 }catch(error){
  if(canRetryProjectDeletion(error)&&(!frozen.deleteBackups||frozen.backupFiles||frozen.scopeLocked))frozen.scopeLocked=true;
  else if(frozen.permanent){
   forgetProjectPurge(frozen);
   if(frozen.scopeLocked){
    try{
     await list();
     if(!listedProjects.find(item=>item.id===frozen.id)?.purgePending)closeProjectDeletion();
    }catch(refreshError){notice(error.message+' 工程列表刷新失败：'+refreshError.message,'error');return;}
   }
  }
  if(projectDeletion===frozen){$('#project-delete-error').textContent=error.message;$('#project-delete-error').hidden=false;}
  notice(error.message,'error');
 }
 finally{$('#project-delete-apply').disabled=false;$('#project-delete-backups').disabled=!!projectDeletion?.scopeLocked;}
});
let analysisClose=null;
function askAnalysisClose(projectId,request,onClosed){
 analysisClose={projectId,requestId:request.requestId,operationId:crypto.randomUUID(),onClosed,returnFocus:document.activeElement};
 $('#analysis-close-summary').textContent=analysisFeedback(request);
 $('#analysis-close-error').hidden=true;$('#analysis-close-confirm').hidden=false;
 $('#project-delete-confirm').inert=true;$('#home').inert=true;$('#editor').inert=true;$('#workflow-panel').inert=true;document.querySelector('header').inert=true;$('#analysis-close-cancel').focus();
}
function hideAnalysisClose(){
 const focus=analysisClose?.returnFocus;analysisClose=null;$('#analysis-close-confirm').hidden=true;
 $('#project-delete-confirm').inert=false;$('#home').inert=!$('#project-delete-confirm').hidden;$('#editor').inert=false;$('#workflow-panel').inert=false;document.querySelector('header').inert=!$('#project-delete-confirm').hidden;
 if(focus?.isConnected)focus.focus();
}
$('#analysis-close-cancel').onclick=()=>{if(!$('#analysis-close-apply').disabled)hideAnalysisClose();};
$('#analysis-close-confirm').onkeydown=event=>{
 if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!$('#analysis-close-apply').disabled)hideAnalysisClose();}
 if(event.key==='Tab'){const first=$('#analysis-close-cancel'),last=$('#analysis-close-apply');if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}
};
$('#analysis-close-apply').onclick=async()=>{
 if(!analysisClose||$('#analysis-close-apply').disabled)return;const frozen=analysisClose;$('#analysis-close-apply').disabled=true;$('#analysis-close-cancel').disabled=true;
 try{const p=await rawApi('/api/projects/'+frozen.projectId+'/close-analysis',{requestId:frozen.requestId,operationId:frozen.operationId,confirmed:true});hideAnalysisClose();await frozen.onClosed?.(p);notice('已结束此次分析等待并保存。原记录保留，未重新派发。','success');}
 catch(error){$('#analysis-close-error').textContent=error.message;$('#analysis-close-error').hidden=false;}
 finally{$('#analysis-close-apply').disabled=false;$('#analysis-close-cancel').disabled=false;}
};
function leave(){return !dirty||confirm('当前修改尚未保存。服务运行期间可返回继续编辑；是否离开？');}
async function open(id,pageId,{allowMissingPage=false}={}){
 let p;
 try{p=await api(`/api/projects/${id}`);}
 catch(error){
  if(error.status!==404)throw error;
  p=await api(`/api/projects/${id}/open`,{onlyIfClosed:true});
 }
 if(pageId&&!p.pages.some(page=>page.id===pageId)){
  if(!allowMissingPage)throw new Error('指定界面在该工程中已不存在。可从工程列表重新选择。');
  pageId=undefined;
 }
 if(!p.pages.length){
  const batch=latestCanvasBatch(p);
  if(!batch||!canvasBatchOverview)throw new Error('工程尚无可打开的界面，可从原聊天查看导入批次并重试。');
  updateCanvasAddress(id);
  if(!['canvasBatch','canvasComponentBatch'].some(key=>workspaceAddress.searchParams.has(key)))await canvasBatchOverview.open(batch.operationId,id);
  return;
 }
 showProject(p,pageId);
 notice('工程已打开。','success');
}
function pageVersionViewKey(projectId=project.id){return ['layerscene-version-view',viewScope,projectId,currentPage().id].join(':');}
function saveCanvasVersionView(){
 const mode=showImageVersions?'versions':canvasEditing?'layers':'preview';
 try{positionStorage.setItem(pageVersionViewKey(),JSON.stringify({canvasVersionView,mode,returnToImageVersions}));}catch{}
}
function storedLayerView(){
 const view=pageViews.get(project.id+':'+currentPage().id);
 if(view)return view;
 try{
  const saved=JSON.parse(positionStorage.getItem(pageVersionViewKey()+':layers'));
  if(saved?.zoom>0&&[saved.zoom,saved.left,saved.top].every(Number.isFinite))return saved;
 }catch{}
 return null;
}
function rememberLayerView(){
 if(!project||showImageVersions||$('#editor').hidden)return;
 const viewport=$('#viewport');
 if(!viewport.clientWidth||!viewport.clientHeight)return;
 const view={zoom:layerCanvas.zoom,...layerCanvas.pan,left:viewport.scrollLeft,top:viewport.scrollTop,ids:[...selectedIds]};
 pageViews.set(project.id+':'+currentPage().id,{...view,candidatePreview});
 try{positionStorage.setItem(pageVersionViewKey()+':layers',JSON.stringify(view));}catch{}
}
function rememberPageView(){
 if(!project||$('#editor').hidden)return;
 rememberLayerView();
 saveCanvasVersionView();
}
function restoreLayerSelection(view){
 const page=currentPage();
 selectedIds.clear();
 for(const id of Array.isArray(view?.ids)?view.ids:[])if(targetFor(page,id))selectedIds.add(id);
 selectedId=[...selectedIds].at(-1)??null;
 candidatePreview=view?.candidatePreview??null;
}
function restorePageSelection({workspace,opening=false}={}){
 const view=storedLayerView();
 let saved;
 try{saved=JSON.parse(positionStorage.getItem(pageVersionViewKey()));}catch{}
 restoreLayerSelection(view);
 const query=workspaceAddress.searchParams;
 const targetMatches=query.get('projectId')===project.id&&(!query.has('pageId')||query.get('pageId')===currentPage().id);
 const graphTarget=targetMatches&&(query.get('view')==='versions'||query.has('nodeId')||query.has('componentNode'));
 const restorationLink=targetMatches&&restorationTarget(project);
 const layerTarget=targetMatches&&(query.get('view')==='layers'||restorationLink);
 const deliveryLink=targetMatches&&query.has('deliveryReceipt');
 canvasVersionView=saved?.canvasVersionView??null;
 if(workspace){
  clearImageVersionLocation();
  query.set('view',workspace);
  saveCanvasVersionView();
  return;
 }
 let mode=opening?'versions':saved?.mode??'versions';
 if(graphTarget||deliveryLink)mode='versions';
 if(layerTarget&&!graphTarget)mode='layers';
 showImageVersions=mode==='versions';
 canvasEditing=mode==='layers';
 returnToImageVersions=canvasEditing&&(saved?.returnToImageVersions===true||layerTarget&&!restorationLink);
 if(!canvasEditing&&matchesAdoptedCanvasView(project,currentPage().id,canvasVersionView)){
  canvasVersionView={kind:'adopted'};saveCanvasVersionView();
 }
}
function restorePageView(){
 if(showImageVersions)return;
 const view=storedLayerView();
 layerCanvas.restore(view);
}
function showProject(p,pageId,sourceProjectId){
 rememberPageView();
 projectOnboarding.close(false);onboardingSummary.textContent='';
 $('#page-create-form').hidden=true;pageCreation=null;
 inlineEditor?.preserve();closePanel(false);project=p;saveError=null;saveSequence++;
 const preferred=pageId??lastPage(sourceProjectId??p.id);
 activePageId=p.pages.find(page=>page.id===preferred)?.id??p.pages[0].id;
 rememberActivePage();
 if(sourceProjectId&&preferred===activePageId){
  try{
   const view=positionStorage.getItem(pageVersionViewKey(sourceProjectId)+':layers');
   if(view)positionStorage.setItem(pageVersionViewKey()+':layers',view);
  }catch{}
 }
 deferredProject=null;inlineEditor=null;selectedId=null;selectedIds.clear();missing.clear();
 for(const id of ['home','reference-planning','component-generation','visual-drafts'])$('#'+id).hidden=true;
 $('#editor').hidden=false;paintSidebarWidth();
 for(const action of ['save','backup','assets','style','reference','generation','experience','task-recovery','visual','export','project-dialogue','conversation'])$('#'+action+'-button').disabled=false;
 for(const button of $('#history-actions').querySelectorAll('button'))button.disabled=false;
 $('#project-title').textContent=p.name;
 $('#project-title').title=p.name;
 closePageRename();
 if(!canvasAddress)positionStorage.setItem('layerscene-last-project',p.id);
 projectDelivery.resetPage();projectDeliveryState=null;layeredProgress.clear();canvasTaskRead=null;
 markDirty(!!p.editorDirty);restorePageSelection({opening:true});render();requestAnimationFrame(restorePageView);
 void projectScreenReview.restore();
 void conversations?.resume(p.id);
}
function fit(){if(project)layerCanvas.restore();}
function select(id,additive=false){
  if(inlineEditor&&id!==selectedId)inlineEditor.preserve();
  if(id&&!targetFor(currentPage(),id))id=null;
  if(!additive)selectedIds.clear();
  if(id){if(additive&&selectedIds.has(id))selectedIds.delete(id);else selectedIds.add(id);}
  selectedId=[...selectedIds].at(-1)||null;
  const page=currentPage();
  document.querySelectorAll('.instance').forEach(n=>{const layer=page.instances.find(l=>l.id===n.dataset.id);n.classList.toggle('selected',selectedIds.has(n.dataset.id)||selectedIds.has(layer?.groupId));});
  rememberLayerView();
  layerControls.sync();properties();renderCanvasEditing();codexPanel.selectionChanged();conversations?.render();flushProject();workspaceNavigation?.refresh();
}
function selectPageSource(source){if(readOnlyCanvasPreview())return;const own={projectId:project.id,pageId:currentPage().id};return run(async()=>{
 const result=await api(`/api/projects/${own.projectId}/place-page-source`,{pageId:own.pageId,referenceId:source.id,sourceSha256:source.sha256});
 if(project?.id!==own.projectId)return;project=result.project;markDirty(true);render();if(currentPage().id===own.pageId)select(result.instanceId);notice('已选中原图，可移动、缩放和旋转；原始文件保留，请保存工程。','success');
});}
async function layerCommand(command){if(readOnlyCanvasPreview())return;return run(async()=>{
  if(command.action==='delete'&&inlineEditor)throw new Error('请先完成或取消当前文字编辑');
  try{project=await api(`${base()}/layers`,{...command,pageId:currentPage().id,expectedRevision:project.revision});}
  catch(error){return reviewProjectConflict(error);}
  if(command.action==='group')select(currentPage().groups.at(-1).id);
  if(command.action==='ungroup')select(null);
  if(command.action==='delete')select(null);
  markDirty(true);render();notice(command.action==='delete'?'已删除当前页面选中图层；原素材及其他页面保留，可撤销或保存。':'图层已更新，请保存工程。','success');
});}
async function historyCommand(action){
 if(!project||$('#editor').hidden||(!showImageVersions&&readOnlyCanvasPreview()))return;
 return run(async()=>{
  await imageVersions.whenLayoutSaved();
  project=await api(`${base()}/${action}`,{});
  markDirty(project.editorDirty!==false);render();
  if(showImageVersions&&project.editorDirty===false)await imageVersions.refresh();
  notice(action==='undo'?'已撤销上一步操作。':'已重做上一步操作。','success');
 });
}
function artInteraction(page,layer){
  return layer.interactable??(layer.controlId?page.instances.find(item=>item.controlId===layer.controlId&&item.interactable!=null)?.interactable:null)??null;
}
function properties(){
  const page=currentPage(),layer=renderLayerProperties({page,selection:[...selectedIds],message:$('#selection-empty'),
    fields:$('#properties-form'),textForm:$('#text-form')});
  $('#export-layer').hidden=selectedIds.size!==1||!['image','text'].includes(layer?.type);
  layerMaterialVersions.hidden=selectedIds.size!==1||layer?.type!=='image';
  layerExportMode.hidden=layerMaterialVersions.hidden;
  replaceLayerImage.hidden=layerMaterialVersions.hidden;
  replaceLayerImage.disabled=!replaceLayerImage.hidden&&isLocked(page,layer);
  reviseLayerImage.hidden=replaceLayerImage.hidden;
  reviseLayerImage.disabled=replaceLayerImage.disabled;
  reviseLayerImage.title=reviseLayerImage.disabled?'解锁图片图层后可以导入修订版。':'';
  replaceLayerImage.title=replaceLayerImage.disabled?'解锁图片图层后可以更换图片。':'';
  if(!layer)return;
  $('#properties-form').querySelector('button').disabled=isLocked(page,layer);
  const state=$('#art-layer-state');
  state.hidden=layer.type==='group'||project.artDelivery?.pageId!==page.id||!project.requiredFeatures?.includes('instance-grayscale-v1');
  if(!state.hidden){
    const {grayscale,interactable}=$('#properties-form').elements;
    grayscale.disabled=interactable.disabled=isLocked(page,layer);
    const gray=layer.presentation?.grayscale??0;
    if(grayscale.options.length>2)grayscale.remove(2);
    if(gray>0&&gray<1)grayscale.add(new Option('保留灰度 '+gray,String(gray)));
    grayscale.value=String(gray);
    interactable.value=String(artInteraction(page,layer)??'');
  }
  const layerName=$('#properties-form').elements.name;
  $('#image-layer-name').hidden=layer.type!=='image';layerName.disabled=isLocked(page,layer)||layer.type!=='image';layerName.value=layer.name;
  $('#selected-name').textContent=canvasLayerName(project,page.id,layer);

  if(layer.type==='group'){
    $('#original-size').textContent='图层组 · 只调整 X、Y 移动所有成员';
    $('#version-info').textContent='在图层列表选择成员，或双击画布成员可返回独立编辑。';
  }else if(layer.type==='text'){
    $('#original-size').textContent='独立文字层';
    $('#version-info').textContent='内容与样式保存在当前文字层；底板图片单独保存。';
    $('#text-form').elements.name.value=layer.name;
  }else{
    const version=project.versions.find(v=>v.id===layer.versionId), component=project.components.find(c=>c.id===layer.componentId);
    $('#original-size').textContent=version?`原始图片 ${version.width} × ${version.height} 像素`:'素材版本缺失；布局仍可编辑';
    const text=component?.textTreatment;
    $('#version-info').textContent=`${layer.sourceImage?'整张界面原图；原始文件保留，组件与文字可继续分析制作。':text?.kind==='artwork'?`艺术字由图片承载：${text.content}。`:'底板或图案；普通文案由独立文字层承载。'}组件 ${layer.componentId}；版本 ${layer.versionId}；原图 ${version?.originalFile??'待恢复'}${layer.reuse?`；复用依据：${layer.reuse.assessment}`:''}`;
  }
  const draft=drafts.get(draftKey());if(draft)for(const [id,values]of Object.entries(draft))for(const [name,value]of Object.entries(values))$('#'+id).elements[name].value=value;
}
function fontWarnings(){
  const region=$('#dependency-warning');region.replaceChildren();
  for(const layer of currentPage().instances.filter(n=>n.type==='text')){
    if(fontAvailable(layer.style.fontFamily))continue;
    const warning=document.createElement('button');warning.className='font-warning';
    warning.textContent=`缺失字体：${layer.style.fontFamily}；图层：${layer.name}。点击定位。`;
    warning.onclick=()=>{select(layer.id);$(`.instance[data-id="${layer.id}"]`)?.scrollIntoView({block:'nearest',inline:'nearest'});};region.append(warning);
  }
  region.hidden=!region.childElementCount;
  if(!region.hidden){const help=document.createElement('p');help.textContent='当前使用替代字体显示，原字体配置保留。安装该字体后重开工程。';region.append(help);}
}
function currentAssemblyProgress(page){
 const candidates=currentPageAssemblies(project,page.id);if(!candidates.length)return null;
 const fingerprint=p=>JSON.stringify([project.id,project.revision,p,pageDraft(project,p.id)?.digest,visualPageState(project,p.id).selection?.candidateId,currentPageAssemblies(project,p.id).map(b=>[b.id,b.interfaceVersionId,b.listDigest,b.source?.id,b.source?.sha256,b.appliedPlanDigest,b.review])]),key=fingerprint(page),cached=assemblyProgress.get(page.id);
 if(cached?.key===key)return cached.progress;
 const entry={key,progress:null};assemblyProgress.set(page.id,entry);
 Promise.all(candidates.map(batch=>api(`${base()}/assembly-state/${batch.id}`))).then(states=>{
  const current=project?.pages.find(p=>p.id===page.id);if(!current||assemblyProgress.get(page.id)!==entry||fingerprint(current)!==key)return;
  const actions=states.map((state,i)=>{const batch=candidates[i];if(state.preservation?.coverage==='partial')return null;if(batch.review&&(batch.review.planDigest!==batch.appliedPlanDigest||state.pageDigest!==batch.review.pageDigest))return null;if(state.status==='complete'&&state.layout?.status==='pass')return 'ready';if(state.layout?.status==='revise')return 'revise';if(state.status==='awaiting_layout_review')return 'review';return null;});
  const action=['revise','review','ready'].find(key=>actions.includes(key));
  if(action)entry.progress={label:{revise:'布局需调整',review:'待整屏审核',ready:'画布可编辑'}[action],needsReview:action!=='ready'};
  refreshPageProgress();
 }).catch(()=>{if(assemblyProgress.get(page.id)===entry)assemblyProgress.delete(page.id);});
 return null;
}
function pageProgress(page){
 const labels={submitting:'正在提交',queued:'排队中',running:'制作中',dispatched:'等待原返回',unknown:'结果待核实',
  interrupted:'等待继续',quality_failed:'审核未通过',save_failed:'原结果待补存',result_unverified:'成果归属待核对',
  awaiting_review:'待审核',revision_required:'需要复核原稿',paused:'已暂停'};
 const retired=t=>(project.executionStops??[]).some(stop=>stop.kind==='unstarted-batch'&&(stop.members.some(m=>m.taskId===t.id||m.requestId===t.requestId)||stop.approvals.some(a=>a.approvalId===t.approval?.id)));
 const componentRequests=(project.componentGeneration?.tasks??[]).map(t=>({...t.request,requestId:t.requestId??t.request?.requestId,pageId:t.pageId,status:retired(t)?'stopped':t.requestStatus??t.request?.status,execution:['waiting','ready'].includes(t.scheduling?.state)?t.scheduling:t.request?.execution}));
 const placedVisual=latestCanvasVisual(project,page.id);
 let visualRequests=project.visualDrafts?.requests??[];
 if(placedVisual){
  const placedRequest=placedVisual.requestId&&visualRequests.find(r=>r.requestId===placedVisual.requestId);
  const placedAt=Date.parse(placedRequest?.createdAt??placedVisual.createdAt);
  visualRequests=visualRequests.filter(r=>r!==placedRequest&&!(Date.parse(r.createdAt)<placedAt));
 }
 const pageRequests=[...visualRequests,...(project.referencePlanning?.requests??[]),...componentRequests].filter(r=>(r.pageId??r.context?.pageId)===page.id).sort((a,b)=>String(a.createdAt??'').localeCompare(String(b.createdAt??'')));
 const requests=pageRequests.filter(r=>!project.portableRecovery?.requestIds?.includes(r.requestId));
 if(!placedVisual&&!requests.length&&pageRequests.length)return {label:'历史记录'};
 const active=requests.filter(r=>!['completed','failed','closed','stopped'].includes(r.status)).at(-1);
 if(active){
  const label=active.status==='queued'&&active.execution?.queueReason?'排队中 · '+active.execution.queueReason:labels[active.status]??'处理中';
  return {label,task:true,needsReview:['unknown','interrupted','quality_failed','save_failed','result_unverified','awaiting_review','revision_required'].includes(active.status)};
 }
 if(requests.at(-1)?.status==='stopped')return {label:'已停止'};
 if(requests.at(-1)?.status==='failed')return {label:'需要处理',needsReview:true,task:true};
 const screen=projectScreenReview.page(page.id),screenLabel=projectScreenReview.label(page.id);
 if(adoptedImageVersion(page)?.kind==='layered'){
  const progress=layeredPageProgress(page);
  return screen?.stage==='needs-repair'?{...progress,label:'整图需返修 · '+progress.label,needsReview:true}:progress;
 }
 if(screen?.stage==='needs-repair')return {label:screenLabel,needsReview:true};
 if(!placedVisual&&screenLabel&&screen.stage!=='component-analysis')return {label:screenLabel};
 const analysis=project.referencePlanning?.requests.filter(r=>r.context?.pageId===page.id&&belongsToCurrentVersion(project,page.id,r.context)).at(-1),issue=analysisResultIssue(analysis);
 if(issue)return {label:issue,needsReview:true,task:true};
 const draft=pageDraft(project,page.id),visual=visualPageState(project,page.id);
 if(draft){const assembly=currentAssemblyProgress(page);if(assembly)return assembly;if(!project.referencePlanning.approvals.some(a=>a.digest===draft.digest&&a.pageId===page.id&&belongsToCurrentVersion(project,page.id,a)))return {label:'清单待确认',needsReview:true};}
 if(placedVisual)return {label:'已入画布'};
 if(screen?.stage==='component-analysis'&&screen.selection){
  const candidate=visual.candidates.find(item=>item.id===screen.selection.candidateId);
  const reference=project.referencePlanning?.references.find(item=>item.id===visual.selection?.referenceId&&visual.selection?.candidateId===candidate?.id);
  const list=(project.canvasComponentLists??[]).findLast(item=>item.pageId===page.id&&
   (candidate&&item.sourceVersionId===candidate.id&&item.sourceSha256===candidate.sha256||
    reference&&item.sourceVersionId===reference.id&&item.sourceSha256===reference.sha256));
  const layout=page.canvasLayoutVersions,key=layout?.current,restored=layout?.restorations?.[key];
  const attached=project.canvasBatchAttachments?.some(record=>record.pageId===page.id&&record.restorations.some(version=>
   key===`${record.batchId}:${record.itemId}:${version.id}`&&version.sourceSha256===(reference??candidate)?.sha256));
  if(attached||restored&&list&&restored.revisionId===list.id&&restored.sourceSha256===list.sourceSha256)return {label:'画布可编辑'};
  if(list)return list.approvals?.length?{label:'组件制作'}:{label:'清单待确认',needsReview:true};
  if(draft)return {label:'组件制作'};
  return {label:screenLabel};
 }
 if(page.instances.length)return {label:'画布可编辑'};
 if(draft)return {label:'组件制作'};
 if(visual.selection)return {label:'可分析组件'};
 if(visual.candidates.length)return {label:'视觉稿待选择',needsReview:true};
 if(visual.input)return {label:'视觉稿待提交'};
 if(pageSourceImage(project,page.id))return {label:'原图就绪'};
 return {label:'选择创作起点'};
}
const pageListPreferenceKey='layerscene-canvas-page-list';
const pageListBreakpoint=window.matchMedia?.('(min-width: 901px)');
const pageListToggle=$('#canvas-page-list-toggle'),pageListPanel=$('#canvas-page-list');
let pageListPreference=localStorage.getItem(pageListPreferenceKey),hideListForLayerEditing=false;
function updatePageListVisibility(){
 if(!canvasEditing)hideListForLayerEditing=false;
 const preferredOpen=pageListPreference===null?(pageListBreakpoint?.matches??true):pageListPreference==='open';
 const open=preferredOpen&&!hideListForLayerEditing;
 if(!open&&within(document.activeElement,pageListPanel))pageListToggle.focus();
 pageListPanel.hidden=!open;
 pageListToggle.setAttribute('aria-expanded',String(open));
 pageListToggle.title=open?'收起界面列表':'展开界面列表';
 pageListToggle.setAttribute('aria-label',pageListToggle.title);
}
pageListToggle.onclick=()=>{
 hideListForLayerEditing=false;
 pageListPreference=pageListPanel.hidden?'open':'closed';
 localStorage.setItem(pageListPreferenceKey,pageListPreference);
 updatePageListVisibility();
};
pageListBreakpoint?.addEventListener('change',updatePageListVisibility);
function paintPageListEntry(button,page){
 const {label:stage,needsReview}=pageProgress(page);
 button.dataset.needsReview=String(!!needsReview);
 const dual=currentImageAdoption(page,false)&&currentImageAdoption(page,true);
 const caption=[page.name,page.businessState,dual?'已采用整图 · 已采用分层稿':null,stage].filter(Boolean).join(' · ');
 const adoption=adoptedImageVersion(page);
 button.dataset.layered=String(adoption?.kind==='layered');
 button.dataset.adoptedAt=adoption?.adoptedAt??'';
 const thumbnail=adoption?adoption.kind==='layered'?
  base()+'/pages/'+page.id+'/image-version-canvas/nodes/'+adoption.nodeId+'/versions/'+adoption.versionId+'/thumbnail':
  '/api/canvas/component-observation/image?'+new URLSearchParams({projectId:project.id,pageId:page.id,sourceVersionId:adoption.componentSource?.versionId??adoption.versionId}):
  adoptedCanvasVersion(page)?.imageUrl??originalCanvasVersion(page)?.imageUrl;
 if(button.textContent===caption&&button.dataset.thumbnail===thumbnail)return;
 button.textContent=caption;
 if(!thumbnail){delete button.dataset.thumbnail;return;}
 button.dataset.thumbnail=thumbnail;
 const image=document.createElement('img');
 image.alt='';image.loading='lazy';image.decoding='async';image.draggable=false;
 image.onerror=()=>image.remove();
 image.src=thumbnail;button.append(image);
}
let canvasTaskRead;
function refreshCanvasTaskStatus(page,{poll=false}={}){
 const root=$('#canvas-task-status'),message=$('#canvas-task-message'),openRecord=$('#canvas-task-open'),projectId=project.id;
 const previous=canvasTaskRead;
 const samePage=previous?.projectId===projectId&&previous.pageId===page.id;
 if(!samePage)root.hidden=true;
 const now=Date.now();
 if(samePage&&(previous.loading||previous.revision===project.revision&&
   (!poll||!previous.active&&now-previous.checkedAt<15000)))return;
 const request={projectId,pageId:page.id,revision:project.revision,checkedAt:now,loading:true};
 canvasTaskRead=request;
 rawApi(`/api/projects/${projectId}/task-recovery?`+new URLSearchParams({pageId:page.id})).then(value=>{
  if(canvasTaskRead!==request||project?.id!==projectId||currentPage()?.id!==page.id||$('#editor').hidden)return;
  const terminal=['completed','failed','quality_failed','closed','stopped'];
  const edits=(value.imageEdits??[]).map(edit=>({...edit,stage:'edit',state:edit.status==='queued'?'registered':edit.status}));
  const records=[...value.tasks,...edits];
  request.active=records.some(task=>!task.archived&&!terminal.includes(task.state))||value.analysisTasks.some(task=>!terminal.includes(task.status))||
   value.reuseRecords.some(record=>!record.receipt||!['completed','failed','rejected'].includes(record.receipt.status));
  const task=records.sort((a,b)=>String(a.updatedAt??a.createdAt??'').localeCompare(String(b.updatedAt??b.createdAt??''))).at(-1);
  const reuse=value.reuseRecords.at(-1),analysis=value.analysisTasks.at(-1);
  const state={unknown:'结果待核实',interrupted:'等待继续',failed:'原请求失败',quality_failed:'原候选审核未通过',
   save_failed:'原结果待补存',awaiting_review:'待审核原候选',candidate_ready:'候选待比较采用',
   revision_required:'需要复核原稿',result_unverified:'成果归属待核对',completed:'原成果已保存',closed:'分析已结束',
   stopped:'已停止',paused:'已暂停',queued:'排队中',running:'执行中',reserved:'已领取许可',stopping:'等待原调用收尾'};
  const labels={visual:'整图',analysis:'组件分析',component:'组件制作',edit:'图版改图'};
  if(task)message.textContent=[labels[task.stage],taskProgressLabels[task.progress??task.state]??state[task.state]??task.result??task.state,task.requestId,task.reason,task.layerLayoutReview?.status==='confirmed'?'分层复验已确认':task.layerLayoutReview?'分层复验已失效':null].filter(Boolean).join(' · ');
  else if(analysis)message.textContent=['订阅分析',state[analysis.status]??analysis.status,analysis.requestId,analysis.message].filter(Boolean).join(' · ');
  else if(reuse)message.textContent=['复用确认',reuse.receipt?reuseReceiptLabels[reuse.receipt.status]:'待确认',reuse.receipt?.requestId,reuse.receipt?.reason].filter(Boolean).join(' · ');
  root.hidden=!(task||analysis||reuse);
  openRecord.onclick=()=>{
   const origin=canvasVersionSelection?.origin??canvasVersionMore;
   closeCanvasVersions();
   return openTaskRecords({scope:'page'},origin);
  };
 }).catch(()=>{if(canvasTaskRead===request)canvasTaskRead=null;}).finally(()=>{request.loading=false;});
}
function refreshPageProgress(){
 if(!project||$('#editor').hidden)return;
 if(canvasVersionView?.kind==='candidate'&&projectScreenReview.page(currentPage().id)&&!$('#canvas-version-preview'))render();
 else renderCanvasStep(currentPage());
 for(const button of $('#page-list').children){const page=project.pages.find(page=>page.id===button.dataset.pageId);if(page)paintPageListEntry(button,page);}
 projectScreenReview.refreshFilter();
}
let recheckCanvas=false;
async function pollPlanningProgress(){
 const id=project?.id;
 const active=[...(project?.visualDrafts?.requests??[]),...(project?.referencePlanning?.requests??[]),...(project?.componentGeneration?.tasks??[]).map(t=>t.request)].some(r=>r?.executionContract&&!['completed','failed','closed'].includes(r.status));
 try{
  if(id&&!$('#editor').hidden){
   const lastReceipt=p=>p?.visualDrafts?.screenReviews?.findLast(receipt=>receipt.action==='adopt');
   const route='/api/projects/'+id;
   const knownReceiptId=lastReceipt(project)?.id??null;
   const scope=currentPage().id,changes=await rawApi(route+'/canvas-updates');
   if(project?.id!==id||currentPage()?.id!==scope||$('#editor').hidden)return;
   if(recheckCanvas||changes.receiptIndex!==projectDeliveryState?.receiptIndex)void refreshProjectDelivery(recheckCanvas,true);
   if(active||recheckCanvas||changes.revision>project.revision||changes.receiptId!==knownReceiptId){
    const updated=await rawApi(route);
    if(project?.id===id&&!$('#editor').hidden&&updated.revision>=project.revision){
     const pageId=currentPage()?.id,view=canvasVersionView;
     if(!pending&&!dragging&&!inlineEditor&&!canvasEditing&&matchesAdoptedCanvasView(updated,pageId,view)&&
        visualPageState(project,pageId).selection?.candidateId!==view.id){
      canvasVersionView={kind:'adopted'};saveCanvasVersionView();
     }
     acceptProject(updated);
    }
   }
   recheckCanvas=false;
  }
 }catch{recheckCanvas=true;}
 finally{
  if(project?.id===id&&id&&!$('#editor').hidden)refreshCanvasTaskStatus(currentPage(),{poll:true});
  void canvasObservation?.poll();
  const editing=project?.visualDrafts?.imageVersionEdits?.some(task=>task.status==='queued'||task.status==='running');
  setTimeout(pollPlanningProgress,active||editing||canvasTaskRead?.active||recheckCanvas?1500:2400);
 }
}
setTimeout(pollPlanningProgress,1500);
$('#page-sort').onchange=()=>{
  if(!project)return;
  const mode=$('#page-sort').value==='name'?'name':'created';localStorage.setItem(`layerscene-page-sort-${project.id}`,mode);renderNavigation();projectScreenReview.refreshFilter();
  notice(mode==='name'?'界面列表已按名称自然排序。':'界面列表已按创建时间从早到晚排序。','success');
};
function renderNavigation(){
  projectCreative.render();
  const sortMode=localStorage.getItem(`layerscene-page-sort-${project.id}`)==='name'?'name':'created';$('#page-sort').value=sortMode;
  if(!project.pages.some(p=>p.id===activePageId)){activePageId=project.pages[0].id;rememberActivePage();selectedIds.clear();selectedId=null;}
  if(!$('#editor').hidden){
   updateCanvasAddress(project.id,activePageId);
   $('#project-batch-workbench').href=batchWorkbenchAddress({fromPage:true});
   rememberRecentProject(project.id,activePageId);
  }
  const returnToBatch=$('#batch-layout-return');
  returnToBatch.hidden=!restorationTarget(project);
  if(!returnToBatch.hidden){
   returnToBatch.href=`/batch-workbench?batchId=${restorationBatch}&restoreItem=${restorationItem}#batch-layout`;
   returnToBatch.onclick=()=>leave();
  }
  if(pageRename&&pageRename.pageId!==activePageId)closePageRename();
  for(const id of ['project-title','home-button','canvas-project-tools','canvas-copy-link','style-button','task-recovery-button'])$('#'+id).hidden=false;
  updatePageListVisibility();
  canvasBatchButton.hidden=!canvasBatchOverview||!latestCanvasBatch(project);
  canvasBatchButton.textContent=canvasBatchOverview?.returnBatch(project.id)?'返回图片导入批次':'图片导入批次';
  canvasSkillResultsButton.hidden=!canvasSkillResults||!project.canvasSkillResults?.length;
  canvasComponentBatchesButton.hidden=!canvasComponentBatches;
  canvasComponentBatchesButton.textContent=workspaceAddress.searchParams.has('canvasComponentBatchFrom')?'返回组件批次':'组件批次';
  const trash=project.deletedPages??[];$('#deleted-pages').hidden=!trash.length;$('#deleted-pages-title').textContent=`已删除界面 · ${trash.length}`;
  $('#deleted-page-list').replaceChildren();
  for(const record of trash){
    const row=document.createElement('p');row.id='deleted-page-'+record.page.id;row.textContent=`${record.page.name} · 已删除 · ${record.page.width} × ${record.page.height} · ${record.page.instances.length} 个对象`;$('#deleted-page-list').append(row);
  }
  const list=$('#page-list'),previous=list.querySelector('[aria-current=true]')?.dataset.pageId;
  list.replaceChildren();
  for(const page of orderedPages(project,sortMode)){
    const button=document.createElement('button');button.dataset.pageId=page.id;paintPageListEntry(button,page);button.title=page.name;button.setAttribute('aria-current',String(page.id===currentPage().id));
    button.onclick=()=>{
      if(pending||dragging||page.id===currentPage().id)return;
      if(canvasEditing)return requestProjectLayerClose(page.id);
      if(!inlineEditor)switchEditorPage(page.id);
    };list.append(button);
    if(activePageId===page.id&&previous!==activePageId)button.scrollIntoView?.({block:'nearest'});
  }
}
function switchEditorPage(pageId){
 if(!project.pages.some(page=>page.id===pageId)){notice('目标界面已移除，请重新选择。','error');return;}
 closePanel(false);rememberPageView();
 activePageId=pageId;rememberActivePage();selectedIds.clear();selectedId=null;
 layerControls.reset();
 restorePageSelection({workspace:canvasEditing?'layers':showImageVersions?'versions':undefined});
 render();restorePageView();
}
function renderLibrary(){assetsPanel.render();}

function editInline(layer,node){
  if(readOnlyCanvasPreview())return;
  if(pending||inlineEditor||isLocked(currentPage(),layer)){if(isLocked(currentPage(),layer))notice('图层已锁定，请在图层面板解锁后编辑。');return;}
  const pageId=currentPage().id,key=draftKey(),box=document.createElement('div'),input=document.createElement('textarea'),apply=document.createElement('button'),cancel=document.createElement('button');
  box.className='inline-text-editor';input.id='inline-text-content';input.setAttribute('aria-label','编辑普通文字');input.maxLength=10000;input.value=drafts.get(key)?.['text-form']?.content??layer.content;
  apply.id='inline-text-apply';apply.textContent='应用文字';cancel.textContent='取消';
  const close=()=>{inlineEditor=null;box.remove();node.focus();};
  const expectedRevision=draftRevisions.get(drafts.get(key)?.['text-form'])??project.revision;
  inlineEditor={preserve(){
   const draft=drafts.get(key)??{},fields=draft['text-form']??={};
   fields.content=input.value;draftRevisions.set(fields,expectedRevision);drafts.set(key,draft);close();
   return fields;
  }};
  box.onpointerdown=event=>event.stopPropagation();box.onclick=event=>event.stopPropagation();box.ondblclick=event=>event.stopPropagation();
  cancel.onclick=()=>{close();flushProject();};
  apply.onclick=()=>run(async()=>{
   try{project=await api(`${base()}/text/${layer.id}`,{pageId,content:input.value,expectedRevision});}
   catch(error){
    if(error.errorCode!=='project_revision_conflict')throw error;
    const fields=inlineEditor.preserve();properties();
    return reviewProjectConflict(error,fields);
   }
   close();
   const draft=drafts.get(key);
   if(draft?.['text-form']){
    delete draft['text-form'].content;
    if(!Object.keys(draft['text-form']).length)clearDraft('text-form',key);
   }
   markDirty(true);render();notice('文字已更新，可撤销或保存工程。','success');
  });
  input.onkeydown=event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();cancel.onclick();}else if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();apply.onclick();}};
  const rect=node.getBoundingClientRect(),viewport=$('#viewport').getBoundingClientRect();box.style.left=`${Math.max(viewport.left,Math.min(rect.left,viewport.right-340))}px`;box.style.top=`${Math.max(viewport.top,Math.min(rect.top,viewport.bottom-190))}px`;
  box.append(input,apply,cancel);$('#viewport').append(box);input.focus();input.select();
}
let materialsProjectId,shownMaterialsDirectory;
function renderCanvasMaterials(page){
 const settings=$('#canvas-materials'),input=$('#canvas-materials-directory'),directory=project.canvasMaterialsDirectory??'';
 settings.hidden=false;
 if(materialsProjectId!==project.id||shownMaterialsDirectory!==directory){
  if(materialsProjectId!==project.id){settings.open=false;$('#canvas-materials-feedback').textContent='';}
  materialsProjectId=project.id;shownMaterialsDirectory=directory;input.value=directory;
 }
 $('#canvas-materials-source').textContent=canvasPageInputPath(project,page.id)??'暂无本机文件记录';
 const state=$('#canvas-materials-business-state'),sources=$('#canvas-materials-sources');
 state.hidden=!page.businessState;state.textContent=page.businessState?`业务状态 · ${page.businessState}`:'';
 const paths=canvasPageSources(project,page.id);
 const status={missing:'原文件缺失',changed:'原文件已变化',unreadable:'原文件无法读取',unverified:'缺少原文件摘要'};
 const relocate=$('#canvas-materials-relocate'),review=$('#canvas-source-review'),openReview=$('#canvas-source-review-open');
 const operationId=paths.find(source=>status[source.availability]&&source.importOperationId)?.importOperationId??
  paths.find(source=>source.importOperationId)?.importOperationId??latestCanvasBatch(project)?.operationId;
 const flagged=paths.filter(source=>status[source.availability]);
 relocate.hidden=!operationId;
 relocate.onclick=async()=>{
  await canvasBatchOverview.open(operationId,project.id);
  if($('#canvas-batch-relocate-fields').hidden)$('#canvas-batch-relocate-toggle').onclick();
 };
 review.hidden=!flagged.length;
 $('#canvas-source-review-message').textContent=flagged.map(source=>source.name+' · '+status[source.availability]).join('，');
 openReview.onclick=()=>{
  $('#project-more').open=true;
  settings.open=true;
  (relocate.hidden?input:relocate).focus();
 };
 sources.hidden=!paths.length;
 sources.replaceChildren(...paths.map(({name,filePath,sourcePath,sha256,originalPath,candidatePath,availability,originalFile})=>{
  const item=document.createElement('li');
  item.textContent=originalPath?`${filePath??candidatePath??name}（${status[availability]??'迁移时摘要一致'} · 原登记 ${originalPath}）`:
   `${filePath??name}${sourcePath&&sourcePath!==filePath?`（聊天原件 ${sourcePath}）`:''}`;
  if(sha256)item.textContent+=' · SHA-256 '+sha256;
  if(originalFile){
   const original=document.createElement('a');
   original.textContent='打开原文件';
   original.href=`/api/projects/${project.id}/image-import-source/${originalFile.batchId}?itemId=${encodeURIComponent(originalFile.itemId)}`;
   original.target='_blank';original.rel='noopener';
   item.append(original);
  }
  return item;
 }));
}
$('#canvas-materials-save').onclick=async()=>{
 const button=$('#canvas-materials-save'),feedback=$('#canvas-materials-feedback'),input=$('#canvas-materials-directory');
 if(button.disabled||$('#editor').hidden)return;
 const {id:projectId}=project,pageId=currentPage().id;
 const stillOpen=()=>project?.id===projectId&&!$('#editor').hidden;
 button.disabled=true;feedback.textContent='';
 try{
  const result=await rawApi('/api/canvas/materials-directory',{projectId,pageId,directory:input.value.trim()});
  if(stillOpen()){acceptProject(result);input.value=result.canvasMaterialsDirectory;feedback.textContent='素材目录已保存。';}
 }catch(error){if(stillOpen())feedback.textContent=error.message;}
 finally{button.disabled=false;}
};
function adoptedCanvasVersion(page){
 const visual=visualPageState(project,page.id),selection=visual.selection;
 const candidate=visual.candidates.find(item=>item.id===selection?.candidateId&&!project.visualSourceTrash?.includes(item.id));
 if(!candidate)return null;
 const reference=project.referencePlanning?.references.find(item=>item.id===selection.referenceId&&!item.deletedAt);
 const id=candidate.id;
 const reviewSelection=projectScreenReview.page(page.id)?.selection;
 return {id,versionNumber:reviewSelection?.versionNumber??(candidate.screenReview?null:visualVersionNumber(visual.candidates,id)),
  imageUrl:reference?base()+'/references/'+reference.id:base()+'/visual-images/'+id,
  sha256:reference?.sha256??candidate.effective?.sha256??candidate.sha256,
  sourceId:reference&&reference.sha256!==candidate.sha256?reference.id:id};
}
function canvasDeliveryPreview(page){
 const confirmed=currentDeliveryPreview(page);
 if(confirmed)return confirmed;
 const delivery=project.artDelivery;
 if(delivery?.pageId!==page.id||delivery.mode==='draft'||!delivery.confirmation||!delivery.referenceId)return null;
 return {label:delivery.confirmation.id?.slice(0,8),imageUrl:base()+'/references/'+delivery.referenceId};
}
function originalCanvasVersion(page){
 const review=projectScreenReview.page(page.id);
 if(review)return review.source;
 const original=latestPageSourceReference(project,page.id),source=original??pageSourceImage(project,page.id);
 if(!source)return null;
 const ref=original||source.kind==='reference';
 return {id:source.id,imageUrl:base()+'/'+(ref?'references':'assets')+'/'+source.id};
}
function isRestoration(page){return !!page.canvasLayoutVersions?.current&&page.canvasLayoutVersions.current!=='manual';}
function showCurrentCanvasLayout(){
 canvasVersionView={kind:isRestoration(currentPage())?'restoration':'layers'};
 saveCanvasVersionView();
}
function showSavedCanvasLayout(){
 selectedId=null;selectedIds.clear();
 setCanvasVersion({kind:isRestoration(currentPage())?'restoration':'layers'},{renderNow:false});
}
function canvasVersionState(page){
 const adopted=adoptedCanvasVersion(page),source=originalCanvasVersion(page);
 const restoration=isRestoration(page);
 const deliveryPreview=canvasDeliveryPreview(page);
 const defaultView=restoration?'restoration':deliveryPreview?'delivery':
  adopted&&(!page.instances.length||page.instances.length===1&&!!page.instances[0].sourceImage)?'adopted':
   page.instances.some(layer=>!layer.sourceImage)?'layers':source?'original':'layers';
 const view=canvasVersionView?.kind;
 const candidate=visibleScreenCandidate(page);
 const available={adopted,original:source,restoration,delivery:deliveryPreview,layers:true,candidate};
 const kind=canvasEditing?restoration?'restoration':'layers':available[view]?view:defaultView;
 return {kind,adopted,source,restoration,deliveryPreview,candidate:kind==='candidate'?candidate:null};
}
function readOnlyCanvasPreview(){
 if(!project||canvasEditing)return false;
 const {kind}=canvasVersionState(currentPage());
 return ['adopted','candidate','delivery','restoration'].includes(kind)||
  kind==='original'&&canvasVersionView?.kind==='original';
}
function matchesAdoptedCanvasView(project,pageId,view){
 if(view?.kind!=='candidate'||view.history)return false;
 const {selection}=visualPageState(project,pageId);
 return selection?.candidateId===view.id&&project.visualDrafts?.screenReviews?.some(receipt=>
  receipt.action==='adopt'&&receipt.confirmedAt===selection.confirmedAt&&
  receipt.pages.some(row=>row.pageId===pageId&&row.id===view.id&&row.sha256===view.sha256));
}
function visibleScreenCandidate(page){
 const view=canvasVersionView;
 return view?.kind==='candidate'&&projectScreenReview.page(page.id)?.candidates.find(candidate=>candidate.id===view.id&&candidate.sha256===view.sha256);
}
function setCanvasVersion(view,{renderNow=true}={}){
 if(renderNow&&(pending||dragging||inlineEditor))return;
 canvasVersionView=view;canvasEditing=false;showImageVersions=false;returnToImageVersions=false;
 clearImageVersionLocation();
 workspaceAddress.searchParams.delete('view');
 saveCanvasVersionView();
 if(renderNow)render();
}
const canvasVersionModal=$('#canvas-version-list'),canvasVersionMore=$('#canvas-version-more');
let canvasVersionSelection;
const canvasVersionTabs={original:'原图',adopted:'已采用整图',history:'候选历史',restoration:'分层还原稿',delivery:'交付定稿'};
function closeCanvasVersions(restoreFocus=false){
 if(!canvasVersionModal.open)return;
 const origin=canvasVersionSelection?.origin??canvasVersionMore;
 canvasVersionSelection=null;
 canvasVersionModal.close();
 if(restoreFocus)(origin.hidden?canvasVersionMore:origin).focus();
}
function openCanvasVersions({pendingOnly=false,origin=canvasVersionMore}={}){
 if(canvasVersionModal.open||pending||dragging||inlineEditor)return;
 const page=currentPage(),{kind,candidate}=canvasVersionState(page),adoption=adoptedImageVersion(page);
 let tab=kind;
 if(showImageVersions&&adoption)tab=adoption.kind==='layered'?'restoration':'adopted';
 if(pendingOnly||tab==='candidate')tab='history';
 canvasVersionSelection={projectId:project.id,pageId:page.id,tab,candidateId:candidate?.id,pendingOnly,origin};
 for(const id of Object.keys(canvasVersionTabs))$('#canvas-version-'+id).hidden=true;
 $('#canvas-version-list-items').replaceChildren();
 $('#canvas-version-image').replaceChildren();
 $('#canvas-version-record').hidden=true;
 $('#canvas-version-locate-node').hidden=true;
 $('#canvas-version-review-history').hidden=true;
 canvasDeliveryReceipts.hidden=true;
 const feedback=$('#canvas-version-feedback');
 feedback.hidden=false;feedback.textContent='正在读取图版版本…';
 canvasVersionModal.showModal();
 $('#canvas-version-list-close').focus();
 return renderCanvasVersions(page);
}
canvasVersionMore.onclick=()=>openCanvasVersions();
$('#canvas-version-list-close').onclick=()=>closeCanvasVersions(true);
canvasVersionModal.oncancel=event=>{event.preventDefault();closeCanvasVersions(true);};

function readCanvasVersionEntry(selection,key,path){
 const previous=selection[key];
 if(previous?.revision===project.revision)return previous.read;
 const entry={revision:project.revision,read:rawApi(path).catch(error=>{
  if(selection[key]===entry)delete selection[key];
  throw error;
 })};
 selection[key]=entry;
 return entry.read;
}

function canvasVersionNode(graph,versionId,nodeId,layoutKey){
 if(nodeId)return graph.nodes.find(node=>node.id===nodeId);
 const saved=graph.nodes.find(node=>node.versionId===versionId);
 if(saved)return saved;
 if(layoutKey?.startsWith('图版节点:'))return graph.nodes.find(node=>node.id===layoutKey.slice('图版节点:'.length));
 if(layoutKey){
  return graph.nodes.find(node=>node.legacyLayoutKey===layoutKey)??
   graph.nodes.find(node=>node.kind==='layered'&&node.id===layoutKey.split(':')[2]);
 }
}

async function locateCanvasVersionNode(selection,nodeId){
 if(canvasVersionSelection!==selection||pending||dragging||inlineEditor)return;
 closeCanvasVersions();
 if(!showImageVersions)openImageVersionView();
 if(imageVersions.locateVersion(nodeId,{openDetail:true}))return;
 await imageVersions.refresh();
 if(showImageVersions&&project?.id===selection.projectId&&currentPage()?.id===selection.pageId&&
    !imageVersions.locateVersion(nodeId,{openDetail:true})){
  canvasVersionMore.focus();
  notice('当前画布找不到这个版本对应的节点。','error');
 }
}

async function renderCanvasVersions(page){
 const selection=canvasVersionSelection;
 if(!selection)return;
 if(selection.projectId!==project.id||selection.pageId!==page.id){closeCanvasVersions();return;}
 const {source,adopted,restoration,deliveryPreview}=canvasVersionState(page),adoption=adoptedImageVersion(page);
 const pagePath='/api/projects/'+selection.projectId+'/pages/'+selection.pageId,restorationPath=pagePath+'/restoration';
 const revision=project.revision;
 let graph,graphError;
 try{graph=await readCanvasVersionEntry(selection,'graphRead',pagePath+'/image-version-canvas');}
 catch(error){graphError=error.message;}
 if(canvasVersionSelection!==selection||revision!==project.revision)return;
 const originals=graph?.nodes.filter(node=>node.kind==='original')??[];
 const original=originals.find(node=>node.id===selection.originalId)??originals.find(node=>node.id===graph.currentOriginalId)??originals[0];
 const graphLayer=adoption?.kind==='layered'?adoption:null;
 const layers=(graph?.nodes??[]).filter(node=>node.kind==='layered').map(node=>({
  id:node.versionId,nodeId:node.id,versionId:node.versionId,name:node.name,layoutUrl:node.preview.layoutUrl,layoutKey:node.legacyLayoutKey,
  status:node.versionId===graphLayer?.versionId?'已采用':'最新保存版'
 }));
 if(graphLayer&&!layers.some(item=>item.versionId===graphLayer.versionId)){
  layers.unshift({...graphLayer,id:graphLayer.versionId,status:'已采用较早保存版'});
 }
 const layer=layers.find(item=>item.id===selection.layerId)??layers.find(item=>item.id===graphLayer?.versionId)??
  layers.find(item=>item.layoutKey&&item.layoutKey===page.canvasLayoutVersions?.current)??layers[0];
 const graphWhole=currentImageAdoption(page,false);
 const delivery=projectDeliveryState?.key===deliveryContextKey(project,page)?projectDeliveryState:null;
 const receipts=delivery?.receipts,deliveries=(delivery?.formalPages??[]).map(scope=>deliveryVersion(page,scope));
 const selectedDelivery=deliveries.find(item=>item.id===selection.deliveryId);
 const final=selectedDelivery??deliveryPreview??deliveries[0];
 const candidates=projectScreenReview.page(page.id)?.candidates??[];
 const adoptedId=graphWhole?.versionId??adopted?.id;
 const history=candidates.filter(candidate=>candidate.pendingReview||candidate.id===selection.candidateId||
  !selection.pendingOnly&&candidate.id!==adoptedId)
  .sort((a,b)=>String(b.createdAt??'').localeCompare(a.createdAt??'')||a.id.localeCompare(b.id));
 const available={original:original??source,adopted:graphWhole??adopted,history:history.length,restoration:layer??restoration,
  delivery:final??receipts};
 if(!available[selection.tab])selection.tab=Object.keys(available).find(key=>available[key]);
 const {tab}=selection,candidate=tab==='history'?(history.find(item=>item.id===selection.candidateId)??history[0]):null;
 if(candidate)selection.candidateId=candidate.id;
 const target=tab==='restoration'?layer:tab==='adopted'?graphWhole:null;
 const item={restoration:layer,original:original?{id:original.id,imageUrl:original.preview.url}:source,adopted,history:candidate,delivery:final}[tab];
 const key=JSON.stringify([project.revision,tab,selection.pendingOnly,candidate?.id,adoption?.versionId,item?.id,item?.imageUrl,receipts,graphError,selection.deliveryId,deliveries.map(item=>item.id),
  Object.values(available).map(Boolean),history.map(item=>[item.id,item.pendingReview,item.status])]);
 if(key===selection.key)return;
 selection.key=key;
 const rendered=selection.rendered=Symbol();
 const current=()=>canvasVersionSelection===selection&&selection.rendered===rendered;
 $('#canvas-version-list-title').textContent=selection.pendingOnly?'选择待审核图版':'图版版本';
 for(const id of Object.keys(canvasVersionTabs)){
  const button=$('#canvas-version-'+id);
  button.hidden=!available[id];button.setAttribute('aria-pressed',String(tab===id));
  button.onclick=()=>{selection.tab=id;if(id!=='history')selection.pendingOnly=false;return renderCanvasVersions(currentPage());};
 }
 const list=$('#canvas-version-list-items');
 const versions={history,original:originals,restoration:layers,delivery:deliveries}[tab]??[];
 list.hidden=!versions.length;
 list.setAttribute('aria-label',canvasVersionTabs[tab]??'版本');
 list.replaceChildren(...versions.map(version=>{
  const row=document.createElement('li'),button=document.createElement('button');
  button.type='button';button.id='canvas-version-pick-'+version.id;
  button.textContent=tab!=='history'?[version.status,version.name,version.id.slice(0,8)].join(' · '):
   [screenVersionName(version),version.createdAt?new Date(version.createdAt).toLocaleString('zh-CN'):'时间未登记',
   version.id===adoptedId?'已采用':version.pendingReview?'待审核':version.repair||version.status==='needs_repair'?'需返修':null].filter(Boolean).join(' · ');
  button.setAttribute('aria-current',String(version.id===item?.id));
  button.onclick=async()=>{
   if(tab==='delivery')selection.deliveryId=version.id;
   else if(tab==='restoration')selection.layerId=version.id;
   else if(tab==='original')selection.originalId=version.id;
   else selection.candidateId=version.id;
   await renderCanvasVersions(currentPage());
   if(canvasVersionSelection===selection&&selection.tab===tab)document.getElementById(button.id)?.focus();
  };
  row.append(button);return row;
 }));
 const show=$('#canvas-version-locate-node'),review=$('#canvas-version-review-history');
 const audited=candidate??(tab==='adopted'?candidates.find(version=>version.id===adoptedId):null);
 review.hidden=!audited||tab==='adopted'&&audited.pendingReview;
 review.textContent=audited?.pendingReview?'审核候选图':'审核历史';
 review.onclick=review.hidden?null:()=>projectScreenReview.openCandidate(audited,review);
 canvasDeliveryReceipts.hidden=tab!=='delivery'||!receipts;
 canvasDeliveryReceipts.textContent=selectedDelivery?'查看本次交付回执':'查看交付回执';
 canvasDeliveryReceipts.onclick=()=>projectDelivery.open({receipt:true,origin:canvasDeliveryReceipts,deliveryId:selectedDelivery?.id});
 show.hidden=true;show.onclick=null;
 const record=$('#canvas-version-record');
 record.hidden=true;record.open=false;
 const readRestoration=()=>readCanvasVersionEntry(selection,'restorationRead',restorationPath);
 void (async()=>{
  let versionId=target?.versionId??item?.versionId??item?.sourceId??item?.id;
  if(!versionId&&tab!=='restoration')return;
  const prior=page.imageVersionCanvas?.adoptions?.findLast(adoption=>adoption.versionId===versionId);
  let node=graph&&canvasVersionNode(graph,versionId,target?.nodeId??prior?.nodeId);
  if(!node&&(tab==='restoration'||tab==='delivery')){
   const state=await readRestoration();
   versionId??=state.currentVersionId;
   const saved=state.versions.find(version=>version.id===versionId);
   node=graph&&canvasVersionNode(graph,versionId,saved?.imageVersion?.nodeId,saved?.layoutKey);
  }
  if(!current())return;
  if(node){show.hidden=false;show.onclick=()=>locateCanvasVersionNode(selection,node.id);}
  const evidence=[
   ['版次',versionId],['图片摘要',audited?.sha256??item?.sha256??node?.preview.sha256],
   ['直接来源',node?.parent?.versionId??audited?.sourceVersionId],['来源摘要',node?.parent?.sha256??audited?.sourceSha256],
   ['批次',audited?.batchId],['原请求',audited?.requestId],['原调用',audited?.callId],['适配确认',item?.confirmationId]
  ].filter(([,value])=>value);
  record.querySelector('summary').textContent=node?'版本记录':'版本记录 · 未关联画布节点';
  record.querySelector('p').textContent=evidence.map(([label,value])=>label+' · '+value).join('\n');
  record.hidden=!evidence.length;
 })().catch(error=>{if(current())report('无法核对节点。'+error.message);});
 const content=$('#canvas-version-image'),feedback=$('#canvas-version-feedback');
 const report=message=>{if(current()){feedback.hidden=!message;feedback.textContent=message;}};
 content.replaceChildren();
 report(graphError||(!tab?'此界面暂无可预览的图版。':''));
 try{
  let url=item?.imageUrl;
  if(tab==='adopted'&&target){
   url='/api/canvas/component-observation/image?'+new URLSearchParams({projectId:project.id,pageId:page.id,
    sourceVersionId:target.componentSource?.versionId??target.versionId});
  }else if(tab==='restoration'){
   report('正在读取保存的分层版…');
   const layoutUrl=target?target.layoutUrl??pagePath+'/image-version-canvas/nodes/'+target.nodeId+'/versions/'+target.versionId+'/layers':
    restorationPath+'/versions/'+(await readRestoration()).currentVersionId;
   if(!current())return;
   url='data:image/png;base64,'+await renderLayeredImageVersion(rawApi,layoutUrl);
  }
  if(!current()||!url)return;
  const image=document.createElement('img');
  image.alt=candidate?screenVersionName(candidate):canvasVersionTabs[tab];
  image.onerror=()=>{if(current()){image.hidden=true;report('图版无法显示，请核对原文件。');}};
  image.src=url;content.append(image);report(graphError??'');
 }catch(error){report('无法预览此版。'+error.message);}
}
function renderCanvasVersion(page,stage){
 const {kind,adopted,source,deliveryPreview,candidate}=canvasVersionState(page);
 const preview=kind==='adopted'?adopted:kind==='candidate'?candidate:kind==='delivery'?deliveryPreview:
  kind==='original'&&canvasVersionView?.kind==='original'?source:null;
 if(!preview)return kind;
 const image=document.createElement('img');
 image.id=kind==='adopted'?'page-adopted-preview':'canvas-version-preview';
 const imageLabel={adopted:'已采用整图',original:'原图',delivery:'交付定稿'};
 image.alt=(candidate?'候选 '+screenVersionName(candidate):imageLabel[kind])+' · '+page.name;
 image.draggable=false;image.src=preview.imageUrl;
 image.onerror=()=>{
  if(document.getElementById(image.id)!==image)return;
  image.hidden=true;
  notice('当前图版无法显示，请核对原文件。','error');
 };
 stage.append(image);
 return kind;
}
const projectLayerDialog=$('#project-layer-editor'),projectLayerClosePrompt=$('#project-layer-close-confirm');
let projectLayerOverlays=[];
function syncProjectLayerDialog(open){
 const editor=$('#editor'),status=$('#notice'),actions=$('#project-actions'),home=$('#home-button');
 if(open)$('#project-layer-editor-title').textContent=project.name+' · '+currentPage().name+' · 编辑工程分层';
 if(open===!!projectLayerDialog.open)return;
 if(open){
  projectLayerOverlays=[...document.querySelectorAll('.modal-overlay')].filter(item=>item.parentElement===document.body);
  for(const item of [status,editor,...projectLayerOverlays]){item.remove();projectLayerDialog.append(item);}
  actions.remove();$('#project-layer-editor-actions').append(actions);
  home.remove();$('.project-more-actions').append(home);
  projectLayerDialog.showModal();
 }else{
  projectLayerDialog.close();
  editor.remove();projectLayerClosePrompt.after(editor);
  status.remove();$('#project-list-return').after(status);
  actions.remove();$('#canvas-header').append(actions);
  home.remove();$('#canvas-identity').append(home);
  for(const item of projectLayerOverlays){item.remove();projectLayerDialog.before(item);}
  projectLayerOverlays=[];
 }
}
const layerLayoutReview=initLayerLayoutReview({api:rawApi,getProject:()=>project,getPage:currentPage,
 canOpen:()=>{
  const scope=project.id+':'+currentPage().id+':';
  if(pending||dragging||inlineEditor||[...drafts].some(([key,forms])=>key.startsWith(scope)&&Object.keys(forms).length)){
   notice('请先完成当前编辑并应用属性，再核对图层位置。','error');return false;
  }
  return canvasEditing;
 },
 onSaved:saved=>{
  if(project?.id!==saved.id||project.revision>saved.revision)return;
  saveSequence++;saveError=null;acceptProject({...saved,editorDirty:false});
  notice('工程已保存，已登记分层复验。可在任务记录或单页导出查看。','success');
 }});
function renderCanvasEditing(){
 layerLayoutReview.render(canvasEditing);
 syncProjectLayerDialog(canvasEditing&&!$('#editor').hidden);
 $('#canvas-layer-tools').hidden=!canvasEditing;
 $('#layer-properties').hidden=!canvasEditing;
 $('#canvas-edit-toggle').hidden=canvasEditing;
 renderSaveState();
}
function focusCanvasView(){
 if(canvasEditing)return $('#canvas-edit-return').focus();
 (showImageVersions?canvasStepTrigger():pageListPanel.hidden?pageListToggle:$('#canvas-edit-toggle')).focus();
}
function openLayerVersionEditor(){
 if(canvasEditing||pending||dragging||inlineEditor)return;
 const viewport=$('#viewport'),left=viewport.scrollLeft,top=viewport.scrollTop;
 canvasObservation.returnToCanvas();
 returnToImageVersions=showImageVersions;
 if(returnToImageVersions)restoreLayerSelection(storedLayerView());
 if(pageListBreakpoint?.matches===false)hideListForLayerEditing=true;
 canvasEditing=true;showImageVersions=false;
 clearImageVersionLocation();
 workspaceAddress.searchParams.set('view','layers');
 saveCanvasVersionView();
 $('#project-more').open=false;
 render();
 requestAnimationFrame(()=>{
  if(returnToImageVersions)restorePageView();else if(layerCanvas.zoom<=.001)fit();else viewport.scrollTo(left,top);
 });
 $('#canvas-edit-return').focus();
}
let loadedImageVersionAdoption;
const imageVersions=initImageVersionCanvas({root:$('#image-version-canvas'),viewTools:$('#image-version-view-tools'),api:rawApi,
 scope:viewScope,positionStorage,onEdit:target=>layeredImageEditor.open(target),
 onPreview:target=>imageVersionCompare.preview(target),
 onAdoption:state=>{
  if(project?.id!==state.projectId||currentPage()?.id!==state.pageId)return;
  loadedImageVersionAdoption=state;
  renderImageVersionAdoption(currentPage());
 }});
const adoptedImageVersion=layoutAdoption;
function renderImageVersionAdoption(page){
 const adoption=adoptedImageVersion(page),list=$('#image-version-adopted-list');
 if(!adoption){list.hidden=true;list.onclick=null;return;}
 const loaded=loadedImageVersionAdoption?.projectId===project.id&&loadedImageVersionAdoption.pageId===page.id?
  loadedImageVersionAdoption.adoption:null;
 const checked=loaded?.nodeId===adoption.nodeId&&loaded.versionId===adoption.versionId;
 list.hidden=adoption.kind!=='layered'||!(checked?loaded.hasList:adoption.componentSource?.listId);
 list.onclick=list.hidden?null:async()=>{
  if(list.disabled)return;
  list.disabled=true;
  try{
   const {archived,fileName}=await rawApi(base()+'/pages/'+page.id+'/image-version-canvas/nodes/'+adoption.nodeId+
    '/versions/'+adoption.versionId+'/component-list-folder',{});
   notice(`已打开${archived?'工程内的清单存档':'组件清单文件夹'} · ${fileName}`,'success');
  }catch(error){notice(error.message,'error');}
  finally{list.disabled=false;}
 };
}
function openImageVersionComponents({projectId,pageId,nodeId,versionId,sha256,returnNodeId},button){
 return run(async()=>{
  const target={projectId,pageId,sourceVersionId:versionId};
  const {source,list}=await rawApi('/api/canvas/component-observation/prepare',target);
  if(source.id!==versionId||source.sha256!==sha256)
   throw new Error('所选图版与组件观察的源图不符，请刷新后重试。');
  if(project?.id!==projectId||currentPage()?.id!==pageId||!button.isConnected)return;
  void canvasObservation.openAt(source.id,list?.id,undefined,button,{nodeId,versionId,returnNodeId});
 });
}
imageVersions.registerNodeAction(({node,projectId,pageId,container,isCurrent,refresh})=>{
 const target={nodeId:node.id,versionId:node.versionId};
 const canvas=`/api/projects/${projectId}/pages/${pageId}/image-version-canvas`,route=canvas+'/delete-node';
 const originalsPanel=document.createElement('div');
 originalsPanel.className='image-version-original-switch';originalsPanel.hidden=true;
 const button=document.createElement('button'),status=document.createElement('p');
 button.id='image-version-delete';button.type='button';button.className='danger';
 button.textContent='删除节点';button.setAttribute('aria-describedby','image-version-delete-reason');
 status.id='image-version-delete-reason';status.setAttribute('role','status');
 async function check(){
  button.disabled=true;status.hidden=false;status.textContent='正在核对节点引用…';
  try{
   const {revision,reason,originals=[]}=await rawApi(route+'?'+new URLSearchParams(target));
   if(!isCurrent())return;
   originalsPanel.replaceChildren();
   originalsPanel.hidden=!originals.length;
   if(originals.length){
    const restore=document.createElement('button'),choices=document.createElement('select');
    restore.id='image-version-restore-original';restore.type='button';
    restore.textContent=originals.length===1?'切回原图「'+originals[0].name+'」':'切换到所选原图';
    if(originals.length>1){
     choices.setAttribute('aria-label','历史原图');
     for(const {id,name} of originals){
      const option=document.createElement('option');
      option.value=id;option.textContent=name+' · '+id.slice(0,8);choices.append(option);
     }
     originalsPanel.append(choices);
    }
    restore.onclick=()=>run(async()=>{
     if(!isCurrent())return;
     const originalId=originals.length===1?originals[0].id:choices.value;
     restore.disabled=true;
     try{
      await imageVersions.whenLayoutSaved();
      project=await rawApi(canvas+'/switch-original',{nodeId:node.id,originalId,revision});
      markDirty(false);render();
      notice('已切换当前原图，原节点仍选中。','success');
     }catch(error){
      notice(error.message,'error');
      await refresh();
     }
    });
    originalsPanel.append(restore);
   }
   status.textContent=reason??'';status.hidden=!reason;
   button.disabled=!!reason;
   button.onclick=()=>run(async()=>{
    if(!isCurrent()||button.disabled)return;
    button.disabled=true;
    try{
     project=await rawApi(route,{...target,revision});
     markDirty(false);render();
     $('#image-version-viewport').focus();
     notice('节点已删除，可撤销。','success');
    }catch(error){
     notice(error.message,'error');
     if(isCurrent())await check();
     else await refresh();
    }
   });
  }catch(error){
   if(isCurrent())status.textContent=error.message;
  }
 }
 container.append(originalsPanel,button,status);
 void check();
});
imageVersions.registerNodeAction(({node,graph,projectId,pageId,container,pictureActions,layout,refresh})=>{
 const current=node.kind==='layered'?graph.adoptedLayered:graph.adoptedWhole,sameNode=current?.nodeId===node.id;
 if(sameNode){
  const status=document.createElement('span');
  status.id='image-version-detail-adoption';
  status.textContent=current.versionId===node.versionId?(node.kind==='layered'?'已采用分层稿':'已采用整图'):'已采用较早保存版';
  container.append(status);
  if(current.versionId===node.versionId)return;
 }
 const button=document.createElement('button');
 button.type='button';button.id='image-version-adopt';button.textContent=sameNode?'采用当前保存版':node.kind==='layered'?'采用分层稿':'采用整图';
 if(node.kind==='layered')void layout.then(snapshot=>{button.hidden=!Array.isArray(snapshot?.layout?.layers);});
 button.onclick=()=>run(async()=>{
  const action='/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas/nodes/'+node.id+'/versions/'+node.versionId+'/adopt';
  await rawApi(action,{});
  const updated=await rawApi('/api/projects/'+projectId);
  if(project?.id!==projectId||currentPage()?.id!==pageId||updated.revision<project.revision)return;
  project=updated;
  renderImageVersionAdoption(currentPage());
  await refresh();
  refreshProjectDelivery(true);
  $('#canvas-version').focus();
  notice('已采用「'+node.name+'」 · '+node.versionId.slice(0,8),'success');
 });
 pictureActions.append(button);
});
const layeredImageEditor=initLayeredImageEditor({api:rawApi,getProject:()=>project,onClose(){
 imageVersions.resumeDetail();
 if(workspaceAddress.searchParams.get('view')==='layers'&&workspaceAddress.searchParams.has('nodeId')){
  workspaceAddress.searchParams.delete('view');
  updateCanvasAddress(project?.id,currentPage()?.id);
 }
},async onSaved(result,branch,{projectId,pageId}){
 if(project?.id!==projectId||currentPage()?.id!==pageId)return;
 // 本次写入只替换图版画布。跨过其他修订时，保留原修订供导出核对。
 if(result.syncedProject){
  project=result.syncedProject;markDirty(false);render();
 }else if(result.revision===project.revision+1){
  currentPage().imageVersionCanvas=result.imageVersionCanvas;
  project.revision=result.revision;
  markDirty(false);
 }
 await imageVersions.refresh();
 if(branch){
  imageVersions.locateVersion(result.node.id,{openDetail:true,focus:true});
  notice('已保存为新节点「'+result.node.name+'」。','success');
 }
}});
imageVersions.registerNodeAction(target=>{
 const {node,container,pictureActions,layout,graph,projectId,pageId}=target;
 const layered=node.kind==='layered';
 const button=document.createElement('button');
 button.type='button';button.id='image-version-open-layered-node';button.textContent=layered?'编辑此节点分层':'以此图开始分层';
 button.setAttribute('aria-haspopup','dialog');
 button.setAttribute('aria-controls','node-layer-editor');
 button.onclick=()=>layeredImageEditor.open(target);
 if(layered){
  container.append(button);
  const warning=document.createElement('p');
  warning.className='image-version-dimensions';warning.hidden=true;
  warning.textContent='保存的图层暂不可读，请核对该版图层文件。';
  container.append(warning);
  void layout.then(snapshot=>{
   button.hidden=!Array.isArray(snapshot?.layout?.layers);
   warning.hidden=!button.hidden;
  });
 }else pictureActions.append(button);
 const download=document.createElement('button');
 download.type='button';download.id='image-version-export-design';download.textContent='导出设计图 PNG';
 download.onclick=()=>run(async()=>{
  if(!target.isCurrent())return;
  const {width,height}=graph.designSize;
  const issue=designSizeNotice(graph.designSize);
  if(issue)throw new Error(issue);
  download.disabled=true;
  try{
   const route=`/api/projects/${projectId}/pages/${pageId}/image-version-canvas/nodes/${node.id}/versions/${node.versionId}`;
   const png=await renderLayeredImageVersion(rawApi,route+'/layers?design=1',graph.designSize);
   const link=document.createElement('a');
   link.href='data:image/png;base64,'+png;
   link.download=node.name.replace(/\.(png|jpe?g|webp)$/i,'')+'-'+width+'x'+height+'.png';
   link.click();
   notice('已开始下载设计图 · '+width+' × '+height+' 像素','success');
  }finally{download.disabled=false;}
 });
 pictureActions.append(download);
});
imageVersions.registerNodeAction(({node,graph,projectId,pageId,pictureActions,records,layout,isCurrent,restoreFocus})=>{
 const button=document.createElement('button');
 button.type='button';button.id='image-version-component-observation';button.textContent='组件观察';
 button.setAttribute('aria-haspopup','dialog');
 button.setAttribute('aria-controls','canvas-component-review');
 if(node.kind!=='layered'){
  if(!node.preview.url||!node.preview.sha256)return;
  button.onclick=()=>openImageVersionComponents({projectId,pageId,nodeId:node.id,versionId:node.versionId,sha256:node.preview.sha256},button);
  pictureActions.append(button);
  return;
 }
 void layout.then(async snapshot=>{
  if(!isCurrent()||!snapshot)return;
  let origin=snapshot.restoration?.source??node.parent;
  const visited=new Set([node.id]);
  while(origin){
   const parent=graph.nodes.find(candidate=>candidate.id===origin.nodeId&&candidate.versionId===origin.versionId);
   if(parent?.kind!=='layered')break;
   if(visited.has(parent.id)||origin.sha256&&parent.preview.sha256&&origin.sha256!==parent.preview.sha256)return;
   visited.add(parent.id);
   origin=parent.parent;
  }
  if(!origin?.versionId||!origin.sha256)return;
  let prepared;
  try{prepared=await rawApi('/api/canvas/component-observation/prepare',{projectId,pageId,sourceVersionId:origin.versionId});}
  catch{return;}
  if(!isCurrent()||prepared.source.id!==origin.versionId||prepared.source.sha256!==origin.sha256)return;
  const nodeId=origin.nodeId??graph.nodes.find(candidate=>candidate.versionId===origin.versionId)?.id??origin.versionId;
  button.textContent='查看源图组件';
  button.onclick=()=>openImageVersionComponents({projectId,pageId,nodeId,versionId:origin.versionId,sha256:origin.sha256,returnNodeId:node.id},button);
  records.append(button);restoreFocus(button);
 });
});
imageVersions.registerNodeAction(({node,graph,projectId,pageId,pictureActions,isCurrent})=>{
 if(!node.preview.url||!node.preview.sha256||node.kind==='layered')return;
 if(node.kind==='original'&&graph.adoptedWhole?.nodeId!==node.id){
  const reason=document.createElement('p');
  reason.id='image-version-style-reason';reason.textContent='采用这张原图后可保存为风格。';
  pictureActions.append(reason);
  return;
 }
 const button=document.createElement('button');
 button.type='button';button.id='image-version-save-style';button.textContent='保存为风格';
 button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','style-management');
 button.onclick=()=>{
  if(!isCurrent())return;
  const nodeStyle={projectId,pageId,nodeId:node.id,versionId:node.versionId,sha256:node.preview.sha256};
  return openContextPanel('style-versions',stylePanel,button,{nodeStyle});
 };
 pictureActions.append(button);
});
imageVersions.registerNodeAction(({node,records})=>{
 const tasks=document.createElement('button');
 tasks.id='image-version-tasks';tasks.type='button';tasks.textContent='本节点任务';
 tasks.onclick=()=>openTaskRecords({scope:'node',nodeId:node.id},tasks);
 records.append(tasks);
});
registerImageVersionEdits(imageVersions,{api:rawApi,address:workspaceAddress,loadLayered:loadImageVersionPreview,regionalEdit:{select:selectImageVersionRegions}});
const comparisonParam=entryAddress.searchParams.get('comparison');
const comparisonId=canvasIdPattern.test(comparisonParam)?comparisonParam:null;
const imageVersionCompare=initImageVersionCompare({canvas:imageVersions,root:$('#image-version-canvas'),api:rawApi,token,
 onCloseLink(){workspaceAddress.searchParams.delete('comparison');updateCanvasAddress(project?.id,currentPage()?.id);}});
function openImageVersionView(){
 if(pending||dragging||inlineEditor)return;
 rememberLayerView();
 canvasObservation.returnToCanvas();
 canvasEditing=false;showImageVersions=true;returnToImageVersions=false;
 clearImageVersionLocation();
 workspaceAddress.searchParams.set('view','versions');
 saveCanvasVersionView();
 render();
 canvasVersionMore.focus();
}
$('#canvas-edit-toggle').onclick=openLayerVersionEditor;
$('#image-version-canvas-open').onclick=openImageVersionView;
function closeProjectLayerEditor(){
 if(pending||dragging||inlineEditor)return;
 closePanel(false);
 if(returnToImageVersions)return openImageVersionView();
 const viewport=$('#viewport'),left=viewport.scrollLeft,top=viewport.scrollTop;
 canvasEditing=false;
 workspaceAddress.searchParams.delete('view');
 saveCanvasVersionView();
 render();
 requestAnimationFrame(()=>viewport.scrollTo(left,top));
 focusCanvasView();
}
function requestProjectLayerClose(pageId){
 if(!projectLayerDialog.open||pending||dragging||projectLayerClosePrompt.open)return;
 inlineEditor?.preserve();
 const page=currentPage(),projectId=project.id;
 const leaveEditor=()=>{
  if(!projectLayerDialog.open||project?.id!==projectId||currentPage().id!==page.id)return;
  if(pageId)switchEditorPage(pageId);
  else closeProjectLayerEditor();
 };
 const scope=projectId+':'+(pageId?page.id+':':'');
 const hasDraft=[...drafts].some(([key,forms])=>key.startsWith(scope)&&Object.values(forms).some(fields=>Object.keys(fields).length));
 if(!dirty&&!hasDraft)return leaveEditor();
 const action=pageId?'切换':'关闭';
 $('#project-layer-close-message').textContent=hasDraft?
  '属性面板还有待应用的修改。可继续编辑并应用，或保留草稿后'+action+'。':
  '「'+page.name+'」所在工程还有未保存的修改。可先保存，也可保留修改后'+action+'。';
 const save=$('#project-layer-close-save'),retain=$('#project-layer-close-return');
 save.hidden=hasDraft;
 save.textContent='保存并'+action;
 retain.textContent='保留修改并'+action;
 retain.onclick=()=>{projectLayerClosePrompt.close();leaveEditor();};
 save.onclick=async()=>{
  projectLayerClosePrompt.close();
  await $('#save-button').onclick();
  if(!dirty&&!saveError)leaveEditor();
  else $('#canvas-edit-return').focus();
 };
 projectLayerClosePrompt.showModal();
 $('#project-layer-close-keep').focus();
}
function keepProjectLayerEditing(){
 projectLayerClosePrompt.close();
 $('#canvas-edit-return').focus();
}
$('#canvas-edit-return').onclick=()=>requestProjectLayerClose();
projectLayerDialog.oncancel=event=>{event.preventDefault();requestProjectLayerClose();};
projectLayerClosePrompt.oncancel=event=>{event.preventDefault();keepProjectLayerEditing();};
$('#project-layer-close-keep').onclick=keepProjectLayerEditing;

let canvasLayoutRead;
function refreshCanvasLayoutReview(page){
 const root=$('#canvas-layout-review'),projectId=project.id;
 const key=`${projectId}:${page.id}:${project.revision}:${dirty}`;
 if(canvasLayoutRead===key)return;
 canvasLayoutRead=key;root.hidden=true;
 if(!page.canvasLayoutVersions?.current||page.canvasLayoutVersions.current==='manual')return;
 rawApi(`/api/projects/${projectId}/pages/${page.id}/restoration`).then(state=>{
  if(canvasLayoutRead!==key||project?.id!==projectId||currentPage()?.id!==page.id||$('#editor').hidden)return;
  if(state.adaptation.status!=='needs-review')return;
  const reasons=state.dependencies.length?state.dependencies:state.needsSave?['分层稿有未保存的编辑，保存后复核画幅及交付。']:
   ['当前分层版次的布局、素材或适配依据已变化，请复核画幅与正式交付。'];
   const layers=[...new Set(state.impacts.flatMap(impact=>impact.affectedLayers.map(layer=>layer.name)))];
  $('#canvas-layout-review-message').textContent=[...reasons,...(layers.length?[layers.join('、')]:[])].join(' ');
  root.hidden=false;
 }).catch(()=>{});
}
$('#canvas-layout-review-open').onclick=event=>projectAdaptationButton.onclick(event);

function renderCanvasStep(page){
 const {label:phase,task}=pageProgress(page),adoption=adoptedImageVersion(page);
 const {kind,adopted,source,restoration,deliveryPreview,candidate}=canvasVersionState(page);
 const delivery=projectDeliveryState?.key===deliveryContextKey(project,page)?projectDeliveryState:null;
 void refreshProjectDelivery();
 const review=projectScreenReview.page(page.id),candidates=review?.candidates??[];
 const pendingVersions=candidates.filter(item=>item.pendingReview);
 const labels={original:'原图',adopted:'已采用整图',candidate:'候选',restoration:'分层还原稿',delivery:'交付定稿',
  layers:page.instances.length?'图层画布':source?'原图':'空白画布'};
 const marker=kind==='adopted'?screenVersionName(adopted):candidate?screenVersionName(candidate):
  kind==='delivery'?deliveryPreview.label:null;
 const previewState=[labels[kind],marker].filter(Boolean).join(' · ');
 const versionLabel=adoption&&adopted?.id===adoption.versionId?screenVersionName(adopted):adoption?.versionId.slice(0,8);
 const adoptionState=adoption?[(adoption.kind==='layered'?'已采用分层稿':'已采用整图'),versionLabel,adoption.name].join(' · '):null;
 const repair=review?.stage==='needs-repair';
 const graphStatus=repair?['整图需返修',adoptionState].filter(Boolean).join(' · '):adoptionState??(adopted?'已采用整图 · '+screenVersionName(adopted):pendingVersions.length?'整图待确认':phase);
 $('#current-page-name').textContent=$('#current-page-name').title=page.name;
 $('#canvas-version').textContent=$('#canvas-version').title=showImageVersions?graphStatus:previewState;
 $('#canvas-stage').textContent=repair?(adoption?.kind==='layered'?layeredPageProgress(page).label:showImageVersions?'':'整图需返修'):adoption?adoption.kind==='layered'?
  layeredPageProgress(page).label:'分层还原稿待生成':
  delivery?.ready&&restoration&&!pendingVersions.length&&review?.stage!=='needs-repair'?'已确认三种画幅':
  adopted&&!restoration&&!deliveryPreview?'分层还原稿待生成':showImageVersions?'':phase;
 void renderCanvasVersions(page);
 refreshCanvasTaskStatus(page);
 refreshCanvasLayoutReview(page);
 const action=canvasCurrentAction;
 let label,runAction,menuAction,showAdaptation=false;
 if(candidate?.pendingReview){
  label='审核这版';runAction=()=>projectScreenReview.openCandidate(candidate);
 }else if(pendingVersions.length&&!(adopted&&candidate)&&adoption?.kind!=='layered'){
  label='查看待审核图版';runAction=()=>{
   if(pendingVersions.length===1){
    const {id,sha256}=pendingVersions[0];setCanvasVersion({kind:'candidate',id,sha256});
   }else openCanvasVersions({pendingOnly:true,origin:action});
  };
 }else if(repair){
  label='查看返修';runAction=()=>$('#project-screen-review-page').onclick();
  showAdaptation=adoption?.kind==='layered';
 }else if(adoption?.kind==='layered'){
  showAdaptation=true;
 }else if(!adoption&&restoration){
  showAdaptation=true;
 }else if(!adoption&&!adopted){
  if(task){
   label='本界面任务';runAction=()=>openTaskRecords({scope:'page'},action);
  }else if(source&&!page.instances.some(layer=>!layer.sourceImage)){
   label='界面设计';menuAction=$('#visual-button');
  }else if(!page.instances.length){
   label='导入界面图片';menuAction=$('#project-restyle-button');
  }
 }
 if(menuAction)runAction=()=>menuAction.onclick();
 action.dataset.menuAction=menuAction?.id??'';
 const showDelivery=showAdaptation&&!!delivery?.ready;
 action.hidden=canvasEditing||showAdaptation&&!repair||!runAction;
 canvasAdaptationRecheck.hidden=canvasEditing||!(showImageVersions||showAdaptation);
 canvasAdaptationRecheck.classList.toggle('primary',showAdaptation&&!showDelivery);
 canvasDeliveryActions.hidden=canvasEditing||!showDelivery;
 projectAdaptationButton.hidden=!canvasAdaptationRecheck.hidden;
 projectDeliveryButton.hidden=!canvasDeliveryActions.hidden;
 action.textContent=label??'';action.onclick=runAction??null;
}
function render(){
  inlineEditor?.preserve();
  renderNavigation();renderLibrary();
  $('#image-version-canvas-open').hidden=showImageVersions||canvasEditing;
  imageVersionCompare.scope(showImageVersions?project.id:null,currentPage()?.id);
  renderImageVersionAdoption(currentPage());
  const query=workspaceAddress.searchParams;
  imageVersions.render(project,currentPage(),{visible:showImageVersions,nodeId:query.get('nodeId')??query.get('componentNode'),
   taskId:query.get('imageEdit'),editNode:query.get('view')==='layers'&&!query.has('imageEdit')&&!query.has('comparison')&&!query.has('componentNode')});
  const page=currentPage(),stage=$('#stage');layerCanvas.apply();stage.replaceChildren();$('#layer-list').replaceChildren();
  projectReuseButton.hidden=false;
  projectBatchAttachment.render();
  projectStyleSample.render();
  projectScreenReview.render();
  if(projectReuseLocation&&(projectReuseLocation.projectId!==project.id||projectReuseLocation.pageId!==page.id))closeProjectReuse();
  if(pageRename&&(pageRename.projectId!==project.id||pageRename.pageId!==page.id))closePageRename();
  const source=pageSourceImage(project,page.id),choosing=imageEntry?.projectId===project.id&&imageEntry.pageId===page.id;
  renderCanvasMaterials(page);
  canvasRestyleCandidates.render();
  canvasObservation?.render();
  $('#page-source-tools').hidden=false;
  $('#art-delivery-compare').hidden=project.artDelivery?.pageId!==page.id||!project.artDelivery.referenceId;
  $('#page-source-summary').textContent=source?`${page.instances.length?'当前原图':'原图预览'} · ${source.name}${page.instances.length?'':' · 可继续修改或分析组件'}`:`${choosing?entryNames[imageEntry.mode]+' · ':''}选择一张 PNG 图片，在主工作区预览后继续。`;
  const chooseSource=$('#page-source-choose');
  chooseSource.textContent=source?'添加原图版本':'设置原图';
  chooseSource.title=source?'将新图设为当前原图，保留旧版本和分支':'为当前界面设置原图';
  const canvasKind=renderCanvasVersion(page,stage);
  const showingPreview=!!stage.querySelector('#page-adopted-preview')||!!stage.querySelector('#canvas-version-preview');
  if(canvasKind==='adopted')$('#page-source-summary').textContent='已采用整图预览 · '+page.name;
  $('#page-source-summary').hidden=!source||canvasKind==='adopted';

  if(!showingPreview&&!page.instances.length){
    if(source){const image=document.createElement('img');image.id='page-source-preview';image.alt='当前界面原图：'+source.name;image.src=`${base()}/${source.kind==='reference'?'references':'assets'}/${source.id}`;image.draggable=false;image.tabIndex=0;image.setAttribute('role','button');image.setAttribute('aria-label','选择原图：'+source.name);image.onclick=event=>{event.stopPropagation();return selectPageSource(source);};image.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();return selectPageSource(source);}};const owner=project.id;image.onerror=()=>{if(project?.id===owner&&currentPage().id===page.id)notice('当前原图无法显示，请核对工程原文件，或使用「添加原图版本」重新选择。','error');};stage.append(image);}
    else{const empty=document.createElement('div');empty.id='empty-stage';empty.textContent=choosing?'点击上方“设置原图”开始':'添加文字或导入 PNG 图片';stage.append(empty);}
  }
  for(const layer of showingPreview?[]:page.instances){
    const name=canvasLayerName(project,page.id,layer);
    const node=document.createElement('div');node.className='instance';node.dataset.id=layer.id;node.setAttribute('role','button');node.tabIndex=0;node.hidden=!isVisible(page,layer);node.classList.toggle('locked',isLocked(page,layer));
    const owner=project.id;
    renderLayer(node,layer,{name,url:base()+'/assets/'+layer.versionId,onError:()=>{
      if(project?.id!==owner||!node.isConnected)return;
      node.classList.add('missing');node.textContent='素材缺失：'+name;missing.add(layer.versionId);
      notice('素材缺失或无法显示：'+name+'（'+layer.versionId+'.png）。请恢复工程 assets 目录原图；其他布局仍可编辑。','error');
    }});
    layerCanvas.bind(node,layer,project.revision);
    node.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();select(layer.groupId||layer.id,event.shiftKey);}};stage.append(node);
  }
  if(!showingPreview)canvasAssembly?.paint();
  for(const id of selectedIds)if(!targetFor(page,id))selectedIds.delete(id);
  if(selectedId&&!selectedIds.size&&targetFor(page,selectedId))selectedIds.add(selectedId);
  layerControls.render();if(source&&!page.instances.length){const row=document.createElement('button');row.className='layer-row';row.id='page-source-layer';row.textContent='原图 · '+source.name;row.onclick=()=>selectPageSource(source);$('#layer-list').append(row);}
  document.querySelectorAll('.instance').forEach(n=>{const layer=page.instances.find(l=>l.id===n.dataset.id);n.classList.toggle('selected',selectedIds.has(n.dataset.id)||selectedIds.has(layer?.groupId));});
  workspaceNavigation?.refresh();selectedId=[...selectedIds].at(-1)||null;properties();renderCanvasEditing();renderCanvasStep(page);fontWarnings();codexPanel.selectionChanged();conversations?.render();if(candidatePreview)showCandidate(candidatePreview);
}
function showCandidate(candidate){
  const wasPreviewing=!!candidatePreview;candidatePreview=candidate;
  if(!project||$('#editor').hidden)return;
  const page=currentPage();
  for(const original of page.instances){
    const layer=candidate&&candidate.projectId===project.id&&candidate.pageId===page.id&&candidate.instanceId===original.id?candidate.preview:original;
    const node=$(`.instance[data-id="${original.id}"]`);if(!node)continue;placeLayer(node,layer);node.classList.toggle('candidate-preview',layer!==original);
    if(layer.type==='image'){const img=node.querySelector('img');if(img)img.src=`${base()}/assets/${layer.versionId}`;}
    else{const text=node.querySelector('.text-content');if(text)renderTextContent(text,layer);}
  }
  if(candidate)notice('正在原位置比较候选；当前工程绑定保持。点击“返回当前显示”继续编辑。');
  else if(wasPreviewing&&candidate===null)notice('已返回当前显示，可继续编辑。');
}
const layerCanvas=createLayerCanvas({
 viewport:$('#viewport'),stage:$('#stage'),area:$('#stage-area'),zoomLabel:$('#zoom-label'),
 zoomIn:$('#zoom-in'),zoomOut:$('#zoom-out'),fitButton:$('#fit-button'),fields:$('#properties-form').elements,
 getPage:currentPage,getSelection:()=>selectedIds,select,controls:layerControls,report:notice,onView:rememberLayerView,
 doubleClick(layer,node){select(layer.id);if(layer.type==='text')editInline(layer,node);},
 blocked:()=>!project||dragging||inlineEditor,
 canMove(){
  if(readOnlyCanvasPreview()){notice('当前为只读预览，请先打开工程分层再移动。');return false;}
  if(pending){notice('正在提交操作，画布暂时只读，请稍后再移动。');return false;}
  if(candidatePreview)notice('候选比较期间画布只读，请先点击“返回当前显示”再移动对象。');
  return !candidatePreview;
 },
 dragState(active){dragging=active;if(!active)Promise.resolve().then(flushProject);},
 commit: function moveSelection({target,ids,members,expectedRevision,dx,dy,reset}){
  const pageId=currentPage().id,key=draftKey(),changes=target&&{x:target.x+dx,y:target.y+dy};
  return run(async()=>{
   try{
    project=await api(base()+'/layers',{pageId,action:'move',ids,expectedRevision,dx,dy});
    markDirty(true);render();notice('位置已更新，请保存工程。');
   }catch(error){
    reset();
    if(error.errorCode==='project_revision_conflict'){
     if(!target)return reviewProjectConflict(error,null,()=>{
      const source=project.id,revision=project.revision;
      offerLayerMove($('#notice'),'project-layer-',currentPage(),{ids,members,dx,dy},()=>{
       if(project.id!==source||currentPage().id!==pageId||!canvasEditing||project.revision!==revision||
         ids.length!==selectedIds.size||ids.some(id=>!selectedIds.has(id)))
        return notice('工程或选择已变化，请重新核对移动范围。');
       return moveSelection({ids,members,expectedRevision:revision,dx,dy,reset:()=>{}});
      });
     },'取消本次移动');
     const draft=drafts.get(key)??{},fields=draft['properties-form']??={};
     if(dx)fields.x=String(changes.x);
     if(dy)fields.y=String(changes.y);
     drafts.set(key,draft);draftRevisions.set(fields,expectedRevision);
     properties();await reviewProjectConflict(error,fields);
    }else{properties();throw error;}
   }
  });
 }
});
$('#viewport').onscroll=rememberLayerView;
$('#create-form').onsubmit=event=>{event.preventDefault();run(async()=>{
 const f=event.target;
 showProject(await api('/api/projects',{name:f.elements.name.value,width:Number(f.elements.width.value),height:Number(f.elements.height.value)}));
 notice('工程已创建并保存。','success');return openProjectRestyle();
});};
$('#new-page-button').onclick=()=>{if(pending||dragging||inlineEditor)return;closePageRename();closePanel(false);const form=$('#page-create-form');form.hidden=false;form.elements.name.value=`页面 ${project.pages.length+1}`;form.elements.width.value=currentPage().width;form.elements.height.value=currentPage().height;pageCreation={projectId:project.id,operationId:crypto.randomUUID()};form.elements.name.focus();};
$('#page-create-cancel').onclick=()=>{$('#page-create-form').hidden=true;pageCreation=null;$('#new-page-button').focus();};
let pageRename=null;
function closePageRename(){pageRename=null;$('#page-rename-form').hidden=true;}
$('#rename-page-button').onclick=()=>{
 if(pending||dragging||inlineEditor)return;
 if(pageCreation)$('#page-create-cancel').onclick();
 const form=$('#page-rename-form'),page=currentPage();
 pageRename={projectId:project.id,pageId:page.id};
 form.hidden=false;form.elements.name.value=page.name;form.elements.name.focus();
};
$('#page-rename-cancel').onclick=()=>{closePageRename();$('#rename-page-button').focus();};
$('#page-rename-form').onsubmit=event=>{
 event.preventDefault();
 return run(async()=>{
  const target=pageRename;
  if(!target||target.projectId!==project.id||target.pageId!==currentPage().id)throw new Error('请重新选择要重命名的界面');
  project=await api(`${base()}/rename-page`,{pageId:target.pageId,name:event.target.elements.name.value});
  closePageRename();markDirty(false);render();$('#rename-page-button').focus();notice('界面名称已保存。','success');
 });
};
$('#page-create-form').oninput=event=>{if(pageCreation){pageCreation.operationId=crypto.randomUUID();if(event.target.name==='name')pageCreation.nameEdited=true;}};
$('#page-create-form').onsubmit=event=>{event.preventDefault();return run(async()=>{if(!pageCreation||pageCreation.projectId!==project.id)throw new Error('请重新打开新建页面');const f=event.target.elements,before=new Set(project.pages.map(p=>p.id));project=await api(`${base()}/pages`,{operationId:pageCreation.operationId,name:f.name.value,nameAutomatic:!pageCreation.nameEdited&&f.name.value==='页面 '+(project.pages.length+1),width:Number(f.width.value),height:Number(f.height.value)});const page=project.pages.find(p=>!before.has(p.id));if(page){rememberPageView();activePageId=page.id;rememberActivePage();selectedId=null;selectedIds.clear();$('#project-screen-review-filter').checked=false;}$('#page-create-form').hidden=true;pageCreation=null;markDirty(false);render();fit();notice('页面已创建并保存。选择当前步骤继续制作。','success');});};
$('#add-text').onclick=()=>{if(readOnlyCanvasPreview())return;return run(async()=>{project=await api(`${base()}/text`,{name:'普通文字',content:'文字',pageId:currentPage().id});select(currentPage().instances.at(-1).id);markDirty(true);render();notice('文字层已添加。在右侧编辑文案、数值和样式，然后保存工程。','success');$('#text-form').elements.content.focus();});};
$('#text-form').onsubmit=event=>{event.preventDefault();if(readOnlyCanvasPreview())return;return run(async()=>{
  const f=event.target.elements;
  const changes={name:f.name.value,content:f.content.value,role:f.role.value,style:readLayerTextStyle(f)};
  if(await applyLayerForm('text-form',`${base()}/text/${selectedId}`,{...changes,pageId:currentPage().id}))notice('文字已更新，请保存工程。','success');
});};
$('#properties-form').onsubmit=event=>{event.preventDefault();if(readOnlyCanvasPreview())return;return run(async()=>{
 const changes={},fields=event.target.elements;
 for(const key of ['x','y','width','height','rotation'])if(!fields[key].disabled)changes[key]=Number(fields[key].value);
 if(!fields.name.disabled)changes.name=fields.name.value;
 if(!$('#art-layer-state').hidden){
  const layer=currentPage().instances.find(item=>item.id===selectedId);
  const grayscale=Number(fields.grayscale.value),interactable=fields.interactable.value;
  if(grayscale!==(layer.presentation?.grayscale??0))changes.presentation={grayscale};
  if(interactable!==String(artInteraction(currentPage(),layer)??''))changes.interactable=interactable===''?null:interactable==='true';
 }
 if(await applyLayerForm('properties-form',`${base()}/transform`,{pageId:currentPage().id,instanceId:selectedId,changes}))notice('布局已更新，请保存工程。');
});};
const reviseLayerImage=$('#layer-revision');
reviseLayerImage.onclick=()=>{
 if(reviseLayerImage.disabled||reviseLayerImage.hidden||pending||dragging||readOnlyCanvasPreview())return;
 const page=currentPage(),layer=targetFor(page,selectedId),parent=project.versions.find(item=>item.id===layer.versionId);
 const url=base()+'/layers',target={pageId:page.id,expectedRevision:project.revision};
 openRevisionDialog({target:{projectId:project.id,pageId:page.id},layer,parent,
  load:async()=>(await api(url,{action:'read-image',versionId:layer.versionId})).png,
  inspect:input=>api(url,{...target,...input,action:'inspect-revision'}),
  apply:input=>run(async()=>{
   project=await api(url,{...target,...input,action:'apply-revision'});
   markDirty(false);render();notice(revisionNotice(project,input.operationId),'success');
  },{propagate:true})});
};
const replaceLayerImage=$('#layer-replace-image'),replacementFile=$('#layer-replace-file');
let replacementTarget;
async function replaceProjectLayer({projectId,pageId,instanceId,expectedRevision,sync,mergeGray},source){
 if(project?.id!==projectId||currentPage()?.id!==pageId||selectedId!==instanceId||pending||dragging||readOnlyCanvasPreview())
  throw new Error('请重新选择需要更换的图片图层。');
 await run(async()=>{
  let result;
  try{result=await api(base()+'/layers',{action:'replace-image',pageId,instanceId,expectedRevision,sync,mergeGray,...source});}
  catch(error){
   return reviewProjectConflict(error,null,()=>{
    const layer=currentPage()?.id===pageId&&selectedId===instanceId&&targetFor(currentPage(),instanceId);
    if(layer?.type!=='image'||isLocked(currentPage(),layer))return notice('原图层已变化，请重新选择可编辑的图片图层。','error');
    layerPicker.open(project,pageId,layer,undefined,source);
   });
  }
  if(result.revision===expectedRevision)return notice('已在使用所选版本。');
  project=result;markDirty(true);render();
  notice(mergeGray?'已合并 '+(sync.length+1)+' 个灰图实例，请保存工程。':sync.length?'已更换 '+(sync.length+1)+' 个图片实例，请保存工程。':'图片已更换，请保存工程。','success');
 },{propagate:true});
}
const layerPicker=createLayerImagePicker({prefix:'layer',allowSync:true,trigger:replaceLayerImage,
 onLocal:target=>{replacementTarget=target;replacementFile.click();},
 onVersion:(target,versionId,png)=>replaceProjectLayer(target,png?{png}:{versionId})});
projectLayerDialog.append(layerPicker.dialog);
replaceLayerImage.onclick=()=>{
 if(replaceLayerImage.disabled||replaceLayerImage.hidden||pending||dragging)return;
 const page=currentPage();
 layerPicker.open(project,page.id,targetFor(page,selectedId));
};
replacementFile.oncancel=()=>{replacementTarget=undefined;};
replacementFile.onchange=async()=>{
 const file=replacementFile.files?.[0],target=replacementTarget;
 replacementFile.value='';replacementTarget=undefined;
 if(!file||!target)return;
 try{await replaceProjectLayer(target,{png:await readEditorPng(file)});}
 catch(error){notice('更换失败：'+error.message,'error');}
};
const layerExportMode=setupLayerExportMode($('#export-layer-mode'));
$('#export-layer').onclick=async event=>{
 const button=event.currentTarget,page=currentPage(),layer=targetFor(page,selectedId);
 if(button.hidden||button.disabled||!layer)return;
 const original={projectId:project.id,pageId:page.id},parent=project.versions.find(item=>item.id===layer.versionId);
 const path=`${base()}/assets/${layer.versionId}`,name=canvasLayerName(project,page.id,layer),mode=layerExportMode.value;
 button.disabled=true;
 try{
  const assets=[];
  if(layer.type==='image'){
   const response=await fetch(path,{headers:{'X-LayerScene-Token':token}});
   if(!response.ok)throw new Error('找不到图层的原始图片，请恢复素材后重试。');
   assets.push({versionId:layer.versionId,png:await readPngBase64(await response.blob())});
  }
  if(layer.type==='image'&&mode==='original')await rememberLayerOriginal(original,layer,parent,assets[0].png);
  await downloadLayerPng(layer,assets,name,mode);
  notice('已开始下载此图层 PNG。','success');
 }catch(error){notice('导出图层失败：'+error.message,'error');}
 finally{button.disabled=false;}
};

$('#save-button').onclick=async()=>{
 if(pending||dragging||!project)return;
 if(dialogueSync?.source===project){
  const sync=dialogueSync;
  await sync.result;
  if(project!==sync.source||pending||dragging||$('#editor').hidden)return;
 }
 const {id,revision}=project,restoration=restorationTarget(project),sequence=++saveSequence;
 const target=canvasEditing?currentPage().name+' · 工程分层 · ':'';
 let saved;
 try{
  if(restoration){
   await run(async()=>{
    const pageId=project.pages[0].id;
    await api(`/api/batch-workbench/${restorationBatch}/layout/save`,{itemId:restorationItem,projectId:id,pageId,revision});
   },{propagate:true});
   saved={revision};
  }else saved=await api(`${base()}/save`,{expectedRevision:revision});
 }catch(error){
  if(sequence===saveSequence&&project?.id===id){
   saveError=error.message;renderSaveState();notice(error.message,'error');
   if(error.errorCode==='project_revision_conflict')await reviewProjectConflict(error);
  }
  return;
 }
 if(sequence!==saveSequence||project?.id!==id)return;
 saveError=null;
 if(project.revision===saved.revision)markDirty(false);
 else renderSaveState();
 if(restoration){notice('还原版本已保存，可回到批次核对。','success');return;}
 notice(target+`工程已保存（修订 ${saved.revision}）。${dirty?'后续修改仍待保存。':'刷新或重开可继续编辑。'}`,'success');
 if(dirty)return;
 const page=currentPage();
 if(isRestoration(page)){refreshCanvasLayoutReview(page);void refreshProjectDelivery(true);}
 if(!projectAdaptation.hidden&&page.canvasLayoutVersions)await projectRestorationReview.open();
};
const projectListReturn=$('#project-list-return'),homeButton=$('#home-button');
function returnToProjectList(){
 return run(async()=>{
  projectOnboarding.close(false);
  inlineEditor?.preserve();rememberPageView();closePanel(false);closePageRename();
  imageVersionCompare.scope();updateCanvasAddress();$('#project-more').open=false;
  for(const id of ['canvas-link-fallback','save-button','history-actions','style-button','project-style-current','creative-batch-open','creative-continue','creative-page-redo','project-title','home-button',
   'canvas-project-tools','canvas-copy-link','task-recovery-button','editor','reference-planning','component-generation','visual-drafts']){
   $('#'+id).hidden=true;
  }
  syncProjectLayerDialog(false);
  $('#home').hidden=false;$('#backup-button').disabled=false;
  for(const name of ['save','assets','style','reference','generation','experience','task-recovery','visual','export','project-dialogue','conversation']){
   $('#'+name+'-button').disabled=true;
  }
  codexPanel.selectionChanged();
  $('#project-title').textContent=$('#project-title').title='';
  $('#save-state').textContent='尚未打开工程';
  for(const button of $('#history-actions').querySelectorAll('button'))button.disabled=true;
  notice('正在读取工程列表，完成后可从顶部导入备份。');
  await list();notice('从列表打开工程，或创建新的固定尺寸页面。');homeMaterials.focus();
 });
}
homeButton.onclick=()=>{
 if($('#editor').hidden||pending||dragging||projectListReturn.open)return;
 $('#project-list-return-message').textContent=dirty?
  '工程还有未保存的修改。服务运行期间可重新打开工程继续编辑。':
  '返回后可以从工程列表重新打开当前工程。';
 projectListReturn.showModal();
 $('#project-list-return-cancel').focus();
};
function cancelProjectListReturn(){
 projectListReturn.close();
 homeButton.focus();
}
$('#project-list-return-cancel').onclick=cancelProjectListReturn;
projectListReturn.oncancel=event=>{event.preventDefault();cancelProjectListReturn();};
$('#project-list-return-confirm').onclick=()=>{
 if(!projectListReturn.open||pending||dragging)return;
 projectListReturn.close();
 return returnToProjectList();
};
$('#refresh-list').onclick=()=>run(()=>list(true));window.addEventListener('resize',()=>{if(project)layerCanvas.apply();});window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
if(canvasAddress)$('.brand').onclick=event=>{event.preventDefault();return returnToProjectList();};
let redesignStageObserver=()=>{};
function acceptProject(p){
  if(!project||p.id!==project.id||p.revision<project.revision)return;
  const content=value=>JSON.stringify({...Object.fromEntries(Object.entries(value).filter(([key])=>!['conversationBindings','onboarding','revision','editorDirty','instanceEditing'].includes(key))),instanceEditing:value.instanceEditing??{candidates:[],operations:[],requests:[]}});
  if(p.revision>project.revision&&content(p)===content(project)){
    project.conversationBindings=p.conversationBindings;project.onboarding=p.onboarding;project.revision=p.revision;
    if(typeof p.editorDirty==='boolean'){project.editorDirty=p.editorDirty;markDirty(p.editorDirty);}
    conversations?.render();refreshPageProgress();redesignStageObserver();return;
  }
  if(p.revision===project.revision){
    // 请求状态可独立于画布修订变化；更新制作信息而保留节点与输入。
    for(const key of ['batchComponentProduction','batchVisualCreation','imageImport','referencePlanning','visualDrafts','componentGeneration','productionExperience','sceneAssembly','sceneRedesign','sceneVisuals','continuousCreation','stylePages','suitePlanning','conversationBindings'])if(p[key]!==undefined)project[key]=p[key];
    if(typeof p.editorDirty==='boolean'){project.editorDirty=p.editorDirty;markDirty(p.editorDirty);}
    conversations?.render();refreshPageProgress();redesignStageObserver();return;
  }
  if(pending||dragging||inlineEditor){if(!deferredProject||p.revision>deferredProject.revision)deferredProject=p;return;}
  const focused=document.activeElement,pageId=focused?.dataset?.pageId,layerId=focused?.dataset?.id,focusId=focused?.id;
 project=p;redesignStageObserver();if(typeof p.editorDirty==='boolean')markDirty(p.editorDirty);render();
 if(focused&&!focused.isConnected){
  const next=pageId?Array.from($('#page-list').querySelectorAll('button')).find(button=>button.dataset.pageId===pageId):
   layerId?Array.from($('#stage').querySelectorAll('.instance')).find(node=>node.dataset.id===layerId):focusId?document.getElementById(focusId):null;
  if(next&&shown(next)&&!next.disabled)next.focus();
 }
}
function flushProject(){if(!pending&&!dragging&&!inlineEditor&&deferredProject){const p=deferredProject;deferredProject=null;acceptProject(p);}}
let panelTrigger=null,activePanelId=null,activePanelContext=null,contextReturn=null,preparationReturn=null,workflowBinding=null,workflowFeedback=null;
const panelControllers=[],panelViews=new Map();
const workflowNames={'reference-planning':'组件分析','component-generation':'组件制作','visual-drafts':'界面设计','batch-visual-creation':'批量界面设计','batch-component-production':'批量组件','suite-plan':'规划整套 UI'};
function activeWorkflow(){
 const source=activePanelContext;
 return source&&workflowNames[source.id]&&source.projectId===project?.id&&source.pageId===currentPage()?.id?source:null;
}
function clearWorkflowFeedback(){
 if(!workflowFeedback)return;
 const feedback=workflowFeedback;workflowFeedback=null;feedback.root.remove();feedback.cancel?.();
}
function batchSubmissionSlot(source,path){
 return source.id==='batch-visual-creation'&&path.endsWith('/batch-visual/advance')?$('#batch-visual-submission-preflight'):null;
}
async function restoreBatchSubmission(batchId,reviewId){
 const source=activeWorkflow();if(source?.id!=='batch-visual-creation')return;
 try{
  const {drafts}=await rawApi(`/api/projects/${source.projectId}/pending-drafts`);
  if(activeWorkflow()!==source||workflowFeedback)return;
  const draft=drafts.find(d=>batchSubmissionSlot(source,d.operation.path)&&d.operation.input.batchId===batchId&&
   d.operation.input.reviewId===reviewId&&d.preparation?.automatic&&!d.requestId);
  if(draft)showWorkflowPreparation(source,draft,{focus:false});
 }catch(error){
  if(activeWorkflow()===source&&!workflowFeedback)workflowReport(source,`暂时无法读取这批图项的提交状态。${error.message}`,[],{slot:$('#batch-visual-submission-preflight'),focus:false});
 }
}
function showWorkflowPreparation(source,draft,{focus=true}={}){
 const waiting=value=>value.stage==='preparing'&&!['unknown','blocked'].includes(value.preparation?.status);
 const {batchId,reviewId}=draft.operation.input,slot=batchSubmissionSlot(source,draft.operation.path);
 const stepped=slot&&!project.batchVisualCreation?.batches.find(b=>b.batchId===batchId)?.reviews.find(r=>r.id===reviewId)?.canvasOperationId;
 const stopped=value=>value.stage==='unknown'?'原提交结果待核对，请在任务中心查看记录。':
  '任务尚未提交。'+(stepped&&value.preparation?.status==='expired'?'主聊天检查超时，未取得通过回执。可结束原检查，保留总览和预算。':
   value.preparation?.message??value.message??'请在任务中心查看原记录。');
 const root=workflowReport(source,waiting(draft)?preparationFeedback(draft.preparation,slot?'这批图项':'这次任务').message:stopped(draft),[],{slot,focus}),status=root.querySelector('p');
 if(slot)batchVisualPanel.setSubmissionCheck(reviewId);
 let timer,ended=false;
 const current=()=>!ended&&workflowFeedback?.root===root&&activeWorkflow()===source;
 workflowFeedback.cancel=()=>clearTimeout(timer);
 const draftPath=`/api/projects/${draft.projectId}/pending-drafts/${draft.id}`;
 const stop=slot&&workflowAction(root,'workflow-stop-visual-check',stepped?'结束检查并保留总览':'结束检查并返回批量设置',async()=>{
   if(!current()||stop.disabled)return;
   stop.disabled=true;
   try{
    await rawApi(draftPath+'/stop-visual-preflight',{confirmed:true,batchId,reviewId});
    if(current()){
     ended=true;clearTimeout(timer);stop.hidden=true;
     batchVisualPanel.setSubmissionCheck(undefined);
     if(stepped){status.textContent='原检查已结束，本次未生图。可提交尚未开始的图项。';$('#batch-visual-advance').focus();}
     else batchVisualPanel.returnToSettings('原检查已结束，本次未生图。需求已保留。');
    }
   }catch(error){if(current())status.textContent=error.message;}
   finally{stop.disabled=false;}
  });
 async function poll(){
  if(!current())return;
  try{
   const value=await rawApi(draftPath);
   if(!current())return;
   const next=value.draft;
   if(stop)stop.hidden=!!next.requestId||next.stage==='cancelled';
   if(waiting(next)){status.textContent=preparationFeedback(next.preparation,slot?'这批图项':'这次任务').message;timer=setTimeout(poll,1500);return;}
   if(next.stage==='submitted'){
    const updated=await rawApi(`/api/projects/${draft.projectId}`);
    if(current()){
     acceptProject(updated);
     if(slot){await batchVisualPanel.refresh();if(!current())return;batchVisualPanel.setSubmissionCheck(undefined);}
     const localQueue=slot&&updated.batchVisualCreation?.batches.find(b=>b.batchId===batchId)?.reviews.find(r=>r.id===reviewId)?.dispatchQueue;
     status.textContent=localQueue?'检查已通过，图项已加入叠境队列并会依次派发。':'任务已提交，可在当前功能或任务中心查看进度。';
    }
   }else status.textContent=stopped(next);
  }catch(error){if(current()){status.textContent=`暂时无法读取原任务状态，正在重新核对。 ${error.message}`;timer=setTimeout(poll,1500);}}
 }
 if(waiting(draft))timer=setTimeout(poll,1500);
}
function workflowReport(source,message,items,{slot,focus=true}={}){
 clearWorkflowFeedback();
 const root=document.createElement('section'),status=document.createElement('p'),list=document.createElement('ul');
 root.id='workflow-preflight';root.className='card';root.tabIndex=-1;
 status.setAttribute('role','status');status.textContent=message;
 renderWorkflowChecks(list,items);
 root.append(status,list);
 const panel=$('#'+source.id),first=panel.children[0];
 if(slot)slot.append(root);else if(first)first.after(root);else panel.append(root);
 workflowFeedback={root};if(focus)root.focus();
 return root;
}
function renderWorkflowChecks(list,items){
 list.replaceChildren();
 for(const item of items){
  const node=document.createElement('li');node.textContent=item.label?`${item.label}：${item.message}`:item.message;
  for(const detail of item.details??[]){const note=document.createElement('p');note.textContent=detail;node.append(note);}
  list.append(node);
 }
}
function workflowAction(root,id,text,action){
 const button=document.createElement('button');button.type='button';button.id=id;button.textContent=text;button.onclick=action;root.append(button);return button;
}
function showWorkflowPreflight(source,error,trigger,path,body){
 const message=error.partialSubmission?'已经提交的请求继续保留，剩余范围的预检未通过。':'预检未通过，当前输入及已确认范围已保留。';
 const root=workflowReport(source,message,[],{slot:batchSubmissionSlot(source,path)}),status=root.querySelector('p'),list=root.querySelector('ul');
 workflowFeedback.path=path;
 const show=(failure,ready=false)=>{
  root.querySelector('#workflow-preflight-binding')?.remove();
  status.textContent=ready?'预检已通过，当前输入及已确认范围已保留。':message;
  if(ready)return list.replaceChildren();
  const {items,binding}=workflowPreflightDetails(failure),page=project.pages.find(page=>page.id===failure.conversationWait?.pageId);
  if(page&&source.id.startsWith('batch-'))items.unshift({label:'受阻界面',message:page.name});
  renderWorkflowChecks(list,items);
  if(binding)workflowAction(root,'workflow-preflight-binding',binding.replace?'前往项目与聊天换绑':'前往项目与聊天绑定',()=>openWorkflowBinding(source,binding,trigger));
 };
 show(error);
 mountPreflightActions({root,prefix:'workflow-preflight',api:rawApi,error,projectId:source.projectId,
  context:error.preflight?.context??{...body?.context,kind:businessOperationKind(path,body),pageId:source.pageId},
  isCurrent:()=>workflowFeedback?.root===root&&activeWorkflow()===source&&!workflowBinding,
  onReport:report=>show({preflight:report,conversationWait:report.conversationWait,message:report.message},report.ready)});
}
function reviewWorkflowHandoff(source,review){
 const {target,revisionId,requirements,approvals}=review.summary;
 const root=workflowReport(source,'请审阅本次制作交接。',[
  {message:`${target.pageName} · 方案 ${revisionId} · ${requirements}`},
  ...approvals.map(approval=>({message:`已批准最多 ${approval.maxCalls} 次图片调用 · ${approval.stopCondition}`})),
  ...review.changes.map(message=>({message}))]);
 return new Promise((resolve,reject)=>{
  const cancel=()=>reject(Object.assign(new Error('制作交接已保存。可继续编辑并重新审阅。'),{cancelled:true,preparationRequired:true}));
  const changed=event=>{if(within(event.target,$('#'+source.id)))clearWorkflowFeedback();};
  const cleanup=()=>{document.removeEventListener('input',changed,true);document.removeEventListener('change',changed,true);};
  workflowFeedback.cancel=()=>{cleanup();cancel();};
  document.addEventListener('input',changed,true);document.addEventListener('change',changed,true);
  workflowAction(root,'workflow-handoff-start','确认并开始制作',()=>{
   if(activeWorkflow()!==source)return clearWorkflowFeedback();
   workflowFeedback.cancel=null;cleanup();clearWorkflowFeedback();resolve(review);
  });
  workflowAction(root,'workflow-handoff-cancel','返回编辑',clearWorkflowFeedback);
 });
}
async function submitWorkflowDraft(path,body,options,handoff){
 const source=options.inlinePreflight?null:activeWorkflow(),trigger=document.activeElement,instanceId=selectedId;
 const inlinePreflight=options.inlinePreflight||!!source;
 const submit=async confirmedHandoff=>{
  const result=handoff?await pendingDraftWorkbench.handoff(path,body,{...options,...handoff,inlinePreflight,confirmedHandoff}):
   await pendingDraftWorkbench.submit(path,body,{...options,inlinePreflight,autoCheckBoundChat:!!source||options.autoCheckBoundChat});
  if(!result?.automaticDraft||!source)return result;
  if(activeWorkflow()===source)showWorkflowPreparation(source,result.automaticDraft);
  const draft=result.automaticDraft;
  const message=draft.stage==='preparing'?'任务已保存，主聊天检查通过后会自动提交':draft.preparation?.message??'任务尚未提交';
  throw Object.assign(new Error(message),{cancelled:true,preparationRequired:true});
 };
 if(!source)return submit(options.confirmedHandoff);
 clearWorkflowFeedback();
 try{
  try{return await submit();}catch(error){
   if(!error.handoffReview||activeWorkflow()!==source)throw error;
   const review=await reviewWorkflowHandoff(source,error.handoffReview);
   if(body.context?.instanceId&&selectedId!==instanceId)throw Object.assign(new Error('对象已切换，请重新审阅当前制作范围。'),{cancelled:true,preparationRequired:true});
   return await submit(review);
  }
 }catch(error){
  if(activeWorkflow()===source&&(error.conversationWait||error.preflight))showWorkflowPreflight(source,error,trigger,path,body);
  throw error;
 }
}
function openWorkflowBinding(source,binding,trigger,onReturn){
 if(activeWorkflow()!==source||workflowBinding)return;
 const origin=$('#'+source.id),panel=$('#workflow-panel');
 const suspended=[origin,...Array.from($('#editor').children).filter(node=>node!==panel&&node!==$('#right-sidebar-resize'))].map(node=>[node,node.inert]);
 workflowBinding={source,origin,trigger,onReturn,suspended,display:origin.style.display,scrollTop:panel.scrollTop};
 for(const [node] of suspended)node.inert=true;
 origin.style.display='none';source.trigger?.setAttribute('aria-expanded','false');
 workspaceNavigation?.show('conversation-workbench');
 $('#conversation-button').setAttribute('aria-expanded','true');
 const opening=conversations.open({role:binding.role??'planning',returnLabel:`返回${workflowNames[source.id]}`});
 if(binding.replace)$('#conversation-more').open=true;
 panel.scrollTop=0;$('#conversation-back').focus();
 return opening;
}
function restoreWorkflowPanel(){
 if(!workflowBinding)return null;
 const returning=workflowBinding;workflowBinding=null;
 for(const [node,inert] of returning.suspended)node.inert=inert;
 returning.origin.style.display=returning.display;
 return returning;
}
function returnFromWorkflowBinding(){
 const returning=restoreWorkflowPanel();
 if(!returning||activeWorkflow()!==returning.source)return closePanel();
 conversations.close();clearWorkflowFeedback();$('#conversation-button').setAttribute('aria-expanded','false');
 returning.onReturn?.();
 returning.source.trigger?.setAttribute('aria-expanded','true');
 workspaceNavigation?.show(returning.source.id,returning.source.options?.functionId);
 $('#workflow-panel').scrollTop=returning.scrollTop;
 const trigger=returning.trigger;
 (trigger?.isConnected&&!trigger.disabled&&shown(trigger)&&within(trigger,returning.origin)?trigger:returning.origin.querySelector('button'))?.focus();
}
const panelViewKey=id=>`${project?.id}:${currentPage()?.id}:${id}`;
const within=(node,root)=>{for(let n=node;n;n=n.parentElement)if(n===root)return true;return false;};
const shown=node=>{
 for(let n=node;n;n=n.parentElement){
  const parent=n.parentElement;
  if(n.hidden||parent?.tagName==='DETAILS'&&!parent.open&&n.tagName!=='SUMMARY')return false;
 }
 return true;
};
function rememberPanelFocus(event){
 if(!activePanelId||!within(event.target,$('#'+activePanelId)))return;
 const key=panelViewKey(activePanelId),view=panelViews.get(key)??{};
 view.focusId=event.target.id;view.selectionStart=event.target.selectionStart;view.selectionEnd=event.target.selectionEnd;panelViews.set(key,view);
}
document.addEventListener('focusin',rememberPanelFocus);document.addEventListener('focusout',rememberPanelFocus);
const panelIds=['project-dialogue','assets-management','batch-component-production','task-recovery','batch-task-management','batch-visual-creation','batch-image-import','conversation-workbench','portable-project','reference-planning','visual-drafts','component-generation','production-experience','page-export','style-versions','suite-plan'];
const sidebarWidthKey='layerscene-right-sidebar-width';
const sidebarEditor=$('#editor'),sidebarResize=$('#right-sidebar-resize');
const sidebarMin=220,sidebarMax=1100;
let sidebarWidth=360,sidebarDrag=null;
try{
 const saved=Number(localStorage.getItem(sidebarWidthKey));
 if(Number.isFinite(saved)&&saved>0)sidebarWidth=Math.round(Math.max(sidebarMin,Math.min(saved,sidebarMax)));
}catch{}
function sidebarLimit(){
 if(!sidebarEditor.clientWidth)return sidebarMax;
 const style=window.getComputedStyle(sidebarEditor);
 const left=parseFloat(style.getPropertyValue('--editor-left-width'))||248;
 const canvas=parseFloat(style.getPropertyValue('--editor-canvas-min-width'))||260;
 return Math.max(sidebarMin,Math.min(sidebarMax,sidebarEditor.clientWidth-left-canvas));
}
function paintSidebarWidth(preferred=sidebarWidth){
 const limit=sidebarLimit(),width=Math.max(sidebarMin,Math.min(preferred,limit));
 sidebarEditor.style.setProperty('--right-sidebar-width',`${width}px`);
 sidebarResize.setAttribute('aria-valuemin',String(sidebarMin));
 sidebarResize.setAttribute('aria-valuemax',String(limit));
 sidebarResize.setAttribute('aria-valuenow',String(width));
 return width;
}
function saveSidebarWidth(width){
 sidebarWidth=width;
 paintSidebarWidth();
 try{localStorage.setItem(sidebarWidthKey,String(width));}catch{}
}
sidebarResize.onpointerdown=event=>{
 if(event.button!==0||sidebarDrag)return;
 event.preventDefault();
 sidebarResize.focus();
 const width=paintSidebarWidth();
 sidebarDrag={id:event.pointerId,x:event.clientX,startWidth:width,width};
 sidebarEditor.classList.toggle('resizing-sidebar',true);
 sidebarResize.setPointerCapture(event.pointerId);
};
sidebarResize.onpointermove=event=>{
 if(sidebarDrag?.id===event.pointerId)
  sidebarDrag.width=paintSidebarWidth(Math.round(sidebarDrag.startWidth+sidebarDrag.x-event.clientX));
};
function finishSidebarDrag(event,save){
 if(sidebarDrag?.id!==event.pointerId)return;
 const {width,startWidth}=sidebarDrag;sidebarDrag=null;
 sidebarEditor.classList.toggle('resizing-sidebar',false);
 if(save&&width!==startWidth)saveSidebarWidth(width);else paintSidebarWidth();
}
sidebarResize.onpointerup=event=>finishSidebarDrag(event,true);
sidebarResize.onpointercancel=sidebarResize.onlostpointercapture=event=>finishSidebarDrag(event,false);
sidebarResize.onkeydown=event=>{
 const current=Number(sidebarResize.getAttribute('aria-valuenow'));
 const width={ArrowLeft:current+16,ArrowRight:current-16,Home:sidebarMin,End:sidebarLimit()}[event.key];
 if(width===undefined)return;
 event.preventDefault();
 saveSidebarWidth(paintSidebarWidth(width));
};
window.addEventListener('resize',()=>paintSidebarWidth(sidebarDrag?.width));
paintSidebarWidth();

const previewHeightKey='layerscene-workflow-preview-height';
const imageWorkspace=$('#workspace-images'),workflowPreview=$('#workflow-preview'),previewResize=$('#workflow-preview-resize');
let previewHeight=null,previewDrag=null;
try{
 const saved=Number(localStorage.getItem(previewHeightKey));
 if(Number.isFinite(saved)&&saved>0)previewHeight=Math.round(saved);
}catch{}
function previewBounds(){
 const room=Math.max(0,imageWorkspace.clientHeight-previewResize.offsetHeight),half=Math.floor(room/2);
 return {min:Math.min(72,half),max:room-Math.min(120,half)};
}
function previewAccessibility(){
 const {min,max}=previewBounds();
 previewResize.setAttribute('aria-valuemin',String(min));
 previewResize.setAttribute('aria-valuemax',String(max));
 previewResize.setAttribute('aria-valuenow',String(workflowPreview.offsetHeight));
}
function paintPreviewHeight(height){
 imageWorkspace.style.setProperty('--workflow-preview-height',height===null?'40%':`${height}px`);
 if(!workflowPreview.hidden)previewAccessibility();
}
function savePreviewHeight(height){
 previewHeight=height;paintPreviewHeight(height);
 try{localStorage.setItem(previewHeightKey,String(height));}catch{}
}
previewResize.onpointerdown=event=>{
 if(event.button!==0||previewDrag)return;
 event.preventDefault();previewResize.focus();
 const height=workflowPreview.offsetHeight;
 previewDrag={id:event.pointerId,y:event.clientY,startHeight:height,height};
 imageWorkspace.classList.toggle('resizing-preview',true);
 previewResize.setPointerCapture(event.pointerId);
};
previewResize.onpointermove=event=>{
 if(previewDrag?.id!==event.pointerId)return;
 const {min,max}=previewBounds();
 previewDrag.height=Math.max(min,Math.min(max,Math.round(previewDrag.startHeight+event.clientY-previewDrag.y)));
 paintPreviewHeight(previewDrag.height);
};
function finishPreviewDrag(event,save){
 if(previewDrag?.id!==event.pointerId)return;
 const {height,startHeight}=previewDrag;previewDrag=null;
 imageWorkspace.classList.toggle('resizing-preview',false);
 if(save&&height!==startHeight)savePreviewHeight(height);else paintPreviewHeight(previewHeight);
}
previewResize.onpointerup=event=>finishPreviewDrag(event,true);
previewResize.onpointercancel=previewResize.onlostpointercapture=event=>finishPreviewDrag(event,false);
previewResize.onkeydown=event=>{
 const {min,max}=previewBounds(),height=workflowPreview.offsetHeight;
 const adjustment={ArrowUp:height-16,ArrowDown:height+16,Home:min,End:max};
 if(!Object.hasOwn(adjustment,event.key))return;
 event.preventDefault();savePreviewHeight(Math.max(min,Math.min(max,adjustment[event.key])));
};
if(window.ResizeObserver){
 const observer=new window.ResizeObserver(()=>{if(!workflowPreview.hidden)previewAccessibility();});
 observer.observe(imageWorkspace);observer.observe(workflowPreview);
}
paintPreviewHeight(previewHeight);
let dialogueSync=null;
function syncDialogueRevision(source){
 const sync={source};
 dialogueSync=sync;
 sync.result=rawApi('/api/projects/'+source.id).then(latest=>{
  if(dialogueSync!==sync||project!==source||$('#editor').hidden||latest.id!==source.id||latest.revision<=source.revision)return;
  // 分析任务独立写回。只同步对话修订，保留画布输入和其他窗口编辑的冲突检查。
  if(latest.editorDirty!==false||!latest.projectDialogue||JSON.stringify(latest.projectDialogue)===JSON.stringify(source.projectDialogue))return;
  const content=({revision,editorDirty,warnings,projectDialogue,instanceEditing,...rest})=>
   JSON.stringify({...rest,instanceEditing:instanceEditing??{candidates:[],operations:[],requests:[]}});
  if(content(latest)!==content(source))return;
  source.projectDialogue=latest.projectDialogue;
  source.revision=latest.revision;
  source.editorDirty=false;
  markDirty(false);
 }).catch(error=>{
  if(dialogueSync===sync&&project===source&&!$('#editor').hidden)notice(error.message,'error');
 }).finally(()=>{if(dialogueSync===sync)dialogueSync=null;});
}
function closePanel(restore=true){
  if(activePanelId==='project-dialogue'&&project)syncDialogueRevision(project);
  closeProjectAdaptation();
  closeCanvasVersions();
  closeProjectReuse();
  restoreWorkflowPanel();clearWorkflowFeedback();
  activePanelContext=null;contextReturn=null;
  preparationReturn=null;
  pendingDraftWorkbench?.leave();
  const portableHome=!$('#portable-home').hidden;
  const returnFocus=workspaceNavigation?.buttonFor(activePanelId);
  if(activePanelId){
   const key=panelViewKey(activePanelId),view=panelViews.get(key)??{};
   view.scrollTop=$(activePanelId==='style-versions'?'#style-versions':'#workflow-panel').scrollTop;
   panelViews.set(key,view);
  }
  if(styleManagement.open){
   if($('#global-style-library').parentElement===styleManagement){
    globalStyleLibrary.close();
    document.body.append($('#global-style-library'));
   }
   styleManagement.close();
  }
  for(const panel of panelControllers)panel.close?.();
  for(const id of panelIds)$('#'+id).hidden=true;
  $('#workflow-panel').hidden=true;activePanelId=null;
  if(portableHome){const root=$('#portable-project');root.remove();$('#workflow-panel').append(root);$('#portable-home').hidden=true;$('#home').hidden=false;}
  for(const id of ['canvas-current-action','canvas-version-more','project-dialogue-button','task-recovery-button','project-restyle-button','conversation-button','backup-button','reference-button','visual-button','generation-button','experience-button','export-button','style-button'])$('#'+id).setAttribute('aria-expanded','false');
  workspaceNavigation?.close();
  if(restore){
   if(panelTrigger?.isConnected&&shown(panelTrigger))panelTrigger.focus();
   else if(returnFocus&&shown(returnFocus))returnFocus.focus();
   else if(panelTrigger&&within(panelTrigger,pageListPanel))pageListToggle.focus();
   else $('#project-more-toggle').focus();
  }
}
function openPanel(id,panel,trigger,options){
  if(!project&&id!=='portable-project')return;
  const portableHome=id==='portable-project'&&$('#editor').hidden;
  const styleModal=id==='style-versions';
  closePanel(false);$('#project-more').open=false;activePanelId=id;panelTrigger=trigger??panelTrigger;$('#workflow-panel').hidden=styleModal;$('#'+id).hidden=false;
  if(styleModal){$('#style-back').title='关闭风格管理';styleManagement.showModal();}
  activePanelContext={id,panel,trigger,options,projectId:project?.id,pageId:project?currentPage()?.id:null};
  panelTrigger?.setAttribute('aria-expanded','true');workspaceNavigation?.show(id,options?.functionId);
  if(portableHome){const root=$('#portable-project');root.remove();$('#portable-home').append(root);$('#portable-home').hidden=false;$('#home').hidden=true;$('#workflow-panel').hidden=true;}
  const view=panelViews.get(panelViewKey(id)),opening=panel.open(id==='portable-project'?{...options,project:portableHome?null:project}:options),saved=view?.focusId?$('#'+view.focusId):null;
  if(id==='batch-image-import'&&options?.materials)$('#batch-import-choose-folder').focus();
  else if(saved&&within(saved,$('#'+id))&&shown(saved)&&!saved.disabled){saved.focus();if(Number.isInteger(view.selectionStart))saved.setSelectionRange?.(view.selectionStart,view.selectionEnd);}
  else (styleModal?$('#style-back'):$('#'+id).querySelector('button'))?.focus();
  $(styleModal?'#style-versions':'#workflow-panel').scrollTop=view?.scrollTop??0;return opening;
}
function openContextPanel(id,panel,trigger,options){
  const names={'visual-drafts':'界面设计','reference-planning':'组件分析','component-generation':'组件制作','production-experience':'制作经验','task-recovery':'任务记录','batch-visual-creation':'批量界面设计','batch-component-production':'批量组件工作'};
  const returning=contextReturn??(names[activePanelId]?activePanelContext:null);
  const opening=openPanel(id,panel,trigger,options);contextReturn=returning;
  if(id==='style-versions')$('#style-back').title=returning?'关闭风格管理并返回'+names[returning.id]:'关闭风格管理';
  else $('#assets-back').textContent=returning?'返回'+names[returning.id]:'返回画布';
  return opening;
}
function openStyleFromResult(candidateId,trigger){
  const applyRestyleStyle=activePanelContext?.options?.applyRestyleStyle;
  const opening=openContextPanel('style-versions',stylePanel,trigger,{candidateId,applyRestyleStyle,useLabel:applyRestyleStyle?'将所选风格用于这批界面':undefined});
  $('#style-versions').scrollTop=0;
  $('#saved-style-name').focus();
  return opening;
}
function returnFromContext(){
  const source=activePanelId==='style-versions'&&activePanelContext?.options?.nodeStyle;
  if(source&&source.projectId===project?.id&&source.pageId===currentPage()?.id&&showImageVersions){
   const trigger=panelTrigger;
   closePanel(false);
   if(trigger?.isConnected&&shown(trigger))trigger.focus();
   else if(imageVersions.select(source.nodeId,{openDetail:true}))$('#image-version-save-style')?.focus();
   else $('#image-version-viewport').focus();
   return;
  }
  const returning=contextReturn;
  if(returning&&returning.projectId===project?.id&&returning.pageId===currentPage()?.id)return openPanel(returning.id,returning.panel,returning.trigger,returning.options);
  return closePanel();
}
$('#style-back').onclick=returnFromContext;
styleManagement.oncancel=event=>{event.preventDefault();returnFromContext();};
document.addEventListener('keydown',event=>{
  if($('#feedback-dialog').open)return;
  if($('#layer-layout-dialog').open||projectAdaptation.open||canvasVersionModal.open||projectListReturn.open||projectLayerClosePrompt.open||$('#project-style-sample').open)return;
  if(imageVersionCompare.escape(event))return;
  if(!$('#global-style-library').hidden){if(event.key==='Escape'){event.preventDefault();globalStyleLibrary.close();}return;}
  if(styleManagement.open){
   if(event.key==='Escape'){event.preventDefault();returnFromContext();}
   return;
  }
  if($('#project-onboarding')&&!$('#project-onboarding').hidden)return;
  if($('#batch-import-folder-dialog')?.open||$('#batch-visual-restyle-source-dialog')?.open)return;
  if(!$('#image-import-options').hidden){
    if(event.key==='Escape'){event.preventDefault();$('#image-size-cancel').onclick();}
    return;
  }
  if(event.key==='Escape'){
    if(recoveryPanel.cancelOccupancyReview()){event.preventDefault();return;}
    const menu=$('#project-more');
    if(menu.open&&within(event.target??document.activeElement,menu)){
      event.preventDefault();menu.open=false;$('#project-more-toggle').focus();return;
    }
  }
  if(event.key==='Escape'&&!$('#portable-home').hidden){event.preventDefault();closePanel();return;}
  if(event.key==='Escape'&&!$('#workflow-panel').hidden){event.preventDefault();if(workflowBinding)return returnFromWorkflowBinding();closePanel();return;}
  const target=event.target??document.activeElement;
  if(inlineEditor||$('#editor').hidden||!$('#portable-home').hidden)return;
  if([...document.querySelectorAll('dialog[open], [aria-modal="true"]')]
    .some(dialog=>dialog!==projectLayerDialog&&dialog.getClientRects().length))return;
  const canvasFocused=!target||target===document.body||['stage','viewport','layer-list'].includes(target.id)||/\b(instance|layer-row)\b/.test(target.className??'');
  const canDelete=canvasFocused&&!showImageVersions&&$('#workflow-panel').hidden&&$('#batch-delete-dialog').hidden&&selectedIds.size;
  return handleLayerShortcut(event,{history:historyCommand,save:canvasEditing?()=>$('#save-button').onclick():null,
   remove:canDelete?()=>layerControls.dispatch('delete'):null});
});
conversations=createConversationWorkbench({root:$('#conversation-workbench'),summary:$('#conversation-summary'),api:rawApi,getProject:()=>project,getPage:currentPage,isActive:()=>!$('#editor').hidden,onBack:()=>{if(workflowBinding)return returnFromWorkflowBinding();const returning=preparationReturn;closePanel();if(returning&&returning.projectId===project?.id&&returning.pageId===currentPage()?.id)return restorePendingDraft(returning.draft,()=>returning.projectId===project?.id&&returning.pageId===currentPage()?.id&&!$('#editor').hidden);},onPrepare:wait=>wait?projectOnboarding.requireBinding(wait):openPanel('conversation-workbench',conversations,$('#conversation-button')),onMetadata:(id,value)=>{if(project?.id===id&&value.project)acceptProject(value.project);projectOnboarding.updateBinding(id,value);}});
batchReadinessWorkbench=createBatchReadinessWorkbench({api:rawApi,getProject:()=>project});
async function prepareBatchDraft(draft,isCurrent=()=>true){
 const projectId=draft.projectId,records=await rawApi(`/api/projects/${projectId}/batch-readiness`),prior=records.batches.find(b=>JSON.stringify(b.pageIds)===JSON.stringify(draft.scope.selectedPageIds));
 if(!isCurrent()||project?.id!==projectId)return;return batchReadinessWorkbench.open(draft.scope.selectedPageIds,{batchId:draft.batchReadinessId??prior?.id,onScope:async(scope,batch)=>{
  if(!isCurrent())return;await rawApi(`/api/projects/${projectId}/pending-drafts/${draft.id}/review`,{confirmed:true,readyPageIds:scope.readyPageIds,batchReadinessId:batch.id});
  if(!isCurrent())return;await pendingDraftWorkbench.review(draft.id);
  return document.querySelector('#pending-draft-review-'+draft.id);
 }});
}
async function restorePendingDraft(draft,isCurrent,{productionReplay=false,productionChange}={}){
 if(project?.id!==draft.projectId||$('#editor').hidden)return;
 const {path,input}=draft.operation,pageId=input.context?.pageId??input.pageId??draft.scope.pageIds[0];
 if(pageId&&project.pages.some(p=>p.id===pageId)){activePageId=pageId;selectedId=input.context?.instanceId??null;selectedIds.clear();if(selectedId)selectedIds.add(selectedId);render();}
 const fromDialogue=draft.productionHandoff?{onReturn:returnToProjectDialogue,returnLabel:'返回工程对话'}:{};
 if(/\/(?:suite-request|suite-codex\/requests)$/.test(path)){
  if((input.phase??input.context?.phase)==='design-advice'){
   const {instructions,referenceBindings,referenceResolutions,adviceRevision}=input.phase?input:input.context;
   const adviceDraftReferences=Array.isArray(referenceBindings)&&referenceBindings.length?{referenceBindings:referenceBindings.map(({reference,...binding})=>binding),referenceResolutions}:undefined;
   return openPanel('visual-drafts',visualPanel,$('#visual-button'),{mode:'visual-draft',adviceDraft:instructions??'',adviceDraftReferences,adviceDraftRevision:adviceRevision});
  }
  await openPanel('suite-plan',suitePanel,$('#style-button'),{versionId:input.context?.styleVersionId??project.suitePlanning?.scope?.styleVersionId});
  if(isCurrent()){$('#suite-instructions').value=input.instructions??input.context?.instructions??'';$('#suite-instructions').oninput();}return;
 }
 if(/\/batch-visual\/advance$/.test(path))return openPanel('batch-visual-creation',batchVisualPanel,$('#visual-button'),{batchId:input.batchId,reviewId:input.reviewId});
 if(/\/batch-components\/(?:analyze|advance)$/.test(path))return openPanel('batch-component-production',batchComponentPanel,$(/\/advance$/.test(path)?'#generation-button':'#reference-button'),{batchId:input.batchId,reviewId:input.reviewId,itemIds:input.itemIds??draft.scope.members?.map(m=>m.itemId),feature:/\/advance$/.test(path)?'production':'analysis',mode:input.mode});
 if(/\/advance-scene-visuals$/.test(path)){
  const proposal=project.sceneVisuals?.proposals.find(p=>p.id===input.proposalId);
  if(!proposal)throw new Error('原整体外观提案不存在，请核对原记录。');
  await openPanel('visual-drafts',visualPanel,$('#visual-button'),{mode:'scene-appearance',settings:proposal.creationSettings});
  if(isCurrent())await sceneVisualsPanel.open({proposalId:proposal.id});return;
 }
 if(path==='/api/codex/requests')return openPanel('component-generation',generationPanel,$('#generation-button'),{pageId,instanceId:input.context.instanceId,mode:'edit',requirements:input.text});
 if(path==='/api/component-codex/requests'&&input.context?.instanceId){const approval=project.componentGeneration?.revisionApprovals?.find(a=>a.id===input.context.approvalId);return openPanel('component-generation',generationPanel,$('#generation-button'),{pageId,instanceId:input.context.instanceId,mode:'image',requirements:input.text,maxCalls:input.context.maxCalls,stopCondition:approval?.stopCondition,...fromDialogue});}
 if(componentAnalysisOperation(path))return openPanel('reference-planning',planningPanel,$('#reference-button'),{creationId:input.creationId,instructions:input.instructions??input.text});
 if(continuousProductionOperation(path)){
  const listDigest=input.listDigest===undefined?draft.sourceBasis?.formalProductionListDigest:input.listDigest;
  return openPanel('component-generation',generationPanel,$('#generation-button'),{pageId,restoreProduction:{...input,listDigest},productionReplay,productionChange,...fromDialogue});
 }
 if(draft.role==='editing')return openPanel('component-generation',generationPanel,$('#generation-button'),{creationId:input.creationId,batchId:input.batchId});
 if(path==='/api/visual-codex/requests'&&draft.productionHandoff)
  return openPanel('visual-drafts',visualPanel,$('#visual-button'),{mode:'visual-draft',...fromDialogue});
 if(/visual/.test(path))return $('#visual-button').onclick();
 return openPanel('reference-planning',planningPanel,$('#reference-button'),{creationId:input.creationId,instructions:input.instructions??input.instruction});
}
pendingDraftWorkbench=createPendingDraftWorkbench({root:$('#conversation-more'),api:rawApi,getProject:()=>project,getPage:currentPage,isActive:()=>!$('#editor').hidden,onPrepareBatch:prepareBatchDraft,
 onPending:(draft,error)=>{if(error?.conversationWait)return projectOnboarding.requireBinding({...error.conversationWait,draft});notice('草稿已保存。可从“项目与聊天”的待提交草稿继续或取消。');const opening=openPanel('conversation-workbench',conversations,$('#conversation-button'),{role:draft?.role,pendingDraftId:draft?.id});$('#conversation-more').open=true;return opening;},
 onReturn:restorePendingDraft,
 onProductionReturn:async(message,returnFocus,stale)=>{
  const focused=document.activeElement,projectId=project?.id,pageId=currentPage()?.id;
  const focusable=node=>node?.isConnected&&!node.disabled&&shown(node);
  const externalId=!returnFocus&&focusable(focused)?focused.id:null;
  const previous=externalId?regularPlanningPanel.captureProductionFocus(focused):null;
  notice(message,'error');
  if(stale)await regularPlanningPanel.releaseRestoredProduction(true);
  if(projectId!==project?.id||pageId!==currentPage()?.id||document.activeElement!==focused&&document.activeElement!==document.body)return;
  if(returnFocus||externalId&&!focused.isConnected){
   const sameControl=regularPlanningPanel.matchProductionFocus(previous);
   [sameControl,previous?$('#continuous-coverage'):null,$('#continuous-create'),$('#generation-back')].find(focusable)?.focus();
  }
 },
 onResult:async(result,draft)=>{if(!result)result={project:await rawApi(`/api/projects/${draft.projectId}`)};if(project?.id!==draft.projectId||$('#editor').hidden)return;if(continuousProductionOperation(draft.operation.path)&&draft.operation.input.pageId===currentPage()?.id)regularPlanningPanel.releaseRestoredProduction();if(result?.project)acceptProject(result.project);else if(result?.pages)acceptProject(result);if(draft.productionHandoff)return returnToProjectDialogue();notice('原操作已提交，请在原功能或任务中心核对原请求。','success');}
});
const originalConversationOpen=conversations.open,originalConversationResume=conversations.resume,originalConversationBridge=conversations.bridge;
conversations.open=async options=>{$('#conversation-back').textContent=options?.returnLabel??'返回画布';await Promise.all([originalConversationOpen(options),pendingDraftWorkbench.refresh()]);};
conversations.resume=async id=>{await originalConversationResume(id);try{await pendingDraftWorkbench.refresh(id);}catch(error){notice(error.message,'error');}};
conversations.bridge=(prefix,path,body,{inlinePreflight=false,confirmedHandoff,resumeDraftId,autoCheckBoundChat=false}={})=>{
 if(body===undefined||path!=='/requests')return originalConversationBridge(prefix,path,body);
 const options={role:['/api/visual-codex','/api/suite-codex'].includes(prefix)?'planning':'editing',projectId:body.context?.projectId,inlinePreflight};
 const handoff=dialogueHandoffOptions(prefix+path,body);
 return submitWorkflowDraft(prefix+path,body,{...options,confirmedHandoff,resumeDraftId,autoCheckBoundChat},handoff);
};
function returnToProjectDialogue(){return openPanel('project-dialogue',projectDialogue,$('#project-dialogue-button'));}
function dialogueHandoffOptions(path,body){
 const intent=activePanelContext?.options?.productionIntent;
 if(!intent||intent.context.projectId!==project?.id||intent.context.pageId!==(body.context?.pageId??body.pageId))return null;
 const matches={visual:'/api/visual-codex/requests',components:`/api/projects/${project.id}/continuous-create`,instance:'/api/component-codex/requests'};
 return matches[intent.kind]===path?{id:intent.id,projectId:project.id}:null;
}
const projectDialogue=initProjectDialogue({root:$('#project-dialogue'),api:rawApi,getProject:()=>project,getPage:currentPage,onBack:closePanel,onDeleteSource:openImageDeletion,
 onRepairBatch:(batchId,reviewId)=>restoreBatchVisual(batchId,reviewId,returnToProjectDialogue),
 onSuite:()=>{
  const versionId=project.suitePlanning?.scope?.styleVersionId??project.styleLibrary?.selectedVersionId;
  return versionId?openPanel('suite-plan',suitePanel,$('#style-button'),{versionId,fromDialogue:true}):
   openPanel('style-versions',stylePanel,$('#style-button'));
 },
 onProduction:async intent=>{
  const panel=activePanelContext;
  const base=`/api/projects/${intent.context.projectId}`;
  const latest=intent.kind==='components'&&intent.analysis.kind==='image-component-analysis'?
   (await rawApi(base+'/project-dialogue/component-list',{revisionId:intent.revisionId,pageId:intent.context.pageId})).project:await rawApi(base);
  if(project?.id!==latest.id||activePanelContext!==panel)return;
  acceptProject(latest);
  showStylePage(intent.context.pageId);
  const options={productionIntent:intent,onReturn:returnToProjectDialogue,returnLabel:'返回工程对话'};
  if(intent.kind==='visual')return openPanel('visual-drafts',visualPanel,$('#project-dialogue-button'),{...options,mode:'visual-draft',
   dialogueAdvice:dialogueProductionAdvice(intent),dialogueRequirements:intent.analysis.text});
  if(intent.kind==='instance'){
   const instance=currentPage().instances.find(item=>item.id===selectedId&&item.type==='image');
   if(!instance)throw new Error('请在目标画布选中一个图片实例，再从工程对话打开此交接。');
   Object.assign(options,{instanceId:instance.id,mode:'image',requirements:dialogueProductionAdvice(intent)||intent.analysis.text});
  }
  return openPanel('component-generation',generationPanel,$('#project-dialogue-button'),options);
 },
 onProductionDraft:draft=>pendingDraftWorkbench.review(draft.id),
 onProductionChat:(role,pageId,expectedThreadId)=>rawApi(`/api/projects/${project.id}/conversations/open`,{role,pageId,expectedThreadId,operationId:crypto.randomUUID()}),
 onProductionTask:async task=>{
  const current=await rawApi(`/api/projects/${project.id}`);
  if(project?.id!==current.id)return;
  acceptProject(current);
  showStylePage(task.pageId);
  const options={onReturn:returnToProjectDialogue,returnLabel:'返回工程对话'};
  if(task.stage==='visual')return openPanel('visual-drafts',visualPanel,$('#project-dialogue-button'),task.candidate?
   {...options,results:true,candidateId:task.candidate.id}:{...options,requestId:task.requestId});
  if(task.instanceId&&currentPage().instances.some(item=>item.id===task.instanceId))
   return openPanel('component-generation',generationPanel,$('#project-dialogue-button'),{...options,instanceId:task.instanceId,mode:'image'});
  return openPanel('component-generation',generationPanel,$('#project-dialogue-button'),{...task,...options});
 },
 onProductionBatch:batch=>{
  showStylePage(batch.pageId);
  return openPanel('component-generation',generationPanel,$('#project-dialogue-button'),{...batch,onReturn:returnToProjectDialogue,returnLabel:'返回工程对话'});
 },
 onComponentList:saved=>{
  acceptProject(saved);
  return openPanel('reference-planning',planningPanel,$('#reference-button'));
 }
});
panelControllers.push(projectDialogue);
$('#project-dialogue-button').onclick=()=>openPanel('project-dialogue',projectDialogue,$('#project-dialogue-button'));
$('#conversation-button').onclick=()=>openPanel('conversation-workbench',conversations,$('#conversation-button'));
const onboardingSummary=document.createElement('p');onboardingSummary.id='project-onboarding-summary';onboardingSummary.setAttribute('aria-live','polite');$('#conversation-summary').before(onboardingSummary);
const projectOnboarding=initProjectOnboarding({getProject:()=>project,getPage:currentPage,isActive:()=>!$('#editor').hidden,summary:onboardingSummary,onBind:async wait=>{const origin={projectId:project?.id,pageId:currentPage()?.id,draft:wait?.draft};await openPanel('conversation-workbench',conversations,$('#conversation-button'),{role:wait?.reason==='project-binding-required'?'planning':wait?.role,pendingDraftId:wait?.draft?.id});if(origin.projectId!==project?.id||origin.pageId!==currentPage()?.id||$('#editor').hidden)return;if(origin.draft){preparationReturn=origin;$('#conversation-back').textContent='返回原功能';}if(wait&&!['project-binding-required','role-binding-required'].includes(wait.reason))$('#conversation-more').open=true;$(wait?.reason==='role-binding-required'?($('#conversation-chats').disabled?'#conversation-selection':'#conversation-chats'):wait&&wait.reason!=='project-binding-required'?`#conversation-${wait.role??'planning'}-preflight`:($('#conversation-projects').disabled?'#conversation-bind-project':'#conversation-projects'))?.focus();}});
const revisionRoot=document.createElement('section');revisionRoot.id='codex-panel';
const codexPanel=initCodexPanel({root:revisionRoot,api,conversations,getContext:()=>project&&!$('#editor').hidden?{project,page:currentPage()}:null,previewCandidate:showCandidate,getSelection:()=>{if(!project||$('#editor').hidden)return null;const page=currentPage(),instance=page.instances.find(value=>value.id===selectedId);return instance?{project,page,instance}:null;},acceptProject});
const productionReviewRoot=document.createElement('section');productionReviewRoot.id='continuous-production-review';
const regularPlanningPanel=initReferencePlanning({onState:()=>{stylePagePanel.observe();restylePanel.observe?.();},root:$('#reference-planning'),productionRoot:productionReviewRoot,api,conversations,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel,onCloseAnalysis:askAnalysisClose,onDialogue:({imageReferenceId}={})=>{
 const source=activePanelContext,trigger=$(imageReferenceId?'#reference-image-dialogue':'#reference-project-dialogue');
 return openPanel('project-dialogue',projectDialogue,trigger,{imageReferenceId,onReturn:()=>openPanel(source.id,source.panel,source.trigger,source.options)});
}});
function openLayoutPlanning() {
 const source=activePanelContext,trigger=$('#visual-project-dialogue');
 return openPanel('project-dialogue',projectDialogue,trigger,{kind:'layout-style-planning',returnLabel:'返回界面设计',
  onReturn:()=>{if(project?.id===source.projectId&&currentPage()?.id===source.pageId)return openPanel(source.id,source.panel,source.trigger,source.options);closePanel();}});
}
function openVisualBinding(wait,trigger,onReturn){
 const source=activePanelContext;
 if(source?.id!=='visual-drafts'||source.projectId!==wait.projectId||wait.pageId&&source.pageId!==wait.pageId)return;
 return openWorkflowBinding(source,wait,trigger,onReturn);
}
function openBatchSelection(batchId){
 const opening=openPanel('batch-visual-creation',batchVisualPanel,$('#visual-button'),{batchId,showSelection:true});
 $('#workflow-panel').scrollTop=0;
 return opening;
}
const visualPanel=initVisualDrafts({styleCatalog,recoveryApi:rawApi,onBinding:openVisualBinding,onLayoutPlanning:openLayoutPlanning,onDeleteSource:openImageDeletion,onStyleCreated:c=>{showStylePage(c.pageId);closePanel();notice('独立新页面已保存，请从组件分析入口开始规划并核对内容与正式风格。');},onLayer:()=>{closePanel();notice('在画布或图层列表中选择对象，再进入组件制作填写修订要求或比较候选；文字与布局修改也在同一对象区。');},root:$('#visual-drafts'),previewRoot:$('#workflow-preview'),api,conversations,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel,onRedesign:()=>{visualPanel.loadSettings({...visualPanel.readSettings(),mode:'scene-redesign'});$('#redesign-layout').focus();},onSource:mode=>startEntry(mode,$('#visual-button')),onBatch:openBatchSelection,onDetailBranch:pageId=>{
 closePanel(false);showStylePage(pageId);
 return openPanel('visual-drafts',visualPanel,$('#visual-button'),{mode:'visual-draft'});
},onDetailSource:sourcePageId=>{
 closePanel();if(project.pages.some(page=>page.id===sourcePageId))showStylePage(sourcePageId);
},onSaveAsStyle:openStyleFromResult});
const canvasRestyleCandidates=initCanvasRestyleCandidates({root:$('#canvas-restyle'),api:rawApi,acceptProject,
 getTarget:()=>project&&!$('#editor').hidden?{project,page:currentPage()}:null,
 onPreview:preview=>showCanvasFilePreview(()=>preview),
 onBatch:batchId=>canvasRestyleBatch.open(batchId),
 onLegacy:candidateId=>openPanel('visual-drafts',visualPanel,$('#visual-button'),{results:true,candidateId}),
});

let experienceProductionContext=null;
const experiencePanel=initProductionExperience({root:$('#production-experience'),api,getProject:()=>project,getPage:currentPage,acceptProject,onBack:()=>openPanel('component-generation',generationPanel,$('#generation-button'),experienceProductionContext?.projectId===project.id&&experienceProductionContext.pageId===currentPage().id?experienceProductionContext.options:{})});

$('#experience-button').onclick=()=>openPanel('production-experience',experiencePanel,$('#experience-button'));
const taskRecordsButton=$('#task-recovery-button');
const recoveryPanel=initTaskRecovery({
 editUrl:task=>imageEditTaskUrl(workspaceAddress,task.source,task.requestId),
 root:$('#task-recovery'),api,getProject:()=>project,getPage:currentPage,acceptProject,onCloseAnalysis:askAnalysisClose,
 onBack:()=>activePanelContext?.options?.returnTo?.()??closePanel(),onDraft:draft=>pendingDraftWorkbench.review(draft.id),
 onImport:batch=>{
  if(batch.input?.canvasIntake&&canvasBatchOverview)return canvasBatchOverview.open(batch.operationId,project.id);
  return openPanel('batch-image-import',batchImportPanel,taskRecordsButton,{batchId:batch.id});
 },
 onReuse:record=>{
  const {target,receipt,reuseId}=record;
  if(!project.pages.some(page=>page.id===target.pageId))return;
  showStylePage(target.pageId);
  closePanel(false);
  return openProjectReuse({batchId:target.batchId,requestId:receipt?.requestId,reuseId});
 },
 onTask:task=>{
  if(task.reviewId)return openManagedBatch({id:task.reviewId,batchId:task.batchId});
  if(task.pageId&&project.pages.some(page=>page.id===task.pageId))showStylePage(task.pageId);
  if(task.stage==='visual')return openPanel('visual-drafts',visualPanel,taskRecordsButton,task);
  if(task.stage==='analysis')return openPanel('reference-planning',planningPanel,taskRecordsButton,task);
  return openPanel('component-generation',generationPanel,taskRecordsButton,task);
 }
});
const openTaskRecords=(options,origin)=>openPanel('task-recovery',recoveryPanel,origin,options);
taskRecordsButton.onclick=()=>openTaskRecords({scope:'project'},taskRecordsButton);
const singleGenerationPanel=initComponentGeneration({onDependencies:openRuntimeSettings,root:$('#component-generation'),api,conversations,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel});
$('#component-generation').querySelector('.planning-heading').after(productionReviewRoot);
productionReviewRoot.before(revisionRoot);
const syncRoot=$('#version-sync');syncRoot.remove();productionReviewRoot.before(syncRoot);
const assemblyPanel=initSceneAssembly({root:$('#component-generation'),api,getProject:()=>project,getPage:currentPage,acceptProject,onState:state=>{singleGenerationPanel.observe();redesignPanel.observeAssembly(state);}});
const generationPanel={async open(options={}){
 const {restoreProduction,productionReplay,productionChange,...reopenOptions}=options;
 experienceProductionContext={projectId:project.id,pageId:currentPage().id,options:reopenOptions};
 if(restoreProduction&&activePanelContext?.options===options)activePanelContext.options=reopenOptions;
 if(options.pageId&&options.pageId!==currentPage().id)throw new Error('请先切换到目标页面');
 if(options.instanceId){if(!currentPage().instances.some(i=>i.id===options.instanceId))throw new Error('原对象已移除，请重新选择');select(options.instanceId);}
 versionSyncPanel.open();await codexPanel.open(options);await singleGenerationPanel.open(options);
 const back=$('#generation-back');back.textContent=options.returnLabel??(options.onReturn?'返回批量总览':'返回画布');back.onclick=()=>{if(options.onReturn)return options.onReturn();closePanel();};
 let handoff=$('#generation-dialogue-handoff');
 if(!handoff){handoff=document.createElement('p');handoff.id='generation-dialogue-handoff';back.parentElement.append(handoff);}
 const intent=options.productionIntent;
 handoff.hidden=!intent;
 handoff.textContent=intent?[intent.text,'方案 '+intent.revisionId,dialogueProductionAdvice(intent)].filter(Boolean).join('\n'):'';
 let restored;
 if(!options.taskId&&!options.requestId){
  const c=currentStyleCreation();
  restored=await planningPanel.openProduction({...reopenOptions,restoreProduction,productionReplay,productionChange});
  if(c&&!options.onSaveProduction&&!options.productionSettings)await (c.mode==='restyle'?restylePanel:stylePagePanel).open({...options,creationId:c.id,stage:'production'});
 }
 redesignPanel.openStage('production',!!(options.taskId||options.requestId));await assemblyPanel.open({...options,readOnly:!!(options.taskId||options.requestId)});
 $('#scene-assembly').hidden=!!currentStyleCreation()&&!options.taskId&&!options.requestId&&!options.onSaveProduction&&!options.productionSettings;
 return restored;
},close(){versionSyncPanel.close();codexPanel.close();planningPanel.closeProduction();singleGenerationPanel.close();assemblyPanel.close();}};
const sceneVisualsPanel=initSceneVisuals({onCandidate:options=>openPanel('component-generation',generationPanel,$('#generation-button'),options),root:$('#scene-visuals'),onSettingsChange:()=>visualPanel.refreshModeFeedback(),api,getProject:()=>project,getPage:currentPage,acceptProject,previewCandidate:showCandidate,onBack:closePanel,readSettings:()=>visualPanel.readSettings(),loadSettings:settings=>visualPanel.loadSettings(settings)});

const portablePanel=initPortableProject({root:$('#portable-project'),api,getProject:()=>project,onBack:closePanel,fontAvailable,save:async id=>{const saved=await api(`/api/projects/${id}/save`,{});if(project?.id===id&&project.revision===saved.revision)markDirty(false);},openOriginal:id=>run(async()=>{if(!id||!leave())return;await open(id);})});
const exportPanel=initExportPanel({root:$('#page-export'),api,acceptProject,getProject:()=>project,getPage:currentPage,onBack:closePanel,fontAvailable,select});
const suitePanel=initSuitePlan({root:$('#suite-plan'),api,getProject:()=>project,getPage:currentPage,acceptProject,onBack:()=>
 activePanelContext?.options?.fromDialogue?openPanel('project-dialogue',projectDialogue,$('#project-dialogue-button')):closePanel(),onDialogue:options=>{
 const source=activePanelContext,trigger=$('#suite-dialogue-'+options.suite.phase);
 return openPanel('project-dialogue',projectDialogue,trigger,{...options,returnLabel:'返回整套规划',onReturn:()=>openPanel(source.id,source.panel,source.trigger,source.options)});
}});
const stylePanel=initStyleVersions({styleCatalog,onManageSavedStyles:preferred=>{
 styleManagement.append($('#global-style-library'));
 return globalStyleLibrary.open($('#saved-style-manage'),preferred);
},onUseSavedStyle:options=>{
 const apply=activePanelContext?.options?.applyRestyleStyle;
 if(apply)return apply(options.savedStyleId);
 return openPanel('visual-drafts',visualPanel,$('#style-button'),options);
},root:$('#style-versions'),api,getProject:()=>project,getPage:currentPage,acceptProject,onBack:returnFromContext,onLocate:select,onSuite:options=>openPanel('suite-plan',suitePanel,$('#style-button'),options)});
const redesignAnalysisRoot=document.createElement('section'),redesignProductionRoot=document.createElement('section');redesignAnalysisRoot.id='redesign-analysis';redesignProductionRoot.id='redesign-production';$('#reference-planning').append(redesignAnalysisRoot);$('#component-generation').append(redesignProductionRoot);
const redesignPanel=initSceneRedesign({analysisRoot:redesignAnalysisRoot,productionRoot:redesignProductionRoot,root:$('#scene-redesign'),readSettings:()=>visualPanel.readSettings(),readCandidate:()=>$('#visual-choice').value,loadSettings:settings=>visualPanel.loadSettings(settings),api,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel,onPage:pageId=>{activePageId=pageId;rememberActivePage();selectedId=null;selectedIds.clear();render();},onVisual:(version,options={})=>openPanel('visual-drafts',visualPanel,$('#visual-button'),{...options,mode:'scene-redesign'})});
redesignStageObserver=()=>redesignPanel.observeStage();
const creationModeRoots={redesign:$('#scene-redesign'),appearance:$('#scene-visuals')};
for(const root of Object.values(creationModeRoots)){root.remove();$('#visual-drafts').append(root);}
const creationModeContexts=new Map();
function configureCreationMode(id,panel,root,active){const key=`${project?.id}:${currentPage()?.id}`;if(!active){if(!root.hidden)panel.close();root.hidden=true;return;}if(root.hidden||creationModeContexts.get(id)!==key){creationModeContexts.set(id,key);root.hidden=false;void panel.open();}else panel.observeCreation?.();}
const layeredContent=()=>{const v=project.sceneRedesign?.versions.find(v=>v.pageId===currentPage().id),content=v?.content??currentPage().instances.filter(n=>n.type==='image'||n.content?.trim()).map(n=>({kind:n.type,content:n.type==='text'?n.content:n.name}));return content.map(c=>`${c.kind==='text'?'普通文字':'功能图片'}：${c.content}${c.artworkText?`；艺术字：${c.artworkText}`:''}`).join('\n');};
visualPanel.registerCreationMode({id:'scene-redesign',focusAfterSave:()=>$('#redesign-approve'),defaultScope:'当前页面保留全部内容的新布局与视觉方向探索',saveContainer:()=>$('#redesign-settings-action'),budgetHeading:'设计版本的整体视觉探索范围与预算',label:'重新设计 · 保留内容探索新布局',layout:'change',content:layeredContent,save:settings=>redesignPanel.save(settings),saveLabel:'保存创作设置并审阅设计范围',description:'以当前分层界面为来源，冻结全部功能、普通文字与数值，探索新布局和视觉方向。结果属于同一界面的可比较设计版本；原页和素材保留。',showExecution:()=>!!project.sceneRedesign?.versions.find(v=>v.pageId===currentPage().id&&v.approval),configure:({active})=>configureCreationMode('redesign',redesignPanel,creationModeRoots.redesign,active)});
visualPanel.registerCreationMode({id:'scene-appearance',poll:false,focusAfterSave:()=>$('#scene-visuals-confirm'),feedback:()=>sceneVisualsPanel.describe(),defaultScope:()=>`当前页面所选 ${sceneVisualsPanel.describe().count} 件图片实例的外观更新`,maxBudget:()=>Math.max(1,currentPage().instances.filter(n=>n.type==='image').length*6),saveContainer:()=>$('#scene-visuals-scope'),budgetHeading:'所选图片的新增制作范围与总预算',budgetNote:'逐件额度相加须与统一调用上限一致。合格结果先保存为组件候选，在组件制作中比较后明确采用。',label:'整体视觉重生成 · 保留布局更新所选图片外观',layout:'preserve',content:layeredContent,save:settings=>sceneVisualsPanel.save(settings),saveLabel:'保存创作设置并审阅图片范围',description:'以当前分层界面为来源，仅更新明确选择的图片实例；普通文字内容、样式、全部布局及未选实例保留。结果是具体组件版本候选，在组件制作中比较后明确采用。统一调用上限须与所选图片的逐件新增额度总和相同。',configure:({active})=>configureCreationMode('appearance',sceneVisualsPanel,creationModeRoots.appearance,active)});
function showStylePage(pageId){
  if(!project.pages.some(page=>page.id===pageId))throw new Error('目标页面已被撤销；原需求与合格素材保留，请返回现有页面继续核对');
  if(pageId===currentPage().id)return;
  rememberPageView();
  activePageId=pageId;rememberActivePage();selectedIds.clear();selectedId=null;
  restorePageSelection();render();restorePageView();
}
const styleAnalysisRoot=document.createElement('section'),restyleAnalysisRoot=document.createElement('section'),styleProductionRoot=document.createElement('section'),restyleProductionRoot=document.createElement('section');
styleAnalysisRoot.id='style-pages';restyleAnalysisRoot.id='restyle-pages';$('#reference-planning').append(styleAnalysisRoot,restyleAnalysisRoot);$('#component-generation').append(styleProductionRoot,restyleProductionRoot);
const stylePageOptions={unified:true,api,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel,onPage:showStylePage,onVisual:()=>openPanel('visual-drafts',visualPanel,$('#visual-button')),onGenerate:()=>openPanel('component-generation',generationPanel,$('#generation-button'))};
const stylePagePanel=initStylePages({...stylePageOptions,root:styleAnalysisRoot,productionRoot:styleProductionRoot});
const restylePanel=initRestylePages({...stylePageOptions,root:restyleAnalysisRoot,productionRoot:restyleProductionRoot});
const currentStyleCreation=()=>project.stylePages?.creations.find(c=>c.pageId===currentPage().id);
const planningPanel={...regularPlanningPanel,async open(options={}){stylePagePanel.close();restylePanel.close();const opened=await regularPlanningPanel.open(options);redesignPanel.openStage('analysis',!!(options.requestId||options.production));const c=currentStyleCreation();if(c&&!options.requestId&&!options.production&&!options.analysisSettings&&!options.onSaveAnalysis){await (c.mode==='restyle'?restylePanel:stylePagePanel).open({...options,creationId:c.id,stage:'analysis'});}return opened;},close(){stylePagePanel.close();restylePanel.close();regularPlanningPanel.close();}};
const batchComponentPanel=initBatchComponentProduction({root:$('#batch-component-production'),api,getProject:()=>project,acceptProject,onBack:closePanel,onPage:showStylePage,onReview:(pageId,scope)=>{showStylePage(pageId);return openPanel('reference-planning',planningPanel,$('#reference-button'),{...scope,onReturn:()=>openComponentScope('analysis',scope.batchId)});},onProduction:(pageId,options)=>{showStylePage(pageId);return openPanel('component-generation',generationPanel,$('#generation-button'),options);}});

async function openRestyleTextSample(scope){
 const context=activePanelContext,projectId=project.id,returnPageId=currentPage().id;
 const batch=project.imageImport?.batches.find(batch=>batch.id===scope.sourceImportBatchId);
 const sourcePageId=batch?.items.find(item=>item.status==='skipped-duplicate')?.duplicateOf?.pageId;
 const source=batch?.items.find(item=>item.status==='imported')?.source??project.pages.find(page=>page.id===sourcePageId)??currentPage();
 const prefix=`restyle-text-${scope.sourceImportBatchId}-`;
 const records=project.pageOperations?.filter(record=>record.operationId.startsWith(prefix))??[];
 let pageId=records.findLast(record=>project.pages.some(page=>page.id===record.pageId))?.pageId;
 if(!pageId){
  if(inlineEditor)throw new Error('请先完成或取消当前文字编辑');
  const operationId=prefix+records.length;
  const result=await api(`/api/projects/${projectId}/pages`,{operationId,name:'风格试样',width:source.width,height:source.height});
  if(project?.id!==projectId)return;
  acceptProject(result);
  pageId=result.pageOperations.find(record=>record.operationId===operationId)?.pageId;
 }
 if(activePanelContext!==context||project?.id!==projectId)return;
 if(!project.pages.some(page=>page.id===pageId))throw new Error('试样页暂未打开，请重试');
 const returnToBatch=savedStyleId=>{
  if(project?.id!==projectId)return;
  if(project.pages.some(page=>page.id===returnPageId))showStylePage(returnPageId);
  return openPanel('batch-visual-creation',batchVisualPanel,$('#project-restyle-button'),{...scope,restyle:true,savedStyleId});
 };
 showStylePage(pageId);
 return openPanel('visual-drafts',visualPanel,$('#visual-button'),{
  entry:'text',mode:'visual-draft',textStyleSample:true,onReturn:()=>returnToBatch(),returnLabel:'返回换风格批次',applyRestyleStyle:returnToBatch
 });
}
const batchVisualPanel=initBatchVisualCreation({
 styleCatalog,
 onTextSample:openRestyleTextSample,
 onRestoreSubmission:restoreBatchSubmission,
 onSingle:()=>openPanel('visual-drafts',visualPanel,$('#visual-button')),
 onHistory:batchId=>openPanel('batch-visual-creation',batchVisualPanel,$('#visual-button'),{batchId}),
 onEditSettings:options=>{
 const projectId=project.id,returnPageId=currentPage().id;
 const onReturn=()=>{if(project?.id!==projectId)return;showStylePage(returnPageId);return restoreBatchVisual(options.batchId,options.reviewId,options.returnToBatchTasks,true);};
 showStylePage(options.pageId);return openPanel('visual-drafts',visualPanel,$('#visual-button'),{settings:options.settings,onSettings:options.onSettings,onReturn,dimensionPolicy:options.dimensionPolicy,styleImageSelectable:!!options.itemId,settingsKey:`${options.batchId}:${options.itemId??'shared'}`,settingsLabel:options.itemId?'应用本图覆盖并返回批次':'应用统一设置并返回批次'});
},onResult:options=>{const projectId=project.id,returnPageId=currentPage().id;showStylePage(options.pageId);return openPanel('visual-drafts',visualPanel,$('#visual-button'),{results:true,candidateId:options.candidateId,range:options.range,onCandidateDraft:options.onCandidateDraft,onReturn:()=>{if(project?.id!==projectId)return;showStylePage(returnPageId);return restoreBatchVisual(options.batchId,options.range.reviewId,options.returnToBatchTasks);}});},root:$('#batch-visual-creation'),api,getProject:()=>project,acceptProject,onBack:closePanel,onPage:showStylePage});
const batchImportPanel=initBatchImageImport({onDependencies:openRuntimeSettings,onPaths:purpose=>{
 closePanel(false);return canvasBatchOverview.openSource(project.id,currentPage().id,'',undefined,purpose);
},root:$('#batch-image-import'),api,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closeProjectImageImport,onPage:showStylePage,onCanvasBatch:canvasBatchOverview?operationId=>canvasBatchOverview.open(operationId,project.id):undefined,onGenerate:(batchId,trigger)=>openPanel('batch-visual-creation',batchVisualPanel,trigger,{batchId,fromImport:true}),onRestyle:openImportedStyle,save:async id=>{if(inlineEditor)throw new Error('请先完成或取消当前文字编辑');await api(`/api/projects/${id}/save`,{});if(project?.id===id)markDirty(false);}});
function openImportedStyle(batch,importSummary,pageIds){
 if(!pageIds.length)return;
 clearMaterialPurpose();
 const trigger=$('#project-restyle-button'),options={sourceImportBatchId:batch.id,restyle:true,chooseStyleSource:true,importSummary};
 const newItems=batch.items.filter(item=>item.status==='imported'&&pageIds.includes(item.pageId));
 if(newItems.length===pageIds.length)return openPanel('batch-visual-creation',batchVisualPanel,trigger,{...options,batchId:batch.id,itemIds:newItems.map(item=>item.id)});
 return openPanel('batch-visual-creation',batchVisualPanel,trigger,{...options,batchId:COMPONENT_PAGE_SCOPE,itemIds:pageIds});
}
function materialPurpose(){
 const values=workspaceAddress.searchParams.getAll('materialPurpose');
 return values.length===1&&['import','restyle'].includes(values[0])?values[0]:undefined;
}
function clearMaterialPurpose(){
 if(workspaceAddress.searchParams.has('materialPurpose')){
  workspaceAddress.searchParams.delete('materialPurpose');history.replaceState(null,'',workspaceAddress.href);
 }
}
function openProjectRestyle(){return openPanel('batch-image-import',batchImportPanel,$('#project-restyle-button'),{materials:true,purpose:materialPurpose()});}
const restyleDismissalKey=id=>`layerscene-restyle-folder-dialog-dismissed-${id}`;
function closeProjectImageImport(){
 clearMaterialPurpose();
 if(activePanelContext?.options?.materials&&project){try{sessionStorage.setItem(restyleDismissalKey(project.id),'1');}catch{}}
 closePanel();
}
function offerProjectRestyle(projectId){
 if(project?.id!==projectId||$('#editor').hidden)return;
 if(materialPurpose())return openProjectRestyle();
 if(project.pages.length!==1)return;
 const page=currentPage();
 if(page.instances.length||project.components?.length||project.versions?.length||project.imageImport?.batches?.length||
  project.referencePlanning?.references?.some(reference=>!reference.deletedAt)||visualPageState(project,page.id).input)return;
 try{if(sessionStorage.getItem(restyleDismissalKey(project.id)))return;}catch{}
 return openProjectRestyle();
}
$('#project-restyle-button').onclick=openProjectRestyle;
let syncProductionContext=null;
const versionSyncPanel=initVersionSync({root:syncRoot,api,getProject:()=>project,getPage:currentPage,getSelection:()=>currentPage()?.instances.find(i=>i.id===selectedId),acceptProject,onScope:()=>{syncProductionContext=experienceProductionContext;},onLocate:(pageId,instanceId,versionId)=>{
 const page=project.pages.find(p=>p.id===pageId);if(!page||instanceId&&!page.instances.some(i=>i.id===instanceId)){notice('原对象已移除，请重新预览范围。','error');return;}
 const returning=syncProductionContext?.projectId===project.id&&syncProductionContext.pageId===pageId;
 const options=returning?syncProductionContext.options:{};
 showStylePage(pageId);return openPanel('component-generation',generationPanel,$('#generation-button'),{...options,pageId,instanceId,versionId});
}});
const batchTasksButton=$('#batch-tasks-button');
const openBatchTasks=()=>openPanel('batch-task-management',batchTasksPanel,batchTasksButton);
function restoreBatchVisual(batchId,reviewId,onReturn,returnToSettings){
 const trigger=onReturn?batchTasksButton:$('#visual-button');
 return openPanel('batch-visual-creation',batchVisualPanel,trigger,
  {batchId,reviewId,onReturn,returnToSettings,...(onReturn?{functionId:'batch-tasks'}:{})});
}
function openManagedBatch(review,editReview=false){
 return openPanel('batch-visual-creation',batchVisualPanel,batchTasksButton,
  {batchId:review.batchId,reviewId:review.id,editReview,onReturn:openBatchTasks,functionId:'batch-tasks'});
}
const batchTasksPanel=initBatchTaskManagement({root:$('#batch-task-management'),api:rawApi,getProject:()=>project,
 onRecords:review=>openTaskRecords({scope:'batch',batchId:review.batchId,returnTo:async()=>{
  await openBatchTasks();
  if(activePanelId==='batch-task-management')$('#batch-task-records-'+review.id)?.focus();
 }},batchTasksButton),
 onBack:closePanel,onView:review=>openManagedBatch(review),onEdit:review=>openManagedBatch(review,true)});
batchTasksButton.onclick=openBatchTasks;
panelControllers.push(batchComponentPanel,recoveryPanel,experiencePanel,batchVisualPanel,batchTasksPanel,batchImportPanel,conversations,restylePanel,stylePagePanel,portablePanel,planningPanel,visualPanel,generationPanel,redesignPanel,exportPanel,stylePanel,sceneVisualsPanel,suitePanel);
$('#backup-button').onclick=()=>openPanel('portable-project',portablePanel,$('#backup-button'));
$('#import-shared-project').onclick=()=>$('#shared-project-file').click();
$('#shared-project-file').onchange=event=>{
 const file=event.target.files?.[0];event.target.value='';
 if(!file||pending||dragging)return;
 return run(async()=>{
  if(!leave())return;
  notice('正在核对叠境工程和素材…');
  const response=await fetch('/api/shared-project-import',{method:'POST',headers:{'X-LayerScene-Token':token},body:file});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||'导入失败，请检查叠境工程文件。');
  showProject(result.project);
  const fonts=new Set(result.project.pages.flatMap(p=>p.instances.filter(l=>l.type==='text'&&!fontAvailable(l.style.fontFamily)).map(l=>l.style.fontFamily)));
  notice('已导入独立工程，共 '+result.project.pages.length+' 个界面。'+(fonts.size?'本机缺少字体 '+[...fonts].join('、')+'，请安装或在文字属性中替换。':''),fonts.size?'warning':'success');
 });
};
$('#project-archive-file').onchange=event=>{const input=event?.target??$('#project-archive-file');if(pending||dragging){input.value='';notice('请等待当前操作完成后重新选择同一备份文件。');return;}return run(async()=>{const file=input.files?.[0];if(!file)return;if(file.size>384*1024*1024)throw new Error('工程备份过大，请选择 256 MB 内容以内的备份');if(!leave())return;let archive;try{archive=JSON.parse(await file.text());}catch{throw new Error('工程备份 JSON 无法读取，请选择完整备份文件');}const result=await api('/api/project-import',{archive});showProject(result.project,undefined,result.recovery.sourceProjectId);input.value='';notice(`工程已恢复为独立副本。${result.recovery.issues.length?'部分依赖待恢复，请打开备份与恢复查看具体内容。':'页面、素材与历史已恢复。'}${result.recovery.tasks.some(t=>t.archived)?'历史任务保持原状态，原执行项请回原工程核对。':''}`,'success');});};
$('#export-button').onclick=()=>openPanel('page-export',exportPanel,$('#export-button'));

$('#style-button').onclick=()=>openContextPanel('style-versions',stylePanel,$('#style-button'));

function creationEntryMode(){let mode;try{mode=JSON.parse(localStorage.getItem(`layerscene-visual-input-${project.id}-${currentPage().id}`)||'null')?.workspace?.entryMode;}catch{}const saved=visualPageState(project,currentPage().id).input;return ['text','screenshot'].includes(mode)?mode:saved?(saved.structureReferenceId||saved.sourceCandidate?'screenshot':'text'):pageSourceImage(project,currentPage().id)||latestCanvasVisual(project,currentPage().id)?'screenshot':'text';}
$('#visual-button').onclick=()=>startEntry(creationEntryMode(),$('#visual-button'));
const componentScopes={};
for(const feature of ['analysis','production']){const label=document.createElement('label'),select=document.createElement('select');label.textContent='处理范围';select.id=feature+'-scope';label.append(select);$('#'+feature+'-tools').append(label);componentScopes[feature]=select;select.onchange=()=>openComponentScope(feature,select.value);}
function refreshComponentScope(feature,scope){const select=componentScopes[feature];select.replaceChildren();for(const [id,name]of [['single','当前界面'],['batch','批量处理']]){const option=document.createElement('option');option.value=id;option.textContent=name;select.append(option);}select.value=scope&&scope!=='single'?'batch':'single';return select.value;}
function openComponentScope(feature,batchId){const id=refreshComponentScope(feature,batchId??localStorage.getItem(`layerscene-component-scope-${project.id}-${feature}`));localStorage.setItem(`layerscene-component-scope-${project.id}-${feature}`,id);const trigger=$('#'+(feature==='analysis'?'reference':'generation')+'-button'),scopeId=batchId&& !['single','batch',COMPONENT_PAGE_SCOPE].includes(batchId)?batchId:COMPONENT_PAGE_SCOPE;return id==='single'?(feature==='analysis'?startEntry('analysis',trigger):openPanel('component-generation',generationPanel,trigger)):openPanel('batch-component-production',batchComponentPanel,trigger,{batchId:scopeId,functionId:feature,feature,onReturnToScope:scope=>project?.id===scope.projectId?openComponentScope(feature,scope.batchId):undefined});}
$('#generation-button').onclick=()=>openComponentScope('production');
const layerMaterialVersions=$('#layer-material-versions');
layerMaterialVersions.onclick=()=>{
 if(layerMaterialVersions.hidden)return;
 const page=currentPage(),layer=targetFor(page,selectedId);
 return openPanel('component-generation',generationPanel,layerMaterialVersions,{pageId:page.id,instanceId:layer.id,versionId:layer.versionId});
};
$('#reference-button').onclick=()=>openComponentScope('analysis');
run(async()=>{
 if(canvasAddress||entryAddress.searchParams.has('projectId')){
  let target;
  try{target=canvasOpenTarget(entryAddress);}
  catch(error){await list();throw error;}
  const {projectId,pageId,resume,previewId,batchId,restyleBatchId,componentBatchId,skillResultsId,deliveryReceipt}=target;
  if(projectId){
   try{await open(projectId,pageId);}
   catch(error){
    if(resume)updateCanvasAddress();
    notice(`画布未能打开指定工程：${error.message}`,'error');
   }
  }else if(resume)updateCanvasAddress();
  if($('#editor').hidden)await list();
  if(comparisonId&&project?.id===projectId&&currentPage()?.id===pageId)
   return imageVersionCompare.resume(comparisonId,{projectId,pageId});
  if(deliveryReceipt)return;
  if(previewId)await openCanvasFilePreview(previewId);
  else if(componentBatchId&&projectId)await canvasComponentBatches.open(projectId,componentBatchId);
  else if(restyleBatchId)await canvasRestyleBatch.open(restyleBatchId);
  else if(batchId)await canvasBatchOverview.open(batchId,projectId);
  else if(skillResultsId&&projectId)await canvasSkillResults.open(projectId,skillResultsId);
  else if(entryAddress.hash==='#materials'){
   workspaceAddress.hash='';history.replaceState(null,'',workspaceAddress.href);canvasBatchOverview.openSource();
  }
  else if(projectId)await offerProjectRestyle(projectId);
  else if(materialPurpose())notice('请打开已有工程或新建工程，再选择要导入的文件夹或图片。');
  return;
 }
 const id=positionStorage.getItem('layerscene-last-project');
 if(id){try{await open(id);return;}catch(error){notice(`上次工程未能打开：${error.message}。可从工程列表重新选择。`,'error');}}
 await list();
}).then(()=>{
 const deliveryId=workspaceAddress.searchParams.get('deliveryReceipt');
 if(deliveryId&&project?.id===workspaceAddress.searchParams.get('projectId')&&currentPage()?.id===workspaceAddress.searchParams.get('pageId'))
  return projectDelivery.open({receipt:true,deliveryId,origin:canvasVersionMore});
});

async function startEntry(mode,trigger){
 if(mode==='text'){imageEntry=null;return openPanel('visual-drafts',visualPanel,trigger??$('#visual-button'),{entry:'text'});}
 if(mode==='screenshot'||mode==='analysis'){
  imageEntry={projectId:project.id,pageId:currentPage().id,mode};const source=pageSourceImage(project,currentPage().id);
  if(mode==='screenshot'&&source?.kind!=='reference'&&latestCanvasVisual(project,currentPage().id))return openImageEntry(mode,undefined,trigger);
  if(!source){const opening=mode==='analysis'?openPanel('reference-planning',planningPanel,trigger??$('#reference-button'),{entry:'analysis'}):openPanel('visual-drafts',visualPanel,trigger??$('#visual-button'),{entry:'screenshot',sourceInWorkspace:true});if(mode==='screenshot')notice('请在主工作区选择图片，选好后继续'+entryNames[mode]+'。');return opening;}
  if(source.kind==='asset')return run(async()=>{const own={...imageEntry},p=await api(`${base()}/references`,{pageId:own.pageId,name:'当前界面原图.png',role:'structure',versionId:source.id});if(project?.id!==own.projectId||currentPage().id!==own.pageId)return;project=p;render();return openImageEntry(mode,p.referencePlanning.references.at(-1).id,trigger);});
  return openImageEntry(mode,source.id,trigger);
 }
 closePanel();
}
function openImageEntry(mode,referenceId,trigger){return mode==='screenshot'?openPanel('visual-drafts',visualPanel,trigger??$('#visual-button'),{entry:'screenshot',sourceInWorkspace:true,sourceReferenceId:referenceId}):openPanel('reference-planning',planningPanel,trigger??$('#reference-button'),{entry:'analysis',referenceIds:[referenceId],visualBasis:{mode:'uploaded',referenceId}});}
const pageSourceFile=$('#page-source-file');
const imageSizeDialog=$('#image-import-options'), layerMode=$('#image-size-layer-mode'), imageSizeApply=$('#image-size-apply');
let imageSizeSession;
const sizeInputs=kind=>({width:Number($('#image-size-'+kind+'-width').value),height:Number($('#image-size-'+kind+'-height').value)});
const validSize=({width,height})=>[width,height].every(value=>Number.isInteger(value)&&value>=1&&value<=8192);
function showImageSize(own,upload,trigger=$('#page-resize-button')){
 const page=currentPage();
 imageSizeSession={own,upload,trigger};
 $('#image-size-title').textContent=upload?'导入图片图层':'调整画布尺寸';
 imageSizeSession.sourceLabel=upload?`${page.name} · ${upload.name} · 原图 ${upload.width} × ${upload.height} 像素`:'现有图层的位置和显示大小会保留。';
 $('#image-size-layer').hidden=!upload;
 imageSizeApply.textContent=upload?'添加到当前界面':'应用画布尺寸';
 for(const key of ['width','height']){
  $('#image-size-canvas-'+key).value=String(page[key]);
  $('#image-size-layer-'+key).value=upload?String(upload[key]):'';
 }
 layerMode.value='original';$('#image-size-error').hidden=true;
 imageSizeDialog.hidden=false;updateImageSize();
 (upload?layerMode:$('#image-size-canvas-width')).focus();
}
function updateImageSize(){
 const upload=imageSizeSession?.upload, canvas=sizeInputs('canvas'),mode=layerMode.value;
 $('#image-size-source').textContent=[imageSizeSession.sourceLabel,designSizeNotice(canvas)].filter(Boolean).join(' ');
 $('#image-size-layer-custom').hidden=mode!=='custom';
 if(!upload)return;
 let size=mode==='custom'?sizeInputs('layer'):upload;
 if(mode==='fit'){
  const ratio=Math.min(canvas.width/upload.width,canvas.height/upload.height);
  size={width:Math.max(1,Math.round(upload.width*ratio)),height:Math.max(1,Math.round(upload.height*ratio))};
 }
 $('#image-size-layer-preview').textContent=validSize(size)&&validSize(canvas)?`导入后的图层为 ${size.width} × ${size.height} 像素，位于画布左上角。`:'请输入有效的尺寸。';
}
function closeImageSize(){
 const trigger=imageSizeSession?.trigger;
 imageSizeSession=null;imageSizeDialog.hidden=true;
 if(trigger?.isConnected)trigger.focus();
}
layerMode.onchange=updateImageSize;
for(const kind of ['canvas','layer'])for(const key of ['width','height'])$('#image-size-'+kind+'-'+key).oninput=updateImageSize;
$('#image-size-swap').onclick=()=>{
 const width=$('#image-size-canvas-width'),height=$('#image-size-canvas-height');
 [width.value,height.value]=[height.value,width.value];updateImageSize();
};
$('#image-size-cancel').onclick=()=>{if(!imageSizeApply.disabled)closeImageSize();};
$('#page-resize-button').onclick=()=>{
 if(!project||pending||dragging||inlineEditor)return;
 showImageSize({projectId:project.id,pageId:currentPage().id});
};
function sameImagePage(own){return project?.id===own.projectId&&currentPage().id===own.pageId;}
imageSizeApply.onclick=()=>run(async()=>{
 const current=imageSizeSession;if(!current)return;
 imageSizeApply.disabled=true;const errorBox=$('#image-size-error');errorBox.hidden=true;
 try{
  const {own,upload}=current,canvasSize=sizeInputs('canvas'),mode=layerMode.value,layerSize=sizeInputs('layer');
  if(!sameImagePage(own))throw new Error('当前界面已切换，请重新打开尺寸设置。');
  if(!validSize(canvasSize))throw new Error('画布宽高须为 1 至 8192 的整数。');
  if(upload&&mode==='custom'&&!validSize(layerSize))throw new Error('图层宽高须为 1 至 8192 的整数。');
  const expectedRevision=project.revision,base=`/api/projects/${own.projectId}`;
  if(upload){
   const original=pageSourceImage(project,own.pageId),usesOriginal=currentPage().instances.length>0&&original?.kind==='reference';
   const result=await api(base+'/references',{pageId:own.pageId,name:upload.name,png:upload.png,role:'structure',canvasAction:'append',
    placement:{mode,expectedRevision,...(mode==='custom'?layerSize:{}),canvasSize}});
   if(sameImagePage(own)){project=result.project;markDirty(false);render();select(result.instanceId);
    notice(`已导入 ${upload.name} 为新图层。`,'success');
    closeImageSize();
    if(own.mode&&!usesOriginal)await openImageEntry(own.mode,result.referenceId);
    else requestAnimationFrame(()=>{if(!current.trigger.disabled&&sameImagePage(own))current.trigger.focus();});
   }
  }else{
   const result=await api(base+'/resize-page',{pageId:own.pageId,...canvasSize,expectedRevision});
   if(sameImagePage(own)){project=result;markDirty(false);render();notice(`画布已调整为 ${canvasSize.width} × ${canvasSize.height}。`,'success');closeImageSize();}
  }
 }catch(error){errorBox.hidden=false;errorBox.textContent=error.message;}
 finally{
  imageSizeApply.disabled=false;
  if(imageSizeSession===current&&!sameImagePage(current.own))closeImageSize();
 }
});
let imageImportTrigger;
$('#workspace-import-image').onclick=()=>{
 if(readOnlyCanvasPreview())return;
 imageImportTrigger=$('#workspace-import-image');pageSourceFile.dataset.destination='append';pageSourceFile.click?.();
};
$('#page-source-choose').onclick=()=>{imageImportTrigger=null;pageSourceFile.dataset.destination='replace';pageSourceFile.click?.();};
$('#art-delivery-compare').onclick=()=>{
 const delivery=project?.artDelivery;
 if(!delivery||delivery.pageId!==currentPage().id)return;
 $('#art-delivery-reference').src=`${base()}/references/${delivery.referenceId}`;
 $('#art-delivery-dialog').showModal();
};
pageSourceFile.onchange=()=>{
 const file=pageSourceFile.files?.[0],destination=pageSourceFile.dataset.destination,trigger=imageImportTrigger;
 pageSourceFile.value='';delete pageSourceFile.dataset.destination;imageImportTrigger=null;if(!file)return;
 const own={projectId:project.id,pageId:currentPage().id,mode:imageEntry?.projectId===project.id&&imageEntry.pageId===currentPage().id?imageEntry.mode:null};
 const hasSource=!!pageSourceImage(project,own.pageId);
 return run(async()=>{
  const png=await readEditorPng(file);
  if(project?.id!==own.projectId||currentPage().id!==own.pageId)return;
  if(destination==='append'){
   const header=Uint8Array.from(atob(png.slice(0,32)),character=>character.charCodeAt(0));
   if(header.length<24||String.fromCharCode(...header.slice(12,16))!=='IHDR')throw new Error('请选择完整的 PNG 图片');
   const view=new DataView(header.buffer),width=view.getUint32(16),height=view.getUint32(20);
   if(!validSize({width,height}))throw new Error('PNG 的原始宽高须为 1 至 8192 像素');
   showImageSize(own,{name:file.name,png,width,height},trigger??$('#workspace-import-image'));return;
  }
  const result=await api(`/api/projects/${own.projectId}/references`,{
   pageId:own.pageId,name:file.name,png,role:'structure',...(destination?{canvasAction:destination}:{}),
  });
  if(project?.id!==own.projectId||currentPage().id!==own.pageId)return;
  project=destination?result.project:result;
  if(destination){
   markDirty(false);render();select(result.instanceId??currentPage().instances.at(-1).id);
   notice(hasSource?'已添加原图版本，并设为当前原图。旧图和分支已保留。':'已设置当前原图。','success');
  }else{
   render();fit();notice('原图已保存，可继续修改或分析。','success');
  }
  if(own.mode)await openImageEntry(own.mode,result.referenceId??project.referencePlanning.references.at(-1).id);
 });
};
workspaceNavigation=createWorkspaceNavigation({onChat:role=>openPanel('conversation-workbench',conversations,$('#workspace-chat'),{role}),getContext:()=>project?{project,page:currentPage(),source:pageSourceImage(project,currentPage().id),selectedIds:[...selectedIds]}:null});
const assetsPanel=initAssetsManagement({root:$('#assets-management'),onImportSource:operationId=>canvasBatchOverview.open(operationId,project.id),api,getProject:()=>project,getPage:currentPage,updateProject:(p,dirty,instanceId)=>{project=p;if(instanceId)select(instanceId);markDirty(dirty);render();},onBack:returnFromContext,onBatchDelete:(...args)=>batchDeleter.open(...args),canEdit:()=>{if(pending||dragging)throw new Error('请等待当前操作完成');if(inlineEditor)throw new Error('请先完成或取消当前文字编辑');},notice});
panelControllers.push(assetsPanel);
$('#assets-button').onclick=()=>openContextPanel('assets-management',assetsPanel,$('#assets-button'));
