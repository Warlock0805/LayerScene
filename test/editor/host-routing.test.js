import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, rename, mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEditorServer } from '../../src/editor/server.js';
import { ProjectService } from '../../src/editor/project-service.js';
import { startTestServer } from '../../test-support/test-server.js';
import { createQueueTransport } from '../../src/bridge/queue-transport.js';

const control='01a18b5e-80fa-7bb1-8a3f-2d5ebe268797', thread='00000000-0000-0000-0000-000000000031';
async function fixture(t,root,transportFactory){
 root??=await mkdtemp(join(tmpdir(),'ls-host-routing-'));
 const service=new ProjectService(root),envelopes=[];
 const transport=transportFactory?transportFactory(root):{async submit(e){envelopes.push(e);return {receipt:'queued'};}};
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{routing:true,controlThreadId:control,transport}}));
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,value,headers={})=>{const r=await fetch(origin+path,{method:value===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:value===undefined?undefined:JSON.stringify(value)});return {status:r.status,value:await r.json()};};
 const stop=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
 t.after(async()=>{await stop();await rm(root,{recursive:true,force:true});});
 return {root,service,envelopes,call,stop,origin};
}
async function claimed(f,e){
 const result=await f.call(e.management.url+'/claim',{inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 assert.equal(result.status,200);return result.value;
}
async function result(f,e,c,result,status='completed'){
 return f.call(e.management.url+'/result',{claimId:c.claimId,inputDigest:e.management.inputDigest,status,result},{authorization:`Bearer ${e.management.token}`});
}
async function selected(f){
 const p=(await f.call('/api/projects',{name:'奖励',width:512,height:512})).value;
 const refresh=await f.call('/api/host/projects',{operationId:'list-projects'});
 assert.equal(refresh.status,202);
 const e=f.envelopes[0],c=await claimed(f,e);
 assert.equal(e.context.kind,'host-operation');assert.equal(e.targetThreadId,control);
 assert.equal((await result(f,e,c,{projects:[{projectId:'real-project',hostId:'local',projectKind:'local',label:'游戏UI',path:'E:\\LayerScene'}]})).status,200);
 assert.equal((await f.call(`/api/projects/${p.id}/conversations/project`,{host:'local',projectId:'real-project'})).status,200);
 return p;
}
async function created(f,p,role,threadId=thread,pageId=p.pages[0].id){
 const pending=await f.call(`/api/projects/${p.id}/conversations/ensure`,{operationId:`${p.id}-${role}-${threadId}`,role,pageId});
 assert.equal(pending.status,200);
 const e=f.envelopes.at(-1),c=await claimed(f,e);
 assert.equal((await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`})).value.execute,true);
 const r=await result(f,e,c,{thread:{threadId,hostId:'local',projectId:'real-project',title:'奖励编辑',role,workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId,hostId:'local'}});
 assert.equal(r.status,200);return r.value.binding;
}

test('宿主项目来自认证结果，网页令牌不能伪造结果，首次创建许可持久且仅领取一次',async t=>{
 const f=await fixture(t),p=await selected(f),path=`/api/projects/${p.id}/conversations/ensure`;
 const both=await Promise.all(['first','second'].map(operationId=>f.call(path,{operationId,role:'editing',pageId:p.pages[0].id})));
 assert.equal(both[0].value.operation.operationId,both[1].value.operation.operationId);
 assert.equal(f.envelopes.length,2);
 const e=f.envelopes[1];
 assert.equal((await f.call(e.management.url+'/result',{status:'completed'})).status,403);
 const c=await claimed(f,e);
 const begin=()=>f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 assert.equal((await begin()).value.execute,true);assert.equal((await begin()).value.execute,false);
 assert.equal((await f.call(path,{operationId:'after-unknown',role:'editing',pageId:p.pages[0].id})).value.state,'unknown');
 assert.equal(f.envelopes.length,2);
 const body={thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'奖励编辑',role:'editing',workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId:thread,hostId:'local'}};
 const bound=await result(f,e,c,body);
 assert.equal(bound.status,200);assert.equal(bound.value.state,'bound');
 assert.equal((await f.call(path,{operationId:'reuse',role:'editing',pageId:p.pages[0].id})).value.binding.threadId,thread);
 const state=(await f.call(`/api/projects/${p.id}/conversations?pageId=${p.pages[0].id}`)).value;
 assert.equal(state.editing.creations.length,1);assert.equal(state.planning.current,null);
});

test('对象业务从持续界面解析聊天，换绑及服务重开后原回写仍按原目标认证',async t=>{
 const f=await fixture(t),p=await selected(f),binding=await created(f,p,'editing');
 const b=(await f.call('/api/codex/binding')).value;
 assert.equal(b.targetThreadId,null);
 const text=(await f.call(`/api/projects/${p.id}/text`,{pageId:p.pages[0].id,content:'购买'})).value;
 const request={requestId:'edit-old',targetThreadId:null,text:'修改购买文案',context:{projectId:p.id,pageId:p.pages[0].id,instanceId:text.pages[0].instances[0].id,inputRevision:text.revision,targetSnapshot:text.pages[0].instances[0]}};
 assert.equal((await f.call('/api/codex/requests',request,{'x-layerscene-session':b.sessionToken})).status,202);
 await new Promise(r=>setImmediate(r));
 const e=f.envelopes.at(-1);assert.equal(e.targetThreadId,thread);
 const newer='00000000-0000-0000-0000-000000000032';
 await f.call(`/api/projects/${p.id}/conversations/associate`,{operationId:'new-edit-chat',role:'editing',pageId:p.pages[0].id,threadId:newer,previousBindingId:binding.id});
 const ae=f.envelopes.at(-1),ac=await claimed(f,ae);
 assert.equal((await result(f,ae,ac,{thread:{threadId:newer,hostId:'local',projectId:'real-project',title:'继续编辑',role:'editing',workspaceId:p.id,interfaceId:ac.request.interfaceId},evidence:{tool:'list_threads',environment:'local'}})).status,200);
 const event={requestId:e.requestId,targetThreadId:thread,status:'completed',response:'候选已完成',source:{host:'local',interface:'controlled host',responseId:'actual-1'},result:{projectId:p.id,pageId:e.context.pageId,instanceId:e.context.instanceId,inputRevision:e.context.inputRevision,targetVersion:e.context.targetVersion,commands:[{type:'updateText',changes:{content:'立即购买'}}]}};
 const cold=await fixture(t,f.root);await cold.service.open(p.id);
 const cb=await cold.call(`/api/codex/callback/${e.requestId}`,event,{authorization:`Bearer ${e.callback.token}`});
 assert.equal(cb.status,200);assert.equal(cb.value.application.status,'candidate');
 assert.equal(cb.value.targetThreadId,thread);assert.equal(cb.value.conversation.bindingGeneration,binding.id);
 const after=(await cold.call('/api/codex/binding')).value;
 const duplicate=await cold.call('/api/codex/requests',request,{'x-layerscene-session':after.sessionToken});
 assert.equal(duplicate.status,200);assert.equal(duplicate.value.targetThreadId,thread);assert.equal(cold.envelopes.length,0);
});

test('聊天候选限定已选项目，两个工程并发关联同一聊天仅一方绑定',async t=>{
 const f=await fixture(t),p=await selected(f),other=(await f.call('/api/projects',{name:'第二工程',width:512,height:512})).value;
 await f.call(`/api/projects/${other.id}/conversations/project`,{host:'local',projectId:'real-project'});
 const path=`/api/projects/${p.id}/conversations/candidates`;
 assert.equal((await f.call(path,{operationId:'candidate-list',role:'planning'})).status,202);
 const le=f.envelopes.at(-1),lc=await claimed(f,le);
 assert.equal((await result(f,le,lc,{threads:[{threadId:thread,hostId:'local',projectId:'real-project',title:'规划'},{threadId:'00000000-0000-0000-0000-000000000099',hostId:'local',projectId:'other-project',title:'其他项目'}]})).status,200);
 const list=(await f.call(path+'?role=planning')).value;
 assert.deepEqual(list.threads.map(t=>t.threadId),[thread]);
 const attempts=[];
 for(const project of [p,other]){
  const r=await f.call(`/api/projects/${project.id}/conversations/associate`,{operationId:`associate-${project.id}`,role:'planning',threadId:thread});assert.equal(r.status,200);
  const e=f.envelopes.at(-1),c=await claimed(f,e);attempts.push({project,e,c});
 }
 const results=await Promise.all(attempts.map(({project,e,c})=>result(f,e,c,{thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'规划',role:'planning',workspaceId:project.id,interfaceId:null},evidence:{tool:'list_threads',environment:'local'}})));
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.equal((await f.call(`/api/projects/${other.id}/conversations/candidates?role=planning`)).value.threads.length,0);
});

test('创建结果未知冷重开只核对原创建，凭真实项目与初始化登记恢复同一聊天',async t=>{
 const f=await fixture(t),p=await selected(f),path=`/api/projects/${p.id}/conversations`;
 await f.call(path+'/ensure',{operationId:'original-create',role:'planning'});
 const e=f.envelopes.at(-1),c=await claimed(f,e);
 await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 await result(f,e,c,{clientThreadId:'pending-client'},'unknown');
 const cold=await fixture(t,f.root);await cold.service.open(p.id);
 assert.equal((await cold.call(path+'/ensure',{operationId:'do-not-recreate',role:'planning'})).value.state,'unknown');
 assert.equal(cold.envelopes.length,0);
 const pending=await cold.call(path+'/reconcile',{operationId:'check-original',creationOperationId:'original-create',role:'planning'});
 assert.equal(pending.status,200);
 const re=cold.envelopes.at(-1),rc=await claimed(cold,re);
 assert.equal(rc.request.kind,'threads.reconcile');
 assert.equal((await cold.call(re.management.url+'/begin-create',{claimId:rc.claimId,inputDigest:re.management.inputDigest},{authorization:`Bearer ${re.management.token}`})).status,409);
 assert.equal((await result(cold,re,rc,{thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'规划',role:'planning',workspaceId:p.id,interfaceId:null},evidence:{tool:'list_threads',environment:'local',originalOperationId:'original-create',registration:{operationId:'original-create',workspaceId:p.id,role:'planning',interfaceId:null},projectContext:{threadId:thread,projectId:'real-project',hostId:'local'}}})).value.state,'bound');
 assert.equal((await cold.call(path)).value.planning.current.threadId,thread);
 assert.equal(cold.envelopes.length,1);
});

test('完整MCP创建返回在绑定保存中断后冷恢复，clientThreadId不能充当正式聊天',async t=>{
 const f=await fixture(t),p=await selected(f),path=`/api/projects/${p.id}/conversations`;
 await f.call(path+'/ensure',{operationId:'save-interrupted',role:'editing',pageId:p.pages[0].id});
 const e=f.envelopes.at(-1),c=await claimed(f,e);
 await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
 const threadResult={thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'奖励编辑',role:'editing',workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'create_thread',environment:'local'},toolResult:{content:[{type:'text',text:JSON.stringify({clientThreadId:'pending-client'})}]}};
 assert.equal((await result(f,e,c,threadResult)).status,409);
 const actual={...threadResult,toolResult:{content:[{type:'text',text:JSON.stringify({threadId:thread,hostId:'local'})}]}};
 const target=join(f.service.directory(p.id),'project.json'),held=target+'.held';
 await rename(target,held);await mkdir(target);
 try{
  assert.equal((await result(f,e,c,actual)).status,500);
  assert.equal((await f.call(path+'/ensure',{operationId:'do-not-dispatch',role:'editing',pageId:p.pages[0].id})).status,500);
  assert.equal(f.envelopes.length,2);
 }finally{await rm(target,{recursive:true});await rename(held,target);}
 const cold=await fixture(t,f.root);await cold.service.open(p.id);
 const recovered=await cold.call(e.management.url);
 assert.equal(recovered.status,200);assert.equal(recovered.value.state,'bound');assert.equal(recovered.value.binding.threadId,thread);
 assert.equal(cold.envelopes.length,0);
});

test('五类入口按固定角色等待绑定，打开与手动编辑不建聊，等待不创建业务任务或消费预算',async t=>{
 const f=await fixture(t),p=await selected(f),pageId=p.pages[0].id;
 const entries=[['codex','editing'],['planning-codex','planning'],['visual-codex','planning'],['suite-codex','planning'],['component-codex','editing']];
 const bindings=[];
 for(const [prefix] of entries)bindings.push((await f.call(`/api/${prefix}/binding`)).value);
 await f.call(`/api/projects/${p.id}/text`,{pageId,content:'手动文字'});
 await f.call(`/api/projects/${p.id}`);
 assert.equal(f.envelopes.length,1);
 for(const [index,[prefix]] of entries.entries()){
  const r=await f.call(`/api/${prefix}/requests`,{requestId:`first-${prefix}`,targetThreadId:null,text:'明确业务请求',context:{projectId:p.id,pageId}},{'x-layerscene-session':bindings[index].sessionToken});
  assert.equal(r.status,409);assert.match(r.value.error,/聊天/);
 }
 assert.equal(f.envelopes.length,3);
 const pending=(await f.call(`/api/projects/${p.id}/conversations?pageId=${pageId}`)).value;
 assert.equal(pending.planning.creations.length,1);assert.equal(pending.editing.creations.length,1);
 const current=(await f.call(`/api/projects/${p.id}`)).value;
 assert.equal(current.componentGeneration?.tasks?.length??0,0);assert.equal(current.visualDrafts?.attempts?.length??0,0);
 for(const e of f.envelopes.slice(1)){
  const c=await claimed(f,e),planning=c.request.role==='planning',target=planning?'00000000-0000-0000-0000-000000000033':thread;
  await f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:`Bearer ${e.management.token}`});
  assert.equal((await result(f,e,c,{thread:{threadId:target,hostId:'local',projectId:'real-project',title:planning?'规划':'奖励编辑',role:c.request.role,workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'create_thread',environment:'local'},toolResult:{structuredContent:{threadId:target,hostId:'local'}}})).status,200);
 }
 for(const [index,[prefix,role]] of entries.entries()){
  const wrong=role==='planning'?thread:'00000000-0000-0000-0000-000000000033';
  const r=await f.call(`/api/${prefix}/requests`,{requestId:`wrong-${prefix}`,targetThreadId:wrong,text:'明确业务请求',context:{projectId:p.id,pageId}},{'x-layerscene-session':bindings[index].sessionToken});
  assert.equal(r.status,409);assert.match(r.value.error,/工程聊天/);
 }
 assert.equal(f.envelopes.length,3);
});

test('工程副本的历史来源聊天即使原工程不在本机也不能关联为当前聊天',async t=>{
 const f=await fixture(t);await selected(f);
 const sourceRoot=await mkdtemp(join(tmpdir(),'ls-source-')),source=new ProjectService(sourceRoot);
 const original=await source.create({name:'原工程',width:512,height:512});
 await source.selectCodexProject(original.id,{host:'local',projectId:'real-project',name:'游戏UI',actor:'user'});
 await source.bindConversation(original.id,{role:'planning',operationId:'source-binding',actor:'user',evidence:'原工程真实核对',binding:{host:'local',projectId:'real-project',threadId:thread,title:'原工程规划'}});
 const archive=await source.backupProject(original.id);await rm(sourceRoot,{recursive:true,force:true});
 const {project:p}=await f.service.importProject({archive});
 await f.call(`/api/projects/${p.id}/conversations/project`,{host:'local',projectId:'real-project'});
 await f.call(`/api/projects/${p.id}/conversations/associate`,{operationId:'source-associate',role:'planning',threadId:thread});
 const e=f.envelopes.at(-1),c=await claimed(f,e);
 assert.equal((await result(f,e,c,{thread:{threadId:thread,hostId:'local',projectId:'real-project',title:'原工程规划',role:'planning',workspaceId:p.id,interfaceId:null},evidence:{tool:'list_threads',environment:'local'}})).status,409);
 assert.equal((await f.call(`/api/projects/${p.id}/conversations`)).value.planning.current,null);
});

test('组件原任务在换绑后恢复与接续仍投递原聊天，原批准和分配预算不变',async t=>{
 const f=await fixture(t),p=await selected(f),base=`/api/projects/${p.id}`,pageId=p.pages[0].id;
 const editing=await created(f,p,'editing'),planningThread='00000000-0000-0000-0000-000000000033';
 await created(f,p,'planning',planningThread);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=(await f.call(base+'/references',{name:'original.png',role:'structure',png:png.toString('base64')})).value;
 const reference=uploaded.referencePlanning.references[0],planning=(await f.call('/api/planning-codex/binding')).value;
 assert.equal((await f.call('/api/planning-codex/requests',{requestId:'plan-budget',targetThreadId:null,text:'识别组件',context:{projectId:p.id,pageId,referenceIds:[reference.id],visualBasis:{mode:'uploaded',referenceId:reference.id}}},{'x-layerscene-session':planning.sessionToken})).status,202);
 await new Promise(r=>setImmediate(r));const planEnvelope=f.envelopes.at(-1);
 assert.equal(planEnvelope.targetThreadId,planningThread);
 const planDone=await f.call('/api/planning-codex/callback/plan-budget',{requestId:'plan-budget',targetThreadId:planningThread,status:'completed',response:'清单完成',source:{host:'local',interface:'controlled',responseId:'plan-response'},result:{projectId:p.id,pageId,inputDigest:planEnvelope.context.inputDigest,rows:[{id:'C01',name:'奖励底板',description:'完整底板，排除普通文字',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}},{authorization:`Bearer ${planEnvelope.callback.token}`});
 assert.equal(planDone.status,200);
 const draft=(await f.call(base)).value.referencePlanning.draft;
 const approved=(await f.call(base+'/approve-plan',{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'合格即停',actor:'user',purpose:'production'})).value;
 const approval=approved.referencePlanning.approvals.at(-1),component=(await f.call('/api/component-codex/binding')).value;
 const request={requestId:'original-component',targetThreadId:null,text:'制作奖励底板',context:{projectId:p.id,pageId,approvalId:approval.id,componentId:'C01',maxCalls:1}};
 assert.equal((await f.call('/api/component-codex/requests',request,{'x-layerscene-session':component.sessionToken})).status,202);
 await new Promise(r=>setImmediate(r));const original=f.envelopes.at(-1);
 const before=(await f.call(base)).value.componentGeneration.tasks[0];
 await f.call(base+'/conversations/associate',{operationId:'new-component-chat',role:'editing',pageId,threadId:'00000000-0000-0000-0000-000000000032',previousBindingId:editing.id});
 const e=f.envelopes.at(-1),c=await claimed(f,e);
 await result(f,e,c,{thread:{threadId:'00000000-0000-0000-0000-000000000032',hostId:'local',projectId:'real-project',title:'接续编辑',role:'editing',workspaceId:p.id,interfaceId:c.request.interfaceId},evidence:{tool:'list_threads',environment:'local'}});
 for(const action of ['recover-generation','continue-generation']){
  const r=await f.call(base+'/'+action,{requestId:request.requestId,evidence:'已核对原聊天和原任务，按原额度继续'});
  assert.equal(r.status,200);assert.equal(r.value.dispatchGranted,false);assert.equal(f.envelopes.at(-1).targetThreadId,thread);
  assert.equal(f.envelopes.at(-1).context.originalRequestId,request.requestId);
 }
 const count=f.envelopes.length;
 await f.call(base+'/continue-generation',{requestId:request.requestId,evidence:'再次核对同一原任务'});
 assert.equal(f.envelopes.length,count);
 const unknown=await f.call('/api/component-codex/callback/'+request.requestId,{requestId:request.requestId,targetThreadId:thread,status:'unknown',error:'核对原任务尚未执行'},{authorization:`Bearer ${original.callback.token}`});
 assert.equal(unknown.status,200);
 const after=(await f.call(base)).value;
 assert.equal(after.componentGeneration.tasks.length,1);assert.equal(after.componentGeneration.tasks[0].id,before.id);
 assert.equal(after.componentGeneration.tasks[0].maxCalls,1);assert.deepEqual(after.componentGeneration.tasks[0].approval,before.approval);
 assert.deepEqual(after.referencePlanning.approvals.at(-1),approval);assert.equal(after.componentGeneration.tasks[0].attempt??null,before.attempt??null);
});

test('控制宿主可在queue回执前领取并认证完成，管理原消息指针及摘要可核对且不公开',async t=>{
 const f=await fixture(t,undefined,root=>createQueueTransport({executable:process.execPath,prefixArgs:[new URL('../../test-support/host-queue-peer.js',import.meta.url).pathname.replace(/^\/([A-Z]:)/i,'$1')],messageDirectory:join(root,'.component-requests','queue-messages'),commandTimeoutMs:500}));
 assert.equal((await f.call('/api/host/projects',{operationId:'queue-peer-operation'})).status,202);
 let operation;
 for(let i=0;i<80;i++){
  operation=(await f.call('/api/host/operations/queue-peer-operation')).value;
  if(operation.state==='completed'&&operation.operation.delivery.status==='queued')break;
  await new Promise(r=>setTimeout(r,10));
 }
 assert.equal(operation.state,'completed');assert.equal(operation.operation.delivery.status,'queued');
 assert.equal(JSON.stringify(operation).includes('managementMessage'),false);
 const {createHash}=await import('node:crypto'),digest=v=>createHash('sha256').update(v).digest('hex');
 const stored=JSON.parse(await readFile(join(f.root,'.host-operations',digest('queue-peer-operation')+'.json'),'utf8'));
 const message=await readFile(stored.managementMessage.path);
 assert.equal(digest(message),stored.managementMessage.sha256);
 const envelope=JSON.parse(message.toString('utf8').split('\nLAYERSCENE_REQUEST_JSON\n')[1]);
 assert.equal(envelope.management.inputDigest,stored.inputDigest);
 assert.equal(JSON.stringify(operation).includes(envelope.management.token),false);
});
