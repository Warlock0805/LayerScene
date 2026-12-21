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

async function setup(t,options={}){
 const root=await mkdtemp(join(tmpdir(),'ls-fb-')),dir=join(root,'本地 反馈'),opened=[];
 await mkdir(dir);
 const {server,origin}=await startTestServer(()=>createEditorServer({
  root:join(root,'data'),feedbackOptions:{chooseDirectory:async()=>dir,...options},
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
  const path=await evaluate('window.copied');
  assert.equal(path,join(dir,(await readdir(dir))[0]));
  assert.deepEqual(opened,[dir]);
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
