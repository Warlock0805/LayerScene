import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {ProjectService} from '../../src/editor/project-service.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const specIds=['subject','geometry','appearance','details','exclusions','completion','effects'];

async function fixture(t,{maxCalls=1,single=false}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-image-coordination-')),service=new ProjectService(root),envelopes=[];
 const server=createEditorServer({root,service,codex:{routing:false,componentExecution:true,executionScheduling:true,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs:600000,transport:{async submit(e){envelopes.push(e);return {};}}}});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true,maxRetries:5});});
 const origin=`http://127.0.0.1:${server.address().port}`,token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,input,headers={})=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 const p=await service.create({name:'单图顺序制作协议',width:512,height:512}),planning=createReferencePlanning(service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(p.id,{pageId:p.pages[0].id,name:'源图.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references.at(-1);
 const {context}=await planning.hooks.prepareRequest({requestId:'analysis',text:'受控外部分析',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'普通底板',description:'完整独立普通底板',outputType:'透明PNG',englishName:'plate'},{id:'C02',name:'关闭按钮',description:'独立关闭按钮',outputType:'透明PNG',englishName:'close'}].filter(row=>!single||row.id==='C01'),ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
 const d=planning.state(p.id).draft;
 await planning.approve(p.id,{pageId:p.pages[0].id,digest:d.digest,componentIds:single?['C01']:['C01','C02'],memberBudgets:[{componentId:'C01',maxCalls},{componentId:'C02',maxCalls}].filter(m=>!single||m.componentId==='C01'),route:'transparent-first-v3',maxCalls:(single?1:2)*maxCalls,stopCondition:'逐件合格即停，未知不重发',actor:'user',purpose:'production'});
 const binding=(await call('/api/component-codex/binding')).value;
 async function submit(componentId,{pageId=p.pages[0].id,approvalId=planning.state(p.id).approvals[0].id,owner='image-owner',suffix=''}={}){
  const requestId='image-'+componentId+suffix,input={requestId,targetThreadId:binding.targetThreadId,text:'受控单图制作，不调用真实图片',context:{projectId:p.id,pageId,approvalId,componentId,maxCalls}};
  const result=await call('/api/component-codex/requests',input,{'x-layerscene-session':binding.sessionToken});assert.equal(result.status,202,JSON.stringify(result.value));
  const e=envelopes.find(v=>v.requestId===requestId);assert.ok(e);let n=0;
  const callback=(result,status='running',extra={})=>call(`/api/component-codex/callback/${requestId}`,{requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:'Bearer '+e.callback.token});
  const claim=(executorId=owner,extra={})=>callback({operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:executorId},evidence:'受控图片级协调者真实委派返回'},...extra});
  const op=(operation,args={},extra={})=>callback({taskId:e.context.id,operationId:'op-'+componentId+suffix+'-'+(++n),operation,arguments:args,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId,...extra});
  return {e,callback,claim,op,owner,start:()=>callback({operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId,evidence:'受控图片级协调者开始本图顺序成员'})};
 }
 async function prepare(a,{dispatch=true}={}){
  assert.equal((await a.claim()).status,200);assert.equal((await a.start()).status,200);
  const r=await a.op('reference',{box:[0,0,80,80]});assert.equal(r.status,200,JSON.stringify(r.value));
  const identity={...r.value.application.authority,observation:{status:'observed',location:'受控外部观察独立主体',reference_sha256:r.value.application.authority.reference_sha256},visual_spec:Object.fromEntries(specIds.map(id=>[id,id==='exclusions'?'排除普通文字和相邻组件':'受控夹具独立主体完整结构外观'])),effects_kind:'none'};
  const initialized=await a.op('initialize',{identity,fallback:{background:'black',reason:'受控浅色主体边缘在黑底清晰'}});assert.equal(initialized.status,200,JSON.stringify(initialized.value));
  if(!dispatch)return {identitySha256:initialized.value.application.authority.identity_sha256};
  const advanced=await a.op('advance',{ready:{executor:'image-owner',storage_verified:true}});assert.equal(advanced.status,200,JSON.stringify(advanced.value));assert.equal(advanced.value.application.dispatchGranted,true);
  return {work:advanced.value.application.work,identitySha256:initialized.value.application.authority.identity_sha256};
 }
 async function save(a,work,pngBytes=png){const raw={image_url:`data:image/png;base64,${pngBytes.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));return a.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(raw)),expected_image_sha256:sha(pngBytes),forwarded:true});}
 async function review(a,prepared,pngBytes=png){return a.op('commit-reviewed',{component_id:'C01',phase:prepared.work.phase,attempt_id:prepared.work.attempt_id,review_note:{schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'受控外部观察夹具，非真实视觉验收',candidate_sha256:sha(pngBytes),identity_sha256:prepared.identitySha256,checks:Object.fromEntries(specIds.map(id=>[id,{status:'pass',observed:'受控夹具符合本项独立预期'}])),transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(id=>[id,{status:'pass',observed:'受控原尺寸深浅底与边缘夹具'}]))},output:{mode:prepared.work.phase==='solid'?'单图':'透明PNG',status:'pass',details:'受控输出，不代表模型质量'}}});}
 const complete=a=>a.callback({taskId:a.e.context.id,coordinatorThreadId:a.e.targetThreadId,executorId:'image-owner',imageCoordinationId:a.e.context.imageCoordinationId},'completed',{response:'受控原合格交付',source:{host:'local',interface:'controlled-test',responseId:a.e.requestId}});
 return {root,p,service,call,submit,png,prepare,save,review,complete,envelopes,origin,token};
}

test('独立历史副本保留原任务且不重复占用宿主实际容量',async t=>{
 const f=await fixture(t,{single:true}),a=await f.submit('C01'),prepared=await f.prepare(a);
 const archive=await f.service.backupProject(f.p.id),copy=await f.service.importProject({archive});
 const base=`/api/projects/${f.p.id}`,capacity=(await f.call(base+'/image-coordination/capacity')).value;
 assert.equal(capacity.occupied.length,1,'历史owner和在途快照不能占用第二个真实执行位置');
 assert.equal(capacity.occupied[0].projectId,f.p.id);
 assert.equal(capacity.intervals.filter(i=>i.kind==='component-image').length,1);
 const historical=(await f.call(`/api/projects/${copy.project.id}`)).value.componentGeneration.tasks[0];
 assert.equal(historical.inFlight,true,'原调用账本继续保留');
 assert.equal((await a.op('inspect')).status,200);
 const source=structuredClone((await f.call(base)).value),sourceFile=join(f.service.directory(f.p.id),'project.json'),sourceWrittenAt=(await stat(sourceFile)).mtimeMs;
 assert.equal((await f.call(`/api/projects/${copy.project.id}/direction-replacements`,{operationId:'copy-local-direction',intent:'replace',confirmed:true,requirements:'副本使用新的独立方向',targets:[{requestId:a.e.requestId}]})).status,200);
 assert.deepEqual((await f.call(base)).value,source,'副本的本地方向决定不能写回原工程的图片记录');
 assert.equal((await stat(sourceFile)).mtimeMs,sourceWrittenAt,'副本方向替换不重写原工程文件');
 await f.save(a,prepared.work);await f.review(a,prepared);assert.equal((await f.complete(a)).status,200);
 assert.equal((await f.call(base+'/image-coordination/capacity')).value.occupied.length,0,'原任务完成后副本历史inFlight也不转为独立调用占位');
});

test('整图替换在尚无调用许可时完成原图收尾并释放实际容量',async t=>{
 const f=await fixture(t),a=await f.submit('C01');await f.prepare(a,{dispatch:false});
 const base=`/api/projects/${f.p.id}`,input={operationId:'replace-before-first-call',intent:'replace',confirmed:true,requirements:'整图采用新方向',targets:[{imageCoordinationId:a.e.context.imageCoordinationId}]};
 assert.equal((await f.call(base+'/direction-replacements',input)).status,200);
 const image=(await f.call(base+'/image-coordination/'+a.e.context.imageCoordinationId)).value;
 assert.equal(image.receipt?.workflowEnded,true,'无在途和待审返回时，替换事务完成原图收尾');
 assert.equal(image.owner.state,'released');assert.deepEqual(image.receipt.missing,['C01','C02']);
 assert.equal(image.receipt.members[0].reservedCalls,0);
 const capacity=(await f.call(base+'/image-coordination/capacity')).value;
 assert.equal(capacity.occupied.length,0);assert.ok(capacity.intervals.find(i=>i.id===image.id).endedAt);
 assert.equal((await a.op('advance',{ready:{executor:'image-owner',storage_verified:true}})).status,409);
 assert.equal((await f.call(base+'/direction-replacements',input)).value.replayed,true);
 assert.equal((await f.call(base+'/image-coordination/'+image.id)).value.receipt.id,image.receipt.id);
});

test('整图替换保留明确暂停的已保存候选和原owner直到完成审核',async t=>{
 const f=await fixture(t,{single:true}),a=await f.submit('C01'),prepared=await f.prepare(a),base=`/api/projects/${f.p.id}`;
 await f.save(a,prepared.work);assert.equal((await a.op('pause')).status,200);
 assert.equal((await f.call(base+'/direction-replacements',{operationId:'replace-paused-candidate',intent:'replace',confirmed:true,requirements:'采用新方向并保全旧返回',targets:[{imageCoordinationId:a.e.context.imageCoordinationId}]})).status,200);
 const image=(await f.call(base+'/image-coordination/'+a.e.context.imageCoordinationId)).value;
 assert.equal(image.receipt,undefined,'暂停不会代替原候选审核');assert.equal(image.owner.state,'held');
 assert.equal((await f.call(base)).value.componentGeneration.tasks[0].paused,true);
 assert.equal((await f.call(base+'/image-coordination/capacity')).value.occupied.length,1);
});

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
 assert.equal((await a.callback(undefined,'failed',{error:'受控内容检查发现关键边框缺失；本件批准额度已用完'})).status,200);
 const second=await f.prepare(b);await f.save(b,second.work);await f.review(b,second);await f.complete(b);
 const image=(await f.call(`/api/projects/${f.p.id}/image-coordination/${a.e.context.imageCoordinationId}`)).value;
 assert.equal(image.receipt.workflowEnded,true);assert.equal(image.receipt.allQualified,false);assert.equal(image.receipt.qualifiedCount,1);assert.deepEqual(image.receipt.missing,['C01']);assert.equal(image.receipt.members[0].status,'budget_exhausted');
 assert.equal((await f.call(`/api/projects/${f.p.id}`)).value.versions.length,1);
 const recovery=(await f.call(`/api/projects/${f.p.id}/task-recovery`)).value,task=recovery.tasks.find(t=>t.requestId===a.e.requestId);
 assert.equal(task.state,'quality_failed');assert.equal(task.remainingCalls,0);assert.equal(task.nextAction,'stop_at_approved_limit');assert.equal(task.actions.continueOriginal,false);assert.match(task.reason,/关键边框缺失/);assert.match(task.result,/批准额度已用完/);
 const page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());if(page.$('#project-onboarding')&&!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');await page.click('#task-recovery-button');
 const text=n=>[n.textContent,...n.children.map(text)].join(' ');for(const area of ['#task-recovery-summaries','#task-recovery-list']){const value=text(page.$(area));assert.match(value,/质量未通过/);assert.match(value,/批准额度已用完/);assert.doesNotMatch(value,/原候选已保存，等待实际单件审核|在组件制作中审核原候选/);}
 assert.ok(page.$('#task-recovery-open-'+a.e.requestId));assert.equal(page.$('#task-recovery-continue-'+a.e.requestId),null);
 const original=await fetch(`${f.origin}/api/projects/${f.p.id}/generation-candidate/${a.e.context.id}`,{headers:{'x-layerscene-token':f.token}});assert.equal(original.status,200);assert.deepEqual(Buffer.from(await original.arrayBuffer()),f.png);
 await page.click('#task-recovery-open-'+a.e.requestId);assert.equal(page.$('#component-generation').hidden,false);await page.click('#generation-back');assert.equal(page.$('#workflow-panel').hidden,true);
});

test('同系列前图确定缺件后只阻塞实际失败依赖，合格跨图复用与独立系列继续且共享真实容量',async t=>{
 const f=await fixture(t),a=await f.submit('C01'),b=await f.submit('C02'),base=`/api/projects/${f.p.id}`,others=[];
 for(const key of ['teal2','amber','third']){
  const created=await f.call(base+'/pages',{operationId:'page-'+key,name:key,width:512,height:512}),page=created.value.pages.at(-1),planning=createReferencePlanning(f.service),uploaded=await planning.upload(f.p.id,{pageId:page.id,name:key+'.png',role:'structure',png:f.png.toString('base64')}),ref=uploaded.referencePlanning.references.at(-1),{context}=await planning.hooks.prepareRequest({requestId:'analysis-'+key,text:'受控外部实际分析',context:{projectId:f.p.id,pageId:page.id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
  await planning.hooks.completeRequest({context},{result:{projectId:f.p.id,pageId:page.id,inputDigest:context.inputDigest,rows:[{id:'C01',name:key+'独立按钮',description:key+'独立状态底板',outputType:'透明PNG',englishName:key+'-button'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});const d=planning.state(f.p.id).draft;await planning.approve(f.p.id,{pageId:page.id,digest:d.digest,componentIds:['C01'],memberBudgets:[{componentId:'C01',maxCalls:1}],route:'transparent-first-v3',maxCalls:1,stopCondition:'各件1次，合格即停，失败留缺件',actor:'user',purpose:'production'});
  others.push({key,task:await f.submit('C01',{pageId:page.id,approvalId:planning.state(f.p.id).approvals.at(-1).id,owner:'owner-'+key,suffix:'-'+key})});
 }
 const canonical=v=>JSON.stringify(v&&typeof v==='object'?Array.isArray(v)?v.map(x=>JSON.parse(canonical(x))):Object.fromEntries(Object.keys(v).sort().map(k=>[k,JSON.parse(canonical(v[k]))])):v),all=[{key:'teal',task:a},...others],members=all.map(({key,task})=>({key,pageId:task.e.context.pageId,referenceId:task.e.context.source.id,sourceSha256:task.e.context.source.sha256,listDigest:task.e.context.listDigest,listingPath:task.e.context.listing,revision:1,series:key==='teal2'?'teal':key,order:key==='teal2'?1:0,reuses:key==='teal2'?[{sourceKey:'teal',componentId:'C02',usage:'本图额外关闭按钮沿用前图合格原件，无新增行或额度'}]:[]})),entries=await Promise.all(members.map(async m=>({component_list_path:m.listingPath,component_list_sha256:sha(await readFile(m.listingPath)),revision:1}))),unsigned={actor:'user',version:2,entries,batch_size:4,batch_scope_sha256:sha(canonical(entries)),confirmation_id:'controlled-multi-image',output_policy:'transparent-first-v3',evidence_ref:'受控用户完整整批批准'},receipt={...unsigned,receipt_sha256:sha(canonical(unsigned))},path=join(f.root,'full-series.json');await writeFile(path,JSON.stringify(receipt));
 const registered=await f.call(base+'/image-coordination/batch',{confirmation:{path,sha256:sha(JSON.stringify(receipt))},members});assert.equal(registered.status,200,JSON.stringify(registered.value));assert.equal((await others[0].task.claim()).status,409);
 const prepared=await f.prepare(a);await f.save(a,prepared.work);await a.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:prepared.work.attempt_id,candidate_sha256:sha(f.png),reason:'受控关键边框缺失',review:{content_status:'fail',details:'确定质量失败'}});await a.op('advance',{ready:{executor:'image-owner',storage_verified:true}});
 const next=await f.prepare(b);await f.save(b,next.work);await f.review(b,next);await f.complete(b);
 assert.equal((await others[0].task.claim()).value.application.executionGranted,true,'前图C01失败不阻塞只依赖合格C02的后继');assert.equal((await others[0].task.start()).status,200);
 assert.equal((await others[1].task.claim()).value.application.executionGranted,true);assert.equal((await others[1].task.start()).status,200);
 assert.equal((await others[2].task.claim()).value.application.executionGranted,true);assert.equal((await others[2].task.start()).status,409,'排队创建与领取并不等于实际执行；第三图实际开始受容量门禁约束');
 const state=(await f.call(base+'/image-coordination/batches')).value;assert.equal(state.capacity.occupied.length,2);assert.equal(state.batch,undefined);assert.equal(state.batches[0].members[0].receipt.workflowEnded,true);assert.equal(state.batches[0].members[0].receipt.allQualified,false);assert.deepEqual(state.batches[0].members[0].receipt.missing,['C01']);assert.equal(state.batches[0].workflowEnded,false);assert.equal(state.capacity.intervals.filter(i=>i.kind==='component-image'&&!i.endedAt).length,2);
 const reuse=state.batches[0].members.find(m=>m.key==='teal2').reuses[0];assert.equal(reuse.qualified,true);assert.ok(reuse.versionId);assert.equal(reuse.targetPageId,others[0].task.e.context.pageId);assert.deepEqual(state.batches[0].members.find(m=>m.key==='teal2').componentIds,['C01']);
 const created=await f.call(base+'/pages',{operationId:'planning-shared-page',name:'独立设计',width:512,height:512}),page=created.value.pages.at(-1),planningBinding=(await f.call('/api/planning-codex/binding')).value,requestId='planning-shared-capacity';await f.call('/api/planning-codex/requests',{requestId,targetThreadId:planningBinding.targetThreadId,text:'受控零图片独立分析',context:{projectId:f.p.id,pageId:page.id,referenceIds:[a.e.context.source.id],visualBasis:{mode:'uploaded',referenceId:a.e.context.source.id}}},{'x-layerscene-session':planningBinding.sessionToken});const e=f.envelopes.find(v=>v.requestId===requestId);assert.ok(e);
 const waiting=await f.call(`/api/planning-codex/callback/${requestId}`,{requestId,targetThreadId:e.targetThreadId,status:'running',result:{operation:'execution-claim',executorId:'planning-owner',coordinatorThreadId:e.targetThreadId,capacity:2,evidence:'受控实际规划执行者就绪，核对共享宿主容量'}},{authorization:'Bearer '+e.callback.token});assert.equal(waiting.status,200,JSON.stringify(waiting.value));assert.equal(waiting.value.application.executionGranted,false);assert.match(waiting.value.execution.queueReason,/共享执行容量/);
 const replacement=await f.call(base+'/direction-replacements',{operationId:'replace-shared-source',intent:'replace',confirmed:true,requirements:'替换关闭按钮方向及实际复用',targets:[{requestId:b.e.requestId}]});assert.equal(replacement.status,200,JSON.stringify(replacement.value));
 assert.deepEqual(replacement.value.replacement.affected.map(m=>m.requestId).sort(),[b.e.requestId,others[0].task.e.requestId].sort(),'只传播到实际复用的后继图');
 assert.equal((await others[0].task.op('advance',{ready:{executor:'owner-teal2',storage_verified:true}})).status,409);
 assert.equal((await others[1].task.op('reference',{box:[0,0,80,80]})).status,200,'独立系列继续准备原局部');
});

test('明确替换只停止指定旧成员的新派发，原批准保留且独立成员继续',async t=>{
 const f=await fixture(t),a=await f.submit('C01'),b=await f.submit('C02'),base=`/api/projects/${f.p.id}`;
 const before=(await f.call(base)).value;
 const input={operationId:'replace-old-plate',intent:'replace',confirmed:true,requirements:'底板改为蓝色金属，替换当前底板方向',targets:[{requestId:a.e.requestId}]};
 const changed=await f.call(base+'/direction-replacements',input);
 assert.equal(changed.status,200,JSON.stringify(changed.value));
 assert.deepEqual(changed.value.replacement.affected.map(v=>v.requestId),[a.e.requestId]);
 assert.equal(changed.value.dispatchGranted,false);
 assert.equal((await a.claim()).status,409);
 const next=await b.claim();assert.equal(next.status,200,JSON.stringify(next.value));assert.equal(next.value.application.executionGranted,true,'独立成员可以越过已替换的未派发旧成员');
 assert.deepEqual((await f.call(base)).value.referencePlanning.approvals,before.referencePlanning.approvals);
 assert.equal((await f.call(base+'/direction-replacements',input)).value.replayed,true);
 await f.service.save(f.p.id);await f.service.open(f.p.id);
 assert.equal((await a.claim()).status,409,'保存重开保留替换门禁');
});

test('在途旧返回经原owner保存审核并归原版本，替换与人工编辑在保存重开和撤销后保持',async t=>{
 const f=await fixture(t),a=await f.submit('C01'),prepared=await f.prepare(a),base=`/api/projects/${f.p.id}`;
 const input={operationId:'replace-in-flight',intent:'replace',confirmed:true,requirements:'新方向采用蓝色金属底板',targets:[{requestId:a.e.requestId}]};
 assert.equal((await f.call(base+'/direction-replacements',input)).status,200);
 assert.equal((await a.op('image-started',{attempt_id:prepared.work.attempt_id,executor:'image-owner',evidence:'替换后尚未开始的调用'})).status,409);
 const edited=await f.call(base+'/text',{operationId:'manual-title',pageId:f.p.pages[0].id,content:'人工新标题',x:10,y:20,width:100,height:30});
 assert.equal(edited.status,200,JSON.stringify(edited.value));
 const canvas=(await f.call(base)).value.pages;
 assert.equal((await f.save(a,prepared.work)).value.application.status,'saved_pending_review');
 assert.equal((await f.review(a,prepared)).value.application.status,'delivered');
 const completed=await f.complete(a);assert.equal(completed.status,200,JSON.stringify(completed.value));
 assert.equal(completed.value.application.status,'delivered');
 const project=(await f.call(base)).value;assert.deepEqual(project.pages,canvas);assert.equal(project.versions.length,1);
 assert.equal(project.versions[0].generation.requestId,a.e.requestId);assert.equal(project.versions[0].generation.attemptId,prepared.work.attempt_id);
 assert.equal(project.versions[0].generation.interfaceVersionId,a.e.context.interfaceVersionId);
 assert.deepEqual(await f.service.asset(f.p.id,project.versions[0].id),f.png);
 await f.service.undo(f.p.id);await f.service.save(f.p.id);await f.service.open(f.p.id);
 assert.equal((await f.call(base+'/direction-replacements')).value.replacements[0].id,completed.value.application.project.directionReplacements.records[0].id);
 const retry=await a.op('advance',{ready:{executor:'image-owner',storage_verified:true}});assert.equal(retry.value.application?.dispatchGranted??false,false);
});

test('草稿和独立备选不提交替换，旧批准不能通过新request复制剩余额度',async t=>{
 const f=await fixture(t),a=await f.submit('C01'),base=`/api/projects/${f.p.id}`;
 for(const intent of ['draft','alternative'])assert.equal((await f.call(base+'/direction-replacements',{operationId:intent,intent,confirmed:true,requirements:'探索蓝色',targets:[{requestId:a.e.requestId}]})).status,409);
 assert.deepEqual((await f.call(base+'/direction-replacements')).value.replacements,[]);
 assert.equal((await a.claim()).value.application.executionGranted,true);
 assert.equal((await f.call(base+'/direction-replacements',{operationId:'replace-budget',intent:'replace',confirmed:true,requirements:'替换旧制作方向',targets:[{requestId:a.e.requestId}]})).status,200);
 const binding=(await f.call('/api/component-codex/binding')).value;
 const duplicate=await f.call('/api/component-codex/requests',{requestId:'new-budget-copy',targetThreadId:binding.targetThreadId,text:'复用旧额度',context:{projectId:f.p.id,pageId:f.p.pages[0].id,approvalId:a.e.context.approval.id,componentId:'C01',maxCalls:1}},{'x-layerscene-session':binding.sessionToken});
 assert.equal(duplicate.status,409,'同一旧批准的新请求不能重新消费剩余额度');
 assert.equal((await a.start()).status,409);
});

test('方向替换与实际派发竞争使用同一许可边界，返回成功后不能再消费旧direct',async t=>{
 const f=await fixture(t),a=await f.submit('C01'),base=`/api/projects/${f.p.id}`;await f.prepare(a,{dispatch:false});
 const [replaced,advanced]=await Promise.all([f.call(base+'/direction-replacements',{operationId:'replace-race',intent:'replace',confirmed:true,requirements:'替换旧底板',targets:[{requestId:a.e.requestId}]}),a.op('advance',{ready:{executor:'image-owner',storage_verified:true}})]);
 assert.equal(replaced.status,200,JSON.stringify(replaced.value));
 if(advanced.status===200){assert.equal(advanced.value.application.dispatchGranted,true);const p=(await f.call(base)).value,task=p.componentGeneration.tasks.find(t=>t.requestId===a.e.requestId);assert.ok(task.events.find(e=>e.application.work)?.at<=replaced.value.replacement.createdAt,'获准的旧许可必须先于替换生效');}
 else assert.equal(advanced.status,409,JSON.stringify(advanced.value));
 assert.equal((await a.op('advance',{ready:{executor:'image-owner',storage_verified:true}})).status,409);
 const p=(await f.call(base)).value;assert.ok(p.componentGeneration.tasks[0].events.filter(e=>e.application.work).length<=1);
});

test('替换后的旧direct质量失败保留原审核与已用预算，solid回退和重试不再派发',async t=>{
 const f=await fixture(t,{maxCalls:4}),a=await f.submit('C01'),prepared=await f.prepare(a),base=`/api/projects/${f.p.id}`;
 await f.call(base+'/direction-replacements',{operationId:'replace-before-fallback',intent:'replace',confirmed:true,requirements:'改变底板方向',targets:[{requestId:a.e.requestId}]});
 await f.save(a,prepared.work);const rejected=await a.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:prepared.work.attempt_id,candidate_sha256:sha(f.png),reason:'受控边框缺失',review:{content_status:'fail',details:'旧返回确实缺少完整边框'}});assert.equal(rejected.status,200,JSON.stringify(rejected.value));
 assert.equal((await a.op('advance',{ready:{executor:'image-owner',storage_verified:true}})).status,409);
 assert.equal((await a.op('resume',{executor_ended:true,evidence:'原执行者结束'})).status,409);
 const p=(await f.call(base)).value,t0=p.componentGeneration.tasks[0];assert.equal(t0.events.filter(e=>e.application.work).length,1);assert.equal(t0.maxCalls,4);assert.equal(t0.status,'rejected_content');
 assert.equal((await a.op('inspect')).value.application.authority.result.summary.reserved_calls,1);
 const recovered=(await f.call(base+'/task-recovery')).value.tasks.find(t=>t.requestId===a.e.requestId);assert.equal(recovered.state,'quality_failed');assert.equal(recovered.directionReplacement.requirements,'改变底板方向');assert.equal(recovered.actions.continueOriginal,false);assert.equal(recovered.budgetTransferable,false);assert.equal(recovered.nextAction,'review_failed_candidate');
});

import {deflateSync} from 'node:zlib';
function fixturePng(transparent=false){
 const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const chunk=(type,data)=>{const name=Buffer.from(type),body=Buffer.concat([name,data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE(crc(body),out.length-4);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(16);header.writeUInt32BE(16,4);header[8]=8;header[9]=6;
 const pixels=Buffer.alloc(16*(16*4+1));for(let y=0;y<16;y++)for(let x=0;x<16;x++){const i=y*65+1+x*4,inside=x>=4&&x<12&&y>=4&&y<12;pixels[i]=pixels[i+1]=pixels[i+2]=inside?255:0;pixels[i+3]=inside||!transparent?255:0;}
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
test('solid合格后的替换阻止alpha许可且保留原合格中间图和剩余批准',async t=>{
 const f=await fixture(t,{maxCalls:4}),a=await f.submit('C01'),prepared=await f.prepare(a),base=`/api/projects/${f.p.id}`;await f.save(a,prepared.work);
 await a.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:prepared.work.attempt_id,candidate_sha256:sha(f.png),reason:'受控direct边框缺失',review:{content_status:'fail',details:'实际候选结构失败的受控外部观察'}});
 const advanced=await a.op('advance',{ready:{executor:'image-owner',storage_verified:true}}),solid=advanced.value.application.work;assert.equal(solid.phase,'solid');
 const intermediate=fixturePng();assert.equal((await f.save(a,solid,intermediate)).status,200);const reviewed=await f.review(a,{work:solid,identitySha256:prepared.identitySha256},intermediate);assert.equal(reviewed.value.application.status,'stage_done',JSON.stringify(reviewed.value));
 await f.call(base+'/direction-replacements',{operationId:'replace-before-alpha',intent:'replace',confirmed:true,requirements:'改用另一材质方向',targets:[{requestId:a.e.requestId}]});
 const alpha=await a.op('advance',{ready:{executor:'fresh-alpha',storage_verified:true,fork_turns:'none',fresh:true,delegation:{tool:'collaboration.spawn_agent',forkTurns:'none',toolResult:{task_name:'fresh-alpha'},evidence:'受控隔离委派'}}});assert.equal(alpha.status,409);
 const ledger=(await a.op('inspect')).value.application.authority;assert.equal(ledger.result.summary.reserved_calls,2);
 const p=(await f.call(base)).value;assert.equal(p.componentGeneration.tasks[0].attempt.phase,'solid');assert.equal(p.referencePlanning.approvals[0].maxCalls,8);assert.equal(p.componentGeneration.tasks[0].maxCalls,4);
});

test('整图方向替换后在途候选仍须原审核入库才形成准确图级回执',async t=>{
 const f=await fixture(t),a=await f.submit('C01');await f.submit('C02');const prepared=await f.prepare(a),base=`/api/projects/${f.p.id}`;
 await f.call(base+'/direction-replacements',{operationId:'replace-entire-image',intent:'replace',confirmed:true,requirements:'整图切换材质方向',targets:[{imageCoordinationId:a.e.context.imageCoordinationId}]});
 await f.save(a,prepared.work);assert.equal((await f.call(base+'/image-coordination/'+a.e.context.imageCoordinationId)).value.receipt,undefined,'尚未审核的原候选不能提前生成缺件回执或释放owner');
 await f.review(a,prepared);await f.complete(a);
 const image=(await f.call(base+'/image-coordination/'+a.e.context.imageCoordinationId)).value;assert.equal(image.receipt.qualifiedCount,1);assert.deepEqual(image.receipt.missing,['C02']);assert.equal(image.receipt.members[0].attemptId,prepared.work.attempt_id);
});

import {saveAlphaReturn} from '../../src/editor/component-alpha-isolation.js';
test('已发出的隔离alpha在替换后沿原身份接收审核，合法alpha重试也停止',async t=>{
 const f=await fixture(t,{maxCalls:4}),a=await f.submit('C01'),prepared=await f.prepare(a),base=`/api/projects/${f.p.id}`;await f.save(a,prepared.work);
 await a.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:prepared.work.attempt_id,candidate_sha256:sha(f.png),reason:'受控direct不完整',review:{content_status:'fail',details:'受控direct边框缺失'}});
 const solid=(await a.op('advance',{ready:{executor:'image-owner',storage_verified:true}})).value.application.work,intermediate=fixturePng();await f.save(a,solid,intermediate);await f.review(a,{work:solid,identitySha256:prepared.identitySha256},intermediate);
 const ready={executor:'isolated-alpha',storage_verified:true,fork_turns:'none',fresh:true,delegation:{tool:'collaboration.spawn_agent',forkTurns:'none',toolResult:{task_name:'isolated-alpha'},evidence:'受控完整无历史委派回执'}},granted=await a.op('advance',{ready}),work=granted.value.application.work;assert.equal(work.phase,'alpha');
 const started=await a.op('image-started',{attempt_id:work.attempt_id,executor:work.executor,evidence:'受控外部图片调用开始',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:work.frozen_input.reference_sha256});assert.equal(started.status,200,JSON.stringify(started.value));
 await f.call(base+'/direction-replacements',{operationId:'replace-after-alpha-start',intent:'replace',confirmed:true,requirements:'停止旧材质后续尝试',targets:[{requestId:a.e.requestId}]});
 const receipt=await saveAlphaReturn({packetPath:work.alphaIsolation.path,packageSha256:work.alphaIsolation.sha256,executorId:work.executor,toolArguments:work.toolArguments,rawResult:{image_url:'data:image/png;base64,'+f.png.toString('base64')},observedReferenceSha256:work.frozen_input.reference_sha256,forwarded:true});
 const saved=await a.op('accept-return',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,result_json_path:receipt.resultJsonPath,expected_result_fingerprint:receipt.resultFingerprint,expected_image_sha256:receipt.imageSha256,forwarded:true,alpha_receipt_path:work.alphaIsolation.save.receiptPath});assert.equal(saved.value.application.status,'saved_pending_review',JSON.stringify(saved.value));
 const rejected=await a.op('reject-reviewed',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,candidate_sha256:sha(f.png),reason:'受控alpha孔洞不完整',review:{content_status:'fail',details:'旧返回孔洞透明结构不合格'}});assert.equal(rejected.status,200,JSON.stringify(rejected.value));
 const retry=await a.op('advance',{ready:{...ready,executor:'new-alpha',delegation:{...ready.delegation,toolResult:{task_name:'new-alpha'}}}});assert.equal(retry.status,409);
 assert.equal((await a.op('inspect')).value.application.authority.result.summary.reserved_calls,3);
 assert.equal((await f.call(base)).value.componentGeneration.tasks[0].attempt.attempt_id,work.attempt_id);
});

test('替换整图覆盖尚未建立逐件请求的原批准成员',async t=>{
 const f=await fixture(t),a=await f.submit('C01'),base=`/api/projects/${f.p.id}`;
 const replacement=await f.call(base+'/direction-replacements',{operationId:'replace-unprepared-image-members',intent:'replace',confirmed:true,requirements:'原图所有组件采用新方向',targets:[{imageCoordinationId:a.e.context.imageCoordinationId}]});assert.equal(replacement.status,200);
 const b=await f.submit('C02');assert.equal((await b.claim()).status,409,'未准备的旧成员也不能绕过已替换的整图范围');
 assert.deepEqual(replacement.value.replacement.affected.map(v=>v.componentId).sort(),['C01','C02']);
});

test('页面替换未开始的前序成员后，独立后序原成员无需创建旧前序请求即可继续',async t=>{
 const f=await fixture(t),b=await f.submit('C02'),base=`/api/projects/${f.p.id}`;
 const replacement=await f.call(base+'/direction-replacements',{operationId:'replace-unrequested-first',intent:'replace',confirmed:true,requirements:'底板改为另一方向，关闭按钮继续',targets:[{pageId:f.p.pages[0].id,componentIds:['C01']}]});assert.equal(replacement.status,200);
 const claimed=await b.claim();assert.equal(claimed.status,200,JSON.stringify(claimed.value));assert.equal(claimed.value.application.executionGranted,true);
});

test('单成员方向替换的合格旧返回完成后，正式图级查询释放owner并返回原版本回执',async t=>{
 const f=await fixture(t,{single:true}),a=await f.submit('C01'),prepared=await f.prepare(a),base=`/api/projects/${f.p.id}`,imagePath=base+'/image-coordination/'+a.e.context.imageCoordinationId;
 await f.call(base+'/direction-replacements',{operationId:'single-replaced-delivery',intent:'replace',confirmed:true,requirements:'采用另一按钮方向',targets:[{requestId:a.e.requestId}]});
 await f.save(a,prepared.work);await f.review(a,prepared);const completed=await f.complete(a);assert.equal(completed.status,200,JSON.stringify(completed.value));assert.equal(completed.value.application.status,'delivered');
 const image=(await f.call(imagePath)).value;assert.equal(image.receipt?.workflowEnded,true,JSON.stringify(image));assert.equal(image.receipt.allQualified,true);assert.equal(image.owner.state,'released');assert.equal(image.receipt.members[0].versionId,completed.value.application.versionId);assert.equal(image.receipt.members[0].attemptId,prepared.work.attempt_id);
 const capacity=(await f.call(base+'/image-coordination/capacity')).value;assert.equal(capacity.occupied.some(v=>v.id===image.id),false);assert.equal((await f.call(base)).value.pages[0].instances.length,0);
});

test('方向替换的原版合格交付重开后显示已保存成果，合格素材与当前待装配分别投影',async t=>{
 const f=await fixture(t,{single:true}),a=await f.submit('C01'),prepared=await f.prepare(a),base=`/api/projects/${f.p.id}`;
 const created=await f.call(base+'/assembly-batches',{operationId:'old-version-assembly',pageId:f.p.pages[0].id,listDigest:a.e.context.listDigest,members:[{componentId:'C01',approvalId:a.e.context.approval.id,maxCalls:1}]});assert.equal(created.status,200,JSON.stringify(created.value));
 await f.call(base+'/direction-replacements',{operationId:'old-version-projection',intent:'replace',confirmed:true,requirements:'采用新方向，原合格返回保留旧版本',targets:[{requestId:a.e.requestId}]});
 await f.save(a,prepared.work);await f.review(a,prepared);const delivered=await f.complete(a);assert.equal(delivered.status,200);const versionId=delivered.value.application.versionId;
 await f.service.save(f.p.id);await f.service.open(f.p.id);
 const recovery=(await f.call(base+'/task-recovery')).value,task=recovery.tasks.find(t=>t.requestId===a.e.requestId),summary=recovery.summaries.find(s=>s.batchId===created.value.id);
 assert.equal(task.state,'completed','有效原审核与原版本交付优先于旧候选快照');assert.match(task.result,/已保存.*原版本|原版本.*已保存/);
 assert.equal(task.actions.coordinate,false);assert.equal(task.actions.continueOriginal,false);assert.equal(task.nextAction,'view_result');
 assert.equal(summary.progress.images.qualified,1);assert.equal(summary.progress.images.placed,0);assert.equal(summary.progress.layout,'pending');
 assert.equal(summary.nextAction.kind,'view_result','已替换的原成果只提供查看，不恢复旧批次收尾');
 const assembly=(await f.call(base+'/assembly-state/'+created.value.id)).value;
 assert.equal(assembly.qualified,1);assert.equal(assembly.members[0].versionId,versionId);assert.equal(assembly.members[0].status,'pending_placement');assert.equal(assembly.status,'partial');
 const page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());await page.click('#task-recovery-button');
 const text=n=>[n.textContent,...n.children.map(text)].join(' '),shown=text(page.$('#task-recovery-list'));
 assert.match(shown,/原成果已保存|原版本.*已保存|已保存.*原版本/);assert.doesNotMatch(shown,/原候选待审核|原候选待实际审核/);assert.equal(page.$('#task-recovery-resume-'+a.e.requestId),null);
 assert.match(text(page.$('#task-recovery-summaries')),/合格 1\/1/);
 assert.match(page.$('#task-summary-next-'+summary.id).textContent,/查看已保存的原成果/);
 assert.doesNotMatch(shown,/继续审核交付/);
 await page.click('#task-summary-next-'+summary.id);assert.equal(page.$('#component-generation').hidden,false);
 const image=page.$('#generation-result-'+a.e.context.id);assert.ok(image,'查看原成果须提供已保存原版本PNG入口');assert.match(image.href,new RegExp('/assets/'+versionId+'$'));
 await page.click('#generation-back');assert.equal(page.$('#workflow-panel').hidden,true);
 const p=(await f.call(base)).value;assert.equal(p.pages[0].instances.length,0);assert.equal(p.componentGeneration.tasks[0].deliveredVersionId,versionId);assert.equal(f.envelopes.length,1);
 assert.deepEqual(await f.service.asset(f.p.id,versionId),f.png);
 const generation=structuredClone(p.versions.find(v=>v.id===versionId).generation);
 for(const key of ['taskId','requestId','approvalId','componentId','contractSha256','attemptId','listDigest','interfaceVersionId']){
  f.service.current(f.p.id).versions.find(v=>v.id===versionId).generation={...generation,[key]:'other-'+key};
  const invalid=(await f.call(base+'/task-recovery')).value.tasks.find(t=>t.requestId===a.e.requestId);
  assert.notEqual(invalid.state,'completed',`原版本${key}不符不能投影成已保存原成果`);
  assert.equal((await f.call(base+'/assembly-state/'+created.value.id)).value.qualified,0,`原版本${key}不符不能计为本成员合格`);
 }
 f.service.current(f.p.id).versions.find(v=>v.id===versionId).generation=generation;
});
