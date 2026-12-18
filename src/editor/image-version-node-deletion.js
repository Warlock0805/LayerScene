import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {validId} from './canvas-sources.js';
import {readCanvasProductionRecords} from './canvas-component-production.js';
import {pendingCanvasRestyle} from './canvas-restyle.js';
import {imageVersionCanvas,imageVersionEditLocation} from './image-version-canvas.js';
import {originalSwitchOptions} from './page-source-layer.js';
import {archivedProjectDeliveryReceipts} from './portable-project.js';
import {deliveryReceiptPath,deliveryReceiptRoot,readProjectDeliveryRecord} from './project-delivery-record.js';
import {pendingResourceWork} from './resource-presence.js';
import {archivedReviewRequestId,routedRequestStore} from './routed-request-store.js';

const inputKeys=new Set(['id','nodeId','versionId','sourceVersionId','referenceId','structureReferenceId','candidateId','referenceIds']);
function usesVersion(value,ids){
 return value!=null&&typeof value==='object'&&Object.entries(value).some(([key,field])=>
  inputKeys.has(key)&&(ids.has(field)||Array.isArray(field)&&field.some(id=>ids.has(id)))||usesVersion(field,ids));
}

async function formalVersions(service,project,pageId){
 const files=await readdir(join(service.directory(project.id),deliveryReceiptRoot)).catch(error=>{
  if(error.code!=='ENOENT')throw error;
  return [];
 });
 const ids=files.flatMap(name=>{
  const match=(deliveryReceiptRoot+'/'+name).match(deliveryReceiptPath);
  return match?[match[1]]:[];
 });
 const [local,archived]=await Promise.all([
  Promise.all(ids.map(id=>readProjectDeliveryRecord(service,project.id,id))),
  archivedProjectDeliveryReceipts(service,project),
 ]);
 return new Set([...local,...archived].filter(record=>record?.formal).flatMap(record=>
  record.pages.filter(item=>item.itemId===pageId).map(item=>item.versionId)));
}

export function pendingDeletionTask(project,pageId,versions){
 const edit=project.visualDrafts?.imageVersionEdits?.find(request=>request.source.pageId===pageId&&
  (!versions||versions.has(request.source.nodeId))&&!imageVersionEditLocation(project,request).archived&&
  ['queued','running','unknown','interrupted'].includes(request.status));
 if(edit)return {reason:'有进行中或待核对的'+(edit.mode==='region'?'局部重绘':'整图改图')+'任务，请先处理原请求 '+edit.requestId,
  target:{nodeId:edit.source.nodeId,imageEdit:edit.requestId}};
 const matches=versions?record=>usesVersion(record,versions):undefined;
 const work=pendingResourceWork(project,undefined,{includePendingReturns:true,matches})
  .find(item=>versions||item.pageId===pageId||item.pageIds?.includes(pageId));
 if(work?.kind==='批量界面设计')return {reason:'有批量界面设计任务（'+work.reason+'），请先处理原请求 '+work.requestId,target:{requestId:work.requestId}};
 if(work)return {reason:'有进行中或待核对的任务（'+work.kind+' · '+work.reason+'）'+(work.requestId?'，请先处理原请求 '+work.requestId:'')};
 return null;
}

export async function pendingArchivedReview(service,projectId,pageId,id,sha256){
 const job=await routedRequestStore(service,'archived-visual-review').snapshotRequest(archivedReviewRequestId(id));
 if(!job)return null;
 const context=job.context;
 if(context.kind==='archived-visual-review'&&context.projectId===projectId&&context.pageId===pageId&&
    context.candidateId===id&&context.candidateSha256===sha256&&
    (job.pendingReturn||['submitting','queued','running','unknown'].includes(job.status)))return job.requestId;
 return null;
}

export function pendingCanvasProduction(records,versions){
 return records.find(record=>(!versions||versions.has(record.target.sourceVersionId))&&
  (record.authorityError||record.members.some(member=>['pending','in-progress','needs-attention'].includes(member.status))));
}

export async function imageVersionDeletionBlocker(service,project,page,nodeId,{removing=[]}={}){
 const canvas=imageVersionCanvas(project,page.id);
 const node=canvas.nodes.find(item=>item.id===nodeId);
 if(!node)return '此图版已删除或不可用，请刷新画布。';
 if(canvas.currentOriginalId===nodeId)return '这是当前原图，请先切换或添加另一版原图。';
 if(canvas.adoptedLayered?.nodeId===nodeId&&(await formalVersions(service,project,page.id)).has(canvas.adoptedLayered.versionId))return '此节点的保存版已用于正式交付。';
 if(canvas.adoptedNodeId===nodeId||canvas.adoptedWhole?.nodeId===nodeId||canvas.adoptedLayered?.nodeId===nodeId)return '这是当前采用版，请先采用另一版。';
 const child=canvas.nodes.find(item=>item.parent?.nodeId===nodeId&&!removing.includes(item.id));
 if(child)return '此节点有后续分支「'+child.name+'」，请先处理后续节点。';
 const review=node.kind==='candidate'&&await pendingArchivedReview(service,project.id,page.id,node.id,node.preview.sha256);
 if(review)return '此节点有进行中或待核对的独立补审，请先处理原请求 '+review;
 const versions=new Set([node.id,node.versionId]);
 if(node.legacyLayoutKey?.startsWith('component-restoration:'))
  versions.add(node.legacyLayoutKey.slice('component-restoration:'.length));
 for(const adoption of page.imageVersionCanvas?.adoptions??[])
  if(adoption.nodeId===nodeId)versions.add(adoption.versionId);
 for(const reference of project.referencePlanning?.references??[])
  if(versions.has(reference.source?.candidateId)||versions.has(reference.source?.versionId))versions.add(reference.id);
 const task=pendingDeletionTask(project,page.id,versions);
 if(task)return '此节点'+task.reason;
 const [production,delivered,restylePending]=await Promise.all([
  readCanvasProductionRecords(service,project.id,page.id),
  formalVersions(service,project,page.id),
  pendingCanvasRestyle(service,project,page.id,versions),
 ]);
 if(restylePending)return '此节点有进行中或待核对的换风格任务，请先处理原请求 '+restylePending.requestId;
 const active=pendingCanvasProduction(production,versions);
 if(active)return '此节点有进行中或待核对的组件制作，请先处理原请求 '+active.requestId;
 if([...versions].some(versionId=>delivered.has(versionId))||
   page.imageVersionCanvas?.adoptions?.some(adoption=>delivered.has(adoption.versionId)&&versions.has(adoption.componentSource?.versionId)))
  return '此节点的保存版已用于正式交付。';
 return null;
}

export async function imageVersionNodeDeletion(service,projectId,pageId,{nodeId,versionId,revision},{remove=false}={}){
 if(![projectId,pageId,nodeId,versionId].every(validId))throw service.editError('请核对要删除的图版节点。',400);
 async function check(project){
  const revision=project.revision;
  const page=service.pageFor(project,pageId);
  const canvas=imageVersionCanvas(project,pageId);
  const node=canvas.nodes.find(item=>item.id===nodeId);
  if(!node||node.versionId!==versionId)throw service.editError('图版已变化，请重新打开节点详情。',409);
  const reason=await imageVersionDeletionBlocker(service,project,page,nodeId);
  if(canvas.currentOriginalId!==nodeId)return {revision,reason};
  const originals=originalSwitchOptions(project,page,nodeId).choices.map(({id,name})=>({id,name}));
  return {revision,originals,reason:originals.length?reason:'这是当前原图，请先添加另一版原图。'};
 }
 if(!remove)return check(await service.readCanvasProject(projectId));
 return service.protectHistoryDuring(projectId,async()=>{
  await service.open(projectId,{onlyIfClosed:true});
  const project=service.current(projectId);
  if(project.revision!==revision)throw service.editError('工程已变化，请重新核对要删除的节点。',409);
  const {reason}=await check(project);
  if(reason)throw service.editError(reason,409);
  return service.save(projectId,{imageVersionNodePresence:{pageId,nodeId,deleted:true}},revision);
 });
}
