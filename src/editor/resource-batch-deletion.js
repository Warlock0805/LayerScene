import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {resolve} from 'node:path';
import {unlink} from 'node:fs/promises';
import {checkedPurgeFile, purgeResourceDetails, purgeDependencies} from './resource-purge.js';
import {pendingCanvasRestyle} from './canvas-restyle.js';
import {readCanvasProductionRecords} from './canvas-component-production.js';
import {pendingArchivedReview,pendingCanvasProduction,pendingDeletionTask} from './image-version-node-deletion.js';
import {visualCanvasReviewPending,visualPageState,visualSourceName} from './page-state.js';
import {restorationResourceReferences} from './project-restoration-review.js';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const clone=value=>structuredClone(value);
export async function pageDeletionBlocker(service,p,pageId){
 const work=pendingDeletionTask(p,pageId);
 if(work)return work;
 for(const candidate of visualPageState(p,pageId).candidates.filter(visualCanvasReviewPending)){
  const review=await pendingArchivedReview(service,p.id,pageId,candidate.id,candidate.sha256);
  if(review)return {reason:'有进行中或待核对的独立补审任务，请先处理原请求 '+review,target:{nodeId:candidate.id}};
 }
 const restyle=await pendingCanvasRestyle(service,p,pageId);
 if(restyle)return {reason:'有进行中或待核对的换风格任务，请先处理原请求 '+restyle.requestId,target:{nodeId:restyle.sourceVersionId}};
 const production=pendingCanvasProduction(await readCanvasProductionRecords(service,p.id,pageId));
 if(production){
  const reason=production.authorityError||production.members.find(item=>item.status!=='qualified'&&item.reason)?.reason;
  return {reason:'有进行中或待核对的组件制作任务'+(reason?'（'+reason+'）':'')+'，请先处理原请求 '+production.requestId,
   target:{componentSource:production.target.sourceVersionId,componentRevision:production.target.revisionId}};
 }
 return null;
}
function selection(s,input){
 if(!input||!['page','version','reference','visual'].includes(input.kind)||!['delete','restore','purge'].includes(input.mode)||input.kind==='visual'&&input.mode==='purge')throw s.editError('资源操作类型无效');
 if(!Array.isArray(input.resourceIds)||!input.resourceIds.length||input.resourceIds.length>1000||input.resourceIds.some(id=>typeof id!=='string'||!id)||new Set(input.resourceIds).size!==input.resourceIds.length)throw s.editError('请选择 1 至 1000 个不同的条目');
}
function pending(p,kind,ids,operationId){
 return (p.resourceBatchOperations??[]).find(r=>r.operationId!==operationId&&r.state==='removing'&&r.input.kind===kind&&r.input.resourceIds.some(id=>ids.includes(id)));
}
export async function previewResourceBatch(s,id,input){
 selection(s,input);const p=s.current(id),{kind,mode,resourceIds}=input;
 if(input.revision!==p.revision)throw s.editError('工程已更新，请重新打开批量删除并核对范围',409);
 const blockers=[],warnings=[],members=[],files=[];
 const history=mode==='purge'&&kind!=='page'&&await restorationResourceReferences(s,p);
 const retry=pending(p,kind,resourceIds);
 const sameRetry=retry&&retry.input.mode===mode&&isDeepStrictEqual(retry.input.resourceIds,resourceIds);
 if(retry&&!sameRetry)blockers.push('所选条目有尚未完成的批量清理，请先按原范围重试');
 if(mode==='delete'&&kind==='page'&&p.pages.length-resourceIds.length<1)blockers.push('工程至少保留一个页面，请减少选择或先新建页面');
 for(const resourceId of resourceIds){
  let item,file;
  if(mode==='purge')({item,file}=purgeResourceDetails(s,p,kind,resourceId));
  else if(kind==='page')item=mode==='restore'?(p.deletedPages??[]).find(r=>r.page.id===resourceId)?.page:p.pages.find(page=>page.id===resourceId);
  else if(kind==='reference')item=p.referencePlanning?.references.find(r=>r.id===resourceId&&!!r.deletedAt===(mode==='restore'));
  else if(kind==='visual')item=p.visualDrafts?.candidates?.find(c=>c.id===resourceId&&!!p.visualSourceTrash?.includes(c.id)===(mode==='restore'));
  else item=p.versions.find(v=>v.id===resourceId&&!!p.libraryTrash?.includes(v.id)===(mode==='restore'));
  if(!item)throw s.editError('所选条目已变化或不存在，请重新选择：'+resourceId,409);
  const name=kind==='visual'?visualSourceName(p,item):kind!=='version'?item.name:(p.components.find(c=>c.id===item.componentId)?.name??'图片组件')+' · 版本 '+(p.versions.filter(v=>v.componentId===item.componentId).findIndex(v=>v.id===resourceId)+1);
  members.push({resourceId,name,...(file?{file}:{}),itemDigest:hash(item)});
  if(mode==='restore'&&kind==='page'&&p.pages.some(page=>page.id===resourceId))blockers.push('页面已存在，无法覆盖');
  if(mode==='restore'&&p.resourcePurges?.some(r=>r.kind===kind&&r.resourceId===resourceId&&r.state==='removing'))blockers.push('单项清理尚未完成，请先按原范围重试');
  if(mode==='delete'&&kind==='page'){
   const blocker=await pageDeletionBlocker(s,p,resourceId);
   if(blocker)blockers.push('“'+name+'”：'+blocker.reason);
   if(blocker?.target)members.at(-1).taskTarget=blocker.target;
  }
  if(mode==='purge'){
   if(p.resourcePurges?.some(r=>r.kind===kind&&r.resourceId===resourceId&&r.state==='removing'))blockers.push('“'+name+'”：单项清理尚未完成，请先按原范围重试');
   const deps=purgeDependencies(p,kind,resourceId,file,file?resolve(s.directory(id),file):null,history);
   blockers.push(...deps.blockers.map(message=>'“'+name+'”：'+message));warnings.push(...deps.warnings.map(message=>'“'+name+'”：'+message));
   if(file){const result=await checkedPurgeFile(s,id,file);if(result&&!files.some(f=>f.file===file))files.push({file,sha256:result.sha256});}
  }
 }
 const value={kind,mode,resourceIds,revision:p.revision,members,files,blockers,warnings};
 if(p.revision!==input.revision||s.current(id)!==p)throw s.editError('工程已更新，请重新核对',409);
 // 只恢复相同成员的原操作；不能在重试时扩大或缩小范围。
 return {...value,digest:hash(value),...(sameRetry?{retryInput:clone(retry.input)}:{})};
}
export async function deleteResourceBatch(s,id,input){
 selection(s,input);const p=s.current(id),{kind,mode,resourceIds}=input;
 if(input.confirmed!==true||typeof input.operationId!=='string'||! /^[\w-]{1,100}$/.test(input.operationId))throw s.editError('请先核对并确认批量删除范围');
 let record=p.resourceBatchOperations?.find(r=>r.operationId===input.operationId);
 if(record){if(!isDeepStrictEqual(record.input,input))throw s.editError('批量操作标识已有其他内容',409);if(record.state==='completed')return clone(p);}
 else{
  const preview=await previewResourceBatch(s,id,input);
  if(preview.blockers.length)throw s.editError(preview.blockers.join('；'),409);
  if(input.previewDigest!==preview.digest)throw s.editError('工程或原文件已变化，请重新核对删除范围',409);
  record={operationId:input.operationId,input:clone(input),members:preview.members,files:preview.files,state:mode==='purge'?'removing':'completed'};
  if(mode!=='purge'){
   const before={pages:p.pages,deletedPages:p.deletedPages,libraryTrash:p.libraryTrash,visualSourceTrash:p.visualSourceTrash,referencePlanning:p.referencePlanning,resourceBatchOperations:p.resourceBatchOperations,revision:p.revision};
   const history=s.history.entries.get(id),historyBefore=history?clone(history):null;if(kind!=='reference')s.history.record(p);
   if(kind==='page'&&mode==='restore'){
    p.pages=[...p.pages];for(const record of p.deletedPages.filter(r=>resourceIds.includes(r.page.id)).sort((a,b)=>a.index-b.index))p.pages.splice(Math.min(record.index,p.pages.length),0,record.page);
    p.deletedPages=p.deletedPages.filter(r=>!resourceIds.includes(r.page.id));
   }else if(kind==='page'){
    p.deletedPages=[...(p.deletedPages??[]),...p.pages.flatMap((page,index)=>resourceIds.includes(page.id)?[{page,index,deletedAt:new Date().toISOString()}]:[])];
    p.pages=p.pages.filter(page=>!resourceIds.includes(page.id));
   }else if(kind==='reference'){
    p.referencePlanning={...p.referencePlanning,references:p.referencePlanning.references.map(ref=>{if(!resourceIds.includes(ref.id))return ref;const next={...ref};if(mode==='restore')delete next.deletedAt;else next.deletedAt=new Date().toISOString();return next;})};
   }else{
    const key=kind==='visual'?'visualSourceTrash':'libraryTrash',trash=p[key]??[];
    p[key]=mode==='restore'?trash.filter(id=>!resourceIds.includes(id)):[...trash,...resourceIds];
   }
   p.resourceBatchOperations=[...(p.resourceBatchOperations??[]),record];p.revision++;
   try{await s.save(id);}catch(error){if(s.current(id)===p&&p.revision===before.revision+1){for(const [key,value] of Object.entries(before)){if(value===undefined)delete p[key];else p[key]=value;}if(historyBefore)s.history.entries.set(id,historyBefore);else s.history.entries.delete(id);}throw error;}
   if(kind==='page')s.bumpTargets(id,(mode==='restore'?p.pages:before.pages).filter(page=>resourceIds.includes(page.id)).flatMap(page=>page.instances.map(i=>i.id)));
   return clone(p);
  }
  (p.resourceBatchOperations??=[]).push(record);p.revision++;
 }
 // 每次恢复清理都先保存原范围，保存成功后才允许移除文件。
 await s.save(id);
 try{
  const revision=p.revision;
  const restorations=kind!=='page'&&await restorationResourceReferences(s,p);
  const unchanged=()=>{if(s.current(id)!==p||p.revision!==revision)throw s.editError('清理期间工程已更新，请核对原范围后重试',409);};
  for(const member of record.members){
   const {item,file}=purgeResourceDetails(s,p,kind,member.resourceId);
   if(file!==member.file||hash(item)!==member.itemDigest)throw s.editError('“'+member.name+'”已变化，停止清理',409);
   const deps=purgeDependencies(p,kind,member.resourceId,file,file?resolve(s.directory(id),file):null,restorations);
   if(deps.blockers.length)throw s.editError('“'+member.name+'”：'+deps.blockers.join('；'),409);
  }
  for(const entry of record.files){const current=await checkedPurgeFile(s,id,entry.file);if(current&&current.sha256!==entry.sha256)throw s.editError('原图已变化，保留文件并停止清理',409);}
  unchanged();
  for(const entry of record.files){const current=await checkedPurgeFile(s,id,entry.file);unchanged();if(current){if(current.sha256!==entry.sha256)throw s.editError('原图已变化，停止清理',409);await unlink(current.path);}}
  unchanged();
  const before={versions:p.versions,libraryTrash:p.libraryTrash,components:p.components,deletedPages:p.deletedPages,references:p.referencePlanning?.references};
  if(kind==='page')p.deletedPages=p.deletedPages.filter(r=>!resourceIds.includes(r.page.id));
  else if(kind==='reference')p.referencePlanning.references=p.referencePlanning.references.filter(ref=>!resourceIds.includes(ref.id));
  else{
   p.versions=p.versions.filter(v=>!resourceIds.includes(v.id));p.libraryTrash=p.libraryTrash.filter(id=>!resourceIds.includes(id));
   const componentIds=new Set(before.versions.filter(v=>resourceIds.includes(v.id)).map(v=>v.componentId));
   p.components=p.components.filter(c=>!componentIds.has(c.id)||p.versions.some(v=>v.componentId===c.id));
  }
  record.state='completed';p.revision++;
  try{await s.save(id);}catch(error){
   if(kind==='page'){for(const entry of before.deletedPages.filter(r=>resourceIds.includes(r.page.id)))if(!p.deletedPages.some(r=>r.page.id===entry.page.id))p.deletedPages.push(entry);}
   else if(kind==='reference'){for(const ref of before.references.filter(r=>resourceIds.includes(r.id)))if(!p.referencePlanning.references.some(r=>r.id===ref.id))p.referencePlanning.references.push(ref);}
   else if(kind==='version'){
    for(const version of before.versions.filter(v=>resourceIds.includes(v.id)))if(!p.versions.some(v=>v.id===version.id))p.versions.push(version);
    for(const resourceId of resourceIds)if(!p.libraryTrash.includes(resourceId))p.libraryTrash.push(resourceId);
    for(const component of before.components)if(p.versions.some(v=>v.componentId===component.id)&&!p.components.some(c=>c.id===component.id))p.components.push(component);
   }
   record.state='removing';throw error;
  }
  const history=s.history.entries.get(id);if(history)for(const key of ['past','future'])history[key]=history[key].filter(snapshot=>kind==='page'?![...snapshot.pages,...(snapshot.deletedPages??[]).map(r=>r.page)].some(page=>resourceIds.includes(page.id)):kind==='reference'?!snapshot.referencePlanning?.references.some(ref=>resourceIds.includes(ref.id)):!snapshot.versions.some(v=>resourceIds.includes(v.id)));
  return clone(p);
 }catch(error){throw s.editError('批量永久删除尚未完成：'+error.message+'。文件可能已部分清理，请按原范围重试。',500);}
}
