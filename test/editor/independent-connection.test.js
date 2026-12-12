import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {createEditorServer} from '../../src/editor/server.js';
import {openDataLocation} from '../../src/editor/data-location.js';
import {startTestServer} from '../../test-support/test-server.js';
import {labeledPng} from '../../test-support/labeled-png.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const originalPlanning='00000000-0000-0000-0000-000000000121';
const originalEditing='00000000-0000-0000-0000-000000000122';
const replacementPlanning='00000000-0000-0000-0000-000000000123';
const replacementEditing='00000000-0000-0000-0000-000000000124';

// 只替代外部系统与宿主：工程、HTTP、文件、路由和页面模块保持真实执行。
async function setup(t,{trustedIdentity=true,timeoutMs=10}={}){
 const temporary=await realpath(await mkdtemp(join(tmpdir(),'ls-independent-')));
 const options={env:{LOCALAPPDATA:join(temporary,'本机 用户')},platform:'win32',userHome:temporary,installationRoot:join(temporary,'安装 版本一')};
 const executable=join(temporary,'受控 Codex.exe'),opened=[],envelopes=[],servers=[],dispatchWaiters=new Set();
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');let version='1.2.3';
 t.after(async()=>{for(const waiter of dispatchWaiters)clearTimeout(waiter.timer);for(const server of servers){server.closeAllConnections();await new Promise(r=>server.close(r));}await rm(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:30});});
 const waitForDispatch=count=>envelopes.length>=count?Promise.resolve():new Promise((resolve,reject)=>{const waiter={count,resolve,timer:setTimeout(()=>{dispatchWaiters.delete(waiter);reject(Error(`受控外部边界仅收到${envelopes.length}/${count}条请求`));},10000)};dispatchWaiters.add(waiter);});
 const proof=context=>({context,signature:sign(null,Buffer.from(JSON.stringify(context)),privateKey).toString('base64')});
 const verifyIdentity=async({proof,challenge})=>{
  if(!proof||!verify(null,Buffer.from(JSON.stringify(proof.context)),publicKey,Buffer.from(proof.signature,'base64')))throw Error('受控外部证明验签失败');
  assert.equal(proof.context.operationId,challenge.operationId);assert.equal(proof.context.digest,challenge.digest);
  return proof.context;
 };
 async function start(extra={}){
  const location=await openDataLocation({...options,...extra});
  const running=await startTestServer(()=>createEditorServer({root:location.root,dataLocation:location,
   clientOptions:{privateDirectory:location.privateDirectory,discover:async()=>executable,inspectProgram:async path=>({executable:path,identity:'controlled-codex-publisher',version,reachable:true,compatible:true,capabilities:{open:{status:'verified',detail:'受控系统打开边界'}}})},
   bindingOptions:{privateDirectory:location.privateDirectory,openClient:async url=>{opened.push(url);return {status:'opened'};},...(trustedIdentity?{verifyIdentity}:{})},
   codex:{routing:true,timeoutMs,transport:{async submit(envelope){envelopes.push(envelope);for(const waiter of dispatchWaiters)if(envelopes.length>=waiter.count){clearTimeout(waiter.timer);dispatchWaiters.delete(waiter);waiter.resolve();}return {receipt:'controlled-external-queue'};}},
    checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(id=>[id,{status:'verified',evidence:'受控外部宿主'}])),
    verifyAvailability:async({binding,connectionGeneration})=>({host:binding.host,threadId:binding.threadId,projectId:binding.projectId,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),
    verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(file=>({path:file.path,sha256:file.sha256,readable:true}))})}
  }));
  servers.push(running.server);
  const html=await(await fetch(running.origin)).text(),token=/name="editor-token" content="([^"]+)"/.exec(html)[1];
  const request=(path,body,headers={})=>fetch(running.origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});
  const call=async(path,body,headers)=>{const response=await request(path,body,headers);return {status:response.status,...await response.json()};};
  return {...running,location,request,call};
 }
 async function receive(s,projectId,{project='project-a',thread=originalPlanning}={}){
  const state=await s.call(`/api/projects/${projectId}/manual-binding`);
  const order=JSON.parse(await readFile(join(s.location.privateDirectory,'.connection-orders',state.operation.id+'.json'),'utf8'));
  const context={operationId:order.id,digest:order.digest,host:'controlled-local',projectId:project,projectName:project==='project-a'?'原项目':'新项目',threadId:thread,threadTitle:project==='project-a'?'原规划聊天':'新规划聊天'};
  return {order,async send(){return s.call(`/api/manual-binding/${order.id}/result`,{projectId,operationId:order.id,digest:order.digest,proof:proof(context)},{Authorization:'Bearer '+order.callbackToken});}};
 }
 async function prepareEditing(s,p,threadId,operationId){
  const start=envelopes.length;
  const prepared=await s.call(`/api/projects/${p.id}/conversations/ensure`,{operationId,role:'editing',pageId:p.pages[0].id,confirmed:true});
  assert.equal(prepared.status,200,JSON.stringify(prepared));
  await waitForDispatch(start+1);const envelope=envelopes[start];assert.ok(envelope?.management);
  const auth={Authorization:'Bearer '+envelope.management.token};
  const send=(action,body)=>s.call(envelope.management.url+'/'+action,{inputDigest:envelope.management.inputDigest,...body},auth);
  const claim=await send('claim',{});assert.equal((await send('begin-create',{claimId:claim.claimId})).execute,true);
  const request=claim.request,context={operationId,digest:envelope.management.inputDigest,host:request.expectedHostId,projectId:request.projectId,threadId};
  const result={thread:{threadId,hostId:context.host,projectId:context.projectId,title:'受控界面编辑',role:'editing',workspaceId:p.id,interfaceId:request.interfaceId},evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId,hostId:context.host},proof:proof(context)};
  assert.equal((await send('result',{claimId:claim.claimId,status:'completed',result})).state,'bound');
  return envelope;
 }
 return {temporary,options,executable,opened,envelopes,start,receive,prepareEditing,waitForDispatch,setVersion:value=>version=value};
}

test('连接单等待与身份缺口共同保护迁移，独立备份副本保留素材并直接进入画布',async t=>{
 const f=await setup(t,{trustedIdentity:false}),s=await f.start();
 const p=await s.call('/api/projects',{name:'独立本地工作',width:320,height:480}),base=`/api/projects/${p.id}`;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const imported=await s.call(base+'/import',{name:'原始面板',png:png.toString('base64')});assert.equal(imported.status,200);
 await s.call(base+'/save',{});
 assert.equal((await s.call(base+'/onboarding',{deferred:true})).deferred,true);
 const editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());
 assert.equal(editor.$('#project-onboarding').hidden,true);
 await editor.click('#client-settings-button');await editor.click('#client-program-select');await editor.click('#client-settings-back');
 await editor.click('#conversation-button');await editor.click('#conversation-bind-project');assert.equal(f.opened.length,0);
 await editor.click('#conversation-bind-project');assert.equal(f.opened.length,1);
 const receiver=await f.receive(s,p.id),rejected=await receiver.send();assert.equal(rejected.status,503);
 assert.equal((await s.call(base+'/manual-binding')).bound,false);
 const target=join(f.temporary,'迁移 目标');assert.equal((await s.call('/api/data-location/migration/inspect',{directory:target})).status,409);
 const archive=await s.call(base+'/backup',{});assert.equal(archive.status,200);
 assert.equal(JSON.stringify(archive).includes(receiver.order.callbackToken),false);
 assert.equal(JSON.stringify(archive).includes('client-connection.json'),false);
 const copy=await s.call('/api/project-import',{archive:{...archive,status:undefined}});assert.equal(copy.status,201,JSON.stringify(copy));
 assert.equal(copy.project.conversationBindings.planning.current,null);
 const version=copy.project.versions[0],bytes=await(await s.request(`/api/projects/${copy.project.id}/assets/${version.id}`)).arrayBuffer();
 assert.deepEqual(Buffer.from(bytes),png);
 const copyPage=await openEditorPage({origin:s.origin,projectId:copy.project.id});t.after(()=>copyPage.dispose());
 assert.equal(copyPage.$('#project-onboarding').hidden,true);
 assert.equal(copyPage.$('#image-version-canvas').hidden,false);
 assert.equal((await s.call(`/api/projects/${copy.project.id}/manual-binding`)).operation,null);
 await s.call(base+'/manual-binding/cancel',{});
 await editor.click('#conversation-back');await editor.click('#settings-button');
 editor.$('#data-migration-directory').value=target;
 // 安全检查经公开HTTP重核；工程副本不继承原连接单的执行资格。
 await editor.click('#data-migration-inspect');assert.equal(editor.$('#data-migration-summary').hidden,false);
 assert.match(editor.$('#data-migration-summary').textContent,/读写权限已通过/);
 await editor.click('#data-migration-confirm');assert.equal(s.location.root,join(s.location.privateDirectory,'projects'));
 await editor.click('#data-location-back');assert.equal(editor.$('#editor').hidden,false);
 const restarted=await f.start({installationRoot:join(f.temporary,'安装 版本二')});assert.equal(restarted.location.root,target);
 assert.equal((await restarted.call(base+'/open',{})).status,200);
 assert.equal((await restarted.call(base+'/manual-binding')).operation,null);
 assert.equal((await restarted.call(base+'/onboarding')).deferred,true);
 const restoredBytes=await(await restarted.request(base+'/assets/'+imported.versions[0].id)).arrayBuffer();assert.deepEqual(Buffer.from(restoredBytes),png);
 assert.equal((await restarted.call(`/api/projects/${copy.project.id}/open`,{})).status,200);
 assert.equal((await restarted.call(`/api/projects/${copy.project.id}/onboarding`)).shouldPrompt,true);
 assert.equal(f.opened.length,1);assert.equal(f.envelopes.length,0);
});

test('客户端设置与手动项目更换联动草稿重新审阅，重开多标签只向新编辑聊天派发一次',async t=>{
 const f=await setup(t),s=await f.start(),p=await s.call('/api/projects',{name:'跨功能创作',width:320,height:480}),base=`/api/projects/${p.id}`;
 await s.call(base+'/text',{content:'保留的本地标题'});await s.call(base+'/save',{});
 const editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());
 assert.equal(editor.$('#project-onboarding').hidden,true);await editor.click('#client-settings-button');await editor.click('#client-program-select');await editor.click('#client-settings-back');
 assert.equal((await s.call('/api/client-connection')).generation,1);
 await editor.click('#conversation-button');await editor.click('#conversation-bind-project');assert.equal(f.opened.length,0);await editor.click('#conversation-bind-project');
 assert.equal((await(await f.receive(s,p.id)).send()).bound,true);
 await editor.click('#conversation-binding-check');await editor.click('#conversation-back');
 const original=await s.call(base),initialManagement=await f.prepareEditing(s,original,originalEditing,'independent-original-edit');
 assert.equal(initialManagement.targetThreadId,originalPlanning);
 const current=await s.call(base),page=current.pages[0],instance=page.instances[0];
 const saved=await s.call(base+'/pending-drafts',{id:'independent-switch',role:'editing',operation:{path:'/api/codex/requests',input:{requestId:'independent-original-request',text:'将标题改为立即开始',context:{projectId:p.id,pageId:page.id,instanceId:instance.id,inputRevision:current.revision,targetSnapshot:instance}}}});
 assert.equal(saved.status,200,JSON.stringify(saved));
 f.setVersion('1.2.4');await editor.click('#client-settings-button');await editor.click('#client-settings-check');await editor.click('#client-settings-back');
 assert.equal((await s.call('/api/client-connection')).generation,1);
 await editor.click('#conversation-button');await editor.click('#conversation-change-project');assert.equal(f.opened.length,1);await editor.click('#conversation-change-project');assert.equal(f.opened.length,2);
 const candidate=await f.receive(s,p.id,{project:'project-b',thread:replacementPlanning});assert.equal((await candidate.send()).operation.state,'awaiting-confirmation');
 await editor.click('#conversation-change-check');assert.match(editor.$('#conversation-change-impact').textContent,/原项目.*新项目/s);
 await editor.click('#conversation-change-confirm');await editor.click('#conversation-back');
 const review=await s.call(base+'/pending-drafts/independent-switch/review',{});assert.equal(review.canStart,false);assert.match(review.changes.join('；'),/归属或绑定代次/);
 assert.equal((await s.call(base+'/pending-drafts/independent-switch/submit',{confirmed:true,revision:saved.draft.revision})).status,409);
 const changed=await s.call(base);assert.equal(changed.conversationBindings.codexProject.projectId,'project-b');assert.equal(changed.conversationBindings.editing.current,null);
 assert.equal(changed.pages[0].instances[0].content,'保留的本地标题');
 const newManagement=await f.prepareEditing(s,changed,replacementEditing,'independent-new-edit');assert.equal(newManagement.targetThreadId,replacementPlanning);
 const beforeBusiness=f.envelopes.length;assert.equal(beforeBusiness,2);
 const restarted=await f.start({installationRoot:join(f.temporary,'安装 版本二')});
 const first=await openEditorPage({origin:restarted.origin,projectId:p.id}),second=await openEditorPage({origin:restarted.origin,projectId:p.id});t.after(()=>{first.dispose();second.dispose();});
 for(const tab of [first,second]){await tab.click('#conversation-button');await tab.click('#pending-draft-continue-independent-switch');await tab.click('#pending-draft-review-independent-switch');assert.equal(tab.$('#codex-instruction').value,'将标题改为立即开始');}
 assert.equal(f.envelopes.length,beforeBusiness);
 await Promise.all([first.click('#pending-draft-start-independent-switch'),second.click('#pending-draft-start-independent-switch')]);
 await f.waitForDispatch(beforeBusiness+1);
 const sent=f.envelopes.filter(e=>!e.management);assert.equal(sent.length,1);assert.equal(sent[0].requestId,'independent-original-request');assert.equal(sent[0].targetThreadId,replacementEditing);assert.equal(sent[0].conversation.codexProjectId,'project-b');
 const recovered=await restarted.call(base+'/pending-drafts/independent-switch');assert.equal(recovered.draft.requestId,'independent-original-request');
 assert.equal((await restarted.call(base)).referencePlanning?.approvals?.length??0,0);
 assert.equal(f.opened.length,2);
});

test('88张真实PNG导入后共用组件聊天分析，本地工作不预建聊天且分析不建立逐界面聊天',async t=>{
 const f=await setup(t,{timeoutMs:120000}),s=await f.start(),p=await s.call('/api/projects',{name:'88张仅分析',width:320,height:480}),base=`/api/projects/${p.id}`;
 await s.call(base+'/manual-binding/begin',{confirmed:true});assert.equal((await(await f.receive(s,p.id)).send()).bound,true);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const files=Array.from({length:88},(_,index)=>labeledPng(png,'source-'+index));
 const entries=files.map((bytes,index)=>({id:'source-'+index,name:`界面${index+1}.png`,relativePath:`本地 原图/界面${index+1}.png`,size:bytes.length}));
 const started=await s.call(base+'/image-import-batches',{operationId:'independent-88-local',sourceKind:'folder',entries});assert.equal(started.status,200);
 for(const [index,bytes] of files.entries()){const uploaded=await s.call(base+'/image-import-items',{batchId:started.batch.id,itemId:entries[index].id,base64:bytes.toString('base64')});assert.equal(uploaded.item.status,'imported',uploaded.item.error);}
 const imported=await s.call(base);assert.equal(imported.pages.length,89);
 assert.equal(imported.conversationBindings.editing.current,null);assert.equal(imported.conversationBindings.editing.creations.length,0);assert.equal(f.envelopes.length,0);
 const firstPage=imported.imageImport.batches[0].items[0].pageId;
 assert.equal((await s.call(base+'/text',{pageId:firstPage,content:'本地添加的可编辑标题'})).status,200);
 assert.equal((await s.call(base+'/save',{})).status,200);assert.equal(f.envelopes.length,0);assert.equal(f.opened.length,1);
 const input={batchId:started.batch.id,mode:'original',itemIds:entries.map(entry=>entry.id)};
 await f.prepareEditing(s,p,originalEditing,'analysis-88-components');const preparedCount=f.envelopes.length;
 const analyzed=await s.call(base+'/batch-components/analyze',input);assert.equal(analyzed.status,200,analyzed.error);
 const members=analyzed.batch.analyses.at(-1).members;assert.equal(members.length,88);assert.ok(members.every(member=>member.requestId&&['submitting','queued','running','unknown'].includes(member.status)),JSON.stringify(members.filter(member=>!member.requestId||member.status==='failed').slice(0,2).map(member=>({name:member.name,status:member.status,error:member.error}))));
 await f.waitForDispatch(preparedCount+88);
 assert.equal(f.envelopes.length,preparedCount+88);
 assert.ok(f.envelopes.filter(envelope=>!envelope.management).every(envelope=>envelope.targetThreadId===originalEditing&&envelope.conversation.role==='editing'&&envelope.context.kind==='reference-analysis'));
 assert.equal(new Set(f.envelopes.filter(envelope=>!envelope.management).map(envelope=>envelope.context.pageId)).size,88);
 const project=await s.call(base);assert.equal(project.conversationBindings.planning.current.threadId,originalPlanning);
 assert.equal(project.conversationBindings.editing.current.threadId,originalEditing);assert.equal(project.conversationBindings.editing.creations.length,1);assert.equal(project.referencePlanning.approvals.length,0);
 assert.equal((await s.call(base+'/batch-components/analyze',input)).status,200);assert.equal(f.envelopes.length,preparedCount+88);
 for(const index of [0,entries.length-1]){const bytes=await(await s.request(base+'/image-import-source/'+started.batch.id+'?itemId='+entries[index].id)).arrayBuffer();assert.deepEqual(Buffer.from(bytes),files[index]);}
 assert.equal(f.opened.length,1);
});
