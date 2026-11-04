import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, rename, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createEditorServer } from '../../src/editor/server.js';
import { openEditorPage } from '../../test-support/editor-page.js';
import { startTestServer } from '../../test-support/test-server.js';

const sha=v=>createHash('sha256').update(v).digest('hex');
async function fixture(t,{timeoutMs=120000}={}) {
 const root=await mkdtemp(join(tmpdir(),'ls-batch-visual-')),envelopes=[];
 const create=()=>createEditorServer({root,codex:{timeoutMs,executionScheduling:true,transport:{async submit(e){envelopes.push(e);return {};}}}});
 let {server,origin}=await startTestServer(create);
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 let token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body,headers={})=>{const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});const result=await r.json();if(!r.ok)throw Object.assign(new Error(result.error),{status:r.status});return result;};
 const project=await call('/api/projects',{name:'批量创作',width:160,height:90}),base=`/api/projects/${project.id}`,png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const imported=await call(base+'/image-import-batches',{operationId:'source',sourceKind:'files',entries:['a','b'].map(id=>({id,name:id+'.png',relativePath:id+'.png',size:png.length}))});
 for(const item of imported.batch.items)await call(base+'/image-import-items',{batchId:imported.batch.id,itemId:item.id,base64:png.toString('base64')});
 const batchId=imported.batch.id;
 const settings={functions:'实际查看原图，保留全部功能与普通文字',visualRequirements:'水彩暖色',creationControls:{style:'change',layout:'preserve',layoutRequirements:''},scope:'各生成一份整体视觉稿',maxCalls:1,stopCondition:'取得一份返回即停止'};
 const restart=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));({server,origin}=await startTestServer(create));token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];await call(base+'/open',{});};
 return {call,base,project,batchId,settings,png,envelopes,origin,root,restart};
}

test('批量总览冻结逐图覆盖并一次确认独立额度，后改设置和单项失败保留其他请求',async t=>{
 const f=await fixture(t),{call,base,batchId,settings}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{b:{visualRequirements:'石雕冷色',creationControls:{layout:'change',layoutRequirements:'将主按钮移到下方'}}}});
 const review=(await call(base+'/batch-visual/review',{batchId,itemIds:['a','b']})).review;
 assert.equal(review.totalMaxCalls,2);assert.equal(review.members[0].input.creationControls.layout,'preserve');assert.equal(review.members[1].input.creationControls.style,'change');assert.equal(review.members[1].input.creationControls.layout,'change');
 await assert.rejects(call(base+'/batch-visual/advance',{batchId,reviewId:review.id}),{status:409});
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控测试明确确认两项各一次，不调用真实图片'});
 const submitted=await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});
 assert.equal(submitted.review.members.length,2);assert.equal(new Set(submitted.review.members.map(m=>m.approvalId)).size,2);
 await new Promise(r=>setImmediate(r));assert.equal(f.envelopes.length,2);
 assert.ok(f.envelopes[0].context.parameters.prompt.includes('水彩暖色'));assert.ok(f.envelopes[1].context.parameters.prompt.includes('石雕冷色'));
 await call(base+'/batch-visual/settings',{batchId,settings:{...settings,visualRequirements:'金色'},overrides:{}});
 await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});assert.equal(f.envelopes.length,2);
 const e=f.envelopes[0];await call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'failed',error:'受控外部明确失败'},{authorization:`Bearer ${e.callback.token}`});
 const reopened=await call(base+'/open',{});assert.equal(reopened.batchVisualCreation.batches[0].settings.visualRequirements,'金色');
 const state=await call(base+'/batch-visual');assert.equal(state.batches[0].reviews[0].members[0].status,'failed');assert.equal(state.batches[0].reviews[0].members[0].error,'受控外部明确失败');assert.notEqual(state.batches[0].reviews[0].members[1].status,'failed');
 assert.equal(state.batches[0].reviews[0].members[0].source.batchId,batchId);
 assert.equal(state.batches[0].reviews[0].members[0].source.sha256,sha(f.png));
});

test('编辑器从导入批次进入创作，总览核对覆盖与总额后一次确认并可返回画布',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 await page.click('#batch-import-button');await page.click('#batch-import-create-'+f.batchId);
 assert.equal($('#batch-visual-creation').hidden,false);
 $('#batch-visual-shared-visualRequirements').value='水彩暖色';
 $('#batch-visual-override-b').checked=true;await $('#batch-visual-override-b').onchange();
 $('#batch-visual-item-b-visualRequirements').value='石雕冷色';
 await page.click('#batch-visual-review');
 assert.match($('#batch-visual-review-summary').textContent,/总调用上限：2/);
 assert.ok($('#batch-visual-results').querySelectorAll('p').some(n=>n.textContent.includes('石雕冷色')));
 assert.equal(f.envelopes.length,0);
 await page.click('#batch-visual-approve');await page.click('#batch-visual-advance');assert.equal(f.envelopes.length,2);
 await page.click('#batch-visual-back');assert.equal($('#workflow-panel').hidden,true);
 await page.click('#batch-import-button');await page.click('#batch-import-create-'+f.batchId);
 assert.match($('#batch-visual-review-summary').textContent,/已确认/);
});

test('批量受控返回保持候选，明确多项选用形成独立分析来源并保留备份与原图',async t=>{
 const f=await fixture(t),{call,base,batchId,settings,png}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{}});
 const review=(await call(base+'/batch-visual/review',{batchId,itemIds:['a','b']})).review;
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控外部返回测试，两项各一次'});
 await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});await new Promise(r=>setImmediate(r));
 const callback=(e,status,result)=>call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,response:'受控外部图片返回，仅验证协议与归属',source:{host:'controlled',interface:'test',responseId:e.requestId}},{authorization:`Bearer ${e.callback.token}`});
 for(const [i,e]of f.envelopes.entries()){
  for(const operation of ['execution-claim','execution-start'])await callback(e,'running',{operation,executorId:'batch-worker-'+i,capacity:2,coordinatorThreadId:e.targetThreadId,evidence:'受控外部执行，不调用真实图片'});
  const c=e.context;
  await callback(e,'running',{operation:'claim-dispatch',attemptId:c.attemptId,inputDigest:c.inputDigest,parameters:c.parameters});
  const raw=Buffer.from(JSON.stringify({image:png.toString('base64')}));await writeFile(c.storage.rawResultPath,raw);
  await callback(e,'completed',{projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:sha(raw),png:{pointer:'/image',encoding:'base64',sha256:sha(png)}});
 }
 let state=await call(base+'/batch-visual'),members=state.batches[0].reviews[0].members;
 assert.equal(members[0].status,'completed');assert.equal(members[0].selection,undefined);assert.equal(members[1].selection,undefined);
 const choices=members.map(m=>({itemId:m.itemId,candidateId:m.candidates[0].id}));
 await assert.rejects(call(base+'/batch-visual/select',{batchId,reviewId:review.id,selections:[{itemId:'a',candidateId:choices[1].candidateId}],confirmed:true,confirmationEvidence:'错误归属'}),{status:409});
 const page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());const {$}=page;
 const deadline=Date.now()+5000;
 while($('#project-title').textContent!==f.project.name&&Date.now()<deadline)await page.idle();
 assert.equal($('#project-title').textContent,f.project.name,'工程实际打开后再进入批次');
 await page.click('#batch-import-button');await page.click('#batch-import-create-'+batchId);
 for(const c of choices)assert.equal($('#batch-visual-candidate-'+c.itemId).value,'','未采用的候选保持暂不选用');
 $('#batch-visual-candidate-'+choices[0].itemId).value=choices[0].candidateId;
 await page.click('#batch-visual-select');
 const cardStatus=index=>$('#batch-visual-results').children[index].querySelectorAll('p')[0].textContent;
 assert.equal(cardStatus(0),'已采用，可供后续分析');assert.equal(cardStatus(1),'已完成，等待明确选用');
 assert.equal($('#batch-visual-next-step').textContent,'下一步：预览其余图项候选，选择后一次明确选用。');
 for(const c of choices)$('#batch-visual-candidate-'+c.itemId).value=c.candidateId;
 await page.click('#batch-visual-select');assert.match($('#batch-visual-status').textContent,/已采用/);
 for(const i of [0,1])assert.equal(cardStatus(i),'已采用，可供后续分析');
 assert.equal($('#batch-visual-next-step').textContent,'所选各图的采用结果已保存，可继续批量分析。');
 await page.click('#batch-visual-back');await page.click('#batch-import-button');await page.click('#batch-import-create-'+batchId);
 for(const i of [0,1])assert.equal(cardStatus(i),'已采用，可供后续分析');
 assert.equal($('#batch-visual-next-step').textContent,'所选各图的采用结果已保存，可继续批量分析。');
 const cold=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>cold.dispose());
 await cold.click('#batch-import-button');await cold.click('#batch-import-create-'+batchId);
 for(const c of choices)assert.equal(cold.$('#batch-visual-candidate-'+c.itemId).value,c.candidateId,'冷重开下拉框显示实际已采用候选');
 cold.$('#batch-visual-candidate-'+choices[0].itemId).value='';
 await cold.advanceTimers(1500);
 assert.equal(cold.$('#batch-visual-candidate-'+choices[0].itemId).value,'','刷新保留本次主动清空的待选值');
 assert.equal(cold.$('#batch-visual-candidate-'+choices[1].itemId).value,choices[1].candidateId);
 assert.equal(f.envelopes.length,2);
 state=await call(base+'/batch-visual');members=state.batches[0].reviews[0].members;
 assert.equal(members[0].selection.candidateId,choices[0].candidateId);assert.equal(members[1].selection.candidateId,choices[1].candidateId);assert.notEqual(members[0].selection.referenceId,members[1].selection.referenceId);
 await call(base+'/batch-visual/select',{batchId,reviewId:review.id,selections:choices,confirmed:true,confirmationEvidence:'重复确认同一候选'});
 const opened=await call(base+'/open',{});assert.equal(opened.visualDrafts.candidates.length,2);assert.equal(opened.referencePlanning.references.length,4);
 const archive=await call(base+'/backup',{}),restored=await call('/api/project-import',{archive}),restoredId=(restored.project??restored).id;
 const copied=await call(`/api/projects/${restoredId}/batch-visual`);assert.deepEqual(copied.batches[0].reviews[0].members.map(m=>m.selection.candidateId),choices.map(c=>c.candidateId));
 assert.equal(copied.batches[0].reviews[0].members[0].callsUsed,1);
});

test('未知图项冷重开只核对原请求，设置可编辑且新总览等待核对',async t=>{
 const f=await fixture(t),{call,base,batchId,settings}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{}});
 const review=(await call(base+'/batch-visual/review',{batchId,itemIds:['a','b']})).review;
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'两图受控未知恢复测试'});
 await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});await new Promise(r=>setImmediate(r));
 const e=f.envelopes[0];await call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status:'unknown',error:'外部结果待核对'},{authorization:`Bearer ${e.callback.token}`});
 await call(base+'/batch-visual/settings',{batchId,settings:{...settings,visualRequirements:'新的统一设置'},overrides:{}});
 await f.restart();
 const r=(await call(base+'/batch-visual/advance',{batchId,reviewId:review.id})).review;
 assert.equal(r.members[0].status,'unknown');assert.equal(r.members[0].requestId,e.requestId);assert.equal(r.members[0].input.visualRequirements,'水彩暖色');assert.equal(f.envelopes.length,2);
 await assert.rejects(call(base+'/batch-visual/review',{batchId,itemIds:['a']}),{status:409});
 const reopened=await call(base+'/open',{});assert.equal(reopened.batchVisualCreation.batches[0].settings.visualRequirements,'新的统一设置');
});

test('超时未知的原图项恢复执行后显示当前状态，保留历史错误且完成不重派或重分额度',async t=>{
 const f=await fixture(t,{timeoutMs:200}),{call,base,batchId,settings,png}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{}});
 const review=(await call(base+'/batch-visual/review',{batchId,itemIds:['a']})).review;
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控超时后恢复原执行测试，仅一项一次'});
 const input={batchId,reviewId:review.id};
 await call(base+'/batch-visual/advance',input);await new Promise(r=>setImmediate(r));
 const e=f.envelopes[0],callback=(status,result)=>call(`/api/visual-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,response:'受控原执行返回',source:{host:'controlled',interface:'test',responseId:e.requestId}},{authorization:`Bearer ${e.callback.token}`});
 const execution=operation=>callback('running',{operation,executorId:'original-batch-worker',capacity:1,coordinatorThreadId:e.targetThreadId,evidence:'原执行者核对同一冻结任务，不重新派发'});
 await execution('execution-claim');
 let member;
 const deadline=Date.now()+3000;
 do{member=(await call(base+'/batch-visual')).batches[0].reviews[0].members[0];if(member.status!=='unknown')await new Promise(r=>setTimeout(r,10));}while(member.status!=='unknown'&&Date.now()<deadline);
 assert.equal(member.status,'unknown');assert.match(member.error,/等待聊天响应超时/);
 const timeoutError=member.error,approvalId=member.approvalId;
 await execution('execution-start');
 member=(await call(base+'/batch-visual')).batches[0].reviews[0].members[0];
 assert.equal(member.status,'running');assert.equal(member.error,null,'已恢复执行的当前卡片不再显示旧超时错误');
 let project=await call(base);
 assert.equal(project.visualDrafts.attempts[0].error,timeoutError,'保留原尝试的超时记录');
 assert.equal(project.visualDrafts.requests[0].error,null);
 assert.equal(member.execution.executorId,'original-batch-worker');assert.equal(member.requestId,e.requestId);
 assert.equal(member.callsUsed,0);
 await call(base+'/batch-visual/advance',input);
 await callback('running',{operation:'claim-dispatch',attemptId:e.context.attemptId,inputDigest:e.context.inputDigest,parameters:e.context.parameters});
 const raw=Buffer.from(JSON.stringify({image:png.toString('base64')}));await writeFile(e.context.storage.rawResultPath,raw);
 const c=e.context;
 await callback('completed',{projectId:c.projectId,pageId:c.pageId,inputDigest:c.inputDigest,requestDigest:c.requestDigest,attemptId:c.attemptId,rawResultPath:c.storage.rawResultPath,rawResultSha256:sha(raw),png:{pointer:'/image',encoding:'base64',sha256:sha(png)}});
 await call(base+'/batch-visual/advance',input);
 member=(await call(base+'/batch-visual')).batches[0].reviews[0].members[0];
 assert.equal(member.status,'completed');assert.equal(member.error,null);assert.equal(member.callsUsed,1);
 assert.equal(member.approvalId,approvalId);assert.equal(member.requestId,e.requestId);assert.equal(member.candidates.length,1);assert.equal(member.selection,undefined);
 project=await call(base+'/open',{});
 assert.equal(project.visualDrafts.requests.length,1);assert.equal(project.visualDrafts.attempts.length,1);assert.equal(project.visualDrafts.approvals.length,1);assert.equal(project.visualDrafts.approvals[0].maxCalls,1);assert.equal(f.envelopes.length,1);
 assert.equal((await call(base+'/batch-visual')).batches[0].reviews[0].totalMaxCalls,1);
});

test('总览批准保存失败不允许后续提交，恢复存储后可确认同一总览',async t=>{
 const f=await fixture(t),{call,base,batchId,settings,root,project}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{}});
 const review=(await call(base+'/batch-visual/review',{batchId,itemIds:['a','b']})).review,file=join(root,project.id,'project.json'),backup=file+'.saved';
 await rename(file,backup);await mkdir(file);
 try{await assert.rejects(call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控保存失败测试'}),{status:500});}
 finally{await rm(file,{recursive:true});await rename(backup,file);}
 await assert.rejects(call(base+'/batch-visual/advance',{batchId,reviewId:review.id}),{status:409});assert.equal(f.envelopes.length,0);
 await f.restart();const state=await call(base+'/batch-visual');assert.equal(state.batches[0].reviews[0].confirmedAt,undefined);
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'存储恢复后受控明确确认'});
 await call(base+'/batch-visual/advance',{batchId,reviewId:review.id});assert.equal(f.envelopes.length,2);
});

test('派发前保存失败的图项保留失败提示且不领取图片调用',async t=>{
 const f=await fixture(t),{call,base,batchId,settings,root,project}=f;
 await call(base+'/batch-visual/settings',{batchId,settings,overrides:{}});
 const review=(await call(base+'/batch-visual/review',{batchId,itemIds:['a']})).review;
 await call(base+'/batch-visual/approve',{batchId,reviewId:review.id,reviewDigest:review.digest,confirmed:true,authorizationEvidence:'受控派发前保存失败测试，仅一项一次'});
 const file=join(root,project.id,'project.json'),backup=file+'.saved';
 await rename(file,backup);await mkdir(file);
 try{await assert.rejects(call(base+'/batch-visual/advance',{batchId,reviewId:review.id}),{status:500});}
 finally{await rm(file,{recursive:true});await rename(backup,file);}
 const member=(await call(base+'/batch-visual')).batches[0].reviews[0].members[0];
 assert.equal(member.status,'failed');assert.equal(member.error,'派发前保存失败，未领取生图执行权');assert.equal(member.callsUsed,0);assert.equal(f.envelopes.length,0);
 assert.equal((await call(base)).visualDrafts.requests.length,0);
});
