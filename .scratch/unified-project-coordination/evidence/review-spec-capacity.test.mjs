import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {ProjectService} from 'file:///E:/LayerScene/src/editor/project-service.js';
import {createReferencePlanning} from 'file:///E:/LayerScene/src/editor/reference-planning.js';
import {createEditorServer} from 'file:///E:/LayerScene/src/editor/server.js';
import {openEditorPage} from 'file:///E:/LayerScene/test-support/editor-page.js';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const specIds=['subject','geometry','appearance','details','exclusions','completion','effects'];

async function fixture(t,{maxCalls=1,single=false}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-image-coordination-')),service=new ProjectService(root),envelopes=[];
 const server=createEditorServer({root,service,codex:{routing:false,componentExecution:true,executionScheduling:true,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs:600000,transport:{async submit(e){envelopes.push(e);return {};}}}});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true,maxRetries:5});});
 const origin=`http://127.0.0.1:${server.address().port}`,token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,input,headers={})=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 const p=await service.create({name:'单图顺序制作协议',width:512,height:512}),planning=createReferencePlanning(service),png=await readFile(new URL('file:///E:/LayerScene/test/fixtures/panel.png'));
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

test('审查：无在途许可的整图替换应释放实际容量',async t=>{
 const f=await fixture(t,{single:true}),a=await f.submit('C01');
 await f.prepare(a,{dispatch:false});
 const base=`/api/projects/${f.p.id}`;
 const replaced=await f.call(base+'/direction-replacements',{operationId:'review-before-first-call',intent:'replace',confirmed:true,requirements:'改为新的按钮方向',targets:[{imageCoordinationId:a.e.context.imageCoordinationId}]});
 assert.equal(replaced.status,200);
 const task=(await f.call(base)).value.componentGeneration.tasks[0];assert.equal(task.inFlight,undefined);assert.equal(task.events.filter(e=>e.application.work).length,0);
 const capacity=(await f.call(base+'/image-coordination/capacity')).value;
 console.log(JSON.stringify({imageId:a.e.context.imageCoordinationId,replacementAccepted:replaced.status,unusedCallPermits:task.events.filter(e=>e.application.work).length,capacity}));
 assert.equal(capacity.occupied.some(v=>v.id===a.e.context.imageCoordinationId),false,'旧图已明确停止且无在途调用，不应继续占用实际位置');
});
test('审查：独立历史副本不占原工程执行容量',async t=>{
 const f=await fixture(t,{single:true}),a=await f.submit('C01');await f.prepare(a,{dispatch:false});
 const archive=await f.service.backupProject(f.p.id),copy=await f.service.importProject({archive});
 const capacity=(await f.call(`/api/projects/${f.p.id}/image-coordination/capacity`)).value;
 console.log(JSON.stringify({sourceProjectId:f.p.id,copyProjectId:copy.project.id,capacity}));
 assert.equal(capacity.occupied.length,1,'独立副本的历史owner不拥有原执行权，不应重复占用宿主位置');
});
