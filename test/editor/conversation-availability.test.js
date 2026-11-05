import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

async function fixture(t,verifyAvailability){
 const root=await mkdtemp(join(tmpdir(),'ls-chat-availability-')),service=new ProjectService(root),p=await service.create({name:'持续编辑',width:64,height:64});
 await service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'native-project',name:'原生项目'});
 await service.bindConversation(p.id,{actor:'user',role:'planning',operationId:'initial',evidence:'受控真实宿主',binding:{host:'local',projectId:'native-project',threadId:'00000000-0000-0000-0000-000000000061',title:'规划'}});
 const start=async(active=service,connectionGeneration='generation-1')=>{
  const running=await startTestServer(()=>createEditorServer({root,service:active,codex:{routing:true,verifyAvailability,connectionGeneration},bindingOptions:{privateDirectory:join(root,'.private')}}));
  t.after(()=>new Promise(resolve=>{running.server.closeAllConnections();running.server.close(resolve);}));
  const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const call=async(path,body)=>{const r=await fetch(running.origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()};};
  return {...running,call};
 };
 t.after(()=>rm(root,{recursive:true,force:true}));return {root,service,p,start,path:`/api/projects/${p.id}/conversations/availability`};
}

test('已保存绑定待真实核验，明确删除证据独立持久化并在重开后重新核验',async t=>{
 let status='deleted';const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status,connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start();
 assert.equal((await s.call(f.path+'?role=planning')).availability.status,'unknown');
 const checked=await s.call(f.path,{role:'planning'});assert.equal(checked.status,200);assert.equal(checked.availability.status,'deleted');assert.ok(checked.availability.checkedAt);assert.equal(checked.ready,false);
 const cold=new ProjectService(f.root);await cold.open(f.p.id);const reopened=await f.start(cold,'generation-2'),state=await reopened.call(f.path+'?role=planning');
 assert.equal(state.availability.status,'unknown');assert.equal(state.availability.lastKnownStatus,'deleted');assert.ok(state.availability.checkedAt);assert.equal(cold.conversationState(f.p.id).planning.current.threadId,'00000000-0000-0000-0000-000000000061');
 status='available';assert.equal((await reopened.call(f.path,{role:'planning'})).ready,true);
});

test('归档、移出项目、不可达及未知按宿主证据分别呈现，异常和HTTP自报不能推定删除',async t=>{
 let evidence;const f=await fixture(t,async({binding,connectionGeneration})=>{if(evidence==='throw')throw new Error('timeout');return {host:binding.host,threadId:binding.threadId,projectId:binding.projectId,connectionGeneration,checkedAt:new Date().toISOString(),...evidence};}),s=await f.start();
 for(const [input,expected] of [[{status:'archived'},'archived'],[{status:'available',projectId:'other-project'},'moved'],[{status:'unreachable'},'unreachable'],[{status:'deleted',host:'another-host'},'unknown'],['throw','unknown'],[{},'unknown']]){
  evidence=input;const r=await s.call(f.path,{role:'planning',status:'deleted',host:'local'});assert.equal(r.availability.status,expected);assert.equal(r.ready,false);
 }
});

test('核验入口显示失效原因和时间，核对原连接单及返回画布保留原输入',async t=>{
 const f=await fixture(t,async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status:'archived',connectionGeneration,checkedAt:new Date().toISOString()})),s=await f.start(),page=await openEditorPage({origin:s.origin,projectId:f.p.id});t.after(()=>page.dispose());
 page.$('#codex-instruction').value='保留的局部修改';await page.click('#conversation-button');
 assert.match(page.$('#conversation-planning-availability').textContent,/待核对.*尚未核验/);
 await page.click('#conversation-planning-check');assert.match(page.$('#conversation-planning-availability').textContent,/已归档.*最后核验：\d{4}-/);
 await page.click('#conversation-binding-check');assert.match(page.$('#conversation-planning-availability').textContent,/已归档/);
 await page.click('#conversation-back');assert.equal(page.$('#conversation-workbench').hidden,true);assert.equal(page.$('#codex-instruction').value,'保留的局部修改');
});
