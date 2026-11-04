export function initTaskRecovery({root,getProject,api,onBack,onTask}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const button=(text,id,action)=>{const n=el('button',text,id);n.type='button';n.onclick=action;return n;};
 const status=el('p','核对各阶段的原请求、已有成果与调用额度。','task-recovery-status');status.setAttribute('role','status');
 const list=el('div',null,'task-recovery-list');let session=0,busy=false;
 root.append(el('h1','任务恢复'),button('返回画布','task-recovery-back',onBack),status,button('核对原任务','task-recovery-refresh',refresh),list);
 const stages={visual:'整体视觉稿',analysis:'组件分析',component:'组件制作'};
 const labels={candidate_ready:'候选已保存，待比较采用',result_unverified:'成果归属待核对，请查看原请求与返回',revision_required:'返回结果待核对与修订',queued:'已排队，尚未开始',running:'实际执行已开始',unknown:'结果未知，先核对原调用',save_failed:'原返回保存失败，恢复保存同一返回',awaiting_review:'原候选已保存，等待实际单件审核',quality_failed:'质量未通过，核对原审核与剩余额度',stopped:'已停止，保留原记录和成果',completed:'原成果已保存'};
 async function refresh(){
  if(busy)return;const own=++session,id=getProject().id;busy=true;status.textContent='正在核对原任务…';
  try{const value=await api(`/api/projects/${id}/task-recovery`);if(own!==session||root.hidden)return;render(value,id);status.textContent=value.tasks.length?'已核对原任务。未知结果请先打开原记录与聊天，取得返回后恢复保存。':'当前工程没有待核对任务。';}
  catch(error){if(own===session)status.textContent='核对失败：'+error.message;}
  finally{if(own===session)busy=false;}
 }
 function render(value,id){
  list.replaceChildren();for(const task of value.tasks){const card=el('section'),page=getProject().pages.find(p=>p.id===task.pageId);
   card.append(el('h2',`${stages[task.stage]} · ${page?.name??'原界面'}`),el('p',task.state==='revision_required'&&task.stage==='analysis'?'分析结果待修订':labels[task.state]??task.state),el('p',`调用额度：${task.remainingCalls===null?'待原账本核对':`剩余 ${task.remainingCalls} 次`}；批准上限 ${task.maxCalls} 次。`));
   const detail=el('details');detail.append(el('summary','原请求与恢复依据'),el('p',`原请求 ${task.requestId}；原版本 ${task.interfaceVersionId??'初始版本'}；原聊天 ${task.targetThreadId??'待核对'}；原批准 ${task.approvalId??'分析不消费图片额度'}`));
   if(task.execution)detail.append(el('p',`实际执行：${({queued:'排队，尚未领取执行名额',reserved:'原执行名额已领取，尚无实际开始证据',running:'实际执行已开始',waiting:'等待图片执行名额',ready:'容量已释放，等待原聊天领取',result_saved:'原返回已保存'})[task.execution.state]??task.execution.state??'待核对'}；实际开始 ${task.execution.startedAt??'尚未记录'}。`));
   if(task.reason)detail.append(el('p',task.reason));if(task.execution?.queueReason)detail.append(el('p',task.execution.queueReason));if(task.workflow)detail.append(el('p',`原工作流 ${task.workflow.version}；指纹 ${task.workflow.fingerprint}`));card.append(detail);
   card.append(button(task.state==='revision_required'&&task.stage==='analysis'?'查看原分析与修订原因':'查看原任务与结果',`task-recovery-open-${task.requestId}`,()=>onTask(task)));
   if(task.state==='save_failed')card.append(button('恢复保存原返回',`task-recovery-save-${task.requestId}`,async()=>{if(busy)return;busy=true;const own=session;try{const result=await api(`/api/projects/${id}/recover-task-return`,{stage:task.stage,requestId:task.requestId});if(own===session&&!root.hidden){render(result,id);status.textContent='原返回已恢复保存，可查看已有成果。';}}catch(error){if(own===session)status.textContent='原返回仍待保存：'+error.message;}finally{if(own===session)busy=false;}}));
   list.append(card);
  }
 }
 return {async open(){root.hidden=false;busy=false;await refresh();},close(){session++;busy=false;}};
}
