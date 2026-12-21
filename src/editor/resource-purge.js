import {readFile,lstat,realpath,unlink} from 'node:fs/promises';
import {join,resolve,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {restorationResourceReferences} from './project-restoration-review.js';

const hash=value=>createHash('sha256').update(value).digest('hex');
const mentions=(value,keys)=>typeof value==='string'?keys.has(value):!!value&&typeof value==='object'&&Object.values(value).some(v=>mentions(v,keys));
const labels={reference:'参考图',version:'组件版本',page:'页面'};
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
async function checkedFile(s,id,file){
 const directory=s.directory(id),root=await realpath(directory),parts=file.split('/');
 if((await lstat(directory)).isSymbolicLink()||!same(root,join(await realpath(s.root),id)))throw s.editError('工程目录已重定向，停止清理',409);
 if(!/^(assets|references)\/[0-9a-f-]{36}\.png$/.test(file))throw s.editError('待清理文件不在本工程素材范围内',409);
 for(let i=1;i<=parts.length;i++){
  const path=join(root,...parts.slice(0,i));let info;
  try{info=await lstat(path);}catch(e){if(e.code==='ENOENT')return null;throw e;}
  if(info.isSymbolicLink()||!same(await realpath(path),path)||(i<parts.length?!info.isDirectory():!info.isFile()))throw s.editError('素材路径已变化，停止清理',409);
 }
 const path=resolve(root,file),rel=relative(root,path);if(isAbsolute(rel)||rel.startsWith('..'))throw s.editError('素材路径超出工程范围',409);
 return {path,sha256:hash(await readFile(path))};
}
function resource(s,p,kind,resourceId){
 let item,file;
 if(kind==='reference'){item=p.referencePlanning?.references.find(r=>r.id===resourceId);if(item&&!item.deletedAt)throw s.editError('请先将参考图移入已删除参考图',409);file=item?.file;}
 else if(kind==='version'){item=p.versions.find(v=>v.id===resourceId);if(item&&!p.libraryTrash?.includes(resourceId))throw s.editError('请先将组件移入已删除组件',409);file=item?.originalFile;}
 else if(kind==='page')item=p.deletedPages?.find(r=>r.page.id===resourceId)?.page;
 else throw s.editError('清理资源类型无效');
 if(!item)throw s.editError('未找到待永久删除的'+labels[kind],404);
 return {item,file};
}
function dependencies(p,kind,resourceId,file,absolute,restorations){
 const keys=new Set([resourceId,...(file?[file]:[]),...(absolute?[absolute,absolute.replaceAll('\\','/'),absolute.replaceAll('/','\\')]:[])]),blockers=[],warnings=[];
 if(kind==='version'&&p.versions.some(version=>version.origin==='manual-revision'&&
    (version.parentVersionId===resourceId||version.id===resourceId&&version.protected)))
  blockers.push('此版本是受保护的人工修订或其原件，请保留以便恢复。');
 if(kind==='version'&&(mentions(p.colorVariantTracks,keys)||p.versions.some(v=>v.recipe?.baseVersionId===resourceId)))
  blockers.push('此版本仍用于配色历史或作为派生母版，请保留以便恢复。');
 if(kind!=='page')for(const page of [...p.pages,...(p.deletedPages??[]).map(r=>r.page)])if(mentions(page,keys))blockers.push('页面“'+page.name+'”仍在使用此素材，请先移除对应图层'+(p.deletedPages?.some(r=>r.page.id===page.id)?'或永久删除该页面':''));
 for(const style of p.styleLibrary?.versions??[])if(mentions(style,keys))blockers.push('正式风格“'+(style.name??style.id??'项目风格')+'”仍引用此资源，请保留该版本或处理对应风格依赖');
 if(kind!=='page'){
  const historicalPages=new Set([...(restorations?.get(resourceId)??[]),...(restorations?.get(file)??[])]);
  for(const name of historicalPages)blockers.push('页面“'+name+'”的还原保存版次仍在使用此素材');
  const fileKeys=new Set([...keys].filter(key=>key!==resourceId));
  if((p.referencePlanning?.references??[]).some(r=>r.id!==resourceId&&mentions(r,fileKeys)))blockers.push('其他参考图仍共用此原图文件');
  if(p.versions.some(v=>v.id!==resourceId&&mentions(v,fileKeys)))blockers.push('其他组件版本仍共用此原图文件');
 }
 const sections=[['组件分析',p.referencePlanning?.requests],['清单历史',p.referencePlanning?.versions],['清单批准',p.referencePlanning?.approvals],['整体视觉稿',p.visualDrafts],['组件制作与合格证据',p.componentGeneration],['对象修改',p.instanceEditing],['页面规划或装配',p.stylePages],['布局装配',p.sceneAssembly],['界面重新设计',p.sceneRedesign],['整套规划',p.suitePlanning],['版本同步',p.versionSync],['整体外观调整',p.sceneVisuals],['连续创作',p.continuousCreation]];
 for(const [label,value] of sections)if(mentions(value,keys))warnings.push(label+'保留历史记录；永久删除后不能再读取此资源，未返回的原请求不会因此被取消或重新派发');

 return {blockers,warnings};
}
export async function previewResourcePurge(s,id,input){
 const p=s.current(id),{kind,resourceId}=input,{item,file}=resource(s,p,kind,resourceId);
 const history=kind!=='page'&&await restorationResourceReferences(s,p);
 const deps=dependencies(p,kind,resourceId,file,file?resolve(s.directory(id),file):null,history);
 const pending=(p.resourcePurges??[]).find(r=>r.kind===kind&&r.resourceId===resourceId&&r.state==='removing');
 if(p.resourceBatchOperations?.some(r=>r.state==='removing'&&r.input.kind===kind&&r.input.resourceIds.includes(resourceId)))deps.blockers.push('此资源有尚未完成的批量清理，请按原批量范围重试');
 const files=[];if(file){const result=await checkedFile(s,id,file);if(result)files.push({file,sha256:result.sha256});}
 const name=item.name??p.components.find(c=>c.id===item.componentId)?.name??labels[kind];
 const value={kind,resourceId,name,revision:p.revision,files,...deps};
 return {...value,digest:hash(JSON.stringify(value)),...(pending?{retryInput:pending.input}: {})};
}
export {checkedFile as checkedPurgeFile,resource as purgeResourceDetails,dependencies as purgeDependencies};
export async function purgeResource(s,id,input){
 const p=s.current(id),{kind,resourceId}=input;
 if(input.confirmed!==true||typeof input.operationId!=='string'||! /^[\w-]{1,100}$/.test(input.operationId))throw s.editError('请在弹窗中明确确认永久删除');
 let record=p.resourcePurges?.find(r=>r.operationId===input.operationId);
 if(record){if(!isDeepStrictEqual(record.input,input))throw s.editError('永久删除操作已用于其他内容',409);if(record.state==='purged')return structuredClone(p);}
 else{
  if(p.resourcePurges?.some(r=>r.kind===kind&&r.resourceId===resourceId&&r.state==='removing'))throw s.editError('该资源清理尚未完成，请按原范围重试',409);
  const preview=await previewResourcePurge(s,id,input);
  if(input.revision!==preview.revision||input.previewDigest!==preview.digest)throw s.editError('工程或原文件已变化，请重新核对后永久删除',409);
  if(preview.blockers.length)throw s.editError(preview.blockers.join('；'),409);
  if(p.revision!==preview.revision)throw s.editError('工程已更新，请重新确认',409);
  record={operationId:input.operationId,kind,resourceId,input:structuredClone(input),files:preview.files,state:'removing'};
  (p.resourcePurges??=[]).push(record);p.revision++;await s.save(id);
 }
 try{
  const cleanupRevision=p.revision;
  const {file}=resource(s,p,kind,resourceId),restorations=kind!=='page'&&await restorationResourceReferences(s,p);
  const deps=dependencies(p,kind,resourceId,file,file?resolve(s.directory(id),file):null,restorations);
  if(deps.blockers.length)throw s.editError(deps.blockers.join('；'),409);
  for(const entry of record.files){const current=await checkedFile(s,id,entry.file);if(current&&current.sha256!==entry.sha256)throw s.editError('原图已变化，保留文件并停止清理',409);}
  for(const entry of record.files){const current=await checkedFile(s,id,entry.file);if(s.current(id)!==p||p.revision!==cleanupRevision)throw s.editError('清理期间工程已更新，请核对原范围后重试',409);if(current){if(current.sha256!==entry.sha256)throw s.editError('原图已变化，停止清理',409);await unlink(current.path);}}
  if(s.current(id)!==p||p.revision!==cleanupRevision)throw s.editError('清理期间工程已更新，请核对原范围后重试',409);
  const prior={references:p.referencePlanning?.references,versions:p.versions,libraryTrash:p.libraryTrash,components:p.components,deletedPages:p.deletedPages};
  if(kind==='reference')p.referencePlanning.references=p.referencePlanning.references.filter(r=>r.id!==resourceId);
  if(kind==='version'){const componentId=p.versions.find(v=>v.id===resourceId).componentId;p.versions=p.versions.filter(v=>v.id!==resourceId);p.libraryTrash=p.libraryTrash.filter(v=>v!==resourceId);p.components=p.components.filter(c=>c.id!==componentId||p.versions.some(v=>v.componentId===c.id));}
  if(kind==='page')p.deletedPages=p.deletedPages.filter(r=>r.page.id!==resourceId);
  record.state='purged';p.revision++;
  try{await s.save(id);}catch(error){
   if(kind==='reference'&&!p.referencePlanning.references.some(r=>r.id===resourceId))p.referencePlanning.references.push(prior.references.find(r=>r.id===resourceId));
   if(kind==='version'){
    if(!p.versions.some(v=>v.id===resourceId))p.versions.push(prior.versions.find(v=>v.id===resourceId));
    if(!p.libraryTrash.includes(resourceId))p.libraryTrash.push(resourceId);
    for(const component of prior.components)if(p.versions.some(v=>v.componentId===component.id)&&!p.components.some(c=>c.id===component.id))p.components.push(component);
   }
   if(kind==='page'&&!p.deletedPages.some(r=>r.page.id===resourceId))p.deletedPages.push(prior.deletedPages.find(r=>r.page.id===resourceId));
   record.state='removing';throw error;
  }
  s.history.forgetPurged(id,kind,[resourceId]);
  return structuredClone(p);
 }catch(error){throw s.editError('永久删除尚未完成：'+error.message+'。文件和条目可能已部分清理，请按原范围重试。',500);}
}
