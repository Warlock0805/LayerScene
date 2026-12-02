import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const exec=promisify(execFile);
const skill=fileURLToPath(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url));
const pluginEntry=fileURLToPath(new URL('../../plugins/layerscene/server.mjs',import.meta.url));
const list='| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n'+
 '| C01 | 设置图标 | 包含方形底板，排除相邻文字。 | 透明PNG | settings-icon |\n'+
 '| C02 | 返回图标 | 包含箭头底板，排除箭头文字。 | 透明PNG | return-icon |\n'+
 '| C03 | 确认图标 | 包含确认底板，排除确认文字。 | 透明PNG | confirm-icon |\n';
const positions=['C01','C02','C03'].map((componentId,index)=>({componentId,referenceBBox:[index*10,4,index*10+8,17],
 evidence:'受控夹具中独立标定的图标位置',status:'observed',observationMethod:'actual-image-review'}));

async function fixture(t,files){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-batch-component-assets-')));
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),
  componentProductionSkillDirectory:process.env.LAYERSCENE_COMPONENT_SKILL??skill}));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(`${origin}/batch-workbench`)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const api=async(route,input)=>{
  const result=await fetch(`${origin}${route}`,{method:input===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},
   body:input===undefined?undefined:JSON.stringify(input)});
  const value=result.headers.get('content-type')?.startsWith('image/')?Buffer.from(await result.arrayBuffer()):await result.json();
  return {status:result.status,value};
 };
 const ok=async(route,input)=>{const result=await api(route,input);assert.equal(result.status,200,JSON.stringify(result.value));return result.value;};
 const filePath=join(root,'设置.png'),listPath=join(root,'设置(组件列表).md');
 if(!files)await Promise.all([writeFile(filePath,solidPng(80,60)),writeFile(listPath,list)]);
 const batch=await ok('/api/batch-workbench',{operationId:randomUUID(),files:(files??[filePath]).map(filePath=>({filePath})),workingDirectory:root});
 const resume=`/api/batch-workbench/${batch.id}/resume`,production=`/api/batch-workbench/${batch.id}/production`;
 async function register(item,listPath,evidence,observations){
  const value=await ok(resume,{action:'register',kind:'list',itemId:item.id,filePath:listPath,evidence,observations,
   ...(observations?{sha256:sha(await readFile(listPath)),sourceSha256:item.version.sha256}:{})});
  return value.entries.find(entry=>entry.itemId===item.id);
 }
 async function approve(entry,intent,componentIds,callLimit){
  const result=await ok(resume,{action:'confirm-review',entryId:entry.id,sha256:entry.artifact.sha256,sourceSha256:entry.basis.sha256,
   reviewVersion:entry.review.version,componentIds,intent,callLimit,...(intent==='production'?{attemptPolicy:'stop-on-first-failure'}:{})});
  return result.entries.find(item=>item.id===entry.id);
 }
 return {root,origin,batch,api,ok,resume,production,filePath,listPath,register,approve};
}

test('只有制作确认可领取，同一确认的重复点击只形成一个冻结请求',async t=>{
 const f=await fixture(t);
 let entry=await f.register(f.batch.items[0],f.listPath,undefined,positions);
 entry=await f.approve(entry,'list-only',['C01'],0);
 const ref=()=>({listEntryId:entry.id,approvalId:entry.review.approval.id});
 const chat=`/api/batch-workbench/${f.batch.id}/chat-execution`;
 const native=()=>({kind:'component-production',...ref()});
 assert.equal((await f.api(`${f.production}/dispatch`,ref())).status,409);
 assert.equal((await f.api(`${chat}/claim`,native())).status,409);
 entry=await f.approve(entry,'production',['C02','C03'],1);
 const [one,two]=await Promise.all([f.ok(`${f.production}/dispatch`,ref()),f.ok(`${f.production}/dispatch`,ref())]);
 assert.deepEqual(one.dispatch,two.dispatch);
 const hostAttempts=await Promise.all([f.ok(`${chat}/claim`,native()),f.ok(`${chat}/claim`,native())]);
 assert.equal(hostAttempts.filter(value=>value.dispatch).length,1);
 const {requestId,authorization}=hostAttempts.find(value=>value.dispatch).dispatch;
 await f.ok(`${chat}/receipt`,{requestId,authorization,stage:'started'});
 const config=join(f.root,'plugin.json');
 await writeFile(config,JSON.stringify({origin:f.origin,mode:'canvas'}));
 const arguments_={batchId:f.batch.id,action:'claim',...ref()};
 const mcp=exec(process.execPath,[pluginEntry,'--canvas-config',config,'--call',
  JSON.stringify({name:'layerscene_batch_component_assets',arguments:arguments_})]).then(({stdout})=>JSON.parse(stdout));
 const claims=await Promise.all([f.ok(`${f.production}/claim`,ref()),mcp]);
 assert.equal(claims.filter(result=>result.mayStart).length,1);
 assert.deepEqual(claims[0].scope.componentIds,['C02','C03']);
 assert.equal(claims[0].scope.callLimit,1);
 assert.equal((await f.api(`${chat}/receipt`,{requestId,authorization,stage:'completed'})).status,409);
 const [page]=(await f.ok(f.production)).pages;
 assert.equal(page.listEntryId,entry.id);
 assert.deepEqual(page.members.map(({id,status})=>[id,status]),[['C01','out-of-scope'],['C02','queued'],['C03','queued']]);
 assert.equal(sha(await readFile(f.listPath)),entry.artifact.sha256);
});

test('成组授权使用同一原契约和真实预留额度，未知结果重开后仍须沿原请求核对',async t=>{
 const f=await fixture(t);
 let entry=await f.register(f.batch.items[0],f.listPath,undefined,positions);
 entry=await f.approve(entry,'production',['C02','C03'],2);
 const ref={listEntryId:entry.id,approvalId:entry.review.approval.id};
 const operate=(action,input={})=>f.ok(`${f.production}/${action}`,{...ref,...input});
 await operate('dispatch');
 const {request}=await operate('claim');
 const specs=['C02','C03'].map(componentId=>({componentId,effectsKind:'none',
  visualSpec:{subject:'夹具用实心矩形图标',geometry:'连续四边闭合的矩形边缘',appearance:'浅色不透明主体',
   details:'夹具原始区域内无独立图形',exclusions:'无相邻文字或装饰',completion:'保留可见矩形区域',effects:'无阴影或外发光'},
  fallback:{background:'black',reason:'受控夹具浅色边缘在黑底清晰'}}));
 await operate('initialize',{specs});
 const contract=JSON.parse(await readFile(join(request.outputDirectory,'two-stage-contract.json'),'utf8'));
 assert.equal(contract.confirmation_receipt.confirmation_id,ref.approvalId);
 assert.equal(contract.call_limit,2);
 assert.deepEqual(contract.rows.map(row=>row['组件英文名']),['return-icon','confirm-icon']);
 assert.deepEqual(contract.component_identities.C01.bbox,[10,4,18,17]);
 const first=await operate('advance');
 assert.equal(first.step.boundary,'generate');
 assert.equal(first.step.componentId,'C02');
 assert.equal(first.step.prepared.frozen_input.tool_options.transparent_background,true);
 const second=await operate('advance');
 assert.equal(second.step.boundary,'reconcile');
 const [page]=(await f.ok(f.production)).pages;
 assert.equal(page.originalCalls.reserved,1);
 assert.equal(page.originalCalls.actual,null);
 assert.equal(page.members.find(row=>row.id==='C02').status,'in-flight');
 assert.equal(page.members.find(row=>row.id==='C02').stages[0].attemptId,first.step.prepared.attempt_id);
 assert.equal(page.members.find(row=>row.id==='C01').status,'out-of-scope');
 const png=Buffer.from(solidPng(22,12,[85,120,150,255]));
 const resultObj={image_url:'data:image/png;base64,'+png.toString('base64')};
 const raw=join(request.inputDirectory,'returns','controlled-return.json');
 await writeFile(raw,JSON.stringify(resultObj));
 const attempt={component_id:'C02',phase:'direct',attempt_id:first.step.prepared.attempt_id};
 await operate('accept',{arguments:{...attempt,result_json_path:raw,expected_result_fingerprint:sha(JSON.stringify(resultObj)),
  expected_image_sha256:sha(png),forwarded:true}});
 await operate('reject',{arguments:{...attempt,candidate_sha256:sha(png),reason:'受控检查发现实心边框缺口',
  review:{content_status:'fail',details:'受控测试只验证实际原账本驳回事务'}}});
 assert.equal((await operate('advance')).step.boundary,'first-failure');
 const [stopped]=(await f.ok(f.production)).pages;
 assert.equal(stopped.originalCalls.reserved,1);
 assert.equal(stopped.members.find(row=>row.id==='C02').status,'failed');
 assert.equal(stopped.members.find(row=>row.id==='C03').status,'missing');
});

const archive=process.env.LAYERSCENE_TEST_COMPONENT_ARCHIVE;
test('实物旧成果保留正式 PNG 原字节、原审核归属和失败候选，采用可重开', {skip:!archive}, async t=>{
 const sourceNames=['settings-confirm','settings'];
 const f=await fixture(t,sourceNames.map(name=>join(archive,name+'.png')));
 const entryByName=new Map();
 for(const name of sourceNames){
  const item=f.batch.items.find(value=>value.sources[0].path===join(archive,name+'.png'));
  const entry=await f.register(item,join(archive,name+'(组件列表).md'),
   {outputDirectory:join(archive,name+'切图'),materialsRoot:archive,confirmationPath:join(archive,'batch-confirmation.json')});
  assert.equal(entry.status,'confirmed',JSON.stringify(entry));
  entryByName.set(name,entry);
 }
 const {pages}=await f.ok(f.production);
 const page=pages.find(value=>value.listEntryId===entryByName.get('settings-confirm').id);
 const [member]=page.members;
 assert.equal(member.status,'pending-review');
 const formal=member.artifacts.find(item=>item.kind==='qualified');
 assert.equal(formal.attemptId,'8af9f7295bc24de7ad964cbd5b65c617');
 assert.equal(formal.sha256,'8d31e0081af3883f8041a29cf1a30c8258f8febb2cdd3dc70a05701d419bcb77');
 const bytes=await f.ok(formal.imageUrl);
 assert.equal(sha(bytes),formal.sha256);
 assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20),bytes[25]],[2164,726,6]);
 const modules=['canvas-component-observation','batch-workbench-list-review','batch-workbench-host','batch-workbench-style',
  'batch-workbench-component-assets','batch-workbench-resume','batch-workbench-restyle','batch-workbench'];
 const open=()=>openEditorPage({origin:`${f.origin}/batch-workbench?batchId=${f.batch.id}&resumeEntryId=${page.listEntryId}`,modules});
 const reviewPage=await open();
 t.after(()=>reviewPage.dispose());
 await reviewPage.click('#batch-component-C01');
 assert.match(reviewPage.$('#batch-component-png-surface').className,/preview-light/);
 assert.equal(reviewPage.$('#batch-component-png-surface').querySelector('img').src,formal.imageUrl);
 await reviewPage.click('#batch-component-dark');
 assert.match(reviewPage.$('#batch-component-png-surface').className,/preview-dark/);
 reviewPage.$('#batch-component-review-note').value='对照保存确认页源图，蓝色主体完整且外围透明。';
 await reviewPage.click('#batch-component-adopt');
 await reviewPage.waitFor(()=>reviewPage.$('#batch-component-C01')?.textContent.includes('已通过'),'审核采用回到对应清单成员');
 const reopened=(await f.ok(f.production)).pages.find(value=>value.listEntryId===page.listEntryId);
 assert.equal(reopened.requiredReady,true);
 assert.equal(reopened.members[0].adopted.sha256,formal.sha256);
 assert.equal(reopened.members[0].adopted.recordPath,formal.recordPath);
 const reopenedPanel=await open();
 t.after(()=>reopenedPanel.dispose());
 await reopenedPanel.waitFor(()=>reopenedPanel.$('#batch-component-C01')?.textContent.includes('已通过'),'画布重开后恢复已通过状态');
 await reopenedPanel.click('#batch-resume-back');
 assert.equal(reopenedPanel.$('#batch-resume-inspector').hidden,true);
 const failed=pages.find(value=>value.listEntryId===entryByName.get('settings').id).members[0];
 assert.equal(failed.status,'failed');
 const candidate=failed.artifacts.find(item=>item.kind==='rejected');
 assert.equal(sha(await f.ok(candidate.imageUrl)),'251b7a3c23344339d94e11c6faa9c177044196c4cac1cd4cfb2d77661bcb7842');
 assert.ok(candidate.reason&&candidate.recordPath&&candidate.attemptId);
 const wrong=await f.api(f.production+'/review',{listEntryId:page.listEntryId,decisions:[{componentId:member.id,artifactId:candidate.id,
  verdict:'adopt',note:'跨页错误引用，受控测试。'}]});
 assert.equal(wrong.status,409);
 const confirmed=await f.approve(entryByName.get('settings-confirm'),'production',['C01'],1);
 const reference={listEntryId:confirmed.id,approvalId:confirmed.review.approval.id};
 const chat=`/api/batch-workbench/${f.batch.id}/chat-execution`;
 await f.ok(f.production+'/dispatch',reference);
 const {dispatch}=await f.ok(chat+'/claim',{kind:'component-production',...reference});
 const receipt={requestId:dispatch.requestId,authorization:dispatch.authorization};
 await f.ok(chat+'/receipt',{...receipt,stage:'started'});
 const reused=await f.ok(f.production+'/claim',reference);
 assert.equal(reused.reusable[0].sha256,formal.sha256);
 const saved=await f.ok(chat+'/receipt',{...receipt,stage:'completed'});
 assert.equal(saved.requests[0].status,'completed');
});
