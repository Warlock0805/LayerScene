import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEditorServer } from '../../src/editor/server.js';
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';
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
 try{
  await first.click('#batch-import-button');first.$('#batch-import-sort').value='name';await first.$('#batch-import-sort').onchange();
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
  const frozen=(await(await fetch(origin+base+'/batch-visual',{headers:{'x-layerscene-token':token}})).json()).batches[0].reviews[0];
  first.$('#batch-visual-sort').value='created';await first.$('#batch-visual-sort').onchange();
  const sorted=(await(await fetch(origin+base+'/batch-visual',{headers:{'x-layerscene-token':token}})).json()).batches[0].reviews[0];
  assert.equal(sorted.digest,frozen.digest);assert.deepEqual(sorted.members.map(m=>m.itemId),frozen.members.map(m=>m.itemId));
  assert.equal(shown(first.$('#batch-visual-review')),false);assert.equal(shown(first.$('#batch-visual-approve')),true);
  assert.equal(first.$('#batch-visual-approve').disabled,false);assert.equal(first.$('#batch-visual-advance').disabled,true);
 }finally{first.dispose();}
 const reopened=await openEditorPage({origin,projectId:project.id});t.after(()=>reopened.dispose());
 await reopened.click('#batch-import-button');await reopened.click('#visual-button');reopened.$('#visual-range').value='batch';await reopened.$('#visual-range').onchange();reopened.$('#visual-import-batch').value=batch.id;await reopened.click('#visual-open-batch');
 assert.match(reopened.$('#batch-visual-review-summary').textContent,/2 张图.*总调用上限：10/);
 assert.equal(reopened.$('#batch-visual-item-a').checked,true);assert.equal(reopened.$('#batch-visual-item-b').checked,true);assert.equal(reopened.$('#batch-visual-item-c').checked,false);
 await reopened.click('#batch-visual-step-settings');assert.equal(shown(reopened.$('#batch-visual-review')),true);
 await reopened.click('#batch-visual-step-approval');assert.equal(shown(reopened.$('#batch-visual-approve')),true);
 assert.equal(reopened.$('#batch-visual-approve').disabled,false);assert.equal(reopened.$('#batch-visual-advance').disabled,true);
 await reopened.click('#batch-visual-approve');assert.equal(reopened.$('#batch-visual-advance').disabled,false);assert.equal(reopened.$('#batch-visual-select').disabled,true);
 assert.equal(shown(reopened.$('#batch-visual-approve')),false);assert.equal(shown(reopened.$('#batch-visual-advance')),true);assert.equal(shown(reopened.$('#batch-visual-select')),true);
 await reopened.click('#batch-visual-advance');assert.equal(envelopes.length,2);
 const e=envelopes[0];await call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'unknown',error:'受控外部结果未知'},{authorization:`Bearer ${e.callback.token}`});
 await reopened.advanceTimers(1500);assert.equal(reopened.$('#batch-visual-advance').disabled,true);assert.equal(reopened.$('#batch-visual-select').disabled,true);
 assert.match(reopened.$('#batch-visual-next-step').textContent,/核对原请求/);
 await reopened.click('#batch-visual-advance');assert.equal(envelopes.length,2);
 await reopened.click('#batch-visual-back');assert.equal(reopened.$('#workflow-panel').hidden,true);
});
