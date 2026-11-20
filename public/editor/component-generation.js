import { preserveDetails } from './disclosure-state.js';
import { pageDraft, belongsToCurrentVersion, visualPageState } from './page-state.js';
import { originalTaskActions } from './task-recovery.js';
export function initComponentGeneration({root,getProject,getPage=()=>getProject().pages[0],acceptProject,api,onBack,onDependencies}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const button=(text,id,action)=>{const n=el('button',text,id);n.onclick=action;n.type='button';return n;};
 const heading=el('div');heading.className='planning-heading';heading.append(el('h1','组件制作与审核'),button('返回画布','generation-back',()=>{root.hidden=true;onBack();}));
 const status=el('p','核对当前组件的原制作记录与审核结果。','generation-status');status.setAttribute('role','status');
 const dependencyStatus=el('p','正在检查组件运行依赖。','generation-dependencies');dependencyStatus.setAttribute('role','status');
 const checkDependencies=button('检查组件运行依赖','generation-check-dependencies',()=>dependencies(false));
 const prepareDependencies=button(onDependencies?'图片与组件依赖设置':'准备组件运行依赖','generation-prepare-dependencies',()=>onDependencies?onDependencies():dependencies(true));
 const choices=el('select',null,'generation-component');
 const field=(text,node)=>{const n=el('label',text);n.append(node);return n;};
 const waitNote=el('p',null,'generation-wait-note');
 const list=el('div',null,'generation-history');root.append(heading,status,dependencyStatus,checkDependencies,prepareDependencies,waitNote,field('查看已批准组件的制作记录',choices),list);
 let projectId,busy=false,dependencyBusy=false,options=[],session=0,focusTask=null;
 // 审阅状态独立于重绘生成的 DOM；作用域变化后旧响应不能写入新视图。
 let intermediateScope=null;const intermediateReviews=new Map(),singleReviews=new Map();
 const reviewScope=()=>{const p=getProject(),pageId=getPage().id;return JSON.stringify([session,p.id,pageId,focusTask,pageDraft(p,pageId)?.digest,visualPageState(p,pageId).selection?.candidateId??p.referencePlanning?.pageVersionSelections?.[pageId]]);};
 async function dependencies(prepare=false){
  if(dependencyBusy)return;const ownSession=session;dependencyBusy=true;checkDependencies.disabled=true;prepareDependencies.disabled=true;
  dependencyStatus.textContent=prepare?'正在准备组件运行依赖，完成后可继续制作。':'正在检查组件运行依赖。';
  try{
   const result=await api('/api/component-workflow'+(prepare?'/prepare':''),...(prepare?[{}]:[]));
   if(ownSession!==session||root.hidden)return;
   dependencyStatus.textContent=result.ready===true?'组件运行依赖已就绪，可继续制作。':(result.issues??[]).map(issue=>`${issue.message}；${issue.action}`).join('。')||'组件运行依赖待核对，请重新检查。';
  }catch(error){if(ownSession===session)dependencyStatus.textContent=`组件运行依赖检查失败：${error.message}。请重新检查，已有成果可继续查看和保存。`;}
  finally{if(ownSession===session){dependencyBusy=false;checkDependencies.disabled=false;prepareDependencies.disabled=!!focusTask;}}
 }
 const labels={candidate:'合格候选待比较采用',conflict:'合格候选与当前编辑冲突',adopted:'合格候选已采用',queued:'已排队，等待聊天处理',prepared:'规格已冻结，等待执行就绪',permission_consumed:'许可已消费，实际调用与结果待核对',saved_pending_review:'候选已保存，等待实际单件审核',rejected_content:'候选内容未通过，请核对剩余额度与停止条件',stage_done:'中间图已审核，等待透明化',delivered:'单件已审核交付，等待绑定画布',applied:'合格版本已进入画布',reconcile:'原调用或本地保存待核实',infrastructure_timeout:'工具等待超时，保留原调用与剩余额度',budget_exhausted:'已达批准调用上限，当前缺件保留',needs_targeted_review:'连续内容失败，等待针对性检查',paused:'已暂停新增调用',blocked_undispatched:'已核实未派发，原预留转为阻塞',ended_with_missing:'流程结束，当前仍有缺件'};
 const message=value=>{status.textContent=value;};
 const validTasks=()=>getProject().componentGeneration?.tasks?.filter(task=>task&&task.row&&task.approval&&Array.isArray(task.events))??[];
 const historical=task=>getProject().portableRecovery?.requestIds?.includes(task.requestId)||getProject().portableRecovery?.approvalIds?.includes(task.approval?.id);
 async function guarded(action){if(busy)return;const ownSession=session;busy=true;try{await action();}catch(e){if(ownSession===session)message(e.message+'。制作要求保留，可核对原请求或返回画布。');}finally{if(ownSession===session){busy=false;}}}
 function atApprovedLimit(task){return task.status==='budget_exhausted'||(task.events??[]).some(event=>{const result=event.application?.authority?.result;return [result,result?.summary].some(value=>value&&(value.next_action==='stop_at_approved_limit'||value.boundary==='budget_exhausted'||value.budget_exhausted===true));});}
 function supplementalStatus(task){const delivery=task.supplementalDeliveries?.at(-1);return delivery?(task.reuseRevisions?.find(r=>r.id===delivery.revisionId)?.status??(task.binding?'applied':'qualified')):null;}
 function hasQualifiedResult(task){return !!supplementalStatus(task)||['applied','delivered','candidate','conflict','adopted'].includes(task.status);}
 function hasUnknownCall(task){return task.inFlight===true||task.requestStatus==='unknown';}
 function originalVersion(task){
  const p=getProject(),version=p.versions?.find(v=>v.id===task.deliveredVersionId),g=version?.generation;
  return version?.sha256&&g&&task.contractSha256&&task.attempt?.attempt_id&&g.taskId===task.id&&g.requestId===task.requestId&&g.approvalId===task.approval?.id&&g.componentId===task.componentId&&g.contractSha256===task.contractSha256&&g.attemptId===task.attempt.attempt_id&&g.listDigest===task.listDigest&&g.interfaceVersionId===task.interfaceVersionId&&p.components?.some(c=>c.id===version.componentId)?version:null;
 }
 function qualifiedLabel(task){
  const p=getProject(),candidate=p.instanceEditing?.candidates?.find(c=>c.id===task.candidateId),binding=task.binding;
  const preserved=originalVersion(task),versionId=candidate?.versionId??binding?.versionId??preserved?.id,version=p.versions?.find(v=>v.id===versionId);
  if(versionId&&Array.isArray(p.versions)&&!version)return '合格结果记录保留，素材版本缺失，请核对';
  const instanceId=candidate?.instanceId??binding?.instanceId,pageId=candidate?.pageId??task.pageId;
  const instance=p.pages.filter(page=>!pageId||page.id===pageId).flatMap(page=>page.instances??[]).find(i=>i.id===instanceId);
  if(version&&instance?.versionId===version.id)return '合格版本已在画布使用';
  if(candidate){
   if(candidate.status==='adopted'||candidate.adoptedAt)return instance&&version?'已有采用记录，当前已切回其他版本':'合格结果已保留，当前使用情况待核对';
   if(candidate.status==='conflict'||task.status==='conflict')return labels.conflict;
   if(version&&instance)return labels.candidate;
  }
  if(task.status==='conflict'||supplementalStatus(task)==='conflict')return labels.conflict;
  if(binding&&version)return instance?'合格版本已保留，当前画布使用其他版本':'合格版本已保留，当前画布绑定待核对';
  if(preserved)return '原版本合格素材已保存；当前画布尚未装配';
  return '合格结果已保留，当前使用情况待核对';
 }
 function taskLabel(task){
  if(hasQualifiedResult(task))return `${supplementalStatus(task)?'零新增调用补充交付：':''}${qualifiedLabel(task)}${supplementalStatus(task)?`；原请求${task.requestStatus==='failed'?'失败记录保留':task.requestStatus}`:''}${hasUnknownCall(task)?'；另有调用待核实，请核对原请求':''}`;
  if(task.returnBlock&&!task.returnBlock.resolvedAt)return `${task.requestStatus==='unknown'?'原调用结果待核实；':''}${task.returnBlock.code==='blocked_ownership_uncertain'?'原返回归属待核对':task.returnBlock.code==='blocked_save_path_unavailable'?'原返回保存通道不可用':'原返回保存受阻'}；保留同一次结果，核对后补存与审核`;
  if(['waiting','ready','blocked'].includes(task.scheduling?.state))return task.scheduling.state==='blocked'?'制作等待处理：'+(shortReason(task.scheduling.queueReason)||'原批准或依赖待核对，请查看制作记录'):task.scheduling.queueReason;
  if(task.scheduling?.state==='running'&&task.inFlight)return '图片工具已实际开始；等待原结果保存与单件审核';
  if(task.paused&&task.status!=='paused')return `已暂停新增调用；${labels[task.status]??task.status}`;
  if(atApprovedLimit(task))return '已停止：批准额度已用完；该次未交付，原记录保留';
  if(task.requestStatus==='unknown'&&['queued','prepared'].includes(task.status))return '聊天等待结果待核实；保留原请求，尚未领取实际生图调用';
  return labels[task.status]??({unknown:'结果待核实，请核对原请求；不重复制作',failed:'请求失败，记录保留'}[task.requestStatus])??task.status;
 }
 const originalTask=()=>focusTask?validTasks().find(t=>(!focusTask.taskId||t.id===focusTask.taskId)&&(!focusTask.requestId||t.requestId===focusTask.requestId)):null;
 function selectedTask(){if(focusTask)return originalTask();const item=options[Number(choices.value)];return item?validTasks().find(t=>t.approval.id===item.approval.id&&t.componentId===item.row.id):null;}
 function shortReason(value){
  if(typeof value!=='string')return '';
  const first=value.split(/[；;。\r\n]/)[0].trim();
  if(/(?:[A-Za-z]:[\\/]|https?:\/\/|\/[\w.-]+\/|\b[a-z]+_[a-z_]+\b|\b(?:expired|ENOENT|EACCES|EPERM)\b|[a-f0-9]{32,}|[{}])/i.test(first))return '';
  return first.length>80?first.slice(0,80)+'…（完整原因见详情）':first;
 }
 function taskReason(task){if(hasQualifiedResult(task))return '';const reason=task.events?.findLast(e=>e.input?.operation==='reject-reviewed'&&!e.application?.authority?.error)?.input.arguments?.reason;return shortReason(reason)||shortReason(task.error)||(reason||task.error?'制作遇到问题，详细原因见制作记录':'');}
 function recoveryOf(task){return task.recovery;}
 function recoveryText(task){
  const r=recoveryOf(task)??{};
  const events=(task.events??[]).filter(e=>!e.application?.authority?.error),attempts=new Set(events.map(e=>e.application?.work?.attempt_id).filter(Boolean));
  const reserved=events.flatMap(e=>{const result=e.application?.authority?.result;return [result?.reserved_calls,result?.summary?.reserved_calls];}).filter(Number.isInteger);
  const used=Math.max(attempts.size,0,...reserved),current=Number.isInteger(task.maxCalls)?Math.max(0,task.maxCalls-used):null;
  const remaining=Number.isInteger(r.remainingCalls)?`${current===null?r.remainingCalls:Math.min(r.remainingCalls,current)} 次`:current===0?'0 次':'待原账本核对';
  if(historical(task))return `；原工程剩余额度 ${remaining}（历史账本记录）`;
  const completed=hasQualifiedResult(task)&&!hasUnknownCall(task);
  const currentIssues=(r.issues??[]).map(issue=>typeof issue==='string'?issue:issue.message??issue.label??issue.code).filter(issue=>!completed||!/原锁|\b(?:lock|lease)\b/i.test(issue));
  if(completed&&!currentIssues.length)return `；实际剩余额度 ${remaining}`;
  const issues=[...new Set(currentIssues.map(issue=>/\bENOENT\b/.test(issue)?'素材或制作记录文件缺失，请展开详情核对':shortReason(issue)||'执行状态待核对'))];
  const actions={reconcile_evidence:'核对受影响项的原记录与证据',verify_original_call:'核对原调用与同一返回，保留未知状态',return_to_canvas:'返回画布使用已保存成果',complete_delivery:'继续原任务交付收尾',review_candidate:'查看并实际审核原候选',stop_at_approved_limit:'批准额度已用完，保留当前成果',review_repeated_failures:'在原聊天针对性检查源图、参考和修正依据，核对当前失败历史后继续',continue_original_task:'在原聊天继续同一任务，派发须另经原账本授权'};
  const action=typeof r.nextAction==='string'?r.nextAction:r.nextAction?.message??r.nextAction?.label??r.nextAction?.code,next=actions[action]??shortReason(action);
  return `；实际剩余额度 ${remaining}${issues.length?'；待核对：'+issues.slice(0,2).join('；')+(issues.length>2?`等 ${issues.length} 项`:''):''}${next?'；下一安全动作：'+next:''}`;
 }
 function reviewProgress(task){
  const attempts=new Set((task.events??[]).map(e=>e.application?.work?.attempt_id).filter(Boolean));
  const correction=task.attempt?.correction;
  const reason=shortReason(correction?.sources?.at(-1)?.reason);
  return `${attempts.size?`；已用额度 ${attempts.size}/${task.maxCalls} 次`:''}${reason?`；修正依据：${reason}`:''}`;
 }
 function taskSummary(task){const page=getProject().pages.find(page=>page.id===task.pageId),experience=task.productionExperience,applied=experience?.state==='frozen'?`；已冻结采用 ${experience.applications.length} 条制作经验`:experience?'；经验候选待单件规格确认':'',predecessor=task.predecessor,lineage=predecessor?`；${task.continuationKind==='alpha-solid-single'?'历史direct1次、solid1次；历史合计':task.continuationKind==='alpha-single'?'历史直接透明1/1次、首个后继3/3次、上期透明续作2/2次；历史合计':task.continuationKind==='alpha-intermediate'?'历史直接透明1/1次、首个后继3/3次；历史合计':'原批准已用'} ${predecessor.originalBudget.used}/${predecessor.originalBudget.maxCalls} 次；本次独立新增上限${['alpha-single','alpha-solid-single'].includes(task.continuationKind)?'1次（透明化1）':task.continuationKind==='alpha-intermediate'?'2次（透明化2）':'3次（纯色1、透明化2）'}；谱系总上限 ${predecessor.lineageCallLimit} 次`:'';return `${historical(task)?'历史记录 · 原工程：':''}${page?`${page.name} · `:''}${task.row.name}：${taskLabel(task)}；分配上限 ${task.maxCalls} 次${reviewProgress(task)}${recoveryText(task)}${applied}${lineage}。${taskReason(task)}${historical(task)?' 副本不继承原请求、批准与预算的执行权；请回原工程核对。':''}`;}
 function evidenceText(value,limit=1200){if(value===undefined||value===null)return null;const text=String(value).replace(/data:[^\s"']+;base64,[A-Za-z0-9+/=]+/gi,'[图片数据保存在原返回文件]').replace(/Bearer\s+[^\s"',}]+/gi,'[认证信息保留在服务端]');return text.length>limit?text.slice(0,limit)+'…（完整记录保存在磁盘）':text;}
 function taskEvidence(task){
  const image=getProject().componentImageCoordination?.images?.find(i=>i.id===task.imageCoordinationId);
  if(image)return JSON.stringify({imageCoordination:{id:image.id,owner:image.owner,sourceSha256:image.source.sha256,listRevision:image.listRevision,confirmation:image.confirmation.fullBatch??{approvalId:image.confirmation.approval.id},members:image.members.map(m=>({componentId:m.componentId,internalComponentId:m.internalComponentId,requestId:m.requestId,taskId:m.taskId})),taskPackage:image.taskPackage,receipt:image.receipt},component:JSON.parse(taskEvidenceWithoutImage(task))},null,2);
  return taskEvidenceWithoutImage(task);
 }
 function taskEvidenceWithoutImage(task){
  const recovery=recoveryOf(task),spec=task.identity?.visual_spec??recovery?.reference?.visual_spec??{},events=task.events??[];
  return JSON.stringify({taskId:task.id,requestId:task.requestId,pageId:task.pageId,interfaceVersionId:task.interfaceVersionId,componentId:task.componentId,approvalId:task.approval.id,status:task.status,requestStatus:task.requestStatus,error:evidenceText(task.error),contractSha256:task.contractSha256,identitySha256:task.identitySha256,sourceSha256:task.source?.sha256,listingSha256:task.listingSha256,workflow:{version:task.workflow?.version,fingerprint:task.workflow?.fingerprint},visual_spec:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(key=>[key,evidenceText(spec[key],1800)])),ledger:{maxCalls:task.maxCalls,remainingCalls:recovery?.remainingCalls,inFlight:task.inFlight,attemptId:task.attempt?.attempt_id,frozenInputSha256:task.attempt?.frozenInputSha256,nextAction:evidenceText(recovery?.nextAction),issues:(recovery?.issues??[]).slice(0,8).map(issue=>evidenceText(typeof issue==='string'?issue:issue.message))},review:{eventCount:events.length,recent:events.slice(-12).map(event=>({operationId:event.operationId,operation:event.input?.operation,attemptId:event.input?.arguments?.attempt_id,reason:evidenceText(event.input?.arguments?.reason),error:evidenceText(event.application?.authority?.error),imageSha256:event.input?.arguments?.expected_image_sha256}))},files:{taskDirectory:evidenceText(task.taskDirectory),listing:evidenceText(task.listing),originalReturn:evidenceText(task.attempt?.rawResultPath)},result:{candidateId:task.candidateId,versionId:task.binding?.versionId,instanceId:task.binding?.instanceId}},null,2);
 }
 function selectionStatus(){const task=selectedTask(),item=options[Number(choices.value)];if(task)message(taskSummary(task)+(focusTask?' 历史任务只读查看，当前批准与画布保持。':''));else if(focusTask)message('原任务记录待核对，当前仅只读查看，不选择其他成员。');else if(item&&historical(item))message('原工程历史批准只读；副本不继承原批准与预算的执行权，请回原工程核对。');else if(options.length)message('当前组件尚未制作，请在清单成员、复用与预算中明确执行。');}
 choices.onchange=()=>{if(!focusTask)selectionStatus();};
 function render(){
  const scope=reviewScope();
  if(scope!==intermediateScope){intermediateReviews.clear();singleReviews.clear();intermediateScope=scope;}
  else for(const [prefix,reviews] of [['intermediate',intermediateReviews],['single',singleReviews]])for(const [id,state] of reviews){const input=root.querySelector?.('#'+(state.prefix??prefix)+'-evidence-'+id);if(input)state.evidence=input.value;}
  preserveDetails(root,projectId+':'+getPage().id,renderContent);const task=originalTask(),entry=task?root.querySelector?.('#generation-task-'+task.id):null;if(entry){entry.open=true;entry.scrollIntoView?.({block:'start'});entry.focus?.();}
 }
 function renderContent(){
  const previous=options[Number(choices.value)],p=getProject(),plan=p.referencePlanning,d=pageDraft(p,getPage().id);options=[];choices.replaceChildren();
  waitNote.textContent=p.portableRecovery?'历史记录及其批准、余额属于原工程，副本不继承执行权。副本当前新范围须另行审阅与批准。':'';
  waitNote.hidden=!p.portableRecovery;
  for(const approval of plan?.approvals??[]){if(!approval.productionAuthorized||approval.actor!=='user'||approval.purpose!=='production'||approval.digest!==d?.digest||approval.route!=='transparent-first-v3')continue;
   for(const id of approval.componentIds){const row=d.rows.find(row=>row.id===id);if(!row)continue;const option=el('option',`${row.id} · ${row.name} · ${row.outputType} · 批准 ${approval.createdAt?.replace('T',' ').slice(0,19)??approval.id.slice(0,8)} · 总上限 ${approval.maxCalls??'已记录'} 次${validTasks().some(t=>t.approval.id===approval.id&&t.componentId===row.id)?' · 已有制作记录':''}`);option.value=String(options.length);choices.append(option);options.push({approval,row});}
  }
  choices.value=String(Math.max(0,options.findIndex(item=>item.approval.id===previous?.approval.id&&item.row.id===previous?.row.id)));
  if(focusTask){const task=originalTask();let selected=task?options.findIndex(o=>o.approval.id===task.approval.id&&o.row.id===task.componentId):-1;if(task&&selected<0){selected=options.length;options.push({approval:task.approval,row:task.row});const option=el('option',`${task.row.name} · 历史任务（只读）`);option.value=String(selected);choices.append(option);}choices.value=selected<0?'':String(selected);}choices.disabled=!!focusTask;
  list.replaceChildren();for(const [index,task] of (p.componentGeneration?.tasks??[]).entries()){if(!task?.row||!task?.approval||!Array.isArray(task.events)){list.append(el('p',`第 ${index+1} 条任务记录损坏，请核对原工程文件；其他任务保留。`));continue;}if(focusTask&&task!==originalTask())continue;if(!focusTask&&(task.pageId&&task.pageId!==getPage().id||task.interfaceVersionId&&!belongsToCurrentVersion(p,getPage().id,task)))continue;const line=el('p',taskSummary(task)),details=el('details'),evidence=el('pre');details.id='generation-task-'+task.id;details.tabIndex=-1;details.dataset.disclosureKey='task:'+task.id;evidence.textContent=taskEvidence(task);details.append(el('summary','查看制作身份、冻结规格与审核摘要'),evidence,el('p','完整原返回与账本保存在原工程及任务磁盘记录中，图片数据及认证不在面板展开。'));list.append(line,details);if(task.candidate){const candidate=el('a','查看原候选 PNG',`generation-candidate-${task.id}`);candidate.href=`/api/projects/${encodeURIComponent(projectId)}/generation-candidate/${encodeURIComponent(task.id)}`;candidate.target='_blank';candidate.rel='noopener noreferrer';list.append(candidate);}
   if(!focusTask&&!historical(task)&&task.requestId){
    const ownSession=session;
    list.append(originalTaskActions({api,base:`/api/projects/${projectId}`,stage:'component',requestId:task.requestId,
     prefix:'generation-original-'+task.id,isCurrent:()=>session===ownSession&&!root.hidden,refresh}));
   }
   const versionId=task.binding?.versionId??p.instanceEditing?.candidates?.find(c=>c.id===task.candidateId)?.versionId??originalVersion(task)?.id;if(versionId&&p.versions?.some(v=>v.id===versionId)){const image=el('a','查看已保存素材 PNG',`generation-result-${task.id}`);image.href=`/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(versionId)}`;image.target='_blank';image.rel='noopener noreferrer';list.append(image);}
   if(task.candidate?.previews)for(const [background,label] of [['light','查看原尺寸浅底预览'],['dark','查看原尺寸深底预览']]){
    if(!task.candidate.previews[background])continue;
    const preview=el('a',label,`generation-preview-${background}-${task.id}`);preview.href=`/api/projects/${encodeURIComponent(projectId)}/generation-candidate/${encodeURIComponent(task.id)}?background=${background}`;preview.target='_blank';preview.rel='noopener noreferrer';list.append(preview);
   }
   if(!focusTask&&!historical(task)&&task.requestStatus==='failed'&&!task.inFlight&&task.candidate&&!task.binding&&!task.candidateId)renderReuse(task);
   if(!historical(task)&&!task.predecessor&&task.requestStatus==='failed'&&atApprovedLimit(task)&&task.attempt?.phase==='direct'&&!hasQualifiedResult(task))renderSuccessor(task);
   if(!historical(task)&&task.predecessor&&!task.continuationKind&&task.requestStatus==='failed'&&atApprovedLimit(task)&&task.attempt?.phase==='alpha'&&!hasQualifiedResult(task))renderIntermediate(task);
   if(!focusTask&&!historical(task)&&!task.inFlight&&!task.paused&&(!task.returnBlock||task.returnBlock.resolvedAt)&&!task.predecessor&&!task.continuationKind&&task.maxCalls===2&&task.requestStatus==='failed'&&atApprovedLimit(task)&&task.attempt?.phase==='solid'&&!hasQualifiedResult(task))renderSingle(task,{rootSolid:true});
   if(!focusTask&&!historical(task)&&!task.inFlight&&!task.paused&&(!task.returnBlock||task.returnBlock.resolvedAt)&&task.continuationKind==='alpha-intermediate'&&task.requestStatus==='failed'&&atApprovedLimit(task)&&task.attempt?.phase==='alpha'&&!hasQualifiedResult(task))renderSingle(task);}
  selectionStatus();
  if(!options.length&&!focusTask)message('当前页面尚无适用制作记录；请在上方清单审阅范围、复用、路线与预算后明确执行。');
 }
 function renderSuccessor(task){
  const approved=getProject().componentGeneration?.successorApprovals?.find(a=>a.predecessorTaskId===task.id),successor=validTasks().find(t=>t.predecessor?.taskId===task.id),box=el('div',null,'successor-'+task.id);
  const start=async approval=>{const result=await api(`/api/projects/${projectId}/fallback-successor/start`,{approvalId:approval.id});acceptProject(result.project);render();message('独立后继已提交工程主聊天，等待新的图片级协调者；原批准及原缺件记录保留。');};
  const image=getProject().componentImageCoordination?.images.find(i=>i.id===successor?.imageCoordinationId);
  const preparing=successor&&approved&&!focusTask&&!historical(successor)&&successor.approval.id===approved.id&&successor.requestId===approved.requestId&&successor.preparation?.state==='preparing'&&!successor.request&&!successor.requestStatus&&!successor.initialized&&!successor.attempt&&!successor.inFlight&&!image?.owner;
  box.append(el('p',preparing?'独立回退准备尚待保存；可沿同一批准继续核对并补存。':successor?'独立回退续作已登记；可在本页查看新增额度、审核及交付。':'可审阅同一缺件的独立回退续作范围与新增额度。'));
  if(successor){box.append(el('p',taskSummary(successor)));if(preparing)box.append(button('继续已批准的独立回退',`successor-start-${task.id}`,()=>guarded(()=>start(approved))));list.append(box);return;}
  if(approved){box.append(button('继续已批准的独立回退',`successor-start-${task.id}`,()=>guarded(()=>start(approved))));list.append(box);return;}
  box.append(button('审阅独立回退续作',`successor-propose-${task.id}`,()=>guarded(async()=>{
   const proposal=await api(`/api/projects/${projectId}/fallback-successor/proposal`,{predecessorTaskId:task.id});
   const review=el('div',null,`successor-review-${task.id}`);
   review.append(el('p',`${proposal.row.name}：沿原源图、原清单与单件质量规格补缺。原批准已用 ${proposal.originalBudget.used}/${proposal.originalBudget.maxCalls} 次；独立新增最多3次（纯色1、透明化2）；谱系总上限 ${proposal.lineageCallLimit} 次。`),el('p',proposal.stopCondition));
   const evidence=el('textarea',null,`successor-evidence-${task.id}`);evidence.maxLength=12000;review.append(field('本次独立新增范围与额度的批准依据',evidence));
   review.append(button('批准新增3次并开始回退',`successor-approve-${task.id}`,()=>guarded(async()=>{
    const approval=await api(`/api/projects/${projectId}/fallback-successor/approve`,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:evidence.value});
    acceptProject(await api(`/api/projects/${projectId}`));await start(approval);
   })),button('返回制作记录',`successor-return-${task.id}`,()=>{render();message('已返回制作记录，独立新增额度尚待明确批准。');}));
   box.append(review);message('请核对独立新增额度与停止条件，确认后从纯色阶段开始。');
  })));list.append(box);
 }
 function renderIntermediate(task){
  const approved=getProject().componentGeneration?.intermediateApprovals?.find(a=>a.predecessorTaskId===task.id),successor=validTasks().find(t=>t.predecessor?.taskId===task.id),box=el('div',null,'intermediate-'+task.id);
  const image=getProject().componentImageCoordination?.images.find(i=>i.id===successor?.imageCoordinationId);
  const preparing=successor&&approved&&!focusTask&&!historical(successor)&&successor.approval.id===approved.id&&successor.requestId===approved.requestId&&successor.preparation?.state==='preparing'&&!successor.request&&!successor.requestStatus&&!successor.initialized&&!successor.attempt&&!successor.inFlight&&!image?.owner;
  let state=intermediateReviews.get(task.id);
  const sameApproval=(a,b)=>!!a&&!!b&&['id','proposalId','predecessorTaskId','requestId'].every(key=>typeof a[key]==='string'&&a[key].length>0&&a[key]===b[key]);
  const awaitingApproval=a=>state?.pending&&state.operation==='approve'&&a?.proposalId===state.proposal?.id&&a?.predecessorTaskId===task.id&&typeof a.requestId==='string'&&a.requestId.length>0;
  const sameChild=child=>sameApproval(child?.approval,state?.approval)&&child.requestId===state.approval.requestId&&child.predecessor?.taskId===task.id&&child.continuationKind==='alpha-intermediate'&&['pageId','componentId','listDigest','interfaceVersionId'].every(key=>child[key]===task[key]);
  const awaitingChild=child=>state?.pending&&state.operation==='start'&&sameChild(child)&&(!state.successorId||child.id===state.successorId)&&!child.initialized&&!child.attempt&&!child.inFlight&&(!child.requestStatus||child.requestStatus==='queued');
  if(state&&(approved&&!sameApproval(approved,state.approval)&&!awaitingApproval(approved)||successor&&(!sameChild(successor)||successor.id!==state.successorId&&!awaitingChild(successor)))){intermediateReviews.delete(task.id);state=null;}
  if(!state){
   const proposal=[...(getProject().componentGeneration?.intermediateProposals??[])].reverse().find(p=>p.predecessorTaskId===task.id&&p.projectId===projectId&&p.pageId===task.pageId&&p.componentId===task.componentId&&p.listDigest===task.listDigest);
   state={scope:intermediateScope,proposal,evidence:'',reviewing:!!proposal,pending:false,approval:approved,successorId:successor?.id};intermediateReviews.set(task.id,state);
  }
  if(successor&&awaitingChild(successor))state.successorId=successor.id;
  const current=()=>{
   if(root.hidden||projectId!==getProject().id||state.scope!==reviewScope()||intermediateReviews.get(task.id)!==state)return false;
   const live=validTasks().find(t=>t.id===task.id),a=getProject().componentGeneration?.intermediateApprovals?.find(a=>a.predecessorTaskId===task.id),child=validTasks().find(t=>t.predecessor?.taskId===task.id);
   return live&&live.componentId===task.componentId&&live.listDigest===task.listDigest&&live.interfaceVersionId===task.interfaceVersionId&&!historical(live)&&belongsToCurrentVersion(getProject(),live.pageId,live)&&live.requestStatus==='failed'&&atApprovedLimit(live)&&live.attempt?.phase==='alpha'&&!hasQualifiedResult(live)&&(!a||sameApproval(a,state.approval)||awaitingApproval(a))&&(!child||sameChild(child)&&(awaitingChild(child)||child.id===state.successorId&&child.preparation?.state==='preparing'&&!child.request&&!child.requestStatus&&!child.initialized&&!child.attempt&&!child.inFlight));
  };
  const run=action=>{
   if(busy||state.pending||!current())return;
   state.pending=true;render();
   return guarded(async()=>{let notice;try{notice=await action();}catch(error){if(current())notice=error.message+'。制作要求保留，可核对原请求或返回画布。';}finally{if(current()){state.pending=false;render();if(notice)message(notice);}}});
  };
  const control=(text,id,action)=>{const node=button(text,id,action);node.disabled=state.pending;return node;};
  const start=async approval=>{
   if(!current())return;state.operation='start';
   const result=await api(`/api/projects/${projectId}/alpha-intermediate/start`,{approvalId:approval.id});if(!current())return;
   const child=result.project.componentGeneration?.tasks?.find(t=>t.predecessor?.taskId===task.id);
   if(state.successorId&&(child?.id!==state.successorId||!sameChild(child)))return;
   state.pending=false;acceptProject(result.project);render();const notice='独立透明续作已提交工程主聊天，等待新的图片级协调者；原批准及原缺件记录保留。';message(notice);return notice;
  };
  box.append(el('p',preparing?'独立透明准备尚待保存；可沿同一批准继续核对并补存。':successor?'独立透明续作已登记；可在本页查看新增额度、审核及交付。':'可审阅同一缺件的独立透明续作范围与新增额度。'));
  if(successor){box.append(el('p',taskSummary(successor)));if(preparing)box.append(control('继续已批准的独立透明',`intermediate-start-${task.id}`,()=>run(()=>start(approved))));list.append(box);return;}
  if(approved||state.approval){box.append(control('继续已批准的独立透明',`intermediate-start-${task.id}`,()=>run(()=>start(approved??state.approval))));list.append(box);return;}
  box.append(control('审阅独立透明续作',`intermediate-propose-${task.id}`,()=>run(async()=>{
   const proposal=state.proposal??await api(`/api/projects/${projectId}/alpha-intermediate/proposal`,{predecessorTaskId:task.id});
   if(!current())return;state.proposal=proposal;state.reviewing=true;
   return '请核对独立新增额度与停止条件，确认后从已审合格中间图的透明化阶段开始。';
  })));
  if(state.reviewing&&state.proposal){
   const proposal=state.proposal;
   const review=el('div',null,`intermediate-review-${task.id}`);
   review.append(el('p',`${proposal.row.name}：复用已审合格纯色原图并保持完整实心内面、边框及高光。历史direct已用1/1次、首个后继已用3/3次；历史合计 ${proposal.originalBudget.used}/${proposal.originalBudget.maxCalls} 次；独立新增最多2次（透明化2）；谱系总上限 ${proposal.lineageCallLimit} 次。`),el('p',proposal.stopCondition));
   const evidence=el('textarea',null,`intermediate-evidence-${task.id}`);evidence.maxLength=12000;evidence.value=state.evidence;evidence.disabled=state.pending;evidence.oninput=()=>{state.evidence=evidence.value;};review.append(field('本次独立新增范围与额度的批准依据',evidence));
   review.append(control('批准新增2次并开始透明续作',`intermediate-approve-${task.id}`,()=>{state.evidence=evidence.value;return run(async()=>{
    state.operation='approve';
    const approval=await api(`/api/projects/${projectId}/alpha-intermediate/approve`,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:state.evidence});
    if(!current())return;
    const saved=getProject().componentGeneration?.intermediateApprovals?.find(a=>a.predecessorTaskId===task.id);
    if(saved&&!sameApproval(saved,approval)){intermediateReviews.delete(task.id);render();return;}
    state.approval=approval;state.operation=null;
    const project=await api(`/api/projects/${projectId}`);if(!current())return;acceptProject(project);return start(approval);
   });}),control('返回制作记录',`intermediate-return-${task.id}`,()=>{if(!current()||state.pending)return;state.reviewing=false;render();message('已返回制作记录，独立新增额度尚待明确批准。');}));
   box.append(review);
  }
  list.append(box);
 }
 function renderSingle(task,{rootSolid=false}={}){
  const prefix=rootSolid?'solid-single':'single',kind=rootSolid?'alpha-solid-single':'alpha-single',collection=rootSolid?'solidSingle':'single';
  const approved=getProject().componentGeneration?.[collection+'Approvals']?.find(a=>a.predecessorTaskId===task.id),successor=validTasks().find(t=>t.predecessor?.taskId===task.id),box=el('div',null,prefix+'-'+task.id);
  const image=getProject().componentImageCoordination?.images.find(i=>i.id===successor?.imageCoordinationId);
  const preparing=successor&&approved&&successor.approval.id===approved.id&&successor.requestId===approved.requestId&&successor.preparation?.state==='preparing'&&!successor.request&&!successor.requestStatus&&!successor.initialized&&!successor.attempt&&!successor.inFlight&&!image?.owner;
  let state=singleReviews.get(task.id);
  const sameApproval=(a,b)=>!!a&&!!b&&['id','proposalId','predecessorTaskId','requestId'].every(key=>typeof a[key]==='string'&&a[key].length>0&&a[key]===b[key]);
  const awaitingApproval=a=>state?.pending&&state.operation==='approve'&&a?.proposalId===state.proposal?.id&&a?.predecessorTaskId===task.id&&typeof a.requestId==='string'&&a.requestId.length>0;
  const sameChild=child=>sameApproval(child?.approval,state?.approval)&&child.requestId===state.approval.requestId&&child.predecessor?.taskId===task.id&&child.continuationKind===kind&&['pageId','componentId','listDigest','interfaceVersionId'].every(key=>child[key]===task[key]);
  const awaitingChild=child=>state?.pending&&state.operation==='start'&&sameChild(child)&&(!state.successorId||child.id===state.successorId)&&!child.initialized&&!child.attempt&&!child.inFlight&&(!child.requestStatus||child.requestStatus==='queued');
  if(state&&(approved&&!sameApproval(approved,state.approval)&&!awaitingApproval(approved)||successor&&(!sameChild(successor)||successor.id!==state.successorId&&!awaitingChild(successor)))){singleReviews.delete(task.id);state=null;}
  if(!state){
   const proposal=[...(getProject().componentGeneration?.[collection+'Proposals']??[])].reverse().find(p=>p.predecessorTaskId===task.id&&p.projectId===projectId&&p.pageId===task.pageId&&p.componentId===task.componentId&&p.listDigest===task.listDigest);
   state={prefix,scope:intermediateScope,proposal,evidence:'',reviewing:!!proposal,pending:false,approval:approved,successorId:successor?.id};singleReviews.set(task.id,state);
  }
  if(successor&&awaitingChild(successor))state.successorId=successor.id;
  const current=()=>{
   if(root.hidden||focusTask||projectId!==getProject().id||state.scope!==reviewScope()||singleReviews.get(task.id)!==state)return false;
   const live=validTasks().find(t=>t.id===task.id),a=getProject().componentGeneration?.[collection+'Approvals']?.find(a=>a.predecessorTaskId===task.id),child=validTasks().find(t=>t.predecessor?.taskId===task.id);
   return live&&(rootSolid?!live.predecessor&&!live.continuationKind&&live.maxCalls===2:live.continuationKind==='alpha-intermediate')&&live.componentId===task.componentId&&live.listDigest===task.listDigest&&live.interfaceVersionId===task.interfaceVersionId&&!historical(live)&&!live.inFlight&&!live.paused&&(!live.returnBlock||live.returnBlock.resolvedAt)&&belongsToCurrentVersion(getProject(),live.pageId,live)&&live.requestStatus==='failed'&&atApprovedLimit(live)&&live.attempt?.phase===(rootSolid?'solid':'alpha')&&!hasQualifiedResult(live)&&(!a||sameApproval(a,state.approval)||awaitingApproval(a))&&(!child||sameChild(child)&&(awaitingChild(child)||child.id===state.successorId&&child.preparation?.state==='preparing'&&!child.request&&!child.requestStatus&&!child.initialized&&!child.attempt&&!child.inFlight));
  };
  const run=action=>{
   if(busy||state.pending||!current())return;
   state.pending=true;render();
   return guarded(async()=>{let notice;try{notice=await action();}catch(error){if(current())notice=error.message+'。单次透明要求及原请求保留，可核对记录或返回画布。';}finally{if(current()){state.pending=false;render();if(notice)message(notice);}}});
  };
  const control=(text,id,action)=>{const node=button(text,id,action);node.disabled=state.pending;return node;};
  const start=async approval=>{
   if(!current())return;state.operation='start';
   let result;try{result=await api(`/api/projects/${projectId}/${kind}/start`,{approvalId:approval.id});}
   catch(error){if(current()&&!error.preparationRequired)state.blockedReturn='单次透明开始结果待核对；沿原批准读取原请求与同次原返回，不重复提交。';throw error;}
   if(!current())return;
   const child=result?.project?.componentGeneration?.tasks?.find(t=>t.predecessor?.taskId===task.id);
   if(!sameChild(child)||state.successorId&&child.id!==state.successorId){state.blockedReturn='单次透明开始结果归属待核对；保留原工程与原请求，不重复提交。';return state.blockedReturn;}
   state.pending=false;acceptProject(result.project);render();const notice=child.requestStatus==='unknown'||result.request?.status==='unknown'?'单次透明结果待核实；请核对原请求与同次原返回，不重复派发。':child.requestStatus==='failed'||result.request?.status==='failed'?'单次透明请求失败，原记录保留；请核对原请求与停止原因，本次不自动重试。':'单次透明续作已提交工程主聊天，等待新的图片级协调者；本次最多1次，原批准及原缺件记录保留。';message(notice);return notice;
  };
  if(successor){
   box.append(el('p',preparing?'单次透明准备尚待保存；可沿同一批准核对并补存。':'单次透明续作已登记；可在本页查看原请求、实际审核及交付。'),el('p',taskSummary(successor)));
   if(preparing)box.append(control('继续保存已批准的单次透明任务',`${prefix}-start-${task.id}`,()=>run(()=>start(approved))));
   list.append(box);return;
  }
  if(state.blockedReturn){
   box.append(el('p',state.blockedReturn),control('核对单次透明原请求',`${prefix}-check-${task.id}`,()=>run(async()=>{
    const project=await api(`/api/projects/${projectId}`);if(!current()||project.id!==projectId)return;
    acceptProject(project);render();return state.blockedReturn;
   })));list.append(box);return;
  }
  if(approved||state.approval){
   box.append(el('p','单次透明续作已批准；明确开始后提交工程主聊天，本次最多1次透明调用。'),control('开始单次透明续作',`${prefix}-start-${task.id}`,()=>run(()=>start(approved??state.approval))));list.append(box);return;
  }
  box.append(control('审阅单次透明续作',`${prefix}-propose-${task.id}`,()=>run(async()=>{
   const proposal=state.proposal??await api(`/api/projects/${projectId}/${kind}/proposal`,{predecessorTaskId:task.id});
   if(!current())return;state.proposal=proposal;state.reviewing=true;
   return `请核对历史${proposal.originalBudget.used}次、本次最多1次、累计上限${proposal.lineageCallLimit}次及停止条件，再明确批准。`;
  })));
  if(state.reviewing&&state.proposal){
   const proposal=state.proposal,solid=proposal.solid??{},review=el('div',null,`${prefix}-review-${task.id}`);
   review.append(el('p',`${proposal.row.name}：复用唯一已审合格实心图并保持完整实心内面、边框及高光。${rootSolid?'历史direct已用1次、solid已用1次':'历史direct已用1/1次、首个后继已用3/3次、上期透明续作已用2/2次'}；历史合计 ${proposal.originalBudget.used}/${proposal.originalBudget.maxCalls} 次；独立新增最多1次（direct0、solid0、透明化1）；谱系总上限 ${proposal.lineageCallLimit} 次。`),el('p',`原组件 ${proposal.componentId}；实心图所属任务 ${solid.taskId}；原attempt ${solid.attemptId}；SHA-256 ${solid.candidateSha256}。`),el('p',proposal.stopCondition));
   const evidence=el('textarea',null,`${prefix}-evidence-${task.id}`);evidence.maxLength=12000;evidence.value=state.evidence;evidence.disabled=state.pending;evidence.oninput=()=>{state.evidence=evidence.value;};review.append(field('本次独立新增范围与额度的批准依据',evidence));
   review.append(control('批准新增1次透明调用',`${prefix}-approve-${task.id}`,()=>{state.evidence=evidence.value;return run(async()=>{
    state.operation='approve';
    const approval=await api(`/api/projects/${projectId}/${kind}/approve`,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:state.evidence});
    if(!current())return;
    const saved=getProject().componentGeneration?.[collection+'Approvals']?.find(a=>a.predecessorTaskId===task.id);
    if(saved&&!sameApproval(saved,approval)){singleReviews.delete(task.id);render();return;}
    state.approval=approval;state.operation=null;
    return '单次透明续作已批准；请明确点击开始，提交本次最多1次透明调用的任务。';
   });}),control('返回制作记录',`${prefix}-return-${task.id}`,()=>{if(!current()||state.pending)return;state.reviewing=false;render();message('已返回制作记录，单次透明方案与批准依据草稿保留。');}));
   box.append(review);
  }
  list.append(box);
 }
 function renderReuse(task){
  const suffix=task.id,box=el('details'),content=el('div'),existing=task.reuseRevisions?.at(-1);box.dataset.disclosureKey='reuse-task:'+task.id;box.append(el('summary',`${task.row.name} · 复核已有候选（0次新增调用）`),content);
  content.append(el('p','按实际用户确认的新范围复核同一原图。普通文字保持独立；合格后原字节入库。'));
  const fields={};for(const [key,label] of [['directObservation','直接观察到的内容'],['approximation','允许的近似'],['completion','本件新的补全范围'],['acceptance','单件验收依据']]){const n=el('textarea',null,`reuse-${key}-${suffix}`);n.value=existing?.input.specification[key]??'';n.maxLength=12000;fields[key]=n;content.append(field(label,n));}
  const evidence=el('textarea',null,`reuse-authorization-${suffix}`);evidence.value=existing?.authorization?.evidence??'';content.append(field('实际用户对此范围及零调用复用的授权依据',evidence));
  const authorize=button('确认本件范围与零调用复用',`reuse-approve-${suffix}`,()=>guarded(async()=>{
   const candidateSha256=task.events.findLast(e=>!e.lateReturn&&e.input?.operation==='accept-return'&&e.input.arguments?.attempt_id===task.attempt?.attempt_id&&!e.application.authority.error)?.input.arguments.expected_image_sha256;
   const proposal=await api(`/api/projects/${projectId}/reuse-proposal`,{requestId:task.requestId,taskId:task.id,attemptId:task.attempt.attempt_id,candidateSha256,specification:Object.fromEntries(Object.entries(fields).map(([key,node])=>[key,node.value]))});
   await api(`/api/projects/${projectId}/approve-reuse`,{revisionId:proposal.id,digest:proposal.digest,actor:'user',evidence:evidence.value});acceptProject(await api(`/api/projects/${projectId}`));render();message('本件新范围与零调用复用已确认，等待实际单件复核。');
  }));content.append(authorize);
  if(existing?.authorization){
   const reviewer=el('input',null,`reuse-reviewer-${suffix}`),observed=el('input',null,`reuse-observed-${suffix}`);observed.type='checkbox';content.append(field('实际审核者',reviewer),field('已对照原图、新范围和候选完成实际单件观察',observed));
   const checks={};for(const [key,label] of [['subject_style','主体与风格'],['internal_geometry','内部比例与结构'],['colors_material','色彩与材质'],['details_orientation','细节与朝向'],['completeness_exclusions','完整性与排除内容'],...(task.row.outputType==='透明PNG'?[['light_background','浅底'],['dark_background','深底'],['holes_edges','孔洞与边缘']]:[])]){const n=el('textarea',null,`reuse-check-${key}-${suffix}`);n.maxLength=12000;checks[key]=n;content.append(field(label+'的具体观察',n));}
   content.append(button('审核通过并登记补充交付（0次新增调用）',`reuse-review-${suffix}`,()=>guarded(async()=>{
    const result=await api(`/api/projects/${projectId}/review-reuse`,{revisionId:existing.id,taskId:task.id,attemptId:existing.input.attemptId,candidateSha256:existing.input.candidateSha256,review:{observed:observed.checked===true,reviewer:reviewer.value,checks:Object.fromEntries(Object.entries(checks).map(([key,n])=>[key,{observed:n.value,status:'pass'}]))}});acceptProject(result.project);render();message(`零新增调用补充交付已登记：${labels[result.status]??result.status}。`);
   })));
  }
  list.append(box);
 }
 async function refresh(){return guarded(async()=>{
  const ownSession=session,originalProjectId=projectId;
  const p=await api(`/api/projects/${originalProjectId}`);if(ownSession!==session||getProject()?.id!==p.id||root.hidden)return;
  acceptProject(p);render();
 });}
 let observedTasks=null;
 function observe(){const p=getProject(),key=JSON.stringify([reviewScope(),p.referencePlanning?.approvals,p.componentGeneration,p.versions,p.instanceEditing?.candidates,p.pages.map(page=>page.instances)]);if(key!==observedTasks){observedTasks=key;render();}}
 return {close(){session++;busy=false;root.hidden=true;},observe,async open(target={}){focusTask=target.taskId||target.requestId?target:null;session++;busy=false;dependencyBusy=false;observedTasks=null;projectId=getProject().id;root.hidden=false;render();await dependencies();await refresh();},refresh};
}
