import {fixtureProductionReview} from '../../test-support/production-review.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {deflateSync} from 'node:zlib';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ProjectService} from '../../src/editor/project-service.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {createComponentGeneration} from '../../src/editor/component-generation.js';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

function iconPng(){const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]),out=Buffer.alloc(data.length+12);let c=0xffffffff;for(const v of body){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE((c^0xffffffff)>>>0,out.length-4);return out;};const h=Buffer.alloc(13);h.writeUInt32BE(2);h.writeUInt32BE(2,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',h),chunk('IDAT',deflateSync(Buffer.from([0,220,40,40,255,220,40,40,255,0,220,40,40,255,220,40,40,255]))),chunk('IEND',Buffer.alloc(0))]);}
async function fixture(t,{second='none',timeoutMs=120000,coverage}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-closeout-')),sent=[];
 let service=new ProjectService(root),live,token,base;
 t.after(async()=>{if(live){const binding=await(await fetch(live.origin+'/api/component-codex/binding')).json();for(const e of sent)await(await fetch(live.origin+'/api/component-codex/requests/'+e.requestId,{headers:{'X-LayerScene-Session':binding.sessionToken}})).json();live.server.closeAllConnections();await new Promise(r=>live.server.close(r));}while(service.assemblyAdvances?.size||service.pageCloseoutAdvances?.size||service.candidateLocks.size||service.saving.size)await Promise.all([...service.assemblyAdvances?.values()??[],...service.pageCloseoutAdvances?.values()??[],...service.candidateLocks.values(),...service.saving.values()]);await rm(root,{recursive:true,force:true});});
 const p=await service.create({name:'页级文字收尾',width:500,height:250}),planning=createReferencePlanning(service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(p.id,{name:'结构依据.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'观察清单',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整底板，排除奖励、领取、12',outputType:'透明PNG',englishName:'plate'},...(second==='none'?[]:[{id:'C02',name:'图标',description:'独立图标',outputType:'透明PNG',englishName:'icon'}])],ordinaryTexts:[{content:'奖励',classification:'fixed',owner:'独立文字层'},{content:'领取',classification:'fixed',owner:'独立文字层'},{content:'12',classification:'variable',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}});
 const d=planning.state(p.id).draft;
 await planning.approve(p.id,{digest:d.digest,componentIds:d.rows.map(r=>r.id),route:'transparent-first-v3',maxCalls:d.rows.length,stopCondition:'合格停止',actor:'user',purpose:'production'});
 const a=planning.state(p.id).approvals[0],generation=createComponentGeneration(service,{adapter:async()=>({path:ref.path,sha256:ref.sha256,info:{controlled:true}})}),request={requestId:'qualified-plate',text:'确定性合格交付',context:{projectId:p.id,pageId:p.pages[0].id,approvalId:a.id,componentId:'C01',maxCalls:1}},record={...request,...await generation.hooks.prepareRequest(request)};
 const qualified=await generation.hooks.completeRequest(record,{result:{taskId:record.context.id}});
 let icon,iconBytes;
 if(second==='qualified'){
  iconBytes=iconPng();const uploadedIcon=await planning.upload(p.id,{name:'确定性图标.png',role:'style',png:iconBytes.toString('base64')}),iconRef=uploadedIcon.referencePlanning.references.at(-1),iconGeneration=createComponentGeneration(service,{adapter:async()=>({path:iconRef.path,sha256:iconRef.sha256,info:{controlled:true}})}),input={requestId:'qualified-icon',text:'确定性图标交付',context:{projectId:p.id,pageId:p.pages[0].id,approvalId:a.id,componentId:'C02',maxCalls:1}},prepared={...input,...await iconGeneration.hooks.prepareRequest(input)};icon=await iconGeneration.hooks.completeRequest(prepared,{result:{taskId:prepared.context.id}});
 }
 async function start(){live=await startTestServer(()=>createEditorServer({service,codex:{routing:false,timeoutMs,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控职责聊天',async submit(e){sent.push(e);return {reasonCode:'busy'};}}}}));const html=await(await fetch(live.origin)).text();token=html.match(/name="editor-token" content="([^"]+)/)[1];base=`${live.origin}/api/projects/${p.id}`;}
 await start();
 const call=async(action,input)=>{const r=await fetch(`${base}/${action}`,{method:input===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:input===undefined?undefined:JSON.stringify(input)});const value=await r.json();assert.equal(r.status,200,JSON.stringify(value));return value;};
 const b=coverage?(await call('continuous-create',{pageId:p.pages[0].id,listDigest:d.digest,componentIds:d.rows.map(r=>r.id),maxCalls:0,productionReview:{coverage,preservation:Object.fromEntries(['layout','text','values','overlay','artwork','changeArea'].map(k=>[k,'按确定性夹具冻结内容核对'])),preservedLayerIds:[],textDependencies:d.ordinaryTexts.map((t,i)=>({textIndex:i,content:t.content,kind:'component',componentId:'C01'}))}})).batch:await call('assembly-batches',{operationId:'page-batch',pageId:p.pages[0].id,listDigest:d.digest,confirmation:{productionReview:fixtureProductionReview(d)},members:d.rows.map(r=>({componentId:r.id,approvalId:a.id,maxCalls:1}))});
 const wait=async n=>{for(let i=0;i<100&&sent.length<n;i++)await new Promise(r=>setTimeout(r,10));assert.equal(sent.length,n);return sent[n-1];};
 const event=async(e,payload)=>{const url=new URL(e.callback.url);const r=await fetch(live.origin+url.pathname,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${e.callback.token}`},body:JSON.stringify({requestId:e.requestId,targetThreadId:e.targetThreadId,...payload})});return {status:r.status,value:await r.json()};};
 const callback=(e,result)=>event(e,{status:'completed',response:'受控实际页级观察回写',source:{host:'controlled',interface:'fixture',responseId:e.requestId},result:{pageCloseout:result}});
 return {get service(){return service;},p,ref,d,b,qualified,icon,iconBytes,png,sent,call,wait,callback,event,get origin(){return live.origin;},async restart(){await service.save(p.id);live.server.closeAllConnections();await new Promise(r=>live.server.close(r));service=new ProjectService(root);await service.open(p.id);await start();}};
}

test('合格单件结束后由同一职责接手全部页级文字，重复继续保留唯一原请求',async t=>{
 const f=await fixture(t);
 await f.call('advance-assembly',{batchId:f.b.id});const e=await f.wait(1);
 assert.equal(e.context.kind,'page-closeout');assert.deepEqual(e.context.texts.map(t=>t.content),['奖励','领取','12']);assert.equal(e.context.source.sha256,f.ref.sha256);
 assert.equal(e.context.members[0].versionId,f.qualified.binding.versionId);assert.equal(e.context.owner,'component-coordinator');
 await f.call('advance-assembly',{batchId:f.b.id});assert.equal(f.sent.length,1);
 const state=await f.call(`assembly-state/${f.b.id}`);assert.equal(state.closeout.requestId,e.requestId);assert.equal(state.closeout.owner,'component-coordinator');assert.equal(state.status,'partial');
 assert.deepEqual(state.closeout.gaps.filter(g=>g.kind==='text').map(g=>g.textRef),f.b.texts.map(t=>t.textRef));
});

test('原装配工作区明确显示唯一文字负责人、逐条缺口及继续收尾入口',async t=>{
 const f=await fixture(t),page=await openEditorPage({origin:f.origin,projectId:f.p.id});
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#generation-button');
 assert.match(page.$('#assembly-closeout-summary').textContent,/组件制作协调者/);
 assert.match(page.$('#assembly-closeout-summary').textContent,/待开始/);
 assert.deepEqual(page.$('#assembly-closeout-gaps').children.filter(n=>n.dataset.kind==='text').map(n=>n.textContent),['普通文字“奖励”待独立关联','普通文字“领取”待独立关联','普通文字“12”待独立关联']);
 assert.equal(page.$('#assembly-closeout-continue').disabled,false);
});

const style={fontFamily:'sans-serif',fontSize:20,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2};
function observedPlan(f,e){return {observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,pageDigest:e.context.pageDigest,evidence:'确定性夹具观察：底板覆盖画布，三条文字分别位于标题、按钮与数值框',plan:{images:[{componentId:'C01',instanceId:f.qualified.binding.instanceId,versionId:f.qualified.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:{x:0,y:0,width:500,height:250},z:0,placeExisting:true,evidence:'夹具完整底板显示框'}],texts:f.b.texts.map((t,i)=>({textRef:t.textRef,placement:[{x:60,y:20,width:120,height:28},{x:300,y:180,width:120,height:28},{x:60,y:100,width:80,height:28}][i],style,z:i+1,evidence:'夹具预设文字框实际观察'}))}};}

test('协调者装配全部文字后继续整屏审核，完成回执不能代替实际整屏观察',async t=>{
 const f=await fixture(t);await f.call('advance-assembly',{batchId:f.b.id});const e=await f.wait(1);
 const result=await f.callback(e,observedPlan(f,e));assert.equal(result.status,200,JSON.stringify(result.value));
 const review=await f.wait(2),state=await f.call(`assembly-state/${f.b.id}`);
 assert.equal(state.status,'awaiting_layout_review');assert.equal(state.texts.filter(t=>t.status==='placed').length,3);assert.equal(state.layout.status,'pending');
 assert.deepEqual(review.context.page.instances.filter(n=>n.type==='text').map(n=>[n.content,n.x,n.y]),[['奖励',60,20],['领取',300,180],['12',60,100]]);
 const completed=await f.callback(review,{observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,pageDigest:review.context.pageDigest,evidence:'实际对照夹具整屏层级、文字与三处显示框',review:{status:'pass',reviewer:'受控整屏观察'}});
 assert.equal(completed.status,200,JSON.stringify(completed.value));assert.equal((await f.call(`assembly-state/${f.b.id}`)).status,'complete');
 await f.call('advance-assembly',{batchId:f.b.id});assert.equal(f.sent.length,2);
});

test('需要调整时保留真实审核结果，用户从原批次继续观察而不重做图片',async t=>{
 const f=await fixture(t);await f.call('advance-assembly',{batchId:f.b.id});const e=await f.wait(1);
 assert.equal((await f.callback(e,observedPlan(f,e))).status,200);const review=await f.wait(2);
 assert.equal((await f.callback(review,{observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,pageDigest:review.context.pageDigest,evidence:'受控整屏观察：按钮文字与底板对比仍需调整',review:{status:'revise',reviewer:'受控整屏观察'}})).status,200);
 const before=await f.call(`assembly-state/${f.b.id}`);assert.equal(before.layout.status,'revise');assert.equal(before.closeout.status,'needs_adjustment');assert.equal(f.sent.length,2);
 await f.call('advance-assembly',{batchId:f.b.id});const continued=await f.wait(3);
 assert.equal(continued.context.kind,'page-closeout');assert.equal(continued.context.closeoutId,e.context.closeoutId);assert.equal(f.service.current(f.p.id).componentGeneration.tasks.length,1);
 assert.equal(continued.context.page.instances.length,4);assert.equal((await f.call(`assembly-state/${f.b.id}`)).status,'awaiting_layout_review');
});

test('组件全部合格与整屏需要调整在制作工作区同时显示，保存重开仍保留各自结论',async t=>{
 const f=await fixture(t);await f.call('advance-assembly',{batchId:f.b.id});const e=await f.wait(1);
 assert.equal((await f.callback(e,observedPlan(f,e))).status,200);const review=await f.wait(2);
 assert.equal((await f.callback(review,{observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,pageDigest:review.context.pageDigest,evidence:'受控整屏观察：标题位置需要调整，底板素材保持合格',review:{status:'revise',reviewer:'受控整屏观察'}})).status,200);
 await f.restart();const page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');
 await page.click('#generation-button');
 assert.match(page.$('#assembly-summary').textContent,/合格 1\/1/);
 assert.match(page.$('#assembly-summary').textContent,/整屏需要调整/);
 assert.doesNotMatch(page.$('#assembly-summary').textContent,/待布局审核|布局待审核/);
 assert.match(page.$('#assembly-members').children[0].textContent,/合格结果可复用/);
 assert.match(page.$('#assembly-closeout-summary').textContent,/整屏需要调整/);
 assert.equal((await f.call(`assembly-state/${f.b.id}`)).layout.status,'revise');
 assert.equal(f.sent.length,2);
 await page.click('#generation-back');assert.equal(page.$('#workflow-panel').hidden,true);
});

test('两张不同合格素材与多条文字沿既有版本装配，并向协调者提供可观察的实际原图',async t=>{
 const f=await fixture(t,{second:'qualified'});await f.call('advance-assembly',{batchId:f.b.id});const e=await f.wait(1);
 assert.equal(e.context.assets.length,2);assert.notEqual(e.context.assets[0].sha256,e.context.assets[1].sha256);
 const observation=observedPlan(f,e);observation.plan.images.push({componentId:'C02',instanceId:f.icon.binding.instanceId,versionId:f.icon.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:{x:220,y:80,width:40,height:40},z:1,placeExisting:true,evidence:'确定性图标显示在底板之上'});observation.plan.texts=observation.plan.texts.map((m,i)=>({...m,z:i+2}));
 assert.equal((await f.callback(e,observation)).status,200);const review=await f.wait(2),layers=review.context.page.instances;
 assert.deepEqual(layers.map(n=>n.type),['image','image','text','text','text']);assert.deepEqual([layers[1].x,layers[1].y,layers[1].width,layers[1].height],[220,80,40,40]);
 assert.deepEqual(await f.service.asset(f.p.id,layers[0].versionId),f.png);assert.deepEqual(await f.service.asset(f.p.id,layers[1].versionId),f.iconBytes);
 assert.equal((await f.callback(e,observation)).status,200);assert.equal(f.service.current(f.p.id).pages[0].instances.length,5);
});

test('同页后续批次沿用稳定文字归属与唯一负责人，明确新增许可不能复制已存在文字',async t=>{
 const f=await fixture(t);await f.call('advance-assembly',{batchId:f.b.id});const e=await f.wait(1),observation=observedPlan(f,e);
 assert.equal((await f.callback(e,observation)).status,200);await f.wait(2);
 const before=structuredClone(f.service.current(f.p.id).pages[0]),next=await f.call('assembly-batches',{...f.b.input,operationId:'another-batch'}),state=await f.call(`assembly-state/${next.id}`);
 assert.deepEqual(state.texts.map(t=>t.status),['placed','placed','placed']);
 await f.call('advance-assembly',{batchId:next.id});assert.equal(f.sent.length,2);assert.equal((await f.call(`assembly-state/${next.id}`)).closeout.ownerId,e.context.closeoutId);
 const plan=await f.call('assembly-plan',{batchId:next.id,sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,evidence:'实际核对原清单稳定文字关联，已有层保持人工结果',images:observation.plan.images,texts:observation.plan.texts.map(m=>({...m,createNew:true}))});
 const applied=await f.call('apply-assembly',{batchId:next.id,planDigest:plan.digest,operationId:'same-page-reassociate'});
 assert.deepEqual(applied.project.pages[0],before);assert.deepEqual(applied.state.texts.map(t=>t.instanceId),before.instances.filter(n=>n.type==='text').map(n=>n.id));
});

test('收尾未知与冷重开沿用原请求，迟到实际观察保留人工名称、内容、位置和版本',async t=>{
 const f=await fixture(t,{timeoutMs:70});await f.call('advance-assembly',{batchId:f.b.id});const e=await f.wait(1);
 for(let i=0;i<100;i++){const s=await f.call(`assembly-state/${f.b.id}`);if(s.closeout.status==='unknown')break;await new Promise(r=>setTimeout(r,10));}
 assert.equal((await f.call(`assembly-state/${f.b.id}`)).closeout.status,'unknown');
 await f.restart();await f.call('advance-assembly',{batchId:f.b.id});assert.equal(f.sent.length,1);assert.equal((await f.call(`assembly-state/${f.b.id}`)).closeout.requestId,e.requestId);
 await f.service.addText(f.p.id,{name:'人工标题',content:'手动奖励'});const manual=f.service.current(f.p.id).pages[0].instances.at(-1);await f.service.transform(f.p.id,manual.id,{x:17,y:23});
 const before=structuredClone(f.service.current(f.p.id).pages[0]),late=await f.callback(e,observedPlan(f,e));assert.equal(late.status,409);assert.match(late.value.error,/画布已变化/);assert.deepEqual(f.service.current(f.p.id).pages[0],before);assert.equal((await f.call(`assembly-state/${f.b.id}`)).status,'partial');
});

test('单件失败后继续处理独立文字，缺件禁止整屏合格并保持原图片额度',async t=>{
 const f=await fixture(t,{second:'pending'});await f.call('advance-assembly',{batchId:f.b.id});const component=await f.wait(1);assert.equal(component.context.componentId,'C02');
 assert.equal((await f.event(component,{status:'failed',error:'确定性成员失败'})).status,200);const e=await f.wait(2);assert.equal(e.context.kind,'page-closeout');
 assert.equal((await f.callback(e,observedPlan(f,e))).status,200);const review=await f.wait(3),state=await f.call(`assembly-state/${f.b.id}`);
 assert.deepEqual(state.missing,['C02']);assert.equal(state.texts.filter(t=>t.status==='placed').length,3);assert.equal(state.status,'partial');
 const passed=await f.callback(review,{observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,pageDigest:review.context.pageDigest,evidence:'已看到缺失图标',review:{status:'pass',reviewer:'受控观察'}});assert.equal(passed.status,409);assert.match(passed.value.error,/缺件/);
 assert.equal(f.service.current(f.p.id).versions.length,1);assert.equal(f.service.current(f.p.id).componentGeneration.tasks.length,2);
});

test('页级协调请求不能领取图片调用或使用单件进度回写',async t=>{
 const f=await fixture(t);await f.call('advance-assembly',{batchId:f.b.id});const e=await f.wait(1);
 const attempted=await f.event(e,{status:'running',result:{operation:'advance',taskId:e.context.closeoutId,operationId:'forbidden-image-call',arguments:{}}});assert.equal(attempted.status,409);assert.match(attempted.value.error,/页级收尾/);assert.equal(f.service.current(f.p.id).componentGeneration.tasks.length,1);
});

test('部分范围的页级收尾携带冻结保留项，单件与文字装配齐备仍不能宣称整屏合格',async t=>{
 const f=await fixture(t,{coverage:'partial'}),e=await f.wait(1);
 assert.equal(e.context.productionReview.coverage,'partial');assert.equal(e.context.preservation.coverage,'partial');
 assert.equal((await f.callback(e,observedPlan(f,e))).status,200);const review=await f.wait(2);
 const passed=await f.callback(review,{observationMethod:'actual-image-review',sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,pageDigest:review.context.pageDigest,evidence:'受控整屏观察成员与文字完整，冻结范围仍仅部分',review:{status:'pass',reviewer:'受控整屏观察'}});
 assert.equal(passed.status,409);assert.match(passed.value.error,/完整界面|保留要求/);assert.notEqual((await f.call(`assembly-state/${f.b.id}`)).status,'complete');
});

test('组件制作职责发生变化后原页级请求只保全结果，不能沿旧批准装配',async t=>{
 const f=await fixture(t,{coverage:'full'}),e=await f.wait(1),before=structuredClone(f.service.current(f.p.id).pages[0]);
 await f.service.selectCodexProject(f.p.id,{actor:'user',host:'local',projectId:'changed-owner',name:'受控新职责项目'});
 await f.service.bindConversation(f.p.id,{actor:'user',role:'editing',operationId:'new-page-owner',evidence:'受控用户重新选择组件制作职责',binding:{host:'local',projectId:'changed-owner',threadId:'00000000-0000-0000-0000-000000000073',title:'新组件制作聊天'}});
 const result=await f.callback(e,observedPlan(f,e));assert.equal(result.status,409);assert.match(result.value.error,/职责归属已变化/);assert.deepEqual(f.service.current(f.p.id).pages[0],before);
});

test('页级方案保存期间暂停后保留观察与素材，最终装配不能越过暂停',async t=>{
 const f=await fixture(t);await f.call('advance-assembly',{batchId:f.b.id});const e=await f.wait(1),before=structuredClone(f.service.current(f.p.id).pages[0]);
 let release,reached;const gate=new Promise(r=>release=r),waiting=new Promise(r=>reached=r);let held=false;
 // 文件系统边界暂缓本次布局保存，模拟用户在原收尾请求处理期间暂停。
 f.service.projectFileIO={async writeFile(path,data,...args){if(!held&&String(data).includes('确定性夹具观察')){held=true;reached();await gate;}return writeFile(path,data,...args);}};
 const result=f.callback(e,observedPlan(f,e));await waiting;
 const stopped=f.call('advance-assembly',{batchId:f.b.id,enabled:false});
 for(let i=0;i<100&&(await f.call(`assembly-state/${f.b.id}`)).closeout.status!=='paused';i++)await new Promise(r=>setTimeout(r,5));
 release();const done=await result;await stopped;
 assert.equal(done.status,409);assert.match(done.value.error,/暂停/);assert.deepEqual(f.service.current(f.p.id).pages[0],before);
 assert.equal((await f.call(`assembly-state/${f.b.id}`)).closeout.status,'paused');
});
