import test from 'node:test';
import {encodeRgbaPng,samplePng} from '../../src/editor/png.js';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,mkdir,open,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {channel} from 'node:diagnostics_channel';
import {browserTestOptions,openIsolatedEdge} from '../../test-support/isolated-edge.js';
import {startTestServer} from '../../test-support/test-server.js';
import {readZip} from '../../test-support/read-zip.js';
import {createEditorServer} from '../../src/editor/server.js';
import {openDataLocation} from '../../src/editor/data-location.js';

async function setup(t,options={}){
 const root=await mkdtemp(join(tmpdir(),'ls-fb-')),dir=join(root,'本地 反馈'),opened=[];
 await mkdir(dir);
 const {server,origin}=await startTestServer(()=>createEditorServer({
  root:join(root,'data'),feedbackOptions:{privateDirectory:root,chooseDirectory:async()=>dir,...options},
  openDirectory:path=>opened.push(path)
 }));
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(root,{force:true,recursive:true,maxRetries:5});
 });
 const token=(await (await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 async function request(action,body){
  const response=await fetch(origin+'/api/feedback/'+action,{headers:{'X-LayerScene-Token':token},
   method:body?'POST':'GET',body:JSON.stringify(body)});
  return {status:response.status,...await response.json()};
 }
 return {request,dir,opened,origin,root};
}

const fields={category:'工程',problem:'无法保存',expected:'写入',actual:'失败',frequency:'每次',steps:'按下保存'};
test('直接导出不调用系统选择器，默认位置冲突保留原文件且可以另选位置',async t=>{
 let calls=0;
 const {request,root,dir}=await setup(t,{chooseDirectory:async()=>{calls++;return dir;}});
 const target=join(root,'feedback');
 await writeFile(target,'保留');
 const input={fields,destination:'local',directory:dir};
 assert.match((await request('export',input)).error,/另选文件夹/);
 assert.equal(await readFile(target,'utf8'),'保留');
 assert.equal(calls,0);
 const other=await request('export',{...input,destination:'choose'});
 assert.equal(other.path,join(dir,basename(other.path)));
 await rm(target);
 const local=await request('export',input);
 assert.equal(local.path,join(target,basename(local.path)));
 assert.ok(readZip(await readFile(local.path)).has('问题描述.md'));
 assert.equal(calls,1);
});
test('工程目录离线时从错误条直接导出本机 ZIP，系统选择器失败后仍可继续',browserTestOptions,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-fb-offline-')),privateDirectory=join(root,'用户 目录');
 const dataLocation=await openDataLocation({privateDirectory,env:{LAYERSCENE_EDITOR_ROOT:join(root,'离线工程')}});
 let attempts=0;
 const {server,origin}=await startTestServer(()=>createEditorServer({root:dataLocation.root,dataLocation,
  feedbackOptions:{chooseDirectory:async()=>{attempts++;throw new Error('picker unavailable');}}}));
 t.after(async()=>{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  await rm(root,{force:true,recursive:true,maxRetries:5});
 });
 const edge=await openIsolatedEdge(t,root);
 if(!edge)return;
 try{
  const {call,evaluate,wait}=edge;
  await call('Page.navigate',{url:origin+'/?canvas=850660eb-283a-4fd4-a002-42b47f91b5e3'});
  await wait('document.querySelector("#feedback-error")?.getClientRects().length');
  await evaluate('document.querySelector("#feedback-error").click();document.querySelector("#feedback-problem").value="无法启动";document.querySelector("#feedback-preview").click()');
  await wait('document.querySelector("#feedback-review")?.getClientRects().length');
  assert.match(await evaluate('document.querySelector("#feedback-errors").textContent'),/工程目录/);
  await evaluate('document.querySelector("#feedback-choose").click()');
  await wait('document.querySelector("#feedback-status").textContent.includes("选择器") && !document.querySelector("#feedback-export").disabled');
  await evaluate('document.querySelector("#feedback-export").click()');
  await wait('document.querySelector("#feedback-path").textContent.endsWith(".zip")');
  const path=await evaluate('document.querySelector("#feedback-path").textContent');
  assert.equal(path,join(privateDirectory,'feedback',basename(path)));
  const zip=await readFile(path),files=readZip(zip);
  assert.match(files.get('问题描述.md').toString(),/无法启动/);
  assert.match(files.get('errors.log').toString(),/工程目录/);
  assert.equal(zip.includes(root),false);
  assert.equal(attempts,1);
  await assert.rejects(readdir(dataLocation.root),{code:'ENOENT'});
  await evaluate('document.querySelector("#feedback-cancel").click()');
  assert.equal(await evaluate('document.querySelector("#feedback-dialog").open'),false);
 }finally{await edge.close();}
});
test('离线反馈按白名单重建受污染的诊断，匿名关联错误与操作，清单可逐项核验',async t=>{
 const {request,dir}=await setup(t);
 const fake='SECRET-Cookie Bearer E:\\Users\\Alice\\工程-原图.png 聊天内容 生成提示词';
 const env=await request('environment');
 assert.equal(env.status,200);
 assert.match(env.productVersion,/^\d+\.\d+\.\d+$/);
 assert.ok(env.workflowVersion.includes('black-white-pair'));
 const result=await request('export',{fields:{...fields,name:fake},environment:{pluginVersion:fake},
  errors:fake,operations:[
   {feature:'工程',code:'成功',relativeMs:-960,durationMs:10,chat:fake},
   {feature:'保存',code:'project_revision_conflict',relativeMs:-400,durationMs:8,summary:fake,id:fake,path:fake},
   {feature:fake,code:fake,relativeMs:-20,durationMs:1}
  ]});
 assert.equal(result.status,200);
 assert.deepEqual(await readdir(dir),[basename(result.path)]);
 const zip=await readFile(result.path);
 assert.doesNotMatch(zip.toString(),/SECRET|Cookie|Bearer|Alice|Users|原图|聊天内容|生成提示词/);
 const files=readZip(zip),manifest=JSON.parse(files.get('manifest.json'));
 assert.deepEqual([...files.keys()].sort(),['environment.json','errors.log','manifest.json','operations.json','问题描述.md']);
 const ops=JSON.parse(files.get('operations.json'));
 assert.deepEqual(ops,[{feature:'工程',code:'成功',relativeMs:-960,durationMs:10,id:1},
  {feature:'保存',code:'project_revision_conflict',relativeMs:-400,durationMs:8,id:2}]);
 assert.match(files.get('errors.log').toString(),/2.*保存.*project_revision_conflict.*修订冲突/);
 assert.equal(JSON.parse(files.get('environment.json')).pluginVersion,env.pluginVersion);
 for(const value of Object.values(fields))assert.ok(files.get('问题描述.md').toString().includes(value));
 assert.equal(manifest.productVersion,env.productVersion);
 assert.ok(manifest.feedbackId&&manifest.createdAt&&manifest.schemaVersion);
 assert.match(JSON.stringify(manifest.omissions),/跳过/);
 assert.deepEqual(manifest.files.map(f=>f.path).sort(),[...files.keys()].filter(f=>f!=='manifest.json').sort());
 for(const item of manifest.files){
  const bytes=files.get(item.path);
  assert.equal(item.bytes,bytes.length);
  assert.equal(item.sha256,createHash('sha256').update(bytes).digest('hex'));
 }
});
test('取消选目录不写入，缺日志和用户删减逐项列明，打开目录只接受实际交付的回执',async t=>{
 let folder=null;
 const {dir,request,opened}=await setup(t,{chooseDirectory:async()=>folder});
 assert.equal((await request('export',{fields})).cancelled,true);
 assert.deepEqual(await readdir(dir),[]);
 folder=dir;
 const first=await request('export',{fields});
 const files=readZip(await readFile(first.path)),manifest=JSON.parse(files.get('manifest.json'));
 assert.deepEqual([...files.keys()].sort(),['environment.json','manifest.json','问题描述.md']);
 assert.deepEqual(manifest.omissions,['operations.json 缺少记录','errors.log 缺少记录']);
 const next=await request('export',{fields,operations:[{feature:'工程',code:'HTTP_500',durationMs:3,relativeMs:-12}],
  include:{operations:false,environment:false,errors:false}});
 const lean=readZip(await readFile(next.path));
 assert.deepEqual([...lean.keys()].sort(),['manifest.json','问题描述.md']);
 assert.deepEqual(JSON.parse(lean.get('manifest.json')).omissions,[
  'environment.json 已取消','operations.json 已取消','errors.log 已取消']);
 assert.equal((await request('open',{path:dir})).status,400);
 assert.deepEqual(opened,[]);
 assert.equal((await request('open',{feedbackId:manifest.feedbackId})).status,200);
 assert.deepEqual(opened,[dir]);
});
test('同名文件不覆盖；磁盘不足清理半包后可原样重试',async t=>{
 let attempt=0;
 const {request,dir}=await setup(t,{openFile:async(path,flags)=>{
  attempt++;
  if(attempt===1){
   await writeFile(path,'保留原包',{flag:'wx'});
  }else if(attempt===2){
   const handle=await open(path,flags);
   return {close:()=>handle.close(),async writeFile(data){
    await handle.writeFile(data.subarray(0,10));
    throw Object.assign(new Error('disk full'),{code:'ENOSPC'});
   }};
  }
  return open(path,flags);
 }});
 assert.match((await request('export',{fields})).error,/同名/);
 assert.match((await request('export',{fields})).error,/磁盘空间不足/);
 const names=await readdir(dir);
 assert.equal(names.length,1);
 assert.equal(await readFile(join(dir,names[0]),'utf8'),'保留原包');
 const next=await request('export',{fields});
 assert.equal(next.status,200);
 assert.ok(readZip(await readFile(next.path)).has('问题描述.md'));
 assert.equal((await readdir(dir)).length,2);
});

test('隔离画布断网从更多取消，错误详情填写、预览和删减，空间不足后重试及复制路径',browserTestOptions,async t=>{
 let full=true;
 const {root,dir,request,opened,origin}=await setup(t,{openFile(path,flags){
  if(full){full=false;throw Object.assign(new Error(),{code:'ENOSPC'});}
  return open(path,flags);
 }});
 const outside=[];
 function checkOrigin({request}){
  const host=request.origin?new URL(request.origin).hostname:request.host;
  if(host!=='127.0.0.1')outside.push(host);
 }
 for(const name of ['http.client.request.start','undici:request:create']){
  const events=channel(name);
  events.subscribe(checkOrigin);
  t.after(()=>events.unsubscribe(checkOrigin));
 }
 const edge=await openIsolatedEdge(t,root);
 if(!edge)return;
 try{
  const {call,evaluate,wait}=edge;
  await call('Page.enable');
  await call('Network.enable');
  await call('Network.setBlockedURLs',{urls:['https://*','ws://*','wss://*']});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
   Object.defineProperty(navigator,'onLine',{value:false});
   Object.defineProperty(navigator,'clipboard',{value:{writeText:text=>window.copied=text}});
   window.externalRequests=[];
   document.addEventListener('securitypolicyviolation',e=>externalRequests.push(e.blockedURI));
   document.addEventListener('readystatechange',()=>{
    if(document.querySelector('meta[http-equiv]'))return;
    const meta=document.createElement('meta');
    meta.httpEquiv='Content-Security-Policy';
    meta.content="connect-src 'self'; img-src 'self' data: blob:";
    document.head.append(meta);
   });
  `});
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:origin+'/'});
  const el=id=>'document.getElementById('+JSON.stringify(id)+')';
  async function click(id){
   await wait(el(id)+'?.getClientRects().length && !'+el(id)+'.disabled');
   await evaluate(el(id)+'.click()');
  }
  async function fill(){
   await wait(el('feedback-dialog')+'.open');
   for(const [key,value] of Object.entries(fields)){
    await evaluate(el('feedback-'+key)+'.value='+JSON.stringify(value));
   }
  }
  await wait('document.querySelector("#projects")?.innerText!=="正在读取…" && document.querySelector("#create-form")?.onsubmit');
  assert.equal(await evaluate('navigator.onLine'),false);
  await click('project-more-toggle');
  assert.equal(await evaluate(el('feedback-button')+'?.textContent'),'问题反馈');
  await evaluate('performance.clearResourceTimings()');
  await click('feedback-button');await fill();
  const png=join(root,'PRIVATE-user.png');
  await writeFile(png,Buffer.concat([encodeRgbaPng(1,1,Buffer.from([25,100,200,255])),Buffer.from('PRIVATE-meta')]));
  async function choose(){
   const {root:{nodeId}}=await call('DOM.getDocument');
   const input=await call('DOM.querySelector',{nodeId,selector:'#feedback-image'});
   assert.ok(input.nodeId,'提供主动选择截图的入口');
   await call('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[png]});
   await wait(el('feedback-thumbnail')+'?.naturalWidth===1');
  }
  assert.equal(await evaluate(el('feedback-thumbnail')+'?.hidden'),true);
  await choose();
  await click('feedback-remove');
  assert.equal(await evaluate(el('feedback-thumbnail')+'.hidden'),true);
  await click('feedback-preview');
  await wait(el('feedback-dialog')+'.innerText.includes("缺少记录")');
  await click('feedback-cancel');
  assert.deepEqual(await readdir(dir),[]);
  await evaluate('document.querySelector("#create-form [name=name]").value=" ";document.querySelector("#create-form button").click()');
  await wait('document.querySelector("#notice.error")?.innerText.includes("工程名称")');
  await click('feedback-error');await fill();await choose();await click('feedback-preview');
  assert.equal(await evaluate(el('feedback-dialog')+'.scrollWidth<='+el('feedback-dialog')+'.clientWidth'),true);
  await wait(el('feedback-review-image')+'?.naturalWidth===1 && '+el('feedback-review-image')+'.getClientRects().length');
  await wait(el('feedback-dialog')+'.innerText.includes("HTTP_400")');
  const preview=await evaluate(el('feedback-dialog')+'.innerText');
  for(const value of Object.values(fields))assert.ok(preview.includes(value),preview);
  assert.ok(preview.includes((await request('environment')).productVersion));
  await click('feedback-use-operations');
  await click('feedback-edit');await click('feedback-preview');
  await wait(el('feedback-review')+'.getClientRects().length');
  assert.equal(await evaluate(el('feedback-use-operations')+'.checked'),false,'返回修改保留取消的诊断项');
  await click('feedback-export');
  await wait(el('feedback-status')+'.innerText.includes("磁盘空间不足")');
  assert.equal(await evaluate(el('feedback-problem')+'.value'),fields.problem);
  await click('feedback-export');
  await wait(el('feedback-path')+'?.innerText.includes(".zip")');
  await click('feedback-copy');await click('feedback-open');
  await wait(el('feedback-status')+'.innerText.includes("已打开")');
  const path=await evaluate('window.copied'),local=join(root,'feedback');
  assert.equal(path,join(local,(await readdir(local))[0]));
  assert.deepEqual(opened,[local]);
  const zip=await readFile(path),files=readZip(zip);
  assert.ok(!zip.includes('PRIVATE'));
  assert.deepEqual([...files.keys()].sort(),['attachments/screenshot.png','environment.json','errors.log','manifest.json','问题描述.md']);
  assert.deepEqual([...samplePng(files.get('attachments/screenshot.png'),1,1)],[25,100,200,255]);
  assert.match(files.get('errors.log').toString(),/HTTP_400/);
  assert.deepEqual(await evaluate('window.externalRequests'),[]);
  assert.deepEqual(outside,[]);
  const requests=await evaluate("performance.getEntriesByType('resource').map(r=>r.name)");
  assert.ok(requests.includes(origin+'/api/feedback/export'));
  assert.deepEqual(requests.filter(url=>!url.startsWith(origin+'/api/feedback/')&&url!==origin+'/api/projects'),[]);
 }finally{await edge.close();}
});

test('目录不可写时反馈 ZIP 可独立下载，诊断不含用户名、原始路径或未勾选记录',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-fb-download-'));
 const privateDirectory=join(root,'私有路径'),dataRoot=join(root,'不可访问');
 const dataLocation=await openDataLocation({privateDirectory,env:{LAYERSCENE_EDITOR_ROOT:dataRoot}});
 await mkdir(privateDirectory,{recursive:true});
 await writeFile(join(privateDirectory,'feedback'),'保留');
 let calls=0;
 const forbidden=async()=>{calls++;throw Error('不得调用系统选择器或本地文件写入');};
 const {server,origin}=await startTestServer(()=>createEditorServer({root:dataRoot,dataLocation,
  feedbackOptions:{chooseDirectory:forbidden,openFile:forbidden}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});});
 const token=(await (await fetch(origin)).text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const download=(include,credential=token)=>fetch(origin+'/api/feedback/download',{
  method:'POST',headers:{'X-LayerScene-Token':credential,'content-type':'application/json'},
  body:JSON.stringify({fields,include,directory:root,environment:{identity:'SECRET'},operations:[]})});
 assert.equal((await download({},'invalid')).status,403);
 const response=await download({});
 assert.equal(response.status,200);
 assert.match(response.headers.get('content-type'),/^application\/zip/);
 assert.match(response.headers.get('content-disposition'),/^attachment; filename="LayerScene-[a-f0-9-]+\.zip"$/);
 const files=readZip(Buffer.from(await response.arrayBuffer()));
 const env=JSON.parse(files.get('environment.json'));
 assert.equal(env.dataLocation.status,'unavailable');
 assert.equal(env.dataLocation.source,'environment');
 assert.equal(env.dataLocation.diagnostic.code,'ENOENT');
 assert.equal(env.dataLocation.diagnostic.stage,'resolve');
 assert.doesNotMatch(JSON.stringify(env),/SECRET|私有路径|不可访问|[A-Za-z]:|Users|userName|accountName/i);
 const excluded=readZip(Buffer.from(await (await download({environment:false})).arrayBuffer()));
 assert.deepEqual([...excluded.keys()].sort(),['manifest.json','问题描述.md']);
 assert.equal(calls,0);
 assert.equal(await readFile(join(privateDirectory,'feedback'),'utf8'),'保留');
});

test('系统选目录未响应可直接改用浏览器下载，预览删减生效且不在服务端落盘',browserTestOptions,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-download-')),downloads=join(root,'浏览器 下载');
 await mkdir(downloads);
 const privateDirectory=join(root,'只读配置');
 await writeFile(privateDirectory,'保留');
 const dataLocation=await openDataLocation({privateDirectory,env:{LAYERSCENE_EDITOR_ROOT:join(root,'不存在')}});
 let pending=false,cancelled=false;
 const {server,origin}=await startTestServer(()=>createEditorServer({root:dataLocation.root,dataLocation,
  feedbackOptions:{chooseDirectory:({signal})=>new Promise(resolve=>{
   pending=true;
   signal.addEventListener('abort',()=>{cancelled=true;resolve('');},{once:true});
  })}}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{force:true,recursive:true,maxRetries:5});});
 const edge=await openIsolatedEdge(t,root);
 if(!edge)return;
 try{
  const {call,evaluate,wait}=edge;
  const click=name=>evaluate('document.querySelector("#feedback-'+name+'").click()');
  await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
  await call('Page.navigate',{url:origin});
  await wait('document.querySelector("#feedback-error")?.getClientRects().length');
  await click('error');
  await evaluate('document.querySelector("#feedback-problem").value="打不开工程"');
  await click('preview');
  await wait('document.querySelector("#feedback-review")?.getClientRects().length');
  assert.equal(await evaluate('!!document.querySelector("#feedback-download")?.getClientRects().length'),true);
  await click('use-operations');
  await click('export');
  await wait('document.querySelector("#feedback-status").textContent.includes("反馈目录") && !document.querySelector("#feedback-download").disabled');
  await click('choose');
  for(let i=0;i<100&&!pending;i++)await new Promise(r=>setTimeout(r,20));
  assert.ok(pending);
  await click('download');
  await wait('document.querySelector("#feedback-status").textContent.includes("浏览器下载") && !document.querySelector("#feedback-edit").disabled');
  let file;
  for(let i=0;i<150&&!file;i++){
   await new Promise(r=>setTimeout(r,40));
   file=(await readdir(downloads)).find(name=>name.endsWith('.zip'));
  }
  assert.ok(file,'浏览器实际写入 ZIP');
  const files=readZip(await readFile(join(downloads,file)));
  assert.match(files.get('问题描述.md').toString(),/打不开工程/);
  assert.equal(files.has('operations.json'),false);
  assert.equal(JSON.parse(files.get('environment.json')).dataLocation.status,'unavailable');
  assert.equal(cancelled,true);
  assert.equal(await readFile(privateDirectory,'utf8'),'保留');
  await click('cancel');assert.equal(await evaluate('document.querySelector("#feedback-dialog").open'),false);
 }finally{await edge.close();}
});

test('登录身份异常的画布可直接预览和实际下载反馈包，只显示可用的浏览器导出',browserTestOptions,async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-diagnostic-')),downloads=join(root,'下载'),privateDirectory=join(root,'原用户 配置');
 await mkdir(downloads);
 const identity={role:'identity-mismatch',allowed:false};
 const dataLocation=await openDataLocation({privateDirectory,env:{},identity});
 const {server,origin}=await startTestServer(()=>createEditorServer({root:dataLocation.root,dataLocation}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{force:true,recursive:true,maxRetries:5});});
 const edge=await openIsolatedEdge(t,root);
 if(!edge)return;
 try{
  const {call,evaluate,wait}=edge;
  await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
  await call('Page.navigate',{url:origin});
  await wait('document.querySelector("#feedback-error")?.getClientRects().length');
  await evaluate('document.querySelector("#feedback-error").click();document.querySelector("#feedback-problem").value="身份异常";document.querySelector("#feedback-preview").click()');
  await wait('document.querySelector("#feedback-review")?.getClientRects().length');
  const preview=await evaluate('document.querySelector("#feedback-environment").textContent');
  assert.match(preview,/identity-mismatch/);
  assert.doesNotMatch(preview,/原用户|Users|[A-Z]:\\|S-1-5/);
  assert.equal(await evaluate('["export","choose"].every(key=>!document.querySelector("#feedback-"+key).getClientRects().length)'),true);
  await evaluate('document.querySelector("#feedback-download").click()');
  await wait('document.querySelector("#feedback-status").textContent.includes("浏览器下载")');
  let name;
  for(let i=0;i<150&&!name;i++){
   await new Promise(r=>setTimeout(r,40));
   name=(await readdir(downloads)).find(s=>s.endsWith('.zip'));
  }
  assert.ok(name);
  const zip=readZip(await readFile(join(downloads,name)));
  assert.equal(zip.get('environment.json').toString(),preview);
  assert.match(zip.get('问题描述.md').toString(),/身份异常/);
  assert.equal((await readdir(root)).includes('原用户 配置'),false);
 }finally{await edge.close();}
});

test('同一浏览器打开受限反馈页后，原画布仍能读取未缓存的图层图片',browserTestOptions,async t=>{
 const {ProjectService}=await import('../../src/editor/project-service.js');
 const root=await mkdtemp(join(tmpdir(),'ls-feedback-tabs-'));
 const dataLocation=await openDataLocation({privateDirectory:root,installationRoot:join(root,'app'),env:{},identity:{allowed:true,role:'windows-user',interactive:true}});
 assert.equal(dataLocation.state().status,'ready');
 const service=new ProjectService(dataLocation.root);
 const {id}=await service.create({name:'工作中的画布',width:100,height:80});
 const image=await service.importPng(id,{name:'图层',bytes:encodeRgbaPng(3,2,Buffer.alloc(24,255))});
 await service.save(id);
 const {server,origin}=await startTestServer(()=>createEditorServer({root:dataLocation.root,dataLocation,service}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(root,{force:true,recursive:true,maxRetries:5});});
 let active=true;
 server.sameRegistration=async()=>active;
 const edge=await openIsolatedEdge(t,root);
 if(!edge)return;
 try{
  const {call,evaluate,wait}=edge;
  await call('Page.navigate',{url:origin});
  await wait('!!document.querySelector(\'meta[name="editor-token"]\')');
  const url='/api/projects/'+id+'/assets/'+image.versions[0].id;
  const readImage=index=>evaluate('new Promise(ok=>{const img=new Image();img.onload=()=>ok([img.naturalWidth,img.naturalHeight]);img.onerror=()=>ok([]);img.src="'+url+'?load='+index+'";})');
  assert.deepEqual(await readImage(1),[3,2]);
  active=false;
  await call('Runtime.evaluate',{expression:'window.feedbackTab=window.open("/", "_blank");void 0',userGesture:true});
  await wait('window.feedbackTab?.document.querySelector("#feedback-error")?.getClientRects().length');
  assert.equal(await evaluate('window.feedbackTab.document.querySelector(\'meta[name="editor-token"]\').content!==document.querySelector(\'meta[name="editor-token"]\').content'),true);
  assert.equal(await evaluate('feedbackTab.fetch("/api/projects").then(r=>r.status)'),503);
  assert.equal(await evaluate('feedbackTab.fetch("/api/projects/'+id+'").then(r=>r.status)'),503);
  assert.deepEqual(await readImage(2),[3,2]);
  // 旧工作台的合成、适配和交付都使用相同的取图函数。
  const load='import("/batch-workbench-layout.js").then(m=>m.loadBatchLayoutAsset({url:"'+url+'"})).then(v=>v.png)';
  assert.equal(await evaluate(load),encodeRgbaPng(3,2,Buffer.alloc(24,255)).toString('base64'));
  active=true;
  assert.deepEqual(await readImage(3),[3,2]);
  await evaluate('window.feedbackTab.close()');
 }finally{await edge.close();}
});
