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
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const specIds=['subject','geometry','appearance','details','exclusions','completion','effects'];
function solidPng(){
 const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const chunk=(type,data)=>{const name=Buffer.from(type),body=Buffer.concat([name,data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE(crc(body),out.length-4);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(16);header.writeUInt32BE(16,4);header[8]=8;header[9]=6;
 const pixels=Buffer.alloc(16*65);for(let y=0;y<16;y++)for(let x=0;x<16;x++){const i=y*65+1+x*4,inside=x>=4&&x<12&&y>=4&&y<12;pixels[i]=pixels[i+1]=pixels[i+2]=inside?255:0;pixels[i+3]=255;}
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}

async function fixture(t,{maxCalls=1,single=false,withAssembly=false,withText=false}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-image-coordination-')),envelopes=[];let service=new ProjectService(root);
 const makeServer=()=>createEditorServer({root,service,codex:{routing:false,componentExecution:true,executionScheduling:true,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs:600000,transport:{async submit(e){envelopes.push(e);return {};}}}});
 let server=makeServer();
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true,maxRetries:5});});
 let origin=`http://127.0.0.1:${server.address().port}`,token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,input,headers={})=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 const p=await service.create({name:'单图顺序制作协议',width:160,height:96}),planning=createReferencePlanning(service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(p.id,{pageId:p.pages[0].id,name:'源图.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references.at(-1);
 const {context}=await planning.hooks.prepareRequest({requestId:'analysis',text:'受控外部分析',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'普通底板',description:'完整独立普通底板；排除普通文字继续',outputType:'透明PNG',englishName:'plate'},{id:'C02',name:'关闭按钮',description:'独立关闭按钮',outputType:'透明PNG',englishName:'close'}].filter(row=>!single||row.id==='C01'),ordinaryTexts:withText?[{content:'继续',classification:'fixed',owner:'独立文字层'}]:[],artworkTexts:[],completions:[],ambiguities:[]}});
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
  const identity={...r.value.application.authority,observation:{status:'observed',location:'受控外部观察独立主体',reference_sha256:r.value.application.authority.reference_sha256},visual_spec:Object.fromEntries(specIds.map(id=>[id,id==='exclusions'?'排除普通文字继续和相邻组件':'受控夹具独立主体完整结构外观'])),effects_kind:'none'};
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

const freshReady=executor=>({executor,storage_verified:true,fork_turns:'none',fresh:true,delegation:{tool:'collaboration.spawn_agent',forkTurns:'none',toolResult:{task_name:executor},evidence:'受控全新无历史alpha执行者'}});
async function alphaReturn(f,a,work,referenceSha,{started=false}={}){
 if(!started)assert.equal((await a.op('image-started',{attempt_id:work.attempt_id,executor:work.executor,evidence:'受控外部图片开始',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:referenceSha})).status,200);
 const receipt=await saveAlphaReturn({packetPath:work.alphaIsolation.path,packageSha256:work.alphaIsolation.sha256,executorId:work.executor,toolArguments:work.toolArguments,rawResult:{image_url:'data:image/png;base64,'+f.png.toString('base64'),output_hint:work.attempt_id},observedReferenceSha256:referenceSha,forwarded:true});
 const accepted=await a.op('accept-return',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,result_json_path:receipt.resultJsonPath,expected_result_fingerprint:receipt.resultFingerprint,expected_image_sha256:receipt.imageSha256,forwarded:true,alpha_receipt_path:work.alphaIsolation.save.receiptPath});assert.equal(accepted.status,200,JSON.stringify(accepted.value));
}
async function rejectAlpha(f,a,work){const result=await a.op('reject-reviewed',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,candidate_sha256:sha(f.png),reason:'受控实心内面错误出现透明孔洞',review:{content_status:'fail',details:'受控外部观察未满足完整实心主体'}});assert.equal(result.status,200,JSON.stringify(result.value));}
async function failedHeir(t,options={}){
 const f=await failedPredecessor(t,options),s=await startSuccessor(f),prepared=await f.prepare(s),opaque=solidPng();
 assert.equal((await f.save(s,prepared.work,opaque)).status,200);assert.equal((await f.review(s,prepared,opaque)).value.application.status,'stage_done');
 for(const executor of ['old-alpha-1','old-alpha-2']){const advanced=await s.op('advance',{ready:freshReady(executor)});assert.equal(advanced.status,200,JSON.stringify(advanced.value));const work=advanced.value.application.work;await alphaReturn(f,s,work,sha(opaque));await rejectAlpha(f,s,work);}
 assert.equal((await s.op('advance')).value.application.dispatchGranted,false);
 assert.equal((await s.callback(undefined,'failed',{error:'受控后继3次已耗尽，透明质量失败'})).status,200);
 return {...f,s,opaque,solidPrepared:prepared,get origin(){return f.origin;},get token(){return f.token;},get service(){return f.service;}};
}
async function approveIntermediate(f){
 const proposal=await f.call(f.base+'/alpha-intermediate/proposal',{predecessorTaskId:f.s.e.context.id});assert.equal(proposal.status,200,JSON.stringify(proposal.value));
 const approval=await f.call(f.base+'/alpha-intermediate/approve',{proposalId:proposal.value.id,digest:proposal.value.digest,actor:'user',evidence:'受控实际用户批准复用已审solid新增alpha2，累计6'});assert.equal(approval.status,200,JSON.stringify(approval.value));return {proposal:proposal.value,approval:approval.value};
}
async function startIntermediate(f,{approval,proposal}= {}){
 if(!approval)({approval,proposal}=await approveIntermediate(f));
 const result=await f.call(f.base+'/alpha-intermediate/start',{approvalId:approval.id});assert.equal(result.status,200,JSON.stringify(result.value));
 const e=f.envelopes.find(v=>v.requestId===approval.requestId),owner='intermediate-image-owner';assert.ok(e);let n=0;
 const callback=(result,status='running',extra={})=>f.call(`/api/component-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:'Bearer '+e.callback.token});
 const claim=(executorId=owner)=>callback({operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{task_name:executorId},evidence:'受控独立透明续作图片级委派'}});
 const op=(operation,args={})=>callback({taskId:e.context.id,operationId:'intermediate-'+(++n),operation,arguments:args,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId});
 return {e,owner,callback,claim,op,approval,proposal,start:()=>callback({operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId,evidence:'受控独立透明制作执行期开始'})};
}

async function endedIntermediate(t,options={}){
 const f=await failedHeir(t,options),a=await startIntermediate(f),prepared=await f.prepare(a,{dispatch:false});
 for(let n=0;n<2;n++){const r=await a.op('advance',{ready:freshReady('intermediate-alpha-'+n)});assert.equal(r.status,200,JSON.stringify(r.value));const work=r.value.application.work;await alphaReturn(f,a,work,sha(f.opaque));await rejectAlpha(f,a,work);}
 assert.equal((await a.op('advance')).value.application.dispatchGranted,false);assert.equal((await a.callback(undefined,'failed',{error:'受控透明续作2次失败结束'})).status,200);
 return {...f,aIntermediate:a,get service(){return f.service;},get origin(){return f.origin;},get token(){return f.token;}};
}
async function approvedSingle(f){
 const r=await f.call(f.base+'/alpha-single/proposal',{predecessorTaskId:f.aIntermediate.e.context.id});assert.equal(r.status,200,JSON.stringify(r.value));
 const approved=await f.call(f.base+'/alpha-single/approve',{proposalId:r.value.id,digest:r.value.digest,actor:'user',evidence:'受控明确批准单次alpha，历史6新增1累计7'});assert.equal(approved.status,200,JSON.stringify(approved.value));
 return {proposal:r.value,approval:approved.value};
}
test('公开单次续作冻结历史6与alpha1累计7，方向替换及未知冷恢复均保留唯一attempt',async t=>{
 const f=await endedIntermediate(t),before=(await f.call(f.base)).value,{proposal,approval}=await approvedSingle(f);
 assert.deepEqual(proposal.phaseCallLimits,{direct:0,solid:0,alpha:1});assert.equal(proposal.maxCalls,1);assert.deepEqual(proposal.originalBudget,{used:6,maxCalls:6});assert.equal(proposal.lineageCallLimit,7);assert.deepEqual(proposal.historicalBudgets.map(b=>b.used),[1,3,2]);assert.equal(approval.maxCalls,1);
 assert.deepEqual((await f.call(f.base)).value.componentGeneration.tasks,before.componentGeneration.tasks);
 const a=await startSingle(f,{proposal,approval});await f.prepare(a,{dispatch:false});
 const advanced=await a.op('advance',{ready:freshReady('single-unknown-alpha')});assert.equal(advanced.status,200,JSON.stringify(advanced.value));const work=advanced.value.application.work;
 assert.equal((await a.op('image-started',{attempt_id:work.attempt_id,executor:work.executor,evidence:'受控唯一图片许可开始后未知',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:sha(f.opaque)})).status,200);
 const replaced=await f.call(f.base+'/direction-replacements',{intent:'replace',confirmed:true,operationId:'single-replace',requirements:'受控新方向要求，原已发返回保全',targets:[{requestId:a.e.requestId}]});assert.equal(replaced.status,200,JSON.stringify(replaced.value));
 assert.equal((await a.op('advance',{ready:freshReady('forbidden-replaced')})).status,409);
 assert.equal((await a.callback(undefined,'unknown',{error:'受控原工具返回未知，保留单次事务'})).status,200);
 await f.restart();assert.equal((await f.call(f.base+'/alpha-single/start',{approvalId:approval.id})).status,200);assert.equal((await f.call(f.base+'/alpha-single/proposal',{predecessorTaskId:f.aIntermediate.e.context.id})).status,409);
 const current=(await f.call(f.base)).value.componentGeneration.tasks.at(-1);assert.equal(current.attempt.attempt_id,work.attempt_id);assert.equal(current.requestStatus,'unknown');assert.equal(current.inFlight,true);assert.equal(f.envelopes.filter(e=>e.requestId===a.e.requestId).length,1);
 assert.equal((await a.op('advance',{ready:freshReady('forbidden-unknown-rebirth')})).status,409);
 const inspection=await a.op('inspect');assert.equal(inspection.value.application.authority.status.reserved_calls,1);
});

async function startSingle(f,{approval,proposal}= {}){
 if(!approval)({approval,proposal}=await approvedSingle(f));
 const result=await f.call(f.base+'/alpha-single/start',{approvalId:approval.id});assert.equal(result.status,200,JSON.stringify(result.value));
 const e=f.envelopes.find(v=>v.requestId===approval.requestId),owner='single-image-owner';assert.ok(e);let n=0;
 const callback=(result,status='running',extra={})=>f.call(`/api/component-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:'Bearer '+e.callback.token});
 const claim=(executorId=owner)=>callback({operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{task_name:executorId},evidence:'受控独立透明续作图片级委派'}});
 const op=(operation,args={})=>callback({taskId:e.context.id,operationId:'single-'+(++n),operation,arguments:args,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId});
 return {e,owner,callback,claim,op,approval,proposal,start:()=>callback({operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId,evidence:'受控独立透明制作执行期开始'})};
}

test('根批次明确装配完整谱系的合格单次续作，独立文字、保存冷重开与重复收尾保持原历史',async t=>{
 const f=await endedIntermediate(t,{withAssembly:true,withText:true}),before=(await f.call(f.base)).value;
 const a=await startSingle(f),prepared=await f.prepare(a,{dispatch:false}),advanced=await a.op('advance',{ready:freshReady('assembly-single-alpha')});
 assert.equal(advanced.status,200,JSON.stringify(advanced.value));const work=advanced.value.application.work;
 await alphaReturn(f,a,work,sha(f.opaque));assert.equal((await f.review(a,{...prepared,work})).value.application.status,'delivered');assert.equal((await f.complete(a)).status,200);
 const delivered=(await f.call(f.base)).value,supplement=delivered.componentGeneration.supplementations[0],task=delivered.componentGeneration.tasks.at(-1);
 const state=(await f.call(f.base+'/assembly-state/'+f.batch.id)).value;
 assert.equal(state.qualified,1,'根批次应识别合格补缺而保持原失败任务');assert.deepEqual(state.missing,[]);assert.equal(state.members[0].versionId,supplement.versionId);assert.equal(state.members[0].instanceId,task.binding.instanceId);assert.equal(state.members[0].status,'pending_placement');
 assert.equal(state.closeout.gaps.some(g=>g.kind==='component'),false);assert.equal(state.closeout.gaps.some(g=>g.kind==='placement'),true);
 const production=(await f.call(f.base+'/continuous-state/'+f.p.pages[0].id)).value;
 assert.equal(production.scope.members[0].qualified,true,'原制作范围须投影已合格补缺');assert.equal(production.cards[0].status,'qualified');assert.equal(production.cards[0].error,null,'当前合格卡片不展示前驱缺件错误');assert.equal(state.members[0].error,null);
 const plan=await f.call(f.base+'/assembly-plan',{batchId:f.batch.id,sourceReferenceId:f.batch.source.id,sourceSha256:f.batch.source.sha256,evidence:'受控实际独立源框与交付显示框',images:[{componentId:'C01',instanceId:task.binding.instanceId,versionId:supplement.versionId,referenceBBox:prepared.identity.bbox,placement:{x:12,y:18,width:120,height:45,rotation:0},z:0,placeExisting:true,evidence:'合格补缺版本的明确已有实例'}],texts:[{textRef:f.batch.texts[0].textRef,createNew:true,style:{fontFamily:'sans-serif',fontSize:20,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},placement:{x:30,y:25,width:80,height:20,rotation:0},z:1,evidence:'独立普通文字'}]});
 assert.equal(plan.status,200,JSON.stringify(plan.value));
 const input={batchId:f.batch.id,planDigest:plan.value.digest,operationId:'apply-qualified-supplement'},applied=await f.call(f.base+'/apply-assembly',input);assert.equal(applied.status,200,JSON.stringify(applied.value));
 assert.equal(applied.value.state.members[0].status,'placed');assert.equal(applied.value.state.texts[0].status,'placed');assert.equal(applied.value.state.status,'awaiting_layout_review');
 const image=applied.value.project.pages[0].instances.find(i=>i.id===task.binding.instanceId);assert.deepEqual([image.x,image.y,image.width,image.height],[12,18,120,45]);
 assert.equal(applied.value.project.pages[0].instances.filter(i=>i.type==='text'&&i.content==='继续').length,1);assert.deepEqual(applied.value.project.componentGeneration.tasks.slice(0,3),before.componentGeneration.tasks);
 assert.deepEqual(applied.value.project.componentGeneration.tasks.at(-1).binding,task.binding);assert.deepEqual(await f.service.asset(f.p.id,supplement.versionId),f.png);
 await f.call(f.base+'/save',{});await f.restart();const reopened=await f.call(f.base+'/assembly-state/'+f.batch.id);assert.equal(reopened.value.members[0].status,'placed');
 const repeated=await f.call(f.base+'/apply-assembly',input);assert.equal(repeated.status,200);assert.equal(repeated.value.replayed,true);assert.deepEqual(repeated.value.project.pages,applied.value.project.pages);assert.deepEqual(repeated.value.project.componentGeneration.tasks.slice(0,3),before.componentGeneration.tasks);
 await t.test('根谱系的暂停、替换、归属漂移和PNG漂移阻止旧方案应用',async()=>{
  const observed=await f.call(f.base+'/assembly-plan',{...plan.value,images:plan.value.images.map(m=>({...m,placement:{...m.placement,x:44}})),texts:[]});assert.equal(observed.status,200,JSON.stringify(observed.value));
  const safe=(await f.call(f.base)).value,attempt=n=>f.call(f.base+'/apply-assembly',{batchId:f.batch.id,planDigest:observed.value.digest,operationId:'guard-supplement-'+n});
  const restore=async project=>{await writeFile(join(f.service.directory(f.p.id),'project.json'),JSON.stringify(project));assert.equal((await f.call(f.base+'/open',{})).status,200);};
  const mutations=[
   ['前驱owner未释放',p=>{p.componentImageCoordination.images.find(i=>i.id===p.componentGeneration.tasks[0].imageCoordinationId).owner.state='running';}],
   ['根补缺跨页面',p=>{p.componentGeneration.supplementations[0].pageId='other-page';}],
   ['补缺版本摘要漂移',p=>{p.componentGeneration.supplementations[0].sha256='0'.repeat(64);}],
   ['完整谱系倒序',p=>{p.componentGeneration.supplementations[0].lineageTaskIds.reverse();}],
   ['直接前驱请求伪造',p=>{p.componentGeneration.tasks.at(-1).predecessor.requestId='other-request';}],
   ['祖先源图漂移',p=>{p.componentGeneration.tasks[1].source.sha256='0'.repeat(64);}],
   ['祖先契约漂移',p=>{p.componentGeneration.tasks[1].contractSha256='0'.repeat(64);}],
   ['祖先根身份漂移',p=>{p.componentGeneration.tasks[2].predecessor.rootTaskId='other-root';}],
   ['祖先批准漂移',p=>{p.componentGeneration.tasks[1].approval.maxCalls=4;}],
   ['根批次成员批准越界',p=>{p.sceneAssembly.batches[0].members[0].approvalId='other-approval';}],
   ['未合格图级回执',p=>{p.componentImageCoordination.images.at(-1).receipt.members[0].qualified=false;}],
   ['版本attempt伪造',p=>{p.versions[0].generation.attemptId='other-attempt';}],
   ['重复补缺歧义',p=>{p.componentGeneration.supplementations.push({...p.componentGeneration.supplementations[0],id:'other-supplement'});}]
  ];
  for(const [index,[name,mutate]]of mutations.entries()){const changed=structuredClone(safe);mutate(changed);await restore(changed);const invalid=(await f.call(f.base+'/assembly-state/'+f.batch.id)).value;assert.equal(invalid.qualified,0,name);const denied=await attempt('lineage-'+index);assert.equal(denied.status,409,name+JSON.stringify(denied.value));assert.deepEqual((await f.call(f.base)).value.pages,safe.pages,name);}
  await restore(safe);assert.equal((await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:false})).status,200);assert.equal((await attempt('paused')).status,409);assert.deepEqual((await f.call(f.base)).value.pages,safe.pages);
  await restore(safe);const replaced=await f.call(f.base+'/direction-replacements',{intent:'replace',confirmed:true,operationId:'replace-root-assembly',requirements:'受控根方向已替换，保全原补缺素材',targets:[{requestId:f.a.e.requestId}]});assert.equal(replaced.status,200);assert.equal((await attempt('replaced')).status,409);assert.deepEqual((await f.call(f.base)).value.pages,safe.pages);
  await restore(safe);const assetPath=join(f.service.directory(f.p.id),safe.versions[0].originalFile),bytes=await readFile(assetPath);await writeFile(assetPath,Buffer.concat([bytes,Buffer.from('controlled-drift')]));
  const corrupted=await attempt('png-drift');assert.equal(corrupted.status,200,JSON.stringify(corrupted.value));assert.equal(corrupted.value.state.members[0].production,'asset_missing');assert.deepEqual(corrupted.value.project.pages,safe.pages);await writeFile(assetPath,bytes);
  const restored=await attempt('restored-original');assert.equal(restored.status,200,JSON.stringify(restored.value));assert.equal(restored.value.state.members[0].status,'placed');assert.deepEqual(await f.service.asset(f.p.id,supplement.versionId),f.png);assert.deepEqual(restored.value.project.componentGeneration.tasks.slice(0,3),before.componentGeneration.tasks);
 });
});

test('根方向替换后单次透明迟到合格保全原版本，恢复批次和冷重开均不自动应用旧方向',async t=>{
 const f=await endedIntermediate(t,{withAssembly:true}),approved=await approvedSingle(f),before=(await f.call(f.base)).value;
 const a=await startSingle(f,approved),prepared=await f.prepare(a,{dispatch:false});
 const advanced=await a.op('advance',{ready:freshReady('single-root-replaced-alpha')});assert.equal(advanced.status,200,JSON.stringify(advanced.value));const work=advanced.value.application.work;
 assert.equal((await a.op('image-started',{attempt_id:work.attempt_id,executor:work.executor,evidence:'受控原方向唯一alpha已发出',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:sha(f.opaque)})).status,200);
 const replacement=await f.call(f.base+'/direction-replacements',{intent:'replace',confirmed:true,operationId:'single-root-replace',requirements:'受控明确替换根方向，保全已发出的原返回',targets:[{requestId:f.a.e.requestId}]});assert.equal(replacement.status,200,JSON.stringify(replacement.value));
 assert.deepEqual(replacement.value.replacement.affected.map(item=>item.requestId),[f.a.e.requestId]);
 assert.equal((await a.op('advance',{ready:freshReady('forbidden-root-replaced-alpha')})).status,409);
 await alphaReturn(f,a,work,sha(f.opaque),{started:true});assert.equal((await f.review(a,{...prepared,work})).value.application.status,'delivered');assert.equal((await a.op('inspect')).value.application.authority.status.reserved_calls,1);
 const completed=await f.complete(a);assert.equal(completed.status,200,JSON.stringify(completed.value));
 const project=(await f.call(f.base)).value,task=project.componentGeneration.tasks.at(-1),version=project.versions[0],supplement=project.componentGeneration.supplementations[0];
 assert.deepEqual(project.pages,before.pages,'祖先旧方向的合格返回应保存原版本，当前画布保持');assert.equal(task.binding,undefined);assert.notEqual(task.deferredApplication,true);assert.equal(task.deliveredVersionId,version.id);
 assert.equal(version.generation.taskId,a.e.context.id);assert.equal(version.generation.originalResult,work.rawResultPath);assert.deepEqual(await f.service.asset(f.p.id,version.id),f.png);
 assert.equal(supplement.predecessorTaskId,f.a.e.context.id);assert.deepEqual(supplement.lineageTaskIds,[f.a.e.context.id,f.s.e.context.id,f.aIntermediate.e.context.id]);assert.equal(supplement.versionId,version.id);
 assert.deepEqual(project.componentGeneration.tasks.slice(0,3),before.componentGeneration.tasks);
 for(const snap of [approved.proposal.snapshot,approved.proposal.snapshot.ancestor,approved.proposal.snapshot.root])for(const [path,digest]of Object.entries(snap.files))assert.equal(sha(await readFile(path)),digest);
 assert.notEqual((await a.op('advance',{ready:freshReady('forbidden-after-replaced-pass')})).value.application?.dispatchGranted,true);
 await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:false});await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:true});
 await f.call(f.base+'/save',{});await f.restart();const reopened=(await f.call(f.base)).value;
 assert.deepEqual(reopened.pages,before.pages);assert.deepEqual(reopened.componentGeneration.supplementations,project.componentGeneration.supplementations);assert.equal(reopened.componentGeneration.tasks.at(-1).predecessor.lineageCallLimit,7);assert.equal(f.envelopes.filter(e=>e.requestId===a.e.requestId).length,1);
});

test('单次批准保存中断冷恢复及并发沿同身份，唯一fresh alpha保全保存失败返回后合格补根并保存重开',async t=>{
 const f=await endedIntermediate(t,{withAssembly:true,withText:true});
 assert.equal((await f.call(f.base+'/text',{pageId:f.p.pages[0].id,name:'普通按钮文字',content:'继续'})).status,200);
 const textLayer=(await f.call(f.base)).value.pages[0].instances.at(-1);assert.equal((await f.call(f.base+'/transform',{pageId:f.p.pages[0].id,instanceId:textLayer.id,changes:{x:33,y:21,width:90,height:35}})).status,200);
 const before=(await f.call(f.base)).value;
 await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:false});assert.equal((await f.call(f.base+'/alpha-single/proposal',{predecessorTaskId:f.aIntermediate.e.context.id})).status,409);await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:true});
 for(const old of [f.a,f.s,f.aIntermediate]){const path=before.componentGeneration.tasks.find(task=>task.id===old.e.context.id).events.find(e=>e.rawResultSha256).input.arguments.result_json_path;const bytes=await readFile(path);await writeFile(path,Buffer.concat([bytes,Buffer.from('controlled-drift')]));assert.equal((await f.call(f.base+'/alpha-single/proposal',{predecessorTaskId:f.aIntermediate.e.context.id})).status,409);await writeFile(path,bytes);}
 const approved=await approvedSingle(f);
 f.service.requestFileIO={rename:async()=>{throw Object.assign(new Error('受控新请求认证保存中断'),{code:'EIO'});}};
 assert.equal((await f.call(f.base+'/alpha-single/start',{approvalId:approved.approval.id})).status,503);
 const stranded=(await f.call(f.base)).value.componentGeneration.tasks.at(-1);assert.equal(stranded.preparation.state,'preparing');
 await f.restart();const attempts=await Promise.all([f.call(f.base+'/alpha-single/start',{approvalId:approved.approval.id}),f.call(f.base+'/alpha-single/start',{approvalId:approved.approval.id})]);for(const result of attempts)assert.equal(result.status,200,JSON.stringify(result.value));
 const a=await startSingle(f,approved);assert.equal(a.e.context.id,stranded.id);assert.equal(a.e.context.continuationKind,'alpha-single');assert.equal(f.envelopes.filter(e=>e.requestId===a.e.requestId).length,1);
 assert.equal((await f.call(f.base+'/alpha-single/proposal',{predecessorTaskId:f.aIntermediate.e.context.id})).status,409);
 assert.equal((await f.call(f.base+'/alpha-intermediate/proposal',{predecessorTaskId:f.s.e.context.id})).status,409);
 const prepared=await f.prepare(a,{dispatch:false});assert.equal((await a.op('advance',{ready:{executor:a.owner,storage_verified:true}})).status,409);
 const advanced=await a.op('advance',{ready:freshReady('single-alpha-one')});assert.equal(advanced.status,200,JSON.stringify(advanced.value));const work=advanced.value.application.work;
 assert.deepEqual(Object.keys(work.toolArguments).sort(),['prompt','referenced_image_paths','transparent_background']);assert.equal(work.toolArguments.transparent_background,true);assert.equal(work.toolArguments.referenced_image_paths.length,1);assert.equal(JSON.parse(await readFile(work.alphaIsolation.path)).limit,1);
 assert.equal((await a.op('image-started',{attempt_id:work.attempt_id,executor:work.executor,evidence:'受控单次返回保存中断',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:sha(f.opaque)})).status,200);
 assert.equal((await a.op('return-blocked',{attempt_id:work.attempt_id,phase:'alpha',code:'blocked_save_failed',evidence:'同次原返回尚待保存'})).status,200);
 assert.equal((await a.op('advance',{ready:freshReady('forbidden-save-rebirth')})).status,409);
 await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:false});
 await alphaReturn(f,a,work,sha(f.opaque),{started:true});assert.equal((await f.review(a,{...prepared,work})).value.application.status,'delivered');assert.equal((await f.complete(a)).status,200);
 const paused=(await f.call(f.base)).value;assert.equal(paused.componentGeneration.tasks.at(-1).deferredApplication,true);assert.deepEqual(paused.pages,before.pages);
 const supplement=paused.componentGeneration.supplementations[0];assert.equal(supplement.predecessorTaskId,f.a.e.context.id);assert.deepEqual(supplement.lineageTaskIds,[f.a.e.context.id,f.s.e.context.id,f.aIntermediate.e.context.id]);assert.equal(supplement.successorTaskId,a.e.context.id);assert.equal(supplement.sha256,sha(f.png));
 await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:true});const project=(await f.call(f.base)).value;assert.equal(project.componentGeneration.tasks.at(-1).deferredApplication,false);assert.equal(project.versions.length,1);assert.ok(project.pages[0].instances.some(i=>i.versionId===supplement.versionId));assert.deepEqual(project.componentGeneration.tasks.slice(0,3),before.componentGeneration.tasks);
 for(const snap of [approved.proposal.snapshot,approved.proposal.snapshot.ancestor,approved.proposal.snapshot.root])for(const [path,digest]of Object.entries(snap.files))assert.equal(sha(await readFile(path)),digest);
 assert.deepEqual(await f.service.asset(f.p.id,supplement.versionId),f.png);assert.notEqual((await a.op('advance',{ready:freshReady('forbidden-after-pass')})).value.application.dispatchGranted,true);
 assert.deepEqual(project.pages[0].instances.filter(i=>i.type==='text'),before.pages[0].instances.filter(i=>i.type==='text'));
 await f.call(f.base+'/save',{});const current=(await f.call(f.base)).value,preparedExport=await f.call(f.base+'/prepare-export',{pageId:f.p.pages[0].id,revision:current.revision});assert.equal(preparedExport.status,200,JSON.stringify(preparedExport.value));assert.deepEqual(Buffer.from(preparedExport.value.assets[0].png,'base64'),f.png);
 const exported=await f.call(f.base+'/finish-export',{exportId:preparedExport.value.id,png:f.png.toString('base64'),fonts:preparedExport.value.layout.layers.filter(l=>l.type==='text').map(l=>({instanceId:l.id,fontFamily:l.style.fontFamily,available:true})),includeProjectBackup:true});assert.equal(exported.status,200,JSON.stringify(exported.value));assert.ok(exported.value.files.includes('project.layerscene.json'));
 await f.restart();const reopened=(await f.call(f.base)).value;assert.equal(reopened.componentGeneration.tasks.at(-1).predecessor.lineageCallLimit,7);assert.deepEqual(reopened.pages[0].instances.filter(i=>i.type==='text'),before.pages[0].instances.filter(i=>i.type==='text'));assert.deepEqual(reopened.componentGeneration.supplementations,project.componentGeneration.supplementations);assert.deepEqual(await f.service.asset(f.p.id,supplement.versionId),f.png);assert.equal(f.envelopes.filter(e=>e.requestId===a.e.requestId).length,1);
});
