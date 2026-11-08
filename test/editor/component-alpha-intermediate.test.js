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

test('透明续作公开入口拒绝非合格后继与客户端任意PNG',async t=>{
 const f=await failedPredecessor(t);
 const result=await f.call(f.base+'/alpha-intermediate/proposal',{predecessorTaskId:f.a.e.context.id,path:'arbitrary.png'});
 assert.equal(result.status,409,JSON.stringify(result.value));
 assert.equal((await f.call(f.base+'/alpha-intermediate')).value.dispatchGranted,false);
});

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
test('已审合格中间图独立审阅与批准固定alpha2累计6并保留旧记录',async t=>{
 const f=await failedHeir(t),before=(await f.call(f.base)).value,{proposal,approval}=await approveIntermediate(f);
 assert.deepEqual(proposal.phaseCallLimits,{direct:0,solid:0,alpha:2});assert.equal(proposal.maxCalls,2);assert.deepEqual(proposal.originalBudget,{used:4,maxCalls:4});assert.equal(proposal.lineageCallLimit,6);assert.equal(approval.maxCalls,2);
 const after=(await f.call(f.base)).value;assert.deepEqual(after.componentGeneration.tasks,before.componentGeneration.tasks);assert.deepEqual(after.componentImageCoordination,before.componentImageCoordination);assert.deepEqual(after.componentGeneration.successorApprovals,before.componentGeneration.successorApprovals);
});

async function startIntermediate(f,{approval,proposal}= {}){
 if(!approval)({approval,proposal}=await approveIntermediate(f));
 const result=await f.call(f.base+'/alpha-intermediate/start',{approvalId:approval.id});assert.equal(result.status,200,JSON.stringify(result.value));
 const e=f.envelopes.find(v=>v.requestId===approval.requestId),owner='intermediate-image-owner';assert.ok(e);let n=0;
 const callback=(result,status='running',extra={})=>f.call(`/api/component-codex/callback/${e.requestId}`,{requestId:e.requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:'Bearer '+e.callback.token});
 const claim=(executorId=owner)=>callback({operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{task_name:executorId},evidence:'受控独立透明续作图片级委派'}});
 const op=(operation,args={})=>callback({taskId:e.context.id,operationId:'intermediate-'+(++n),operation,arguments:args,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId});
 return {e,owner,callback,claim,op,approval,proposal,start:()=>callback({operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:owner,imageCoordinationId:e.context.imageCoordinationId,evidence:'受控独立透明制作执行期开始'})};
}
test('透明续作面板审阅批准并从首alpha隔离许可合格补缺到原批次，保存导出重开保留两代历史',async t=>{
 const f=await failedHeir(t,{withAssembly:true,withText:true}),before=(await f.call(f.base)).value,panel=await openComponentPanel({origin:f.origin,token:f.token,project:before}),id=f.s.e.context.id;
 assert.ok(panel.elements.get('intermediate-propose-'+id),'已结束合格中间图的透明续作入口可达');
 await panel.click('intermediate-propose-'+id);assert.ok(panel.elements.get('intermediate-review-'+id),panel.elements.get('generation-status').textContent);
 const text=n=>[n.textContent,...n.children.map(text)].join(' ');assert.match(text(panel.root),/独立新增最多2次/);assert.match(text(panel.root),/谱系总上限 6 次/);
 await panel.click('intermediate-approve-'+id);assert.match(panel.elements.get('generation-status').textContent,/明确批准依据/);
 panel.elements.get('intermediate-evidence-'+id).value='受控实际用户批准已审合格solid透明续作alpha2，累计6';await panel.click('intermediate-approve-'+id);assert.match(panel.elements.get('generation-status').textContent,/独立透明续作已提交工程主聊天/);
 const approved=(await f.call(f.base+'/alpha-intermediate')).value,approval=approved.approvals[0],a=await startIntermediate(f,{approval,proposal:approved.proposals[0]}),prepared=await f.prepare(a,{dispatch:false});
 assert.equal((await a.op('advance',{ready:{executor:a.owner,storage_verified:true}})).status,409,'首alpha禁止沿用图片级owner');
 assert.equal((await a.op('advance',{ready:{...freshReady('bad-alpha'),delegation:undefined}})).status,409,'首alpha需要完整委派依据');
 const advanced=await a.op('advance',{ready:freshReady('new-transparent-alpha-1')});assert.equal(advanced.status,200,JSON.stringify(advanced.value));assert.equal(advanced.value.application.dispatchGranted,true);const work=advanced.value.application.work;
 assert.equal(work.phase,'alpha');assert.equal(work.alphaProtocol,'component-alpha-task-v1');assert.deepEqual((await a.op('inspect')).value.application.authority.stages.map(s=>s.phase),['alpha']);
 const packet=JSON.parse(await readFile(work.alphaIsolation.path));assert.equal(packet.reference.sha256,sha(f.opaque));assert.deepEqual(Object.keys(packet).sort(),['attemptId','executorId','governance','limit','parent','reference','save','schema','toolArguments'].sort());assert.equal(packet.limit,1);
 await alphaReturn(f,a,work,sha(f.opaque));assert.equal((await f.review(a,{...prepared,work})).value.application.status,'delivered');
 assert.equal((await f.complete(a)).status,200);const project=(await f.call(f.base)).value,supplement=project.componentGeneration.supplementations[0];
 assert.equal(supplement.predecessorTaskId,f.a.e.context.id);assert.equal(supplement.intermediateTaskId,f.s.e.context.id);assert.equal(supplement.successorTaskId,a.e.context.id);assert.equal(project.versions.length,1);assert.equal(supplement.sha256,sha(f.png));assert.ok(project.pages[0].instances.some(i=>i.versionId===supplement.versionId));
 assert.deepEqual(project.componentGeneration.tasks.slice(0,2),before.componentGeneration.tasks);assert.deepEqual(project.componentImageCoordination.images.slice(0,2),before.componentImageCoordination.images);assert.deepEqual(project.componentGeneration.successorApprovals,before.componentGeneration.successorApprovals);
 for(const [path,digest]of Object.entries({...approved.proposals[0].snapshot.files,...approved.proposals[0].snapshot.ancestor.files}))assert.equal(sha(await readFile(path)),digest,'旧材料字节保持：'+path);
 const stopped=await a.op('advance',{ready:freshReady('forbidden-after-pass')});assert.equal(stopped.status,200);assert.notEqual(stopped.value.application.dispatchGranted,true);assert.equal(project.componentGeneration.tasks[2].events.filter(e=>e.application?.work).length,1);
 const draft=project.referencePlanning.versions.find(d=>d.digest===f.a.e.context.listDigest),batchResult=await f.call(f.base+'/assembly-batches',{operationId:'transparent-qualified-assembly',pageId:f.p.pages[0].id,listDigest:draft.digest,confirmation:{productionReview:fixtureProductionReview(draft)},members:[{kind:'qualified-version',componentId:'C01',sourceComponentId:supplement.sourceComponentId,versionId:supplement.versionId,assessment:'同一原C01独立透明续作合格版本，完整造型、功能、颜色、材质及状态沿原规格，继续文字独立'}]});assert.equal(batchResult.status,200,JSON.stringify(batchResult.value));const batch=batchResult.value;
 const placement={x:10,y:10,width:120,height:50,rotation:0},plan=await f.call(f.base+'/assembly-plan',{batchId:batch.id,sourceReferenceId:batch.source.id,sourceSha256:batch.source.sha256,evidence:'受控对照原图登记底板与独立文字布局',images:[{componentId:'C01',instanceId:project.componentGeneration.tasks[2].binding.instanceId,versionId:supplement.versionId,referenceBBox:[0,0,80,80],placement,placeExisting:true,z:1,evidence:'受控原尺寸独立底板显示框'}],texts:batch.texts.map(text=>({textRef:text.textRef,placement:{x:35,y:25,width:70,height:25,rotation:0},style:{fontFamily:'sans-serif',fontSize:20,color:'#ffffff',textAlign:'center',fontWeight:400,lineHeight:1.2},z:2,evidence:'受控继续文字独立可编辑层'}))});assert.equal(plan.status,200,JSON.stringify(plan.value));
 const assembled=await f.call(f.base+'/apply-assembly',{batchId:batch.id,planDigest:plan.value.digest,operationId:'transparent-assembly-apply'});assert.equal(assembled.status,200,JSON.stringify(assembled.value));assert.equal(assembled.value.project.pages[0].instances.filter(i=>i.type==='text'&&i.content==='继续').length,1);
 await f.call(f.base+'/save',{});const current=(await f.call(f.base)).value,preparedExport=await f.call(f.base+'/prepare-export',{pageId:f.p.pages[0].id,revision:current.revision});assert.equal(preparedExport.status,200,JSON.stringify(preparedExport.value));assert.deepEqual(Buffer.from(preparedExport.value.assets[0].png,'base64'),f.png);
 const exported=await f.call(f.base+'/finish-export',{exportId:preparedExport.value.id,png:f.png.toString('base64'),fonts:preparedExport.value.layout.layers.filter(l=>l.type==='text').map(l=>({instanceId:l.id,fontFamily:l.style.fontFamily,available:true})),includeProjectBackup:true});assert.equal(exported.status,200,JSON.stringify(exported.value));assert.ok(exported.value.files.includes('project.layerscene.json'));await f.restart();const reopened=(await f.call(f.base)).value;assert.deepEqual(reopened.componentGeneration.supplementations,project.componentGeneration.supplementations);assert.equal(reopened.versions[0].sha256,sha(f.png));assert.equal(reopened.componentGeneration.tasks[2].predecessor.lineageCallLimit,6);assert.equal(f.envelopes.filter(e=>e.requestId===a.e.requestId).length,1);
});

test('透明续作准备保存中断后冷恢复保持同批准身份，并发与重复开始仅投递一次',async t=>{
 const f=await failedHeir(t),approved=await approveIntermediate(f),before=(await f.call(f.base)).value;
 f.service.requestFileIO={rename:async()=>{throw Object.assign(new Error('受控文件系统初始桥认证保存失败'),{code:'EIO'});}};
 assert.equal((await f.call(f.base+'/alpha-intermediate/start',{approvalId:approved.approval.id})).status,503);
 const stranded=(await f.call(f.base)).value.componentGeneration.tasks.find(t=>t.approval.id===approved.approval.id);assert.equal(stranded.preparation.state,'preparing');assert.equal(f.envelopes.filter(e=>e.requestId===approved.approval.requestId).length,0);
 await f.restart();const page=await openEditorPage({origin:f.origin,projectId:f.p.id});t.after(()=>page.dispose());if(!page.$('#project-onboarding').hidden)await page.click('#project-onboarding-later');await page.click('#generation-button');const selector='#intermediate-start-'+f.s.e.context.id;assert.ok(page.$(selector));assert.equal(page.$(selector).disabled,false);
 const results=await Promise.all([page.click(selector),f.call(f.base+'/alpha-intermediate/start',{approvalId:approved.approval.id})]);assert.equal(results[1].status,200,JSON.stringify(results[1].value));assert.match(page.$('#generation-status').textContent,/独立透明续作已提交工程主聊天/);await page.click('#generation-back');assert.equal(page.$('#workflow-panel').hidden,true);
 const after=(await f.call(f.base)).value,next=after.componentGeneration.tasks[2];assert.equal(next.id,stranded.id);assert.equal(next.requestId,stranded.requestId);assert.equal(next.imageCoordinationId,stranded.imageCoordinationId);assert.equal(next.approval.id,approved.approval.id);assert.equal(next.attempt,undefined);assert.equal(f.envelopes.filter(e=>e.requestId===next.requestId).length,1);assert.deepEqual(after.componentGeneration.tasks.slice(0,2),before.componentGeneration.tasks);
 assert.equal((await f.call(f.base+'/alpha-intermediate/proposal',{predecessorTaskId:f.s.e.context.id})).status,409,'活跃批准不能另建竞争续作');assert.equal((await f.call(f.base+'/fallback-successor/proposal',{predecessorTaskId:f.a.e.context.id})).status,409,'新透明批准不重新开放旧solid预算');
 await f.restart();assert.equal((await f.call(f.base+'/alpha-intermediate/start',{approvalId:approved.approval.id})).status,200);assert.equal(f.envelopes.filter(e=>e.requestId===next.requestId).length,1);
});
test('透明续作保全同次保存失败返回，真实失败才重试，两次耗尽后原owner纯收尾',async t=>{
 const f=await failedHeir(t),before=(await f.call(f.base)).value,a=await startIntermediate(f);await f.prepare(a,{dispatch:false});
 let last;
 for(const [index,executor]of ['new-fail-alpha-1','new-fail-alpha-2'].entries()){
  const advanced=await a.op('advance',{ready:freshReady(executor)});assert.equal(advanced.status,200,JSON.stringify(advanced.value));last=advanced.value.application.work;assert.equal(last.phase,'alpha');
  if(index===0){assert.equal((await a.op('image-started',{attempt_id:last.attempt_id,executor:last.executor,evidence:'受控工具已开始后同次返回保存受阻',package_sha256:last.alphaIsolation.sha256,observed_reference_sha256:sha(f.opaque)})).status,200);assert.equal((await a.op('return-blocked',{attempt_id:last.attempt_id,phase:'alpha',code:'blocked_save_failed',evidence:'受控同次原工具对象保存受阻，保持原attempt'})).status,200);assert.equal((await a.op('advance',{ready:freshReady('forbidden-save-resend')})).status,409);assert.equal((await a.op('inspect')).value.application.authority.status.reserved_calls,1);}
  await alphaReturn(f,a,last,sha(f.opaque),{started:index===0});await rejectAlpha(f,a,last);
  if(index===0)assert.equal((await a.op('advance',{ready:freshReady(executor)})).status,409,'失败后仍须另一名新执行者');
 }
 const beforeClose=(await a.op('inspect')).value.application.authority.status;assert.equal(beforeClose.reserved_calls,2);assert.equal(beforeClose.next_action,'mark_failed_without_resend');
 const closed=await a.op('advance');assert.equal(closed.status,200,JSON.stringify(closed.value));assert.equal(closed.value.application.dispatchGranted,false);assert.equal(closed.value.application.work,undefined);
 assert.equal((await a.callback(undefined,'failed',{error:'受控新增alpha2耗尽且透明质量失败，保留原缺件'})).status,200);
 const project=(await f.call(f.base)).value;assert.equal(project.componentImageCoordination.images[2].owner.state,'released');assert.deepEqual(project.componentImageCoordination.images[2].receipt.missing,['C01']);assert.deepEqual(project.componentGeneration.tasks.slice(0,2),before.componentGeneration.tasks);assert.equal(project.versions.length,0);
 await f.restart();const recovery=await f.call(f.base+'/generation-recovery'),current=recovery.value.tasks.find(r=>r.task.id===a.e.context.id);assert.equal(current.canContinue,false);assert.equal(current.remainingCalls,0);assert.equal(current.task.attempt.attempt_id,last.attempt_id);assert.equal(current.task.predecessor.lineageCallLimit,6);
});

test('原批次暂停和两代历史漂移分别阻止审阅、批准与首派发，未知仍锁定原attempt',async t=>{
 const f=await failedHeir(t,{withAssembly:true}),path=f.base+'/alpha-intermediate/proposal',input={predecessorTaskId:f.s.e.context.id};
 await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:false});assert.equal((await f.call(path,input)).status,409);await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:true});
 const proposal=(await f.call(path,input)).value,solid=proposal.snapshot.authority.intermediate.candidate_path,original=await readFile(solid),approve={proposalId:proposal.id,digest:proposal.digest,actor:'user',evidence:'受控用户批准原合格中间图新增alpha2'};
 await writeFile(solid,Buffer.concat([original,Buffer.from('controlled-drift')]));assert.equal((await f.call(f.base+'/alpha-intermediate/approve',approve)).status,409);await writeFile(solid,original);
 const approvalResult=await f.call(f.base+'/alpha-intermediate/approve',approve);assert.equal(approvalResult.status,200,JSON.stringify(approvalResult.value));const a=await startIntermediate(f,{approval:approvalResult.value,proposal});await f.prepare(a,{dispatch:false});
 const directRaw=f.prepared.work.rawResultPath,direct=await readFile(directRaw);await writeFile(directRaw,Buffer.concat([direct,Buffer.from(' ')]));assert.equal((await a.op('advance',{ready:freshReady('forbidden-drift')})).status,409);assert.equal((await a.op('inspect')).value.application.authority.status.reserved_calls,0);await writeFile(directRaw,direct);
 const advanced=await a.op('advance',{ready:freshReady('unknown-new-alpha')});assert.equal(advanced.status,200,JSON.stringify(advanced.value));const work=advanced.value.application.work;
 assert.equal((await a.op('image-started',{attempt_id:work.attempt_id,executor:work.executor,evidence:'受控图片开始后返回未知',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:sha(f.opaque)})).status,200);
 assert.equal((await a.callback(undefined,'unknown',{error:'受控原工具返回未知，保留唯一attempt和消耗'})).status,200);
 assert.equal((await a.op('advance',{ready:freshReady('forbidden-unknown-resend')})).status,409);assert.equal((await f.call(path,input)).status,409);
 const project=(await f.call(f.base)).value;assert.equal(project.componentGeneration.tasks[2].attempt.attempt_id,work.attempt_id);assert.equal(project.componentGeneration.tasks[2].inFlight,true);assert.equal((await a.op('inspect')).value.application.authority.status.reserved_calls,1);assert.equal(f.envelopes.filter(e=>e.requestId===a.e.requestId).length,1);
});
test('原批次暂停后透明续作迟到合格返回原版保全，恢复只应用同一补缺版本',async t=>{
 const f=await failedHeir(t,{withAssembly:true}),before=(await f.call(f.base)).value,a=await startIntermediate(f),prepared=await f.prepare(a,{dispatch:false}),advanced=await a.op('advance',{ready:freshReady('late-new-alpha')});assert.equal(advanced.status,200,JSON.stringify(advanced.value));const work=advanced.value.application.work;
 assert.equal((await a.op('image-started',{attempt_id:work.attempt_id,executor:work.executor,evidence:'受控暂停前已发出图片工具',package_sha256:work.alphaIsolation.sha256,observed_reference_sha256:sha(f.opaque)})).status,200);
 await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:false});
 const receipt=await saveAlphaReturn({packetPath:work.alphaIsolation.path,packageSha256:work.alphaIsolation.sha256,executorId:work.executor,toolArguments:work.toolArguments,rawResult:{image_url:'data:image/png;base64,'+f.png.toString('base64'),output_hint:work.attempt_id},observedReferenceSha256:sha(f.opaque),forwarded:true});
 assert.equal((await a.op('accept-return',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,result_json_path:receipt.resultJsonPath,expected_result_fingerprint:receipt.resultFingerprint,expected_image_sha256:receipt.imageSha256,forwarded:true,alpha_receipt_path:work.alphaIsolation.save.receiptPath})).status,200);
 assert.equal((await f.review(a,{...prepared,work})).value.application.status,'delivered');assert.equal((await f.complete(a)).status,200);
 const paused=(await f.call(f.base)).value;assert.equal(paused.versions.length,1);assert.equal(paused.componentGeneration.tasks[2].deferredApplication,true);assert.deepEqual(paused.pages,before.pages);assert.equal(paused.componentGeneration.supplementations[0].predecessorTaskId,f.a.e.context.id);
 await f.call(f.base+'/advance-assembly',{batchId:f.batch.id,enabled:true});const after=(await f.call(f.base)).value;assert.equal(after.versions.length,1);assert.equal(after.componentGeneration.tasks[2].deferredApplication,false);assert.equal(after.pages[0].instances.length,1);assert.deepEqual(after.componentGeneration.tasks.slice(0,2),before.componentGeneration.tasks);
});
