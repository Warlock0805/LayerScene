import {randomUUID} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {digest} from '../src/editor/reference-planning.js';

// 用项目已有样图走真实任务包和本地审核协议。模拟的两个执行身份均只作用于测试服务。
export async function syntheticComponent(ok,packet,{owner,reject=false,afterReject}={}){
 const actor=randomUUID();
 const run=(action,params={},id=actor)=>ok('/api/canvas/component-production/execute',{
  action,params,actor:id,taskId:packet.taskId,packageSha256:packet.packageSha256});
 await run('assign',{},owner);
 const claim=await run('take');
 const fields=['subject','geometry','appearance','details','exclusions','completion','effects'];
 const componentId='C01';
 await run('observe',{componentIds:[componentId]});
 await run('initialize',{specs:[{componentId,effectsKind:'none',
  visualSpec:Object.fromEntries(fields.map(key=>[key,'合成测试底板 · '+key])),
  fallback:{background:'black',reason:'浅色边缘合成测试'}}]});
 const step=await run('advance');
 const attempt={component_id:componentId,phase:'direct',attempt_id:step.prepared.attempt_id};
 const png=await readFile(new URL('../test/fixtures/panel.png',import.meta.url));
 const raw=join(claim.returns,attempt.attempt_id+'.json'),result={image_url:'data:image/png;base64,'+png.toString('base64')};
 await writeFile(raw,JSON.stringify(result),{flag:'wx'});
 await run('accept',{...attempt,result_json_path:raw,expected_result_fingerprint:digest(result),expected_image_sha256:digest(png),forwarded:true});
 if(reject){
  await run('reject',{...attempt,candidate_sha256:digest(png),reason:'合成测试：边框缺口',
   review:{content_status:'fail',details:'合成夹具仅验证驳回和自动返修'}});
  await afterReject?.();
  return run('advance');
 }
 const normalize=value=>Array.isArray(value)?value.map(normalize):value&&typeof value==='object'?
  Object.fromEntries(Object.keys(value).sort().map(key=>[key,normalize(value[key])])):value;
 const identity=JSON.parse(await readFile(join(claim.outputDirectory,'two-stage-contract.json'))).component_identities.C01;
 const checks=keys=>Object.fromEntries(keys.map(key=>[key,{status:'pass',observed:'受控夹具只验原账本回接'}]));
 await run('commit',{...attempt,review_note:{schema:'single-component-review-v1',
  identity_review:{status:'pass',reviewer:'合成回归',candidate_sha256:digest(png),identity_sha256:digest(normalize(identity)),
   checks:checks(fields),transparency:checks(['light_background','dark_background','holes_edges'])},
  output:{mode:'透明PNG',status:'pass',details:'受控夹具透明边缘'}}});
 return run('finish');
}
