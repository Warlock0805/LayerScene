import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';
import {controlledSubscription} from '../../test-support/subscription.js';

const visibleText=node=>[node.textContent,...node.children.map(visibleText)].join(' ');

async function fixture(t,{responses}={}) {
 const root=await mkdtemp(join(tmpdir(),'layerscene-dialogue-sharing-'));
 const running=new Set(),calls=[];
 const remote=controlledSubscription({responses:async(_,options)=>{
  calls.push(JSON.parse(options.body));
  if(responses)return responses();
  const response={id:'controlled-return',status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'{"advice":["保留原图"],"questions":[]}'}]}],usage:{total_tokens:42}};
  return new Response('data: '+JSON.stringify({type:'response.completed',response})+'\n\n',{headers:{'content-type':'text/event-stream'}});
 }});
 async function start(profile='owner',options={},codex={}) {
  const service=new ProjectService(join(root,profile,'projects'),options);
  const privateDirectory=join(root,profile,'private');
  const {origin,server}=await startTestServer(()=>createEditorServer({
   service,subscriptionOptions:{...remote.options,privateDirectory},
   codex:{transport:{async submit(){assert.fail('工程对话交接不投递旧聊天。');}},...codex}
  }));
  running.add(server);
  const html=await (await fetch(origin)).text(),token=/name="editor-token" content="([^"]+)"/.exec(html)[1];
  const request=(path,body)=>fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  async function api(path,body) {
   const result=await request(path,body);
   assert.ok(result.ok,await result.clone().text());
   return result.json();
  }
  async function close() {
   server.closeAllConnections();
   await new Promise(resolve=>server.close(resolve));
   running.delete(server);
  }
  async function authorize(clientId,code) {
   await api('/api/subscription/authorize',{});
   const callback=await remote.callback({clientId,code});
   assert.equal(callback.status,200,await callback.text());
   return api('/api/subscription/check',{});
  }
  return {origin,api,request,close,authorize,service,privateDirectory};
 }
 t.after(async()=>{
  for(const server of running){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  await rm(root,{recursive:true,force:true});
 });
 return {start,calls};
}

async function openDialogue(t,origin,projectId) {
 const page=await openEditorPage({origin,projectId});
 t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#project-dialogue-button');
 assert.equal(page.$('#project-dialogue').hidden,false);
 return page;
}

async function waitForTask(api,path,predicate) {
 let task;
 const deadline=Date.now()+30000;
 while(Date.now()<deadline){
  task=(await api(path)).tasks.at(-1);
  if(task&&predicate(task))return task;
  await delay(20);
 }
 assert.fail('分析任务未进入预期状态：'+JSON.stringify(task));
}

test('旧工程交接显示已保存需求与原素材，用户核对后保存带来源的补充历史',async t=>{
 const f=await fixture(t),owner=await f.start();
 const project=await owner.api('/api/projects',{name:'旧签到工程',width:360,height:640}),base='/api/projects/'+project.id;
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const pageId=project.pages[0].id;
 const withReference=await owner.api(base+'/references',{name:'原签到图.png',role:'structure',pageId,png:png.toString('base64')});
 const ref=withReference.referencePlanning.references[0];
 await owner.api(base+'/visual-input',{pageId,width:360,height:640,functions:'补签按钮和连续签到进度',visualRequirements:'深蓝配色'});
 const planning=createReferencePlanning(owner.service);
 const requestId='old-sign-in-analysis',text='核对签到按钮和图标的完整边界。';
 const {context}=await planning.hooks.prepareRequest({requestId,text,context:{projectId:project.id,pageId,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 const applied=await planning.hooks.completeRequest({requestId,context},{result:{projectId:project.id,pageId,inputDigest:context.inputDigest,
  rows:[{id:'C01',name:'补签图标',description:'补签日历图标完整外框',outputType:'透明PNG',englishName:'makeup-calendar'}],
  ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
 assert.equal(applied.status,'applied',applied.message);
 await planning.hooks.onRecordChange({requestId,text,context,status:'completed'});
 const page=await openDialogue(t,owner.origin,project.id);
 const summary=page.$('#project-dialogue-handoff');
 assert.match(visibleText(summary),/补签按钮和连续签到进度/);
 assert.match(visibleText(summary),/深蓝配色/);
 assert.match(visibleText(summary),/原签到图\.png/);
 assert.match(visibleText(summary),/组件清单.*补签图标/);
 assert.match(visibleText(summary),/旧任务记录.*old-sign-in-analysis/);
 page.$('#project-dialogue-history-text').value='旧记录中补签规则是每日一次。';
 await page.click('#project-dialogue-save-history');
 assert.match(page.$('#project-dialogue-handoff-feedback').textContent,/填写.*来源/);
 page.$('#project-dialogue-history-source').value='旧签到设计聊天 · 2026-10-08';
 await page.click('#project-dialogue-save-history');
 assert.match(page.$('#project-dialogue-handoff-feedback').textContent,/已保存/);
 assert.equal(f.calls.length,0);
 await page.click('#project-dialogue-back');
 assert.equal(page.$('#editor').hidden,false);
 assert.equal(page.$('#project-dialogue').hidden,true);
 await owner.close();
 const reopened=await f.start();
 const next=await openDialogue(t,reopened.origin,project.id);
 assert.match(visibleText(next.$('#project-dialogue-handoff-notes')),/旧签到设计聊天.*2026-10-08/);
 assert.match(visibleText(next.$('#project-dialogue-handoff-notes')),/每日一次/);
});

test('旧聊天入口沿冻结的历史聊天发起只读导航，复制后历史标识继续可查',async t=>{
 const envelopes=[],f=await fixture(t),owner=await f.start('owner',{},{
  routing:true,
  verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),
  checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','callback'].map(key=>[key,{status:'verified'}])),
  transport:{async submit(envelope){envelopes.push(envelope);return {receipt:'queued'};}}
 });
 const project=await owner.api('/api/projects',{name:'旧聊天样本',width:360,height:640}),base='/api/projects/'+project.id;
 await owner.service.selectCodexProject(project.id,{host:'local',projectId:'controlled-codex-project',name:'旧项目',actor:'user'});
 const threadId=randomUUID(),input={role:'planning',operationId:randomUUID(),actor:'user',evidence:'受控历史聊天',
  binding:{host:'local',projectId:'controlled-codex-project',threadId,title:'旧界面设计聊天'}};
 await owner.service.bindConversation(project.id,input);
 const page=await openDialogue(t,owner.origin,project.id),chats=page.$('#project-dialogue-handoff-chats');
 assert.match(visibleText(chats),/旧界面设计聊天.*旧项目/);
 assert.equal(envelopes.length,0);
 await page.click('#'+chats.querySelector('button').id);
 assert.match(page.$('#project-dialogue-handoff-feedback').textContent,/已提交旧聊天打开请求/);
 const [envelope]=envelopes;
 const claim=await fetch(owner.origin+envelope.management.url+'/claim',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+envelope.management.token},body:JSON.stringify({inputDigest:envelope.management.inputDigest})});
 assert.equal(claim.status,200,await claim.clone().text());
 const {request}=await claim.json();
 assert.equal(request.kind,'threads.open');
 assert.equal(request.threadId,threadId);
 assert.equal(request.projectId,'controlled-codex-project');
 assert.equal(envelopes.length,1);
 await page.click('#project-dialogue-back');
 const archive=await owner.api(base+'/backup',{});
 const recipient=await f.start('recipient');
 const {project:copy}=await recipient.api('/api/project-import',{archive});
 assert.equal(copy.conversationBindings.planning.current,null);
 const copyPage=await openDialogue(t,recipient.origin,copy.id);
 const archivedChats=copyPage.$('#project-dialogue-handoff-chats');
 assert.match(visibleText(archivedChats),new RegExp(threadId));
 await copyPage.click('#'+archivedChats.querySelector('button').id);
 assert.match(copyPage.$('#project-dialogue-handoff-feedback').textContent,/按所列项目和聊天标识在 Codex 查找/);
 assert.equal(envelopes.length,1);
});

test('本机订阅设置暂不可读取时，旧工程资料和本地编辑仍可使用',async t=>{
 const f=await fixture(t),owner=await f.start();
 const project=await owner.api('/api/projects',{name:'独立本地资料',width:360,height:640}),base='/api/projects/'+project.id;
 await owner.api(base+'/project-dialogue/history',{source:'旧界面设计',text:'保留底部返回按钮。'});
 await owner.close();
 const directory=join(owner.privateDirectory,'.subscription');
 await mkdir(directory,{recursive:true});
 await writeFile(join(directory,'connection.json'),'fixture-unreadable-private-config',{mode:0o600});
 const reopened=await f.start();
 assert.equal((await reopened.request('/api/subscription')).status,503);
 const page=await openDialogue(t,reopened.origin,project.id);
 assert.match(visibleText(page.$('#project-dialogue-handoff-notes')),/保留底部返回按钮/);
 await page.click('#project-dialogue-back');
 await reopened.api(base+'/text',{content:'新建本地文字'});
 await reopened.api(base+'/save',{});
 assert.match(JSON.stringify(await reopened.api(base)),/新建本地文字/);
 assert.equal(f.calls.length,0);
});

test('补充历史由用户在每轮主动选入，分析记录冻结所选内容与来源',async t=>{
 const f=await fixture(t),owner=await f.start();
 const project=await owner.api('/api/projects',{name:'签到设计交接',width:360,height:640}),path='/api/projects/'+project.id+'/project-dialogue';
 await owner.authorize('oaiapp_controlled');
 const {note}=await owner.api(path+'/history',{source:'签到规则 v2',text:'每周可补签两次。旧制作批准编号仅供核对。'});
 const page=await openDialogue(t,owner.origin,project.id);
 const selector='#project-dialogue-reference-history-'+note.id;
 assert.equal(Boolean(page.$(selector)?.checked),false);
 page.$('#project-dialogue-input').value='请安排补签入口。';
 await page.click('#project-dialogue-submit');
 await waitForTask(owner.api,path,task=>task.status==='completed');
 assert.deepEqual(JSON.parse(f.calls[0].input.at(-1).content).references,[]);
 const choice=page.$(selector);
 choice.checked=true;
 choice.onchange();
 page.$('#project-dialogue-input').value='按选中的补签规则给出说明。';
 await page.click('#project-dialogue-submit');
 const task=await waitForTask(owner.api,path,task=>task.input.text.includes('选中的')&&task.status==='completed');
 assert.match(JSON.stringify(f.calls[1].input),/每周可补签两次/);
 assert.equal(task.references[0].name,'签到规则 v2');
 assert.equal(task.references[0].content.sourceProjectId,project.id);
 assert.equal(task.references[0].content.text,note.text);
 assert.equal(Boolean(page.$(selector)?.checked),false,'下一轮需主动勾选这项历史');
});

test('完整备份迁入独立安装后可查看原返回和人工修订，编辑副本并用自己的订阅启动新工作',async t=>{
 let blockedId;
 const f=await fixture(t),owner=await f.start('owner',{projectFileIO:{async writeFile(path,body){
  const task=JSON.parse(body).projectDialogue?.tasks.at(-1);
  if(task?.id===blockedId&&task?.status==='completed')throw Object.assign(new Error('受控保存失败'),{code:'EIO'});
  return writeFile(path,body);
 }}});
 const ownerAccount=(await owner.authorize('oaiapp_controlled')).account.id;
 const project=await owner.api('/api/projects',{name:'原签到工程',width:360,height:640}),base='/api/projects/'+project.id,path=base+'/project-dialogue';
 await owner.api(base+'/text',{content:'原文字'});
 const originalPage=await openDialogue(t,owner.origin,project.id);
 const {context}=await owner.api(path);
 const submit=(operationId,text)=>({operationId,pageId:context.pageId,expectedPageDigest:context.pageDigest,text});
 await owner.api(path,submit('original-analysis','分析签到图。'));
 await waitForTask(owner.api,path,task=>task.status==='completed');
 await owner.api(path+'/revise',{operationId:'original-edit',sourceRevisionId:'original-analysis',result:{advice:['原工程人工修订'],questions:[]}});
 blockedId='original-unpublished';
 const oldRequest=submit(blockedId,'核对连续签到条件。');
 await owner.api(path,oldRequest);
 const pending=await waitForTask(owner.api,path,task=>task.status==='save-failed');
 assert.equal(pending.response.id,'controlled-return');
 await originalPage.click('#project-dialogue-back');
 await originalPage.click('#backup-button');
 await originalPage.click('#portable-create');
 assert.match(originalPage.$('#portable-status').textContent,/备份已保存/);
 const backups=join(owner.service.root,'.backups');
 const [file]=await readdir(backups);
 const backup=await readFile(join(backups,file),'utf8'),archive=JSON.parse(backup);
 assert.ok(archive.files.some(file=>file.path.startsWith('generation/project-dialogue/')));
 assert.equal(archive.files.some(file=>Buffer.from(file.base64,'base64').includes('controlled-access')),false);

 const recipient=await f.start('recipient');
 const editor=await openEditorPage({origin:recipient.origin});
 t.after(()=>editor.dispose());
 await editor.click('#backup-button');
 const input=editor.$('#project-archive-file');
 input.files=[new Blob([backup])];
 await input.onchange({target:input});
 await editor.idle();
 const [copy]=await recipient.api('/api/projects');
 assert.notEqual(copy.id,project.id);
 assert.match(editor.$('#notice').textContent,/恢复为独立副本/);
 if(!editor.$('#project-onboarding').hidden)await editor.click('#project-onboarding-later');
 await editor.click('#project-dialogue-button');
 const copyBase='/api/projects/'+copy.id,copyPath=copyBase+'/project-dialogue';
 let state=await recipient.api(copyPath);
 assert.equal(state.tasks[1].context.projectId,project.id);
 assert.equal(state.tasks[1].response.rawText,pending.response.rawText);
 assert.equal(state.tasks[1].response.usage.total_tokens,42);
 assert.equal(state.tasks[1].validation.status,'not-run');
 assert.equal(state.tasks[1].canRecover,false);
 assert.match(visibleText(editor.$('#project-dialogue-history')),/原工程人工修订/);
 assert.equal((await recipient.request(copyPath+'/recover',{taskId:blockedId})).status,409);
 assert.equal((await recipient.request(copyPath,oldRequest)).status,409);
 assert.equal(f.calls.length,2);

 await editor.click('#project-dialogue-edit-original-edit');
 editor.$('#project-dialogue-edit-advice').value='副本独立人工修订';
 await editor.click('#project-dialogue-save-revision');
 const revised=(await recipient.api(copyPath)).revisions.at(-1);
 assert.equal(revised.parentRevisionId,'original-edit');
 assert.equal(revised.context.projectId,copy.id);
 assert.deepEqual((await owner.api(path)).revisions.at(-1).result.advice,['原工程人工修订']);
 const newRequest={operationId:'recipient-analysis',pageId:state.context.pageId,expectedPageDigest:state.context.pageDigest,text:'独立分析签到规则。',sourceRevisionId:revised.id};
 await recipient.api(copyPath,newRequest);
 const unauthenticated=await waitForTask(recipient.api,copyPath,task=>task.status==='blocked');
 assert.match(unauthenticated.message,/连接 ChatGPT 订阅/);
 assert.equal(f.calls.length,2);
 const recipientAccount=(await recipient.authorize('oaiapp_recipient','wrong-account')).account.id;
 assert.notEqual(recipientAccount,ownerAccount);
 assert.equal((await recipient.request(copyPath,oldRequest)).status,409);
 await recipient.api(copyPath,{...newRequest,operationId:'recipient-authorized'});
 const fresh=await waitForTask(recipient.api,copyPath,task=>task.status==='completed');
 assert.equal(fresh.accountId,recipientAccount);
 assert.equal(f.calls.length,3);
 await editor.click('#project-dialogue-back');
 await recipient.api(copyBase+'/text',{content:'副本新增文字'});
 await recipient.api(copyBase+'/save',{});
 await recipient.close();
 const reopened=await f.start('recipient');
 const reopenedPage=await openDialogue(t,reopened.origin,copy.id);
 assert.match(visibleText(reopenedPage.$('#project-dialogue-history')),/副本独立人工修订/);
 state=await reopened.api(copyPath);
 assert.equal(state.tasks[1].response.rawText,pending.response.rawText);
 assert.equal(state.tasks.at(-1).accountId,recipientAccount);
 assert.match(JSON.stringify(await reopened.api(copyBase)),/副本新增文字/);
});

test('同一安装换账号后保留原订阅分析和用量，重用旧请求标识被拒绝',async t=>{
 const f=await fixture(t),owner=await f.start();
 const account=(await owner.authorize('oaiapp_controlled')).account;
 const project=await owner.api('/api/projects',{name:'账号切换样本',width:360,height:640}),path='/api/projects/'+project.id+'/project-dialogue';
 const {context}=await owner.api(path);
 const old={operationId:'owner-analysis',pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'检查签到页。'};
 await owner.api(path,old);
 const original=await waitForTask(owner.api,path,task=>task.status==='completed');
 const second=(await owner.authorize('oaiapp_second','wrong-account')).account;
 assert.notEqual(second.id,account.id);
 const retry=await owner.request(path,old);
 assert.equal(retry.status,409);
 assert.match(await retry.text(),/另一订阅授权/);
 const page=await openDialogue(t,owner.origin,project.id);
 assert.match(visibleText(page.$('#project-dialogue-history')),/原分析属于另一订阅授权/);
 assert.equal(f.calls.length,1);
 page.$('#project-dialogue-input').value='新账号提出独立要求。';
 await page.click('#project-dialogue-submit');
 const next=await waitForTask(owner.api,path,task=>task.accountId===second.id&&task.status==='completed');
 assert.notEqual(next.id,original.id);
 const [first]= (await owner.api(path)).tasks;
 assert.equal(first.accountId,account.id);
 assert.deepEqual(first.response,original.response);
 assert.equal(f.calls.length,2);
});

test('运行记录保存期间更换订阅账号，原请求保留并在派发前停止',async t=>{
 let announce,release;
 const saving=new Promise(resolve=>{announce=resolve;}),resume=new Promise(resolve=>{release=resolve;});
 t.after(()=>release());
 const f=await fixture(t),owner=await f.start('owner',{projectFileIO:{async writeFile(path,body){
  const task=JSON.parse(body).projectDialogue?.tasks.at(-1);
  if(task?.status==='running'){announce();await resume;}
  return writeFile(path,body);
 }}});
 const first=(await owner.authorize('oaiapp_controlled')).account;
 const project=await owner.api('/api/projects',{name:'派发前身份切换',width:360,height:640}),path='/api/projects/'+project.id+'/project-dialogue';
 const {context}=await owner.api(path);
 await owner.api(path,{operationId:'unstarted-original',pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'分析每日奖励。'});
 await saving;
 const second=(await owner.authorize('oaiapp_second','wrong-account')).account;
 assert.notEqual(second.id,first.id);
 release();
 const task=await waitForTask(owner.api,path,task=>!['queued','running','saving'].includes(task.status));
 assert.equal(task.status,'blocked');
 assert.equal(task.accountId,first.id);
 assert.equal(task.usageStatus,'not-dispatched');
 assert.equal(f.calls.length,0);
});

test('等待派发期间另一工程收到 ChatGPT 用量限额，原任务停止派发',async t=>{
 let announce,release;
 const saving=new Promise(resolve=>{announce=resolve;}),resume=new Promise(resolve=>{release=resolve;});
 t.after(()=>release());
 const f=await fixture(t,{responses:()=>Response.json({error:{code:'subscription_sharing_usage_limit_exceeded'}},{status:429})}),owner=await f.start('owner',{projectFileIO:{async writeFile(path,body){
  const task=JSON.parse(body).projectDialogue?.tasks.at(-1);
  if(task?.id==='waiting-analysis'&&task.status==='running'){announce();await resume;}
  return writeFile(path,body);
 }}});
 await owner.authorize('oaiapp_controlled');
 const first=await owner.api('/api/projects',{name:'等待派发',width:360,height:640});
 const second=await owner.api('/api/projects',{name:'并行检查',width:360,height:640});
 async function submit(project,operationId) {
  const path='/api/projects/'+project.id+'/project-dialogue',{context}=await owner.api(path);
  await owner.api(path,{operationId,pageId:context.pageId,expectedPageDigest:context.pageDigest,text:'分析每日奖励。'});
  return path;
 }
 const firstPath=await submit(first,'waiting-analysis');
 await saving;
 const secondPath=await submit(second,'policy-check');
 const secondTask=await waitForTask(owner.api,secondPath,task=>task.status==='limited');
 assert.equal(secondTask.response.code,'subscription_sharing_usage_limit_exceeded');
 release();
 const task=await waitForTask(owner.api,firstPath,task=>task.status==='limited');
 assert.equal(task.code,'subscription-usage-limit');
 assert.equal(task.usageStatus,'not-dispatched');
 assert.equal(f.calls.length,1);
});
