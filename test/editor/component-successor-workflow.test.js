import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,writeFile,readFile,mkdir,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';

const run=promisify(execFile), oldRoot=resolve('resources/component-workflow/black-white-pair-ui-assets-2026-10-27'),newRoot=resolve('resources/component-workflow/black-white-pair-ui-assets-2026-11-07-successor'),adapter=resolve('src/editor/component-skill.py');
const hash=b=>createHash('sha256').update(b).digest('hex');
const canonical=v=>JSON.stringify(v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,JSON.parse(canonical(v[k]))])):Array.isArray(v)?v.map(x=>JSON.parse(canonical(x))):v);
async function snapshot(path){const result={};for(const e of await readdir(path,{withFileTypes:true})){if(e.name==='__pycache__')continue;const p=join(path,e.name);if(e.isDirectory())Object.assign(result,await snapshot(p));else result[p]=hash(await readFile(p));}return result;}
async function fixture(t,{stopAfter,acceptanceProfile,identityVersion}={}){
 const root=await mkdtemp(join(tmpdir(),'layerscene-successor-cli-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const output=join(root,'original'),source=join(root,'source.png'),listing=join(root,'list.md'),evidence=join(root,'original-evidence');await mkdir(evidence);
 await run('python',['-B','-c','from PIL import Image; import sys; Image.new("RGBA",(8,8),(20,140,130,255)).save(sys.argv[1])',source]);
 await writeFile(listing,'| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 按钮底板 | 实心青绿按钮底板；排除继续文字 | 透明PNG | button |\n');
 let seq=0;const op=async(operation,args={},target=output,skill=oldRoot)=>{const request=join(root,'request-'+(++seq)+'.json');await writeFile(request,JSON.stringify({skill_root:skill,output:target,evidence:target===output?evidence:join(root,'successor-evidence'),task:target===output?'original-run':'successor-run',owner:'workflow-cli-test',operation_id:'op-'+seq,operation,arguments:args}));try{return JSON.parse((await run('python',['-B',adapter,request],{maxBuffer:2**20,env:{...process.env,PYTHONIOENCODING:'utf-8'}})).stdout);}catch(error){const result=JSON.parse(error.stdout);throw new Error(result.error||JSON.stringify(result));}};
 const reference=await op('reference',{source,destination:join(root,'reference.png'),box:[0,0,8,8]});
 const identity=identityVersion===2?{...reference,schema:'component-identity-v2',observation:{status:'observed',location:'受控夹具原图完整按钮底板',reference_sha256:reference.reference_sha256,...Object.fromEntries(['subject','outline','structure','colors','orientation','decorations','exclusions','uncertain'].map(k=>[k,k==='exclusions'?'排除独立继续文字':'受控夹具原版定位观察事实']))},extraction:{...Object.fromEntries(['layer','must_include','must_exclude','occlusion_completion','text_and_symbols','material_and_holes','related_assets','geometry'].map(k=>[k,k==='must_exclude'?'排除独立继续文字':'受控夹具原版提取约定事实'])),effects:{kind:'none',details:'受控夹具未观察到附加效果'}}}:{...reference,observation:{status:'observed',location:'受控夹具原图完整按钮底板',reference_sha256:reference.reference_sha256},visual_spec:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(k=>[k,k==='exclusions'?'排除普通继续文字':'受控夹具指定单件视觉预期'])),effects_kind:'none'};
 const fallback={background:'white',reason:'受控夹具青绿色与白色背景清晰区分'};
 const args={source,listing,entries:[{path:listing,revision:1}],receipt_path:join(root,'original-receipt.json'),evidence_ref:'fixture-original-confirmation',confirmation_id:'fixture-original',confirmed_at:1794009600,call_limit:1,phase_call_limits:{direct:1,solid:1,alpha:2},identity,fallback};
 if(acceptanceProfile){
  const input=join(root,'original-profile-initialize.json');await writeFile(input,JSON.stringify({...args,output,acceptance_profile:acceptanceProfile}));
  await run('python',['-B','-c','import sys,json;from pathlib import Path;sys.path.insert(0,sys.argv[1]);from scripts import workflow_guard as g,two_stage_workflow as t,local_runner as lr;a=json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"));receipt=g.build_confirmation_receipt([(Path(a["listing"]),1)],evidence_ref=a["evidence_ref"],confirmation_id=a["confirmation_id"],confirmed_at=a["confirmed_at"],output_policy=g.DIRECT_FIRST_POLICY);t.initialize(Path(a["source"]),Path(a["listing"]),Path(a["output"]),receipt=receipt,owner="workflow-cli-test",run_id="original-run",call_limit=1,phase_call_limits=a["phase_call_limits"],identity_specs={"C01":a["identity"]},fallback_specs={"C01":a["fallback"]},acceptance_profile=a["acceptance_profile"]);g.atomic_write_json(Path(a["output"])/"layerscene-runtime.json",lr.runtime_manifest())',oldRoot,input],{env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 }else await op('initialize',args);
 const first=await op('advance',{ready:{executor:'fixture-direct',storage_verified:true}});const work=first.reply.work;
 const fields={root,output,source,listing,identity,fallback,args,op,work};
 if(stopAfter==='dispatch')return fields;
 const png=await readFile(source),returned={image_url:'data:image/png;base64,'+png.toString('base64')},resultPath=join(root,'returned.json');await writeFile(resultPath,JSON.stringify(returned));
 await op('accept-return',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,result_json_path:resultPath,expected_result_fingerprint:hash(canonical(returned)),expected_image_sha256:hash(png),forwarded:true});
 if(stopAfter==='saved')return fields;
 await op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,candidate_sha256:hash(png),reason:'受控夹具按钮内部不连续',review:{content_status:'fail',details:'受控夹具按钮内部存在明确缺口，属于质量失败'}});
 await op('advance',{ready:{executor:'fixture-direct',storage_verified:true}});
 return fields;
}
async function successor(f){
 const authority=await f.op('predecessor-inspect'),output=join(f.root,'successor');
 const initialized=await f.op('initialize-successor',{...f.args,receipt_path:join(f.root,'successor-receipt.json'),confirmation_id:'fixture-additional-approval',call_limit:3,phase_call_limits:{direct:0,solid:1,alpha:2},predecessor:authority.predecessor},output,newRoot);
 const op=(operation,args={})=>f.op(operation,args,output,newRoot);
 const ready=executor=>({executor,storage_verified:true,fresh:true,fork_turns:'none'});
 const save=async(work,path=f.source)=>{const png=await readFile(path),returned={image_url:'data:image/png;base64,'+png.toString('base64')},resultPath=join(f.root,work.attempt_id+'.json');await writeFile(resultPath,JSON.stringify(returned));return op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:resultPath,expected_result_fingerprint:hash(canonical(returned)),expected_image_sha256:hash(png),forwarded:true});};
 return {authority,initialized,output,op,ready,save};
}
function review(s,digest,{alpha=false,native=false}={}){
 const identity=s.initialized.identity;
 const note={schema:'single-component-evidence-v1',identity_review:{status:'pass',reviewer:'受控夹具审核者；非真实图片质量结论',candidate_sha256:digest,identity_sha256:s.initialized.identity_sha256,reference_sha256:identity.reference_sha256,checks:Object.fromEntries(Object.entries(identity.visual_spec).map(([key,expected])=>[key,{expected,status:'pass',observed:'受控夹具符合该项独立预期，供协议测试'}])),...((alpha||native)?{transparency:Object.fromEntries(['light_background','dark_background','holes_edges'].map(key=>[key,{status:'pass',observed:'受控夹具透明边界符合指定的独立预期'}]))}:{})},content:{status:'pass',details:'受控夹具内容符合独立指定的预期'},output:{status:'pass',mode:alpha?'透明PNG':'单图',details:'受控夹具输出符合该阶段独立指定的预期'}};
 if(native)note.native_transparent={status:'pass',candidate_sha256:digest,...Object.fromEntries(['light_background','dark_background','holes_and_edges','source_colors_and_effects'].map(key=>[key,'受控夹具通过该项独立预期的透明观察']))};
 return note;
}
async function transparent(f){const path=join(f.root,'transparent.png');await run('python',['-B','-c','from PIL import Image; import sys; im=Image.new("RGBA",(8,8),(0,0,0,0)); im.paste((20,140,130,255),(1,1,7,7)); im.save(sys.argv[1])',path]);return path;}

test('原冻结版只读核验已审 direct 失败与耗尽预算，返回后继所需的权威材料且不改原字节',async t=>{
 const f=await fixture(t),before=await snapshot(f.output),authority=await f.op('predecessor-inspect',{component_id:'C01'});
 assert.equal(authority.eligible,true);assert.equal(authority.dispatchGranted,false);assert.equal(authority.predecessor.attempt_id,f.work.attempt_id);assert.equal(authority.predecessor.call_limit,1);assert.equal(authority.predecessor.reserved_calls,1);assert.deepEqual(authority.fallback,f.fallback);assert.equal(authority.rejection_review.content_status,'fail');assert.deepEqual(await snapshot(f.output),before);
});

test('独立后继沿原身份从 solid 起步，direct 零次且追加批准严格为 0/1/2',async t=>{
 const f=await fixture(t),authority=await f.op('predecessor-inspect'),before=await snapshot(f.output),output=join(f.root,'successor');
 const initialized=await f.op('initialize-successor',{...f.args,receipt_path:join(f.root,'successor-receipt.json'),confirmation_id:'fixture-additional-approval',call_limit:3,phase_call_limits:{direct:0,solid:1,alpha:2},predecessor:authority.predecessor},output,newRoot);
 assert.match(initialized.contract_sha256,/^[a-f0-9]{64}$/);
 const inspected=await f.op('inspect',{},output,newRoot);assert.equal(inspected.status.next.phase,'solid');assert.equal(inspected.status.reserved_calls,0);assert.deepEqual(inspected.status.phase_call_limits,{direct:0,solid:1,alpha:2});
 const first=await f.op('advance',{ready:{executor:'fixture-solid',storage_verified:true}},output,newRoot);assert.equal(first.reply.work.phase,'solid');assert.equal(first.reply.work.frozen_input.tool_options.transparent_background,false);assert.deepEqual(await snapshot(f.output),before);
});

test('solid 已保存候选真实质量失败后停止且保留缺件，原批准与前驱文件保持原字节',async t=>{
 const f=await fixture(t),before=await snapshot(f.output),s=await successor(f);
 const work=(await s.op('advance',{ready:s.ready('solid-failure-executor')})).reply.work;
 await s.save(work);await s.op('reject-reviewed',{component_id:'C01',phase:'solid',attempt_id:work.attempt_id,candidate_sha256:hash(await readFile(f.source)),reason:'受控夹具实心主体缺口',review:{content_status:'fail',details:'受控已保存候选的实心主体存在缺口，需要停止'}});
 const ended=await s.op('advance',{ready:s.ready('solid-failure-executor')});assert.equal(ended.reply.state,'ended_with_missing');
 const authority=await s.op('inspect');assert.equal(authority.status.reserved_calls,1);assert.deepEqual(authority.status.failed,['C01']);assert.equal(authority.status.next,null);assert.equal(authority.stages.some(x=>x.phase==='alpha'),false);assert.equal(authority.status.all_components_delivered,false);assert.deepEqual(await snapshot(f.output),before);
});

test('solid 原样返回真实透明且单件审核合格时提前交付，正式 PNG 保持工具返回字节',async t=>{
 const f=await fixture(t),s=await successor(f),path=await transparent(f),png=await readFile(path),digest=hash(png);
 const work=(await s.op('advance',{ready:s.ready('transparent-solid-executor')})).reply.work;await s.save(work,path);
 const committed=await s.op('commit-reviewed',{component_id:'C01',phase:'solid',attempt_id:work.attempt_id,review_note:review(s,digest,{native:true})});assert.equal(committed.reply.state,'delivered');
 const delivered=await s.op('delivery');assert.equal(delivered.sha256,digest);assert.deepEqual(await readFile(delivered.path),png);
 const inspected=await s.op('inspect');assert.equal(inspected.status.reserved_calls,1);assert.equal(inspected.stages.some(x=>x.phase==='alpha'),false);assert.equal(inspected.status.final_phases.C01,'solid');assert.equal(inspected.result.summary.qualification.all_qualified,true);
});

test('合格 solid 才能进入最多两次 alpha，重复执行者被拒绝且合格后原字节交付',async t=>{
 const f=await fixture(t),s=await successor(f),solid=(await s.op('advance',{ready:s.ready('solid-executor')})).reply.work;
 await s.save(solid);await s.op('commit-reviewed',{component_id:'C01',phase:'solid',attempt_id:solid.attempt_id,review_note:review(s,hash(await readFile(f.source)))});
 await assert.rejects(s.op('advance',{ready:{executor:'alpha-old-context',storage_verified:true,fresh:false,fork_turns:'all'}}),/alpha需要全新/);
 const first=(await s.op('advance',{ready:s.ready('alpha-executor-one')})).reply.work;assert.equal(first.phase,'alpha');assert.equal(first.frozen_input.tool_options.transparent_background,true);assert.equal(first.frozen_input.reference_sha256,hash(await readFile(f.source)));
 await s.save(first);await s.op('reject-reviewed',{component_id:'C01',phase:'alpha',attempt_id:first.attempt_id,candidate_sha256:hash(await readFile(f.source)),reason:'受控夹具透明背景缺失',review:{content_status:'fail',details:'受控夹具不满足本次透明输出的指定预期'}});
 await assert.rejects(s.op('advance',{ready:{...s.ready('alpha-executor-one'),used_executors:['alpha-executor-one']}}),/alpha需要全新/);
 const second=(await s.op('advance',{ready:{...s.ready('alpha-executor-two'),used_executors:['alpha-executor-one']}})).reply.work;assert.equal(second.phase,'alpha');assert.notEqual(second.attempt_id,first.attempt_id);
 const path=await transparent(f),png=await readFile(path);await s.save(second,path);await s.op('commit-reviewed',{component_id:'C01',phase:'alpha',attempt_id:second.attempt_id,review_note:review(s,hash(png),{alpha:true})});
 const delivered=await s.op('delivery');assert.deepEqual(await readFile(delivered.path),png);const inspected=await s.op('inspect');assert.equal(inspected.status.reserved_calls,3);assert.equal(inspected.status.budget_exhausted,true);assert.equal(inspected.status.all_components_delivered,true);assert.equal(inspected.status.final_phases.C01,'alpha');
});

test('未知调用、保存后未审候选、前驱暂停和冻结审核摘要变化均不能授权后继',async t=>{
 const unknown=await fixture(t,{stopAfter:'dispatch'});await assert.rejects(unknown.op('predecessor-inspect'),/未知调用/);
 const saved=await fixture(t,{stopAfter:'saved'});await assert.rejects(saved.op('predecessor-inspect'),/真实失败审核/);
 const f=await fixture(t),a=await f.op('predecessor-inspect');await assert.rejects(f.op('predecessor-inspect',{expected:{...a.predecessor,review_sha256:'0'.repeat(64)}}),/冻结摘要不符/);
 await f.op('pause');const paused=await snapshot(f.output);await assert.rejects(f.op('predecessor-inspect'),/前驱已暂停/);assert.deepEqual(await snapshot(f.output),paused);
});

test('前驱暂停后保存同一已派发后继返回并完成该阶段，后续 alpha 新预留仍被阻止',async t=>{
 const f=await fixture(t),s=await successor(f),work=(await s.op('advance',{ready:s.ready('solid-before-predecessor-pause')})).reply.work;
 await f.op('pause');const original=await snapshot(f.output);const saved=await s.save(work);assert.equal(saved.reply.state,'saved_pending_review');
 await s.op('commit-reviewed',{component_id:'C01',phase:'solid',attempt_id:work.attempt_id,review_note:review(s,hash(await readFile(f.source)))});
 const attempted=await s.op('advance',{ready:s.ready('alpha-after-predecessor-pause')});assert.equal(attempted.reply.code,'local_operation_failed');assert.match(attempted.error,/前驱已暂停/);
 const inspected=await s.op('inspect');assert.equal(inspected.status.reserved_calls,1);assert.equal(inspected.stages.some(x=>x.phase==='alpha'),false);assert.deepEqual(await snapshot(f.output),original);
});

test('前驱执行锁损坏时只读核验拒绝后继并保持原现场',async t=>{
 const f=await fixture(t);await writeFile(join(f.output,'.workflow.lock'),'损坏的受控锁文件');const before=await snapshot(f.output);
 await assert.rejects(f.op('predecessor-inspect'),/锁/);assert.deepEqual(await snapshot(f.output),before);
});

test('后继只接受相同单件验收版本和 v3 组件身份，旧冻结质量协议保持原字节',async t=>{
 for(const [name,options]of [['旧组合验收版本',{acceptanceProfile:'legacy-composition-v1'}],['v2 组件身份',{identityVersion:2}]])await t.test(name,async t=>{
  const f=await fixture(t,options),before=await snapshot(f.output);await assert.rejects(f.op('predecessor-inspect'),/单件验收版本|v3/);assert.deepEqual(await snapshot(f.output),before);
 });
});
