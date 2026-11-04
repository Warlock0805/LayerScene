import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {startTestServer} from '../../test-support/test-server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {createEditorServer} from '../../src/editor/server.js';

async function editorFixture(t,{delivery}={}){
 const root=await mkdtemp(join(process.cwd(),'.scratch','ls-recovery-http-')),service=new ProjectService(root),project=await service.create({name:'恢复原制作',width:512,height:512}),submissions=[];
 let server;const f={root,service,project,submissions};
 async function start(){
  ({server}=await startTestServer(()=>createEditorServer({root,service:f.service,codex:{transport:{async submit(envelope){submissions.push(envelope);if(delivery)throw Object.assign(new Error('受控消息通道故障'),{delivery});return {};}}}})));
  f.origin=`http://127.0.0.1:${server.address().port}`;const html=await(await fetch(f.origin)).text();f.token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 }
 const close=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
 f.restart=async()=>{await close();f.service=new ProjectService(root);await f.service.open(project.id);await start();};
 await start();t.after(async()=>{await close();await rm(root,{recursive:true,force:true});});return f;
}

test('恢复核对HTTP返回本工程任务摘要，凭据保护且不向聊天提交制作',async t=>{
 const f=await editorFixture(t),path=`${f.origin}/api/projects/${f.project.id}/generation-recovery`;
 assert.equal((await fetch(path)).status,403);
 const response=await fetch(path,{headers:{'X-LayerScene-Token':f.token}});
 assert.equal(response.status,200);assert.deepEqual((await response.json()).tasks,[]);assert.equal(f.submissions.length,0);
});

import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createReferencePlanning} from '../../src/editor/reference-planning.js';
import {createComponentGeneration} from '../../src/editor/component-generation.js';
import {openComponentPanel} from '../../test-support/component-page.js';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function queuedTask(f,{throughBridge=false}={}){
 const planning=createReferencePlanning(f.service),png=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 const uploaded=await planning.upload(f.project.id,{name:'original.png',role:'structure',png:png.toString('base64')}),reference=uploaded.referencePlanning.references[0];
 const {context}=await planning.hooks.prepareRequest({text:'受控清单',context:{projectId:f.project.id,pageId:f.project.pages[0].id,referenceIds:[reference.id],visualBasis:{mode:'uploaded',referenceId:reference.id}}});
 await planning.hooks.completeRequest({context},{result:{projectId:f.project.id,pageId:f.project.pages[0].id,inputDigest:context.inputDigest,rows:[{id:'C01',name:'奖励底板',description:'完整底板，排除普通文字领取',outputType:'透明PNG',englishName:'plate'}],ordinaryTexts:[{content:'领取',classification:'fixed',owner:'独立文字层'}],artworkTexts:[],completions:[],ambiguities:[]}});
 const draft=planning.state(f.project.id).draft;await planning.approve(f.project.id,{digest:draft.digest,componentIds:['C01'],route:'transparent-first-v3',maxCalls:1,stopCondition:'合格即停，批准上限停止',actor:'user',purpose:'production'});
 const gen=createComponentGeneration(f.service),record={requestId:'original-recovery',targetThreadId:'01a18b5e-80fa-7bb1-8a3f-2d5ebe268797',text:'制作奖励底板',context:{projectId:f.project.id,pageId:f.project.pages[0].id,approvalId:planning.state(f.project.id).approvals[0].id,componentId:'C01',maxCalls:1}};
 if(throughBridge){
  const binding=await(await fetch(f.origin+'/api/component-codex/binding')).json();
  const response=await fetch(f.origin+'/api/component-codex/requests',{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':binding.sessionToken},body:JSON.stringify(record)});assert.equal(response.status,202);Object.assign(record,await response.json());
  for(let i=0;i<20&&f.service.current(f.project.id).componentGeneration.tasks[0].requestStatus!=='queued';i++)await new Promise(r=>setImmediate(r));
 }else{Object.assign(record,await gen.hooks.prepareRequest(record),{status:'queued'});await gen.hooks.onRecordChange(record);}
 let n=0;const op=(operation,args={})=>gen.hooks.progressRequest(record,{result:{taskId:record.context.id,operationId:`recovery-http-${++n}`,operation,arguments:args}});
 const identity=(await op('reference',{box:[0,0,160,96]})).authority;
 await op('initialize',{identity:{...identity,observation:{status:'observed',location:'受控夹具完整底板',reference_sha256:identity.reference_sha256},visual_spec:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(key=>[key,key==='exclusions'?'排除普通文字领取':'受控底板具体结构与外观事实'])),effects_kind:'none'},fallback:{background:'black',reason:'夹具浅色边缘在黑底清楚'}});
 return {gen,record,op,png};
}

test('面板核对已派发未知调用不重发，显示实际额度、停止等待语义和下一安全动作，仍可返回画布',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f);await task.op('advance',{ready:{executor:'controlled-http-executor',storage_verified:true}});
 const panel=await openComponentPanel({origin:f.origin,token:f.token,project:structuredClone(f.service.current(f.project.id))});
 const history=panel.elements.get('generation-history').children[0].textContent;
 assert.match(history,/剩余.*0.*次/);assert.match(history,/下一安全动作/);
 assert.match(panel.elements.get('generation-wait-note').textContent,/停止等待不代表后台取消/);
 assert.equal(panel.elements.get('generation-submit').disabled,true);await panel.click('generation-recover');assert.equal(f.submissions.length,0);
 const id=task.record.context.id;assert.equal(panel.elements.has(`generation-continue-${id}`),false);
 const refused=await fetch(`${f.origin}/api/projects/${f.project.id}/continue-generation`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':f.token},body:JSON.stringify({requestId:task.record.requestId,targetThreadId:task.record.targetThreadId,evidence:'受控核对原调用仍未知'})});assert.equal(refused.status,409);assert.equal(f.submissions.length,0);
 assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,1);await panel.click('generation-back');assert.equal(panel.back,true);
});

test('已保存候选可查看原PNG，显式继续只向既有聊天投递一次恢复信封，重启和重复按钮保持同一任务',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f),work=(await task.op('advance',{ready:{executor:'saved-candidate-http',storage_verified:true}})).work;
 const raw={image_url:`data:image/png;base64,${task.png.toString('base64')}`};await writeFile(work.rawResultPath,JSON.stringify(raw));
 await task.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:hash(JSON.stringify(raw)),expected_image_sha256:hash(task.png),forwarded:true});
 const panel=await openComponentPanel({origin:f.origin,token:f.token,project:structuredClone(f.service.current(f.project.id))}),id=task.record.context.id;
 const candidate=panel.elements.get(`generation-candidate-${id}`);assert.ok(candidate);assert.equal(candidate.textContent,'查看原候选 PNG');
 const original=await fetch(f.origin+candidate.href,{headers:{'X-LayerScene-Token':f.token}});assert.equal(original.status,200);assert.equal(original.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await original.arrayBuffer()),task.png);
 await panel.click(`generation-coordinate-${id}`);assert.match(panel.elements.get('generation-status').textContent,/核对依据/);
 panel.elements.get(`generation-recovery-evidence-${id}`).value='实际核对既有绑定聊天、原请求及已保存候选';
 await panel.click(`generation-coordinate-${id}`);
 assert.equal(f.submissions.length,1);const envelope=f.submissions[0];
 assert.equal(envelope.context.kind,'component-generation-resume');assert.equal(envelope.targetThreadId,task.record.targetThreadId);
 assert.match(panel.elements.get('generation-status').textContent,/既有聊天.*新增生图调用须另经原账本授权/);
 const token=envelope.callback.token;assert.ok(token);
 const text=node=>[node.textContent??'',...(node.children??[]).map(text)].join(' ');assert.equal(text(panel.root).includes(token),false);
 assert.equal(JSON.stringify(f.service.current(f.project.id)).includes(token),false);
 const recover=async()=>{const r=await fetch(`${f.origin}/api/projects/${f.project.id}/recover-generation`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':f.token},body:JSON.stringify({requestId:task.record.requestId,targetThreadId:task.record.targetThreadId,evidence:'核对同一原请求及既有聊天，继续候选审核'})});assert.equal(r.status,200);const body=await r.text();assert.equal(body.includes(token),false);const result=JSON.parse(body);assert.equal(result.dispatchGranted,false);assert.equal(result.callback,undefined);return result;};
 panel.elements.get(`generation-recovery-evidence-${id}`).value='再次核对同一原请求';await panel.click(`generation-coordinate-${id}`);
 await recover();assert.equal(f.submissions.length,1);await f.restart();await recover();assert.equal(f.submissions.length,1);
 assert.equal(f.submissions.filter(item=>item.context.kind==='component-generation').length,0);assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,1);
 const denied=await fetch(`${f.origin}/api/projects/${f.project.id}/recover-generation`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId:task.record.requestId,evidence:'未认证请求'})});assert.equal(denied.status,403);
});


for(const [delivery,label] of [['unknown','投递结果待核实'],['rejected','明确拒绝']])test(`继续请求${label}时面板保留原任务且重复操作不再投递`,async t=>{
 const f=await editorFixture(t,{delivery}),task=await queuedTask(f),panel=await openComponentPanel({origin:f.origin,token:f.token,project:structuredClone(f.service.current(f.project.id))}),id=task.record.context.id;
 panel.elements.get(`generation-recovery-evidence-${id}`).value='核对原任务和既有聊天后继续';await panel.click(`generation-coordinate-${id}`);
 assert.match(panel.elements.get('generation-status').textContent,delivery==='rejected'?/明确拒绝/:/投递结果待核实/);assert.equal(f.submissions.length,1);
 panel.elements.get(`generation-recovery-evidence-${id}`).value='继续核对同一投递记录';await panel.click(`generation-coordinate-${id}`);assert.equal(f.submissions.length,1);
 assert.equal(f.submissions[0].context.kind,'component-generation-resume');assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,1);
});

test('原回写认证摘要已保存的未完成任务在重启后仍可从面板继续原聊天，已投递状态可见且不重复发送',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f,{throughBridge:true}),initial=f.submissions[0];assert.equal(initial.context.kind,'component-generation');await f.restart();
 const panel=await openComponentPanel({origin:f.origin,token:f.token,project:structuredClone(f.service.current(f.project.id))}),id=task.record.context.id;
 assert.equal(f.service.current(f.project.id).componentGeneration.tasks[0].recovery.authentication,'original_callback');
 assert.ok(panel.elements.get(`generation-coordinate-${id}`));
 panel.elements.get(`generation-recovery-evidence-${id}`).value='核对原聊天、原回写及未完成任务后继续';await panel.click(`generation-coordinate-${id}`);
 assert.equal(f.submissions.filter(e=>e.context.kind==='component-generation-resume').length,1);
 const resume=f.submissions.find(e=>e.context.kind==='component-generation-resume');assert.equal(resume.targetThreadId,initial.targetThreadId);
 const text=node=>[node.textContent??'',...(node.children??[]).map(text)].join(' ');assert.equal(text(panel.root).includes(initial.callback.token),false);assert.equal(text(panel.root).includes(resume.callback.token),false);
 await panel.click('generation-recover');assert.match(panel.elements.get(`generation-coordination-state-${id}`).textContent,/既有聊天.*继续原任务/);
 assert.ok(panel.elements.get(`generation-coordinate-${id}`));panel.elements.get(`generation-recovery-evidence-${id}`).value='再次核对原请求继续记录';await panel.click(`generation-coordinate-${id}`);
 assert.equal(f.submissions.filter(e=>e.context.kind==='component-generation-resume').length,1);assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,1);
});

test('原任务尚未派发且原权威允许下一步时，可从面板使用原剩余额度续作，重复与重启只投递一次',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f),id=task.record.context.id,panel=await openComponentPanel({origin:f.origin,token:f.token,project:structuredClone(f.service.current(f.project.id))});
 const button=panel.elements.get(`generation-continue-${id}`);assert.ok(button);assert.equal(button.textContent,'使用原剩余 1 次额度继续制作');
 panel.elements.get(`generation-recovery-evidence-${id}`).value='核对原批准、冻结输入和剩余1次，继续本件原任务';await panel.click(`generation-continue-${id}`);
 assert.equal(f.submissions.length,1);const envelope=f.submissions[0];assert.equal(envelope.context.kind,'component-generation-continue');assert.equal(envelope.context.canContinue,true);assert.equal(envelope.context.remainingCalls,1);
 assert.match(panel.elements.get('generation-status').textContent,/已发送原预算续作.*只有原账本新许可才会调用/);
 const text=node=>[node.textContent??'',...(node.children??[]).map(text)].join(' ');assert.equal(text(panel.root).includes(envelope.callback.token),false);
 const post=async()=>{const response=await fetch(`${f.origin}/api/projects/${f.project.id}/continue-generation`,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':f.token},body:JSON.stringify({requestId:task.record.requestId,targetThreadId:task.record.targetThreadId,evidence:'继续核对同一原任务原预算'})});assert.equal(response.status,200);const body=await response.text();assert.equal(body.includes(envelope.callback.token),false);const result=JSON.parse(body);assert.equal(result.dispatchGranted,false);assert.equal(result.callback,undefined);};
 panel.elements.get(`generation-recovery-evidence-${id}`).value='核对同一原预算续作记录';await panel.click(`generation-continue-${id}`);await post();assert.equal(f.submissions.length,1);
 await f.restart();await post();assert.equal(f.submissions.length,1);assert.equal(f.service.current(f.project.id).componentGeneration.tasks.length,1);
});

test('恢复继续使用原权威契约中的完整视觉规格，初始裁图回执不覆盖冻结规格',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f);
 const response=await fetch(`${f.origin}/api/projects/${f.project.id}/generation-recovery`,{headers:{'X-LayerScene-Token':f.token}});assert.equal(response.status,200);
 const recovery=(await response.json()).tasks[0];assert.deepEqual(recovery.issues,[]);assert.equal(recovery.reference.visual_spec.exclusions,'排除普通文字领取');assert.equal(recovery.canContinue,true);assert.equal(recovery.remainingCalls,1);
});

test('任务恢复总览用实际已领取调用校正旧核对余额，不把已用完组件额度显示可继续',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f);
 assert.equal((await task.gen.recover(f.project.id,{requestId:task.record.requestId})).remainingCalls,1);
 await task.op('advance',{ready:{executor:'recovery-budget-executor',storage_verified:true}});
 const response=await fetch(`${f.origin}/api/projects/${f.project.id}/task-recovery`,{headers:{'X-LayerScene-Token':f.token}});assert.equal(response.status,200);
 const item=(await response.json()).tasks.find(t=>t.requestId===task.record.requestId);assert.equal(item.usedCalls,1);assert.equal(item.remainingCalls,0);
});

test('恢复总览按真实组件交付归属区分未审核候选与已合格保存的素材',async t=>{
 const f=await editorFixture(t),task=await queuedTask(f),work=(await task.op('advance',{ready:{executor:'classification-executor',storage_verified:true}})).work;
 const raw=JSON.stringify({image_url:`data:image/png;base64,${task.png.toString('base64')}`});await writeFile(work.rawResultPath,raw);
 await task.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:work.rawResultPath,expected_result_fingerprint:hash(raw),expected_image_sha256:hash(task.png),forwarded:true});
 const inspect=async()=>{const r=await fetch(`${f.origin}/api/projects/${f.project.id}/task-recovery`,{headers:{'X-LayerScene-Token':f.token}});assert.equal(r.status,200);return (await r.json()).tasks[0];};
 assert.equal((await inspect()).state,'awaiting_review');
 const current=task.gen.state(f.project.id).tasks[0],keys=['subject','geometry','appearance','details','exclusions','completion','effects'];
 await task.op('commit-reviewed',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,review_note:{schema:'single-component-review-v1',identity_review:{status:'pass',reviewer:'受控夹具审核，仅验证本地交付协议',candidate_sha256:hash(task.png),identity_sha256:current.identitySha256,checks:Object.fromEntries(keys.map(k=>[k,{status:'pass',observed:'受控夹具确定性预期'}])),transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(k=>[k,{status:'pass',observed:'受控原尺寸候选与边缘预期'}]))},output:{mode:'透明PNG',status:'pass',details:'受控结果，不代表真实生成质量'}}});
 const completed=await task.gen.hooks.completeRequest(task.record,{result:{taskId:task.record.context.id}});assert.equal(completed.status,'applied');
 const summary=await inspect();assert.equal(summary.state,'completed');assert.equal(summary.result,'已保存原成果');assert.equal(summary.nextAction,'view_result');assert.equal(f.submissions.length,0);
});
