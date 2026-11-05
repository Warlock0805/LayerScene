import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
const planning='00000000-0000-0000-0000-000000000071',editing='00000000-0000-0000-0000-000000000072';
async function fixture(t,{capabilities=true}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-role-routing-')),service=new ProjectService(root),envelopes=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{routing:true,transport:{async submit(e){envelopes.push(e);return {receipt:'queued'};}},...(capabilities?{checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(k=>[k,{status:'verified',evidence:'受控宿主边界'}]))}:{})}}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,headers={})=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,value:await r.json()};};
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const p=await service.create({name:'角色工程',width:512,height:512});await service.addText(p.id,{content:'领取'});
 return {root,service,envelopes,origin,call,p};
}
async function bind(f,role,threadId=planning){await f.service.selectCodexProject(f.p.id,{actor:'user',host:'local',projectId:'codex-project',name:'真实项目'});await f.service.bindConversation(f.p.id,{actor:'user',role,pageId:f.p.pages[0].id,operationId:'seed-'+role,evidence:'受控宿主身份',binding:{host:'local',projectId:'codex-project',threadId,title:role}});}
test('预检未绑定工程返回统一入口且不创建聊天；本地编辑不需要连接',async t=>{
 const f=await fixture(t),base=`/api/projects/${f.p.id}`;
 const r=await f.call(base+'/conversations/preflight',{role:'editing',pageId:f.p.pages[0].id});
 assert.equal(r.status,200);assert.equal(r.value.ready,false);assert.equal(r.value.conversationWait.reason,'project-binding-required');assert.equal(r.value.conversationWait.bindingPath,base+'/manual-binding');assert.equal(f.envelopes.length,0);
 assert.equal((await f.call(base+'/conversations')).value.editing,null);await f.service.addText(f.p.id,{content:'本地继续'});assert.equal(f.service.current(f.p.id).pages[0].instances.length,2);
});
test('规划绑定后编辑预检按持续界面返回缺口，检查和业务提交均不自动创建',async t=>{
 const f=await fixture(t);await bind(f,'planning');const base=`/api/projects/${f.p.id}`,pageId=f.p.pages[0].id;
 const plan=await f.call(base+'/conversations/preflight',{role:'planning',pageId});assert.equal(plan.value.ready,true);assert.equal(plan.value.binding.threadId,planning);
 const edit=await f.call(base+'/conversations/preflight',{role:'editing',pageId});assert.equal(edit.value.ready,false);assert.equal(edit.value.conversationWait.reason,'role-binding-required');
 const binding=await f.call('/api/codex/binding'),r=await f.call('/api/codex/requests',{requestId:'not-created',text:'修改为立即领取',context:{projectId:f.p.id,pageId,instanceId:f.service.current(f.p.id).pages[0].instances[0].id,inputRevision:f.service.current(f.p.id).revision}},{'x-layerscene-session':binding.value.sessionToken});
 assert.equal(r.status,409);assert.equal(f.envelopes.length,0);assert.equal((await f.call(base+`/conversations?pageId=${pageId}`)).value.editing.creations.length,0);
});
test('受控明确创建只投递本工程规划聊天，重复确认及重开保留原单次许可',async t=>{
 const f=await fixture(t);await bind(f,'planning');const base=`/api/projects/${f.p.id}/conversations`,body={operationId:'explicit-edit',role:'editing',pageId:f.p.pages[0].id};
 assert.equal((await f.call(base+'/ensure',body)).status,409);assert.equal(f.envelopes.length,0);
 assert.equal((await f.call(base+'/ensure',{...body,confirmed:true})).status,200);await new Promise(r=>setImmediate(r));assert.equal(f.envelopes.length,1);const e=f.envelopes[0];assert.equal(e.targetThreadId,planning);assert.equal(e.context.kind,'host-operation');
 assert.equal((await f.call(base+'/ensure',{...body,confirmed:true})).status,200);assert.equal(f.envelopes.length,1);
 const claim=await f.call(e.management.url+'/claim',{inputDigest:e.management.inputDigest},{authorization:'Bearer '+e.management.token}),c=claim.value;
 const begin=()=>f.call(e.management.url+'/begin-create',{claimId:c.claimId,inputDigest:e.management.inputDigest},{authorization:'Bearer '+e.management.token});
 assert.equal((await begin()).value.execute,true);assert.equal((await begin()).value.execute,false);
 assert.equal(c.request.workspaceId,f.p.id);assert.equal(c.request.role,'editing');assert.equal(c.request.initialization.imageCalls,0);
});

test('准备能力未知准确阻止对应业务，公开检查本身不调用外部宿主',async t=>{
 const f=await fixture(t,{capabilities:false});await bind(f,'planning');await bind(f,'editing',editing);
 const r=await f.call(`/api/projects/${f.p.id}/conversations/preflight`,{role:'editing',pageId:f.p.pages[0].id,imageGeneration:true,imageRead:true});assert.equal(r.value.ready,false);assert.equal(r.value.conversationWait.reason,'capability-required');assert.deepEqual(r.value.checks.map(c=>c.status),['unverified','unverified','unverified','unverified','unverified','unverified']);assert.equal(f.envelopes.length,0);
});
test('局部修改只向实际编辑角色派发，重开和页面改名复用且不消耗图片预算',async t=>{
 const f=await fixture(t);await bind(f,'planning');await bind(f,'editing',editing);const p=f.service.current(f.p.id),page=p.pages[0],instance=page.instances[0];
 const binding=await f.call('/api/codex/binding'),input={requestId:'role-edit',text:'改为立即领取',context:{projectId:p.id,pageId:page.id,instanceId:instance.id,inputRevision:p.revision,targetSnapshot:instance}};
 const r=await f.call('/api/codex/requests',input,{'x-layerscene-session':binding.value.sessionToken});assert.equal(r.status,202);await new Promise(r=>setImmediate(r));assert.equal(f.envelopes.length,1);assert.equal(f.envelopes[0].targetThreadId,editing);assert.equal(f.envelopes[0].conversation.role,'editing');assert.equal(f.envelopes[0].conversation.codexProjectId,'codex-project');assert.equal(f.service.current(p.id).referencePlanning?.approvals.length??0,0);
 const cold=new ProjectService(f.root);await cold.open(p.id);assert.equal(cold.conversationState(p.id,{pageId:page.id}).editing.current.threadId,editing);
});

