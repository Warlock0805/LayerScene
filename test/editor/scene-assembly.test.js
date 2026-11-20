import {startTestServer} from '../../test-support/test-server.js';
import {fixtureProductionReview} from '../../test-support/production-review.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectService } from '../../src/editor/project-service.js';
import { createReferencePlanning } from '../../src/editor/reference-planning.js';

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-assembly-')),cleanups=[];
 const service=new ProjectService(root),planning=createReferencePlanning(service);
 t.after(async()=>{
  let cleanupError;
  for(const cleanup of cleanups)try{await cleanup();}catch(error){cleanupError??=error;}
  // 先停止本夹具HTTP与协调定时器，再等待已开始的推进和保存完成。
  while(service.assemblyAdvances?.size||service.candidateLocks.size||service.saving.size)await Promise.all([...service.assemblyAdvances?.values()??[],...service.candidateLocks.values(),...service.saving.values()]);
  await rm(root,{recursive:true,force:true});if(cleanupError)throw cleanupError;
 });
 const p=await service.create({name:'装配',width:500,height:250});
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(p.id,{name:'source.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'观察参考',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整底板；排除领取',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'},{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}});
 const d=planning.state(p.id).draft;
 await planning.approve(p.id,{digest:d.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'合格停止',actor:'user',purpose:'production'});
 const a=planning.state(p.id).approvals[0];return {service,p,ref,d,a,png,beforeRemove:cleanup=>cleanups.unshift(cleanup)};
}
const style={fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2};
const placement=(x,y,width,height)=>({x,y,width,height,rotation:0});
async function batch(f){return f.service.createAssemblyBatch(f.p.id,{operationId:'batch-1',pageId:f.p.pages[0].id,listDigest:f.d.digest,confirmation:{productionReview:fixtureProductionReview(f.d)},members:[{componentId:'C01',approvalId:f.a.id,maxCalls:1}]});}
function layout(f,b){return {batchId:b.id,sourceReferenceId:f.ref.id,sourceSha256:f.ref.sha256,evidence:'人工观察完整参考后登记布局',images:[],texts:b.texts.map((text,i)=>({textRef:text.textRef,placement:placement(50,25+i*40,200,30),style,z:i+1,evidence:'人工确认文字框'}))};}

test('装配方案把独立文字效果带入文字层，保存重开不烘焙图片',async t=>{
 const f=await fixture(t),b=await batch(f),input=layout(f,b),effects={fontWeight:900,gradient:{startColor:'#fff6c6',endColor:'#ffd15b',angle:180},stroke:{width:6,color:'#6b2c0b'},shadow:{offsetX:2,offsetY:3,blur:0,color:'#482008'}};
 input.texts[0].style={...style,...effects};
 const plan=await f.service.planAssembly(f.p.id,input),result=await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'effects'});
 assert.deepEqual(result.project.pages[0].instances[0].style,{...style,...effects});assert.equal(result.project.pages[0].instances[0].type,'text');assert.equal(result.project.versions.length,0);
 await f.service.save(f.p.id);const reopened=await f.service.open(f.p.id);assert.deepEqual(reopened.pages[0].instances[0].style,{...style,...effects});
});

test('同文案的独立文字按稳定归属原子装配，缺图准确保留；重放和重开不重复创建',async t=>{
 const f=await fixture(t),b=await batch(f);assert.equal(b.texts.length,2);assert.notEqual(b.texts[0].textRef,b.texts[1].textRef);
 const plan=await f.service.planAssembly(f.p.id,layout(f,b));
 const result=await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'assemble-1'});
 assert.equal(result.project.pages[0].instances.length,2);assert.deepEqual(result.state.missing,['C01']);assert.equal(result.state.status,'partial');assert.equal(result.state.layout.status,'pending');
 assert.deepEqual(result.project.pages[0].instances.map(n=>[n.content,n.x,n.y]),[['领取',50,25],['领取',50,65]]);
 await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'assemble-1'});assert.equal(f.service.current(f.p.id).pages[0].instances.length,2);
 await f.service.undo(f.p.id);assert.equal(f.service.current(f.p.id).pages[0].instances.length,0);
 await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'assemble-1'});assert.equal(f.service.current(f.p.id).pages[0].instances.length,0);
 await f.service.redo(f.p.id);await f.service.save(f.p.id);await f.service.open(f.p.id);
 assert.equal(f.service.assemblyState(f.p.id,b.id).texts.every(n=>n.status==='placed'),true);
 assert.equal(f.service.current(f.p.id).pages[0].instances.length,2);
});
import { createComponentGeneration } from '../../src/editor/component-generation.js';
async function qualified(f){
 const gen=createComponentGeneration(f.service,{adapter:async request=>{assert.equal(request.operation,'delivery');return {path:f.ref.path,sha256:f.ref.sha256,info:{controlled:true}};}});
 const record={requestId:'qualified-original',text:'制作已批准件',...await gen.hooks.prepareRequest({requestId:'qualified-original',text:'制作已批准件',context:{projectId:f.p.id,pageId:f.p.pages[0].id,approvalId:f.a.id,componentId:'C01',maxCalls:1}})};
 return gen.hooks.completeRequest(record,{result:{taskId:record.context.id},source:{host:'controlled',interface:'test',responseId:'delivery'}});
}

test('相同成果的重复收尾保留人工文字的重做，下一次撤销仍对应真实画布修改',async t=>{
 const f=await fixture(t),q=await qualified(f),b=await batch(f),input=layout(f,b);
 input.images=[{componentId:'C01',instanceId:q.binding.instanceId,versionId:q.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:placement(0,0,500,250),z:0,evidence:'关联原合格素材并保留当前显示框'}];
 const plan=await f.service.planAssembly(f.p.id,input);
 await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'first-closeout'});
 const text=f.service.current(f.p.id).pages[0].instances.find(n=>n.type==='text');
 await f.service.updateText(f.p.id,text.id,{content:'人工调整后的领取'});await f.service.undo(f.p.id);
 const before=structuredClone(f.service.current(f.p.id).pages[0]);
 await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'repeat-closeout'});
 assert.deepEqual(f.service.current(f.p.id).pages[0],before);
 await f.service.redo(f.p.id);
 assert.equal(f.service.current(f.p.id).pages[0].instances.find(n=>n.id===text.id).content,'人工调整后的领取');
 await f.service.undo(f.p.id);await f.service.undo(f.p.id);
 assert.equal(f.service.current(f.p.id).pages[0].instances.filter(n=>n.type==='text').length,0);
 assert.deepEqual(await f.service.asset(f.p.id,q.binding.versionId),f.png);
});

test('整屏通过后原PNG失效仍保留历史审核，当前缺件投影不能继续显示布局合格',async t=>{
 const f=await fixture(t),q=await qualified(f),b=await batch(f),input=layout(f,b);
 input.images=[{componentId:'C01',instanceId:q.binding.instanceId,versionId:q.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:placement(0,0,500,250),z:0,evidence:'明确关联原合格素材'}];
 const plan=await f.service.planAssembly(f.p.id,input);
 const applied=await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'reviewed-closeout'});
 await f.service.reviewAssembly(f.p.id,{batchId:b.id,pageDigest:applied.state.pageDigest,status:'pass',reviewer:'受控整屏观察',evidence:'完整底板与两条独立文字已实际对照'});
 assert.equal(f.service.assemblyState(f.p.id,b.id).status,'complete');
 const image=join(f.service.directory(f.p.id),'assets',q.binding.versionId+'.png');await rename(image,image+'.unavailable');
 const result=await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'verify-missing-original'});
 assert.deepEqual(result.state.missing,['C01']);assert.equal(result.state.status,'partial');
 assert.equal(result.state.layout.status,'pending');assert.equal(result.state.layout.review.status,'pass');
 assert.equal(result.state.closeout.status,'not_started');
 assert.equal(result.project.pages[0].instances.filter(n=>n.type==='text').length,2);
});

test('新装配缺少结构化审阅时不能整页合格，真实历史装配仍能恢复原审核',async t=>{
 const f=await fixture(t),q=await qualified(f),b=await f.service.createAssemblyBatch(f.p.id,{operationId:'unreviewed-new',pageId:f.p.pages[0].id,listDigest:f.d.digest,productionReviewRequired:false,members:[{componentId:'C01',approvalId:f.a.id,maxCalls:1}]});
 const input=layout(f,b);input.images=[{componentId:'C01',instanceId:q.binding.instanceId,versionId:q.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:placement(50,25,200,100),z:-1,placeExisting:true,evidence:'确定性夹具完整底板'}];
 const plan=await f.service.planAssembly(f.p.id,input),applied=await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'new-unreviewed-apply'}),review={batchId:b.id,pageDigest:applied.state.pageDigest,status:'pass',reviewer:'独立确定性夹具对照者',evidence:'对照全部图片与独立文字'};
 await assert.rejects(f.service.reviewAssembly(f.p.id,review),/保留要求.*尚未满足.*结构化制作范围审阅/);assert.equal(f.service.assemblyState(f.p.id,b.id).status,'awaiting_layout_review');
 // 构造升级前已保存的历史记录，兼容性取决于持久记录而不是请求字段。
 const historical=f.service.current(f.p.id).sceneAssembly.batches[0];delete historical.productionReviewRequired;await f.service.save(f.p.id);await f.service.open(f.p.id);
 await f.service.reviewAssembly(f.p.id,review);assert.equal(f.service.assemblyState(f.p.id,b.id).status,'complete');
});
test('合格原图按明确几何入底层，关联人工文字并保留其他图层；布局审核绑定当前画布',async t=>{
 const f=await fixture(t),q=await qualified(f);
 await f.service.importPng(f.p.id,{name:'手工装饰',bytes:f.png});
 const manualImage=structuredClone(f.service.current(f.p.id).pages[0].instances[1]);
 await f.service.addText(f.p.id,{name:'手工文案',content:'领取'});const text=structuredClone(f.service.current(f.p.id).pages[0].instances[2]);
 const b=await batch(f),input=layout(f,b);input.images=[{componentId:'C01',instanceId:q.binding.instanceId,versionId:q.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:placement(50,25,200,100),z:-1,placeExisting:true,evidence:'已检查交付主体与参考框对应，人工确认显示框'}];
 input.texts[0].instanceId=text.id;
 const plan=await f.service.planAssembly(f.p.id,input),applied=await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'full'});
 assert.equal(applied.project.pages[0].instances[0].id,q.binding.instanceId);
 assert.deepEqual(applied.project.pages[0].instances.find(n=>n.id===manualImage.id),manualImage);
 assert.deepEqual(applied.project.pages[0].instances.find(n=>n.id===text.id),text);
 const placed=applied.project.pages[0].instances[0];assert.deepEqual([placed.x,placed.y,placed.width,placed.height],[50,25,200,100]);
 assert.deepEqual(await f.service.asset(f.p.id,q.binding.versionId),f.png);
 assert.equal(applied.state.status,'awaiting_layout_review');
 await f.service.reviewAssembly(f.p.id,{batchId:b.id,pageDigest:applied.state.pageDigest,status:'pass',reviewer:'受控布局观察',evidence:'核对完整层级、比例与普通文字归属'});
 assert.equal(f.service.assemblyState(f.p.id,b.id).status,'complete');
 await f.service.transform(f.p.id,placed.id,{x:70});assert.equal(f.service.assemblyState(f.p.id,b.id).layout.status,'pending');
 await f.service.undo(f.p.id);await f.service.undo(f.p.id);assert.equal(f.service.current(f.p.id).pages[0].instances.length,3);
});
test('方案冻结后人工编辑受到保护，错误源和无效布局原子拒绝',async t=>{
 const f=await fixture(t),q=await qualified(f),b=await batch(f),input=layout(f,b);
 input.images=[{componentId:'C01',instanceId:q.binding.instanceId,versionId:q.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:placement(50,25,200,100),z:0,placeExisting:true,evidence:'人工核对交付对应'}];
 await assert.rejects(f.service.planAssembly(f.p.id,{...input,sourceSha256:'wrong'}),/冻结视觉依据/);
 const plan=await f.service.planAssembly(f.p.id,input);await f.service.transform(f.p.id,q.binding.instanceId,{x:33});
 await assert.rejects(f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'late'}),/变化/);
 assert.equal(f.service.current(f.p.id).pages[0].instances.length,1);assert.equal(f.service.current(f.p.id).pages[0].instances[0].x,33);
 await f.service.undo(f.p.id);await assert.rejects(f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'same-value-late'}),/变化/);
 await assert.rejects(f.service.planAssembly(f.p.id,{...input,images:[{...input.images[0],referenceBBox:[-1,0,20,20]}]}),/参考框/);
});
import { createEditorServer } from '../../src/editor/server.js';
test('HTTP批次在原请求失败后自动推进下一批准件，重放不重派且生产和缺件可分别观察',async t=>{
 const f=await fixture(t);
 // 通过公共清单修订形成两件明确范围，外部聊天仅返回确定性失败。
 const planning=createReferencePlanning(f.service),d=f.d;
 await planning.revise(f.p.id,{...d,baseDigest:d.digest,rows:[...d.rows,{id:'C02',name:'图标',description:'独立图标',outputType:'透明PNG',englishName:'icon'}]});
 const updated=planning.state(f.p.id).draft;await planning.approve(f.p.id,{digest:updated.digest,componentIds:['C01','C02'],route:'transparent-first-v3',maxCalls:2,stopCondition:'各件合格停止',actor:'user',purpose:'production'});
 const a=planning.state(f.p.id).approvals.at(-1),sent=[];
 const {server}=await startTestServer(()=>createEditorServer({root:f.service.root,service:f.service,codex:{routing:false,threadId:'00000000-0000-0000-0000-000000000001',transport:{name:'受控聊天边界',async submit(v){sent.push(v);return {reasonCode:'busy'};}}}}));
 f.beforeRemove(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)/)[1];
 const post=async(action,input)=>{const response=await fetch(`${origin}/api/projects/${f.p.id}/${action}`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(input)});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
 const created=await post('assembly-batches',{operationId:'http-batch',pageId:f.p.pages[0].id,listDigest:updated.digest,members:['C01','C02'].map(componentId=>({componentId,approvalId:a.id,maxCalls:1}))});
 f.beforeRemove(async()=>{
  await post('advance-assembly',{batchId:created.id,enabled:false});
  const binding=await(await fetch(`${origin}/api/component-codex/binding`)).json();
  for(const request of sent){const response=await fetch(`${origin}/api/component-codex/requests/${request.requestId}`,{headers:{'X-LayerScene-Session':binding.sessionToken}});assert.equal(response.status,200);await response.json();}
 });
 await post('advance-assembly',{batchId:created.id});
 for(let i=0;i<30&&!sent.length;i++)await new Promise(r=>setTimeout(r,5));assert.equal(sent.length,1);
 const callback=await fetch(sent[0].callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${sent[0].callback.token}`},body:JSON.stringify({requestId:sent[0].requestId,targetThreadId:sent[0].targetThreadId,status:'failed',error:'受控聊天拒绝本件'})});assert.equal(callback.status,200);
 for(let i=0;i<250&&sent.length<2;i++)await new Promise(r=>setTimeout(r,20));assert.equal(sent.length,2);assert.equal(sent[1].context.componentId,'C02');
 await post('advance-assembly',{batchId:created.id});assert.equal(sent.length,2);
 const observed=await(await fetch(`${origin}/api/projects/${f.p.id}/assembly-state/${created.id}`,{headers:{'X-LayerScene-Token':token}})).json();assert.equal(observed.qualified,0);assert.deepEqual(observed.missing,['C01','C02']);assert.equal(observed.members[0].requestStatus,'failed');assert.notEqual(observed.status,'complete');
});
test('显式关联已采用的局部合格版本，沿用原组件归属并保留当前布局',async t=>{
 const f=await fixture(t),original=await qualified(f),instanceId=original.binding.instanceId;
 const gen=createComponentGeneration(f.service,{adapter:async()=>({path:f.ref.path,sha256:f.ref.sha256,info:{controlled:true}})});
 const proposal=await gen.proposeRevision(f.p.id,{pageId:f.p.pages[0].id,instanceId,requirements:'局部纹理修订',maxCalls:1,stopCondition:'本次合格停止'}),approval=await gen.approveRevision(f.p.id,{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控测试批准局部一件一次'});
 const request={requestId:'local-version',text:'局部纹理修订',context:{projectId:f.p.id,pageId:f.p.pages[0].id,instanceId,approvalId:approval.id,componentId:'C01',maxCalls:1}},record={...request,...await gen.hooks.prepareRequest(request)};
 const candidate=await gen.hooks.completeRequest(record,{result:{taskId:record.context.id}});await f.service.adoptCandidate(f.p.id,{candidateId:candidate.candidateId});
 await f.service.transform(f.p.id,instanceId,{x:36,y:0,width:441,height:431});const current=structuredClone(f.service.current(f.p.id).pages[0].instances[0]);
 const b=await batch(f),input=layout(f,b);input.images=[{componentId:'C01',instanceId,versionId:current.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:placement(50,25,200,100),z:0,evidence:'明确关联已采用局部版本，保留人工布局'}];
 const plan=await f.service.planAssembly(f.p.id,input),result=await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'retain-local'});
 assert.deepEqual(result.project.pages[0].instances.find(n=>n.id===instanceId),current);assert.equal(result.state.members[0].versionId,current.versionId);assert.equal(result.state.members[0].production,'qualified');assert.equal(result.project.componentGeneration.tasks.length,2);
});
import { openEditorPage as openEditorPageWithGuide } from '../../test-support/editor-page.js';
import { assertBindingRoundTrip, assertBoundWorkflowFailure, bindWorkflowChat, blockedWorkflowCapabilities } from '../../test-support/workflow-preflight.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
test('编辑器整批入口显示批准与复用预算、可采用布局并返回画布继续编辑',async t=>{
 const f=await fixture(t),q=await qualified(f),b=await batch(f),input=layout(f,b);
 input.images=[{componentId:'C01',instanceId:q.binding.instanceId,versionId:q.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:placement(0,0,500,250),z:0,evidence:'明确全图映射',placeExisting:true}];
 await f.service.planAssembly(f.p.id,input);
 const {server}=await startTestServer(()=>createEditorServer({root:f.service.root,service:f.service}));f.beforeRemove(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await openEditorPage({origin:`http://127.0.0.1:${server.address().port}`,projectId:f.p.id}),{$}=page;
 await page.click('#generation-button');assert.match($('#assembly-summary').textContent,/合格 1\/1/);assert.match($('#assembly-summary').textContent,/整屏待实际对照审核/);assert.match($('#assembly-budget').textContent,/复用 1/);
 await page.click('#assembly-apply');assert.equal(f.service.current(f.p.id).pages[0].instances.length,3);
 assert.match($('#assembly-summary').textContent,/整屏待实际对照审核/);
 await page.click('#generation-back');assert.equal($('#workflow-panel').hidden,true);
 await page.click('.instance');assert.equal($('#properties-form').hidden,false);
});

test('继续装配未绑定时保留原批次与布局观察，可打开项目与聊天再返回',async t=>{
 const f=await fixture(t),b=await batch(f),sent=[];
 const {server,origin}=await startTestServer(()=>createEditorServer({service:f.service,
  bindingOptions:{openClient:async()=>({status:'opened'})},
  codex:{routing:true,...blockedWorkflowCapabilities,transport:{async submit(e){sent.push(e);return {};}}}}));
 f.beforeRemove(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const page=await openEditorPage({origin,projectId:f.p.id}),{$}=page;t.after(()=>page.dispose());
 await page.click('#generation-button');
 const audit=$('#assembly-review-evidence');
 audit.value='先核对底板位置与独立文字';
 assert.equal($('#assembly-closeout-continue').disabled,false);
 await page.click('#assembly-closeout-continue');
 await assertBindingRoundTrip(page,'#component-generation',['#assembly-batch','#assembly-review-evidence','#assembly-closeout-continue'],{focus:'#assembly-closeout-continue'});
 assert.equal(sent.length,0);
 await bindWorkflowChat(f.service,f.p.id,'editing');
 await assertBoundWorkflowFailure(page,'#component-generation','#assembly-closeout-continue');
 assert.equal($('#assembly-batch').value,b.id);
 assert.equal(audit.value,'先核对底板位置与独立文字');
 assert.equal(f.service.current(f.p.id).sceneAssembly.batches.length,1);
 assert.equal(sent.length,0);
});
test('未明确关联的现有普通文字显示待关联，不能用相同文案推断或重复创建',async t=>{
 const f=await fixture(t);await f.service.addText(f.p.id,{name:'人工标题',content:'领取'});const before=structuredClone(f.service.current(f.p.id).pages[0].instances);
 const b=await batch(f),plan=await f.service.planAssembly(f.p.id,layout(f,b)),result=await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'unbound'});
 assert.deepEqual(result.project.pages[0].instances,before);assert.equal(result.state.texts.every(v=>v.status==='pending'),true);
});
test('原素材缺失时定位单件缺件，独立文字仍可交付且禁止整页布局合格',async t=>{
 const f=await fixture(t),q=await qualified(f),b=await batch(f),input=layout(f,b);
 input.images=[{componentId:'C01',instanceId:q.binding.instanceId,versionId:q.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:placement(0,0,500,250),z:0,evidence:'完整参考与原图核对'}];
 const plan=await f.service.planAssembly(f.p.id,input);await rm(join(f.service.directory(f.p.id),'assets',`${q.binding.versionId}.png`));
 const result=await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'missing-artifact'});
 assert.equal(result.project.pages[0].instances.filter(n=>n.type==='text').length,2);assert.deepEqual(result.state.missing,['C01']);assert.equal(result.state.members[0].production,'asset_missing');assert.equal(result.state.status,'partial');
 await assert.rejects(f.service.reviewAssembly(f.p.id,{batchId:b.id,pageDigest:result.state.pageDigest,status:'pass',reviewer:'受控',evidence:'无法确认缺件'}),/缺件/);
});
test('装配不能拆开现有图层组，拒绝后整页和撤销历史保持可用',async t=>{
 const f=await fixture(t);await f.service.addText(f.p.id,{content:'原成员甲'});await f.service.addText(f.p.id,{content:'原成员乙'});
 const ids=f.service.current(f.p.id).pages[0].instances.map(n=>n.id);await f.service.layers(f.p.id,{pageId:f.p.pages[0].id,action:'group',ids});
 const before=structuredClone(f.service.current(f.p.id).pages[0]),b=await batch(f),input=layout(f,b);input.texts=input.texts.map(m=>({...m,createNew:true}));
 const plan=await f.service.planAssembly(f.p.id,input);await assert.rejects(f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'group-integrity'}),/连续/);
 assert.deepEqual(f.service.current(f.p.id).pages[0],before);await f.service.undo(f.p.id);assert.equal(f.service.current(f.p.id).pages[0].groups?.length??0,0);
});
test('多个批次沿用同一待提交成员及分配上限，不能重复占用或借用原批准额度',async t=>{
 const f=await fixture(t),planning=createReferencePlanning(f.service);
 await planning.revise(f.p.id,{...f.d,baseDigest:f.d.digest,rows:[...f.d.rows,{id:'C02',name:'图标',description:'独立图标',outputType:'透明PNG',englishName:'icon'}]});
 const d=planning.state(f.p.id).draft;await planning.approve(f.p.id,{digest:d.digest,componentIds:['C01','C02'],route:'transparent-first-v3',maxCalls:2,stopCondition:'总上限2',actor:'user',purpose:'production'});const approvalId=planning.state(f.p.id).approvals.at(-1).id;
 const input={pageId:f.p.pages[0].id,listDigest:d.digest,members:[{componentId:'C01',approvalId,maxCalls:2}]},first=await f.service.createAssemblyBatch(f.p.id,{...input,operationId:'pending-first'}),second=await f.service.createAssemblyBatch(f.p.id,{...input,operationId:'pending-reuse'});
 assert.equal(first.members[0].requestId,second.members[0].requestId);
 await assert.rejects(f.service.createAssemblyBatch(f.p.id,{...input,operationId:'pending-borrow',members:[{componentId:'C02',approvalId,maxCalls:1}]}),/额度/);
 await assert.rejects(f.service.createAssemblyBatch(f.p.id,{...input,operationId:'pending-change',members:[{componentId:'C01',approvalId,maxCalls:1}]}),/原.*上限/);
});
test('按原任务归属找到的图片同样冻结目标，登记布局后手动调整不会被隐式关联覆盖',async t=>{
 const f=await fixture(t),q=await qualified(f),b=await batch(f),input=layout(f,b);
 input.images=[{componentId:'C01',referenceBBox:[0,0,f.ref.width,f.ref.height],placement:placement(50,25,200,100),z:0,placeExisting:true,evidence:'按原交付归属登记显示框'}];
 const plan=await f.service.planAssembly(f.p.id,input);await f.service.transform(f.p.id,q.binding.instanceId,{x:99});
 await assert.rejects(f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'implicit-late'}),/变化/);assert.equal(f.service.current(f.p.id).pages[0].instances[0].x,99);
});
test('不同普通文字条目不能显式关联同一实例；相同文案仍可明确关联各自人工实例',async t=>{
 const f=await fixture(t);await f.service.addText(f.p.id,{name:'人工文案甲',content:'领取'});await f.service.addText(f.p.id,{name:'人工文案乙',content:'领取'});
 const ids=f.service.current(f.p.id).pages[0].instances.map(n=>n.id),b=await batch(f),input=layout(f,b);input.texts=input.texts.map(m=>({...m,instanceId:ids[0]}));
 const before=structuredClone(f.service.current(f.p.id));
 await assert.rejects(f.service.planAssembly(f.p.id,input),/不同普通文字.*独立/);assert.deepEqual(f.service.current(f.p.id),before);
 await f.service.updateText(f.p.id,ids[0],{content:'手工微调后的领取'});
 const valid={...input,texts:input.texts.map((m,i)=>({...m,instanceId:ids[i]}))},plan=await f.service.planAssembly(f.p.id,valid),result=await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:plan.digest,operationId:'distinct-texts'});
 assert.deepEqual(result.state.texts.map(m=>[m.instanceId,m.status]),[[ids[0],'placed'],[ids[1],'placed']]);assert.equal(result.project.pages[0].instances[0].content,'手工微调后的领取');assert.equal(result.project.pages[0].instances.length,2);
});
import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
async function legacyTextAssociations(t,{applied=false}={}){
 const f=await fixture(t),q=await qualified(f);await f.service.addText(f.p.id,{content:'领取'});await f.service.addText(f.p.id,{content:'领取'});
 const ids=f.service.current(f.p.id).pages[0].instances.filter(n=>n.type==='text').map(n=>n.id),b=await batch(f),input=layout(f,b);
 input.images=[{componentId:'C01',instanceId:q.binding.instanceId,versionId:q.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:placement(0,0,500,250),z:0,evidence:'受控完整参考'}];input.texts=input.texts.map((m,i)=>({...m,instanceId:ids[i]}));
 const plan=await f.service.planAssembly(f.p.id,input);
 // 旧持久化工程输入：旧版曾允许两条文字归属同一实例。
 const saved=await f.service.save(f.p.id),stored=saved.sceneAssembly.batches.find(v=>v.id===b.id),old=stored.plans.find(v=>v.digest===plan.digest);
 old.texts[1]={...old.texts[1],instanceId:ids[0],targetSnapshot:structuredClone(old.texts[0].targetSnapshot),targetVersion:old.texts[0].targetVersion};
 const {digest,...body}=old;old.digest=createHash('sha256').update(JSON.stringify(body)).digest('hex');
 if(applied){stored.textBindings=Object.fromEntries(b.texts.map(m=>[m.textRef,ids[0]]));stored.imageBindings={C01:q.binding.instanceId};stored.imageVersions={C01:q.binding.versionId};stored.appliedPlanDigest=old.digest;stored.review={status:'pass',pageDigest:createHash('sha256').update(JSON.stringify(saved.pages[0])).digest('hex'),planDigest:old.digest,reviewer:'旧工程审核',evidence:'旧工程布局记录'};}
 await writeFile(join(f.service.directory(f.p.id),'project.json'),JSON.stringify(saved));await f.service.open(f.p.id);return {...f,b,ids,old};
}
test('旧持久化布局在应用时重新校验独立文字归属，拒绝后现有图层与生产记录不变',async t=>{
 const f=await legacyTextAssociations(t),before=structuredClone(f.service.current(f.p.id));
 await assert.rejects(f.service.applyAssembly(f.p.id,{batchId:f.b.id,planDigest:f.old.digest,operationId:'legacy-duplicate'}),/不同普通文字.*独立/);
 assert.deepEqual(f.service.current(f.p.id),before);
});
test('旧工程已保存的文字关联冲突不能显示全部就绪或通过布局审核',async t=>{
 const f=await legacyTextAssociations(t,{applied:true}),before=structuredClone(f.service.current(f.p.id)),observed=f.service.assemblyState(f.p.id,f.b.id);
 assert.deepEqual(observed.texts.map(m=>m.status),['conflict','conflict']);assert.equal(observed.status,'partial');assert.equal(observed.layout.status,'pending');
 await assert.rejects(f.service.reviewAssembly(f.p.id,{batchId:f.b.id,pageDigest:observed.pageDigest,status:'pass',reviewer:'受控完整布局',evidence:'两条文字错误使用同一实例'}),/文字关联冲突/);assert.deepEqual(f.service.current(f.p.id),before);
});
test('跨方案登记合并已有文字归属；HTTP拒绝汇聚且允许明确交换两个独立实例',async t=>{
 const f=await fixture(t);await f.service.addText(f.p.id,{content:'领取'});await f.service.addText(f.p.id,{content:'领取'});
 const ids=f.service.current(f.p.id).pages[0].instances.map(n=>n.id),b=await batch(f),input=layout(f,b),first=await f.service.planAssembly(f.p.id,{...input,texts:[{...input.texts[0],instanceId:ids[0]}]});
 await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:first.digest,operationId:'associate-first'});
 const {server}=await startTestServer(()=>createEditorServer({root:f.service.root,service:f.service}));f.beforeRemove(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const origin=`http://127.0.0.1:${server.address().port}`,html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)/)[1],before=structuredClone(f.service.current(f.p.id));
 const response=await fetch(`${origin}/api/projects/${f.p.id}/assembly-plan`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify({...input,texts:[{...input.texts[1],instanceId:ids[0]}]})});
 assert.equal(response.status,409);assert.match((await response.json()).error,/不同普通文字.*独立/);assert.deepEqual(f.service.current(f.p.id),before);
 const swapped=await f.service.planAssembly(f.p.id,{...input,texts:input.texts.map((m,i)=>({...m,instanceId:ids[1-i]}))}),applied=await f.service.applyAssembly(f.p.id,{batchId:b.id,planDigest:swapped.digest,operationId:'associate-swap'});
 assert.deepEqual(applied.state.texts.map(m=>m.instanceId),[ids[1],ids[0]]);assert.equal(applied.project.pages[0].instances.length,2);
});

async function crossBatchFixture(t,{linkTexts=true}={}){
 const f=await fixture(t),planning=createReferencePlanning(f.service);
 await planning.revise(f.p.id,{...f.d,baseDigest:f.d.digest,rows:[...f.d.rows,{id:'C02',name:'实心框',description:'完整实心框，排除普通文字',outputType:'透明PNG',englishName:'frame'}]});
 const d=planning.state(f.p.id).draft;await planning.approve(f.p.id,{digest:d.digest,componentIds:['C01','C02'],route:'transparent-first-v3',maxCalls:2,stopCondition:'每件各一次，合格停止',actor:'user',purpose:'production'});
 const secondApproval=planning.state(f.p.id).approvals.at(-1),button=await qualified({...f,a:secondApproval});
 const {server,origin}=await startTestServer(()=>createEditorServer({service:f.service}));f.beforeRemove(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)/)[1],base=`${origin}/api/projects/${f.p.id}`;
 const post=async(action,input,expectedStatus=200)=>{const response=await fetch(`${base}/${action}`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(input)});const value=await response.json();assert.equal(response.status,expectedStatus,JSON.stringify(value));return value;};
 const first=await post('assembly-batches',{operationId:'high-first',pageId:f.p.pages[0].id,listDigest:d.digest,members:[{componentId:'C01',approvalId:secondApproval.id,maxCalls:1}]}),firstInput=layout(f,first);
 firstInput.images=[{componentId:'C01',instanceId:button.binding.instanceId,versionId:button.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:placement(60,80,150,60),placeExisting:true,z:3,evidence:'受控交付主体独立显示框与全页层级'}];firstInput.texts=firstInput.texts.map(m=>({...m,z:4}));
 const firstPlan=await post('assembly-plan',firstInput),firstResult=await post('apply-assembly',{batchId:first.id,planDigest:firstPlan.digest,operationId:'high-first-apply'});
 const firstPage=firstResult.project.pages[0],textIds=firstPage.instances.filter(n=>n.type==='text').map(n=>n.id);
 const generation=createComponentGeneration(f.service,{adapter:async()=>({path:f.ref.path,sha256:f.ref.sha256,info:{controlled:true}})}),request={requestId:'frame-second',text:'第二批实心框',context:{projectId:f.p.id,pageId:f.p.pages[0].id,approvalId:secondApproval.id,componentId:'C02',maxCalls:1}},record={...request,...await generation.hooks.prepareRequest(request)};
 const frame=await generation.hooks.completeRequest(record,{result:{taskId:record.context.id}});
 const second=await post('assembly-batches',{operationId:'low-second',pageId:f.p.pages[0].id,listDigest:d.digest,members:[{componentId:'C02',approvalId:secondApproval.id,maxCalls:1}]}),secondInput=layout(f,second);
 secondInput.images=[{componentId:'C02',instanceId:frame.binding.instanceId,versionId:frame.binding.versionId,referenceBBox:[0,0,f.ref.width,f.ref.height],placement:placement(20,30,300,170),placeExisting:true,z:1,evidence:'受控框在按钮下方，显示框与源框分别确认'}];secondInput.texts=linkTexts?secondInput.texts.map((m,i)=>({...m,instanceId:textIds[i],z:4})):[];
 const secondPlan=await post('assembly-plan',secondInput);
 return {...f,post,button,frame,textIds,second,secondPlan,secondInput};
}
test('跨批次装配使用全页z秩，后到低层图片位于先到高层图片与独立文字下方',async t=>{
 const {post,p,button,frame,textIds,second,secondPlan}=await crossBatchFixture(t),result=await post('apply-assembly',{batchId:second.id,planDigest:secondPlan.digest,operationId:'low-second-apply'});
 assert.deepEqual(result.project.pages[0].instances.map(n=>n.id),[frame.binding.instanceId,button.binding.instanceId,...textIds]);
 const prepared=await post('prepare-export',{pageId:p.pages[0].id,revision:result.project.revision});assert.deepEqual(prepared.layout.layers.map(n=>n.id),[frame.binding.instanceId,button.binding.instanceId,...textIds]);
 await post('save',{});const reopened=await post('open',{});assert.deepEqual(reopened.pages[0].instances.map(n=>n.id),[frame.binding.instanceId,button.binding.instanceId,...textIds]);
});

test('跨批次迟到装配保留等待期间人工层级，已关联对象的新层级编辑继续拒绝旧方案',async t=>{
 const {post,p,button,frame,textIds,second,secondPlan,secondInput}=await crossBatchFixture(t,{linkTexts:false});
 const manual=await post('layers',{pageId:p.pages[0].id,action:'raise',ids:[button.binding.instanceId]}),preserved=manual.pages[0].instances.filter(n=>n.id!==frame.binding.instanceId);
 assert.deepEqual(preserved.map(n=>n.id),[textIds[0],button.binding.instanceId,textIds[1]]);
 const result=await post('apply-assembly',{batchId:second.id,planDigest:secondPlan.digest,operationId:'late-low-apply'});
 assert.deepEqual(result.project.pages[0].instances.filter(n=>n.id!==frame.binding.instanceId),preserved);
 assert.equal(result.project.pages[0].instances[0].id,frame.binding.instanceId);
 const frozen=await post('assembly-plan',secondInput),edited=await post('layers',{pageId:p.pages[0].id,action:'raise',ids:[frame.binding.instanceId]});
 const rejected=await post('apply-assembly',{batchId:second.id,planDigest:frozen.digest,operationId:'stale-low-apply'},409);assert.match(rejected.error,/关联对象已变化/);
 const saved=await post('save',{});assert.deepEqual(saved.pages[0],edited.pages[0]);
});
