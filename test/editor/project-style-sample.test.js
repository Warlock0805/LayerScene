import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'layerscene-project-style-'))),projects=join(root,'projects');
 const {server,origin}=await startTestServer(()=>createEditorServer({root:projects}));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,input)=>{
  const response=await fetch(origin+path,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token},body:JSON.stringify(input)});
  const body=response.headers.get('content-type')?.startsWith('image/')?Buffer.from(await response.arrayBuffer()):await response.json();
  return {status:response.status,body};
 };
 const ok=async(path,input)=>{const {status,body}=await call(path,input);assert.equal(status,200,JSON.stringify(body));return body;};
 const source=solidPng(40,26),sourcePath=join(root,'Loading.png');
 const other=solidPng(42,28),otherPath=join(root,'官职.png');
 await Promise.all([writeFile(sourcePath,source),writeFile(otherPath,other)]);
 const intake='/api/canvas/single-image';
 const makeProject=()=>ok(intake,{operationId:randomUUID(),filePath:sourcePath,createProject:true});
 const {projectId,pageId}=await makeProject();
 const {pageId:otherPageId}=await ok(intake,{operationId:randomUUID(),projectId,filePath:otherPath,businessState:'可领取'});
 const route=`/api/projects/${projectId}/style-sample`;
 return {root,projects,origin,ok,call,route,source,sourcePath,projectId,pageId,otherPageId,makeProject};
}

async function savedSkillSample(f,{name='原样图',direction='青铜边框与暖白纸面',candidateWidth=45}={}){
 const root=join(f.root,name);
 await mkdir(root);
 const candidateDir=join(root,'candidate'),promptDir=join(root,'提示词'),outputDir=join(root,'ai生成');
 await Promise.all([mkdir(candidateDir),mkdir(promptDir),mkdir(outputDir)]);
 const stem='Loading',manifestPath=join(root,'ui-style-job.json');
 const artifact=async(path,bytes)=>{await writeFile(path,bytes);return {path,sha256:sha256(bytes)};};
 const source={path:f.sourcePath,sha256:sha256(f.source)},reference=await artifact(join(root,'参考.png'),solidPng(10,8));
 const promptText=`保留原图功能和布局，使用${direction}。`;
 const prompt=await artifact(join(promptDir,`${stem}.md`),promptText);
 const decisions={style:direction,delivery:'image',target:'keep',layout:'in_place',language:'original'};
 const method='full_screen_generate',spec='7'.repeat(64),contract='3'.repeat(64);
 const calls=[];
 for(const [sequence,status] of [[1,'needs_repair'],[2,'accepted']]){
  const id=randomUUID().replaceAll('-',''),dir=join(candidateDir,'calls',id);
  await mkdir(dir,{recursive:true});
  const result=await artifact(join(dir,'raw.png'),solidPng(candidateWidth+sequence,30));
  const plan={route:'first_redraw',method,tool:'image_gen',edit_object:source.path,scope:`重绘 Loading 第 ${sequence} 版`};
  const call={id,item_id:stem,version:'v1',sequence,method,plan,prompt_text:promptText,created_at:new Date().toISOString(),
   inputs:{source,prompt,style_ref:reference,decisions,contract_sha256:contract,dependencies:{}}};
  const snapshot=await artifact(join(dir,'inputs.json'),JSON.stringify({...call,status:'submitted'}));
  calls.push({...call,result,snapshot,status,review:sequence===1?{outcome:'no_improvement',note:'按钮字重需要调整'}:{outcome:'passed'}});
 }
 const accepted=calls[1],bytes=await readFile(accepted.result.path);
 const output=await artifact(join(outputDir,`${stem}.png`),bytes);
 const components=await artifact(join(outputDir,`${stem}.components.json`),JSON.stringify({schema_version:1,item_id:stem,image_sha256:output.sha256,
  source_sha256:source.sha256,spec_sha256:spec,coordinate_space:'source',canvas_size:[40,26],components:[{id:'C01',name:'返回',role:'button'}]}));
 const report={verification_schema_version:7,ok:true,input:accepted.result.path,input_sha256:output.sha256,method,
  machine_checks:{status:'passed'},visual_review:{status:'passed'},review_inputs:{source,prompt,manifest:{path:manifestPath,stem},spec_sha256:spec,contract_sha256:contract}};
 accepted.verification=await artifact(join(candidateDir,'原审查.json'),JSON.stringify(report));
 const verification=await artifact(join(candidateDir,'晋级审查.json'),JSON.stringify({...report,input:output.path,components_sha256:components.sha256,
  promoted_from:{input:accepted.result.path,verification_report:accepted.verification.path,verification_sha256:accepted.verification.sha256}}));
 const item={stem,source,prompt,requirement_version:'v1',status:'accepted',active_call:accepted.id,versions:{v1:{limit:2}},output,components,verification};
 await writeFile(manifestPath,JSON.stringify({schema_version:5,source_dir:f.root,output_dir:outputDir,candidate_dir:candidateDir,prompt_dir:promptDir,
  style_ref:reference,budget:{page_limit:2,batch_limit:2},decisions,items:[item],calls}));
 return {manifestPath,stem,bytes,output};
}

test('工程样图从已有原清单以零调用接回两版并采用通过审核的确切版本',async t=>{
 const f=await fixture(t),saved=await savedSkillSample(f),{pageId,otherPageId}=f;
 const scope=await f.ok(f.route,{pageIds:[pageId,otherPageId]});
 assert.deepEqual(scope.projectStyleSample.pages.map(page=>page.pageId).sort(),[pageId,otherPageId].sort());
 const itemId=scope.projectStyleSample.pages.find(page=>page.pageId===pageId).itemId;
 const sourceId=scope.items.find(item=>item.id===itemId).sources[0].id;
 const style=`/api/batch-workbench/${scope.id}/style`;
 const {current}=await f.ok(style+'/reuse',{operationId:randomUUID(),itemId,sourceId,manifestPath:saved.manifestPath,stem:saved.stem});
 assert.equal(current.approval.limit,0);
 assert.equal(current.used,0);
 assert.deepEqual(current.candidates.map(row=>row.status),['needs_repair','qualified']);
 assert.equal(current.calls[0].reason,'按钮字重需要调整');
 assert.deepEqual(await f.ok(`/api/batch-workbench/${scope.id}/sources/${sourceId}/image`),f.source);
 const [rejected,accepted]=current.candidates;
 const decision={operationId:randomUUID(),candidateId:accepted.id,remainingItemIds:[],limit:0};
 assert.equal((await f.call(style+'/review',{...decision,candidateId:rejected.id})).status,409);
 await f.ok(style+'/review',decision);
 await f.ok(style+'/lock',{decisionId:decision.operationId});

 const reopened=await f.ok(`${f.route}?pageId=${pageId}`);
 assert.deepEqual(reopened.scopes.map(row=>row.id),[scope.id]);
 const {reference}=await f.ok(style);
 assert.equal(reference.candidateId,accepted.id);
 assert.equal(reference.image.sha256,saved.output.sha256);
 assert.deepEqual(reference.remaining.items,[]);
 assert.equal(reference.remaining.limit,0);

 const remainingItemId=scope.projectStyleSample.pages.find(page=>page.pageId===otherPageId).itemId;
 const zeroReuse={operationId:randomUUID(),candidateId:accepted.id,remainingItemIds:[remainingItemId],limit:0};
 await f.ok(style+'/review',zeroReuse);
 const reused=await f.ok(style+'/lock',{decisionId:zeroReuse.operationId});
 assert.deepEqual(reused.reference.remaining.items.map(row=>row.itemId),[remainingItemId]);
 assert.equal(reused.reference.remaining.limit,0);
 const batch=`/api/batch-workbench/${scope.id}`;
 assert.equal((await f.call(batch+'/chat-execution/claim',{kind:'visuals',approvalId:zeroReuse.operationId})).status,409);
 assert.deepEqual((await f.ok(batch+'/chat-execution')).requests,[]);
 const binding=await f.call(batch+'/restyle/bind',{mode:'current',manifestPath:saved.manifestPath,referenceId:zeroReuse.operationId});
 assert.equal(binding.status,409);
 assert.match(binding.body.error,/采用已有审核成果/);
 await writeFile(saved.output.path,solidPng(11,12));
 assert.deepEqual(await f.ok(`${style}/references/${zeroReuse.operationId}/image`),saved.bytes);

 const independent=await f.makeProject();
 const fresh=await f.ok(`/api/projects/${independent.projectId}/style-sample?pageId=${independent.pageId}`);
 assert.deepEqual(fresh.scopes,[]);
 assert.equal((await f.ok(style)).reference.id,zeroReuse.operationId);
});

test('代表界面可接回两种历史风格、采用较早的确切版本并重开',async t=>{
 const f=await fixture(t),saved=await savedSkillSample(f);
 const newer=await savedSkillSample(f,{name:'另一套样图',direction:'暖日木雕',candidateWidth:60});
 const open=()=>openEditorPage({origin:`${f.origin}/?canvas=${randomUUID()}&projectId=${f.projectId}&pageId=${f.pageId}`,projectId:f.projectId});
 const editor=await open();
 t.after(()=>editor.dispose());
 assert.ok(editor.$('#project-style-sample-open'),'当前界面提供样图入口');
 assert.equal((await fetch(`${f.origin}/project-style-sample.js`)).status,200);
 await editor.click('#project-style-sample-open');
 assert.equal(editor.$('#project-style-sample').open,true);
 for(const input of editor.$('#project-style-sample-pages').querySelectorAll('input'))input.checked=true;
 await editor.click('#project-style-sample-create');
 for(const manifest of [saved,newer]){
  editor.$('#batch-style-reuse-manifest').value=manifest.manifestPath;
  editor.$('#batch-style-reuse-stem').value=manifest.stem;
  await editor.click('#batch-style-reuse');
 }
 const images=editor.$('#batch-style-candidates').querySelectorAll('img');
 assert.equal(images.length,8);
 assert.match(images[0].src,/sources\/.*\/image$/);
 assert.match(images[1].src,/style\/images\//);
 const status=editor.$('#batch-style-candidates').querySelectorAll('h4').map(row=>row.textContent).join(' ');
 assert.match(status,/原 skill 已验收.*需返修/);
 assert.ok(editor.$('#batch-style-candidates').querySelectorAll('p').some(row=>row.textContent==='按钮字重需要调整'));
 const adopt=editor.$('#batch-style-pick');
 const previous=adopt.querySelectorAll('option').find(row=>row.textContent.includes(saved.output.sha256.slice(0,12)));
 assert.ok(previous);
 adopt.value=previous.value;adopt.onchange();
 const [remaining]=editor.$('#batch-style-remaining').querySelectorAll('input');
 remaining.checked=true;remaining.onchange();
 await editor.click('#batch-style-review');
 assert.match(editor.$('#batch-style-decision').querySelector('p').textContent,/1 个余图界面 · 新增生图 0 次/);
 await editor.click('#batch-style-lock');
 await editor.click('#project-style-sample-close');
 assert.equal(editor.$('#project-style-sample').open,false);
 assert.equal(editor.location.searchParams.get('pageId'),f.pageId);

 const reopened=await open();
 t.after(()=>reopened.dispose());
 await reopened.click('#project-style-sample-open');
 assert.match(reopened.$('#batch-style-reference').querySelector('p').textContent,/已锁定/);
 assert.ok(reopened.$('#batch-style-reference').querySelectorAll('code').some(node=>node.textContent===saved.output.sha256));
});

test('在画布确认文字方向后可给确切候选留下返修意见并重开接续',async t=>{
 const f=await fixture(t);
 const open=()=>openEditorPage({origin:`${f.origin}/?canvas=${randomUUID()}&projectId=${f.projectId}&pageId=${f.pageId}`,projectId:f.projectId});
 const editor=await open();
 t.after(()=>editor.dispose());
 await editor.click('#project-style-sample-open');
 await editor.click('#project-style-sample-create');
 editor.$('#batch-style-instructions').value='青灰石面和清晰白字';
 editor.$('#batch-style-limit').value='2';
 await editor.click('#batch-style-propose');
 await editor.click('#batch-style-approve');
 const {scopes:[scope]}=await f.ok(`${f.route}?pageId=${f.pageId}`);
 const batch=`/api/batch-workbench/${scope.id}`,style=batch+'/style';
 const {current}=await f.ok(style),explorationId=current.id;
 assert.equal(current.approval.instructions,'青灰石面和清晰白字');
 assert.equal(current.approval.reference,null);
 const promptPath=join(f.root,'Loading 原提示词.md'),resultPath=join(f.root,'Loading 原候选.png');
 const result=solidPng(52,35),operationId=randomUUID();
 await Promise.all([writeFile(promptPath,'保留界面功能，使用青灰石面。'),writeFile(resultPath,result)]);
 await f.ok(style+'/begin',{explorationId,operationId,promptPath,scope:'重绘所选 Loading 页'});
 await f.ok(style+'/return',{explorationId,operationId,resultPath});
 await editor.click('#project-style-sample-refresh');
 const candidates=editor.$('#batch-style-candidates');
 candidates.querySelector('textarea').value='保留石面，只加粗标题文字';
 const saveNote=candidates.querySelectorAll('button').find(button=>button.textContent==='确认调整意见');
 await saveNote.onclick();
 await editor.click('#project-style-sample-close');

 const reopened=await open();
 t.after(()=>reopened.dispose());
 await reopened.click('#project-style-sample-open');
 assert.ok(reopened.$('#batch-style-candidates').querySelectorAll('p').some(row=>row.textContent==='调整意见 · 保留石面，只加粗标题文字'));
 const revisionPath=join(f.root,'Loading 返修提示词.md');
 await writeFile(revisionPath,'保留石面，只加粗标题文字。');
 const resumed=await f.ok(style+'/begin',{explorationId,operationId:randomUUID(),promptPath:revisionPath,scope:'只调整标题字重'});
 assert.equal(resumed.current.calls.at(-1).plan.inputs.editObject.sha256,sha256(result));
 assert.equal(resumed.current.calls.at(-1).plan.inputs.revision.note,'保留石面，只加粗标题文字');
});
