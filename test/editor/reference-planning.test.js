import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestServer } from '../../test-support/test-server.js';
import { createEditorServer } from '../../src/editor/server.js';
import { createQueueTransport } from '../../src/bridge/queue-transport.js';
async function fixture(t,{componentOptions={},transport}={}) {
  const root=await mkdtemp(join(tmpdir(),'layerscene-planning-')), envelopes=[];
  const {server,origin}=await startTestServer(()=>createEditorServer({root,componentOptions,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控外部分析队列',async submit(envelope){envelopes.push(envelope);return transport?transport.submit(envelope):{};}}}}));
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
  const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
  async function call(path,body,headers={}) { const r=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,value:await r.json()}; }
  const project=(await call('/api/projects',{name:'参考规划',width:512,height:512})).value,base=`/api/projects/${project.id}`;
  const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
  return {root,origin,call,project,base,png,envelopes};
}
test('上传独立结构与风格PNG，原字节和角色保存重开；损坏图片不改变已编辑规划',async t=>{
  const f=await fixture(t);
  const first=await f.call(`${f.base}/references`,{name:'结构.png',role:'structure',png:f.png.toString('base64')});
  assert.equal(first.status,200);
  const second=await f.call(`${f.base}/references`,{name:'风格.png',role:'style',png:f.png.toString('base64')});
  assert.deepEqual(second.value.referencePlanning.references.map(r=>r.role),['structure','style']);
  const bad=await f.call(`${f.base}/references`,{name:'损坏.png',role:'structure',png:'broken'});assert.equal(bad.status,400);
  const reopened=(await f.call(`${f.base}/open`,{})).value;
  assert.equal(reopened.referencePlanning.references.length,2);
  const image=await fetch(f.origin+`${f.base}/references/${first.value.referencePlanning.references[0].id}`,{headers:{'X-LayerScene-Token':(await(await fetch(f.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1]}});
  assert.deepEqual(Buffer.from(await image.arrayBuffer()),f.png);
  assert.equal(reopened.pages[0].instances.length,0);
});
export { fixture };
const row={id:'C01',name:'按钮底板',description:'圆角木质底板；包含连续外框，不包含普通文字“领取”和动态数量“100”',outputType:'透明PNG',englishName:'claim-button'};
const analysis={rows:[row],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'},{content:'100',classification:'variable',owner:'独立文字层'}],artworkTexts:[],completions:[{componentId:'C01',basis:'同图连续边框左右对称，补全被文案遮挡的中段'}],ambiguities:[]};
async function uploaded(f) {
  for(const role of ['structure','style'])await f.call(`${f.base}/references`,{name:`${role}.png`,role,png:f.png.toString('base64')});
  const p=(await f.call(f.base)).value;
  return {projectId:p.id,pageId:p.pages[0].id,referenceIds:p.referencePlanning.references.map(r=>r.id),visualBasis:{mode:'uploaded',referenceId:p.referencePlanning.references[0].id},instructions:'识别当前目标层，仅规划清单'};
}
async function request(f,id='analyze-1') {
  const context=await uploaded(f),binding=(await f.call('/api/planning-codex/binding')).value;
  const result=await f.call('/api/planning-codex/requests',{requestId:id,targetThreadId:binding.targetThreadId,text:context.instructions,context},{'X-LayerScene-Session':binding.sessionToken});
  await new Promise(r=>setImmediate(r));
  return {result,context,envelope:f.envelopes.at(-1),binding};
}
async function complete(f,envelope,result=analysis) {
  return f.call(`/api/planning-codex/callback/${envelope.requestId}`,{requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status:'completed',response:'受控外部分析结果，用于本地协议测试',source:{host:'controlled',interface:'test external queue',responseId:envelope.requestId},result:{projectId:envelope.context.projectId,pageId:envelope.context.pageId,inputDigest:envelope.context.inputDigest,...result}},{Authorization:`Bearer ${envelope.callback.token}`});
}
test('本图实际普通文字通过明确分类排除协议保持冻结五列表，错误来源或排除归属被拒绝',async t=>{
 const f=await fixture(t),r=await request(f,'category-exclusion'),source=r.envelope.context.references[0];
 const frozenRow={...row,description:'完整青绿底板，不包含页面标题、说明和背景；主体外透明。'},ordinary={content:'导航 · 普通状态',classification:'fixed',owner:'独立文字层',exclusion:{protocol:'ordinary-text-exclusion-v1',sourceReferenceId:source.id,sourceSha256:source.sha256,componentIds:['C01'],category:'标题',evidence:'受控本图实际观察：文字位于独立页标题，图片只制作底板'}};
 const input={rows:[frozenRow],ordinaryTexts:[ordinary],artworkTexts:[],completions:[],ambiguities:[]};
 const done=await complete(f,r.envelope,input);assert.equal(done.value.application.status,'applied',JSON.stringify(done.value));
 const p=(await f.call(f.base)).value,d=p.referencePlanning.draft;assert.deepEqual(d.rows,[frozenRow]);assert.deepEqual(d.ordinaryTexts,[ordinary]);
 const revise=changes=>f.call(f.base+'/plan',{...input,baseDigest:d.digest,...changes});
 assert.equal((await revise({ordinaryTexts:[{...ordinary,exclusion:{...ordinary.exclusion,sourceSha256:'0'.repeat(64)}}]})).status,400);
 assert.equal((await revise({ordinaryTexts:[{...ordinary,exclusion:{...ordinary.exclusion,componentIds:[]}}]})).status,400);
 assert.equal((await revise({rows:[{...frozenRow,description:'完整底板，页面标题与说明均保留'}]})).status,400);
 assert.equal((await revise({ordinaryTexts:[{...ordinary,exclusion:{...ordinary.exclusion,componentIds:['C99']}}]})).status,400);
 const listing=await readFile(join(f.root,p.id,d.historyFile),'utf8');assert.ok(listing.includes(frozenRow.description));assert.ok(!listing.includes(ordinary.content));
});

test('制作浏览器保留未编辑普通文字的分类排除证据，直接制作与其他清单修订可保存',async t=>{
 const f=await fixture(t),r=await request(f,'category-browser'),source=r.envelope.context.references[0];
 const ordinary={content:'导航 · 普通状态',classification:'fixed',owner:'独立文字层',exclusion:{protocol:'ordinary-text-exclusion-v1',sourceReferenceId:source.id,sourceSha256:source.sha256,componentIds:['C01'],category:'标题',evidence:'受控本图实际标题观察，保持独立文字层'}};
 const rows=[{...row,description:'完整独立底板，不包含页面标题、说明和背景；主体外透明。'}],observation={componentId:'C01',sourceReferenceId:source.id,sourceSha256:source.sha256,referenceBBox:[0,0,80,48],includes:'独立底板',excludes:'页面标题、说明',evidence:'受控源图边界已观察',observationMethod:'actual-image-review',status:'observed'};
 assert.equal((await complete(f,r.envelope,{rows,ordinaryTexts:[ordinary],artworkTexts:[],completions:[],ambiguities:[],observations:[observation]})).value.application.status,'applied');
 const original=(await f.call(f.base)).value.referencePlanning.draft;
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());
 await page.click('#generation-button');await page.click('#continuous-create');
 assert.doesNotMatch(page.$('#planning-status').textContent,/尚未保存|先保存清单/);
 const created=(await f.call(f.base)).value;assert.equal(created.referencePlanning.approvals.length,1);assert.equal(created.referencePlanning.draft.digest,original.digest);
 await page.key('Escape');await page.click('#reference-button');
 page.$('#component-name-C01').value='底板的新名称';page.$('#component-name-C01').oninput();await page.click('#continuous-save');
 const revised=(await f.call(f.base)).value.referencePlanning.draft;assert.equal(revised.rows[0].name,'底板的新名称');assert.deepEqual(revised.ordinaryTexts,[ordinary]);
});

test('浏览器改变实际文字或分类后须重新建立排除依据，原普通文字与源观察保持',async t=>{
 const f=await fixture(t),r=await request(f,'category-edit-browser'),source=r.envelope.context.references[0];
 const ordinary={content:'导航 · 普通状态',classification:'fixed',owner:'独立文字层',exclusion:{protocol:'ordinary-text-exclusion-v1',sourceReferenceId:source.id,sourceSha256:source.sha256,componentIds:['C01'],category:'标题',evidence:'受控原固定标题观察'}};
 assert.equal((await complete(f,r.envelope,{rows:[{...row,description:'完整底板，不包含页面标题、说明和背景。'}],ordinaryTexts:[ordinary],artworkTexts:[],completions:[],ambiguities:[]})).value.application.status,'applied');
 const original=(await f.call(f.base)).value.referencePlanning.draft;
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:f.project.id});t.after(()=>page.dispose());await page.click('#reference-button');
 const content=page.$('#plan-ordinaryTexts-0-content'),classification=page.$('#plan-ordinaryTexts-0-classification');
 content.value='新的标题文字';content.oninput();await page.click('#continuous-save');assert.match(page.$('#planning-status').textContent,/普通文字.*新的标题文字.*须.*明确排除/);
 content.value=ordinary.content;content.oninput();classification.value='variable';classification.oninput();await page.click('#continuous-save');assert.match(page.$('#planning-status').textContent,/普通文字.*须.*明确排除/);
 const current=(await f.call(f.base)).value.referencePlanning;assert.equal(current.versions.length,1);assert.equal(current.draft.digest,original.digest);assert.deepEqual(current.draft.ordinaryTexts,[ordinary]);
});

test('同一清单旧缓存恢复未变文字缺失的排除与新元数据，保留原预算和停止条件直接制作',async t=>{
 const f=await fixture(t),r=await request(f,'legacy-category-browser'),source=r.envelope.context.references[0];
 const ordinary={content:'导航 · 普通状态',classification:'fixed',owner:'独立文字层',exclusion:{protocol:'ordinary-text-exclusion-v1',sourceReferenceId:source.id,sourceSha256:source.sha256,componentIds:['C01'],category:'标题',evidence:'受控同图标题实际观察'},metadata:{sourceReferenceId:source.id,sourceSha256:source.sha256,purpose:'标题来源记录'}};
 const observation={componentId:'C01',sourceReferenceId:source.id,sourceSha256:source.sha256,referenceBBox:[0,0,80,48],includes:'独立底板',excludes:'页面标题、说明',evidence:'受控原边界观察',observationMethod:'actual-image-review',status:'observed'};
 assert.equal((await complete(f,r.envelope,{rows:[{...row,description:'完整独立底板，不包含页面标题、说明和背景。'}],ordinaryTexts:[ordinary],artworkTexts:[],completions:[],ambiguities:[],observations:[observation]})).value.application.status,'applied');
 const d=(await f.call(f.base)).value.referencePlanning.draft,scope=(await f.call(f.base+'/continuous-state/'+f.project.pages[0].id)).value.scope,selected=['C01'];
 const legacy={componentOrigins:d.rows.map(row=>({componentId:row.id,from:[row.id]})),rows:d.rows,ordinaryTexts:[{content:ordinary.content,classification:ordinary.classification,owner:ordinary.owner}],artworkTexts:[],completions:[],ambiguities:[],visualNotes:d.visualNotes,observations:d.observations,annotations:d.annotations??[],selectedComponentIds:selected};
 const scopeKey=JSON.stringify({digest:d.digest,newIds:scope.newComponentIds,members:scope.members.map(m=>({id:m.componentId,approvalId:m.approvalId,maxCalls:m.maxCalls})),selected});
 const storage=new Map([[`layerscene-plan-edit-${f.project.id}-${f.project.pages[0].id}-${d.digest}`,JSON.stringify(legacy)],[`layerscene-plan-input-${f.project.id}-${f.project.pages[0].id}`,JSON.stringify({instructions:'保留本地分析要求',instructionsTouched:true,productionDraft:{scopeKey,budget:'1',stop:'保留本地停止条件，合格即停止',members:{C01:'1'}}})]]);
 const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:f.project.id,storage});t.after(()=>page.dispose());
 await page.click('#generation-button');assert.equal(page.$('#continuous-budget').value,'1');assert.equal(page.$('#continuous-stop').value,'保留本地停止条件，合格即停止');await page.click('#continuous-create');
 assert.doesNotMatch(page.$('#planning-status').textContent,/尚未保存|先保存清单/);const created=(await f.call(f.base)).value;assert.equal(created.referencePlanning.approvals.length,1);assert.equal(created.referencePlanning.approvals[0].stopCondition,'保留本地停止条件，合格即停止');
 await page.key('Escape');await page.click('#reference-button');assert.equal(page.$('#planning-instruction').value,'保留本地分析要求');page.$('#component-name-C01').value='保留的组件名称修订';page.$('#component-name-C01').oninput();await page.click('#continuous-save');
 assert.deepEqual((await f.call(f.base)).value.referencePlanning.draft.ordinaryTexts,[ordinary]);
});

test('旧缓存中的文字分类归属修改保持原草稿且不恢复旧观察，其他digest缓存原样保留',async t=>{
 const f=await fixture(t),r=await request(f,'legacy-edited-category'),source=r.envelope.context.references[0];
 const ordinary={content:'导航 · 普通状态',classification:'fixed',owner:'独立文字层',exclusion:{protocol:'ordinary-text-exclusion-v1',sourceReferenceId:source.id,sourceSha256:source.sha256,componentIds:['C01'],category:'标题',evidence:'受控原标题观察'}};
 assert.equal((await complete(f,r.envelope,{rows:[{...row,description:'完整底板，不包含页面标题、说明和背景。'}],ordinaryTexts:[ordinary],artworkTexts:[],completions:[],ambiguities:[]})).value.application.status,'applied');
 const d=(await f.call(f.base)).value.referencePlanning.draft,key=`layerscene-plan-edit-${f.project.id}-${f.project.pages[0].id}-${d.digest}`,{openEditorPage}=await import('../../test-support/editor-page.js');
 for(const change of [{content:'本地修改的新标题'},{classification:'variable'},{owner:'其他归属'}]){
  const legacy={...d,rows:[{...d.rows[0],name:'本地保留的组件修订'}],ordinaryTexts:[{content:ordinary.content,classification:ordinary.classification,owner:ordinary.owner,...change}]},storage=new Map([[key,JSON.stringify(legacy)]]),page=await openEditorPage({origin:f.origin,projectId:f.project.id,storage});
  try{await page.click('#reference-button');assert.equal(page.$('#component-name-C01').value,'本地保留的组件修订');for(const [field,value]of Object.entries(change))assert.equal(page.$('#plan-ordinaryTexts-0-'+field).value,value);await page.click('#continuous-save');assert.match(page.$('#planning-status').textContent,/普通文字/);const current=(await f.call(f.base)).value.referencePlanning;assert.equal(current.versions.length,1);assert.deepEqual(current.draft.ordinaryTexts,[ordinary]);}finally{page.dispose();}
 }
 const oldKey=key+'-earlier',oldValue=JSON.stringify({...d,ordinaryTexts:[{content:'其他版本的本地文字',classification:'fixed',owner:'独立文字层'}]}),storage=new Map([[oldKey,oldValue]]),page=await openEditorPage({origin:f.origin,projectId:f.project.id,storage});t.after(()=>page.dispose());await page.click('#reference-button');assert.equal(page.$('#plan-ordinaryTexts-0-content').value,ordinary.content);assert.equal(storage.get(oldKey),oldValue);
});
test('分析明确冻结两类参考路径、摘要及请求；认证结果形成可修订五列草稿并保存历史',async t=>{
  const f=await fixture(t),r=await request(f);assert.equal(r.result.status,202);
  assert.deepEqual(r.envelope.context.references.map(ref=>ref.role),['structure','style']);
  assert.deepEqual(await readFile(r.envelope.context.references[0].path),f.png);
  const done=await complete(f,r.envelope);assert.equal(done.value.application.status,'applied');
  const p=(await f.call(`${f.base}/open`,{})).value,plan=p.referencePlanning;
  assert.equal(plan.draft.rows[0].englishName,'claim-button');assert.equal(plan.approvals.length,0);
  assert.equal(plan.requests[0].status,'completed');assert.equal(plan.versions.length,1);
  const markdown=await readFile(join(f.root,p.id,plan.draft.listFile),'utf8');
  assert.match(markdown,/\| 组件编号 \| 组件名称 \| 组件描述 \| 输出类型 \| 组件英文名 \|/);
  assert.equal(markdown.trim().split('\n').length,3);
  const updated=await f.call(`${f.base}/plan`,{...plan.draft,rows:[{...row,name:'领取底板'}],baseDigest:plan.draft.digest});
  assert.equal(updated.status,200);assert.equal(updated.value.referencePlanning.versions.length,2);
  assert.equal(updated.value.referencePlanning.approvals.length,0);
});

test('分析从精确随附规则入口冻结版本并投递，缺 Python 仍可分析且旧请求保持原契约',async t=>{
 const queueDirectory=await mkdtemp(join(tmpdir(),'ls-analysis-workflow-'));t.after(()=>rm(queueDirectory,{recursive:true,force:true}));
 const peer=join(queueDirectory,'controlled-analysis-queue.mjs'),log=join(queueDirectory,'message.json');
 await writeFile(peer,`import {writeFile} from 'node:fs/promises'; const [log,command,threadFlag,threadId,messageFlag,message]=process.argv.slice(2); if(command!=='queue'||threadFlag!=='--thread'||messageFlag!=='--message')process.exit(3); const [instructions,json]=message.split('\\nLAYERSCENE_REQUEST_JSON\\n'); const envelope=JSON.parse(json); await writeFile(log,JSON.stringify({instructions,workflow:envelope.context.workflow})); process.stdout.write('controlled-analysis-accepted');`);
 const f=await fixture(t,{componentOptions:{runtimeOptions:{python:'layerscene-missing-analysis-python',runtimeDirectory:join(queueDirectory,'no-runtime')}},transport:createQueueTransport({executable:process.execPath,prefixArgs:[peer,log]})});
 const context=await uploaded(f),projectPath=join(f.root,f.project.id,'project.json'),stored=JSON.parse(await readFile(projectPath,'utf8'));
 const legacy={requestId:'legacy-analysis',status:'completed',context:{kind:'reference-analysis',projectId:f.project.id,pageId:f.project.pages[0].id,inputDigest:'legacy-frozen-digest',instructions:'原分析依据保持'}};
 stored.referencePlanning.requests.push(legacy);await writeFile(projectPath,JSON.stringify(stored));await f.call(`${f.base}/open`,{});
 const unavailable=await f.call('/api/component-workflow');assert.equal(unavailable.value.ready,false);
 const binding=(await f.call('/api/planning-codex/binding')).value;
 const submitted=await f.call('/api/planning-codex/requests',{requestId:'bundled-analysis',targetThreadId:binding.targetThreadId,text:context.instructions,context},{'X-LayerScene-Session':binding.sessionToken});assert.equal(submitted.status,202);
 const envelope=f.envelopes.at(-1),workflow=envelope.context.workflow;
 assert.equal(workflow.version,'black-white-pair-ui-assets-2026-10-27');
 assert.equal(workflow.fingerprint,'b10e672e57544d6e4c0a2e656625cbdcc678ed792beb4aa12fbec61e672fea24');
 assert.match(workflow.skillFile,/resources[\\/]component-workflow[\\/]black-white-pair-ui-assets-2026-10-27[\\/]SKILL\.md$/);
 assert.match(await readFile(workflow.skillFile,'utf8'),/# UI 组件图片生成/);
 let delivery;for(let i=0;i<100;i++){delivery=(await f.call('/api/planning-codex/requests/bundled-analysis',undefined,{'X-LayerScene-Session':binding.sessionToken})).value;if(delivery.status!=='submitting')break;await new Promise(r=>setTimeout(r,20));}assert.equal(delivery.status,'queued',delivery.error);
 const received=JSON.parse(await readFile(log,'utf8'));assert.deepEqual(received.workflow,workflow);assert.match(received.instructions,/context\.workflow\.skillFile/);assert.match(received.instructions,/context\.workflow\.version.*fingerprint/);
 const original=structuredClone(envelope.context);assert.equal((await complete(f,envelope)).status,200);
 const reopened=(await f.call(`${f.base}/open`,{})).value;
 assert.deepEqual(reopened.referencePlanning.requests.find(r=>r.requestId==='bundled-analysis').context,original);
 assert.deepEqual(reopened.referencePlanning.requests.find(r=>r.requestId==='legacy-analysis'),legacy);
});
test('确认仅绑定当前清单、明确范围路线预算停止条件和实际操作者；修订保持旧批准而当前需再确认',async t=>{
  const f=await fixture(t),r=await request(f);await complete(f,r.envelope);
  let p=(await f.call(f.base)).value,draft=p.referencePlanning.draft;
  const approval={digest:draft.digest,componentIds:['C01'],route:'list-only',maxCalls:0,stopCondition:'完成清单即停止',actor:'agent-validation',purpose:'validation'};
  const approved=await f.call(`${f.base}/approve-plan`,approval);assert.equal(approved.status,200);
  assert.equal(approved.value.referencePlanning.approvals[0].digest,draft.digest);
  assert.equal(approved.value.referencePlanning.approvals[0].actor,'agent-validation');
  assert.equal(approved.value.referencePlanning.approvals[0].productionAuthorized,false);
  const changed=await f.call(`${f.base}/plan`,{...draft,rows:[{...row,name:'新底板'}],baseDigest:draft.digest});
  assert.equal(changed.status,200);assert.equal(changed.value.referencePlanning.approvals.length,1);
  assert.notEqual(changed.value.referencePlanning.draft.digest,draft.digest);
  assert.equal((await f.call(`${f.base}/approve-plan`,approval)).status,409);
  draft=changed.value.referencePlanning.draft;
  assert.equal((await f.call(`${f.base}/approve-plan`,{...approval,digest:draft.digest,route:'transparent-first-v3',maxCalls:0})).status,400);
  assert.equal((await f.call(`${f.base}/approve-plan`,{...approval,digest:draft.digest,stopCondition:''})).status,400);
  p=(await f.call(`${f.base}/open`,{})).value;assert.equal(p.referencePlanning.versions.length,2);assert.equal(p.referencePlanning.approvals.length,1);
});
test('关键歧义仅阻塞对应组件；待探索视觉稿只允许确认清单规划，不授权生产',async t=>{
  const f=await fixture(t),r=await request(f);
  const second={...row,id:'C02',name:'未知图标',englishName:'uncertain-icon',description:'可见深色轮廓，关键内部结构不清楚；不包含文字'};
  await complete(f,r.envelope,{...analysis,rows:[row,second],ambiguities:[{componentIds:['C02'],question:'图标内部符号无法确认'}]});
  const draft=(await f.call(f.base)).value.referencePlanning.draft,common={digest:draft.digest,route:'transparent-first-v3',maxCalls:1,stopCondition:'一份结果后停止',actor:'agent-validation',purpose:'validation'};
  assert.equal((await f.call(`${f.base}/approve-plan`,{...common,componentIds:['C01']})).status,200);
  assert.equal((await f.call(`${f.base}/approve-plan`,{...common,componentIds:['C02']})).status,400);
  const invalid=await f.call(`${f.base}/plan`,{...draft,baseDigest:draft.digest,rows:[{...row,description:'保留文字领取与100'}]});assert.equal(invalid.status,400);
  assert.equal((await f.call(f.base)).value.referencePlanning.draft.digest,draft.digest);
});
test('待探索视觉方向保留草稿，清单确认预算为0；生产路线在视觉稿确认前被拒绝',async t=>{
  const f=await fixture(t),context=await uploaded(f),binding=(await f.call('/api/planning-codex/binding')).value;
  context.visualBasis={mode:'explore'};
  await f.call('/api/planning-codex/requests',{requestId:'explore',targetThreadId:binding.targetThreadId,text:'组合结构与风格，先规划；视觉稿尚待探索',context},{'X-LayerScene-Session':binding.sessionToken});await new Promise(r=>setImmediate(r));
  const response=await complete(f,f.envelopes[0],{...analysis,visualNotes:'风格参考只表明配色，组合效果须后续视觉稿确认'});assert.equal(response.value.application.status,'applied');
  const draft=(await f.call(f.base)).value.referencePlanning.draft,approval={digest:draft.digest,componentIds:['C01'],route:'list-only',maxCalls:0,stopCondition:'清单后停止',actor:'agent-validation',purpose:'validation'};
  assert.equal((await f.call(`${f.base}/approve-plan`,approval)).status,200);
  assert.equal((await f.call(`${f.base}/approve-plan`,{...approval,route:'transparent-first-v3',maxCalls:1})).status,400);
});
test('失败分析、错误摘要与迟到冲突保留当前修订，旧结果只作候选；保存重开仍有请求与参考角色',async t=>{
  const f=await fixture(t),first=await request(f);await complete(f,first.envelope);
  const binding=first.binding;
  const p=(await f.call(f.base)).value,old=p.referencePlanning.draft;
  const submit=async id=>{await f.call('/api/planning-codex/requests',{requestId:id,targetThreadId:binding.targetThreadId,text:'继续核对清单',context:first.context},{'X-LayerScene-Session':binding.sessionToken});await new Promise(r=>setImmediate(r));return f.envelopes.at(-1);};
  const late=await submit('late');
  await f.call(`${f.base}/plan`,{...old,rows:[{...row,name:'用户手动修订'}],baseDigest:old.digest});
  const candidate=await complete(f,late);assert.equal(candidate.value.application.status,'conflict');
  const invalid=await submit('invalid');const rejected=await complete(f,invalid,{...analysis,inputDigest:'wrong'});assert.equal(rejected.value.application.status,'rejected');
  const failed=await submit('failed');await f.call(`/api/planning-codex/callback/${failed.requestId}`,{requestId:failed.requestId,targetThreadId:binding.targetThreadId,status:'failed',error:'受控外部分析失败'},{Authorization:`Bearer ${failed.callback.token}`});
  const reopened=(await f.call(`${f.base}/open`,{})).value.referencePlanning;
  assert.equal(reopened.draft.rows[0].name,'用户手动修订');assert.equal(reopened.requests.at(-1).status,'failed');assert.equal(reopened.references[1].role,'style');
  const layers=await f.call(`${f.base}/text`,{content:'测试撤销'});assert.equal(layers.status,200);const undo=(await f.call(`${f.base}/undo`,{})).value;assert.equal(undo.referencePlanning.draft.rows[0].name,'用户手动修订');
  assert.equal(f.envelopes.length,4);
});

test('当前原图明确分析防重复，清单修订保存与制作审阅分别执行且可返回',async t=>{
  const f=await fixture(t);
  await f.call(`${f.base}/references`,{pageId:f.project.pages[0].id,name:'结构.png',role:'structure',png:f.png.toString('base64')});
  const {openEditorPage}=await import('../../test-support/editor-page.js'),page=await openEditorPage({origin:f.origin,projectId:f.project.id}),{$}=page;
  t.after(()=>page.dispose());await page.click('#reference-button');
  $('#planning-instruction').value='当前完整页面，普通文字分离，先只规划';$('#planning-instruction').oninput();
  await Promise.all([page.click('#continuous-adopt'),page.click('#continuous-adopt')]);assert.equal(f.envelopes.length,1);
  await complete(f,f.envelopes[0]);await page.poll();
  $('#component-name-C01').value='面板实际修订底板';$('#component-name-C01').oninput();
  await page.key('Escape');await page.click('#generation-button');await page.click('#continuous-create');
  assert.match($('#planning-status').textContent,/先保存/);
  await page.key('Escape');await page.click('#reference-button');await page.click('#continuous-save');
  assert.equal((await f.call(f.base)).value.referencePlanning.draft.rows[0].name,'面板实际修订底板');
  await page.key('Escape');await page.click('#generation-button');await page.poll();const p=(await f.call(f.base)).value;
  assert.equal(p.referencePlanning.approvals.length,0);assert.equal(!!$('#plan-approve'),false);assert.equal(f.envelopes.length,1);
  await page.key('Escape');assert.equal($('#component-generation').hidden,true);assert.equal($('#editor').hidden,false);
});

test('并发网络重传同一分析请求只派发一次，回写凭据不会持久化',async t=>{
 const f=await fixture(t),context=await uploaded(f),binding=(await f.call('/api/planning-codex/binding')).value;
 const payload={requestId:'concurrent',targetThreadId:binding.targetThreadId,text:'只规划',context},headers={'X-LayerScene-Session':binding.sessionToken};
 const [a,b]=await Promise.all([f.call('/api/planning-codex/requests',payload,headers),f.call('/api/planning-codex/requests',payload,headers)]);assert.ok([200,202].includes(a.status));assert.ok([200,202].includes(b.status));
 await new Promise(r=>setTimeout(r,20));assert.equal(f.envelopes.length,1);
 const p=(await f.call(`${f.base}/open`,{})).value;assert.equal(p.referencePlanning.requests.length,1);
 assert.equal(JSON.stringify(p).includes(f.envelopes[0].callback.token),false);
});

test('移除分析所用参考图后原认证回写仍可形成清单，原图及删除状态保留',async t=>{
 const f=await fixture(t),r=await request(f,'remove-during-analysis'),p=(await f.call(f.base)).value,ref=p.referencePlanning.references[0],frozen=structuredClone(r.envelope.context);
 const removed=await f.call(f.base+'/reference-presence',{referenceId:ref.id,deleted:true,revision:p.revision,operationId:'remove-input-only'});
 assert.equal(removed.status,200);assert.ok(removed.value.referencePlanning.references[0].deletedAt);
 assert.deepEqual(r.envelope.context,frozen);
 const done=await complete(f,r.envelope);assert.equal(done.value.application.status,'applied');
 const after=(await f.call(f.base)).value;assert.equal(after.referencePlanning.requests[0].status,'completed');assert.ok(after.referencePlanning.references[0].deletedAt);assert.equal(after.referencePlanning.versions.length,1);
 assert.deepEqual(await readFile(join(f.root,p.id,ref.file)),f.png);assert.equal(f.envelopes.length,1);
});

test('直接分析更换上传源图后迟到原分析归档，当前源图清单保持明确选择',async t=>{
 const f=await fixture(t),first=await request(f,'source-a'),uploaded=await f.call(f.base+'/references',{name:'另一版本.png',role:'structure',png:f.png.toString('base64')}),ref=uploaded.value.referencePlanning.references.at(-1);
 await f.call('/api/planning-codex/requests',{requestId:'source-b',targetThreadId:first.binding.targetThreadId,text:'分析另一张源图',context:{projectId:f.project.id,pageId:f.project.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}},{'X-LayerScene-Session':first.binding.sessionToken});await new Promise(r=>setImmediate(r));const second=f.envelopes.at(-1);
 assert.equal((await complete(f,second,{...analysis,rows:[{...row,name:'当前源图底板'}]})).value.application.status,'applied');
 assert.equal((await complete(f,first.envelope)).value.application.status,'archived');
 const p=(await f.call(f.base+'/open',{})).value;assert.equal(p.referencePlanning.draft.rows[0].name,'当前源图底板');assert.equal(p.referencePlanning.versions.length,2);
 const state=(await f.call(f.base+'/continuous-state/'+p.pages[0].id)).value;assert.equal(state.draft.rows[0].name,'当前源图底板');
});


test('待核验源图标注不能混用已确认观察，错源或越界保存失败保留原修订',async t=>{
 const f=await fixture(t),r=await request(f,'annotation-validation'),source=r.envelope.context.references[0];
 const observation={componentId:'C01',sourceReferenceId:source.id,sourceSha256:source.sha256,referenceBBox:[0,0,80,48],includes:'按钮底板',excludes:'领取与100',evidence:'受控外部观察，用于协议检查',observationMethod:'actual-image-review',status:'observed'};
 await complete(f,r.envelope,{...analysis,observations:[observation]});
 const d=(await f.call(f.base)).value.referencePlanning.draft,pending={componentId:'C01',referenceBBox:[5,5,85,50],includes:'待核对底板',excludes:'领取与100'};
 const conflicting=await f.call(f.base+'/plan',{...d,baseDigest:d.digest,annotations:[pending]});
 assert.equal(conflicting.status,400);
 for(const change of [{sourceReferenceId:'another-source'},{referenceBBox:[0,0,99999,50]}]){
  const failed=await f.call(f.base+'/plan',{...d,baseDigest:d.digest,observations:[],annotations:[{...pending,...change}]});assert.equal(failed.status,400);
  assert.equal((await f.call(f.base)).value.referencePlanning.draft.digest,d.digest);
 }
 const saved=await f.call(f.base+'/plan',{...d,baseDigest:d.digest,observations:[],annotations:[pending]});assert.equal(saved.status,200);
 const state=(await f.call(f.base+'/continuous-state/'+f.project.pages[0].id)).value;
 assert.equal(state.cards[0].status,'awaiting_observation');assert.deepEqual(state.scope.blockedComponentIds,['C01']);
 assert.equal((await f.call(f.base+'/open',{})).value.referencePlanning.draft.annotations[0].sourceReferenceId,source.id);
});
