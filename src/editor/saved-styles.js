import { mkdir, readFile, writeFile, lstat } from 'node:fs/promises';
import { resolve, relative, isAbsolute, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { digest } from './reference-planning.js';
import { pngSize } from './png.js';
import { isVisualCandidateRemoved, visualPageState, visualStyleCanvasSource } from './page-state.js';
import { assertVisualCandidateReviewed, visualArtifact } from './visual-preservation.js';
import {importedProductionExperience,preserveImportedExperienceEvidence} from './production-experience.js';
const copy=v=>structuredClone(v);
const text=(v,max=10000)=>typeof v==='string'&&v.trim()&&v.length<=max;
const fail=(s,message)=>{throw s.editError(message,409);};
const styles=(s,id)=>s.current(id).savedStyles?.styles??[];
export async function readStyleImage(s,id,ref){
 const root=resolve(s.directory(id)),path=resolve(root,ref.file??''),within=relative(root,path);
 if(!within||within.startsWith('..')||isAbsolute(within))fail(s,'风格图片路径不属于当前工程');
 for(let p=path;p!==root;p=dirname(p))if((await lstat(p)).isSymbolicLink())fail(s,'风格图片路径包含链接，请恢复工程内原图');
 const data=await readFile(path);let size;try{size=pngSize(data);}catch{fail(s,'风格图片无法读取为有效 PNG，请恢复原图');}
 if(digest(data)!==ref.sha256||size.width!==ref.width||size.height!==ref.height)fail(s,'风格图片摘要或尺寸不符，请恢复原图');
 return data;
}
export function verifyStyleRecord(s,style){
 const {digest:sha,...body}=style;
 if(digest(body)!==sha)fail(s,'已保存风格记录摘要不符，请恢复原记录');
}
export function checkedStyleRules(s,input){
 if(!text(input.name,120)||!input.rules||!['palette','shape','material'].every(k=>text(input.rules[k]))||Object.keys(input.rules).some(k=>!['palette','shape','material','effects'].includes(k))||input.rules.effects!==undefined&&!text(input.rules.effects))
  fail(s,'请填写风格名称、配色、造型和材质说明');
 return Object.fromEntries(Object.entries(input.rules).map(([key,value])=>[key,value.trim()]));
}
export async function resolveSavedStyle(s,id,styleId,{forUse=true}={}){
 const style=styles(s,id).find(v=>v.id===styleId);if(!style)fail(s,'已保存风格不存在，请重新选用');
 verifyStyleRecord(s,style);
 if(forUse){
  const visual=s.current(id).visualDrafts,candidate=visual?.candidates.find(c=>c.id===style.source?.candidateId);
  if(candidate&&!visualStyleCanvasSource(candidate,visual.attempts.find(a=>a.id===candidate.attemptId)?.context))
   assertVisualCandidateReviewed(s,id,candidate);
 }
 for(const ref of style.references)await readStyleImage(s,id,ref);
 return copy(style);
}
export async function savedStyleImage(s,id,{styleId,referenceId}){
 const style=await resolveSavedStyle(s,id,styleId,{forUse:false}),ref=style.references.find(r=>r.id===referenceId);
 if(!ref)fail(s,'风格中未找到这张视觉依据');return readStyleImage(s,id,ref);
}
export async function savedStyles(s,id){
 const result=[];for(const style of styles(s,id)){try{result.push({...await resolveSavedStyle(s,id,style.id),available:true,warnings:[]});}catch(error){result.push({...copy(style),available:false,warnings:[error.code==='ENOENT'?'风格图片缺失，请恢复工程风格图片目录':error.message]});}}
 return {styles:result};
}
export async function frozenStyleArtifacts(s,id,style){
 verifyStyleRecord(s,style);
 for(const ref of style.references)await readStyleImage(s,id,ref);
 return style.references.map(r=>({...r,path:resolve(s.directory(id),r.file),role:'style'}));
}
// 跨工程读取只取磁盘快照，不打开来源工程或触碰其编辑历史。
export async function sourceReader(s,id,sourceProjectId){
 if(sourceProjectId===id)fail(s,'请从当前工程的已保存风格中选用');
 const project=(await s.list()).find(p=>p.id===sourceProjectId);if(!project)fail(s,'来源工程不可读取，请刷新风格列表或恢复来源工程');
 const snapshot=JSON.parse(await readFile(resolve(s.directory(sourceProjectId),'project.json'),'utf8'));
 if(snapshot.id!==sourceProjectId)fail(s,'来源工程身份不符，请恢复来源记录');
 return {project,reader:{current:()=>snapshot,directory:()=>s.directory(sourceProjectId),editError:(...a)=>s.editError(...a)}};
}
export async function savedStyleSources(s,id){
 s.current(id);const result=[];
 for(const project of await s.list())if(project.id!==id){
  try{const {reader}=await sourceReader(s,id,project.id);for(const style of (await savedStyles(reader,project.id)).styles)result.push({...style,sourceProject:{id:project.id,name:project.name}});}catch(error){result.push({sourceProject:{id:project.id,name:project.name},available:false,warnings:[error.message]});}
 }
 return {styles:result};
}
export async function savedStyleSourceImage(s,id,input){
 s.current(id);const {reader}=await sourceReader(s,id,input.sourceProjectId);return savedStyleImage(reader,input.sourceProjectId,input);
}
export async function importSavedStyle(s,id,input){
 const p=s.current(id),library=p.savedStyles??{styles:[],operations:[]};
 if(!text(input.operationId,100)||! /^[\w-]+$/.test(input.operationId))fail(s,'需要稳定的风格选用操作标识');
 const prior=library.operations.find(o=>o.operationId===input.operationId);
 if(prior){if(prior.inputDigest!==digest(input))fail(s,'风格选用标识已有其他内容');return {style:await resolveSavedStyle(s,id,prior.styleId),project:copy(p),replayed:true};}
 const {project,reader}=await sourceReader(s,id,input.sourceProjectId),original=await resolveSavedStyle(reader,input.sourceProjectId,input.styleId);
 if(input.styleDigest!==original.digest)fail(s,'来源风格版本已变化，请刷新预览后重新选用');
 const signature=JSON.stringify(p),styleId=randomUUID(),references=[];
 for(const [index,ref]of original.references.entries()){
  const data=await readStyleImage(reader,input.sourceProjectId,ref),file=`references/saved-styles/${styleId}/${index}.png`;
  await mkdir(dirname(resolve(s.directory(id),file)),{recursive:true});await writeFile(resolve(s.directory(id),file),data,{flag:'wx'});
  references.push({...copy(ref),id:randomUUID(),file,importedFrom:{projectId:project.id,styleId:original.id,styleDigest:original.digest,referenceId:ref.id}});
 }
 if(s.current(id)!==p||JSON.stringify(p)!==signature)fail(s,'选用期间当前工程已变化，请重新选用风格');
 const {digest:oldDigest,...body}=copy(original);
 const style={...body,id:styleId,number:library.styles.length+1,references,previewReferenceId:references[original.references.findIndex(r=>r.id===original.previewReferenceId)].id,importedFrom:{projectId:project.id,projectName:project.name,styleId:original.id,styleNumber:original.number,styleDigest:original.digest,...(original.importedFrom?{upstream:copy(original.importedFrom)}:{})},createdAt:new Date().toISOString()};style.digest=digest(style);
 const previous=p.savedStyles,previousExperience=p.productionExperience,experience=importedProductionExperience(previousExperience,reader.current(),original);
 await preserveImportedExperienceEvidence(s,id,experience,reader);
 p.savedStyles={styles:[...library.styles,style],operations:[...library.operations,{operationId:input.operationId,inputDigest:digest(input),styleId}]};p.productionExperience=experience;p.revision++;
 try{await s.save(id);}catch(error){if(previous===undefined)delete p.savedStyles;else p.savedStyles=previous;if(previousExperience===undefined)delete p.productionExperience;else p.productionExperience=previousExperience;p.revision--;throw error;}
 return {style:copy(style),project:copy(p)};
}
export async function saveStyle(s,id,input,{global=false,styleNode}={}){
 const p=s.current(id),library=p.savedStyles??{styles:[],operations:[]};
 if(!text(input.operationId,100)||! /^[\w-]+$/.test(input.operationId))fail(s,'需要稳定的风格保存操作标识');
 if(global){
  const result=await s.globalStyles.create(p,input,async()=>{
   if(input.node!==undefined)return readStyleNodeSources(s,id,p,input,styleNode);
   const {source,sources,validate}=styleSources(s,id,p,input);
   return {source,sources:await Promise.all(sources.map(async ref=>({...ref,bytes:await readStyleImage(s,id,ref)}))),validate};
  });
  return {...result,project:copy(p)};
 }
 const prior=library.operations.find(o=>o.operationId===input.operationId);
 if(prior){if(prior.inputDigest!==digest(input))fail(s,'风格保存标识已有其他内容');const style=await resolveSavedStyle(s,id,prior.styleId);await s.save(id);return {style,project:copy(p),replayed:true};}
 const {source,sources,validate}=styleSources(s,id,p,input),styleId=randomUUID(),references=[];
 for(const [index,ref]of sources.entries()){
  const data=await readStyleImage(s,id,ref),refId=randomUUID(),file=`references/saved-styles/${styleId}/${index}.png`;
  await mkdir(dirname(resolve(s.directory(id),file)),{recursive:true});await writeFile(resolve(s.directory(id),file),data,{flag:'wx'});
  references.push({id:refId,name:ref.name,file,role:'style',sha256:digest(data),...pngSize(data),source:ref.source});
 }
 validate();
 const style={id:styleId,status:'saved',number:library.styles.length+1,name:input.name.trim(),rules:copy(input.rules),references,previewReferenceId:references[0].id,source,createdAt:new Date().toISOString()};style.digest=digest(style);
 const previous=p.savedStyles;
 p.savedStyles={styles:[...library.styles,style],operations:[...library.operations,{operationId:input.operationId,inputDigest:digest(input),styleId}]};p.revision++;
 try{await s.save(id);}catch(error){if(previous===undefined)delete p.savedStyles;else p.savedStyles=previous;p.revision--;throw error;}
 return {style:copy(style),project:copy(p)};
}
async function readStyleNodeSources(s,id,p,input,styleNode){
 checkedStyleRules(s,input);
 const {pageId,node:ref}=input;
 if(!ref||typeof ref!=='object'||!(/^[0-9a-f]{64}$/.test(ref.previewSha256??'')))throw styleNode.unavailable();
 const target={...ref,projectId:id,pageId};
 const {node,bytes,previewSha256}=await styleNode.read(p,target);
 const page=s.pageFor(p,pageId);
 const source={projectId:id,projectName:p.name,pageId,pageName:page.name,
  nodeId:node.id,versionId:node.versionId,sourceSha256:node.preview.sha256,previewSha256};
 const refs=explicitStyleReferences(s,id,p,input);
 const supplemental=await Promise.all(refs.map(async item=>({...item,bytes:await readStyleImage(s,id,item)})));
 return {source,sources:[{bytes,name:node.name,source},...supplemental],validate(){
  styleNode.match(s.current(id),target);
 }};
}

function explicitStyleReferences(s,id,p,input){
 const ids=input.referenceIds??[];if(!Array.isArray(ids)||new Set(ids).size!==ids.length)fail(s,'请选择有效的风格参考');
 return ids.map(refId=>{const ref=p.referencePlanning?.references.find(r=>r.id===refId&&!r.deletedAt&&r.role==='style');if(!ref)fail(s,'只能保存明确选用的风格参考，布局参考由新界面需求决定');return {...copy(ref),source:{projectId:id,referenceId:ref.id,originalFile:ref.file,sha256:ref.sha256}};});
}

function styleSources(s,id,p,input){
 checkedStyleRules(s,input);
 const page=s.pageFor(p,input.pageId),state=visualPageState(p,page.id),candidate=state.candidates.find(c=>c.id===input.candidateId),attempt=p.visualDrafts?.attempts.find(a=>a.id===candidate?.attemptId);
 const fromResult=input.fromResult===true;
 if(candidate&&isVisualCandidateRemoved(p,page,candidate.id))fail(s,'该图版已删除，请先恢复。');
 if(!candidate||!attempt?.context||!fromResult&&state.selection?.candidateId!==candidate.id)
  fail(s,fromResult?'当前界面的这张生图结果已不可用，请返回结果页重新选择':'请先明确选定当前界面的视觉稿，再保存其风格');
 if(!fromResult||!visualStyleCanvasSource(candidate,attempt.context))assertVisualCandidateReviewed(s,id,candidate);
 const refs=explicitStyleReferences(s,id,p,input);
 const inherited=attempt.context.savedStyle?.references??attempt.context.styleReferences??[];
 for(const ref of inherited)if(!refs.some(r=>r.sha256===ref.sha256))refs.push({...copy(ref),source:{projectId:id,savedStyleId:attempt.context.savedStyle?.id??null,referenceId:ref.id,originalFile:ref.file,sha256:ref.sha256}});
 const signature=JSON.stringify(p);
 const source={projectId:id,projectName:p.name,pageId:page.id,pageName:page.name,interfaceId:candidate.interfaceId??attempt.context.interfaceId,interfaceVersionId:candidate.id,candidateId:candidate.id,attemptId:candidate.attemptId,requestId:candidate.requestId,inputDigest:candidate.inputDigest,sourceSha256:candidate.sha256};
 source.sourceSha256=visualArtifact(candidate).sha256;
 const sources=[{...visualArtifact(candidate),name:'选定界面图',source:copy(source)},...refs];
 const validate=()=>{if(s.current(id)!==p||JSON.stringify(p)!==signature)fail(s,'保存期间工程已变化，请核对所选界面后重试');};
 return {source,sources,validate};
}
