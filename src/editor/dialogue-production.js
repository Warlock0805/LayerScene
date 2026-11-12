import {isDeepStrictEqual} from 'node:util';
import {dialogueContext, dialogueVersions} from './project-dialogue.js';
import {suiteDialogueKind} from './dialogue-suite-planning.js';
import {digest} from './reference-planning.js';
import {directionReplacementFor, visualPageState, visualUnresolvedAttempt} from './page-state.js';
import {assertApprovalExecution} from './portable-project.js';
import {productionIntentKind} from '../../public/editor/dialogue-production.js';

const identity=value=>typeof value==='string'&&/^[\w-]{1,100}$/.test(value);
const requirements={
 visual:'按此方案制作整体视觉稿',
 components:'按此方案制作组件',
 instance:'按此方案修改所选图片'
};
const intents=project=>project.projectDialogue?.productionIntents??[];
const sameTarget=(a,b)=>a.projectId===b.projectId&&a.pageId===b.pageId&&
 a.interfaceId===b.interfaceId&&a.interfaceVersionId===b.interfaceVersionId;

function currentSource(service,project,revisionId,pageId) {
 const {revisions,heads}=dialogueVersions(project),revision=revisions.find(item=>item.id===revisionId);
 const task=project.projectDialogue?.tasks?.find(item=>item.id===revision?.taskId);
 if(task?.kind===suiteDialogueKind)throw service.editError('请先从整套规划确定要制作的实际界面，再在对应界面明确制作范围与批准。',409);
 const context=dialogueContext(service,project,pageId);
 if(!task||heads[revision.lineageId]!==revision.id||!sameTarget(context,revision.context))
  throw service.editError('当前界面或方案版本已变化，请从该界面的当前方案重新明确制作。',409);
 return {revision,task,context};
}

export async function recordDialogueProduction(service,id,body) {
 if(!body||!identity(body.operationId)||!identity(body.revisionId)||
    typeof body.pageId!=='string'||!Object.hasOwn(requirements,body.kind)||
    !['message','result-button'].includes(body.source)||body.source==='message'&&productionIntentKind(body.text)!==body.kind)
  throw service.editError('请选择当前方案和明确的制作操作。');
 const intent={id:body.operationId,revisionId:body.revisionId,kind:body.kind,source:body.source,
  text:body.source==='message'?body.text.trim():requirements[body.kind]};
 return service.candidateOperation(id,async()=>{
  const project=service.current(id),prior=intents(project).find(item=>item.id===intent.id);
  if(prior){
   if(prior.context.pageId!==body.pageId||Object.keys(intent).some(key=>prior[key]!==intent[key]))
    throw service.editError('此制作要求已有其他内容，请核对原记录。',409);
   return {intent:structuredClone(prior)};
  }
  const {context,revision,task}=currentSource(service,project,intent.revisionId,body.pageId);
  const existing=intents(project).find(item=>item.context.projectId===id&&item.context.pageId===context.pageId&&item.revisionId===intent.revisionId&&
   item.kind===intent.kind&&item.source===intent.source&&item.text===intent.text);
  if(existing)return {intent:structuredClone(existing)};
  Object.assign(intent,{context,revision:structuredClone(revision),analysis:{kind:task.kind,text:task.input.text,
   references:structuredClone(task.references??[])},createdAt:new Date().toISOString()});
  await service.save(id,{projectDialogue:{...project.projectDialogue,productionIntents:[...intents(project),intent]}});
  return {intent};
 });
}

export function freezeDialogueProduction(service,project,value) {
 const intent=intents(project).find(item=>item.id===value.id);
 if(!intent||intent.context.projectId!==project.id)throw service.editError('原工程制作意图无法核对。',409);
 const {path,input}=value.operation,body=input.context??input;
 if(body.pageId!==intent.context.pageId||body.projectId!==undefined&&body.projectId!==project.id||
    value.scope.pageIds.length!==1||value.scope.pageIds[0]!==body.pageId)
  throw service.editError('交接目标须与原工程对话一致。',409);
 const {context}=currentSource(service,project,intent.revisionId,body.pageId);
 const page=service.pageFor(project,body.pageId);
 let nativeInput,approvals,role;
 if(intent.kind==='visual'&&path==='/api/visual-codex/requests'){
  const visual=visualPageState(project,page.id),approval=visual.approvals.find(item=>item.id===body.approvalId);
  if(!visual.input||visual.input.digest!==body.inputDigest||approval?.inputDigest!==body.inputDigest||
     approval.actor!=='user'||approval.purpose!=='production'||approval.callAuthorized!==true||directionReplacementFor(project,{pageId:page.id,approvalId:approval.id}))
   throw service.editError('当前视觉稿范围缺少适用的用户批准，请在整体视觉稿中确认范围、预算和停止条件。',409);
  if(visualUnresolvedAttempt(project,page.id))
   throw service.editError('此界面的原视觉稿请求仍待核对，请查看原请求。',409);
  if(visual.attempts.filter(attempt=>attempt.approvalId===approval.id&&attempt.dispatchedAt).length>=approval.maxCalls)
   throw service.editError('当前视觉稿批准的调用次数已用尽，请明确确认新的范围与预算。',409);
  nativeInput=visual.input;
  approvals=[approval];
  role='planning';
 }else if(intent.kind==='components'&&path===`/api/projects/${project.id}/continuous-create`){
  const list=project.referencePlanning?.versions.find(item=>item.digest===input.listDigest&&item.basis.pageId===page.id);
  if(!list||!Array.isArray(input.expectedScope?.members)||!Array.isArray(input.componentIds)||!input.productionReview)
   throw service.editError('请先在组件制作中审阅当前清单、逐件制作范围和保留要求。',409);
  if(intent.analysis.kind==='image-component-analysis'&&list.basis.dialogueRevisionId!==intent.revisionId)
   throw service.editError('组件清单与所选看图分析版本不一致，请从原方案重新打开组件制作。',409);
  nativeInput={listDigest:list.digest,basis:list.basis,rows:list.rows.filter(row=>input.componentIds.includes(row.id)),
   ordinaryTexts:list.ordinaryTexts,scope:input.expectedScope,maxNewCalls:input.maxCalls??0,stopCondition:input.stopCondition??null,
   memberBudgets:input.memberBudgets??[],productionReview:input.productionReview};
  approvals=[...new Set(input.expectedScope.members.map(item=>item.approvalId).filter(Boolean))].map(approvalId=>
   project.referencePlanning.approvals.find(approval=>approval.id===approvalId));
  if(approvals.some(approval=>!approval?.productionAuthorized||approval.actor!=='user'))
   throw service.editError('所选组件的原批准已失效，请在组件制作中重新审阅适用范围。',409);
  role='editing';
 }else if(intent.kind==='instance'&&path==='/api/component-codex/requests'&&body.instanceId){
  const approval=project.componentGeneration?.revisionApprovals?.find(item=>item.id===body.approvalId);
  const proposal=project.componentGeneration?.revisionProposals?.find(item=>item.id===approval?.proposalId);
  const instance=page.instances.find(item=>item.id===body.instanceId);
  if(!instance||!proposal||proposal.pageId!==page.id||proposal.instanceId!==instance.id||
     approval.actor!=='user'||!approval.productionAuthorized)
   throw service.editError('当前图片实例缺少适用的用户批准，请在组件制作中确认原素材与修改范围。',409);
  nativeInput={proposal,instance,requirements:input.text};
  approvals=[approval];
  role='editing';
 }else throw service.editError('制作操作与原对话明确选择的入口不匹配。',409);
 for(const approval of approvals)assertApprovalExecution(service,project.id,approval.id);
 if(value.role!==role)throw service.editError('制作操作与原职责不匹配。',409);
 return structuredClone({revisionId:intent.revisionId,target:context,requirements:intent.text,
  input:nativeInput,approvals,operationDigest:digest(value.operation)});
}

export function validateDialogueProduction(service,project,draft) {
 if(!draft.productionHandoff)return;
 if(!isDeepStrictEqual(draft.productionHandoff,freezeDialogueProduction(service,project,draft)))
  throw service.editError('制作交接的目标、素材或批准已变化，请核对当前方案和原交接。',409);
}

export function dialogueProductionArchive(project,records) {
 const archive=new Map((project.projectDialogue?.productionArchive??[]).map(item=>[item.intentId,item]));
 for(const draft of records){
  if(!draft.productionHandoff||!intents(project).some(intent=>intent.id===draft.id))continue;
  const {id,stage,role,requestId,requestRefs,preparation,submissionReceipt,message}=draft;
  archive.set(id,{intentId:id,productionHandoff:draft.productionHandoff,
   draft:{id,stage,role,requestId,requestRefs,preparation:preparation?{status:preparation.status,message:preparation.message}:null,
    submissionReceipt:submissionReceipt?{batchIds:submissionReceipt.batchIds}:null,message}});
 }
 return [...archive.values()];
}

export async function readDialogueProduction(project,{drafts,readRecovery}) {
 if(!intents(project).length)return [];
 const records=await drafts();
 const archive=project.projectDialogue?.productionArchive??[];
 const linked=records.some(draft=>draft.productionHandoff&&draft.requestId)||archive.some(item=>item.draft?.requestId);
 const recovery=linked?await readRecovery(records):{tasks:[],summaries:[]};
 return intents(project).map(intent=>{
  const archived=archive.find(item=>item.intentId===intent.id);
  const draft=records.find(draft=>draft.productionHandoff&&draft.id===intent.id)??archived?.draft;
  const refs=draft?.requestRefs??[];
  const refsOf=task=>refs.some(ref=>ref.namespace===task.stage&&ref.requestId===task.requestId);
  const tasks=recovery.tasks.filter(refsOf).map(task=>{
   if(task.stage==='visual'){
    const visual=visualPageState(project,task.pageId),candidate=visual.candidates.find(item=>item.requestId===task.requestId);
    return {...task,candidate:candidate?{id:candidate.id,sha256:candidate.sha256,review:candidate.preservationReview??null}:null};
   }
   const original=project.componentGeneration?.tasks?.find(item=>item.requestId===task.requestId);
   return {...task,hasCandidate:!!original?.candidate,candidateId:original?.candidateId??null,instanceId:original?.instance?.id??null,
    review:original?.events?.filter(event=>!event.application?.authority?.error&&['commit-reviewed','reject-reviewed'].includes(event.input?.operation))
      .map(event=>({decision:event.input.operation,at:event.at,phase:event.input.arguments?.phase??null,
       delivered:event.application?.status==='delivered',reason:event.input.arguments?.reason??null}))??[]};
  });
  const batches=recovery.summaries.filter(item=>item.assembly&&(item.tasks.some(refsOf)||item.drafts.some(item=>item.id===draft?.id)||
    archived?.draft.submissionReceipt?.batchIds?.includes(item.batchId)))
   .map(item=>({batchId:item.batchId,pageId:item.pageId,progress:item.progress,gaps:item.gaps,status:item.assembly.status}));
  return {intent,handoff:draft?.productionHandoff??archived?.productionHandoff??null,tasks,batches,historical:intent.context.projectId!==project.id,
   draft:draft?{id:draft.id,stage:draft.stage,role:draft.role,requestId:draft.requestId??null,preparation:draft.preparation?
    {status:draft.preparation.status,message:draft.preparation.message}:null,message:draft.message??draft.requestRefsError??null}:null};
 });
}

export function dialogueProductionReview(service,entry,pageId) {
 if(!entry||entry.historical||entry.intent.context.pageId!==pageId||
    !entry.tasks.some(task=>task.candidate||task.hasCandidate)&&!entry.batches.some(batch=>batch.progress?.images.qualified))
  throw service.editError('请在当前界面选择有原始成果记录的制作任务。',409);
 return {intentId:entry.intent.id,revisionId:entry.intent.revisionId,requirements:entry.intent.text,
  tasks:entry.tasks.map(({requestId,state,budget,reason,candidate,review})=>({requestId,state,budget,reason,
   ...(candidate?{candidate}:{}),...(review?{review}:{})})),batches:entry.batches};
}
