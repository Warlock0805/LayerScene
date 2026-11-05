// 连接准备与业务请求分开，首次绑定后由用户单独开始。
export function createConversationWorkbench({root,summary,api,getProject,getPage,onBack,onMetadata=()=>{},isActive=()=>true}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const button=(text,id,action)=>{const n=el('button',text,id);n.type='button';n.onclick=()=>act(action);return n;};
 const pause=()=>new Promise(resolve=>setTimeout(resolve,700));
 const pending=new Set(),inflight=new Map(),operations=new Map(),messages=new Map(),projectChoices=new Map();let viewKey='',epoch=0,timer=null,choiceProject=null;
 const currentScope=()=>({projectId:getProject()?.id,pageId:getPage()?.id});
 const scopeKey=value=>JSON.stringify([value.projectId,value.pageId]);
 const sameScope=value=>scopeKey(value)===scopeKey(currentScope());
 const say=(text,scope=currentScope())=>{messages.set(scopeKey(scope),text);paint();};
 const storageKey='layerscene-conversation-waiting';let jobs=[];
 try{jobs=JSON.parse(sessionStorage.getItem(storageKey)??'[]');if(!Array.isArray(jobs))jobs=[];}catch{}
 const persist=()=>sessionStorage.setItem(storageKey,JSON.stringify(jobs));
 async function runJob(job,action){
  if(inflight.has(job.id))return inflight.get(job.id);
  if(!jobs.some(j=>j.id===job.id)){jobs.push(job);persist();}
  const promise=(async()=>{try{const value=await action(()=>{job.phase='sending';persist();});jobs=jobs.filter(j=>j.id!==job.id);persist();return value;}catch(e){if(e.cancelled){jobs=jobs.filter(j=>j.id!==job.id);persist();}throw e;}finally{inflight.delete(job.id);}})();
  inflight.set(job.id,promise);return promise;
 }
 const heading=el('div');heading.className='planning-heading';heading.append(el('h2','项目与聊天'),button('返回画布','conversation-back',onBack));
 const scope=el('p',null,'conversation-scope'),status=el('p',null,'conversation-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const projectLabel=el('p',null,'conversation-project'),projects=el('select',null,'conversation-projects');
 const projectActions=el('section');projectActions.className='card';projectActions.append(el('h3','Codex项目'),projectLabel,projects,button('刷新项目列表','conversation-refresh-projects',refreshProjects),button('选择此项目','conversation-select-project',selectProject),el('p','可先在Codex建立本机项目，再刷新选择。项目名称用于展示，实际归属由宿主核对。'));
 const bindingSection=el('section'),bindingStatus=el('p',null,'conversation-binding-status');let bindingConfirmedFor=null;
 bindingSection.className='card';bindingStatus.setAttribute('role','status');bindingStatus.setAttribute('aria-live','polite');
 const bindButton=button('绑定项目','conversation-bind-project',async()=>{
  const id=getProject()?.id;if(!id)return;
  if(bindingConfirmedFor!==id){bindingConfirmedFor=id;bindingStatus.textContent='尚未绑定聊天。再次点击后将打开Codex并填入连接说明，请在Codex选择项目后手动发送。';return;}
  const value=await api(`/api/projects/${id}/manual-binding/begin`,{confirmed:true});acceptBinding(id,value);
 });
 function acceptBinding(id,value){
  if(getProject()?.id!==id)return;onMetadata(id,value);
  if(!value.operation&&bindingConfirmedFor===id&&!value.bound)return;
  const labels={opening:'正在请求打开', 'awaiting-return':'等待手动发送与回写', 'open-failed':'打开失败', 'open-unknown':'打开结果未知', 'identity-unavailable':'身份核验不可用', 'identity-rejected':'身份核验未通过', 'pending-save':'原结果待保存', bound:'绑定已保存', cancelled:'已停止', expired:'已过期', rejected:'原结果待核对'};
  bindingStatus.textContent=(value.operation?.expired&&!value.bound?'连接单已过期，请停止原单后重新明确绑定。':value.operation?.message??value.message)+(value.operation?` · ${labels[value.operation.state]??'待核对'}`:'');if(value.bound)bindingStatus.textContent+=' 返回原功能后请单独点击开始。';
 }
 async function checkBinding(){const id=getProject()?.id;if(id)acceptBinding(id,await api(`/api/projects/${id}/manual-binding`));}
 bindingSection.append(el('h3','工程项目绑定'),el('p','在Codex选择项目并手动发送连接说明；核验并保存后返回原功能，输入与预算保留。'),bindButton,bindingStatus,button('核对原连接单','conversation-binding-check',checkBinding),button('保存原绑定结果','conversation-binding-save',async()=>{const id=getProject()?.id;acceptBinding(id,await api(`/api/projects/${id}/manual-binding/retry`,{}));}),button('停止本连接单','conversation-binding-cancel',async()=>{const id=getProject()?.id;acceptBinding(id,await api(`/api/projects/${id}/manual-binding/cancel`,{}));bindingConfirmedFor=null;}));
 const changeSection=el('section'),changeStatus=el('p',null,'conversation-change-status'),changeImpact=el('pre',null,'conversation-change-impact');let changeConfirmedFor=null,changePreview=null,changeProject=null;
 changeSection.className='card';changeStatus.setAttribute('role','status');changeStatus.setAttribute('aria-live','polite');
 const changeButton=button('更换Codex项目','conversation-change-project',async()=>{
  const id=getProject()?.id;if(!id)return;
  if(changeConfirmedFor!==id){changeConfirmedFor=id;changeStatus.textContent='再次点击后将打开Codex并填入连接说明，请选择目标项目后手动发送。候选核验完成后再核对影响并确认更换。';return;}
  acceptChange(id,await api(`/api/projects/${id}/manual-binding/begin`,{confirmed:true,kind:'project-change'}));
 });
 function acceptChange(id,value){
  if(getProject()?.id!==id)return;onMetadata(id,value);
  if(value.operation?.kind!=='project-change')return;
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
 const roles=el('div'),details=el('details'),data=el('pre');details.append(el('summary','高级归属与交接记录'),data);
 const cancel=button('取消等待中的业务提交','conversation-cancel-wait',()=>{for(const entry of pending)if(sameScope(entry))entry.cancelled=true;say('已取消等待中的业务提交，原创建记录仍可核对；输入保留。');});
 projects.onchange=()=>{if(getProject())projectChoices.set(getProject().id,projects.value);};
 root.append(heading,scope,status,bindingSection,changeSection,projectActions,roles,cancel,details);
 const projectPrompt=el('div',null,'codex-project-required'),promptCard=el('section'),promptTitle=el('h2','先选择 Codex 项目','codex-project-title'),promptScope=el('p'),createHelp=el('p','请前往 Codex 客户端创建本机项目，完成后回到这里刷新列表；也可以直接选择已有项目。','codex-project-create-help'),promptOptions=el('select',null,'codex-project-options'),promptStatus=el('p',null,'codex-project-status'),promptRefresh=el('button','刷新项目列表','codex-project-refresh'),promptContinue=el('button','选择项目并继续','codex-project-continue'),promptCancel=el('button','取消本次提交','codex-project-cancel');
 projectPrompt.className='resource-purge-overlay';projectPrompt.hidden=true;projectPrompt.setAttribute('role','dialog');projectPrompt.setAttribute('aria-modal','true');projectPrompt.setAttribute('aria-labelledby',promptTitle.id);promptCard.className='card';promptStatus.setAttribute('role','status');promptStatus.setAttribute('aria-live','polite');const promptLabel=el('label','已有 Codex 项目');promptLabel.append(promptOptions);promptCard.append(promptTitle,promptScope,createHelp,promptRefresh,promptLabel,promptStatus,el('p','选择并保存项目后继续刚才的操作，原输入与已确认预算保留。'),promptContinue,promptCancel);projectPrompt.append(promptCard);document.body.append(projectPrompt);
 let promptState=null;
 function closeProjectPrompt(restore=true){const own=promptState;if(!own)return;own.cancelled=true;promptState=null;projectPrompt.hidden=true;for(const [node,inert]of own.inert)node.inert=inert;if(restore&&sameScope(own.scope)&&isActive()){const visible=n=>{if(!n?.isConnected||n.disabled)return false;for(let p=n;p;p=p.parentElement)if(p.hidden||p.inert||p.tagName==='DETAILS'&&!p.open&&n!==p.querySelector('summary'))return false;return true;};[own.returnFocus,document.querySelector('#codex-instruction'),document.querySelector('#reference-button'),document.querySelector('#conversation-button')].find(visible)?.focus();}}
 function updateProjectPrompt(){if(!promptState)return;promptOptions.disabled=promptRefresh.disabled=promptState.busy;promptContinue.disabled=promptState.busy||!promptOptions.value;}
 async function promptAction(fn){const own=promptState;if(!own||own.busy)return;own.busy=true;updateProjectPrompt();try{await fn(own);}catch(e){if(promptState===own&&!e.cancelled)promptStatus.textContent=e.message+'。原输入保留，可刷新列表或取消本次提交。';}finally{if(promptState===own){own.busy=false;updateProjectPrompt();}}}
 async function promptCatalog(own,refresh=false){if(refresh){const r=await api('/api/host/projects',{operationId:crypto.randomUUID()});await waitOperation({state:'pending',...r},own);}const value=await api('/api/host/projects');if(promptState!==own||!sameScope(own.scope))return;const selected=promptOptions.value||projectChoices.get(own.projectId)||'';promptOptions.replaceChildren();const empty=el('option','请选择已有的本机 Codex 项目');empty.value='';promptOptions.append(empty);for(const p of value.projects.filter(p=>p.projectKind==='local'&&p.hostId&&p.path)){const option=el('option',p.label);option.value=p.projectId;option.dataset.host=p.hostId;promptOptions.append(option);}promptOptions.value=[...promptOptions.children].some(o=>o.value===selected)?selected:'';promptStatus.textContent=promptOptions.children.length>1?'请选择项目，然后继续原操作。':'还没有可选的本机项目。请在 Codex 客户端创建后刷新列表。';}
 function syncProjectPrompt(){const p=getProject(),entry=[...pending].find(e=>e.projectId===p?.id&&e.needsProject&&!e.cancelled&&sameScope(e.origin));if(!p||!isActive()||p.conversationBindings?.codexProject||!entry){closeProjectPrompt();return;}if(promptState&&sameScope(promptState.scope))return;closeProjectPrompt(false);promptState={projectId:p.id,pageId:entry.pageId,scope:currentScope(),returnFocus:document.activeElement,cancelled:false,busy:false,inert:new Map([...document.body.children].filter(n=>n!==projectPrompt).map(n=>[n,n.inert]))};promptScope.textContent=`工程“${p.name}”的这次操作需要提交到 Codex，请先选择对应项目。`;promptOptions.replaceChildren();promptOptions.value='';promptStatus.textContent='正在读取已有项目…';projectPrompt.hidden=false;for(const node of promptState.inert.keys())node.inert=true;promptCancel.focus();void promptAction(own=>promptCatalog(own));}
 promptOptions.onchange=()=>updateProjectPrompt();promptRefresh.onclick=()=>promptAction(own=>promptCatalog(own,true));promptContinue.onclick=()=>promptAction(own=>selectProjectFrom(promptOptions,{projectId:own.projectId,pageId:own.pageId}));promptCancel.onclick=()=>{const own=promptState;if(!own)return;for(const entry of pending)if(sameScope(entry.origin)&&entry.needsProject)entry.cancelled=true;closeProjectPrompt();say('已取消本次业务提交，原输入与已确认预算保留。',own.scope);};
 projectPrompt.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();promptCancel.onclick();}else if(event.key==='Tab'){const controls=[promptRefresh,promptOptions,promptContinue,promptCancel].filter(n=>!n.disabled),first=controls[0],last=controls.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}};
 const base=id=>`/api/projects/${encodeURIComponent(id)}/conversations`;
 const roleName=role=>role==='planning'?'项目规划聊天':'界面编辑聊天';
 function metadata(id,value){if(getProject()?.id!==id)return;onMetadata(id,value);paint();}
 async function readState(id,pageId){const value=await api(base(id)+`?editorContext=1${pageId?`&pageId=${encodeURIComponent(pageId)}`:''}`);metadata(id,value);return value;}
 async function act(fn){const scope=currentScope();try{await fn();}catch(e){say(e.message+'。工程与输入保留，可返回画布。',scope);}finally{paint();}}
 function paint(){
  const p=getProject(),page=getPage();if(!p){closeProjectPrompt(false);return;}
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
    box.append(el('h3',roleName(role)),el('p',current?`${current.title} · 已保存绑定${creation?' · 接续待核对':''}`:creation?'正在建立或待核对原创建；业务等待绑定保存':'尚未建立，首次提交后创建'));
    const input={role,...(role==='editing'?{pageId:page.id}:{})},id=p.id;
    if(current){box.append(button('打开聊天',`conversation-${role}-open`,()=>manage(id,'open',input)),button('明确建立接续聊天',`conversation-${role}-continue`,async()=>{if(!confirm(`为“${current.title}”建立同项目接续聊天？成功保存后新请求使用接续，原请求继续原聊天。`))return;await manage(id,'continue',{...input,previousBindingId:current.id});}));}
    box.append(button('恢复连接并核对原操作',`conversation-${role}-recover`,async()=>{const value=await readState(id,page.id),latest=role==='planning'?value.planning:value.editing;for(const c of latest?.creations??[])if(['creating','unknown'].includes(c.status))await api(`/api/host/operations/${encodeURIComponent(c.operationId)}`);await readState(id,page.id);say('已查询原连接和创建记录，原请求未重新派发。',{projectId:id,pageId:page.id});}),button('刷新可关联聊天',`conversation-${role}-candidates`,()=>loadCandidates(id,input,box,current?.id)));
    if(creation)box.append(button('核对原创建',`conversation-${role}-reconcile`,()=>manage(id,'reconcile',{...input,creationOperationId:creation.operationId})));
    roles.append(box);
   }
  }
  data.textContent=JSON.stringify({projectId:p.id,pageId:page?.id,conversationBindings:value},null,2);
  syncProjectPrompt();
 }
 async function catalog(){const result=await api('/api/host/projects'),p=getProject();const selected=projectChoices.get(p?.id)??p?.conversationBindings?.codexProject?.projectId??'';projects.replaceChildren();const empty=el('option','请选择本机Codex项目');empty.value='';projects.append(empty);for(const p of result.projects.filter(p=>p.projectKind==='local'&&p.hostId&&p.path)){const o=el('option',p.label);o.value=p.projectId;o.dataset.host=p.hostId;projects.append(o);}projects.value=[...projects.children].some(o=>o.value===selected)?selected:'';choiceProject=p?.id;return result;}
 async function waitOperation(result,entry){
  let value=result;
  while(!['bound','completed','failed'].includes(value.state)){
   if(entry?.cancelled)throw Object.assign(new Error('已取消等待中的业务提交，输入保留'),{cancelled:true});
   const op=value.operation;if(!op)throw new Error('原宿主操作待核对，请恢复连接');
   say(op.state==='unknown'?'原创建结果未知，业务尚未提交；请核对原创建。':op.state==='creating'?'宿主正在建立聊天，等待真实结果与绑定落盘。':'宿主管理已排队，等待真实处理结果。',entry);
   if(entry===promptState)promptStatus.textContent=messages.get(scopeKey(entry))??'正在刷新项目列表…';await pause();value=await api(`/api/host/operations/${encodeURIComponent(op.operationId)}`);
  }
  if(value.state==='failed')throw new Error(value.operation?.message??'宿主操作失败，请恢复连接');
  return value;
 }
 async function refreshProjects(){const scope=currentScope(),r=await api('/api/host/projects',{operationId:crypto.randomUUID()});await waitOperation({state:'pending',...r},scope);await catalog();say('项目列表已从实际宿主刷新，请按名称选择。',scope);}
 async function selectProjectFrom(select,scope){const option=[...select.children].find(o=>o.value===select.value);if(!select.value||!option?.dataset.host)throw new Error('请选择实际本机Codex项目');projectChoices.set(scope.projectId,select.value);await api(base(scope.projectId)+'/project',{host:option.dataset.host,projectId:select.value});await readState(scope.projectId,scope.pageId);say('Codex项目已保存，等待中的原请求将继续预检。',scope);}
 async function selectProject(){return selectProjectFrom(projects,currentScope());}
 async function manage(id,action,input){const scope={projectId:id,pageId:getPage()?.id},result=await api(base(id)+'/'+action,{operationId:crypto.randomUUID(),...input});say(result.state==='bound'?'聊天绑定已保存。':'宿主管理操作已保存；可返回画布，恢复连接时查询原操作。',scope);if(result.operation){operations.set(result.operation.operationId,{result,scope});watch();}await readState(id,scope.pageId);}
 async function loadCandidates(id,input,box,previousBindingId){
  const scope={projectId:id,pageId:getPage()?.id},refreshed=await api(base(id)+'/candidates',{operationId:crypto.randomUUID(),...input});await waitOperation({state:'pending',...refreshed},scope);
  const value=await api(base(id)+`/candidates?role=${input.role}${input.pageId?`&pageId=${encodeURIComponent(input.pageId)}`:''}`);
  const choices=el('select',null,`conversation-${input.role}-choices`);for(const t of value.threads){const o=el('option',t.title);o.value=t.threadId;choices.append(o);}choices.value=value.threads[0]?.threadId??'';
  // 异步读取不插入已离开的工程/页面。
  if(!sameScope(scope))return;
  const target=roles.children[input.role==='planning'?0:1];target.append(choices,button('关联所选聊天',`conversation-${input.role}-associate`,async()=>{if(!choices.value)throw new Error('当前没有可关联聊天，请在Codex核对后刷新');await manage(id,'associate',{...input,threadId:choices.value,...(previousBindingId?{previousBindingId}:{})});}));
  say(value.threads.length?'请选择真实聊天，宿主核对归属后保存关联。':'当前项目没有可关联聊天，可在Codex核对后刷新。',scope);
 }
 async function ensure(context,role,origin={projectId:context.projectId,pageId:context.pageId??getPage()?.id}){
  const frozen=structuredClone(context),entry={projectId:frozen.projectId,pageId:frozen.pageId,origin:structuredClone(origin),cancelled:false};pending.add(entry);paint();
  try{
   let value=await readState(frozen.projectId,frozen.pageId);
   if(!value.codexProject){say('请从顶部“绑定项目”完成连接，返回原功能后单独点击开始。原输入与预算保留。',entry);throw Object.assign(new Error('请先绑定项目，完成后单独点击开始；原输入与预算保留'),{cancelled:true,preparationRequired:true});}
   while(!value.codexProject){if(entry.cancelled)throw Object.assign(new Error('已取消等待中的业务提交'),{cancelled:true});entry.needsProject=true;say('原请求等待选择Codex项目，请在弹窗中选择已有项目，或在客户端创建后刷新。',entry);await pause();value=await readState(frozen.projectId,frozen.pageId);}
   if(entry.cancelled)throw Object.assign(new Error('已取消等待中的业务提交'),{cancelled:true});entry.needsProject=false;paint();
   const slot=role==='planning'?value.planning:value.editing;
   const result=await api(base(frozen.projectId)+'/ensure',{operationId:slot?.creations?.findLast(c=>['creating','unknown'].includes(c.status))?.operationId??crypto.randomUUID(),role,...(frozen.pageId?{pageId:frozen.pageId}:{})});
   await readState(frozen.projectId,frozen.pageId);
   const bound=await waitOperation(result,entry);if(entry.cancelled)throw Object.assign(new Error('已取消等待中的业务提交'),{cancelled:true});
   await readState(frozen.projectId,frozen.pageId);say(`${roleName(role)}已保存绑定；业务进度请在原请求中查看。`,entry);return bound.binding;
  }finally{pending.delete(entry);paint();}
 }
 async function sendBridge(prefix,path,body,beforeSend=()=>{},origin){
  const frozen=body===undefined?undefined:structuredClone(body),connection=await api(prefix+'/binding');
  if(frozen&&path==='/requests'&&connection.routing==='project-conversations'){
   const bound=await ensure(frozen.context,['/api/planning-codex','/api/visual-codex','/api/suite-codex'].includes(prefix)?'planning':'editing',origin);frozen.targetThreadId=bound.threadId;
  }
  beforeSend();const response=await fetch(prefix+path,{method:frozen===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':connection.sessionToken},body:frozen===undefined?undefined:JSON.stringify(frozen)});
  const value=await response.json();if(!response.ok)throw Object.assign(new Error(value.error),{status:response.status});return value;
 }
 async function bridge(prefix,path,body){
  if(body===undefined||path!=='/requests')return sendBridge(prefix,path,body);
  const job=jobs.find(j=>j.kind==='bridge'&&j.prefix===prefix&&j.body.requestId===body.requestId)??{id:crypto.randomUUID(),kind:'bridge',prefix,path,body:structuredClone(body),phase:'waiting',projectId:body.context.projectId,origin:currentScope()};
  if(job.phase==='sending'&&!inflight.has(job.id))throw new Error('原请求提交结果待核对，请查询原请求；不会重新派发');
  return runJob(job,mark=>sendBridge(prefix,path,job.body,mark,job.origin));
 }
 async function request(path,body){
  const frozen=body===undefined?undefined:structuredClone(body),origin=currentScope();
  try{return await api(path,frozen);}catch(e){
   if(!e.conversationWait)throw e;
   const job=jobs.find(j=>j.kind==='application'&&j.path===path&&JSON.stringify(j.body)===JSON.stringify(frozen)&&j.phase==='waiting')??{id:crypto.randomUUID(),kind:'application',path,body:frozen,phase:'waiting',projectId:e.conversationWait.projectId,wait:e.conversationWait,origin};
   return runJob(job,async mark=>{for(;;){await ensure(job.wait,job.wait.role,job.origin);mark();try{return await api(path,job.body);}catch(error){if(!error.conversationWait)throw error;job.phase='waiting';job.wait=error.conversationWait;persist();}}});
  }
 }
 async function resume(projectId){for(const job of [...jobs])if(job.projectId===projectId&&job.phase==='waiting'&&!inflight.has(job.id)){
  const work=job.kind==='bridge'?bridge(job.prefix,job.path,job.body):runJob(job,async mark=>{await ensure(job.wait,job.wait.role,job.origin);mark();return api(job.path,job.body);});
  void work.catch(e=>say(e.message,{projectId:job.projectId,pageId:job.body?.context?.pageId??job.wait?.pageId}));
 }}
 async function refresh(){if(!getProject())return;const id=getProject().id,pageId=getPage()?.id;try{await readState(id,pageId);}catch(e){say(e.message,{projectId:id,pageId});}}
 function watch(){clearTimeout(timer);const turn=epoch;timer=setTimeout(async()=>{
  if(turn!==epoch||root.hidden)return;
  for(const [id,previous]of operations){try{const next=await api(`/api/host/operations/${encodeURIComponent(id)}`);operations.set(id,{...previous,result:next});if(JSON.stringify(next)!==JSON.stringify(previous.result))say(next.state==='bound'?'聊天绑定已保存，后续新请求使用当前聊天。':next.state==='completed'?'宿主已确认完成打开聊天。':next.state==='failed'?next.operation.message??'宿主操作失败，请恢复连接并核对原操作。':next.state==='unknown'?'原宿主操作待核对，保留原操作与请求。':'宿主仍在处理管理操作，请等待真实结果。',previous.scope);if(['bound','completed','failed'].includes(next.state))operations.delete(id);}catch(e){say(e.message+'；原宿主操作保留。',previous.scope);}}
  if(turn!==epoch||root.hidden)return;await refresh();await checkBinding();await checkChange();watch();
 },1200);}
 return {bridge,request,resume,refresh,render:paint,close(){epoch++;clearTimeout(timer);root.hidden=true;},async open(){const scope=currentScope();epoch++;root.hidden=false;viewKey='';paint();await refresh();try{await checkBinding();await checkChange();if(getProject()?.conversationBindings?.codexProject)await catalog();}catch(e){say(e.message,scope);}watch();}};
}
