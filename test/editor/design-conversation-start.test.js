import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,rename,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';

async function fixture(t,{renameFile}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-design-start-')),privateDirectory=join(root,'.private'),service=new ProjectService(root),opened=[],envelopes=[],proofs=new Map();
 const start=async(activeService=service)=>{
  const running=await startTestServer(()=>createEditorServer({root,service:activeService,bindingOptions:{privateDirectory,...(renameFile?{renameFile}:{}),openClient:async url=>{opened.push(url);return {status:'opened'};},verifyIdentity:async({proof,challenge})=>{const identity=proofs.get(proof);if(identity?.operationId!==challenge.operationId||identity.digest!==challenge.digest)throw Error('外部身份拒绝');return identity;}},codex:{routing:true,transport:{async submit(e){envelopes.push(e);return {}; }},verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:await Promise.all(manifest.files.map(async f=>({path:f.path,sha256:createHash('sha256').update(await readFile(f.path)).digest('hex'),readable:true})))}),checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(k=>[k,{status:'verified'}]))}}));
  t.after(()=>new Promise(r=>{running.server.closeAllConnections();running.server.close(r);}));
  const html=await(await fetch(running.origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
  const call=async(path,body,headers={})=>{const response=await fetch(new URL(path,running.origin),{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,...await response.json()};};return {...running,call};
 };t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:30}));
 const project=await service.create({name:'界面设计工程',width:512,height:512});
 return {root,privateDirectory,service,project,start,opened,envelopes,proofs};
}
async function draft(f,s,id='first-design',pageId=f.project.pages[0].id){
 const base=`/api/projects/${f.project.id}`;
 let p=await s.call(base+'/visual-input',{width:512,height:512,functions:'奖励展示与领取按钮',visualRequirements:'温暖木质'});
 p=await s.call(base+'/approve-visual',{scope:'当前界面一份整体视觉稿',maxCalls:1,stopCondition:'取得一稿即停',actor:'user',purpose:'validation',authorizationEvidence:'受控边界测试，不调用图片',inputDigest:p.visualDrafts.input.digest});
 const approval=p.visualDrafts.approvals.at(-1);
 const saved=await s.call(base+'/pending-drafts',{id,role:'planning',operation:{path:'/api/visual-codex/requests',input:{text:'制作已批准的奖励界面',context:{projectId:f.project.id,pageId,inputDigest:p.visualDrafts.input.digest,approvalId:approval.id}}}});assert.equal(saved.status,200);
 return s.call(base+'/pending-drafts/'+id+'/review',{confirmed:true});
}
async function receiver(f,s){const status=await s.call(`/api/projects/${f.project.id}/manual-binding`),order=JSON.parse(await readFile(join(f.privateDirectory,'.connection-orders',status.operation.id+'.json'),'utf8')),proof=randomUUID();f.proofs.set(proof,{operationId:order.id,digest:order.digest,host:'local',projectId:'real-project',projectName:'真实项目',threadId:'00000000-0000-0000-0000-000000000093',threadTitle:'界面设计'});return {order,proof,send:(proofValue=proof)=>s.call(`/api/manual-binding/${order.id}/result`,{projectId:f.project.id,operationId:order.id,digest:order.digest,proof:proofValue},{Authorization:'Bearer '+order.callbackToken})};}
async function delivered(f){const until=Date.now()+5000;while(Date.now()<until){if(f.envelopes.some(e=>e.context.kind!=='host-operation'))return;await new Promise(r=>setTimeout(r,10));}assert.fail('原任务未送到受控宿主边界');}

test('首次准备并开始冻结原任务，真实绑定保存后自动只提交一次并跨重开恢复',async t=>{
 const f=await fixture(t),s=await f.start(),review=await draft(f,s),base=`/api/projects/${f.project.id}/pending-drafts/first-design`;
 const first=await s.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});assert.equal(first.status,200);assert.equal(first.draft.stage,'preparing');assert.equal(f.opened.length,1);assert.equal(f.envelopes.length,0);
 assert.equal(first.draft.preparation.summary.role,'界面设计');assert.equal(first.draft.preparation.summary.projectName,'界面设计工程');assert.equal(first.draft.preparation.summary.budget.maxCalls,1);
 await s.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});assert.equal(f.opened.length,1);
 const receive=await receiver(f,s);assert.equal((await receive.send()).status,200);await delivered(f);
 const next=await f.start(new ProjectService(f.root)),state=await next.call(base);assert.equal(state.draft.stage,'submitted');assert.equal(f.envelopes.length,1);assert.equal(f.envelopes[0].targetThreadId,'00000000-0000-0000-0000-000000000093');assert.equal(f.envelopes[0].conversation.role,'planning');assert.equal(f.envelopes[0].context.pageId,f.project.pages[0].id);assert.equal(f.envelopes[0].text,'制作已批准的奖励界面');
 await receive.send();await next.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});assert.equal(f.envelopes.length,1);assert.equal(f.opened.length,1);
});

test('已确认准备并开始的原任务提交后，聊天工作区显示已续交状态并保留原请求入口',async t=>{
 const f=await fixture(t),s=await f.start(),review=await draft(f,s),base=`/api/projects/${f.project.id}/pending-drafts/first-design`;
 await s.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});const receive=await receiver(f,s);await receive.send();await delivered(f);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>page.dispose());await page.click('#conversation-button');
 assert.match(page.$('#conversation-selection-purpose').textContent,/原任务已.*提交|原任务已续交/);
 assert.doesNotMatch(page.$('#conversation-binding-status').textContent,/返回原功能后请单独点击开始/);
 assert.ok(page.$('#pending-draft-check-first-design'));assert.equal(f.envelopes.filter(e=>e.context.kind!=='host-operation').length,1);
 await page.click('#conversation-back');assert.equal(page.$('#workflow-panel').hidden,true);
});

test('错误身份不派发，原输入和准备状态保留，原连接核验成功后继续同一次任务',async t=>{
 const replacements=[];const f=await fixture(t,{renameFile:async(from,to)=>{if(JSON.parse(await readFile(from,'utf8')).state==='identity-rejected'){replacements.push({from,to});if(process.platform==='win32'&&replacements.length===1)throw Object.assign(new Error('受控原连接单短暂读占用'),{code:'EPERM'});}return rename(from,to);}}),s=await f.start(),review=await draft(f,s),base=`/api/projects/${f.project.id}/pending-drafts/first-design`;
 await s.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});const receive=await receiver(f,s);
 const wrong=await receive.send('未经可信宿主核验');assert.equal(wrong.status,403);let state=await s.call(base);assert.equal(state.draft.stage,'preparing');assert.equal(state.draft.operation.input.text,'制作已批准的奖励界面');assert.equal(state.draft.preparation.status,'identity-rejected');assert.equal(f.envelopes.length,0);assert.equal(f.opened.length,1);
 assert.equal(replacements.length,process.platform==='win32'?2:1);assert.ok(replacements.every(item=>item.from===replacements[0].from&&item.to===replacements[0].to));
 assert.equal((await receive.send()).status,200);await delivered(f);state=await s.call(base);assert.equal(state.draft.stage,'submitted');assert.equal(f.envelopes.length,1);
});

test('原连接单身份拒绝保存持续受阻时保留原记录，恢复保存后核对同一返回',async t=>{
 let blocked=true;const f=await fixture(t,{renameFile:async(from,to)=>{if(blocked&&JSON.parse(await readFile(from,'utf8')).state==='identity-rejected')throw Object.assign(new Error('受控原连接单持续保存受阻'),{code:'EPERM'});return rename(from,to);}}),s=await f.start(),review=await draft(f,s),base=`/api/projects/${f.project.id}/pending-drafts/first-design`;
 await s.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});const receive=await receiver(f,s),before=JSON.parse(await readFile(join(f.privateDirectory,'.connection-orders',receive.order.id+'.json'),'utf8'));
 assert.equal((await receive.send('未经可信宿主核验')).status,500);const retained=JSON.parse(await readFile(join(f.privateDirectory,'.connection-orders',receive.order.id+'.json'),'utf8'));assert.equal(retained.id,before.id);assert.equal(retained.state,before.state);assert.equal(retained.digest,before.digest);assert.equal(retained.identity,undefined);assert.equal(f.service.conversationState(f.project.id).planning.current,null);assert.equal(f.envelopes.length,0);assert.equal(f.opened.length,1);
 blocked=false;assert.equal((await receive.send('未经可信宿主核验')).status,403);assert.equal((await s.call(base)).draft.preparation.status,'identity-rejected');assert.equal((await receive.send()).status,200);await delivered(f);assert.equal((await s.call(base)).draft.stage,'submitted');assert.equal(f.opened.length,1);assert.equal(f.envelopes.length,1);
});

test('工程两类职责聊天跨页面复用，持续界面身份仍各自独立且另一工程隔离',async t=>{
 const f=await fixture(t),s=await f.start(),p=f.project,base=`/api/projects/${p.id}`;
 await f.service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'real-project',name:'真实项目'});
 for(const [role,threadId] of [['planning','00000000-0000-0000-0000-000000000091'],['editing','00000000-0000-0000-0000-000000000092']])await f.service.bindConversation(p.id,{actor:'user',role,pageId:p.pages[0].id,operationId:'bind-'+role,evidence:'受控宿主边界绑定',binding:{host:'local',projectId:'real-project',threadId,title:role}});
 await f.service.createPage(p.id,{operationId:'second-page',name:'商店',width:512,height:512});
 const pages=f.service.current(p.id).pages,first=await s.call(base+'/conversations?pageId='+pages[0].id),second=await s.call(base+'/conversations?pageId='+pages[1].id);
 assert.notEqual(first.interfaceId,second.interfaceId);assert.equal(first.planning.current.id,second.planning.current.id);assert.equal(second.editing.current.threadId,'00000000-0000-0000-0000-000000000092');assert.equal(first.editing.current.id,second.editing.current.id);
 const other=await f.service.create({name:'另一工程',width:512,height:512});assert.equal(f.service.conversationState(other.id).planning.current,null);assert.equal(f.service.conversationState(other.id).editing.current,null);
});

test('画布草稿展示工程、职责、原输入与调用上限，准备主聊天并开始一次操作后可返回画布继续编辑',async t=>{
 const f=await fixture(t),s=await f.start();await draft(f,s);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:s.origin,projectId:f.project.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');await page.click('#conversation-button');await page.click('#pending-draft-continue-first-design');
 const button=page.$('#pending-draft-prepare-first-design');assert.ok(button,'摘要提供一次明确的准备并开始入口');assert.match(button.textContent,/准备主聊天并开始/);
 assert.match(page.$('#pending-draft-summary-first-design').textContent,/界面设计工程.*界面设计.*1/s);
 await page.click('#pending-draft-prepare-first-design');assert.equal(f.opened.length,1);assert.equal(f.envelopes.length,0);assert.match(page.$('#pending-drafts-status').textContent,/已请求系统打开.*核对.*选择项目后手动发送/);
 await page.click('#conversation-back');assert.equal(page.$('#workflow-panel').hidden,true);
 const receive=await receiver(f,s);await receive.send();await delivered(f);assert.equal(f.envelopes.length,1);
});


test('真实绑定保存受阻保留原确认，重开保存同一结果后继续原任务且不重复打开',async t=>{
 const f=await fixture(t),s=await f.start(),review=await draft(f,s),base=`/api/projects/${f.project.id}/pending-drafts/first-design`;
 await s.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});const receive=await receiver(f,s);
 const path=join(f.service.directory(f.project.id),'project.json'),backup=path+'.saved';await rename(path,backup);await mkdir(path);
 const returned=await receive.send();assert.equal(returned.operation.state,'pending-save');assert.equal(f.envelopes.length,0);
 const waiting=await s.call(base);assert.equal(waiting.draft.stage,'preparing');assert.equal(waiting.draft.preparation.status,'pending-save');assert.equal(waiting.draft.operation.input.text,'制作已批准的奖励界面');
 await rm(path,{recursive:true});await rename(backup,path);const next=await f.start(new ProjectService(f.root));
 await next.call(base);const retry=await next.call(`/api/projects/${f.project.id}/manual-binding/retry`,{});assert.equal(retry.bound,true);
 assert.equal((await next.call(base)).draft.stage,'submitted');await delivered(f);assert.equal(f.opened.length,1);assert.equal(f.envelopes.length,1);
});

test('等待准备时服务重开继续原连接，停止后核对不会再次打开或派发',async t=>{
 const f=await fixture(t),s=await f.start(),review=await draft(f,s),base=`/api/projects/${f.project.id}/pending-drafts/first-design`;
 await s.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});await new Promise(resolve=>{s.server.closeAllConnections();s.server.close(resolve);});
 const next=await f.start(new ProjectService(f.root));assert.equal((await next.call(base)).draft.stage,'preparing');assert.equal(f.opened.length,1);const receive=await receiver(f,next);
 await next.call(`/api/projects/${f.project.id}/manual-binding/cancel`,{});const stopped=await next.call(base);assert.equal(stopped.draft.preparation.status,'cancelled');await next.call(base);assert.equal(f.opened.length,1);assert.equal(f.envelopes.length,0);assert.equal((await receive.send()).status,409);
});

test('准备期间原页面变化保留输入并停止自动开始，聊天核验不授予变化后的任务范围',async t=>{
 const f=await fixture(t),s=await f.start(),review=await draft(f,s),base=`/api/projects/${f.project.id}/pending-drafts/first-design`;
 await s.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});const receive=await receiver(f,s);await f.service.addText(f.project.id,{content:'准备后手动新增'});
 await receive.send();const state=await s.call(base);assert.equal(state.draft.stage,'preparing');assert.equal(state.draft.preparation.status,'blocked');assert.match(state.draft.preparation.message,/依据已变化/);assert.equal(f.envelopes.length,0);assert.equal(state.draft.operation.input.text,'制作已批准的奖励界面');assert.equal(f.service.current(f.project.id).pages[0].instances[0].content,'准备后手动新增');
});

test('准备中发生真实原图物化后明确重审再确认，沿原草稿和原批准只开始一次',async t=>{
 const f=await fixture(t),s=await f.start(),png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),p=f.project,pageId=p.pages[0].id;
 const referenced=await s.call(`/api/projects/${p.id}/references`,{pageId,name:'当前原图.png',role:'structure',png:png.toString('base64')}),ref=referenced.referencePlanning.references[0];
 const review=await draft(f,s),base=`/api/projects/${p.id}/pending-drafts/first-design`,original=structuredClone(review.draft.operation),approvalId=original.input.context.approvalId;
 await s.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision});const receive=await receiver(f,s);assert.equal((await s.call(`/api/projects/${p.id}/place-page-source`,{pageId,referenceId:ref.id,sourceSha256:ref.sha256})).status,200);await receive.send();
 let state=await s.call(base);assert.equal(state.draft.preparation.status,'blocked');assert.match(state.draft.preparation.message,/页面来源或版本已变化/);assert.equal(f.envelopes.length,0);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#pending-draft-continue-first-design');await editor.click('#pending-draft-review-first-design');
 const reviewed=await s.call(base);assert.equal(reviewed.draft.stage,'ready');assert.equal(reviewed.draft.requestId,undefined);assert.equal(f.envelopes.length,0,'画布重审本身不提交');
 const unauthorized=await s.call(base+'/prepare-start',{confirmed:false,revision:reviewed.draft.revision});assert.equal(unauthorized.status,409);
 assert.equal((await s.call(base+'/prepare-start',{confirmed:true,revision:review.draft.revision})).status,409,'旧版本确认不取得新的准备许可');
 await editor.click('#conversation-button');await editor.click('#pending-draft-continue-first-design');
 await editor.click('#pending-draft-prepare-first-design');
 const started=await s.call(base);assert.equal(started.draft.stage,'submitted');await delivered(f);assert.equal(f.envelopes.length,1);assert.deepEqual(started.draft.operation,original);assert.equal(started.draft.preparation.summary.budget.maxCalls,1);assert.equal(f.service.current(p.id).visualDrafts.approvals[0].id,approvalId);assert.equal(f.service.current(p.id).visualDrafts.approvals.length,1);
 await s.call(base+'/prepare-start',{confirmed:true,revision:reviewed.draft.revision});assert.equal(f.envelopes.length,1);assert.equal(f.opened.length,1);
});
