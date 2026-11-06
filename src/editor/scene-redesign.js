import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ProjectError } from './project-service.js';
import { digest } from './reference-planning.js';
import { visualPageState, pageDraft } from './page-state.js';
import { assertVisualCandidateReviewed } from './visual-preservation.js';

const copy=value=>structuredClone(value);
const fail=message=>{throw new ProjectError(message,409);};
const text=value=>typeof value==='string'&&value.trim().length>0&&value.length<=10000;
export const redesignForPage=(project,pageId)=>project.sceneRedesign?.versions.find(v=>v.pageId===pageId);
function sourceVersion(service,id,page){return digest({page,targets:page.instances.map(n=>service.targetVersion(id,n))});}
const sourceContent=(p,page)=>page.instances.filter(n=>n.type==='image'||n.content.trim()).map(n=>({id:n.id,kind:n.type,content:n.type==='text'?n.content:n.name,role:n.role??null,artworkText:copy(p.components.find(c=>c.id===n.componentId)?.textTreatment?.content??null),componentId:n.componentId??null,versionId:n.versionId??null}));
const sameContent=(a,b)=>{const sorted=rows=>[...rows].sort((a,b)=>a.id.localeCompare(b.id));return isDeepStrictEqual(sorted(a),sorted(b));};
export function assertRedesignSource(service,id,version){
 const page=service.current(id).pages.find(p=>p.id===version.sourcePage.id);
 const expected=version.sourceReconciliations?.at(-1)?.sourceVersion??version.sourceVersion;
 if(!page||sourceVersion(service,id,page)!==expected||!sameContent(sourceContent(service.current(id),page),version.content))fail('原页面版本已变化；原方案和成果保留，请显式再核对原页并保留当前编辑；内容或素材绑定改变须审阅新方案');
}
const flow=(p,pageId)=>{const visual=visualPageState(p,pageId);return {input:copy(visual.input??null),selection:copy(visual.selection??null),planDigest:(pageId?pageDraft(p,pageId):p.referencePlanning?.draft)?.digest??null};};
const functionsFor=v=>v.content.map(c=>`${c.kind==='text'?'普通文字':'功能图片'}：${c.content}${c.artworkText?`；艺术字：${c.artworkText}`:''}`).join('\n');
export function guardRedesignInput(service,id,input){
 const v=redesignForPage(service.current(id),input.pageId);if(!v)return;
 if(input.width!==v.sourcePage.width||input.height!==v.sourcePage.height||input.functions?.trim()!==functionsFor(v)||(input.visualRequirements?.trim()??'')!==(v.creationSettings?.input.visualRequirements??v.requirements))fail('重新设计必须保留冻结的功能与普通文字内容；修改探索需求须重新审阅独立范围');
 if(v.creationSettings){const expected=v.creationSettings.input;for(const key of ['creationControls','structureReferenceId','savedStyleId','referenceBindings','referenceResolutions']){const clean=value=>key==='referenceBindings'?(value??[]).map(({reference,...binding})=>binding):value??null;if(!isDeepStrictEqual(clean(input[key]),clean(expected[key])))fail('重新设计创作设置已有改变，请重新审阅独立范围');}}
 assertRedesignSource(service,id,v);
}
export function guardRedesignVisualApproval(service,id,input){
 const p=service.current(id),visual=visualPageState(p,input.pageId),v=redesignForPage(p,visual.input?.pageId);if(!v)return null;
 if(!v.approval||input.scope!==v.scope||input.maxCalls!==v.maxCalls||input.stopCondition!==v.stopCondition||input.actor!=='user'||input.purpose!=='production')fail('重新设计的独立探索范围或预算不符；请返回重新设计入口审阅新的范围');
 assertRedesignSource(service,id,v);
 return p.visualDrafts.approvals.find(a=>a.id===v.visualApprovalId||a.inputDigest===visual.input.digest&&a.scope===v.scope&&a.maxCalls===v.maxCalls&&a.stopCondition===v.stopCondition)??null;
}
export function guardRedesignRequest(service,id,pageId){const v=redesignForPage(service.current(id),pageId);if(v)assertRedesignSource(service,id,v);return v;}
export function guardRedesignSelection(service,id,candidateId,pageId){
 const p=service.current(id),v=guardRedesignRequest(service,id,pageId??p.visualDrafts?.input?.pageId);if(!v)return;
 if(v.visualReview?.candidateId!==candidateId||!v.visualReview.layoutEvidence)fail('请在重新设计入口逐项确认保留内容及新的布局，再采用视觉稿');
}
function planContent(v,d,images){
 const remaining=[...d.ordinaryTexts],missing=[];
 for(const c of v.content.filter(c=>c.kind==='text')){const i=remaining.findIndex(t=>t.content===c.content&&t.classification===(c.role==='value'?'variable':'fixed'));if(i<0)missing.push(`普通文字“${c.content}”`);else remaining.splice(i,1);}
 if(remaining.length)missing.push('清单包含原范围外普通文字');
 const functions=v.content.filter(c=>c.kind==='image'),used=new Set();
 if(!Array.isArray(images))fail('请逐项关联冻结功能图片与新组件清单');
 for(const c of functions){const m=images.find(m=>m.contentId===c.id),row=d.rows.find(r=>r.id===m?.componentId);if(!row||used.has(row.id)||!`${row.name} ${row.description}`.includes(c.content))missing.push(`功能图片“${c.content}”`);else{used.add(row.id);if(c.artworkText&&!d.artworkTexts.some(t=>t.componentId===row.id&&t.content===c.artworkText))missing.push(`艺术字“${c.artworkText}”`);}}
 if(images.length!==functions.length||images.some(m=>!functions.some(c=>c.id===m.contentId)))missing.push('功能图片关联数量或归属不符');
 if(missing.length)fail(`内容清单待补齐：${missing.join('；')}。已有视觉稿和清单保留，可返回修订`);
}
export function guardRedesignPlan(service,id,d,input){
 const v=guardRedesignRequest(service,id,d?.basis?.pageId);if(!v||input.route==='list-only')return;
 if(v.visualReview?.candidateId!==v.workflow?.selection?.candidateId||!v.planReview||v.planReview.listDigest!==d.digest||d.basis.visualBasis.referenceId!==v.workflow?.selection?.referenceId)fail('请先在重新设计入口确认视觉稿内容、布局及当前组件清单');
 planContent(v,d,v.planReview.images);
 if(input.componentIds?.some(k=>!v.planReview.componentIds.includes(k)))fail('制作成员超出已确认的重新设计组件清单');
}
export function guardRedesignProduction(service,id,pageId,listDigest){
 const p=service.current(id),v=redesignForPage(p,pageId);if(!v)return;
 const d=p.referencePlanning?.versions.find(d=>d.digest===listDigest);
 if(!d)fail('重新设计组件清单版本缺失');
 guardRedesignPlan(service,id,d,{route:'transparent-first-v3',componentIds:d.rows.map(r=>r.id)});
}
export function guardRedesignLayers(service,id,b){
 const p=service.current(id),v=redesignForPage(p,b.pageId);if(!v)return;
 guardRedesignProduction(service,id,b.pageId,b.listDigest);
 const page=service.pageFor(p,b.pageId),missing=[];
 for(const t of b.texts){const n=page.instances.find(n=>n.id===b.textBindings?.[t.textRef]);if(!n||n.type!=='text'||n.content!==t.content||n.role!==(t.classification==='variable'?'value':'ordinary'))missing.push(`普通文字“${t.content}”`);}
 for(const m of v.planReview.images){const n=page.instances.find(n=>n.id===b.imageBindings?.[m.componentId]);if(!n||n.type!=='image')missing.push(`功能图片“${v.content.find(c=>c.id===m.contentId).content}”`);}
 if(missing.length)fail(`新版本内容缺失：${missing.join('；')}。已有成果保留，可返回装配修订`);
}

export function createSceneRedesign(service,{visual,planning}) {
 const state=id=>service.current(id).sceneRedesign??={versions:[]};
 const version=(id,key)=>{const v=state(id).versions.find(v=>v.id===key);if(!v)fail('重新设计版本不存在');return v;};
 const save=async id=>{service.current(id).revision++;await service.save(id);return copy(service.current(id));};
 async function propose(id,input){return service.candidateOperation(id,async()=>{
  const prior=state(id).versions.find(v=>v.operationId===input.operationId);
  if(prior){if(!isDeepStrictEqual(prior.proposal,input))fail('操作标识已用于另一份重新设计范围');await service.save(id);return copy(prior);}
  if(!text(input.operationId)||!text(input.requirements)||!text(input.scope)||!text(input.stopCondition)||!Number.isInteger(input.maxCalls)||input.maxCalls<1||input.maxCalls>20)fail('请明确重新设计需求、探索范围、1至20次调用上限和停止条件');
  const p=service.current(id),page=service.pageFor(p,input.pageId);
  if(!page.instances.length)fail('当前页面没有可冻结的内容，请先创建页面内容');
  const sourcePage=copy(page),frozenVersion=sourceVersion(service,id,page);
  const content=sourceContent(p,page);
  const sourceAssets=[];
  for(const n of page.instances.filter(n=>n.type==='image'))sourceAssets.push({versionId:n.versionId,name:n.name,sha256:digest(await service.asset(id,n.versionId))});
  if(sourceVersion(service,id,service.pageFor(service.current(id),page.id))!==frozenVersion)fail('读取原素材时页面版本已变化，请重新冻结内容');
  const sourceVersions=copy(p.versions.filter(v=>sourceAssets.some(a=>a.versionId===v.id))),sourceComponents=copy(p.components.filter(c=>sourceVersions.some(v=>v.componentId===c.id)));
  let creationSettings;
  if(input.creationSettings){
   const settings=input.creationSettings;if(settings.mode!=='scene-redesign'||settings.source?.kind!=='layered-page'||settings.range?.kind!=='single'||settings.range.pageIds?.length!==1||settings.range.pageIds[0]!==page.id||settings.input?.pageId!==page.id)fail('重新设计设置必须属于当前界面');
   if(settings.input.creationControls?.layout!=='change')fail('探索新布局须选择调整布局；保留布局请使用整体外观模式');
   if(settings.input.width!==page.width||settings.input.height!==page.height)fail('重新设计保留原界面尺寸');
   if(settings.input.detailTarget)fail('重新设计保留全部内容；局部目标请在组件制作中修订选中对象');
   const frozenInput={...settings.input,functions:functionsFor({content})};
   await visual.saveInput(id,frozenInput,{validateOnly:true,layeredSource:true});
   if(sourceVersion(service,id,service.pageFor(service.current(id),page.id))!==frozenVersion)fail('核对创作设置时原页面已变化，请重新审阅');
   creationSettings={...copy(settings),input:frozenInput};
  }
  const body={...(creationSettings?{creationSettings}:{}),sourcePage,sourceVersion:frozenVersion,content,sourceAssets,sourceVersions,sourceComponents,requirements:input.requirements.trim(),scope:input.scope.trim(),maxCalls:input.maxCalls,stopCondition:input.stopCondition.trim()};
  if(!text(functionsFor(body)))fail('冻结内容须为非空且不超过10000字的单次视觉稿输入；请先整理当前页面内容');
  const v={id:randomUUID(),operationId:input.operationId,proposal:copy(input),...body,digest:digest(body),sourceWorkflow:flow(service.current(id),page.id),status:'awaiting_approval',createdAt:new Date().toISOString()};
  state(id).versions.push(v);await save(id);return copy(v);
 });}
 async function approve(id,input){return service.candidateOperation(id,async()=>{
  const v=version(id,input.redesignId);
  if(input.digest!==v.digest)fail('探索范围已变化，请审阅当前内容清单后确认');
  if(input.actor!=='user'||!text(input.evidence))fail('须记录用户对独立探索范围和预算的明确确认');
  if(v.visualApprovalId){await service.save(id);return {project:copy(service.current(id)),pageId:v.pageId};}
  assertRedesignSource(service,id,v);
  const p=service.current(id);v.pageId??=randomUUID();v.approval??={actor:'user',evidence:input.evidence,confirmedAt:new Date().toISOString()};v.status='exploring';
  if(!p.pages.some(p=>p.id===v.pageId))p.pages.push({id:v.pageId,name:`${v.sourcePage.name} · 重新设计`,width:v.sourcePage.width,height:v.sourcePage.height,instances:[],createdAt:new Date().toISOString()});
  await visual.saveInput(id,{...v.creationSettings?.input,pageId:v.pageId,width:v.sourcePage.width,height:v.sourcePage.height,functions:functionsFor(v),visualRequirements:v.creationSettings?.input.visualRequirements??v.requirements});
  v.visualInput=copy(visual.state(id).input);
  await visual.approve(id,{inputDigest:visual.state(id).input.digest,scope:v.scope,maxCalls:v.maxCalls,stopCondition:v.stopCondition,actor:'user',purpose:'production',authorizationEvidence:input.evidence});
  v.visualApprovalId=visual.state(id).approvals.find(a=>a.inputDigest===v.visualInput.digest).id;v.workflow=flow(service.current(id),v.pageId);
  return {project:await save(id),pageId:v.pageId};
 });}
 async function sourceReview(id,input){
  const p=service.current(id),v=version(id,input.redesignId),page=p.pages.find(p=>p.id===v.sourcePage.id);
  if(!page)fail('原页面缺失，请查看原方案或恢复独立版本');
  const content=sourceContent(p,page);
  if(!sameContent(content,v.content))fail('原页功能内容、普通文字、角色或图片具体版本已改变，请审阅新方案；原方案和视觉稿保留');
  const candidate=p.visualDrafts?.candidates.find(c=>c.id===input.candidateId),attempt=p.visualDrafts?.attempts.find(a=>a.id===candidate?.attemptId);
  if(!v.visualInput||!candidate||candidate.inputDigest!==v.visualInput.digest||candidate.pageId!==v.pageId||candidate.approvalId!==v.visualApprovalId||!attempt?.dispatchedAt||attempt.candidateId!==candidate.id||attempt.inputDigest!==v.visualInput.digest||attempt.approvalId!==v.visualApprovalId||attempt.context?.pageId!==v.pageId)fail('请选择本方案已实际返回的视觉稿候选；核对不生成新视觉稿');
  const currentVersion=sourceVersion(service,id,page),snapshot=copy(page),targets=page.instances.map(n=>({instanceId:n.id,signature:service.targetVersion(id,n)}));
  await visual.image(id,candidate.id);
  for(const asset of v.sourceAssets)if(digest(await service.asset(id,asset.versionId))!==asset.sha256)fail(`原素材摘要不符：${asset.name}；请恢复原始 PNG 后重试`);
  const latest=service.current(id).pages.find(p=>p.id===v.sourcePage.id);
  if(service.current(id)!==p||!latest||sourceVersion(service,id,latest)!==currentVersion||!sameContent(sourceContent(p,latest),v.content))fail('核对期间原页面已有新编辑，请重新查看当前原页');
  const body={redesignId:v.id,originalDigest:v.digest,originalSourceVersion:v.sourceVersion,sourcePage:snapshot,sourceVersion:currentVersion,targets,content,candidateId:candidate.id,candidateSha256:candidate.sha256,attemptId:attempt.id,visualInputDigest:v.visualInput.digest,visualApprovalId:v.visualApprovalId};
  return {...body,digest:digest(body)};
 }
 async function reviewSource(id,input){return service.candidateOperation(id,()=>sourceReview(id,input));}
 async function reconcileSource(id,input){return service.candidateOperation(id,async()=>{
  const v=version(id,input.redesignId),prior=v.sourceReconciliations?.find(r=>r.operationId===input.operationId);
  if(prior){if(!isDeepStrictEqual(prior.input,input))fail('操作标识已用于另一份原页核对');await service.save(id);return {project:copy(service.current(id)),pageId:v.sourcePage.id};}
  if(!text(input.operationId)||input.actor!=='user'||!text(input.evidence))fail('须明确确认保留当前原页编辑并继续已有视觉稿，记录稳定操作标识及依据');
  const review=await sourceReview(id,input);
  if(review.digest!==input.reviewDigest)fail('原页或候选已变化，请重新查看当前原页核对内容后确认');
  (v.sourceReconciliations??=[]).push({...review,operationId:input.operationId,input:copy(input),actor:'user',evidence:input.evidence,confirmedAt:new Date().toISOString()});
  return {project:await save(id),pageId:v.sourcePage.id};
 });}
 async function confirmVisual(id,input){return service.candidateOperation(id,async()=>{
  const v=version(id,input.redesignId);assertRedesignSource(service,id,v);
  if(v.sourceReconciliations?.length&&input.candidateId!==v.sourceReconciliations.at(-1).candidateId)fail('请选择最近原页再核对所确认的已有视觉稿，或重新核对当前候选');
  if(input.actor!=='user'||!text(input.evidence)||!text(input.layoutEvidence))fail('请记录对保留内容及新布局的实际查看与确认');
  const missing=v.content.filter(c=>!input.contentIds?.includes(c.id));
  if(!Array.isArray(input.contentIds)||new Set(input.contentIds).size!==v.content.length||input.contentIds.length!==v.content.length||missing.length)fail(`视觉稿内容待确认：${missing.map(c=>c.content).join('、')||'内容归属不符'}；返回视觉稿修订后继续`);
  const previous=v.visualReview;
  v.visualReview={candidateId:input.candidateId,contentIds:copy(input.contentIds),evidence:input.evidence,layoutEvidence:input.layoutEvidence,actor:'user'};
  try{await visual.select(id,{candidateId:input.candidateId,inputDigest:v.visualInput.digest,actor:'user',confirmationEvidence:input.evidence,...(input.review?{review:input.review}:{})});}catch(error){v.visualReview=previous;throw error;}
  v.workflow=flow(service.current(id),v.pageId);v.status='awaiting_plan';return {project:await save(id),pageId:v.pageId};
 });}
 async function confirmPlan(id,input){return service.candidateOperation(id,async()=>{
  const v=version(id,input.redesignId);assertRedesignSource(service,id,v);
  const d=pageDraft(service.current(id),v.pageId);
  if(!d||d.digest!==input.listDigest||d.basis.pageId!==v.pageId||d.basis.visualBasis.referenceId!==v.workflow?.selection?.referenceId||!v.visualReview)fail('清单版本或视觉依据已变化，请查看当前重新设计视觉稿与清单');
  if(input.actor!=='user'||!text(input.evidence))fail('须记录用户对实际组件清单和内容对应的确认');
  planContent(v,d,input.images);
  v.planReview={listDigest:d.digest,images:copy(input.images),componentIds:d.rows.map(r=>r.id),evidence:input.evidence,actor:'user'};v.workflow=flow(service.current(id),v.pageId);v.status='awaiting_component_approval';
  return {project:await save(id),pageId:v.pageId};
 });}
 async function adopt(id,input){return service.candidateOperation(id,async()=>{
  const v=version(id,input.redesignId),p=service.current(id),b=p.sceneAssembly?.batches.find(b=>b.id===input.batchId&&b.pageId===v.pageId);
  if(input.actor!=='user'||!text(input.evidence))fail('请记录用户对新分层版本的明确采用');
  if(!b||service.assemblyState(id,b.id).status!=='complete')fail('请先完成逐件合格交付、全部内容装配与整屏布局审核');
  guardRedesignLayers(service,id,b);
  assertVisualCandidateReviewed(service,id,p.visualDrafts?.candidates.find(c=>c.id===v.visualReview?.candidateId));
  const pageDigest=service.assemblyState(id,b.id).pageDigest;
  v.adoption={batchId:b.id,pageDigest,actor:'user',evidence:input.evidence};v.status='adopted';
  return {project:await save(id),pageId:v.pageId};
 });}
 async function activate(id,input){return service.candidateOperation(id,async()=>{
  const v=version(id,input.redesignId),p=service.current(id);
  if(!['source','redesign'].includes(input.version)||!v.pageId)fail('请选择原页面或已批准的重新设计版本');
  if(p.visualDrafts?.input?.pageId===v.pageId||p.referencePlanning?.draft?.basis.pageId===v.pageId)v.workflow=flow(p,v.pageId);
  const selected=input.version==='source'?v.sourceWorkflow:v.workflow;
  if(p.visualDrafts){p.visualDrafts.input=copy(selected.input);p.visualDrafts.selection=copy(selected.selection);}
  if(p.referencePlanning)p.referencePlanning.draft=copy(p.referencePlanning.versions.find(d=>d.digest===selected.planDigest)??null);
  const pageId=input.version==='source'?v.sourcePage.id:v.pageId;
  if(!p.pages.some(p=>p.id===pageId))fail('该页面已被撤销，可从冻结的原内容恢复独立版本');
  return {project:await save(id),pageId};
 });}
 async function restoreSource(id,input){return service.candidateOperation(id,async()=>{
  const v=version(id,input.redesignId),p=service.current(id);
  if(!text(input.operationId))fail('恢复需要稳定操作标识');
  const prior=(v.restores??=[]).find(r=>r.operationId===input.operationId);if(prior){await service.save(id);return {project:copy(p),pageId:prior.pageId};}
  for(const asset of v.sourceAssets){let bytes;try{bytes=await readFile(join(service.directory(id),'assets',`${asset.versionId}.png`));}catch{fail(`原素材缺失：${asset.name}；请恢复对应原始 PNG 后重试`);}if(digest(bytes)!==asset.sha256)fail(`原素材摘要不符：${asset.name}；请恢复原始 PNG 后重试`);}
  if(service.current(id)!==p)fail('读取原素材时工程已变化，请重新恢复');
  const page=copy(v.sourcePage),ids=new Map([...page.instances,...(page.groups??[])].map(n=>[n.id,randomUUID()]));
  for(const version of v.sourceVersions)if(!p.versions.some(v=>v.id===version.id))p.versions.push(copy(version));
  for(const component of v.sourceComponents)if(!p.components.some(c=>c.id===component.id))p.components.push(copy(component));
  page.id=randomUUID();page.name=`${v.sourcePage.name} · 原内容版本`;page.createdAt=new Date().toISOString();
  for(const n of [...page.instances,...(page.groups??[])]){n.id=ids.get(n.id);if(n.groupId)n.groupId=ids.get(n.groupId);delete n.assembly;}
  p.pages.push(page);v.restores.push({operationId:input.operationId,pageId:page.id});return {project:await save(id),pageId:page.id};
 });}
 return {state,propose,approve,reviewSource,reconcileSource,confirmVisual,confirmPlan,adopt,activate,restoreSource};
}
