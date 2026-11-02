// 管理操作与业务请求分开：等待只查询原操作，绑定保存后才提交冻结的业务输入。
export function createConversationWorkbench({root,summary,api,getProject,getPage,onBack,onMetadata=()=>{}}){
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
 const roles=el('div'),details=el('details'),data=el('pre');details.append(el('summary','高级归属与交接记录'),data);
 const cancel=button('取消等待中的业务提交','conversation-cancel-wait',()=>{for(const entry of pending)if(sameScope(entry))entry.cancelled=true;say('已取消等待中的业务提交，原创建记录仍可核对；输入保留。');});
 projects.onchange=()=>{if(getProject())projectChoices.set(getProject().id,projects.value);};
 root.append(heading,scope,status,projectActions,roles,cancel,details);
 const base=id=>`/api/projects/${encodeURIComponent(id)}/conversations`;
 const roleName=role=>role==='planning'?'项目规划聊天':'界面编辑聊天';
 function metadata(id,value){if(getProject()?.id!==id)return;onMetadata(id,value);paint();}
 async function readState(id,pageId){const value=await api(base(id)+`?editorContext=1${pageId?`&pageId=${encodeURIComponent(pageId)}`:''}`);metadata(id,value);return value;}
 async function act(fn){const scope=currentScope();try{await fn();}catch(e){say(e.message+'。工程与输入保留，可返回画布。',scope);}finally{paint();}}
 function paint(){
  const p=getProject(),page=getPage();if(!p)return;
  const value=p.conversationBindings,selected=value?.codexProject;
  const waiting=[...pending].some(sameScope);
  const editing=value?.interfaces?.find(i=>i.pageIds.includes(page?.id))?.editing;
  const label=slot=>slot?.current?.title??(slot?.creations?.some(c=>['creating','unknown'].includes(c.status))?'正在建立或待核对原创建':'首次提交后创建');
  summary.textContent=`Codex项目：${selected?.name??'待选择'} · 规划：${label(value?.planning)} · 当前界面：${label(editing)}${waiting?' · 原请求等待聊天就绪，可在项目与聊天核对':''}`;
  scope.textContent=`作用工程：${p.name} · 当前页面版本：${page?.name??''}。整体视觉稿、分析和整套规划交给项目规划；素材制作、装配和局部修改交回当前界面。`;
  projectLabel.textContent=selected?`已选项目：${selected.name}`:'首次实际提交前请选择Codex项目。';
  status.textContent=messages.get(scopeKey(currentScope()))||'打开、上传和手动编辑保持原工程。首次实际提交时建立对应聊天。';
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
 }
 async function catalog(){const result=await api('/api/host/projects'),p=getProject();const selected=projectChoices.get(p?.id)??p?.conversationBindings?.codexProject?.projectId??'';projects.replaceChildren();const empty=el('option','请选择本机Codex项目');empty.value='';projects.append(empty);for(const p of result.projects.filter(p=>p.projectKind==='local'&&p.hostId&&p.path)){const o=el('option',p.label);o.value=p.projectId;o.dataset.host=p.hostId;projects.append(o);}projects.value=[...projects.children].some(o=>o.value===selected)?selected:'';choiceProject=p?.id;return result;}
 async function waitOperation(result,entry){
  let value=result;
  while(!['bound','completed','failed'].includes(value.state)){
   if(entry?.cancelled)throw Object.assign(new Error('已取消等待中的业务提交，输入保留'),{cancelled:true});
   const op=value.operation;if(!op)throw new Error('原宿主操作待核对，请恢复连接');
   say(op.state==='unknown'?'原创建结果未知，业务尚未提交；请核对原创建。':op.state==='creating'?'宿主正在建立聊天，等待真实结果与绑定落盘。':'宿主管理已排队，等待真实处理结果。',entry);
   await pause();value=await api(`/api/host/operations/${encodeURIComponent(op.operationId)}`);
  }
  if(value.state==='failed')throw new Error(value.operation?.message??'宿主操作失败，请恢复连接');
  return value;
 }
 async function refreshProjects(){const scope=currentScope(),r=await api('/api/host/projects',{operationId:crypto.randomUUID()});await waitOperation({state:'pending',...r},scope);await catalog();say('项目列表已从实际宿主刷新，请按名称选择。',scope);}
 async function selectProject(){const option=[...projects.children].find(o=>o.value===projects.value);if(!projects.value||!option?.dataset.host)throw new Error('请选择实际本机Codex项目');const scope=currentScope();projectChoices.set(scope.projectId,projects.value);await api(base(scope.projectId)+'/project',{host:option.dataset.host,projectId:projects.value});await readState(scope.projectId,scope.pageId);say('Codex项目已保存，等待中的原请求将继续预检。',scope);}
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
 async function ensure(context,role){
  const frozen=structuredClone(context),entry={projectId:frozen.projectId,pageId:frozen.pageId,cancelled:false};pending.add(entry);paint();
  try{
   let value=await readState(frozen.projectId,frozen.pageId);
   while(!value.codexProject){if(entry.cancelled)throw Object.assign(new Error('已取消等待中的业务提交'),{cancelled:true});say('原请求等待选择Codex项目；打开“项目与聊天”按名称选择后自动继续。',entry);await pause();value=await readState(frozen.projectId,frozen.pageId);}
   const slot=role==='planning'?value.planning:value.editing;
   const result=await api(base(frozen.projectId)+'/ensure',{operationId:slot?.creations?.findLast(c=>['creating','unknown'].includes(c.status))?.operationId??crypto.randomUUID(),role,...(frozen.pageId?{pageId:frozen.pageId}:{})});
   await readState(frozen.projectId,frozen.pageId);
   const bound=await waitOperation(result,entry);if(entry.cancelled)throw Object.assign(new Error('已取消等待中的业务提交'),{cancelled:true});
   await readState(frozen.projectId,frozen.pageId);say(`${roleName(role)}已保存绑定；业务进度请在原请求中查看。`,entry);return bound.binding;
  }finally{pending.delete(entry);paint();}
 }
 async function sendBridge(prefix,path,body,beforeSend=()=>{}){
  const frozen=body===undefined?undefined:structuredClone(body),connection=await api(prefix+'/binding');
  if(frozen&&path==='/requests'&&connection.routing==='project-conversations'){
   const bound=await ensure(frozen.context,['/api/planning-codex','/api/visual-codex','/api/suite-codex'].includes(prefix)?'planning':'editing');frozen.targetThreadId=bound.threadId;
  }
  beforeSend();const response=await fetch(prefix+path,{method:frozen===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':connection.sessionToken},body:frozen===undefined?undefined:JSON.stringify(frozen)});
  const value=await response.json();if(!response.ok)throw Object.assign(new Error(value.error),{status:response.status});return value;
 }
 async function bridge(prefix,path,body){
  if(body===undefined||path!=='/requests')return sendBridge(prefix,path,body);
  const job=jobs.find(j=>j.kind==='bridge'&&j.prefix===prefix&&j.body.requestId===body.requestId)??{id:crypto.randomUUID(),kind:'bridge',prefix,path,body:structuredClone(body),phase:'waiting',projectId:body.context.projectId};
  if(job.phase==='sending'&&!inflight.has(job.id))throw new Error('原请求提交结果待核对，请查询原请求；不会重新派发');
  return runJob(job,mark=>sendBridge(prefix,path,job.body,mark));
 }
 async function request(path,body){
  const frozen=body===undefined?undefined:structuredClone(body);
  try{return await api(path,frozen);}catch(e){
   if(!e.conversationWait)throw e;
   const job=jobs.find(j=>j.kind==='application'&&j.path===path&&JSON.stringify(j.body)===JSON.stringify(frozen)&&j.phase==='waiting')??{id:crypto.randomUUID(),kind:'application',path,body:frozen,phase:'waiting',projectId:e.conversationWait.projectId,wait:e.conversationWait};
   return runJob(job,async mark=>{for(;;){await ensure(job.wait,job.wait.role);mark();try{return await api(path,job.body);}catch(error){if(!error.conversationWait)throw error;job.phase='waiting';job.wait=error.conversationWait;persist();}}});
  }
 }
 async function resume(projectId){for(const job of [...jobs])if(job.projectId===projectId&&job.phase==='waiting'&&!inflight.has(job.id)){
  const work=job.kind==='bridge'?bridge(job.prefix,job.path,job.body):runJob(job,async mark=>{await ensure(job.wait,job.wait.role);mark();return api(job.path,job.body);});
  void work.catch(e=>say(e.message,{projectId:job.projectId,pageId:job.body?.context?.pageId??job.wait?.pageId}));
 }}
 async function refresh(){if(!getProject())return;const id=getProject().id,pageId=getPage()?.id;try{await readState(id,pageId);}catch(e){say(e.message,{projectId:id,pageId});}}
 function watch(){clearTimeout(timer);const turn=epoch;timer=setTimeout(async()=>{
  if(turn!==epoch||root.hidden)return;
  for(const [id,previous]of operations){try{const next=await api(`/api/host/operations/${encodeURIComponent(id)}`);operations.set(id,{...previous,result:next});if(JSON.stringify(next)!==JSON.stringify(previous.result))say(next.state==='bound'?'聊天绑定已保存，后续新请求使用当前聊天。':next.state==='completed'?'宿主已确认完成打开聊天。':next.state==='failed'?next.operation.message??'宿主操作失败，请恢复连接并核对原操作。':next.state==='unknown'?'原宿主操作待核对，保留原操作与请求。':'宿主仍在处理管理操作，请等待真实结果。',previous.scope);if(['bound','completed','failed'].includes(next.state))operations.delete(id);}catch(e){say(e.message+'；原宿主操作保留。',previous.scope);}}
  if(turn!==epoch||root.hidden)return;await refresh();watch();
 },1200);}
 return {bridge,request,resume,refresh,render:paint,close(){epoch++;clearTimeout(timer);root.hidden=true;},async open(){const scope=currentScope();epoch++;root.hidden=false;viewKey='';paint();await refresh();try{await catalog();}catch(e){say(e.message,scope);}watch();}};
}
