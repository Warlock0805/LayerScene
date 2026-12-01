import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';

const listText=description=>`| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |
| --- | --- | --- | --- | --- |
| C01 | 签到底板 | ${description} | 透明PNG | sign-in-panel |
| C02 | 活动标题 | 包含活动标题艺术字，不包含底板 | 透明PNG | activity-title |
`;
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const panels={observationMethod:'actual-image-review',status:'observed',componentId:'C01',referenceBBox:[12,9,100,86],
 includes:'底板和连续边框',excludes:'独立标题与签到数量',evidence:'受控夹具观察记录'};
const texts={ordinaryTexts:[{content:'1/7',classification:'variable'}],artworkTexts:[{content:'每日签到',componentId:'C02'}]};

async function fixture(t){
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
 const filePath=join(root,'签到.png'),bytes=solidPng(240,160),listPath=join(root,'签到(组件列表).md');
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
 assert.equal(page.$('#canvas-observation-ordinary').children[0].textContent,'1/7（可变）');
 assert.equal(page.$('#canvas-observation-artwork').children[0].textContent,'每日签到（C02）');
 await boxes[0].onclick();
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
