import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEditorServer } from '../../src/editor/server.js';
import { openEditorPage as openEditorPageWithGuide, openImageImportBatch } from '../../test-support/editor-page.js';
import { labeledPng } from '../../test-support/labeled-png.js';
import { startTestServer } from '../../test-support/test-server.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}

const shown=node=>{for(let n=node;n;n=n.parentElement)if(n.hidden)return false;return true;};

test('新批次默认选择全部成功项，冷重开冻结总览时草稿仅选择该总览成员',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-batch-overview-')),envelopes=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({root,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{async submit(e){envelopes.push(e);return {};}}}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,headers={})=>{const r=await fetch(origin+path,{method:'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:JSON.stringify(body)});const v=await r.json();assert.ok(r.ok,v.error);return v;};
 const project=await call('/api/projects',{name:'批量总览',width:160,height:90}),base=`/api/projects/${project.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const names={a:'10.png',b:'2.png',c:'1.png'};
 const files={a:png,b:labeledPng(png,'b'),c:labeledPng(png,'c')};
 const {batch}=await call(base+'/image-import-batches',{operationId:'overview',sourceKind:'files',entries:Object.entries(files).map(([id,bytes])=>({id,name:names[id],relativePath:names[id],size:bytes.length}))});
 for(const [id,bytes] of Object.entries(files))await call(base+'/image-import-items',{batchId:batch.id,itemId:id,base64:bytes.toString('base64')});
 const first=await openEditorPage({origin,projectId:project.id});
 let frozen;
 try{
  await openImageImportBatch(first,batch.id);first.$('#batch-import-settings').open=true;first.$('#batch-import-sort').value='name';await first.$('#batch-import-sort').onchange();
  assert.deepEqual(first.$('#batch-import-overview').querySelectorAll('strong').map(n=>n.textContent),['1.png','2.png','10.png']);
  await first.click('#visual-button');first.$('#visual-range').value='batch';await first.$('#visual-range').onchange();first.$('#visual-import-batch').value=batch.id;await first.click('#visual-open-batch');
  await first.click('#batch-visual-enter-stepped');
  assert.equal(shown(first.$('#batch-visual-review')),true);assert.equal(shown(first.$('#batch-visual-approve')),false);assert.equal(shown(first.$('#batch-visual-advance')),false);
  assert.equal(first.$('#batch-visual-approve').disabled,true);assert.equal(first.$('#batch-visual-advance').disabled,true);assert.equal(first.$('#batch-visual-select').disabled,true);
  await first.click('#batch-visual-advance');assert.equal(envelopes.length,0);
  for(const id of ['a','b','c'])assert.equal(first.$('#batch-visual-item-'+id).checked,true);
  first.$('#batch-visual-sort').value='name';await first.$('#batch-visual-sort').onchange();
  assert.deepEqual(first.$('#batch-visual-items').children.map(n=>n.children[0].textContent),['1.png','2.png','10.png']);
  await first.click('#batch-visual-edit-shared');first.$('#visual-requirements').value='水彩暖色';await first.click('#visual-settings-apply');first.$('#batch-visual-item-c').checked=false;
  first.$('#batch-visual-mode').value='direct';await first.$('#batch-visual-mode').onchange();await first.click('#batch-visual-review');assert.match(first.$('#batch-visual-review-summary').textContent,/2 张图.*总调用上限：10/);
  frozen=(await(await fetch(origin+base+'/batch-visual',{headers:{'x-layerscene-token':token}})).json()).batches[0].reviews[0];
  first.$('#batch-visual-sort').value='created';await first.$('#batch-visual-sort').onchange();
  const sorted=(await(await fetch(origin+base+'/batch-visual',{headers:{'x-layerscene-token':token}})).json()).batches[0].reviews[0];
  assert.equal(sorted.digest,frozen.digest);assert.deepEqual(sorted.members.map(m=>m.itemId),frozen.members.map(m=>m.itemId));
  assert.equal(shown(first.$('#batch-visual-review')),false);assert.equal(shown(first.$('#batch-visual-approve')),true);
  assert.equal(first.$('#batch-visual-approve').disabled,false);assert.equal(first.$('#batch-visual-advance').disabled,true);
 }finally{first.dispose();}
 const reopened=await openEditorPage({origin,projectId:project.id});t.after(()=>reopened.dispose());
 await reopened.click('#visual-button');reopened.$('#visual-range').value='batch';await reopened.$('#visual-range').onchange();reopened.$('#visual-import-batch').value=batch.id;await reopened.click('#visual-open-batch');
 assert.match(reopened.$('#batch-visual-review-summary').textContent,/2 张图.*总调用上限：10/);
 assert.equal(reopened.$('#batch-visual-item-a').checked,true);assert.equal(reopened.$('#batch-visual-item-b').checked,true);assert.equal(reopened.$('#batch-visual-item-c').checked,false);
 await reopened.click('#batch-visual-step-settings');assert.equal(shown(reopened.$('#batch-visual-review')),true);
 await reopened.click('#batch-visual-step-approval');assert.equal(shown(reopened.$('#batch-visual-approve')),true);
 assert.equal(reopened.$('#batch-visual-approve').disabled,false);assert.equal(reopened.$('#batch-visual-advance').disabled,true);
 await reopened.click('#batch-visual-approve');assert.equal(reopened.$('#batch-visual-advance').disabled,false);assert.equal(reopened.$('#batch-visual-select').disabled,true);
 assert.equal(reopened.$('#batch-visual-result-tab-progress').textContent,'排队与执行 2');
 assert.equal(reopened.$('#batch-visual-result-tab-progress').getAttribute('aria-current'),'true');
 assert.equal(shown(reopened.$('#batch-visual-approve')),false);assert.equal(shown(reopened.$('#batch-visual-advance')),true);assert.equal(shown(reopened.$('#batch-visual-select')),true);
 await reopened.click('#batch-visual-advance');assert.equal(envelopes.length,2);
 const candidatePicker=reopened.$('#batch-visual-candidate-a');
 candidatePicker.focus();
 await reopened.advanceTimers(1500);
 assert.equal(reopened.$('#batch-visual-candidate-a')===candidatePicker,true,'轮询不应替换正打开的候选下拉框');
 for(const request of envelopes){
  const item=frozen.members.find(member=>member.source.pageId===request.context.pageId);
  const message=item.itemId==='a'?'当前图项的结果待核对':'另一图项的结果待核对';
  await call(`/api/visual-codex/callback/${request.requestId}`,{requestId:request.requestId,targetThreadId:request.targetThreadId,status:'unknown',error:message},{authorization:`Bearer ${request.callback.token}`});
 }
 await reopened.advanceTimers(1500);
 assert.equal(reopened.$('#batch-visual-candidate-a')===candidatePicker,true,'状态变化也不能让正在选择的下拉框收起');
 assert.equal(shown(candidatePicker),true,'自动重新分类时保留正在操作的下拉框');
 assert.equal(reopened.$('#batch-visual-result-tab-attention').textContent,'需处理 2');
 const cardText=picker=>Array.from(picker.parentElement.parentElement.children,child=>child.textContent).join('\n');
 assert.match(cardText(reopened.$('#batch-visual-candidate-b')),/另一图项的结果待核对/);
 assert.doesNotMatch(cardText(candidatePicker),/当前图项的结果待核对/);
 reopened.$('#batch-visual-back').focus();
 await reopened.advanceTimers(1500);
 assert.match(cardText(reopened.$('#batch-visual-candidate-a')),/当前图项的结果待核对/);
 assert.equal(reopened.$('#batch-visual-result-tab-attention').getAttribute('aria-current'),'true');
 assert.equal(shown(reopened.$('#batch-visual-candidate-a')),true);
 await reopened.click('#batch-visual-result-tab-available');
 assert.equal(shown(reopened.$('#batch-visual-empty-results')),true);
 await reopened.advanceTimers(1500);
 assert.equal(reopened.$('#batch-visual-result-tab-available').getAttribute('aria-current'),'true','手动分页不随轮询切走');
 assert.equal(reopened.$('#batch-visual-advance').disabled,true);assert.equal(reopened.$('#batch-visual-select').disabled,true);
 assert.match(reopened.$('#batch-visual-next-step').textContent,/核对原请求/);
 await reopened.click('#batch-visual-advance');assert.equal(envelopes.length,2);
 await reopened.click('#batch-visual-back');assert.equal(reopened.$('#workflow-panel').hidden,true);
});
