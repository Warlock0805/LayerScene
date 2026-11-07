import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const designThread='00000000-0000-0000-0000-000000000081',componentThread='00000000-0000-0000-0000-000000000082';
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-version-workflow-')),service=new ProjectService(root),envelopes=[],proofs=new Map();
 let p=await service.create({name:'实例修订工程',width:512,height:512});
 p=await service.importPng(p.id,{name:'奖励底板',bytes:await readFile(new URL('../fixtures/panel.png',import.meta.url))});
 await service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'real-project',name:'真实项目'});
 await service.bindConversation(p.id,{actor:'user',role:'planning',operationId:'bind-design',evidence:'受控宿主绑定',binding:{host:'local',projectId:'real-project',threadId:designThread,title:'界面设计'}});
 const {server,origin}=await startTestServer(()=>createEditorServer({root,service,bindingOptions:{privateDirectory:root,verifyIdentity:async({proof})=>proofs.get(proof)},codex:{routing:true,executionScheduling:false,transport:{async submit(e){envelopes.push(e);return {}; }},verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(f=>({...f,readable:true}))}),checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','imageRead','imageGeneration','callback'].map(k=>[k,{status:'verified'}]))}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:30});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1],base=`/api/projects/${p.id}`;
 const call=async(path,body,headers={})=>{const r=await fetch(new URL(path,origin),{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {...await r.json(),httpStatus:r.status};};
 return {root,service,p,envelopes,proofs,origin,base,call};
}
async function delivered(f,count){for(let n=0;n<200&&f.envelopes.length<count;n++)await new Promise(r=>setTimeout(r,10));assert.equal(f.envelopes.length,count);}

test('单件修订首次审阅展示具体版本和额度，一次准备组件聊天后按原批准只提交一次',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('.instance');await page.click('#generation-button');
 page.$('#codex-mode').value='image';page.$('#codex-mode').onchange();page.$('#codex-instruction').value='加厚金色边框';page.$('#codex-instruction').oninput();
 page.$('#revision-budget').value='2';page.$('#revision-stop').value='本件合格即停，最多两次';
 await page.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await page.idle();
 await page.click('#revision-approve');
 const draft=(await f.call(f.base+'/pending-drafts')).drafts[0];assert.equal(draft.role,'editing');assert.equal(f.envelopes.length,0);
 if(!page.$('#pending-draft-prepare-'+draft.id)){if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-bind');await page.click('#pending-draft-continue-'+draft.id);}
 assert.ok(page.$('#pending-draft-prepare-'+draft.id),'单件修订摘要提供准备聊天并开始');
 assert.match(page.$('#pending-draft-summary-'+draft.id).textContent,/组件制作.*奖励底板.*原版本 1.*本次新增最多 2 次.*本件合格即停/s);
 assert.deepEqual(draft.approvalRefs,[draft.operation.input.context.approvalId]);
 await page.click('#pending-draft-review-'+draft.id);
 assert.equal(page.$('#component-generation').hidden,false);assert.equal(page.$('#codex-mode').value,'image');assert.equal(page.$('#codex-instruction').value,'加厚金色边框');assert.equal(page.$('#revision-budget').value,'2');
 await page.click('#conversation-button');await page.click('#pending-draft-continue-'+draft.id);await page.click('#pending-draft-prepare-'+draft.id);await delivered(f,1);
 const management=f.envelopes[0],headers={Authorization:'Bearer '+management.management.token};
 const claim=await f.call(management.management.url+'/claim',{inputDigest:management.management.inputDigest},headers);
 assert.equal(claim.request.role,'editing');assert.equal(claim.request.initialization.imageCalls,0);
 await f.call(management.management.url+'/begin-create',{claimId:claim.claimId,inputDigest:claim.inputDigest},headers);
 f.proofs.set('revision-proof',{operationId:claim.request.operationId,digest:claim.inputDigest,host:'local',projectId:'real-project',threadId:componentThread});
 const returned=await f.call(management.management.url+'/result',{claimId:claim.claimId,inputDigest:claim.inputDigest,status:'completed',result:{thread:{threadId:componentThread,hostId:'local',projectId:'real-project',title:'组件制作',role:'editing',workspaceId:f.p.id,interfaceId:null},evidence:{tool:'create_thread',environment:'local'},toolResult:{threadId:componentThread,hostId:'local'},proof:'revision-proof'}},headers);assert.equal(returned.httpStatus,200);
 await f.call(f.base+'/pending-drafts/'+draft.id);await delivered(f,2);
 const e=f.envelopes[1];assert.equal(e.targetThreadId,componentThread);assert.equal(e.conversation.role,'editing');assert.equal(e.context.instance.id,f.p.pages[0].instances[0].id);assert.equal(e.context.instance.versionId,f.p.pages[0].instances[0].versionId);assert.equal(e.context.approval.id,draft.operation.input.context.approvalId);assert.equal(e.context.maxCalls,2);assert.equal(e.executionContract.protocol,'component-image-coordination-v1');
 await f.call(f.base+'/pending-drafts/'+draft.id+'/prepare-start',{confirmed:true,revision:draft.revision});assert.equal(f.envelopes.length,2);
 assert.equal(f.service.current(f.p.id).componentGeneration.revisionApprovals.length,1);assert.equal(f.service.current(f.p.id).pages[0].instances[0].versionId,f.p.pages[0].instances[0].versionId);
});
