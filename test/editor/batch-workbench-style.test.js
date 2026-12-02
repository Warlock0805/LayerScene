import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const runFile=promisify(execFile);

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-batch-style-')));
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(root,'projects')}));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,body)=>{
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},
   ...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:response.status,value:response.headers.get('content-type')?.startsWith('image/')?
   Buffer.from(await response.arrayBuffer()):await response.json()};
 };
 const ok=async(path,body)=>{const result=await call(path,body);assert.equal(result.status,200,JSON.stringify(result.value));return result.value;};
 const sourcePath=join(root,'首页.png'),variantPath=join(root,'领取状态.png');
 const source=solidPng(20,16),variant=solidPng(24,16);
 await Promise.all([writeFile(sourcePath,source),writeFile(variantPath,variant)]);
 const batch=await ok('/api/batch-workbench',{operationId:randomUUID(),files:[{filePath:variantPath,businessState:'已领取'},{filePath:sourcePath}]});
 return {root,origin,ok,call,source,batch,base:`/api/batch-workbench/${batch.id}/style`};
}

test('文字样图从推荐和额度确认进入原单图试做，只采用已核对的同一版',async t=>{
 const f=await fixture(t),[variant,source]=f.batch.items;
 const {recommendation}=await f.ok(f.base);
 assert.equal(recommendation.itemId,source.id);
 const proposalId=randomUUID(),proposal={operationId:proposalId,selection:'recommended',itemId:source.id,sourceId:source.sources[0].id,
  instructions:'日光下的竹木与暖白纸面',limit:2};
 await f.ok(`${f.base}/propose`,proposal);
 const callId=randomUUID(),promptPath=join(f.root,'首页提示词.md'),resultPath=join(f.root,'试做原返回.png');
 const result=solidPng(28,22);
 await Promise.all([writeFile(promptPath,'重绘首页为日光下的竹木与暖白纸面，保留功能及位置。'),writeFile(resultPath,result)]);
 const plan={explorationId:proposalId,operationId:callId,promptPath,scope:'试做首页完整当前层，保留版式及文案'};
 assert.equal((await f.call(`${f.base}/begin`,plan)).status,409);
 const approved=await f.ok(`${f.base}/approve`,{explorationId:proposalId});
 assert.equal(approved.current.approval.limit,2);
 assert.equal(approved.current.approval.reference,null);
 assert.equal(approved.current.approval.source.sha256,sha256(f.source));
 const config=join(f.root,'canvas.json'),plugin=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));
 await writeFile(config,JSON.stringify({mode:'canvas',origin:f.origin}));
 const tool=async(action,input={})=>{
  const {stdout}=await runFile(process.execPath,[plugin,'--canvas-config',config,'--call',JSON.stringify({name:'layerscene_batch_style',
   arguments:{action,batchId:f.batch.id,...input}})],{windowsHide:true});
  return JSON.parse(stdout);
 };
 assert.deepEqual((await tool('read')).current.approval,approved.current.approval);
 assert.deepEqual((await tool('begin',plan)).dispatch,{callId,maySubmit:true});
 assert.deepEqual((await f.ok(`${f.base}/begin`,plan)).dispatch,{callId,maySubmit:false});
 assert.equal((await f.call(`${f.base}/begin`,{...plan,operationId:randomUUID()})).status,409);
 assert.equal((await tool('return',{explorationId:proposalId,operationId:callId,resultPath})).current.used,1);
 const {current}=await f.ok(f.base);
 assert.equal(current.used,1);
 assert.equal(current.candidates[0].image.sha256,sha256(result));
 assert.deepEqual(await f.ok(`${f.base}/images/${current.candidates[0].id}`),result);
 assert.equal((await f.call(`${f.base}/begin`,{...plan,operationId:randomUUID()})).status,409);
 const decisionId=randomUUID();
 const decision=await f.ok(`${f.base}/review`,{operationId:decisionId,candidateId:current.candidates[0].id,remainingItemIds:[],limit:0});
 assert.equal(decision.pendingReference.remaining.limit,0);
 assert.equal(decision.reference,null);
 await f.ok(`${f.base}/lock`,{decisionId});
 await writeFile(resultPath,solidPng(10,9));
 const reopened=await f.ok(f.base);
 assert.equal(reopened.reference.image.sha256,sha256(result));
 assert.deepEqual(reopened.reference.remaining.items,[]);
 assert.deepEqual(await f.ok(`${f.base}/references/${decisionId}/image`),result);
 assert.equal(reopened.current.approval.source.itemId,source.id);
 assert.notEqual(reopened.current.approval.source.itemId,variant.id);
});

test('指定样图沿用有参考的原清单，候选可对照且只能采用原验收版',async t=>{
 const f=await fixture(t),[variant,source]=f.batch.items;
 const sourcePath=source.sources[0].path,referencePath=join(f.root,'参考.png'),manifestPath=join(f.root,'ui-style-job.json');
 const candidateDir=join(f.root,'candidate'),promptDir=join(f.root,'提示词'),outputDir=join(f.root,'ai生成');
 const promptPath=join(promptDir,'首页.md'),instructions='铜制开关与暖纸面',promptText='沿已确认的铜制参考重绘首页，保留界面内容。';
 await Promise.all([mkdir(candidateDir),mkdir(promptDir),mkdir(outputDir)]);
 const artifact=async(path,bytes)=>{await writeFile(path,bytes);return {path,sha256:sha256(bytes)};};
 const reference=await artifact(referencePath,solidPng(10,8)),prompt=await artifact(promptPath,promptText);
 const original={path:sourcePath,sha256:sha256(f.source)};
 const decisions={style:instructions,delivery:'image',target:'keep',layout:'in_place',language:'original'},stem='首页';
 const item={stem,source:original,prompt,requirement_version:'v1',status:'prompt_ready',active_call:null,versions:{v1:{limit:2}}};
 const job={schema_version:5,source_dir:f.root,output_dir:outputDir,candidate_dir:candidateDir,prompt_dir:promptDir,style_ref:reference,
  budget:{page_limit:2,batch_limit:2},decisions,items:[item],calls:[]};
 const writeJob=()=>writeFile(manifestPath,JSON.stringify(job));
 await writeJob();
 const operationId=randomUUID();
 await f.ok(`${f.base}/propose`,{operationId,selection:'manual',itemId:source.id,sourceId:source.sources[0].id,instructions,referencePath,limit:2});
 await f.ok(`${f.base}/approve`,{explorationId:operationId});
 const sync={explorationId:operationId,manifestPath,stem,mode:'current'};
 const recordCall=async(index,status)=>{
  const id=randomUUID().replaceAll('-',''),dir=join(candidateDir,'calls',id);
  await mkdir(dir,{recursive:true});
  const method='full_screen_generate',result=await artifact(join(dir,'raw.png'),solidPng(25+index,19));
  const plan={route:'first_redraw',method,tool:'image_gen',edit_object:sourcePath,scope:`完整重绘首页 · ${index}`};
  const entry={id,item_id:stem,version:'v1',sequence:index,method,plan,prompt_text:promptText,created_at:new Date().toISOString(),
   inputs:{source:original,prompt,style_ref:reference,decisions,contract_sha256:'3'.repeat(64),dependencies:{}}};
  const snapshot=await artifact(join(dir,'inputs.json'),JSON.stringify({...entry,status:'submitted'}));
  const call={...entry,result,snapshot,status,review:status==='needs_repair'?{outcome:'no_improvement',note:'按钮字重需要调整'}:{outcome:'passed'}};
  job.calls.push(call);
  return call;
 };
 await recordCall(1,'needs_repair');
 await writeJob();
 const late=await f.call(`${f.base}/sync`,sync);
 assert.equal(late.status,409);
 assert.match(late.value.error,/首个调用前/);
 job.calls.length=0;
 await writeJob();
 assert.equal((await f.ok(`${f.base}/sync`,sync)).current.original.manifestPath,manifestPath);
 const competingPath=join(f.root,'另一份-ui-style-job.json');
 await writeFile(competingPath,JSON.stringify(job));
 assert.equal((await f.call(`${f.base}/sync`,{...sync,manifestPath:competingPath})).status,409);
 const old=await recordCall(1,'needs_repair');
 const accepted=await recordCall(2,'accepted'),bytes=await readFile(accepted.result.path),spec='7'.repeat(64);
 const output=await artifact(join(outputDir,`${stem}.png`),bytes);
 const components=await artifact(join(outputDir,`${stem}.components.json`),JSON.stringify({schema_version:1,item_id:stem,image_sha256:output.sha256,
  source_sha256:original.sha256,spec_sha256:spec,coordinate_space:'source',canvas_size:[20,16],components:[{id:'C01',name:'返回',role:'button'}]}));
 const report={verification_schema_version:7,ok:true,input:accepted.result.path,input_sha256:output.sha256,method:accepted.method,
  machine_checks:{status:'passed'},visual_review:{status:'passed'},review_inputs:{source:original,prompt,manifest:{path:manifestPath,stem},
   spec_sha256:spec,contract_sha256:accepted.inputs.contract_sha256}};
 accepted.verification=await artifact(join(candidateDir,'原审查.json'),JSON.stringify(report));
 const verification=await artifact(join(candidateDir,'晋级审查.json'),JSON.stringify({...report,input:output.path,components_sha256:components.sha256,
  promoted_from:{input:accepted.result.path,verification_report:accepted.verification.path,verification_sha256:accepted.verification.sha256}}));
 Object.assign(item,{active_call:accepted.id,status:'accepted',output,components,verification});
 await writeJob();
 const {current}=await f.ok(`${f.base}/sync`,sync);
 assert.equal(current.used,2);
 assert.equal(current.calls[0].reason,'按钮字重需要调整');
 assert.equal(current.calls[1].plan.promptText,promptText);
 assert.equal(current.candidates[0].callId,old.id);
 assert.deepEqual(await f.ok(`${f.base}/images/${current.candidates[0].id}`),await readFile(old.result.path));
 assert.equal(current.candidates[1].files.components.path,components.path);
 const review={operationId:randomUUID(),candidateId:current.candidates[1].id,remainingItemIds:[variant.id],limit:2};
 assert.equal((await f.call(`${f.base}/review`,{...review,candidateId:current.candidates[0].id})).status,409);
 await f.ok(`${f.base}/review`,review);
 const verified=await readFile(verification.path);
 await writeFile(verification.path,'{}');
 assert.equal((await f.call(`${f.base}/lock`,{decisionId:review.operationId})).status,409);
 await writeFile(verification.path,verified);
 await f.ok(`${f.base}/lock`,{decisionId:review.operationId});
 const reopened=await f.ok(f.base);
 assert.equal(reopened.reference.remaining.items[0].sha256,variant.version.sha256);
 assert.equal(reopened.reference.remaining.limit,2);
 assert.equal(reopened.reference.image.path,output.path);
 assert.deepEqual(await f.ok(`${f.base}/references/${review.operationId}/image`),bytes);
 const update=await f.ok(`${f.base}/review`,{...review,operationId:randomUUID(),limit:3});
 assert.equal(update.reference.remaining.limit,2);
 assert.equal(update.pendingReference.remaining.limit,3);
});

test('工作台可核对推荐页、授权、对照和锁定后的样图交付',async t=>{
 const f=await fixture(t);
 const page=await openEditorPage({origin:`${f.origin}/batch-workbench?batchId=${f.batch.id}`,modules:['canvas-component-observation','batch-workbench-list-review','batch-workbench-host','batch-workbench-style','batch-workbench-component-assets','batch-workbench-resume','batch-workbench-restyle','batch-workbench']});
 t.after(()=>page.dispose());
 await page.waitFor(()=>page.$('#batch-style-propose'));
 page.$('#batch-style-instructions').value='雾蓝玻璃与白字';
 await page.click('#batch-style-propose');
 assert.match(page.$('#batch-style-scope').querySelector('p').textContent,/首页\.png/);
 assert.match(page.$('#batch-style-scope').querySelector('li').textContent,/候选/);
 await page.click('#batch-style-approve');
 const {current}=await f.ok(f.base);
 const callId=randomUUID(),promptPath=join(f.root,'原提示词.md'),resultPath=join(f.root,'原返回.png');
 await Promise.all([writeFile(promptPath,'保留全部功能，使用雾蓝玻璃与白字。'),writeFile(resultPath,solidPng(25,20))]);
 await f.ok(`${f.base}/begin`,{explorationId:current.id,operationId:callId,promptPath,scope:'仅试这一页'});
 await f.ok(`${f.base}/return`,{explorationId:current.id,operationId:callId,resultPath});
 await page.click('#batch-refresh');
 const preview=page.$('#batch-style-candidates').querySelectorAll('img');
 assert.equal(preview.length,2);
 assert.match(preview[0].src,/sources\/.*\/image$/);
 assert.match(preview[1].src,/style\/images\//);
 await page.click('#batch-style-review');
 assert.match(page.$('#batch-style-decision').querySelector('p').textContent,/仅交付样图/);
 await page.click('#batch-style-lock');
 assert.match(page.$('#batch-style-reference').querySelector('p').textContent,/已锁定/);
 await page.click('#batch-refresh');
 assert.ok(page.$('#batch-style-reference').querySelector('img'));
 assert.equal(page.$('#batch-back').href,'/batch-workbench');
});
