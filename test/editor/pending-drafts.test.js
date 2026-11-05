import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';

async function setup(t,codexOptions={}){
 const root=await mkdtemp(join(tmpdir(),'ls-pending-drafts-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const service=new ProjectService(root),project=await service.create({name:'草稿工程',width:256,height:256});
 const start=async(activeService=service)=>{const {server,origin}=await startTestServer(()=>createEditorServer({root,service:activeService,codex:{routing:true,transport:{async submit(){throw new Error('测试不允许外部发送');}},...codexOptions}}));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];return {origin,call:async(path,body)=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()};}};};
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
 const {openEditorPage}=await import('../../test-support/editor-page.js');let editor=await openEditorPage({origin:s.origin,projectId:p.id});t.after(()=>editor.dispose());await editor.click('.instance');editor.$('#codex-instruction').value='重开后保留的修改意见';await editor.$('#codex-submit').parentElement.onsubmit({preventDefault(){}});await editor.idle();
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
