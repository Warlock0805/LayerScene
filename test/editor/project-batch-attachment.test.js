import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';

const sha256=buffer=>createHash('sha256').update(buffer).digest('hex');

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'layerscene-attach-batch-')));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const {origin,server}=await startTestServer(()=>createEditorServer({root:join(root,'projects')}));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function call(path,input){
  const response=await fetch(origin+path,{method:input===undefined?'GET':'POST',
   headers:{'Content-Type':'application/json','X-LayerScene-Token':token},body:JSON.stringify(input)});
  const result=response.headers.get('content-type')?.startsWith('image/')?Buffer.from(await response.arrayBuffer()):await response.json();
  return {status:response.status,result};
 }
 async function ok(path,input,status=200){
  const result=await call(path,input);
  assert.equal(result.status,status,JSON.stringify(result.result));
  return result.result;
 }
 const original=solidPng(80,60),different=solidPng(31,20),filePath=join(root,'官职.png');
 await writeFile(filePath,original);
 const batch=await ok('/api/batch-workbench',{operationId:randomUUID(),files:[{filePath,businessState:'可领取'}],workingDirectory:root});
 const project=await ok('/api/projects',{name:'桃园副本',width:80,height:60},201),base='/api/projects/'+project.id,pageId=project.pages[0].id;
 const importPage=(id,image)=>ok(base+'/import',{name:'官职.png',png:image.toString('base64'),pageId:id});
 await importPage(pageId,original);
 const {pages}=await ok(base+'/pages',{operationId:randomUUID(),name:'官职',width:80,height:60});
 await importPage(pages[1].id,different);
 await ok(base+'/save',{});
 return {ok,call,origin,projectId:project.id,root,filePath,base,batch,batchBase:'/api/batch-workbench/'+batch.id,
  route:base+'/batch-attachments',pageId,otherPageId:pages[1].id,original,different};
}

test('工程可选择已保存批次并预览同名异图冲突，确认对应关系后重开只接回一次',async t=>{
 const {ok,call,base,batch,route,pageId,otherPageId,original}=await fixture(t);
 const itemId=batch.items[0].id;
 assert.ok((await ok(route)).batches.some(item=>item.id===batch.id));
 const preview=await ok(route+'/preview',{batchId:batch.id});
 assert.equal(preview.rows[0].sourceSha256,sha256(original));
 assert.equal(preview.rows[0].businessState,'可领取');
 assert.equal(preview.rows[0].suggestedPageId,null);
 assert.match(preview.rows[0].conflict,/同名/);
 assert.ok(preview.rows[0].candidates.some(candidate=>candidate.pageId===pageId&&candidate.sourceMatch));
 assert.ok(preview.rows[0].candidates.some(candidate=>candidate.pageId===otherPageId&&!candidate.sourceMatch));
 assert.equal((await call(route+'/apply',{batchId:batch.id,previewDigest:preview.previewDigest,selections:[]})).status,400);
 const input={batchId:batch.id,previewDigest:preview.previewDigest,selections:[{itemId,pageId}]};
 const attached=await ok(route+'/apply',input);
 assert.deepEqual(attached.attachments.map(record=>[record.itemId,record.pageId]),[[itemId,pageId]]);
 assert.deepEqual(await ok(route+'/apply',input),attached);
 const reopened=await ok(base+'/open',{});
 assert.deepEqual(reopened.canvasBatchAttachments,attached.attachments);
 assert.equal(reopened.pages.find(page=>page.id===pageId).instances.length,1);
});

test('旧装配可在原界面显式采用，两个可编辑版本与历史版次分别重开',async t=>{
 const {ok,base,batch,batchBase,route,pageId,different}=await fixture(t);
 const original=await ok(base+'/text',{pageId,name:'手工文字',content:'手工保存版'});
 const old=await ok('/api/projects',{name:'历史还原稿',width:100,height:65},201);
 const oldBase='/api/projects/'+old.id,oldPageId=old.pages[0].id;
 const sameBytes=await ok(oldBase+'/import',{name:'底板',pageId:oldPageId,png:different.toString('base64')});
 const twoMembers=await ok(oldBase+'/import',{name:'角标',pageId:oldPageId,png:different.toString('base64')});
 assert.notEqual(sameBytes.pages[0].instances[0].componentId,twoMembers.pages[0].instances[1].componentId);
 await ok(oldBase+'/text',{pageId:oldPageId,name:'动态值',role:'value',content:'35%'});
 await ok(oldBase+'/save',{});
 const {sha256}=await ok(batchBase+'/layout/project-pages',{projectId:old.id});
 const itemId=batch.items[0].id,frozen=await ok(batchBase+'/layout/attach',{itemId,sourceProjectId:old.id,sourcePageId:oldPageId,sha256});
 const versionId=frozen.pages[0].currentVersionId;
 const historicalUrl=`${batchBase}/layout/${itemId}/versions/${versionId}`;
 const historical=await ok(historicalUrl);
 const preview=await ok(route+'/preview',{batchId:batch.id});
 assert.equal(preview.rows[0].restorations[0].id,versionId);
 await ok(route+'/apply',{batchId:batch.id,previewDigest:preview.previewDigest,selections:[{itemId,pageId}]});
 const before=await ok(base+'/open',{}),target=project=>project.pages.find(page=>page.id===pageId);
 assert.deepEqual(target(before).instances,target(original).instances);

 const select=(versionId,revision)=>ok(route+'/select-layout',{pageId,batchId:batch.id,itemId,versionId,revision});
 const adopted=await select(versionId,before.revision),{instances,width}=target(adopted);
 assert.deepEqual([width,target(adopted).height],[80,60]);
 assert.equal(instances[0].width,twoMembers.pages[0].instances[0].width*.8);
 assert.equal(instances[0].y,4+twoMembers.pages[0].instances[0].y*.8);
 assert.notEqual(instances[0].componentId,instances[1].componentId);
 assert.notEqual(instances[0].versionId,instances[1].versionId);
 assert.equal(instances[2].role,'value');
 assert.equal(instances[2].content,'35%');
 assert.deepEqual(await ok(base+'/assets/'+instances[0].versionId),different);
 assert.deepEqual(await ok(base+'/assets/'+instances[1].versionId),different);
 const edited=await ok(base+'/text/'+instances[2].id,{pageId,content:'47%'});
 await ok(base+'/save',{});
 const manual=await select('manual',edited.revision);
 assert.deepEqual(target(manual).instances,target(original).instances);
 const reopened=await ok(base+'/open',{});
 assert.equal(target(reopened).width,80);
 const resumed=await select(versionId,reopened.revision);
 assert.equal(target(resumed).instances[2].content,'47%');
 assert.deepEqual(await ok(historicalUrl),historical);
});

test('相同原图的两个业务状态分别接回，采用后共用同一审核 PNG',async t=>{
 const {ok,call,root,filePath,base,route,pageId,otherPageId,different}=await fixture(t);
 const batch=await ok('/api/batch-workbench',{operationId:randomUUID(),workingDirectory:root,files:[
  {filePath,businessState:'可领取'},{filePath,businessState:'已领取'}
 ]});
 const batchBase='/api/batch-workbench/'+batch.id;
 const old=await ok('/api/projects',{name:'官职历史装配',width:80,height:60},201);
 const oldBase='/api/projects/'+old.id,oldPageId=old.pages[0].id;
 await ok(oldBase+'/import',{pageId:oldPageId,name:'共享底板.png',png:different.toString('base64')});
 const edited=await ok(oldBase+'/text',{pageId:oldPageId,name:'状态',content:'可领取'});
 const textId=edited.pages[0].instances[1].id;
 const versions=[];
 for(const item of batch.items){
  await ok(oldBase+'/text/'+textId,{pageId:oldPageId,content:item.businessState});
  await ok(oldBase+'/save',{});
  const {sha256}=await ok(batchBase+'/layout/project-pages',{projectId:old.id});
  const {pages}=await ok(batchBase+'/layout/attach',{itemId:item.id,sourceProjectId:old.id,sourcePageId:oldPageId,sha256});
  versions.push(pages.find(page=>page.itemId===item.id).currentVersionId);
 }
 const preview=await ok(route+'/preview',{batchId:batch.id});
 assert.deepEqual(preview.rows.map(row=>row.suggestedPageId),[null,null]);
 const [claimable,claimed]=batch.items;
 const input={batchId:batch.id,previewDigest:preview.previewDigest};
 assert.equal((await call(route+'/apply',{...input,selections:[{itemId:claimable.id,pageId},{itemId:claimed.id,pageId}]})).status,409);
 const selections=[{itemId:claimable.id,pageId},{itemId:claimed.id,pageId:otherPageId}];
 await ok(route+'/apply',{...input,selections});
 let reopened=await ok(base+'/open',{});
 for(const [index,selection] of selections.entries()){
  reopened=await ok(route+'/select-layout',{...selection,batchId:batch.id,versionId:versions[index],revision:reopened.revision});
 }
 const final=await ok(base+'/open',{}),first=final.pages.find(page=>page.id===pageId),second=final.pages.find(page=>page.id===otherPageId);
 assert.equal(first.instances[0].versionId,second.instances[0].versionId);
 assert.notEqual(first.instances[0].id,second.instances[0].id);
 assert.equal(first.instances[1].content,'可领取');
 assert.equal(second.instances[1].content,'已领取');
 assert.deepEqual(await ok(base+'/assets/'+first.instances[0].versionId),different);
});

test('从编辑器接回和采用版本后，画布仍定位已登记的原图并可切回原版',async t=>{
 const {ok,origin,projectId,base,batch,batchBase,pageId,original,different}=await fixture(t);
 await ok(base+'/references',{pageId,name:'官职原图.png',role:'structure',canvasAction:'replace',png:original.toString('base64')});
 await ok(base+'/text',{pageId,name:'手工手记',content:'手工排版'});
 await ok(base+'/save',{});
 const old=await ok('/api/projects',{name:'旧批次分层',width:80,height:60},201);
 const oldBase='/api/projects/'+old.id,oldPageId=old.pages[0].id;
 await ok(oldBase+'/import',{name:'底板',pageId:oldPageId,png:different.toString('base64')});
 await ok(oldBase+'/text',{pageId:oldPageId,name:'动态值',role:'value',content:'35%'});
 await ok(oldBase+'/save',{});
 const {sha256}=await ok(batchBase+'/layout/project-pages',{projectId:old.id});
 await ok(batchBase+'/layout/attach',{itemId:batch.items[0].id,sourceProjectId:old.id,sourcePageId:oldPageId,sha256});

 const entry=await fetch(new URL('/app.js',origin));
 assert.equal(entry.status,200);
 const source=await entry.text();
 const attachmentModule=source.match(/^import \{\s*initProjectBatchAttachment\s*\} from ['"]([^'"]+)['"]/m)?.[1];
 assert.ok(attachmentModule,'编辑器入口需要导入旧批次操作模块');
 const module=await fetch(new URL(attachmentModule,entry.url));
 assert.equal(module.status,200,'浏览器能够通过编辑器 HTTP 服务加载旧批次操作模块');
 assert.match(module.headers.get('content-type'),/^text\/javascript\b/);

 const editor=await openEditorPage({origin,projectId});
 t.after(()=>editor.dispose());
 await editor.click('#project-batch-attachment-open');
 assert.equal(editor.$('#project-batch-attachment').open,true);
 editor.$('#project-batch-attachment-choice').value=batch.id;
 await editor.$('#project-batch-attachment-search').onsubmit({preventDefault(){}});
 assert.equal(editor.$('#project-batch-attachment-apply').disabled,true);
 const mapping=editor.$('#project-batch-attachment-rows').querySelector('select');
 mapping.value=pageId;mapping.onchange();
 await editor.click('#project-batch-attachment-apply');
 assert.match(editor.$('#project-batch-attachment-status').textContent,/已接回 1 个界面/);
 await editor.click('#project-batch-attachment-close');
 await editor.click('#project-batch-results-open');
 const originalBatch=editor.$('#project-batch-attachment-rows').querySelectorAll('a').find(link=>link.textContent.includes('原批次确认'));
 const target=new URL(originalBatch.href,origin);
 assert.equal(target.pathname,'/batch-workbench');
 assert.equal(target.searchParams.get('batchId'),batch.id);
 assert.equal(target.searchParams.get('restoreItem'),batch.items[0].id);
 assert.equal(target.searchParams.get('projectId'),projectId);
 assert.equal(target.searchParams.get('pageId'),pageId);
 assert.ok(target.searchParams.get('canvas'));
 assert.equal(target.hash,'#batch-resume');
 const activate=editor.$('#project-batch-attachment-rows').querySelectorAll('button').find(button=>button.textContent==='采用此分层版本');
 assert.ok(activate);
 await activate.onclick();
 assert.equal(editor.$('#project-batch-attachment').open,false);
 assert.match(editor.$('#page-source-summary').textContent,/官职原图\.png/);
 assert.ok(editor.$('#stage').querySelectorAll('.text-content').some(node=>node.children.some(run=>run.textContent==='35%')));
 await editor.click('#project-batch-results-open');
 const restore=editor.$('#project-batch-attachment-rows').querySelectorAll('button').find(button=>button.textContent==='切回原工程分层');
 assert.ok(restore);
 await restore.onclick();
 assert.ok(editor.$('#stage').querySelectorAll('.text-content').some(node=>node.children.some(run=>run.textContent==='手工排版')));
});
