import {renderTaskControls,taskProgressLabels,workflowControlLabels} from './task-recovery.js';

const dialogueProductionCaptions={visual:'制作整体视觉稿',components:'制作组件',instance:'修改所选图片'};

export function batchRepairCommand(value){
 const prefix=/^(?:请\s*)?修图(?=\s|[:：]|$)\s*[:：]?\s*/u;
 if(typeof value!=='string')return null;
 const source=value.trim();
 const explicit=prefix.test(source),natural=/^(?:请\s*)?(?:修复|修改|修订)\s+/u;
 if(!explicit&&!natural.test(source))return null;
 const match=/^([^：:\n]+?)\s*[：:]\s*(\S[\s\S]*)$/u.exec(source.replace(explicit?prefix:natural,''));
 if(!match&&!explicit)return null;
 return match?{pageName:match[1].trim(),requirements:match[2].trim()}:{};
}

export function productionIntentKind(value) {
 if(typeof value!=='string')return null;
 const match=/^(?:请)?按(?:照)?(?:这版|这个|此|该)?方案(?:开始)?((?:制作|生成)(?:整体视觉稿|组件)?|修改所选图片)[。！!]?$/.exec(value.trim());
 if(!match)return null;
 return match[1].endsWith('组件')?'components':match[1]==='修改所选图片'?'instance':'visual';
}

const dialogueProductionStageLabels={waiting:'待审阅',ready:'待开始',preparing:'正在准备原制作任务',submitted:'已登记原制作任务',
 rejected:'派发前准备失败',unknown:'原提交结果待核对',cancelled:'已取消'};
const dialogueProductionTaskLabels={queued:'等待制作',running:'制作进行中',interrupted:'服务重开，等待继续',save_failed:'原返回待补存',unknown:'原调用结果待核对',
 candidate_ready:'原候选已保存，待采用',awaiting_review:'候选待实际审核',revision_required:'原成果待修订',
 quality_failed:'单件审核未通过',saved_pending_placement:'合格素材已保存，待装配',completed:'原成果已保存',
 stopped:'制作已停止',failed:'制作失败',closed:'原任务已结束',result_unverified:'原回复已收到，成果归属待核对'};

const productionElement=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
function productionButton(text,id,action) {
 return Object.assign(productionElement('button',text),{id,type:'button',onclick:action});
}

export function dialogueProductionChoices(revisionId,onChoose) {
 const controls=productionElement('details','');
 controls.append(productionElement('summary','按此方案制作'));
 for(const [kind,label] of Object.entries(dialogueProductionCaptions)){
  controls.append(productionButton(label,'project-dialogue-make-'+kind+'-'+revisionId,()=>onChoose(kind)));
 }
 return controls;
}

export function dialogueProductionAdvice(intent) {
 const result=intent.suite?.page??intent.revision.result;
 const style=Object.entries(result.style??{}).map(([key,value])=>({palette:'配色',shape:'造型',material:'材质',effects:'效果'}[key]+ ' · '+value));
 const layout=Array.isArray(result.layout)?result.layout.map(item=>typeof item==='string'?item:item.description??item.requirement??item.name??JSON.stringify(item)):[];
 const components=(result.rows??[]).map(row=>row.name+' · '+row.description);
 return [...(result.advice??[]),...layout,...style,...(result.productionRequirements??[]),...components,result.visualNotes].filter(Boolean).join('\n');
}

function productionInputLines(kind,input) {
 if(kind==='visual')return [input.functions,input.visualRequirements,input.creationControls?.layoutRequirements,input.creationControls?.instructions,
  input.structureReference&&'原图 '+input.structureReference.name,input.savedStyle&&'风格 '+input.savedStyle.name,
  ...(input.referenceBindings??[]).map(binding=>binding.reference?.name).filter(Boolean)];
 if(kind==='instance')return [input.instance.name,input.requirements,'原素材版本 '+input.instance.versionId];
 return ['组件清单 '+input.listDigest,...input.rows.map(row=>row.name+' · '+row.outputType+' · '+row.description),
  ...input.basis.references.map(reference=>reference.name??reference.id),'新增调用上限 '+(input.maxNewCalls??0)+' 次',input.stopCondition];
}

export function renderDialogueProduction(entry,{base,sourceLabel,onConfigure,onDraft,onTask,onBatch,onChat,onReview,onControl,onRecovery,replacementDrafts}) {
 const {intent,handoff,draft,tasks,batches,historical}=entry;
 const section=productionElement('section','');
 section.id='project-dialogue-production-'+intent.id;
 section.className='project-dialogue-task';
 const target=handoff?.target??intent.context,input=handoff?.input;
 section.append(productionElement('h3',dialogueProductionCaptions[intent.kind]),productionElement('p',intent.text),
  productionElement('p',target.pageName+' · '+(input?.width??target.width)+' × '+(input?.height??target.height)+' · 方案 '+sourceLabel),
  ...(intent.suite?[productionElement('p','整套规划页 '+intent.suite.page.name)]:[]),
  productionElement('p',draft?dialogueProductionStageLabels[draft.stage]??draft.stage:'制作要求已保存，待核对素材、范围与批准'));
 if(handoff){
  const detail=productionElement('details','');
  detail.append(productionElement('summary','查看冻结的制作交接'));
  if(handoff.suite)detail.append(productionElement('p','规划版本 '+handoff.suite.revisionId+' · '+handoff.suite.page.name),
   ...handoff.suite.resources.filter(item=>item.source).map(item=>productionElement('p','方案素材 '+item.row.name+' · '+item.source.versionId)));
  for(const line of productionInputLines(intent.kind,input).filter(Boolean))detail.append(productionElement('p',line));
  for(const approval of handoff.approvals)detail.append(productionElement('p','引用原批准 '+approval.id+' · 上限 '+approval.maxCalls+' 次 · '+approval.stopCondition));
  section.append(detail);
 }
 if(draft?.message||draft?.preparation?.message)section.append(productionElement('p',draft.message??draft.preparation.message));
 const role=draft?.role??(intent.kind==='visual'?'planning':'editing');
 if(!historical){
  if(!draft)section.append(productionButton('核对制作范围','project-dialogue-production-configure-'+intent.id,()=>onConfigure(intent)));
  else if(!draft.requestId&&draft.stage!=='cancelled')section.append(productionButton('打开原交接','project-dialogue-production-draft-'+intent.id,()=>onDraft(draft)));
  if(draft?.preparation&&!draft.requestId){
   section.append(productionButton(role==='planning'?'打开界面设计聊天':'打开组件制作聊天',
    'project-dialogue-production-chat-'+intent.id,()=>onChat(role,target.pageId)));
  }
 }
 for(const task of tasks){
  const row=productionElement('article',''),budget=task.budget;
  const progress=taskProgressLabels[task.progress];
  const state=workflowControlLabels[task.state]??dialogueProductionTaskLabels[task.state]??task.state;
  row.append(productionElement('p',[progress,progress===state?null:state,'请求 '+task.requestId].filter(Boolean).join(' · ')));
  if(task.control&&task.control.state!=='active')row.append(productionElement('p',workflowControlLabels[task.control.state]));
  if(task.startedAt||task.endedAt)row.append(productionElement('p','开始 '+(task.startedAt??'尚无记录')+' · 结束 '+(task.endedAt??'尚无记录')));
  if(!historical&&onControl)row.append(...renderTaskControls(task,'project-dialogue',onControl,replacementDrafts));
  if(task.reason||task.result)row.append(productionElement('p',task.reason??task.result));
  if(task.continuation?.message)row.append(productionElement('p',task.continuation.message));
  if(!historical&&onRecovery){
   if(task.actions?.restoreReturn)row.append(productionButton('补存原返回','project-dialogue-production-save-'+task.requestId,()=>onRecovery(task,'recover-task-return')));
   else if(task.actions?.check&&task.state==='awaiting_review'&&task.stage==='component'&&task.control?.state!=='paused')
    row.append(productionButton('核对原候选审核','project-dialogue-production-resume-'+task.requestId,()=>onRecovery(task,'continue-task')));
   else if(task.actions?.check&&['interrupted','unknown'].includes(task.state)&&!['paused','stopped','replaced'].includes(task.control?.state))
    row.append(productionButton('继续并核对原制作','project-dialogue-production-resume-'+task.requestId,()=>onRecovery(task,'continue-task')));
  }
  row.append(productionElement('p','批准上限 '+(budget.maxCalls??'待核对')+' · 已调用 '+(budget.usedCalls??'待核对')+' · 预留 '+(budget.reservedCalls??'待核对')+
   ' · 未知 '+(budget.unknownCalls??'待核对')+' · 剩余 '+(budget.remainingCalls??'待核对')));
  if(task.candidate||task.hasCandidate){
   const original=base+(task.candidate?'/visual-original-images/':'/generation-candidate/')+encodeURIComponent(task.candidate?.id??task.taskId);
   row.append(Object.assign(productionElement('img',''),{src:original,alt:task.candidate?'原视觉稿返回':'原组件候选',loading:'lazy',width:160}),
    Object.assign(productionElement('a','查看原图'),{href:original,target:'_blank',rel:'noopener'}));
  }
  const visualReview=task.candidate?.review;
  if(visualReview)row.append(productionElement('p',({pass:'保留要求审核通过',failed:'保留要求审核未通过',uncertain:'保留要求待核对'})[visualReview.status]??visualReview.status));
  for(const review of task.review??[]){
   const outcome=review.delivered?'单件审核合格':review.decision==='commit-reviewed'?'阶段审核通过':'阶段审核退回';
   row.append(productionElement('p',[outcome,review.phase,review.reason].filter(Boolean).join(' · ')));
  }
  if(!historical)row.append(productionButton('查看原任务与成果','project-dialogue-production-result-'+task.requestId,()=>onTask(task)));
  if(!historical&&task.targetThreadId&&['running','unknown','queued','interrupted','reserved','stopping'].includes(task.state))
   row.append(productionButton('打开原制作聊天','project-dialogue-production-chat-'+task.requestId,()=>onChat(role,target.pageId,task.targetThreadId)));
  section.append(row);
 }
 for(const batch of batches){
  const images=batch.progress?.images;
  if(images)section.append(productionElement('p','批次 '+batch.batchId+' · 合格 '+images.qualified+'/'+images.total+' · 已装配 '+images.placed+'/'+images.total+
   ' · 整屏布局 '+({pass:'审核通过',revise:'待修订'}[batch.progress.layout]??'待审核')));
  for(const gap of batch.gaps??[])section.append(productionElement('p',gap.message));
  if(!historical)section.append(productionButton('查看原装配批次','project-dialogue-production-batch-'+batch.batchId,()=>onBatch(batch)));
 }
 if(!historical&&(tasks.some(task=>task.candidate||task.hasCandidate)||batches.some(batch=>batch.progress?.images.qualified)))
  section.append(productionButton('基于原成果继续文字评审','project-dialogue-production-review-'+intent.id,()=>onReview(entry)));
 return section;
}
