import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createScopedArtifacts} from '../../src/editor/scoped-artifacts.js';
import {createWorkflowRuntime} from '../../src/editor/component-runtime.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {createQueueTransport} from '../../src/bridge/queue-transport.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {openDataLocation} from '../../src/editor/data-location.js';

async function setup(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'叠境 资料-')));t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 const install=join(root,'工具 安装'),data=join(root,'本机 数据');
 await mkdir(install,{recursive:true});for(const path of ['AGENTS.md','CONTEXT.md','docs/adr/0003-project-and-interface-conversations.md','docs/adr/0006-design-and-component-conversations.md','docs/adr/0008-current-chat-coordination.md','docs/codex-editing.md']){await mkdir(resolve(install,path,'..'),{recursive:true});await writeFile(join(install,path),path+' 版本一');}
 const service=new ProjectService(data),project=await service.create({name:'奖励弹窗',width:100,height:100});
 const binding={id:'binding-1',host:'host-1',projectId:'other-project',threadId:'thread-1',cwd:join(root,'其他 项目')};
 return {root,install,data,service,project,binding,id:project.id,input:{kind:'editing',role:'editing',pageId:project.pages[0].id}};
}
const allowed=async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(f=>({path:f.path,sha256:f.sha256,readable:true}))});
test('其他Codex项目收到安装规则及工程资料的绝对路径、版本与摘要，服务可读仍需宿主核验',async t=>{
 const f=await setup(t),unchecked=await createScopedArtifacts({service:f.service,installationRoot:f.install}).check(f);
 assert.equal(unchecked.checks.find(c=>c.id==='artifacts').ready,true);
 assert.equal(unchecked.checks.find(c=>c.id==='artifact-access').status,'unverified');
 const result=await createScopedArtifacts({service:f.service,installationRoot:f.install,verifyHostAccess:allowed}).check(f);
 assert.ok(result.checks.every(c=>c.ready));assert.equal(result.manifest.locations.installation,f.install);
 assert.equal(result.manifest.locations.data,f.data);assert.equal(result.manifest.locations.project,f.service.directory(f.id));assert.equal(result.manifest.locations.codexWorkspace.directory,f.binding.cwd);
 const protocol=result.manifest.files.find(file=>file.relativePath==='docs/codex-editing.md');assert.equal(protocol.path,join(f.install,'docs/codex-editing.md'));assert.match(protocol.sha256,/^[a-f0-9]{64}$/);assert.equal(protocol.version,protocol.sha256);
 assert.ok(result.manifest.files.every(file=>!file.path.startsWith(f.binding.cwd)));
});
test('仅核对本次选定素材；摘要变化阻止提交并列出恢复动作，不读取任意外部路径',async t=>{
 const f=await setup(t),path=join(f.service.directory(f.id),'references','选择 原图.png'),bytes=Buffer.from('original image');await mkdir(resolve(path,'..'),{recursive:true});await writeFile(path,bytes);
 const reference={id:'selected',path,file:'references/选择 原图.png',sha256:createHash('sha256').update(bytes).digest('hex')};f.service.current(f.id).referencePlanning={references:[reference,{id:'unselected',path:join(f.root,'missing.png'),sha256:'a'.repeat(64)}]};
 f.input.context={projectId:f.id,referenceIds:['selected']};const checker=createScopedArtifacts({service:f.service,installationRoot:f.install,verifyHostAccess:allowed});
 const checked=await checker.check(f);assert.ok(checked.checks.every(c=>c.ready));assert.ok(checked.manifest.files.some(file=>file.path===path));
 await writeFile(path,'changed image');const changed=await checker.check(f);assert.equal(changed.checks[0].ready,false);assert.match(changed.checks[0].files[0].message,/摘要/);assert.match(changed.checks[0].files[0].action,/恢复原素材/);
 f.input.context={references:[{path:join(f.install,'CONTEXT.md'),sha256:'a'.repeat(64)}]};const escaped=await checker.check(f);assert.equal(escaped.checks[0].ready,false);assert.match(escaped.checks[0].files[0].message,/当前工程/);
});
test('新安装位置使用当前协议；历史交接保留原位置与指纹；缺失和宿主拒绝仅影响本次操作',async t=>{
 const f=await setup(t),checker=createScopedArtifacts({service:f.service,installationRoot:f.install,verifyHostAccess:allowed});
 const old=(await checker.check(f)).manifest,frozen=structuredClone(old),next=join(f.root,'新安装');await mkdir(next);for(const file of old.files.filter(file=>file.source==='installation')){await mkdir(dirname(file.path.replace(f.install,next)),{recursive:true});await writeFile(file.path.replace(f.install,next),'发布版本二');}
 const current=await createScopedArtifacts({service:f.service,installationRoot:next,verifyHostAccess:allowed}).check(f);assert.ok(current.checks.every(c=>c.ready));assert.notEqual(current.manifest.files[0].sha256,old.files[0].sha256);assert.deepEqual(old,frozen);
 const denied=await createScopedArtifacts({service:f.service,installationRoot:next,verifyHostAccess:async()=>({status:'denied',message:'当前宿主未授权工具目录'})}).check(f);assert.equal(denied.checks.at(-1).status,'denied');assert.ok(denied.checks.at(-1).files.length);
 await rm(join(next,'docs/codex-editing.md'));const missing=await createScopedArtifacts({service:f.service,installationRoot:next,verifyHostAccess:allowed}).check(f);assert.equal(missing.checks[0].ready,false);assert.match(missing.checks[0].files[0].message,/缺失/);
 f.input.kind='manual-binding';assert.ok((await createScopedArtifacts({service:f.service,installationRoot:next,verifyHostAccess:allowed}).check(f)).checks.every(c=>c.ready));
});
test('组件任务交接真实随附规则的全部文件及发布指纹，指定历史版本缺失时阻止替用',async t=>{
 const f=await setup(t),runtime=createWorkflowRuntime(),rules=await runtime.requireWorkflow();f.input={kind:'component-generation',context:{workflow:rules}};
 await writeFile(join(f.install,'docs/component-generation.md'),'组件执行协议');
 await writeFile(join(f.install,'docs/component-image-coordination.md'),'图片级组件执行协议');
 const checker=createScopedArtifacts({service:f.service,installationRoot:f.install,workflowRuntime:runtime,verifyHostAccess:allowed});
 const checked=await checker.check(f);assert.ok(checked.checks.every(c=>c.ready));assert.equal(checked.manifest.workflow.fingerprint,rules.fingerprint);assert.ok(checked.manifest.files.some(file=>file.path===rules.skillFile));
 assert.match(checked.manifest.files.find(file=>file.relativePath==='docs/component-image-coordination.md')?.sha256??'',/^[a-f0-9]{64}$/);
 f.input.context.workflow={...rules,version:'历史未提供版本'};const missing=await checker.check(f);assert.equal(missing.checks[0].ready,false);assert.match(missing.checks[0].files.at(-1).message,/历史未提供版本/);
});
test('独立恢复副本的新交接使用校验后的当前素材，原参考和历史交接保持原路径',async t=>{
 const f=await setup(t),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));await f.service.importPng(f.id,{name:'原始素材',bytes:png});
 const version=f.service.current(f.id).versions[0],reference={path:join(f.service.directory(f.id),version.originalFile),sha256:version.sha256};
 const oldManifest=(await createScopedArtifacts({service:f.service,installationRoot:f.install,verifyHostAccess:allowed}).check({...f,input:{kind:'editing',references:[reference]}})).manifest;
 const archive=await f.service.backupProject(f.id),copy=new ProjectService(join(f.root,'独立 副本')),{project}=await copy.importProject({archive});
 const oldPath=reference.path,original=structuredClone(oldManifest);await rm(f.data,{recursive:true,force:true});
 const current=await createScopedArtifacts({service:copy,installationRoot:f.install,verifyHostAccess:allowed}).check({id:project.id,input:{kind:'editing',references:[reference]},binding:f.binding});
 assert.ok(current.checks.every(c=>c.ready),JSON.stringify(current.checks));assert.ok(current.manifest.files.some(file=>file.path===join(copy.directory(project.id),version.originalFile)));assert.equal(reference.path,oldPath);assert.deepEqual(oldManifest,original);
 const index=join(copy.directory(project.id),'.portable/index.json');await writeFile(index,'tampered');const corrupted=await createScopedArtifacts({service:copy,installationRoot:f.install,verifyHostAccess:allowed}).check({id:project.id,input:{kind:'editing',references:[reference]},binding:f.binding});assert.equal(corrupted.checks[0].ready,false);assert.match(corrupted.checks[0].files[0].message,/索引/);
});
test('原请求再派发前核对同一冻结资料，协议变化不能用当前版本改写原合同',async t=>{
 const f=await setup(t),checker=createScopedArtifacts({service:f.service,installationRoot:f.install,verifyHostAccess:allowed}),frozen=(await checker.check(f)).manifest,original=structuredClone(frozen);
 await writeFile(join(f.install,'docs/codex-editing.md'),'当前协议二');
 const result=await checker.verifyFrozen({...f,manifest:frozen});assert.equal(result.checks[0].ready,false);assert.match(result.checks[0].files[0].message,/摘要/);assert.deepEqual(frozen,original);
});
test('公开预检和实际界面显示必要资料及恢复动作；待授权保留原输入，核实后单独提交一次',async t=>{
 const f=await setup(t),sent=[];let access=false,confirmDispatch;const delivered=new Promise(resolve=>confirmDispatch=resolve);
 const planning=createReferencePlanning(f.service);await planning.upload(f.id,{name:'另一个页面的参考.png',role:'structure',png:(await readFile(new URL('../fixtures/panel.png',import.meta.url))).toString('base64')});await rm(planning.state(f.id).references[0].path);
 await f.service.addText(f.id,{content:'领取'});await f.service.selectCodexProject(f.id,{actor:'user',host:'host-1',projectId:'other-project',name:'其他项目'});
 for(const role of ['planning','editing'])await f.service.bindConversation(f.id,{actor:'user',role,pageId:f.project.pages[0].id,operationId:'bind-'+role,evidence:'受控宿主身份',binding:{host:'host-1',projectId:'other-project',threadId:role==='planning'?'00000000-0000-0000-0000-000000000031':'00000000-0000-0000-0000-000000000032',title:role}});
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.data,service:f.service,artifactOptions:{installationRoot:f.install},codex:{verifyAvailability:async({binding,connectionGeneration})=>({host:binding.host,projectId:binding.projectId,threadId:binding.threadId,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),transport:{async submit(e){sent.push(e);confirmDispatch();return {receipt:'受控接收'};}},checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback','imageRead','imageGeneration'].map(k=>[k,{status:'verified'}])),verifyHostAccess:async value=>access?allowed(value):{status:'denied',message:'当前宿主待授权工具目录'}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const response=await fetch(origin+`/api/projects/${f.id}/conversations/preflight`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({role:'editing',pageId:f.project.pages[0].id})}),preflight=await response.json();assert.equal(preflight.ready,false);assert.equal(preflight.checks.at(-1).status,'denied');
 const page=await openEditorPage({origin,projectId:f.id});t.after(()=>page.dispose());await page.click('.instance');page.$('#codex-instruction').value='保留中文修改';await page.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();assert.equal(sent.length,0);assert.equal(page.$('#codex-instruction').value,'保留中文修改');
 await page.click('#conversation-button');await page.click('#conversation-editing-preflight');assert.match(page.$('#conversation-status').textContent,/AGENTS\.md/);assert.match(page.$('#conversation-status').textContent,/授权.*重新检查/);
 await page.click('#conversation-back');assert.equal(page.$('#codex-instruction').value,'保留中文修改');assert.equal(sent.length,0);
 access=true;await page.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();await delivered;assert.equal(sent.length,1);assert.ok(sent[0].context.artifactManifest);assert.ok(sent[0].conversation.handoff.artifacts.files.some(file=>file.path===join(f.install,'docs/codex-editing.md')));
 assert.ok(sent[0].context.artifactManifest.files.some(file=>file.path===join(f.install,'docs/adr/0008-current-chat-coordination.md')),'正式业务交接安装目录的现行工程主聊天规则');
 const connection=await(await fetch(origin+'/api/codex/binding',{headers:{'X-LayerScene-Token':token}})).json(),deadline=Date.now()+5000;let persisted;
 do{persisted=await(await fetch(origin+'/api/codex/requests/'+sent[0].requestId,{headers:{'X-LayerScene-Session':connection.sessionToken}})).json();if(persisted.status!=='submitting')break;await new Promise(r=>setTimeout(r,10));}while(Date.now()<deadline);
 assert.equal(persisted.status,'queued',persisted.error);assert.equal(persisted.requestId,sent[0].requestId);assert.equal(sent.length,1);
});
test('实际消息采用冻结manifest解析协议，规则不依赖接收聊天工作目录',async t=>{
 const f=await setup(t),manifest=(await createScopedArtifacts({service:f.service,installationRoot:f.install,verifyHostAccess:allowed}).check(f)).manifest;
 const peer=join(f.root,'接收消息.mjs'),log=join(f.root,'received.txt');await writeFile(peer,`import {writeFile} from 'node:fs/promises';await writeFile(process.argv[2],process.argv[process.argv.indexOf('--message')+1]);`);
 await createQueueTransport({executable:process.execPath,prefixArgs:[peer,log]}).submit({requestId:'scoped-message',targetThreadId:'00000000-0000-0000-0000-000000000032',text:'修改文字',context:{kind:'editing',artifactManifest:manifest},callback:{url:'http://127.0.0.1:1/result',token:'controlled-secret'}});
 const message=await readFile(log,'utf8');assert.match(message,/artifactManifest.*绝对/);assert.match(message,/当前工作目录/);assert.match(message,/摘要.*停止/);
});

test('公开预检在宿主核验期间规则改变时阻止提交并提示恢复动作',async t=>{
 const f=await setup(t),sent=[];await f.service.selectCodexProject(f.id,{actor:'user',host:'host-1',projectId:'other-project',name:'其他项目'});
 for(const role of ['planning','editing'])await f.service.bindConversation(f.id,{actor:'user',role,pageId:f.project.pages[0].id,operationId:'bind-'+role,evidence:'受控宿主身份',binding:{host:'host-1',projectId:'other-project',threadId:role==='planning'?'00000000-0000-0000-0000-000000000031':'00000000-0000-0000-0000-000000000032',title:role}});
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.data,service:f.service,artifactOptions:{installationRoot:f.install},codex:{verifyAvailability:async({binding,connectionGeneration})=>({host:binding.host,projectId:binding.projectId,threadId:binding.threadId,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),transport:{async submit(e){sent.push(e);return {}; }},checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback'].map(k=>[k,{status:'verified'}])),verifyHostAccess:async value=>{await writeFile(join(f.install,'docs/codex-editing.md'),'宿主核验期间改变的协议');return allowed(value);}}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],response=await fetch(origin+`/api/projects/${f.id}/conversations/preflight`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({role:'editing',pageId:f.project.pages[0].id})}),preflight=await response.json();
 assert.equal(preflight.ready,false);const blocked=preflight.checks.find(c=>c.id==='artifacts');assert.equal(blocked.status,'blocked');assert.match(blocked.files[0].message,/核验期间.*摘要/);assert.match(blocked.action,/重新检查/);assert.equal(sent.length,0);
});
test('发送前宿主核验期间协议发生变化时保全原请求并阻止外部投递',async t=>{
 const f=await setup(t),sent=[];await f.service.addText(f.id,{content:'领取'});await f.service.selectCodexProject(f.id,{actor:'user',host:'host-1',projectId:'other-project',name:'其他项目'});
 for(const role of ['planning','editing'])await f.service.bindConversation(f.id,{actor:'user',role,pageId:f.project.pages[0].id,operationId:'bind-'+role,evidence:'受控宿主身份',binding:{host:'host-1',projectId:'other-project',threadId:role==='planning'?'00000000-0000-0000-0000-000000000031':'00000000-0000-0000-0000-000000000032',title:role}});
 const {server,origin}=await startTestServer(()=>createEditorServer({root:f.data,service:f.service,artifactOptions:{installationRoot:f.install},codex:{verifyAvailability:async({binding,connectionGeneration})=>({host:binding.host,projectId:binding.projectId,threadId:binding.threadId,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),transport:{async submit(e){sent.push(e);return {}; }},checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback'].map(k=>[k,{status:'verified'}])),verifyHostAccess:async value=>{if(value.input?.artifactManifest)await writeFile(join(f.install,'docs/codex-editing.md'),'changed during host access');return allowed(value);}}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],headers={'Content-Type':'application/json','X-LayerScene-Token':token},binding=await(await fetch(origin+'/api/codex/binding',{headers})).json();headers['X-LayerScene-Session']=binding.sessionToken;
 const p=f.service.current(f.id),response=await fetch(origin+'/api/codex/requests',{method:'POST',headers,body:JSON.stringify({requestId:'protocol-race',text:'改成马上领取',context:{projectId:f.id,pageId:p.pages[0].id,instanceId:p.pages[0].instances[0].id,inputRevision:p.revision,targetSnapshot:p.pages[0].instances[0]}})});assert.equal(response.status,202);
 let record;for(let n=0;n<100;n++){record=await(await fetch(origin+'/api/codex/requests/protocol-race',{headers})).json();if(record.status!=='submitting')break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(record.status,'failed');assert.match(record.error,/摘要/);assert.equal(sent.length,0);assert.equal(record.context.artifactManifest.files.find(file=>file.relativePath==='docs/codex-editing.md').sha256,createHash('sha256').update('docs/codex-editing.md 版本一').digest('hex'));
});
test('稳定数据目录迁移启用后按受验证索引定位新任务，旧素材记录保持原路径',async t=>{
 const f=await setup(t),options={env:{LOCALAPPDATA:join(f.root,'本机 用户')},platform:'win32',userHome:f.root,installationRoot:f.install},location=await openDataLocation(options),service=new ProjectService(location.root),p=await service.create({name:'迁移工程',width:512,height:512}),planning=createReferencePlanning(service);
 await planning.upload(p.id,{name:'参考原图.png',role:'structure',png:(await readFile(new URL('../fixtures/panel.png',import.meta.url))).toString('base64')});const reference=structuredClone(planning.state(p.id).references[0]),target=join(f.root,'迁移后的 数据');
 const plan=await location.inspectMigration({directory:target},service);await location.migrate({directory:target,inspectionId:plan.inspectionId,confirmed:true},service);
 const active=await openDataLocation(options),next=new ProjectService(active.root);next.resolveDataArtifact=active.resolveArtifact;await next.open(p.id);await rm(location.root,{recursive:true,force:true});
 const result=await createScopedArtifacts({service:next,installationRoot:f.install,verifyHostAccess:allowed}).check({id:p.id,input:{kind:'editing',referenceIds:[reference.id]},binding:f.binding});
 assert.ok(result.checks.every(c=>c.ready),JSON.stringify(result.checks));assert.ok(result.manifest.files.some(file=>file.path===join(target,p.id,reference.file)));assert.equal(next.current(p.id).referencePlanning.references[0].path,reference.path);
});
