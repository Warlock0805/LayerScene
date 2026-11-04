import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createSkillAdapter } from '../../src/editor/component-generation.js';

async function fixture(t,callLimit=1) {
 const temp=join(process.cwd(),'.scratch','skill-resume-tests');await mkdir(temp,{recursive:true});
 const root=await mkdtemp(join(temp,'fixture-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const source=join(root,'source.png'),listing=join(root,'components.md'),output=join(root,'workflow'),evidence=join(root,'evidence');
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url));await writeFile(source,png);
 await writeFile(listing,'| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 底板 | 完整底板 | 透明PNG | plate |\n');
 const adapter=createSkillAdapter(),workflow=await adapter.runtime.requireWorkflow();let count=0;
 const operate=(operation,args={},id=`operation-${++count}`)=>adapter({operation,operation_id:id,arguments:args,output,evidence,workflow,task:'resume-task',owner:'resume-owner'});
 const reference=await operate('reference',{source,destination:join(root,'reference.png'),box:[0,0,png.readUInt32BE(16),png.readUInt32BE(20)]});
 const identity={...reference,observation:{status:'observed',location:'受控测试源图完整底板区域',reference_sha256:reference.reference_sha256},visual_spec:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(id=>[id,id==='exclusions'?'排除全部普通文字与周围其他图形':'受控夹具完整主体的具体结构外观'])),effects_kind:'none'};
 const initialized=await operate('initialize',{source,listing,entries:[{path:listing,revision:1}],evidence_ref:'受控用户明确批准一个底板及测试指定预算',receipt_path:join(root,'confirmation.json'),confirmed_at:Math.floor(Date.now()/1000),confirmation_id:'resume-approval',identity,fallback:{background:'black',reason:'受控浅色主体边缘黑底清晰'},call_limit:callLimit});
 return {root,output,evidence,operate,initialized};
}

test('只读检查在父锁缺失或损坏时仍返回原契约和权威状态',async t=>{
 const f=await fixture(t),path=join(f.output,'.workflow.lock');
 for(const state of ['missing','corrupt']){
  if(state==='missing')await rm(path);else await writeFile(path,'{invalid');
  const value=await f.operate('inspect');
  assert.equal(value.initialization.contract_sha256,f.initialized.contract_sha256);
  assert.deepEqual(value.initialization.identity,f.initialized.identity);
  assert.equal(value.result.summary.reserved_calls,0);
  assert.equal(value.status.next_action,'prepare_stage');
  assert.equal(value.locks.parent.state,state);assert.equal(value.dispatchGranted,false);
 }
});

test('官方恢复缺失父阶段锁并保留同一预留，恢复结果不授予派发',async t=>{
 const f=await fixture(t);
 const reserved=await f.operate('advance',{ready:{executor:'original-executor',storage_verified:true}},'original-reserve');
 assert.equal(reserved.reply.state,'permission_consumed');
 const before=await f.operate('inspect'),stage=before.stages[0];
 await rm(join(f.output,'.workflow.lock'));await rm(join(stage.directory,'.workflow.lock'));
 await assert.rejects(f.operate('resume',{executor_ended:false,evidence:'原执行者尚在运行'}),/旧执行者/);
 const resumed=await f.operate('resume',{executor_ended:true,evidence:'受控旧执行者已结束，原预留未调用工具'});
 assert.equal(resumed.imagegen_calls,0);assert.equal(resumed.dispatchGranted,false);
 const after=await f.operate('inspect');
 assert.equal(after.status.reserved_calls,1);assert.equal(after.status.next_action,'recover_receipt_or_block_no_resend');
 assert.deepEqual(after.stages[0].progress,stage.progress);
 assert.equal(after.locks.parent.state,'active');assert.equal(after.locks.stages[0].state,'active');
});

test('原事务回执可按绑定和输入核对，重复核对始终不重放原预留',async t=>{
 const f=await fixture(t),args={ready:{executor:'original-executor',storage_verified:true}};
 const reserved=await f.operate('advance',args,'original-reserve');
 const expected={operation_id:'original-reserve',expected_operation:'advance',expected_arguments:args};
 const reconciled=await f.operate('reconcile-operation',expected);
 assert.equal(reconciled.receipt_verified,true);assert.equal(reconciled.current_authority,false);assert.equal(reconciled.dispatchGranted,false);
 assert.deepEqual(reconciled.result,reserved.result);
 const again=await f.operate('reconcile-operation',expected);assert.deepEqual(again.result,reconciled.result);
 assert.equal((await f.operate('inspect')).status.reserved_calls,1);
 await assert.rejects(f.operate('reconcile-operation',{...expected,operation_id:'../original-reserve'}),/标识|路径|请求/);
 await assert.rejects(f.operate('reconcile-operation',{...expected,expected_operation:'accept-return'}),/操作|请求|绑定/);
 await assert.rejects(f.operate('reconcile-operation',{...expected,expected_arguments:{unexpected:true}}),/参数|请求|输入/);
});

test('恢复遵守有效锁与过期锁规则，保留损坏锁等待核对',async t=>{
 const f=await fixture(t),path=join(f.output,'.workflow.lock');
 const original=JSON.parse(await readFile(path,'utf8')),args={executor_ended:true,evidence:'受控原执行者已结束并完成原调用核对'};
 const own=await f.operate('resume',args);assert.equal(own.parent_lock.fencing_token,original.fencing_token);
 await writeFile(path,JSON.stringify({...own.parent_lock,owner:'other-active-owner'}));
 await assert.rejects(f.operate('resume',args),/尚未过期|禁止接管/);
 await writeFile(path,JSON.stringify({...original,owner:'expired-owner',lease_until:1}));
 const expired=await f.operate('resume',args);assert.equal(expired.parent_lock.generation,original.generation+1);assert.notEqual(expired.parent_lock.fencing_token,original.fencing_token);
 await writeFile(path,'{broken-lock');await assert.rejects(f.operate('resume',args),/锁文件损坏/);
 assert.equal((await f.operate('inspect')).locks.parent.state,'corrupt');assert.equal(await readFile(path,'utf8'),'{broken-lock');
});

test('只读检查诊断版本变化，完整回执缺失或归属冲突拒绝核对',async t=>{
 const f=await fixture(t),args={ready:{executor:'original-executor',storage_verified:true}};
 await f.operate('advance',args,'original-reserve');
 await writeFile(join(f.output,'layerscene-runtime.json'),'{}');
 const inspected=await f.operate('inspect');assert.equal(inspected.runtime.matches,false);assert.equal(inspected.status.reserved_calls,1);
 const expected={operation_id:'original-reserve',expected_operation:'advance',expected_arguments:args};
 const path=join(f.evidence,'original-reserve','result.json'),record=JSON.parse(await readFile(path,'utf8'));
 await writeFile(path,JSON.stringify({...record,task:'other-task'}));await assert.rejects(f.operate('reconcile-operation',expected),/归属|摘要/);
 await writeFile(path,JSON.stringify({...record,request_sha256:'0'.repeat(64)}));await assert.rejects(f.operate('reconcile-operation',expected),/归属|摘要/);
 await rm(path);await assert.rejects(f.operate('reconcile-operation',expected),/现存普通文件|不存在/);
 assert.equal((await f.operate('inspect')).status.reserved_calls,1);
});

test('历史attempt迟到返回仅校验原对象，保持当前预留与阶段证据',async t=>{
 const f=await fixture(t,2),first=(await f.operate('advance',{ready:{executor:'first-executor',storage_verified:true}})).result.prepared;
 await f.operate('timeout',{attempt_id:first.attempt_id,phase:first.phase,tool_wait_seconds:300,tool_evidence:'受控测试等待五分钟的明确工具证据'});
 await f.operate('requeue-timeout');
 const current=(await f.operate('advance',{ready:{executor:'second-executor',storage_verified:true}})).result.prepared;
 assert.notEqual(current.attempt_id,first.attempt_id);
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),raw=JSON.stringify({image_url:`data:image/png;base64,${png.toString('base64')}`}),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 const resultPath=join(f.root,'returns',`${first.attempt_id}.json`);await mkdir(join(f.root,'returns'));await writeFile(resultPath,raw);
 const before=await f.operate('inspect'),args={component_id:'C01',phase:first.phase,attempt_id:first.attempt_id,result_json_path:resultPath,expected_result_fingerprint:sha(raw),expected_image_sha256:sha(png),forwarded:true};
 const preserved=await f.operate('preserve-return',args);
 assert.deepEqual(preserved,{preserved:true,attempt_id:first.attempt_id,phase:first.phase,result_fingerprint:sha(raw),image_sha256:sha(png),dispatchGranted:false});
 await assert.rejects(f.operate('preserve-return',{...args,attempt_id:'unknown-attempt'}),/attempt|归属|绑定/);
 await assert.rejects(f.operate('preserve-return',{...args,result_json_path:join(f.root,'source.png')}),/路径/);
 await assert.rejects(f.operate('preserve-return',{...args,expected_result_fingerprint:'0'.repeat(64)}),/指纹/);
 await assert.rejects(f.operate('preserve-return',{...args,expected_image_sha256:'0'.repeat(64)}),/摘要/);
 const after=await f.operate('inspect');assert.deepEqual(after.stages,before.stages);assert.equal(after.status.reserved_calls,2);assert.equal(after.stages[0].progress.components[0].attempt_id,current.attempt_id);
});
