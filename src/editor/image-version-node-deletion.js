import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {validId} from './canvas-sources.js';
import {readCanvasProductionRecords} from './canvas-component-production.js';
import {hasPendingCanvasRestyle} from './canvas-restyle.js';
import {imageVersionCanvas} from './image-version-canvas.js';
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

async function hasPendingArchivedReview(service,project,page,node){
 if(node.kind!=='candidate')return false;
 const job=await routedRequestStore(service,'archived-visual-review').snapshotRequest(archivedReviewRequestId(node.id));
 if(!job)return false;
 const {kind,projectId,pageId,candidateId,candidateSha256}=job.context;
 return kind==='archived-visual-review'&&projectId===project.id&&pageId===page.id&&candidateId===node.id&&
  candidateSha256===node.preview.sha256&&(job.pendingReturn||['submitting','queued','running','unknown'].includes(job.status));
}

export async function imageVersionDeletionBlocker(service,project,page,nodeId,{removing=[]}={}){
 const canvas=imageVersionCanvas(project,page.id);
 const node=canvas.nodes.find(item=>item.id===nodeId);
 if(!node)return '此图版已删除或不可用，请刷新画布。';
 if(canvas.currentOriginalId===nodeId)return '这是当前原图，请先撤销原图切换或添加另一版原图。';
 if(canvas.adoptedNodeId===nodeId)return '这是当前采用版，请先采用另一版。';
 const child=canvas.nodes.find(item=>item.parent?.nodeId===nodeId&&!removing.includes(item.id));
 if(child)return '此节点有后续分支「'+child.name+'」，请先处理后续节点。';
 if(await hasPendingArchivedReview(service,project,page,node))return '此节点有进行中或待核对的独立补审，请先处理原任务。';
 const versions=new Set([node.id,node.versionId]);
 if(node.legacyLayoutKey?.startsWith('component-restoration:'))
  versions.add(node.legacyLayoutKey.slice('component-restoration:'.length));
 for(const adoption of page.imageVersionCanvas?.adoptions??[])
  if(adoption.nodeId===nodeId)versions.add(adoption.versionId);
 for(const reference of project.referencePlanning?.references??[])
  if(versions.has(reference.source?.candidateId)||versions.has(reference.source?.versionId))versions.add(reference.id);
 if(canvas.requests.some(request=>!request.archived&&request.source.nodeId===nodeId&&
   ['queued','running','unknown','interrupted'].includes(request.status))||
   pendingResourceWork(project,undefined,{matches:record=>usesVersion(record,versions)}).length)
  return '此节点有进行中或待核对的任务，请先处理原任务。';
 const [production,delivered,restylePending]=await Promise.all([
  readCanvasProductionRecords(service,project.id,page.id),
  formalVersions(service,project,page.id),
  hasPendingCanvasRestyle(service,project,page.id,versions),
 ]);
 if(restylePending)return '此节点有进行中或待核对的换风格任务，请先处理原任务。';
 if(production.some(record=>versions.has(record.target.sourceVersionId)&&
   (record.authorityError||record.members.some(member=>['pending','in-progress','needs-attention'].includes(member.status)))))
  return '此节点有进行中或待核对的组件制作，请先处理原制作记录。';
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
  const node=imageVersionCanvas(project,pageId).nodes.find(item=>item.id===nodeId);
  if(!node||node.versionId!==versionId)throw service.editError('图版已变化，请重新打开节点详情。',409);
  const reason=await imageVersionDeletionBlocker(service,project,page,nodeId);
  return {revision,reason};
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
