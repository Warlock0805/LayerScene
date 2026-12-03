import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {cp,mkdir,mkdtemp,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createEditorServer} from '../../src/editor/server.js';
import {solidPng} from '../../test-support/alpha-continuation-fixture.js';
import {startTestServer} from '../../test-support/test-server.js';

async function start(t,root){
 const {origin,server}=await startTestServer(()=>createEditorServer({root}));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const token=(await(await fetch(`${origin}/batch-workbench`)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const call=async(path,input)=>{
  const response=await fetch(origin+path,{method:input?'POST':'GET',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},
   body:input?JSON.stringify(input):undefined});
  const result=response.headers.get('content-type')?.startsWith('image/')?Buffer.from(await response.arrayBuffer()):await response.json();
  return {status:response.status,result};
 };
 return {call,async ok(path,input,status=200){
  const response=await call(path,input);
  assert.equal(response.status,status,JSON.stringify(response.result));
  return response.result;
 }};
}

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-art-delivery-')));
 const server=await start(t,join(root,'projects'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const filePath=join(root,'设置.png'),directory=join(root,'交付');
 const original=solidPng(80,60);
 await writeFile(filePath,original);
 await mkdir(directory);
 const batch=await server.ok('/api/batch-workbench',{operationId:randomUUID(),files:[{filePath}],workingDirectory:root});
 const base=`/api/batch-workbench/${batch.id}`,route=base+'/art-delivery';
 return {...server,root,filePath,directory,original,batch,base,route};
}

test('整批美术交付默认等待每一页齐备并提示具体缺口',async t=>{
 const {call,route,directory}=await fixture(t);
 const plan=await call(route);
 assert.equal(plan.status,200);
 assert.equal(plan.result.pages[0].name,'设置.png');
 assert.match(plan.result.pages[0].issues[0],/尚未生成可编辑还原稿/);
 const refused=await call(route+'/prepare',{directory});
 assert.equal(refused.status,409);
 assert.match(refused.result.error,/设置.*尚未生成可编辑还原稿/);
 assert.deepEqual(await readdir(directory),[]);
});

test('单独交付待补稿，迁移目录后用独立工程库打开、编辑和保存',async t=>{
 const {call,ok,root,original,batch,base,route,directory}=await fixture(t);
 const project=await ok('/api/projects',{name:'分层设置',width:80,height:60},201),page=project.pages[0],source=`/api/projects/${project.id}`;
 let saved=await ok(source+'/import',{name:'图层原件',png:original.toString('base64'),pageId:page.id});
 saved=await ok(source+'/text',{pageId:page.id,name:'设置标题',content:'设置'});
 saved=await ok(source+'/text/'+saved.pages[0].instances[1].id,{pageId:page.id,style:{fontFamily:'serif'}});
 await ok(source+'/save',{});
 const inspected=await ok(base+'/layout/project-pages',{projectId:project.id});
 const attached=await ok(base+'/layout/attach',{itemId:batch.items[0].id,sourcePageId:page.id,
  sourceProjectId:project.id,sha256:inspected.sha256});
 const [{itemId,currentVersionId:versionId}]=attached.pages,selected=[{itemId,versionId}];
 const readonly=await ok(route);
 assert.ok(readonly.pages[0].issues.some(issue=>issue.includes('五列组件清单')));
 assert.equal((await call(route+'/prepare',{directory,mode:'partial',selected})).status,409);
 const delivery=await ok(route+'/prepare',{directory,mode:'draft',selected});
 const scope=route+'/'+delivery.deliveryId;
 assert.equal((await call(scope+'/finish',{})).status,409);
 const fonts=[{instanceId:saved.pages[0].instances[1].id,fontFamily:'serif',available:true}];
 assert.equal((await call(scope+'/page',{itemId,versionId,png:solidPng(20,20).toString('base64'),fonts})).status,400);
 await ok(scope+'/page',{itemId,versionId,png:original.toString('base64'),fonts});
 const complete=await ok(scope+'/finish',{});
 assert.equal(complete.mode,'draft');
 assert.equal((await ok(scope+'/finish',{})).directory,complete.directory);
 const moved=join(root,'迁移交付'),consumer=await start(t,join(root,'consumer-projects'));
 await cp(complete.directory,moved,{recursive:true});
 const {pages:[delivered]}=JSON.parse(await readFile(join(moved,'manifest.json'),'utf8'));
 assert.equal(delivered.versionId,versionId);
 assert.ok(delivered.issues.some(issue=>issue.includes('五列组件清单')));
 const manifest=JSON.parse(await readFile(join(moved,delivered.directory,'manifest.json'),'utf8'));
 assert.deepEqual(await readFile(join(moved,delivered.directory,manifest.assets[0].path)),original);
 assert.equal(manifest.fonts[0].fontFamily,'serif');
 const archive=JSON.parse(await readFile(join(moved,delivered.directory,manifest.project.path),'utf8'));
 assert.equal(archive.source.directory,undefined);
 const {project:editable,recovery}=await consumer.ok('/api/project-import',{archive},201);
 assert.deepEqual(recovery.issues,[]);
 const editableRoute=`/api/projects/${editable.id}`;
 const [image,text]=editable.pages[0].instances;
 assert.deepEqual(await consumer.ok(editableRoute+'/assets/'+image.versionId),original);
 assert.deepEqual(await consumer.ok(editableRoute+'/references/'+editable.referencePlanning.references[0].id),original);
 await consumer.ok(editableRoute+'/transform',{pageId:page.id,instanceId:image.id,changes:{x:20,y:17}});
 await consumer.ok(editableRoute+'/text/'+text.id,{pageId:page.id,content:'设置已编辑'});
 await consumer.ok(editableRoute+'/save',{});
 const reopened=await consumer.ok(editableRoute+'/open',{});
 assert.equal(reopened.pages[0].instances[0].x,20);
 assert.equal(reopened.pages[0].instances[1].content,'设置已编辑');
 const referencePath=editable.referencePlanning.references[0].file;
 await writeFile(join(root,'consumer-projects',editable.id,referencePath),solidPng(8,8));
 const damaged=await consumer.ok(editableRoute+'/recovery-status');
 assert.equal(damaged.issues.length,1);
 assert.equal(damaged.issues[0].path,referencePath);
 assert.match(damaged.issues[0].message,/摘要不符/);
});
