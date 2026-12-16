import {createHash} from 'node:crypto';
import {lstat,mkdir,writeFile} from 'node:fs/promises';
import {basename,dirname,extname,join,relative} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {imageLimit,readSource,sourceDirectory,textLimit,validId} from './canvas-sources.js';
import {pngSize} from './png.js';
import {listReview} from './batch-workbench-list-review.js';
import {latestQualified,ledgerVersion,regressed} from './component-auto-sync.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const samePath=(left,right)=>typeof left==='string'&&typeof right==='string'&&relative(left,right)==='';
const columns={id:'组件编号',name:'组件名称',description:'组件描述',outputType:'输出类型',englishName:'组件英文名'};
const keys=['listEntryId','approvalId'];
const hasFile=path=>lstat(path).then(info=>info.isFile(),error=>{if(error.code==='ENOENT')return false;throw error;});
const skillId=index=>'C'+String(index+1).padStart(2,'0');
const header='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n';
const markdownCell=value=>value.replaceAll('|','\\|');
const frozenList=scope=>header+scope.members.map(({row},index)=>
 '| '+[skillId(index),row.name,row.description,row.outputType,row.englishName].map(markdownCell).join(' | ')+' |\n').join('');
const listPath=request=>join(request.inputDirectory,'component-list.md');
const evidence=request=>`叠境批次工作台组件制作确认 ${request.approvalId} SHA-256 ${sha(JSON.stringify(request.scope))}`;
export {frozenList,evidence,listPath};
const skillArguments={
 'defer-infrastructure':['component_id','phase','attempt_id','kind','observed_error'],
 timeout:['component_id','phase','attempt_id','elapsed_seconds'],
 advance:['retry_check','seen_sha256'],resume:['circuit_reset_reason'],
 accept:['component_id','phase','attempt_id','result_json_path','expected_result_fingerprint','expected_image_sha256','forwarded','seen_sha256'],
 commit:['component_id','phase','attempt_id','review_note'],
 reject:['component_id','phase','attempt_id','candidate_sha256','reason','review']
};

const isReusable=(member,asset)=>asset.kind==='qualified'&&!member.decisions.some(decision=>
 decision.artifactId===asset.id&&decision.verdict==='reject');
function reusableAsset(member){
 const qualified=member.artifacts.filter(asset=>isReusable(member,asset));
 return member.adopted??(qualified.length===1?qualified[0]:null);
}
function reviewRecord(asset,verdict,note){
 return {artifactId:asset.id,componentId:asset.componentId,listEntryId:asset.listEntryId,verdict,note,actor:'user',
  reviewedAt:new Date().toISOString(),sourceVersionId:asset.sourceVersionId,listSha256:asset.listSha256,
  pngSha256:asset.sha256,requestId:asset.requestId,attemptId:asset.attemptId,originalRecord:asset.recordPath};
}

export function createBatchWorkbenchComponentAssets(service,workbench,resume,production){
 const error=(message,status=409)=>service.editError(message,status);
 const verified=new Map();
 const stored=batch=>batch.componentProduction??{requests:[],reviews:[]};
 const requestFor=(record,input)=>stored(record).requests.find(request=>keys.every(key=>request[key]===input[key]));
 const reference=(batch,request)=>({batchId:batch.id,kind:'component-production',listEntryId:request.listEntryId,approvalId:request.approvalId});
 const selectedList=(record,input)=>record.resume?.entries.find(entry=>entry.kind==='list'&&entry.id===input.listEntryId);
 const currentRecord=(record,entry)=>record.resume?.lists[`${entry.itemId}:${entry.basisId??'original'}`]===entry.id&&
  (record.resume.visuals[entry.itemId]??null)===entry.basisId;

 async function enqueue(record,input,projectTarget){
  const entry=selectedList(record,input),scope=entry?.review?.approval;
  if(scope?.id!==input.approvalId||!['reuse','production'].includes(scope.intent)||!currentRecord(record,entry))
   throw error('只有当前图版已确认的组件制作范围可以继续。');
  if(requestFor(record,input))return false;
  const endAt=scope.endAt??'components';
  if(scope.observationVersion!==(entry.review.version??0)-1)
   throw error('组件观察已有修订，请重新核对制作范围。');
  const directories=scope.intent==='reuse'?{}:{
   outputDirectory:join(record.workingDirectory,`${basename(scope.sourcePath,extname(scope.sourcePath))}切图-${scope.id}`),
   inputDirectory:join(dirname(record.recordPath),'component-inputs',scope.id)};
  if(scope.intent==='reuse')await reuseAssets(record,entry,scope.componentIds,scope.assets);
  (record.componentProduction??=stored(record)).requests.push({listEntryId:entry.id,approvalId:scope.id,itemId:entry.itemId,
   scope,endAt,...directories,...(projectTarget?{projectTarget}:{}),queuedAt:new Date().toISOString()});
  return true;
 }

 async function dispatch(id,input){
  if(!keys.every(key=>validId(input?.[key])))throw error('请选择已确认的组件制作范围。',400);
  const state=await resume.read(id);
  const inspected=state.entries.find(entry=>entry.id===input.listEntryId);
  if(inspected?.status!=='confirmed'||inspected.review?.approval?.id!==input.approvalId)
   throw error('图版、清单或制作确认有变化，请核对当前范围。');
  const batch=await workbench.updateWorkflow(id,record=>enqueue(record,input));
  return {dispatch:reference(batch,requestFor(batch,input))};
 }

 async function claim(id,input){
  let mayStart=false;
  const batch=await workbench.updateWorkflow(id,async record=>{
   const request=requestFor(record,input);
   if(!request)throw error('找不到右侧已提交的原组件制作请求。',404);
   if(request.projectTarget){
    const original=record.chatExecution?.find(entry=>entry.requestId===input.requestId&&entry.approvalId===request.approvalId&&
     entry.listEntryId===request.listEntryId);
    if(!original?.startedAt||['failed','rejected'].includes(original.status)||
     typeof input.authorization!=='string'||original.authorizationHash!==sha(input.authorization))
     throw error('请从收到工程画布确认的原请求领取复用。',403);
   }
   if(request.claimedAt)return false;
   if(!await executionGrant(record,input.approvalId,input.listEntryId))
    throw error('当前图版或清单已切换，请核对原制作请求。');
   if(request.scope.intent==='reuse'){
    const assets=await reuseAssets(record,selectedList(record,input),request.scope.componentIds,request.scope.assets);
    for(const {member,asset} of assets)
     if(member.adopted?.id!==asset.id)stored(record).reviews.push(reviewRecord(asset,'adopt','按已确认范围复用原审核通过的 PNG。'));
    request.reused=request.scope.assets;
   }
   request.claimedAt=new Date().toISOString();
   return mayStart=true;
  });
  const request=requestFor(batch,input);
  if(request.scope.intent==='reuse')return {request,scope:request.scope,mayStart,reused:request.reused};
  const verified=await pageView(batch,{...selectedList(batch,input),review:listReview(selectedList(batch,input)),status:'confirmed'});
  const reusable=verified.members.filter(member=>request.scope.componentIds.includes(member.id)).flatMap(member=>
   member.artifacts.filter(asset=>isReusable(member,asset)));
  return {request,scope:request.scope,mayStart,reusable};
 }

 async function activeAuthority(request){
  if(request.scope.intent==='reuse')return null;
  const {scope,outputDirectory}=request;
  if(!await hasFile(join(outputDirectory,'two-stage-contract.json'))){
   if(request.contractSha256||verified.has(scope.id))throw error('原制作目录暂不可用，请恢复后核对。');
   return null;
  }
  const authority=await production.readAuthority(outputDirectory,undefined,scope);
  const {confirmation,summary,members}=authority;
  if(request.contractSha256&&request.contractSha256!==authority.contractSha256||
   !samePath(authority.sourcePath,scope.sourcePath)||authority.sourceSha256!==scope.sourceSha256||
   !samePath(authority.listPath,listPath(request))||authority.listSha256!==sha(frozenList(scope))||scope.listVersion!==authority.listVersion||
   confirmation.confirmation_id!==scope.id||confirmation.evidence_ref!==evidence(request)||
   confirmation.entries.length!==1||authority.route!==scope.routingPolicy||summary.call_limit!==scope.callLimit||
   (summary.infrastructure_failure_limit??null)!==(scope.stopConditions?.includes('five-consecutive-infrastructure-failures')?5:null)||
   !isDeepStrictEqual(summary.phase_call_limits,scope.phaseCallLimits)||members.length!==scope.members.length||
   members.some(({row,position},index)=>Object.entries(columns).some(([field,column])=>
    row[column]!== (field==='id'?skillId(index):scope.members[index].row[field]))||
    !isDeepStrictEqual(position?.referenceBBox,scope.members[index].observation.referenceBBox)))
   throw error('原 skill 契约与右侧确认的图版、清单、成员或调用额度不一致。');
  const previous=verified.get(scope.id);
  if(previous&&(previous.contractSha256!==authority.contractSha256||regressed(previous,authority)))
   throw error('原调用或审核记录出现回退，请核对制作目录。');
  verified.set(scope.id,authority);
  return authority;
 }

 function workflows(id,input,action){
  let step;
  return workbench.updateWorkflow(id,async record=>{
   const request=requestFor(record,input);
   if(!request?.claimedAt)throw error('请先领取右侧已确认的原组件制作请求。',404);
   if(request.scope.intent==='reuse')throw error('本次确认仅复用已审核的 PNG，调用额度为 0。');
   const {scope,inputDirectory,outputDirectory}=request;
   const authority=await activeAuthority(request);
   const entry=selectedList(record,input);
   const current=entry&&currentRecord(record,entry)&&entry.review.approval?.id===request.approvalId;
   const operation={scope,outputDirectory,frozenListPath:listPath(request),...(input.coordinator?{coordinator:input.coordinator}:{})};
   if(action==='initialize'){
    if(authority){step={initialized:true};return false;}
    if(!current||entry.review.version!==scope.observationVersion+1)throw error('原确认对应的清单或观察已更换。');
    if(sha(await readSource(service,scope.listPath,textLimit))!==scope.listSha256)
     throw error('确认时的五列清单字节已变化。');
    const specs=new Map(Array.isArray(input.specs)?input.specs.map(spec=>[spec?.componentId,spec]):[]);
    if(specs.size!==scope.members.length||input.specs.length!==specs.size||scope.members.some(({row})=>!specs.has(row.id)))
     throw error('请按确认范围逐件提供实际观察的原 skill 视觉规格。',400);
    const content=frozenList(scope);
    await mkdir(join(inputDirectory,'returns'),{recursive:true});
    if(!samePath(await sourceDirectory(service,inputDirectory),inputDirectory))
     throw error('制作冻结输入目录位置已变化。');
    await writeFile(operation.frozenListPath,content,{flag:'wx'}).catch(err=>{if(err.code!=='EEXIST')throw err;});
    if(sha(await readSource(service,operation.frozenListPath,textLimit,inputDirectory))!==sha(content))
     throw error('制作冻结清单字节已变化。');
    step=await production.workbenchOperation(action,{...operation,frozenListSha256:sha(content),specs:Object.fromEntries(specs),
     confirmedAt:Math.floor(Date.parse(scope.confirmedAt)/1000),evidence:evidence(request)});
    request.contractSha256=(await activeAuthority(request)).contractSha256;
    return true;
   }
   if(!authority)throw error('请先按冻结确认初始化原 skill 契约。',404);
   if(action==='advance'&&!await executionGrant(record,input.approvalId,input.listEntryId))
    throw error('该授权已被后续版本替换，仍可核对原在途结果。');
   const args={...input.arguments};
   if(Object.keys(args).some(key=>!skillArguments[action].includes(key)))throw error('请提供原制作事务对应的参数。',400);
   if(args.component_id){
    const index=scope.componentIds.indexOf(args.component_id);
    if(index===-1)throw error('该组件不在原授权范围。');
    args.component_id=skillId(index);
   }
   if(action==='commit'&&stored(record).reviews.some(review=>review.requestId===request.approvalId&&
    review.attemptId===args.attempt_id&&review.verdict==='reject'))
    throw error('用户已退回此候选，请沿同一 attempt 提交真实缺陷审核。');
   step=await production.workbenchOperation(action,{...operation,arguments:args});
   const stageId=step.prepared?.component_id??step.component_id;
   if(stageId)step.componentId=scope.componentIds.find((_,index)=>skillId(index)===stageId);
   return false;
  }).then(batch=>({request:requestFor(batch,input),step}));
 }

 async function archives(entry){
  if(!entry.evidence)return null;
  const {provenance}=entry;
  if(!provenance?.confirmation||entry.proofStatus==='changed')
   throw error(entry.reason??'原组件制作的图版、清单和确认凭据待核对。');
  const outputDirectory=await sourceDirectory(service,entry.evidence.outputDirectory);
  const materialsRoot=await sourceDirectory(service,entry.evidence.materialsRoot??dirname(entry.artifact.path));
  const authority=await production.readAuthority(outputDirectory,materialsRoot,
   provenance.verificationWorkflow?{workflow:provenance.verificationWorkflow}:undefined);
  if(authority.contractSha256!==provenance.contractSha256||authority.sourceSha256!==entry.basis.sha256||
   !samePath(authority.sourcePath,provenance.sourcePath)||authority.listVersion!==entry.review.listVersion||
   authority.listSha256!==provenance.productionListSha256||!authority.confirmation.entries.some(item=>
    item.revision===authority.listVersion&&samePath(item.component_list_path,entry.artifact.path)&&item.component_list_sha256===entry.artifact.sha256))
   throw error('原组件契约与所选清单的登记凭据待核对。');
  const componentIds=authority.members.map(({row})=>entry.rows.find(value=>
   Object.entries(columns).every(([field,column])=>field==='id'||value[field]===row[column]))?.id);
  if(componentIds.some(id=>!id)||new Set(componentIds).size!==componentIds.length)
   throw error('原组件任务与五列清单的制作成员待核对。');
  return {authority,componentIds,outputDirectory,materialsRoot,requestId:sha(JSON.stringify([entry.id,authority.contractSha256]))};
 }

 function assetView(batchId,entry,run,componentId,item){
  const id=sha(JSON.stringify([run.requestId,componentId,item.kind,item.phase,item.attemptId,item.sha256,item.path]));
  return {...item,id,componentId,itemId:entry.itemId,listEntryId:entry.id,
   listVersion:entry.review.listVersion,listSha256:entry.artifact.sha256,sourceVersionId:entry.basisId??entry.original.id,
   sourceSha256:entry.basis.sha256,requestId:run.requestId,approvalId:run.request?.approvalId??null,
   contractSha256:run.authority.contractSha256,contractPath:join(run.outputDirectory,'two-stage-contract.json'),
   originalConfirmationId:run.authority.confirmation.confirmation_id,
   imageUrl:`/api/batch-workbench/${batchId}/production/${entry.id}/image/${id}`,materialsRoot:run.materialsRoot??run.outputDirectory};
 }

 async function pageView(batch,entry,name){
  const record=stored(batch),approval=entry.review.approval;
  const requests=record.requests.filter(value=>value.listEntryId===entry.id);
  const request=requests.find(value=>value.approvalId===approval?.id);
  const issues=[];
  const archive=await archives(entry).catch(cause=>{if(!cause.status)throw cause;issues.push(cause.message);return null;});
  const live=await Promise.all(requests.map(async value=>{
   const authority=await activeAuthority(value).catch(cause=>{if(!cause.status)throw cause;issues.push(cause.message);return null;});
   return authority&&{authority,componentIds:value.scope.componentIds,requestId:value.approvalId,
    outputDirectory:value.outputDirectory,request:value};
  }));
  const runs=[archive,...live].filter(Boolean);
  const authority=runs.find(value=>value.request===request&&request)?.authority;
  const firstFailure=request?.scope.attemptPolicy==='stop-on-first-failure'&&authority?.members.some(member=>
   member.assets.some(asset=>asset.kind==='rejected'));
  const members=entry.rows.map(row=>{
   const inScope=approval?.intent==='production'&&approval.componentIds.includes(row.id);
   const history=runs.flatMap(run=>{
    const component=run.authority.members[run.componentIds.indexOf(row.id)];
    return component?[{run,component}]:[];
   });
   const artifacts=history.flatMap(({run,component})=>component.assets.map(asset=>assetView(batch.id,entry,run,row.id,asset)));
   const stages=history.flatMap(({run,component})=>component.stages.map(stage=>({...stage,requestId:run.requestId})));
   const latest=stages.at(-1),recorded=record.reviews.filter(review=>artifacts.some(asset=>asset.id===review.artifactId));
   const decisions=artifacts.map(asset=>recorded.findLast(decision=>decision.artifactId===asset.id)).filter(Boolean);
   const adoptedReview=recorded.findLast(review=>review.verdict==='adopt'&&decisions.includes(review));
   const adopted=adoptedReview?{...artifacts.find(asset=>asset.id===adoptedReview.artifactId),review:adoptedReview}:null;
   const pending=artifacts.some(asset=>['qualified','candidate'].includes(asset.kind)&&
    !decisions.some(decision=>decision.artifactId===asset.id));
   let status='missing',reason=latest?.reason??history.at(-1)?.component.reason??null;
   if(approval?.intent==='production')status=inScope?(request?'queued':'authorized'):'out-of-scope';
   if(issues.length&&!artifacts.length){status='unverified';reason=issues.at(-1);}
   if(firstFailure&&inScope&&!latest){status='missing';reason='本次制作已在首次实际失败处停止。';}
   if(['call_reserved','dispatched'].includes(latest?.status)){status='in-flight';reason='沿原调用核对归属或读取同一返回。';}
   if(artifacts.some(asset=>asset.kind==='rejected')||['rejected_content','failed_max_attempts','deferred_timeout','artifact_missing'].includes(latest?.status)||
    latest?.status.startsWith('blocked_')||decisions.some(decision=>decision.verdict==='reject')){
    status='failed';
    reason=recorded.findLast(review=>review.verdict==='reject')?.note??reason??artifacts.findLast(asset=>asset.kind==='rejected')?.reason;
   }
   if(latest&&authority?.summary.blocked?.some(item=>item.state==='blocked_infrastructure'&&item.attempt_id===latest.attemptId)){
    status='unverified';reason='基础设施异常，已暂跳过该组件，保留原调用待核对。';
   }
   if(pending)status='pending-review';
   if(adopted)status='adopted';
   if(entry.status!=='confirmed'){status='unverified';reason=entry.reason;}
   const verifiedMember={...row,status,reason,stages,artifacts,decisions,adopted:entry.status==='confirmed'?adopted:null,
    observation:entry.review.observations.find(item=>item.componentId===row.id)??null};
   return {...verifiedMember,reusable:entry.status==='confirmed'&&!!reusableAsset(verifiedMember)};
  });
  const adopted=members.filter(member=>member.adopted);
  const execution=batch.chatExecution?.find(value=>value.kind==='component-production'&&value.approvalId===approval?.id);
  return {itemId:entry.itemId,name,listEntryId:entry.id,basisId:entry.basisId,source:entry.basis,
   sourceVersionId:entry.basisId??entry.original.id,list:entry.artifact,listVersion:entry.review.listVersion,
   sourceImageUrl:`/api/batch-workbench/${batch.id}/${entry.basisId?`resume/${entry.basisId}`:`sources/${entry.original.id}`}/image`,
   approval,request:request??null,issues,members,endAt:request?.endAt??'components',
   ...(execution?{execution:{status:execution.status,requestId:execution.requestId,reason:execution.reason}}:{}),
   ordinaryTexts:entry.review.ordinaryTexts,
   requiredReady:members.length>0&&adopted.length===members.length,
   componentDeliveryComplete:['reuse','production'].includes(approval?.intent)?approval.componentIds.every(id=>adopted.some(member=>member.id===id)):
    members.length>0&&adopted.length===members.length,
   originalCalls:authority?{reserved:authority.summary.reserved_calls,actual:authority.summary.actual_calls,
    consecutiveInfrastructureFailures:authority.summary.consecutive_infrastructure_failures,
    infrastructureFailureLimit:authority.summary.infrastructure_failure_limit,receipts:authority.summary.call_evidence.recorded_return_receipts,
    nextComponentId:request.scope.componentIds.find((_,index)=>skillId(index)===authority.summary.next?.component_id)??null,
    nextPhase:authority.summary.next?.phase??null,
    skippedComponentIds:request.scope.componentIds.filter((_,index)=>authority.summary.blocked?.some(item=>
     item.state==='blocked_infrastructure'&&item.component_id===skillId(index))),
    latestQualified:latestQualified(members.map(member=>({...member,
     artifacts:member.artifacts.filter(asset=>asset.requestId===request.approvalId)}))),
    limit:authority.summary.call_limit,nextAction:authority.summary.next_action,stopReason:firstFailure?'first-failure':authority.summary.stop_reason}:null};
 }

 async function read(id,{listEntryId}={}){
  const resumed=await resume.read(id),batch=await workbench.read(id);
  const pages=await Promise.all(resumed.entries.filter(entry=>entry.kind==='list'&&
   (listEntryId?entry.id===listEntryId:resumed.items.some(item=>item.stage.listId===entry.id||!item.stage.listId&&
    item.id===entry.itemId&&item.stage.basisId===entry.basisId&&entry.evidence))).map(entry=>
   pageView(batch,entry,resumed.items.find(item=>item.id===entry.itemId).name)));
  return {batchId:id,pages,requests:stored(batch).requests};
 }

 async function readAssetBytes(asset){
  const bytes=await readSource(service,asset.path,imageLimit,asset.materialsRoot);
  if(sha(bytes)!==asset.sha256)throw error('组件 PNG 的原字节已变化，请沿原任务核对。');
  return bytes;
 }

 async function reuseAssets(batch,entry,ids,frozen){
  const page=await pageView(batch,{...entry,review:listReview(entry),status:'confirmed'});
  return Promise.all(ids.map(async id=>{
   const member=page.members.find(value=>value.id===id),expected=frozen?.find(value=>value.componentId===id);
   const asset=frozen?member?.artifacts.find(value=>value.id===expected?.artifactId&&value.sha256===expected.sha256&&isReusable(member,value)):
    member&&reusableAsset(member);
   if(!asset)throw error(`${id} 需要核对并选定原审核通过的 PNG，复用已暂停。`);
   pngSize(await readAssetBytes(asset));
   return {member,asset};
  }));
 }

 async function resolveReuse(batch,entry,ids){
  if(!currentRecord(batch,entry))throw error('请在当前图版和清单中确认复用。');
  return (await reuseAssets(batch,entry,ids)).map(({asset})=>({componentId:asset.componentId,artifactId:asset.id,sha256:asset.sha256}));
 }

 async function review(id,input){
  const {listEntryId,decisions}=input;
  if(!validId(listEntryId)||!Array.isArray(decisions)||!decisions.length||decisions.length>200||
   new Set(decisions.map(decision=>decision?.componentId)).size!==decisions.length||
   decisions.some(decision=>!['adopt','reject'].includes(decision?.verdict)||typeof decision.note!=='string'||
    !decision.note.trim()||decision.note.length>2000))
   throw error('请逐件选择实际 PNG 并填写审核意见。',400);
  const inspected=(await resume.read(id)).entries.find(entry=>entry.id===listEntryId&&entry.status==='confirmed');
  if(!inspected)throw error('请打开可核对的图版及清单版本。');
  await workbench.updateWorkflow(id,async batch=>{
   const entry=selectedList(batch,input);
   if(!entry||!currentRecord(batch,entry)||entry.artifact.sha256!==inspected.artifact.sha256)
    throw error('当前图版或清单已有变化，请重新核对。');
   const page=await pageView(batch,inspected);
   const verified=await Promise.all(decisions.map(async decision=>{
    const member=page.members.find(member=>member.id===decision.componentId);
    const asset=member?.artifacts.find(asset=>asset.id===decision.artifactId);
    if(!asset||decision.verdict==='adopt'&&asset.kind!=='qualified')
     throw error('采用件须对应当前清单成员和原 skill 已审核交付的 PNG。');
    pngSize(await readAssetBytes(asset));
    const {verdict}=decision,note=decision.note.trim();
    const latest=member.decisions.find(review=>review.artifactId===asset.id);
    if(latest?.verdict===verdict&&latest.note===note)return null;
    return reviewRecord(asset,verdict,note);
   }));
   const changes=verified.filter(Boolean);
   if(changes.length)(batch.componentProduction??=stored(batch)).reviews.push(...changes);
   return changes.length>0;
  });
  return read(id,{listEntryId});
 }

 async function image(id,{listEntryId,artifactId}){
  const {pages:[page]}=await read(id,{listEntryId});
  const asset=page?.members.flatMap(member=>member.artifacts).find(asset=>asset.id===artifactId);
  if(!asset)throw error('找不到此图版与清单的原组件 PNG。',404);
  return readAssetBytes(asset);
 }

 async function delivery(id,{listEntryId,componentId,artifactId},{verifiedPage}={}){
  const page=verifiedPage??(await read(id)).pages.find(page=>page.listEntryId===listEntryId);
  const asset=page?.listEntryId===listEntryId&&page.members.find(member=>member.id===componentId)?.adopted;
  if(!asset||asset.id!==artifactId)throw error('请沿用当前图版和清单成员已采用的 PNG。');
  return {asset,bytes:await readAssetBytes(asset)};
 }

 async function executionEvidence(batch,approvalId){
  const request=stored(batch).requests.find(record=>record.approvalId===approvalId);
  if(!request?.claimedAt)return null;
  if(request.scope.intent==='reuse'){
   if(!request.reused||!await executionGrant(batch,approvalId,request.listEntryId))return null;
   const verified=await reuseAssets(batch,selectedList(batch,request),request.scope.componentIds,request.reused);
   if(verified.some(({member,asset})=>member.adopted?.id!==asset.id))return null;
   return {kind:'reused-component-png',assetSha256:verified.map(({asset})=>asset.sha256)};
  }
  const authority=await activeAuthority(request);
  if(authority){
   const artifacts=authority.members.flatMap(({assets})=>assets)
    .filter(asset=>['candidate','reviewed-candidate','qualified','rejected'].includes(asset.kind));
   if(artifacts.length){
    await Promise.all(artifacts.map(asset=>readAssetBytes({...asset,materialsRoot:request.outputDirectory})));
    return {kind:'original-component-production',contractSha256:authority.contractSha256,
     recordedReturns:authority.summary.call_evidence.recorded_return_receipts,assetSha256:artifacts.map(asset=>asset.sha256)};
   }
  }
  const entry=selectedList(batch,request);
  const page=await pageView(batch,{...entry,review:listReview(entry),status:'confirmed'});
  const verified=request.scope.componentIds.map(id=>{
   const member=page.members.find(member=>member.id===id);
   return member?.artifacts.find(asset=>isReusable(member,asset));
  });
  if(verified.some(asset=>!asset))return null;
  await Promise.all(verified.map(readAssetBytes));
  return {kind:'reused-component-png',assetSha256:verified.map(asset=>asset.sha256)};
 }

 async function executionGrant(batch,approvalId,listEntryId){
  const request=requestFor(batch,{listEntryId,approvalId}),entry=selectedList(batch,{listEntryId});
  const scope=entry?.review?.approval;
  if(!request||scope?.id!==approvalId||!['reuse','production'].includes(scope.intent)||!currentRecord(batch,entry)||
   scope.observationVersion!==entry.review.version-1||batch.resume.pendingListRevision?.entry.parentListId===listEntryId||
   !isDeepStrictEqual(scope,request.scope))return null;
  const values=await Promise.all([[scope.sourcePath,imageLimit,scope.sourceSha256],[scope.listPath,textLimit,scope.listSha256]]
   .map(async ([path,limit,digest])=>sha(await readSource(service,path,limit))===digest)).catch(()=>[]);
  return values.length===2&&values.every(Boolean)?scope:null;
 }

 async function sync(id,input){
  if(input.approvalId&&!requestFor(await workbench.read(id),input))
   throw error('该确认没有可回接的原制作请求。',404);
  return read(id,input);
 }

 async function version(id,{listEntryId}={}){
  const batch=await workbench.readRecord(id);
  const requests=stored(batch).requests.filter(r=>r.scope.intent==='production'&&(!listEntryId||r.listEntryId===listEntryId));
  const versions=[];
  for(const request of requests){
   const files=verified.get(request.scope.id)?.members.flatMap(member=>member.assets.map(asset=>asset.path))??[];
   versions.push(await ledgerVersion(service,request.outputDirectory,[
    request.scope.sourcePath,request.scope.listPath,listPath(request),...files]));
  }
  return {version:sha(JSON.stringify([batch.id,batch.updatedAt,versions]))};
 }

 return {dispatch,enqueue,claim,read,sync,version,review,image,delivery,executionEvidence,executionGrant,resolveReuse,activeAuthority,
  ...Object.fromEntries(['initialize',...Object.keys(skillArguments)].map(action=>[action,(id,input)=>workflows(id,input,action)]))};
}
