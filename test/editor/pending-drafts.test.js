import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {labeledPng} from '../../test-support/labeled-png.js';
import {visible} from '../../test-support/workflow-preflight.js';
import {createPendingDrafts} from '../../src/editor/pending-drafts.js';

async function setup(t,codexOptions={}){
 const root=await mkdtemp(join(tmpdir(),'ls-pending-drafts-')),servers=[];t.after(async()=>{for(const server of servers){server.closeAllConnections();await new Promise(r=>server.close(r));}await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:20});});
 const service=new ProjectService(root),project=await service.create({name:'草稿工程',width:256,height:256});
 const start=async(activeService=service)=>{const {server,origin}=await startTestServer(()=>createEditorServer({root,service:activeService,codex:{routing:true,transport:{async submit(){throw new Error('测试不允许外部发送');}},...codexOptions}}));servers.push(server);const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];return {origin,call:async(path,body)=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()};}};};
 return {root,service,project,start,base:`/api/projects/${project.id}/pending-drafts`};
}

test('本地草稿跨服务重开保留输入、原选范围和明确就绪范围',async t=>{
 const f=await setup(t),s=await f.start(),p=f.project;
 const input={id:'draft-persist',operation:{path:`/api/projects/${p.id}/continuous-analysis`,input:{pageId:p.pages[0].id,instruction:'保留原图与预算'}},role:'planning',scope:{pageIds:[p.pages[0].id],selectedPageIds:[p.pages[0].id],readyPageIds:[]},approvalRefs:['approval-original']};
 const saved=await s.call(f.base,input);assert.equal(saved.status,200);assert.equal(saved.draft.id,'draft-persist');
 const reopened=await f.start(new ProjectService(f.root)),listed=await reopened.call(f.base);
 assert.equal(listed.drafts.length,1);assert.equal(listed.drafts[0].operation.input.instruction,'保留原图与预算');assert.deepEqual(listed.drafts[0].scope.readyPageIds,[]);assert.deepEqual(listed.drafts[0].approvalRefs,['approval-original']);
 assert.equal((await reopened.call(f.base+'/draft-persist/cancel',{})).draft.stage,'cancelled');
 assert.equal((await reopened.call(f.base)).drafts.length,0);assert.equal(f.service.current(p.id).pages.length,1);
});

test('草稿提交前展示页面来源、批准及绑定变化，删除页面不能确认继续',async t=>{
 const f=await setup(t),s=await f.start(),p=f.project,pageId=p.pages[0].id;
 await s.call(f.base,{id:'draft-changes',operation:{path:`/api/projects/${p.id}/continuous-analysis`,input:{pageId}},scope:{pageIds:[pageId]}});
 await f.service.addText(p.id,{content:'后来添加的内容'});
 let review=await s.call(f.base+'/draft-changes/review',{});assert.equal(review.canStart,false);assert.match(review.changes.join('；'),/来源或版本/);
 review=await s.call(f.base+'/draft-changes/review',{confirmed:true});assert.equal(review.canStart,true);
 await f.service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'new-project',name:'新归属'});
 review=await s.call(f.base+'/draft-changes/review',{});assert.match(review.changes.join('；'),/归属或绑定代次/);
 await f.service.createPage(p.id,{operationId:'new-page',name:'保留页',width:256,height:256});await f.service.deletePage(p.id,{operationId:'delete-page',pageId,revision:f.service.current(p.id).revision});
 review=await s.call(f.base+'/draft-changes/review',{confirmed:true});assert.equal(review.canStart,false);assert.match(review.changes.join('；'),/页面已删除/);
});

test('真实编辑器未绑定提交先保存草稿，关闭重开后明确继续及取消',async t=>{
 const f=await setup(t),s=await f.start(),p=f.project;await f.service.addText(p.id,{content:'原文字'});
 const {openEditorPage}=await import('../../test-support/editor-page.js');let editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());
 if(visible(editor.$('#project-onboarding')))await editor.click('#project-onboarding-later');
 await editor.click('.instance');await editor.click('#generation-button');
 assert.ok(visible(editor.$('#codex-instruction'))&&visible(editor.$('#codex-submit')));
 editor.$('#codex-instruction').value='重开后保留的修改意见';await editor.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await editor.idle();
 const saved=await s.call(f.base);assert.equal(saved.drafts.length,1);assert.equal(saved.drafts[0].operation.input.text,'重开后保留的修改意见');assert.equal(saved.drafts[0].requestId,undefined);
 editor.dispose();editor=await openEditorPage({origin:s.origin,projectId:p.id});await editor.click('#conversation-button');const draft=saved.drafts[0];assert.ok(editor.$('#pending-draft-continue-'+draft.id));await editor.click('#pending-draft-continue-'+draft.id);assert.equal((await s.call(f.base+'/'+draft.id)).draft.requestId,undefined);await editor.click('#pending-draft-review-'+draft.id);assert.equal(editor.$('#pending-draft-restored').hidden,false);assert.ok(editor.$('#pending-draft-start-'+draft.id));assert.equal((await s.call(f.base+'/'+draft.id)).draft.requestId,undefined);
 await editor.click('#pending-draft-return');await editor.click('#pending-draft-cancel-'+draft.id);assert.equal((await s.call(f.base)).drafts.length,0);
});

test('两个标签同时开始同一草稿只派发一次，重启核对原请求不重投',async t=>{
 const envelopes=[],threadId='00000000-0000-0000-0000-000000000077',f=await setup(t,{routing:false,threadId,transport:{async submit(envelope){envelopes.push(envelope);return {receipt:'controlled'};}}}),s=await f.start(),p=f.project;
 await f.service.addText(p.id,{content:'原文字'});const current=f.service.current(p.id),page=current.pages[0],instance=page.instances[0];
 await s.call(f.base,{id:'draft-once',role:'editing',operation:{path:'/api/codex/requests',input:{requestId:'original-request-77',targetThreadId:threadId,text:'只提交一次',context:{projectId:p.id,pageId:page.id,instanceId:instance.id,inputRevision:current.revision,targetSnapshot:instance}}},scope:{pageIds:[page.id]}});
 const review=await s.call(f.base+'/draft-once/review',{confirmed:true}),body={confirmed:true,revision:review.draft.revision};
 const both=await Promise.all([s.call(f.base+'/draft-once/submit',body),s.call(f.base+'/draft-once/submit',body)]);assert.equal(both[0].status,200);assert.equal(both[1].status,200);assert.equal(envelopes.length,1);assert.equal(envelopes[0].requestId,'original-request-77');
 const reopened=await f.start(new ProjectService(f.root)),again=await reopened.call(f.base+'/draft-once/submit',body);assert.equal(again.reused,true);assert.equal(envelopes.length,1);assert.equal(again.draft.requestId,'original-request-77');assert.equal(again.request.requests[0].requestId,'original-request-77');
});

test('开始恢复的文字草稿遇到过期目标时，显示原拒绝原因并可返回核对',async t=>{
 const envelopes=[],threadId='00000000-0000-0000-0000-000000000077',f=await setup(t,{routing:false,threadId,transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start(),p=f.project;
 await f.service.addText(p.id,{content:'当前文字'});const current=f.service.current(p.id),page=current.pages[0],instance=page.instances[0];
 const original=f.base+'/stale-edit-target',operation={path:'/api/codex/requests',input:{requestId:'stale-edit-target-request',targetThreadId:threadId,text:'修改原目标',context:{projectId:p.id,pageId:page.id,instanceId:instance.id,inputRevision:current.revision,targetSnapshot:{...instance,content:'已变化的文字'}}}};
 await s.call(f.base,{id:'stale-edit-target',role:'editing',operation});
 const {openEditorPage}=await import('../../test-support/editor-page.js'),editor=await openEditorPage({origin:s.origin,projectId:p.id});
 t.after(()=>editor.dispose());
 await editor.click('#conversation-button');
 await editor.click('#pending-draft-continue-stale-edit-target');
 await editor.click('#pending-draft-review-stale-edit-target');
 assert.equal(editor.$('#pending-draft-restored').hidden,false);
 await editor.click('#pending-draft-start-stale-edit-target');
 const result=await s.call(original);
 assert.equal(result.draft.stage,'rejected');
 assert.match(result.draft.message,/业务尚未派发.*选中目标已经变化/);
 const overlay=editor.$('#pending-draft-restored');
 assert.equal(overlay.hidden,false);
 assert.match(overlay.querySelectorAll('p').map(node=>node.textContent).join(' '),/业务尚未派发.*选中目标已经变化/);
 assert.equal(editor.$('#codex-instruction').value,operation.input.text);
 assert.equal(editor.$('#pending-draft-start-stale-edit-target'),null);
 await editor.click('#pending-draft-return');
 assert.equal(overlay.hidden,true);
 assert.equal(editor.$('#conversation-workbench').hidden,false);
 await editor.click('#pending-draft-check-stale-edit-target');
 assert.match(editor.$('#pending-drafts-status').textContent,/业务尚未派发.*选中目标已经变化/);
 const again=await s.call(original+'/submit',{confirmed:true,revision:result.draft.revision});assert.equal(again.reused,true);
 assert.equal(again.request.status,'rejected');assert.equal(again.draft.requestId,operation.input.requestId);
 assert.deepEqual(again.draft.requestRefs,[]);assert.deepEqual(again.draft.operation,operation);
 assert.equal(envelopes.length,0);
});

test('准备主聊天并开始遇到已登记的拒绝时，保留原输入和核对入口',async t=>{
 const envelopes=[],threadId='00000000-0000-0000-0000-000000000077',f=await setup(t,{routing:false,threadId,transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start();
 const project=await f.service.addText(f.project.id,{content:'当前文字'}),page=project.pages[0],instance=page.instances[0];
 const draftId='prepare-stale-edit',original=f.base+'/'+draftId,requestId='prepare-original-text';
 const operation={path:'/api/codex/requests',input:{requestId,targetThreadId:threadId,text:'保留准备后的原文字要求',context:{projectId:project.id,pageId:page.id,instanceId:instance.id,inputRevision:project.revision,targetSnapshot:{...instance,content:'原快照文字'}}}};
 assert.equal((await s.call(f.base,{id:draftId,role:'editing',operation})).status,200);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),editor=await openEditorPage({origin:s.origin,projectId:project.id});
 t.after(()=>editor.dispose());
 await editor.click('#conversation-button');
 await editor.click('#pending-draft-continue-'+draftId);
 await editor.click('#pending-draft-prepare-'+draftId);
 const rejected=await s.call(original);
 assert.equal(rejected.status,200);
 assert.equal(rejected.draft.stage,'rejected');
 assert.match(editor.$('#pending-drafts-status').textContent,/业务尚未派发.*选中目标已经变化/);
 assert.doesNotMatch(editor.$('#notice').textContent,/原操作已提交/);
 assert.equal(editor.$('#pending-draft-prepare-'+draftId),null);
 assert.ok(editor.$('#pending-drafts-items').querySelectorAll('p').some(node=>node.textContent.includes(operation.input.text)));
 await editor.click('#pending-draft-check-'+draftId);
 assert.match(editor.$('#pending-drafts-status').textContent,/选中目标已经变化/);
 await editor.click('#conversation-back');
 assert.equal(editor.$('#conversation-workbench').hidden,true);
 const again=await s.call(original+'/prepare-start',{confirmed:true,revision:rejected.draft.revision});
 assert.equal(again.reused,true);
 assert.equal(again.draft.requestId,requestId);
 assert.deepEqual(again.draft.operation,operation);
 assert.equal(envelopes.length,0);
});

test('直接提交文字修改遇到过期目标时，显示未派发原因并保留原修改意见',async t=>{
 const envelopes=[],threadId='00000000-0000-0000-0000-000000000077',f=await setup(t,{routing:false,threadId,transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start();
 const project=await f.service.addText(f.project.id,{content:'原画布文字'}),page=project.pages[0],instance=page.instances[0];
 const {openEditorPage}=await import('../../test-support/editor-page.js'),editor=await openEditorPage({origin:s.origin,projectId:project.id});
 t.after(()=>editor.dispose());
 await editor.click('.instance');
 await editor.click('#generation-button');
 const input=editor.$('#codex-instruction'),submit=editor.$('#codex-submit'),text='保留这次原修改意见';
 input.value=text;input.oninput();
 const updated=await s.call(`/api/projects/${project.id}/text/${instance.id}`,{pageId:page.id,content:'另一个标签修改的文字'});
 assert.equal(updated.status,200);
 await submit.parentElement.onsubmit({preventDefault(){}});
 await editor.poll();
 const {drafts}=await s.call(f.base);
 assert.equal(drafts.length,1);
 const [draft]=drafts;
 assert.equal(draft.stage,'rejected');
 assert.equal(draft.requestId,draft.operation.input.requestId);
 assert.equal(draft.operation.input.text,text);
 assert.deepEqual(draft.operation.input.context.targetSnapshot,instance);
 assert.equal(editor.$('#component-generation').hidden,false);
 assert.equal(input.value,text);
 assert.match(editor.$('#codex-status').textContent,/请求失败.*业务尚未派发.*选中目标已经变化/);
 assert.doesNotMatch(editor.$('#codex-status').textContent,/待核实|连接查询失败/);
 assert.equal(submit.disabled,true);
 assert.equal(envelopes.length,0);
});

test('提交意图登记后进程中断，重开立即显示原请求未知且绝不重投',async t=>{
 const {writeFile}=await import('node:fs/promises'),envelopes=[],f=await setup(t,{routing:false,threadId:'00000000-0000-0000-0000-000000000077',transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start(),p=f.project;
 await s.call(f.base,{id:'interrupted',operation:{path:`/api/projects/${p.id}/continuous-analysis`,input:{pageId:p.pages[0].id}}});
 await writeFile(join(f.service.directory(p.id),'.pending-drafts','interrupted.intent'),JSON.stringify({requestId:'original-interrupted-request',registeredAt:'2026-11-05T00:00:00.000Z'}));
 const reopened=await f.start(new ProjectService(f.root)),listed=await reopened.call(f.base);assert.equal(listed.drafts[0].stage,'unknown');assert.equal(listed.drafts[0].requestId,'original-interrupted-request');
 const result=await reopened.call(f.base+'/interrupted/submit',{confirmed:true});assert.equal(result.reused,true);assert.equal(result.request.requestId,'original-interrupted-request');assert.equal(envelopes.length,0);
});

test('草稿持久化失败准确提示并阻止业务，凭据不能复制到草稿',async t=>{
 const {writeFile}=await import('node:fs/promises'),f=await setup(t),s=await f.start(),p=f.project;
 const body={operation:{path:`/api/projects/${p.id}/continuous-analysis`,input:{pageId:p.pages[0].id}}};
 const credential=await s.call(f.base,{...body,id:'credential',operation:{...body.operation,input:{...body.operation.input,sessionToken:'private-credential'}}});assert.equal(credential.status,400);assert.match(credential.error,/凭据/);
 await writeFile(join(f.service.directory(p.id),'.pending-drafts'),'受控文件系统失败');const failed=await s.call(f.base,{...body,id:'failed-save'});assert.equal(failed.status,500);assert.match(failed.error,/草稿保存失败/);
 assert.equal(f.service.current(p.id).referencePlanning?.requests?.length??0,0);
});

test('视觉输入已更新时旧批准草稿先提示过期范围，不能以原预算直接开始',async t=>{
 const envelopes=[],f=await setup(t,{routing:false,threadId:'00000000-0000-0000-0000-000000000077',transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start(),p=f.project,base=`/api/projects/${p.id}`;
 const input={pageId:p.pages[0].id,width:256,height:256,functions:'奖励说明与领取按钮',visualRequirements:'暖色木质'},saved=await s.call(base+'/visual-input',input);
 const approved=await s.call(base+'/approve-visual',{inputDigest:saved.visualDrafts.input.digest,scope:'当前页面一份整体视觉稿',maxCalls:1,stopCondition:'取得一份返回后停止',actor:'user',purpose:'validation',authorizationEvidence:'受控批准适用性测试，零真实图片'}),approval=approved.visualDrafts.approvals[0];assert.equal(approved.status,200);
 const operation={path:'/api/visual-codex/requests',input:{text:'保留原已审范围',context:{projectId:p.id,pageId:p.pages[0].id,inputDigest:saved.visualDrafts.input.digest,approvalId:approval.id}}};await s.call(f.base,{id:'expired-visual-input',operation});const checked=await s.call(f.base+'/expired-visual-input/review',{confirmed:true});
 assert.equal((await s.call(base+'/visual-input',{...input,visualRequirements:'蓝色冰晶'})).status,200);
 const review=await s.call(f.base+'/expired-visual-input/review',{});assert.equal(review.canStart,false);assert.match(review.changes.join('；'),/输入.*变化/);
 assert.equal((await s.call(f.base+'/expired-visual-input/review',{confirmed:true})).canStart,false);
 assert.equal((await s.call(f.base+'/expired-visual-input/submit',{confirmed:true,revision:checked.draft.revision})).status,409);const original=await s.call(f.base+'/expired-visual-input');assert.equal(original.draft.requestId,undefined);assert.deepEqual(original.draft.operation,operation);assert.deepEqual(f.service.current(p.id).visualDrafts.approvals,[approval]);assert.equal(envelopes.length,0);
});

test('批量草稿原选成员与明确就绪范围独立保存，绑定晚到不扩展范围',async t=>{
 const f=await setup(t),s=await f.start(),p=f.project;await f.service.createPage(p.id,{operationId:'scope-second',name:'第二个界面',width:256,height:256});const ids=f.service.current(p.id).pages.map(p=>p.id);
 const saved=await s.call(f.base,{id:'batch-scope',role:'planning',operation:{path:`/api/projects/${p.id}/batch-components/analyze`,input:{batchId:'current-pages',operationId:'batch-origin',mode:'original',itemIds:ids,instructions:'原选两个成员'}},scope:{pageIds:ids,selectedPageIds:ids,readyPageIds:[ids[0]]}});assert.equal(saved.status,200);assert.deepEqual(saved.draft.scope.members.map(m=>m.pageId),ids);
 await f.service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'controlled',name:'受控项目'});await f.service.bindConversation(p.id,{actor:'user',role:'editing',pageId:ids[1],operationId:'late-binding',evidence:'受控晚到结果',binding:{host:'local',projectId:'controlled',threadId:'00000000-0000-0000-0000-000000000078',title:'第二页晚到'}});
 const review=await s.call(f.base+'/batch-scope/review',{});assert.deepEqual(review.draft.scope.selectedPageIds,ids);assert.deepEqual(review.draft.scope.readyPageIds,[ids[0]]);assert.match(review.changes.join('；'),/绑定代次/);
 const expansion=await s.call(f.base+'/batch-scope/review',{confirmed:true,readyPageIds:[...ids,'outside-original']});assert.equal(expansion.status,409);
 const linked=await s.call(f.base+'/batch-scope/review',{confirmed:true,readyPageIds:[ids[0]],batchReadinessId:'ready-overview-original'});assert.equal(linked.draft.batchReadinessId,'ready-overview-original');assert.deepEqual(linked.draft.operation,saved.draft.operation);
});

test('批量草稿只开始明确就绪项，未选就绪成员不派发且原批准额度保留',async t=>{
 const {readFile}=await import('node:fs/promises'),envelopes=[],f=await setup(t,{routing:false,threadId:'00000000-0000-0000-0000-000000000077',transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start(),p=f.project,base=`/api/projects/${p.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const files=[['one',png],['two',labeledPng(png,'two')]];
 const imported=await s.call(base+'/image-import-batches',{operationId:'partial-source',sourceKind:'files',entries:files.map(([id,bytes])=>({id,name:id+'.png',relativePath:id+'.png',size:bytes.length}))}),batchId=imported.batch.id;
 for(const [id,bytes] of files)assert.equal((await s.call(base+'/image-import-items',{batchId,itemId:id,base64:bytes.toString('base64')})).status,200);
 const settings={functions:'保留全部功能',visualRequirements:'水彩暖色',creationControls:{style:'change',layout:'preserve',layoutRequirements:''},scope:'各生成一份',maxCalls:1,stopCondition:'取得一份返回即停止'};
 assert.equal((await s.call(base+'/batch-visual/settings',{batchId,settings,overrides:{}})).status,200);
 const review=(await s.call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds:['one','two']})).review;
 assert.equal((await s.call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控测试两项各一次，仅验证请求不生图'})).status,200);
 const ids=review.members.map(m=>m.source.pageId),saved=await s.call(f.base,{id:'partial-ready',role:'planning',operation:{path:base+'/batch-visual/advance',input:{batchId,reviewId:review.id}},scope:{pageIds:ids,selectedPageIds:ids,readyPageIds:[ids[0]]}});assert.equal(saved.status,200);
 assert.equal((await s.call(base+'/visual-input',{...review.members[0].input,visualRequirements:'临时更新后的创作要求'})).status,200);const expired=await s.call(f.base+'/partial-ready/review',{confirmed:true});assert.equal(expired.canStart,false);assert.match(expired.changes.join('；'),/输入.*变化/);assert.equal(envelopes.length,0);
 assert.equal((await s.call(base+'/visual-input',review.members[0].input)).status,200);
 const before=f.service.current(p.id).visualDrafts.approvals.map(a=>({id:a.id,maxCalls:a.maxCalls}));const checked=await s.call(f.base+'/partial-ready/review',{confirmed:true}),submitted=await s.call(f.base+'/partial-ready/submit',{confirmed:true,revision:checked.draft.revision});assert.equal(submitted.status,200);assert.equal(submitted.draft.stage,'submitted');
 await new Promise(r=>setImmediate(r));assert.equal(envelopes.length,1);assert.equal(envelopes[0].context.pageId,ids[0]);assert.deepEqual(f.service.current(p.id).visualDrafts.approvals.map(a=>({id:a.id,maxCalls:a.maxCalls})),before);
 await s.call(f.base+'/partial-ready/submit',{confirmed:true,revision:checked.draft.revision});assert.equal(envelopes.length,1);
 const resumed=await s.call(f.base,{id:'resume-partial-ready',inlinePreflight:true,role:'planning',operation:saved.draft.operation});
 assert.equal(resumed.status,200,JSON.stringify(resumed));
 assert.deepEqual(resumed.draft.scope.selectedPageIds,ids);
 assert.deepEqual(resumed.draft.scope.readyPageIds,[ids[0]],'同一总览续跑保持原就绪子集');
 const resumable=f.base+'/'+resumed.draft.id;
 const preview=await s.call(resumable+'/review',{});
 const next=await s.call(resumable+'/review',{confirmed:true,reviewProof:preview.reviewProof});
 assert.deepEqual(next.draft.scope.readyPageIds,[ids[0]]);
 const replayed=await s.call(resumable+'/submit',{confirmed:true,revision:next.draft.revision});
 assert.equal(replayed.draft.stage,'submitted');
 assert.equal(envelopes.length,1);
});

test('两个真实编辑器标签继续同一草稿，审阅返回后单独开始且只派发一次',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),envelopes=[],threadId='00000000-0000-0000-0000-000000000077',f=await setup(t,{routing:false,threadId,transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start(),p=f.project;await f.service.addText(p.id,{content:'原文字'});const current=f.service.current(p.id),page=current.pages[0],instance=page.instances[0];
 await s.call(f.base,{id:'two-real-tabs',role:'editing',operation:{path:'/api/codex/requests',input:{requestId:'original-real-tabs',targetThreadId:threadId,text:'两个标签保留原修改',context:{projectId:p.id,pageId:page.id,instanceId:instance.id,inputRevision:current.revision,targetSnapshot:instance}}}});
 const first=await openEditorPage({origin:s.origin,projectId:p.id}),second=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>{first.dispose();second.dispose();});
 for(const editor of [first,second]){await editor.click('#conversation-button');await editor.click('#pending-draft-continue-two-real-tabs');await editor.click('#pending-draft-review-two-real-tabs');assert.equal(editor.$('#codex-instruction').value,'两个标签保留原修改');}
 assert.equal(envelopes.length,0);await Promise.all([first.click('#pending-draft-start-two-real-tabs'),second.click('#pending-draft-start-two-real-tabs')]);assert.equal(envelopes.length,1);assert.equal(envelopes[0].requestId,'original-real-tabs');assert.equal((await s.call(f.base+'/two-real-tabs')).draft.requestRefs[0].requestId,'original-real-tabs');
});

test('异步能力预检期间页面依据变化，草稿停止在登记之前并保留原输入',async t=>{
 let release,arrive;const wait=new Promise(r=>release=r),arrived=new Promise(r=>arrive=r),envelopes=[],threadId='00000000-0000-0000-0000-000000000077',f=await setup(t,{verifyAvailability:async({binding,connectionGeneration})=>({host:binding.host,projectId:binding.projectId,threadId:binding.threadId,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(file=>({...file,readable:true}))}),checkCapabilities:async()=>{arrive();await wait;return Object.fromEntries(['identity','messageDelivery','fileAccess','callback','imageRead','imageGeneration'].map(k=>[k,{status:'verified'}]));},transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start(),p=f.project;
 await f.service.addText(p.id,{content:'原文字'});await f.service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'controlled',name:'受控工程'});for(const role of ['planning','editing'])await f.service.bindConversation(p.id,{actor:'user',role,pageId:p.pages[0].id,operationId:'seed-race-'+role,evidence:'受控能力边界',binding:{host:'local',projectId:'controlled',threadId:role==='editing'?threadId:'00000000-0000-0000-0000-000000000079',title:role}});
 const current=f.service.current(p.id),page=current.pages[0],instance=page.instances[0];await s.call(f.base,{id:'source-race',role:'editing',operation:{path:'/api/codex/requests',input:{requestId:'source-race-original',text:'保留此原输入',context:{projectId:p.id,pageId:page.id,instanceId:instance.id,inputRevision:current.revision,targetSnapshot:instance}}}});const review=await s.call(f.base+'/source-race/review',{confirmed:true});
 const submitting=s.call(f.base+'/source-race/submit',{confirmed:true,revision:review.draft.revision});await arrived;await f.service.addText(p.id,{content:'预检期间的新页面内容'});release();const result=await submitting;assert.equal(result.status,409);assert.match(result.error,/核对期间草稿依据已变化/);assert.equal(envelopes.length,0);const original=await s.call(f.base+'/source-race');assert.equal(original.draft.requestId,undefined);assert.equal(original.draft.operation.input.text,'保留此原输入');
});

test('准备并开始期间工程归属变化时保留原草稿，重新审阅前不派发到新项目',async t=>{
 let move=false,creations=0;const envelopes=[],threadId='00000000-0000-0000-0000-000000000077';
 const f=await setup(t,{createMainThread:async()=>{creations++;throw new Error('禁止为变化后的项目创建聊天');},verifyAvailability:async({binding,connectionGeneration})=>({host:binding.host,projectId:binding.projectId,threadId:binding.threadId,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),verifyHostAccess:async({binding,manifest})=>({status:'verified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:manifest.files.map(file=>({...file,readable:true}))}),checkCapabilities:async()=>{
  if(move){move=false;const bindings=f.service.conversationState(p.id);delete bindings.interfaceId;bindings.codexProject={host:'local',projectId:'new-project',name:'新归属'};bindings.generation=(bindings.generation??0)+1;for(const role of ['planning','editing']){bindings[role].history.push(bindings[role].current);bindings[role].current=null;}await f.service.save(p.id,{conversationBindings:bindings});}
  return Object.fromEntries(['identity','messageDelivery','fileAccess','callback','imageRead','imageGeneration'].map(k=>[k,{status:'verified'}]));
 },transport:{async submit(e){envelopes.push(e);return {};}}}),p=f.project;
 async function bind(projectId){await f.service.selectCodexProject(p.id,{actor:'user',host:'local',projectId,name:projectId});for(const role of ['planning','editing'])await f.service.bindConversation(p.id,{actor:'user',role,pageId:p.pages[0].id,operationId:projectId+'-'+role,evidence:'受控归属变化',binding:{host:'local',projectId,threadId:role==='planning'?threadId:'00000000-0000-0000-0000-000000000079',title:role}});}
 await bind('original-project');const s=await f.start(),input={phase:'design-advice',pageId:p.pages[0].id,instructions:'只在审阅过的工程归属中给出零图片建议'};
 await s.call(f.base,{id:'prepare-project-race',role:'planning',operation:{path:`/api/projects/${p.id}/suite-request`,input}});const reviewed=await s.call(f.base+'/prepare-project-race/review',{confirmed:true});move=true;
 const result=await s.call(f.base+'/prepare-project-race/prepare-start',{confirmed:true,revision:reviewed.draft.revision});
 assert.equal(result.status,200);assert.equal(result.draft.preparation.status,'blocked');assert.match(result.draft.preparation.message,/Codex项目已变化/);assert.equal(result.draft.requestId,undefined);assert.deepEqual(result.draft.operation.input,input);assert.equal(envelopes.length,0);assert.equal(creations,0);
 const reopened=await s.call(f.base+'/prepare-project-race');assert.equal(reopened.draft.preparation.status,'blocked');assert.equal(reopened.draft.requestId,undefined);assert.equal(envelopes.length,0);
 await bind('new-project');const nextReview=await s.call(f.base+'/prepare-project-race/review',{confirmed:true});assert.match(nextReview.changes.join('；'),/归属或绑定代次/);assert.equal(envelopes.length,0);
 const continued=await s.call(f.base+'/prepare-project-race/prepare-start',{confirmed:true,revision:nextReview.draft.revision});assert.equal(continued.draft.stage,'submitted');for(let n=0;n<50&&!envelopes.length;n++)await new Promise(r=>setTimeout(r,10));assert.equal(envelopes.length,1);assert.equal(envelopes[0].conversation.codexProjectId,'new-project');assert.equal(envelopes[0].context.maxCalls,0);assert.deepEqual(continued.draft.operation.input,input);
});

test('草稿确认等待时切换工程，晚到确认不打开制作面板或覆盖新工程输入',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),f=await setup(t),s=await f.start(),p=f.project;
 const other=await f.service.create({name:'另一个工程',width:256,height:256});
 const input={text:'原工程的修改要求',context:{projectId:p.id,pageId:p.pages[0].id},budget:{maxCalls:1}};
 await s.call(f.base,{id:'confirm-switch',role:'editing',operation:{path:'/api/codex/requests',input}});
 const editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#pending-draft-continue-confirm-switch');
 const delayed=editor.delayNextResponse({path:f.base+'/confirm-switch/review'}),confirming=editor.click('#pending-draft-review-confirm-switch');await delayed.arrived;
 await editor.click('#home-button');await editor.$('#delete-project-'+other.id).parentElement.querySelector('button').onclick();await editor.idle();
 editor.$('#codex-instruction').value='新工程自己的输入';
 delayed.release();await confirming;
 assert.equal(editor.$('#project-title').textContent,other.name);assert.equal(editor.$('#codex-instruction').value,'新工程自己的输入');assert.equal(editor.$('#workflow-panel').hidden,true);assert.equal(editor.$('#pending-draft-restored').hidden,true);
 const original=await s.call(f.base+'/confirm-switch');assert.deepEqual(original.draft.operation.input,input);assert.equal(original.draft.requestId,undefined);assert.equal((await s.call(`/api/projects/${other.id}/pending-drafts`)).drafts.length,0);
 await editor.click('#home-button');await editor.$('#delete-project-'+p.id).parentElement.querySelector('button').onclick();await editor.idle();await editor.click('#conversation-button');await editor.click('#pending-draft-continue-confirm-switch');await editor.click('#pending-draft-review-confirm-switch');
 assert.equal(editor.$('#codex-instruction').value,input.text);assert.equal(editor.$('#pending-draft-restored').hidden,false);
});

test('继续草稿等待后离开再回同工程，旧审阅不覆盖新列表',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),f=await setup(t),s=await f.start(),p=f.project;
 await s.call(f.base,{id:'continue-leave',operation:{path:`/api/projects/${p.id}/continuous-analysis`,input:{pageId:p.pages[0].id,instruction:'原输入'}}});
 const editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());await editor.click('#conversation-button');
 const delayed=editor.delayNextResponse({path:f.base+'/continue-leave/review'}),continuing=editor.click('#pending-draft-continue-continue-leave');await delayed.arrived;
 await editor.click('#conversation-back');delayed.release();await continuing;
 assert.equal(editor.$('#pending-drafts-items').childElementCount,0);assert.equal(editor.$('#pending-draft-review-continue-leave'),null);assert.equal(editor.$('#pending-draft-restored').hidden,true);
 await editor.click('#conversation-button');await editor.click('#pending-draft-continue-continue-leave');assert.ok(editor.$('#pending-draft-review-continue-leave'));assert.equal((await s.call(f.base+'/continue-leave')).draft.requestId,undefined);
});

test('开始草稿等待时切换工程，原结果保留且新工程与输入不被晚到结果替换',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),envelopes=[],threadId='00000000-0000-0000-0000-000000000077',f=await setup(t,{routing:false,threadId,transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start(),p=f.project;
 await f.service.addText(p.id,{content:'原文字'});const current=f.service.current(p.id),page=current.pages[0],instance=page.instances[0],other=await f.service.create({name:'结果等待中的新工程',width:256,height:256});
 const input={requestId:'start-switch-original',targetThreadId:threadId,text:'原操作输入',context:{projectId:p.id,pageId:page.id,instanceId:instance.id,inputRevision:current.revision,targetSnapshot:instance}};
 await s.call(f.base,{id:'start-switch',role:'editing',operation:{path:'/api/codex/requests',input}});
 const editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());await editor.click('#conversation-button');await editor.click('#pending-draft-continue-start-switch');await editor.click('#pending-draft-review-start-switch');
 const delayed=editor.delayNextResponse({path:f.base+'/start-switch/submit'}),starting=editor.click('#pending-draft-start-start-switch');await delayed.arrived;
 await editor.click('#home-button');assert.equal(editor.$('#pending-draft-restored').hidden,true);await editor.$('#delete-project-'+other.id).parentElement.querySelector('button').onclick();await editor.idle();editor.$('#codex-instruction').value='新工程继续编辑';const notice=editor.$('#notice').textContent;
 delayed.release();await starting;assert.equal(editor.$('#project-title').textContent,other.name);assert.equal(editor.$('#codex-instruction').value,'新工程继续编辑');assert.equal(editor.$('#notice').textContent,notice);assert.equal(editor.$('#pending-draft-restored').hidden,true);assert.equal(editor.$('#workflow-panel').hidden,true);
 const original=await s.call(f.base+'/start-switch');assert.equal(original.draft.requestId,input.requestId);assert.deepEqual(original.draft.operation.input,input);assert.equal(envelopes.length,1);assert.equal(envelopes[0].requestId,input.requestId);
});

test('整套规划草稿恢复到整套规划并保留原输入，单独开始前不发送',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),f=await setup(t),s=await f.start(),p=f.project,input={phase:'components',scopeDigest:'original-suite-scope',instructions:'整套页面共用组件要求'};
 await s.call(f.base,{id:'suite-return',role:'planning',operation:{path:`/api/projects/${p.id}/suite-request`,input}});
 const editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());await editor.click('#conversation-button');await editor.click('#pending-draft-continue-suite-return');await editor.click('#pending-draft-review-suite-return');
 assert.equal(editor.$('#suite-plan').hidden,false);assert.equal(editor.$('#suite-instructions').value,input.instructions);assert.equal(editor.$('#pending-draft-restored').hidden,false);assert.deepEqual((await s.call(f.base+'/suite-return')).draft.operation.input,input);assert.equal((await s.call(f.base+'/suite-return')).draft.requestId,undefined);
});

test('批量视觉草稿恢复到原批次总览并保留预算及原选范围',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),{readFile}=await import('node:fs/promises'),f=await setup(t),s=await f.start(),p=f.project,base=`/api/projects/${p.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const imported=await s.call(base+'/image-import-batches',{operationId:'restore-batch',sourceKind:'files',entries:[{id:'one',name:'原批次.png',relativePath:'原批次.png',size:png.length}]});const batchId=imported.batch.id;
 await s.call(base+'/image-import-items',{batchId,itemId:'one',base64:png.toString('base64')});
 const settings={functions:'原图全部功能',visualRequirements:'原水彩要求',creationControls:{style:'change',layout:'preserve',layoutRequirements:''},scope:'原图一份',maxCalls:2,stopCondition:'取得一份即停止'};await s.call(base+'/batch-visual/settings',{batchId,settings,overrides:{}});const review=(await s.call(base+'/batch-visual/review',{mode:'direct',batchId,itemIds:['one']})).review;
 const input={batchId,reviewId:review.id};await s.call(f.base,{id:'batch-return',role:'planning',operation:{path:base+'/batch-visual/advance',input}});
 const editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());await editor.click('#conversation-button');await editor.click('#pending-draft-continue-batch-return');await editor.click('#pending-draft-review-batch-return');
 assert.equal(editor.$('#batch-visual-creation').hidden,false);assert.match(editor.$('#batch-visual-review-summary').textContent,/1 张图.*2/);assert.ok(editor.$('#batch-visual-item-one'));assert.equal(editor.$('#batch-visual-item-one').checked,true);assert.equal(editor.$('#pending-draft-restored').hidden,false);
 const original=await s.call(f.base+'/batch-return');assert.deepEqual(original.draft.operation.input,input);assert.deepEqual(original.draft.scope.selectedPageIds,review.members.map(m=>m.source.pageId));assert.equal(original.draft.requestId,undefined);
});

test('原业务接收后草稿原子保存短暂忙只重试同一文件，最终结果可查且只派发原请求一次',{skip:process.platform!=='win32'},async t=>{
 const {rename}=await import('node:fs/promises'),f=await setup(t);let busy=0,dispatches=0;const attempts=[];
 const drafts=createPendingDrafts({service:f.service,renameFile:async(from,to)=>{if(busy){busy--;attempts.push(from);throw Object.assign(new Error('受控短暂读占用'),{code:'EPERM'});}if(attempts.length)attempts.push(from);return rename(from,to);},dispatch:async draft=>{dispatches++;await drafts.registerRequest(f.project.id,draft.id,'planning','accepted-original-request');busy=1;return {accepted:true};}});
 const saved=(await drafts.save(f.project.id,{id:'busy-final-save',operation:{path:`/api/projects/${f.project.id}/continuous-analysis`,input:{pageId:f.project.pages[0].id,requestId:'accepted-original-request'}}})).draft,checked=await drafts.review(f.project.id,saved.id,{confirmed:true}),submitted=await drafts.submit(f.project.id,saved.id,{confirmed:true,revision:checked.draft.revision});
 assert.equal(submitted.error,undefined);assert.equal(submitted.draft.stage,'submitted');assert.equal(dispatches,1);assert.equal(attempts.length,2);assert.equal(attempts[0],attempts[1]);const persisted=await drafts.inspect(f.project.id,saved.id);assert.equal(persisted.draft.stage,'submitted');assert.deepEqual(persisted.draft.requestRefs,[{namespace:'planning',requestId:'accepted-original-request'}]);assert.equal((await drafts.submit(f.project.id,saved.id,{confirmed:true,revision:checked.draft.revision})).reused,true);assert.equal(dispatches,1);
});

test('原草稿的同一请求引用跨状态与重开保持一次写入，引用损坏时拒绝继续登记',async t=>{
 const {rename,readFile,writeFile}=await import('node:fs/promises'),f=await setup(t);let referenceWrites=0,dispatches=0;
 const drafts=createPendingDrafts({service:f.service,renameFile:async(from,to)=>{if(to.includes('.requests')){referenceWrites++;if(referenceWrites>1)throw Object.assign(new Error('受控已存在请求引用替换受阻'),{code:'EPERM'});}return rename(from,to);},dispatch:async draft=>{dispatches++;await drafts.registerRequest(f.project.id,draft.id,'visual','immutable-original-request');return {accepted:true};}});
 await drafts.save(f.project.id,{id:'immutable-ref',operation:{path:`/api/projects/${f.project.id}/continuous-analysis`,input:{pageId:f.project.pages[0].id,requestId:'immutable-original-request'}}});const checked=await drafts.review(f.project.id,'immutable-ref',{confirmed:true});assert.equal((await drafts.submit(f.project.id,'immutable-ref',{confirmed:true,revision:checked.draft.revision})).draft.stage,'submitted');
 const path=join(f.service.directory(f.project.id),'.pending-drafts','immutable-ref.requests','visual-immutable-original-request.json'),original=await readFile(path,'utf8');await drafts.registerRequest(f.project.id,'immutable-ref','visual','immutable-original-request');assert.equal(referenceWrites,1);assert.equal(await readFile(path,'utf8'),original);
 const cold=createPendingDrafts({service:new ProjectService(f.root),renameFile:async()=>{throw new Error('已有引用不应替换');},dispatch:async()=>{dispatches++;throw new Error('原请求不应重派');}});await cold.registerRequest(f.project.id,'immutable-ref','visual','immutable-original-request');assert.deepEqual((await cold.inspect(f.project.id,'immutable-ref')).draft.requestRefs,[{namespace:'visual',requestId:'immutable-original-request'}]);assert.equal(dispatches,1);
 for(const damaged of [JSON.stringify({namespace:'visual',requestId:'different-request'}),JSON.stringify({namespace:'planning',requestId:'immutable-original-request'}),JSON.stringify({...JSON.parse(original),unexpected:true}),'{']){await writeFile(path,damaged);await assert.rejects(cold.registerRequest(f.project.id,'immutable-ref','visual','immutable-original-request'),error=>error.status===409);assert.equal(await readFile(path,'utf8'),damaged);}assert.equal(dispatches,1);
 await writeFile(path,original);const draftPath=join(f.service.directory(f.project.id),'.pending-drafts','immutable-ref.json'),foreign={...JSON.parse(await readFile(draftPath,'utf8')),projectId:'another-project'};await writeFile(draftPath,JSON.stringify(foreign));await assert.rejects(cold.registerRequest(f.project.id,'immutable-ref','visual','immutable-original-request'),error=>error.status===409);assert.equal(await readFile(path,'utf8'),original);assert.equal(dispatches,1);
});

test('业务已接收但草稿保存持续失败时保全原意图和原请求，重开只核对不重投',async t=>{
 const {rename}=await import('node:fs/promises'),f=await setup(t);let blocked=false,dispatches=0;
 const drafts=createPendingDrafts({service:f.service,renameFile:async(from,to)=>{if(blocked)throw Object.assign(new Error('受控持续保存失败'),{code:'EACCES'});return rename(from,to);},dispatch:async draft=>{dispatches++;await drafts.registerRequest(f.project.id,draft.id,'planning','accepted-before-save-failure');blocked=true;return {accepted:true};}});
 await drafts.save(f.project.id,{id:'failed-final-save',operation:{path:`/api/projects/${f.project.id}/continuous-analysis`,input:{pageId:f.project.pages[0].id,requestId:'accepted-before-save-failure'}}});const checked=await drafts.review(f.project.id,'failed-final-save',{confirmed:true});
 await assert.rejects(drafts.submit(f.project.id,'failed-final-save',{confirmed:true,revision:checked.draft.revision}),error=>error.status===500&&error.cause?.code==='EACCES');
 const cold=createPendingDrafts({service:new ProjectService(f.root),dispatch:async()=>{dispatches++;throw new Error('禁止重新派发');}}),original=await cold.inspect(f.project.id,'failed-final-save');assert.equal(original.draft.stage,'unknown');assert.equal(original.draft.requestId,'accepted-before-save-failure');assert.deepEqual(original.draft.requestRefs,[{namespace:'planning',requestId:'accepted-before-save-failure'}]);assert.equal((await cold.submit(f.project.id,'failed-final-save',{confirmed:true})).reused,true);assert.equal(dispatches,1);
});

test('已有原请求引用时不采纳未派发分类，原草稿保持未知并只核对同一请求',async t=>{
 const f=await setup(t);let dispatches=0;const drafts=createPendingDrafts({service:f.service,dispatch:async draft=>{dispatches++;await drafts.registerRequest(f.project.id,draft.id,'planning','registered-before-error');throw Object.assign(new Error('受控旧引用后的失败'),{notDispatched:true});}});
 await drafts.save(f.project.id,{id:'reference-protected',operation:{path:`/api/projects/${f.project.id}/continuous-analysis`,input:{pageId:f.project.pages[0].id,requestId:'registered-before-error'}}});const checked=await drafts.review(f.project.id,'reference-protected',{confirmed:true}),result=await drafts.submit(f.project.id,'reference-protected',{confirmed:true,revision:checked.draft.revision});assert.equal(result.draft.stage,'unknown');assert.equal(result.notDispatched,undefined);assert.equal((await drafts.submit(f.project.id,'reference-protected',{confirmed:true})).reused,true);assert.equal(dispatches,1);
});

test('已知本地失败终态未能保存时仍保留原未知意图，重开不得重新执行',async t=>{
 const {rename,readFile}=await import('node:fs/promises'),f=await setup(t);let dispatches=0;const drafts=createPendingDrafts({service:f.service,renameFile:async(from,to)=>{const value=JSON.parse(await readFile(from,'utf8'));if(value.stage==='rejected')throw Object.assign(new Error('受控拒绝状态保存失败'),{code:'EIO'});return rename(from,to);},dispatch:async()=>{dispatches++;throw Object.assign(new Error('已回滚本地准备'),{notDispatched:true});}});
 await drafts.save(f.project.id,{id:'rejection-save-failed',operation:{path:`/api/projects/${f.project.id}/continuous-analysis`,input:{pageId:f.project.pages[0].id,requestId:'original-local-intent'}}});const checked=await drafts.review(f.project.id,'rejection-save-failed',{confirmed:true});await assert.rejects(drafts.submit(f.project.id,'rejection-save-failed',{confirmed:true,revision:checked.draft.revision}),error=>error.status===500&&error.cause?.code==='EIO');
 const cold=createPendingDrafts({service:new ProjectService(f.root),dispatch:async()=>{dispatches++;throw new Error('禁止重投');}}),original=await cold.inspect(f.project.id,'rejection-save-failed');assert.equal(original.draft.stage,'unknown');assert.equal(original.draft.intent.requestId,'original-local-intent');assert.equal((await cold.submit(f.project.id,'rejection-save-failed',{confirmed:true})).reused,true);assert.equal(dispatches,1);
});

test('客户端自报未派发不能改变真实未知投递，重开相同原功能不生成第二份草稿',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),envelopes=[],f=await setup(t,{routing:false,threadId:'00000000-0000-0000-0000-000000000077',transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start(),p=f.project,png=await(await import('node:fs/promises')).readFile(new URL('../fixtures/panel.png',import.meta.url));
 await s.call(`/api/projects/${p.id}/references`,{pageId:p.pages[0].id,name:'原图.png',role:'structure',png:png.toString('base64')});
 let editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());await editor.click('#reference-button');await editor.click('#continuous-adopt');assert.equal(envelopes.length,1);const envelope=envelopes[0];await fetch(envelope.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+envelope.callback.token},body:JSON.stringify({requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status:'unknown',error:'受控真实投递结果未知',notDispatched:true,dispatchStatus:'not-dispatched'})});
 const original=(await s.call(f.base)).drafts[0];assert.notEqual(original.stage,'rejected');assert.equal((await s.call(f.base+'/'+original.id)).draft.requestRefs.length,1);editor.dispose();editor=await openEditorPage({origin:s.origin,projectId:p.id});await editor.click('#reference-button');
 assert.equal(editor.$('#continuous-adopt').disabled,true);
 await editor.click('#planning-original-check');assert.equal(editor.$('#planning-original-close').hidden,false);
 const reopened=await s.call(f.base);assert.equal(reopened.drafts.length,1);assert.equal(reopened.drafts[0].id,original.id);assert.equal(envelopes.length,1);assert.equal(editor.$('#reference-planning').hidden,false);assert.equal(editor.$('#task-recovery').hidden,true);assert.doesNotMatch(editor.$('#notice').textContent,/原操作已提交/);
});

test('零图片设计建议草稿恢复当前页的界面设计与原要求，单独开始前保持原操作及只读状态',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),envelopes=[],f=await setup(t,{routing:false,threadId:'00000000-0000-0000-0000-000000000077',transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start(),p=f.project,input={phase:'design-advice',pageId:p.pages[0].id,instructions:'标题置顶，奖励说明居中，底部独立领取按钮'};
 await s.call(f.base,{id:'advice-return',role:'planning',operation:{path:`/api/projects/${p.id}/suite-request`,input}});
 const editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());if(!editor.$('#project-onboarding').hidden)await editor.click('#project-onboarding-later');await editor.click('#conversation-button');await editor.click('#pending-draft-continue-advice-return');await editor.click('#pending-draft-review-advice-return');
 assert.equal(editor.$('#visual-drafts').hidden,false);assert.equal(editor.$('#suite-plan').hidden,true);assert.equal(editor.$('#visual-requirements').value,input.instructions);assert.equal(editor.$('#visual-input-step').hidden,false);assert.match(editor.$('#visual-advice-status').textContent,/零图片设计建议草稿已恢复/);assert.equal(editor.$('#pending-draft-restored').hidden,false);
 assert.equal(editor.$('#visual-advanced').open,true);assert.equal(editor.$('#visual-advice').open,true);
 const original=await s.call(f.base+'/advice-return');assert.deepEqual(original.draft.operation.input,input);assert.equal(original.draft.requestId,undefined);assert.equal(envelopes.length,0);
 await editor.click('#pending-draft-start-advice-return');
 const adviceStatus=editor.$('#visual-advice-status');
 for(let attempt=0;attempt<50&&!/已排队/.test(adviceStatus.textContent);attempt++){
  await editor.poll();
 }
 assert.match(adviceStatus.textContent,/已排队/);
 assert.equal(envelopes.length,1);
 assert.equal(envelopes[0].context.phase,'design-advice');
 assert.equal(envelopes[0].context.instructions,input.instructions);
 assert.equal(envelopes[0].context.maxCalls,0);
 assert.equal(envelopes[0].context.productionAuthorized,false);
});

test('设计草稿核对展示真实业务请求及简明摘要，提交意图保持为独立记录',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),envelopes=[],f=await setup(t,{routing:false,threadId:'00000000-0000-0000-0000-000000000077',transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start(),p=f.project,input={phase:'design-advice',pageId:p.pages[0].id,instructions:'保留奖励说明并调整按钮位置'};
 await s.call(f.base,{id:'business-summary',role:'planning',operation:{path:`/api/projects/${p.id}/suite-request`,input}});
 let editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());await editor.click('#conversation-button');await editor.click('#pending-draft-continue-business-summary');
 assert.match(editor.$('#pending-draft-summary-business-summary').textContent,/保留奖励说明并调整按钮位置/);assert.doesNotMatch(editor.$('#pending-draft-summary-business-summary').textContent,/"phase"|"pageId"|"approvalRefs"/);
 await editor.click('#pending-draft-review-business-summary');await editor.click('#pending-draft-start-business-summary');const actual=envelopes[0].requestId,original=await s.call(f.base+'/business-summary');assert.notEqual(original.draft.requestId,actual);assert.equal(original.request.requests[0].requestId,actual);
 await editor.click('#conversation-button');await editor.click('#pending-draft-check-business-summary');assert.match(editor.$('#pending-drafts-status').textContent,new RegExp(actual));assert.doesNotMatch(editor.$('#pending-drafts-status').textContent,/"requestId"|"targetThreadId"/);
 const listText=[...editor.$('#pending-drafts-items').querySelectorAll('p')].map(n=>n.textContent).join('；');assert.match(listText,new RegExp('原请求：'+actual));assert.doesNotMatch(listText,new RegExp('原请求：'+original.draft.requestId));
 await editor.click('#task-recovery-button');const summaries=(await s.call(`/api/projects/${p.id}/task-recovery`)).summaries,summary=summaries.find(s=>s.drafts.some(d=>d.id==='business-summary'));assert.ok(summary);assert.equal(editor.$('#task-summary-next-'+summary.id).textContent,'核对原请求与结果');await editor.click('#task-summary-next-'+summary.id);
 assert.equal(editor.$('#conversation-workbench').hidden,false);assert.ok(editor.$('#pending-draft-check-business-summary'),'已提交摘要直接核对原结果');assert.equal(editor.$('#pending-draft-review-business-summary'),null);assert.equal(editor.$('#pending-draft-restored').hidden,true);assert.match(editor.$('#pending-drafts-status').textContent,new RegExp(actual));await editor.click('#conversation-back');assert.equal(editor.$('#workflow-panel').hidden,true);assert.deepEqual((await s.call(f.base+'/business-summary')).draft.intent,original.draft.intent);
 assert.equal(envelopes.length,1);
});

test('重新打开聊天且目录仍在读取时，可见的已提交草稿能立即核对原请求',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),envelopes=[],f=await setup(t,{routing:false,threadId:'00000000-0000-0000-0000-000000000077',transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start(),p=f.project;
 await s.call(f.base,{id:'check-during-catalog',role:'planning',operation:{path:`/api/projects/${p.id}/suite-request`,input:{phase:'design-advice',pageId:p.pages[0].id,instructions:'仅核对原零图片建议'}}});
 const reviewed=await s.call(f.base+'/check-during-catalog/review',{confirmed:true});assert.equal((await s.call(f.base+'/check-during-catalog/submit',{confirmed:true,revision:reviewed.draft.revision})).status,200);const sent=await s.call(f.base+'/check-during-catalog'),requestId=sent.request.requests[0].requestId;
 const editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#conversation-back');
 const delayed=editor.delayNextResponse({path:'/api/host/projects?workspaceId='+p.id,method:'GET'}),opening=editor.$('#conversation-button').onclick();await delayed.arrived;
 try{await editor.click('#pending-draft-check-check-during-catalog');assert.match(editor.$('#pending-drafts-status').textContent,new RegExp(requestId));}
 finally{delayed.release();await opening;}
 assert.match(editor.$('#pending-drafts-status').textContent,new RegExp(requestId));assert.equal(envelopes.length,1);await editor.click('#conversation-back');assert.equal(editor.$('#workflow-panel').hidden,true);
});

test('读取聊天目录期间继续草稿，目录完成后保持审阅并能返回原零图片功能',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),f=await setup(t),s=await f.start(),p=f.project,input={phase:'design-advice',pageId:p.pages[0].id,instructions:'标题与按钮位置的原零图片要求'};
 await s.call(f.base,{id:'review-during-catalog',role:'planning',operation:{path:`/api/projects/${p.id}/suite-request`,input}});
 const editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());
 const delayed=editor.delayNextResponse({path:'/api/host/projects?workspaceId='+p.id,method:'GET'}),opening=editor.$('#conversation-button').onclick();await delayed.arrived;
 try{await editor.click('#pending-draft-continue-review-during-catalog');assert.ok(editor.$('#pending-draft-review-review-during-catalog'));}
 finally{delayed.release();await opening;}
 assert.ok(editor.$('#pending-draft-review-review-during-catalog'),'聊天目录完成后保留当前草稿审阅');
 await editor.click('#pending-draft-review-review-during-catalog');assert.equal(editor.$('#visual-drafts').hidden,false);assert.equal(editor.$('#visual-requirements').value,input.instructions);assert.equal(editor.$('#pending-draft-restored').hidden,false);
 const original=await s.call(f.base+'/review-during-catalog');assert.deepEqual(original.draft.operation.input,input);assert.equal(original.draft.requestId,undefined);
 await editor.click('#visual-back');assert.equal(editor.$('#workflow-panel').hidden,true);
});

test('重新打开草稿读取失败时展示原因并可重试，保留原请求及未提交输入',async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),envelopes=[],f=await setup(t,{routing:false,threadId:'00000000-0000-0000-0000-000000000077',transport:{async submit(e){envelopes.push(e);return {};}}}),s=await f.start(),p=f.project,input={phase:'design-advice',pageId:p.pages[0].id,instructions:'读取恢复后保留的原零图片要求'};
 await s.call(f.base,{id:'read-retry-original',role:'planning',operation:{path:`/api/projects/${p.id}/suite-request`,input}});
 const reviewed=await s.call(f.base+'/read-retry-original/review',{confirmed:true});await s.call(f.base+'/read-retry-original/submit',{confirmed:true,revision:reviewed.draft.revision});
 await s.call(f.base,{id:'read-retry-input',role:'planning',operation:{path:`/api/projects/${p.id}/suite-request`,input:{...input,instructions:'尚未提交的原输入'}}});
 const original=await s.call(f.base+'/read-retry-original'),editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());
 await editor.click('#conversation-button');await editor.click('#conversation-back');
 const realFetch=globalThis.fetch;let unavailable=true;t.mock.method(globalThis,'fetch',async(url,args)=>unavailable&&new URL(url).pathname===f.base&&(args?.method??'GET')==='GET'?new Response(JSON.stringify({error:'受控草稿存储暂不可读'}),{status:500,headers:{'content-type':'application/json'}}):realFetch(url,args));
 const delayed=editor.delayNextResponse({path:'/api/host/projects?workspaceId='+p.id,method:'GET'}),opening=editor.$('#conversation-button').onclick().catch(error=>error);await delayed.arrived;
 try{await editor.idle();assert.match(editor.$('#pending-drafts-status').textContent,/草稿读取失败.*受控草稿存储暂不可读/);assert.equal(editor.$('#pending-drafts-items').childElementCount,0);assert.equal(editor.$('#pending-drafts-retry').hidden,false);}
 finally{delayed.release();}
 assert.equal(await opening,undefined,'草稿读取错误已在当前面板处理');
 await editor.click('#pending-drafts-retry');assert.match(editor.$('#pending-drafts-status').textContent,/草稿读取失败/);assert.equal(editor.$('#pending-drafts-retry').disabled,false);
 unavailable=false;await editor.click('#pending-drafts-retry');assert.equal(editor.$('#pending-drafts-retry').hidden,true);await editor.click('#pending-draft-check-read-retry-original');assert.match(editor.$('#pending-drafts-status').textContent,new RegExp(original.request.requests[0].requestId));
 await editor.click('#pending-draft-continue-read-retry-input');await editor.click('#pending-draft-review-read-retry-input');assert.equal(editor.$('#visual-requirements').value,'尚未提交的原输入');assert.equal(editor.$('#visual-drafts').hidden,false);
 assert.deepEqual((await s.call(f.base+'/read-retry-original')).draft.intent,original.draft.intent);assert.equal((await s.call(f.base+'/read-retry-input')).draft.requestId,undefined);assert.equal(envelopes.length,1);await editor.click('#visual-back');assert.equal(editor.$('#workflow-panel').hidden,true);
});

for(const navigation of ['切换工程','切换页面','离开后重开'])test(`草稿读取旧错误晚到${navigation}后，保持当前审阅且不显示旧失败`,async t=>{
 const {openEditorPage}=await import('../../test-support/editor-page.js'),f=await setup(t),s=await f.start(),p=f.project;
 let destination=p;if(navigation==='切换工程')destination=await f.service.create({name:'新工程的草稿',width:256,height:256});
 if(navigation==='切换页面')await f.service.createPage(p.id,{operationId:'read-error-second-page',name:'新页面',width:256,height:256});
 const save=async(project,id)=>s.call(`/api/projects/${project.id}/pending-drafts`,{id,role:'planning',operation:{path:`/api/projects/${project.id}/suite-request`,input:{phase:'design-advice',pageId:project.pages[0].id,instructions:'当前审阅的零图片输入'}}});
 await save(p,'read-late-original');if(destination.id!==p.id)await save(destination,'read-late-new');
 const editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());
 const realFetch=globalThis.fetch;let failNext=true;t.mock.method(globalThis,'fetch',async(url,args)=>{if(failNext&&new URL(url).pathname===f.base&&(args?.method??'GET')==='GET'){failNext=false;return new Response(JSON.stringify({error:'旧草稿读取受控失败'}),{status:500,headers:{'content-type':'application/json'}});}return realFetch(url,args);});
 const delayed=editor.delayNextResponse({path:f.base,method:'GET'}),opening=editor.$('#conversation-button').onclick().catch(error=>error);await delayed.arrived;
 try{
  if(navigation==='切换工程'){await editor.click('#home-button');await editor.$('#delete-project-'+destination.id).parentElement.querySelector('button').onclick();await editor.idle();}
  else if(navigation==='切换页面'){await editor.$('#page-list').children.find(node=>node.dataset.pageId!==p.pages[0].id).onclick();await editor.idle();}
  else await editor.click('#conversation-back');
  await editor.click('#conversation-button');const id=destination.id===p.id?'read-late-original':'read-late-new';await editor.click('#pending-draft-continue-'+id);
  const review=editor.$('#pending-draft-review-'+id),status=editor.$('#pending-drafts-status').textContent;assert.ok(review);editor.$('#codex-instruction').value='当前视图保留的输入';
  delayed.release();assert.equal(await opening,undefined);assert.equal(editor.$('#pending-draft-review-'+id),review);assert.equal(editor.$('#pending-drafts-status').textContent,status);assert.equal(editor.$('#pending-drafts-retry').hidden,true);assert.equal(editor.$('#codex-instruction').value,'当前视图保留的输入');
  assert.equal((await s.call(f.base+'/read-late-original')).draft.requestId,undefined);await editor.click('#conversation-back');assert.equal(editor.$('#workflow-panel').hidden,true);
 }finally{delayed.release();await opening;}
});
