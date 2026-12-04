import {mkdir,readFile,readdir,writeFile,rename,open,stat,unlink} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {ProjectError} from './project-service.js';
import {cancelledBatchVisualApproval,componentPageItems,visualPageState,visualRequestAlreadyUsedMessage} from './page-state.js';
import {quickVisualUsesFrozenImage} from './visual-preservation.js';
import {componentAnalysisOperation,continuousProductionOperation} from '../../public/editor/business-operation.js';

const clone=value=>structuredClone(value);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const checked=value=>{if(typeof value!=='string'||!/^[a-zA-Z0-9_-]{1,120}$/.test(value))throw new ProjectError('草稿标识无效');return value;};
const terminal=new Set(['submitted','unknown','cancelled','rejected']);
const bindingChanged='工程、聊天归属或绑定代次已变化';
const visualOperation='/api/visual-codex/requests';
const sameInput=(left,right)=>left.path===right.path&&
 isDeepStrictEqual({...left.input,requestId:undefined},{...right.input,requestId:undefined});
const stoppedDiagnostic=new Set(['failed','unknown','cancelled','expired','blocked']);
const originalDiagnostic=value=>{const original=value.preparation?.operation?.operation;return original?.kind==='host-diagnostic'?original:null;};
export function canRecheckVisualPreflight(draft){
 // 旧草稿可能还未保存已通过的检查状态，核对和提交都读取同一诊断记录。
 return draft.operation.path===visualOperation&&!draft.operation.input.context?.autoRepairOf&&!draft.requestId&&
  draft.stage==='ready'&&!!draft.preparation?.automatic&&draft.preparation.status==='blocked'&&
  ['submitting','waiting','pending-native','verified'].includes(originalDiagnostic(draft)?.state);
}
function automaticCheckScope(value,report){
 const scope=report.scopedContext,recovery=report.recovery,batchContexts=report.batchDiagnosticContexts;
 if(!scope||!recovery?.canDiagnose||recovery.renewal||recovery.diagnostic||
    report.checks?.some(check=>['unavailable','denied','blocked'].includes(check.status))||
    report.binding?.id!==value.sourceBasis.binding[value.role])return null;
 const key=digest(batchContexts?batchContexts.map(c=>[c.kind,c.pageId,c.role,c.inputDigest,c.approvalId]):[scope.kind,scope.pageId,scope.role]);
 return {key,context:scope,bindingId:report.binding.id,...(batchContexts?{batchContexts}:{})};
}
const credentials=/^(?:authorization|token|bearer|bearerToken|callbackToken|sessionToken|tokenDigest|tokenDigests|password|apiKey|accessToken|refreshToken)$/i;
const bridgeOperation=path=>/^\/api\/(?:codex|planning-codex|visual-codex|suite-codex|component-codex)\/requests$/.test(path);
export const pendingDraftBusinessPath=path=>bridgeOperation(path)||/^\/api\/projects\/[^/]+\/(?:continuous-analysis|continuous-create|suite-request|advance-assembly|advance-scene-visuals|(?:style|restyle)-page-(?:analysis|create)|batch-components\/(?:analyze|advance)|batch-visual\/advance)$/.test(path);
export function inlineDraftPreflight(draft){
 const {path,input}=draft.operation,context=input.context;
 return (path===visualOperation||draft.inlinePreflight===true)&&pendingDraftBusinessPath(path)&&input.enabled!==false&&
  !input.automatic&&!input.onlyIfUnstarted&&!input.onlyIfReviewUnstarted&&
  !input.expectedBinding&&!input.confirmation?.expectedBinding&&!context?.expectedBinding&&!context?.predecessorTaskId&&!context?.continuationKind&&
  !['page-closeout','component-generation-continue','component-generation-resume'].includes(context?.kind);
}
function draftRole(path){
 return /^\/api\/(?:visual|suite)-codex\/requests$/.test(path)||/\/(?:suite-request|batch-visual\/advance)$/.test(path)?'planning':'editing';
}
function assertNoCredentials(value){if(!value||typeof value!=='object')return;for(const [key,item]of Object.entries(value)){if(credentials.test(key))throw new ProjectError('草稿不能保存连接凭据');assertNoCredentials(item);}}
const draftSaveError=cause=>Object.assign(new ProjectError('草稿保存失败；请保留原输入并核对原请求记录',500),{cause});

// 草稿与工程成果分开持久保存；登记提交后始终核对原请求。
export function createPendingDrafts({service,validate,validateRepairMaterials,validateProductionReservation,freezeHandoff,validateHandoff,preflight=async()=>({ready:true}),dispatch,lookup=async()=>null,prepare,inspectDiagnostic,inspectDraftDiagnostic,retryDiagnostic,renameFile=rename}){
 const locks=new Map(),directory=id=>join(service.directory(id),'.pending-drafts'),file=(id,draftId)=>join(directory(id),checked(draftId)+'.json');
 const validateProduction=value=>continuousProductionOperation(value.operation.path)&&validateProductionReservation?.(value);
 async function project(id){if(!service.projects.has(id))await service.open(id);return service.current(id);}
 async function exclusive(id,action){const prior=locks.get(id)??Promise.resolve(),next=prior.catch(()=>{}).then(action);locks.set(id,next);try{return await next;}finally{if(locks.get(id)===next)locks.delete(id);}}
 async function write(id,value){
  const temp=join(directory(id),randomUUID()+'.tmp'),destination=file(id,value.id),waits=[20,40,80,160,200];
  try{await mkdir(directory(id),{recursive:true});await writeFile(temp,JSON.stringify(value),{mode:0o600});
   for(let attempt=0;;attempt++)try{await renameFile(temp,destination);break;}catch(error){
    if(process.platform!=='win32'||!['EPERM','EACCES','EBUSY'].includes(error.code)||attempt>=waits.length)throw error;
    const target=await stat(destination).catch(()=>null);if(!target?.isFile()||!(target.mode&0o200))throw error;
    // 只重试同一已写入临时文件的原子替换，不重写旧快照或重复派发业务。
    await delay(waits[attempt]);
   }
  }catch(cause){throw draftSaveError(cause);}
 }
 async function read(id,draftId){await project(id);try{const value=JSON.parse(await readFile(file(id,draftId),'utf8'));if(value.projectId!==id||value.id!==draftId)throw new Error('identity');if(!value.requestId){try{const intent=JSON.parse(await readFile(join(directory(id),checked(draftId)+'.intent'),'utf8'));if(!intent.requestId)throw new Error('intent');value.requestId=intent.requestId;value.intent=intent;value.stage='unknown';}catch(error){if(error.code!=='ENOENT')throw error;}}return value;}catch(error){if(error.code==='ENOENT')throw new ProjectError('未找到原草稿',404);if(error instanceof ProjectError)throw error;throw new ProjectError('原草稿记录无法读取，请保留工程并核对本地文件',409);}}
 function basis(p,scope,operation){
  const state=service.conversationState(p.id),body=operation.input;
  const repair=operation.path===visualOperation&&(body.context?.autoRepairOf||body.context?.dialogueBatchRepair);
  const batch=/\/batch-visual\/advance$/.test(operation.path)&&p.batchVisualCreation?.batches.find(b=>b.batchId===body.batchId)?.reviews.find(r=>r.id===body.reviewId);
  const visualInputs=operation.path===visualOperation?[body.context]:(batch?.members??[]).filter(m=>!m.priorRequestId)
   .map(m=>({pageId:m.source.pageId,inputDigest:m.input.digest,approvalId:m.approvalId}));
  return {
  ...(batch?.cancelledAt||operation.path===visualOperation&&cancelledBatchVisualApproval(p,body.context?.approvalId)?{cancelledBatchVisual:true}:{}),
  pages:scope.pageIds.map(id=>{
   const page=p.pages.find(page=>page.id===id),visual=visualInputs.find(item=>item?.pageId===id);
   if(page&&visual){
    const input=visualPageState(p,id).input,approval=p.visualDrafts?.approvals.find(a=>a.id===visual.approvalId);
    if(input?.digest===visual.inputDigest&&approval?.inputDigest===input?.digest&&quickVisualUsesFrozenImage(input,approval)){
     return {id,exists:true,width:page.width,height:page.height,frozenImageSizeMatches:page.width===input.width&&page.height===input.height};
    }
   }
   return {id,exists:!!page,source:page?digest({source:page.source,sourceImage:page.sourceImage,instances:page.instances,versions:p.versions.filter(v=>page.instances.some(i=>i.versionId===v.id))}):null};
  }),
  expiredVisualInputs:visualInputs.filter(input=>input?.inputDigest&&visualPageState(p,input.pageId).input?.digest!==input.inputDigest).map(input=>input.pageId),
  ...(continuousProductionOperation(operation.path)&&body.listDigest===undefined?{formalProductionListDigest:p.stylePages?.creations.find(c=>c.pageId===body.pageId)?.plan?.digest}:{}),
  ...(repair?{repairApproval:digest(p.visualDrafts?.approvals?.find(a=>a.id===body.context.approvalId)??null)}:{
   references:digest(p.referencePlanning?.references??[]),approvals:digest({planning:p.referencePlanning?.approvals??[],visual:p.visualDrafts?.approvals??[],revision:p.componentGeneration?.revisionApprovals??[]})}),
  binding:{project:state.codexProject,generation:state.generation??p.bindingGeneration??0,planning:state.planning?.current?.id??null,editing:state.editing?.current?.id??null}
 };}
 function changes(prior,current){if(current.cancelledBatchVisual)return ['批量任务已取消。'];const values=[];for(const page of current.pages){
  const old=prior.pages.find(p=>p.id===page.id);
  if(!page.exists)values.push(`页面已删除：${page.id}`);
  else if(page.frozenImageSizeMatches===false)values.push(`目标画布尺寸已变化：${page.id}`);
  // 旧草稿保存的是整个页面摘要。当前批准冻结了原图时，源图及输入分别核对。
  else if(page.frozenImageSizeMatches===undefined&&old?.source!==page.source)values.push(`页面来源或版本已变化：${page.id}`);
 }
 if(current.expiredVisualInputs?.length)values.push('批准依据对应的创作输入已变化：'+current.expiredVisualInputs.join('、')+'；请回原功能重新确认范围与预算');
 if(prior.formalProductionListDigest!==undefined&&prior.formalProductionListDigest!==current.formalProductionListDigest)values.push('制作清单已变化，请返回原功能重新审阅范围与预算');
 // 自动修订按原调用冻结的输入和批准核对，兼容旧草稿的全工程摘要。
 if(current.repairApproval===undefined){
  if(prior.references!==current.references)values.push('原图或参考图已变化');
  if(prior.approvals!==current.approvals)values.push('批准依据已变化，请回原功能重新确认范围与预算');
 }else if(prior.repairApproval!==undefined&&prior.repairApproval!==current.repairApproval)values.push('批准依据已变化，请回原功能重新确认范围与预算');
 if(!isDeepStrictEqual(prior.binding,current.binding))values.push(bindingChanged);
 return values;}
 // 只接受聊天准备带来的归属变化，输入、范围、批准与具体版本仍按确认时核对。
 function preparationChanges(prior,current,selected){const changed=changes(prior,{...current,binding:prior.binding});if(selected&&(selected.host!==current.binding.project?.host||selected.projectId!==current.binding.project?.projectId))changed.push('工程的Codex项目已变化');return changed;}
 async function list(id,{includeCancelled=false}={}){await project(id);let names;try{names=await readdir(directory(id));}catch(error){if(error.code==='ENOENT')return {drafts:[]};throw new ProjectError('草稿目录无法读取',500);}const drafts=[];for(const name of names.filter(name=>name.endsWith('.json'))){const value=await read(id,name.slice(0,-5));if(includeCancelled||value.stage!=='cancelled'){try{value.requestRefs=(await requestRefs(id,value.id)).map(ref=>{if(!ref||typeof ref.namespace!=='string'||typeof ref.requestId!=='string')throw new ProjectError('原请求索引记录损坏',409);return {namespace:checked(ref.namespace),requestId:checked(ref.requestId)};});}catch(error){value.requestRefs=null;value.requestRefsError='原请求索引待核对：'+error.message;}drafts.push(value);}}return {drafts:drafts.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))};}
 async function openDraft(id,value,submittingId){
  const matches=(await list(id)).drafts.filter(draft=>draft.id!==submittingId&&!draft.productionHandoff&&sameInput(draft.operation,value.operation));
  const unknown=matches.find(draft=>draft.stage==='unknown');
  if(unknown)return unknown;
  for(const draft of matches.filter(entry=>entry.stage==='submitted')){
   const {request}=await inspectRecord(id,draft.id),requests=request?.requests??[];
   if(requests.some(entry=>entry.status==='unknown')||
      bridgeOperation(draft.operation.path)&&(!requests.length||requests.some(entry=>!['completed','failed','closed'].includes(entry.status))))return draft;
  }
  if(!submittingId){
   const original=matches.find(draft=>!draft.requestId&&!terminal.has(draft.stage)&&
    (value.operation.path===visualOperation||isDeepStrictEqual(draft.scope,value.scope))&&
    !(draft.operation.input.context?.dialogueBatchRepair&&draft.stage==='ready'&&['expired','failed','blocked'].includes(draft.preparation?.status)));
   if(original)return optIn(id,await read(id,original.id),value.inlinePreflight);
  }
 }
 async function optIn(id,draft,enabled){
  if(enabled===true&&!draft.inlinePreflight&&!draft.requestId&&!terminal.has(draft.stage)){
   draft.inlinePreflight=true;
   await write(id,draft);
  }
  return draft;
 }
 async function frozenBatchScope(id,value){
  const {path,input}=value.operation;
  if(!/\/(?:batch-components|batch-visual)\/advance$/.test(path)||!input.reviewId)return null;
  return (await list(id)).drafts.find(draft=>draft.id!==value.id&&
   draft.operation.path===path&&draft.operation.input.batchId===input.batchId&&draft.operation.input.reviewId===input.reviewId&&
   ['ready','preparing','submitted','unknown'].includes(draft.stage)&&
   draft.scope.readyPageIds.length>0&&draft.scope.readyPageIds.length<draft.scope.selectedPageIds.length&&
   isDeepStrictEqual([...draft.scope.selectedPageIds].sort(),[...value.scope.selectedPageIds].sort()));
 }
 async function save(id,input){return exclusive(id,async()=>{
  const p=await project(id),draftId=checked(input.productionIntentId??input.id??randomUUID());
  assertNoCredentials(input);const operation=clone(input.operation);if(!operation||typeof operation.path!=='string'||!operation.input||typeof operation.input!=='object')throw new ProjectError('请保存完整业务输入');
  if(!pendingDraftBusinessPath(operation.path)||(!operation.path.startsWith(`/api/projects/${id}/`)&&!/^\/api\/(?:codex|planning-codex|visual-codex|suite-codex|component-codex)\/requests$/.test(operation.path)))throw new ProjectError('草稿业务不属于当前工程');
  if(operation.input.context?.projectId&&operation.input.context.projectId!==id)throw new ProjectError('草稿请求工程不匹配');
  try{await mkdir(directory(id),{recursive:true});}catch(cause){throw draftSaveError(cause);}
  let prior;
  try{prior=await read(id,draftId);}catch(error){if(error.status!==404)throw error;}
  if(prior){
   if(!!prior.productionHandoff!==!!input.productionIntentId||!isDeepStrictEqual(prior.operation,operation))throw new ProjectError('原草稿身份已用于其他输入，请保存为新草稿',409);
   return {draft:clone(await optIn(id,prior,input.inlinePreflight))};
  }
  const body=operation.input,imported=p.imageImport?.batches.find(b=>b.id===body.batchId),items=imported?.items??componentPageItems(p),review=[...(p.batchComponentProduction?.batches??[]),...(p.batchVisualCreation?.batches??[])].filter(b=>b.batchId===body.batchId).flatMap(b=>b.reviews??[]).find(r=>r.id===body.reviewId),batch=p.sceneAssembly?.batches.find(b=>b.id===body.batchId),creation=p.stylePages?.creations.find(c=>c.id===body.creationId),proposal=p.sceneVisuals?.proposals.find(c=>c.id===body.proposalId);
  const members=body.itemIds?body.itemIds.map(itemId=>({itemId,pageId:items.find(i=>i.id===itemId)?.pageId})):review?.members.filter(m=>!m.priorRequestId).map(m=>({itemId:m.itemId??m.source?.itemId,pageId:m.source?.pageId??m.pageId}))??[];
  const derived=[...new Set([body.pageId,body.context?.pageId,...(body.pageIds??[]),...members.map(m=>m.pageId),batch?.pageId,creation?.pageId,proposal?.pageId].filter(Boolean))];
  const scope=clone(input.scope??{pageIds:derived});scope.pageIds??=derived;scope.pageIds=[...new Set([...scope.pageIds,...derived])];scope.selectedPageIds??=clone(derived.length?derived:scope.pageIds);scope.readyPageIds??=clone(scope.selectedPageIds);scope.members=members;
  for(const key of ['pageIds','selectedPageIds','readyPageIds']){if(!Array.isArray(scope[key])||scope[key].some(v=>typeof v!=='string')||new Set(scope[key]).size!==scope[key].length)throw new ProjectError('草稿页面范围无效');}
  if(scope.readyPageIds.some(id=>!scope.selectedPageIds.includes(id))||scope.selectedPageIds.some(id=>!scope.pageIds.includes(id)))throw new ProjectError('就绪范围必须来自原选页面');
  if(derived.some(id=>!scope.selectedPageIds.includes(id)))throw new ProjectError('草稿范围须保留业务原选成员',409);
  const approvals=[...(input.approvalRefs??[]),body.approvalId,body.context?.approvalId,...(review?.members??[]).map(m=>m.approvalId??m.approval?.id),...(batch?.members??[]).map(m=>m.approvalId)].filter(Boolean);
  const now=new Date().toISOString(),value={schemaVersion:1,id:draftId,projectId:id,operation,scope,role:draftRole(operation.path),approvalRefs:[...new Set(approvals)],sourceBasis:basis(p,scope,operation),stage:'waiting',revision:1,createdAt:now,updatedAt:now,
   ...(input.inlinePreflight===true?{inlinePreflight:true}:{})};
  if(inlineDraftPreflight(value)&&scope.readyPageIds.length===scope.selectedPageIds.length){
   const frozen=await frozenBatchScope(id,value);
   if(frozen){scope.readyPageIds=clone(frozen.scope.readyPageIds);value.batchReadinessId=frozen.batchReadinessId;}
  }
  if(!input.productionIntentId&&inlineDraftPreflight(value)){
   let original;
   try{original=await openDraft(id,value);}catch(error){if(error.status===500)throw draftSaveError(error);throw error;}
   if(original)return {draft:clone(original)};
  }
  if(operation.path===visualOperation&&!body.context?.autoRepairOf&&!body.context?.dialogueBatchRepair){
   const visual=visualPageState(p,body.context?.pageId).input;
   if(visual?.digest===body.context?.inputDigest)await service.globalStyles.checkNewUse(id,visual);
  }
  if(input.productionIntentId){
   if(operation.path==='/api/visual-codex/requests'&&body.requestId&&(await list(id)).drafts.some(draft=>
    draft.operation.path===operation.path&&(draft.requestId===body.requestId||draft.operation.input.requestId===body.requestId)))
    throw new ProjectError(visualRequestAlreadyUsedMessage,409);
   value.productionHandoff=freezeHandoff(p,value);
   value.approvalRefs=value.productionHandoff.approvals.map(approval=>approval.id);
  }
  await write(id,value);return {draft:clone(value)};});}
 async function review(id,draftId,input={}){return exclusive(id,async()=>{
  const value=await read(id,draftId);
  if(terminal.has(value.stage)||value.stage==='preparing'&&value.preparation?.automatic)return {draft:value,changes:[],canStart:false};
  const production=continuousProductionOperation(value.operation.path);
  const check=async()=>{
   const frozen=await frozenBatchScope(id,value);
   const p=await project(id),current=basis(p,value.scope,value.operation),changed=changes(value.sourceBasis,current);
   if(input.readyPageIds){if(!Array.isArray(input.readyPageIds)||input.readyPageIds.some(id=>!value.scope.selectedPageIds.includes(id)))throw new ProjectError('不能扩大原选成员范围',409);value.scope.readyPageIds=[...new Set(input.readyPageIds)];}
   if(input.batchReadinessId!==undefined)value.batchReadinessId=checked(input.batchReadinessId);
   if(frozen&&inlineDraftPreflight(value)&&input.readyPageIds===undefined&&value.scope.readyPageIds.length===value.scope.selectedPageIds.length&&!value.batchReadinessId){
    value.scope.readyPageIds=clone(frozen.scope.readyPageIds);value.batchReadinessId=frozen.batchReadinessId;
   }
   const proof=()=>digest({id,draftId,version:value.revision,basis:current,scope:value.scope,batchReadinessId:value.batchReadinessId,
    frozenReadyPageIds:frozen?.scope.readyPageIds,frozenBatchReadinessId:frozen?.batchReadinessId});
   const reviewedProof=proof(),staleReview=()=>new ProjectError('审阅期间原任务依据已变化，请重新核对后确认',409);
   if(input.confirmed===true&&input.reviewProof!==undefined&&input.reviewProof!==reviewedProof)throw staleReview();
   try{validateHandoff?.(p,value);}catch(error){
    if(!(error instanceof ProjectError))throw error;
    return {draft:clone(value),summary:preparationSummary(p,value),changes:[error.message],canStart:false};
   }
   const missingPage=current.pages.some(page=>!page.exists),productionListChanged=changed.some(text=>text.startsWith('制作清单已变化'));
   const blocked=missingPage||productionListChanged||changed.some(text=>text.startsWith('批准依据'));
   let productionStale=productionListChanged&&!missingPage,productionReplay=false;
   if(production&&!missingPage&&!productionListChanged)try{productionReplay=validateProduction(value)===true;}catch(error){
    if(!(error instanceof ProjectError))throw error;
    productionStale=true;changed.push(...(error.draftChanges??[error.message]));
   }
   if(productionStale)return {draft:clone(value),summary:preparationSummary(p,value),changes:changed,canStart:false,productionStale:true};
   if(input.confirmed===true&&!blocked){
    if(value.preparation){
     const diagnostic=await linkedDiagnostic(id,value);if(diagnostic)updateDiagnostic(value,diagnostic);
     if(input.reviewProof!==undefined&&!isDeepStrictEqual(current,basis(await project(id),value.scope,value.operation)))throw staleReview();
     value.preparation.basis=clone(current);value.preparation.summary=preparationSummary(p,value);value.preparation.status='reviewed';delete value.preparation.message;
    }
    value.sourceBasis=current;value.stage='ready';value.revision++;
    value.updatedAt=new Date().toISOString();await write(id,value);
   }
   return {draft:clone(value),summary:preparationSummary(p,value),changes:changed,canStart:!blocked&&(changed.length===0||input.confirmed===true),reviewProof:input.confirmed===true?proof():reviewedProof,
    ...(changed.length===1&&changed[0]===bindingChanged?{bindingChangedOnly:true}:{}),...(productionReplay?{productionReplay}:{})};
  };
  return input.confirmed===true&&(production||input.reviewProof!==undefined)?service.candidateOperation(id,check):check();
 });}
 async function cancel(id,draftId,automaticVisual){return exclusive(id,async()=>{
  const value=await read(id,draftId);if(['unknown','submitted'].includes(value.stage))throw new ProjectError('原请求已经登记，请核对原请求',409);
  if(automaticVisual){
   const {path,input}=value.operation;
   const single=path===visualOperation&&typeof automaticVisual.requestId==='string'&&input.requestId===automaticVisual.requestId;
   const batch=path.endsWith('/batch-visual/advance')&&typeof automaticVisual.reviewId==='string'&&
    input.batchId===automaticVisual.batchId&&input.reviewId===automaticVisual.reviewId;
   if(automaticVisual.confirmed!==true||!(single||batch)||!value.preparation?.automatic||value.requestId||
     !['preparing','ready','cancelled'].includes(value.stage)||(await requestRefs(id,draftId)).length)
    throw new ProjectError('原检查已变化或生图已经登记，请核对原请求。',409);
  }
  const diagnostic=await linkedDiagnostic(id,value,{settle:false});if(diagnostic)updateDiagnostic(value,diagnostic);
  value.stage='cancelled';value.updatedAt=new Date().toISOString();await write(id,value);return {draft:clone(value)};
 });}
 async function requestRefs(id,draftId){let names;const dir=join(directory(id),checked(draftId)+'.requests');try{names=await readdir(dir);}catch(error){if(error.code==='ENOENT')return [];throw error;}return Promise.all(names.filter(n=>n.endsWith('.json')).map(async name=>JSON.parse(await readFile(join(dir,name),'utf8'))));}
 async function registerRequest(id,draftId,namespace,requestId){
  const value=await read(id,draftId);if(!['unknown','submitted'].includes(value.stage)||!value.requestId)throw new ProjectError('草稿尚未取得派发资格',409);
  const dir=join(directory(id),checked(draftId)+'.requests'),reference={namespace:checked(namespace),requestId:checked(requestId)},destination=join(dir,reference.namespace+'-'+reference.requestId+'.json');
  try{const prior=JSON.parse(await readFile(destination,'utf8'));if(!isDeepStrictEqual(prior,reference))throw new ProjectError('原草稿请求引用不一致，请核对原请求',409);return;}catch(error){if(error.code!=='ENOENT')throw new ProjectError('原草稿请求引用无法核对，请保留原记录',409);}
  await mkdir(dir,{recursive:true});const temp=join(dir,randomUUID()+'.tmp');await writeFile(temp,JSON.stringify(reference),{mode:0o600});await renameFile(temp,destination);
 }
 async function inspect(id,draftId){await resume(id,draftId);return inspectRecord(id,draftId);}
 async function inspectRecord(id,draftId){const value=await read(id,draftId);value.requestRefs=await requestRefs(id,draftId);const request=value.requestId?await lookup(value):null;if(value.stage==='submitted'&&request?.submissionReceipt&&!isDeepStrictEqual(value.submissionReceipt,request.submissionReceipt)){assertNoCredentials(request.submissionReceipt);value.submissionReceipt=clone(request.submissionReceipt);await write(id,value);}return {draft:value,request,...(value.conversationWait?{conversationWait:value.conversationWait,preflight:value.preflight}:{})};}
 async function submit(id,draftId,input={}){return exclusive(id,()=>submitRecord(id,draftId,input));}
 async function submitRecord(id,draftId,input={}){const value=await read(id,draftId);if(value.stage==='cancelled')throw new ProjectError('草稿已取消',409);if(value.requestId)return {...await inspectRecord(id,draftId),reused:true};if(input.confirmed!==true||value.stage!=='ready'||input.revision!==value.revision)throw new ProjectError('请先继续草稿并审阅，再单独点击开始',409);
  const inline=inlineDraftPreflight(value);
  if(inline&&!value.productionHandoff){
   const original=await openDraft(id,value,value.id);
   if(original)return {...await inspectRecord(id,original.id),reused:true};
  }
  if(inline&&!value.batchReadinessId&&value.scope.readyPageIds.length===value.scope.selectedPageIds.length&&await frozenBatchScope(id,value))
   throw new ProjectError('原批次已选定部分就绪页面，请重新审阅本次范围',409);
  const current=basis(await project(id),value.scope,value.operation),changed=changes(value.sourceBasis,current);if(changed.length){const error=new ProjectError('草稿需要重新审阅：'+changed.join('；'),409);error.draftChanges=changed;throw error;}
  if(value.scope.selectedPageIds.length&&!value.scope.readyPageIds.length)throw new ProjectError('请明确选择本次就绪执行范围',409);
  validate?.(value);
  const continuing=input.continueVerifiedPreflight===true;
  if(continuing&&(!canRecheckVisualPreflight(value)||(await requestRefs(id,draftId)).length))
   throw new ProjectError('原检查或草稿状态已变化，请核对原请求。',409);
  if(value.preparation?.status==='blocked'&&!continuing)throw new ProjectError(value.preparation.message??'原草稿需要重新审阅',409);
  const diagnostic=await linkedDiagnostic(id,value)??await checkOriginalDiagnostic(id,value);
  if(continuing&&(!diagnostic||diagnostic.operation.operationId!==originalDiagnostic(value).operationId))
   throw new ProjectError('原只读检查记录已变化，请核对原请求。',409);
  if(diagnostic){
   if(diagnostic.operation.state!=='verified')throw new ProjectError(diagnostic.operation.message??'请先核对原只读诊断',409);
   if(!continuing)updateDiagnostic(value,diagnostic);
  }
  const prepared=await preflight(value,{automatic:input.autoCheckBoundChat===true||!!value.preparation?.automatic});
  if(!prepared.ready){
   const automatic=inline&&input.autoCheckBoundChat===true&&!value.preparation?automaticCheckScope(value,prepared):null;
   if(automatic)return startPreparation(id,value,automatic);
   if(inline){value.revision++;value.updatedAt=new Date().toISOString();await write(id,value);}
   const error=new ProjectError(prepared.message??'请完成连接或聊天准备，返回原功能后单独开始；草稿已保存',409);
   error.conversationWait=prepared.conversationWait;error.preflight=prepared.recovery??{checks:prepared.checks,availability:prepared.availability,message:prepared.message};throw error;
  }
  if(prepared.sharedBinding&&isDeepStrictEqual(value.sourceBasis.binding,prepared.sharedBinding.before))
   value.sourceBasis.binding=prepared.sharedBinding.after;
  const reserve=()=>reserveIntent(id,value),production=continuousProductionOperation(value.operation.path);
  const original=production?await service.candidateOperation(id,reserve):await reserve();
  if(original)return original;
  try{const result=await dispatch(clone(value));value.stage='submitted';if(result?.submissionReceipt){assertNoCredentials(result.submissionReceipt);value.submissionReceipt=clone(result.submissionReceipt);}value.updatedAt=new Date().toISOString();await write(id,value);return {draft:clone(value),result};}catch(error){
   if(error.notDispatched===true&&!(await requestRefs(id,draftId)).length){
    if(inline&&error.conversationWait){
     // 清除本次提交占用。若保存过程被中断，已落盘的未知记录仍会阻止重新派发。
     await unlink(join(directory(id),draftId+'.intent'));
     value.stage='ready';value.revision++;delete value.requestId;delete value.intent;
     value.updatedAt=new Date().toISOString();await write(id,value);
     return {draft:clone(value),error:error.message,notDispatched:true,conversationWait:error.conversationWait,preflight:error.preflight};
    }
    value.stage='rejected';value.message='本地准备失败，业务尚未派发。'+error.message;
    if(error.draftChanges?.length)value.draftChanges=clone(error.draftChanges);
    value.updatedAt=new Date().toISOString();await write(id,value);return {draft:clone(value),error:value.message,notDispatched:true,
     ...(error.conversationWait?{conversationWait:error.conversationWait,preflight:error.preflight}:{})};
   }
   const wait=error.conversationWait?{conversationWait:error.conversationWait,preflight:error.preflight}:null;
   if(wait){assertNoCredentials(wait);Object.assign(value,clone(wait));}
   if(inline&&wait&&error.partialSubmission===true&&(await requestRefs(id,draftId)).length){
    value.stage='submitted';value.message='已提交的请求保留，剩余项可通过预检后按原范围继续。';
    value.updatedAt=new Date().toISOString();await write(id,value);
    return {draft:clone(value),error:error.message,partialSubmission:true,...wait};
   }
   value.message=wait?'本次提交已有登记或结果待核对，请检查原请求与当前受阻项目。':'原请求提交结果待核对，请核对原请求，不会再次派发';
   await write(id,value);return {draft:clone(value),error:value.message,...wait};
  }
 }
 async function reserveIntent(id,value){
  await mkdir(directory(id),{recursive:true});
  const afterChecks=changes(value.sourceBasis,basis(await project(id),value.scope,value.operation));
  if(afterChecks.length){const error=new ProjectError('核对期间草稿依据已变化，请重新审阅：'+afterChecks.join('；'),409);error.draftChanges=afterChecks;throw error;}
  validateHandoff?.(service.current(id),value);
  validateProduction(value);
  value.requestId=value.operation.input.requestId??randomUUID();value.stage='unknown';value.updatedAt=new Date().toISOString();value.intent={registeredAt:value.updatedAt,requestId:value.requestId};
  // 排他文件是跨标签和服务重启后的派发资格；即使登记后中断，也不重投。
  const intentFile=join(directory(id),checked(value.id)+'.intent');
  let claim;try{claim=await open(intentFile,'wx',0o600);await claim.writeFile(JSON.stringify(value.intent));await claim.sync();}catch(error){if(error.code==='EEXIST'){const original=JSON.parse(await readFile(intentFile,'utf8'));value.requestId=original.requestId;value.intent=original;await write(id,value);return {draft:value,reused:true};}throw new ProjectError('草稿提交意图保存失败；业务尚未发送',500);}finally{await claim?.close();}
  await write(id,value);
 }
 function preparationSummary(p,value){
  const body=value.operation.input,approval=[...(p.visualDrafts?.approvals??[]),...(p.componentGeneration?.revisionApprovals??[])].find(a=>a.id===body.context?.approvalId),proposal=p.componentGeneration?.revisionProposals?.find(r=>r.id===approval?.proposalId);
  const list=/\/continuous-create$/.test(value.operation.path)?p.referencePlanning?.versions.find(v=>v.digest===body.listDigest):null,source=list?.basis.references.find(r=>r.id===list.basis.visualBasis.referenceId);
  const budget=value.operation.path==='/api/codex/requests'?{maxCalls:0,scope:'文字与布局修改，比较后采用候选'}:componentAnalysisOperation(value.operation.path)?{maxCalls:0,scope:'组件与普通文字分析，形成可修订清单'}:list?{maxCalls:body.maxCalls,componentIds:clone(body.componentIds),memberBudgets:clone(body.memberBudgets??[]),route:body.route??'transparent-first-v3',stopCondition:body.stopCondition,source:clone(source),members:clone(list.rows.filter(row=>body.componentIds?.includes(row.id)))}:approval?{maxCalls:approval.maxCalls,scope:approval.scope,stopCondition:approval.stopCondition,...(proposal?{instanceId:proposal.instanceId,instanceName:proposal.targetSnapshot.name,sourceVersionId:proposal.assetVersion.id,sourceVersionNumber:proposal.versionNumber}:{})}:clone(body.budget??body.approval??{approvalRefs:value.approvalRefs});
  return {projectId:p.id,projectName:p.name,codexProject:clone(service.conversationState(p.id).codexProject),role:value.role==='planning'?'界面设计':'组件制作',input:clone(body),scope:clone(value.scope),budget,...(value.productionHandoff?{productionHandoff:clone(value.productionHandoff)}:{})};
 }
 async function prepareStart(id,draftId,input={}){return exclusive(id,async()=>{
  const value=await read(id,draftId);
  if(value.requestId)return {...await inspectRecord(id,draftId),reused:true};
  if(value.preparation&&!(value.stage==='ready'&&value.preparation.status==='reviewed'))return resumeRecord(id,draftId);
  if(input.confirmed!==true||value.stage!=='ready'||input.revision!==value.revision)throw new ProjectError('请核对任务摘要后明确准备聊天并开始',409);
  return startPreparation(id,value);
 });}
 async function startPreparation(id,value,automatic){
  const p=await project(id),changed=changes(value.sourceBasis,basis(p,value.scope,value.operation));if(changed.length)throw new ProjectError('原任务需要重新审阅：'+changed.join('；'),409);
  validate?.(value);validateProduction(value);
  value.stage='preparing';value.preparation={...value.preparation,authorizedAt:new Date().toISOString(),operationId:'draft-'+value.id+'-revision-'+value.revision,summary:preparationSummary(p,value),basis:clone(value.sourceBasis),status:'preparing'};
  delete value.preparation.message;
  if(automatic)value.preparation.automatic={...automatic,checkedScopes:[automatic.key]};
  await write(id,value);
  return resumeRecord(id,value.id);
 }
 async function retryPreflight(id,draftId,input={},afterRetire){return exclusive(id,async()=>{
  const value=await read(id,draftId),automatic=value.preparation?.automatic;
  if(input.confirmed!==true||!automatic||value.operation.path!==visualOperation||value.requestId||
    !['preparing','ready'].includes(value.stage)||(await requestRefs(id,draftId)).length)throw new ProjectError('原生图已登记或草稿条件已有变化，请核对原请求。',409);
  const original=originalDiagnostic(value);
  if(!original||original.operationId!==input.diagnosticId)return inspectRecord(id,draftId);
  const current=basis(await project(id),value.scope,value.operation),changed=changes(value.sourceBasis,current);
  if(changed.length)throw new ProjectError('原草稿需要重新审阅：'+changed.join('；'),409);
  validate?.(value,{allowPreflightFailure:!!afterRetire});
  if(value.operation.input.context?.autoRepairOf)await validateRepairMaterials?.(id,value.operation.input.context);
  if(!await retryDiagnostic?.(id,original.operationId,{retire:true}))throw new ProjectError('检查已被领取或状态待核对，请查看原检查进度。',409);
  await afterRetire?.(value);
  value.revision++;
  delete value.preparation.operation;
  return startPreparation(id,value,automatic);
 });}
 async function blockPreparation(id,value,error){
  value.stage='ready';value.preparation.status='blocked';value.preparation.message=error.message;await write(id,value);
  return inspectRecord(id,value.id);
 }
 async function checkOriginalDiagnostic(id,value){
  const original=originalDiagnostic(value);
  if(!original)return null;
  const {operationId}=original;
  if(!operationId)throw new ProjectError('无法核对原只读诊断',409);
  const result=await inspectDiagnostic?.(id,operationId);
  if(result?.operation?.operationId!==operationId)throw new ProjectError('无法核对原只读诊断',409);
  return result;
 }
 async function linkedDiagnostic(id,value,options){
  const intent=value.preparation?.operationId;
  return intent?await inspectDraftDiagnostic?.(id,value.role,intent,options):null;
 }
 function updateDiagnostic(value,result){
  Object.assign(value.preparation,{operation:result,status:result.operation.state,message:result.operation.message});
 }
 async function awaitDiagnostic(id,value,result,message=result.operation.message??'原只读诊断已登记，等待核对提交结果'){
  const stage=stoppedDiagnostic.has(result.operation.state)?'ready':'preparing';
  if(value.stage!==stage||value.preparation.status!==result.operation.state||value.preparation.message!==message||!isDeepStrictEqual(value.preparation.operation,result)){
   value.stage=stage;updateDiagnostic(value,result);
   value.preparation.message=message;
   await write(id,value);
  }
  return inspectRecord(id,value.id);
 }
 async function submitPrepared(id,value){
  try{return await submitRecord(id,value.id,{confirmed:true,revision:value.revision});}
  catch(error){
   if(value.preparation.automatic&&(error.conversationWait||error.draftChanges?.length))return blockPreparation(id,value,error);
   if(!continuousProductionOperation(value.operation.path)||!error.draftChanges?.length)throw error;
   return blockPreparation(id,value,error);
  }
 }
 async function retainReadableDiagnostic(id,value){
  let exact;
  try{exact=await linkedDiagnostic(id,value,{settle:false});}catch{
   const message='无法读取原只读诊断记录，草稿已保留，核对期间不会重复发起诊断。';
   if(value.preparation.message!==message){value.preparation.message=message;await write(id,value);}
  }
  if(!exact)return inspectRecord(id,value.id);
  return awaitDiagnostic(id,value,exact);
 }
 async function resumeRecord(id,draftId){
  const value=await read(id,draftId),prepared=value.preparation?.status==='prepared'&&value.stage==='ready';
  if(!value.preparation||value.requestId||(!prepared&&value.stage!=='preparing'))return inspectRecord(id,draftId);
  try{validate?.(value);validateProduction(value);}catch(error){
   if(!(error instanceof ProjectError))throw error;
   return blockPreparation(id,value,error);
  }
  const current=basis(await project(id),value.scope,value.operation),selected=value.preparation.summary.codexProject,changed=preparationChanges(value.preparation.basis,current,selected);
  const automatic=value.preparation.automatic;
  if(automatic&&!isDeepStrictEqual(current.binding,value.preparation.basis.binding))changed.push(bindingChanged);
  if(changed.length){
   const error=new ProjectError('原任务依据已变化，请返回审阅：'+[...new Set(changed)].join('；'),409);
   if(automatic)return blockPreparation(id,value,error);
   value.preparation.status='blocked';value.preparation.message=error.message;await write(id,value);return inspectRecord(id,draftId);
  }
  let linked;
  try{linked=await linkedDiagnostic(id,value);}
  catch{return retainReadableDiagnostic(id,value);}
  let diagnostic=linked??await checkOriginalDiagnostic(id,value);
  const original=diagnostic?.operation,verified=original?.state==='verified';
  // 新授权已先于探针保存，重开可按同一意图继续；已有探针始终只核对原记录。
  const remediate=value.preparation.status==='preparing'&&!linked;
  const retryUnsent=remediate&&['failed','cancelled'].includes(original?.state)&&
   (original.wakeOutcome?.status==='unavailable'||original.deliveryOutcome==='not-sent');
  if(diagnostic&&!verified&&!retryUnsent)return awaitDiagnostic(id,value,diagnostic);
  if(prepared)return submitPrepared(id,value);
  let ready=await preflight(value,{automatic:!!automatic});
  try{validateProduction(value);}catch(error){if(!(error instanceof ProjectError))throw error;return blockPreparation(id,value,error);}
  const afterPreflight=basis(await project(id),value.scope,value.operation),changedAfterPreflight=preparationChanges(value.preparation.basis,afterPreflight,selected);
  if(changedAfterPreflight.length){value.preparation.status='blocked';value.preparation.message='原任务依据已变化，请返回审阅：'+changedAfterPreflight.join('；');await write(id,value);return inspectRecord(id,draftId);}
  if(retryUnsent&&ready.ready)return awaitDiagnostic(id,value,diagnostic);
  if(automatic&&!ready.ready){
   const next=automaticCheckScope(value,ready);
   if(!next||next.key!==automatic.key&&automatic.checkedScopes.includes(next.key)||diagnostic&&next.key===automatic.key){
    const specific=ready.checks?.find(check=>['unavailable','denied','blocked'].includes(check.status));
    const unresolved=ready.checks?.find(check=>!check.ready&&(check.detail||check.message));
    const detail=unresolved?.detail??unresolved?.message;
    const message=specific?.detail??specific?.message??(diagnostic?'主聊天检查已结束，仍有任务所需的能力未通过。'+(detail?` ${detail}`:''):ready.message);
    if(verified)updateDiagnostic(value,diagnostic);
    return blockPreparation(id,value,new ProjectError(message??'主聊天检查未通过，任务尚未提交。',409));
   }
   if(next.key!==automatic.key){
    value.preparation.automatic={...next,checkedScopes:[...automatic.checkedScopes,next.key]};
    value.preparation.operationId=`draft-${value.id}-revision-${value.revision}-scope-${automatic.checkedScopes.length+1}`;
    delete value.preparation.operation;
    value.preparation.status='preparing';
    await write(id,value);
    diagnostic=null;
   }
  }
  if(!ready.ready&&(!diagnostic||remediate)){
   let result;
   try{result=await prepare?.(clone(value));}
   catch(error){
    try{result=await linkedDiagnostic(id,value);}
    catch{return retainReadableDiagnostic(id,value);}
    if(!result)return blockPreparation(id,value,error);
    return awaitDiagnostic(id,value,result);
   }
   if(result?.diagnosticBlocked)return blockPreparation(id,value,result);
   if(result?.operation?.kind==='host-diagnostic'){
    if(diagnostic&&(result.operation.operationId===original.operationId||retryUnsent&&result.operation.state==='verified'))
     return awaitDiagnostic(id,value,diagnostic,retryUnsent?undefined:ready.message);
    diagnostic=result;
    if(result.operation.state!=='verified')return awaitDiagnostic(id,value,result);
   }else if(diagnostic)return awaitDiagnostic(id,value,diagnostic,ready.message);
   value.preparation.operation=result;
   value.preparation.status=result?.operation?.state??'waiting';
   value.preparation.message=result?.message??result?.operation?.message??ready.message??'等待聊天准备与核验';
   await write(id,value);ready=await preflight(value,{automatic:!!automatic});if(!ready.ready)return inspectRecord(id,draftId);
  }
  if(!ready.ready)return awaitDiagnostic(id,value,diagnostic,ready.message);
  if(diagnostic)updateDiagnostic(value,diagnostic);
  const latest=basis(await project(id),value.scope,value.operation),latestChanges=preparationChanges(value.preparation.basis,latest,selected);
  if(latestChanges.length){value.preparation.status='blocked';value.preparation.message='聊天准备期间原任务依据已变化，请返回审阅：'+latestChanges.join('；');await write(id,value);return inspectRecord(id,draftId);}
  try{validateProduction(value);}catch(error){if(!(error instanceof ProjectError))throw error;return blockPreparation(id,value,error);}
  value.sourceBasis=latest;value.stage='ready';value.preparation.status='prepared';value.revision++;await write(id,value);
  return submitPrepared(id,value);
 }
 async function resume(id,draftId){return exclusive(id,()=>resumeRecord(id,draftId));}
 async function readForPreflight(id,draftId){
  const draft=await read(id,draftId);
  if(draft.stage==='cancelled')throw new ProjectError('原草稿已取消，请在当前功能重新确认。',409);
  return draft;
 }
 return {list,save,read,review,cancel:(id,draftId)=>cancel(id,draftId),stopVisualPreflight:cancel,inspect,submit,prepareStart,retryPreflight,resume,registerRequest,readForPreflight};
}
