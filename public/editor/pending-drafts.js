import {componentAnalysisOperation,continuousProductionOperation} from './business-operation.js';
// 原任务、批准和首次准备意图共用持久草稿；返回画布不取消已确认操作。
export function createPendingDraftWorkbench({root,api,getProject,getPage,isActive=()=>true,onReturn=()=>{},onResult=()=>{},onPending=()=>{},onProductionReturn=()=>{},onPrepareBatch}){
 const el=(tag,text,id)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(id)node.id=id;return node;};
 const section=el('section',null,'pending-drafts'),status=el('p',null,'pending-drafts-status'),items=el('div',null,'pending-drafts-items');section.className='card';status.setAttribute('role','status');section.append(el('h3','待提交草稿'),status,items);root.append(section);
 const base=id=>`/api/projects/${encodeURIComponent(id)}/pending-drafts`;let drafts=[],scopeProject=null,generation=0,refreshSequence=0,preparationTimer=null;
 const restored=el('section',null,'pending-draft-restored');restored.className='card';restored.hidden=true;restored.style.position='fixed';restored.style.bottom='20px';restored.style.right='20px';restored.style.zIndex='20';document.body.append(restored);
 const context=()=>({projectId:getProject()?.id,pageId:getPage()?.id,generation});
 const canPrepare=draft=>draft.role==='planning'||componentAnalysisOperation(draft.operation.path)||continuousProductionOperation(draft.operation.path)||['/api/codex/requests','/api/component-codex/requests'].includes(draft.operation.path)&&!!draft.operation.input.context?.instanceId;
 const current=own=>!!own&&isActive()&&own.projectId===getProject()?.id&&own.pageId===getPage()?.id&&own.generation===generation;
 function leave(){clearTimeout(preparationTimer);generation++;refreshSequence++;restored.hidden=true;retry.hidden=true;items.replaceChildren();status.textContent='正在读取本工程草稿…';}
 const button=(text,id,action)=>{const node=el('button',text,id);node.type='button';node.onclick=async()=>{const own=context(),hadFocus=document.activeElement===node;node.disabled=true;try{await action(hadFocus);}catch(error){if(current(own))status.textContent=error.message;}finally{node.disabled=false;}};return node;};
 const retry=button('重试读取草稿','pending-drafts-retry',async()=>{status.textContent='正在读取本工程草稿…';await refresh();});retry.hidden=true;status.after(retry);
 async function refresh(id=getProject()?.id){if(!id||id!==getProject()?.id)return false;const own=context(),sequence=++refreshSequence;if(restored.dataset.projectId!==id)restored.hidden=true;retry.hidden=true;try{const value=await api(base(id));if(!current(own)||sequence!==refreshSequence)return false;scopeProject=id;drafts=value.drafts;paint();return true;}catch(error){if(current(own)&&sequence===refreshSequence){status.textContent='草稿读取失败：'+error.message+'。请重试读取草稿。';retry.hidden=false;}return false;}}
 function submissionResult(result){if(result.draft)drafts=drafts.map(value=>value.id===result.draft.id?result.draft:value);const rejected=result.draft?.stage==='rejected',unknown=result.draft?.stage==='unknown';if(result.error||rejected||unknown)throw Object.assign(new Error(result.error??result.draft?.message??result.request?.message??'原请求提交结果待核对，请核对原请求。'),{notDispatched:rejected||result.notDispatched===true,draftChanges:result.draft?.draftChanges,conversationWait:result.conversationWait,preflight:result.preflight,partialSubmission:result.partialSubmission===true,...(unknown?{originalRequestId:result.draft.requestId}:{})});return result.result;}
 const requestSummary=({request,draft})=>{const labels={submitting:'正在提交',queued:'已排队，等待主聊天处理',running:'主聊天正在处理',completed:'已收到结果',failed:'需要处理',closed:'已结束',unknown:'结果待核对'};const requests=request?.requests??[];if(draft?.stage==='rejected'&&draft.message)return draft.message;return requests.length?requests.map(r=>`原请求：${r.requestId} · ${labels[r.status]??'原状态待核对'}`).join('；'):request?.message??'提交记录已保留，原业务请求尚待核对。';};
 const inputSummary=input=>input.text??input.instructions??input.instruction??'沿用原功能中已保存的输入与选择';
 const budgetSummary=budget=>budget?.instanceName?`仅修改 ${budget.instanceName} · 原版本 ${budget.sourceVersionNumber}；本次新增最多 ${budget.maxCalls} 次；${budget.stopCondition}`:budget?.maxCalls!==undefined?`最多 ${budget.maxCalls} 次图片调用${budget.scope?'；'+budget.scope:''}${budget.stopCondition?'；'+budget.stopCondition:''}`:'沿用原功能已确认的范围、预算与停止条件';
 function paint(){retry.hidden=true;items.replaceChildren();status.textContent=drafts.length?`本工程有 ${drafts.length} 份草稿或原请求记录。继续后先审阅，单独开始才提交。`:'本工程当前没有待提交草稿。';for(const draft of drafts){const own=context(),id=scopeProject,local=draft.stage==='submitted'&&draft.submissionReceipt?.kind==='local-component-reuse';const card=el('section');card.className='card';card.append(el('p',`${draft.operation.input.text??draft.operation.input.instructions??draft.operation.input.instruction??'原功能输入'} · ${draft.stage==='rejected'?'本地准备失败，业务尚未派发':draft.stage==='unknown'?'原提交结果待核对':local?'原素材本地复用已保存':draft.stage==='submitted'?'已提交，核对原请求':'已保存'}`));
   if(draft.requestId){card.append(el('p',draft.requestRefs?.length?draft.requestRefs.map(ref=>`原请求：${ref.requestId}`).join('；'):local?'原批次合格素材已复用，0次新增图片调用':`提交记录：${draft.requestId}${draft.stage==='rejected'?'':' · 原业务请求待核对'}`),button(local?'核对原批次':'核对原请求',`pending-draft-check-${draft.id}`,async()=>{if(!current(own))return;const value=await api(base(id)+'/'+draft.id);if(current(own))status.textContent=requestSummary(value); }));}
   else{card.append(button('继续草稿',`pending-draft-continue-${draft.id}`,async()=>{if(!current(own))return;const value=await api(base(id)+'/'+draft.id+'/review',{});if(current(own))reviewCard(card,value,id);}),button('取消草稿',`pending-draft-cancel-${draft.id}`,async()=>{if(!current(own))return;await api(base(id)+'/'+draft.id+'/cancel',{});if(current(own))await refresh();}));}items.append(card);
  }}
 function reviewCard(card,value,id){const draft=value.draft,owner=context();let restoredContext;card.replaceChildren(el('p',`原选页面 ${draft.scope.selectedPageIds.length} 项，就绪执行范围 ${draft.scope.readyPageIds.length} 项。输入、批准引用与预算保持原记录。`),el('p',`原要求：${inputSummary(draft.operation.input)}`),el('p',value.changes.length?value.changes.join('；'):'原来源与绑定依据保持适用。'));
  const confirmReview=()=>api(base(id)+'/'+draft.id+'/review',{confirmed:true,...(value.reviewProof?{reviewProof:value.reviewProof}:{})});
  const restoredStatus=el('p','草稿已恢复。准备完成后，单独开始原操作。');restoredStatus.setAttribute('role','status');
  const confirm=button('确认审阅并返回原功能',`pending-draft-review-${draft.id}`,async()=>{
   if(!current(owner))return;
   const checked=await confirmReview();
   if(!current(owner))return;
   if(!checked.canStart){
    status.textContent=checked.changes.join('；');
    if(checked.productionStale)await onReturn(checked.draft,()=>current(owner),{productionChange:status.textContent});
    return;
   }
   draft.revision=checked.draft.revision;status.textContent='草稿已恢复。准备完成后，请单独点击开始。';
   const returning=onReturn(checked.draft,()=>current(restoredContext),{productionReplay:checked.productionReplay===true}),own=restoredContext=context();
   if(await returning===false||!current(own)||getProject()?.id!==id)return;
   restored.replaceChildren(restoredStatus,start,button('返回草稿列表','pending-draft-return',async()=>{if(!current(own))return;leave();await onPending(draft);await refresh();}));
   restored.dataset.projectId=id;restored.hidden=false;
  });
  const start=button('开始原操作',`pending-draft-start-${draft.id}`,async hadFocus=>{
   if(!current(restoredContext))return;
   const own=restoredContext;
   try{
    const result=await api(base(id)+'/'+draft.id+'/submit',{confirmed:true,revision:draft.revision});
    if(!current(own))return;
    const submitted=submissionResult(result);
    restored.hidden=true;onResult(submitted,draft);await refresh();
   }catch(error){
    if(!current(own))return;
    restoredStatus.textContent=error.message;
    const production=continuousProductionOperation(draft.operation.path);
    const stale=production&&!!error.draftChanges?.length;
    if(!error.notDispatched&&!stale)return;
    restoredContext=null;
    if(production){
     let focused=document.activeElement;
     while(focused&&focused!==restored)focused=focused.parentElement;
     const returnFocus=!!focused||hadFocus&&document.activeElement===document.body;
     restored.hidden=true;restored.replaceChildren();
     status.textContent=error.message;
     await onProductionReturn(error.message,returnFocus,stale);
     return;
    }
    start.remove();restored.querySelector('#pending-draft-return')?.focus();
   }
  });card.append(confirm);
  const summary=value.summary??draft.preparation?.summary;
  const budgetText=budgetSummary(summary?.budget);
  const summaryText=summary?`工程：${summary.projectName}\n职责：${summary.role}\nCodex项目：${summary.codexProject?.name??'首次准备时在Codex中选择一次'}\n执行范围：${draft.scope.readyPageIds.length} 个界面\n调用上限与停止条件：${budgetText}\n原任务：${inputSummary(summary.input)}`:'原输入与批准范围保留';
  card.append(el('pre',summaryText,`pending-draft-summary-${draft.id}`));
  if(draft.productionHandoff){
   const handoff=draft.productionHandoff;
   card.append(el('p',`原对话要求 ${handoff.requirements} · 方案 ${handoff.revisionId} · ${handoff.target.pageName} · ${handoff.input.width??handoff.target.width} × ${handoff.input.height??handoff.target.height}`));
   for(const approval of handoff.approvals)card.append(el('p',`引用批准 ${approval.id} · 上限 ${approval.maxCalls} 次 · ${approval.stopCondition}`));
  }
  if(canPrepare(draft)&&!draft.requestId){
   const needsStart=!draft.preparation||draft.stage==='ready'&&draft.preparation.status==='reviewed';
   const check=async()=>{
    if(!current(owner))return;const result=await api(base(id)+'/'+draft.id);if(!current(owner))return;const d=result.draft;
    if(d.requestId){
     let submitted;
     try{submitted=submissionResult(result);}catch(error){paint();status.textContent=error.message;return;}
     await onResult(submitted,d);await refresh();return;
    }
    status.textContent=d.preparation?.message??'正在准备聊天并核验原操作';
    if(d.stage==='preparing')preparationTimer=setTimeout(check,1200);
   };
   card.append(button(needsStart?'准备主聊天并开始':'核对准备与原任务',`pending-draft-prepare-${draft.id}`,async()=>{
    if(!current(owner))return;
    if(needsStart){const ready=await confirmReview();if(!current(owner))return;if(!ready.canStart){status.textContent=ready.changes.join('；');return;}const result=await api(base(id)+'/'+draft.id+'/prepare-start',{confirmed:true,revision:ready.draft.revision});if(!current(owner))return;status.textContent=result.draft.preparation?.message??'正在准备聊天并核验原操作';}
    await check();
   }));
   if(draft.preparation)void check();
  }
  if(draft.role==='editing'&&!componentAnalysisOperation(draft.operation.path)&&draft.scope.selectedPageIds.length>1&&onPrepareBatch)card.append(button('准备所选界面聊天',`pending-draft-batch-${draft.id}`,()=>current(owner)&&onPrepareBatch(draft,()=>current(owner))));
 }
 async function save(path,input,{role='planning',projectId=getProject()?.id,pageId=input.pageId??input.context?.pageId,
  selectedPageIds=input.pageIds??input.selectedPageIds,readyPageIds=input.readyPageIds,inlinePreflight=false}={}){
  if(!projectId)throw new Error('请先打开工程');
  const own=context(),selected=selectedPageIds??(pageId?[pageId]:[]);
  const scope=selected.length?{pageIds:[...new Set([...(pageId?[pageId]:[]),...selected])],selectedPageIds:[...selected],readyPageIds:[...(readyPageIds??selected)]}:undefined;
  if(!inlinePreflight&&scopeProject===projectId){
   const expected=JSON.stringify([path,input]);
   const matching=drafts.filter(draft=>!['cancelled','rejected'].includes(draft.stage)&&JSON.stringify([draft.operation.path,draft.operation.input])===expected);
   const prior=matching.find(draft=>!draft.requestId||draft.stage==='unknown');
   if(prior)return prior;
   for(const sent of matching){
    const original=await api(base(projectId)+'/'+sent.id);
    if(original.draft?.stage==='unknown'||original.request?.requests?.some(r=>!['completed','failed','closed'].includes(r.status)))return original.draft;
   }
  }
  let saved;
  try{saved=await api(base(projectId),{id:crypto.randomUUID(),operation:{path,input:structuredClone(input)},role,...(inlinePreflight?{inlinePreflight:true}:{}),...(scope?{scope}:{}),approvalRefs:[input.approvalId,input.approval?.id].filter(Boolean)});}
  catch(error){throw Object.assign(new Error('草稿保存失败，业务尚未发送。'+error.message),{notDispatched:true});}
  if(current(own)&&own.projectId===projectId){if(scopeProject!==projectId)drafts=[];scopeProject=projectId;drafts=[saved.draft,...drafts.filter(draft=>draft.id!==saved.draft.id)];paint();}
  return saved.draft;
 }
 async function submit(path,input,options){
  const own=context();
  if(options?.resumeDraftId&&path==='/api/visual-codex/requests'){
   const {draft}=await api(base(options.projectId)+'/'+encodeURIComponent(options.resumeDraftId)).catch(error=>{error.notDispatched=true;throw error;});
   const scope=draft.operation.input.context,expected=input.context;
   if(!scope||draft.operation.path!==path||draft.operation.input.requestId!==input.requestId||scope.projectId!==expected.projectId||
      scope.pageId!==expected.pageId||scope.inputDigest!==expected.inputDigest||scope.approvalId!==expected.approvalId||
      scope.parentCandidateId||scope.revisionMessage||draft.productionHandoff||['cancelled','rejected'].includes(draft.stage))
    throw Object.assign(new Error('已保存草稿的范围或状态已变化，请重新核对。'),{notDispatched:true});
   return submitDraft(draft,own,options);
  }
  const draft=await save(path,input,options);
  return submitDraft(draft,own,options);
 }
 async function submitDraft(draft,own,{inlinePreflight=false,handoffReview,autoCheckBoundChat=false}={}){
  const ensureCurrent=()=>{if(!current(own))throw Object.assign(new Error('原草稿已保存，请回到原工程重新审阅。'),{cancelled:true,preparationRequired:true});};
  ensureCurrent();
  const url=base(draft.projectId)+'/'+draft.id;
  const bridgeRequest=draft.operation.path.endsWith('/requests');
  if(!draft.requestId&&draft.preparation?.automatic)return {automaticDraft:draft};
  if(draft.requestId){
   const original=await api(url);ensureCurrent();submissionResult(original);
   if(inlinePreflight&&bridgeRequest)return {requestId:original.draft.requestId};
   throw new Error('原请求已登记，请在当前功能继续核对，不会重复派发。');
  }
  const reviewDraft=body=>api(url+'/review',body).catch(error=>{error.notDispatched=true;throw error;});
  const checkedDraft=await reviewDraft({});ensureCurrent();
  if(handoffReview?.reviewProof&&checkedDraft.reviewProof!==handoffReview.reviewProof)
   throw Object.assign(new Error('制作交接的审阅依据已变化，请重新核对。'),{cancelled:true,preparationRequired:true});
  const reviewed=handoffReview&&checkedDraft.changes.length&&JSON.stringify(checkedDraft.changes)===JSON.stringify(handoffReview.changes);
  const onlyBindingChanged=inlinePreflight&&!draft.productionHandoff&&checkedDraft.bindingChangedOnly;
  if(!reviewed&&!onlyBindingChanged&&(checkedDraft.changes.length||!checkedDraft.canStart)){
   if(!inlinePreflight)onPending(draft);
   const message=inlinePreflight?'草稿需要重新审阅，请在当前功能核对输入和范围。':'草稿需要重新审阅，请打开项目与聊天中的待提交草稿。';
   throw Object.assign(new Error(message+checkedDraft.changes.join('；')),{preparationRequired:true,cancelled:inlinePreflight});
  }
  if(!inlinePreflight&&draft.role==='editing'&&!componentAnalysisOperation(draft.operation.path)&&draft.scope.selectedPageIds.length>1&&checkedDraft.requiresConversationPreparation&&onPrepareBatch){
   await onPrepareBatch(draft,()=>current(own));
   throw Object.assign(new Error('批量草稿已保存，请核对聊天准备与就绪范围，返回后单独开始。'),{preparationRequired:true,cancelled:true});
  }
  const ready=await reviewDraft({confirmed:true,...(inlinePreflight&&checkedDraft.reviewProof?{reviewProof:checkedDraft.reviewProof}:{})});ensureCurrent();
  if(inlinePreflight&&!ready.canStart)throw Object.assign(new Error(ready.changes.join('；')||'请重新审阅当前输入和范围。'),{cancelled:true,preparationRequired:true});
  try{
   const result=await api(url+'/submit',{confirmed:true,revision:ready.draft.revision,...(autoCheckBoundChat?{autoCheckBoundChat:true}:{})});ensureCurrent();
   const submitted=submissionResult(result);void refresh();
   if(result.draft?.preparation?.automatic&&result.draft.stage!=='submitted')return {automaticDraft:result.draft};
   if(inlinePreflight&&result.reused&&!submitted){
    if(bridgeRequest)return {requestId:result.draft.requestId};
    throw Object.assign(new Error('原请求已登记，请在当前功能核对进度。'),{cancelled:true});
   }
   return submitted;
  }catch(error){
   if(error.conversationWait){error.preparationRequired=true;if(inlinePreflight)error.recoveryDraftId=draft.id;}
   if(inlinePreflight){
    if(error.conversationWait||error.notDispatched||error.draftChanges?.length)error.cancelled=true;
    if(bridgeRequest&&!error.originalRequestId&&!error.cancelled&&(!error.status||error.status>=500))
     error.originalRequestId=draft.operation.input.requestId;
   }else if(current(own)&&!error.notDispatched){
    if(error.conversationWait&&canPrepare(draft))await review(draft.id);else await onPending(draft,error);
   }
   throw error;
  }
 }
 async function review(draftId){await onPending(drafts.find(draft=>draft.id===draftId));const own=context(),id=own.projectId;if(!id)return;if(!await refresh()||!current(own))return;const original=await api(base(id)+'/'+encodeURIComponent(draftId));if(!current(own))return;if(original.draft.requestId){drafts=drafts.map(draft=>draft.id===draftId?original.draft:draft);paint();status.textContent=requestSummary(original);items.querySelector('#pending-draft-check-'+draftId)?.focus();return;}const value=await api(base(id)+'/'+encodeURIComponent(draftId)+'/review',{});if(!current(own))return;items.replaceChildren();const card=el('section');card.className='card';items.append(card);reviewCard(card,value,id);}
 async function handoff(path,input,{id,projectId,role,inlinePreflight=false,confirmedHandoff}){
  const owner=context();
  const {draft}=await api(base(projectId),{productionIntentId:id,operation:{path,input:{...input,...(path.endsWith('/requests')?{requestId:'dialogue-production-'+id}:{})}},role,...(inlinePreflight?{inlinePreflight:true}:{})});
  if(!current(owner))throw Object.assign(new Error('制作交接已保存，请返回原工程对话审阅。'),{cancelled:true,preparationRequired:true});
  if(inlinePreflight){
   if(confirmedHandoff?.id===draft.id||draft.requestId)return submitDraft(draft,owner,{inlinePreflight,handoffReview:confirmedHandoff});
   const checked=await api(base(projectId)+'/'+draft.id+'/review',{});
   if(!current(owner))throw Object.assign(new Error('制作交接已保存，请返回原工程对话审阅。'),{cancelled:true});
   if(!checked.summary?.productionHandoff)throw Object.assign(new Error('制作交接需要重新核对。'),{cancelled:true});
   throw Object.assign(new Error('请核对本次制作交接'),{cancelled:true,handoffReview:{id:draft.id,requestId:draft.operation.input.requestId,changes:checked.changes,reviewProof:checked.reviewProof,summary:checked.summary.productionHandoff}});
  }
  await review(draft.id);
  throw Object.assign(new Error('制作交接已保存，请在原交接中审阅后明确开始。'),{preparationRequired:true,cancelled:true});
 }
 return {refresh,submit,save,review,leave,handoff};
}
