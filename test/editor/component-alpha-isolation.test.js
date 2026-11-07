import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {assertAlphaReady,freezeAlphaAttempt,verifyAlphaStart,verifyAlphaReturn,saveAlphaReturn} from '../../src/editor/component-alpha-isolation.js';
const sha=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'ls-alpha-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const png=await readFile(new URL('../fixtures/panel.png',import.meta.url)),reference=join(directory,'solid.png');await writeFile(reference,png);
 const frozen={prompt:'完整冻结外观与透明要求',reference_path:reference,reference_sha256:sha(png),tool_options:{transparent_background:true}},input=join(directory,'input.json');await writeFile(input,JSON.stringify(frozen));
 const task={id:'task',imageCoordinationId:'image',projectId:'project',executors:['owner'],status:'stage_done',attempt:{phase:'solid'}},owner={executorId:'owner',runId:'run',state:'held'},ready={executor:'alpha-1',storage_verified:true,fresh:true,fork_turns:'none',delegation:{tool:'collaboration.spawn_agent',forkTurns:'none',toolResult:{agent_id:'alpha-1'},evidence:'受控宿主委派回执'}};
 const work={phase:'alpha',component_id:'C01',attempt_id:'attempt-1',permission_consumed:true,frozen_input:frozen,input_record_path:input,frozenInputSha256:sha(await readFile(input)),toolArguments:{prompt:frozen.prompt,referenced_image_paths:[reference],transparent_background:true},executor:ready.executor};
 return {directory,png,task,owner,ready,work};
}
test('alpha仅接受全新无历史执行者及绑定同一实际委派返回',async t=>{
 const f=await fixture(t);
 assert.throws(()=>assertAlphaReady({...f,ready:{...f.ready,delegation:undefined}}),/委派/);
 assert.throws(()=>assertAlphaReady({...f,ready:{...f.ready,executor:'other'}}),/委派/);
 assert.throws(()=>assertAlphaReady({...f,usedExecutors:['alpha-1']}),/全新/);
 assertAlphaReady(f);
 assertAlphaReady({...f,ready:{...f.ready,delegation:{...f.ready.delegation,toolResult:{task_name:'alpha-1'}}}});
 const binding=await freezeAlphaAttempt(f),packet=JSON.parse(await readFile(binding.path));
 assert.deepEqual(Object.keys(packet).sort(),['attemptId','executorId','governance','limit','parent','reference','save','schema','toolArguments'].sort());
 assert.equal(packet.limit,1);assert.deepEqual(packet.toolArguments,f.work.toolArguments);
 assert.equal(packet.reference.sha256,sha(f.png));assert.equal(packet.parent.ownerId,'owner');
 assert.equal(await verifyAlphaStart({...f,binding,attemptId:'attempt-1',executor:'alpha-1',packageSha256:binding.sha256,observedReferenceSha256:sha(f.png)}),true);
});
test('专用执行者仅保全自己的原返回，参数改变和保存冲突均不重生或覆盖',async t=>{
 const f=await fixture(t),binding=await freezeAlphaAttempt(f),raw={image_url:'data:image/png;base64,'+f.png.toString('base64')},input={packetPath:binding.path,packageSha256:binding.sha256,executorId:f.ready.executor,toolArguments:f.work.toolArguments,rawResult:raw,observedReferenceSha256:sha(f.png),forwarded:true};
 await assert.rejects(saveAlphaReturn({...input,toolArguments:{...input.toolArguments,prompt:'缩写'}}),/参数/);
 const receipt=await saveAlphaReturn(input);assert.equal(receipt.imageSha256,sha(f.png));assert.equal(receipt.attemptId,f.work.attempt_id);
 assert.deepEqual(await readFile(binding.save.pngPath),f.png);assert.deepEqual(await saveAlphaReturn(input),receipt);
 await assert.rejects(saveAlphaReturn({...input,rawResult:{...raw,output_hint:'另一次返回'}}),/禁止覆盖/);
 assert.equal((await verifyAlphaReturn({...f,binding,receiptPath:binding.save.receiptPath})).expected_image_sha256,sha(f.png));
 const packet=JSON.parse(await readFile(binding.path));packet.save.pngPath=join(f.directory,'parent-ledger.json');await writeFile(binding.path,JSON.stringify(packet));
 await assert.rejects(saveAlphaReturn({...input,packageSha256:sha(JSON.stringify(packet))}),/自身返回/);
 await assert.rejects(readFile(packet.save.pngPath),error=>error.code==='ENOENT');
});
test('alpha返回绑定完整原对象和PNG双摘要，篡改及错owner被拒绝且不覆盖返回',async t=>{
 const f=await fixture(t),binding=await freezeAlphaAttempt(f),packet=JSON.parse(await readFile(binding.path));
 const raw={output_hint:'同次返回原提示',image_url:'data:image/png;base64,'+f.png.toString('base64')};
 await writeFile(packet.save.resultJsonPath,JSON.stringify(raw));await writeFile(packet.save.pngPath,f.png);
 const receipt={schema:'component-alpha-receipt-v1',attemptId:f.work.attempt_id,executorId:f.ready.executor,parent:packet.parent,packageSha256:binding.sha256,toolArgumentsSha256:binding.toolArgumentsSha256,tool:'image_gen.imagegen',forwarded:true,observedReferenceSha256:packet.reference.sha256,resultJsonPath:packet.save.resultJsonPath,pngPath:packet.save.pngPath,resultFingerprint:sha(JSON.stringify({image_url:raw.image_url,output_hint:raw.output_hint})),rawResultSha256:sha(JSON.stringify(raw)),imageSha256:sha(f.png)};
 await writeFile(packet.save.receiptPath,JSON.stringify(receipt));
 const returned=await verifyAlphaReturn({...f,binding,receiptPath:packet.save.receiptPath});assert.equal(returned.expected_result_fingerprint,receipt.resultFingerprint);assert.equal(returned.expected_image_sha256,sha(f.png));assert.equal(returned.forwarded,true);
 await assert.rejects(verifyAlphaReturn({...f,binding,owner:{...f.owner,executorId:'parent'},receiptPath:packet.save.receiptPath}),/owner/);
 await writeFile(packet.save.resultJsonPath,JSON.stringify({...raw,output_hint:'另一个对象'}));
 await assert.rejects(verifyAlphaReturn({...f,binding,receiptPath:packet.save.receiptPath}),/摘要|指纹/);
});
