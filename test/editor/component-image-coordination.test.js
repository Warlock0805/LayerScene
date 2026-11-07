import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {createEditorServer} from '../../src/editor/server.js';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const specIds=['subject','geometry','appearance','details','exclusions','completion','effects'];

async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'ls-image-coordination-')),service=new ProjectService(root),envelopes=[];
 const server=createEditorServer({root,service,codex:{routing:false,componentExecution:true,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs:600000,transport:{async submit(e){envelopes.push(e);return {};}}}});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true,maxRetries:5});});
 const origin=`http://127.0.0.1:${server.address().port}`,token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,input,headers={})=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 const p=await service.create({name:'单图顺序制作协议',width:512,height:512}),planning=createReferencePlanning(service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(p.id,{pageId:p.pages[0].id,name:'源图.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references.at(-1);
 const {context}=await planning.hooks.prepareRequest({requestId:'analysis',text:'受控外部分析',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'普通底板',description:'完整独立普通底板',outputType:'透明PNG',englishName:'plate'},{id:'C02',name:'关闭按钮',description:'独立关闭按钮',outputType:'透明PNG',englishName:'close'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
 const d=planning.state(p.id).draft;
 await planning.approve(p.id,{pageId:p.pages[0].id,digest:d.digest,componentIds:['C01','C02'],memberBudgets:[{componentId:'C01',maxCalls:1},{componentId:'C02',maxCalls:1}],route:'transparent-first-v3',maxCalls:2,stopCondition:'逐件合格即停，未知不重发',actor:'user',purpose:'production'});
 const binding=(await call('/api/component-codex/binding')).value;
 async function submit(componentId){
  const requestId='image-'+componentId,input={requestId,targetThreadId:binding.targetThreadId,text:'受控单图制作，不调用真实图片',context:{projectId:p.id,pageId:p.pages[0].id,approvalId:planning.state(p.id).approvals.at(-1).id,componentId,maxCalls:1}};
  const result=await call('/api/component-codex/requests',input,{'x-layerscene-session':binding.sessionToken});assert.equal(result.status,202,JSON.stringify(result.value));
  const e=envelopes.find(v=>v.requestId===requestId);assert.ok(e);let n=0;
  const callback=(result,status='running',extra={})=>call(`/api/component-codex/callback/${requestId}`,{requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:'Bearer '+e.callback.token});
  const claim=(executorId='image-owner',extra={})=>callback({operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:executorId},evidence:'受控图片级协调者真实委派返回'},...extra});
  const op=(operation,args={},extra={})=>callback({taskId:e.context.id,operationId:'op-'+componentId+'-'+(++n),operation,arguments:args,coordinatorThreadId:e.targetThreadId,executorId:'image-owner',imageCoordinationId:e.context.imageCoordinationId,...extra});
  return {e,callback,claim,op,start:()=>callback({operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:'image-owner',imageCoordinationId:e.context.imageCoordinationId,evidence:'受控图片级协调者开始本图顺序成员'})};
 }
 async function prepare(a){
  assert.equal((await a.claim()).status,200);assert.equal((await a.start()).status,200);
  const r=await a.op('reference',{box:[0,0,80,80]});assert.equal(r.status,200,JSON.stringify(r.value));
  const identity={...r.value.application.authority,observation:{status:'observed',location:'受控外部观察独立主体',reference_sha256:r.value.application.authority.reference_sha256},visual_spec:Object.fromEntries(specIds.map(id=>[id,id==='exclusions'?'排除普通文字和相邻组件':'受控夹具独立主体完整结构外观'])),effects_kind:'none'};
  const initialized=await a.op('initialize',{identity,fallback:{background:'black',reason:'受控浅色主体边缘在黑底清晰'}});assert.equal(initialized.status,200,JSON.stringify(initialized.value));
  const advanced=await a.op('advance',{ready:{executor:'image-owner',storage_verified:true}});assert.equal(advanced.status,200,JSON.stringify(advanced.value));assert.equal(advanced.value.application.dispatchGranted,true);
  return {work:advanced.value.application.work,identitySha256:initialized.value.application.authority.identity_sha256};
 }
 async function save(a,work){const raw={image_url:`data:image/png;base64,${png.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));return a.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(raw)),expected_image_sha256:sha(png),forwarded:true});}
 async function review(a,prepared){return a.op('commit-reviewed',{component_id:'C01',phase:prepared.work.phase,attempt_id:prepared.work.attempt_id,review_note:{schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'受控外部观察夹具，非真实视觉验收',candidate_sha256:sha(png),identity_sha256:prepared.identitySha256,checks:Object.fromEntries(specIds.map(id=>[id,{status:'pass',observed:'受控夹具符合本项独立预期'}])),transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(id=>[id,{status:'pass',observed:'受控原尺寸深浅底与边缘夹具'}]))},output:{mode:'透明PNG',status:'pass',details:'受控输出，不代表模型质量'}}});}
 const complete=a=>a.callback({taskId:a.e.context.id,coordinatorThreadId:a.e.targetThreadId,executorId:'image-owner',imageCoordinationId:a.e.context.imageCoordinationId},'completed',{response:'受控原合格交付',source:{host:'local',interface:'controlled-test',responseId:a.e.requestId}});
 return {root,p,service,call,submit,png,prepare,save,review,complete};
}

test('一张已批准源图只有一个图片级协调者，原逐件映射与顺序在公开服务保持',async t=>{
 const f=await fixture(t),a=await f.submit('C01'),b=await f.submit('C02');
 assert.equal(a.e.executionContract.protocol,'component-image-coordination-v1');
 assert.equal(a.e.context.imageCoordinationId,b.e.context.imageCoordinationId);
 const image=(await f.call(`/api/projects/${f.p.id}/image-coordination/${a.e.context.imageCoordinationId}`)).value;
 assert.deepEqual(image.members.map(m=>[m.componentId,m.internalComponentId,m.maxCalls]),[['C01','C01',1],['C02','C01',1]]);
 assert.equal(image.source.sha256,a.e.context.source.sha256);assert.equal(image.confirmation.approval.id,a.e.context.approval.id);
 assert.equal((await b.claim()).status,409,'尚未处理本图第一件时不能越过原队列');
 assert.equal((await a.claim()).value.application.executionGranted,true);
 assert.equal((await a.start()).status,200);
 assert.equal((await b.claim('different-owner')).status,409,'同图不能由新的逐件执行者接管');
 assert.equal((await a.op('reference',{box:[0,0,80,80]},{executorId:'different-owner'})).status,409);
 const reference=await a.op('reference',{box:[0,0,80,80]});assert.equal(reference.status,200,JSON.stringify(reference.value));
 const current=(await f.call(`/api/projects/${f.p.id}/image-coordination/${a.e.context.imageCoordinationId}`)).value;
 assert.equal(current.owner.executorId,'image-owner');assert.equal(current.members[1].status,'queued');
 assert.equal(current.dispatchGranted,false);assert.equal(current.remainingCalls,undefined,'图片任务只引用原逐件账本，不建立第二预算');
 assert.equal((await a.claim()).value.application.executionGranted,false);
 const packageBytes=await readFile(current.taskPackage.path);assert.equal(JSON.parse(packageBytes).members[1].requestId,b.e.requestId);
});

test('同图唯一协调者保存与审核原direct，完成原件后顺序接续下一件且重复提交不重复入库',async t=>{
 const f=await fixture(t),a=await f.submit('C01'),b=await f.submit('C02'),prepared=await f.prepare(a);
 assert.equal(prepared.work.phase,'direct');assert.equal((await f.complete(a)).status,409,'未保存审核不能以执行者结束代替合格');
 assert.equal((await f.save(a,prepared.work)).value.application.status,'saved_pending_review');
 assert.equal((await b.claim()).status,409,'候选已保存但未审核仍阻止本图下一件');
 assert.equal((await f.review(a,prepared)).value.application.status,'delivered');
 const completed=await f.complete(a);assert.equal(completed.status,200,JSON.stringify(completed.value));
 assert.equal((await f.complete(a)).status,200);
 const next=await f.prepare(b);assert.equal(next.work.phase,'direct');assert.notEqual(next.work.attempt_id,prepared.work.attempt_id);
 assert.equal((await f.call(`/api/projects/${f.p.id}`)).value.versions.length,1);
 const image=(await f.call(`/api/projects/${f.p.id}/image-coordination/${a.e.context.imageCoordinationId}`)).value;
 assert.equal(image.owner.executorId,'image-owner');assert.equal(image.members[0].qualified,true);assert.equal(image.members[1].qualified,false);
 assert.deepEqual(await f.service.asset(f.p.id,completed.value.application.binding.versionId),f.png);
 await f.save(b,next.work);await f.review(b,next);await f.complete(b);
 const closed=(await f.call(`/api/projects/${f.p.id}/image-coordination/${a.e.context.imageCoordinationId}`)).value;
 assert.equal(closed.receipt.allQualified,true);assert.equal(closed.receipt.qualifiedCount,2);assert.deepEqual(closed.receipt.missing,[]);
 await f.complete(b);
 assert.equal((await f.call(`/api/projects/${f.p.id}/image-coordination/${a.e.context.imageCoordinationId}`)).value.receipt.id,closed.receipt.id);
 assert.equal((await f.call(`/api/projects/${f.p.id}`)).value.versions.length,2);
});

test('原返回保存阻塞与未知分别保留attempt，不放行下一件或重发，补存同一返回后继续实际审核',async t=>{
 const f=await fixture(t),a=await f.submit('C01'),b=await f.submit('C02'),prepared=await f.prepare(a),work=prepared.work;
 const blocked=await a.op('return-blocked',{attempt_id:work.attempt_id,phase:work.phase,code:'blocked_save_failed',evidence:'受控外部返回仍保留在当前上下文，保存通道临时失败'});
 assert.equal(blocked.status,200,JSON.stringify(blocked.value));assert.equal(blocked.value.application.status,'blocked_save_failed');
 assert.equal((await a.op('advance',{ready:{executor:'image-owner',storage_verified:true}})).status,409);
 assert.equal((await b.claim()).status,409);
 const unknown=await a.callback(undefined,'unknown',{error:'受控外部调用归属仍待核对'});assert.equal(unknown.status,200);
 const state=(await f.call(`/api/projects/${f.p.id}/image-coordination/${a.e.context.imageCoordinationId}`)).value;
 assert.equal(state.members[0].status,'unknown');assert.equal(state.members[0].returnBlock.code,'blocked_save_failed');
 assert.equal((await f.save(a,work)).value.application.status,'saved_pending_review');
 assert.equal((await f.review(a,prepared)).value.application.status,'delivered');assert.equal((await f.complete(a)).status,200);
 assert.equal((await b.claim()).value.application.executionGranted,true);
});

test('图片任务绑定完整整批确认原文件，核对本图修订与冻结成员且持锁后保留原回执',async t=>{
 const f=await fixture(t),a=await f.submit('C01'),listingPath=join(f.root,'本图(组件列表).md'),otherListing=join(f.root,'后继图(组件列表).md');
 const bytes=await readFile(a.e.context.listing);await writeFile(listingPath,bytes);await writeFile(otherListing,bytes);
 const entries=[{component_list_path:listingPath,component_list_sha256:sha(bytes),revision:1},{component_list_path:otherListing,component_list_sha256:sha(bytes),revision:1}],unsigned={actor:'user',batch_scope_sha256:sha(JSON.stringify(entries)),batch_size:2,confirmation_id:'controlled-full-batch',confirmed_at:1794000000,entries,evidence_ref:'受控整批确认',output_policy:'transparent-first-v3',version:2};
 const path=join(f.root,'完整批次确认.json'),receipt={...unsigned,receipt_sha256:sha(JSON.stringify(unsigned))};await writeFile(path,JSON.stringify(receipt));
 const input={imageCoordinationId:a.e.context.imageCoordinationId,confirmation:{path,sha256:sha(JSON.stringify(receipt)),listingPath,revision:1}};
 assert.equal((await f.call(`/api/projects/${f.p.id}/image-coordination/confirmation`,{...input,confirmation:{...input.confirmation,sha256:'0'.repeat(64)}})).status,409);
 const saved=await f.call(`/api/projects/${f.p.id}/image-coordination/confirmation`,input);assert.equal(saved.status,200,JSON.stringify(saved.value));
 assert.equal(saved.value.confirmation.fullBatch.confirmationId,'controlled-full-batch');assert.equal(JSON.parse(await readFile(saved.value.confirmation.fullBatch.path,'utf8')).entries.length,2);
 assert.equal((await a.claim()).value.application.executionGranted,true);
 assert.equal((await f.call(`/api/projects/${f.p.id}/image-coordination/confirmation`,input)).status,200,'相同冻结确认重传保持幂等');
 await writeFile(otherListing,'独立后继图修订');assert.equal((await a.start()).status,200,'其他成员修订不拖停当前图');
 await writeFile(listingPath,'本图清单被改动');assert.equal((await a.op('reference',{box:[0,0,80,80]})).status,409);
});

test('direct实际质量失败达到本件一次上限后保留缺件，原owner可继续同图下一件并回传局部交付',async t=>{
 const f=await fixture(t),a=await f.submit('C01'),b=await f.submit('C02'),prepared=await f.prepare(a),work=prepared.work;
 await f.save(a,work);
 const rejected=await a.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,candidate_sha256:sha(f.png),reason:'受控内容检查发现关键边框缺失',review:{content_status:'fail',details:'受控失败夹具，不代表真实图片质量'}});
 assert.equal(rejected.value.application.status,'rejected_content');assert.equal((await b.claim()).status,409,'质量失败尚未提交原停止状态前不能越过');
 const ended=await a.op('advance',{ready:{executor:'image-owner',storage_verified:true}});assert.equal(ended.value.application.dispatchGranted,false);assert.equal(ended.value.application.status,'budget_exhausted',JSON.stringify(ended.value));
 assert.equal((await f.complete(a)).status,409,'明确缺件不伪装合格完成');
 const second=await f.prepare(b);await f.save(b,second.work);await f.review(b,second);await f.complete(b);
 const image=(await f.call(`/api/projects/${f.p.id}/image-coordination/${a.e.context.imageCoordinationId}`)).value;
 assert.equal(image.receipt.workflowEnded,true);assert.equal(image.receipt.allQualified,false);assert.equal(image.receipt.qualifiedCount,1);assert.deepEqual(image.receipt.missing,['C01']);assert.equal(image.receipt.members[0].status,'budget_exhausted');
 assert.equal((await f.call(`/api/projects/${f.p.id}`)).value.versions.length,1);
});
