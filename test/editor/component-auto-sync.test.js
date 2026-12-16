import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {mkdtemp,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createWorkflowRuntime} from '../../src/editor/component-runtime.js';
import {createCanvasComponentProduction} from '../../src/editor/canvas-component-production.js';
import {createBatchWorkbenchComponentAssets} from '../../src/editor/batch-workbench-component-assets.js';
import {installComponentAutoSync,regressed} from '../../src/editor/component-auto-sync.js';

const sha=value=>createHash('sha256').update(value).digest('hex');
const fixture=fileURLToPath(new URL('../../test-support/canvas-production-fixture.py',import.meta.url));
const skill=fileURLToPath(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-12-16/',import.meta.url));
const python=process.env.LAYERSCENE_PYTHON??'python';

test('后台按冻结修订核对原账本，断开、并发刷新、服务重开及损坏恢复都沿用原调用',async t=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-auto-sync-')));
 let server,writes=0;
 const stop=()=>{server.listening=false;server.emit('close');};
 t.after(async()=>{if(server)stop();await rm(root,{recursive:true,force:true,maxRetries:8});});
 const source=join(root,'签到.png'),listing=join(root,'签到(组件列表).md'),out=join(root,'签到切图');
 const list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n| C01 | 签到底板 | 包含连续边框，排除数字 | 透明PNG | sign-in-panel |\n';
 const bytes=await readFile(new URL('../fixtures/panel.png',import.meta.url));
 await writeFile(source,bytes);await writeFile(listing,list);
 const projectId=randomUUID(),pageId=randomUUID(),sourceVersionId=randomUUID(),componentRevision=randomUUID();
 const input={projectId,pageId,sourceVersionId,componentRevision};
 const prepared={target:{projectId,pageId,sourceVersionId,filePath:source,sourceSha256:sha(bytes)},source:{},
  listFileStatus:'verified',list:{id:componentRevision,filePath:listing,listSha256:sha(list),version:1,observations:[],
   rows:[{id:'C01',name:'签到底板',description:'包含连续边框，排除数字',outputType:'透明PNG',englishName:'sign-in-panel'}]}};
 const service={root,workflowRuntime:createWorkflowRuntime({python}),candidateOperation:(_,fn)=>fn(),readCanvasProject:()=>({}),pageFor:()=>({}),
  editError:(msg,status)=>Object.assign(new Error(msg),{status})};
 const observation={prepare:async()=>prepared,verifiedPreviousList:async()=>null};
 const production=()=>createCanvasComponentProduction(service,observation,skill);
 const run=action=>promisify(execFile)(python,['-B',fixture,skill,action,root,source,listing,out],
  {windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
 const canvas=production(),{target}=await canvas.prepareFromObservation(prepared,['C01'],{legacy:true});
 await run('initialize');
 const {requestId}=await canvas.start({target,outputDirectory:out},{allowLegacyListPath:true});
 const monitor=()=>{
  server=new EventEmitter();
  installComponentAutoSync({server,service,canvasComponentProduction:production(),beginMutation:()=>()=>writes++,interval:70});
  server.listening=true;server.emit('listening');
 };
 const wait=async check=>{
  let current;
  for(let i=0;i<200;i++){
   [current]=(await canvas.state(input)).runs;
   if(check(current))return current;
   await delay(100);
  }
  assert.fail('投影未更新 '+JSON.stringify([current?.authorityError,current?.summary?.next_action]));
 };
 const batch={id:randomUUID(),componentProduction:{requests:[{approvalId:randomUUID(),scope:{id:randomUUID(),intent:'production',
  sourcePath:source,listPath:listing},listEntryId:componentRevision,outputDirectory:out,inputDirectory:root}]}};
 const workbench=createBatchWorkbenchComponentAssets(service,{readRecord:async()=>batch});
 const version=async listEntryId=>(await workbench.version(batch.id,{listEntryId})).version;
 const initial=await version(componentRevision),other=randomUUID(),unrelated=await version(other);
 monitor();
 await run('reserve');
 const reserved=await wait(r=>r.summary.reserved_calls===1);
 assert.notEqual(await version(componentRevision),initial);
 assert.equal(await version(other),unrelated);
 assert.equal((await canvas.state({...input,componentRevision:other})).runs.length,0);
 assert.equal(reserved.workflow.version,'black-white-pair-ui-assets-2026-12-16');
 const stage=reserved.members[0].stages[0],original=await readFile(stage.recordPath);
 await writeFile(stage.recordPath,'{');
 const incomplete=await wait(r=>r.authorityError);
 assert.equal(incomplete.members[0].stages[0].attemptId,stage.attemptId);
 await writeFile(stage.recordPath,original);
 await wait(r=>!r.authorityError);
 stop();
 await run('interrupt-save');await run('accept');await run('approve');
 const evidence=await readFile(stage.recordPath);
 monitor();
 const done=await wait(r=>r.members[0].status==='qualified');
 assert.equal(done.latestQualified.componentId,'C01');
 assert.equal(done.summary.call_evidence.recorded_return_receipts,1);
 const count=writes;
 await Promise.all([canvas.sync({requestId}),canvas.sync({requestId})]);
 await delay(300);
 assert.equal(writes,count);
 assert.deepEqual(await readFile(stage.recordPath),evidence);
 await rename(out,out+'-离线');
 assert.deepEqual((await wait(r=>r.authorityError)).latestQualified,done.latestQualified);
 await rename(out+'-离线',out);
 await wait(r=>!r.authorityError);
 const png=done.members[0].artifacts[0],image=await readFile(png.path);
 await writeFile(png.path,bytes);
 assert.equal((await wait(r=>r.authorityError)).members[0].artifacts[0].sha256,sha(image));
 await writeFile(png.path,image);
 const recovered=await wait(r=>!r.authorityError);
 assert.equal(recovered.members[0].artifacts[0].attemptId,stage.attemptId);
 assert.equal(recovered.summary.reserved_calls,1);
});

test('同一预留不能换调用、撤回回执或倒退已验证的阶段',()=>{
 const before={summary:{reserved_calls:1,call_evidence:{recorded_return_receipts:1}},
  members:[{assets:[],stages:[{phase:'direct',status:'saved',resultFingerprint:'abc',attemptId:'original'}]}]};
 for(const change of [{attemptId:'other'},{resultFingerprint:null},{status:'dispatched'}]){
  const after=structuredClone(before);
  Object.assign(after.members[0].stages[0],change);
  assert.equal(regressed(before,after),true);
 }
 assert.equal(regressed(before,structuredClone(before)),false);
 const duplicate=structuredClone(before);
 duplicate.summary.call_evidence.recorded_return_receipts=0;
 assert.equal(regressed(before,duplicate),false,'重复指纹降低可信总数时，保留原回执并继续核对');
 const timedOut=structuredClone(before),stage=timedOut.members[0].stages[0];
 Object.assign(stage,{status:'deferred_timeout',resultFingerprint:null,usage:{attemptIds:['original']}});
 const retry=structuredClone(timedOut);
 Object.assign(retry.members[0].stages[0],{status:'pending',attemptId:null});
 assert.equal(regressed(timedOut,retry),false,'旧策略回补保留原调用');
 retry.members[0].stages[0].usage.attemptIds=[];
 assert.equal(regressed(timedOut,retry),true);
});
