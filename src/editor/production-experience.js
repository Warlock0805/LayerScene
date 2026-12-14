import {randomUUID,createHash} from 'node:crypto';
import {ProjectError,checkedId} from './project-service.js';
import {pageDraft,basisVersionId} from './page-state.js';
import {readFile,writeFile,mkdir,lstat} from 'node:fs/promises';
import {resolve,dirname,relative,isAbsolute} from 'node:path';

const copy=value=>structuredClone(value),digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail=message=>{throw new ProjectError(message,409);};
const text=value=>typeof value==='string'&&value.trim()&&value.length<=10000;
const successful=event=>!event.lateReturn&&event.application?.authority&&!event.application.authority.error;
const library=p=>p.productionExperience??{schemaVersion:1,experiences:[],feedback:[],operations:[]};
const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);

function frozenStyleEvidence(p,taskId){
 const task=p.componentGeneration?.tasks.find(t=>t.id===taskId),visual=p.visualDrafts?.attempts?.find(a=>a.id===task?.interfaceVersionId||a.context?.interfaceVersionId===task?.interfaceVersionId)?.context;
 let style=visual?.savedStyle,kind='saved';
 if(!style){
  kind='formal';
  const basis=p.referencePlanning?.versions?.find(d=>d.digest===task?.listDigest&&d.version===task?.listVersion)?.basis,creation=p.stylePages?.creations?.find(c=>c.id===basis?.creationId&&c.styleVersionId===basis?.styleVersionId&&c.style?.digest===basis?.styleDigest);
  style=visual?.styleVersionId?p.styleLibrary?.versions?.find(s=>s.id===visual.styleVersionId&&s.digest===visual.styleDigest):creation?.style;
 }
 if(!style||!text(style.id)||!sha(style.digest)||style.status!==(kind==='saved'?'saved':'formal')||!['palette','shape','material'].every(key=>text(style.rules?.[key]))||style.rules.effects!==undefined&&!text(style.rules.effects)||!Array.isArray(style.references)||!style.references.length||style.references.some(r=>!sha(r.sha256)))return null;
 const {digest:expected,...body}=style;if(digest(body)!==expected)return null;
 if(kind==='saved'&&(!text(style.source?.projectId)||!sha(style.source?.sourceSha256)))return null;
 if(kind==='formal'&&(!text(style.page?.id)||!text(style.pageDigest)))return null;
 const equivalenceKeys=[`${kind}:${style.id}`,`rules:${digest(['palette','shape','material','effects'].map(key=>(style.rules[key]??'').trim().replace(/\s+/g,' ').toLowerCase()))}`];
 if(kind==='saved'){
  equivalenceKeys.push(`source-image:${style.source.sourceSha256}`);
  if(style.legacy){
   if(!text(style.legacy.projectId)||!text(style.legacy.styleId)||!sha(style.legacy.styleDigest))return null;
   const originKey=`legacy:${style.legacy.projectId}:${style.legacy.styleId}`;
   if(style.id===style.legacy.styleId)equivalenceKeys[0]=originKey;
   else equivalenceKeys.push(originKey);
  }
  for(let origin=style.importedFrom;origin;origin=origin.upstream){if(!text(origin.projectId)||!text(origin.styleId)||!sha(origin.styleDigest))return null;equivalenceKeys.push(`saved:${origin.styleId}`,`legacy:${origin.projectId}:${origin.styleId}`);}
  for(const {source} of style.references)if(text(source?.savedStyleId)){
   equivalenceKeys.push(`saved:${source.savedStyleId}`);
   if(text(source.projectId))equivalenceKeys.push(`legacy:${source.projectId}:${source.savedStyleId}`);
  }
 }else{equivalenceKeys.push(`formal-page:${style.page.id}`);for(const reference of style.references)if(reference.role!=='style')equivalenceKeys.push(`source-image:${reference.sha256}`);}
 return {kind,styleId:style.id,styleDigest:style.digest,source:copy(kind==='saved'?style.source:{pageId:style.page.id,pageDigest:style.pageDigest,batchId:style.batchId}),importedFrom:copy(style.importedFrom??null),rules:copy(style.rules),references:style.references.map(r=>({id:r.id,sha256:r.sha256,source:copy(r.source??null)})),equivalenceKeys};
}

function distinctStyleFamilies(evidence){
 // 旧工程标识与全局标识不同。用冻结的原参考 ID 和摘要核对继承关系，附加参考不充当源图。
 const originals=new Set();
 for(const style of evidence)if(style.kind==='saved'&&text(style.source?.archivedIn?.projectId)){
  const original=style.references?.find(ref=>text(ref.id)&&ref.sha256===style.source.sourceSha256);
  if(original)originals.add(`${style.source.archivedIn.projectId}:${original.id}:${original.sha256}`);
 }
 const families=[];
 for(const style of evidence){
  const keys=new Set(style.equivalenceKeys);
  for(const ref of style.references??[])if(text(ref.source?.savedStyleId)&&originals.has(`${ref.source.projectId}:${ref.source.referenceId}:${ref.sha256}`))
   keys.add(`source-image:${ref.sha256}`);
  for(let index=families.length-1;index>=0;index--)if([...families[index]].some(key=>keys.has(key))){for(const key of families[index])keys.add(key);families.splice(index,1);}
  families.push(keys);
 }
 return families.length;
}

function sourceFor(p,taskId){
 const task=p.componentGeneration?.tasks?.find(t=>t.id===taskId);
 if(!task)fail('未找到本工程的来源制作任务');
 const version=p.versions.find(v=>v.generation?.taskId===task.id);
 const reviews=(task.events??[]).filter(e=>successful(e)&&['commit-reviewed','reject-reviewed'].includes(e.input?.operation)).map(e=>({operationId:e.operationId,operation:e.input.operation,at:e.at,arguments:copy(e.input.arguments)}));
 if(!task.candidate&&!version&&!reviews.length)fail('来源任务尚无已保存结果或实际审核，请先查看正常制作结果');
 const visual=p.visualDrafts?.attempts?.find(a=>a.id===task.interfaceVersionId||a.context?.interfaceVersionId===task.interfaceVersionId)?.context;
 const saved=visual?.savedStyle,styleKey=saved?.digest??visual?.styleDigest??task.source?.sha256;
 const designFacts={visualSpec:copy(task.identity?.visual_spec??null),ordinaryTexts:copy(task.ordinaryTexts??[]),textLayers:(p.pages.find(page=>page.id===task.pageId)?.instances??[]).filter(layer=>layer.type==='text'&&(task.ordinaryTexts??[]).some(text=>text.content===layer.content)).map(layer=>({id:layer.id,content:layer.content,role:layer.role}))};
 return {projectId:p.id,taskId:task.id,requestId:task.requestId,pageId:task.pageId,interfaceId:task.interfaceId,interfaceVersionId:task.interfaceVersionId,componentId:task.componentId,componentName:task.row.name,componentType:task.row.englishName,versionId:version?.id??null,sha256:version?.sha256??task.candidate?.result?.candidate_sha256??task.candidate?.candidate_sha256??null,sourceReferenceId:task.source.id,sourceSha256:task.source.sha256,styleKey,styleId:saved?.id??null,listVersion:task.listVersion,listDigest:task.listDigest,workflow:copy(task.workflow),specification:{outputType:task.row.outputType,description:task.row.description,route:task.approval.route,effectsKind:task.identity?.effects_kind??null},designFacts,reviews};
}
function scopeFor(source,kind='style'){
 if(!['style','component','general'].includes(kind))fail('经验范围须为风格、组件或通用条件');
 return {kind,styleKeys:[source.styleKey],componentType:source.componentType,specification:copy(source.specification)};
}
function candidate(source,{problem=null,improvement,boundary,scope='style'},feedbackId=null){
 return {id:randomUUID(),enabled:true,versions:[{number:1,status:'pending',createdAt:new Date().toISOString(),source:copy(source),problem,improvement,boundary,scope:scopeFor(source,scope),feedbackIds:feedbackId?[feedbackId]:[],validation:null}]};
}
export function productionExperienceState(service,id){
 const p=service.current(id),state=copy(library(p));
 return {...state,preparations:state.preparations??[],targets:p.pages.flatMap(page=>{
  const d=pageDraft(p,page.id),source=p.referencePlanning?.references?.find(r=>r.id===d?.basis?.visualBasis?.referenceId);
  return (d?.rows??[]).map(row=>{
   const snapshot=source?freezeProductionExperience(p,{pageId:page.id,interfaceVersionId:basisVersionId(p,d.basis),listDigest:d.digest,row,source,route:'transparent-first-v3'}):null;
   return {pageId:page.id,pageName:page.name,listDigest:d.digest,componentId:row.id,name:row.name,matching:{state:snapshot?.state??'unavailable',candidates:(snapshot?.candidates??[]).map(({experienceId,version,reason})=>({experienceId,version,reason}))}};
  });
 }),tasks:(p.componentGeneration?.tasks??[]).flatMap(task=>{try{return [sourceFor(p,task.id)];}catch{return [];}})};
}

const activeVersion=experience=>experience.versions.find(v=>v.number===(experience.activeVersion??experience.versions.at(-1)?.number));
const specificationMatches=(a,b)=>['outputType','route','description'].every(key=>a[key]===b[key]);
function styleKeysFor(p,{interfaceVersionId,source}){
 const visual=p.visualDrafts?.attempts?.find(a=>a.id===interfaceVersionId||a.context?.interfaceVersionId===interfaceVersionId)?.context;
 const style=visual?.savedStyle;
 const keys=new Set([...(style?[style.digest,style.source?.sourceSha256]:visual?.styleDigest?[visual.styleDigest]:[source?.sha256])].filter(Boolean));
 for(let origin=style?.importedFrom;origin;origin=origin.upstream)keys.add(origin.styleDigest);
 return keys;
}
export function freezeProductionExperience(p,target){
 const styleKeys=styleKeysFor(p,target),applications=[];
 for(const experience of library(p).experiences){
  const version=activeVersion(experience);
  if(experience.enabled!==true||version?.status!=='verified'||!version.validation?.sources?.length||!version.validation.feedbackIds?.length||!text(version.validation.evidence)||!text(version.improvement)||!text(version.boundary))continue;
  if(version.scope.componentType!==target.row.englishName||!specificationMatches(version.scope.specification,{...target.row,route:target.route}))continue;
  if(version.scope.kind==='general'){
   const evidence=version.validation.styleEvidence;if(!evidence?.length||distinctStyleFamilies(evidence)<2)continue;
  }else if(!version.scope.styleKeys.some(key=>styleKeys.has(key)))continue;
  if(target.effectsKind!==undefined&&version.scope.specification.effectsKind!==target.effectsKind)continue;
  applications.push({experienceId:experience.id,version:version.number,scope:copy(version.scope),improvement:version.improvement,boundary:version.boundary,source:copy(version.source),validation:copy(version.validation),...(experience.importedFrom?{importedFrom:copy(experience.importedFrom)}:{}),reason:version.scope.kind==='general'?'多个风格下已验证的同组件类型及制作规格':'风格来源、组件类型及制作规格一致'});
 }
 return {schemaVersion:1,state:target.effectsKind===undefined?'awaiting-specification':'frozen',frozenAt:new Date().toISOString(),target:{pageId:target.pageId,interfaceVersionId:target.interfaceVersionId,listDigest:target.listDigest,componentId:target.row.id,componentType:target.row.englishName,styleKeys:[...styleKeys],specification:{outputType:target.row.outputType,description:target.row.description,route:target.route,effectsKind:target.effectsKind??null}},...(target.effectsKind===undefined?{candidates:applications,applications:[]}:{applications})};
}
export async function prepareProductionExperience(service,id,input){
 return mutate(service,id,input,async(p,state)=>{
  const d=pageDraft(p,input.pageId),row=d?.rows.find(r=>r.id===input.componentId),source=p.referencePlanning?.references.find(r=>r.id===d?.basis.visualBasis.referenceId);
  if(!row||!source||input.listDigest&&input.listDigest!==d.digest)fail('当前清单或组件已变化，请重新查看');
  if(!['none','present'].includes(input.effectsKind))fail('请明确本件有无外部效果');
  const preparation={id:randomUUID(),kind:'experience-planning',dispatchGranted:false,...freezeProductionExperience(p,{pageId:input.pageId,interfaceVersionId:basisVersionId(p,d.basis),listDigest:d.digest,row,source,route:'transparent-first-v3',effectsKind:input.effectsKind})};
  (state.preparations??=[]).push(preparation);return {preparation};
 });
}
export async function controlProductionExperience(service,id,input){
 return mutate(service,id,input,async(p,state)=>{
  const experience=state.experiences.find(e=>e.id===input.experienceId),latest=experience?.versions.at(-1);
  if(!latest||latest.number!==input.version)fail('经验版本已变化，请重新查看当前记录');
  if(typeof input.enabled!=='boolean'&&input.targetVersion===undefined)fail('请选择启用、禁用或有验证依据的版本');
  if(input.targetVersion!==undefined){const version=experience.versions.find(v=>v.number===input.targetVersion);if(version?.status!=='verified'||!version.validation?.sources?.length||!text(version.validation.evidence))fail('只能回退到具有相应验证依据的已验证版本');experience.activeVersion=version.number;experience.versionPinned=true;}
  if(input.enabled!==undefined){if(typeof input.enabled!=='boolean')fail('经验启用状态无效');experience.enabled=input.enabled;}
  (experience.controls??=[]).push({at:new Date().toISOString(),enabled:experience.enabled,activeVersion:experience.activeVersion??latest.number});return {experience};
 });
}

// 风格依据已由调用方校验并复制到目标工程，经验保留来源快照和本地控制状态。
export function importedProductionExperience(previous,sourceProject,style){
 const state=copy(previous??{schemaVersion:1,experiences:[],feedback:[],operations:[]}),keys=new Set([style.digest,style.source?.sourceSha256]);
 for(let origin=style.importedFrom;origin;origin=origin.upstream)keys.add(origin.styleDigest);
 for(const original of library(sourceProject).experiences){
  if(!original.versions.some(v=>v.scope.kind==='general'||v.scope.styleKeys.some(key=>keys.has(key))))continue;
  const existing=state.experiences.find(e=>e.id===original.id);
  if(existing&&!existing.importedFrom)continue;
  const acquired=copy(original);acquired.versionPinned=false;acquired.importedFrom={projectId:sourceProject.id,experienceId:original.id,styleId:style.id,styleDigest:style.digest,acquiredAt:new Date().toISOString()};
  if(existing){acquired.enabled=existing.enabled&&original.enabled;acquired.controls=copy(existing.controls??[]);if(existing.versionPinned){acquired.activeVersion=existing.activeVersion;acquired.versionPinned=true;}state.experiences[state.experiences.indexOf(existing)]=acquired;}
  else state.experiences.push(acquired);
  for(const feedback of library(sourceProject).feedback.filter(f=>f.experienceId===original.id)){const index=state.feedback.findIndex(f=>f.id===feedback.id);if(index<0)state.feedback.push(copy(feedback));else state.feedback[index]=copy(feedback);}
 }
 return state;
}
export async function acquireProductionExperience(service,id,input){
 return mutate(service,id,input,async(p,state)=>{
  const {resolveSavedStyle,sourceReader}=await import('./saved-styles.js'),style=await resolveSavedStyle(service,id,input.styleId),origin=style.importedFrom;
  if(!origin)fail('请选择主动从其他工程选用的风格');
  const {reader}=await sourceReader(service,id,origin.projectId),original=await resolveSavedStyle(reader,origin.projectId,origin.styleId);
  if(original.digest!==origin.styleDigest)fail('来源风格摘要已变化，请核对原风格版本');
  const acquired=importedProductionExperience(state,reader.current(),original);
  await preserveImportedExperienceEvidence(service,id,acquired,reader);
  Object.assign(state,acquired);return {experiences:copy(state.experiences)};
 });
}
async function evidenceBytes(reader,source,kind){
 const p=reader.current(),record=kind==='source'?p.referencePlanning?.references?.find(r=>r.id===source.sourceReferenceId):p.versions?.find(v=>v.id===source.versionId),archived=source.evidenceImages?.projectId===p.id?source.evidenceImages[kind]:null;
 const file=archived?.file??record?.file??record?.originalFile,expected=kind==='source'?source.sourceSha256:source.sha256;
 if(archived&&archived.sha256!==expected)fail('经验图片索引与原来源摘要不符');
 if(typeof file!=='string')fail('经验来源图片缺失，请恢复对应工程文件');
 const root=resolve(reader.directory(p.id)),path=resolve(root,file),within=relative(root,path);
 if(!within||within.startsWith('..')||isAbsolute(within))fail('经验来源图片不属于工程');
 for(let at=path;at!==root;at=dirname(at))if((await lstat(at)).isSymbolicLink())fail('经验来源图片包含链接');
 const bytes=await readFile(path);if(createHash('sha256').update(bytes).digest('hex')!==expected)fail('经验来源图片摘要不符');return {bytes,sha256:expected};
}
export async function preserveImportedExperienceEvidence(service,id,state,reader){
 for(const experience of state.experiences.filter(e=>e.importedFrom?.projectId===reader.current().id)){
  checkedId(experience.id);
  const sources=[...experience.versions.flatMap(v=>[v.source,...(v.validation?.sources??[])]),...state.feedback.filter(f=>f.experienceId===experience.id).map(f=>f.source)];
  for(const source of sources){
   if(source.projectId!==reader.current().id&&source.evidenceImages?.projectId!==reader.current().id)continue;
   checkedId(source.taskId);
   const images={projectId:id,experienceId:experience.id};
   for(const kind of ['source','result']){
    if(kind==='result'&&!source.versionId)continue;
    const {bytes,sha256}=await evidenceBytes(reader,source,kind),file=`references/production-experience/${experience.id}/${source.taskId}/${kind}-${sha256}.png`,path=resolve(service.directory(id),file);
    await mkdir(dirname(path),{recursive:true});try{await writeFile(path,bytes,{flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;const existing=await readFile(path);if(!existing.equals(bytes))fail('本地经验图片与来源不符，请恢复原记录');}
    images[kind]={file,sha256};
   }
   source.evidenceImages=images;
  }
 }
}
export async function productionExperienceImage(service,id,{experienceId,taskId,kind}){
 const p=service.current(id),experience=library(p).experiences.find(e=>e.id===experienceId),source=experience&&[...experience.versions.flatMap(v=>[v.source,...(v.validation?.sources??[])]),...library(p).feedback.filter(f=>f.experienceId===experienceId).map(f=>f.source)].find(s=>s.taskId===taskId);
 if(!source)fail('未找到经验来源图片');
 return (await evidenceBytes({current:()=>p,directory:()=>service.directory(id)},source,kind)).bytes;
}
// 副本本地图片随工程迁移；来源工程、任务、验证与冻结记录仍保留原归属。
export function rebindProductionExperienceImages(project,sourceProjectId,projectId){
 const state=project.productionExperience;if(!state)return;
 const sources=[...(state.experiences??[]).flatMap(e=>e.versions.flatMap(v=>[v.source,...(v.validation?.sources??[])])),...(state.feedback??[]).map(f=>f.source)];
 for(const source of sources)if(source?.evidenceImages?.projectId===sourceProjectId)source.evidenceImages.projectId=projectId;
}
async function mutate(service,id,input,action){
 return service.candidateOperation(id,async()=>{
  if(typeof input.operationId!=='string'||! /^[\w-]{1,100}$/.test(input.operationId))fail('需要稳定的反馈操作标识');
  const p=service.current(id),previous=p.productionExperience,state=copy(library(p)),prior=state.operations.find(o=>o.operationId===input.operationId),inputDigest=digest(input);
  if(prior){if(prior.inputDigest!==inputDigest)fail('经验操作标识已有其他内容');await service.save(id);return {...copy(prior.result),project:copy(p),replayed:true};}
  const result=await action(p,state);state.operations.push({operationId:input.operationId,inputDigest,result:copy(result)});p.productionExperience=state;p.revision++;
  try{await service.save(id);}catch(error){if(previous===undefined)delete p.productionExperience;else p.productionExperience=previous;p.revision--;throw error;}
  return {...copy(result),project:copy(p)};
 });
}
export async function recordProductionFeedback(service,id,input){
 return mutate(service,id,input,async(p,state)=>{
  if(!text(input.feedback))fail('请填写实际结果反馈');
  if(input.improvement!==undefined&&!text(input.improvement)||input.boundary!==undefined&&!text(input.boundary)||input.problem!==undefined&&!text(input.problem))fail('来源问题、改进方法和适用边界须为具体说明');
  if(!['observation','problem','resolved'].includes(input.outcome??'observation'))fail('结果反馈类型无效');
  const source=sourceFor(p,input.taskId),feedback={id:randomUUID(),at:new Date().toISOString(),source,content:input.feedback.trim(),outcome:input.outcome??'observation',improvement:input.improvement?.trim()??null,boundary:input.boundary?.trim()??null,experienceId:input.experienceId??null};
  let experience=input.experienceId?state.experiences.find(e=>e.id===input.experienceId):null;
  if(input.experienceId&&!experience)fail('未找到需要补充反馈的经验');
  if(!experience){
   const rejected=source.reviews.find(r=>r.operation==='reject-reviewed');
   experience=candidate(source,{problem:feedback.outcome==='problem'?feedback.content:rejected?.arguments.reason??null,improvement:feedback.improvement,boundary:feedback.boundary??`${source.componentType}；${source.specification.outputType}；${source.specification.route}`,scope:input.scope},feedback.id);
   if(input.problem){experience.versions[0].problem=input.problem.trim();experience.versions[0].problemBasis='source-design';}
   else if(feedback.outcome==='problem')experience.versions[0].problemBasis='result-feedback';
   state.experiences.push(experience);feedback.experienceId=experience.id;
  }else if(input.problem&&input.problem.trim()!==experience.versions.at(-1).problem){
   const previous=experience.versions.at(-1);
   experience.versions.push({...copy(previous),number:previous.number+1,status:'pending',createdAt:new Date().toISOString(),problem:input.problem.trim(),problemBasis:'source-design',feedbackIds:[...previous.feedbackIds,feedback.id],validation:null});
   experience.activeVersion=experience.versions.at(-1).number;
  }
  state.feedback.push(feedback);return {feedback,experience};
 });
}
export async function verifyProductionExperience(service,id,input){
 return mutate(service,id,input,async(p,state)=>{
  const experience=state.experiences.find(e=>e.id===input.experienceId),previous=experience?.versions.at(-1);
  if(!previous||previous.number!==input.version)fail('经验版本已变化，请重新查看当前记录');
  if(!text(input.evidence))fail('请说明解决的问题、对应结果和适用边界');
  if(!previous.problem)fail('请补充来源问题或复用目标、实际改法，并结合制作结果与审核说明适用边界');
  const scope=input.scope??previous.scope.kind;
  if(!['style','component','general'].includes(scope))fail('经验适用范围无效');
  const feedback=state.feedback.filter(f=>f.experienceId===experience.id),resolved=feedback.filter(f=>f.outcome==='resolved');
  if(!resolved.length)fail('请补充实际制作结果的用户反馈，说明来源问题或复用目标是否已解决');
  if(feedback.findLast(f=>f.outcome!=='observation')?.outcome==='problem')fail('最新结果仍有问题，经验保持待验证');
  const verifiedSources=[];
  for(const record of resolved){
   const source=sourceFor(p,record.source.taskId),spec=previous.scope.specification;
   if(source.componentType!==previous.scope.componentType||['outputType','route','effectsKind'].some(key=>source.specification[key]!==spec[key]))fail('验证结果不符合本经验的组件类型与制作规格');
   if(scope!=='general'&&!previous.scope.styleKeys.includes(source.styleKey))fail('当前验证范围仅限对应风格，其他风格结果须单独验证适用条件');
   if(!source.versionId)fail('验证结果尚无已交付的合格素材版本');
   const version=p.versions.find(v=>v.id===source.versionId);await service.readQualifiedDelivery(id,version);
   const rejected=source.reviews.find(r=>r.operation==='reject-reviewed'),accepted=source.reviews.findLast(r=>r.operation==='commit-reviewed');
   const task=p.componentGeneration.tasks.find(t=>t.id===source.taskId);
   const correction=rejected&&task.events.some(e=>successful(e)&&e.application.work?.correction?.sources?.some(s=>s.operationId===rejected.operationId));
   const normalProduction=previous.problemBasis==='source-design'&&source.sourceSha256===previous.source.sourceSha256&&text(source.designFacts.visualSpec?.subject)&&text(source.designFacts.visualSpec?.exclusions);
   if((source.versionId===previous.source.versionId&&!(normalProduction||correction&&previous.problemBasis!=='result-feedback'))||!accepted)fail('缺少原始问题之后的制作结果及审核依据');
   if(normalProduction&&source.designFacts.ordinaryTexts.some(item=>!source.designFacts.visualSpec.exclusions.includes(item.content)||!source.designFacts.textLayers.some(layer=>layer.content===item.content)))fail('普通文字分离经验须有冻结排除要求及对应独立文字层的实际结果');
   if(!text(record.improvement)||!text(record.boundary))fail('结果反馈须说明实际采用的改法及其适用边界');
   verifiedSources.push(source);
  }
  const styleKeys=[...new Set(resolved.map(f=>f.source.styleKey))];
  const styleEvidence=scope==='general'?verifiedSources.map(source=>frozenStyleEvidence(p,source.taskId)):null;
  if(styleEvidence?.some(style=>!style))fail('通用经验需要每项结果实际冻结的风格身份及来源依据；匿名源图摘要不足以证明不同风格');
  if(scope==='general'&&distinctStyleFamilies(styleEvidence)<2)fail('通用经验需要多个可追溯的不同风格依据；同源保存、导入副本或相同风格规则不能作为多个风格');
  const latest=resolved.at(-1),next={...copy(previous),number:previous.number+1,status:'verified',createdAt:new Date().toISOString(),improvement:latest.improvement,boundary:latest.boundary,scope:{...copy(previous.scope),kind:scope,styleKeys:scope==='general'?styleKeys:previous.scope.styleKeys},feedbackIds:feedback.map(f=>f.id),validation:{method:previous.problemBasis==='source-design'?'normal-production':'review-driven-correction',evidence:input.evidence.trim(),feedbackIds:resolved.map(f=>f.id),sources:verifiedSources,verifiedAt:new Date().toISOString()}};
  if(styleEvidence)next.validation.styleEvidence=styleEvidence;
  experience.versions.push(next);experience.activeVersion=next.number;experience.versionPinned=false;return {experience};
 });
}

// 正常任务已经形成的审核和修正仅成为候选；不推断效果，也不派发实验。
export async function captureProductionCorrection(service,id,taskId){
 return service.candidateOperation(id,async()=>{
 const p=service.current(id),state=library(p),task=p.componentGeneration?.tasks.find(t=>t.id===taskId);
 if(!task)return;
 if(state.experiences.some(e=>e.automaticTaskId===taskId)){await service.save(id);return;}
 const source=sourceFor(p,taskId),rejected=source.reviews.find(r=>r.operation==='reject-reviewed');
 if(!source.versionId||!rejected)return;
 const corrections=task.events.filter(e=>successful(e)&&e.application.work?.correction?.sources?.some(s=>s.operationId===rejected.operationId)).map(e=>({operationId:e.operationId,attemptId:e.application.work.attempt_id,phase:e.application.work.phase,frozenInputSha256:e.application.work.frozenInputSha256,prompt:e.application.work.toolArguments?.prompt}));
 if(!corrections.length)return;
 const experience=candidate(source,{problem:rejected.arguments.reason,improvement:corrections.map(c=>`阶段 ${c.phase}：${c.prompt}`).join('\n'),boundary:`源风格 ${source.styleKey}；${source.componentType}；${source.specification.outputType}；${source.specification.route}`});
 experience.automaticTaskId=taskId;experience.versions[0].corrections=corrections;
 p.productionExperience=state;state.experiences.push(experience);await service.save(id);
 });
}
