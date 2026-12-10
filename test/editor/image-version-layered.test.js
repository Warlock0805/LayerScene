import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEditorServer} from '../../src/editor/server.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage} from '../../test-support/editor-page.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';

async function layeredFixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-layered-node-')));
 const {origin,server}=await startTestServer(()=>createEditorServer({root}));
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{recursive:true,force:true});
 });
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function call(path,body){
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',
   headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const value=response.headers.get('content-type').startsWith('image/')?Buffer.from(await response.arrayBuffer()):await response.json();
  return {status:response.status,value};
 }
 async function ok(path,body){
  const {status,value}=await call(path,body);
  assert.ok(status>=200&&status<300,JSON.stringify({path,value}));
  return value;
 }
 const project=await ok('/api/projects',{name:'节点分层测试',width:80,height:40});
 const base='/api/projects/'+project.id,pageId=project.pages[0].id;
 await ok(base+'/references',{pageId,name:'原画.png',role:'structure',canvasAction:'append',png:solidPng(80,40).toString('base64')});
 const route=base+'/pages/'+pageId+'/image-version-canvas';
 const {nodes:[source]}=await ok(route);
 const path=(node=source)=>route+'/nodes/'+node.id+'/versions/'+node.versionId;
 return {root,origin,base,route,path,call,ok,source};
}

const textLayer=content=>({id:randomUUID(),type:'text',name:'标题',role:'ordinary',content,x:2,y:3,width:75,height:30,rotation:0,
 style:{fontFamily:'sans-serif',fontSize:12,textAlign:'center',fontWeight:400,lineHeight:1.2,color:'#ffffff'}});

test('从整图打开底图、保存独立文字并重开当前节点',async t=>{
 const {ok,path,route,source,base}=await layeredFixture(t);
 const before=(await ok(base)).pages[0].instances;
 const snapshot=await ok(path()+'/layers');
 assert.deepEqual(snapshot.layout.layers.map(layer=>layer.type),['image']);
 assert.deepEqual(await ok(snapshot.assets[0].url),solidPng(80,40));
 const title=textLayer('秋日签到');
 const request={operationId:randomUUID(),layers:[...snapshot.layout.layers,title]};
 const {node}=await ok(path()+'/save',request);
 assert.equal(node.id,source.id);
 assert.notEqual(node.versionId,source.versionId);
 assert.equal(node.preview.status,'pending');
 const {nodes}=await ok(route);
 assert.equal(nodes.length,1);
 assert.deepEqual(nodes[0],node);
 const {layout}=await ok(path(node)+'/layers');
 assert.deepEqual(layout.layers.map(layer=>[layer.type,layer.content]),[['image',undefined],['text','秋日签到']]);
 assert.deepEqual((await ok(base)).pages[0].instances,before);
});

test('独立另存两个分支，并在普通保存后读取已使用的原版预览与布局',async t=>{
 const {ok,call,path,route,source,origin}=await layeredFixture(t);
 const {layout}=await ok(path()+'/layers');
 const text=textLayer('已冻结');
 const {node:parent}=await ok(path()+'/save',{operationId:randomUUID(),layers:[...layout.layers,text]});
 const firstPng=solidPng(80,40,77);
 const full=await ok(path(parent)+'/preview',{png:firstPng.toString('base64')});
 const {node:left}=await ok(path(parent)+'/branch',{operationId:randomUUID(),layers:[...layout.layers,{...text,content:'左分支',x:11}]});
 const {node:right}=await ok(path(parent)+'/branch',{operationId:randomUUID(),layers:[...layout.layers,{...text,content:'右分支',x:21}]});
 const {node:latest}=await ok(path(parent)+'/save',{operationId:randomUUID(),layers:[...layout.layers,{...text,content:'现行版'}]});
 assert.equal(latest.id,source.id);
 assert.equal((await ok(route)).nodes.length,3);
 assert.deepEqual([left.parent.versionId,right.parent.versionId],[parent.versionId,parent.versionId]);
 const reopened=await Promise.all([left,right,latest,parent].map(node=>ok(path(node)+'/layers')));
 assert.deepEqual(reopened.map(snapshot=>snapshot.layout.layers.at(-1).content),['左分支','右分支','现行版','已冻结']);
 assert.deepEqual(await ok(full.url),firstPng);
 const address=new URL(origin),[projectId,pageId]=[route.split('/')[3],route.split('/')[5]];
 address.search=new URLSearchParams({projectId,pageId,nodeId:left.id,view:'versions'});
 const editor=await openEditorPage({origin:address.href});t.after(()=>editor.dispose());
 assert.match(editor.$('#image-version-source-version').textContent,new RegExp(parent.versionId));
 await editor.click('#image-version-open-source-version');
 assert.deepEqual(await ok(editor.$('#image-version-source-preview').src),firstPng);
 await editor.click('#image-version-locate-source');
 assert.equal(editor.$('#image-version-node-'+parent.id).getAttribute('aria-pressed'),'true');
 const {node:newest}=await ok(path(latest)+'/save',{operationId:randomUUID(),layers:[...layout.layers,{...text,content:'快速再次保存'}]});
 assert.equal((await call(path(latest)+'/thumbnail',{png:solidPng(80,40,12).toString('base64')})).status,404);
 const newestPng=solidPng(80,40,95);
 const thumbnail=await ok(path(newest)+'/thumbnail',{png:newestPng.toString('base64')});
 const updated=(await ok(route)).nodes.find(node=>node.id===newest.id);
 assert.equal(updated.preview.thumbnailUrl,thumbnail.url);
 assert.deepEqual(await ok(thumbnail.url),newestPng);
});

test('从工程备份恢复为独立副本后可打开分层节点及冻结图层素材',async t=>{
 const {ok,base,path,route}=await layeredFixture(t);
 const {layout}=await ok(path()+'/layers');
 const {node}=await ok(path()+'/branch',{operationId:randomUUID(),layers:[...layout.layers,textLayer('备份内的文字')]});
 const full=await ok(path(node)+'/preview',{png:solidPng(80,40,24).toString('base64')});
 const archive=await ok(base+'/backup',{});
 const {project}=await ok('/api/project-import',{archive});
 assert.notEqual(project.id,layout.projectId);
 const copyRoute=route.replace(layout.projectId,project.id);
 const copyNode=(await ok(copyRoute)).nodes.find(value=>value.id===node.id);
 const snapshot=await ok(copyNode.preview.layoutUrl);
 assert.equal(snapshot.layout.projectId,project.id);
 assert.equal(snapshot.layout.layers.at(-1).content,'备份内的文字');
 assert.deepEqual(await ok(snapshot.assets[0].url),solidPng(80,40));
 assert.deepEqual(await ok(copyNode.preview.url),await ok(full.url));
});

test('从节点进入固定画幅编辑，保存文字后继续编辑并另存选中后继',async t=>{
 const {ok,path,route,source,origin}=await layeredFixture(t);
 const address=new URL(origin);
 const projectId=route.split('/')[3],pageId=route.split('/')[5];
 address.search=new URLSearchParams({projectId,pageId,nodeId:source.id,view:'versions'});
 const editor=await openEditorPage({origin:address.href,previewPng:solidPng(80,40).toString('base64')});
 t.after(()=>editor.dispose());
 await editor.click('#image-version-open-layered-node');
 await editor.waitFor(()=>editor.$('#node-layer-add-text').disabled===false,'独立分层编辑可操作');
 assert.equal(editor.$('#node-layer-stage').style.aspectRatio,'80 / 40');
 await editor.click('#node-layer-add-text');
 const input=editor.$('#node-layer-text');
 input.value='假日礼物';
 input.oninput();
 await editor.click('#node-layer-save');
 await editor.waitFor(()=>editor.$('#node-layer-status').textContent==='图层已保存。','普通保存反馈');
 const current=(await ok(route)).nodes.find(node=>node.id===source.id);
 assert.equal((await ok(path(current)+'/layers')).layout.layers.at(-1).content,'假日礼物');
 input.value='独立节日分支';
 input.oninput();
 await editor.click('#node-layer-branch');
 const branch=(await ok(route)).nodes.find(node=>node.parent?.nodeId===source.id);
 const card=await editor.waitFor(()=>editor.$('#image-version-node-'+branch.id),'另存节点出现在画布');
 assert.equal(card.getAttribute('aria-pressed'),'true');
 assert.equal(editor.$('#node-layer-editor').open,false);
 assert.equal((await ok(path(branch)+'/layers')).layout.layers.at(-1).content,'独立节日分支');
});

test('从分层节点发起改图，普通保存后迟到结果仍使用冻结的父版 PNG',async t=>{
 const {ok,path,route,source,origin,root}=await layeredFixture(t);
 const {layout}=await ok(path()+'/layers');
 const {node:parent}=await ok(path()+'/save',{operationId:randomUUID(),layers:[...layout.layers,textLayer('改图输入')]});
 const [projectId,pageId]=[route.split('/')[3],route.split('/')[5]];
 const address=new URL(origin),frozenPng=solidPng(80,40,120);
 address.search=new URLSearchParams({projectId,pageId,nodeId:parent.id,view:'versions'});
 const editor=await openEditorPage({origin:address.href,previewPng:frozenPng.toString('base64')});
 t.after(()=>editor.dispose());
 await editor.click('#image-version-edit-whole');
 await editor.waitFor(()=>editor.$('#image-version-edit-source')?.src,'改图使用分层节点合成件');
 assert.deepEqual(await ok(editor.$('#image-version-edit-source').src),frozenPng);
 editor.$('#image-version-edit-instructions').value='调整标题配色';
 editor.$('#image-version-edit-limit').value='1';
 await editor.click('#image-version-edit-submit');
 const [request]=(await ok(route)).requests;
 assert.equal(request.source.versionId,parent.versionId);
 const task=route.replace('/image-version-canvas','/image-edits')+'/'+request.requestId;
 const attemptId=randomUUID();
 await ok(task+'/begin',{attemptId});
 const {node:latest}=await ok(path(parent)+'/save',{operationId:randomUUID(),layers:[...layout.layers,textLayer('后续保存')]});
 const resultPath=join(root,'迟到的候选.png'),returned=solidPng(80,40,237);
 await writeFile(resultPath,returned);
 const {attempts}=await ok(task+'/sync',{attemptId,status:'completed',resultPath});
 const child=(await ok(route)).nodes.find(node=>node.id===attempts[0].result.nodeId);
 assert.deepEqual(child.parent,{nodeId:parent.id,versionId:parent.versionId,sha256:request.source.sha256});
 assert.deepEqual(await ok(task+'/source'),frozenPng);
 address.searchParams.set('nodeId',child.id);
 const childEditor=await openEditorPage({origin:address.href});t.after(()=>childEditor.dispose());
 assert.match(childEditor.$('#image-version-source-version').textContent,new RegExp(parent.versionId));
 await childEditor.click('#image-version-open-source-version');
 assert.equal(childEditor.$('#image-version-source-preview').src,task+'/source');
 assert.deepEqual(await ok(childEditor.$('#image-version-source-preview').src),frozenPng);
 assert.equal((await ok(path(latest)+'/layers')).layout.layers.at(-1).content,'后续保存');
});

test('分层编辑快捷键和自动保存都更新同一个节点，缩略图稍后生成',async t=>{
 const {ok,path,route,source,origin}=await layeredFixture(t);
 const address=new URL(origin);
 const projectId=route.split('/')[3],pageId=route.split('/')[5],png=solidPng(80,40,66);
 address.search=new URLSearchParams({projectId,pageId,nodeId:source.id,view:'layers'});
 const editor=await openEditorPage({origin:address.href,previewPng:png.toString('base64')});
 t.after(()=>editor.dispose());
 await editor.waitFor(()=>editor.$('#node-layer-editor').open&&editor.$('#node-layer-add-text').disabled===false,'指定节点链接进入分层');
 await editor.click('#node-layer-add-text');
 const input=editor.$('#node-layer-text');
 input.value='快捷键已保存';
 input.oninput();
 let handled=false;
 await editor.$('#node-layer-editor').onkeydown({key:'s',ctrlKey:true,preventDefault(){handled=true;},stopPropagation(){}});
 assert.equal(handled,true);
 const {nodes:[first]}=await ok(route);
 assert.equal((await ok(path(first)+'/layers')).layout.layers.at(-1).content,'快捷键已保存');
 assert.equal(first.preview.status,'pending');
 input.value='自动保存结果';
 input.oninput();
 await editor.advanceTimers(2400);
 await editor.waitFor(()=>editor.$('#node-layer-status').textContent==='图层已保存。','看到自动保存反馈');
 const {nodes}=await ok(route);
 assert.equal(nodes.length,1);
 assert.equal(nodes[0].id,source.id);
 assert.notEqual(nodes[0].versionId,first.versionId);
 assert.equal((await ok(path(nodes[0])+'/layers')).layout.layers.at(-1).content,'自动保存结果');
 await editor.advanceTimers(120);
 const card=editor.$('#image-version-node-'+source.id);
 await editor.waitFor(()=>card.querySelector('img').src?.endsWith('/thumbnail'),'最新保存版缩略图就绪');
 assert.deepEqual(await ok(card.querySelector('img').src),png);
});
