export function initTaskRecovery({root,getProject,api,onBack,onTask,onCloseAnalysis,acceptProject}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const button=(text,id,action)=>{const n=el('button',text,id);n.type='button';n.onclick=action;return n;};
 const status=el('p','核对各阶段的原请求、已有成果与调用额度。','task-recovery-status');status.setAttribute('role','status');
 const list=el('div',null,'task-recovery-list'),evidenceDrafts=new Map();let session=0,busy=false;
 root.append(el('h1','任务中心'),button('返回画布','task-recovery-back',onBack),status,button('刷新任务状态','task-recovery-refresh',refresh),list);
 const stages={visual:'整体视觉稿',analysis:'组件分析',component:'组件制作'};
 const labels={candidate_ready:'候选已保存，待比较采用',result_unverified:'成果归属待核对，请查看原请求与返回',revision_required:'返回结果待核对与修订',queued:'已排队，尚未开始',running:'实际执行已开始',unknown:'结果未知，先核对原调用',save_failed:'原返回保存失败，恢复保存同一返回',awaiting_review:'原候选已保存，等待实际单件审核',quality_failed:'质量未通过，核对原审核与剩余额度',stopped:'已停止，保留原记录和成果',failed:'原请求明确失败，保留原因与原记录',closed:'已结束此次分析等待，原记录保留；这不代表远端执行已取消，迟到结果不会自动应用。',completed:'原成果已保存'};
 const nextActions={reconcile_evidence:'核对原记录与受阻证据',verify_original_call:'核对原调用，不重复派发',return_to_canvas:'返回画布查看已保存成果',complete_delivery:'恢复原任务协调，完成交付收尾',review_candidate:'在组件制作中审核原候选',stop_at_approved_limit:'原批准额度已用完，保留已有成果',review_repeated_failures:'核对失败历史与针对性修正依据',continue_original_task:'核对后使用原预算继续制作',check_original_request:'核对原请求',restore_return:'恢复保存同一原返回',revise_analysis:'在组件分析中修订原清单',view_original_record:'查看原记录',save_closed_record:'补存同一结束等待记录',review_failure:'查看原失败原因；新任务须回到对应功能明确提交'};
 const active=(own,id)=>own===session&&!root.hidden&&getProject()?.id===id;
 function deliveryText(delivery,production=false){
  const states={queued:'已向既有聊天排队',submitted:'已向既有聊天发送',unknown:'投递结果待核实，请核对原聊天',failed:'投递已被明确拒绝，请核对原记录',submitting:'正在向既有聊天投递，等待核对结果'};
  return (production?'原预算续作：':'原任务协调：')+(states[delivery?.status]??'状态待核对')+'。'+(production?'只有原账本新许可才会调用图片工具。':'新增生图调用须另经原账本授权。')+(delivery?.error??'');
 }
 async function action(id,path,body,message){
  if(busy)return;const own=session;busy=true;status.textContent='正在处理同一原请求…';
  try{const result=await api(`/api/projects/${id}/${path}`,body);if(!active(own,id))return;
   const value=result.tasks?result:await api(`/api/projects/${id}/task-recovery`);if(!active(own,id))return;
   const p=await api(`/api/projects/${id}`);if(!active(own,id))return;acceptProject?.(p);render(value,id);
   status.textContent=result.coordination?deliveryText(result.coordination,path==='continue-generation'):message;
  }catch(error){if(active(own,id))status.textContent='原任务仍保留：'+error.message;}
  finally{if(own===session)busy=false;}
 }
 async function refresh(){
  if(busy)return;const own=++session,id=getProject().id;busy=true;status.textContent='正在核对原任务…';
  try{const value=await api(`/api/projects/${id}/task-recovery`);if(!active(own,id))return;render(value,id);status.textContent=value.tasks.length?'已读取原任务。核对、恢复保存与原预算续作分别明确执行；新任务请在对应功能中确认范围后提交。':'当前工程没有待核对任务。';}
  catch(error){if(own===session)status.textContent='核对失败：'+error.message;}
  finally{if(own===session)busy=false;}
 }
 function render(value,id){
  list.replaceChildren();for(const task of value.tasks){const card=el('section'),page=getProject().pages.find(p=>p.id===task.pageId);
   card.append(el('h2',`${stages[task.stage]} · ${page?.name??'原界面'}`),el('p',task.closurePending?'结束等待记录待补存':task.state==='revision_required'&&task.stage==='analysis'?'分析结果待修订':labels[task.state]??task.state),el('p',`调用额度：${task.remainingCalls===null?'待原账本核对':`剩余 ${task.remainingCalls} 次`}；批准上限 ${task.maxCalls} 次。`));
   const detail=el('details');detail.append(el('summary','原请求与恢复依据'),el('p',`原请求 ${task.requestId}；原版本 ${task.interfaceVersionId??'初始版本'}；原聊天 ${task.targetThreadId??'待核对'}；原批准 ${task.approvalId??'分析不消费图片额度'}`));
   detail.append(el('p',`工程 ${getProject().name??id}；界面 ${page?.name??task.pageId??'原界面'}；提交于 ${task.createdAt??'原记录未提供'}；状态更新于 ${task.updatedAt??'原记录未提供'}。`));
   if(task.execution)detail.append(el('p',`任务执行：${({queued:'等待职责聊天派发',reserved:'原执行者已领取，尚无实际开始证据',running:'实际执行者已开始',waiting:'等待图片执行名额',ready:'容量已释放，等待原聊天领取',result_saved:'原返回已保存'})[task.execution.state]??task.execution.state??'待核对'}；实际开始 ${task.execution.startedAt??'尚未记录'}。`));
   if(task.imageExecution)detail.append(el('p',`图片调用：${({waiting:'等待原图片容量或依赖',ready:'容量可用，等待原执行者领取',reserved:'原许可已领取，尚无图片工具开始证据',running:'图片工具实际已开始',result_saved:'原图片返回已保存，继续审核交付',blocked:'原输入或预算待核对',stopped:'原任务已停止'})[task.imageExecution.state]??task.imageExecution.state}；实际开始 ${task.imageExecution.startedAt??'尚未记录'}。${task.imageExecution.queueReason??''}`));
   if(task.reason)detail.append(el('p',task.reason));if(task.execution?.queueReason)detail.append(el('p',task.execution.queueReason));if(task.workflow)detail.append(el('p',`原工作流 ${task.workflow.version}；指纹 ${task.workflow.fingerprint}`));card.append(detail);
   if(task.recovery){const r=task.recovery;card.append(el('p',`原账本核对：${r.checkedAt??'已保留'}；下一安全动作：${nextActions[r.nextAction]??r.nextAction??'核对原记录'}。`));for(const issue of r.issues??[])card.append(el('p',typeof issue==='string'?issue:issue.message??issue.code));}
   if(task.coordination)card.append(el('p',deliveryText(task.coordination),`task-recovery-coordination-state-${task.requestId}`));
   if(task.production)card.append(el('p',deliveryText(task.production,true),`task-recovery-production-state-${task.requestId}`));
   if(task.actions?.check)card.append(button('核对原请求与调用状态',`task-recovery-check-${task.requestId}`,()=>task.stage==='component'?action(id,'check-generation',{requestId:task.requestId},'已核对原调用与账本，未投递协调或新增制作。'):refresh()));
   card.append(button(task.state==='revision_required'&&task.stage==='analysis'?'查看原分析与修订原因':'查看原任务与结果',`task-recovery-open-${task.requestId}`,()=>onTask(task)));
   if(task.actions?.closeAnalysis&&onCloseAnalysis)card.append(button(task.closurePending?'补存结束等待记录':'结束此次分析等待',`task-recovery-close-${task.requestId}`,()=>{const own=session;onCloseAnalysis(id,task,async p=>{if(own!==session||root.hidden||getProject()?.id!==id)return;acceptProject?.(p);await refresh();status.textContent='已结束此次分析等待。原记录保留，迟到结果不会自动应用。';});}));
   if(task.actions?.restoreReturn??task.state==='save_failed')card.append(button('恢复保存原返回',`task-recovery-save-${task.requestId}`,()=>action(id,'recover-task-return',{stage:task.stage,requestId:task.requestId},'原返回已恢复保存，可查看已有成果。')));
   if(task.actions?.coordinate){
    const evidence=el('textarea',null,`task-recovery-evidence-${task.requestId}`),key=id+':'+task.requestId,label=el('label','原聊天、原请求与账本的实际核对依据');evidence.maxLength=4000;evidence.value=evidenceDrafts.get(key)??'';evidence.oninput=()=>evidenceDrafts.set(key,evidence.value);label.append(evidence);card.append(label);
    const payload=()=>{evidenceDrafts.set(key,evidence.value);return {requestId:task.requestId,targetThreadId:task.targetThreadId,evidence:evidence.value};};
    card.append(button('恢复原任务协调（审核与收尾）',`task-recovery-coordinate-${task.requestId}`,()=>action(id,'recover-generation',payload(),'原任务协调已保存。')));
    if(task.actions.continueOriginal)card.append(button(`使用原剩余 ${task.remainingCalls} 次额度继续制作`,`task-recovery-continue-${task.requestId}`,()=>action(id,'continue-generation',payload(),'原预算续作记录已保存。')));
   }else if(task.stage==='component'&&task.actions?.check&&!task.recovery)card.append(el('p','原预算续作前，请先核对原调用、冻结输入与原账本。'));
   list.append(card);
  }
 }
 return {async open(){root.hidden=false;busy=false;await refresh();},close(){session++;busy=false;}};
}
