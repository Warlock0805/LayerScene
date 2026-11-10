import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {inspectCodexProgram} from '../../src/editor/client-connection.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import {startTestServer} from '../../test-support/test-server.js';

async function fixture(t,{bindingOptions={},clientOptions:clientOverrides={},codex={}}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-client-settings-')),privateDirectory=join(root,'private'),executable=join(root,'Codex.exe');
 let version='1.2.3',identity='signed-openai-codex',discovered=true,reachable=true,compatible=true,openStatus='verified',versionSource='application';const servers=[],opened=[];
 const clientOptions={privateDirectory,discover:async()=>discovered?executable:null,inspectProgram:async path=>({executable:path,version,versionSource,identity,reachable,compatible,capabilities:{open:{status:openStatus,detail:'系统注册已核对'}}}),...clientOverrides};
 async function start(){const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),clientOptions,codex,bindingOptions:{privateDirectory,openClient:async url=>{opened.push(url);return {status:'opened'};},...bindingOptions}}));servers.push(server);const html=await(await fetch(origin)).text(),token=/name="editor-token" content="([^"]+)"/.exec(html)[1];return {origin,async call(path,body){const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,value:await response.json()};}};}
 t.after(async()=>{for(const server of servers){server.closeAllConnections();await new Promise(r=>server.close(r));}await rm(root,{recursive:true,force:true});});
 return {root,privateDirectory,executable,start,opened,set(value){if(value.version)version=value.version;if(value.versionSource)versionSource=value.versionSource;if(value.identity)identity=value.identity;if('discovered'in value)discovered=value.discovered;if('reachable'in value)reachable=value.reachable;if('compatible'in value)compatible=value.compatible;if(value.openStatus)openStatus=value.openStatus;},...await start()};
}

test('连接设置展示已核实程序与分项能力，保存重开重新核验且可返回本地工程',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 await page.click('#client-settings-button');assert.equal(page.$('#client-program-path').value,f.executable);assert.match(page.$('#client-settings-summary').textContent,/1\.2\.3/);
 assert.match(page.$('#client-settings-checks').children.map(n=>n.textContent).join(' '),/登录状态：尚未验证.*真实聊天身份：尚未验证/);
 await page.click('#client-program-select');const saved=await f.call('/api/client-connection');assert.equal(saved.value.saved,true);assert.equal(saved.value.generation,1);assert.equal(saved.value.capabilities.prefill.status,'unknown');
 f.set({version:'1.2.4'});const restarted=await f.start(),rechecked=await restarted.call('/api/client-connection');assert.equal(rechecked.value.client.version,'1.2.4');assert.equal(rechecked.value.generation,1);
 await page.click('#client-settings-back');assert.equal(page.$('#home').hidden,false);
 const {value:project}=await f.call('/api/projects',{name:'本地创作',width:128,height:128});const work=await openEditorPage({origin:f.origin,projectId:project.id});t.after(()=>work.dispose());await work.click('#client-settings-button');await work.click('#client-settings-back');assert.equal(work.$('#editor').hidden,false);assert.equal(work.$('#project-title').textContent,'本地创作');
});

test('选择程序时使用Windows系统签名核验，其他PowerShell模块不妨碍准确拒绝非Codex程序',{skip:process.platform!=='win32'},async t=>{
 const f=await fixture(t,{clientOptions:{inspectProgram:inspectCodexProgram}}),moduleDirectory=join(f.root,'modules','Microsoft.PowerShell.Security');
 await mkdir(moduleDirectory,{recursive:true});
 await writeFile(join(moduleDirectory,'Microsoft.PowerShell.Security.psd1'),"@{ ModuleVersion='1.0.0'; RootModule='incompatible.psm1' }");
 await writeFile(join(moduleDirectory,'incompatible.psm1'),"throw '受控不兼容的其他PowerShell模块'");
 const previous=process.env.PSModulePath;process.env.PSModulePath=join(f.root,'modules')+';'+(previous??'');
 t.after(()=>{if(previous===undefined)delete process.env.PSModulePath;else process.env.PSModulePath=previous;});
 const rejected=await f.call('/api/client-connection/program',{executable:process.execPath});
 assert.equal(rejected.status,422,JSON.stringify(rejected.value));assert.match(rejected.value.error,/Codex产品与有效发布者签名核验/);
 assert.equal(f.opened.length,0);
});

test('手动选择不存在的真实程序时反馈客户端检查原因并保留原输入',{skip:process.platform!=='win32'},async t=>{
 const f=await fixture(t,{clientOptions:{inspectProgram:inspectCodexProgram}}),page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());
 await page.click('#client-settings-button');page.$('#client-program-path').value=join(f.root,'不存在的客户端.exe');await page.click('#client-program-select');
 assert.match(page.$('#client-settings-summary').textContent,/客户端程序检查失败.*位置.*权限/);assert.equal(page.$('#client-program-path').value,join(f.root,'不存在的客户端.exe'));
 await page.click('#client-settings-back');assert.equal(page.$('#home').hidden,false);assert.equal(f.opened.length,0);
});

test('发现失败可手动选择，拒绝不兼容或不可达程序并保全已保存选择',async t=>{
 const f=await fixture(t);f.set({discovered:false});const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());await page.click('#client-settings-button');assert.match(page.$('#client-settings-summary').textContent,/自动定位尚未取得.*手动填写.*重新检查/);assert.doesNotMatch(page.$('#client-settings-summary').textContent,/请安装|尚未安装|未安装/);
 page.$('#client-program-path').value=f.executable;await page.click('#client-program-select');assert.match(page.$('#client-settings-summary').textContent,/本机设置已保存/);const before=await readFile(join(f.privateDirectory,'client-connection.json'),'utf8');
 f.set({compatible:false});const incompatible=await f.call('/api/client-connection/program',{executable:join(f.root,'old.exe')});assert.equal(incompatible.status,422);assert.match(incompatible.value.error,/不兼容/);assert.equal(await readFile(join(f.privateDirectory,'client-connection.json'),'utf8'),before);
 f.set({compatible:true,reachable:false});page.$('#client-program-path').value=join(f.root,'missing.exe');await page.click('#client-program-select');assert.match(page.$('#client-settings-summary').textContent,/不可达/);assert.equal(page.$('#client-program-path').value,join(f.root,'missing.exe'));assert.equal(await readFile(join(f.privateDirectory,'client-connection.json'),'utf8'),before);
 await page.click('#client-settings-back');assert.equal(page.$('#home').hidden,false);
});

test('普通复查与暂时能力未知保留连接代次，可信身份改变才发布新代次，私有配置不进入网页',async t=>{
 const f=await fixture(t);await f.call('/api/client-connection/program',{executable:f.executable});const first=await f.call('/api/client-connection');assert.equal(first.value.generation,1);
 f.set({openStatus:'unknown'});const unknown=await f.call('/api/client-connection');assert.equal(unknown.value.generation,1);assert.equal(unknown.value.capabilities.open.status,'unknown');
 f.set({identity:'another-verified-client'});const changed=await f.call('/api/client-connection');assert.equal(changed.value.generation,2);assert.equal(JSON.stringify(changed.value).includes('another-verified-client'),false);assert.equal(JSON.stringify(changed.value).includes(f.privateDirectory),false);assert.equal((await f.call('/api/client-connection')).value.generation,2);
});

test('保存失败保全旧文件与选择，恢复权限后重开仍核验原程序',async t=>{
 const f=await fixture(t);await f.call('/api/client-connection/program',{executable:f.executable});const original=await readFile(join(f.privateDirectory,'client-connection.json'),'utf8'),retained=f.privateDirectory+'-retained';
 await rename(f.privateDirectory,retained);await writeFile(f.privateDirectory,'受控不可写配置目录');
 const failed=await f.call('/api/client-connection/program',{executable:join(f.root,'next.exe')});assert.equal(failed.status,503);assert.match(failed.value.error,/未保存.*原有效配置/);
 await rm(f.privateDirectory);await rename(retained,f.privateDirectory);assert.equal(await readFile(join(f.privateDirectory,'client-connection.json'),'utf8'),original);
 const restarted=await f.start(),saved=await restarted.call('/api/client-connection');assert.equal(saved.value.client.executable,f.executable);assert.equal(saved.value.generation,1);
});

test('连接弹窗隔离背景并返回焦点，重新检查保留待保存路径且检查本身不触发外部业务',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,nativeFocus:true});t.after(()=>page.dispose());page.$('header').inert=false;await page.click('#client-settings-button');assert.equal(page.$('header').inert,true);assert.equal(page.document.activeElement.id,'client-settings-back');
 page.$('#client-program-path').value=join(f.root,'待确认.exe');await page.click('#client-settings-check');assert.equal(page.$('#client-program-path').value,join(f.root,'待确认.exe'));
 const result=await f.call('/api/client-connection');assert.equal(result.value.capabilities.message.status,'unknown');assert.equal(result.value.capabilities.imageGeneration.status,'unknown');
 page.$('#client-settings').onkeydown({key:'Escape',preventDefault(){},stopPropagation(){}});assert.equal(page.$('#client-settings').hidden,true);assert.equal(page.$('header').inert,false);assert.equal(page.document.activeElement.id,'client-settings-button');
});

test('工程备份与独立恢复只携带创作内容，另一用户服务不继承本机连接',async t=>{
 const f=await fixture(t);await f.call('/api/client-connection/program',{executable:f.executable});const {value:project}=await f.call('/api/projects',{name:'分享素材工程',width:128,height:128});const archive=await f.call(`/api/projects/${project.id}/backup`,{});assert.equal(archive.status,200);assert.equal(JSON.stringify(archive.value).includes('client-connection.json'),false);assert.equal(JSON.stringify(archive.value).includes(f.executable),false);
 const other=await fixture(t);other.set({discovered:false});const restored=await other.call('/api/project-import',{archive:archive.value});assert.equal(restored.status,201);const status=await other.call('/api/client-connection');assert.equal(status.value.saved,false);assert.equal(status.value.generation,0);assert.equal(status.value.status,'unconfigured');
});

test('配置版本无法识别时重复检查均保留原文件与失败状态',async t=>{
 const f=await fixture(t);await f.call('/api/client-connection/program',{executable:f.executable});const file=join(f.privateDirectory,'client-connection.json'),future=JSON.stringify({schemaVersion:9,executable:f.executable,generation:42,identity:'future-identity'});await writeFile(file,future);const restarted=await f.start();
 for(let i=0;i<2;i++){const state=await restarted.call('/api/client-connection');assert.equal(state.value.status,'unavailable');assert.match(state.value.message,/配置/);assert.equal(await readFile(file,'utf8'),future);}
});

test('已保存的程序须与有效系统打开目标一致，能力失败保留原连接单且修复检查不自动重开',async t=>{
 const f=await fixture(t),{value:project}=await f.call('/api/projects',{name:'设置绑定联动',width:128,height:128}),page=await openEditorPage({origin:f.origin,projectId:project.id});t.after(()=>page.dispose());
 await page.click('#client-settings-button');await page.click('#client-program-select');await page.click('#client-settings-back');assert.equal(f.opened.length,0);
 f.set({openStatus:'unavailable'});await page.click('#conversation-button');await page.click('#conversation-bind-project');assert.equal(f.opened.length,0);await page.click('#conversation-bind-project');assert.equal(f.opened.length,0);
 const failed=await f.call(`/api/projects/${project.id}/manual-binding`);assert.equal(failed.value.operation.state,'open-failed');assert.equal(failed.value.bound,false);
 f.set({openStatus:'verified'});await f.call('/api/client-connection');await page.click('#conversation-binding-check');assert.equal(f.opened.length,0);assert.equal((await f.call(`/api/projects/${project.id}/manual-binding`)).value.operation.id,failed.value.operation.id);
 await page.click('#conversation-binding-cancel');await page.click('#conversation-bind-project');await page.click('#conversation-bind-project');assert.equal(f.opened.length,1);assert.equal((await f.call(`/api/projects/${project.id}/manual-binding`)).value.operation.state,'awaiting-return');
});

function trustedHost(){
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');return {verifyIdentity:async({proof,challenge})=>{if(!proof||!verify(null,Buffer.from(JSON.stringify(proof.context)),publicKey,Buffer.from(proof.signature,'base64'))||proof.context.operationId!==challenge.operationId||proof.context.digest!==challenge.digest)throw new Error('可信边界拒绝');return proof.context;},proof:order=>{const context={operationId:order.id,digest:order.digest,host:'controlled-host',projectId:'real-project',projectName:'受控真实项目',threadId:'planning-chat',threadTitle:'规划聊天'};return {context,signature:sign(null,Buffer.from(JSON.stringify(context)),privateKey).toString('base64')};}};
}
async function callback(f,native,project){const state=await f.call(`/api/projects/${project.id}/manual-binding`),order=JSON.parse(await readFile(join(f.privateDirectory,'.connection-orders',state.value.operation.id+'.json'),'utf8'));return {order,async send(){const response=await fetch(f.origin+`/api/manual-binding/${order.id}/result`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+order.callbackToken},body:JSON.stringify({projectId:project.id,operationId:order.id,digest:order.digest,proof:native.proof(order)})});return {status:response.status,value:await response.json()};}};}

test('连接身份代次变化后旧单可信回写仍拒绝绑定，原单保留且不重开',async t=>{
 const native=trustedHost(),f=await fixture(t,{bindingOptions:{verifyIdentity:native.verifyIdentity}}),{value:project}=await f.call('/api/projects',{name:'旧连接保护',width:128,height:128});await f.call('/api/client-connection/program',{executable:f.executable});await f.call(`/api/projects/${project.id}/manual-binding/begin`,{confirmed:true});const result=await callback(f,native,project);assert.equal(f.opened.length,1);
 f.set({identity:'next-verified-client'});assert.equal((await f.call('/api/client-connection')).value.generation,2);const rejected=await result.send();assert.equal(rejected.status,409);assert.match(rejected.value.error,/连接代次/);const state=await f.call(`/api/projects/${project.id}/manual-binding`);assert.equal(state.value.bound,false);assert.equal(state.value.operation.id,result.order.id);assert.equal(f.opened.length,1);
});

test('真实设置界面保存后沿01完整受控回写绑定，普通版本复查可继续，身份改变保留记录待核对',async t=>{
 const native=trustedHost(),f=await fixture(t,{bindingOptions:{verifyIdentity:native.verifyIdentity}}),{value:project}=await f.call('/api/projects',{name:'完整设置绑定链',width:128,height:128}),page=await openEditorPage({origin:f.origin,projectId:project.id});t.after(()=>page.dispose());page.$('#codex-instruction').value='保留的本地输入';
 await page.click('#client-settings-button');await page.click('#client-program-select');await page.click('#client-settings-back');await page.click('#conversation-button');await page.click('#conversation-bind-project');assert.equal(f.opened.length,0);await page.click('#conversation-bind-project');assert.equal(f.opened.length,1);
 const result=await callback(f,native,project);assert.equal(result.order.connectionGeneration,1);f.set({version:'1.2.4'});assert.equal((await f.call('/api/client-connection')).value.generation,1);const bound=await result.send();assert.equal(bound.status,200);assert.equal(bound.value.bound,true);assert.equal(bound.value.project.conversationBindings.planning.current.connectionGeneration,1);assert.equal((await result.send()).value.bound,true);assert.equal(f.opened.length,1);
 const restarted=await f.start();await restarted.call(`/api/projects/${project.id}/open`,{});await restarted.call('/api/client-connection');assert.equal((await restarted.call(`/api/projects/${project.id}/manual-binding`)).value.bound,true);assert.equal(f.opened.length,1);
 await page.click('#conversation-binding-check');await page.click('#conversation-back');assert.equal(page.$('#codex-instruction').value,'保留的本地输入');assert.equal(page.$('#editor').hidden,false);assert.equal((await f.call(`/api/projects/${project.id}`)).value.instanceEditing,undefined);
 f.set({identity:'changed-verified-identity'});await f.call('/api/client-connection');const outdated=await f.call(`/api/projects/${project.id}/manual-binding`);assert.equal(outdated.value.savedBinding,true);assert.equal(outdated.value.bound,false);assert.equal(outdated.value.bindingStatus,'saved-unverified');assert.equal(f.opened.length,1);
});

test('程序文件版本与应用版本分源展示，文件版本不表示应用兼容性已核验',async t=>{
 const f=await fixture(t);f.set({version:'155.0.8059.80',versionSource:'program-file'});const page=await openEditorPage({origin:f.origin});t.after(()=>page.dispose());await page.click('#client-settings-button');
 const checked=await f.call('/api/client-connection');assert.equal(checked.value.client.versionSource,'program-file');assert.match(page.$('#client-settings-summary').textContent,/程序文件版本：155\.0\.8059\.80；应用版本尚未核验/);assert.equal(checked.value.capabilities.identity.status,'unknown');
 f.set({version:'26.1013.40934',versionSource:'application'});await page.click('#client-settings-check');assert.match(page.$('#client-settings-summary').textContent,/应用版本：26\.1013\.40934/);assert.doesNotMatch(page.$('#client-settings-summary').textContent,/应用版本尚未核验/);
});

test('设置能力未知时仍可沿受支持契约接入同一工程主聊天，复查及重开保留双职责且不派发业务',async t=>{
 const sent=[],f=await fixture(t,{codex:{
  verifyCurrentSession:async({proof,challenge})=>({host:'local',projectId:challenge.expectedProject.projectId,projectName:'受控宿主项目',threadId:proof.threadId,threadTitle:'工程主聊天',operationId:challenge.operationId,digest:challenge.digest}),
  transport:{async submit(envelope){sent.push(envelope);return {accepted:true};}}
 }}),{value:project}=await f.call('/api/projects',{name:'主聊天设置联动',width:128,height:128}),base=`/api/projects/${project.id}`,page=await openEditorPage({origin:f.origin,projectId:project.id});t.after(()=>page.dispose());
 page.$('#codex-instruction').value='保留的本地创作输入';f.set({openStatus:'unavailable'});
 await page.click('#client-settings-button');await page.click('#client-program-select');await page.click('#client-settings-back');
 const settings=await f.call('/api/client-connection');assert.equal(settings.value.capabilities.open.status,'unavailable');assert.equal(settings.value.capabilities.identity.status,'unknown');assert.equal(settings.value.generation,1);
 const input={confirmed:true,role:'planning',operationId:'settings-current-main',codexProjectId:'controlled-project'};
 assert.equal((await f.call(base+'/current-session/begin',input)).status,200);
 const completed=await f.call(base+'/current-session/complete',{confirmed:true,operationId:input.operationId,threadId:'controlled-main-chat'});assert.equal(completed.status,200,JSON.stringify(completed.value));assert.equal(completed.value.operation.state,'ready');
 const reused=await f.call(base+'/current-session/reuse',{confirmed:true,role:'editing'});assert.equal(reused.status,200,JSON.stringify(reused.value));assert.equal(reused.value.reused,true);
 const before=(await f.call(base+'/conversations')).value;assert.equal(before.planning.current.threadId,'controlled-main-chat');assert.equal(before.editing.current.threadId,'controlled-main-chat');
 f.set({version:'1.2.4',openStatus:'unknown'});await page.click('#client-settings-button');await page.click('#client-settings-check');await page.click('#client-settings-back');assert.equal((await f.call('/api/client-connection')).value.generation,1);
 const restarted=await f.start();await restarted.call(base+'/open',{});assert.equal((await restarted.call('/api/client-connection')).value.generation,1);
 assert.deepEqual((await restarted.call(base+'/conversations')).value,before);assert.equal((await restarted.call(base+'/manual-binding')).value.bound,true);
 assert.equal(page.$('#codex-instruction').value,'保留的本地创作输入');assert.equal(page.$('#editor').hidden,false);assert.equal(f.opened.length,0);assert.equal(sent.length,0);
 f.set({identity:'changed-main-chat-client'});assert.equal((await restarted.call('/api/client-connection')).value.generation,2);
 const outdated=await restarted.call(base+'/current-session/complete',{confirmed:true,operationId:input.operationId,threadId:'controlled-main-chat'});assert.equal(outdated.status,409);assert.match(outdated.value.error,/连接代次/);const retained=(await restarted.call(base+'/conversations')).value;for(const role of ['planning','editing']){assert.deepEqual(retained[role].current,before[role].current);assert.deepEqual(retained[role].associations,before[role].associations);}assert.equal(sent.length,0);
});
