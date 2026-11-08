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


const intermediateRoot=resolve('resources/component-workflow/black-white-pair-ui-assets-2026-11-08-alpha-intermediate');
const bridge=String.raw`import sys,json
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from scripts import intermediate_workflow as iw,two_stage_workflow as t,workflow_guard as g,execution_ops as ops,local_runner as lr,workflow_ops as wo
request=json.loads(Path(sys.argv[2]).read_text(encoding='utf-8'))
out=Path(request['output']); a=request.get('arguments',{}); operation=request['operation']
if operation=='intermediate-inspect': result=iw.inspect(out,a.get('expected'))
elif operation=='initialize-intermediate':
 receipt=g.build_confirmation_receipt([(Path(a['listing']),1)],evidence_ref='fixture-intermediate-approval',confirmation_id=a.get('confirmation_id','fixture-intermediate-approval'),output_policy=g.DIRECT_FIRST_POLICY)
 lock=t.initialize_intermediate(Path(a['source']),Path(a['listing']),out,intermediate=a['intermediate'],receipt=receipt,owner='workflow-cli-test',run_id='intermediate-run',call_limit=a.get('call_limit',2),phase_call_limits=a.get('phase_call_limits',{'direct':0,'solid':0,'alpha':2}),identity_specs={'C01':a['identity']},fallback_specs={'C01':a['fallback']},acceptance_profile=a.get('acceptance_profile','standalone-components-v1'))
 g.atomic_write_json(out/'layerscene-runtime.json',lr.runtime_manifest())
 result={'lock':lock,'status':t.status(out),'contract':json.loads((out/'two-stage-contract.json').read_text(encoding='utf-8'))}
else:
 lock=g._read_lock(out/'.workflow.lock'); kw=dict(owner='workflow-cli-test',run_id='intermediate-run',fencing_token=lock['fencing_token'])
 if operation=='inspect': result=ops.inspect(out)
 elif operation=='prepare': result=t.prepare_next(out,**kw); result={'phase':result['phase'],'reference':result['reference']}
 elif operation=='advance': result=ops.advance(out,**a,**kw)
 elif operation=='timeout':
  ctx=t.prepare_next(out,**kw);result=g.defer_timeout_and_persist(ctx['path'],ctx['progress'],'C01',elapsed_seconds=301,**ctx['lock'])
 elif operation=='timeout-requeue': result=t.requeue_timeout(out,**kw)
 elif operation=='pause': result=wo.pause(out,**kw)
 elif operation=='resume': result=wo.resume(out,owner=kw['owner'],run_id=kw['run_id'])
 elif operation=='accept-return': result=ops.accept_return(out,**a,**kw)
 elif operation=='reject-reviewed': result=ops.reject_reviewed(out,**a,**kw)
 elif operation=='commit-reviewed': result=ops.commit_reviewed(out,**a,**kw)
 else: raise ValueError('未知测试操作')
print(json.dumps(result,ensure_ascii=False,default=str))`;
async function intermediateOp(f,operation,args={},output=join(f.root,'intermediate')){
 const request=join(f.root,'intermediate-request-'+Math.random()+'.json');await writeFile(request,JSON.stringify({operation,output,arguments:args}));
 try{return JSON.parse((await run('python',['-B','-c',bridge,intermediateRoot,request],{maxBuffer:2**22,env:{...process.env,PYTHONIOENCODING:'utf-8'}})).stdout);}
 catch(error){throw new Error(error.stderr||error.message);}
}
async function endedSuccessor(t,{beforeTerminal=false,unknown=false}={}){
 const f=await fixture(t),s=await successor(f);await mkdir(join(f.root,'returns'));
 await writeFile(join(f.root,'returns',f.work.attempt_id+'.json'),await readFile(join(f.root,'returned.json')));
 const save=async(work)=>{const png=await readFile(f.source),returned={image_url:'data:image/png;base64,'+png.toString('base64'),output_hint:work.attempt_id},resultPath=join(f.root,'returns',work.attempt_id+'.json');await writeFile(resultPath,JSON.stringify(returned));return s.op('accept-return',{component_id:'C01',phase:work.phase,attempt_id:work.attempt_id,result_json_path:resultPath,expected_result_fingerprint:hash(canonical(returned)),expected_image_sha256:hash(png),forwarded:true});};
 const solid=(await s.op('advance',{ready:s.ready('fixture-solid')})).reply.work;await save(solid);await s.op('commit-reviewed',{component_id:'C01',phase:'solid',attempt_id:solid.attempt_id,review_note:review(s,hash(await readFile(f.source)))});
 for(let i=0;i<2;i++){const work=(await s.op('advance',{ready:s.ready('fixture-alpha-'+i)})).reply.work;if(unknown)return {f,s,solid};await save(work);await s.op('reject-reviewed',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,candidate_sha256:hash(await readFile(f.source)),reason:'受控夹具主体实心区域损伤',review:{content_status:'fail',details:'受控夹具实心按钮内面出现透明孔洞，按原质量口径拒收'}});}
 if(beforeTerminal)return {f,s,solid};
 const ended=await s.op('advance');assert.equal(ended.reply.state,'ended_with_missing');return {f,s,solid};
}
test('只读核验已结束后继的合格solid和三份完整原返回，原历史保持原字节',async t=>{
 const {f,s,solid}=await endedSuccessor(t),before=await snapshot(f.output),prior=await snapshot(s.output);
 const a=await intermediateOp(f,'intermediate-inspect',{},s.output);
 assert.equal(a.eligible,true);assert.equal(a.dispatchGranted,false);assert.equal(a.intermediate.attempt_id,solid.attempt_id);assert.equal(a.intermediate.reserved_calls,3);assert.equal(a.intermediate.candidate_sha256,hash(await readFile(f.source)));assert.deepEqual(await snapshot(f.output),before);assert.deepEqual(await snapshot(s.output),prior);
});

test('独立alpha2契约从零次alpha开始且仅复制合格solid原PNG，禁止重做direct或solid',async t=>{
 const {f,s}=await endedSuccessor(t),a=await intermediateOp(f,'intermediate-inspect',{},s.output),before=await snapshot(s.output);
 const initialized=await intermediateOp(f,'initialize-intermediate',{...f.args,confirmation_id:'fixture-intermediate-approval',call_limit:2,phase_call_limits:{direct:0,solid:0,alpha:2},intermediate:a.intermediate});
 assert.equal(initialized.status.reserved_calls,0);assert.equal(initialized.status.next.phase,'alpha');assert.deepEqual(initialized.status.phase_call_limits,{direct:0,solid:0,alpha:2});
 assert.equal(initialized.contract.intermediate_policy,'reviewed-solid-alpha-intermediate-v1');
 assert.deepEqual(await readFile(initialized.contract.intermediate_reference_path),await readFile(a.intermediate.candidate_path));
 const prepared=await intermediateOp(f,'prepare');assert.equal(prepared.phase,'alpha');
 const phases=await readdir(join(f.root,'intermediate','stages','C01'));assert.deepEqual(phases,['alpha']);
 const work=(await intermediateOp(f,'advance')).prepared;assert.equal(work.phase,'alpha');assert.equal(work.frozen_input.reference_sha256,a.intermediate.candidate_sha256);assert.equal(work.frozen_input.tool_options.transparent_background,true);assert.match(work.frozen_input.prompt,/只移除主体外/);assert.match(work.frozen_input.prompt,/实心内面.*不透明/);assert.deepEqual(await snapshot(s.output),before);
});

async function initializeIntermediate(f,s,extra={}){
 const a=await intermediateOp(f,'intermediate-inspect',{},s.output);
 const initialized=await intermediateOp(f,'initialize-intermediate',{...f.args,confirmation_id:'fixture-intermediate-approval',call_limit:2,phase_call_limits:{direct:0,solid:0,alpha:2},intermediate:a.intermediate,...extra});
 return {authority:a,initialized,output:join(f.root,'intermediate')};
}
test('续作在写文件前拒绝旧批准、非单件质量口径及新增direct或solid额度',async t=>{
 const {f,s}=await endedSuccessor(t),a=await intermediateOp(f,'intermediate-inspect',{},s.output);
 for(const extra of [{confirmation_id:'fixture-original'},{confirmation_id:'fixture-additional-approval'},{acceptance_profile:'legacy-composition-v1'},{phase_call_limits:{direct:0,solid:1,alpha:2}},{call_limit:3}]){
  await assert.rejects(initializeIntermediate(f,s,extra));assert.equal((await readdir(f.root)).includes('intermediate'),false);
 }
 assert.equal(a.intermediate.ancestor_confirmation_id,'fixture-original');
 await assert.rejects(intermediateOp(f,'initialize-intermediate',{...f.args,confirmation_id:'fixture-intermediate-approval',call_limit:2,phase_call_limits:{direct:0,solid:0,alpha:2},intermediate:a.intermediate},join(f.output,'intermediate-child')),/独立/);
 assert.equal((await readdir(f.output)).includes('intermediate-child'),false);
});

async function intermediateSave(f,work,path=f.source,extra={}){
 const png=await readFile(path),returned={image_url:'data:image/png;base64,'+png.toString('base64'),output_hint:work.attempt_id},resultPath=join(f.root,'returns',work.attempt_id+'.json');await writeFile(resultPath,JSON.stringify(returned));
 return intermediateOp(f,'accept-return',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,result_json_path:resultPath,expected_result_fingerprint:hash(canonical(returned)),expected_image_sha256:hash(png),forwarded:true,...extra});
}
function intermediateReview(i,png){return review({initialized:{identity:i.initialized.contract.component_identities.C01,identity_sha256:hash(canonical(i.initialized.contract.component_identities.C01))}},hash(png),{alpha:true});}
test('透明续作首次合格即按原PNG交付，停止新增许可并保持原1和前次3的历史',async t=>{
 const {f,s}=await endedSuccessor(t),i=await initializeIntermediate(f,s),before=await snapshot(s.output),original=await snapshot(f.output);
 const first=(await intermediateOp(f,'advance')).prepared,path=await transparent(f),png=await readFile(path);
 await intermediateSave(f,first,path);const committed=await intermediateOp(f,'commit-reviewed',{component_id:'C01',phase:'alpha',attempt_id:first.attempt_id,review_note:intermediateReview(i,png)});
 assert.equal(committed.delivered,true);assert.deepEqual(await readFile(join(i.output,'button.png')),png);
 const ended=await intermediateOp(f,'advance');assert.equal(ended.boundary,'finished');assert.equal(ended.prepared,undefined);
 const status=(await intermediateOp(f,'inspect')).summary;assert.equal(status.reserved_calls,1);assert.equal(status.actual_calls,null);assert.equal(status.all_components_delivered,true);assert.equal(status.call_limit,2);assert.deepEqual(await snapshot(s.output),before);assert.deepEqual(await snapshot(f.output),original);
});
test('两次真实已保存alpha质量失败后纯收尾，额度保持2且不出现新work',async t=>{
 const {f,s}=await endedSuccessor(t),i=await initializeIntermediate(f,s),before=await snapshot(s.output);let previous;
 for(let index=0;index<2;index++){
  const work=(await intermediateOp(f,'advance')).prepared;assert.equal(work.phase,'alpha');assert.notEqual(work.attempt_id,previous);previous=work.attempt_id;
  await intermediateSave(f,work);await intermediateOp(f,'reject-reviewed',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,candidate_sha256:hash(await readFile(f.source)),reason:'受控夹具实心内面透底',review:{content_status:'fail',details:'受控夹具出现按钮实心内面孔洞，按原质量口径拒收'}});
 }
 const terminal=await intermediateOp(f,'advance');assert.equal(terminal.boundary,'finished');assert.equal(terminal.prepared,undefined);
 assert.equal(terminal.summary.reserved_calls,2);assert.equal(terminal.summary.failed_count,1);assert.equal(terminal.summary.all_components_delivered,false);assert.equal(terminal.summary.call_evidence.unknown_dispatch_calls,0);
 const repeated=await intermediateOp(f,'advance');assert.equal(repeated.boundary,'finished');assert.equal(repeated.summary.reserved_calls,2);assert.deepEqual(await snapshot(s.output),before);assert.deepEqual(await readdir(join(i.output,'stages','C01')),['alpha']);
});
test('未知返回不重发且错误归属或摘要不能入账，同次原返回可补存并继续审核',async t=>{
 const {f,s}=await endedSuccessor(t),i=await initializeIntermediate(f,s),work=(await intermediateOp(f,'advance')).prepared;
 const unknown=await intermediateOp(f,'advance');assert.equal(unknown.boundary,'reconcile');assert.equal(unknown.prepared,undefined);assert.equal(unknown.summary.reserved_calls,1);assert.equal(unknown.summary.call_evidence.unknown_dispatch_calls,1);
 await assert.rejects(intermediateSave(f,work,f.source,{attempt_id:'another-attempt'}),/当前已存在 attempt/);
 await assert.rejects(intermediateSave(f,work,f.source,{phase:'solid'}),/不属于当前父契约/);
 await assert.rejects(intermediateSave(f,work,f.source,{expected_image_sha256:'0'.repeat(64)}),/摘要不匹配/);
 const pending=await intermediateOp(f,'advance');assert.equal(pending.summary.reserved_calls,1);assert.equal(pending.summary.call_evidence.unknown_dispatch_calls,1);
 const path=await transparent(f),png=await readFile(path);await intermediateSave(f,work,path);await intermediateOp(f,'commit-reviewed',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,review_note:intermediateReview(i,png)});
 assert.deepEqual(await readFile(join(i.output,'button.png')),png);assert.equal((await intermediateOp(f,'inspect')).summary.reserved_calls,1);
});
test('本期暂停保留同次已发返回，恢复不重置额度或重发已有attempt',async t=>{
 const {f,s}=await endedSuccessor(t),i=await initializeIntermediate(f,s),work=(await intermediateOp(f,'advance')).prepared;
 await intermediateOp(f,'pause');const paused=await intermediateOp(f,'advance');assert.equal(paused.boundary,'paused');assert.equal(paused.summary.reserved_calls,1);
 const path=await transparent(f),png=await readFile(path);await intermediateSave(f,work,path);
 const resumed=await intermediateOp(f,'resume');assert.equal(resumed.imagegen_calls,0);assert.equal(resumed.summary.reserved_calls,1);
 const needsReview=await intermediateOp(f,'advance');assert.equal(needsReview.boundary,'review');assert.equal(needsReview.prepared,undefined);
 await intermediateOp(f,'commit-reviewed',{component_id:'C01',phase:'alpha',attempt_id:work.attempt_id,review_note:intermediateReview(i,png)});assert.deepEqual(await readFile(join(i.output,'button.png')),png);
});
test('旧执行期未收尾或仍有未知时拒绝继承，真实暂停也禁止只读核验为可用',async t=>{
 for(const options of [{beforeTerminal:true},{unknown:true}]){const {f,s}=await endedSuccessor(t,options);await assert.rejects(intermediateOp(f,'intermediate-inspect',{},s.output),/已审核失败结束|未知/);}
 const {f,s}=await endedSuccessor(t);await s.op('pause');const paused=await snapshot(s.output);await assert.rejects(intermediateOp(f,'intermediate-inspect',{},s.output),/已暂停/);assert.deepEqual(await snapshot(s.output),paused);
});
test('冻结完整原返回、solid PNG、审核、身份、源图清单和锁发生变化时拒绝透明续作',async t=>{
 const {f,s,solid}=await endedSuccessor(t),a=await intermediateOp(f,'intermediate-inspect',{},s.output);
 const mutations=[
  [join(f.root,'returns',solid.attempt_id+'.json'),b=>Buffer.from(JSON.stringify({...JSON.parse(b),output_hint:'changed'}))],
  [a.intermediate.candidate_path,()=>Buffer.from('受控损坏PNG')],
  [join(s.output,'stages','C01','solid','component-progress.json'),b=>{const x=JSON.parse(b);x.components[0].review_note.content.details='改变原审核事实';return Buffer.from(JSON.stringify(x));}],
  [f.source,()=>Buffer.from('受控源图变化')],
  [f.listing,b=>Buffer.concat([b,Buffer.from('\n变更清单')])],
  [join(s.output,'.workflow.lock'),b=>{const x=JSON.parse(b);x.owner='another-owner';return Buffer.from(JSON.stringify(x));}]
 ];
 for(const [path,mutate]of mutations){const original=await readFile(path);await writeFile(path,mutate(original));const before=await snapshot(s.output);await assert.rejects(intermediateOp(f,'intermediate-inspect',{expected:a.intermediate},s.output));assert.deepEqual(await snapshot(s.output),before);await writeFile(path,original);}
 assert.equal((await intermediateOp(f,'intermediate-inspect',{expected:a.intermediate},s.output)).eligible,true);
 const i=await initializeIntermediate(f,s);await s.op('pause');await assert.rejects(intermediateOp(f,'advance'),/已暂停/);assert.equal((await intermediateOp(f,'inspect')).summary.reserved_calls,0);assert.equal((await readdir(i.output)).includes('stages'),false);
});

test('第二次alpha仅限首次真实质量失败，基础设施超时保持原attempt且不能回补',async t=>{
 const {f,s}=await endedSuccessor(t);await initializeIntermediate(f,s);const first=(await intermediateOp(f,'advance')).prepared;
 await intermediateOp(f,'timeout');const before=await intermediateOp(f,'inspect');assert.equal(before.summary.reserved_calls,1);
 await assert.rejects(intermediateOp(f,'timeout-requeue'),/首次真实质量失败|超时.*停止/);
 const after=await intermediateOp(f,'advance');assert.equal(after.prepared,undefined);assert.equal(after.summary.reserved_calls,1);
 assert.equal((await readFile(join(f.root,'intermediate','stages','C01','alpha','component-progress.json'),'utf8')).includes(first.attempt_id),true);
});
