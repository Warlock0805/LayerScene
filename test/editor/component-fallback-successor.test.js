import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,stat,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {saveAlphaReturn} from '../../src/editor/component-alpha-isolation.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {openComponentPanel} from '../../test-support/component-page.js';
import {fixtureProductionReview} from '../../test-support/production-review.js';
import {fetchTestRoot} from '../../test-support/test-http.js';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const specIds=['subject','geometry','appearance','details','exclusions','completion','effects'];
function solidPng(){
 const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const chunk=(type,data)=>{const name=Buffer.from(type),body=Buffer.concat([name,data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE(crc(body),out.length-4);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(16);header.writeUInt32BE(16,4);header[8]=8;header[9]=6;
 const pixels=Buffer.alloc(16*65);for(let y=0;y<16;y++)for(let x=0;x<16;x++){const i=y*65+1+x*4,inside=x>=4&&x<12&&y>=4&&y<12;pixels[i]=pixels[i+1]=pixels[i+2]=inside?255:0;pixels[i+3]=255;}
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}

async function fixture(t,{maxCalls=1,single=false,withAssembly=false}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-image-coordination-')),envelopes=[];let service=new ProjectService(root);
 const makeServer=()=>createEditorServer({root,service,codex:{routing:false,componentExecution:true,executionScheduling:true,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs:600000,transport:{async submit(e){envelopes.push(e);return {};}}}});
 let server=makeServer();
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true,maxRetries:5});});
 let origin=`http://127.0.0.1:${server.address().port}`,token=(await(await fetchTestRoot({server,origin,phase:'fallback-fixture-initial-root',diagnostic:message=>t.diagnostic(message)})).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,input,headers={})=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 const p=await service.create({name:'单图顺序制作协议',width:512,height:512}),planning=createReferencePlanning(service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(p.id,{pageId:p.pages[0].id,name:'源图.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references.at(-1);
 const {context}=await planning.hooks.prepareRequest({requestId:'analysis',text:'受控外部分析',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'普通底板',description:'完整独立普通底板',outputType:'透明PNG',englishName:'plate'},{id:'C02',name:'关闭按钮',description:'独立关闭按钮',outputType:'透明PNG',englishName:'close'}].filter(row=>!single||row.id==='C01'),ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
 const d=planning.state(p.id).draft;
 await planning.approve(p.id,{pageId:p.pages[0].id,digest:d.digest,componentIds:single?['C01']:['C01','C02'],memberBudgets:[{componentId:'C01',maxCalls},{componentId:'C02',maxCalls}].filter(m=>!single||m.componentId==='C01'),route:'transparent-first-v3',maxCalls:(single?1:2)*maxCalls,stopCondition:'逐件合格即停，未知不重发',actor:'user',purpose:'production'});
 const binding=(await call('/api/component-codex/binding')).value;
 const batch=withAssembly?(await call(`/api/projects/${p.id}/assembly-batches`,{operationId:'predecessor-batch',pageId:p.pages[0].id,listDigest:d.digest,confirmation:{productionReview:fixtureProductionReview(d)},members:[{componentId:'C01',approvalId:planning.state(p.id).approvals[0].id,maxCalls}]})).value:null;
 async function submit(componentId,{pageId=p.pages[0].id,approvalId=planning.state(p.id).approvals[0].id,owner='image-owner',suffix=''}={}){
  const requestId=batch?.members.find(m=>m.componentId===componentId)?.requestId??'image-'+componentId+suffix,input={requestId,targetThreadId:binding.targetThreadId,text:'受控单图制作，不调用真实图片',context:{projectId:p.id,pageId,approvalId,componentId,maxCalls,...(batch?{batchId:batch.id}:{})}};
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
  if(!dispatch)return {identity:initialized.value.application.authority.identity,identitySha256:initialized.value.application.authority.identity_sha256};
  const advanced=await a.op('advance',{ready:{executor:a.owner,storage_verified:true}});assert.equal(advanced.status,200,JSON.stringify(advanced.value));assert.equal(advanced.value.application.dispatchGranted,true);
  return {identity:initialized.value.application.authority.identity,work:advanced.value.application.work,identitySha256:initialized.value.application.authority.identity_sha256};
 }
 async function save(a,work,pngBytes=png){const raw={image_url:`data:image/png;base64,${pngBytes.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));return a.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(raw)),expected_image_sha256:sha(pngBytes),forwarded:true});}
 async function review(a,prepared,pngBytes=png,{native=false}={}){return a.op('commit-reviewed',{component_id:'C01',phase:prepared.work.phase,attempt_id:prepared.work.attempt_id,review_note:{schema:native?'single-component-evidence-v1':'single-component-review-v1',...(native?{content:{status:'pass',details:'受控完整透明solid内容观察符合独立预期'}}:{}),identity_review:{status:'pass',reviewer:'受控外部观察夹具，非真实视觉验收',candidate_sha256:sha(pngBytes),identity_sha256:prepared.identitySha256,...(native?{reference_sha256:prepared.identity.reference_sha256}:{}),checks:Object.fromEntries(specIds.map(id=>[id,{...(native?{expected:prepared.identity.visual_spec[id]}:{}),status:'pass',observed:'受控夹具符合本项独立预期'}])),transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(id=>[id,{status:'pass',observed:'受控原尺寸深浅底与边缘夹具'}]))},output:{mode:prepared.work.phase==='solid'?'单图':'透明PNG',status:'pass',details:'受控输出，不代表模型质量'},...(native?{native_transparent:{status:'pass',candidate_sha256:sha(pngBytes),...Object.fromEntries(['light_background','dark_background','holes_and_edges','source_colors_and_effects'].map(key=>[key,'受控夹具透明质量符合本项独立预期']))}}:{})}});}
 const complete=a=>a.callback({taskId:a.e.context.id,coordinatorThreadId:a.e.targetThreadId,executorId:a.owner,imageCoordinationId:a.e.context.imageCoordinationId},'completed',{response:'受控原合格交付',source:{host:'local',interface:'controlled-test',responseId:a.e.requestId}});
 async function restart(){server.closeAllConnections();await new Promise(r=>server.close(r));service=new ProjectService(root);await service.open(p.id);server=makeServer();server.listen(0,'127.0.0.1');await once(server,'listening');origin=`http://127.0.0.1:${server.address().port}`;token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];}
 return {root,p,batch,get service(){return service;},call,submit,png,prepare,save,review,complete,envelopes,get origin(){return origin;},get token(){return token;},restart};
}

async function failedPredecessor(t,options={}){
 const f=await fixture(t,{single:true,...options}),a=await f.submit('C01'),prepared=await f.prepare(a);
 await f.save(a,prepared.work);
 assert.equal((await a.op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:prepared.work.attempt_id,candidate_sha256:sha(f.png),reason:'受控候选中央孔洞错误',review:{content_status:'fail',details:'受控外部观察：实心主体中央错误透明'}})).status,200);
 assert.equal((await a.op('advance',{ready:{executor:a.owner,storage_verified:true}})).value.application.status,'budget_exhausted');
 assert.equal((await a.callback(undefined,'failed',{error:'受控质量失败且原1次额度用完'})).status,200);
 return {...f,a,prepared,base:`/api/projects/${f.p.id}`,get origin(){return f.origin;},get token(){return f.token;},get service(){return f.service;}};
}

async function startSuccessor(f){
 const proposal=await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:f.a.e.context.id});assert.equal(proposal.status,200,JSON.stringify(proposal.value));
 const approval=await f.call(f.base+'/fallback-successor/approve',{proposalId:proposal.value.id,digest:proposal.value.digest,actor:'user',evidence:'受控独立批准solid1、alpha2最多3次'});assert.equal(approval.status,200,JSON.stringify(approval.value));
 const started=await f.call(f.base+'/fallback-successor/start',{approvalId:approval.value.id});assert.equal(started.status,200,JSON.stringify(started.value));
 const e=f.envelopes.find(e=>e.requestId===approval.value.requestId),owner='successor-owner';assert.ok(e);let n=0;
 const callback=(result,status='running',extra={})=>f.call(`/api/component-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:'Bearer '+e.callback.token});
 const claim=(executorId=owner)=>callback({operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:executorId},evidence:'受控新图片级执行期委派'}});
 const op=(operation,args={})=>callback({taskId:e.context.id,operationId:'successor-'+(++n),operation,arguments:args,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId});
 return {e,owner,callback,claim,op,approval:approval.value,proposal:proposal.value,start:()=>callback({operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId,evidence:'受控后继执行实际开始'})};
}

test('图片准备保存中断后冷重开以同一批准请求任务接续且并发只投递一次',async t=>{
 const f=await failedPredecessor(t),before=(await f.call(f.base)).value;
 const proposal=(await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:f.a.e.context.id})).value;
 const approval=(await f.call(f.base+'/fallback-successor/approve',{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控用户批准后继solid1与alpha2'})).value;
 const blocked=join(f.service.directory(f.p.id),'generation','images');await rm(blocked,{recursive:true});await writeFile(blocked,'受控文件系统故障阻止图片任务包保存');
 const first=await f.call(f.base+'/fallback-successor/start',{approvalId:approval.id});assert.equal(first.status,500);
 const stranded=(await f.call(f.base)).value.componentGeneration.tasks.find(task=>task.requestId===approval.requestId);assert.ok(stranded);assert.equal(f.envelopes.filter(e=>e.requestId===approval.requestId).length,0);
 await rm(blocked);await mkdir(blocked);await f.restart();
 const starts=await Promise.all([f.call(f.base+'/fallback-successor/start',{approvalId:approval.id}),f.call(f.base+'/fallback-successor/start',{approvalId:approval.id})]);
 for(const result of starts)assert.equal(result.status,200,JSON.stringify(result.value));
 const after=(await f.call(f.base)).value,next=after.componentGeneration.tasks.find(task=>task.requestId===approval.requestId);
 assert.equal(after.componentGeneration.tasks.length,2);assert.equal(next.id,stranded.id);assert.equal(next.imageCoordinationId,stranded.imageCoordinationId);assert.equal(next.approval.id,approval.id);assert.equal(next.maxCalls,3);assert.equal(next.attempt,undefined);
 assert.equal(f.envelopes.filter(e=>e.requestId===approval.requestId).length,1);assert.deepEqual(after.componentGeneration.tasks[0],before.componentGeneration.tasks[0]);assert.deepEqual(after.componentImageCoordination.images.find(i=>i.id===f.a.e.context.imageCoordinationId),before.componentImageCoordination.images[0]);
});

test('面板在后继准备保存失败冷重开后可补存同批准并投递一次，已登记与unknown只核对原请求',async t=>{
 const f=await failedPredecessor(t),proposal=(await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:f.a.e.context.id})).value;
 const approval=(await f.call(f.base+'/fallback-successor/approve',{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控用户批准同件后继与独立solid1 alpha2预算'})).value;
 const blocked=join(f.service.directory(f.p.id),'generation','images');await rm(blocked,{recursive:true});await writeFile(blocked,'受控图片任务包保存故障');
 assert.equal((await f.call(f.base+'/fallback-successor/start',{approvalId:approval.id})).status,500);
 await f.restart();const before=(await f.call(f.base)).value,next=before.componentGeneration.tasks.find(task=>task.requestId===approval.requestId);
 assert.equal(next.preparation.state,'preparing');assert.equal(next.request,undefined);assert.equal(next.attempt,undefined);assert.equal(f.envelopes.filter(e=>e.requestId===approval.requestId).length,0);
 const page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');await page.click('#generation-button');
 const selector='#successor-start-'+f.a.e.context.id;assert.ok(page.$(selector),'持久准备中的后继在原组件面板提供同批准恢复入口');assert.equal(page.$(selector).disabled,false);
 await page.click(selector);assert.match(page.$('#generation-status').textContent,/制作要求保留/);assert.equal(f.envelopes.filter(e=>e.requestId===approval.requestId).length,0);assert.ok(page.$(selector));
 await rm(blocked);await mkdir(blocked);await Promise.all([page.click(selector),page.click(selector)]);assert.match(page.$('#generation-status').textContent,/独立后继已提交工程主聊天/);assert.equal(page.$(selector),null,'登记成功后移除准备补存入口');
 const after=(await f.call(f.base)).value,registered=after.componentGeneration.tasks.find(task=>task.id===next.id),envelope=f.envelopes.find(e=>e.requestId===approval.requestId);
 assert.equal(after.componentGeneration.tasks.length,2);assert.equal(after.componentGeneration.successorApprovals.length,1);assert.equal(registered.requestId,next.requestId);assert.equal(registered.imageCoordinationId,next.imageCoordinationId);assert.equal(registered.approval.id,approval.id);assert.equal(registered.preparation.state,'registered');assert.equal(registered.attempt,undefined);assert.equal(f.envelopes.filter(e=>e.requestId===approval.requestId).length,1);assert.deepEqual(after.componentGeneration.tasks[0],before.componentGeneration.tasks[0]);assert.deepEqual(after.componentImageCoordination.images[0],before.componentImageCoordination.images[0]);
 await page.click('#generation-back');assert.equal(page.$('#workflow-panel').hidden,true);page.dispose();
 const unknown=await f.call(`/api/component-codex/callback/${approval.requestId}`,{requestId:approval.requestId,targetThreadId:envelope.targetThreadId,status:'unknown',error:'受控原已投递请求响应未知'},{authorization:'Bearer '+envelope.callback.token});assert.equal(unknown.status,200);
 await f.restart();const unknownBefore=(await f.call(f.base)).value,reopened=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>reopened.dispose());if(!reopened.$('#project-onboarding').hidden)await reopened.click('#project-onboarding-later');await reopened.click('#generation-button');assert.equal(reopened.$(selector),null);
 assert.deepEqual((await f.call(f.base)).value.componentGeneration.tasks,unknownBefore.componentGeneration.tasks);
 const check='#generation-original-'+next.id+'-check';
 assert.equal(reopened.$(check).textContent,'核对原请求');await reopened.click(check);
 assert.match(reopened.$(check).parentElement.querySelector('p').textContent,/受控原已投递请求响应未知/);
 const checked=(await f.call(f.base)).value.componentGeneration.tasks.find(task=>task.id===next.id);
 assert.equal(checked.requestId,approval.requestId);assert.equal(checked.requestStatus,'unknown');assert.equal(checked.recovery.nextAction,'verify_original_call');assert.equal(checked.recovery.remainingCalls,3);assert.equal(checked.recovery.canContinue,false);
 assert.equal(f.envelopes.filter(e=>e.requestId===approval.requestId).length,1);await reopened.click('#generation-back');assert.equal(reopened.$('#workflow-panel').hidden,true);
});

test('后继初始桥认证只保存一份后中断，冷重开核对持久准备窗口后补存同一请求再投递',async t=>{
 const f=await failedPredecessor(t),proposal=(await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:f.a.e.context.id})).value;
 const approval=(await f.call(f.base+'/fallback-successor/approve',{proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控批准后继与独立三次预算'})).value;
 f.service.requestFileIO={rename:async()=>{throw Object.assign(new Error('受控初始桥认证原子保存失败'),{code:'EIO'});}};
 const first=await f.call(f.base+'/fallback-successor/start',{approvalId:approval.id});assert.equal(first.status,503);
 const before=(await f.call(f.base)).value,next=before.componentGeneration.tasks.find(task=>task.requestId===approval.requestId);assert.equal(f.envelopes.filter(e=>e.requestId===approval.requestId).length,0);
 await f.restart();
 const results=await Promise.all([f.call(f.base+'/fallback-successor/start',{approvalId:approval.id}),f.call(f.base+'/fallback-successor/start',{approvalId:approval.id})]);for(const result of results)assert.equal(result.status,200,JSON.stringify(result.value));
 assert.equal(f.envelopes.filter(e=>e.requestId===approval.requestId).length,1);
 const after=(await f.call(f.base)).value;assert.equal(after.componentGeneration.tasks.length,2);assert.equal(after.componentGeneration.tasks[1].id,next.id);assert.equal(after.componentGeneration.tasks[1].imageCoordinationId,next.imageCoordinationId);assert.equal(after.componentGeneration.tasks[1].approval.id,approval.id);assert.equal(after.componentGeneration.tasks[1].attempt,undefined);assert.deepEqual(after.componentGeneration.tasks[0],before.componentGeneration.tasks[0]);
 await f.restart();assert.equal((await f.call(f.base+'/fallback-successor/start',{approvalId:approval.id})).status,200);assert.equal(f.envelopes.filter(e=>e.requestId===approval.requestId).length,1);
});

test('后继真实派发或调用unknown后即使桥记录缺失也不能重新提交或更换执行身份',async t=>{
 const f=await failedPredecessor(t),s=await startSuccessor(f),path=join(f.root,'.component-requests',sha(s.e.requestId)+'.json'),routed=join(f.root,'.routed-requests','component',sha(s.e.requestId)+'.json');
 assert.equal((await s.callback({operation:'execution-wait',taskId:s.e.context.id,coordinatorThreadId:s.e.targetThreadId,evidence:'受控已投递但执行者暂未领取'})).status,200);
 const originalRecord=await readFile(path);
 const originalRouted=await readFile(routed);
 await rm(path);await rm(routed);await f.restart();
 assert.equal((await f.call(f.base+'/fallback-successor/start',{approvalId:s.approval.id})).status,409);
 assert.equal(f.envelopes.filter(e=>e.requestId===s.e.requestId).length,1);
 // 恢复同一原认证材料，沿原请求取得真实固底许可后登记未知。
 await writeFile(path,originalRecord);await writeFile(routed,originalRouted);await f.restart();
 const prepared=await f.prepare(s);assert.equal(prepared.work.phase,'solid');
 assert.equal((await s.callback(undefined,'unknown',{error:'受控外部调用状态未知，核对原attempt'})).status,200);
 const before=(await f.call(f.base)).value;await rm(path);await rm(routed);await f.restart();
 assert.equal((await f.call(f.base+'/fallback-successor/start',{approvalId:s.approval.id})).status,409);
 const after=(await f.call(f.base)).value;assert.equal(f.envelopes.filter(e=>e.requestId===s.e.requestId).length,1);assert.deepEqual(after.componentGeneration.tasks,before.componentGeneration.tasks);assert.deepEqual(after.componentImageCoordination,before.componentImageCoordination);assert.equal(after.componentGeneration.tasks[1].attempt.attempt_id,prepared.work.attempt_id);
});

test('后继在途时暂停原批次只保存合格原PNG，冷重开恢复同一补缺版本且保持原失败历史与现有文字布局',async t=>{
 const f=await failedPredecessor(t,{withAssembly:true});assert.ok(f.batch?.id);
 await f.call(f.base+'/text',{pageId:f.p.pages[0].id,content:'继续',x:33,y:71});
 const s=await startSuccessor(f),prepared=await f.prepare(s);
 assert.equal((await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:true})).status,200);
 const original=(await f.call(f.base)).value,page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());
 if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');await page.click('#generation-button');assert.equal(page.$('#assembly-pause').disabled,false);await page.click('#assembly-pause');assert.match(page.$('#assembly-notice').textContent,/本批已暂停/);
 const paused=(await f.call(f.base)).value;
 await f.save(s,prepared.work);assert.equal((await f.review(s,prepared,f.png,{native:true})).status,200);
 const completed=await f.complete(s);assert.equal(completed.status,200,JSON.stringify(completed.value));
 const retained=(await f.call(f.base)).value,next=retained.componentGeneration.tasks.find(task=>task.id===s.e.context.id);
 assert.equal(next.deferredApplication,true);assert.equal(next.binding,undefined);assert.deepEqual(retained.pages,paused.pages);assert.equal(retained.versions.length,1);assert.equal(retained.componentGeneration.supplementations.length,1);
 const versionId=next.deliveredVersionId,version=retained.versions.find(v=>v.id===versionId),asset=await fetch(f.origin+f.base+'/assets/'+versionId,{headers:{'x-layerscene-token':f.token}});assert.deepEqual(Buffer.from(await asset.arrayBuffer()),f.png);assert.equal(version.sha256,sha(f.png));
 assert.deepEqual(retained.componentGeneration.tasks[0],original.componentGeneration.tasks[0]);assert.deepEqual(retained.componentImageCoordination.images[0],original.componentImageCoordination.images[0]);assert.deepEqual(retained.sceneAssembly.batches[0].members,original.sceneAssembly.batches[0].members);
 assert.equal((await f.complete(s)).status,200);assert.deepEqual((await f.call(f.base)).value.pages,paused.pages);
 await f.call(f.base+'/save',{});page.dispose();await f.restart();
 const reopenedPage=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>reopenedPage.dispose());if(!reopenedPage.$('#project-onboarding').hidden)await reopenedPage.click('#project-onboarding-later');await reopenedPage.click('#generation-button');assert.equal(reopenedPage.$('#assembly-closeout-continue').disabled,false);await reopenedPage.click('#assembly-closeout-continue');assert.match(reopenedPage.$('#assembly-notice').textContent,/已继续本批明确工作/);
 const after=(await f.call(f.base)).value,applied=after.componentGeneration.tasks.find(task=>task.id===s.e.context.id);
 assert.equal(applied.deferredApplication,false);assert.equal(applied.binding.versionId,versionId);assert.equal(after.versions.length,1);assert.equal(after.pages[0].instances.filter(i=>i.type==='image').length,1);assert.deepEqual(after.pages[0].instances.filter(i=>i.type==='text'),paused.pages[0].instances.filter(i=>i.type==='text'));assert.deepEqual(after.componentGeneration.tasks[0],original.componentGeneration.tasks[0]);assert.deepEqual(after.componentImageCoordination.images[0],original.componentImageCoordination.images[0]);assert.deepEqual(after.componentGeneration.supplementations,retained.componentGeneration.supplementations);
 assert.deepEqual(after.sceneAssembly.batches[0].members,original.sceneAssembly.batches[0].members);
 await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:true});assert.deepEqual((await f.call(f.base)).value.pages,after.pages);assert.equal(f.envelopes.filter(e=>e.requestId===s.e.requestId).length,1);await reopenedPage.click('#generation-back');assert.equal(reopenedPage.$('#workflow-panel').hidden,true);
});

test('已审direct失败可独立批准后继且重复批准和并发提交保持唯一谱系',async t=>{
 const f=await failedPredecessor(t),before=(await f.call(f.base)).value;
 const proposal=await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:f.a.e.context.id});
 assert.equal(proposal.status,200,JSON.stringify(proposal.value));
 assert.deepEqual(proposal.value.phaseCallLimits,{direct:0,solid:1,alpha:2});
 assert.equal(proposal.value.originalBudget.used,1);assert.equal(proposal.value.originalBudget.maxCalls,1);assert.equal(proposal.value.lineageCallLimit,4);
 const input={proposalId:proposal.value.id,digest:proposal.value.digest,actor:'user',evidence:'受控用户独立批准新增solid1与alpha2，上限3，合格即停'};
 const approvals=await Promise.all([f.call(f.base+'/fallback-successor/approve',input),f.call(f.base+'/fallback-successor/approve',input)]);
 assert.equal(approvals[0].status,200,JSON.stringify(approvals[0].value));assert.equal(approvals[0].value.id,approvals[1].value.id);
 const starts=await Promise.all([f.call(f.base+'/fallback-successor/start',{approvalId:approvals[0].value.id}),f.call(f.base+'/fallback-successor/start',{approvalId:approvals[0].value.id})]);
 assert.equal(starts[0].status,200,JSON.stringify(starts[0].value));assert.equal(starts[1].status,200,JSON.stringify(starts[1].value));
 const after=(await f.call(f.base)).value,tasks=after.componentGeneration.tasks;
 assert.equal(tasks.length,2);assert.deepEqual(tasks.find(task=>task.id===f.a.e.context.id),before.componentGeneration.tasks[0]);
 const successor=tasks.find(task=>task.predecessor?.taskId===f.a.e.context.id);assert.ok(successor);assert.equal(successor.skill,successor.workflow.skillFile);assert.equal(successor.maxCalls,3);assert.notEqual(successor.imageCoordinationId,f.a.e.context.imageCoordinationId);
 const oldImage=before.componentImageCoordination.images[0];assert.deepEqual(after.componentImageCoordination.images.find(i=>i.id===oldImage.id),oldImage);
 assert.equal(f.envelopes.filter(e=>e.requestId===successor.requestId).length,1);
 assert.equal((await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:f.a.e.context.id})).status,409);
});

test('在途、保存待审和未耗尽原批准不能通过独立后继入口取得新增额度',async t=>{
 const f=await fixture(t,{single:true}),a=await f.submit('C01'),prepared=await f.prepare(a),path=`/api/projects/${f.p.id}/fallback-successor/proposal`,input={predecessorTaskId:a.e.context.id};
 assert.equal((await f.call(path,input)).status,409);
 await f.save(a,prepared.work);assert.equal((await f.call(path,input)).status,409);
 await f.review(a,prepared);await f.complete(a);assert.equal((await f.call(path,input)).status,409);
});

test('独立后继从solid起且真实内容失败即停，分别保留原1次和新增1次消耗',async t=>{
 const f=await failedPredecessor(t),before=(await f.call(f.base)).value,s=await startSuccessor(f);
 assert.equal((await s.claim('image-owner')).status,409,'不能复活前驱已释放的owner');
 const prepared=await f.prepare(s);assert.equal(prepared.work.phase,'solid');
 const inspect=(await s.op('inspect')).value.application.authority;assert.deepEqual(inspect.stages.map(stage=>stage.phase),['solid']);
 const images=(await f.call(f.base+'/image-coordination')).value.images,old=images.find(i=>i.id===f.a.e.context.imageCoordinationId),next=images.find(i=>i.id===s.e.context.imageCoordinationId);
 assert.equal(old.owner.state,'released');assert.notEqual(next.owner.runId,old.owner.runId);assert.equal(next.predecessor.owner.runId,old.owner.runId);
 await f.save(s,prepared.work);
 const rejection=await s.op('reject-reviewed',{component_id:'C01',phase:'solid',attempt_id:prepared.work.attempt_id,candidate_sha256:sha(f.png),reason:'受控solid完整性失败',review:{content_status:'fail',details:'受控失败候选主体缺失'}});assert.equal(rejection.status,200,JSON.stringify(rejection.value));
 const stopped=await s.op('advance',{ready:{executor:s.owner,storage_verified:true}});assert.equal(stopped.status,200,JSON.stringify(stopped.value));assert.equal(stopped.value.application.dispatchGranted,false);assert.equal(stopped.value.application.status,'ended_with_missing');
 const after=(await f.call(f.base)).value;assert.deepEqual(after.componentGeneration.tasks[0],before.componentGeneration.tasks[0]);
 const recovery=await f.call(f.base+'/generation-recovery');assert.equal(recovery.status,200,JSON.stringify(recovery.value));const r=recovery.value.tasks.find(r=>r.task.requestId===s.e.requestId);assert.equal(r.remainingCalls,2);assert.equal(r.canContinue,false);
});

test('制作面板可审阅独立预算、反馈批准失败、创建后继并返回画布',async t=>{
 const f=await failedPredecessor(t),project=(await f.call(f.base)).value,panel=await openComponentPanel({origin:f.origin,token:f.token,project}),id=f.a.e.context.id;
 assert.ok(panel.elements.get('successor-propose-'+id));
 await panel.click('successor-propose-'+id);assert.ok(panel.elements.get('successor-review-'+id));
 const text=node=>[node.textContent,...node.children.map(text)].join(' ');
 assert.match(text(panel.root),/原批准已用 1\/1 次/);assert.match(text(panel.root),/独立新增最多3次/);
 await panel.click('successor-approve-'+id);assert.match(panel.elements.get('generation-status').textContent,/明确批准依据/);assert.equal((await f.call(f.base)).value.componentGeneration.tasks.length,1);
 panel.elements.get('successor-evidence-'+id).value='受控用户从公开面板批准新增3次，solid1 alpha2';
 await panel.click('successor-approve-'+id);assert.match(panel.elements.get('generation-status').textContent,/独立后继已提交工程主聊天/);
 assert.equal((await f.call(f.base)).value.componentGeneration.tasks.length,2);assert.match(text(panel.root),/谱系总上限 4 次/);
 await panel.click('generation-back');assert.equal(panel.back,true);assert.equal(panel.root.hidden,true);
});

test('solid合格透明提前交付并保存重开，补缺关联与原失败及既有图层分别保留',async t=>{
 const f=await failedPredecessor(t);await f.call(f.base+'/text',{pageId:f.p.pages[0].id,content:'继续'});const before=(await f.call(f.base)).value,s=await startSuccessor(f),prepared=await f.prepare(s);
 await f.save(s,prepared.work);const reviewed=await f.review(s,prepared,f.png,{native:true});assert.equal(reviewed.status,200,JSON.stringify(reviewed.value));assert.equal(reviewed.value.application.status,'delivered',JSON.stringify(reviewed.value));
 const completed=await f.complete(s);assert.equal(completed.status,200,JSON.stringify(completed.value));
 const after=completed.value.application.project,supplement=after.componentGeneration.supplementations[0];assert.equal(supplement.predecessorTaskId,f.a.e.context.id);assert.equal(supplement.successorTaskId,s.e.context.id);assert.equal(supplement.sha256,sha(f.png));assert.equal(after.versions.length,1);
 const asset=await fetch(f.origin+f.base+'/assets/'+supplement.versionId,{headers:{'x-layerscene-token':f.token}});assert.equal(asset.status,200);assert.deepEqual(Buffer.from(await asset.arrayBuffer()),f.png);
 const oldImage=after.componentImageCoordination.images.find(i=>i.id===f.a.e.context.imageCoordinationId);assert.deepEqual(oldImage,before.componentImageCoordination.images[0]);assert.deepEqual(oldImage.receipt.missing,['C01']);
 await f.call(f.base+'/save',{});await f.restart();
 const reopened=(await f.call(f.base)).value;assert.deepEqual(reopened.componentGeneration.supplementations,after.componentGeneration.supplementations);assert.deepEqual(reopened.componentGeneration.tasks[0],before.componentGeneration.tasks[0]);assert.deepEqual(reopened.pages,after.pages);
 assert.equal((await f.call(f.base+'/fallback-successor/start',{approvalId:s.approval.id})).status,200);assert.equal(f.envelopes.filter(e=>e.requestId===s.e.requestId).length,1);
 const recovery=await f.call(f.base+'/generation-recovery'),next=recovery.value.tasks.find(r=>r.task.requestId===s.e.requestId);assert.equal(next.remainingCalls,2);assert.equal(next.canContinue,false);assert.equal(next.nextAction,'return_to_canvas');
});

test('后继alpha每次隔离唯一许可，保存受阻补存同一返回后可合法重试并以新增3次结束',async t=>{
 const f=await failedPredecessor(t),s=await startSuccessor(f),prepared=await f.prepare(s),opaque=solidPng();
 await f.save(s,prepared.work,opaque);const solid=await f.review(s,prepared,opaque);assert.equal(solid.value.application.status,'stage_done',JSON.stringify(solid.value.application));
 const ready=executor=>({executor,storage_verified:true,fork_turns:'none',fresh:true,delegation:{tool:'collaboration.spawn_agent',forkTurns:'none',toolResult:{agent_id:executor},evidence:'受控全新无历史alpha专用委派'}});
 async function alpha(executor){const advanced=await s.op('advance',{ready:ready(executor)});assert.equal(advanced.status,200,JSON.stringify(advanced.value));const work=advanced.value.application.work;assert.equal(work.phase,'alpha');const packet=JSON.parse(await readFile(work.alphaIsolation.path));assert.deepEqual(Object.keys(packet).sort(),['attemptId','executorId','governance','limit','parent','reference','save','schema','toolArguments'].sort());assert.equal(packet.limit,1);assert.equal(packet.parent.ownerId,s.owner);assert.equal(packet.reference.sha256,sha(opaque));assert.equal((await s.op('image-started',{attempt_id:work.attempt_id,executor,evidence:'受控外部图片开始事件',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:sha(opaque)})).status,200);return work;}
 async function accept(work){const receipt=await saveAlphaReturn({packetPath:work.alphaIsolation.path,packageSha256:work.alphaIsolation.sha256,executorId:work.executor,toolArguments:work.toolArguments,rawResult:{image_url:'data:image/png;base64,'+f.png.toString('base64')},observedReferenceSha256:sha(opaque),forwarded:true});return s.op('accept-return',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,result_json_path:receipt.resultJsonPath,expected_result_fingerprint:receipt.resultFingerprint,expected_image_sha256:receipt.imageSha256,forwarded:true,alpha_receipt_path:work.alphaIsolation.save.receiptPath});}
 const first=await alpha('successor-alpha-1');
 assert.equal((await s.op('return-blocked',{attempt_id:first.attempt_id,phase:'alpha',code:'blocked_save_failed',evidence:'受控当前同次原返回尚待补存'})).status,200);
 assert.equal((await s.op('advance',{ready:ready('forbidden-alpha')})).status,409);
 assert.equal((await s.op('inspect')).value.application.authority.status.reserved_calls,2);
 assert.equal((await accept(first)).value.application.status,'saved_pending_review');
 assert.equal((await s.op('reject-reviewed',{component_id:'C01',phase:'alpha',attempt_id:first.attempt_id,candidate_sha256:sha(f.png),reason:'受控透明候选仍有缺口',review:{content_status:'fail',details:'受控外部审核未达到本次透明质量口径'}})).status,200);
 assert.equal((await s.op('advance')).status,409,'剩余alpha需要全新执行者');
 assert.equal((await s.op('advance',{ready:{...ready('inherited-alpha'),fresh:false,fork_turns:'all'}})).status,409);
 assert.equal((await s.op('advance',{ready:{...ready('unverified-alpha'),delegation:undefined}})).status,409);
 assert.equal((await s.op('advance',{ready:ready('successor-alpha-1')})).status,409);
 assert.equal((await s.op('inspect')).value.application.authority.status.reserved_calls,2,'隔离门禁拒绝时不分配新attempt');
 const second=await alpha('successor-alpha-2');assert.notEqual(first.attempt_id,second.attempt_id);assert.notEqual(first.alphaIsolation.path,second.alphaIsolation.path);
 await accept(second);const reviewed=await f.review(s,{work:second,identitySha256:prepared.identitySha256});assert.equal(reviewed.value.application.status,'delivered',JSON.stringify(reviewed.value.application));
 const inspected=await s.op('inspect');assert.equal(inspected.status,200,JSON.stringify(inspected.value));const inspect=inspected.value.application.authority;assert.equal(inspect.status.reserved_calls,3);assert.equal(inspect.status.all_components_delivered,true);assert.equal((await f.complete(s)).status,200);
 const project=(await f.call(f.base)).value;assert.equal(project.componentGeneration.tasks[0].maxCalls,1);assert.equal(project.componentGeneration.tasks[0].events.filter(e=>e.application.work).length,1);assert.equal(project.componentGeneration.tasks[1].maxCalls,3);assert.equal(project.componentGeneration.supplementations.length,1);
 await f.call(f.base+'/save',{});await f.restart();const recovery=await f.call(f.base+'/generation-recovery'),next=recovery.value.tasks.find(r=>r.task.requestId===s.e.requestId);assert.equal(next.remainingCalls,0);assert.equal(next.canContinue,false);assert.equal(next.task.predecessor.lineageCallLimit,4);assert.equal(next.task.attempt.attempt_id,second.attempt_id);assert.deepEqual((await f.call(f.base)).value.componentGeneration.supplementations,project.componentGeneration.supplementations);
});

test('后继两次alpha均内容失败耗尽新增预算后，原owner无需新执行者即可收尾并保留缺件',async t=>{
 const f=await failedPredecessor(t),predecessor=(await f.call(f.base)).value.componentGeneration.tasks[0],s=await startSuccessor(f),prepared=await f.prepare(s),opaque=solidPng();
 assert.equal((await f.save(s,prepared.work,opaque)).status,200);
 assert.equal((await f.review(s,prepared,opaque)).value.application.status,'stage_done');
 let last;
 for(const executor of ['rejected-alpha-1','rejected-alpha-2']){
  const ready={executor,storage_verified:true,fork_turns:'none',fresh:true,delegation:{tool:'collaboration.spawn_agent',forkTurns:'none',toolResult:{task_name:executor},evidence:'受控全新无历史alpha执行者'}};
  const advanced=await s.op('advance',{ready});assert.equal(advanced.status,200,JSON.stringify(advanced.value));assert.equal(advanced.value.application.dispatchGranted,true);last=advanced.value.application.work;
  assert.equal((await s.op('image-started',{attempt_id:last.attempt_id,executor,evidence:'受控外部工具开始',package_sha256:last.alphaIsolation.sha256,observed_reference_sha256:sha(opaque)})).status,200);
  const receipt=await saveAlphaReturn({packetPath:last.alphaIsolation.path,packageSha256:last.alphaIsolation.sha256,executorId:executor,toolArguments:last.toolArguments,rawResult:{image_url:'data:image/png;base64,'+f.png.toString('base64')},observedReferenceSha256:sha(opaque),forwarded:true});
  assert.equal((await s.op('accept-return',{component_id:'C01',phase:'alpha',attempt_id:last.attempt_id,result_json_path:receipt.resultJsonPath,expected_result_fingerprint:receipt.resultFingerprint,expected_image_sha256:receipt.imageSha256,forwarded:true,alpha_receipt_path:last.alphaIsolation.save.receiptPath})).status,200);
  assert.equal((await s.op('reject-reviewed',{component_id:'C01',phase:'alpha',attempt_id:last.attempt_id,candidate_sha256:sha(f.png),reason:'受控透明输出质量失败',review:{content_status:'fail',details:'受控候选未满足冻结透明输出质量要求'}})).status,200);
 }
 const before=(await s.op('inspect')).value.application.authority.status;
 assert.equal(before.reserved_calls,3);assert.equal(before.budget_exhausted,true);assert.equal(before.phase_budget_exhausted,true);assert.equal(before.next_action,'mark_failed_without_resend');
 const closed=await s.op('advance');assert.equal(closed.status,200,JSON.stringify(closed.value));assert.equal(closed.value.application.dispatchGranted,false);assert.equal(closed.value.application.work,undefined);
 const repeated=await s.op('advance');assert.equal(repeated.status,200,JSON.stringify(repeated.value));assert.equal(repeated.value.application.dispatchGranted,false);assert.equal(repeated.value.application.work,undefined);
 const ended=(await s.op('inspect')).value.application.authority.status;assert.equal(ended.reserved_calls,3);assert.equal(ended.workflow_ended,true);assert.deepEqual(ended.failed,['C01']);assert.deepEqual(ended.missing_components,['C01']);
 assert.equal((await s.callback(undefined,'failed',{error:'受控新增3次耗尽，组件质量未合格'})).status,200);
 const image=(await f.call(f.base+'/image-coordination/'+s.e.context.imageCoordinationId)).value;assert.equal(image.owner.state,'released');assert.equal(image.receipt.workflowEnded,true);assert.deepEqual(image.receipt.missing,['C01']);
 const project=(await f.call(f.base)).value,task=project.componentGeneration.tasks.find(task=>task.id===s.e.context.id);
 assert.equal(task.attempt.attempt_id,last.attempt_id);assert.deepEqual(task.executors,[s.owner,'rejected-alpha-1','rejected-alpha-2']);assert.equal(project.versions.length,0);assert.deepEqual(project.componentGeneration.tasks[0],predecessor);
});

test('后继alpha调用未知时保留原attempt与消耗，全新执行者不能重新派发',async t=>{
 const f=await failedPredecessor(t),s=await startSuccessor(f),prepared=await f.prepare(s),opaque=solidPng();
 await f.save(s,prepared.work,opaque);assert.equal((await f.review(s,prepared,opaque)).value.application.status,'stage_done');
 const ready=executor=>({executor,storage_verified:true,fork_turns:'none',fresh:true,delegation:{tool:'collaboration.spawn_agent',forkTurns:'none',toolResult:{task_name:executor},evidence:'受控全新alpha执行者'}});
 const advanced=await s.op('advance',{ready:ready('unknown-alpha')}),work=advanced.value.application.work;assert.equal(advanced.status,200,JSON.stringify(advanced.value));
 assert.equal((await s.op('image-started',{attempt_id:work.attempt_id,executor:work.executor,evidence:'受控外部工具已开始且返回未知',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:sha(opaque)})).status,200);
 assert.equal((await s.callback(undefined,'unknown',{error:'受控外部工具返回未知，核对同一调用'})).status,200);
 assert.equal((await s.op('advance')).status,409);assert.equal((await s.op('advance',{ready:ready('forbidden-unknown-retry')})).status,409);
 const inspected=await s.op('inspect');assert.equal(inspected.status,200,JSON.stringify(inspected.value));assert.equal(inspected.value.application.authority.status.reserved_calls,2);
 const task=(await f.call(f.base)).value.componentGeneration.tasks.find(task=>task.id===s.e.context.id);assert.equal(task.attempt.attempt_id,work.attempt_id);assert.equal(task.inFlight,true);assert.deepEqual(task.executors,[s.owner,'unknown-alpha']);
});

test('原返回材料漂移在审阅、批准及首次图片许可边界均被拒绝',async t=>{
 const f=await failedPredecessor(t),path=f.prepared.work.rawResultPath,original=await readFile(path),changed=JSON.stringify({...JSON.parse(original),output_hint:'受控材料被替换'});
 await writeFile(path,changed);const bad=await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:f.a.e.context.id});assert.equal(bad.status,409,JSON.stringify(bad.value));
 await writeFile(path,original);const proposal=(await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:f.a.e.context.id})).value,input={proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控用户独立批准solid1与alpha2'};
 await writeFile(path,changed);assert.equal((await f.call(f.base+'/fallback-successor/approve',input)).status,409);await writeFile(path,original);
 const approved=await f.call(f.base+'/fallback-successor/approve',input);assert.equal(approved.status,200,JSON.stringify(approved.value));
 const started=await f.call(f.base+'/fallback-successor/start',{approvalId:approved.value.id});assert.equal(started.status,200,JSON.stringify(started.value));
 const envelope=f.envelopes.find(e=>e.requestId===approved.value.requestId),owner='material-check-owner';let n=0;
 const callback=result=>f.call(`/api/component-codex/callback/${envelope.requestId}`,{requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status:'running',result},{authorization:'Bearer '+envelope.callback.token});
 const s={e:envelope,owner,claim:()=>callback({operation:'execution-claim',taskId:envelope.context.id,coordinatorThreadId:envelope.targetThreadId,executorId:owner,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:owner},evidence:'受控新owner'}}),start:()=>callback({operation:'execution-start',taskId:envelope.context.id,coordinatorThreadId:envelope.targetThreadId,executorId:owner,imageCoordinationId:envelope.context.imageCoordinationId,evidence:'受控新owner实际开始'}),op:(operation,args={})=>callback({taskId:envelope.context.id,operationId:'material-'+(++n),operation,arguments:args,coordinatorThreadId:envelope.targetThreadId,executorId:owner,imageCoordinationId:envelope.context.imageCoordinationId})};
 await f.prepare(s,{dispatch:false});await writeFile(path,changed);assert.equal((await s.op('advance',{ready:{executor:owner,storage_verified:true}})).status,409);
 const current=(await f.call(f.base)).value.componentGeneration.tasks.find(t=>t.id===envelope.context.id);assert.equal(current.attempt,undefined);assert.equal(current.events.filter(e=>e.application.work).length,0);await writeFile(path,original);
});
