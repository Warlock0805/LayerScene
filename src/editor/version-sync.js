import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { checkedQualifiedVersion, qualifiedVersion } from './version-reuse.js';
import { assertEditable } from './layer-operations.js';
const copy=value=>structuredClone(value);
const state=p=>p.versionSync??={previews:[],operations:[]};
const key=value=>`${value.pageId}:${value.instanceId}`;

async function checkPair(service,id,{componentId,source,target}){
 await checkedQualifiedVersion(service,id,componentId,source.id);
 await checkedQualifiedVersion(service,id,componentId,target.id);
}

export function prepareVersionSyncPreview(service,id,input) {
 if(!input||typeof input.componentId!=='string'||typeof input.sourceVersionId!=='string'||typeof input.targetVersionId!=='string'||input.sourceVersionId===input.targetVersionId)throw service.editError('请选择同一组件的不同源版本与目标版本');
 const source=copy(qualifiedVersion(service,id,input.componentId,input.sourceVersionId).version),target=copy(qualifiedVersion(service,id,input.componentId,input.targetVersionId).version);
 const pair={componentId:input.componentId,source,target};
 return {read:()=>checkPair(service,id,pair),commit:()=>savePreview(service,id,pair)};
}

async function savePreview(service,id,{componentId,source,target}) {
 const p=service.current(id);
 for(const version of [source,target])if(!isDeepStrictEqual(p.versions.find(v=>v.id===version.id),version))throw service.editError('版本来源已变化，请重新预览',409);
 const component=p.components.find(c=>c.id===componentId);
 const targets=p.pages.flatMap(page=>page.instances.filter(i=>i.type==='image'&&i.componentId===componentId&&i.versionId===source.id).map(instance=>({pageId:page.id,pageName:page.name,instanceId:instance.id,instanceName:instance.name,layerNumber:page.instances.indexOf(instance)+1,targetVersion:service.targetVersion(id,instance)})));
 const preview={id:randomUUID(),componentId:component.id,componentName:component.name,source,target,targets,createdAt:new Date().toISOString()};
 state(p).previews.push(preview);p.revision++;await service.save(id);return copy(preview);
}

function operation(service,id,input) {
 const p=service.current(id),s=state(p),prior=s.operations.find(o=>o.input.operationId===input.operationId);
 if(prior){if(!isDeepStrictEqual(prior.input,input))throw service.editError('同步操作标识已用于其他范围',409);return {p,s,prior};}
 const preview=s.previews.find(v=>v.id===input.previewId);
 if(!preview)throw service.editError('同步预览不存在，请重新选择版本并预览',404);
 if(!Array.isArray(input.targets)||!input.targets.length||input.targets.some(t=>!t||typeof t.pageId!=='string'||typeof t.instanceId!=='string')||new Set(input.targets.map(key)).size!==input.targets.length||input.targets.some(t=>!preview.targets.some(f=>key(t)===key(f))))throw service.editError('请明确勾选预览中的页面实例');
 return {p,s,preview};
}

export function prepareVersionSync(service,id,input) {
 if(!input||typeof input.operationId!=='string'||!/^[\w-]{1,100}$/.test(input.operationId))throw service.editError('同步需要稳定的操作标识');
 const initial=operation(service,id,input);
 const frozen=copy(initial.preview);
 return {
  async read(){
   if(initial.prior)return;
   try{await checkPair(service,id,frozen);}catch(error){return error.message;}
  },
  commit:failure=>applyVersionSync(service,id,input,frozen,failure)
 };
}

async function applyVersionSync(service,id,input,frozen,failure) {
 const current=operation(service,id,input);
 if(current.prior){await service.save(id);return {project:copy(service.current(id)),result:copy(current.prior.result)};}
 if(!isDeepStrictEqual(current.preview,frozen))throw service.editError('同步范围已变化，请重新预览',409);
 const {p,s,preview}=current;
 if([preview.source,preview.target].some(v=>!isDeepStrictEqual(p.versions.find(n=>n.id===v.id),v)))failure='源版本或目标版本来源已变化，请重新预览';
 const updates=[],items=input.targets.map(selected=>{
  const frozen=preview.targets.find(t=>key(t)===key(selected)),page=p.pages.find(v=>v.id===frozen.pageId),instance=page?.instances.find(i=>i.id===frozen.instanceId);
  const item={pageId:frozen.pageId,pageName:page?.name??frozen.pageName,instanceId:frozen.instanceId,instanceName:instance?.name??frozen.instanceName,layerNumber:frozen.layerNumber};
  if(!instance||service.targetVersion(id,instance)!==frozen.targetVersion)return {...item,status:'conflict',message:'对象已变化或已移除，请重新预览并选择范围'};
  if(failure)return {...item,status:'failed',message:failure};
  try{assertEditable(page,[instance],service.errorClass);}catch(error){return {...item,status:'failed',message:error.message};}
  updates.push(instance);return {...item,status:'success',message:'已同步并保留布局',sourceVersionId:preview.source.id,targetVersionId:preview.target.id};
 });
 if(updates.length){service.history.record(p);for(const instance of updates)instance.versionId=preview.target.id;service.bumpTargets(id,updates.map(i=>i.id));}
 const result={operationId:input.operationId,previewId:preview.id,componentId:preview.componentId,sourceVersionId:preview.source.id,targetVersionId:preview.target.id,items,completedAt:new Date().toISOString()};
 s.operations.push({input:copy(input),result});p.revision++;await service.save(id);return {project:copy(service.current(id)),result:copy(result)};
}
