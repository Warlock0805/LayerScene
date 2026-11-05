// 连接准备与业务请求分开，首次绑定后由用户单独开始。
export function createConversationWorkbench({root,summary,api,getProject,getPage,onBack,onMetadata=()=>{},onPrepare=()=>{},isActive=()=>true}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const button=(text,id,action)=>{const n=el('button',text,id);n.type='button';n.onclick=()=>id==='conversation-stop-wait'?action():act(action);return n;};
 const pause=()=>new Promise(resolve=>setTimeout(resolve,700));
 const recoveryConfirmations=new Map();
 const foregroundActions=new Map();
 const pending=new Set(),operationHistory=new Map(),operations=new Map(),messages=new Map(),projectChoices=new Map();let viewKey='',epoch=0,timer=null,choiceProject=null,waitDeadline=null,waitingEnabled=false,waitGeneration=0;
 const currentScope=()=>({projectId:getProject()?.id,pageId:getPage()?.id});
 const scopeKey=value=>JSON.stringify([value.projectId,value.pageId]);
 const sameScope=value=>scopeKey(value)===scopeKey(currentScope());
 const say=(text,scope=currentScope())=>{messages.set(scopeKey(scope),text);paint();};
 function stopForeground(message='已停止当前页面等待；原操作仍可核对，外部操作没有因此取消。'){
  waitGeneration++;waitingEnabled=false;clearTimeout(timer);clearTimeout(waitDeadline);for(const [stop,own] of foregroundActions)if(sameScope(own))stop();say(message);
 }
 function startForeground(){
  clearTimeout(waitDeadline);waitGeneration++;waitingEnabled=true;const own=currentScope();
  waitDeadline=setTimeout(()=>{waitingEnabled=false;clearTimeout(timer);say('前台等待已到期，原操作待核对；请核对原连接单或原创建。外部操作没有因此取消，可返回画布。',own);},30000);
 }
 const heading=el('div');heading.className='planning-heading';heading.append(el('h2','项目与聊天'),button('返回画布','conversation-back',onBack));
 const scope=el('p',null,'conversation-scope'),status=el('p',null,'conversation-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const projectLabel=el('p',null,'conversation-project'),projects=el('select',null,'conversation-projects');
 const projectActions=el('section');projectActions.className='card';projectActions.append(el('h3','Codex项目'),projectLabel,projects,button('刷新项目列表','conversation-refresh-projects',refreshProjects),button('选择此项目','conversation-select-project',selectProject),el('p','可先在Codex建立本机项目，再刷新选择。项目名称用于展示，实际归属由宿主核对。'));
 const bindingSection=el('section'),bindingStatus=el('p',null,'conversation-binding-status');let bindingConfirmedFor=null,observedManualOperation=null;
 bindingSection.className='card';bindingStatus.setAttribute('role','status');bindingStatus.setAttribute('aria-live','polite');
 const bindButton=button('绑定项目','conversation-bind-project',async()=>{
  const id=getProject()?.id;if(!id)return;
  if(bindingConfirmedFor!==id){bindingConfirmedFor=id;bindingStatus.textContent='尚未绑定聊天。再次点击后将打开Codex并填入连接说明，请在Codex选择项目后手动发送。';return;}
  startForeground();const ownGeneration=waitGeneration,value=await api(`/api/projects/${id}/manual-binding/begin`,{confirmed:true});acceptBinding(id,value,ownGeneration===waitGeneration);if(ownGeneration===waitGeneration)watch();
 });
 function acceptBinding(id,value,startWaiting=true){
  if(getProject()?.id!==id)return;
  const previous=getProject()?.conversationBindings,next=value.project?.conversationBindings;
  if(next&&previous){const retain=(a,b)=>{if(a?.current?.id===b?.current?.id&&b?.availability)a.availability=b.availability;};retain(next.planning,previous.planning);for(const item of next.interfaces??[])retain(item.editing,previous.interfaces?.find(i=>i.id===item.id)?.editing);}
  onMetadata(id,value);
  if(value.operation&&observedManualOperation!==value.operation.id){observedManualOperation=value.operation.id;if(startWaiting&&!waitingEnabled&&!['bound','cancelled','expired','rejected','open-failed'].includes(value.operation.state))startForeground();}
  if(value.bound&&!operations.size&&(!value.operation||value.operation.state==='bound')){waitingEnabled=false;clearTimeout(timer);clearTimeout(waitDeadline);}
  if(!value.operation&&bindingConfirmedFor===id&&!value.bound)return;
  const labels={opening:'正在请求打开', 'awaiting-return':'等待手动发送与回写', 'open-failed':'打开失败', 'open-unknown':'打开结果未知', 'identity-unavailable':'身份核验不可用', 'identity-rejected':'身份核验未通过', 'pending-save':'原结果待保存', bound:'绑定已保存', cancelled:'已停止', expired:'已过期', rejected:'原结果待核对'};
  bindingStatus.textContent=(value.operation?.expired&&!value.bound?'连接单已过期，请停止原单后重新明确绑定。':value.operation?.message??value.message)+(value.operation?` · ${labels[value.operation.state]??'待核对'}`:'');if(value.operation?.updatedAt)bindingStatus.textContent+=` · 最后状态时间：${new Date(value.operation.updatedAt).toLocaleString()}`;if(value.bound)bindingStatus.textContent+=' 返回原功能后请单独点击开始。';
 }
 async function checkBinding(){const id=getProject()?.id;if(id)acceptBinding(id,await api(`/api/projects/${id}/manual-binding`));}
 bindingSection.append(el('h3','工程项目绑定'),el('p','在Codex选择项目并手动发送连接说明；核验并保存后返回原功能，输入与预算保留。'),bindButton,bindingStatus,button('核对原连接单','conversation-binding-check',checkBinding),button('保存原绑定结果','conversation-binding-save',async()=>{const id=getProject()?.id;acceptBinding(id,await api(`/api/projects/${id}/manual-binding/retry`,{}));}),button('停止本连接单','conversation-binding-cancel',async()=>{const id=getProject()?.id;acceptBinding(id,await api(`/api/projects/${id}/manual-binding/cancel`,{}));bindingConfirmedFor=null;}));
 const changeSection=el('section'),changeStatus=el('p',null,'conversation-change-status'),changeImpact=el('pre',null,'conversation-change-impact');let changeConfirmedFor=null,changePreview=null,changeProject=null;
 changeSection.className='card';changeStatus.setAttribute('role','status');changeStatus.setAttribute('aria-live','polite');
 const changeButton=button('更换Codex项目','conversation-change-project',async()=>{
  const id=getProject()?.id;if(!id)return;
  if(changeConfirmedFor!==id){changeConfirmedFor=id;changeStatus.textContent='再次点击后将打开Codex并填入连接说明，请选择目标项目后手动发送。候选核验完成后再核对影响并确认更换。';return;}
  startForeground();const ownGeneration=waitGeneration,value=await api(`/api/projects/${id}/manual-binding/begin`,{confirmed:true,kind:'project-change'});acceptChange(id,value,ownGeneration===waitGeneration);if(ownGeneration===waitGeneration)watch();
 });
 function acceptChange(id,value,startWaiting=true){
  if(getProject()?.id!==id)return;onMetadata(id,value);
  if(value.operation?.kind!=='project-change')return;
  if(observedManualOperation!==value.operation.id){observedManualOperation=value.operation.id;if(startWaiting&&!waitingEnabled&&!['bound','cancelled','expired','rejected','open-failed'].includes(value.operation.state))startForeground();}
  if(['bound','cancelled','expired','rejected','open-failed'].includes(value.operation.state)){waitingEnabled=false;clearTimeout(timer);clearTimeout(waitDeadline);}
  changeStatus.textContent=value.operation.message??'等待用户手动发送连接说明与可信回写。';
  changePreview=null;changeConfirm.hidden=true;changeImpact.textContent='';
  if(value.change&&value.operation.state!=='bound'){
   changePreview=value.change;const c=value.change;
   changeImpact.textContent=`原项目：${c.original?.name??'待核对'}\n候选项目：${c.candidate?.projectName??'待核对'}\n候选规划聊天：${c.candidate?.threadTitle??'待核对'}\n原聊天：\n${c.roles.map(r=>(r.role==='planning'?'项目规划':'界面编辑')+'：'+(r.binding?.title??'未绑定')).join('\n')}\n在途及未知请求：${c.inFlight.length} 项\n${c.inFlight.map(r=>[r.kind,r.requestId,r.reason].filter(Boolean).join(' · ')).join('\n')}\n确认后新请求使用候选规划聊天，界面编辑聊天按需明确准备。原请求按原聊天核对，本地页面、素材、版本及预算保留。`;
   changeConfirm.hidden=false;
  }
  if(value.operation.state==='bound')changeStatus.textContent+=' 返回原功能后请单独点击开始。';
 }
 async function checkChange(){const id=getProject()?.id;if(!id)return;const value=await api(`/api/projects/${id}/manual-binding`);if(value.operation?.kind==='project-change'&&['awaiting-confirmation','pending-save'].includes(value.operation.state))acceptChange(id,await api(`/api/projects/${id}/manual-binding/preview`));else acceptChange(id,value);}
 const changeConfirm=button('确认更换为候选项目','conversation-change-confirm',async()=>{const id=getProject()?.id,c=changePreview;if(!c||changeProject!==id)return;acceptChange(id,await api(`/api/projects/${id}/manual-binding/confirm`,{confirmed:true,orderId:c.orderId,confirmationDigest:c.confirmationDigest}));await readState(id,getPage()?.id);});changeConfirm.hidden=true;
 changeSection.append(el('h3','更换工程项目'),changeButton,changeStatus,button('核对候选与影响','conversation-change-check',checkChange),changeImpact,changeConfirm,button('取消本次项目更换','conversation-change-cancel',async()=>{const id=getProject()?.id;acceptChange(id,await api(`/api/projects/${id}/manual-binding/cancel`,{}));changeConfirmedFor=null;}));
 const roles=el('div'),details=el('details'),data=el('pre',null,'conversation-management-history');details.append(el('summary','高级归属与交接记录'),data);
 const cancel=button('取消等待中的业务提交','conversation-cancel-wait',()=>{for(const entry of pending)if(sameScope(entry))entry.cancelled=true;say('已取消等待中的业务提交，原创建记录仍可核对；输入保留。');});
 projects.onchange=()=>{if(getProject())projectChoices.set(getProject().id,projects.value);};
 root.append(heading,scope,status,button('停止等待','conversation-stop-wait',()=>stopForeground()),button('重新连接','conversation-reconnect',async()=>{const own=currentScope(),value=await api('/api/client-connection');say((['unavailable','unconfigured'].includes(value.status)?value.message:'客户端接入已重新检查：'+value.message)+' 原管理操作请单独核对。',own);}),bindingSection,changeSection,projectActions,roles,cancel,details);
 const base=id=>`/api/projects/${encodeURIComponent(id)}/conversations`;
 const roleName=role=>role==='planning'?'项目规划聊天':'界面编辑聊天';
 function metadata(id,value){if(getProject()?.id!==id)return;onMetadata(id,value);paint();}
 function rememberOperation(result,own){
  if(!result.operation)return;const entry={result,scope:own},id=result.operation.operationId;
  operationHistory.set(id,entry);
  if(['bound','completed','failed'].includes(result.state))operations.delete(id);else operations.set(id,entry);
 }
 async function restoreOperations(wait=false){
  const own=currentScope();if(!own.projectId)return;
  const value=await api(base(own.projectId)+'/operations');if(!sameScope(own)||root.hidden)return;
  for(const operation of value.operations)rememberOperation({state:operation.state,operation,binding:operation.binding??null},own);
  if(wait&&[...operations.values()].some(o=>o.scope.projectId===own.projectId)&&!waitingEnabled)startForeground();
  paint();
 }
 async function readState(id,pageId){const value=await api(base(id)+`?editorContext=1${pageId?`&pageId=${encodeURIComponent(pageId)}`:''}`);metadata(id,value);return value;}
 async function act(fn){
  const scope=currentScope();let timeout,stop;
  const interrupted=new Promise((_,reject)=>{stop=()=>reject(Object.assign(new Error('已停止当前页面等待；原操作仍可核对，外部操作没有因此取消'),{waitingStopped:true}));foregroundActions.set(stop,scope);timeout=setTimeout(()=>reject(new Error('前台等待已到期，原操作待核对；外部操作没有因此取消')),30000);});
  try{await Promise.race([Promise.resolve().then(fn),interrupted]);}catch(e){if(!e.waitingStopped)say(e.message+'。工程与输入保留，可返回画布。',scope);}finally{clearTimeout(timeout);foregroundActions.delete(stop);paint();}
 }
 function paint(){
  const p=getProject(),page=getPage();if(!p){return;}
  const value=p.conversationBindings,selected=value?.codexProject;
  if(changeProject!==p.id){changeProject=p.id;changeConfirmedFor=null;changePreview=null;changeStatus.textContent='通过新的连接单准备候选项目，核对影响后确认更换。';changeImpact.textContent='';changeConfirm.hidden=true;}
  changeSection.hidden=!selected;changeButton.hidden=!selected;projectActions.hidden=!selected;roles.hidden=!selected;bindButton.disabled=!!value?.planning?.current;
  const waiting=[...pending].some(sameScope);
  const editing=value?.interfaces?.find(i=>i.pageIds.includes(page?.id))?.editing;
  const label=slot=>slot?.current?.title??(slot?.creations?.some(c=>['creating','unknown'].includes(c.status))?'正在建立或待核对原创建':'按需准备');
  summary.textContent=`Codex项目：${selected?.name??'待选择'} · 规划：${label(value?.planning)} · 当前界面：${label(editing)}${waiting?' · 原请求等待聊天就绪，可在项目与聊天核对':''}`;
  scope.textContent=`作用工程：${p.name} · 当前页面版本：${page?.name??''}。整体视觉稿、分析和整套规划交给项目规划；素材制作、装配和局部修改交回当前界面。`;
  projectLabel.textContent=selected?`已选项目：${selected.name}`:'请点击绑定项目，在Codex选择项目并手动发送连接说明。';
  status.textContent=messages.get(scopeKey(currentScope()))||'打开、上传和手动编辑保持可用。绑定完成后返回原功能，单独点击开始。';
  cancel.hidden=!waiting;
  if(choiceProject!==p.id){choiceProject=p.id;projects.value=projectChoices.get(p.id)??selected?.projectId??'';}
  const signature=JSON.stringify([p.id,page?.id,value]);
  if(signature!==viewKey){viewKey=signature;roles.replaceChildren();
   for(const [role,slot] of [['planning',value?.planning],['editing',editing]]){
    const box=el('section');box.className='card';const current=slot?.current,creation=slot?.creations?.findLast(c=>['creating','unknown'].includes(c.status));
    box.append(el('h3',roleName(role)),el('p',current?`${current.title} · 已保存绑定${creation?' · 接续待核对':''}`:creation?'正在建立或待核对原创建；业务等待绑定保存':'尚未准备，请明确关联或创建'));
    const input={role,...(role==='editing'?{pageId:page.id}:{})},id=p.id;
    const availability=slot?.availability,statusNames={available:'可用',deleted:'已删除',archived:'已归档',moved:'已移出项目',unreachable:'暂时不可达',unknown:'待核对'};
    if(current){
     box.append(el('p',`当前状态：${statusNames[availability?.status]??'待核对'} · 最后核验：${availability?.checkedAt??'尚未核验'}`,`conversation-${role}-availability`));
     box.append(button('核验当前聊天',`conversation-${role}-check`,async()=>{await api(base(id)+'/availability',input);await readState(id,page.id);}));
     if(role==='planning'&&availability?.status!=='available')box.append(button('重新手动连接',`conversation-${role}-manual`,async()=>{
      if(recoveryConfirmations.get(id)!==current.id){recoveryConfirmations.set(id,current.id);say('再次点击将打开Codex并填入接续连接说明，请选择当前项目后手动发送。保存后仅后续新请求使用新聊天，原请求与预算保持。',{projectId:id,pageId:page.id});return;}
      startForeground();const ownGeneration=waitGeneration,result=await api(`/api/projects/${id}/manual-binding/begin`,{kind:'chat-recovery',confirmed:true,previousBindingId:current.id});acceptBinding(id,result,ownGeneration===waitGeneration);if(ownGeneration===waitGeneration)watch();await readState(id,page.id);
     }));
    }
    box.append(button('核对业务能力',`conversation-${role}-preflight`,async()=>{const result=await api(base(id)+'/preflight',{...input,imageRead:true,imageGeneration:role==='editing'});const names={identity:'聊天身份',messageDelivery:'消息投递',fileAccess:'资料访问',imageRead:'图片读取',imageGeneration:'生图契约',callback:'结果回写'};say(result.checks.length?result.checks.map(c=>`${names[c.capability]??c.name??c.id}：${c.status==='verified'||c.ready===true?'已验证':c.status==='unavailable'?'不可用':c.status==='denied'?'待授权':'待核实'}${c.message||c.detail?'（'+(c.message??c.detail)+'）':''}${c.ready!==true&&c.status!=='verified'?'; '+[...(c.files??[]).map(f=>f.path+(f.message?'：'+f.message:'')),c.action].filter(Boolean).join('；'):''}`).join('；'):result.message??'请先准备当前角色聊天。',{projectId:id,pageId:page.id});}));
    if(!current&&role==='editing'&&!creation)box.append(button('明确创建编辑聊天',`conversation-${role}-create`,async()=>{if(!confirm(`工程：${p.name}\nCodex项目：${selected?.name??''}\n界面：${page.name}\n角色：${roleName(role)}\n仅准备聊天，完成后返回原功能并单独开始。`))return;await manage(id,'ensure',{...input,confirmed:true});}));
    if(current){box.append(button('打开聊天',`conversation-${role}-open`,()=>manage(id,'open',input)),button('明确建立接续聊天',`conversation-${role}-continue`,async()=>{if(!confirm(`为“${current.title}”建立同项目接续聊天？成功保存后新请求使用接续，原请求继续原聊天。`))return;await manage(id,'continue',{...input,previousBindingId:current.id,confirmed:true});}));}
    box.append(button('核对已记录操作',`conversation-${role}-recover`,async()=>{await restoreOperations();const value=await readState(id,page.id),latest=role==='planning'?value.planning:value.editing,ids=new Set([...operations.values()].filter(o=>o.scope.projectId===id&&o.result.operation.role===role).map(o=>o.result.operation.operationId));for(const c of latest?.creations??[])if(['creating','unknown'].includes(c.status))ids.add(c.operationId);for(const operationId of ids)rememberOperation(await api(`/api/host/operations/${encodeURIComponent(operationId)}`),{projectId:id,pageId:page.id});await readState(id,page.id);say('已查询原连接和创建记录，原请求未重新派发。',{projectId:id,pageId:page.id});}),button('刷新可关联聊天',`conversation-${role}-candidates`,()=>loadCandidates(id,input,box,current?.id)));
    if(creation)box.append(button('核对原创建',`conversation-${role}-reconcile`,()=>manage(id,'reconcile',{...input,creationOperationId:creation.operationId})));
    roles.append(box);
   }
  }
  data.textContent=JSON.stringify({projectId:p.id,pageId:page?.id,conversationBindings:value,managementOperations:[...operationHistory.values()].filter(o=>o.scope.projectId===p.id).map(o=>o.result.operation)},null,2);

 }
 async function catalog(){const p=getProject(),result=await api('/api/host/projects?workspaceId='+encodeURIComponent(p.id));const selected=projectChoices.get(p?.id)??p?.conversationBindings?.codexProject?.projectId??'';projects.replaceChildren();const empty=el('option','请选择本机Codex项目');empty.value='';projects.append(empty);for(const p of result.projects.filter(p=>p.projectKind==='local'&&p.hostId&&p.path)){const o=el('option',p.label);o.value=p.projectId;o.dataset.host=p.hostId;projects.append(o);}projects.value=[...projects.children].some(o=>o.value===selected)?selected:'';choiceProject=p?.id;return result;}
 async function waitOperation(result,entry){
  const ownGeneration=waitGeneration;let value=result;
  while(!['bound','completed','failed'].includes(value.state)){
   if(!waitingEnabled||ownGeneration!==waitGeneration)throw new Error('当前前台等待已结束，原操作待核对');
   if(entry?.cancelled)throw Object.assign(new Error('已取消等待中的业务提交，输入保留'),{cancelled:true});
   const op=value.operation;if(!op)throw new Error('原宿主操作待核对，请恢复连接');
   say(op.state==='unknown'?'原创建结果未知，业务尚未提交；请核对原创建。':op.state==='creating'?'宿主正在建立聊天，等待真实结果与绑定落盘。':op.delivery?.status==='queued'?'管理消息已排队，等待真实处理结果。':'管理消息交接结果待核对；原操作已保存。',entry);
   await pause();if(!waitingEnabled||ownGeneration!==waitGeneration)throw new Error('当前前台等待已结束，原操作待核对');value=await api(`/api/host/operations/${encodeURIComponent(op.operationId)}`);
  }
  if(value.state==='failed')throw new Error(value.operation?.message??'宿主操作失败，请恢复连接');
  return value;
 }
 async function refreshProjects(){startForeground();const scope=currentScope(),r=await api('/api/host/projects',{operationId:crypto.randomUUID(),workspaceId:getProject()?.id});await waitOperation({state:'pending',...r},scope);await catalog();say('项目列表已从实际宿主刷新，请按名称选择。',scope);}
 async function selectProjectFrom(select,scope){const option=[...select.children].find(o=>o.value===select.value);if(!select.value||!option?.dataset.host)throw new Error('请选择实际本机Codex项目');projectChoices.set(scope.projectId,select.value);await api(base(scope.projectId)+'/project',{host:option.dataset.host,projectId:select.value});await readState(scope.projectId,scope.pageId);say('Codex项目已保存，请返回原功能并单独点击开始。',scope);}
 async function selectProject(){return selectProjectFrom(projects,currentScope());}
 async function manage(id,action,input){startForeground();const scope={projectId:id,pageId:getPage()?.id},result=await api(base(id)+'/'+action,{operationId:crypto.randomUUID(),...input});say(result.state==='bound'?'聊天绑定已保存。':'宿主管理操作已保存；可返回画布，恢复连接时查询原操作。',scope);if(result.operation){rememberOperation(result,scope);watch();}await readState(id,scope.pageId);}
 async function loadCandidates(id,input,box,previousBindingId){
  startForeground();const scope={projectId:id,pageId:getPage()?.id},refreshed=await api(base(id)+'/candidates',{operationId:crypto.randomUUID(),...input});await waitOperation({state:'pending',...refreshed},scope);
  const value=await api(base(id)+`/candidates?role=${input.role}${input.pageId?`&pageId=${encodeURIComponent(input.pageId)}`:''}`);
  const choices=el('select',null,`conversation-${input.role}-choices`);for(const t of value.threads){const o=el('option',t.title);o.value=t.threadId;choices.append(o);}choices.value=value.threads[0]?.threadId??'';
  // 异步读取不插入已离开的工程/页面。
  if(!sameScope(scope))return;
  const target=roles.children[input.role==='planning'?0:1];target.append(choices,button('关联所选聊天',`conversation-${input.role}-associate`,async()=>{if(!choices.value)throw new Error('当前没有可关联聊天，请在Codex核对后刷新');await manage(id,'associate',{...input,threadId:choices.value,...(previousBindingId?{previousBindingId}:{})});}));
  say(value.threads.length?'请选择真实聊天，宿主核对归属后保存关联。':'当前项目没有可关联聊天，可在Codex核对后刷新。',scope);
 }
 async function ensure(context,role){
  const value=await api(base(context.projectId)+'/preflight',{...context,role});
  if(value.ready)return value.binding;
  const message=value.conversationWait?.reason==='project-binding-required'?'请先通过绑定项目完成连接，再返回原功能单独点击开始；原输入与预算保留。':value.message??'请先明确关联或创建界面编辑聊天，再返回原功能单独点击开始；原输入与预算保留。';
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
 function watch(){clearTimeout(timer);const turn=epoch,ownGeneration=waitGeneration;timer=setTimeout(async()=>{
  if(turn!==epoch||root.hidden||!waitingEnabled||ownGeneration!==waitGeneration)return;
  for(const [id,previous]of operations){try{const next=await api(`/api/host/operations/${encodeURIComponent(id)}`);rememberOperation(next,previous.scope);if(JSON.stringify(next)!==JSON.stringify(previous.result))say(next.state==='bound'?'聊天绑定已保存，后续新请求使用当前聊天。':next.state==='completed'?'宿主已确认完成打开聊天。':next.state==='failed'?next.operation.message??'宿主操作失败，请恢复连接并核对原操作。':next.state==='pending-save'?next.operation.message??'原结果已保全，绑定待保存，请核对原操作。':next.state==='unknown'?'原宿主操作待核对，保留原操作与请求。':next.operation?.delivery?.status==='queued'?'管理消息已排队，尚未取得真实结果。':'管理消息交接结果待核对；原操作已保存。',previous.scope);if(['bound','completed','failed'].includes(next.state))operations.delete(id);}catch(e){say(e.message+'；原宿主操作保留。',previous.scope);}}
  if(turn!==epoch||root.hidden||!waitingEnabled||ownGeneration!==waitGeneration)return;await refresh();await checkBinding();await checkChange();watch();
 },1200);}
 return {bridge,request,resume,refresh,render:paint,close(){epoch++;waitGeneration++;waitingEnabled=false;clearTimeout(timer);clearTimeout(waitDeadline);for(const [stop,own] of foregroundActions)if(sameScope(own))stop();root.hidden=true;},async open(){const scope=currentScope();epoch++;root.hidden=false;viewKey='';paint();await refresh();try{await restoreOperations(true);await checkBinding();await checkChange();if(getProject()?.conversationBindings?.codexProject)await catalog();}catch(e){say(e.message,scope);}watch();}};
}
