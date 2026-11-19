import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {openDataLocation} from '../../src/editor/data-location.js';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

async function managed(first,p){
 await first.service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'controlled-project',name:'受控工程项目'});
 await first.service.bindConversation(p.id,{actor:'user',role:'planning',operationId:'controlled-binding-'+p.id,evidence:'受控已核验初次绑定',binding:{host:'local',projectId:'controlled-project',threadId:'00000000-0000-0000-0000-000000000001',title:'当前工程规划'}});
}

async function setup(t){
 const temporary=await fs.realpath(await fs.mkdtemp(join(tmpdir(),'ls-migration-')));
 const servers=[];t.after(async()=>{for(const server of servers){server.closeAllConnections();await new Promise(r=>server.close(r));}await fs.rm(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:50});});
 const options={env:{LOCALAPPDATA:join(temporary,'用户')},platform:'win32',userHome:temporary,installationRoot:join(temporary,'程序')};
 async function start(extra={}){
  const location=await openDataLocation({...options,...extra}),service=new ProjectService(location.root);
  const {server,origin}=await startTestServer(()=>createEditorServer({root:location.root,dataLocation:location,service,...extra.serverOptions}));
  servers.push(server);
  const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const request=(path,body)=>fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  return {location,origin,request,service};
 }
 return {temporary,options,start};
}
async function inspect(first,directory){const response=await first.request('/api/data-location/migration/inspect',{directory});assert.equal(response.status,200,await response.clone().text());return response.json();}
async function migrate(first,directory){const plan=await inspect(first,directory);return first.request('/api/data-location/migrate',{directory,inspectionId:plan.inspectionId,confirmed:true});}

test('冷启动可识别旧版本在已永久删除工程留下的目录，其他工程仍可打开',async t=>{
 const f=await setup(t),first=await f.start();
 const create=async name=>(await first.request('/api/projects',{name,width:256,height:256})).json();
 const purged=await create('已永久删除'),kept=await create('仍可打开');
 const savedProject=await fs.readFile(join(first.location.root,purged.id,'project.json'));
 const base='/api/projects/'+purged.id;
 assert.equal((await first.request(base+'/delete-project',{revision:purged.revision,operationId:'archive-legacy'})).status,200);
 assert.equal((await first.request(base+'/purge-project',{revision:purged.revision,operationId:'purge-legacy',confirmed:true})).status,200);
 const remaining=join(first.location.root,purged.id,'generation','project-dialogue');
 await fs.mkdir(remaining,{recursive:true});
 const evidence=join(remaining,'f'.repeat(64)+'.json');
 await fs.writeFile(evidence,'旧版本的迟到回执');
 const cold=await f.start();
 assert.equal(cold.location.state().status,'ready');
 assert.deepEqual((await(await cold.request('/api/projects?includeDeleted=1')).json()).map(p=>p.id),[kept.id]);
 assert.equal((await cold.request('/api/projects/'+kept.id+'/open',{})).status,200);
 assert.equal(await fs.readFile(evidence,'utf8'),'旧版本的迟到回执');
 const receiptFile=join(first.location.root,'.purged-projects',purged.id+'.json');
 const receipt=JSON.parse(await fs.readFile(receiptFile,'utf8'));
 const {directoryIdentity,...legacyReceipt}=receipt;
 await fs.writeFile(receiptFile,JSON.stringify({...legacyReceipt,state:'removing'}));
 const archived=join(first.location.root,'.purged-projects',purged.id);
 await fs.mkdir(archived);
 await fs.writeFile(join(archived,'project.json'),savedProject);
 const wrongReceipt=join(first.location.root,'.purged-projects','00000000-0000-0000-0000-000000000045.json');
 await fs.writeFile(wrongReceipt,JSON.stringify({...legacyReceipt,state:'removing'}));
 const interrupted=await f.start();
 assert.equal(interrupted.location.state().status,'ready');
 const pending=(await(await interrupted.request('/api/projects?includeDeleted=1')).json()).find(p=>p.id===purged.id);
 assert.equal(pending.purgePending,true);
 assert.ok((await(await interrupted.request('/api/projects')).json()).some(p=>p.id===kept.id));
 await fs.rm(wrongReceipt);
 const unrelated=join(first.location.root,purged.id,'user.txt');
 await fs.writeFile(unrelated,'新文件仍须保留');
 assert.equal((await interrupted.request(base+'/purge-project',receipt.input)).status,500);
 assert.equal(await fs.readFile(unrelated,'utf8'),'新文件仍须保留');
 await fs.rm(join(archived,'project.json'));
 await fs.rmdir(archived);
 assert.equal((await interrupted.request(base+'/purge-project',receipt.input)).status,500);
 assert.equal(await fs.readFile(unrelated,'utf8'),'新文件仍须保留');
 const moved=join(f.temporary,'保留待核对文件');
 await fs.rename(join(first.location.root,purged.id),moved);
 await fs.writeFile(receiptFile,JSON.stringify({...receipt,state:'removing'}));
 const replacementDirectory=join(archived,'unknown.txt');
 await fs.mkdir(archived);
 await fs.writeFile(replacementDirectory,'非原目录');
 assert.equal((await interrupted.request(base+'/purge-project',receipt.input)).status,500);
 assert.equal(await fs.readFile(replacementDirectory,'utf8'),'非原目录');
 await fs.writeFile(receiptFile,JSON.stringify({...legacyReceipt,state:'removing'}));
 await fs.writeFile(join(archived,'project.json'),JSON.stringify({id:purged.id,name:purged.name,schemaVersion:1,revision:purged.revision}));
 assert.equal((await interrupted.request(base+'/purge-project',receipt.input)).status,500);
 assert.equal(await fs.readFile(replacementDirectory,'utf8'),'非原目录');
 await fs.rm(replacementDirectory);
 await fs.writeFile(join(archived,'project.json'),savedProject);
 assert.equal((await interrupted.request(base+'/purge-project',receipt.input)).status,200);
 await assert.rejects(fs.stat(remaining),{code:'ENOENT'});
 await assert.rejects(fs.stat(archived),{code:'ENOENT'});
 assert.equal(await fs.readFile(join(moved,'user.txt'),'utf8'),'新文件仍须保留');
 const unknown=join(first.location.root,'00000000-0000-0000-0000-000000000046');
 await fs.mkdir(unknown);
 assert.equal((await openDataLocation(f.options)).state().status,'unavailable');
 await fs.rmdir(unknown);
 await fs.rename(join(first.location.root,kept.id),join(f.temporary,'另存的受控工程'));
 await fs.rm(join(first.location.root,'.layerscene-data.json'));
 await fs.writeFile(receiptFile,JSON.stringify({...receipt,state:'removing'}));
 assert.equal((await openDataLocation(f.options)).state().status,'ready');
 await fs.writeFile(receiptFile,JSON.stringify({id:purged.id,state:'removing',input:{confirmed:true}}));
 assert.equal((await openDataLocation(f.options)).state().status,'unavailable');
 await fs.writeFile(receiptFile,JSON.stringify({...receipt,state:'removing',input:{...receipt.input,deleteBackups:true}}));
 assert.equal((await openDataLocation(f.options)).state().status,'unavailable');
});

async function diagnosed(t,state){
 const f=await setup(t),sent=[],proofs=new Map(),first=await f.start({serverOptions:{codex:{verifyHostProbe:async({challenge})=>proofs.get(challenge.operationId),transport:{async submit(e){sent.push(e);if(state==='unknown')throw Error('受控未知投递');return {};}}}}});
 const p=await(await first.request('/api/projects',{name:'诊断目录恢复',width:256,height:256})).json();await managed(first,p);
 const path=`/api/projects/${p.id}/conversations/diagnostics`,prepared=await(await first.request(path,{confirmed:true,role:'planning',operationId:'directory-read'})).json(),e=sent[0];
 if(state==='verified'){proofs.set(e.diagnostic.operationId,{status:'verified',files:e.diagnostic.files.map(file=>({...file,readable:true})),nativeEvidence:{itemId:'controlled-directory-read'}});const result=await fetch(e.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+e.callback.token},body:JSON.stringify({operationId:e.diagnostic.operationId,digest:e.diagnostic.digest})});assert.equal(result.status,200);}
 if(state==='cancelled')assert.equal((await first.request(path+'/'+prepared.operation.operationId+'/cancel',{confirmed:true})).status,200);
 const directory=join(first.location.privateDirectory,'.host-diagnostics'),names=await fs.readdir(directory),records=await Promise.all(names.filter(name=>name.endsWith('.json')).map(async name=>({path:join(directory,name),value:JSON.parse(await fs.readFile(join(directory,name),'utf8'))}))),index=records.find(r=>r.value.operationId.startsWith('scope-'));
 return {f,first,p,index,directory,operationId:prepared.operation.operationId};
}

test('诊断完成或停止后资料范围索引可核对真实终态，选择目录与冷启动生效；未知仍阻止',async t=>{
 for(const state of ['verified','cancelled','unknown']){
  const {f,first,index,directory,operationId}=await diagnosed(t,state),target=join(f.temporary,'诊断之后数据目录'),targetService=new ProjectService(target);await targetService.create({name:'选择后的工程',width:256,height:256});
  if(state==='verified'){await fs.writeFile(index.path,JSON.stringify({operationId:index.value.operationId,currentOperationId:index.value.currentOperationId}));const path=join(directory,createHash('sha256').update(operationId).digest('hex')+'.json'),record=JSON.parse(await fs.readFile(path,'utf8'));delete record.scope;await fs.writeFile(path,JSON.stringify(record));}
  const changed=await first.request('/api/data-location/existing',{directory:target});if(state==='unknown'){assert.equal(changed.status,409);continue;}
  assert.equal(changed.status,200,await changed.clone().text());const cold=await f.start();assert.equal(cold.location.root,target);assert.equal((await(await cold.request('/api/projects')).json())[0].name,'选择后的工程');
 }
});

test('诊断资料范围索引缺失指向、损坏或与真实范围不符时保持目录保护',async t=>{
 const {f,first,index,directory,operationId}=await diagnosed(t,'verified'),original=await fs.readFile(index.path),target=join(f.temporary,'索引保护');
 const pointed=join(directory,createHash('sha256').update(operationId).digest('hex')+'.json'),record=await fs.readFile(pointed);
 for(const bad of [{...index.value,currentOperationId:'probe-'+'0'.repeat(64),state:'completed'},{...index.value,operationId:'scope-'+'0'.repeat(64)},null]){
  await fs.writeFile(index.path,bad?JSON.stringify(bad):'{broken');assert.equal((await first.request('/api/data-location/migration/inspect',{directory:target})).status>=400,true);await fs.writeFile(index.path,original);
 }
 const changed=JSON.parse(record);changed.workspaceId='00000000-0000-0000-0000-000000000000';await fs.writeFile(pointed,JSON.stringify(changed));assert.equal((await first.request('/api/data-location/migration/inspect',{directory:target})).status,409);await fs.writeFile(pointed,record);
 assert.equal((await first.request('/api/data-location/migration/inspect',{directory:target})).status,200);
});

test('迁移核对工程范围容量权限，确认后真实复制，当前服务保持原根，冷启动后可继续保存和备份',async t=>{
 const f=await setup(t),first=await f.start(),target=join(f.temporary,'迁移 中文 目录');
 const p=await(await first.request('/api/projects',{name:'同一工程',width:512,height:512})).json();
 const asset=join(first.location.root,p.id,'assets','原始.png');await fs.mkdir(join(first.location.root,p.id,'assets'));await fs.writeFile(asset,Buffer.from([7,8,9]));
 const plan=await inspect(first,target);assert.equal(plan.projects[0].id,p.id);assert.ok(plan.requiredBytes>3);assert.ok(plan.availableBytes>=plan.requiredBytes);assert.equal(plan.writable,true);
 assert.equal((await first.request('/api/data-location/migrate',{directory:target,inspectionId:plan.inspectionId})).status,409);
 const migrated=await first.request('/api/data-location/migrate',{directory:target,inspectionId:plan.inspectionId,confirmed:true});assert.equal(migrated.status,200,await migrated.clone().text());
 assert.equal(first.location.root,join(first.location.privateDirectory,'projects'));
 assert.deepEqual(await fs.readFile(join(target,p.id,'assets','原始.png')),Buffer.from([7,8,9]));
 assert.deepEqual(await fs.readFile(asset),Buffer.from([7,8,9]));
 const reopened=await f.start();assert.equal(reopened.location.root,target);
 assert.equal((await(await reopened.request('/api/projects')).json())[0].id,p.id);
 assert.equal((await reopened.request(`/api/projects/${p.id}/open`,{})).status,200);
 assert.equal((await reopened.request(`/api/projects/${p.id}/text`,{content:'迁移后文字',x:10,y:10})).status,200);
 assert.equal((await reopened.request(`/api/projects/${p.id}/save`,{})).status,200);
 assert.equal((await reopened.request(`/api/projects/${p.id}/backup`,{})).status,200);
 assert.equal((await(await reopened.request('/api/data-location')).json()).pendingDirectory,null);
});

test('旧聊天打开请求进行中阻止切换数据目录，结束后保留未知回执并可迁移启用',async t=>{
 const f=await setup(t),entered=Promise.withResolvers(),release=Promise.withResolvers(),opened=[];
 const serverOptions={
  codex:{async inspectThread(target){return {...target,host:'local'};}},
  clientOptions:{async openLink(url){opened.push(url);entered.resolve();await release.promise;return {status:'unknown'};}}
 };
 const first=await f.start({serverOptions}),target=join(f.temporary,'旧聊天未知后迁移');
 const project=await(await first.request('/api/projects',{name:'保留未知旧聊天回执',width:512,height:512})).json();
 await managed(first,project);
 const path='/api/projects/'+project.id+'/project-dialogue',handoff=(await(await first.request(path)).json()).handoff;
 const operationId='unknown-history-open',key=handoff.chats[0].key,query='?operationId='+operationId+'&key='+key;
 const existing=join(f.temporary,'旧聊天进行中不能切换');
 await new ProjectService(existing).create({name:'另一个已存在的工程',width:512,height:512});
 const plan=await inspect(first,target);
 const opening=first.request(path+'/open-history-chat',{operationId,key});await entered.promise;
 try{
  const move=await first.request('/api/data-location/migrate',{directory:target,inspectionId:plan.inspectionId,confirmed:true});
  assert.equal(move.status,409);
  assert.match((await move.json()).error,/工程或原请求正在处理/);
  assert.equal((await first.request('/api/data-location/existing',{directory:existing})).status,409);
 }finally{release.resolve();}
 const response=await opening;assert.equal(response.status,200);
 const original=await response.json();assert.equal(original.state,'unknown');
 const filename=createHash('sha256').update(operationId).digest('hex')+'.json';
 const receipt=join(first.location.privateDirectory,'.host-operations',filename),bytes=await fs.readFile(receipt);
 const legacy=join(first.location.root,'.host-operations',filename);
 await fs.mkdir(join(first.location.root,'.host-operations'),{recursive:true});await fs.copyFile(receipt,legacy);
 const routed=join(first.location.root,'.routed-requests');
 await fs.mkdir(routed,{recursive:true});await fs.copyFile(receipt,join(routed,filename));
 assert.equal((await first.request('/api/data-location/migration/inspect',{directory:target})).status,409);
 await fs.unlink(join(routed,filename));
 await fs.writeFile(legacy,JSON.stringify({...JSON.parse(bytes),kind:'threads.open-history-extra'}));
 assert.equal((await first.request('/api/data-location/migration/inspect',{directory:target})).status,409);
 await fs.writeFile(legacy,JSON.stringify({...JSON.parse(bytes),pendingReturn:{status:'completed'}}));
 assert.equal((await first.request('/api/data-location/migration/inspect',{directory:target})).status,409);
 await fs.writeFile(legacy,bytes);

 const moved=await migrate(first,target);assert.equal(moved.status,200,await moved.clone().text());
 assert.deepEqual(await fs.readFile(join(target,'.host-operations',filename)),bytes);
 const before=await fs.readFile(first.location.configFile);
 assert.deepEqual(await(await first.request(path+'/open-history-chat'+query)).json(),original);
 assert.deepEqual(await fs.readFile(first.location.configFile),before);
 const cold=await f.start({serverOptions});
 assert.equal(cold.location.root,target);
 assert.equal((await cold.request('/api/projects/'+project.id+'/open',{})).status,200);
 assert.deepEqual(await(await cold.request(path+'/open-history-chat'+query)).json(),original);
 assert.deepEqual(await fs.readFile(receipt),bytes);
 assert.deepEqual(opened,['codex://threads/00000000-0000-0000-0000-000000000001']);
});

test('复制期间的新编辑被明确阻止，复制完成后的未保存编辑使待启用迁移失效，重开保持源根',async t=>{
 const f=await setup(t),first=await f.start();
 const p=await(await first.request('/api/projects',{name:'并发保护',width:512,height:512})).json();
 let copied,release;const arrived=new Promise(r=>copied=r),gate=new Promise(r=>release=r);
 const controlled=await f.start({fs:{...fs,async copyFile(...args){copied();await gate;return fs.copyFile(...args);}}});
 await controlled.request(`/api/projects/${p.id}/open`,{});
 const target=join(f.temporary,'并发目标'),plan=await inspect(controlled,target);
 const copying=controlled.request('/api/data-location/migrate',{directory:target,inspectionId:plan.inspectionId,confirmed:true});await arrived;
 try{const edit=await controlled.request(`/api/projects/${p.id}/text`,{content:'复制窗口修改'});assert.equal(edit.status,409,await edit.clone().text());}
 finally{release();}
 assert.equal((await copying).status,200);
 assert.equal((await controlled.request(`/api/projects/${p.id}/text`,{content:'复制后修改'})).status,200);
 const reopened=await f.start();assert.equal(reopened.location.root,first.location.root);
 assert.match((await(await reopened.request('/api/data-location')).json()).message,/未切换|已有变化/);
 const pending=JSON.parse(await fs.readFile(first.location.configFile,'utf8'));assert.equal(pending.directory,first.location.root);
});

test('未授权或失效凭据的编辑器、桥接和宿主POST不改变已验证迁移，已认证编辑仍使快照失效',async t=>{
 const f=await setup(t),first=await f.start({serverOptions:{codex:{routing:true,verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback'].map(k=>[k,{status:'verified',evidence:'受控管理边界'}])),transport:{async submit(){assert.fail('认证失败不能派发');}}}}});
 const p=await(await first.request('/api/projects',{name:'认证保护',width:512,height:512})).json(),target=join(f.temporary,'认证目标');assert.equal((await migrate(first,target)).status,200);
 const configuration=await fs.readFile(first.location.configFile,'utf8');
 const rejected=async(path,headers={})=>{
  const response=await fetch(first.origin+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:'{}'});assert.equal(response.status,403,path);
  assert.equal(await fs.readFile(first.location.configFile,'utf8'),configuration,path);assert.equal(first.location.state().migration.status,'verified');
 };
 await rejected('/api/projects');await rejected('/api/projects',{'X-LayerScene-Token':'expired'});
 const html=await(await fetch(first.origin)).text(),editorToken=html.match(/name="editor-token" content="([^"]+)"/)[1];
 await rejected('/api/projects',{Cookie:'layerscene_editor='+editorToken,'X-LayerScene-Token':'expired'});
 for(const prefix of ['codex','planning-codex','suite-codex','visual-codex','component-codex']){
  await rejected(`/api/${prefix}/requests`);await rejected(`/api/${prefix}/requests`,{'X-LayerScene-Session':'expired'});
  await rejected(`/api/${prefix}/callback/missing-original`,{Authorization:'Bearer forged'});
 }
 await rejected('/api/host/operations/missing-original/claim',{Authorization:'Bearer forged'});
 assert.equal((await first.request(`/api/projects/${p.id}/text`,{content:'有效修改'})).status,200);
 assert.equal(JSON.parse(await fs.readFile(first.location.configFile,'utf8')).migration.invalidated,true);
 assert.equal((await f.start()).location.root,first.location.root);
});

test('桥接会话与已完成原回写分别认证，伪造回写保持迁移配置，有效会话与晚回写仍撤销快照',async t=>{
 const f=await setup(t),sent=[],first=await f.start({serverOptions:{codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(envelope){sent.push(envelope);return {receipt:'controlled'};}}}}});
 let p=await(await first.request('/api/projects',{name:'桥接认证',width:512,height:512})).json();p=await(await first.request(`/api/projects/${p.id}/text`,{content:'原文字'})).json();await first.request(`/api/projects/${p.id}/save`,{});
 const binding=await(await first.request('/api/codex/binding')).json(),submit=async requestId=>{
  const current=await(await first.request(`/api/projects/${p.id}`)).json();
  return fetch(first.origin+'/api/codex/requests',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':binding.sessionToken},body:JSON.stringify({requestId,targetThreadId:binding.targetThreadId,text:'受控修改',context:{projectId:p.id,pageId:p.pages[0].id,instanceId:p.pages[0].instances[0].id,inputRevision:current.revision,targetSnapshot:current.pages[0].instances[0]}})});
 };
 assert.equal((await submit('authenticated-original')).status,202);await new Promise(r=>setImmediate(r));
 const original=sent[0],event={requestId:original.requestId,targetThreadId:original.targetThreadId,status:'failed',error:'受控明确失败'},callback=bearer=>fetch(original.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+bearer},body:JSON.stringify(event)});
 assert.equal((await callback(original.callback.token)).status,200);
 assert.equal((await migrate(first,join(f.temporary,'晚回写目标'))).status,200);const configuration=await fs.readFile(first.location.configFile,'utf8');
 assert.equal((await callback('forged')).status,403);assert.equal(await fs.readFile(first.location.configFile,'utf8'),configuration);
 assert.equal((await callback(original.callback.token)).status,200);assert.equal(JSON.parse(await fs.readFile(first.location.configFile,'utf8')).migration.invalidated,true);assert.equal(sent.length,1);
 assert.equal((await migrate(first,join(f.temporary,'新会话目标'))).status,200);
 assert.equal((await submit('authenticated-next')).status,202);assert.equal(JSON.parse(await fs.readFile(first.location.configFile,'utf8')).migration.invalidated,true);assert.equal(sent.length,2);
});

test('配置发布失败保留源配置与目标未完成记录，核对后仅补齐缺失文件并可重试同一迁移',async t=>{
 const f=await setup(t),first=await f.start();
 const p=await(await first.request('/api/projects',{name:'失败恢复',width:512,height:512})).json();
 const before=await fs.readFile(first.location.configFile,'utf8'),target=join(f.temporary,'恢复目标');let denied=true;
 const controlled=await f.start({fs:{...fs,async rename(from,to){if(denied&&to===first.location.configFile)throw Object.assign(new Error('config denied'),{code:'EACCES'});return fs.rename(from,to);}}});
 const failed=await migrate(controlled,target);assert.equal(failed.status,500);
 assert.equal(await fs.readFile(first.location.configFile,'utf8'),before);
 assert.equal(JSON.parse(await fs.readFile(join(target,'.layerscene-migration.json'),'utf8')).status,'failed');
 assert.equal((await(await controlled.request('/api/projects')).json())[0].id,p.id);
 const report=await controlled.request('/api/data-location/migration/check',{directory:target});assert.equal(report.status,200,await report.clone().text());
 const checked=await report.json();assert.equal(checked.canResume,true);assert.ok(checked.verifiedFiles>0);
 denied=false;assert.equal((await controlled.request('/api/data-location/migrate',{directory:target,inspectionId:checked.inspectionId,confirmed:true})).status,200);
 assert.equal((await f.start()).location.root,target);
});

test('设置中的迁移核对展示完整范围，取消保留输入；确认复制成功与失败均可返回原工程',async t=>{
 const f=await setup(t),first=await f.start(),p=await(await first.request('/api/projects',{name:'设置迁移工程',width:512,height:512})).json();
 const page=await openEditorPage({origin:first.origin,projectId:p.id,nativeFocus:true});t.after(()=>page.dispose());
 await page.click('#settings-button');assert.equal(page.$('#data-location-settings').hidden,false);
 const target=join(f.temporary,'设置 目标');page.$('#data-migration-directory').value=target;
 await page.click('#data-migration-inspect');assert.match(page.$('#data-migration-summary').textContent,/设置迁移工程/);assert.match(page.$('#data-migration-summary').textContent,/可用空间|可用容量/);
 await page.click('#data-migration-cancel');assert.equal(page.$('#data-migration-directory').value,target);assert.equal(page.$('#data-migration-confirm').hidden,true);
 await page.click('#data-migration-inspect');await page.click('#data-migration-confirm');assert.match(page.$('#data-location-feedback').textContent,/下次启动/);assert.equal(page.$('#data-current-directory').textContent,first.location.root);
 await page.click('#data-location-back');assert.equal(page.$('#data-location-settings').hidden,true);assert.equal(page.document.activeElement.id,'settings-button');
 await page.click('#settings-button');page.$('#data-migration-directory').value=target;await page.click('#data-migration-inspect');assert.match(page.$('#data-location-feedback').textContent,/已有内容/);
 await page.click('#data-location-back');assert.equal(page.$('#data-location-settings').hidden,true);
});

for(const format of ['正斜线','尾斜线'])test(`迁移设置接受${format}路径并提交已核对的规范位置，真正更改输入仍须重新核对`,async t=>{
 const f=await setup(t),first=await f.start();await first.request('/api/projects',{name:'路径核对工程',width:512,height:512});
 const page=await openEditorPage({origin:first.origin});t.after(()=>page.dispose());await page.click('#settings-button');
 const target=join(f.temporary,'规范目标'),typed=format==='正斜线'?target.replaceAll('\\','/'):target+'/';page.$('#data-migration-directory').value=typed;
 await page.click('#data-migration-inspect');assert.match(page.$('#data-location-feedback').textContent,/核对完成/);
 await page.click('#data-migration-confirm');assert.match(page.$('#data-location-feedback').textContent,/下次启动/);
 assert.equal(JSON.parse(await fs.readFile(first.location.configFile,'utf8')).pendingDirectory,target);
 const changed=join(f.temporary,'真正更改目标');page.$('#data-migration-directory').value=changed;await page.click('#data-migration-inspect');
 page.$('#data-migration-directory').value=join(f.temporary,'未经核对目标');await page.click('#data-migration-confirm');assert.match(page.$('#data-location-feedback').textContent,/目录已变化.*重新核对/);
 assert.equal(await fs.stat(join(f.temporary,'未经核对目标')).then(()=>true,()=>false),false);
 assert.equal(JSON.parse(await fs.readFile(first.location.configFile,'utf8')).pendingDirectory,target);
});

test('复制后源文件变化或私有原请求晚到待保存时不启用旧快照，也不能通过既有目录入口绕过核对',async t=>{
 const f=await setup(t),first=await f.start(),p=await(await first.request('/api/projects',{name:'源变化保护',width:512,height:512})).json(),target=join(f.temporary,'变化 目标');
 assert.equal((await migrate(first,target)).status,200);
 const saved=join(first.location.root,p.id,'project.json'),value=JSON.parse(await fs.readFile(saved,'utf8'));value.name='复制后已保存修改';await fs.writeFile(saved,JSON.stringify(value));
 const reopened=await f.start();assert.equal(reopened.location.root,first.location.root);assert.match((await(await reopened.request('/api/data-location')).json()).message,/已有变化/);
 assert.equal((await reopened.request('/api/data-location/existing',{directory:target})).status,409);
 const privateRecords=join(first.location.privateDirectory,'.host-operations');await fs.mkdir(privateRecords,{recursive:true});
 await fs.writeFile(join(privateRecords,'late.json'),JSON.stringify({record:{status:'completed',pendingReturn:{event:{status:'completed'}}}}));
 assert.equal((await reopened.request('/api/data-location/migration/check',{directory:target})).status,409);
 assert.equal((await f.start()).location.root,first.location.root);
});

test('复制中断保留可核对目标，恢复只补齐缺失文件；冲突、权限与空间不足保持源数据',async t=>{
 const f=await setup(t),first=await f.start(),p=await(await first.request('/api/projects',{name:'中断保护',width:512,height:512})).json();
 const source=first.location.root,target=join(f.temporary,'中断目标'),before=await fs.readFile(first.location.configFile,'utf8');let copies=0;
 const interrupted=await f.start({fs:{...fs,async copyFile(...args){if(++copies===2)throw Object.assign(new Error('disk full'),{code:'ENOSPC'});return fs.copyFile(...args);}}});
 assert.equal((await migrate(interrupted,target)).status,500);assert.equal(await fs.readFile(first.location.configFile,'utf8'),before);
 assert.equal(JSON.parse(await fs.readFile(join(target,'.layerscene-migration.json'),'utf8')).status,'failed');
 const healthy=await f.start(),checked=await(await healthy.request('/api/data-location/migration/check',{directory:target})).json();
 assert.ok(checked.missingFiles>0);assert.ok(checked.verifiedFiles>0);
 assert.equal((await healthy.request('/api/data-location/migrate',{directory:target,inspectionId:checked.inspectionId,confirmed:true})).status,200);
 await fs.writeFile(join(target,'用户已有文件.txt'),'用户数据');
 assert.equal((await healthy.request('/api/data-location/migration/check',{directory:target})).status,409);
 assert.equal((await f.start()).location.root,source);assert.equal(await fs.readFile(join(target,'用户已有文件.txt'),'utf8'),'用户数据');
 const conflict=join(f.temporary,'已有内容');await fs.mkdir(conflict);await fs.writeFile(join(conflict,'资料.txt'),'原内容');
 assert.equal((await healthy.request('/api/data-location/migration/inspect',{directory:conflict})).status,409);assert.equal(await fs.readFile(join(conflict,'资料.txt'),'utf8'),'原内容');
 const noSpace=await f.start({fs:{...fs,async statfs(){return {bsize:4096,bavail:0};}}});
 const insufficient=await noSpace.request('/api/data-location/migration/inspect',{directory:join(f.temporary,'空间不足')});assert.equal(insufficient.status,409);assert.match((await insufficient.json()).error,/空间不足/);
 const denied=await f.start({fs:{...fs,async writeFile(path,...args){if(path.startsWith(f.temporary)&&!path.startsWith(first.location.privateDirectory)&&path.includes('.layerscene-check-'))throw Object.assign(new Error('denied'),{code:'EACCES'});return fs.writeFile(path,...args);}}});
 assert.equal((await denied.request('/api/data-location/migration/inspect',{directory:join(f.temporary,'权限失败')})).status,409);
 assert.equal((await denied.request('/api/data-location/migration/inspect',{directory:join(source,'子目录')})).status,409);
 assert.equal(JSON.parse(await fs.readFile(join(source,p.id,'project.json'),'utf8')).id,p.id);
});

test('未保存工程、未打开工程中的活跃或未知请求及服务私有待回写均阻止准备迁移，显式根不能保存迁移',async t=>{
 const f=await setup(t),first=await f.start(),p=await(await first.request('/api/projects',{name:'所有工程核对',width:512,height:512})).json(),target=join(f.temporary,'待核对目标');
 await first.request(`/api/projects/${p.id}/text`,{content:'未保存'});
 const dirty=await first.request('/api/data-location/migration/inspect',{directory:target});assert.equal(dirty.status,409);assert.match((await dirty.json()).error,/未保存/);
 await first.request(`/api/projects/${p.id}/save`,{});
 const path=join(first.location.root,p.id,'project.json'),project=JSON.parse(await fs.readFile(path,'utf8'));
 for(const status of ['running','unknown']){
  project.visualDrafts={requests:[{requestId:'same-original',status}]};await fs.writeFile(path,JSON.stringify(project));
  const unopened=await f.start();const response=await unopened.request('/api/data-location/migration/inspect',{directory:target});assert.equal(response.status,409);assert.match((await response.json()).error,/在途|未确认/);
 }
 project.visualDrafts.requests[0].status='completed';await fs.writeFile(path,JSON.stringify(project));
 const privateDirectory=join(first.location.privateDirectory,'.host-operations');await fs.mkdir(privateDirectory,{recursive:true});await fs.writeFile(join(privateDirectory,'original.json'),JSON.stringify({record:{status:'completed',pendingReturn:{status:'completed'}}}));
 const reopened=await f.start();assert.equal((await reopened.request('/api/data-location/migration/inspect',{directory:target})).status,409);
 const explicit=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:first.location.root}});
 assert.equal((await explicit.request('/api/data-location/migration/inspect',{directory:target})).status,409);assert.equal((await explicit.request('/api/data-location/migrate',{directory:target,confirmed:true})).status,409);
 const page=await openEditorPage({origin:explicit.origin,nativeFocus:true});t.after(()=>page.dispose());await page.click('#settings-button');assert.equal(page.$('#data-migration-inspect').disabled,true);assert.equal(page.$('#data-migration-directory').disabled,true);assert.equal(page.document.activeElement.id,'data-location-back');
});

test('迁移启用后新任务只使用新目录中的参考原图，旧请求冻结路径和契约保持，迁移本身不新增投递',async t=>{
 const f=await setup(t),sent=[],first=await f.start({serverOptions:{codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(envelope){sent.push(envelope);return {};}}}}});
 let p=await(await first.request('/api/projects',{name:'迁移资料归属',width:512,height:512})).json();
 const png=await fs.readFile(new URL('../fixtures/panel.png',import.meta.url));
 p=await(await first.request(`/api/projects/${p.id}/references`,{name:'风格原图.png',role:'style',png:png.toString('base64')})).json();
 const reference=p.referencePlanning.references[0],history={requestId:'original-history',status:'completed',context:{source:reference.path,contract:{maxCalls:1,requestId:'original-history',storage:join(first.location.root,p.id,'original-output')}}};
 p.referencePlanning.requests.push(history);const sourceJson=JSON.stringify(p);await fs.writeFile(join(first.location.root,p.id,'project.json'),sourceJson);
 const contractBytes=Buffer.from('{ "maxCalls": 1, "requestId": "original-history" }\n');await fs.mkdir(join(first.location.root,p.id,'generation'));await fs.writeFile(join(first.location.root,p.id,'generation','history-contract.json'),contractBytes);
 const fresh=await f.start(),target=join(f.temporary,'资料 目标');assert.equal((await migrate(fresh,target)).status,200);assert.equal(sent.length,0);
 const reopened=await f.start({serverOptions:{codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(envelope){sent.push(envelope);return {};}}}}});
 assert.equal(await fs.readFile(join(target,p.id,'project.json'),'utf8'),sourceJson);assert.deepEqual(await fs.readFile(join(target,p.id,'generation','history-contract.json')),contractBytes);
 await fs.rename(first.location.root,first.location.root+'-保留');
 await reopened.request(`/api/projects/${p.id}/open`,{});
 const input=await reopened.request(`/api/projects/${p.id}/visual-input`,{pageId:p.pages[0].id,width:512,height:512,functions:'奖励界面',visualRequirements:'暖色木质',referenceBindings:[{referenceId:reference.id,purpose:'style',scope:'整个界面'}]});assert.equal(input.status,200,await input.clone().text());
 let value=await input.json();
 value=await(await reopened.request(`/api/projects/${p.id}/approve-visual`,{inputDigest:value.visualDrafts.input.digest,scope:'奖励界面',maxCalls:1,stopCondition:'取得一份返回即停',actor:'user',purpose:'validation',authorizationEvidence:'受控测试'})).json();
 const binding=await(await reopened.request('/api/visual-codex/binding')).json();
 const response=await fetch(reopened.origin+'/api/visual-codex/requests',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':binding.sessionToken},body:JSON.stringify({requestId:'migrated-new-request',targetThreadId:binding.targetThreadId,text:'受控新任务',context:{projectId:p.id,pageId:p.pages[0].id,inputDigest:value.visualDrafts.input.digest,approvalId:value.visualDrafts.approvals.at(-1).id}})});
 assert.equal(response.status,202,await response.clone().text());await new Promise(r=>setImmediate(r));
 assert.equal(sent.length,1);assert.deepEqual(sent[0].context.parameters.referenced_image_paths,[join(target,p.id,reference.file)]);
 assert.deepEqual((await(await reopened.request(`/api/projects/${p.id}`)).json()).referencePlanning.requests.find(r=>r.requestId==='original-history'),history);
 assert.deepEqual(await fs.readFile(join(target,p.id,reference.file)),png);
 const planning=await(await reopened.request('/api/planning-codex/binding')).json();
 const analysis=await fetch(reopened.origin+'/api/planning-codex/requests',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':planning.sessionToken},body:JSON.stringify({requestId:'migrated-analysis',targetThreadId:planning.targetThreadId,text:'仅分析清单',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[reference.id],visualBasis:{mode:'uploaded',referenceId:reference.id}}})});
 assert.equal(analysis.status,202,await analysis.clone().text());await new Promise(r=>setImmediate(r));
 assert.deepEqual(sent[1].context.references.map(r=>r.path),[join(target,p.id,reference.file)]);
 await fetch(reopened.origin+'/api/planning-codex/requests/migrated-analysis',{headers:{'X-LayerScene-Session':planning.sessionToken}});

});

test('迁移源离线后再次选择当前根保留完整索引，新输入和冷重开继续使用当前素材',async t=>{
 const f=await setup(t),first=await f.start();let p=await(await first.request('/api/projects',{name:'同根选择',width:512,height:512})).json();
 const png=await fs.readFile(new URL('../fixtures/panel.png',import.meta.url));p=await(await first.request(`/api/projects/${p.id}/references`,{name:'原图.png',role:'structure',png:png.toString('base64')})).json();
 const target=join(f.temporary,'当前迁移根');assert.equal((await migrate(first,target)).status,200);
 const current=await f.start();await fs.rename(first.location.root,first.location.root+'-保留');
 const configuration=await fs.readFile(current.location.configFile,'utf8');assert.ok(JSON.parse(configuration).migrationIndex);
 assert.equal((await current.request('/api/data-location/existing',{directory:target})).status,200);
 assert.equal(await fs.readFile(current.location.configFile,'utf8'),configuration);assert.equal(current.location.state().pendingDirectory,null);
 const body={pageId:p.pages[0].id,width:512,height:512,functions:'奖励界面',visualRequirements:'木质',structureReferenceId:p.referencePlanning.references[0].id};
 assert.equal((await current.request(`/api/projects/${p.id}/open`,{})).status,200);
 const input=await current.request(`/api/projects/${p.id}/visual-input`,body);assert.equal(input.status,200,await input.clone().text());
 const reopened=await f.start();assert.equal(reopened.location.root,target);assert.equal(await fs.readFile(current.location.configFile,'utf8'),configuration);
 await reopened.request(`/api/projects/${p.id}/open`,{});const again=await reopened.request(`/api/projects/${p.id}/visual-input`,body);assert.equal(again.status,200,await again.clone().text());
 assert.deepEqual(await fs.readFile(join(target,p.id,p.referencePlanning.references[0].file)),png);
 await fs.writeFile(current.location.configFile,JSON.stringify({...JSON.parse(configuration),pendingDirectory:target}));
 const legacyPending=await f.start();assert.equal(legacyPending.location.root,target);assert.deepEqual(JSON.parse(await fs.readFile(current.location.configFile,'utf8')),JSON.parse(configuration));
});

test('同一管理原请求未知时阻止迁移，已完成原结果在复制后晚到只保存原操作并撤销待切换资格',async t=>{
 const f=await setup(t),envelopes=[],first=await f.start({serverOptions:{codex:{routing:true,verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback'].map(k=>[k,{status:'verified',evidence:'受控管理边界'}])),transport:{async submit(envelope){envelopes.push(envelope);return {receipt:'controlled'};}}}}});
 const p=await(await first.request('/api/projects',{name:'原请求归属',width:512,height:512})).json();await managed(first,p);await first.request('/api/host/projects',{operationId:'original-before-migration',workspaceId:p.id});
 const target=join(f.temporary,'原回写 目标');assert.equal((await first.request('/api/data-location/migration/inspect',{directory:target})).status,409);
 const e=envelopes[0],receive=(action,body)=>fetch(first.origin+e.management.url+'/'+action,{method:'POST',headers:{Authorization:'Bearer '+e.management.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const claim=await(await receive('claim',{inputDigest:e.management.inputDigest})).json();
 const result={claimId:claim.claimId,inputDigest:e.management.inputDigest,status:'completed',result:{projects:[{projectId:'same-project',hostId:'same-host',projectKind:'local',label:'原归属',path:first.location.root}]}};
 assert.equal((await receive('result',result)).status,200);assert.equal((await migrate(first,target)).status,200);
 const configuration=await fs.readFile(first.location.configFile,'utf8');
 const forged=await fetch(first.origin+e.management.url+'/result',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer forged'},body:JSON.stringify(result)});assert.equal(forged.status,403);assert.equal(await fs.readFile(first.location.configFile,'utf8'),configuration);
 assert.equal((await receive('result',{...result,claimId:'expired-claim'})).status,403);assert.equal(await fs.readFile(first.location.configFile,'utf8'),configuration);
 assert.equal((await receive('result',result)).status,200);assert.equal(envelopes.length,1);
 const operation=await(await first.request('/api/host/operations/original-before-migration')).json();assert.equal(operation.operation.operationId,'original-before-migration');
 const restarted=await f.start();assert.equal(restarted.location.root,first.location.root);assert.match((await(await restarted.request('/api/data-location')).json()).message,/未切换|新操作/);
});

test('冷启动发布配置失败与目标校验损坏均保持原根和pending原字节',async t=>{
 const f=await setup(t),first=await f.start(),p=await(await first.request('/api/projects',{name:'冷启动恢复',width:512,height:512})).json(),target=join(f.temporary,'冷启动目标');
 assert.equal((await migrate(first,target)).status,200);const pending=await fs.readFile(first.location.configFile,'utf8');
 const failed=await f.start({fs:{...fs,async rename(from,to){if(to===first.location.configFile)throw Object.assign(new Error('denied'),{code:'EACCES'});return fs.rename(from,to);}}});
 assert.equal(failed.location.root,first.location.root);assert.equal(await fs.readFile(first.location.configFile,'utf8'),pending);
 await fs.writeFile(join(target,p.id,'project.json'),'corrupt');
 const corrupt=await f.start();assert.equal(corrupt.location.root,first.location.root);assert.equal(await fs.readFile(first.location.configFile,'utf8'),pending);
 assert.match((await(await corrupt.request('/api/data-location')).json()).message,/未切换/);
});

test('连续两次迁移保留已校验路径来源，源目录离线仍能保存新输入；索引损坏时拒绝读取旧位置',async t=>{
 const f=await setup(t),first=await f.start();let p=await(await first.request('/api/projects',{name:'连续迁移',width:512,height:512})).json();
 const png=await fs.readFile(new URL('../fixtures/panel.png',import.meta.url));p=await(await first.request(`/api/projects/${p.id}/references`,{name:'结构.png',role:'structure',png:png.toString('base64')})).json();
 const original=first.location.root,ref=p.referencePlanning.references[0],one=join(f.temporary,'第一次'),two=join(f.temporary,'第二次');
 assert.equal((await migrate(first,one)).status,200);const middle=await f.start();assert.equal((await migrate(middle,two)).status,200);const latest=await f.start();
 await fs.rename(original,original+'-保留');await fs.rename(one,one+'-保留');await latest.request(`/api/projects/${p.id}/open`,{});
 const body={pageId:p.pages[0].id,width:512,height:512,functions:'奖励界面',visualRequirements:'木质',structureReferenceId:ref.id};
 const saved=await latest.request(`/api/projects/${p.id}/visual-input`,body);assert.equal(saved.status,200,await saved.clone().text());
 const marker=join(two,'.layerscene-migration.json');await fs.appendFile(marker,' ');
 const damaged=await latest.request(`/api/projects/${p.id}/visual-input`,body);assert.equal(damaged.status,409);assert.match((await damaged.json()).error,/迁移索引/);
});

test('确认后目标出现同名用户记录时排他创建失败，已有记录原字节保持',async t=>{
 const f=await setup(t),first=await f.start();await first.request('/api/projects',{name:'排他目标',width:512,height:512});
 const target=join(f.temporary,'竞争目标'),marker=join(target,'.layerscene-migration.json');let raced=false;
 const controlled=await f.start({fs:{...fs,async writeFile(path,bytes,options){if(path===marker&&options?.flag==='wx'&&!raced){raced=true;await fs.writeFile(path,'用户已有记录');}return fs.writeFile(path,bytes,options);}}});
 assert.equal((await migrate(controlled,target)).status,500);assert.equal(await fs.readFile(marker,'utf8'),'用户已有记录');
 assert.equal((await f.start()).location.root,first.location.root);
});
