import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createSkillAdapter } from './component-generation.js';
import { archivedQualification } from './portable-project.js';
import { pngSize } from './png.js';
const copy=v=>structuredClone(v);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export function deliveredComponentVersion(project,task){
 if(!task?.deliveredVersionId)return null;
 const version=project.versions?.find(v=>v.id===task?.deliveredVersionId),g=version?.generation;
 return version?.sha256&&g&&task.contractSha256&&task.attempt?.attempt_id&&g.taskId===task.id&&g.requestId===task.requestId&&g.approvalId===task.approval?.id&&g.componentId===task.componentId&&g.contractSha256===task.contractSha256&&g.attemptId===task.attempt.attempt_id&&g.listDigest===task.listDigest&&g.interfaceVersionId===task.interfaceVersionId&&project.components?.some(c=>c.id===version.componentId)?version:null;
}
export function qualifiedVersion(service,id,componentId,versionId) {
 const p=service.current(id),version=p.versions.find(v=>v.id===versionId&&v.componentId===componentId),g=version?.generation;
 const task=p.componentGeneration?.tasks.find(t=>t.id===g?.taskId);
 if(!version||!p.components.some(c=>c.id===componentId))throw service.editError(`组件版本不可用：${componentId} / ${versionId}`,404);
 if(!g||!task||g.requestId!==task.requestId||g.approvalId!==task.approval?.id||g.componentId!==task.componentId||g.contractSha256!==task.contractSha256||!version.sha256)throw service.editError(`组件版本尚无合格来源：${versionId}`,409);
 return {version,task};
}
export async function checkedQualifiedVersion(service,id,componentId,versionId) {
 const {version,task}=qualifiedVersion(service,id,componentId,versionId),bytes=await service.asset(id,versionId);
 if(hash(bytes)!==version.sha256)throw service.editError(`合格原图摘要不符：${versionId}，请恢复原素材`,409);
 const adapter=service.reuseAdapter??createSkillAdapter({runtime:service.workflowRuntime}),root=join(service.directory(id),'generation',task.id);
 let qualification;
 try{
  qualification=await archivedQualification(service,id,version)??await adapter({operation:'delivery',operation_id:randomUUID(),arguments:{},output:join(root,'workflow'),evidence:join(root,'evidence'),task:task.id,workflow:task.workflow,owner:`layerscene-${task.id}`});
  if(qualification.summary?.qualification?.all_qualified!==true||qualification.sha256!==version.sha256||hash(await readFile(qualification.path))!==version.sha256)throw new Error('原skill合格交付与具体版本不符');
 }catch(error){throw service.editError(`合格来源不可用：${versionId}；${error.code==='ENOENT'?'原审核证据或交付原图缺失':error.message}`,409);}
 return {version,task,qualification};
}
export function checkReuseAssessment(service,value) {
 if(typeof value!=='string'||!value.trim()||value.length>4000)throw service.editError('请记录造型、功能、固定内容、颜色、材质和状态的复用依据',400);
}
export async function placeVersion(service,id,input) {
 const p=service.current(id);service.pageFor(p,input.pageId);
 if(typeof input.pageId!=='string')throw service.editError('请明确目标页面',400);
 if(typeof input.operationId!=='string'||!/^[\w-]{1,100}$/.test(input.operationId))throw service.editError('需要稳定的操作标识',400);
 const operations=p.reuseOperations??=[],prior=operations.find(o=>o.operationId===input.operationId);
 if(prior){if(!isDeepStrictEqual(prior.input,input))throw service.editError('复用操作标识已有其他内容',409);await service.save(id);return copy(p);}
 if(input.assessment!==undefined&&(typeof input.assessment!=='string'||input.assessment.length>4000))throw service.editError('补充复用说明须为不超过4000字的文本',400);
 const assessment='用户手动选择该具体原版本；沿用原版造型、功能外观、固定内容、颜色、材质及已有状态，创建独立布局实例；普通文案由独立文字层承载。目标页的新功能和状态另行规划与审核。'+(input.assessment?.trim()?` 用户补充：${input.assessment.trim()}`:'');
 if(input.usage!==undefined&&!['reuse','state-variant'].includes(input.usage))throw service.editError('请选择复用或已有状态变体',400);
 const {version}=await checkedQualifiedVersion(service,id,input.componentId,input.versionId);
 if(service.current(id)!==p)throw service.editError('复用期间工程已重开，请核对目标页面',409);
 const page=service.pageFor(p,input.pageId);qualifiedVersion(service,id,input.componentId,input.versionId);
 const component=p.components.find(c=>c.id===version.componentId),scale=Math.min(1,page.width/version.width,page.height/version.height);
 const instance={id:randomUUID(),type:'image',name:component.name,componentId:version.componentId,versionId:version.id,x:0,y:0,width:version.width*scale,height:version.height*scale,rotation:0,reuse:{kind:'qualified-version',usage:input.usage??'reuse',assessment,source:{taskId:version.generation.taskId,versionId:version.id,sha256:version.sha256}}};
 service.history.record(p);page.instances.push(instance);operations.push({operationId:input.operationId,input:copy(input),instanceId:instance.id});p.reuseOperations=operations;p.revision++;await service.save(id);return copy(p);
}

export async function placeImportedVersion(service,id,input){
 const project=service.current(id);service.pageFor(project,input.pageId);
 if(typeof input.pageId!=='string'||typeof input.operationId!=='string'||! /^[\w-]{1,100}$/.test(input.operationId))throw service.editError('请明确目标页面和稳定的放置操作标识');
 const operations=project.importedPlacementOperations??[],prior=operations.find(o=>o.operationId===input.operationId);
 if(prior){if(!isDeepStrictEqual(prior.input,input))throw service.editError('放置操作标识已有其他内容',409);await service.save(id);return copy(project);}
 const version=project.versions.find(v=>v.id===input.versionId&&v.componentId===input.componentId),component=project.components.find(c=>c.id===version?.componentId);
 if(!version||!component||project.libraryTrash?.includes(version.id))throw service.editError('导入素材版本不可用，请先恢复或重新选择',404);
 if(version.generation)throw service.editError('制作组件须使用原合格版本复用入口',409);
 const bytes=await service.asset(id,version.id),size=pngSize(bytes),sha256=hash(bytes);
 if(size.width!==version.width||size.height!==version.height||version.sha256&&sha256!==version.sha256)throw service.editError('导入素材摘要或尺寸已变化，请恢复原图',409);
 if(service.current(id)!==project)throw service.editError('工程已变化，请重新核对放置目标',409);
 const page=service.pageFor(project,input.pageId),scale=Math.min(1,page.width/version.width,page.height/version.height);
 const instance={id:randomUUID(),type:'image',name:component.name,componentId:component.id,versionId:version.id,x:0,y:0,width:version.width*scale,height:version.height*scale,rotation:0,reuse:{kind:'imported-version',source:{versionId:version.id,sha256}}};
 const before=copy(project),revision=project.revision;page.instances.push(instance);project.importedPlacementOperations=[...operations,{operationId:input.operationId,input:copy(input),instanceId:instance.id}];project.revision++;
 try{await service.save(id);}catch(error){
  if(service.current(id)===project){
   const index=page.instances.findIndex(i=>i.id===instance.id);if(index>=0)page.instances.splice(index,1);
   project.importedPlacementOperations=project.importedPlacementOperations.filter(o=>o.operationId!==input.operationId);
   if(!before.importedPlacementOperations&&!project.importedPlacementOperations.length)delete project.importedPlacementOperations;
   if(project.revision===revision+1)project.revision=revision;
  }
  throw error;
 }
 service.history.record(before);return copy(project);
}
