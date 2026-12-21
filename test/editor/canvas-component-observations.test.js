import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {browserTestOptions,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {startTestServer} from '../../test-support/test-server.js';
import {observationPointer} from '../../test-support/observation-pointer.js';

const listText=description=>`| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |
| --- | --- | --- | --- | --- |
| C01 | 签到底板 | ${description} | 透明PNG | sign-in-panel |
| C02 | 活动标题 | 包含活动标题艺术字，不包含底板 | 透明PNG | activity-title |
`;
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const panels={observationMethod:'actual-image-review',status:'observed',componentId:'C01',referenceBBox:[12,9,100,86],
 includes:'底板和连续边框',excludes:'独立标题与签到数量',evidence:'受控夹具观察记录'};
const texts={ordinaryTexts:[{content:'1/7',classification:'variable'}],artworkTexts:[{content:'每日签到',componentId:'C02'}]};

async function fixture(t,width=240,height=160){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-canvas-component-observations-')));
 const {server,origin}=await startTestServer(()=>createEditorServer({root}));
 t.after(async()=>{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function request(path,body){
  const response=await fetch(new URL(path,origin),{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:body===undefined?undefined:JSON.stringify(body)});
  const value=response.headers.get('content-type')?.includes('application/json')?await response.json():Buffer.from(await response.arrayBuffer());
  return {status:response.status,value};
 }
 async function call(path,body){
  const {status,value}=await request(path,body);
  assert.equal(status,200,JSON.stringify(value));return value;
 }
 const filePath=join(root,'签到.png'),bytes=solidPng(width,height),listPath=join(root,'签到(组件列表).md');
 const markdown=listText('包含底板与边框，排除签到数量 1/7');
 await writeFile(filePath,bytes);await writeFile(listPath,markdown);
 async function importImage(input){return call('/api/canvas/single-image',{operationId:randomUUID(),...input});}
 const {projectId,pageId}=await importImage({filePath,createProject:true});
 const base='/api/canvas/component-observation';
 return {root,origin,request,call,importImage,projectId,pageId,filePath,listPath,markdown,bytes,base,
  prepare:input=>call(base+'/prepare',{projectId,pageId,...input}),
  publish:input=>call(base+'/publish',input)
 };
}

test('真实清单与观察绑定发起时的原图，修订后保留旧名单和真实观察',async t=>{
 const f=await fixture(t),prepared=await f.prepare();
 assert.equal(prepared.filePath,f.filePath);
 assert.equal(prepared.target.sourceSha256,sha256(f.bytes));
 assert.equal(prepared.target.baseRevisionId,null);
 const newFile=join(f.root,'商店.png');await writeFile(newFile,solidPng(150,144));
 const other=await f.importImage({filePath:newFile,projectId:f.projectId,pageId:f.pageId});
 const firstInput={target:prepared.target,listPath:f.listPath,listSha256:sha256(f.markdown),observations:[panels],...texts};
 const first=await f.publish(firstInput);
 assert.equal((await f.publish(firstInput)).revisionId,first.revisionId);
 assert.deepEqual(await readFile(f.listPath,'utf8'),f.markdown);
 assert.equal((await f.prepare({pageId:other.pageId})).target.baseRevisionId,null);
 let current=await f.prepare();
 assert.equal(current.listStatus,'current');
 assert.equal(current.listFileStatus,'verified');
 assert.equal(current.list.rows[0].name,'签到底板');
 assert.deepEqual(current.list.observations[0].referenceBBox,[12,9,100,86]);
 assert.equal(current.list.observations.length,1);
 assert.deepEqual(current.list.ordinaryTexts,texts.ordinaryTexts);
 assert.deepEqual(current.list.artworkTexts,texts.artworkTexts);

 const revision=await f.prepare({componentRevision:first.revisionId,componentId:'C01'});
 assert.equal(revision.component.id,'C01');
 const revisedText=listText('包含底板、连续边框及底边纹样，排除签到数量 1/7');
 const backupPath=join(f.root,'签到(组件列表).rev-1.md');
 await writeFile(backupPath,f.markdown);await writeFile(f.listPath,revisedText);
 const patch={target:revision.target,listPath:f.listPath,listSha256:sha256(revisedText),backupPath,
  observations:[{...panels,referenceBBox:[12,9,105,90],includes:'底板、连续边框及底边纹样'}],...texts};
 assert.equal((await f.request(f.base+'/publish',{...patch,backupPath:null})).status,409);
 assert.equal((await f.request(f.base+'/publish',{...patch,observations:[{...panels,referenceBBox:[12,9,250,90]}]})).status,400);
 const revised=await f.publish(patch);
 assert.notEqual(revised.revisionId,first.revisionId);
 assert.equal((await f.request(f.base+'/publish',{...patch,target:firstInput.target,observations:[{...panels,referenceBBox:[12,9,120,96]}]})).status,409);
 current=await f.prepare();
 assert.deepEqual(current.list.observations[0].referenceBBox,[12,9,105,90]);
 const prior=await f.prepare({componentRevision:first.revisionId,componentId:'C01'});
 assert.equal(prior.listStatus,'historical');
 assert.equal(prior.listFileStatus,'verified');
 assert.deepEqual(prior.list.observations[0].referenceBBox,[12,9,100,86]);
 assert.equal(prior.list.filePath,backupPath);
 assert.equal((await f.request(f.base+'/publish',{...patch,target:prior.target,observations:[]})).status,409);
});

test('画布显示真观察框和待补充成员，点框后聊天定位可还原所选组件',async t=>{
 const f=await fixture(t),prepared=await f.prepare();
 const publication=await f.publish({target:prepared.target,listPath:f.listPath,listSha256:sha256(f.markdown),observations:[panels],...texts});
 const url=new URL(f.origin);
 for(const [key,value] of Object.entries({canvas:randomUUID(),projectId:f.projectId,pageId:f.pageId}))url.searchParams.set(key,value);
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 await page.click('#canvas-component-observations');
 assert.equal(page.$('#canvas-component-review').hidden,false);
 assert.equal(page.$('#workspace-images').hidden,false);
 const boxes=page.document.querySelectorAll('.canvas-observation-box');
 assert.equal(boxes.length,1);
 assert.equal(boxes[0].style.left,'5%');
 assert.equal(boxes[0].style.top,'5.625%');
 assert.equal(boxes[0].getAttribute('aria-label'),'C01 签到底板');
 assert.match(page.$('#canvas-observation-row-C02').children[0].textContent,/位置待补充/);
 assert.match(page.$('#canvas-observation-ordinary').children[0].textContent,/1\/7（动态值）.*位置待核对/);
 assert.match(page.$('#canvas-observation-artwork').children[0].textContent,/每日签到（艺术字，C02）.*边界待核对/);
 await boxes[0].onclick();
 assert.equal(page.document.activeElement.id,'canvas-observation-select-C01');
 await page.click('#canvas-observation-select-C01');
 assert.equal(page.document.activeElement.id,'canvas-observation-box-C01');
 assert.equal(page.location.searchParams.get('componentSource'),prepared.target.sourceVersionId);
 assert.equal(page.location.searchParams.get('componentRevision'),publication.revisionId);
 assert.equal(page.location.searchParams.get('componentId'),'C01');
 await page.click('#canvas-observation-close');
 assert.equal(page.$('#workspace-images').hidden,false);
 assert.equal(page.location.searchParams.get('componentId'),'C01');
 const reopened=await openEditorPage({origin:page.location.href});t.after(()=>reopened.dispose());
 assert.equal(reopened.$('#canvas-component-review').hidden,false);
 assert.equal(reopened.document.querySelectorAll('.canvas-observation-box')[0].getAttribute('aria-pressed'),'true');
 const selected=await f.prepare({componentRevision:publication.revisionId,componentId:'C01'});
 const nextMarkdown=listText('包含下边缘线，排除签到数量 1/7'),backupPath=join(f.root,'签到(组件列表).rev-1.md');
 await writeFile(backupPath,f.markdown);await writeFile(f.listPath,nextMarkdown);
 const revision=await f.publish({target:selected.target,listPath:f.listPath,listSha256:sha256(nextMarkdown),backupPath,
  observations:[{...panels,referenceBBox:[24,9,100,86]}],...texts});
 await reopened.advanceTimers(1500);
 assert.equal(reopened.document.querySelectorAll('.canvas-observation-box')[0].style.left,'10%');
 assert.equal(reopened.location.searchParams.get('componentRevision'),revision.revisionId);
 const revisionChoice=reopened.$('#canvas-observation-revision');
 revisionChoice.value=publication.revisionId;revisionChoice.onchange();
 assert.equal(reopened.document.querySelectorAll('.canvas-observation-box')[0].style.left,'5%');
});

test('接近画布比例的全屏观察框铺满设计画布，局部框保留居中偏移，编辑铺满可还原原图边界',async t=>{
 const f=await fixture(t,1672,941),prepared=await f.prepare(),base='/api/projects/'+f.projectId;
 await f.publish({target:prepared.target,listPath:f.listPath,listSha256:sha256(f.markdown),
  observations:[{...panels,referenceBBox:[0,0,1672,941]},{...panels,componentId:'C02',referenceBBox:[0,0,200,100]}]});
 await f.call(base+'/resize-page',{pageId:f.pageId,width:1280,height:720,expectedRevision:(await f.call(base)).revision});
 const url=new URL(f.origin);
 url.search=new URLSearchParams({projectId:f.projectId,pageId:f.pageId,view:'versions'});
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 const field=id=>page.$('#canvas-observation-'+id);
 const values=()=>['left','top','width','height'].map(id=>field(id).value);
 await page.click('#image-version-node-'+prepared.source.id);
 await page.click('#image-version-component-observation');
 await page.click('#canvas-observation-select-C01');
 assert.deepEqual(values(),['0','0','1280','720']);
 assert.match(field('comparison').textContent,/原图.*1672 × 941/);
 await page.click('#canvas-observation-select-C02');
 assert.deepEqual(values(),['0.34','0','153','77']);
 field('left').value='0';field('width').value='1280';field('height').value='720';
 await page.click('#canvas-observation-save-position');
 assert.deepEqual((await f.prepare()).list.observations.find(row=>row.componentId==='C02').referenceBBox,[0,0,1672,941]);
});

test('观察框默认使用设计坐标，原图核对、单项编辑和拖动保留像素精度',async t=>{
 const f=await fixture(t),prepared=await f.prepare();
 await f.publish({target:prepared.target,listPath:f.listPath,listSha256:sha256(f.markdown),observations:[panels]});
 const base='/api/projects/'+f.projectId;
 const resize=async width=>f.call(base+'/resize-page',{pageId:f.pageId,width,height:80,expectedRevision:(await f.call(base)).revision});
 await resize(160);
 const url=new URL(f.origin);
 url.search=new URLSearchParams({projectId:f.projectId,pageId:f.pageId,view:'versions'});
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 const field=id=>page.$('#canvas-observation-'+id);
 const values=()=>['left','top','width','height'].map(id=>field(id).value);
 const mode=value=>{field('coordinates').value=value;field('coordinates').onchange();};
 await page.click('#image-version-node-'+prepared.source.id);
 await page.click('#image-version-component-observation');
 await page.click('#canvas-observation-select-C01');
 assert.deepEqual(values(),['26','4.5','44','39']);
 assert.match(field('comparison').textContent,/原图.*12.*9.*88 × 77/);
 mode('source');
 assert.deepEqual(values(),['12','9','88','77']);
 mode('design');
 await page.click('#canvas-observation-save-position');
 assert.deepEqual((await f.prepare()).list.observations[0].referenceBBox,panels.referenceBBox);
 const setLeft=value=>{field('left').value=value;field('left').oninput();};
 setLeft('5');
 await page.click('#canvas-observation-save-position');
 assert.match(field('edit-status').textContent,/原图/);
 assert.deepEqual((await f.prepare()).list.observations[0].referenceBBox,panels.referenceBBox);
 setLeft('30');
 assert.match(field('comparison').textContent,/原图.*20.*9.*88 × 77/);
 await page.click('#canvas-observation-save-position');
 assert.deepEqual((await f.prepare()).list.observations[0].referenceBBox,[20,9,108,86]);
 setLeft('30.1');
 assert.match(field('comparison').textContent,/保存后.*X 30\s/u);
 const draft=field('box-C01');
 draft.onpointerdown({button:0,pointerId:1,clientX:120,clientY:160});
 draft.onpointermove({pointerId:1,clientX:210,clientY:160});
 draft.onpointercancel();
 assert.equal(field('left').value,'30.1');
 await page.click('#canvas-observation-save-position');
 assert.equal(field('left').value,'30');
 const box=field('box-C01');
 box.onpointerdown({button:0,pointerId:1,clientX:120,clientY:160});
 box.onpointermove({pointerId:1,clientX:210,clientY:160});
 assert.deepEqual(values(),['42','4.5','44','39']);
 box.onpointercancel();
 assert.deepEqual(values(),['30','4.5','44','39']);
 mode('source');
 setLeft('21');
 await page.click('#canvas-observation-save-position');
 assert.deepEqual((await f.prepare()).list.observations[0].referenceBBox,[21,9,109,86]);
 const {target,list}=await f.prepare();
 await page.click('#canvas-observation-close');
 await resize(200);
 const stale=await f.request(f.base+'/save-position',{...target,componentId:'C01',componentRevision:list.id,
  listSha256:list.listSha256,observationVersion:list.observationVersion,designSize:{width:160,height:80},
  referenceBBox:panels.referenceBBox,evidence:panels.evidence});
 assert.equal(stale.status,409);
 assert.match(JSON.stringify(stale.value),/设计尺寸/);
 await page.click('#image-version-component-observation');
 await page.click('#canvas-observation-select-C01');
 assert.deepEqual(values(),['50.5','4.5','44','39']);
});

test('拖动、增删与快捷键共用组件历史，重排保留艺术字、层序和原图坐标',async t=>{
 const f=await fixture(t),prepared=await f.prepare();
 const second={...panels,componentId:'C02',z:5,referenceBBox:[130,15,190,60]};
 const initial=await f.publish({target:prepared.target,listPath:f.listPath,listSha256:sha256(f.markdown),observations:[panels,second],...texts});
 const url=new URL(f.origin);
 url.search=new URLSearchParams({projectId:f.projectId,pageId:f.pageId,view:'versions'});
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 const field=id=>page.$('#canvas-observation-'+id);
 const press=id=>page.click('#canvas-observation-'+id);
 const current=async()=>(await f.prepare()).list;
 const key=async(key,modifiers={})=>page.$('#canvas-component-review').onkeydown({target:field('box-C01'),key,preventDefault(){},stopPropagation(){},...modifiers});
 await page.click('#image-version-node-'+prepared.source.id);
 await page.click('#image-version-component-observation');
 assert.equal(field('tools').hidden,false);
 assert.equal(field('undo').disabled,true);
 assert.equal(field('remove').disabled,true);
 const drag=async(id,x)=>{
  const box=field('box-'+id);
  box.onpointerdown({button:0,pointerId:1,clientX:120,clientY:160});
  box.onpointermove({pointerId:1,clientX:120+x/2,clientY:160});
  box.onpointermove({pointerId:1,clientX:120+x,clientY:160});
  await box.onpointerup();
 };
 await press('select-C01');
 field('name').value='保留未提交的名称';
 field('evidence').value='核对中的观察依据';
 field('layer-order').value='35';
 await writeFile(f.listPath,f.markdown+'\n');
 await drag('C02',90);
 assert.equal(field('left').value,'12');
 assert.equal(field('box-C01').style.left,'5%');
 assert.equal(field('undo').disabled,true);
 assert.match(field('status').textContent,/清单.*变化/);
 assert.match(field('retry-move')?.textContent??'',/原图.*X 36.*Y 9/);
 await writeFile(f.listPath,f.markdown);
 await press('retry-move');
 assert.equal(field('left').value,'36');
 assert.equal(field('name').value,'保留未提交的名称');
 const moved=(await current()).observations.find(item=>item.componentId==='C01');
 assert.equal(moved.evidence,panels.evidence);
 assert.equal(moved.z,undefined);
 assert.equal(field('evidence').value,'核对中的观察依据');
 assert.equal(field('layer-order').value,'35');
 assert.equal(field('undo').disabled,false);
 await key('z',{ctrlKey:true});
 assert.equal(field('left').value,'12');
 assert.equal(field('name').value,'保留未提交的名称');
 assert.equal(field('layer-order').value,'35');
 assert.equal(field('undo').disabled,true);
 await key('Z',{ctrlKey:true,shiftKey:true});
 assert.equal(field('left').value,'36');
 await press('remove');
 const removed=await current();
 assert.deepEqual(removed.rows.map(row=>row.englishName),['activity-title']);
 assert.equal(removed.artworkTexts[0].componentId,'C01');
 assert.equal(removed.observations[0].row.id,'C01');
 assert.equal(removed.observations[0].componentId,'C01');
 assert.equal(removed.observations[0].z,5);
 assert.deepEqual(removed.observations[0].referenceBBox,second.referenceBBox);
 assert.deepEqual(removed.ordinaryTexts,texts.ordinaryTexts);
 await press('undo');
 assert.equal(field('left').value,'36');
 assert.equal((await current()).artworkTexts[0].componentId,'C02');
 await press('undo');
 assert.equal(field('left').value,'12');
 await key('y',{ctrlKey:true});
 await press('redo');
 assert.deepEqual((await current()).rows,removed.rows);
 await press('undo');
 await press('add');
 assert.equal(field('redo').disabled,true);
 assert.equal(page.location.searchParams.get('componentId'),'C03');
 assert.equal(field('left').value,'96');
 await drag('C03',90);
 assert.equal(field('left').value,'120');
 await press('undo');
 assert.equal(field('left').value,'96');
 await press('undo');
 assert.equal((await current()).rows.length,2);
 await press('redo');
 assert.equal(field('left').value,'96');
 await press('redo');
 assert.equal(field('left').value,'120');
 assert.deepEqual((await current()).annotations[0].referenceBBox,[120,64,168,96]);
 await key('Delete');
 assert.equal((await current()).rows.length,2);
 await press('undo');
 assert.equal(field('left').value,'120');
 field('revision').value=initial.revisionId;
 await field('revision').onchange();
 assert.equal(field('tools').hidden,true);
 const old=await f.prepare({componentRevision:initial.revisionId});
 assert.equal(old.list.rows.length,2);
 assert.equal(old.list.artworkTexts[0].componentId,'C02');
 assert.equal(await readFile(old.list.filePath,'utf8'),f.markdown);
});

test('从空图版新增组件，删除最后一项并恢复旧版，清单备份与原图保持一致',async t=>{
 const f=await fixture(t),filePath=join(f.root,'手动.png');
 await writeFile(filePath,f.bytes);
 const {projectId,pageId}=await f.importImage({filePath,createProject:true});
 const state=()=>f.call(f.base+'/prepare',{projectId,pageId});
 const {source}=await state();
 const target={projectId,pageId,sourceVersionId:source.id,sourceSha256:source.sha256};
 const change=(list,input)=>f.call(f.base+'/change-members',{...target,componentRevision:list?.id,
  observationVersion:list?.observationVersion,listSha256:list?.listSha256,...input});
 const added=await change(null,{operation:'add'});
 const {list}=await state();
 assert.equal(added.revisionId,list.id);
 assert.equal(list.annotations[0].status,'pending');
 assert.deepEqual(list.annotations[0].referenceBBox,[96,64,144,96]);
 await change(list,{operation:'remove',componentId:'C01'});
 const empty=(await state()).list;
 assert.deepEqual(empty.rows,[]);
 assert.deepEqual(empty.annotations,[]);
 await change(empty,{operation:'restore',restoreRevisionId:list.id});
 const restored=(await state()).list;
 assert.deepEqual(restored.rows,list.rows);
 assert.deepEqual(restored.annotations,list.annotations);
 assert.equal(restored.version,3);
 assert.deepEqual(await readFile(filePath),f.bytes);
 const original=await f.call(f.base+'/prepare',{projectId,pageId,componentRevision:list.id});
 assert.equal(original.listStatus,'historical');
 assert.equal(original.list.listSha256,restored.listSha256);
 const refused=await f.request(f.base+'/change-members',{...target,componentRevision:list.id,
  observationVersion:list.observationVersion,listSha256:list.listSha256,operation:'remove',componentId:'C01'});
 assert.equal(refused.status,409);
 assert.equal((await state()).list.id,restored.id);
});

test('工程页移动观察框后保留同一张图的五列清单及修订',async t=>{
 const f=await fixture(t),prepared=await f.prepare();
 const initial=await f.publish({target:prepared.target,listPath:f.listPath,listSha256:sha256(f.markdown),observations:[panels]});
 const url=new URL(f.origin);
 url.search=new URLSearchParams({canvas:randomUUID(),projectId:f.projectId,pageId:f.pageId});
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 await page.click('#canvas-component-observations');
 await page.click('#canvas-observation-box-C01');
 const box=page.$('#canvas-observation-box-C01');
 box.onpointerdown({button:0,pointerId:1,clientX:120,clientY:160});
 box.onpointermove({pointerId:1,clientX:210,clientY:160});
 box.onpointerup();
 assert.equal(page.$('#canvas-observation-left').value,'36');
 await page.click('#canvas-observation-save-position');
 assert.equal(page.$('#canvas-observation-box-C01').style.left,'15%');
 const {list}=await f.prepare();
 assert.equal(list.id,initial.revisionId);
 assert.equal(list.version,1);
 assert.deepEqual(list.observations[0].referenceBBox,[36,9,124,86]);
 assert.deepEqual(await readFile(f.listPath,'utf8'),f.markdown);
 const correction=await f.prepare();
 const result=await f.publish({target:correction.target,listPath:f.listPath,listSha256:sha256(f.markdown),
  observations:[{...panels,referenceBBox:[42,9,130,86]}]});
 assert.equal(result.revisionId,initial.revisionId);
 assert.deepEqual((await f.prepare()).list.observations[0].referenceBBox,[42,9,130,86]);
});

test('工程页修改拆分边界后采用新修订，原清单和旧观察仍可查看',async t=>{
 const f=await fixture(t),prepared=await f.prepare();
 const initial=await f.publish({target:prepared.target,listPath:f.listPath,listSha256:sha256(f.markdown),observations:[panels],...texts});
 const url=new URL(f.origin);
 url.search=new URLSearchParams({canvas:randomUUID(),projectId:f.projectId,pageId:f.pageId});
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 await page.click('#canvas-component-observations');
 await page.click('#canvas-observation-box-C01');
 page.$('#canvas-observation-includes').value='底板、边框、底边纹样';
 page.$('#canvas-observation-excludes').value='数字和独立标题';
 await page.click('#canvas-observation-save-boundaries');
 const current=await f.prepare();
 assert.equal(current.list.version,2,page.$('#canvas-observation-edit-status').textContent);
 assert.notEqual(current.list.id,initial.revisionId);
 assert.equal(page.location.searchParams.get('componentRevision'),current.list.id);
 assert.match(page.$('#canvas-observation-includes').value,/底边纹样/);
 assert.deepEqual(current.list.observations[0].referenceBBox,[12,9,100,86]);
 assert.equal(current.list.observations[0].includes,'底板、边框、底边纹样');
 assert.match(await readFile(f.listPath,'utf8'),/包含底板、边框、底边纹样，排除数字和独立标题/);
 const older=await f.prepare({componentRevision:initial.revisionId});
 assert.equal(older.listStatus,'historical');
 assert.deepEqual(await readFile(older.list.filePath,'utf8'),f.markdown);
 assert.equal(older.list.observations[0].includes,'底板和连续边框');
 const choice=page.$('#canvas-observation-revision');
 choice.value=initial.revisionId;choice.onchange();
 assert.equal(page.$('#canvas-observation-edit').hidden,true);
 const box=page.$('#canvas-observation-box-C01');
 box.onpointerdown({button:0,pointerId:1,clientX:120,clientY:160});
 box.onpointermove({pointerId:1,clientX:210,clientY:160});
 assert.equal(box.style.left,'5%');
 await box.onpointerup();
 assert.deepEqual((await f.prepare({componentRevision:initial.revisionId})).list.observations[0].referenceBBox,panels.referenceBBox);
});

test('组件观察拒绝错配的节点定位，原清单变更后保留历史记录并阻止继续操作',async t=>{
 const f=await fixture(t),prepared=await f.prepare();
 const first=await f.publish({target:prepared.target,listPath:f.listPath,listSha256:sha256(f.markdown),observations:[panels]});
 const url=new URL(f.origin),version=randomUUID();
 url.search=new URLSearchParams({projectId:f.projectId,pageId:f.pageId,componentSource:prepared.source.id,
  componentRevision:first.revisionId,componentNode:version,componentNodeVersion:version});
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 const field=id=>page.$('#canvas-observation-'+id);
 assert.match(field('status').textContent,/图版.*不符/);
 assert.equal(field('start-analysis').hidden,true);
 assert.equal(field('download').hidden,true);
 await page.click('#canvas-observation-close');
 await writeFile(f.listPath,listText('已由另一编辑者更改'));
 await page.click('#image-version-node-'+prepared.source.id);
 await page.click('#image-version-component-observation');
 assert.match(field('status').textContent,/清单.*变化/);
 assert.ok(field('row-C01'));
 assert.equal(field('confirm-controls').hidden,true);
 assert.equal(field('download').hidden,true);
 assert.deepEqual((await f.prepare()).list.approvals,[]);
 assert.equal(await readFile(f.listPath,'utf8'),listText('已由另一编辑者更改'));
});

test('图版成员修订可只改名称和输出类型，保存确认后仍能核对旧版和文字归属',async t=>{
 const f=await fixture(t),prepared=await f.prepare();
 const first=await f.publish({target:prepared.target,listPath:f.listPath,listSha256:sha256(f.markdown),observations:[panels],...texts});
 const url=new URL(f.origin);
 url.search=new URLSearchParams({projectId:f.projectId,pageId:f.pageId,view:'versions'});
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 await page.click('#image-version-node-'+prepared.source.id);
 await page.click('#image-version-component-observation');
 await page.click('#canvas-observation-select-C01');
 const field=id=>page.$('#canvas-observation-'+id);
 assert.equal(field('name')?.value,'签到底板');
 field('name').value='签到背景';
 field('output').value='单图';
 await page.click('#canvas-observation-save-boundaries');
 assert.match(field('edit-status').textContent,/已保存/);
 await page.click('#canvas-observation-confirm');
 const saved=await f.prepare();
 assert.equal(saved.list.version,2);
 assert.deepEqual(saved.list.approvals[0].componentNames,['签到背景','活动标题']);
 assert.equal(saved.list.rows[0].outputType,'单图');
 assert.equal(saved.list.rows[0].description,'包含底板与边框，排除签到数量 1/7');
 assert.deepEqual(saved.list.observations[0].referenceBBox,panels.referenceBBox);
 assert.deepEqual(saved.list.ordinaryTexts,texts.ordinaryTexts);
 assert.deepEqual(saved.list.artworkTexts,texts.artworkTexts);
 assert.match((await f.call(field('download').href)).toString(),/签到背景 .* 单图 /);
 await page.click('#canvas-observation-close');
 await page.click('#image-version-component-observation');
 assert.match(field('approvals').children[0].textContent,/清单第 2 版.*签到背景/);
 field('revision').value=first.revisionId;
 await field('revision').onchange();
 assert.equal(field('edit').hidden,true);
 assert.deepEqual(await f.call(field('download').href),Buffer.from(f.markdown));
});

test('工程页保留字样用途并指出缺失的文字证据',async t=>{
 const f=await fixture(t),prepared=await f.prepare();
 const labelled={ordinaryTexts:[
  {content:'领取',classification:'fixed',purpose:'按钮文案',referenceBBox:[30,60,100,85],evidence:'实际按钮文字',z:4,
   style:{fontFamily:'serif',fontSize:20,color:'#fff2b0',fontWeight:700,textAlign:'center',stroke:null,
    shadow:{color:'#210000',offsetX:1,offsetY:2,blur:3}}},
  {content:'1/7',classification:'variable',purpose:'签到进度'},
  {content:null,classification:'uncertain'}
 ],artworkTexts:[{content:'每日签到',componentId:'C02',purpose:'装饰标题'}]};
 await f.publish({target:prepared.target,listPath:f.listPath,listSha256:sha256(f.markdown),observations:[panels],...labelled});
 const url=new URL(f.origin);
 url.search=new URLSearchParams({canvas:randomUUID(),projectId:f.projectId,pageId:f.pageId});
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 await page.click('#canvas-component-observations');
 const [fixed,dynamic,missing]=page.$('#canvas-observation-ordinary').children;
 assert.match(fixed.textContent,/领取（普通文字）.*按钮文案/);
 assert.doesNotMatch(fixed.textContent,/待核对/);
 for(const value of ['serif','20 px','700','居中','#fff2b0','无描边','阴影','#210000','层序 4'])assert.ok(fixed.textContent.includes(value),fixed.textContent);
 assert.match(dynamic.textContent,/样式待核对/);
 assert.match(dynamic.textContent,/1\/7（动态值）.*签到进度.*位置待核对/);
 assert.match(missing.textContent,/内容待核对/);
 assert.match(page.$('#canvas-observation-artwork').children[0].textContent,/每日签到（艺术字，C02）.*装饰标题.*边界待核对/);
});

test('组件观察在确认前和重开后按成员显示制作路线、逐件与总上限及停止条件',async t=>{
 const f=await fixture(t),{source,target}=await f.prepare();
 const markdown=f.markdown.replace('透明PNG | activity-title','单图 | activity-title');
 await writeFile(f.listPath,markdown);
 const {revisionId}=await f.publish({target,listPath:f.listPath,listSha256:sha256(markdown),observations:[panels,
  {...panels,componentId:'C02',referenceBBox:[102,9,164,45],includes:'标题',excludes:'底板'}]});
 const url=new URL(f.origin);
 url.search=new URLSearchParams({projectId:f.projectId,pageId:f.pageId,view:'versions'});
 const open=async()=>{
  const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
  await page.click('#image-version-node-'+source.id);
  await page.click('#image-version-component-observation');
  return id=>page.$('#canvas-observation-'+id);
 };
 const field=await open();
 field('intent').value='production';await field('intent').onchange();
 assert.match(field('scope').textContent,/C01 签到底板.*上限 1 次.*C02 活动标题.*上限 1 次.*首次制作失败即停/);
 field('stop').value='within-approved-retries';field('stop').onchange();
 field('limit').value='8';field('limit').oninput();
 const check=text=>{
  assert.match(text,/C01 签到底板.*透明优先.*上限 6 次/);
  assert.match(text,/C02 活动标题.*单图.*上限 4 次/);
  assert.match(text,/新增生图 8 次.*连续 5 次基础设施异常.*收到图片后重新计数.*额度内按原技能处理失败/);
 };
 check(field('scope').textContent);
 await field('confirm').onclick();
 const {list}=await f.prepare({sourceVersionId:source.id,componentRevision:revisionId});
 const [approval]=list.approvals;
 assert.deepEqual(approval.componentCallLimits,{C01:6,C02:4});
 assert.equal(approval.callLimit,8);
 assert.equal(approval.sourceSha256,source.sha256);
 assert.equal(approval.listSha256,sha256(markdown));
 const reopened=await open();
 check(reopened('approvals').children[0].textContent);
});

test('工程页逐件冻结实际成员，清单交付可以下载原文件且无需生图',async t=>{
 const f=await fixture(t),prepared=await f.prepare();
 const initial=await f.publish({target:prepared.target,listPath:f.listPath,listSha256:sha256(f.markdown),observations:[panels]});
 const url=new URL(f.origin);
 url.search=new URLSearchParams({canvas:randomUUID(),projectId:f.projectId,pageId:f.pageId});
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 await page.click('#canvas-component-observations');
 const choice=page.$('#canvas-observation-member-C02');
 assert.ok(choice);
 choice.checked=false;choice.onchange();
 const scope=page.$('#canvas-observation-scope');
 assert.match(scope.textContent,/C01 签到底板/);
 assert.doesNotMatch(scope.textContent,/C02/);
 await page.click('#canvas-observation-confirm');
 assert.match(page.$('#canvas-observation-confirm-status').textContent,/已确认.*组件清单.*新增生图 0 次/);
 const download=page.$('#canvas-observation-download').href;
 assert.deepEqual(await f.call(download),Buffer.from(f.markdown));
 const review=await f.prepare();
 assert.equal(review.list.id,initial.revisionId);
 assert.equal(review.list.approvals[0].intent,'list-only');
 assert.deepEqual(review.list.approvals[0].componentIds,['C01']);
 assert.equal(review.list.approvals[0].callLimit,0);
 await page.click('#canvas-observation-confirm');
 assert.equal((await f.prepare()).list.approvals.length,1);
 const reopened=await openEditorPage({origin:page.location.href});t.after(()=>reopened.dispose());
 if(reopened.$('#canvas-component-review').hidden)await reopened.click('#canvas-component-observations');
 assert.match(reopened.$('#canvas-observation-approvals').children[0].textContent,/清单第 1 版.*C01 签到底板.*新增生图 0 次/);
});

test('文件任务临时预览源图与实际观察并下载原清单，返回既有界面',async t=>{
 const f=await fixture(t);
 const before=await f.call('/api/projects/'+f.projectId);
 const receipt=await f.call(f.base+'/preview',{filePath:f.filePath,sourceSha256:sha256(f.bytes),listPath:f.listPath,listSha256:sha256(f.markdown),observations:[panels],...texts});
 const url=new URL(f.origin);
 for(const [key,value] of Object.entries({canvas:randomUUID(),projectId:f.projectId,pageId:f.pageId,canvasPreview:receipt.previewId}))url.searchParams.set(key,value);
 const page=await openEditorPage({origin:url.href});t.after(()=>page.dispose());
 assert.equal(page.$('#canvas-file-preview').hidden,false);
 assert.equal(page.$('#canvas-file-observation').hidden,false);
 assert.equal(page.document.querySelectorAll('.canvas-observation-box').length,1);
 assert.match(page.$('#canvas-file-observation-row-C02').children[0].textContent,/位置待补充/);
 const path=page.$('#canvas-file-observation-download').getAttribute('href');
 await writeFile(f.listPath,listText('之后保存的组件清单内容'));
 assert.deepEqual(await f.call(path),Buffer.from(f.markdown));
 await page.click('#canvas-file-preview-close');
 assert.equal(page.$('#canvas-file-preview').hidden,true);
 assert.equal(page.location.searchParams.get('pageId'),f.pageId);
 assert.equal(page.location.searchParams.has('canvasPreview'),false);
 assert.deepEqual(await f.call('/api/projects/'+f.projectId),before);
});

test('观察框用实际指针区分单击和拖动，重叠处只移原选择',browserTestOptions,async t=>{
 const f=await fixture(t),profile=await mkdtemp(join(tmpdir(),'ls-observation-mouse-'));
 let edge;
 t.after(async()=>{
  await edge?.close();
  await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:200});
 });
 edge=await openIsolatedEdge(t,profile);
 if(!edge)return;
 const {source,target}=await f.prepare(),url=new URL(f.origin);
 const second={...panels,componentId:'C02',referenceBBox:[70,55,134,108]};
 const first={...panels,repeatBoxes:[[140,9,228,86]]};
 await f.publish({target,listPath:f.listPath,listSha256:sha256(f.markdown),observations:[first,second]});
 const current=async()=>(await f.prepare()).list;
 const initial=await current();
 url.search=new URLSearchParams({projectId:f.projectId,pageId:f.pageId,view:'versions',componentSource:source.id});
 await edge.call('Emulation.setDeviceMetricsOverride',{width:1560,height:1080,deviceScaleFactor:1,mobile:false});
 await edge.call('Page.navigate',{url:url.href});
 const {obs,point,gesture,mouse,click,capture}=await observationPointer(edge,'canvas');
 const selected=()=>edge.evaluate('new URL(location).searchParams.get("componentId")');
 await gesture(await point(80,65,'C02'),24);
 assert.equal(await selected(),null);
 assert.equal((await current()).observationVersion,initial.observationVersion);
 await gesture(await point(22,20,'C01'));
 assert.equal(await edge.evaluate('document.activeElement.id'),'canvas-observation-select-C01');
 await gesture(await point(180,20,'C01-2'),24);
 assert.equal(await edge.evaluate(obs('left')+'.value'),'12','拖动重复框不能更改首框');
 assert.equal((await current()).observationVersion,initial.observationVersion);
 const overlap=await point(80,65,'C02');
 await capture('before');
 await gesture(overlap,24,0);
 assert.equal(await selected(),'C01');
 assert.equal((await current()).observationVersion,initial.observationVersion);
 for(const stop of ['Escape','lostpointercapture','blur']){
  await edge.evaluate(`${obs('box-C02')}.addEventListener('gotpointercapture',e=>window.captured=e.pointerId,{once:true})`);
  await mouse('mousePressed',overlap);
  await mouse('mouseMoved',overlap,24);
  assert.equal(await edge.evaluate(obs('left')+'.value'),'24');
  if(stop==='Escape'){
   for(const type of ['keyDown','keyUp'])await edge.call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  }else if(stop==='lostpointercapture'){
   await edge.evaluate(obs('box-C02')+'.releasePointerCapture(window.captured)');
  }else await edge.evaluate("window.dispatchEvent(new Event('blur'))");
  await mouse('mouseMoved',overlap,26);
  await mouse('mouseReleased',overlap,26);
  assert.equal(await edge.evaluate('document.getElementById("canvas-component-review").open'),true,stop);
  assert.equal(await edge.evaluate(obs('left')+'.value'),'12',stop);
  assert.equal(await selected(),'C01',stop);
  assert.equal((await current()).observationVersion,initial.observationVersion,stop);
 }
 await mouse('mousePressed',overlap);
 await mouse('mouseMoved',overlap,3);
 assert.equal(await edge.evaluate(obs('left')+'.value'),'14');
 await mouse('mouseMoved',overlap,24);
 assert.equal((await current()).observationVersion,initial.observationVersion);
 await mouse('mouseReleased',overlap,24);
 await edge.wait('!'+obs('undo')+'.disabled');
 assert.equal(await selected(),'C01');
 const moved=await current();
 assert.equal(moved.observationVersion,initial.observationVersion+1);
 assert.deepEqual(moved.observations.find(o=>o.componentId==='C01').referenceBBox,[24,9,112,86]);
 assert.deepEqual(moved.observations.find(o=>o.componentId==='C02').referenceBBox,second.referenceBBox);
 assert.deepEqual(moved.observations.find(o=>o.componentId==='C01').repeatBoxes,first.repeatBoxes);
 await point(80,65,'C02');
 await capture('saved');
 await click('undo');
 await edge.wait('!'+obs('redo')+'.disabled');
 assert.equal(await edge.evaluate(obs('left')+'.value'),'12');
 assert.equal(await edge.evaluate(obs('undo')+'.disabled'),true);
 await click('redo');
 await edge.wait('!'+obs('undo')+'.disabled');
 assert.equal(await edge.evaluate(obs('left')+'.value'),'24');
 assert.equal(await edge.evaluate(obs('redo')+'.disabled'),true);
 await edge.call('Page.reload');
 await edge.wait(obs('box-C01')+'?.getClientRects().length && '+obs('left')+'.value==="24" && '+obs('undo')+'.disabled');
 assert.equal(await readFile(f.listPath,'utf8'),f.markdown);
 await gesture(await point(109,83,'C01',1),180);
 await edge.wait('!'+obs('undo')+'.disabled');
 assert.equal(await edge.evaluate(obs('width')+'.value'),'216');
 assert.deepEqual((await current()).observations.find(o=>o.componentId==='C01').referenceBBox,[24,9,240,86]);
 await gesture(await point(80,65,'C02'),2);
 assert.equal(await selected(),'C02');
 assert.equal(await edge.evaluate('document.activeElement.id'),'canvas-observation-select-C02');
 const other=await point(32,24,'C01',0.5);
 await mouse('mousePressed',other);
 await mouse('mouseMoved',other,12);
 assert.equal(await edge.evaluate(obs('left')+'.value'),'94');
 await mouse('mouseMoved',other,0);
 await mouse('mouseReleased',other,0);
 assert.equal(await selected(),'C02');
 assert.equal(await edge.evaluate('document.activeElement.id'),'canvas-observation-select-C02','拖回原点保留焦点');
 await edge.evaluate(`(()=>{
  const send=window.fetch;
  window.fetch=(path,...rest)=>{
   if(!String(path).endsWith('/component-observation/save-position'))return send(path,...rest);
   window.fetch=send;
   return Promise.reject(new TypeError('Failed to fetch'));
  };
 })()`);
 await gesture(other,12);
 await edge.wait(obs('retry-move')+'?.getClientRects().length');
 assert.match(await edge.evaluate(obs('edit-status')+'.innerText'),/未收到保存结果.*重试保存观察框.*X 94/s);
 assert.equal(await edge.evaluate(obs('left')+'.value'),'70');
 await click('retry-move');
 await edge.wait(obs('left')+'.value==="94" && !'+obs('save-position')+'.disabled');
 assert.deepEqual((await current()).observations.find(o=>o.componentId==='C02').referenceBBox,[94,55,158,108]);
});

test('宽窄窗口从图版核对摘要，取消分析后保留选择，从聊天回接清单并返回原节点',browserTestOptions,async t=>{
 const f=await fixture(t),profile=await mkdtemp(join(tmpdir(),'ls-observation-browser-'));
 let edge;
 t.after(async()=>{
  await edge?.close();
  await rm(profile,{recursive:true,force:true,maxRetries:6,retryDelay:200});
 });
 edge=await openIsolatedEdge(t,profile);
 if(!edge)return;
 const {source}=await f.prepare(),url=new URL(f.origin);
 const by=id=>'document.getElementById('+JSON.stringify(id)+')';
 const obs=id=>by('canvas-observation-'+id);
 const action=by('image-version-component-observation'),node=by('image-version-node-'+source.id);
 async function press(selector,beforePress){
  await edge.wait(selector+'?.getClientRects().length');
  const point=await edge.evaluate('(()=>{const el='+selector+'; el.scrollIntoView({block:"center"});const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2; return el.contains(document.elementFromPoint(x,y))?{x,y}:null;})()');
  assert.ok(point,selector+' 可点击');
  await beforePress?.();
  for(const type of ['mousePressed','mouseReleased'])await edge.call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
 }
 async function escape(){
  for(const type of ['keyDown','keyUp'])await edge.call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 }
 for(const width of [1280,360]){
  await edge.call('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
  url.search=new URLSearchParams({projectId:f.projectId,pageId:f.pageId,view:'versions',...(width===360?{canvas:randomUUID()}:{})});
  await edge.call('Page.navigate',{url:url.href});
  await edge.wait(node+'?.getClientRects().length');
  await edge.evaluate(`(()=>{
   const request=window.fetch,gate=new Promise(resolve=>window.finishCheck=resolve);
   window.fetch=async(...args)=>{
    const response=await request(...args);
    if(String(args[0]).includes('/delete-node?'))await gate;
    return response;
   };
  })()`);
  await press(node);
  await edge.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:text=>window.copied=text}});true");
  await press(action,async()=>{
   await edge.evaluate('window.finishCheck()');
   await edge.wait(`${by('image-version-delete-reason')}.innerText.includes('当前原图')`);
  });
  await edge.wait(obs('image')+'.naturalWidth===240');
  assert.equal(await edge.evaluate(obs('source')+'.value'),source.id);
  assert.equal(await edge.evaluate(obs('identity')+'?.open'),false);
  await press(obs('identity')+'.querySelector("summary")');
  assert.ok((await edge.evaluate(obs('identity')+'.innerText')).includes(source.id));
  await press(obs('copy-sha'));
  assert.equal(await edge.evaluate('window.copied'),source.sha256);
  if(width===1280){
   await press(obs('start-analysis'));
   await edge.wait(obs('analyze')+'.disabled===false');
   await press(obs('analyze'));
   const command=await edge.evaluate('window.copied');
   assert.match(command,/识别此图版的组件/);
   const address=new URL(command.split(' ').at(-1));
   assert.equal(address.searchParams.get('componentSource'),source.id);
   const {target}=await f.prepare({sourceVersionId:address.searchParams.get('componentSource')});
   const markdown=f.markdown+'| C03 | 徽章 | 包含徽章，排除文字 | 透明PNG | badge |\n';
   await writeFile(f.listPath,markdown);
   await f.publish({target,listPath:f.listPath,listSha256:sha256(markdown),
    observations:[panels,{...panels,componentId:'C03',referenceBBox:[120,40,165,80]}],...texts});
  }
  await press(obs('select-C01'));
  if(width===1280){
   const positions='['+obs('body')+'.scrollTop,'+obs('picture')+'.getBoundingClientRect().top,'+obs('rows')+'.getBoundingClientRect().top]';
   let before;
   await press(obs('box-C03'),async()=>{before=await edge.evaluate(positions);});
   await edge.wait(obs('select-C03')+'.getAttribute("aria-pressed")==="true"');
   assert.deepEqual(await edge.evaluate(positions),before);
   assert.ok(await edge.evaluate(obs('rows')+'.scrollTop>0'));
   await press(obs('select-C01'));
  }
  await press(obs('member-C02'));
  const selected=await edge.evaluate('location.href');
  await press(obs('start-analysis'));
  await escape();
  await edge.wait(obs('start-analysis')+'===document.activeElement');
  assert.equal(await edge.evaluate('location.href'),selected);
  assert.equal(await edge.evaluate(obs('member-C02')+'.checked'),false);
  assert.equal(await edge.evaluate(obs('select-C01')+'.getAttribute("aria-pressed")'),'true');
  for(const id of ['ordinary','artwork','download','save-boundaries','confirm']){
   assert.ok(await edge.evaluate(obs(id)+'.getClientRects().length'),id);
  }
  assert.equal(await edge.evaluate(obs('body')+'.scrollWidth<='+obs('body')+'.clientWidth'),true);
  if(width===360)await escape();else await press(obs('close'));
  await edge.wait(action+'===document.activeElement');
  assert.equal(await edge.evaluate(node+'.getAttribute("aria-pressed")'),'true');
 }
});
