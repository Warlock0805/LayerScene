import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { join, resolve, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { ProjectError } from './project-service.js';
import { digest } from './reference-planning.js';
import { pngSize } from './png.js';
import { guardRedesignInput, guardRedesignVisualApproval, guardRedesignRequest, guardRedesignSelection } from './scene-redesign.js';
import { visualPageState } from './page-state.js';
import { assertApprovalExecution, requestArtifact } from './portable-project.js';
import { stylePageFor } from './style-pages.js';

const clone=value=>structuredClone(value);
const text=(value,max=10000)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const fail=(message,status=400)=>{throw new ProjectError(message,status);};
// 当前会话 image_gen.imagegen 的实际参数；画布尺寸只进入提示词。
export const visualToolContract={tool:'image_gen.imagegen',schemaVersion:'2026-10-31-session',properties:{prompt:'string',referenced_image_paths:'string[]?',num_last_images_to_include:'number?',transparent_background:'boolean'},referenceRule:'referenced_image_paths 与 num_last_images_to_include 互斥；新图均省略',responseSchema:'unknown'};
export function createVisualDrafts(service,planning) {
 const preparing=new Map(),preparingProjects=new Set(),selecting=new Map();
 const state=(id,pageId)=>{const p=service.current(id);p.visualDrafts??={input:null,approvals:[],attempts:[],requests:[],candidates:[],selection:null};return pageId?visualPageState(p,pageId):p.visualDrafts;};
 const inputFor=(s,pageId)=>visualPageState({visualDrafts:s},pageId).input;
 const inputByDigest=(s,value)=>{const match=value.pageId?inputFor(s,value.pageId):[s.input,...Object.values(s.pageInputs??{})].find(i=>i?.digest===value.inputDigest);return match&&inputFor(s,match.pageId)?.digest===match.digest?match:null;};
 const changed=async id=>{service.current(id).revision++;await service.save(id);return clone(service.current(id));};
 async function checkedStructureReference(id, frozen) {
  const project=service.current(id),fields=['id','role','sha256','width','height','file'],local=await requestArtifact(service,id,frozen);
  const matches=()=>{const ref=planning.state(id).references.find(r=>r.id===frozen?.id);return ref&&frozen.role==='structure'&&fields.every(k=>ref[k]===frozen[k])&&(project.portableRecovery||ref.path===frozen.path)&&isAbsolute(local.path)&&resolve(service.directory(id),frozen.file)===resolve(local.path);};
  if(!matches())fail('上传结构参考的角色、摘要、尺寸或原图路径已变化，请恢复原输入后核对',409);
  const bytes=await planning.image(id,frozen.id),size=pngSize(bytes);
  if(service.current(id)!==project||!matches()||digest(bytes)!==frozen.sha256||size.width!==frozen.width||size.height!==frozen.height)fail('上传结构参考与冻结原图的摘要或尺寸不符，停止视觉调用',409);
 }
 async function saveInput(id,value) {
  guardRedesignInput(service,id,value);
  const missing=[];
  if(!Number.isInteger(value.width)||value.width<1||value.width>8192)missing.push('目标宽度（1 至 8192 的整数）');
  if(!Number.isInteger(value.height)||value.height<1||value.height>8192)missing.push('目标高度（1 至 8192 的整数）');
  if(!text(value.functions))missing.push('功能内容（页面元素、文案与数值）');
  if(!text(value.visualRequirements))missing.push('视觉要求（配色、材质或风格方向）');
  if(missing.length)fail(`请补充：${missing.join('；')}`);
  const p=service.current(id),page=service.pageFor(p,value.pageId),s=state(id);
  if((page.width!==value.width||page.height!==value.height)&&page.instances.length)fail('页面已有图层，目标尺寸须与当前画布一致；请为其他尺寸新建工程');
  const body={pageId:page.id,width:value.width,height:value.height,functions:value.functions.trim(),visualRequirements:value.visualRequirements.trim()};
  s.pageInputs??={};if(s.input)s.pageInputs[s.input.pageId]??=clone(s.input);
  s.input={...body,digest:digest(body)};s.pageInputs[page.id]=clone(s.input);page.width=value.width;page.height=value.height;
  return changed(id);
 }
 async function approve(id,value) {
  const s=state(id),input=inputByDigest(s,value);
  if(!input||value.inputDigest!==input.digest)fail('文字输入已变化，请保存并审阅当前输入后确认',409);
  if(guardRedesignVisualApproval(service,id,{...value,pageId:input.pageId})){await service.save(id);return clone(service.current(id));}
  if(!text(value.scope,2000))fail('请明确本次整体视觉稿探索范围');
  if(!Number.isInteger(value.maxCalls)||value.maxCalls<1||value.maxCalls>20)fail('视觉稿调用上限须为 1 至 20 的整数');
  if(!text(value.stopCondition,2000))fail('请填写视觉稿探索停止条件');
  if(!['user','agent-validation'].includes(value.actor)||!['production','validation'].includes(value.purpose)||!text(value.authorizationEvidence,2000))fail('请记录实际确认者、用途及授权依据');
  if(value.actor==='agent-validation'&&value.purpose!=='validation')fail('代理验收确认须使用验收用途');
  if(value.authorizationSource!==undefined&&!['prior-chat-approval','local-editor-explicit-confirmation'].includes(value.authorizationSource))fail('授权来源须为既有聊天批准或编辑器明确确认');
  const approval={id:randomUUID(),inputDigest:input.digest,input:clone(input),scope:value.scope,maxCalls:value.maxCalls,stopCondition:value.stopCondition,actor:value.actor,purpose:value.purpose,authorizationSource:value.authorizationSource??'local-editor-explicit-confirmation',authorizationEvidence:value.authorizationEvidence,callAuthorized:value.actor==='user',toolContract:clone(visualToolContract),createdAt:new Date().toISOString()};
  s.approvals.push(approval);return changed(id);
 }
 async function image(id,candidateId) {
  const candidate=state(id).candidates.find(c=>c.id===candidateId);if(!candidate)fail('视觉稿候选不存在',404);
  let bytes;try{bytes=await readFile(join(service.directory(id),candidate.file));}catch(error){if(error.code==='ENOENT')fail(`视觉稿原图缺失：${candidate.file}，请恢复对应原始 PNG`,404);throw error;}if(digest(bytes)!==candidate.sha256)fail('视觉稿原始 PNG 摘要不符，请恢复对应原图',409);return bytes;
 }
 async function select(id,value) {
  const operation=(selecting.get(id)??Promise.resolve()).catch(()=>{}).then(()=>selectCandidate(id,value));selecting.set(id,operation);
  try{return await operation;}finally{if(selecting.get(id)===operation)selecting.delete(id);}
 }
 async function selectCandidate(id,value) {
  const s=state(id),candidate=s.candidates.find(c=>c.id===value.candidateId),input=inputByDigest(s,value);
  guardRedesignSelection(service,id,value.candidateId,input?.pageId);
  if(!input||!visualPageState(service.current(id),input.pageId).candidates.some(c=>c.id===candidate?.id)||candidate.inputDigest!==input.digest||value.inputDigest!==input.digest)fail('候选与当前输入不符，请先核对尺寸、功能及视觉范围',409);
  if(value.actor!=='user'||!text(value.confirmationEvidence,2000))fail('请选择并记录用户对该视觉稿版本的明确确认');
  const project=service.current(id),stillCurrent=()=>{if(service.current(id)!==project||inputFor(state(id),input.pageId)?.digest!==input.digest)fail('采用期间页面输入已变化，请核对原视觉稿及当前页面',409);};
  const bytes=await image(id,candidate.id),plan=planning.state(id);
  stillCurrent();
  let reference=plan.references.find(r=>r.source?.kind==='visual-draft'&&r.source.candidateId===candidate.id);
  if(!reference){await planning.upload(id,{name:`视觉稿-${s.candidates.indexOf(candidate)+1}.png`,role:'structure',png:bytes.toString('base64')});reference=plan.references.at(-1);reference.source={kind:'visual-draft',candidateId:candidate.id,attemptId:candidate.attemptId,inputDigest:candidate.inputDigest,rawResultPath:candidate.rawResultPath};}
  guardRedesignSelection(service,id,value.candidateId,input.pageId);
  stillCurrent();
  s.pageSelections??={};if(s.selection){const old=s.candidates.find(c=>c.id===s.selection.candidateId),oldPage=s.selection.pageId??s.attempts.find(a=>a.id===old?.attemptId)?.context?.pageId;if(oldPage)s.pageSelections[oldPage]??=clone(s.selection);}
  s.selection={pageId:input.pageId,candidateId:candidate.id,referenceId:reference.id,inputDigest:input.digest,target:{width:input.width,height:input.height},actor:value.actor,confirmationEvidence:value.confirmationEvidence,confirmedAt:new Date().toISOString()};s.pageSelections[input.pageId]=clone(s.selection);
  candidate.status='user-confirmed';return changed(id);
 }
 const hooks={
  async prepareRequest(value) {
   assertApprovalExecution(service,value.context?.projectId,value.context?.approvalId);
   const key=`${value.context?.projectId}:${value.requestId}`,signature=digest({text:value.text,context:value.context,targetThreadId:value.targetThreadId});
   const prior=preparing.get(key);if(prior){if(prior.signature!==signature)fail('此请求标识已用于其他视觉稿内容',409);return prior.promise;}
   const projectId=value.context?.projectId;if(preparingProjects.has(projectId))fail('原视觉稿请求仍在准备，请等待后核对已有记录');preparingProjects.add(projectId);
   const promise=prepare(value);preparing.set(key,{signature,promise});try{return await promise;}catch(error){preparing.delete(key);throw error;}finally{preparingProjects.delete(projectId);}
  },
  async progressRequest(record,event) {
   assertApprovalExecution(service,record.context.projectId,record.context.approvalId);
   const c=record.context,s=state(c.projectId),attempt=s.attempts.find(a=>a.id===c.attemptId),r=event.result;
   if(!r)return {status:'running',message:'聊天已开始处理；尚未取得实际生图执行授权。'};
   guardRedesignRequest(service,c.projectId,c.pageId);
   if(r.operation!=='claim-dispatch'||r.attemptId!==c.attemptId||r.inputDigest!==c.inputDigest||!isDeepStrictEqual(r.parameters,c.parameters))fail('执行握手与冻结 attempt、输入或实际参数不符',409);
   if(c.parentCandidate&&digest(await image(c.projectId,c.parentCandidate.id))!==c.parentCandidate.sha256)fail('修订参考与冻结原图不符，停止调用',409);
   for(const ref of c.styleReferences??[])await service.styleReference(c.projectId,{versionId:c.styleVersionId,referenceId:ref.id});
   const stylePage=stylePageFor(service.current(c.projectId),c.pageId);
   if(stylePage?.mode==='restyle'||c.structureReference){
    if(!stylePage||stylePage.mode!=='restyle'||stylePage.id!==c.styleCreationId||stylePage.digest!==c.styleCreationDigest||!isDeepStrictEqual(await requestArtifact(service,c.projectId,stylePage.structure),c.structureReference))fail('上传转换结构范围与冻结视觉请求不符，请核对原请求',409);
    await checkedStructureReference(c.projectId,c.structureReference);
    if(stylePageFor(service.current(c.projectId),c.pageId)!==stylePage||!isDeepStrictEqual(await requestArtifact(service,c.projectId,stylePage.structure),c.structureReference))fail('领取期间上传结构范围已变化，停止视觉调用',409);
   }
   if(attempt.dispatchedAt)return {status:'already-claimed',dispatchGranted:false,message:'此调用已领取，禁止再次调用；先核对原返回。'};
   if(inputFor(s,c.pageId)?.digest!==c.inputDigest)fail('文字输入已变化，停止该旧范围调用并审阅当前范围',409);
   const approval=s.approvals.find(a=>a.id===c.approvalId);
   if(!approval?.callAuthorized||s.attempts.filter(a=>a.approvalId===c.approvalId&&a.dispatchedAt).length>=approval.maxCalls)fail('视觉稿预算不足，停止调用');
   attempt.dispatchedAt=new Date().toISOString();attempt.status='dispatched';attempt.actualParameters=clone(r.parameters);
   await service.save(c.projectId);
   return {status:'dispatch-authorized',dispatchGranted:true,attemptId:attempt.id,parameters:clone(c.parameters),storage:clone(c.storage),message:'仅本次响应授权执行一次冻结的内置生图调用；回执丢失时停止核对。'};
  },
  async onRecordChange(record) {
   assertApprovalExecution(service,record.context.projectId,record.context.approvalId);
   const s=state(record.context.projectId),prior=s.requests.find(r=>r.requestId===record.requestId);
   const {persisting,...safe}=record;if(safe.application){const {project,...application}=safe.application;safe.application=application;}
   if(prior)Object.assign(prior,clone(safe));else s.requests.push(clone(safe));
   const attempt=s.attempts.find(a=>a.id===record.context.attemptId);
   if(['failed','unknown'].includes(record.status)){attempt.status=record.status;attempt.error=record.error;}
   else if(!attempt.dispatchedAt)attempt.status=record.status;
   await service.save(record.context.projectId);
  },
  async completeRequest(record,event) {
   assertApprovalExecution(service,record.context.projectId,record.context.approvalId);
   const c=record.context,r=event.result;let s=state(c.projectId),attempt=s.attempts.find(a=>a.id===c.attemptId);
   if(!attempt.dispatchedAt)fail('尚无本次实际调用记录，不能接收视觉稿',409);
   if(!r||r.projectId!==c.projectId||r.pageId!==c.pageId||r.inputDigest!==c.inputDigest||r.requestDigest!==c.requestDigest||r.attemptId!==c.attemptId||r.rawResultPath!==c.storage.rawResultPath)fail('结果与冻结工程、页面、输入、attempt 或唯一路径不符',409);
   const rawStat=await stat(c.storage.rawResultPath);if(!rawStat.isFile()||rawStat.size>80*1024*1024)fail('原始结果 JSON 须为 80 MB 以内的完整文件');
   const raw=await readFile(c.storage.rawResultPath);if(digest(raw)!==r.rawResultSha256)fail('原始结果 JSON 摘要不符，停止接收并保全同一工具返回',409);
   let object;try{object=JSON.parse(raw.toString('utf8'));}catch{fail('原始结果 JSON 无法完整解析，停止并保全同一工具返回');}
   const source=pointer(object,r.png?.pointer);let png;
   if(r.png.encoding==='data-url'&&typeof source==='string'&&/^data:image\/png;base64,[A-Za-z0-9+/=\r\n]+$/.test(source))png=Buffer.from(source.slice(source.indexOf(',')+1),'base64');
   else if(r.png.encoding==='base64'&&typeof source==='string'&&/^[A-Za-z0-9+/=\r\n]+$/.test(source))png=Buffer.from(source,'base64');
   else if(r.png.encoding==='path'&&typeof source==='string'&&isAbsolute(source)&&/\.png$/i.test(source)){const info=await stat(source);if(info.size>25*1024*1024)fail('返回 PNG 超过 25 MB');png=await readFile(source);}
   else fail('须用实际返回的 JSON Pointer 明确指定 PNG 数据或绝对文件路径；不能猜测返回结构');
   const size=pngSize(png);if(digest(png)!==r.png.sha256)fail('原始 PNG 摘要不符，停止接收并保全同一工具返回',409);
   try{await writeFile(c.storage.candidatePngPath,png,{flag:'wx'});}catch(error){if(error.code!=='EEXIST'||digest(await readFile(c.storage.candidatePngPath))!==r.png.sha256)throw error;}
   s=state(c.projectId);attempt=s.attempts.find(a=>a.id===c.attemptId);
   const existing=s.candidates.find(a=>a.attemptId===attempt.id);
   if(existing){if(existing.sha256!==r.png.sha256||existing.rawResultSha256!==r.rawResultSha256||!isDeepStrictEqual(existing.pngSource,r.png))fail('同一调用已有不同的原返回或图片归属',409);await service.save(c.projectId);return {status:'applied',candidateId:existing.id,message:'同一原返回已归档，保留已有候选归属。'};}
   const candidate={id:randomUUID(),pageId:c.pageId,attemptId:attempt.id,requestId:record.requestId,approvalId:c.approvalId,inputDigest:c.inputDigest,parentCandidateId:c.parentCandidateId,revisionMessage:c.revisionMessage,path:c.storage.candidatePngPath,file:`visual-drafts/${attempt.id}/original.png`,rawResultPath:c.storage.rawResultPath,rawResultSha256:r.rawResultSha256,sha256:r.png.sha256,pngSource:clone(r.png),...size,status:'pending-user-review',source:clone(event.source),createdAt:new Date().toISOString()};
   s.candidates.push(candidate);attempt.status='completed';attempt.candidateId=candidate.id;attempt.completedAt=new Date().toISOString();delete attempt.error;
   const conflict=inputFor(s,c.pageId)?.digest!==c.inputDigest;await changed(c.projectId);
   return {status:conflict?'conflict':'applied',candidateId:candidate.id,message:conflict?'当前输入已有修订，原返回保留为候选；当前输入与确认受到保护。':'视觉稿已保存原始返回及 PNG，请查看并明确选择版本；组件预算另行确认。'};
  },
 };
 async function prepare(value) {
  const c=value.context,p=service.current(c?.projectId),s=state(p.id),i=inputFor(s,c.pageId),approval=s.approvals.find(a=>a.id===c.approvalId),page=p.pages.find(p=>p.id===c.pageId);
  guardRedesignRequest(service,p.id,c.pageId);
  if(!i||c.inputDigest!==i.digest||!page||i.pageId!==page.id)fail('请保存并核对当前文字输入及页面尺寸',409);
  if(!approval||approval.inputDigest!==i.digest||!approval.callAuthorized)fail('请先确认有效的用户视觉稿范围与预算；代理流程验收不授权生图');
  if(s.attempts.some(a=>a.requestId===value.requestId))fail('原请求已保存；服务重启后须核对原聊天结果，不能重新派发',409);
  if(s.attempts.some(a=>!['completed','failed','result-rejected'].includes(a.status)))fail('原视觉稿请求仍待核实，停止新的调用');
  if(s.attempts.filter(a=>a.approvalId===approval.id&&a.dispatchedAt).length>=approval.maxCalls)fail('视觉稿预算已用尽，请审阅后另行确认预算');
  if(c.revisionMessage!==undefined&&!text(c.revisionMessage,4000))fail('请填写具体视觉稿修订意见');
  const parent=c.parentCandidateId?s.candidates.find(a=>a.id===c.parentCandidateId):null;
  if(c.parentCandidateId&&!parent)fail('修订依据的视觉稿候选不存在');
  if(parent&&!visualPageState(p,c.pageId).candidates.some(candidate=>candidate.id===parent.id))fail('修订依据必须属于当前目标页面，请选择本页视觉稿候选',409);
  if(parent&&!c.revisionMessage)fail('请填写基于所选视觉稿的修订意见');
  if(parent&&c.revisionScope!=='within-approved-scope')fail('修订前须明确保留已批准功能、尺寸和范围；范围变化时先更新文字需求并重新确认');
  if(parent)await image(p.id,parent.id);
  const stylePage=stylePageFor(p,page.id);
  const styleReferences=[];let structureReference;
  if(stylePage){
   const library=await service.styleVersions(p.id,{pageId:page.id}),formal=library.versions.find(v=>v.id===stylePage.styleVersionId);
   if(!formal?.available)fail('正式风格依赖待恢复，停止新的视觉调用',409);
   for(const ref of stylePage.style.references){await service.styleReference(p.id,{versionId:stylePage.styleVersionId,referenceId:ref.id});styleReferences.push({...await requestArtifact(service,p.id,ref),role:'style'});}
   if(stylePage.mode==='restyle'){structureReference=clone(stylePage.structure);await checkedStructureReference(p.id,structureReference);}
   if(i.functions!==stylePage.content||i.digest!==stylePage.visualInputDigest)fail('同风格页面的内容或独立视觉探索范围已变化',409);
   if(service.current(p.id)!==p||stylePageFor(p,page.id)!==stylePage||structureReference&&!isDeepStrictEqual(stylePage.structure,structureReference))fail('准备期间上传转换或正式风格页面范围已变化，停止视觉请求',409);
  }
  if(structureReference)structureReference=await requestArtifact(service,p.id,structureReference);
  const prompt=[...(stylePage?[`沿用冻结正式风格 ${stylePage.styleVersionId}；配色、造型及材质：${JSON.stringify(stylePage.style.rules)}。${structureReference?'上传结构参考约束功能、组织与布局，正式风格参考约束外观。':'正式参考图仅作为外观依据，新页内容及布局依本次需求。'}`,...styleReferences.map(r=>`风格参考（仅用于配色、造型、材质与外观）：${r.path}`)]:[]),...(structureReference?[`结构参考（保留实际原图的功能、内容、组织与已确认布局）：${structureReference.path}；原图 ${structureReference.width} × ${structureReference.height}，SHA-256 ${structureReference.sha256}。实际查看该原图，普通文字完整对应本次冻结内容。`]:[]),`为游戏 UI 设计一张完整的整体视觉稿。目标编辑画布 ${i.width} × ${i.height} 像素；该尺寸是设计比例要求，不要求工具提供尺寸参数。`,`功能与内容：${i.functions}`,`视觉要求：${i.visualRequirements}`,`授权探索范围：${approval.scope}`,'普通文字与数值在后续分层工程中为独立可编辑文字层；当前完整视觉稿可展示其位置与内容，不视为组件交付。',...(parent?[`基于指定原图修订：${c.revisionMessage}`]:[])].join('\n');
  const parentPath=parent?resolve(service.directory(p.id),parent.file):null;
  const attemptId=randomUUID(),directory=resolve(service.directory(p.id),'visual-drafts',attemptId),parameters={prompt,...((parent||structureReference||styleReferences.length)?{referenced_image_paths:[...new Set([...(parent?[parentPath]:[]),...(structureReference?[structureReference.path]:[]),...styleReferences.map(r=>r.path)])]}:{}),transparent_background:false};
  const frozen={kind:'visual-draft',...(stylePage?{styleVersionId:stylePage.styleVersionId,styleDigest:stylePage.style.digest,styleReferences}:{}),...(structureReference?{styleCreationId:stylePage.id,styleCreationDigest:stylePage.digest,structureReference}:{}),projectId:p.id,pageId:page.id,inputDigest:i.digest,input:clone(i),approvalId:approval.id,approval:clone(approval),attemptId,parameters,toolContract:clone(visualToolContract),parentCandidateId:parent?.id??null,parentCandidate:parent?{id:parent.id,path:parentPath,sha256:parent.sha256}:null,revisionMessage:c.revisionMessage??null,revisionScope:c.revisionScope??null,storage:{directory,rawResultPath:join(directory,'raw-result.json'),candidatePngPath:join(directory,'original.png')}};
  frozen.requestDigest=digest(frozen);
  // 在第一个异步写入前占用本次探索，防止不同请求标识同时越过预算检查。
  const attempt={id:attemptId,requestId:value.requestId,approvalId:approval.id,inputDigest:i.digest,requestDigest:frozen.requestDigest,status:'submitting',context:clone(frozen),createdAt:new Date().toISOString()};s.attempts.push(attempt);
  try{await mkdir(directory,{recursive:true});await service.save(p.id);}catch(error){attempt.status='failed';attempt.error='派发前保存失败，未领取生图执行权';throw error;}
  return {context:frozen};
 }
 return {state,saveInput,approve,image,select,hooks};
}
function pointer(object,path) {
 if(typeof path!=='string'||(path!==''&&!path.startsWith('/')))fail('请指定实际返回 PNG 的 JSON Pointer');
 let value=object;
 for(const segment of path===''?[]:path.slice(1).split('/').map(v=>v.replaceAll('~1','/').replaceAll('~0','~'))){if(!value||typeof value!=='object'||!Object.hasOwn(value,segment))fail('PNG 的 JSON Pointer 在完整原始返回中不存在');value=value[segment];}
 return value;
}
