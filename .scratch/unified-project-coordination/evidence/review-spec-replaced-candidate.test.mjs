import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,mkdir,rmdir,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {ProjectService} from 'file:///E:/LayerScene/src/editor/project-service.js';
import {createEditorServer} from 'file:///E:/LayerScene/src/editor/server.js';
import {createReferencePlanning} from 'file:///E:/LayerScene/src/editor/reference-planning.js';
import {startTestServer} from 'file:///E:/LayerScene/test-support/test-server.js';
import {openEditorPage} from 'file:///E:/LayerScene/test-support/editor-page.js';

// 只使用受控外部委派回执，不启动模型、图片工具或产品服务。
async function fixture(t,{verifyTaskRecovery=async()=>null,timeoutMs=600000,maxCalls=1}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-task-continuation-')),envelopes=[];let service=new ProjectService(root),server,origin,token;
 async function start(){({server,origin}=await startTestServer(()=>createEditorServer({root,service,codex:{routing:false,componentExecution:true,threadId:'00000000-0000-0000-0000-000000000001',timeoutMs,verifyTaskRecovery,transport:{async submit(e){envelopes.push(e);return {};}}}})));token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];}
 const close=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
 await start();t.after(async()=>{await close();await rm(root,{recursive:true,force:true,maxRetries:5});});
 const call=async(path,input,headers={})=>{const r=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)});return {status:r.status,value:await r.json()};};
 const p=await service.create({name:'恢复原执行记录',width:512,height:512}),planning=createReferencePlanning(service),png=await readFile(new URL('file:///E:/LayerScene/test/fixtures/panel.png')),uploaded=await planning.upload(p.id,{name:'原图.png',role:'structure',png:png.toString('base64')}),ref=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'受控清单',context:{projectId:p.id,pageId:p.pages[0].id,referenceIds:[ref.id],visualBasis:{mode:'uploaded',referenceId:ref.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:p.id,pageId:p.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'底板',description:'完整独立底板',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[],artworkTexts:[],completions:[],ambiguities:[]}});
 await planning.approve(p.id,{digest:planning.state(p.id).draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls,stopCondition:'合格即停，未知不重发',actor:'user',purpose:'production'});
 const binding=(await call('/api/component-codex/binding')).value,requestId='original-continuation';
 assert.equal((await call('/api/component-codex/requests',{requestId,targetThreadId:binding.targetThreadId,text:'受控原任务，零图片调用',context:{projectId:p.id,pageId:p.pages[0].id,approvalId:planning.state(p.id).approvals[0].id,componentId:'C01',maxCalls}},{'x-layerscene-session':binding.sessionToken})).status,202);
 const e=envelopes[0],base='/api/projects/'+p.id;
 const callback=(result,status='running',extra={})=>call('/api/component-codex/callback/'+requestId,{requestId,targetThreadId:e.targetThreadId,status,result,...extra},{authorization:'Bearer '+e.callback.token});
 const claim=async()=>{assert.equal((await callback({operation:'execution-claim',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:'/root/controlled-original-owner',forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult:{agent_id:'/root/controlled-original-owner'},evidence:'受控外部委派夹具，非真实模型执行'}})).status,200);assert.equal((await callback({operation:'execution-start',taskId:e.context.id,coordinatorThreadId:e.targetThreadId,executorId:'/root/controlled-original-owner',imageCoordinationId:e.context.imageCoordinationId,evidence:'受控原执行开始夹具'})).status,200);};
 let operation=0;
 const op=(name,args={})=>callback({taskId:e.context.id,operationId:'controlled-'+(++operation),operation:name,arguments:args,coordinatorThreadId:e.targetThreadId,executorId:'/root/controlled-original-owner',imageCoordinationId:e.context.imageCoordinationId});
 return {p,e,base,call,envelopes,callback,claim,op,png,get service(){return service;},get origin(){return origin;},async restart(){await close();service=new ProjectService(root);await service.open(p.id);await start();}};
}

async function candidateFixture(t,options={}){
 const f=await fixture(t,{...options,verifyTaskRecovery:async({challenge})=>({operationId:challenge.operationId,digest:challenge.digest,executorId:challenge.original.executorId,status:'completed',nativeEvidence:{source:'controlled-native-boundary',callId:'original-owner-completed'}})});await f.claim();
 const reference=await f.op('reference',{box:[0,0,80,80]});assert.equal(reference.status,200,JSON.stringify(reference.value));
 const ids=['subject','geometry','appearance','details','exclusions','completion','effects'],identity={...reference.value.application.authority,observation:{status:'observed',location:'受控独立主体观察，非真实模型验收',reference_sha256:reference.value.application.authority.reference_sha256},visual_spec:Object.fromEntries(ids.map(id=>[id,'受控完整独立主体，排除相邻组件及普通文字'])),effects_kind:'none'};
 assert.equal((await f.op('initialize',{identity,fallback:{background:'black',reason:'受控浅色主体在黑底边缘清晰'}})).status,200);
 const work=(await f.op('advance',{ready:{executor:'/root/controlled-original-owner',storage_verified:true}})).value.application.work;
 assert.ok(work);
 assert.equal((await f.op('return-blocked',{attempt_id:work.attempt_id,phase:work.phase,code:'blocked_save_failed',evidence:'受控原返回暂未保存'})).status,200);
 const raw={image_url:'data:image/png;base64,'+f.png.toString('base64')},sha=v=>createHash('sha256').update(v).digest('hex');await writeFile(work.rawResultPath,JSON.stringify(raw));
 assert.equal((await f.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:sha(JSON.stringify(raw)),expected_image_sha256:sha(f.png),forwarded:true})).status,200);
 const reconcile=async()=>{const c=(await f.call(f.base+'/continue-task',{stage:'component',requestId:f.e.requestId})).value.continuation;return f.callback({operation:'execution-reconcile',taskId:f.e.context.id,coordinatorThreadId:f.e.targetThreadId,executorId:c.original.executorId,imageCoordinationId:c.original.imageCoordinationId,runId:c.original.runId,proof:{operationId:c.operationId,digest:c.challenge.digest}});};
 return Object.assign(f,{work,reconcile});
}

test('审查：方向替换后的已保存候选应可恢复原锁审核',async t=>{
 const f=await candidateFixture(t,{maxCalls:2}),task=f.service.current(f.p.id).componentGeneration.tasks[0];
 const changed=await f.call(f.base+'/direction-replacements',{operationId:'review-replaced-candidate',intent:'replace',confirmed:true,requirements:'采用新的按钮方向，保留旧返回审核',targets:[{requestId:f.e.requestId}]});assert.equal(changed.status,200);
 const directory=join(f.service.directory(f.p.id),'generation',task.id,'workflow');
 for(const path of [join(directory,'.workflow.lock'),join(directory,'stages','C01','direct','.workflow.lock')]){const lock=JSON.parse(await readFile(path,'utf8'));await writeFile(path,JSON.stringify({...lock,lease_until:1}));}
 await f.restart();const checked=await f.reconcile();assert.equal(checked.status,200,JSON.stringify(checked.value));
 console.log(JSON.stringify({application:checked.value.application,taskStatus:(await f.call(f.base)).value.componentGeneration.tasks[0].status}));
 assert.equal(checked.value.application.resumeGranted,true,'方向替换仅停止后续生成，应允许原owner恢复原候选锁以审核旧返回');
});
