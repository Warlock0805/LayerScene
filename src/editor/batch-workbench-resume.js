import {createHash,randomUUID} from 'node:crypto';
import {realpath} from 'node:fs/promises';
import {basename,dirname,extname,join,relative} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {isAuthorityListPath,readRows,sourceVersions} from './canvas-component-observation.js';
import {repairHoldingVisual} from './canvas-restyle.js';
import {imageLimit,imageName,localPath,readSource,sourceDirectory,textLimit,validId} from './canvas-sources.js';
import {decodeImportImage} from './import-image-decode.js';
import {visualPageState} from './page-state.js';
import {confirmListReview,describeReviewRow,exclusiveRevision,listReview,prepareBoundaryRevision,registeredReview,replaceAuthorityList,reviewVersion,
 reviewListVersion,saveListObservation,saveListTexts,validateAuthorityRevision} from './batch-workbench-list-review.js';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const jsonLimit=32*1024*1024;
const pathEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&relative(a,b)==='';
const usableText=value=>typeof value==='string'&&value.trim().length>0&&value.length<=2000;
const timeRecorded=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const userSelected=(selection,candidate)=>candidate?.status==='user-confirmed'&&selection?.candidateId===candidate.id&&
 selection.actor==='user'&&usableText(selection.confirmationEvidence)&&timeRecorded(selection.confirmedAt)&&
 (!selection.inputDigest||selection.inputDigest===candidate.inputDigest);
const visualReference=(reference,candidateId)=>reference?.source?.kind==='visual-draft'&&reference.source.candidateId===candidateId;
const imageVersionPattern=/^(?:references[/\\][0-9a-f-]+\.(?:png|jpe?g|webp)|visual-drafts[/\\][0-9a-f-]+[/\\](?:original|composed)\.png)$/i;
const listKey=(itemId,basisId)=>`${itemId}:${basisId??'original'}`;
const rowFields={name:'组件名称',description:'组件描述',outputType:'输出类型',englishName:'组件英文名'};

export function createBatchWorkbenchResume(service,workbench,canvasRestyles,production){
 const fail=(message,status=400)=>service.editError(message,status);
 const path=value=>localPath(service,value);
 const entryOf=(batch,id)=>batch.resume?.entries.find(entry=>entry.id===id);
 async function file(value,limit,root){
  const filePath=path(value),bytes=await readSource(service,filePath,limit,root);
  return {file:{path:filePath,sha256:digest(bytes),byteLength:bytes.length},bytes};
 }
 async function readJson(value,root){
  const {file:record,bytes}=await file(value,jsonLimit,root);
  try{return {record,value:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))};}
  catch{throw fail(`无法读取原记录「${record.path}」中的 UTF-8 JSON。`);}
 }
 async function image(value){
  const imagePath=path(value);
  if(!imageName.test(imagePath))throw fail('请选择 PNG、JPG、JPEG 或 WebP 文件。');
  const result=await file(imagePath,imageLimit);
  const {mime,width,height}=await decodeImportImage(service,result.bytes,extname(imagePath).slice(1).toLowerCase());
  return {...result,artifact:{...result.file,mime,width,height}};
 }
 async function matches(record,limit,root){
  try{return (await file(record.path,limit,root)).file.sha256===record.sha256;}
  catch{return false;}
 }
 async function verifiedProjectImage(root,imageRecord,sha256){
  if(!imageVersionPattern.test(imageRecord?.file??'')||imageRecord.sha256!==sha256)
   throw fail('原工程的图像引用和所选版本不一致。',409);
  const {file:artifact}=await file(join(root,imageRecord.file),imageLimit,root);
  if(artifact.sha256!==sha256)throw fail('原工程中登记的图像字节已变化。',409);
 }
 async function preservesProjectSelection(project,root,visual,entry,batchId){
  const {provenance,evidence,original,artifact}=entry,{pageId}=evidence,{selection}=visual;
  const selected=visual.candidates.find(candidate=>candidate.id===selection?.candidateId);
  const origin=selected?.screenReview;
  if(project.id!==provenance.projectId||!userSelected(selection,selected)||project.visualSourceTrash?.includes(selected.id)||
   selected.sha256!==artifact.sha256||origin?.batchId!==batchId||origin.itemId!==entry.itemId||origin.entryId!==entry.id||
   origin.sourceSha256!==original.sha256||!pathEqual(origin.recordPath,evidence.recordPath))return false;
  const confirmed=project.visualDrafts?.screenReviews?.some(receipt=>receipt.action==='adopt'&&receipt.confirmedAt===selection.confirmedAt&&
   receipt.pages.some(row=>row.pageId===pageId&&row.id===selected.id&&row.batchId===batchId&&row.itemId===entry.itemId&&row.entryId===entry.id&&
    row.sourceVersionId===origin.sourceVersionId&&row.sourceSha256===original.sha256&&row.sha256===artifact.sha256));
  if(!confirmed)return false;
  const source=sourceVersions(project,pageId).sources.find(row=>row.kind==='original'&&row.id===origin.sourceVersionId&&row.sha256===original.sha256);
  if(!source||!await matches({...source,path:join(root,source.file)},imageLimit,root))return false;
  const refs=project.referencePlanning?.references??[];
  const originalReference=refs.find(ref=>ref.id===provenance.referenceId&&!ref.deletedAt);
  const selectedReference=refs.find(ref=>ref.id===selection.referenceId&&!ref.deletedAt);
  if(!visualReference(originalReference,evidence.candidateId)||!visualReference(selectedReference,selected.id))return false;
  await verifiedProjectImage(root,originalReference,artifact.sha256);
  await verifiedProjectImage(root,selected.effective??selected,artifact.sha256);
  await verifiedProjectImage(root,selectedReference,artifact.sha256);
  return true;
 }

 async function projectProof(evidence,original,artifact,registered){
  const {record,value:project}=await readJson(evidence.recordPath),root=await sourceDirectory(service,dirname(record.path));
  const {pageId,candidateId}=evidence;
  const page=project.pages?.find(page=>page.id===pageId);
  if(!validId(project.id)||!Number.isInteger(project.revision)||!page)throw fail('原工程找不到所指定的页面。',409);
  const visual=visualPageState(project,pageId),candidate=visual.candidates.find(candidate=>candidate.id===candidateId);
  const {selection}=visual;
  if(!candidate||project.visualSourceTrash?.includes(candidateId))throw fail('原工程的指定效果图版本暂不可用。',409);
  const refs=project.referencePlanning?.references??[];
  const findReference=id=>refs.find(ref=>ref.id===id&&!ref.deletedAt);
  const frozen=visual.attempts.find(attempt=>attempt.id===candidate.attemptId)?.context?.input;
  const oldRestyle=candidate.skill?.kind==='change-ui-style'?candidate.skill:null;
  const reference=oldRestyle?.sourceSha256===original.sha256?findReference(oldRestyle.sourceVersionId):
   frozen?.pageId===pageId&&frozen.digest===candidate.inputDigest?findReference(frozen.structureReferenceId):null;
  await verifiedProjectImage(root,candidate.effective??candidate,artifact.sha256);
  await verifiedProjectImage(root,reference,original.sha256);
  const provenance={...evidence,projectId:project.id,pageName:page.name,projectRevision:project.revision,record};
  if(!userSelected(selection,candidate)){
   if(candidate.status==='user-confirmed'&&registered&&await preservesProjectSelection(project,root,visual,registered.entry,registered.batchId)){
    const {referenceId,confirmationEvidence,confirmedAt}=registered.entry.provenance;
    return {provenance:{...provenance,referenceId,confirmationEvidence,confirmedAt},designSize:registered.entry.designSize,verified:true};
   }
   return {provenance,reason:'原工程记录中的此版效果图待用户采用。'};
  }
  const chosen=findReference(selection.referenceId),{width,height}=selection.target??{};
  if(!visualReference(chosen,candidateId)||![width,height].every(size=>Number.isInteger(size)&&size>0))
   throw fail('原采用记录的版面或设计画幅待核对。',409);
  await verifiedProjectImage(root,chosen,artifact.sha256);
  return {provenance:{...provenance,confirmationEvidence:selection.confirmationEvidence,confirmedAt:selection.confirmedAt,
   referenceId:chosen.id},designSize:{width,height},verified:true};
 }

 async function restyleProof(evidence,original,artifact){
  const root=await sourceDirectory(service,evidence.materialsRoot);
  const {record,value:job}=await readJson(evidence.recordPath,root);
  const items=job.items?.filter(item=>item.stem===evidence.stem)??[];
  if(items.length!==1||items[0].source?.sha256!==original.sha256)throw fail('原换风格清单的成员与批次原图待核对。',409);
  const [item]=items;
  const provenance={...evidence,record,requirementVersion:item.requirement_version??String(job.schema_version)};
  if(item.status!=='accepted'||item.output?.sha256!==artifact.sha256)
   return {provenance,reason:'所选效果图的原 skill 正式晋级记录待核对。'};
  const accepted=await canvasRestyles.verifyHistorical({recordPath:record.path,job,item,root});
  if(digest(accepted.bytes)!==artifact.sha256)throw fail('原 skill 晋级图片与所选效果图版本不符。',409);
  return {provenance:{...provenance,skillStatus:'accepted',formalPath:accepted.path,verification:accepted.verification,components:accepted.components},
   reason:'原 skill 已验收此版效果图。请核对原图和版本后采用。'};
 }

 async function productionProof(evidence,basis,artifact,rows,previous){
  const root=await sourceDirectory(service,evidence.materialsRoot??dirname(artifact.path));
  const output=await sourceDirectory(service,evidence.outputDirectory);
  const contractPath=join(output,'two-stage-contract.json');
  const {record,value}=await readJson(contractPath,root);
  const prior=previous?.contractSha256===value.contract_sha256&&previous?.verificationWorkflow;
  const authority=await production.readAuthority(output,root,prior?{workflow:prior}:undefined);
  const receipt=authority.confirmation,matchesEntry=receipt.entries.filter(entry=>
   pathEqual(entry.component_list_path,artifact.path)&&entry.component_list_sha256===artifact.sha256&&entry.revision===authority.listVersion);
  if(receipt.actor!=='user'||matchesEntry.length!==1||authority.sourceSha256!==basis.sha256||
   (!pathEqual(authority.sourcePath,basis.path)&&!isAuthorityListPath(authority.sourcePath,artifact.path))||
   pathEqual(authority.listPath,artifact.path)&&authority.listSha256!==artifact.sha256)
   throw fail('原 skill 的依据图、清单字节、修订与确认范围未能对应。',409);
  const componentIds=authority.members.map(member=>rows.find(row=>
   Object.entries(rowFields).every(([field,column])=>row[field]===member.row[column]))?.id);
  if(!componentIds.length||componentIds.some(id=>!id)||new Set(componentIds).size!==componentIds.length)
   throw fail('原制作契约的成员与五列清单待核对。',409);
  const positions=authority.members.flatMap(({position},index)=>{
   const box=position?.referenceBBox;
   return usableText(position?.evidence)&&Array.isArray(box)&&box.length===4&&box.every(Number.isInteger)&&
    box[0]>=0&&box[1]>=0&&box[0]<box[2]&&box[1]<box[3]&&box[2]<=basis.width&&box[3]<=basis.height?
    [{componentId:componentIds[index],...position}]:[];
  });
  let confirmationRecord;
  if(evidence.confirmationPath){
   const source=await readJson(evidence.confirmationPath,root);
   if(!isDeepStrictEqual(receipt,source.value))throw fail('原确认回执与制作契约中的回执不一致。',409);
   confirmationRecord=source.record;
  }
  return {...evidence,record,...(confirmationRecord?{confirmationRecord}:{}),revision:authority.listVersion,positions,
   verificationWorkflow:authority.workflow,contractSha256:authority.contractSha256,sourcePath:authority.sourcePath,listPath:authority.listPath,productionListSha256:authority.listSha256,
   confirmation:{actor:receipt.actor,evidence:receipt.evidence_ref,confirmedAt:new Date(receipt.confirmed_at*1000).toISOString(),
    confirmationId:receipt.confirmation_id,componentIds,callLimit:authority.summary.call_limit,
    phaseCallLimits:authority.summary.phase_call_limits,routingPolicy:authority.route}};
 }

 function visualEvidence(input){
  if(input==null)return null;
  if(input.kind==='project'&&validId(input.pageId)&&validId(input.candidateId))
   return {kind:input.kind,recordPath:path(input.recordPath),pageId:input.pageId,candidateId:input.candidateId};
  if(input.kind==='restyle'&&usableText(input.stem))
   return {kind:input.kind,recordPath:path(input.recordPath),stem:input.stem,materialsRoot:path(input.materialsRoot)};
  throw fail('请提供原工程的页面和候选版本，或原换风格清单的页面 stem 与素材目录。');
 }
 function listEvidence(input){
  if(input==null)return null;
  return {kind:'component-production',outputDirectory:path(input.outputDirectory),
   ...(input.materialsRoot?{materialsRoot:path(input.materialsRoot)}:{}),
   ...(input.confirmationPath?{confirmationPath:path(input.confirmationPath)}:{})};
 }

 async function originalOf(item,scope){
  for(const source of item.sources){
   const original={id:source.id,path:source.path,...item.version};
   if(await matches(original,imageLimit,scope.sourceRoot))return original;
  }
  throw fail('该批次素材的已登记原图暂不可读，请先恢复原版本。',409);
 }
 function changed(entry,message){
  return {...entry,status:'pending',reason:message,canConfirm:false};
 }
 async function showVisual(batch,entry){
  if(!await matches(entry.original,imageLimit,batch.scope.sourceRoot))return changed(entry,'批次原图的登记版本已变化或暂不可读。');
  if(!await matches(entry.artifact,imageLimit))return changed(entry,'登记效果图的原文件已变化或暂不可读。');
  const active=batch.resume.visuals[entry.itemId]===entry.id;
  if(repairHoldingVisual(batch,entry.id))return {...entry,status:'adopted',current:false,canConfirm:false,repairPending:true,
   reason:'该图版保留原确认，等新底图与对应正式稿采用后继续。'};
  if(entry.confirmation)return {...entry,status:'adopted',current:active,canConfirm:!active};
  if(entry.provenance?.verified){
   try{
    const proof=await projectProof(entry.evidence,entry.original,entry.artifact,{entry,batchId:batch.id});
    if(proof.verified&&proof.provenance.referenceId===entry.provenance.referenceId&&
     proof.provenance.confirmedAt===entry.provenance.confirmedAt)
     return {...entry,status:'adopted',current:active,canConfirm:!active};
   }catch{}
   return {...entry,status:'pending',proofStatus:'changed',reason:'原工程的采用记录已变化，请核对登记的这版效果图。',canConfirm:true};
  }
  if(entry.provenance?.skillStatus==='accepted'){
   try{
    const proof=await restyleProof(entry.evidence,entry.original,entry.artifact);
    if(proof.provenance.skillStatus==='accepted')return {...entry,status:'pending',canConfirm:true};
   }catch{}
   return {...entry,status:'pending',proofStatus:'changed',reason:'原换风格晋级记录已变化，请核对登记的这版效果图。',canConfirm:true};
  }
  return {...entry,status:'pending',canConfirm:true};
 }
 async function showList(batch,entry,visual){
  if(!await matches(entry.original,imageLimit,batch.scope.sourceRoot))return changed(entry,'批次原图的登记版本已变化或暂不可读。');
  if(!await matches(entry.basis,imageLimit))return changed(entry,'该清单的登记依据图已变化或暂不可读。');
  if(!await matches({...entry.artifact,path:entry.backupPath??entry.artifact.path},textLimit))
   return changed(entry,'登记清单的原文件已变化或暂不可读，请核对当前版本。');
  if(visual&&visual.status!=='adopted')return changed(entry,'请先核对并采用这份清单所对应的效果图。');
  if(!entry.canonical)return changed(entry,'请核对原 skill 在所选依据图同级保存的权威组件清单。');
  if(visual?.repairPending)return {...entry,status:entry.confirmation?'confirmed':'pending',current:false,canConfirm:false,
   repairPending:true,reason:visual.reason};
  const current=batch.resume.lists[listKey(entry.itemId,entry.basisId)]===entry.id;
  if(entry.confirmation)return {...entry,status:'confirmed',current,canConfirm:!current&&!entry.backupPath};
  if(entry.provenance?.confirmation){
   const {record,confirmationRecord,confirmation,sourcePath,listPath}=entry.provenance;
   if(await matches(record,jsonLimit)&&(!confirmationRecord||await matches(confirmationRecord,jsonLimit))&&
    await matches({...entry.basis,path:sourcePath},imageLimit)&&
    await matches({path:pathEqual(listPath,entry.artifact.path)?entry.backupPath??listPath:listPath,sha256:entry.provenance.productionListSha256},textLimit))
    return {...entry,confirmation,status:'confirmed',current,canConfirm:!current&&!entry.backupPath};
   return {...entry,status:'pending',proofStatus:'changed',reason:'原 skill 的清单确认凭据已变化，请核对登记范围。',canConfirm:!entry.backupPath};
  }
  return {...entry,status:'pending',canConfirm:!entry.backupPath};
 }
 async function inspect(batch){
  const saved=batch.resume?.entries??[],visuals=new Map();
  await Promise.all(saved.filter(entry=>entry.kind==='visual').map(async entry=>visuals.set(entry.id,await showVisual(batch,entry))));
  const entries=await Promise.all(saved.map(async entry=>{
   if(entry.kind==='visual')return visuals.get(entry.id);
   const result=await showList(batch,entry,visuals.get(entry.basisId));
   return {...result,review:listReview(entry)};
  }));
  const items=batch.items.map(item=>{
   const basisId=batch.resume?.visuals[item.id]??null,active=visuals.get(basisId);
   const candidates=entries.filter(entry=>entry.itemId===item.id);
   const scoped=candidates.filter(entry=>entry.kind==='list'&&entry.basisId===basisId);
   const list=scoped.find(entry=>entry.id===batch.resume.lists[listKey(item.id,basisId)])??scoped.at(-1);
   const stage=active?.repairPending?{kind:'visual-review',basisId}:list?{kind:list.status==='confirmed'?'component-list':'component-list-review',basisId,listId:list.id}:
    active?.status==='adopted'?{kind:'component-analysis',basisId}:
    candidates.some(entry=>entry.kind==='visual')?{kind:'visual-review',basisId}:{kind:'materials'};
   return {id:item.id,name:item.name,businessState:item.businessState,stage};
  });
  return {batchId:batch.id,entries,items};
 }
 async function register(record,input){
  if(!['visual','list'].includes(input.kind)||!validId(input.itemId))throw fail('请选择已登记素材及要接续的效果图或清单。');
  const item=record.items.find(item=>item.id===input.itemId);
  if(!item)throw fail('该素材不在此批次中。',404);
  const original=await originalOf(item,record.scope);
  if(input.kind==='list')return registerList(record,input,item,original);
  const {artifact}=await image(input.filePath),evidence=visualEvidence(input.evidence);
  const resume=record.resume??={entries:[],visuals:{},lists:{}};
  const previous=resume.entries.find(entry=>entry.itemId===item.id&&entry.kind==='visual'&&pathEqual(entry.artifact.path,artifact.path)&&
   entry.artifact.sha256===artifact.sha256);
  if(previous&&!evidence)return false;
  const entry={id:previous?.id??randomUUID(),kind:input.kind,itemId:item.id,original,artifact,evidence,
   ...(previous?.confirmation?{confirmation:previous.confirmation}:{})};
  if(evidence){
   try{
    const proof=await (evidence.kind==='project'?projectProof(evidence,original,artifact):restyleProof(evidence,original,artifact));
    entry.provenance={...proof.provenance,...(proof.verified?{verified:true}:{})};
    if(proof.designSize)entry.designSize=proof.designSize;
    if(proof.reason)entry.reason=proof.reason;
   }catch(error){entry.reason=error.status?error.message:'原记录暂不可核对。';}
  }else entry.reason='缺少原采用记录，请核对登记的原图与效果图版本。';
  if(previous){
   if(isDeepStrictEqual(previous,entry)||previous.provenance?.verified&&!entry.provenance?.verified||
    previous.provenance?.skillStatus==='accepted'&&!entry.provenance?.verified&&entry.provenance?.skillStatus!=='accepted')return false;
   resume.entries[resume.entries.indexOf(previous)]=entry;
  }else resume.entries.push(entry);
  if(entry.provenance?.verified&&!resume.visuals[item.id])resume.visuals[item.id]=entry.id;
  return true;
 }
 async function registerList(record,input,item,original){
  const resume=record.resume??={entries:[],visuals:{},lists:{}};
  const basisId=input.basisId??null,selected=entryOf(record,basisId);
  if(basisId&&(!selected||selected.kind!=='visual'||selected.itemId!==item.id))
   throw fail('请从同一素材的登记版本中选择清单依据图。',409);
  const basis=selected?.artifact??original,evidence=listEvidence(input.evidence);
  const {file:artifact,bytes}=await file(input.filePath,textLimit);
  if(pathEqual(resume.pendingListRevision?.entry.artifact.path,artifact.path))
   throw fail('这份权威清单有待恢复的修订，请先重试原修订。',409);
  const previous=resume.entries.find(entry=>entry.itemId===item.id&&entry.kind==='list'&&entry.basisId===basisId&&pathEqual(entry.artifact.path,artifact.path)&&
   entry.artifact.sha256===artifact.sha256);
  if(previous&&!evidence&&input.observations===undefined&&input.ordinaryTexts===undefined)return false;
  const rows=readRows(service,bytes).map(describeReviewRow);
  const canonical=isAuthorityListPath(basis.path,artifact.path)&&
   pathEqual(join(await realpath(dirname(artifact.path)),basename(artifact.path)),await realpath(artifact.path));
  const entry={...previous,id:previous?.id??randomUUID(),kind:'list',itemId:item.id,original,basisId,basis,artifact,evidence,rows,canonical,
   ...(previous?.confirmation?{confirmation:previous.confirmation}:{})};
  if(canonical&&evidence){
   try{entry.provenance=await productionProof(evidence,basis,artifact,rows,previous?.provenance);}
   catch(error){entry.reason=error.status?error.message:'原组件清单确认凭据暂不可核对。';}
  }else if(!previous)entry.reason=canonical?'缺少原清单确认凭据，请核对成员和拆分范围。':'该清单与所选依据图的同级文件关联待核对。';
  if(selected){
   const adopted=await showVisual(record,selected);
   if((input.observations!==undefined||input.ordinaryTexts!==undefined)&&adopted.status!=='adopted')
    throw fail('请先采用要观察的确切图版。',409);
  }
  registeredReview(service,entry,input);
  if(previous){
   if(isDeepStrictEqual(previous,entry)||previous.provenance?.confirmation&&!entry.provenance?.confirmation)return false;
   resume.entries[resume.entries.indexOf(previous)]=entry;
  }else resume.entries.push(entry);
  const key=listKey(item.id,basisId);
  if(entry.provenance&&!resume.lists[key])resume.lists[key]=entry.id;
  return true;
 }
 async function confirmList(record,entry,input){
  if(entry.backupPath)throw fail('请打开本图版的当前清单进行确认。',409);
  if(record.resume.pendingListRevision?.entry.parentListId===entry.id)
   throw fail('此图版已有待恢复的清单修订，请先重试原修订。',409);
  const visual=entry.basisId?await showVisual(record,entryOf(record,entry.basisId)):null;
  const current=await showList(record,entry,visual);
  if(current.repairPending)throw fail(current.reason,409);
  const ids=input.componentIds;
  if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>!entry.rows.some(row=>row.id===id))||!ids.length&&entry.rows.length)
   throw fail('请明确选择同一份五列清单中的成员范围。',409);
  if(current.status!=='confirmed'&&!current.canConfirm)throw fail(current.reason,409);
  const key=listKey(entry.itemId,entry.basisId);
  const componentIds=entry.rows.filter(row=>ids.includes(row.id)).map(row=>row.id);
  if(current.status==='confirmed'&&current.current&&isDeepStrictEqual(current.confirmation.componentIds,componentIds))return false;
  entry.confirmation={actor:'user',evidence:input.evidence.trim(),confirmedAt:new Date().toISOString(),componentIds};
  record.resume.lists[key]=entry.id;
  return true;
 }
 async function confirm(record,input){
  const entry=entryOf(record,input.entryId);
  if(!entry)throw fail('该登记成果不在此批次中。',404);
  if(!usableText(input.evidence)||input.sha256!==entry.artifact.sha256||input.sourceSha256!==(entry.basis??entry.original).sha256)
   throw fail('请明确确认原图与采用版本，并登记实际确认依据。',409);
  if(entry.kind==='list')return confirmList(record,entry,input);
  const current=await showVisual(record,entry);
  if(current.repairPending)throw fail(current.reason,409);
  if(current.status!=='adopted'&&!current.canConfirm)throw fail(current.reason,409);
  if(current.status==='adopted'&&record.resume.visuals[entry.itemId]===entry.id)return false;
  entry.confirmation={actor:'user',evidence:input.evidence.trim(),confirmedAt:new Date().toISOString()};
  record.resume.visuals[entry.itemId]=entry.id;
  return true;
 }
 async function reviewTarget(record,input){
  const entry=entryOf(record,input.entryId);
  if(entry?.kind!=='list')throw fail('请选择此批次所登记的五列清单。',404);
  if(input.sha256!==entry.artifact.sha256||input.sourceSha256!==entry.basis.sha256||input.reviewVersion!==reviewVersion(entry))
   throw fail('图版、清单版本或观察记录已有变化，请重新打开后核对。',409);
  if(record.resume.pendingListRevision?.entry.parentListId===entry.id)
   throw fail('此图版已有待恢复的清单修订，请先重试原修订。',409);
  const visual=entry.basisId?await showVisual(record,entryOf(record,entry.basisId)):null;
  const current=await showList(record,entry,visual);
  if(current.repairPending)throw fail(current.reason,409);
  if(current.status!=='confirmed'&&!current.canConfirm)throw fail(current.reason,409);
  if(record.resume.entries.some(value=>value.parentListId===entry.id))
   throw fail('这份清单已有后续修订，请打开同一图版的当前清单。',409);
  return entry;
 }
 async function saveObservation(record,input){
  return saveListObservation(service,await reviewTarget(record,input),input);
 }
 async function saveTexts(record,input){
  return saveListTexts(service,await reviewTarget(record,input),input.ordinaryTexts);
 }
 async function approveReview(record,input,resolveReuse,projectReuseId){
  const entry=await reviewTarget(record,input);
  if(!await confirmListReview(service,entry,input,ids=>resolveReuse(record,entry,ids),projectReuseId))return false;
  record.resume.lists[listKey(entry.itemId,entry.basisId)]=entry.id;
  return true;
 }
 async function finishBoundary(record,recoverOnly){
  const prepared=record.resume?.pendingListRevision;
  if(!prepared)return false;
  const entry=entryOf(record,prepared.entry.parentListId);
  const written=await replaceAuthorityList(service,entry,prepared,recoverOnly).catch(error=>{if(!recoverOnly)throw error;return false;});
  if(!written)return false;
  entry.backupPath=prepared.backupPath;
  record.resume.entries.push(prepared.entry);
  record.resume.lists[listKey(entry.itemId,entry.basisId)]=prepared.entry.id;
  delete record.resume.pendingListRevision;
  return true;
 }
 async function reviseBoundaries(id,input){
  const batch=await workbench.read(id),entry=entryOf(batch,input.entryId);
  if(entry?.kind!=='list')throw fail('请选择本批次所登记的五列清单。',404);
  return exclusiveRevision(entry.artifact.path,async()=>{
   const requestDigest=digest(JSON.stringify([input.entryId,input.sha256,input.sourceSha256,input.reviewVersion,
    input.componentId,input.includes,input.excludes]));
   const prepared=await workbench.updateWorkflow(id,async record=>{
    if(record.resume.entries.some(value=>value.parentListId===input.entryId&&value.revisionRequestDigest===requestDigest))return false;
    if(record.resume.pendingListRevision){
     if(record.resume.pendingListRevision.requestDigest===requestDigest)return false;
     throw fail('已有待恢复的清单修订，请先重试原修订。',409);
    }
    const target=await reviewTarget(record,input);
    const revision=await prepareBoundaryRevision(service,target,input);
    if(!revision)return false;
    await validateAuthorityRevision(service,revision,production.validateList);
    revision.entry.revisionRequestDigest=requestDigest;
    record.resume.pendingListRevision={...revision,requestDigest};
    return true;
   });
   return inspect(prepared.resume.pendingListRevision?await workbench.updateWorkflow(id,record=>finishBoundary(record,false)):prepared);
  });
 }
 return {
  inspect,
  approveReview,
  adoptVerifiedVisual(record,visual){
   const resume=record.resume??={entries:[],visuals:{},lists:{}};
   const prior=resume.entries.find(entry=>entry.id===visual.id);
   const entry=prior??{...visual,kind:'visual',confirmation:{actor:'user',evidence:'用户在整图工作台采用已验收的整体视觉稿',confirmedAt:new Date().toISOString()}};
   if(!prior)resume.entries.push(entry);
   resume.visuals[visual.itemId]=entry.id;
   return entry;
  },
  async read(id){
   const batch=await workbench.read(id),pending=batch.resume?.pendingListRevision;
   if(!pending)return inspect(batch);
   return exclusiveRevision(pending.entry.artifact.path,async()=>
    inspect(await workbench.updateWorkflow(id,record=>finishBoundary(record,true))));
  },
  async update(id,input,resolveReuse){
   if(input?.action==='revise-boundaries')return reviseBoundaries(id,input);
   const operation=new Map([['register',register],['confirm',confirm],['save-observation',saveObservation],
    ['save-texts',saveTexts],['confirm-review',approveReview]]).get(input?.action);
   if(!operation)throw fail('请选择登记成果或确认登记版本。');
   return inspect(await workbench.updateWorkflow(id,record=>operation(record,input,resolveReuse)));
  },
  async artifact(id,entryId,kind,attachedList){
   const batch=await workbench.read(id),entry=entryOf(batch,entryId);
   if(!entry||entry.kind!==kind)throw fail('该成果不在此批次的登记范围。',404);
   if(attachedList){
    const {itemId,originalSha256,sourceSha256,sha256,version}=attachedList;
    if(entry.itemId!==itemId||entry.original.sha256!==originalSha256||entry.basis.sha256!==sourceSha256||
     entry.artifact.sha256!==sha256||reviewListVersion(entry)!==version||!entry.canonical||
     !(entry.confirmation??entry.provenance?.confirmation))
     throw fail('工作台清单与工程中已确认的登记不符。',409);
   }
   const visual=kind==='visual',result=await file(entry.backupPath??entry.artifact.path,visual?imageLimit:textLimit);
   if(result.file.sha256!==entry.artifact.sha256)throw fail('登记成果的原文件已变化。',409);
   return {bytes:result.bytes,...(visual?{mime:entry.artifact.mime,width:entry.artifact.width,height:entry.artifact.height,
    filePath:result.file.path}:{mime:'text/plain; charset=utf-8'})};
  }
 };
}
