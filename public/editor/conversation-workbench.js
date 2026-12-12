import {projectMainConversation} from './workspace-navigation.js';
// 已确认准备的业务按原草稿续交；独立聊天管理保留单独开始语义。
export function createConversationWorkbench({root,summary,api,getProject,getPage,onBack,onMetadata=()=>{},onPrepare=()=>{},isActive=()=>true}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 function handoffDetails(prefix,guidance){
  const section=el('details',null,`${prefix}-handoff`),text=el('pre',null,`${prefix}-handoff-text`);section.hidden=true;
  section.append(el('summary','查看原连接说明'),el('p',guidance),text);
  let expiryTimer;
  return {section,show(operation,onExpire){
   clearTimeout(expiryTimer);
   const expiresAt=operation?.expiresAt,value=operation?.handoff;
   section.hidden=!value;text.textContent=value?`工程：${value.projectName}（${value.projectId}）\n原操作：${value.operationId}\n有效期（Unix 毫秒）：${value.createdAt} – ${value.expiresAt}\n\n${value.prompt}`:'';if(!value)section.open=false;
   if(Number.isFinite(expiresAt)&&!operation.expired&&!['bound','cancelled','expired','rejected'].includes(operation.state)){
    const check=()=>{const remaining=expiresAt-Date.now();if(remaining>0){expiryTimer=setTimeout(check,Math.min(remaining,2147483647));return;}section.hidden=true;section.open=false;text.textContent='';onExpire?.();};check();
   }
  }};
 }
 const button=(text,id,action)=>{const n=el('button',text,id);n.type='button';n.onclick=()=>id==='conversation-stop-wait'?action():act(action);return n;};
 const pause=()=>new Promise(resolve=>setTimeout(resolve,700));
 const recoveryConfirmations=new Map();
 const connectionRenewals=new Map();
 const chatChanges=new Map();
 const chatChangeKey=(id,role)=>JSON.stringify([id,role]);
 const chatChangeDraft=(id,role,slot)=>{
  const draft=chatChanges.get(chatChangeKey(id,role));
  return draft?.bindingId===slot?.current?.id?draft:undefined;
 };
 function latestChatChange(slot,role){
  const current=slot?.current;if(!current)return null;
  const direct=[...operationHistory.values()].map(({result})=>result.operation).filter(op=>
   directChatChange(op)&&op.role===role&&inSelectedProject(op)&&
   (op.previousBindingId===current.id||op.operationId===current.currentSession?.operationId))
   .sort((a,b)=>b.creationAttempt-a.creationAttempt)[0];
  return direct??slot.creations?.findLast(item=>item.previousBindingId&&
   (item.previousBindingId===current.id||item.id===current.creationId));
 }
 const foregroundActions=new Map();
 const pending=new Set(),operationHistory=new Map(),operations=new Map(),messages=new Map(),projectChoices=new Map();let viewKey='',epoch=0,stateSequence=0,displayedState=null,timer=null,choiceProject=null,waitDeadline=null,waitingEnabled=false,waitGeneration=0,lateCandidateChecks=0,foregroundBindingOperationId=null;
 const currentScope=()=>({projectId:getProject()?.id,pageId:getPage()?.id});
 const scopeKey=value=>JSON.stringify([value.projectId,value.pageId]);
 const sameScope=value=>scopeKey(value)===scopeKey(currentScope());
 const bindingIdentity=(value,role)=>JSON.stringify([value?.codexProject,value?.[role]?.current]);
 const backgroundMessages=new Set(),selectionMessageRoles=new Map(),preparedTasks=new Map();
 const preparedNotice=(role=selectionRole)=>preparedTasks.get(JSON.stringify([getProject()?.id,getPage()?.id,role]))??'';
 const say=(text,scope=currentScope(),background=false,role)=>{const key=scopeKey(scope);messages.set(key,text);if(role)selectionMessageRoles.set(key,role);else selectionMessageRoles.delete(key);if(background)backgroundMessages.add(key);else backgroundMessages.delete(key);paint();};
 function resetWait(){
  waitGeneration++;waitingEnabled=false;lateCandidateChecks=0;clearTimeout(waitDeadline);
 }
 function stopForeground(message='已停止当前页面等待；原操作仍可核对，外部操作没有因此取消。'){
  resetWait();for(const [stop,own] of foregroundActions)if(sameScope(own))stop();say(message);watch();
 }
 function startForeground(role){
  clearTimeout(waitDeadline);waitGeneration++;waitingEnabled=true;foregroundBindingOperationId=null;const own=currentScope();
  waitDeadline=setTimeout(()=>{waitGeneration++;waitingEnabled=false;clearTimeout(timer);lateCandidateChecks=50;watch();say('前台等待已到期，原操作待核对；请核对原连接单或原创建。外部操作没有因此取消，可返回画布。',own,false,role);},30000);
 }
 function finishBindingWait(id){
  if(id!==foregroundBindingOperationId||!waitingEnabled)return;
  waitingEnabled=false;foregroundBindingOperationId=null;clearTimeout(waitDeadline);
 }
 const heading=el('div');heading.className='planning-heading';heading.append(el('h2','项目与聊天'),button('返回画布','conversation-back',onBack));
 const scope=el('p',null,'conversation-scope'),status=el('p',null,'conversation-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const projects=el('select',null,'conversation-projects');
 const chats=el('select',null,'conversation-chats'),selectionCard=el('section',null,'conversation-selection'),more=el('details',null,'conversation-more');more.open=false;
 let entryDraftId=null,selectionRole='planning',catalogAvailable=false,latestCatalog=null,canCreateFirstChat=false,selectionError='',selectionCandidates=[],chatSequence=0,catalogSequence=0,selectionBusy=false,selectionScope='';
 const projectField=el('label','1 · 本机 Codex 项目'),chatField=el('label','2 · 聊天'),selectionPurpose=el('p',null,'conversation-selection-purpose'),selectionProblem=el('p',null,'conversation-selection-problem');selectionProblem.setAttribute('role','status');projectField.append(projects);chatField.append(chats);
 const refreshCatalog=button('刷新项目与聊天列表','conversation-refresh-catalog',catalog);
 const confirmSelection=button('确认绑定','conversation-confirm',confirmChosenChat);confirmSelection.className='primary';confirmSelection.disabled=true;
 const createChat=button('创建新聊天','conversation-create-chat',createChosenChat);createChat.hidden=true;
 const actions=el('div',null,'conversation-selection-actions');actions.append(confirmSelection,createChat);
 selectionCard.className='card';selectionCard.tabIndex=-1;selectionCard.append(selectionPurpose,projectField,refreshCatalog,chatField,selectionProblem,status,actions);more.append(el('summary','更多选项：更换绑定、草稿与恢复'));
 const projectActions=el('section');projectActions.className='card';projectActions.append(el('h3','更新可选列表'),button('刷新项目列表','conversation-refresh-projects',refreshProjects),button('刷新聊天列表','conversation-refresh-chats',refreshChosenChats),button('保存项目选择','conversation-select-project',selectProject));
 const bindingSection=el('section'),bindingStatus=el('p',null,'conversation-binding-status'),bindingCheckFeedback=el('p',null,'conversation-binding-check-feedback');let bindingConfirmedFor=null,observedManualOperation=null,checkingBinding=false,checkSequence=0;
 const bindingHandoff=handoffDetails('conversation-binding','可选取下方原说明，在已打开的Codex目标聊天中手动发送。请先核对是否已经发送；发送后在此检查同一连接单的身份核验与保存结果。');
 bindingCheckFeedback.hidden=true;bindingCheckFeedback.setAttribute('role','status');bindingCheckFeedback.setAttribute('aria-live','polite');
 bindingSection.className='card';bindingStatus.setAttribute('role','status');bindingStatus.setAttribute('aria-live','polite');
 const bindButton=button('查看连接说明','conversation-bind-project',async()=>{
  const id=getProject()?.id;if(!id)return;
  if(bindingConfirmedFor!==id){bindingConfirmedFor=id;bindButton.textContent='打开Codex并填入说明';bindingStatus.textContent='尚未绑定聊天。再次点击后将打开Codex并填入连接说明，请在Codex选择项目后手动发送。';return;}
  startForeground();const current=getProject()?.conversationBindings?.planning?.current,ownGeneration=waitGeneration,value=await api(`/api/projects/${id}/manual-binding/begin`,{confirmed:true,...(current?{kind:'chat-recovery',previousBindingId:current.id}:{})});acceptBinding(id,value,ownGeneration===waitGeneration);if(ownGeneration===waitGeneration)watch();
 });
 function acceptBinding(id,value,startWaiting=true){
  if(getProject()?.id!==id)return;
  const previous=getProject()?.conversationBindings,next=value.project?.conversationBindings;
  if(next&&previous){const retain=(a,b)=>{if(a?.current?.id===b?.current?.id&&b?.availability)a.availability=b.availability;};retain(next.planning,previous.planning);retain(next.editing,previous.editing);}
  onMetadata(id,value);
  const expired=(value.operation?.expired||value.operation?.expiresAt<=Date.now())&&!value.bound&&!['pending-save','cancelled'].includes(value.operation?.state);
  bindingSection.dataset.identityVerification=value.identityVerification??'unknown';bindingSection.dataset.bound=value.bound?'true':'false';
  bindingStatus.dataset.pendingSave=value.operation?.state==='pending-save'?'true':'false';bindingStatus.dataset.active=value.operation&&!['bound','cancelled','expired','rejected'].includes(value.operation.state)?'true':'false';
  if(value.operation&&observedManualOperation!==value.operation.id){observedManualOperation=value.operation.id;if(startWaiting&&!expired&&!waitingEnabled&&!['bound','cancelled','expired','rejected','open-failed'].includes(value.operation.state))startForeground();}
  if(!operations.size&&(expired||value.bound&&(!value.operation||value.operation.state==='bound'))){waitingEnabled=false;clearTimeout(timer);clearTimeout(waitDeadline);}
  if(!value.operation&&bindingConfirmedFor===id&&!value.bound){bindingHandoff.show(null);return;}
  const labels={opening:'正在请求打开', 'awaiting-return':'等待手动发送与回写', 'open-failed':'打开失败', 'open-unknown':'打开结果未知', 'identity-unavailable':'身份核验不可用', 'identity-rejected':'身份核验未通过', 'pending-save':'原结果待保存', bound:'绑定已保存', cancelled:'已停止', expired:'已过期', rejected:'原结果待核对'};
  bindingStatus.textContent=expired?'本次连接已过期，尚未完成绑定。请取消本次连接后重新连接。':value.identityVerification==='unavailable'&&!value.bound?'当前无法完成连接：服务尚未接入真实聊天身份核验。重复检查不会完成绑定。'+(value.operation?.state==='open-unknown'?'客户端打开结果未知。':''):value.operation?.state==='awaiting-return'?'已请求打开Codex。请在Codex确认连接说明、选择项目并手动发送；这里等待核验结果。':(value.operation?.message??value.message)+(value.operation?` · ${labels[value.operation.state]??'待核对'}`:'');if(value.operation?.updatedAt)bindingStatus.title=`最后状态时间：${new Date(value.operation.updatedAt).toLocaleString()}`;if(value.bound)bindingStatus.textContent+=preparedNotice()?' '+preparedNotice():' 返回原功能后请单独点击开始。';
  bindingHandoff.show(expired||value.operation?.kind==='project-change'||value.operation?.state==='pending-save'?null:value.operation,()=>{bindingStatus.textContent='本次连接已过期，尚未完成绑定。请取消本次连接后重新连接。';if(!bindingCheckFeedback.hidden)bindingCheckFeedback.textContent=bindingStatus.textContent;});
 }
 async function checkBinding(explicit=false){
  const own=currentScope(),viewEpoch=epoch;if(!own.projectId||explicit&&checkingBinding)return;
  const turn=explicit?++checkSequence:checkSequence;let timeout;
  if(explicit){checkingBinding=true;bindingCheckButton.disabled=true;bindingCheckButton.textContent='正在检查…';bindingCheckFeedback.hidden=false;bindingCheckFeedback.textContent='正在检查当前连接结果…';}
  const current=()=>sameScope(own)&&viewEpoch===epoch&&!root.hidden;
  try{
   const request=api(`/api/projects/${own.projectId}/manual-binding`),value=await(explicit?Promise.race([request,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('连接检查超时，请稍后重试')),15000);})]):request);if(!current()||explicit&&turn!==checkSequence)return;acceptBinding(own.projectId,value);
   if(!explicit)return value;
   if(turn===checkSequence){
    const operation=value.operation;let result;
    if(value.bound)result='绑定已核验并保存，可以返回原功能，再单独开始任务。';
    else if(operation?.expired&&!['pending-save','cancelled'].includes(operation.state))result='本次连接已过期，尚未完成绑定。请取消本次连接后重新连接。';
    else if(value.identityVerification==='unavailable')result='当前无法完成连接：服务尚未接入真实聊天身份核验。重复检查不会完成绑定。可返回原功能继续本地编辑。';
    else if(operation?.state==='pending-save')result='已收到并核验连接结果，绑定尚未保存。请点击继续保存连接。';
    else if(['identity-rejected','rejected','open-failed','open-unknown','cancelled'].includes(operation?.state))result=operation.message??value.message;
    else if(!operation)result='当前没有进行中的连接，请先查看连接说明。';
    else if(!operation.resultReceived)result='尚未收到连接回写，当前仍未绑定。请先确认是否已在Codex选择项目并手动发送连接说明；已发送时可稍后再次检查。';
    else result=value.message??operation.message??'连接结果尚未保存，请核对当前状态。';
    bindingCheckFeedback.textContent='检查完成（'+new Date().toLocaleTimeString()+'）：'+result;
   }
  }catch(error){if(explicit){if(current()&&turn===checkSequence)bindingCheckFeedback.textContent='检查失败：'+error.message+'。原连接记录保留，可重试检查。';}else throw error;}
  finally{clearTimeout(timeout);if(explicit&&turn===checkSequence){checkingBinding=false;bindingCheckButton.disabled=false;bindingCheckButton.textContent='检查连接结果';}}
 }
 const bindingCheckButton=button('检查连接结果','conversation-binding-check',()=>checkBinding(true));
 function resetBindingCheck(){checkSequence++;checkingBinding=false;bindingCheckButton.disabled=false;bindingCheckButton.textContent='检查连接结果';bindingCheckFeedback.hidden=true;bindingCheckFeedback.textContent='';}
 bindingSection.append(el('h3','在Codex中连接'),el('p','打开Codex后选择项目，在聊天中手动发送连接说明。这里收到并保存核验结果后，才完成连接。'),bindButton,bindingStatus,bindingHandoff.section,bindingCheckButton,bindingCheckFeedback,button('继续保存连接','conversation-binding-save',async()=>{const id=getProject()?.id;acceptBinding(id,await api(`/api/projects/${id}/manual-binding/retry`,{}));}),button('取消本次连接','conversation-binding-cancel',async()=>{const id=getProject()?.id;acceptBinding(id,await api(`/api/projects/${id}/manual-binding/cancel`,{}));bindingConfirmedFor=null;}));
 const changeSection=el('section'),changeStatus=el('p',null,'conversation-change-status'),changeImpact=el('pre',null,'conversation-change-impact');let changeConfirmedFor=null,changePreview=null,changeProject=null;
 const changeHandoff=handoffDetails('conversation-change','可选取下方原说明，在已打开的Codex候选项目聊天中手动发送。请先核对是否已经发送；原连接单取得可信身份后，仍需核对候选与影响并明确确认更换。');
 changeSection.className='card';changeStatus.setAttribute('role','status');changeStatus.setAttribute('aria-live','polite');
 const changeButton=button('更换Codex项目','conversation-change-project',async()=>{
  const id=getProject()?.id;if(!id)return;
  if(changeConfirmedFor!==id){changeConfirmedFor=id;changeStatus.textContent='再次点击后将打开Codex并填入连接说明，请选择目标项目后手动发送。候选核验完成后再核对影响并确认更换。';return;}
  startForeground();const ownGeneration=waitGeneration,value=await api(`/api/projects/${id}/manual-binding/begin`,{confirmed:true,kind:'project-change'});acceptChange(id,value,ownGeneration===waitGeneration);if(ownGeneration===waitGeneration)watch();
 });
 function acceptChange(id,value,startWaiting=true){
  if(getProject()?.id!==id||value.operation?.kind!=='project-change')return;onMetadata(id,value);
  const expired=(value.operation.expired||value.operation.expiresAt<=Date.now())&&value.operation.state!=='bound';
  if(observedManualOperation!==value.operation.id){observedManualOperation=value.operation.id;if(startWaiting&&!waitingEnabled&&!['bound','cancelled','expired','rejected','open-failed'].includes(value.operation.state))startForeground();}
  if(expired||['bound','cancelled','expired','rejected','open-failed'].includes(value.operation.state)){waitingEnabled=false;clearTimeout(timer);clearTimeout(waitDeadline);}
  changeHandoff.show(expired?null:value.operation,()=>{changePreview=null;changeConfirm.hidden=true;changeImpact.textContent='';changeStatus.textContent='本次项目更换连接单已过期，原操作保留供核对。';});changeStatus.textContent=expired?'本次项目更换连接单已过期，原操作保留供核对。':value.operation.message??'等待用户手动发送连接说明与可信回写。';
  changePreview=null;changeConfirm.hidden=true;changeImpact.textContent='';
  if(value.change&&!expired&&value.operation.state!=='bound'){
   changePreview=value.change;const c=value.change,candidateRole=value.operation.role==='editing'?'组件制作':'界面设计';
   changeImpact.textContent=`原项目：${c.original?.name??'待核对'}\n候选项目：${c.candidate?.projectName??'待核对'}\n候选${candidateRole}聊天：${c.candidate?.threadTitle??'待核对'}\n原聊天：\n${c.roles.map(r=>(r.role==='planning'?'界面设计':'组件制作')+'：'+(r.binding?.title??'未绑定')).join('\n')}\n在途及未知请求：${c.inFlight.length} 项\n${c.inFlight.map(r=>[r.kind,r.requestId,r.reason].filter(Boolean).join(' · ')).join('\n')}\n确认后新请求使用候选${candidateRole}聊天，另一职责聊天按需明确准备。原请求按原聊天核对，本地页面、素材、版本及预算保留。`;
   changeConfirm.hidden=false;
  }
  if(value.operation.state==='bound')changeStatus.textContent+=' 返回原功能后请单独点击开始。';
 }
 async function checkChange(binding){
  const own=currentScope(),viewEpoch=epoch,id=own.projectId;
  if(!id)return;
  const current=()=>sameScope(own)&&viewEpoch===epoch&&!root.hidden;
  let value=binding??await api(`/api/projects/${id}/manual-binding`);
  if(!current())return;
  if(value.operation?.kind==='project-change'&&['awaiting-confirmation','pending-save'].includes(value.operation.state))
   value=await api(`/api/projects/${id}/manual-binding/preview`);
  if(current())acceptChange(id,value);
 }
 async function refreshBinding(){
  const binding=await checkBinding();
  if(binding)await checkChange(binding);
 }
 const changeConfirm=button('确认更换为候选项目','conversation-change-confirm',async()=>{const own=currentScope(),viewEpoch=epoch,id=own.projectId,c=changePreview;if(!c||changeProject!==id)return;acceptChange(id,await api(`/api/projects/${id}/manual-binding/confirm`,{confirmed:true,orderId:c.orderId,confirmationDigest:c.confirmationDigest}));await readState(id,own.pageId,viewEpoch);});changeConfirm.hidden=true;
 changeSection.append(el('h3','更换工程项目'),changeButton,changeStatus,changeHandoff.section,button('核对候选与影响','conversation-change-check',()=>checkChange()),changeImpact,changeConfirm,button('取消本次项目更换','conversation-change-cancel',async()=>{const id=getProject()?.id;acceptChange(id,await api(`/api/projects/${id}/manual-binding/cancel`,{}));changeConfirmedFor=null;}));
 const roles=el('div'),details=el('details'),data=el('pre',null,'conversation-management-history');details.append(el('summary','高级归属与交接记录'),data);
 const cancel=button('取消等待中的业务提交','conversation-cancel-wait',()=>{for(const entry of pending)if(sameScope(entry))entry.cancelled=true;say('已取消等待中的业务提交，原创建记录仍可核对；输入保留。');});
 projects.onchange=()=>{
  const project=getProject();
  if(!project||selectionBusy)return;
  const {codexProject:selected,planning,editing}=project.conversationBindings??{};
  projectChoices.set(project.id,projects.value);
  chatSequence++;selectionCandidates=[];canCreateFirstChat=false;fillChats([]);paint();
  if(projects.value===selected?.projectId)return act(()=>loadSelectionChats(currentScope()));
  const hasBoundChat=[planning,editing].some(slot=>slot?.current||
   slot?.history?.some(binding=>binding.host===selected?.host&&binding.projectId===selected?.projectId));
  if(projects.value&&(!hasBoundChat||latestCatalog?.live&&projectMissingFromCatalog(project))){
   const own=currentScope();
   return act(async()=>{
    selectionBusy=true;projects.disabled=true;paint();
    try{
     await selectProjectFrom(projects,own);
    }catch(error){
     if(sameScope(own)&&!root.hidden){
      projectChoices.delete(own.projectId);
      await catalog().catch(()=>{});
     }
     throw error;
    }finally{
     selectionBusy=false;
     if(sameScope(own)&&!root.hidden)projects.disabled=!catalogAvailable;
    }
    if(sameScope(own)&&!root.hidden)await loadSelectionChats(own);
   });
  }
  selectionError=projects.value?'更换项目请展开更多选项，确认更换影响后再选择聊天。':'请选择本机 Codex 项目。';
  paint();
 };
 chats.onchange=()=>paint();
 more.ontoggle=()=>paint();
 more.append(projectActions,changeSection,roles,button('停止等待','conversation-stop-wait',()=>stopForeground()),button('重新连接','conversation-reconnect',async()=>{const own=currentScope(),value=await api('/api/client-connection');say((['unavailable','unconfigured'].includes(value.status)?value.message:'客户端接入已重新检查：'+value.message)+' 原管理操作请单独核对。',own);}),cancel,details);root.append(heading,scope,selectionCard,bindingSection,more);
 const base=id=>`/api/projects/${encodeURIComponent(id)}/conversations`;
 const roleName=role=>role==='planning'?'界面设计聊天':'组件制作聊天';
 const desktopChatOperation=operation=>operation?.kind==='threads.create'&&operation.creationPermissionGranted===true;
 const firstChatOperation=operation=>desktopChatOperation(operation)&&!operation.previousBindingId;
 const directChatChange=operation=>desktopChatOperation(operation)&&!!operation.previousBindingId;
 const inSelectedProject=operation=>{
  const project=getProject(),bindings=project?.conversationBindings;
  return operation.workspaceId===project?.id&&operation.codexProjectId===bindings?.codexProject?.projectId&&
   (operation.projectSelectionGeneration??0)===(bindings?.projectSelectionGeneration??0);
 };
 const originalCreation=()=>[...operationHistory.values()]
  .filter(({result:{operation}})=>firstChatOperation(operation)&&inSelectedProject(operation))
  .sort((a,b)=>(b.result.operation.creationAttempt??1)-(a.result.operation.creationAttempt??1))[0];
 const displayedCreation=()=>{
  const creation=originalCreation()?.result.operation;
  const bindings=getProject()?.conversationBindings;
  return creation?.createdThreadId&&creation.state!=='bound'&&!bindings?.planning?.current&&!bindings?.editing?.current&&projects.value===creation.codexProjectId?creation:null;
 };
 const bindingWaitFinished=state=>['bound','completed','failed','action-required'].includes(state);
 function metadata(id,value){if(getProject()?.id!==id)return;onMetadata(id,value);paint();}
 function rememberOperation(result,own,foreground=false){
  if(!result.operation)return;const id=result.operation.operationId,entry={result,scope:own,foreground:foreground||operationHistory.get(id)?.foreground===true};
  operationHistory.set(id,entry);
  if(bindingWaitFinished(result.state))operations.delete(id);else operations.set(id,entry);
 }
 function chosenBindingOperation(id,role,threadId){
  const project=getProject(),selected=project?.conversationBindings?.codexProject,slot=project?.conversationBindings?.[role]?.current;
  if(project?.id!==id||selected?.host!=='local'||!threadId)return null;
  return [...operations.values()].find(({result:{operation}})=>inSelectedProject(operation)&&operation.role===role&&operation.selectedThreadId===threadId&&(operation.previousBindingId===(slot?.id??null)||operation.operationId===slot?.currentSession?.operationId))?.result.operation??null;
 }
 async function restoreOperations(wait=false){
  const own=currentScope();if(!own.projectId)return;
  const value=await api(base(own.projectId)+'/operations');if(!sameScope(own)||root.hidden)return;
  for(const operation of value.operations)rememberOperation({state:operation.state,operation,binding:operation.binding??null},own);
  if(wait&&[...operations.values()].some(({scope,result:{operation}})=>scope.projectId===own.projectId&&!operation.expired&&!operation.selectedThreadId&&(!firstChatOperation(operation)||inSelectedProject(operation)))&&!waitingEnabled)startForeground();
  paint();
 }
 async function readState(id,pageId,viewEpoch=epoch){
  const own={projectId:id,pageId},turn=viewEpoch===epoch&&sameScope(own)&&!root.hidden?++stateSequence:null;
  const [value,saved]=await Promise.all([api(base(id)+`?editorContext=1${pageId?`&pageId=${encodeURIComponent(pageId)}`:''}`),api(`/api/projects/${id}/pending-drafts`).catch(()=>null)]);
  if(turn===null||turn!==stateSequence||viewEpoch!==epoch||!sameScope(own))return value;
  const bindings=value.project?.conversationBindings??value;displayedState={scope:scopeKey(own),epoch:viewEpoch,roles:Object.fromEntries(['planning','editing'].map(role=>[role,{identity:bindingIdentity(bindings,role),availability:bindings[role]?.availability}]))};
  if(saved&&getProject()?.id===id){for(const role of ['planning','editing']){const original=saved.drafts.find(d=>(!entryDraftId||d.id===entryDraftId)&&d.role===role&&d.preparation&&d.requestId&&d.scope.pageIds.includes(pageId)&&['submitted','unknown'].includes(d.stage));preparedTasks.set(JSON.stringify([id,pageId,role]),original?(original.stage==='submitted'?'原任务已按确认提交，可在下方核对原请求。':'原任务已登记，提交结果待核对，请查看下方原请求。'):'');}}
  metadata(id,value);if(bindingStatus.dataset.bound==='true'&&preparedNotice())bindingStatus.textContent=preparedNotice();return value;
 }
 async function syncChosenBinding(id,viewEpoch=epoch){
  const own=currentScope();if(own.projectId!==id||!isActive())return;
  const selected=getProject()?.conversationBindings?.codexProject?.projectId;
  const value=await api(`/api/projects/${id}/manual-binding`);
  if(viewEpoch===epoch&&sameScope(own)&&isActive()&&selected===getProject()?.conversationBindings?.codexProject?.projectId&&selected===value.project?.conversationBindings?.codexProject?.projectId)metadata(id,value);
 }
 async function act(fn){
  const scope=currentScope();let timeout,stop;
  const interrupted=new Promise((_,reject)=>{stop=()=>reject(Object.assign(new Error('已停止当前页面等待；原操作仍可核对，外部操作没有因此取消'),{waitingStopped:true}));foregroundActions.set(stop,scope);timeout=setTimeout(()=>reject(new Error('前台等待已到期，原操作待核对；外部操作没有因此取消')),30000);});
  try{await Promise.race([Promise.resolve().then(fn),interrupted]);}catch(e){if(!e.waitingStopped)say(e.message+'。工程与输入保留，可返回画布。',scope);}finally{clearTimeout(timeout);foregroundActions.delete(stop);paint();}
 }
 function renderChatChange(box,id,input,slot){
  const {role}=input,current=slot.current,key=chatChangeKey(id,role),draft=chatChangeDraft(id,role,slot);
  const creation=latestChatChange(slot,role),operationId=draft?.operationId??creation?.operationId;
  const result=operationHistory.get(operationId)?.result,operation=result?.operation;
  const state=operation?.state??(creation?.operationId===operationId?creation?.status:null);
  const detail=operation?.message??(creation?.operationId===operationId?creation?.message:null);
  const busy=draft?.submitting===true;
  const ongoing=!!operationId&&!['bound','failed'].includes(state);
  const prefix=`conversation-${role}`,feedback=el('p',null,prefix+'-change-feedback');
  async function submitChange(originalId, retryCreationId){
   if(chatChanges.get(key)?.submitting||getProject()?.conversationBindings?.[role]?.current?.id!==current.id)return;
   const pending={bindingId:current.id,operationId:originalId??crypto.randomUUID(),submitting:true};chatChanges.set(key,pending);paint();
   try{
    const result=await manage(id,'continue',{...input,operationId:pending.operationId,previousBindingId:current.id,confirmed:true,...(retryCreationId?{retryCreationId}:{})});
    if(result?.operation){pending.operationId=result.operation.operationId;if(result.operation.creationPermissionGranted)delete pending.message;}
    if(result?.state==='bound'&&chatChanges.get(key)===pending)chatChanges.delete(key);
   }
   catch(error){
    const unknown=!error.status||error.status>=500&&error.status!==503;
    if(!unknown&&!originalId)delete pending.operationId;
    pending.message=unknown?'提交结果待核对。点「核对换绑结果」查看原操作。':`更换失败：${error.message}。当前绑定保留。`;
   }finally{pending.submitting=false;paint();}
  }
  const confirmation=el('div'),change=button('更换聊天',prefix+'-continue',()=>{
   chatChanges.set(key,{bindingId:current.id,confirming:true});paint();
   root.querySelector('#'+prefix+'-confirm-change')?.focus();
  });
  change.disabled=busy||ongoing;
  confirmation.hidden=!draft?.confirming;
  confirmation.append(el('p',`在当前 Codex 项目创建新聊天并替换「${current.title}」？已提交的任务继续使用原聊天。`),
   button('确认创建并更换',prefix+'-confirm-change',async()=>{
    if(chatChanges.get(key)?.confirming)await submitChange(undefined,operation?.creationRetryAllowed?operationId:undefined);
   }),
   button('取消',prefix+'-cancel-change',()=>{chatChanges.delete(key);paint();root.querySelector('#'+prefix+'-continue')?.focus();}));
  feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
  feedback.textContent=busy?'正在提交更换聊天…':state==='bound'?`已更换为「${(result?.binding??creation?.binding??current).title}」。后续新任务使用这个聊天。`:
   draft?.message??(state==='failed'?`更换失败：${detail||'Codex 未完成创建'}。当前绑定保留。`:
   operation?.canContinueDirectly?'原换绑通知仍未被领取，可点「继续换绑」由桌面直接创建。':
   directChatChange(operation)?detail:
   state==='pending-save'?(detail||'新聊天已确认，绑定待保存。请核对换绑结果。'):
   state==='unknown'?(detail||'创建结果待核对。请核对原创建。'):
    ongoing?(waitingEnabled?'更换请求已提交，正在等待 Codex 创建并核验新聊天…':'仍未收到换绑结果。可核对同一次操作。'):'');
  feedback.hidden=!feedback.textContent;
  box.append(change,confirmation,feedback);
  if(operation?.canContinueDirectly)box.append(button('继续换绑',prefix+'-continue-directly',()=>submitChange(operationId)));
  if(ongoing&&!busy){
   const check=button('核对换绑结果',prefix+'-check-change',async()=>{
    if(chatChanges.get(key)?.checking)return;
    const own=currentScope(),viewEpoch=epoch;
    const checking={bindingId:current.id,operationId,checking:true,message:'正在核对换绑结果…'};
    chatChanges.set(key,checking);paint();
    try{
     const next=await api(`/api/host/operations/${encodeURIComponent(operationId)}`);
     rememberOperation(next,own,true);
     if(viewEpoch===epoch&&sameScope(own)&&!root.hidden)await readState(id,own.pageId,viewEpoch);
     if(bindingWaitFinished(next.state))delete checking.message;
     else checking.message='已核对，换绑尚未完成。'+(next.operation?.message??'可稍后核对同一次操作。');
    }catch(error){checking.message=`核对换绑结果失败：${error.message}。可继续核对同一次操作。`;}
    finally{checking.checking=false;paint();watch();}
   });
   check.disabled=!!draft?.checking;box.append(check);
  }
 }
 function paint(){
  const p=getProject(),page=getPage();if(!p){return;}
  const value=p.conversationBindings,selected=value?.codexProject;
  const missingProject=projectMissingFromCatalog(p);
  if(changeProject!==p.id){bindingHandoff.show(null);bindingConfirmedFor=null;observedManualOperation=null;bindingStatus.textContent='';bindingStatus.dataset.active='false';bindingSection.dataset.identityVerification='unknown';bindingSection.dataset.bound='false';resetBindingCheck();changeHandoff.show(null);changeProject=p.id;changeConfirmedFor=null;changePreview=null;changeStatus.textContent='通过新的连接单准备候选项目，核对影响后确认更换。';changeImpact.textContent='';changeConfirm.hidden=true;}
  changeSection.hidden=!selected;changeButton.hidden=!selected;projectActions.hidden=!selected;roles.hidden=!selected||!!missingProject;bindButton.disabled=catalogAvailable&&!!value?.planning?.current;
  const liveManual=bindingStatus.dataset.active==='true';bindingSection.hidden=catalogAvailable&&!!value?.planning?.current&&!liveManual;bindButton.hidden=liveManual;if(bindingConfirmedFor!==p.id)bindButton.textContent='查看连接说明';
  const chosenSlot=selectionRole==='editing'?value?.editing:value?.planning;
  refreshCatalog.disabled=selectionBusy;
  selectionPurpose.textContent=preparedNotice()||`先选择 Codex 项目，再为${roleName(selectionRole)}选择已有聊天或创建新聊天。绑定后返回原功能，单独开始任务。`;
  const inspecting=[...operations.values()].some(o=>o.scope.projectId===p.id&&o.result.operation.role===selectionRole&&o.result.operation.kind==='threads.list');
  const original=chosenBindingOperation(p.id,selectionRole,chats.value);
  confirmSelection.textContent=original?'核对原绑定':'确认绑定';
  const creation=originalCreation(),creating=creation&&!creation.result.operation.expired&&operations.has(creation.result.operation.operationId);
  const bindingPending=[...operations.values()].some(({result:{operation}})=>operation.selectedThreadId&&inSelectedProject(operation)&&!operation.expired);
  confirmSelection.disabled=selectionBusy||inspecting||!!creating||!catalogAvailable||!original&&(!selectionCandidates.some(t=>t.threadId===chats.value)||chats.value===chosenSlot?.current?.threadId);
  createChat.hidden=!canCreateFirstChat||!selected||projects.value!==selected.projectId||!!value?.planning?.current||!!value?.editing?.current;
  createChat.disabled=createChat.hidden||selectionBusy||inspecting||bindingPending;
  createChat.textContent=creation?.result.operation.creationRetryAllowed?'重试创建聊天':creation?'核对原创建':'创建新聊天';
  const waiting=[...pending].some(sameScope);
  const editing=value?.editing;
  const label=slot=>slot?.current?.title??(slot?.creations?.some(c=>['creating','unknown'].includes(c.status))?'正在建立或待核对原创建':'按需准备');
  summary.textContent=missingProject?`Codex 项目：${selected.name}（当前目录不可用）`:`Codex项目：${selected?.name??'待选择'} · ${projectMainConversation(value)?.summary??`界面设计：${label(value?.planning)} · 组件制作：${label(editing)}`}${waiting?' · 原请求等待聊天就绪，可在项目与聊天核对':''}`;
  scope.textContent=`当前工程：${p.name} · 当前界面：${page?.name??''}`;
  const key=scopeKey(currentScope()),messageRole=selectionMessageRoles.get(key),message=!messageRole||messageRole===selectionRole?messages.get(key):'';
  const created=displayedCreation();
  const identityUnavailable=!latestCatalog&&!canCreateFirstChat&&bindingSection.dataset.identityVerification==='unavailable'&&bindingSection.dataset.bound!=='true';
  selectionProblem.textContent=missingProject?(latestCatalog.live?`原项目「${selected.name}」已不在当前 Codex 目录。请直接选择可用项目，原聊天与任务记录会保留。`:'项目目录待核对。请恢复 Codex 连接后刷新。'):identityUnavailable?'当前版本的Codex连接功能尚未接通，暂时无法绑定项目和聊天。':created?'':selectionError;
  selectionProblem.hidden=!selectionProblem.textContent;
  const creationStatus=created&&(created.expired?created.message:created.state==='action-required'?created.message:
   created.delivery?.status==='received'?'新聊天已创建，正在核对 Codex 项目归属。':
   created.delivery?.status==='failed'?'新聊天已创建，身份核验通知未送达。可在 Codex 查看这个聊天或核对原创建。':
   created.delivery?.status==='unknown'?'新聊天已创建，核验通知是否送达待确认。可在 Codex 查看原聊天，再点击「核对原创建」。':
   '新聊天已创建，正在等待身份核验。核验完成后将自动保存绑定。');
  status.textContent=creationStatus||(preparedNotice()&&/绑定.*保存|工程与.*聊天已保存|单独.*开始/.test(message??'')?preparedNotice():message)||preparedNotice()||(!selectionError?(chosenSlot?.current?`当前绑定：${selected?.name??''} / ${chosenSlot.current.title}。实际可用性在开始任务前核对。`:'请选择项目和聊天，再确认绑定。'):'');status.hidden=!!missingProject||!status.textContent||!created&&!!message&&backgroundMessages.has(key)&&!more.open;
  cancel.hidden=!waiting;
  if(choiceProject!==p.id){choiceProject=p.id;projects.value=projectChoices.get(p.id)??selected?.projectId??'';}
  const changeState=['planning','editing'].map(role=>{
   const slot=value?.[role],draft=chatChangeDraft(p.id,role,slot),id=draft?.operationId??latestChatChange(slot,role)?.operationId;
   return [draft,operationHistory.get(id)?.result];
  });
  const signature=JSON.stringify([p.id,page?.id,value,changeState,changeState.some(([draft,result])=>draft?.operationId||result)&&waitingEnabled]);
  if(signature!==viewKey){viewKey=signature;roles.replaceChildren();
   for(const [role,slot] of [['planning',value?.planning],['editing',editing]]){
    const box=el('section');box.className='card';const current=slot?.current,creation=slot?.creations?.findLast(c=>['creating','unknown'].includes(c.status));
    box.append(el('h3',roleName(role)),el('p',current?`${current.title} · 已保存绑定${creation?' · 接续待核对':''}`:creation?'正在建立或待核对原创建；业务等待绑定保存':'尚未准备，请明确关联或创建'));
    const input={role,...(role==='editing'?{pageId:page.id}:{})},id=p.id;
    // 普通工程快照不携带运行时核验；展示结果仅在当前面板、范围和同一绑定内有效。
    const displayed=displayedState?.epoch===epoch&&displayedState.scope===scopeKey(currentScope())?displayedState.roles:null;
    if(displayed?.[role]&&displayed[role].identity!==bindingIdentity(value,role))delete displayed[role];
    const availability=slot?.availability??displayed?.[role]?.availability,statusNames={available:'可用',deleted:'已删除',archived:'已归档',moved:'已移出项目',unreachable:'暂时不可达',unknown:'待核对'};
    if(current){
     box.append(el('p',`当前状态：${statusNames[availability?.status]??'待核对'}${availability?.activity?.state==='busy'?' · 主聊天忙碌，任务排队':availability?.activity?.state==='idle'?' · 主聊天空闲':''} · 最后核验：${availability?.checkedAt??'尚未核验'}`,`conversation-${role}-availability`));
     box.append(button('核验当前聊天',`conversation-${role}-check`,async()=>{const viewEpoch=epoch;await api(base(id)+'/availability',input);await readState(id,page.id,viewEpoch);}));
     if(current.currentSession?.protocol==='current-session-open-v1'){
      const operationId=current.currentSession.operationId,renewalKey=JSON.stringify([id,current.id]),renewal=connectionRenewals.get(renewalKey),own={projectId:id,pageId:page.id};
      box.append(button('续期当前聊天连接',`conversation-${role}-renew`,async()=>{const value=await api(`/api/projects/${id}/current-session/renew-begin`,{confirmed:true,operationId});connectionRenewals.set(renewalKey,value);viewKey='';say('请在原工程主聊天执行下方工具参数，打开本次精确连接文件，再点击核验并保存。原输入与请求保持。',own);}));
      if(renewal){
       box.append(el('p','在原工程主聊天执行以下参数，完成后核验保存。'),el('pre',JSON.stringify({tool:renewal.instructions.tool,arguments:renewal.instructions.arguments},null,2),`conversation-${role}-renew-instructions`));
       box.append(button('核验并保存连接续期',`conversation-${role}-renew-complete`,async()=>{await api(`/api/projects/${id}/current-session/renew-complete`,{confirmed:true,operationId,threadId:current.threadId});connectionRenewals.delete(renewalKey);viewKey='';await readState(id,page.id,epoch);say('当前聊天连接续期已保存；请返回原功能，核对原输入后单独开始。',own);}));
      }
     }
     if(role==='planning'&&availability?.status!=='available')box.append(button('重新手动连接',`conversation-${role}-manual`,async()=>{
      if(recoveryConfirmations.get(id)!==current.id){recoveryConfirmations.set(id,current.id);say('再次点击将打开Codex并填入接续连接说明，请选择当前项目后手动发送。保存后仅后续新请求使用新聊天，原请求与预算保持。',{projectId:id,pageId:page.id});return;}
      startForeground();const viewEpoch=epoch,ownGeneration=waitGeneration,result=await api(`/api/projects/${id}/manual-binding/begin`,{kind:'chat-recovery',confirmed:true,previousBindingId:current.id});acceptBinding(id,result,ownGeneration===waitGeneration);if(ownGeneration===waitGeneration)watch();await readState(id,page.id,viewEpoch);
     }));
    }
    box.append(button('核对业务能力',`conversation-${role}-preflight`,async()=>{const result=await api(base(id)+'/preflight',{...input,imageRead:true,imageGeneration:role==='editing'});const names={identity:'聊天身份',messageDelivery:'消息投递',fileAccess:'资料访问',imageRead:'图片读取',imageGeneration:'生图契约',callback:'结果回写'};say(result.checks.length?result.checks.map(c=>`${names[c.capability]??c.name??c.id}：${c.status==='verified'||c.ready===true?'已验证':c.status==='unavailable'?'不可用':c.status==='denied'?'待授权':'待核实'}${c.message||c.detail?'（'+(c.message??c.detail)+'）':''}${c.ready!==true&&c.status!=='verified'?'; '+[...(c.files??[]).map(f=>f.path+(f.message?'：'+f.message:'')),c.action].filter(Boolean).join('；'):''}`).join('；'):result.message??'请先准备当前角色聊天。',{projectId:id,pageId:page.id});}));
    if(!current&&role==='editing'&&!creation)box.append(button('明确创建组件制作聊天',`conversation-${role}-create`,async()=>{if(!confirm(`工程：${p.name}\nCodex项目：${selected?.name??''}\n界面：${page.name}\n角色：${roleName(role)}\n仅准备聊天，完成后返回原功能并单独开始。`))return;await manage(id,'ensure',{...input,confirmed:true});}));
    if(current){box.append(button('打开聊天',`conversation-${role}-open`,()=>manage(id,'open',input)));renderChatChange(box,id,input,slot);}
    box.append(button('核对已记录操作',`conversation-${role}-recover`,async()=>{const viewEpoch=epoch;await restoreOperations();const value=await readState(id,page.id,viewEpoch),latest=role==='planning'?value.planning:value.editing,ids=new Set([...operations.values()].filter(o=>o.scope.projectId===id&&o.result.operation.role===role).map(o=>o.result.operation.operationId));for(const c of latest?.creations??[])if(['creating','unknown'].includes(c.status))ids.add(c.operationId);for(const operationId of ids)rememberOperation(await api(`/api/host/operations/${encodeURIComponent(operationId)}`),{projectId:id,pageId:page.id});await readState(id,page.id,viewEpoch);say('已查询原连接和创建记录，原请求未重新派发。',{projectId:id,pageId:page.id});}),button('刷新可关联聊天',`conversation-${role}-candidates`,()=>loadCandidates(id,input,box,current?.id)));
    if(creation)box.append(button('核对原创建',`conversation-${role}-reconcile`,()=>manage(id,'reconcile',{...input,creationOperationId:creation.operationId})));
    roles.append(box);
   }
  }
  const manualState=bindingStatus.dataset.active==='true';for(const id of ['conversation-binding-check','conversation-binding-cancel'])root.querySelector('#'+id).hidden=!manualState;root.querySelector('#conversation-binding-save').hidden=bindingStatus.dataset.pendingSave!=='true';
  data.textContent=JSON.stringify({projectId:p.id,pageId:page?.id,conversationBindings:value,managementOperations:[...operationHistory.values()].filter(o=>o.scope.projectId===p.id).map(o=>o.result.operation)},null,2);

 }
 function fillChats(threads,preferredThreadId){
  const selected=getProject()?.conversationBindings,slot=selectionRole==='editing'?selected?.editing:selected?.planning,prior=chats.value;
  const current=projects.value&&projects.value===selected?.codexProject?.projectId?slot?.current:null;
  const creation=displayedCreation(),createdThreadId=creation?.createdThreadId;
  const creationLabel=creation?.expired?'（核验已到期）':creation?.state==='action-required'?'（绑定待处理）':'（待核验）';
  chats.replaceChildren();const empty=el('option',projects.disabled?'请先连接Codex':'请选择聊天');empty.value='';chats.append(empty);
  for(const thread of threads){const option=el('option',thread.title+(thread.threadId===createdThreadId?creationLabel:''));option.value=thread.threadId;chats.append(option);}
  if(createdThreadId&&!threads.some(thread=>thread.threadId===createdThreadId)){const option=el('option','本次新建聊天'+creationLabel);option.value=createdThreadId;chats.append(option);}
  if(current&&!threads.some(t=>t.threadId===current.threadId)){const option=el('option',current.title+'（已保存）');option.value=current.threadId;chats.append(option);}
  const selectedId=preferredThreadId??createdThreadId??(prior&&[...chats.children].some(n=>n.value===prior)?prior:current?.threadId??'');chats.value=[...chats.children].some(n=>n.value===selectedId)?selectedId:'';chats.disabled=!catalogAvailable||(!threads.length&&!current&&!createdThreadId);
 }
 async function loadSelectionChats(own){
  const turn=++chatSequence,role=selectionRole;selectionCandidates=[];canCreateFirstChat=false;fillChats([]);
  if(!sameScope(own)||!projects.value||projects.value!==getProject()?.conversationBindings?.codexProject?.projectId)return;
  const result=await api(base(own.projectId)+`/candidates?role=${role}${role==='editing'?'&pageId='+encodeURIComponent(own.pageId):''}`);
  if(turn!==chatSequence||!sameScope(own)||role!==selectionRole||root.hidden)return;
  selectionCandidates=result.threads;canCreateFirstChat=result.canCreateFirstChat===true;const state=getProject()?.conversationBindings,slot=role==='editing'?state?.editing:state?.planning;
  selectionError=result.threads.length||slot?.current?'':canCreateFirstChat?'当前项目没有已有聊天。可创建新聊天，叠境会发送连接消息并自动选中。':'当前项目没有可选聊天。可恢复 Codex 连接后刷新列表。';fillChats(result.threads);paint();
 }
 async function refreshChosenChats(){
  const own=currentScope(),role=selectionRole;startForeground();const result=await api(base(own.projectId)+'/candidates',{operationId:crypto.randomUUID(),role,...(role==='editing'?{pageId:own.pageId}:{})});
  rememberOperation(result,own);watch();await waitOperation({state:'pending',...result},own);if(sameScope(own)&&role===selectionRole)await loadSelectionChats(own);
 }
 async function confirmChosenChat(){
  const own=currentScope(),role=selectionRole,threadId=chats.value,state=getProject()?.conversationBindings,slot=role==='editing'?state?.editing:state?.planning;
  if(confirmSelection.disabled||projects.value!==state?.codexProject?.projectId)return;
  selectionBusy=true;paint();try{await manage(own.projectId,'associate',{role,...(role==='editing'?{pageId:own.pageId}:{}),threadId,...(slot?.current?{previousBindingId:slot.current.id}:{})});}finally{selectionBusy=false;paint();}
 }
 async function createChosenChat(){
  if(createChat.hidden||createChat.disabled)return;
  const own=currentScope(),role=selectionRole;
  selectionBusy=true;paint();try{await manage(own.projectId,'ensure',{confirmed:true,firstChat:true,expectedProjectId:projects.value,role,...(role==='editing'?{pageId:own.pageId}:{})});}finally{selectionBusy=false;paint();}
 }
 function selectCreatedChat(binding){
  if(!binding?.threadId||getProject()?.conversationBindings?.[selectionRole]?.current?.threadId!==binding.threadId)return;
  selectionError='';fillChats(selectionCandidates,binding.threadId);
 }
 function projectMissingFromCatalog(project){
  const selected=project.conversationBindings?.codexProject;
  return !!selected&&latestCatalog?.workspaceId===project.id&&
   !latestCatalog.projects.some(item=>item.projectId===selected.projectId&&item.hostId===selected.host);
 }
 async function catalog(){
  const own=currentScope(),turn=++catalogSequence;
  try{
   const result=await api('/api/host/projects?workspaceId='+encodeURIComponent(own.projectId));if(turn!==catalogSequence||!sameScope(own)||root.hidden)return result;
   const selected=projectChoices.get(own.projectId)??getProject()?.conversationBindings?.codexProject?.projectId??'';projects.replaceChildren();const empty=el('option','请选择项目');empty.value='';projects.append(empty);
   const available=result.projects.filter(item=>item.projectKind==='local'&&item.hostId&&item.path);
   latestCatalog={workspaceId:own.projectId,projects:available,live:result.liveLocalCatalog===true};
   for(const item of available){const option=el('option',item.label);option.value=item.projectId;option.dataset.host=item.hostId;projects.append(option);}
   projects.value=[...projects.children].some(o=>o.value===selected)?selected:'';choiceProject=own.projectId;catalogAvailable=available.length>0;projects.disabled=!catalogAvailable;
   selectionError=catalogAvailable?'':'项目与聊天列表暂不可用，请在Codex中完成连接。';await loadSelectionChats(own);paint();return result;
  }catch(error){
   if(turn===catalogSequence&&sameScope(own)&&!root.hidden){latestCatalog=null;catalogAvailable=false;canCreateFirstChat=false;projects.disabled=true;selectionCandidates=[];projects.replaceChildren();const option=el('option','暂时无法读取项目列表');option.value='';projects.append(option);projects.value='';fillChats([]);selectionError='当前无法读取Codex的真实项目与聊天列表。请先完成下方的Codex连接步骤。';paint();}throw error;
  }
 }
 async function waitOperation(result,entry){
  const ownGeneration=waitGeneration;let value=result;rememberOperation(value,entry);
  while(!['bound','completed','failed'].includes(value.state)){
   if(!waitingEnabled||ownGeneration!==waitGeneration)throw new Error('当前前台等待已结束，原操作待核对');
   if(entry?.cancelled)throw Object.assign(new Error('已取消等待中的业务提交，输入保留'),{cancelled:true});
   const op=value.operation;if(!op)throw new Error('原宿主操作待核对，请恢复连接');
   say(op.state==='unknown'?'原创建结果未知，业务尚未提交；请核对原创建。':op.state==='creating'?'宿主正在建立聊天，等待真实结果与绑定落盘。':op.delivery?.status==='queued'?'管理消息已排队，等待真实处理结果。':'管理消息交接结果待核对；原操作已保存。',entry);
   await pause();if(ownGeneration!==waitGeneration)throw new Error('当前前台等待已结束，原操作待核对');const observed=operationHistory.get(op.operationId)?.result;if(observed&&['bound','completed','failed'].includes(observed.state)){value=observed;break;}if(!waitingEnabled)throw new Error('当前前台等待已结束，原操作待核对');value=await api(`/api/host/operations/${encodeURIComponent(op.operationId)}`);rememberOperation(value,entry);
  }
  if(ownGeneration===waitGeneration&&!operations.size){waitingEnabled=false;lateCandidateChecks=0;clearTimeout(timer);clearTimeout(waitDeadline);}
  if(value.state==='failed')throw new Error(value.operation?.message??'宿主操作失败，请恢复连接');
  return value;
 }
 async function refreshProjects(){startForeground();const scope=currentScope(),r=await api('/api/host/projects',{operationId:crypto.randomUUID(),workspaceId:getProject()?.id});await waitOperation({state:'pending',...r},scope);await catalog();say('项目列表已从实际宿主刷新，请按名称选择。',scope);}
 async function selectProjectFrom(select,scope){
  const viewEpoch=epoch,previous=getProject()?.conversationBindings?.codexProject;
  const projectId=select.value,option=[...select.children].find(o=>o.value===projectId);
  if(!projectId||!option?.dataset.host)throw new Error('请选择实际本机Codex项目');
  projectChoices.set(scope.projectId,projectId);
  await api(base(scope.projectId)+'/project',{host:option.dataset.host,projectId,expectedProjectId:previous?.projectId});
  await readState(scope.projectId,scope.pageId,viewEpoch);
  if(viewEpoch!==epoch||!sameScope(scope)||root.hidden)return;
  if(previous&&previous.projectId!==projectId){
   resetWait();
   say('Codex 项目已更正。原聊天与任务记录已保留。请选择已有聊天或创建新聊天。',scope);
   watch();
  }
  else say(previous?'Codex项目已保存，请返回原功能并单独点击开始。':'Codex项目已选择。请选择主聊天，目标聊天完成原生核验并保存后才建立绑定。',scope);
 }
 async function selectProject(){return selectProjectFrom(projects,currentScope());}
 async function manage(id,action,input){
  const creating=action==='ensure'&&input.firstChat===true,role=action==='associate'||creating?input.role:undefined;
  startForeground(role);const viewEpoch=epoch,ownGeneration=waitGeneration,scope={projectId:id,pageId:getPage()?.id},selectedProject=getProject()?.conversationBindings?.codexProject?.projectId;
  const creation=creating?originalCreation()?.result.operation:null;
  const retryCreationId=creation?.creationRetryAllowed?creation.operationId:null;
  const original=action==='associate'?chosenBindingOperation(id,input.role,input.threadId):retryCreationId?null:creation;
  const sameSelection=()=>viewEpoch===epoch&&sameScope(scope)&&role===selectionRole&&selectedProject===getProject()?.conversationBindings?.codexProject?.projectId;
  let result;
  try{
   if(original){
    const operationId=original.operationId;
    result=!original.expired&&!original.bindingSaved&&(original.selectedThreadId||original.createdThreadId)
     ?await api(`/api/projects/${encodeURIComponent(id)}/current-session/verify-selection`,{confirmed:true,operationId})
     :await api(`/api/host/operations/${encodeURIComponent(operationId)}`);
   }else result=await api(base(id)+'/'+action,{operationId:crypto.randomUUID(),...input,...(retryCreationId?{retryCreationId}:{})});
  }
  catch(error){if(!original)throw error;if(sameSelection()&&ownGeneration===waitGeneration)say(error.message+'；原绑定操作保留。',scope,false,role);watch();return;}
  const finished=bindingWaitFinished(result.state);
  if(result.operation){
   rememberOperation(result,scope,true);
   if((result.operation.selectedThreadId||creating||directChatChange(result.operation))&&ownGeneration===waitGeneration){foregroundBindingOperationId=result.operation.operationId;if(finished)finishBindingWait(foregroundBindingOperationId);}
   watch();
  }
  const message=result.state==='bound'?(creating?'新聊天已选中，绑定已保存。':'聊天绑定已保存。'):action==='associate'||creating?result.operation?.message??'正在核对聊天，保存成功后才完成绑定。':'宿主管理操作已保存；可返回画布，恢复连接时查询原操作。';
  if(action!=='continue'&&(!role||sameSelection()&&(ownGeneration===waitGeneration||finished)))say(message,scope,false,role);
  if(result.state==='bound'&&(result.operation?.selectedThreadId||creating)){await syncChosenBinding(id);if(creating&&sameSelection())selectCreatedChat(result.binding);}
  else{
   await readState(id,scope.pageId,viewEpoch);
   if(creating&&result.operation?.createdThreadId&&sameSelection())await loadSelectionChats(scope);
  }
  return result;
 }
 async function loadCandidates(id,input,box,previousBindingId){
  startForeground();const scope={projectId:id,pageId:getPage()?.id},refreshed=await api(base(id)+'/candidates',{operationId:crypto.randomUUID(),...input});rememberOperation(refreshed,scope);watch();await waitOperation({state:'pending',...refreshed},scope);
  return showCandidates(id,input,scope,previousBindingId);
 }
 async function showCandidates(id,input,scope,previousBindingId){
  const value=await api(base(id)+`/candidates?role=${input.role}${input.pageId?`&pageId=${encodeURIComponent(input.pageId)}`:''}`);
  const choices=el('select',null,`conversation-${input.role}-choices`);for(const t of value.threads){const o=el('option',t.title);o.value=t.threadId;choices.append(o);}choices.value=value.threads[0]?.threadId??'';
  // 异步读取不插入已离开的工程/页面。
  if(!sameScope(scope))return;
  root.querySelector(`#conversation-${input.role}-choices`)?.remove();root.querySelector(`#conversation-${input.role}-associate`)?.remove();
  const target=roles.children[input.role==='planning'?0:1];target.append(choices,button('关联所选聊天',`conversation-${input.role}-associate`,async()=>{if(!choices.value)throw new Error('当前没有可关联聊天，请在Codex核对后刷新');await manage(id,'associate',{...input,threadId:choices.value,...(previousBindingId?{previousBindingId}:{})});}));
  say(value.threads.length?'请选择真实聊天，宿主核对归属后保存关联。':'当前项目没有可关联聊天，可在Codex核对后刷新。',scope);
 }
 async function ensure(context,role){
  const value=await api(base(context.projectId)+'/preflight',{...context,role});
  if(value.ready)return value.binding;
  const message=value.conversationWait?.reason==='project-binding-required'?'请先通过绑定项目完成连接，再返回原功能单独点击开始；原输入与预算保留。':value.message??'请先明确关联或创建组件制作聊天，再返回原功能单独点击开始；原输入与预算保留。';
  say(message,{projectId:context.projectId,pageId:context.pageId??getPage()?.id});
  await onPrepare(value.conversationWait);
  throw Object.assign(new Error(message),{cancelled:true,preparationRequired:true,conversationWait:value.conversationWait});
 }
 async function sendBridge(prefix,path,body,beforeSend=()=>{},origin){
  const frozen=body===undefined?undefined:structuredClone(body),connection=await api(prefix+'/binding');
  if(frozen&&path==='/requests'&&connection.routing==='project-conversations'){
   const bound=await ensure({...frozen.context,...({'/api/planning-codex':{kind:'reference-analysis'},'/api/visual-codex':{kind:'visual-draft'},'/api/component-codex':{kind:'component-generation'}}[prefix]??{})},['/api/planning-codex','/api/visual-codex','/api/suite-codex'].includes(prefix)?'planning':'editing',origin);frozen.targetThreadId=bound.threadId;
  }
  beforeSend();const response=await fetch(prefix+path,{method:frozen===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':connection.sessionToken},body:frozen===undefined?undefined:JSON.stringify(frozen)});
  const value=await response.json();if(!response.ok){if(value.conversationWait)await onPrepare(value.conversationWait);throw Object.assign(new Error(value.error),{status:response.status,...(value.conversationWait?{conversationWait:value.conversationWait,preparationRequired:true,cancelled:true}:{})});}return value;
 }
 async function bridge(prefix,path,body){return sendBridge(prefix,path,body);}
 async function request(path,body){
  const frozen=body===undefined?undefined:structuredClone(body);
  try{return await api(path,frozen);}catch(e){
   if(!e.conversationWait)throw e;
   const message=e.conversationWait.reason==='project-binding-required'?'请先绑定项目，再返回原功能单独点击开始；原输入与预算保留。':e.message+'；准备完成后请返回原功能单独点击开始。';
   say(message);await onPrepare(e.conversationWait);
   throw Object.assign(new Error(message),{cancelled:true,preparationRequired:true,conversationWait:e.conversationWait});
  }
 }
 async function resume(){/* 重开仅恢复显示，业务提交由原功能的独立开始动作授权。 */}
 async function refresh(){if(!getProject())return;const id=getProject().id,pageId=getPage()?.id;try{await readState(id,pageId);}catch(e){say(e.message,{projectId:id,pageId});}}
 function watch(){
  clearTimeout(timer);const turn=epoch,ownGeneration=waitGeneration;
  const active=()=>turn===epoch&&ownGeneration===waitGeneration&&isActive();
  const foreground=()=>!root.hidden&&(waitingEnabled||lateCandidateChecks>0&&[...operations.values()].some(o=>o.result.operation.kind==='threads.list'));
  const followsBinding=({result:{operation}})=>(operation.selectedThreadId||desktopChatOperation(operation))&&!operation.expired&&inSelectedProject(operation);
  if(!active()||!foreground()&&![...operations.values()].some(followsBinding))return;
  timer=setTimeout(async()=>{
   if(!active())return;
   const interactive=foreground();if(interactive&&!waitingEnabled)lateCandidateChecks--;
   for(const [id,previous]of operations){
    const operation=previous.result.operation,{kind,role,selectedThreadId}=operation;
    const creating=firstChatOperation(operation),replacing=directChatChange(operation),scoped=selectedThreadId||creating||replacing;
    if(operation.workspaceId&&operation.workspaceId!==getProject()?.id||scoped&&!inSelectedProject(operation))continue;
    if(!followsBinding(previous)&&!(interactive&&(waitingEnabled||kind==='threads.list')))continue;
    const visible=()=>!root.hidden&&(!scoped||role===selectionRole&&sameScope(previous.scope)&&inSelectedProject(operation));
    try{
     const next=await api(`/api/host/operations/${encodeURIComponent(id)}`);if(!active())return;
     if(next.state==='bound'&&scoped&&inSelectedProject(operation)){
      await syncChosenBinding(previous.scope.projectId,turn);if(!active())return;
      if((creating||replacing)&&visible())selectCreatedChat(next.binding);
     }
     rememberOperation(next,previous.scope);
     if(replacing&&!root.hidden)paint();
     if(creating&&visible()&&next.state!=='bound'&&
        (next.operation?.createdThreadId!==operation.createdThreadId||next.operation?.expired!==operation.expired||next.operation?.state==='action-required'))await loadSelectionChats(previous.scope);
     const terminal=bindingWaitFinished(next.state);
     if(terminal&&scoped)finishBindingWait(id);
     if(terminal&&scoped&&!visible()&&selectionMessageRoles.get(scopeKey(previous.scope))===role){messages.delete(scopeKey(previous.scope));selectionMessageRoles.delete(scopeKey(previous.scope));}
     if(visible()&&(interactive||terminal||next.operation?.expired)&&JSON.stringify(next)!==JSON.stringify(previous.result))say(scoped?(creating&&next.state==='bound'?'新聊天已选中，绑定已保存。':next.operation.message):next.state==='bound'?'聊天绑定已保存，后续新请求使用当前聊天。':next.state==='completed'?'宿主已确认完成打开聊天。':next.state==='failed'?next.operation.message??'宿主操作失败，请恢复连接并核对原操作。':next.state==='pending-save'?next.operation.message??'原结果已保全，绑定待保存，请核对原操作。':next.state==='unknown'?'原宿主操作待核对，保留原操作与请求。':next.operation?.delivery?.status==='queued'?'管理消息已排队，尚未取得真实结果。':'管理消息交接结果待核对；原操作已保存。',previous.scope,!previous.foreground&&kind!=='threads.list'&&!scoped,scoped?role:undefined);
     if(next.state==='completed'&&kind==='threads.list'&&sameScope(previous.scope)){if(role===selectionRole)await loadSelectionChats(previous.scope);await showCandidates(previous.scope.projectId,{role,...(role==='editing'?{pageId:previous.scope.pageId}:{})},previous.scope);}
    }catch(e){if(active()&&visible()&&interactive)say(e.message+'；原宿主操作保留。',previous.scope,!previous.foreground&&kind!=='threads.list'&&!scoped,scoped?role:undefined);}
   }
   if(!active())return;
   if(foreground()){await refresh();await refreshBinding();}
   if(active())watch();
  },foreground()?1200:3000);
 }
 return {bridge,request,resume,refresh,render:paint,close(){epoch++;resetBindingCheck();chatSequence++;catalogSequence++;waitGeneration++;waitingEnabled=false;lateCandidateChecks=0;clearTimeout(waitDeadline);for(const [stop,own] of foregroundActions)if(sameScope(own))stop();root.hidden=true;watch();},async open(options={}){entryDraftId=options.pendingDraftId??null;const scope=currentScope();epoch++;resetBindingCheck();root.hidden=false;viewKey='';const nextRole=options.role==='editing'?'editing':'planning',nextScope=scopeKey(scope)+nextRole;if(selectionScope!==nextScope){selectionScope=nextScope;selectionRole=nextRole;catalogAvailable=false;selectionError='正在读取项目与聊天列表…';selectionCandidates=[];projects.disabled=true;fillChats([]);}more.open=false;paint();await refresh();try{await restoreOperations(true);await refreshBinding();}catch(e){say(e.message,scope);}try{await catalog();}catch{}watch();}};
}
