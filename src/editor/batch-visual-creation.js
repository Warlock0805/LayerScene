import { randomUUID } from 'node:crypto';
import { digest } from './reference-planning.js';
import { visualPageState } from './page-state.js';

const copy=v=>structuredClone(v);
const now=()=>new Date().toISOString();
const terminal=new Set(['completed','failed','result-rejected','closed']);
const fields=new Set(['width','height','detailTarget','functions','visualRequirements','creationControls','referenceBindings','referenceResolutions','savedStyleId','scope','maxCalls','stopCondition']);
export function createBatchVisualCreation(service,visual) {
 const operations=new Map();
 const fail=(message,status=400)=>{throw service.editError(message,status);};
 const all=id=>service.current(id).batchVisualCreation?.batches??[];
 const imported=(id,batchId)=>{const b=service.current(id).imageImport?.batches.find(b=>b.id===batchId);if(!b)fail('未找到图片导入批次',404);return b;};
 const find=(id,batchId)=>{imported(id,batchId);const b=all(id).find(b=>b.batchId===batchId);if(!b)fail('请先保存批次创作设置',409);return b;};
 const reviewFor=(id,input)=>{const b=find(id,input.batchId),r=b.reviews.find(r=>r.id===input.reviewId);if(!r)fail('未找到批量创作总览',404);return r;};
 const save=async id=>{service.current(id).revision++;await service.save(id);};
 const queued=async(id,fn)=>{const previous=operations.get(id)??Promise.resolve(),pending=previous.catch(()=>{}).then(fn);operations.set(id,pending);try{return await pending;}finally{if(operations.get(id)===pending)operations.delete(id);}};
 const locked=(id,fn)=>queued(id,()=>service.candidateOperation(id,fn));
 function checkedSettings(value,partial=false) {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!fields.has(k)))fail('批量创作设置包含无效字段');
  if(value.creationControls&&(Object.keys(value.creationControls).some(k=>!['style','layout','layoutRequirements','text','instructions'].includes(k))||['style','layout','text'].some(k=>value.creationControls[k]!==undefined&&!['preserve','change'].includes(value.creationControls[k]))))fail('请选择风格与布局各自的保留或修改方式');
  for(const key of ['width','height'])if(value[key]!==undefined&&(!Number.isInteger(value[key])||value[key]<1||value[key]>8192))fail('目标尺寸须为1至8192的整数');
  for(const key of ['functions','visualRequirements','scope','stopCondition'])if(value[key]!==undefined&&(typeof value[key]!=='string'||value[key].length>10000))fail('创作要求须为10000字以内的文字');
  if(!partial&&(!value.scope?.trim()||!value.stopCondition?.trim()))fail('请填写逐图探索范围与停止条件');
  if((!partial||value.maxCalls!==undefined)&&(!Number.isInteger(value.maxCalls)||value.maxCalls<1||value.maxCalls>20))fail('每图调用上限须为1至20的整数');
  return copy(value);
 }
 function sourceFor(b,item) {return {batchId:b.id,itemId:item.id,pageId:item.pageId,referenceId:item.referenceId,sha256:item.source.sha256};}
 function checkSource(id,source) {
  const batch=imported(id,source.batchId),item=batch.items.find(i=>i.id===source.itemId);
  if(!item||item.status!=='imported'||digest(sourceFor(batch,item))!==digest(source)||!service.current(id).pages.some(p=>p.id===source.pageId))fail('批次来源界面或原图已变化，请重新审阅本项',409);
 }
 function memberState(id,m) {
  const p=service.current(id),s=p.visualDrafts??{},request=s.requests?.find(r=>r.requestId===m.requestId),attempt=s.attempts?.find(a=>a.requestId===m.requestId);
  const candidates=(s.candidates??[]).filter(c=>c.approvalId===m.approvalId&&c.pageId===m.source.pageId);
  const selection=visualPageState(p,m.source.pageId).selection;
  return {...copy(m),selection:candidates.some(c=>c.id===selection?.candidateId)?copy(selection):undefined,status:request?.status??attempt?.status??(m.dispatchError?'failed':m.approvalId?'approved':'review'),...(request?.execution?{execution:copy(request.execution)}:{}),...(request?.targetThreadId?{targetThreadId:request.targetThreadId}:{}),error:request?(request.error??null):(attempt?.error??m.dispatchError??null),candidates:copy(candidates),callsUsed:(s.attempts??[]).filter(a=>a.approvalId===m.approvalId&&a.dispatchedAt).length};
 }
 const viewReview=(id,r)=>({...copy(r),members:r.members.map(m=>memberState(id,m))});
 const state=id=>({batches:all(id).map(b=>({...copy(b),reviews:b.reviews.map(r=>viewReview(id,r))}))});
 const result=(id,batchId,r)=>({project:copy(service.current(id)),batch:state(id).batches.find(b=>b.batchId===batchId),...(r?{review:viewReview(id,r)}:{})});
 const effectiveSettings=(settings,override={})=>({...settings,...override,creationControls:{...settings.creationControls,...override.creationControls}});
 const memberInput=(id,item,effective)=>{const page=service.pageFor(service.current(id),item.pageId);return {pageId:page.id,width:item.source.width,height:item.source.height,functions:'实际查看原图并保留其中全部页面功能、普通文字与数值。',...effective,structureReferenceId:item.referenceId};};
 async function settings(id,input) {return locked(id,async()=>{
  const importedBatch=imported(id,input.batchId),settings=checkedSettings(input.settings),overrides=input.overrides??{};
  if(!overrides||typeof overrides!=='object'||Array.isArray(overrides))fail('单图覆盖设置无效');
  for(const [itemId,value] of Object.entries(overrides)){if(!importedBatch.items.some(i=>i.id===itemId&&i.status==='imported'))fail('单图覆盖必须属于成功导入的图片');checkedSettings(value,true);}
  for(const item of importedBatch.items.filter(i=>i.status==='imported'))await visual.validateInput(id,memberInput(id,item,effectiveSettings(settings,overrides[item.id])));
  const p=service.current(id);p.batchVisualCreation??={batches:[]};let b=all(id).find(b=>b.batchId===input.batchId);
  const before=b?copy(b):null;
  if(!b){b={batchId:input.batchId,reviews:[]};p.batchVisualCreation.batches.push(b);}
  Object.assign(b,{settings,overrides:copy(overrides),updatedAt:now()});
  try{await save(id);}catch(e){if(before)Object.assign(b,before);else p.batchVisualCreation.batches=p.batchVisualCreation.batches.filter(v=>v!==b);throw e;}
  return result(id,input.batchId);
 });}
 async function review(id,input) {return locked(id,async()=>{
  const b=find(id,input.batchId),sourceBatch=imported(id,input.batchId),ids=input.itemIds;
  if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)fail('请明确选择本次创作图项');
  const members=[];
  for(const itemId of ids){
   const item=sourceBatch.items.find(i=>i.id===itemId&&i.status==='imported');if(!item)fail('仅成功导入的图片可进行批量创作');
   const p=service.current(id),pending=p.visualDrafts?.attempts?.some(a=>a.context?.pageId===item.pageId&&!terminal.has(a.status));
   if(pending)fail(`${item.name} 原请求仍在途或结果未知，请先核对原调用`,409);
   const effective=effectiveSettings(b.settings,b.overrides[itemId]);
   checkedSettings(effective);
   const page=service.pageFor(p,item.pageId);
   const value=memberInput(id,item,effective);
   await visual.saveInput(id,value);
   members.push({itemId,name:item.name,source:sourceFor(sourceBatch,item),effective:copy(effective),input:copy(visualPageState(service.current(id),page.id).input),requestId:randomUUID()});
  }
  const r={id:randomUUID(),createdAt:now(),settings:copy(b.settings),overrides:copy(b.overrides),totalMaxCalls:members.reduce((n,m)=>n+m.effective.maxCalls,0),members};r.digest=digest(r);
  b.reviews.push(r);try{await save(id);}catch(e){b.reviews=b.reviews.filter(v=>v!==r);throw e;}return result(id,input.batchId,r);
 });}
 async function approve(id,input) {return locked(id,async()=>{
  const r=reviewFor(id,input);if(input.confirmed!==true||input.reviewDigest!==r.digest||typeof input.authorizationEvidence!=='string'||!input.authorizationEvidence.trim()||input.authorizationEvidence.length>2000)fail('请在总览明确确认逐图范围、总调用上限与停止条件',409);
  if(r.confirmedAt)return result(id,input.batchId,r);
  for(const m of r.members){checkSource(id,m.source);if(visualPageState(service.current(id),m.source.pageId).input?.digest!==m.input.digest)fail('单图输入已变化，请重新生成总览',409);}
  // 总览只将各图额度分配到各自既有批准，不把批次合计重复授予每项。
  const s=service.current(id).visualDrafts,before=s.approvals.length;
  try{
   for(const m of r.members){await visual.approve(id,{pageId:m.source.pageId,inputDigest:m.input.digest,...m.effective,actor:'user',purpose:'production',authorizationSource:'local-editor-explicit-confirmation',authorizationEvidence:input.authorizationEvidence});m.approvalId=s.approvals.at(-1).id;}
   r.confirmedAt=now();r.authorizationEvidence=input.authorizationEvidence;await save(id);
  }catch(e){s.approvals.splice(before);for(const m of r.members)delete m.approvalId;delete r.confirmedAt;delete r.authorizationEvidence;await service.save(id).catch(()=>{});throw e;}
  return result(id,input.batchId,r);
 });}
 async function advance(id,input,submit) {return locked(id,async()=>{
  const r=reviewFor(id,input);if(!r.confirmedAt)fail('请先在总览一次确认本批次范围与预算',409);
  for(const m of r.members.filter(m=>!input.readyPageIds||input.readyPageIds.includes(m.source.pageId))){
   const s=service.current(id).visualDrafts;
   // 已有原请求（含失败或未知）只核对；恢复不另起调用。
   if(s.requests.some(q=>q.requestId===m.requestId)||s.attempts.some(a=>a.requestId===m.requestId))continue;
   try{checkSource(id,m.source);await submit({requestId:m.requestId,text:`批量创作：${m.name}；${m.effective.scope}`,context:{projectId:id,pageId:m.source.pageId,inputDigest:m.input.digest,approvalId:m.approvalId}});delete m.dispatchError;m.submittedAt??=now();}
   catch(e){if(e.conversationWait)throw e;m.dispatchError=e.message;}
   await save(id);
  }
  return result(id,input.batchId,r);
 });}
 async function select(id,input) {return queued(id,async()=>{
  const r=reviewFor(id,input),choices=input.selections;
  if(input.confirmed!==true||!Array.isArray(choices)||!choices.length||new Set(choices.map(c=>c.itemId)).size!==choices.length||typeof input.confirmationEvidence!=='string'||!input.confirmationEvidence.trim())fail('请明确选择各图候选并一次确认选用');
  const pairs=choices.map(c=>{const m=r.members.find(m=>m.itemId===c.itemId),candidate=m&&memberState(id,m).candidates.find(v=>v.id===c.candidateId);if(!candidate)fail('候选必须属于总览中的对应图项',409);checkSource(id,m.source);return {m,candidate};});
  for(const {m,candidate} of pairs){
   if(service.current(id).visualDrafts.attempts.some(a=>a.context?.pageId===m.source.pageId&&a.inputDigest!==m.input.digest&&!terminal.has(a.status)))fail('该图另有在途或未知请求，请先核对原调用再选用历史候选',409);
   await visual.image(id,candidate.id);
  }
  for(const {m,candidate} of pairs){
   if(visualPageState(service.current(id),m.source.pageId).input?.digest!==m.input.digest)await visual.restoreInput(id,{pageId:m.source.pageId,candidateId:candidate.id});
   await visual.select(id,{pageId:m.source.pageId,candidateId:candidate.id,inputDigest:m.input.digest,actor:'user',confirmationEvidence:input.confirmationEvidence});
   m.selection=copy(visualPageState(service.current(id),m.source.pageId).selection);await save(id);
  }
  return result(id,input.batchId,r);
 });}
 return {state,settings,review,approve,advance,select};
}
