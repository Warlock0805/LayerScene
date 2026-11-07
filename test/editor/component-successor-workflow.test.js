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
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'layerscene-successor-cli-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const output=join(root,'original'),source=join(root,'source.png'),listing=join(root,'list.md'),evidence=join(root,'original-evidence');await mkdir(evidence);
 await run('python',['-B','-c','from PIL import Image; import sys; Image.new("RGBA",(8,8),(20,140,130,255)).save(sys.argv[1])',source]);
 await writeFile(listing,'| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 按钮底板 | 实心青绿按钮底板；排除继续文字 | 透明PNG | button |\n');
 let seq=0;const op=async(operation,args={},target=output,skill=oldRoot)=>{const request=join(root,'request-'+(++seq)+'.json');await writeFile(request,JSON.stringify({skill_root:skill,output:target,evidence:target===output?evidence:join(root,'successor-evidence'),task:target===output?'original-run':'successor-run',owner:'workflow-cli-test',operation_id:'op-'+seq,operation,arguments:args}));try{return JSON.parse((await run('python',['-B',adapter,request],{maxBuffer:2**20,env:{...process.env,PYTHONIOENCODING:'utf-8'}})).stdout);}catch(error){const result=JSON.parse(error.stdout);throw new Error(result.error||JSON.stringify(result));}};
 const reference=await op('reference',{source,destination:join(root,'reference.png'),box:[0,0,8,8]});
 const identity={...reference,observation:{status:'observed',location:'受控夹具原图完整按钮底板',reference_sha256:reference.reference_sha256},visual_spec:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(k=>[k,k==='exclusions'?'排除普通继续文字':'受控夹具指定单件视觉预期'])),effects_kind:'none'};
 const fallback={background:'white',reason:'受控夹具青绿色与白色背景清晰区分'};
 const args={source,listing,entries:[{path:listing,revision:1}],receipt_path:join(root,'original-receipt.json'),evidence_ref:'fixture-original-confirmation',confirmation_id:'fixture-original',confirmed_at:1794009600,call_limit:1,phase_call_limits:{direct:1,solid:1,alpha:2},identity,fallback};
 await op('initialize',args);
 const first=await op('advance',{ready:{executor:'fixture-direct',storage_verified:true}});const work=first.reply.work;
 const png=await readFile(source),returned={image_url:'data:image/png;base64,'+png.toString('base64')},resultPath=join(root,'returned.json');await writeFile(resultPath,JSON.stringify(returned));
 await op('accept-return',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,result_json_path:resultPath,expected_result_fingerprint:hash(canonical(returned)),expected_image_sha256:hash(png),forwarded:true});
 await op('reject-reviewed',{component_id:'C01',phase:'direct',attempt_id:work.attempt_id,candidate_sha256:hash(png),reason:'受控夹具按钮内部不连续',review:{content_status:'fail',details:'受控夹具按钮内部存在明确缺口，属于质量失败'}});
 await op('advance',{ready:{executor:'fixture-direct',storage_verified:true}});
 return {root,output,source,listing,identity,fallback,args,op,work};
}

test('原冻结版只读核验已审 direct 失败与耗尽预算，返回后继所需的权威材料且不改原字节',async t=>{
 const f=await fixture(t),before=await snapshot(f.output),authority=await f.op('predecessor-inspect',{component_id:'C01'});
 assert.equal(authority.eligible,true);assert.equal(authority.dispatchGranted,false);assert.equal(authority.predecessor.attempt_id,f.work.attempt_id);assert.equal(authority.predecessor.call_limit,1);assert.equal(authority.predecessor.reserved_calls,1);assert.deepEqual(authority.fallback,f.fallback);assert.equal(authority.rejection_review.content_status,'fail');assert.deepEqual(await snapshot(f.output),before);
});

test('独立后继沿原身份从 solid 起步，direct 零次且追加批准严格为 0/1/2',async t=>{
 const f=await fixture(t),authority=await f.op('predecessor-inspect'),before=await snapshot(f.output),output=join(f.root,'successor');
 const initialized=await f.op('initialize-successor',{...f.args,receipt_path:join(f.root,'successor-receipt.json'),confirmation_id:'fixture-additional-approval',call_limit:3,phase_call_limits:{direct:0,solid:1,alpha:2},predecessor:authority.predecessor},output,newRoot);
 assert.match(initialized.contract_sha256,/^[a-f0-9]{64}$/);
 const inspected=await f.op('inspect',{},output,newRoot);assert.equal(inspected.status.next.phase,'solid');assert.equal(inspected.status.reserved_calls,0);assert.deepEqual(inspected.status.phase_call_limits,{direct:0,solid:1,alpha:2});
 const first=await f.op('advance',{ready:{executor:'fixture-solid',storage_verified:true,fresh:true,fork_turns:'none'}},output,newRoot);assert.equal(first.reply.work.phase,'solid');assert.equal(first.reply.work.frozen_input.tool_options.transparent_background,false);assert.deepEqual(await snapshot(f.output),before);
});
