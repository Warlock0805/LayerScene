import { preserveDetails } from './disclosure-state.js';
import { pageDraft } from './page-state.js';
export function initComponentGeneration({root,getProject,getPage=()=>getProject().pages[0],acceptProject,api,conversations,onBack}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const button=(text,id,action)=>{const n=el('button',text,id);n.onclick=action;n.type='button';return n;};
 const heading=el('div');heading.className='planning-heading';heading.append(el('h1','组件制作与审核'),button('返回画布','generation-back',()=>{root.hidden=true;onBack();}));
 const status=el('p','从当前用户批准的清单选择图片组件。','generation-status');status.setAttribute('role','status');
 const dependencyStatus=el('p','正在检查组件运行依赖。','generation-dependencies');dependencyStatus.setAttribute('role','status');
 const checkDependencies=button('检查组件运行依赖','generation-check-dependencies',()=>dependencies(false));
 const prepareDependencies=button('准备组件运行依赖','generation-prepare-dependencies',()=>dependencies(true));
 const choices=el('select',null,'generation-component'),budget=el('input',null,'generation-budget');budget.type='number';budget.min='1';budget.value='1';
 const instructions=el('textarea',null,'generation-instructions');instructions.value='按已批准的规格制作选中组件，普通文字保持独立，合格即停止。';instructions.maxLength=12000;
 const field=(text,node)=>{const n=el('label',text);n.append(node);return n;};
 const submit=button('提交 Codex 制作','generation-submit',send),recover=button('核对原请求状态','generation-recover',refresh);
 const waitNote=el('p','停止等待不代表后台取消。返回画布后原请求和候选仍保留；未知调用须先核对原记录。','generation-wait-note');
 const list=el('div',null,'generation-history');root.append(heading,status,dependencyStatus,checkDependencies,prepareDependencies,waitNote,field('已批准组件',choices),field('本件调用上限（从批次已批准额度中分配）',budget),field('制作要求',instructions),submit,recover,list);
 let binding,projectId,busy=false,dependencyReady=null,dependencyBusy=false,options=[],session=0,focusTask=null,readOnlyTarget=false;const drafts=new Map(),recoveries=new Map();
 async function dependencies(prepare=false){
  if(dependencyBusy)return;const ownSession=session;dependencyBusy=true;checkDependencies.disabled=true;prepareDependencies.disabled=true;
  dependencyStatus.textContent=prepare?'正在准备组件运行依赖，完成后可继续制作。':'正在检查组件运行依赖。';
  try{
   const result=await api('/api/component-workflow'+(prepare?'/prepare':''),...(prepare?[{}]:[]));
   if(ownSession!==session||root.hidden)return;
   dependencyReady=result.ready===true;
   dependencyStatus.textContent=dependencyReady?'组件运行依赖已就绪，可继续制作。':(result.issues??[]).map(issue=>`${issue.message}；${issue.action}`).join('。')||'组件运行依赖待核对，请重新检查。';
  }catch(error){if(ownSession===session){dependencyReady=false;dependencyStatus.textContent=`组件运行依赖检查失败：${error.message}。请重新检查，已有成果可继续查看和保存。`;}}
  finally{if(ownSession===session){dependencyBusy=false;checkDependencies.disabled=false;prepareDependencies.disabled=false;updateSubmit();}}
 }
 const labels={candidate:'合格候选待比较采用',conflict:'合格候选与当前编辑冲突',adopted:'合格候选已采用',queued:'已排队，等待聊天处理',prepared:'规格已冻结，等待执行就绪',permission_consumed:'许可已消费，实际调用与结果待核对',saved_pending_review:'候选已保存，等待实际单件审核',rejected_content:'候选内容未通过，请核对剩余额度与停止条件',stage_done:'中间图已审核，等待透明化',delivered:'单件已审核交付，等待绑定画布',applied:'合格版本已进入画布',reconcile:'原调用或本地保存待核实',infrastructure_timeout:'工具等待超时，保留原调用与剩余额度',budget_exhausted:'已达批准调用上限，当前缺件保留',needs_targeted_review:'连续内容失败，等待针对性检查',paused:'已暂停新增调用',blocked_undispatched:'已核实未派发，原预留转为阻塞',ended_with_missing:'流程结束，当前仍有缺件'};
 const message=value=>{status.textContent=value;};
 const validTasks=()=>getProject().componentGeneration?.tasks?.filter(task=>task&&task.row&&task.approval&&Array.isArray(task.events))??[];
 async function guarded(action){if(busy)return;const ownSession=session;busy=true;submit.disabled=true;try{await action();}catch(e){if(ownSession===session)message(e.message+'。制作要求保留，可核对原请求或返回画布。');}finally{if(ownSession===session){busy=false;updateSubmit();}}}
 function atApprovedLimit(task){return task.status==='budget_exhausted'||(task.events??[]).some(event=>{const result=event.application?.authority?.result;return [result,result?.summary].some(value=>value&&(value.next_action==='stop_at_approved_limit'||value.boundary==='budget_exhausted'||value.budget_exhausted===true));});}
 function supplementalStatus(task){const delivery=task.supplementalDeliveries?.at(-1);return delivery?(task.reuseRevisions?.find(r=>r.id===delivery.revisionId)?.status??(task.binding?'applied':'qualified')):null;}
 function hasQualifiedResult(task){return !!supplementalStatus(task)||['applied','delivered','candidate','conflict','adopted'].includes(task.status);}
 function hasUnknownCall(task){return task.inFlight===true||task.requestStatus==='unknown';}
 function qualifiedLabel(task){
  const p=getProject(),candidate=p.instanceEditing?.candidates?.find(c=>c.id===task.candidateId),binding=task.binding;
  const versionId=candidate?.versionId??binding?.versionId,version=p.versions?.find(v=>v.id===versionId);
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
  return '合格结果已保留，当前使用情况待核对';
 }
 function taskLabel(task){
  if(hasQualifiedResult(task))return `${supplementalStatus(task)?'零新增调用补充交付：':''}${qualifiedLabel(task)}${supplementalStatus(task)?`；原请求${task.requestStatus==='failed'?'失败记录保留':task.requestStatus}`:''}${hasUnknownCall(task)?'；另有调用待核实，请核对原请求':''}`;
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
 function recoveryOf(task){return recoveries.get(task.id)??task.recovery;}
 function recoveryText(task){
  const r=recoveryOf(task);if(!r)return '';
  const events=(task.events??[]).filter(e=>!e.application?.authority?.error),attempts=new Set(events.map(e=>e.application?.work?.attempt_id).filter(Boolean));
  const reserved=events.flatMap(e=>{const result=e.application?.authority?.result;return [result?.reserved_calls,result?.summary?.reserved_calls];}).filter(Number.isInteger);
  const used=Math.max(attempts.size,0,...reserved),current=Number.isInteger(task.maxCalls)?Math.max(0,task.maxCalls-used):null;
  const remaining=Number.isInteger(r.remainingCalls)?`${current===null?r.remainingCalls:Math.min(r.remainingCalls,current)} 次`:'待原账本核对';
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
 function taskSummary(task){const page=getProject().pages.find(page=>page.id===task.pageId),experience=task.productionExperience,applied=experience?.state==='frozen'?`；已冻结采用 ${experience.applications.length} 条制作经验`:experience?'；经验候选待单件规格确认':'';return `${page?`${page.name} · `:''}${task.row.name}：${taskLabel(task)}；分配上限 ${task.maxCalls} 次${reviewProgress(task)}${recoveryText(task)}${applied}。${taskReason(task)}`;}
 function evidenceText(value,limit=1200){if(value===undefined||value===null)return null;const text=String(value).replace(/data:[^\s"']+;base64,[A-Za-z0-9+/=]+/gi,'[图片数据保存在原返回文件]').replace(/Bearer\s+[^\s"',}]+/gi,'[认证信息保留在服务端]');return text.length>limit?text.slice(0,limit)+'…（完整记录保存在磁盘）':text;}
 function taskEvidence(task){
  const recovery=recoveryOf(task),spec=task.identity?.visual_spec??recovery?.reference?.visual_spec??{},events=task.events??[];
  return JSON.stringify({taskId:task.id,requestId:task.requestId,pageId:task.pageId,interfaceVersionId:task.interfaceVersionId,componentId:task.componentId,approvalId:task.approval.id,status:task.status,requestStatus:task.requestStatus,error:evidenceText(task.error),contractSha256:task.contractSha256,identitySha256:task.identitySha256,sourceSha256:task.source?.sha256,listingSha256:task.listingSha256,workflow:{version:task.workflow?.version,fingerprint:task.workflow?.fingerprint},visual_spec:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(key=>[key,evidenceText(spec[key],1800)])),ledger:{maxCalls:task.maxCalls,remainingCalls:recovery?.remainingCalls,inFlight:task.inFlight,attemptId:task.attempt?.attempt_id,frozenInputSha256:task.attempt?.frozenInputSha256,nextAction:evidenceText(recovery?.nextAction),issues:(recovery?.issues??[]).slice(0,8).map(issue=>evidenceText(typeof issue==='string'?issue:issue.message))},review:{eventCount:events.length,recent:events.slice(-12).map(event=>({operationId:event.operationId,operation:event.input?.operation,attemptId:event.input?.arguments?.attempt_id,reason:evidenceText(event.input?.arguments?.reason),error:evidenceText(event.application?.authority?.error),imageSha256:event.input?.arguments?.expected_image_sha256}))},files:{taskDirectory:evidenceText(task.taskDirectory),listing:evidenceText(task.listing),originalReturn:evidenceText(task.attempt?.rawResultPath)},result:{candidateId:task.candidateId,versionId:task.binding?.versionId,instanceId:task.binding?.instanceId}},null,2);
 }
 function updateSubmit(){const existing=selectedTask();submit.disabled=busy||dependencyReady===false||!options.length||!binding||!!existing||!!focusTask;submit.textContent=existing?'已有制作记录':'提交 Codex 制作';}
 function selectionStatus(){const task=selectedTask();if(task)message(taskSummary(task)+(readOnlyTarget?' 历史任务只读查看，当前批准与画布保持。':''));else if(focusTask)message('原任务记录待核对，当前仅只读查看，不选择其他成员。');else if(options.length)message('当前组件尚未制作，可按已批准范围提交。');updateSubmit();}
 choices.onchange=()=>{const focused=!!focusTask;focusTask=null;readOnlyTarget=false;if(focused)render();else selectionStatus();};
 function render(){preserveDetails(root,projectId+':'+getPage().id,renderContent);const task=originalTask(),entry=task?root.querySelector?.('#generation-task-'+task.id):null;if(entry){entry.open=true;entry.scrollIntoView?.({block:'start'});entry.focus?.();}}
 function renderContent(){
  const previous=options[Number(choices.value)],p=getProject(),plan=p.referencePlanning,d=pageDraft(p,getPage().id);options=[];choices.replaceChildren();
  for(const approval of plan?.approvals??[]){if(!approval.productionAuthorized||approval.actor!=='user'||approval.purpose!=='production'||approval.digest!==d?.digest||approval.route!=='transparent-first-v3')continue;
   for(const id of approval.componentIds){const row=d.rows.find(row=>row.id===id);if(!row)continue;const option=el('option',`${row.id} · ${row.name} · ${row.outputType} · 批准 ${approval.createdAt?.replace('T',' ').slice(0,19)??approval.id.slice(0,8)} · 总上限 ${approval.maxCalls??'已记录'} 次${validTasks().some(t=>t.approval.id===approval.id&&t.componentId===row.id)?' · 已有制作记录':''}`);option.value=String(options.length);choices.append(option);options.push({approval,row});}
  }
  choices.value=String(Math.max(0,options.findIndex(item=>item.approval.id===previous?.approval.id&&item.row.id===previous?.row.id)));submit.disabled=!options.length||!binding;
  readOnlyTarget=false;if(focusTask){const task=originalTask();let selected=task?options.findIndex(o=>o.approval.id===task.approval.id&&o.row.id===task.componentId):-1;if(task&&selected<0){readOnlyTarget=true;selected=options.length;options.push({approval:task.approval,row:task.row});const option=el('option',`${task.row.name} · 历史任务（只读）`);option.value=String(selected);choices.append(option);}choices.value=selected<0?'':String(selected);if(task){budget.value=String(task.maxCalls);instructions.value=task.instructions??instructions.value;}else readOnlyTarget=true;}choices.disabled=readOnlyTarget;
  list.replaceChildren();for(const [index,task] of (p.componentGeneration?.tasks??[]).entries()){if(!task?.row||!task?.approval||!Array.isArray(task.events)){list.append(el('p',`第 ${index+1} 条任务记录损坏，请核对原工程文件；其他任务保留。`));continue;}if(focusTask&&task!==originalTask())continue;const line=el('p',taskSummary(task)),details=el('details'),evidence=el('pre');details.id='generation-task-'+task.id;details.tabIndex=-1;details.dataset.disclosureKey='task:'+task.id;evidence.textContent=taskEvidence(task);details.append(el('summary','查看制作身份、冻结规格与审核摘要'),evidence,el('p','完整原返回与账本保存在原工程及任务磁盘记录中，图片数据及认证不在面板展开。'));list.append(line,details);if(task.candidate){const candidate=el('a','查看原候选 PNG',`generation-candidate-${task.id}`);candidate.href=`/api/projects/${encodeURIComponent(projectId)}/generation-candidate/${encodeURIComponent(task.id)}`;candidate.target='_blank';candidate.rel='noopener noreferrer';list.append(candidate);}
   const versionId=task.binding?.versionId??p.instanceEditing?.candidates?.find(c=>c.id===task.candidateId)?.versionId;if(versionId&&p.versions?.some(v=>v.id===versionId)){const image=el('a','查看已保存素材 PNG',`generation-result-${task.id}`);image.href=`/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(versionId)}`;image.target='_blank';image.rel='noopener noreferrer';list.append(image);}
   if(task.candidate?.previews)for(const [background,label] of [['light','查看原尺寸浅底预览'],['dark','查看原尺寸深底预览']]){
    if(!task.candidate.previews[background])continue;
    const preview=el('a',label,`generation-preview-${background}-${task.id}`);preview.href=`/api/projects/${encodeURIComponent(projectId)}/generation-candidate/${encodeURIComponent(task.id)}?background=${background}`;preview.target='_blank';preview.rel='noopener noreferrer';list.append(preview);
   }
   if(!readOnlyTarget&&recoveryOf(task)&&!task.binding&&!task.candidateId&&!task.supplementalDeliveries?.length&&!['applied','adopted','candidate','conflict'].includes(task.status))renderCoordination(task);
   if(!readOnlyTarget&&task.requestStatus==='failed'&&!task.inFlight&&task.candidate&&!task.binding&&!task.candidateId)renderReuse(task);}
  selectionStatus();
  if(!options.length&&!focusTask)message('请先在“参考图与组件清单”确认当前生产范围、路线与组件调用预算。');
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
 function coordinationText(delivery){
  const states={queued:'已向既有聊天排队继续原任务',submitted:'已向既有聊天发送继续原任务的请求',unknown:'既有聊天的继续请求投递结果待核实，请核对原记录',failed:'既有聊天的继续请求已被明确拒绝，请核对原记录',submitting:'既有聊天的继续请求正在投递，等待核对结果'};
  return `${states[delivery?.status]??'原任务协调状态待核对'}。原候选与调用记录保留，新增生图调用须另经原账本授权。${delivery?.error?' '+delivery.error:''}`;
 }
 function productionText(delivery){
  const states={queued:'已发送原预算续作请求到既有聊天',submitted:'已发送原预算续作请求到既有聊天',unknown:'原预算续作请求投递结果待核实，请核对原聊天',failed:'原预算续作请求已被明确拒绝，请核对原聊天',submitting:'原预算续作请求正在投递，等待核对结果'};
  return `${states[delivery?.status]??'原预算续作状态待核对'}。只有原账本新许可才会调用图片工具，继续保留原任务与候选。${delivery?.error?' '+delivery.error:''}`;
 }
 function renderCoordination(task){
  const box=el('details'),evidence=el('textarea',null,`generation-recovery-evidence-${task.id}`);box.dataset.disclosureKey='coordination:'+task.id;box.append(el('summary',`${task.row.name} · 恢复原任务协调`),el('p','核对既有聊天与原任务后，将继续审核与收尾的请求发送给原聊天；生图仍须原账本另行授权。'),field('原聊天与原请求的实际核对依据',evidence));
  const delivery=recoveryOf(task)?.request?.coordinationDelivery??task.request?.coordinationDelivery;if(delivery)box.append(el('p',coordinationText(delivery),`generation-coordination-state-${task.id}`));
  box.append(button('恢复原任务协调',`generation-coordinate-${task.id}`,()=>guarded(async()=>{
   const ownSession=session,originalProjectId=projectId;
   const result=await api(`/api/projects/${originalProjectId}/recover-generation`,{requestId:task.requestId,evidence:evidence.value});
   if(ownSession!==session||root.hidden||getProject()?.id!==originalProjectId)return;
   recoveries.set(task.id,{...recoveryOf(task),request:result.request});render();message(coordinationText(result.coordination));
  })));
  const production=recoveryOf(task)?.request?.productionDelivery??task.request?.productionDelivery;if(production)box.append(el('p',productionText(production),`generation-production-state-${task.id}`));
  if(recoveryOf(task)?.canContinue===true)box.append(button(`使用原剩余 ${recoveryOf(task).remainingCalls} 次额度继续制作`,`generation-continue-${task.id}`,()=>guarded(async()=>{
   const ownSession=session,originalProjectId=projectId;
   const result=await api(`/api/projects/${originalProjectId}/continue-generation`,{requestId:task.requestId,evidence:evidence.value});
   if(ownSession!==session||root.hidden||getProject()?.id!==originalProjectId)return;
   recoveries.set(task.id,{...recoveryOf(task),...result});render();message(productionText(result.coordination));
  })));
  list.append(box);
 }
 async function refresh(){return guarded(async()=>{
  const ownSession=session;let recovery,error;
  try{recovery=await api(`/api/projects/${projectId}/generation-recovery`);}catch(e){error=e;}
  const p=await api(`/api/projects/${projectId}`);if(ownSession!==session||getProject()?.id!==p.id||root.hidden)return;
  if(recovery){recoveries.clear();for(const item of recovery.tasks??[])recoveries.set(item.task?.id??item.taskId,item);}
  acceptProject(p);render();
  if(error)message((selectedTask()?taskSummary(selectedTask())+'；':'')+error.message+'；已保留原请求，可返回画布继续编辑。');
 });}
 async function send(){return guarded(async()=>{
  const item=options[Number(choices.value)];if(!item)throw new Error('请先选择实际用户批准的组件');
  const existing=validTasks().find(t=>t.approval.id===item.approval.id&&t.componentId===item.row.id);if(existing){message('该组件已有任务。'+taskSummary(existing)+'可查看已保存制作记录。');return;}
  const requestId=crypto.randomUUID(),context={projectId,pageId:item.approval.pageId,approvalId:item.approval.id,componentId:item.row.id,maxCalls:Number(budget.value)};
  const ownSession=session,originalProjectId=projectId,body={requestId,targetThreadId:binding?.targetThreadId??null,text:instructions.value,context};
  if(conversations)await conversations.bridge('/api/component-codex','/requests',body);
  else{const response=await fetch('/api/component-codex/requests',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':binding.sessionToken},body:JSON.stringify(body)});
  const r=await response.json();if(!response.ok)throw new Error(r.error);}
  const p=await api(`/api/projects/${originalProjectId}`);if(ownSession!==session||root.hidden||getProject()?.id!==originalProjectId)return;acceptProject(p);render();message('已提交同一绑定聊天，等待实际制作。可核对原请求状态或返回画布。');
 });}
 function cache(){if(projectId&&!focusTask)drafts.set(projectId,{instructions:instructions.value,budget:budget.value});}
 return {close(){cache();session++;busy=false;root.hidden=true;},async open(target={}){cache();focusTask=target.taskId||target.requestId?target:null;session++;busy=false;dependencyBusy=false;dependencyReady=null;const ownSession=session;projectId=getProject().id;recoveries.clear();root.hidden=false;const saved=drafts.get(projectId);instructions.value=saved?.instructions??'按已批准的规格制作选中组件，普通文字保持独立，合格即停止。';budget.value=saved?.budget??'1';binding=null;try{binding=await api('/api/component-codex/binding');}catch(e){message(e.message);}if(ownSession!==session||root.hidden)return;render();await dependencies();await refresh();},refresh};
}
