import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {copyFile,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {taoyuanFixture} from '../../test-support/taoyuan-fixture.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {browserTestOptions,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {observationPointer} from '../../test-support/observation-pointer.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const workbenchModules=['canvas-component-observation','batch-workbench-list-review','batch-workbench-host','batch-workbench-style',
 'batch-workbench-component-assets','batch-workbench-resume','batch-workbench-restyle','batch-workbench'];
const markdown=[
 '| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |',
 '| --- | --- | --- | --- | --- |',
 '| C01 | 奖励箱 | 包含绿色箱体，排除奖励数字。 | 透明PNG | chest |',
 '| C02 | 返回箭头 | 返回页面用的箭头。 | 透明PNG | back-arrow |'
].join('\n')+'\n';

async function setup(t,width=30,height=20){
 const root=await mkdtemp(join(tmpdir(),'ls-list-review-'));
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(root,'projects'),
  componentProductionSkillDirectory:process.env.LAYERSCENE_COMPONENT_SKILL}));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true});});
 const token=(await (await fetch(`${origin}/batch-workbench`)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const request=(path,input)=>fetch(`${origin}${path}`,{method:input===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},
  body:input===undefined?undefined:JSON.stringify(input)});
 const call=async(path,input)=>{
  const response=await request(path,input),text=await response.text();
  assert.equal(response.status,200,text);
  return JSON.parse(text);
 };
 const image=Buffer.from(solidPng(width,height,[44,54,64,255]),'base64'),sourcePath=join(root,'官职.png');
 const listPath=join(root,'官职(组件列表).md');
 await Promise.all([writeFile(sourcePath,image),writeFile(listPath,markdown)]);
 const batch=await call('/api/batch-workbench',{operationId:randomUUID(),files:[{filePath:sourcePath}]});
 const route=`/api/batch-workbench/${batch.id}/resume`;
 const [entry]=(await call(route,{action:'register',kind:'list',itemId:batch.items[0].id,filePath:listPath})).entries;
 const target={entryId:entry.id,sha256:sha(markdown),sourceSha256:sha(image),reviewVersion:0};
 return {root,origin,batch,route,call,request,sourcePath,listPath,target};
}

test('同一图版可保存观察框修订，证据不足的成员仍待核对',async t=>{
 const f=await setup(t);
 const save={action:'save-observation',...f.target,componentId:'C01',referenceBBox:[3,5,17,13],evidence:'在源图逐项圈定奖励箱'};
 const [observed]=(await f.call(f.route,save)).entries;
 assert.equal(observed.review.version,1);
 assert.equal(observed.review.observations[0].status,'observed');
 assert.equal(observed.review.observations[0].includes,'绿色箱体');
 assert.equal(observed.review.observations[0].excludes,'奖励数字');
 assert.deepEqual(observed.review.observations[0].referenceBBox,[3,5,17,13]);
 assert.deepEqual(observed.review.pending,[{componentId:'C02',position:true,boundary:true}]);
 const [moved]=(await f.call(f.route,{...save,reviewVersion:1,referenceBBox:[4,6,19,15]})).entries;
 assert.deepEqual((await f.call(f.route)).entries[0],moved);
 assert.equal(moved.id,f.target.entryId);
 assert.equal(moved.artifact.sha256,f.target.sha256);
 assert.equal(moved.review.observations[0].row.englishName,'chest');
 assert.deepEqual(moved.review.observations[0].referenceBBox,[4,6,19,15]);
 assert.equal(await readFile(f.listPath,'utf8'),markdown);
 assert.equal((await f.request(f.route,save)).status,409);
});

test('修改拆分边界备份原清单并更新同级五列权威文件，同图同组件重新待确认',async t=>{
 const f=await setup(t);
 await f.call(f.route,{action:'save-observation',...f.target,componentId:'C01',referenceBBox:[3,5,17,13],evidence:'已对照图版的奖励箱'});
 const result=await f.call(f.route,{action:'revise-boundaries',...f.target,reviewVersion:1,componentId:'C01',
  includes:'绿色箱体和金属边',excludes:'奖励数字和底色'});
 const [previous,current]=result.entries;
 assert.equal(previous.id,f.target.entryId);
 assert.equal(current.parentListId,previous.id);
 assert.equal(current.review.listVersion,2);
 assert.equal(current.status,'pending');
 assert.deepEqual(result.items[0].stage,{kind:'component-list-review',basisId:null,listId:current.id});
 assert.equal(current.artifact.path,f.listPath);
 const expected=markdown.replace('包含绿色箱体，排除奖励数字。','包含绿色箱体和金属边，排除奖励数字和底色。');
 assert.equal(await readFile(f.listPath,'utf8'),expected);
 assert.equal((await f.request(`${f.route}/${previous.id}/list`)).status,200);
 assert.equal(await readFile(join(f.root,'官职(组件列表).rev-1.md'),'utf8'),markdown);
 assert.equal(current.artifact.sha256,sha(expected));
 assert.deepEqual(current.review.observations[0].referenceBBox,[3,5,17,13]);
 assert.equal(current.review.observations[0].excludes,'奖励数字和底色');
 assert.deepEqual((await f.call(f.route)).entries[1],current);
});

test('保存普通文字与动态值的实际观察，按所选组件冻结制作上限和停止条件',async t=>{
 const f=await setup(t);
 const texts=[
  {content:'领取',classification:'fixed',purpose:'按钮文案',referenceBBox:[3,5,9,9],style:{appearance:'浅黄色、居中',color:'#fff0bb'},
   evidence:'逐字核对按钮中央的文字'},
  {content:'100',classification:'variable',purpose:'当前奖励数值',referenceBBox:[14,9,21,13],style:{appearance:'浅黄色、数字居中'},
   evidence:'查看奖励区固定位置的当前显示值'}
 ];
 const save={action:'save-texts',...f.target,ordinaryTexts:texts};
 const withTexts=await f.call(f.route,save);
 assert.deepEqual(withTexts.entries[0].review.ordinaryTexts.map(({sourceSha256,...text})=>text),texts);
 const listOnly=await f.call(f.route,{action:'confirm-review',...f.target,reviewVersion:1,componentIds:['C01'],intent:'list-only'});
 assert.equal(listOnly.items[0].stage.kind,'component-list');
 assert.equal(listOnly.entries[0].review.approval.callLimit,0);
 const plan={action:'confirm-review',...f.target,reviewVersion:2,componentIds:['C01'],intent:'production',callLimit:1,
  attemptPolicy:'stop-on-first-failure'};
 assert.equal((await f.request(f.route,plan)).status,409);
 await f.call(f.route,{action:'save-observation',...f.target,reviewVersion:2,componentId:'C01',referenceBBox:[3,5,17,13],
  evidence:'已实际核对奖励箱的部件位置'});
 const approved=await f.call(f.route,{...plan,reviewVersion:3});
 const {approval}=approved.entries[0].review;
 assert.equal(approval.sourceSha256,f.target.sourceSha256);
 assert.equal(approval.listSha256,f.target.sha256);
 assert.equal(approval.listVersion,1);
 assert.deepEqual(approval.componentIds,['C01']);
 assert.equal(approval.callLimit,1);
 assert.deepEqual(approval.componentCallLimits,{C01:1});
 assert.deepEqual(approval.stopConditions,['scope-complete','call-limit','five-consecutive-infrastructure-failures','first-failure']);
 assert.deepEqual((await f.call(f.route)).entries[0].review,approved.entries[0].review);
});

test('真正的工作台脚本把编号框放到确切图版，清单与框可双向定位并保存尺寸',async t=>{
 const f=await setup(t);
 await f.call(f.route,{action:'save-observation',...f.target,componentId:'C01',referenceBBox:[3,5,17,13],evidence:'查看奖励箱'});
 const url=f.origin+'/batch-workbench?batchId='+f.batch.id+'&resumeEntryId='+f.target.entryId;
 const modules=workbenchModules;
 const page=await openEditorPage({origin:url,modules});
 t.after(()=>page.dispose());
 await page.waitFor(()=>page.$('#batch-observation-box-C01'),'实际图版的 C01');
 assert.equal(page.$('#batch-observation-image').getAttribute('src'),'/api/batch-workbench/'+f.batch.id+'/sources/'+f.batch.items[0].sources[0].id+'/image');
 const box=page.$('#batch-observation-box-C01'),row=page.$('#batch-observation-select-C01');
 assert.equal(box.style.left,'10%');
 await page.click('#batch-observation-box-C01');
 assert.equal(row.getAttribute('aria-pressed'),'true');
 assert.equal(page.document.activeElement.id,row.id);
 await page.click('#batch-observation-select-C02');
 assert.equal(box.getAttribute('aria-pressed'),'false');
 await page.click('#batch-observation-select-C01');
 assert.equal(page.document.activeElement.id,box.id);
 box.onpointerdown({pointerId:1,button:0,clientX:200,clientY:220});
 box.onpointermove({pointerId:1,clientX:230,clientY:255});
 box.onpointerup();
 assert.equal(page.$('#batch-observation-x').value,'4');
 assert.equal(page.$('#batch-observation-y').value,'6');
 box.onpointerdown({pointerId:2,button:0,clientX:996,clientY:846});
 box.onpointermove({pointerId:2,clientX:1026,clientY:881});
 box.onpointerup();
 assert.equal(page.$('#batch-observation-height').value,'9');
 await page.click('#batch-observation-save');
 await page.waitFor(()=>page.$('#batch-observation-box-C01')?.style.width==='50%','观察框尺寸已更新');
 const reopened=await openEditorPage({origin:url,modules});
 t.after(()=>reopened.dispose());
 await reopened.waitFor(()=>reopened.$('#batch-observation-box-C01')?.style.width==='50%','重开后恢复观察框');
});

test('批次观察框用实际指针拖过相隔组件，保存按钮提交一版',browserTestOptions,async t=>{
 const f=await setup(t,240,160),profile=await mkdtemp(join(tmpdir(),'ls-review-mouse-'));
 let edge;
 t.after(async()=>{
  await edge?.close();
  await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:200});
 });
 edge=await openIsolatedEdge(t,profile);
 if(!edge)return;
 const save={...f.target,action:'save-observation',evidence:'在源图逐项圈定'};
 await f.call(f.route,{...save,componentId:'C01',referenceBBox:[12,9,100,86]});
 await f.call(f.route,{...save,reviewVersion:1,componentId:'C02',referenceBBox:[135,55,196,108]});
 const url=f.origin+'/batch-workbench?batchId='+f.batch.id+'&resumeEntryId='+f.target.entryId;
 const current=async()=>(await f.call(f.route)).entries[0].review;
 await edge.call('Emulation.setDeviceMetricsOverride',{width:1560,height:1080,deviceScaleFactor:1,mobile:false});
 await edge.call('Page.navigate',{url});
 const {obs,point,gesture,click,capture}=await observationPointer(edge,'batch');
 const values=()=>edge.evaluate('['+['x','y','width','height'].map(id=>obs(id)+'.value').join(',')+']');
 await gesture(await point(24,20,'C01'));
 assert.equal(await edge.evaluate('document.activeElement.id'),'batch-observation-select-C01');
 const handle=await point(194,106,'C02',1);
 await capture('before');
 await gesture(handle,3);
 assert.deepEqual(await values(),['15','9','88','77']);
 assert.equal((await current()).version,2);
 await gesture(await point(102,85,'C01',1),12);
 assert.deepEqual(await values(),['15','9','100','77']);
 await gesture(await point(146,84,'C02',0.5),-24);
 assert.deepEqual(await values(),['0','9','100','77']);
 assert.equal((await current()).version,2);
 await click('save');
 await edge.wait("document.body.innerText.includes('已保存图版观察框')");
 const saved=await current();
 assert.equal(saved.version,3);
 assert.deepEqual(saved.observations[0].referenceBBox,[0,9,100,86]);
 assert.deepEqual(saved.annotations[0].referenceBBox,[135,55,196,108]);
 await edge.call('Page.reload');
 await edge.wait(obs('box-C02')+'?.getClientRects().length && !document.body.innerText.includes("已保存图版观察框")');
 assert.deepEqual(await values(),['0','9','100','77']);
 await point(194,106,'C02',1);
 await capture('reopened');
 await gesture(await point(170,84,'C02'),24);
 assert.deepEqual(await values(),['12','9','100','77']);
 await gesture(await point(146,84,'C02',1),2);
 assert.deepEqual(await values(),['135','55','61','53']);
 assert.equal(await edge.evaluate('document.activeElement.id'),'batch-observation-select-C02');
});

const evidenceRoot=process.env.LAYERSCENE_RESUME_EVIDENCE_ROOT;
test('实物原确认契约带回 C01 的依据图和观察框，边界修订只写隔离副本',{skip:!evidenceRoot},async t=>{
 const f=await setup(t);
 const root=join(evidenceRoot,'.scratch','codex-chat-and-canvas','evidence','10-component-source');
 const source=join(root,'settings-confirm.png'),list=join(root,'settings-confirm(组件列表).md');
 const outputDirectory=join(root,'settings-confirm切图'),confirmationPath=join(root,'batch-confirmation.json');
 const tracked=[source,list,confirmationPath,join(outputDirectory,'two-stage-contract.json')];
 const originalSha=await Promise.all(tracked.map(path=>readFile(path).then(sha)));
 const batch=await f.call('/api/batch-workbench',{operationId:randomUUID(),files:[{filePath:source}],workingDirectory:f.root});
 const route='/api/batch-workbench/'+batch.id+'/resume',base={action:'register',kind:'list',itemId:batch.items[0].id};
 const [listEntry]=(await f.call(route,{...base,filePath:list,evidence:{outputDirectory,confirmationPath}})).entries;
 assert.equal(listEntry.status,'confirmed',listEntry.reason);
 assert.equal(listEntry.review.listVersion,1);
 assert.deepEqual(listEntry.review.observations[0].referenceBBox,[329,185,481,228]);
 assert.match(listEntry.review.observations[0].evidence,/保存按钮/);
 assert.match(listEntry.review.observations[0].excludes,/SAVE/);
 const modules=workbenchModules;
 const page=await openEditorPage({origin:f.origin+'/batch-workbench?batchId='+batch.id+'&resumeEntryId='+listEntry.id,modules});
 t.after(()=>page.dispose());
 await page.waitFor(()=>page.$('#batch-observation-box-C01'),'真实确认图版内的 C01');
 assert.equal(page.$('#batch-observation-box-C01').style.left,'51.40625%');
 await page.click('#batch-observation-box-C01');
 assert.equal(page.document.activeElement.id,'batch-observation-select-C01');
 assert.match(page.$('#batch-observation-confirmed').children.at(-1).textContent,/失败停/);

 const copies=[join(f.root,'settings-confirm.png'),join(f.root,'settings-confirm(组件列表).md')];
 await Promise.all([source,list].map((path,index)=>copyFile(path,copies[index])));
 const copy=await f.call('/api/batch-workbench',{operationId:randomUUID(),files:[{filePath:copies[0]}]});
 const copyRoute='/api/batch-workbench/'+copy.id+'/resume';
 const [copied]=(await f.call(copyRoute,{...base,itemId:copy.items[0].id,filePath:copies[1],sourceSha256:originalSha[0],sha256:originalSha[1],
  observations:listEntry.review.observations})).entries;
 const result=await f.call(copyRoute,{action:'revise-boundaries',entryId:copied.id,sourceSha256:originalSha[0],sha256:originalSha[1],
  reviewVersion:1,componentId:'C01',includes:'右侧按钮的实心蓝色填充和细浅蓝外缘',excludes:'米白 SAVE 字样、左侧取消按钮、弹窗面和背景'});
 assert.equal(result.entries[1].review.listVersion,2);
 assert.match(await readFile(copies[1],'utf8'),/排除米白 SAVE 字样/);
 assert.deepEqual(result.entries[1].review.observations[0].referenceBBox,[329,185,481,228]);
 assert.deepEqual(await Promise.all(tracked.map(path=>readFile(path).then(sha))),originalSha);
});

test('桃园乱斗已采用图版恢复四个真实组件框和普通文字与动态值',{skip:!evidenceRoot},async t=>{
 const f=await setup(t),{root,sample,project}=await taoyuanFixture(evidenceRoot,f.root);
 const observed=JSON.parse(await readFile(join(root,'现版实测.json'),'utf8'));
 const sourceSample=sample.pages.find(page=>page.name==='9-官职');
 const list=join(root,'现有视觉稿','9-官职(组件列表).md'),source=join(root,sourceSample.art.copy);
 const sourceHashes=await Promise.all([project,list,source].map(path=>readFile(path).then(sha)));
 const batch=await f.call('/api/batch-workbench',{operationId:randomUUID(),files:[{filePath:join(root,sourceSample.original.copy)}],
  workingDirectory:f.root});
 const route='/api/batch-workbench/'+batch.id+'/resume',itemId=batch.items[0].id;
 const [visual]=(await f.call(route,{action:'register',kind:'visual',itemId,filePath:source,
  evidence:{kind:'project',recordPath:project,pageId:sourceSample.pageId,candidateId:sourceSample.candidateId}})).entries;
 assert.equal(visual.status,'adopted',visual.reason);
 const ordinaryTexts=[
  {content:'视频领取',classification:'fixed',purpose:'首行额外奖励领取按钮文案',referenceBBox:[1242,391,1366,424],
   style:{appearance:'浅金色中文，笔画有深色描边'},evidence:'已采用横版首行右侧按钮，播放器图标右侧四字。'},
  {content:'100',classification:'variable',purpose:'首行官职显示所需功勋',referenceBBox:[850,420,911,447],
   style:{appearance:'浅金色数字，向右倾斜，有深色描边'},evidence:'已采用横版首行中央深红底牌，主簿文案右侧三个数字。'}
 ];
 const result=await f.call(route,{action:'register',kind:'list',itemId,basisId:visual.id,filePath:list,
  sha256:sourceHashes[1],sourceSha256:sourceHashes[2],observations:observed.observations,ordinaryTexts});
 const current=result.entries[1];
 assert.deepEqual(current.review.observations.map(row=>row.componentId),['C01','C02','C03','C04']);
 assert.deepEqual(current.review.observations[1].referenceBBox,[1179,385,1372,435]);
 assert.deepEqual(current.review.ordinaryTexts.map(({sourceSha256,...text})=>text),ordinaryTexts);
 const page=await openEditorPage({origin:f.origin+'/batch-workbench?batchId='+batch.id+'&resumeEntryId='+current.id,
  modules:workbenchModules});
 t.after(()=>page.dispose());
 await page.waitFor(()=>page.$('#batch-observation-box-C04'),'桃园官职首行四个观察框已载入');
 assert.equal(page.$('#batch-observation-image').getAttribute('src'),route+'/'+visual.id+'/image');
 assert.equal(page.$('#batch-observation-boxes').childElementCount,4);
 const approved=(await f.call(route,{action:'confirm-review',entryId:current.id,sha256:sourceHashes[1],
  sourceSha256:sourceHashes[2],reviewVersion:current.review.version,intent:'production',componentIds:['C02'],
  callLimit:1,attemptPolicy:'stop-on-first-failure',endAt:'layout'})).entries.find(entry=>entry.id===current.id);
 const production=`/api/batch-workbench/${batch.id}/production`;
 await f.call(production+'/dispatch',{listEntryId:approved.id,approvalId:approved.review.approval.id});
 const restoration=`/api/batch-workbench/${batch.id}/layout`;
 const [partial]=(await f.call(restoration)).pages;
 assert.equal(partial.status,'partial');
 assert.deepEqual(partial.designSize,{width:1280,height:720});
 assert.deepEqual([partial.source.width,partial.source.height],[1672,941]);
 assert.ok(Math.abs(partial.conversion.scale-0.765143)<0.000001);
 assert.equal(partial.textIssues.length,2);
 const snapshot=await f.call(`${restoration}/${itemId}/versions/${partial.currentVersionId}`);
 assert.deepEqual(snapshot.layout.layers.map(({content,role,x,y,z})=>({content,role,x,y,z})),[
  {content:'视频领取',role:'ordinary',x:950.65,y:299.17,z:0},
  {content:'100',role:'value',x:650.71,y:321.36,z:1}
 ]);
 assert.ok(snapshot.layout.layers.every(layer=>layer.type==='text'&&layer.purpose));
 await page.click('#batch-observation-box-C02');
 assert.equal(page.document.activeElement.id,'batch-observation-select-C02');
 const labels=page.$('#batch-observation-ordinary').children.map(item=>item.textContent);
 assert.equal(labels.length,2);
 for(const [index,label] of ['视频领取（普通文字）','100（动态值）'].entries()){
  const {purpose,referenceBBox,evidence}=ordinaryTexts[index];
  for(const detail of [label,purpose,referenceBBox.join('、'),evidence])assert.ok(labels[index].includes(detail),labels[index]);
 }
 assert.deepEqual(await Promise.all([project,list,source].map(path=>readFile(path).then(sha))),sourceHashes);
});

test('批量还原从同一原图补充历史文字外观，人工颜色和已关闭效果优先',async t=>{
 const f=await setup(t),itemId=f.batch.items[0].id,base='/api/batch-workbench/'+f.batch.id;
 const observation={content:'8',classification:'variable',purpose:'剩余数量',referenceBBox:[2,2,16,16],evidence:'箱内亮字',
  z:3,style:{appearance:'亮色数字，深色边缘',fontWeight:600,color:'#fff0cc',stroke:null}};
 await f.call(f.route,{action:'save-texts',...f.target,ordinaryTexts:[observation]});
 await f.call(f.route,{action:'save-observation',...f.target,reviewVersion:1,componentId:'C01',
  referenceBBox:[1,1,17,17],evidence:'箱体底板'});
 const [approved]=(await f.call(f.route,{action:'confirm-review',...f.target,reviewVersion:2,componentIds:['C01'],
  intent:'production',callLimit:1,attemptPolicy:'stop-on-first-failure',endAt:'layout'})).entries;
 await f.call(base+'/production/dispatch',{listEntryId:approved.id,approvalId:approved.review.approval.id});
 const [page]=(await f.call(base+'/layout')).pages;
 const snapshot=()=>f.call(base+'/layout/'+itemId+'/versions/'+page.currentVersionId);
 const [text]=(await snapshot()).layout.layers;
 assert.equal(text.style.textAlign,'center');
 assert.equal(text.style.color,'#fff0cc');
 assert.equal(text.style.fontWeight,600);
 const opened=await f.call('/api/projects/'+page.projectId+'/open',{});
 assert.equal(opened.pages[0].instances[0].style.fontWeight,600);
 assert.equal(text.style.stroke,undefined);
 assert.equal(text.style.shadow.color,'#000000');
 assert.ok(page.textIssues[0].missingStyle.includes('shadow'));
 assert.ok(!page.textIssues[0].missingStyle.includes('stroke'));
 assert.deepEqual((await snapshot()).layout.layers,[text]);
});

test('已知用途的普通文字可单独复核样式，非法字体定位到具体项且原观察保持',async t=>{
 const f=await setup(t);
 const text={content:'12',classification:'variable',purpose:'价格',referenceBBox:[2,3,15,18],evidence:'文字清晰，字形模糊'};
 const save={action:'save-texts',...f.target,ordinaryTexts:[text]};
 const first=await f.call(f.route,save);
 assert.equal(first.entries[0].review.ordinaryTexts[0].style,null);
 const response=await f.request(f.route,{...save,reviewVersion:1,ordinaryTexts:[text,
  {...text,content:'20',style:{fontFamily:'bad\nfont'}}]});
 assert.equal(response.status,400);
 assert.match((await response.json()).error,/第 2 项.*字体/);
 assert.deepEqual((await f.call(f.route)).entries[0].review,first.entries[0].review);
});
