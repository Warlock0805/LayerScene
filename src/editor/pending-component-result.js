import {createHash} from 'node:crypto';
import {checkedQualifiedVersion} from './version-reuse.js';
import {styleProductionBatchKey} from './production-scope.js';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sameMembers=(a,b)=>Array.isArray(a)&&a.length===b.length&&new Set(a).size===a.length&&a.every(id=>b.includes(id));
function exactProductionBatches(all,batchIds,pageId,input){
 const selected=input.componentIds,expected=input.expectedScope?.members;
 if(input.expectedScope!==undefined&&!Array.isArray(expected))return [];
 const ready=expected?.map(member=>member?.componentId);
 return all.filter(batch=>{
  if(!batchIds.includes(batch.id)||batch.pageId!==pageId)return false;
  const members=batch.members.map(member=>member.componentId);
  if(ready&&!sameMembers(ready,members))return false;
  return selected===undefined||Array.isArray(selected)&&members.every(id=>selected.includes(id));
 });
}
function frozenStyleProductionBatches(all,creation,versions,draft){
 const {input}=draft.operation,frozen=input.listDigest===undefined?draft.sourceBasis?.formalProductionListDigest:input.listDigest;
 if(typeof frozen!=='string')return [];
 const keys=new Map(),archivedBatchIds=new Set();
 for(const revision of [creation,...(creation.planRevisions??[])]){
  const {plan,planReview,batchId}=revision;
  if(plan?.digest!==frozen||planReview?.planDigest!==frozen||typeof planReview.listDigest!=='string'||!Array.isArray(plan.rows))continue;
  const list=versions.find(version=>version.digest===planReview.listDigest&&version.basis?.creationId===creation.id&&version.basis?.pageId===creation.pageId);
  if(typeof list?.createdAt!=='string'||list.createdAt>draft.updatedAt)continue;
  const selected=input.componentIds??plan.rows.map(row=>row.id);
  if(!Array.isArray(selected)||!selected.length)continue;
  const ids=plan.rows.filter(row=>selected.includes(row.id)).map(row=>row.id);
  if(ids.length!==selected.length)continue;
  keys.set(styleProductionBatchKey(creation.id,planReview.listDigest,ids),planReview.listDigest);
  if(revision!==creation&&typeof batchId==='string')archivedBatchIds.add(batchId);
 }
 if(keys.size!==1)return [];
 const [[operationId,listDigest]]=keys;
 const historicalOperationId='style-page-'+creation.id;
 const candidates=all.filter(batch=>batch.listDigest===listDigest&&batch.createdAt<=draft.updatedAt&&
  (batch.operationId===operationId||batch.operationId===historicalOperationId&&archivedBatchIds.has(batch.id)));
 return exactProductionBatches(candidates,candidates.map(batch=>batch.id),creation.pageId,input);
}

// 关联已成功应用的原批次；提交意图未知时不据工程现状补造成功。
export async function pendingComponentResult(service,draft,{resultBatchId}={}){
 if(draft.stage!=='submitted')return null;
 const p=service.current(draft.projectId),{path,input}=draft.operation,all=p.sceneAssembly?.batches??[];
 if(!path.startsWith(`/api/projects/${p.id}/`))return null;
 const prior=draft.submissionReceipt;
 if(prior&&(prior.schema!=='pending-component-result-v1'||prior.projectId!==p.id||prior.draftId!==draft.id||prior.intentRequestId!==draft.requestId||prior.operationSha256!==hash(draft.operation)||!Array.isArray(prior.batchIds)||!prior.batchIds.length))return null;
 const exactIds=prior?.batchIds??(resultBatchId?[resultBatchId]:null);
 let batches;
 if(/\/continuous-create$/.test(path)){
  if(exactIds)batches=exactProductionBatches(all,exactIds,input.pageId,input);
  else batches=all.filter(b=>b.pageId===input.pageId&&b.listDigest===input.listDigest&&sameMembers(input.componentIds,b.members.map(m=>m.componentId)));
 }
 else if(/\/(?:style|restyle)-page-create$/.test(path)){
  const creation=p.stylePages?.creations.find(c=>c.id===input.creationId);
  if(!creation)return null;
  if(exactIds)batches=exactProductionBatches(all,exactIds,creation.pageId,input);
  else batches=frozenStyleProductionBatches(all,creation,p.referencePlanning?.versions??[],draft);
 }else if(/\/advance-assembly$/.test(path))batches=all.filter(b=>b.id===input.batchId);
 else if(/\/batch-components\/advance$/.test(path)){
  const review=p.batchComponentProduction?.batches.find(b=>b.batchId===input.batchId)?.reviews.find(r=>r.id===input.reviewId);
  if(!review?.confirmedAt)return null;
  const selected=draft.scope.readyPageIds,members=review.members.filter(m=>selected.includes(m.source.pageId));
  if(!members.length||members.some(m=>!m.assemblyBatchId))return null;
  batches=members.map(m=>all.find(b=>b.id===m.assemblyBatchId&&b.pageId===m.source.pageId&&b.listDigest===m.frozen?.listDigest));
 }else return null;
 if(prior)batches=batches.filter(b=>prior.batchIds.includes(b?.id));
 if(!batches.length||batches.some(b=>!b)||!/\/batch-components\/advance$/.test(path)&&batches.length!==1)return null;
 if(prior&&!sameMembers(prior.batchIds,batches.map(b=>b.id)))return null;
 if(batches.some(b=>!draft.scope.readyPageIds.includes(b.pageId)||!b.members.length))return null;
 const references=[];let local=true;
 for(const batch of batches)for(const member of batch.members){
  if(member.kind==='qualified-version'){await checkedQualifiedVersion(service,p.id,member.sourceComponentId,member.versionId);continue;}
  local=false;
  const task=p.componentGeneration?.tasks.find(t=>t.requestId===member.requestId&&t.projectId===p.id&&t.pageId===batch.pageId&&t.componentId===member.componentId&&t.approval?.id===member.approvalId&&t.source?.sha256===batch.source.sha256&&t.listDigest===(member.listDigest??batch.listDigest));
  if(!task)return null;
  references.push({namespace:'component',requestId:task.requestId});
 }
 return {references,receipt:{schema:'pending-component-result-v1',projectId:p.id,draftId:draft.id,intentRequestId:draft.requestId,operationSha256:hash(draft.operation),batchIds:batches.map(b=>b.id),kind:local?'local-component-reuse':'original-component-batch'}};
}
