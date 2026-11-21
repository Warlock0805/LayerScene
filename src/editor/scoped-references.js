import { ProjectError } from './project-service.js';
import { requestArtifact } from './portable-project.js';
import { pngSize } from './png.js';
import { digest } from './reference-planning.js';
import { isAbsolute, resolve } from 'node:path';

const fail=(message,status=400)=>{throw new ProjectError(message,status);};
export const scopedReferencePurposeLabels={layout:'布局',style:'整体风格',component:'局部组件'};
const labels=scopedReferencePurposeLabels;
const clean=(v,max)=>typeof v==='string'&&v.trim()&&v.length<=max?v.trim():null;
const key=b=>`${b?.purpose}:${typeof b?.scope==='string'?b.scope.replace(/\s/g,'').toLowerCase():''}`;

export async function checkScopedReference(service,planning,id,reference){
 const project=service.current(id),matches=()=>{const current=planning.state(id).references.find(r=>r.id===reference.id&&!r.deletedAt);return service.current(id)===project&&current&&['id','sha256','file','role','width','height'].every(k=>current[k]===reference[k])&&(project.portableRecovery||service.dataMigration||current.path===reference.path);};
 if(!matches())fail('参考图与冻结记录不符，请恢复原图后核对',409);
 let local,bytes;try{local=await requestArtifact(service,id,reference);bytes=await planning.image(id,reference.id);}catch(error){if(error.code==='ENOENT')fail('参考原图缺失：'+reference.name+'，请恢复原文件或重新导入',409);throw error;}const size=pngSize(bytes);
 if(!matches()||!isAbsolute(local.path)||resolve(service.directory(id),reference.file)!==resolve(local.path)||digest(bytes)!==reference.sha256||size.width!==reference.width||size.height!==reference.height)fail('参考图摘要、尺寸或归属路径已变化，请恢复原图后核对',409);
 return local;
}

export async function scopedReferenceInput(service,planning,id,value){
 if(value.referenceBindings===undefined)return {};
 if(!Array.isArray(value.referenceBindings)||value.referenceBindings.length>20)fail('每次最多使用20项参考绑定');
 const bindings=[];
 for(const b of value.referenceBindings){
  if(!b||!Object.hasOwn(labels,b.purpose)||!clean(b.scope,500)||b.notes!==undefined&&(typeof b.notes!=='string'||b.notes.length>2000))fail('每张参考须指定布局、整体风格或局部组件用途及适用范围');
  const ref=planning.state(id).references.find(r=>r.id===b.referenceId&&!r.deletedAt);
  if(!ref)fail('请选择工程中可读取的参考图片');
  await checkScopedReference(service,planning,id,ref);
  const binding={referenceId:ref.id,purpose:b.purpose,scope:b.scope.trim(),notes:b.notes?.trim()??'',reference:structuredClone(ref)};
  if(bindings.some(old=>old.referenceId===binding.referenceId&&key(old)===key(binding)))fail('同一图片、用途与范围只需绑定一次');
  bindings.push(binding);
 }
 const resolutions=value.referenceResolutions??[];
 if(!Array.isArray(resolutions)||resolutions.length>20)fail('参考优先选择无效');
 const selected=[];
 for(const b of bindings){
  const group=bindings.filter(other=>key(b)===key(other));
  if(group.length<2||selected.some(r=>key(r)===key(b)))continue;
  const matches=resolutions.filter(r=>r&&key(r)===key(b)&&group.some(item=>item.referenceId===r.referenceId));
  if(matches.length!==1)fail(`参考冲突：${labels[b.purpose]}“${b.scope}”有多张依据，请选择主要参考后保存`);
  selected.push({purpose:b.purpose,scope:b.scope,referenceId:matches[0].referenceId});
 }
 return {referenceBindings:bindings,referenceResolutions:selected};
}

export function scopedReferencePrompt(bindings=[],resolutions=[]){
 if(!bindings.length)return [];
 return ['多图参考按以下用途和适用范围分别执行。不同用途互不替代；显式绑定的整体布局和整体风格参考分别作为对应控制项的主要图片依据，截图和源版本提供其余保留内容；局部组件参考仅作用于指定目标，其余区域遵循整体风格与布局控制。相同用途和范围按明确选定的主要参考解决差异，其他图片仅补充不冲突的信息。若图片内容仍有无法按以上规则确定的关键冲突，停止并说明具体冲突，不自行扩大修改范围。',...bindings.map(b=>`${labels[b.purpose]}参考；适用范围：${b.scope}；要求：${b.notes||'依实际图片确定该范围内的设计特征'}；图片：${b.reference.path}；SHA-256 ${b.reference.sha256}${resolutions.some(r=>key(r)===key(b)&&r.referenceId===b.referenceId)?'；本范围主要参考':''}。`)];
}

export async function saveReferenceUsage(service,planning,id,input){
 return service.candidateOperation(id,async()=>{
  const project=service.current(id),page=service.pageFor(project,input.pageId),revision=project.revision;
  if(input.revision!==revision)fail('工程已变化，请重新打开素材管理后核对参考用途',409);
  const checked=await scopedReferenceInput(service,planning,id,input);
  if(!checked.referenceBindings)fail('请提供参考用途列表');
  if(service.current(id)!==project||project.revision!==revision)fail('工程已变化，请重新核对参考用途',409);
  const state=planning.state(id),previous=state.pageReferenceUsages?.[page.id];
  state.pageReferenceUsages??={};state.pageReferenceUsages[page.id]={...checked,updatedAt:new Date().toISOString()};project.revision++;
  try{await service.save(id);}catch(error){if(service.current(id)===project){if(previous)state.pageReferenceUsages[page.id]=previous;else delete state.pageReferenceUsages[page.id];if(project.revision===revision+1)project.revision=revision;}throw error;}
  return structuredClone(project);
 });
}

export function scopedReferenceIdentity(value={}){
 return {referenceBindings:(value.referenceBindings??[]).map(b=>({referenceId:b.referenceId,purpose:b.purpose,scope:b.scope,notes:b.notes??''})),referenceResolutions:value.referenceResolutions??[]};
}
