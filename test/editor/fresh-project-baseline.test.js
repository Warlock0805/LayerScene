import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {ProjectService} from '../../src/editor/project-service.js';
import {createPlanningRequestStore} from '../../src/editor/planning-request-store.js';
import {routedRequestStore} from '../../src/editor/routed-request-store.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-fresh-baseline-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),p=await service.create({name:'旧工程',width:512,height:512});
 return {root,service,p};
}
async function inputFor(root,id){return {...await new ProjectService(root).previewProjectRetirement(id),confirmed:true,deleteBackups:true,operationId:'fresh-baseline'};}

test('离线退役使旧聊天和请求失效，新工程保存重开并继续备份恢复',async t=>{
 const {root,service,p}=await fixture(t);
 await service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'game',name:'游戏'});
 const creation=await service.beginConversationCreation(p.id,{role:'planning',operationId:'original-create'});
 const backup=await service.backupProject(p.id);
 await mkdir(join(root,'.backups'));
 await writeFile(join(root,'.backups','old.layerscene.json'),JSON.stringify(backup));
 const record={requestId:'old-analysis',targetThreadId:'original-thread',status:'unknown',context:{projectId:p.id}};
 await createPlanningRequestStore(service).save(record,'original-token');
 await routedRequestStore(service,'planning').saveRequest(record,'original-token');
 await writeFile(join(root,'external-input.png'),'原始输入');
 const offline=new ProjectService(root),input=await inputFor(root,p.id);
 assert.equal((await offline.retireProject(p.id,input)).purged,true);
 assert.equal((await offline.retireProject(p.id,input)).purged,true);
 const cold=new ProjectService(root);
 assert.deepEqual(await cold.list(),[]);
 await assert.rejects(cold.open(p.id),/永久删除/);
 await assert.rejects(cold.changeProjectPresence(p.id,{operationId:'restore-old'},false),/永久删除/);
 await assert.rejects(cold.finishConversationCreation(p.id,{role:'planning',creationId:creation.creation.id,status:'bound',binding:{host:'local',projectId:'game',threadId:'late-thread',title:'迟到聊天'}}));
 await assert.rejects(createPlanningRequestStore(cold).restore(record.requestId),/永久删除/);
 await assert.rejects(routedRequestStore(cold,'planning').restoreRequest(record.requestId),/永久删除/);
 await assert.rejects(service.save(p.id),/永久删除/);
 await assert.rejects(cold.importProject({archive:backup}),/退役/);
 assert.equal(await readFile(join(root,'external-input.png'),'utf8'),'原始输入');
 await assert.rejects(readFile(join(root,'.backups','old.layerscene.json')),{code:'ENOENT'});
 const fresh=await cold.create({name:'新工程',width:640,height:480});
 await cold.addText(fresh.id,{content:'开始创作'});await cold.save(fresh.id);
 const reopened=await new ProjectService(root).open(fresh.id);
 assert.equal(reopened.pages[0].instances[0].content,'开始创作');
 const restored=await cold.importProject({archive:await cold.backupProject(fresh.id)});
 assert.equal(restored.project.pages[0].instances[0].content,'开始创作');
});

test('退役计划冻结工程及备份字节，数据变化后拒绝执行并保留工程',async t=>{
 const {root,service,p}=await fixture(t),offline=new ProjectService(root);
 const planFile=join(root,'retirement-plan.json');
 await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../../scripts/retire-projects.mjs',import.meta.url)),'--root',root,'--plan',planFile]);
 const plan=JSON.parse(await readFile(planFile,'utf8')).projects[0];
 await service.addText(p.id,{content:'计划后新增内容'});
 await service.save(p.id);
 await assert.rejects(offline.retireProject(p.id,{...plan,confirmed:true,operationId:'frozen-plan',deleteBackups:true}),/变化/);
 assert.equal((await new ProjectService(root).open(p.id)).pages[0].instances[0].content,'计划后新增内容');
 const refreshed=await offline.previewProjectRetirement(p.id);
 await mkdir(join(root,'.backups'));
 await writeFile(join(root,'.backups','later.json'),JSON.stringify(await service.backupProject(p.id)));
 await assert.rejects(offline.retireProject(p.id,{...refreshed,confirmed:true,operationId:'frozen-backups',deleteBackups:true}),/备份.*变化/);
 assert.equal((await offline.list()).length,1);
 assert.equal((await new ProjectService(root).open(p.id)).name,'旧工程');
});

test('旧连接单在重启后的公开回写入口被拒绝，新工程不接收旧绑定',async t=>{
 const {root,service,p}=await fixture(t),privateDirectory=join(root,'private');
 const start=async active=>{
  const running=await startTestServer(()=>createEditorServer({root,service:active,bindingOptions:{privateDirectory,openClient:async()=>({status:'opened'})}}));
  const token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  return {...running,async call(path,input){const response=await fetch(running.origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(input)});return {status:response.status,value:await response.json()};}};
 };
 const before=await start(service),base='/api/projects/'+p.id;
 const prepared=await before.call(base+'/manual-binding/begin',{confirmed:true});
 assert.equal(prepared.status,200);
 const order=JSON.parse(await readFile(join(privateDirectory,'.connection-orders',prepared.value.operation.id+'.json'),'utf8'));
 before.server.closeAllConnections();await new Promise(done=>before.server.close(done));
 const offline=new ProjectService(root);await offline.retireProject(p.id,await inputFor(root,p.id));
 const cold=new ProjectService(root),fresh=await cold.create({name:'当前工程',width:320,height:240}),after=await start(cold);
 t.after(async()=>{after.server.closeAllConnections();await new Promise(done=>after.server.close(done));});
 const result=await fetch(after.origin+'/api/manual-binding/'+order.id+'/result',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+order.callbackToken},body:JSON.stringify({projectId:p.id,operationId:order.id,digest:order.digest,proof:{}})});
 assert.equal(result.status,409);
 assert.match((await result.json()).error,/永久删除/);
 assert.equal((await after.call(base+'/open',{})).status,409);
 assert.equal(cold.conversationState(fresh.id).codexProject,null);
 assert.deepEqual((await cold.list()).map(p=>p.id),[fresh.id]);
 assert.equal(JSON.parse(await readFile(join(privateDirectory,'.connection-orders',order.id+'.json'),'utf8')).state,'awaiting-return');
});
