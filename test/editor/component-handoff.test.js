import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,readFile,rm,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {openHandoffFixture,fixtureSpecs} from '../../test-support/component-handoff-fixture.js';

test('整张图仅分配一次，串行同系列、并发两图，原清单编号和恢复预算不变',async t=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-handoff-')));
 const {api,make,close}=await openHandoffFixture(root);
 t.after(async()=>{await close();await rm(root,{recursive:true,force:true,maxRetries:6});});
 const parent=randomUUID(),one=randomUUID(),two=randomUUID(),three=randomUUID();
 const act=({taskId,packageSha256},actor,action,params)=>api('component-production/execute',{taskId,packageSha256,actor,action,params});
 const a=await make('面板',48,120),b=await make('面板2',1,121),c=await make('经验',1,122),d=await make('商店',1,123);
 assert.equal((await api('component-production/handoff',a.input)).packageSha256,a.packageSha256);
 for(const task of [a,b,c,d])await act(task,parent,'assign');
 await assert.rejects(act(a,parent,'take'),/独立线程/);
 await assert.rejects(act({...a,packageSha256:'0'.repeat(64)},one,'take'),/摘要/);
 assert.equal((await act(a,one,'take')).scope.length,48);
 await assert.rejects(act(a,two,'take'),/租约/);
 await assert.rejects(act(b,two,'take'),/同系列/);
 await act(c,two,'take');
 await assert.rejects(act(d,three,'take'),/两个图片/);
 const images=await act(a,one,'observe',{style:false});
 assert.equal(Object.keys(images.visual_inputs).length,48);
 await act(a,one,'release');await act(c,two,'release');
 await assert.rejects(act(b,one,'take'),/独立线程/);
 const e=await make('增量',3,124,['C02','C03']);
 await act(e,parent,'assign');await act(e,three,'take');
 const task=JSON.parse(await readFile(e.packagePath));
 assert.equal(JSON.parse(await readFile(task.receiptPath)).entries.length,2);
 const started=await act(e,three,'initialize',fixtureSpecs(task.scope.componentIds));
 const first=await act(e,three,'advance');assert.equal(first.componentId,'C02');
 assert.equal((await act(e,three,'advance')).boundary,'reconcile');
 await act(e,three,'defer-infrastructure',{component_id:'C02',attempt_id:first.prepared.attempt_id,phase:'direct',kind:'service_error',observed_error:'503'});
 const read=await act(e,three,'finish');
 assert.deepEqual(read.skipped,['C02']);assert.equal(read.current.componentId,'C03');
 assert.equal(read.remaining,2);assert.equal(read.reserved,1);
 assert.equal((await api('component-production/progress?requestId='+started.requestId)).reserved,1);
 assert.equal((await api('component-production/handoff',e.input)).packageSha256,e.packageSha256);
});

test('透明阶段仅交接一次，协调者以独立执行者的同一合成回执完成保存和预检',async t=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-alpha-')));
 const {api,make,close}=await openHandoffFixture(root);
 t.after(async()=>{await close();await rm(root,{recursive:true,force:true,maxRetries:6});});
 const {taskId,packagePath,packageSha256}=await make('透明交接',1,111),parent=randomUUID(),actor=randomUUID();
 const act=(who,action,params={},extra={})=>api('component-production/execute',{actor:who,taskId,packageSha256,action,params,...extra});
 await act(parent,'assign');const claim=await act(actor,'take');
 await act(actor,'initialize',fixtureSpecs(claim.scope));
 const script=await promisify(execFile)(process.env.LAYERSCENE_PYTHON??'python',
  ['-X','utf8','-B','test-support/alpha-package-fixture.py',claim.outputDirectory],{windowsHide:true});
 const mock=JSON.parse(script.stdout),alpha=await act(actor,'advance');
 assert.equal(alpha.boundary,'delegate-alpha');
 assert(!JSON.stringify(alpha).includes('original_local_reference'));
 const handoff={attemptId:alpha.attemptId,alphaSha256:alpha.packageSha256};
 await assert.rejects(act(actor,'alpha-take',{},handoff),/全新透明/);
 await assert.rejects(act(parent,'alpha-take',{},handoff),/独立线程/);
 const fresh=await act(randomUUID(),'alpha-take',{},handoff);
 assert.deepEqual(Object.keys(fresh.frozenInput).sort(),['prompt','reference_path','reference_sha256','tool_options']);
 await assert.rejects(act(randomUUID(),'alpha-take',{},handoff));
 await copyFile(mock.result_json_path,fresh.returnPath);
 const returnArgs={phase:'alpha',component_id:'C01',attempt_id:alpha.attemptId,forwarded:true,
  result_json_path:fresh.returnPath,expected_result_fingerprint:mock.expected_result_fingerprint,expected_image_sha256:'0'.repeat(64)};
 await assert.rejects(act(actor,'accept',returnArgs),/归属待核对|文件或保存异常/);
 const saved=await act(actor,'accept',{phase:'alpha',component_id:'C01',attempt_id:alpha.attemptId,forwarded:true,
  result_json_path:fresh.returnPath,expected_result_fingerprint:mock.expected_result_fingerprint,expected_image_sha256:mock.expected_image_sha256});
 assert.equal(saved.state,'saved');assert.equal(saved.preflight.issue,null);
 assert(saved.visual_inputs.intermediate);assert(saved.visual_inputs.local);
 const result=await act(actor,'finish');assert.equal(result.reserved,3);assert.equal(result.receipts,3);
 assert.equal(result.qualified,0);
});
