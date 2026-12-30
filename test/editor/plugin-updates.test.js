import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,generateKeyPairSync,verify,sign} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rm,readdir} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {tmpdir} from 'node:os';

const zip=process.env.LAYERSCENE_TEST_ZIP;
const sha=data=>createHash('sha256').update(data).digest('hex');
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const spki=publicKey.export({format:'der',type:'spki'});
const fingerprint=sha(spki);
async function scratch(t){
 const dir=await mkdtemp(join(tmpdir(),'ls-up-'));
 t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:5}));
 return dir;
}
test('隔离签名工具核对真实市场包，外清单签名覆盖完整附件身份且只写新文件',{skip:!zip},async t=>{
 const dir=await scratch(t),file=join(dir,'LayerScene-release.json');
 const run=()=>execFileSync(process.execPath,['scripts/sign-plugin-market.mjs',zip,file],{
  input:privateKey.export({format:'pem',type:'pkcs8'}),stdio:'pipe',encoding:'utf8'});
 assert.ok(run().includes(fingerprint));
 const {payload,signature,publicKey:key}=JSON.parse(await readFile(file));
 assert.equal(key,spki.toString('base64'));
 assert.ok(verify(null,Buffer.from(payload),publicKey,Buffer.from(signature,'base64')));
 const manifest=JSON.parse(payload);
 assert.equal(manifest.signingKeyId,fingerprint);
 const bytes=await readFile(zip);
 assert.deepEqual(manifest.assets,[{name:basename(zip),size:bytes.length,sha256:sha(bytes)}]);
 assert.equal(manifest.repository,'Warlock0805/LayerScene');
 assert.equal(manifest.channel,'stable');
 assert.throws(run,/EEXIST/);
 assert.deepEqual(await readdir(dir),['LayerScene-release.json']);
 const updates=service(join(dir,'updates'),{currentVersion:'0.0.0'});
 await updates.trust({fingerprint,confirmed:true});
 const {id}=await updates.importPackage({name:basename(zip),bytes,envelope:JSON.parse(await readFile(file))});
 const candidate=await updates.candidate(id);
 assert.equal(candidate.files.size,candidate.release.files.length+1);
 assert.equal(candidate.release.tag,manifest.metadata.tag);
 assert.ok(candidate.files.has('layerscene/runtime/python/python.exe'));
});

import {zipFiles} from '../../src/editor/zip.js';
import {createPluginUpdates} from '../../src/editor/plugin-updates.js';

const version='1.2.10',name='LayerScene-1.2.10-win-x64.zip',tag='v1.2.10';
const json=data=>Buffer.from(JSON.stringify(data));
function market(change=()=>{}){
 const files=new Map();
 function add(path,data='ok'){files.set(path,typeof data==='string'?Buffer.from(data):json(data));}
 add('.agents/plugins/marketplace.json',{name:'layerscene-local',plugins:[{name:'layerscene',source:{source:'local',path:'./layerscene'}}]});
 for(const p of ['','.codex-plugin/']){
  add('layerscene/'+p+'plugin.json',{name:'layerscene',version});
 }
 for(const prefix of ['','.'])add('layerscene/'+prefix+'mcp.json',{mcpServers:{layerscene:{
  type:'stdio',command:'./runtime/node/node.exe',args:['${PLUGIN_ROOT}/server.mjs','--canvas-config','${PLUGIN_ROOT}/canvas.json'],cwd:'${PLUGIN_ROOT}'}}});
 add('layerscene/app/package.json',{version,layersceneRelease:true,type:'module'});
 add('layerscene/server.mjs',"protocolVersion:'2024-11-05',serverInfo:{name:'layerscene',version:'1.2.10'} layerscene_open_canvas layerscene_component_observation");
 for(const file of ['canvas.json','app/src/editor/start.js','app/public/editor/index.html','runtime/node/node.exe','runtime/python/python.exe','runtime/python/PIL/__init__.py','runtime/python/PIL/_imaging.cp311-win_amd64.pyd'])add('layerscene/'+file);
 const workflows=[],bundled={};
 for(const [skill,folder] of Object.entries({'black-white-pair-ui-assets':'component','change-ui-style':'style','open-canvas':'canvas',
  'component-assembly':'creative','component-reuse':'creative','project-restyle':'style'})){
  const v=skill+'-v1',path=skill==='open-canvas'?'layerscene/skills/open-canvas':'layerscene/resources/'+folder+'-workflow/'+v;
  add(path+'/SKILL.md');
  const hashes={'SKILL.md':sha('ok')};
  if(folder==='component')add(path+'/manifest.json',{schema:'layerscene-component-workflow-v1',version:v,files:hashes,dependencies:{pillow:'10.3.0'}});
  if(['open-canvas','change-ui-style'].includes(skill))bundled[skill]={files:hashes};
  workflows.push({name:skill,version:v,path,fingerprint:folder==='component'||bundled[skill]?sha(json(hashes)):sha('ok')});
 }
 add('layerscene/app/src/editor/bundled-workflows.json',bundled);
 const release={schemaVersion:1,productVersion:version,tag,commit:'a'.repeat(40),pluginVersion:version,editorVersion:version,
  protocolVersion:'2024-11-05',requiredCapabilities:['layerscene_open_canvas','layerscene_component_observation'],workflows,
  platform:'win32',arch:'x64',runtimeVersions:{node:'24.22.2',python:'3.11.9',pillow:'10.3.0'},minReadableSchema:1,writableSchema:1,requiredMigrations:[],
  files:[...files].map(([path,data])=>({path,size:data.length,sha256:sha(data)}))};
 change(release,files);
 add('release.json',release);
 const {files:list,...metadata}=release;
 return signed(zipFiles(files),metadata);
}
function signed(bytes,metadata){
 const payload=JSON.stringify({repository:'Warlock0805/LayerScene',channel:'stable',signingKeyId:fingerprint,
  assets:[{name,size:bytes.length,sha256:sha(bytes)}],metadata});
 const envelope={publicKey:spki.toString('base64'),payload,signature:sign(null,Buffer.from(payload),privateKey).toString('base64')};
 return {name,bytes,envelope};
}
const service=(directory,options={})=>createPluginUpdates({directory,currentVersion:'1.2.9',platform:'win32',arch:'x64',...options});
test('手动选包需要独立确认可信指纹，拒绝清单篡改和损坏附件，候选重开后再次验签',async t=>{
 const dir=await scratch(t),updates=service(dir),sample=market();
 await assert.rejects(updates.importPackage(sample),/指纹/);
 await assert.rejects(updates.trust({fingerprint}),/确认/);
 await updates.trust({fingerprint,confirmed:true});
 await assert.rejects(updates.trust({fingerprint:'0'.repeat(64),confirmed:true}),/已配置/);
 for(const change of [{signature:'AA=='},{payload:sample.envelope.payload+' '},{publicKey:'AA=='}])
  await assert.rejects(updates.importPackage({...sample,envelope:{...sample.envelope,...change}}),/签名|指纹/);
 await assert.rejects(updates.importPackage({...sample,name:'wrong.zip'}),/附件/);
 await assert.rejects(updates.importPackage({...sample,bytes:sample.bytes.subarray(1)}),/长度/);
 await assert.rejects(updates.importPackage({...sample,bytes:Buffer.alloc(sample.bytes.length)}),/摘要/);
 const {id}=await updates.importPackage(sample);
 assert.equal((await updates.status()).currentVersion,'1.2.9');
 const candidate=await service(dir).candidate(id);
 assert.equal(candidate.signingKeyId,fingerprint);
 assert.equal(candidate.release.productVersion,version);
 assert.ok(candidate.files.has('layerscene/server.mjs'));
 await writeFile(join(dir,id,name),'bad');
 await assert.rejects(updates.candidate(id),/长度/);
});

test('新版正式包拒绝宿主无法解析的 MCP 命令和更改的启动入口',async t=>{
 const updates=service(await scratch(t));
 await updates.trust({fingerprint,confirmed:true});
 for(const path of ['layerscene/mcp.json','layerscene/.mcp.json']){
  for(const command of ['${PLUGIN_ROOT}/runtime/node/node.exe','node','./../runtime/node/node.exe']){
   const sample=market((release,files)=>{
    const config=JSON.parse(files.get(path));
    config.mcpServers.layerscene.command=command;
    const bytes=json(config);
    files.set(path,bytes);
    Object.assign(release.files.find(file=>file.path===path),{size:bytes.length,sha256:sha(bytes)});
   });
   await assert.rejects(updates.importPackage(sample),/MCP 入口/);
  }
 }
});

test('拒绝有可信签名但运行清单不兼容、越界、缺件或降级的版本',async t=>{
 const dir=await scratch(t),updates=service(dir);
 await updates.trust({fingerprint,confirmed:true});
 for(const [change,pattern] of [
  [r=>r.platform='linux',/平台/],[r=>r.arch='arm64',/平台/],[r=>r.tag='v1.2.10-rc',/版本/],
  [r=>r.pluginVersion='2.0.0',/版本/],[r=>r.editorVersion='1.0.1',/版本/],[r=>r.commit='',/版本/],
  [r=>r.protocolVersion='未知',/协议/],[r=>r.requiredCapabilities.push('unknown'),/能力/],
  [r=>r.runtimeVersions.python='3.9.0',/依赖/],[r=>r.workflows=[],/工作流/],
  [r=>r.workflows[0].fingerprint='a'.repeat(64),/工作流/],
  [r=>r.requiredMigrations=['rewrite'],/工程/],[r=>r.minReadableSchema=2,/工程/],
  [r=>r.files[0].sha256='a'.repeat(64),/摘要/],[(r,files)=>files.delete('layerscene/server.mjs'),/清单/],
  [(r,files)=>files.delete('layerscene/runtime/node/node.exe')&&r.files.splice(r.files.findIndex(f=>f.path.endsWith('node.exe')),1),/依赖|入口/]
 ])await assert.rejects(updates.importPackage(market(change)),pattern);
 const sample=market();
 await assert.rejects(service(dir,{currentVersion:'1.3.0'}).importPackage(sample),/版本/);
 await assert.rejects(service(dir,{arch:'arm64'}).importPackage(sample),/平台/);
 const meta=JSON.parse(sample.envelope.payload).metadata;
 const broken=Buffer.from(sample.bytes);
 broken.write('../evil',30);
 await assert.rejects(updates.importPackage(signed(broken,meta)),/路径/);
 await assert.rejects(updates.importPackage(signed(sample.bytes,{...meta,commit:'b'.repeat(40)})),/清单/);
 assert.deepEqual((await updates.status()).candidates,[]);
});

const api='https://api.github.com/repos/Warlock0805/LayerScene/releases/';
function github(sample=market()){
 const history=[];
 const release={tag_name:tag,draft:false,prerelease:false,body:'新的功能 <b>说明</b>',assets:[
  {id:123,state:'uploaded',name:'LayerScene-release.json',size:json(sample.envelope).length},
  {id:456,state:'uploaded',name,size:sample.bytes.length}
 ]};
 const fetchImpl=async(url,options)=>{
  history.push(url);
  assert.equal(options.credentials,'omit');
  assert.equal(options.redirect,'manual');
  assert.equal(new Headers(options.headers).has('Authorization'),false);
  if(url===api+'latest')return Response.json(release);
  if(url===api+'assets/123')return Response.json(sample.envelope);
  if(url===api+'assets/456')return Response.redirect('https://release-assets.githubusercontent.com/example');
  if(url==='https://release-assets.githubusercontent.com/example')return new Response(sample.bytes);
  throw Error('意外请求');
 };
 return {history,release,fetchImpl};
}
test('只查询正式版及签名清单，确认特定版本后才取得 ZIP 并交接已复核候选',async t=>{
 const dir=await scratch(t),source=github(),updates=service(dir,source);
 await updates.trust({fingerprint,confirmed:true});
 assert.equal(source.history.length,0);
 const result=await updates.check();
 assert.equal(result.metadata.productVersion,version);
 assert.equal(result.notes,source.release.body);
 await assert.rejects(updates.download({tag,confirmed:false}),/确认/);
 await assert.rejects(updates.download({tag:'v1.2.11',confirmed:true}),/检查/);
 assert.deepEqual(source.history,[api+'latest',api+'assets/123']);
 const ready=await updates.download({tag,confirmed:true});
 assert.equal((await updates.candidate(ready.id)).release.tag,tag);
 assert.equal((await updates.status()).currentVersion,'1.2.9');
 assert.equal(source.history.at(-1),'https://release-assets.githubusercontent.com/example');
});

test('无更新、预发布、草稿、旧标签不发起附件请求。私有仓库、限流、断网和超时可重试',async t=>{
 const dir=await scratch(t);
 for(const change of [{draft:true},{prerelease:true},{tag_name:'v1.2.9'},{tag_name:'v1.2.8'}]){
  const source=github();
  Object.assign(source.release,change);
  assert.equal((await service(dir,source).check()).upToDate,true);
  assert.deepEqual(source.history,[api+'latest']);
 }
 for(const [response,message] of [
  [()=>new Response(null,{status:404}),/私有仓库/],[()=>new Response(null,{status:401}),/权限/],
  [()=>new Response(null,{status:403,headers:{'x-ratelimit-remaining':'0'}}),/限流/],
  [()=>new Response(null,{status:429}),/限流/],[()=>{throw new TypeError('secret');},/网络/],
  [()=>{throw new DOMException('timeout','TimeoutError');},/超时/]
 ]){
  let error=true;
  const source=github(),updates=service(dir,{fetchImpl:(...args)=>error?response():source.fetchImpl(...args)});
  await assert.rejects(updates.check(),message);
  error=false;source.release.tag_name='v1.2.8';
  assert.equal((await updates.check()).upToDate,true);
 }
 assert.deepEqual(await readdir(dir),[]);
});

import {openIsolatedEdge,browserTestOptions} from '../../test-support/isolated-edge.js';
import {startTestServer} from '../../test-support/test-server.js';
import {createEditorServer} from '../../src/editor/server.js';

test('关于叠境可配置指纹、取消、重试、下载及手动选包。查询和验签保留当前状态',browserTestOptions,async t=>{
 const root=await scratch(t),directory=join(root,'updates'),projects=join(root,'projects');
 const sample=market(),source=github();
 let simulated=null,pause=true,aborted=false;
 const {server,origin}=await startTestServer(()=>createEditorServer({root:projects,
  updateOptions:{directory,currentVersion:'1.2.9',platform:'win32',arch:'x64',fetchImpl:(...args)=>{
   if(simulated)return simulated();
   if(pause&&args[0]===api+'assets/456'){
    pause=false;
    return new Promise((resolve,reject)=>args[1].signal.addEventListener('abort',()=>{aborted=true;reject(args[1].signal.reason);}));
   }
   return source.fetchImpl(...args);
  }}}));
 t.after(()=>{server.closeAllConnections();server.close();});
 const edge=await openIsolatedEdge(t,root);
 if(!edge)return;
 try{
  const {call,evaluate,wait}=edge;
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:origin+'/'});
  const el=id=>'document.getElementById('+JSON.stringify(id)+')';
  async function click(id){
   await wait(el(id)+'?.getClientRects().length && !'+el(id)+'.disabled');
   await evaluate(el(id)+'.click()');
  }
  const text=(id,str)=>wait(el(id)+'?.innerText.includes('+JSON.stringify(str)+')');
  await wait(el('project-more-toggle')+'?.onclick || '+el('feedback-button')+'?.onclick');
  const token=(await (await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  const create=await fetch(origin+'/api/projects',{method:'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},
   body:JSON.stringify({name:'升级前的独立工程',width:128,height:128})});
  assert.ok(create.ok);
  const project=join(projects,(await create.json()).id,'project.json');
  const snapshot=sha(await readFile(project));
  const before=await readdir(projects);
  await click('project-more-toggle');
  await click('about-button');
  await text('update-current','1.2.9');
  await text('update-trust','可信');
  assert.equal(source.history.length,0);
  await evaluate(el('update-pin')+'.value='+JSON.stringify(fingerprint));
  await click('update-save');
  await text('update-trust',fingerprint);
  for(const [response,expected] of [
   [()=>Response.json({...source.release,tag_name:'v1.2.9'}),'暂无'],
   [()=>new Response(null,{status:404}),'私有仓库'],
   [()=>new Response(null,{status:429}),'限流'],
   [()=>{throw new DOMException('timed out','TimeoutError');},'超时'],
   [()=>{throw new TypeError('offline');},'网络']
  ]){
   simulated=response;
   await click('update-check');
   await text('update-status',expected);
  }
  simulated=null;
  await click('update-check');
  await text('update-target','1.2.10');
  await text('update-target','<b>说明</b>');
  assert.ok(await evaluate(el('about-dialog')+'.scrollWidth<='+el('about-dialog')+'.clientWidth'));
  await click('update-close');
  assert.deepEqual(source.history,[api+'latest',api+'assets/123']);
  await click('project-more-toggle');
  await click('about-button');
  await click('update-check');
  await click('update-download');
  await click('update-cancel');
  await text('update-status','取消');
  await click('update-check');
  await click('update-download');
  await text('update-status','已验证');
  await text('update-current','1.2.9');
  assert.ok(aborted);
  const manifest=join(root,'LayerScene-release.json'),archive=join(root,name);
  await writeFile(manifest,json(sample.envelope));
  await writeFile(archive,'bad');
  async function select(){
   const {root:{nodeId}}=await call('DOM.getDocument');
   const input=await call('DOM.querySelector',{nodeId,selector:'#update-files'});
   await call('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[archive,manifest]});
  }
  await select();
  await text('update-status','长度');
  await writeFile(archive,sample.bytes);
  await select();
  await text('update-status','已验证');
  await click('update-close');
  assert.equal((await service(directory).status()).candidates.length,2);
  assert.deepEqual(await readdir(projects),before);
  assert.equal(sha(await readFile(project)),snapshot);
 }finally{await edge.close();}
});

import {openEditorPage} from '../../test-support/editor-page.js';
test('更新操作要求编辑器提交凭据，打开关于页仅显示实际版本',async t=>{
 const root=await scratch(t),source=github();
 const {server,origin}=await startTestServer(()=>createEditorServer({root,updateOptions:source}));
 try{
  const page=await openEditorPage({origin});
  try{
   const version=JSON.parse(await readFile('plugins/layerscene/plugin.json')).version;
   await page.click('#about-button');
   assert.equal(page.$('#update-current').textContent,'当前运行版本 '+version);
   const response=await fetch(origin+'/api/updates/check',{method:'POST',body:'{}'});
   assert.equal(response.status,403);
   assert.deepEqual(source.history,[]);
  }finally{await page.dispose();}
 }finally{server.closeAllConnections();await new Promise(done=>server.close(done));}
});

test('签名清单、同一 Release 的附件与下载字节必须一致，重定向仅限 GitHub',async t=>{
 const dir=await scratch(t);
 await service(dir).trust({fingerprint,confirmed:true});
 for(const [mutate,expected] of [
  [s=>s.release.tag_name='v1.2.11',/标签/],
  [s=>s.release.assets[1].name='other.zip',/附件/],
  [s=>s.release.assets[1].size++,/长度/],
  [s=>s.release.assets[1].digest='sha256:bad',/摘要/]
 ]){
  const source=github();
  mutate(source);
  await assert.rejects(service(dir,source).check(),expected);
 }
 for(const [response,message] of [[Response.redirect('https://example.org/'),/跳转/],
  [new Response(Buffer.alloc(market().bytes.length)),/摘要/],[new Response('bad'),/长度/]]){
  const source=github();
  const updates=service(dir,{fetchImpl:(url,options)=>url===api+'assets/456'?response:source.fetchImpl(url,options)});
  await updates.check();
  await assert.rejects(updates.download({tag,confirmed:true}),message);
  assert.deepEqual((await updates.status()).candidates,[]);
 }
});

test('取消正在下载的更新会停止读取并保留旧版本',async t=>{
 const dir=await scratch(t),source=github(),controller=new AbortController();
 await service(dir).trust({fingerprint,confirmed:true});
 const updates=service(dir,{fetchImpl:(url,opts)=>{
  if(url===api+'assets/456'){
   controller.abort();
   opts.signal.throwIfAborted();
  }
  return source.fetchImpl(url,opts);
 }});
 await updates.check();
 await assert.rejects(updates.download({tag,confirmed:true},controller.signal),/取消/);
 assert.deepEqual((await updates.status()).candidates,[]);
});

import {openDataLocation} from '../../src/editor/data-location.js';
import {ProjectService} from '../../src/editor/project-service.js';
test('确认切换需所有窗口冻结并核对最新修订，草稿和冲突保留下载，交接前拒绝新写入',async t=>{
 const root=await scratch(t);
 const location=await openDataLocation({env:{LOCALAPPDATA:root},platform:'win32',installationRoot:join(root,'安装')});
 const projects=location.root,directory=join(location.privateDirectory,'updates'),projectService=new ProjectService(projects);
 const {id:projectId,revision}=await projectService.create({name:'工程',width:400,height:400});
 const options={directory,currentVersion:'1.2.9',platform:'win32',arch:'x64'};
 const updates=createPluginUpdates(options);
 await updates.trust({fingerprint,confirmed:true});
 const {id}=await updates.importPackage(market());
 let handed=0;
 const {server,origin}=await startTestServer(()=>createEditorServer({root:projects,dataLocation:location,service:projectService,
  updateOptions:{...options,prepareHandoff:async candidate=>{
   assert.equal(candidate.id,id);
   await assert.rejects(location.beginMutation(),/更新/);
   return {folder:directory,commit:()=>handed++};
  }}}));
 t.after(()=>{server.closeAllConnections();server.close();});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const send=async(action,body,secret=token)=>{
  const res=await fetch(origin+'/api/updates/'+action,{method:'POST',headers:{'X-LayerScene-Token':secret},body:JSON.stringify(body)});
  return {code:res.status,...await res.json()};
 };
 const p=projectService.current(projectId);
 p.name='待保存';p.revision++;
 const state=await send('status',{});
 assert.deepEqual(state.unsaved,['待保存']);
 p.revision=revision;p.name='工程';
 const a='a'.repeat(36),b='b'.repeat(36);
 await send('window',{windowId:a});
 await send('window',{windowId:b});
 const input={id,confirmed:true,windowId:a,sha256:(await updates.candidate(id)).sha256};
 assert.equal((await send('switch',input,'bad')).code,403);
 assert.match((await send('switch',{...input,sha256:'0'.repeat(64)})).error,/摘要/);
 assert.match((await send('switch',{...input,confirmed:false})).error,/确认/);
 async function attempt(value){
  const pending=send('switch',input);
  let challenge;
  for(let n=0;n<40&&!challenge;n++){
   await new Promise(done=>setTimeout(done,30));
   challenge=(await send('window',{windowId:b})).challenge;
  }
  assert.ok(challenge);
  for(const windowId of [a,b])await send('window',{windowId,challenge,projectId,revision,blocked:false,...(windowId===b?value:{})});
  return pending;
 }
 assert.match((await attempt({blocked:true})).error,/草稿/);
 assert.match((await attempt({revision:revision-1})).error,/冲突/);
 assert.equal(handed,0);
 assert.deepEqual((await updates.status()).candidates,[id]);
 assert.equal((await attempt({})).code,202);
 assert.equal(handed,1);
});

test('两扇真实画布先保护另一窗口草稿，保留候选可重试并进入独立交接',browserTestOptions,async t=>{
 const root=await scratch(t);
 const location=await openDataLocation({env:{LOCALAPPDATA:root},platform:'win32',installationRoot:join(root,'安装')});
 const directory=join(location.privateDirectory,'updates');
 const options={directory,currentVersion:'1.2.9',platform:'win32',arch:'x64'};
 const updates=createPluginUpdates(options);
 await updates.trust({fingerprint,confirmed:true});
 const {id}=await updates.importPackage(market());
 let committed=false;
 const {server,origin}=await startTestServer(()=>createEditorServer({root:location.root,dataLocation:location,
  updateOptions:{...options,prepareHandoff:async candidate=>{
   assert.equal(candidate.id,id);
   return {folder:directory,commit:()=>{committed=true;}};
  }}}));
 t.after(()=>{server.closeAllConnections();server.close();});
 const edge=await openIsolatedEdge(t,root);
 if(!edge)return;
 try{
  const {call,evaluate,wait}=edge;
  await call('Page.navigate',{url:origin+'/'});
  await wait('document.getElementById("about-button")?.onclick');
  await evaluate('window.second=document.createElement("iframe");second.src="/";document.body.append(second);true');
  await wait('second.contentDocument?.getElementById("about-button")?.onclick');
  await evaluate('second.contentDocument.getElementById("feedback-dialog").showModal()');
  await evaluate('document.getElementById("about-button").click()');
  await wait('document.getElementById("update-confirm")?.getClientRects().length && !document.getElementById("update-confirm").disabled');
  await evaluate('document.getElementById("update-confirm").click()');
  await wait('document.getElementById("update-status").innerText.includes("草稿")',350);
  assert.equal(committed,false);
  await wait('!second.contentDocument.body.inert');
  await evaluate('second.contentDocument.getElementById("feedback-dialog").close()');
  await evaluate('document.getElementById("update-confirm").click()');
  await wait('document.getElementById("update-status").innerText.includes("正在切换")',350);
  assert.ok(committed);
 }finally{await edge.close();}
});

import {chatUpdate} from '../../src/editor/plugin-updates.js';
import {mkdir} from 'node:fs/promises';

test('聊天检查与无窗口预检使用同一受保护服务，目标变化、未授权和冲突均保留原安装',async t=>{
 const privateDirectory=await scratch(t),directory=join(privateDirectory,'updates');
 const sample=market(),source=github(sample);
 const envOptions={privateDirectory,currentVersion:'1.2.9',platform:'win32',arch:'x64'};
 const options={envOptions,verify:async()=>{},fetchImpl:source.fetchImpl};
 const call=(action,args={})=>chatUpdate(action,args,options);
 assert.equal((await call('check_update',{versionOnly:true})).currentVersion,'1.2.9');
 assert.deepEqual(source.history,[]);
 assert.match((await call('check_update')).next,/独立渠道/);
 assert.deepEqual(await readdir(privateDirectory),[]);
 const updates=service(directory);
 await updates.trust({fingerprint,confirmed:true});
 const offer=await call('check_update');
 assert.equal(offer.canPrepare,true);
 assert.equal(offer.sha256,sha(sample.bytes));
 assert.equal(offer.size,sample.bytes.length);
 assert.deepEqual(await readdir(privateDirectory),['updates']);
 const params={targetVersion:version,sha256:offer.sha256,confirmed:true};
 await assert.rejects(call('prepare_update',{...params,confirmed:false}),/确认/);
 await assert.rejects(call('prepare_update',{...params,sha256:'0'.repeat(64)}),/目标/);
 assert.ok(!source.history.includes(api+'assets/456'));
 let commits=0,server,token,location;
 options.ensureCanvasEditor=async()=>{
  if(server)return;
  location=await openDataLocation({privateDirectory,installationRoot:join(privateDirectory,'app'),forUpdate:true,env:{}});
  const running=await startTestServer(()=>createEditorServer({root:location.root,dataLocation:location,
   updateOptions:{...envOptions,directory,prepareHandoff:async()=>({commit:()=>commits++})}}));
  server=running.server;
  t.after(()=>{server.closeAllConnections();server.close();});
  token=(await(await fetch(running.origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
  options.api=async(path,body,headers,signal)=>{
   const response=await fetch(running.origin+path,{method:'POST',signal,headers:{'X-LayerScene-Token':token,...headers},body:json(body)});
   const data=await response.json();
   if(!response.ok)throw Object.assign(Error(data.error),{status:response.status});
   return data;
  };
 };
 // 按插件实际调用方式，每次请求获取当前入口。
 const request=(action,args)=>chatUpdate(action,args,{...options,api:(...input)=>options.api(...input)});
 const staged=await request('prepare_update',params);
 assert.equal(staged.compatible,true,JSON.stringify(staged));
 assert.deepEqual(await readdir(location.root),['.layerscene-data.json']);
 assert.equal((await openDataLocation({privateDirectory,env:{}})).root,location.root);
 const candidateId=staged.candidateId;
 const confirm={candidateId,operationId:'test-1',sha256:params.sha256,confirmed:true};
 await assert.rejects(request('apply_update',{...confirm,confirmed:false}),/确认/);
 await assert.rejects(options.api('/api/updates/apply',{}, {'X-LayerScene-Token':'no'}),/凭据/);
 const release=await location.beginMutation();
 const blocked=await request('apply_update',confirm);
 assert.match(blocked.next,/写入/);
 release();
 assert.equal((await request('prepare_update',{...params,candidateId})).compatible,true);
 assert.equal(source.history.filter(url=>url===api+'assets/456').length,1);
 const receipt=await request('apply_update',confirm);
 assert.equal(receipt.operationId,confirm.operationId);
 assert.equal(receipt.phase,'已受理');
 assert.equal(commits,1);
});

test('聊天更新保护首次目录、已配置的空目录、损坏配置与待启用位置',async t=>{
 for(const kind of ['首次','默认','已配置','自定义','损坏','待启用','仅标记']){
  const dir=await scratch(t),root=join(dir,kind==='自定义'?'selected':'projects');
  const file=join(dir,'data-location.json'),input={privateDirectory:dir,installationRoot:join(dir,'app'),env:{},forUpdate:true};
  if(kind!=='首次')await mkdir(root);
  if(['仅标记','待启用'].includes(kind))await writeFile(join(root,'.layerscene-data.json'),'{"schemaVersion":1}');
  const config=kind==='损坏'?'{':JSON.stringify({schemaVersion:1,directory:root,...kind==='待启用'?{pendingDirectory:root}:{}});
  const configured=['已配置','自定义','损坏','待启用'].includes(kind);
  if(configured)await writeFile(file,config);
  if(kind==='待启用')await assert.rejects(openDataLocation(input),/待迁移/);
  else{
   const location=await openDataLocation(input);
   if(['首次','仅标记'].includes(kind)){
    await location.assertAvailable();
    assert.equal((await openDataLocation(input)).root,root);
    assert.deepEqual(await readdir(root),['.layerscene-data.json']);
   }else{
    await assert.rejects(location.assertAvailable(),/可识别|无法读取/);
    assert.deepEqual(await readdir(root),[]);
    if(!configured)await assert.rejects(readFile(file),{code:'ENOENT'});
   }
  }
  if(configured)assert.equal(await readFile(file,'utf8'),config);
 }
});

test('聊天室与画布竞争时只允许一次交接，备份中有新窗口就取消并解除工程锁',async t=>{
 const privateDirectory=await scratch(t),directory=join(privateDirectory,'updates');
 const location=await openDataLocation({privateDirectory,installationRoot:join(privateDirectory,'app'),env:{}});
 const options={directory,currentVersion:'1.2.9',platform:'win32',arch:'x64'};
 const updates=createPluginUpdates(options);
 await updates.trust({confirmed:true,fingerprint});
 const {id,sha256}=await updates.importPackage(market());
 let cancel=0,commits=0;
 const waiting=Promise.withResolvers(),resume=Promise.withResolvers();
 const {server,origin}=await startTestServer(()=>createEditorServer({root:location.root,dataLocation:location,
  updateOptions:{...options,prepareHandoff:async()=>{
   waiting.resolve();
   await resume.promise;
   return {commit:()=>commits++,cancel:()=>cancel++};
  }}}));
 t.after(()=>{server.closeAllConnections();server.close();});
 const token=(await(await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const send=async(action,body)=>(await fetch(origin+'/api/updates/'+action,{method:'POST',headers:{'X-LayerScene-Token':token},body:json(body)})).json();
 const args={id,sha256,operationId:'retry',confirmed:true,currentVersion:options.currentVersion,environmentId:updates.environmentId};
 const pending=send('apply',args);
 await waiting.promise;
 const windowId='a'.repeat(36);
 await send('window',{windowId});
 assert.match((await send('switch',{id,sha256,windowId,confirmed:true})).error,/已有更新/);
 resume.resolve();
 assert.match((await pending).error,/窗口已变化/);
 assert.equal(cancel,1);
 assert.equal(commits,0);
 (await location.beginMutation())();
 const blocked=await send('apply',args);
 assert.match(blocked.error,/aaaaaaaa.*未响应/);
 assert.equal(commits,0);
 assert.deepEqual((await updates.status()).candidates,[id]);
});

test('同版重打保留首次登记来源，也能从画布候选独立重验中断计划，拒绝变动的文件和签名',async t=>{
 const {retainedPackage,referenceMarket,verifyOrigin,setupAction}=await import('../../scripts/windows-upgrade.mjs');
 const {verifyManifest,verifyMarket}=await import('../../src/editor/plugin-release.js');
 const {mkdir,realpath,cp}=await import('node:fs/promises');
 const root=await realpath(await scratch(t)),directory=join(root,'updates'),work=join(root,'work');
 const id='candidate-abc123',original=market();
 const {files,release}=verifyMarket(original,verifyManifest(original.envelope,fingerprint));
 function build(commit){
  const manifest=Buffer.from(JSON.stringify({...release,commit},null,2)+'\n');
  files.set('release.json',manifest);
  const {files:list,...metadata}=release;
  return signed(zipFiles(files),{...metadata,commit});
 }
 const first=build('a'.repeat(40)),next=build('b'.repeat(40));
 const firstPath=join(root,'markets',version+'-aaaaaaaa'),currentPath=join(root,'markets',version+'-bbbbbbbb');
 const settings={directory,market:currentPath,verified:verifyManifest(next.envelope,fingerprint),bytes:next.bytes,
  envelope:next.envelope,pin:fingerprint,verifyManifest,verifyMarket,zipFiles};
 await mkdir(join(directory,id),{recursive:true});await mkdir(work);
 assert.equal((await retainedPackage(settings)).market,currentPath);
 const candidate=join(directory,id,'LayerScene-release.json');
 await writeFile(candidate,json(first.envelope));
 const progress=async()=>({active:true,targetVersion:version,candidateId:id});
 const handed=await retainedPackage({...settings,readActive:progress});
 assert.deepEqual(handed.bytes,first.bytes);
 await writeFile(join(directory,'switch.json'),json({target:version,id}));
 const clean=await retainedPackage(settings);
 assert.equal(clean.market,currentPath);
 const switched=join(directory,'markets',version);
 await mkdir(switched,{recursive:true});
 await writeFile(join(switched,'release.json'),handed.files.get('release.json'));
 const repair={...settings,current:version,previous:switched};
 const kept=await retainedPackage(repair);
 assert.equal(kept.market,firstPath);
 assert.deepEqual(kept.bytes,first.bytes);
 const reference=await referenceMarket(kept,work);
 assert.notEqual(reference,firstPath);
 assert.deepEqual(await readFile(join(reference,'release.json')),kept.files.get('release.json'));
 assert.deepEqual(await readFile(join(reference,'layerscene/server.mjs')),files.get('layerscene/server.mjs'));
 await assert.rejects(readFile(join(firstPath,'release.json')),{code:'ENOENT'});
 await writeFile(candidate,json({...first.envelope,signature:'AAA='}));
 await assert.rejects(retainedPackage(repair),/签名/);
 const proof=join(directory,'verified-'+version+'.json');
 const evidence={manifest:first.envelope,releaseSha:sha(kept.files.get('release.json'))};
 await writeFile(proof,json(evidence));
 await mkdir(join(root,'markets'));
 await cp(reference,firstPath,{recursive:true});
 const registered=await retainedPackage({...settings,previous:firstPath});
 assert.equal(setupAction({market:firstPath,root,target:version,verifiedMarket:registered.market}),'install');
 assert.throws(()=>setupAction({market:currentPath,root,target:version,verifiedMarket:registered.market}),/版本|来源/);
 // 旧 EXE 预检已留下 A 的证明。通过画布改用同版本 B，交接中断和完成后均应核对 B。
 await writeFile(candidate,json(next.envelope));
 const active=await retainedPackage({...settings,readActive:progress});
 assert.equal(active.asset.sha256,sha(next.bytes));
 await writeFile(join(switched,'release.json'),files.get('release.json'));
 const installed=await retainedPackage(repair);
 assert.equal(installed.asset.sha256,sha(next.bytes));
 assert.equal((await retainedPackage(settings)).asset.sha256,sha(next.bytes));
 const {rememberPackage,versionProof}=await import('../../scripts/windows-upgrade.mjs');
 const {createUpdateFile}=await import('../../src/editor/plugin-updates.js');
 await rememberPackage(directory,version,installed,createUpdateFile);
 await rememberPackage(directory,version,installed,createUpdateFile);
 assert.deepEqual(JSON.parse(await readFile(proof)),evidence);
 assert.deepEqual((await versionProof(directory,version,sha(files.get('release.json')))).manifest,next.envelope);
 assert.deepEqual((await versionProof(directory,version,evidence.releaseSha)).manifest,first.envelope);
 await assert.rejects(rememberPackage(directory,version,{...installed,priorSeal:'wrong'},createUpdateFile),/冲突/);
 const inspect=()=>verifyOrigin({market:firstPath,version,root,releaseSha:evidence.releaseSha,archiveSha:kept.asset.sha256,zipFiles});
 await inspect();
 await writeFile(join(firstPath,'layerscene/server.mjs'),'changed');
 await assert.rejects(inspect(),/校验/);
 await writeFile(proof,json({...evidence,releaseSha:'0'.repeat(64)}));
 await assert.rejects(retainedPackage(settings),/原始清单/);
});

test('同版重打在旧版重新发起时使用当前包，修复与接续时只接受原包',async t=>{
 const {retainedPackage}=await import('../../scripts/windows-upgrade.mjs');
 const {verifyManifest,verifyMarket}=await import('../../src/editor/plugin-release.js');
 const {mkdir}=await import('node:fs/promises');
 const directory=await scratch(t),marketRoot=join(directory,'current'),original=market();
 const {files,release}=verifyMarket(original,verifyManifest(original.envelope,fingerprint));
 const nextRelease={...release,commit:'f'.repeat(40)};
 files.set('release.json',Buffer.from(JSON.stringify(nextRelease,null,2)+'\n'));
 const {files:_,...metadata}=nextRelease;
 const next=signed(zipFiles(files),metadata);
 const settings={directory,market:marketRoot,verified:verifyManifest(next.envelope,fingerprint),
  bytes:next.bytes,envelope:next.envelope,pin:fingerprint,verifyManifest,verifyMarket,zipFiles};
 const priorBytes=Buffer.from(JSON.stringify(release,null,2)+'\n');
 files.set('release.json',priorBytes);
 const prior=signed(zipFiles(files),JSON.parse(original.envelope.payload).metadata);
 const proof=join(directory,'verified-'+version+'.json');
 await writeFile(proof,json({manifest:prior.envelope,releaseSha:sha(priorBytes)}));
 const previous=join(directory,'previous');
 await mkdir(previous);
 await writeFile(join(previous,'release.json'),priorBytes);
 const fresh=await retainedPackage({...settings,current:'0.1.31',previous});
 assert.equal(fresh.asset.sha256,sha(next.bytes));
 const staged=join(directory,'markets',version);
 await mkdir(staged,{recursive:true});
 const stagedFile=join(staged,'release.json');
 await writeFile(stagedFile,priorBytes);
 const retry=()=>retainedPackage({...settings,current:'0.1.31',previous});
 assert.equal((await retry()).asset.sha256,sha(prior.bytes));
 // 交接锁尚未写完时以已经落盘的签名市场为准，不能误用首次预检留下的旧证明。
 await writeFile(stagedFile,Buffer.from(JSON.stringify(nextRelease,null,2)+'\n'));
 const torn=await retainedPackage({...settings,current:'待恢复',readActive:async()=>null});
 assert.equal(torn.asset.sha256,sha(next.bytes));
 await writeFile(stagedFile,json({...nextRelease,commit:'c'.repeat(40)}));
 await assert.rejects(retry(),/来源|冲突/);
 await rm(stagedFile);
 const repair=await retainedPackage({...settings,current:version,previous});
 assert.equal(repair.asset.sha256,sha(prior.bytes));
 const pending=await retainedPackage({...settings,readActive:async()=>null,current:'待恢复'});
 assert.equal(pending.asset.sha256,sha(prior.bytes));
 const path='layerscene/canvas.json',data=Buffer.from('{"changed":true}');
 const changedBytes=Buffer.from(JSON.stringify({...release,files:release.files.map(file=>
  file.path===path?{path,size:data.length,sha256:sha(data)}:file)},null,2)+'\n');
 files.set(path,data);files.set('release.json',changedBytes);
 const changed=signed(zipFiles(files),JSON.parse(original.envelope.payload).metadata);
 verifyMarket(changed,verifyManifest(changed.envelope,fingerprint));
 await writeFile(proof,json({manifest:changed.envelope,releaseSha:sha(changedBytes)}));
 await assert.rejects(retainedPackage({...settings,current:version,previous}),/长度|摘要/);
});

// 仅在本机正式重发验收时同时提供首版归档目录和本次已签市场包。
const originalFolder=process.env.LAYERSCENE_TEST_FIRST_035;
test('0.1.35 首版正式签名可接续落盘和画布候选，混入另一版文件时保护原件',{skip:!zip||!originalFolder},async t=>{
 const {retainedPackage}=await import('../../scripts/windows-upgrade.mjs');
 const {verifyManifest,verifyMarket}=await import('../../src/editor/plugin-release.js');
 const {mkdir,realpath,copyFile}=await import('node:fs/promises');
 const {dirname}=await import('node:path');
 const pin='fe22b635774f39387e2034092067e46ef555cac7fab6ab31e3f737c217b1f909';
 const readSignature=async folder=>JSON.parse(await readFile(join(folder,'LayerScene-release.json')));
 const folder=await realpath(await scratch(t)),directory=join(folder,'updates'),target='0.1.35';
 const envelope=await readSignature(dirname(zip)),verified=verifyManifest(envelope,pin);
 assert.equal(verified.metadata.productVersion,target);
 const manifest=await readSignature(originalFolder),proof=verifyManifest(manifest,pin);
 assert.equal(proof.asset.sha256,'ff766ac18359390178be12ee762caa59059bc4abc23e860c92dbbe35db8381ef');
 assert.notEqual(verified.asset.sha256,proof.asset.sha256);
 const source=join(originalFolder,proof.asset.name);
 const prior=verifyMarket({name:proof.asset.name,bytes:await readFile(source)},proof);
 const release=prior.files.get('release.json');
 const previous=join(folder,'markets','0.1.31-aaaaaaaa'),market=join(folder,'markets',target+'-'+verified.metadata.commit.slice(0,8));
 const setup={directory,market,verified,bytes:await readFile(zip),envelope,pin,verifyManifest,verifyMarket,zipFiles,current:'0.1.31',previous};
 const staged=join(directory,'markets',target),record=join(directory,'verified-'+target+'.json');
 await mkdir(directory);
 await writeFile(record,json({manifest,releaseSha:sha(release)}));
 assert.equal((await retainedPackage(setup)).asset.sha256,verified.asset.sha256);
 for(const [name,bytes] of prior.files){
  const file=join(staged,name);
  await mkdir(dirname(file),{recursive:true});
  await writeFile(file,bytes,{flag:'wx'});
 }
 assert.equal((await retainedPackage(setup)).asset.sha256,proof.asset.sha256);
 const config='layerscene/app/src/editor/data-location.js';
 await writeFile(join(staged,config),'changed');
 await assert.rejects(retainedPackage(setup),/原市场文件校验/);
 assert.equal(await readFile(join(staged,config),'utf8'),'changed');
 await writeFile(join(staged,config),prior.files.get(config));
 await rm(record);
 const id='candidate-abc123',candidate=join(directory,id);
 await mkdir(candidate);
 await writeFile(join(candidate,'LayerScene-release.json'),json(manifest));
 const archived=join(candidate,proof.asset.name);
 await copyFile(source,archived);
 assert.equal((await retainedPackage(setup)).asset.sha256,proof.asset.sha256);
 const pending={...setup,current:'待恢复',readActive:async()=>({active:true,targetVersion:target,candidateId:id})};
 assert.equal((await retainedPackage(pending)).asset.sha256,proof.asset.sha256);
 await writeFile(archived,'invalid');
 await assert.rejects(retainedPackage(pending),/长度|摘要/);
});
