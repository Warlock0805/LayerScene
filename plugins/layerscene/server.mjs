import {readFile} from 'node:fs/promises';
import manifest from './plugin.json' with {type:'json'};
import {packaged,ensureCanvasEditor,localProbe} from './editor-launch.mjs';
import {createInterface} from 'node:readline';
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
import {canvasOpenTool,openCanvas} from './canvas-open.mjs';
import {adoptScreenTool,adoptScreen} from './canvas-screen-review.mjs';
import {batchWorkbenchTool,useBatchWorkbench} from './batch-workbench.mjs';
import {batchWorkbenchExecutionTools,batchWorkbenchPanel,batchWorkbenchPanelMetadata,projectCanvasReusePanel,readBatchWorkbenchPanel} from './batch-workbench-panel.mjs';
import {batchResumeTool,useBatchResume} from './batch-workbench-resume.mjs';
import {canvasContextTool,readCanvasContext,singleImageTool,useSingleImage} from './canvas-sources.mjs';
import {componentObservationTool,useComponentObservation} from './component-observation.mjs';
import {componentProductionTool,useComponentProduction} from './component-production.mjs';
import {openSkillResults,openSkillResultsTool} from './canvas-skill-results.mjs';
import {canvasBatchImagesTool,useCanvasBatchImages} from './canvas-batch-images.mjs';
import {singleRestyleTool,useSingleRestyle} from './canvas-restyle.mjs';
import {imageVersionEditTool,useImageVersionEdit} from './image-version-edits.mjs';
import {batchWorkbenchStyleTool,useBatchWorkbenchStyle} from './batch-workbench-style.mjs';
import {batchWorkbenchComponentAssetsTool,useBatchWorkbenchComponentAssets} from './batch-workbench-component-assets.mjs';
import {batchWorkbenchRestyleTool,useBatchWorkbenchRestyle} from './batch-workbench-restyle.mjs';
import {batchRestyleTool,useBatchRestyle} from './canvas-batch-restyle.mjs';
import {batchComponentProductionTool,useBatchComponentProduction} from './canvas-component-batches.mjs';
import {projectDeliveryTool,useProjectDelivery} from './project-delivery.mjs';

const scopeIndex=process.argv.indexOf('--scope'),canvasIndex=process.argv.indexOf('--canvas-config');
const scopePath=scopeIndex<0?process.env.LAYERSCENE_PLUGIN_SCOPE:process.argv[scopeIndex+1];
const canvasPath=canvasIndex<0?undefined:process.argv[canvasIndex+1];
if(scopeIndex>=0&&!scopePath||canvasIndex>=0&&!canvasPath||!scopePath&&!canvasPath||scopePath&&canvasPath)
 throw new Error('请明确选择画布配置 --canvas-config 或已批准的单工程范围 --scope / LAYERSCENE_PLUGIN_SCOPE');
const globalCanvas=Boolean(canvasPath);
const config=JSON.parse(await readFile(canvasPath??scopePath,'utf8'));
if(packaged&&(!globalCanvas||!isDeepStrictEqual(config,{mode:'canvas',origin:'http://127.0.0.1:4325/'})))
 throw new Error('请恢复随附的 4325 画布配置并重新启用插件');
if(globalCanvas&&(config?.mode!=='canvas'||Object.keys(config).some(key=>!['mode','origin','confirmationFixtureState'].includes(key))))
 throw new Error('全局画布配置须明确声明 canvas 模式及本机入口');
const scope=globalCanvas?{}:config,origin=new URL(config.origin??'http://127.0.0.1:4325/');
if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw new Error('入口必须为本机 127.0.0.1 HTTP 服务');
const validId=value=>typeof value==='string'&&/^[-\w]{1,128}$/.test(value);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const validDigest=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const existingAssets=scope.mode==='existing-assets';
if(scope.mode!==undefined&&!existingAssets)throw new Error('不支持此工程范围模式');
if(!globalCanvas){
 for(const key of ['projectId','pageId','targetThreadId',...existingAssets?[]:['instanceId']])if(!validId(scope[key]))throw new Error(`范围缺少有效 ${key}`);
 if(!existingAssets&&!['interface-design','component-production'].includes(scope.role))throw new Error('范围需要明确界面设计或组件制作职责');
}
const workflow=scope.workflow;
const workflowRoles=['planning','editing'];
const coordinates=['x','y','width','height','rotation'];
const unobstructed=layer=>layer?.visible!==false&&!layer?.groupId&&!layer?.clip;
const samePlacement=(layer,placement)=>!!layer&&coordinates.every(key=>(key==='rotation'?layer[key]??0:layer[key])===placement[key]);
const validPlacement=value=>value&&Object.keys(value).length===coordinates.length&&coordinates.every(key=>Number.isFinite(value[key]))&&value.width>0&&value.height>0;
function validWorkflowLayout(layout,members,review){
 const {width,height,images,texts,retained}=layout??{};
 if(width!==640||height!==480||!Array.isArray(images)||images.length!==2||!Array.isArray(texts)||texts.length!==3||!Array.isArray(retained)||retained.length!==2)return false;
 const layers=[...retained,...images,...texts];
 return layers.every(l=>l&&Number.isInteger(l.z)&&l.z>=0&&l.z<layers.length&&validPlacement(l.placement))&&new Set(layers.map(l=>l.z)).size===layers.length&&
  members.every(m=>images.some(l=>l.componentId===m.componentId))&&retained.every((l,index)=>validId(l.instanceId)&&validId(l.versionId)&&validDigest(l.sha256)&&l.z===index&&review.preservedLayerIds.includes(l.instanceId))&&new Set(retained.map(l=>l.instanceId)).size===retained.length&&review.preservedLayerIds.length===retained.length&&
  texts.every((l,index)=>l.textIndex===index&&['ordinary','value'].includes(l.role)&&l.style&&typeof l.style.fontFamily==='string'&&Number.isFinite(l.style.fontSize));
}
if(existingAssets){
 const {operationId,bindings,listDigest,reference,members,designInstructions,productionReview}=workflow??{};
 if(!validId(operationId)||!workflowRoles.every(role=>validId(bindings?.[role]))||bindings.planning===bindings.editing||
  !validDigest(listDigest)||!validId(reference?.id)||!validDigest(reference.sha256)||
  typeof designInstructions!=='string'||!designInstructions.trim()||designInstructions.length>4000||
  !Array.isArray(members)||members.length!==2||new Set(members.map(m=>m?.componentId)).size!==2||
  members.some(m=>!m||!['componentId','sourceComponentId','versionId'].every(key=>validId(m[key]))||!validDigest(m.sha256)||typeof m.assessment!=='string'||!m.assessment.trim())||
  productionReview?.coverage!=='full'||!Array.isArray(productionReview.preservedLayerIds)||!productionReview.preservedLayerIds.every(validId)||
  !Array.isArray(productionReview.textDependencies)||productionReview.textDependencies.length!==3||
  productionReview.textDependencies.some((item,index)=>item?.textIndex!==index||typeof item.content!=='string'||!item.content.trim())||
  !validWorkflowLayout(workflow.layout,members,productionReview))throw new Error('已有素材范围须冻结双职责、原清单、两件具体原版、三条普通文字及七层原布局');
}
const panelUri=globalCanvas?'ui://layerscene/confirm-continue-v1.html':existingAssets?'ui://layerscene/existing-assets-v1.html':'ui://layerscene/canvas-v1.html';
const confirmationFixture=globalCanvas&&Object.hasOwn(config,'confirmationFixtureState')
 ?await (await import('./confirmation-fixture.mjs')).createConfirmationFixture(config.confirmationFixtureState,panelUri):[];
const metadata={ui:{resourceUri:panelUri},'openai/ui':{entrypoints:[{type:'thread'},{type:'global'}]}};
const identity={projectId:scope.projectId,pageId:scope.pageId,instanceId:scope.instanceId,role:scope.role,targetThreadId:scope.targetThreadId,hostIdentity:'unverified',localEntry:origin.href};
const base=`/api/projects/${scope.projectId}`;
const expectedBinding=existingAssets?{targetThreadId:scope.targetThreadId,...Object.fromEntries(workflowRoles.map(role=>[role,workflow.bindings[role]]))}:undefined;
const designDraftId=existingAssets?`${workflow.operationId}-design`:undefined;
const designDraftPath=`${base}/pending-drafts/${designDraftId}`;
const frozenScope=existingAssets?{
 operationId:workflow.operationId,listDigest:workflow.listDigest,reference:workflow.reference,
 members:workflow.members.map(({componentId,sourceComponentId,versionId,sha256})=>({componentId,sourceComponentId,versionId,sha256})),
 layout:workflow.layout,texts:workflow.productionReview.textDependencies.map(({textIndex,content})=>({content,classification:workflow.layout.texts[textIndex].role==='value'?'variable':'fixed'}))
}:undefined;
const designOperation={path:`${base}/suite-request`,input:{phase:'design-advice',pageId:scope.pageId,instructions:workflow?.designInstructions,expectedBinding,existingAssets:frozenScope}};
const assemblyInput=existingAssets?{
 operationId:workflow.operationId,
 pageId:scope.pageId,
 listDigest:workflow.listDigest,
 members:workflow.members.map(({componentId,sourceComponentId,versionId,assessment})=>({kind:'qualified-version',componentId,sourceComponentId,versionId,assessment})),
 confirmation:{productionReview:workflow.productionReview,expectedBinding,maxNewCalls:0,frozenLayout:workflow.layout,existingAssets:frozenScope}
}:undefined;
let token;
async function entryToken(signal=AbortSignal.timeout(5000)){
 const probe=localProbe();
 const response=await fetch(origin,{redirect:'error',signal,headers:probe?.headers});if(!response.ok)throw new Error('本地入口不可用');
 probe?.verify(response.headers);
 const value=(await response.text()).match(/name="editor-token" content="([^"]+)"/)?.[1];if(!value)throw new Error('本地入口没有提供工程访问凭据');return value;
}
async function api(path,body,headers={},signal){
 signal?.throwIfAborted();
 if(!token)token=await entryToken(signal);
 const request=()=>fetch(new URL(path,origin),{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers,'x-layerscene-client':'mcp'},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:signal??AbortSignal.timeout(10000)});
 let response=await request();
 if((body===undefined||path.startsWith('/api/updates/')||path.startsWith('/api/canvas/')||path==='/api/batch-workbench'||path.startsWith('/api/batch-workbench/'))&&response.status===403){
  const fresh=await entryToken(signal);
  if(fresh!==token){token=fresh;response=await request();}
 }
 const value=await response.json();if(!response.ok)throw Object.assign(new Error(value.error??`本地入口返回 ${response.status}`),{status:response.status});return value;
}
async function readTarget(){
 const p=await api(`/api/projects/${scope.projectId}`),page=p.pages.find(p=>p.id===scope.pageId),target=page?.instances.find(i=>i.id===scope.instanceId);
 if(!target||target.type!=='text')throw new Error('范围内普通文字目标不存在；请核对原工程，不自动换目标');
 return {...identity,textSubmissionAllowed:scope.allowSubmit===true&&scope.role==='component-production',projectName:p.name,revision:p.revision,pageName:page.name,page:{id:page.id,width:page.width,height:page.height},target};
}
async function workflowSnapshot(){
 const project=await api(base);
 const page=project.pages?.find(item=>item.id===scope.pageId);
 const current=await api(`${base}/existing-assets-draft/${scope.pageId}`);
 const draft=current.draft;
 if(current.revision!==project.revision||draft?.digest!==workflow.listDigest||draft.basis?.pageId!==scope.pageId)throw new Error('当前选中的组件清单已变化，请核对本次范围');
 const reference=project.referencePlanning?.references?.find(item=>item.id===workflow.reference.id&&!item.deletedAt);
 if(project.id!==scope.projectId||!page||!draft||reference?.sha256!==workflow.reference.sha256||draft.basis.visualBasis?.referenceId!==reference.id)throw new Error('原工程、页面、清单或参考图已变化，请核对本次范围');
 const members=workflow.members.map(member=>{
  const row=draft.rows?.find(item=>item.id===member.componentId);
  const version=project.versions?.find(item=>item.id===member.versionId&&item.componentId===member.sourceComponentId);
  if(!row||version?.sha256!==member.sha256)throw new Error('原清单成员或具体素材版本待核对');
  return {componentId:member.componentId,name:row.name,versionId:version.id,sha256:version.sha256,width:version.width,height:version.height};
 });
 const expectedTexts=frozenScope.texts;
 if(draft.rows.length!==members.length||draft.ordinaryTexts?.length!==expectedTexts.length||draft.ordinaryTexts.some((item,index)=>item.content!==expectedTexts[index].content||item.classification!==expectedTexts[index].classification))throw new Error('原清单成员或三条普通文字已变化');
 if(page.width!==workflow.layout.width||page.height!==workflow.layout.height||page.groups?.length||!workflow.layout.retained.every(layer=>{
  const original=page.instances[layer.z],version=project.versions?.find(v=>v.id===layer.versionId);
  return original?.id===layer.instanceId&&original.type==='image'&&original.versionId===layer.versionId&&unobstructed(original)&&version?.sha256===layer.sha256&&samePlacement(original,layer.placement);
 }))throw new Error('原画布尺寸、底图、蒙层或保留位置已变化');
 return {project,page,members,texts:draft.ordinaryTexts.map(({content,classification})=>({content,classification}))};
}
async function workflowBinding(){
 const state=await api(`${base}/conversations?pageId=${scope.pageId}`);
 return state.codexProject?.host==='local'&&workflowRoles.every(role=>{
  const binding=state[role]?.current;
  return binding?.id===workflow.bindings[role]&&binding.role===role&&binding.threadId===scope.targetThreadId&&binding.host===state.codexProject.host&&binding.projectId===state.codexProject.projectId;
 });
}
async function originalDesignDraft(){
 try{
  const value=await api(designDraftPath);
  if(value.draft?.id!==designDraftId||value.draft.projectId!==scope.projectId||value.draft.role!=='planning'||!isDeepStrictEqual(value.draft.operation,designOperation))throw new Error('原设计草稿超出限定工程或冻结输入');
  return value;
 }catch(error){if(error.status!==404)throw error;return null;}
}
function designState(value){
 const state={draftId:designDraftId,status:value?.draft?.stage??'not_started'};
 const refs=value?.draft?.requestRefs?.filter(ref=>ref.namespace==='suite')??[];
 if(refs.length>1)throw new Error('原设计草稿关联多个执行标识，请核对原请求');
 if(!refs.length)return state;
 const requestId=refs[0].requestId;
 const record=value.request?.requests?.find(item=>item.requestId===requestId);
 if(!record?.context)return {...state,requestId,status:'unknown'};
 if(record.targetThreadId!==scope.targetThreadId||record.conversation?.bindingGeneration!==workflow.bindings.planning||record.conversation?.role!=='planning'||
  record.context.projectId!==scope.projectId||record.context.pageId!==scope.pageId||record.context.phase!=='design-advice'||record.context.maxCalls!==0||record.context.productionAuthorized!==false||!isDeepStrictEqual(record.context.existingAssets,frozenScope)||!isDeepStrictEqual(record.context.expectedBinding,expectedBinding))throw new Error('原设计回执超出限定主聊天、页面或零图片范围');
 const application=record.application,status=record.status==='completed'&&application?.status==='conflict'?'needs_adjustment':record.status==='completed'&&application?.status==='rejected'?'rejected':record.status;
 const error=record.error??(status==='needs_adjustment'||status==='rejected'?application?.message:undefined);
 return {...state,requestId,status,...(application?.status==='applied'&&typeof application.advice==='string'?{advice:application.advice}:{}),...(error?{error}:{})};
}
function scopedBatch(project){
 const batch=project.sceneAssembly?.batches?.find(item=>item.operationId===workflow.operationId);
 if(!batch)return null;
 if(!validId(batch.id)||batch.pageId!==scope.pageId||batch.listDigest!==workflow.listDigest||batch.source?.id!==workflow.reference.id||batch.source.sha256!==workflow.reference.sha256||!isDeepStrictEqual(batch.input,assemblyInput)||
  batch.members?.length!==workflow.members.length||!workflow.members.every(m=>batch.members.some(item=>item.kind==='qualified-version'&&item.componentId===m.componentId&&item.versionId===m.versionId&&item.source?.sha256===m.sha256)))throw new Error('原装配批次超出限定清单、素材版本或零图片范围');
 return batch;
}
async function productionState(project){
 const batch=scopedBatch(project);
 if(!batch)return {status:'not_started'};
 const state=await api(`${base}/assembly-state/${batch.id}`);
 if(state.batchId!==batch.id||state.pageId!==scope.pageId||state.closeout?.batchId!==batch.id)throw new Error('装配状态不属于原页面及原协调者');
 const {requestId,status,gaps}=state.closeout;
 const closeout={requestId,status,gaps};
 if(requestId){
  const currentBatch=batch.closeout?.requests.some(r=>r.requestId===requestId)?batch:scopedBatch(await api(base));
  if(!validId(requestId)||!currentBatch?.closeout?.requests.some(r=>r.requestId===requestId&&r.batchId===batch.id))throw new Error('收尾状态不属于原协调请求');
  const prefix='/api/component-codex';
  try{
   const {sessionToken}=await api(prefix+'/binding');
   const record=await api(prefix+'/requests/'+requestId,undefined,{'x-layerscene-session':sessionToken});
   if(record.requestId!==requestId||record.targetThreadId!==scope.targetThreadId||record.conversation?.bindingGeneration!==workflow.bindings.editing||record.conversation?.role!=='editing'||
    record.context?.projectId!==scope.projectId||record.context.pageId!==scope.pageId||record.context.batchId!==batch.id||record.context.kind!=='page-closeout')throw new Error('原制作回执超出限定主聊天或批次');
   closeout.requestStatus=record.status;
   if(record.error)closeout.error=record.error;
  }catch(error){
   if(error.message==='原制作回执超出限定主聊天或批次')throw error;
   closeout.requestStatus='unverified';
  }
 }
 return {batchId:batch.id,status:canStartAssembly(batch)&&state.closeout.status==='not_started'?'ready_to_start':state.status,layoutStatus:state.layout?.status,reviewReady:state.closeout.reviewReady===true,
  members:state.members.map(({componentId,versionId,instanceId,production,status})=>({componentId,versionId,instanceId,production,status})),
  texts:state.texts.map(({content,instanceId,status})=>({content,instanceId,status})),closeout};
}
function matchesFinishedLayout(page,production){
 const {retained,images,texts}=workflow.layout;
 return page.instances.length===retained.length+images.length+texts.length&&
  images.every(l=>{
   const layer=page.instances[l.z],member=production.members?.find(m=>m.componentId===l.componentId),expected=workflow.members.find(m=>m.componentId===l.componentId);
   return layer?.type==='image'&&layer.id===member?.instanceId&&layer.versionId===expected.versionId&&unobstructed(layer)&&samePlacement(layer,l.placement);
  })&&texts.every(l=>{
   const layer=page.instances[l.z],text=production.texts?.[l.textIndex];
   return layer?.type==='text'&&layer.id===text?.instanceId&&layer.content===workflow.productionReview.textDependencies[l.textIndex].content&&layer.role===l.role&&unobstructed(layer)&&samePlacement(layer,l.placement)&&isDeepStrictEqual(layer.style,l.style);
  });
}
async function readWorkflow(){
 const {project,page,members,texts}=await workflowSnapshot();
 const [bindingVerified,designDraft,production]=await Promise.all([workflowBinding(),originalDesignDraft(),productionState(project)]);
 const layoutVerified=production.status==='complete'&&matchesFinishedLayout(page,production);
 return {...identity,mode:scope.mode,projectName:project.name,revision:project.revision,page:{id:page.id,name:page.name,width:page.width,height:page.height},members,texts,bindings:{planning:workflow.bindings.planning,editing:workflow.bindings.editing},bindingVerified,operationId:workflow.operationId,reference:{id:workflow.reference.id,sha256:workflow.reference.sha256},designInstructions:workflow.designInstructions,maxCalls:0,workflowSubmissionAllowed:scope.allowSubmit===true&&bindingVerified,design:designState(designDraft),production,layout:workflow.layout,layoutVerified};
}
async function checkWorkflowSubmission(){
 if(scope.allowSubmit!==true)throw new Error('此范围只允许读取');
 if(!await workflowBinding())throw new Error('原工程主聊天的两项职责绑定待核对');
 return workflowSnapshot();
}
async function startDesign(){
 const {page}=await checkWorkflowSubmission();
 const original=await originalDesignDraft();
 if(original?.draft.requestId||['cancelled','preparing'].includes(original?.draft.stage))return readWorkflow();
 if(page.instances.length!==workflow.layout.retained.length)throw new Error('本页已有其他画布对象，请保留现状并核对原起点');
 if(!original)await api(`${base}/pending-drafts`,{id:designDraftId,role:'planning',operation:designOperation});
 const review=await api(`${designDraftPath}/review`,{confirmed:true});
 if(!review.canStart||review.draft?.id!==designDraftId||review.draft.stage!=='ready')return readWorkflow();
 await api(`${designDraftPath}/submit`,{confirmed:true,revision:review.draft.revision});
 return readWorkflow();
}
const canStartAssembly=batch=>batch.enabled!==false&&!batch.closeout?.requests?.length;
async function startAssembly(){
 const {project,page}=await checkWorkflowSubmission();
 const design=designState(await originalDesignDraft());
 if(design.status!=='completed'||!design.advice)throw new Error('请先核对原设计建议已完整回流');
 const prior=scopedBatch(project);
 if(prior&&!canStartAssembly(prior)){
  const state=await productionState(project);
  if(state.reviewReady&&state.closeout.requestStatus==='completed'&&matchesFinishedLayout(page,state)){
   await api(`${base}/advance-assembly`,{batchId:prior.id,onlyIfReviewUnstarted:true});
  }
  return readWorkflow();
 }
 if(!prior&&page.instances.length!==workflow.layout.retained.length)throw new Error('本页已有其他画布对象，请保留现状并核对原起点');
 if(!prior)await api(`${base}/assembly-batches`,assemblyInput);
 const current=scopedBatch((await workflowSnapshot()).project);
 if(!current)throw new Error('原装配批次待核对');
 if(canStartAssembly(current))await api(`${base}/advance-assembly`,{batchId:current.id,onlyIfUnstarted:true});
 return readWorkflow();
}
async function completedWorkflow(){
 const {project,page}=await checkWorkflowSubmission();
 const production=await productionState(project);
 if(production.status!=='complete'||production.layoutStatus!=='pass'||production.closeout?.requestStatus!=='completed'||!matchesFinishedLayout(page,production))throw new Error('请核对两件原版、三条普通文字、原层级及整屏审核完成后继续');
 return {project,page,batchId:production.batchId};
}
async function openWorkflow(){
 try{await api(base);}
 catch(error){
  if(error.status!==404||error.message!=='请先打开工程'||scope.allowSubmit!==true)throw error;
  await api(`${base}/open`,{onlyIfClosed:true});
 }
 return readWorkflow();
}
async function saveWorkflow(){
 const {project,page}=await completedWorkflow();
 const saved=await api(`${base}/save`,{expectedRevision:project.revision});
 if(saved.id!==scope.projectId||saved.revision!==project.revision||!isDeepStrictEqual(saved.pages.find(p=>p.id===scope.pageId),page))throw new Error('保存结果与已核对页面不一致');
 return {...await readWorkflow(),savedRevision:saved.revision};
}
const chunkSize=128*1024;
const exportFiles=/^(?:preview\.png|layout\.json|manifest\.json|components\.md|程序实现说明\.md|project\.layerscene\.json|assets\/[-\w]+\.png)$/;
let deliverySnapshot;
const allAssets=()=>[...workflow.layout.retained,...workflow.members];
const deliveryScope=()=>({operationId:workflow.operationId,scopeDigest:digest(assemblyInput)});
function checkedDelivery(value,exportId=value.id){
 if(value.status==='expired'||value.status==='not_started')return value;
 if(!validId(exportId)||value.id!==exportId||value.pageId!==scope.pageId||!Number.isInteger(value.revision))throw new Error('原交付范围待核对');
 if(value.status==='prepared')return value;
 if(value.status!=='finished'||value.listDigest!==workflow.listDigest||!validId(value.existingAssets?.batchId)||!validDigest(value.pageDigest)||
  !Object.entries(deliveryScope()).every(([key,expected])=>value.existingAssets[key]===expected))throw new Error('交付回执超出限定工程、原批次或清单');
 return {status:'finished',receipt:projectDelivery(value)};
}
async function originalDelivery(exportId){
 if(scope.allowProjectBackup!==true||exportId!==undefined&&!validId(exportId))throw new Error('需要已批准的完整工程交付标识');
 const path=exportId===undefined?'':'/'+exportId;
 const value=await api(`${base}/existing-assets-exports${path}?${new URLSearchParams(deliveryScope())}`);
 return checkedDelivery(value,exportId);
}
async function prepareDelivery(){
 if(scope.allowProjectBackup!==true)throw new Error('本次正式交付需要明确批准完整可编辑工程备份');
 const prior=await originalDelivery();
 if(prior.status==='finished')return {delivery:prior.receipt};
 const {project,page,batchId}=await completedWorkflow();
 const existingAssets={...deliveryScope(),batchId};
 const snapshot=await api(`${base}/prepare-export`,{pageId:scope.pageId,revision:project.revision,existingAssets});
 if(snapshot.delivery)return {delivery:checkedDelivery(snapshot.delivery).receipt};
 const expected=allAssets();
 if(!validId(snapshot.id)||snapshot.projectId!==scope.projectId||snapshot.pageId!==scope.pageId||snapshot.revision!==project.revision||snapshot.listDigest!==workflow.listDigest||!isDeepStrictEqual(snapshot.existingAssets,existingAssets)||snapshot.layout?.pageDigest!==digest(page)||snapshot.quality?.issues?.length!==0||
  !Array.isArray(snapshot.assets)||snapshot.assets.length!==expected.length||!expected.every(m=>snapshot.assets.some(a=>a.versionId===m.versionId&&a.sha256===m.sha256&&typeof a.png==='string'&&a.png.length)))throw new Error('正式导出快照或四件原素材与已核对页面不一致');
 if(deliverySnapshot?.id!==snapshot.id)deliverySnapshot={...snapshot,preview:''};
 return deliveryDescriptor(deliverySnapshot);
}
function deliveryDescriptor(snapshot){
 const layout={width:snapshot.layout.width,height:snapshot.layout.height,layers:snapshot.layout.layers.map(layer=>{
  const {id,type,versionId,content,style,x,y,width,height,rotation,effectiveVisible,clip,imageFit,presentation}=layer;
  return {id,type,versionId,content,style,x,y,width,height,rotation,effectiveVisible,clip,imageFit,presentation};
 })};
 return {exportId:snapshot.id,revision:snapshot.revision,layout,assets:snapshot.assets.map(({versionId,png})=>({versionId,length:png.length})),chunkSize};
}
function frozenDelivery(exportId){
 if(deliverySnapshot?.id!==exportId)throw new Error('正式导出快照待核对，请查询原交付标识');
 return deliverySnapshot;
}
function readDeliveryAsset({exportId,versionId,offset}){
 const snapshot=frozenDelivery(exportId),asset=snapshot.assets.find(a=>a.versionId===versionId);
 if(!asset||!Number.isInteger(offset)||offset<0||offset>=asset.png.length)throw new Error('原素材版本或读取位置超出导出快照');
 return {exportId,versionId,offset,part:asset.png.slice(offset,offset+chunkSize)};
}
function storeDeliveryPreview({exportId,offset,part}){
 const snapshot=frozenDelivery(exportId);
 if(!Number.isInteger(offset)||offset<0||typeof part!=='string'||!part.length||part.length>chunkSize||!/^[a-zA-Z0-9+/]+={0,2}$/.test(part)||offset+part.length>2_500_000)throw new Error('预览分段超出原导出范围');
 if(offset===snapshot.preview.length)snapshot.preview+=part;
 else if(offset>snapshot.preview.length||snapshot.preview.slice(offset,offset+part.length)!==part)throw new Error('本次预览内容已变化，请核对原交付');
 return {exportId,received:snapshot.preview.length};
}
function projectDelivery({id:exportId,revision,quality,files,directory,guide}){
 const expected=['preview.png','layout.json','manifest.json','components.md','project.layerscene.json',...allAssets().map(m=>'assets/'+m.versionId+'.png')];
 if(guide!==undefined){
  if(guide!=='程序实现说明.md')throw new Error('正式交付说明待核对');
  expected.push(guide);
 }
 if(typeof directory!=='string'||!Array.isArray(files)||files.length!==expected.length||!files.every(path=>typeof path==='string'&&exportFiles.test(path))||!expected.every(path=>files.includes(path)))throw new Error('正式交付文件待核对');
 return {exportId,projectId:scope.projectId,localEntry:origin.href,revision,quality,directory,files:files.map(name=>({name,url:new URL(`/deliveries/${scope.projectId}/${exportId}/${name}`,origin).href}))};
}
async function deliveryState(exportId){
 const state=await originalDelivery(exportId);
 if(state.status==='finished')return state.receipt;
 return {exportId,status:state.status};
}
async function finishDelivery({exportId,fonts,confirmed}){
 if(confirmed!==true)throw new Error('请明确确认整屏预览与完整工程备份');
 const original=await originalDelivery(exportId);
 if(original.status==='finished')return original.receipt;
 if(original.status==='expired')throw new Error('原快照已失效且未生成交付，请重新核对整屏预览');
 const snapshot=frozenDelivery(exportId);
 const {project}=await completedWorkflow();
 if(scope.allowProjectBackup!==true||project.revision!==snapshot.revision||!snapshot.preview)throw new Error('当前页面或预览未核对，请保留原交付快照');
 const textLayers=snapshot.layout.layers.filter(l=>l.type==='text');
 if(!Array.isArray(fonts)||fonts.length!==textLayers.length||textLayers.some(l=>!fonts.some(f=>f.instanceId===l.id&&f.fontFamily===l.style.fontFamily&&f.available===true)))throw new Error('原三条文字字体未全部核对，交付快照保留');
 const value=await api(`${base}/finish-export`,{exportId,png:snapshot.preview,fonts,includeProjectBackup:true},{},AbortSignal.timeout(120000));
 if(value.id!==exportId||value.pageId!==scope.pageId||value.revision!==snapshot.revision)throw new Error('正式导出回执待核对');
 const finished=await originalDelivery(exportId);
 if(finished.status!=='finished')throw new Error('正式导出回执待核对，请查询原交付标识');
 return finished.receipt;
}
const requestSchema={type:'object',properties:{requestId:{type:'string',minLength:1,maxLength:128}},required:['requestId'],additionalProperties:false};
const definitions=[{name:'layerscene_read_target',description:'读取已批准单工程的普通文字目标。职责与聊天来自范围文件，宿主身份仍需独立核验。',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true},_meta:metadata},
 {name:'layerscene_submit_text_edit',description:'明确提交范围内文字候选请求。保留现有生产聊天核验；不调用图片工具、不自动采用。重复 requestId 只核对原请求。',inputSchema:{...requestSchema,properties:{...requestSchema.properties,text:{type:'string',minLength:1,maxLength:4000}},required:['requestId','text']},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'layerscene_request_state',description:'查询原请求的真实状态与候选；未知或断连不重发。',inputSchema:requestSchema,annotations:{readOnlyHint:true}}];
const confirmationSchema={type:'object',properties:{confirmed:{const:true}},required:['confirmed'],additionalProperties:false};
const workflowDefinitions=[{name:'layerscene_read_workflow',description:'读取已批准的已有素材任务、同一工程主聊天的内部职责及原请求。',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true},_meta:metadata},
 {name:'layerscene_start_design',description:'明确确认后，向已核验的工程主聊天提交本页冻结的零图片设计建议请求。重复操作只核对原请求。',inputSchema:confirmationSchema,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'layerscene_start_assembly',description:'明确确认两件合格原 PNG、三条普通文字和零图片范围后，在原工程启动装配与整屏审核。',inputSchema:confirmationSchema,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}}];
const deliveryTools=[
 ['layerscene_open_workflow','重新打开已保存的原工程并查询原记录',confirmationSchema.properties,false,openWorkflow],
 ['layerscene_save_workflow','保存同一工程并复核磁盘版本',confirmationSchema.properties,false,saveWorkflow],
 ['layerscene_prepare_delivery','核对正式画布与原素材，冻结本次交付快照',{},false,prepareDelivery],
 ['layerscene_delivery_asset','读取冻结交付快照的单个原 PNG 分段',{exportId:{type:'string'},versionId:{type:'string'},offset:{type:'integer',minimum:0}},true,readDeliveryAsset],
 ['layerscene_delivery_preview','提交同一交付快照整屏预览的分段',{exportId:{type:'string'},offset:{type:'integer',minimum:0},part:{type:'string',maxLength:chunkSize}},false,storeDeliveryPreview],
 ['layerscene_finish_delivery','确认正式预览后导出原 PNG、布局与完整备份',{exportId:{type:'string'},fonts:{type:'array'},confirmed:{const:true}},false,finishDelivery],
 ['layerscene_delivery_state','按原标识查询已生成的正式交付',{exportId:{type:'string'}},true,({exportId})=>deliveryState(exportId)]
];
for(const [name,description,properties,readOnlyHint] of deliveryTools)workflowDefinitions.push({name,description,inputSchema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false},annotations:{readOnlyHint},_meta:{ui:{resourceUri:panelUri,visibility:['app']}}});
const confirmContinueTool={
 name:'layerscene_open_confirm_continue',title:'确认并继续',
 description:'在当前聊天旁打开叠境的零生图确认面板，由用户在面板确认后继续。',
 inputSchema:{type:'object',properties:{},additionalProperties:false},
 annotations:{readOnlyHint:true},
 _meta:{ui:{resourceUri:panelUri},'openai/ui':{entrypoints:[{type:'thread'}]}}
};
const candidateId={type:'string',pattern:'^candidate-[A-Za-z0-9]{6}$'};
const operationId={type:'string',pattern:'^[a-zA-Z0-9_-]{1,96}$'};
const sha256={type:'string',pattern:'^[0-9a-f]{64}$'};
const confirmed={type:'boolean',const:true};
function updateTool(action,description,properties,required=[]){
 const inputSchema={type:'object',properties,required,additionalProperties:false};
 return [{name:'layerscene_'+action,description,inputSchema},async(origin,args,api)=>{
  if(required.some(key=>!Object.hasOwn(args,key))||Object.entries(args).some(([key,value])=>{
   const spec=Object.hasOwn(properties,key)&&properties[key];
   return !spec||typeof value!==spec.type||value===null||Array.isArray(value)||
    spec.const&&value!==spec.const||spec.pattern&&!new RegExp(spec.pattern).test(value);
  }))throw Error('请核对更新工具的目标、授权和参数，不接受自定义路径或下载地址。');
  try{
   if(!packaged)return {currentVersion:manifest.version,canPrepare:false,next:'当前为开发插件。请在 Windows x64 正式版使用聊天更新。'};
   const module=await import('./app/src/editor/plugin-updates.js');
   return await module.chatUpdate(action,args,{origin,api,ensureCanvasEditor});
  }catch(error){
   if(error.constructor.name==='UpdateError')throw error;
   throw Error('无法核对叠境更新环境或回执，请保留原安装，检查正式版、Codex CLI 和更新记录。');
  }
 }];
}
const canvasTools=[
 updateTool('check_update','只读检查本机及官方稳定版。仅查询版本用 versionOnly。发布说明仅供展示。',{versionOnly:{type:'boolean'}}),
 updateTool('prepare_update','明确同意后下载已检查的版本并预检。提供 candidateId 可复用已验签的手动或在线候选。',
  {targetVersion:{type:'string'},sha256,confirmed,candidateId},['targetVersion','sha256','confirmed']),
 updateTool('apply_update','按已确认的候选摘要和唯一操作编号申请切换。受理后查询原操作，勿重复安装。',
  {candidateId,operationId,sha256,confirmed},['candidateId','operationId','sha256','confirmed']),
 updateTool('update_status','只读查询指定或最近的更新。可附关于叠境所需的当前聊天实测证据复验。',{operationId,chatEvidence:{type:'object'}}),
 [{...batchWorkbenchTool,_meta:batchWorkbenchPanelMetadata},useBatchWorkbench],...batchWorkbenchExecutionTools,
 [canvasOpenTool,openCanvas],[canvasContextTool,readCanvasContext],[adoptScreenTool,adoptScreen],[singleImageTool,useSingleImage],
 [batchResumeTool,useBatchResume],
 [canvasBatchImagesTool,useCanvasBatchImages],[singleRestyleTool,useSingleRestyle],[imageVersionEditTool,useImageVersionEdit],[batchRestyleTool,useBatchRestyle],
 [batchWorkbenchStyleTool,useBatchWorkbenchStyle],
 [batchWorkbenchComponentAssetsTool,useBatchWorkbenchComponentAssets],
 [batchWorkbenchRestyleTool,useBatchWorkbenchRestyle],
 [componentObservationTool,useComponentObservation],[componentProductionTool,useComponentProduction],
 [batchComponentProductionTool,useBatchComponentProduction],[openSkillResultsTool,openSkillResults],
 [projectDeliveryTool,useProjectDelivery]
];
if(confirmationFixture.length)canvasTools.push(
 [confirmContinueTool,()=>({message:'请在当前聊天右侧打开「确认并继续」并核对任务。'})],
 ...confirmationFixture
);
const tools=globalCanvas?canvasTools.map(([tool])=>tool):existingAssets?workflowDefinitions.filter(({name})=>{
 if(name==='layerscene_read_workflow'||name==='layerscene_open_workflow')return true;
 if(name==='layerscene_delivery_state')return scope.allowProjectBackup===true;
 if(deliveryTools.some(([delivery])=>delivery===name)&&name!=='layerscene_save_workflow')
  return scope.allowSubmit===true&&scope.allowProjectBackup===true;
 return scope.allowSubmit===true;
}):definitions.filter(({name})=>name!=='layerscene_submit_text_edit'||scope.allowSubmit===true&&scope.role==='component-production');
const cleanRequest=value=>{
 if(value.targetThreadId!==scope.targetThreadId||value.context?.projectId!==scope.projectId||value.context?.pageId!==scope.pageId||value.context?.instanceId!==scope.instanceId)throw new Error('原请求超出限定工程、文字目标或聊天范围');
 const {requestId,status,lastConfirmedStatus,reasonCode,response,error,application,source,text}=value;
 return {...identity,requestId,status,lastConfirmedStatus,reasonCode,response,error,application,source,text};
};
async function session(){return (await api('/api/codex/binding')).sessionToken;}
async function requestState(requestId){
 // 附加状态共用从查询开始计时的期限，为宿主 10 秒等待留出回包余量。
 const candidateDeadline=AbortSignal.timeout(8000);
 const value=cleanRequest(await api(`/api/codex/requests/${encodeURIComponent(requestId)}`,undefined,{'x-layerscene-session':await session()}));
 const candidateId=value.application?.candidateId;if(!candidateId)return value;
 value.currentCandidate={candidateId,status:'unverified'};
 try{
  const p=await api(`/api/projects/${scope.projectId}`,undefined,{},candidateDeadline),page=p.pages?.find(p=>p.id===scope.pageId),target=page?.instances?.find(i=>i.id===scope.instanceId);
  const candidate=p.instanceEditing?.candidates?.find(c=>c.id===candidateId&&c.requestId===value.requestId&&value.requestId===requestId&&c.pageId===scope.pageId&&c.instanceId===scope.instanceId);
  if(p.id===scope.projectId&&target?.type==='text'&&candidate&&['candidate','conflict','adopted'].includes(candidate.status))value.currentCandidate={candidateId,status:candidate.status,...(typeof candidate.adoptedAt==='string'?{adoptedAt:candidate.adoptedAt}:{}),...(Number.isInteger(p.revision)?{revision:p.revision}:{})};
 }catch{}
 return value;
}
async function call(name,args={},meta){
 if(!args||typeof args!=='object'||Array.isArray(args))throw new Error('工具参数必须为对象');
 if(!tools.some(tool=>tool.name===name))throw new Error('当前插件范围不提供此工具');
 if(globalCanvas)return canvasTools.find(([tool])=>tool.name===name)[1](origin,args,api,meta);
 if(existingAssets){
  if(name==='layerscene_read_workflow'){
   if(Object.keys(args).length)throw new Error('已有素材入口不接受范围覆盖');
   return readWorkflow();
  }
  if(name==='layerscene_start_design'||name==='layerscene_start_assembly'){
   if(Object.keys(args).length!==1||args.confirmed!==true)throw new Error('请明确确认原任务；不接受范围覆盖');
   return name==='layerscene_start_design'?startDesign():startAssembly();
  }
  const delivery=deliveryTools.find(item=>item[0]===name);
  if(delivery){
   const keys=Object.keys(delivery[2]);
   if(Object.keys(args).length!==keys.length||!keys.every(key=>Object.hasOwn(args,key))||keys.includes('confirmed')&&args.confirmed!==true)throw new Error('交付参数或确认无效');
   return delivery[4](args);
  }
  throw new Error('此工程范围仅提供已有素材任务');
 }
 if(name==='layerscene_read_target'){if(Object.keys(args).length)throw new Error('读取入口不接受范围覆盖');return readTarget();}
 if(!['layerscene_submit_text_edit','layerscene_request_state'].includes(name))throw new Error('未知工具');
 const allowed=name==='layerscene_submit_text_edit'?['requestId','text']:['requestId'];
 if(Object.keys(args).some(k=>!allowed.includes(k)))throw new Error('工具不接受范围覆盖或额外操作');
 if(typeof args.requestId!=='string'||!/^[-\w]{1,128}$/.test(args.requestId))throw new Error('需要稳定的原请求标识');
 if(name==='layerscene_request_state')return requestState(args.requestId);
 if(scope.allowSubmit!==true||scope.role!=='component-production')throw new Error('此范围只允许读取；文字候选提交需要组件制作职责及明确许可');
 if(typeof args.text!=='string'||!args.text.trim()||args.text.length>4000)throw new Error('需要 1 至 4000 字的明确文字修改要求');
 try{const original=await requestState(args.requestId);if(original.text!==args.text)throw new Error('原请求标识已用于另一要求；请核对原请求');return original;}catch(error){if(error.status!==404)throw error;}
 const target=await readTarget();
 const value=await api('/api/codex/requests',{requestId:args.requestId,targetThreadId:scope.targetThreadId,text:args.text,context:{projectId:scope.projectId,pageId:scope.pageId,instanceId:scope.instanceId,inputRevision:target.revision,targetSnapshot:target.target}},{'x-layerscene-session':await session()});
 return cleanRequest(value);
}
const panel=await readFile(new URL('./entry.html',import.meta.url),'utf8');
const workbenchPanel=globalCanvas?await readBatchWorkbenchPanel(origin):null;
const verifiedRendererDigests=new Set([
 'cc0cbb5ef7547999e53b42f8258b6834f5e7a1751230212a893d016890418c71:fc7c03182a62363c0126625e147b621bb0bc7dc4fbd1a35e15569c5e1b575f55',
 'cc0cbb5ef7547999e53b42f8258b6834f5e7a1751230212a893d016890418c71:fec49722326d8d371e22c20ad3ffe56be60ab8ef76373c8136e1f51d96edc74c',
 '4d85afb5ee104d3c6a8c9c221e544a2d81969361b88412457f3922710c752481:d8f43de70cfcdf633ec335c02a252db7bda373294ab17caae5abd1b2905d24be',
 'cc0cbb5ef7547999e53b42f8258b6834f5e7a1751230212a893d016890418c71:dccdd3e4e50c44305f16212a0f541186723c416b748ed3027cd5240727a96951',
 'cc0cbb5ef7547999e53b42f8258b6834f5e7a1751230212a893d016890418c71:496e6eb585a7a3bd306985e1a47206327c72e4b93e3d6ce8160d00cf9bb50508',
 'cc0cbb5ef7547999e53b42f8258b6834f5e7a1751230212a893d016890418c71:f424972295c84d67b2ad91112035ae1d6445986c8007471a59a1366710b954dd',
]);
async function panelResource(){
 if(globalCanvas)return readFile(new URL('./confirm-continue.html',import.meta.url),'utf8');
 if(!existingAssets)return panel;
 const view=panel.replace('const workflowMode=false;','const workflowMode=true;').replace("'http://127.0.0.1:4325/'",JSON.stringify(origin.href));
 const source=async name=>{
  const response=await fetch(new URL(name,origin),{redirect:'error',signal:AbortSignal.timeout(2000)});
  if(!response.ok)throw new Error('正式渲染资源不可用');
  return (await response.text()).replace(/\r\n/g,'\n');
 };
 try{
  const [textRenderer,exportPanel]=await Promise.all([source('/text-renderer.js'),source('/export-panel.js')]);
  // 优先核对整屏预览片段。旧版签名覆盖到导出面板入口，包含当时的单图层导出。
  const sha256=value=>createHash('sha256').update(value).digest('hex');
  const textDigest=sha256(textRenderer),start=exportPanel.indexOf('// SVG');
  // 新版整屏预览还依赖 SVG 入口前的进度裁切和图像对齐函数，先验证完整片段再移除模块导入。
  const previewRenderer=['export async function renderLayerPng','export function initExportPanel']
   .map(marker=>exportPanel.indexOf(marker)).filter(end=>end>0)
   .flatMap(end=>[exportPanel.slice(0,end),exportPanel.slice(start,end)])
   .find(code=>verifiedRendererDigests.has(textDigest+':'+sha256(code)))
   ?.replace("import { renderTextMarkup } from './text-renderer.js';",'');
  if(!previewRenderer)return view;
  const rendering=(textRenderer+'\n'+previewRenderer).replace(/^export (?=const |(?:async )?function )/gm,'');
  return view.replace('/* 正式整屏渲染资源 */',()=>rendering);
 }catch{return view;}
}
async function dispatch(method,params={}){
 switch(method){
  case 'initialize':return {protocolVersion:'2024-11-05',capabilities:{tools:{},resources:{}},serverInfo:{name:'layerscene',version:'0.1.36'},
   instructions:'叠境任务的主对话和图片级子代理在只读分析、制作、审核、返修与接续前，先通过原任务取得 workflowSource 或 productionSource，禁止按名称查找或读取个人 Skill。只使用叠境核验的原版本路径与文件摘要，缺失或不符时暂停受影响的操作。'};
  case 'ping':return {};
  case 'tools/list':return {tools};
  case 'tools/call':try{const value=await call(params.name,params.arguments,params._meta);return {content:[{type:'text',text:params.name==='layerscene_delivery_asset'?'已读取冻结原图分段':JSON.stringify(value)}],structuredContent:value};}catch(error){return {isError:true,content:[{type:'text',text:error.message}]};}
  case 'resources/list':{
   const oldPanel={uri:panelUri,name:globalCanvas?'叠境确认并继续':existingAssets?'叠境已有素材交付':'叠境工程入口',mimeType:'text/html;profile=mcp-app'};
   return {resources:globalCanvas?[batchWorkbenchPanel,projectCanvasReusePanel,...(confirmationFixture.length?[oldPanel]:[])]:[oldPanel]};
  }
  case 'resources/read':
   if(workbenchPanel&&params.uri===workbenchPanel.uri)return {contents:[workbenchPanel]};
   if(workbenchPanel&&params.uri===projectCanvasReusePanel.uri)return {contents:[{...workbenchPanel,...projectCanvasReusePanel,
    text:workbenchPanel.text.replace('/* 工程原生面板 */ false','true')}]};
   if(params.uri!==panelUri||globalCanvas&&!confirmationFixture.length)throw new Error('未知资源');
   return {contents:[{uri:panelUri,mimeType:'text/html;profile=mcp-app',text:await panelResource()}]};
  default:throw new Error('不支持此方法');
 }
}
const callIndex=process.argv.indexOf('--call');
if(callIndex>=0){const input=JSON.parse(process.argv[callIndex+1]);try{console.log(JSON.stringify(await call(input.name,input.arguments)));}catch(error){console.error(error.message);process.exitCode=1;}}
else{
 const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
 for await(const line of lines){
  let input;
  try{
   input=JSON.parse(line);
   if(input.id===undefined)continue;
   const result=await dispatch(input.method,input.params);
   const reply=JSON.stringify({jsonrpc:'2.0',id:input.id,result});
   // Windows 运行中的 node.exe 会阻止 CLI 恢复旧缓存。送达受理回执后仅释放本次更新的 stdio 连接。
   if(packaged&&process.platform==='win32'&&input.method==='tools/call'&&input.params.name==='layerscene_apply_update'&&
      result.structuredContent?.phase==='已受理'&&result.structuredContent.operationId===input.params.arguments?.operationId){
    await new Promise(done=>process.stdout.write(reply+'\n',done));
    lines.close();
    process.stdin.destroy();
    break;
   }
   console.log(reply);
  }catch(error){console.log(JSON.stringify({jsonrpc:'2.0',id:input?.id??null,error:{code:-32603,message:error.message}}));}
 }
}
