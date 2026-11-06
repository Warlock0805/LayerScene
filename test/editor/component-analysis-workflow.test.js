import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const designThread='00000000-0000-0000-0000-000000000041',componentThread='00000000-0000-0000-0000-000000000042';
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-component-analysis-')),service=new ProjectService(root),envelopes=[],proofs=new Map();
 const p=await service.create({name:'组件分析工程',width:512,height:512});
 await service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'real-project',name:'真实项目'});
 const bind=role=>service.bindConversation(p.id,{actor:'user',role,operationId:'bind-'+role,evidence:'受控宿主边界绑定',binding:{host:'local',projectId:'real-project',threadId:role==='planning'?designThread:componentThread,title:role}});
 await bind('planning');
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,bindingOptions:{privateDirectory:root,verifyIdentity:async({proof})=>proofs.get(proof)},codex:{routing:true,executionScheduling:false,transport:{async submit(e){envelopes.push(e);return {}; }},verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(f=>({...f,readable:true}))}),checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','callback'].map(k=>[k,{status:'verified'}]))}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:30});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],base=`/api/projects/${p.id}`;
 const call=async(path,body,headers={})=>{const r=await fetch(new URL(path,origin),{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {...await r.json(),httpStatus:r.status};};
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const reference=async pageId=>{const state=await call(base+'/references',{name:'满意图片.png',role:'structure',pageId,png:png.toString('base64')});return state.referencePlanning.references.at(-1);};
 const first=await reference(p.pages[0].id);
 return {root,service,p,envelopes,proofs,origin,base,call,bind,reference,first};
}
const analysis=(pageId,ref)=>({pageId,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}});
async function delivered(f,count){for(let n=0;n<200&&f.envelopes.length<count;n++)await new Promise(r=>setTimeout(r,10));assert.equal(f.envelopes.length,count);}

test('画布明确分析后可审阅组件职责并一次准备聊天和开始，返回画布保留原要求',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());
 await page.click('#reference-button');assert.equal(f.envelopes.length,0);
 page.$('#planning-instruction').value='底板边框完整，领取为普通文字';page.$('#planning-instruction').oninput();
 await page.click('#continuous-adopt');
 const drafts=await f.call(f.base+'/pending-drafts'),draft=drafts.drafts[0];
 assert.equal(draft.role,'editing');assert.equal(f.envelopes.length,0);
 await page.click('#pending-draft-review-'+draft.id);assert.equal(page.$('#reference-planning').hidden,false,'继续分析草稿回到组件清单入口');assert.equal(page.$('#planning-instruction').value,'底板边框完整，领取为普通文字');
 await page.click('#conversation-button');await page.click('#pending-draft-continue-'+draft.id);
 const button=page.$('#pending-draft-prepare-'+draft.id);assert.ok(button,'组件分析摘要提供准备聊天并开始');
 assert.match(page.$('#pending-draft-summary-'+draft.id).textContent,/组件分析工程.*组件制作.*底板边框完整/s);
 await page.click('#pending-draft-prepare-'+draft.id);await delivered(f,1);
 const management=f.envelopes[0],headers={Authorization:'Bearer '+management.management.token};
 assert.equal(management.targetThreadId,designThread);assert.equal(management.context.kind,'host-operation');
 const claim=await f.call(management.management.url+'/claim',{inputDigest:management.management.inputDigest},headers);
 assert.equal(claim.request.role,'editing');assert.equal(claim.request.initialization.imageCalls,0);
 await f.call(management.management.url+'/begin-create',{claimId:claim.claimId,inputDigest:claim.inputDigest},headers);
 f.proofs.set('component-proof',{operationId:claim.request.operationId,digest:claim.inputDigest,host:'local',projectId:'real-project',threadId:componentThread});
 const result=await f.call(management.management.url+'/result',{claimId:claim.claimId,inputDigest:claim.inputDigest,status:'completed',result:{thread:{threadId:componentThread,hostId:'local',projectId:'real-project',title:'组件制作',role:'editing',workspaceId:f.p.id,interfaceId:null},evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId:componentThread,hostId:'local'},proof:'component-proof'}},headers);
 assert.equal(result.httpStatus,200);
 await f.call(f.base+'/pending-drafts/'+draft.id);await delivered(f,2);
 assert.equal(f.envelopes[1].targetThreadId,componentThread);assert.match(f.envelopes[1].text,/底板边框完整/);
 await page.click('#conversation-back');assert.equal(page.$('#workflow-panel').hidden,true);await page.click('#reference-button');assert.equal(page.$('#reference-planning').hidden,false);assert.equal(page.$('#planning-instruction').value,'底板边框完整，领取为普通文字');
 await f.call(f.base+'/pending-drafts/'+draft.id+'/prepare-start',{confirmed:true,revision:draft.revision});assert.equal(f.envelopes.length,2);
 assert.deepEqual(f.service.current(f.p.id).referencePlanning.approvals,[]);
});

test('满意图片明确分析只准备组件职责，同工程不同界面复用组件聊天且无图片制作许可',async t=>{
 const f=await fixture(t),firstInput=analysis(f.p.pages[0].id,f.first);
 const waiting=await f.call(f.base+'/continuous-analysis',firstInput);
 assert.equal(waiting.httpStatus,409);assert.equal(waiting.conversationWait.role,'editing');assert.equal(f.envelopes.length,0);
 await f.bind('editing');
 assert.equal((await f.call(f.base+'/continuous-analysis',firstInput)).httpStatus,200);await delivered(f,1);
 await f.service.createPage(f.p.id,{operationId:'second',name:'商店',width:512,height:512});const page=f.service.current(f.p.id).pages[1],ref=await f.reference(page.id);
 assert.equal((await f.call(f.base+'/continuous-analysis',analysis(page.id,ref))).httpStatus,200);await delivered(f,2);
 for(const e of f.envelopes){assert.equal(e.targetThreadId,componentThread);assert.equal(e.conversation.role,'editing');assert.equal(e.context.kind,'reference-analysis');assert.ok(e.context.artifactManifest.files.some(file=>file.relativePath==='docs/adr/0006-design-and-component-conversations.md'),'组件分析交接提供现行职责规则');}
 const reopened=await new ProjectService(f.root).open(f.p.id);assert.deepEqual(reopened.referencePlanning.approvals,[]);assert.deepEqual(reopened.componentGeneration?.tasks??[],[]);assert.equal(reopened.conversationBindings.editing.current.threadId,componentThread);
});
