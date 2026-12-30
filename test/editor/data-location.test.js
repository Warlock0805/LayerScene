import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile,realpath,readFile,stat,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {openDataLocation} from '../../src/editor/data-location.js';
import {createEditorServer} from '../../src/editor/server.js';
import {ProjectService} from '../../src/editor/project-service.js';
import {startTestServer} from '../../test-support/test-server.js';
import {openEditorPage as openEditorPageWithGuide} from '../../test-support/editor-page.js';

async function openEditorPage(options){
 const page=await openEditorPageWithGuide(options),guide=page.$('#project-onboarding');
 if(guide&&!guide.hidden)await page.click('#project-onboarding-later');
 return page;
}
import * as filesystem from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

async function managed(first,p){
 await first.service.selectCodexProject(p.id,{actor:'user',host:'local',projectId:'controlled-project',name:'受控工程项目'});
 await first.service.bindConversation(p.id,{actor:'user',role:'planning',operationId:'controlled-binding-'+p.id,evidence:'受控已核验初次绑定',binding:{host:'local',projectId:'controlled-project',threadId:'00000000-0000-0000-0000-000000000001',title:'当前工程规划'}});
}

async function setup(t){
 const temporary=await realpath(await mkdtemp(join(tmpdir(),'ls-data-location-')));
 t.after(()=>rm(temporary,{recursive:true,force:true}));
 const options={env:{LOCALAPPDATA:join(temporary,'本机 用户')},platform:'win32',userHome:temporary,installationRoot:join(temporary,'程序 一')};
 return {temporary,options,async start({serverOptions={},...extra}={}){
  const location=await openDataLocation({...options,...extra}),service=new ProjectService(location.root);
  const {server,origin}=await startTestServer(()=>createEditorServer({root:location.root,dataLocation:location,service,...serverOptions}));
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
  const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
  const request=(path,body,headers={})=>fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});
  return {location,server,origin,request,service};
 }};
}

async function existingDirectory(t){
 const f=await setup(t),target=join(f.temporary,'已存在的 工程');
 await mkdir(target);
 await writeFile(join(target,'.layerscene-data.json'),'{"schemaVersion":1}');
 return {f,target};
}

test('Windows 首次选择已有目录时可替换默认配置，重启后仍能正常接入',async t=>{
 const {f,target}=await existingDirectory(t);
 // 模拟 Windows 上由硬链接发布的文件随后无法被 MoveFileExW 替换。
 const linked=new Set(),fs={...filesystem,
  async link(from,to){await filesystem.copyFile(from,to,filesystem.constants.COPYFILE_EXCL);linked.add(to);},
  async rename(from,to){
   if(linked.has(to))throw Object.assign(new Error('access denied'),{syscall:'rename',code:'EPERM'});
   return filesystem.rename(from,to);
  },
 };
 const location=await openDataLocation({...f.options,fs});
 assert.equal(location.state().status,'ready');
 await location.selectExisting({directory:target});
 assert.equal(JSON.parse(await readFile(location.configFile)).pendingDirectory,target);
 const reopened=await openDataLocation({...f.options,fs});
 assert.equal(reopened.state().status,'ready');
 assert.equal(reopened.root,target);
 assert.deepEqual(JSON.parse(await readFile(location.configFile)),{schemaVersion:1,directory:target});
});

test('首次发布配置遇到其他进程先保存选择时保留该选择',async t=>{
 const {f,target}=await existingDirectory(t);
 const original=JSON.stringify({schemaVersion:1,directory:target});
 const configFile=join(f.options.env.LOCALAPPDATA,'LayerScene','data-location.json');
 let raced=false;
 const publish=async (method,from,to,...args)=>{
  if(to===configFile&&!raced){
   await writeFile(configFile,original,{flag:'wx'});
   raced=true;
  }
  return filesystem[method](from,to,...args);
 };
 const fs={...filesystem,link:publish.bind(null,'link'),copyFile:publish.bind(null,'copyFile')};
 const location=await openDataLocation({...f.options,fs});
 assert.equal(raced,true);
 assert.equal(location.state().status,'unavailable');
 assert.equal(await readFile(configFile,'utf8'),original);
 assert.equal((await openDataLocation(f.options)).root,target);
});

test('Windows 并发初始化时等候配置和工程标记解除短暂占用',async t=>{
 const f=await setup(t),privateDir=join(f.options.env.LOCALAPPDATA,'LayerScene');
 const config=join(privateDir,'data-location.json'),marker=join(privateDir,'projects','.layerscene-data.json');
 let created=false;
 const busy=new Set(['config-copy','config-verify','marker-read','config-open']);
 function once(key,syscall){
  if(busy.delete(key))throw Object.assign(new Error('sharing violation'),{code:'EBUSY',syscall});
 }
 const fs={...filesystem,
  async copyFile(from,to,flag){
   if(to===config)once('config-copy','copyfile');
   await filesystem.copyFile(from,to,flag);
   if(to===config)created=true;
  },
  async readFile(file,...args){
   if(file===config)once(created?'config-verify':'config-open','open');
   if(file===marker)once('marker-read','open');
   return readFile(file,...args);
  }
 };
 const location=await openDataLocation({...f.options,fs});
 assert.equal(location.state().status,'ready',location.state().message);
 assert.equal(busy.size,0);
 assert.deepEqual(JSON.parse(await readFile(config)),{schemaVersion:1,directory:location.root});
 assert.deepEqual(JSON.parse(await readFile(marker)),{schemaVersion:1});
});

test('工程位置持续被占用时有界退出并保留诊断，权限拒绝立即停止',async t=>{
 const f=await setup(t),location=await openDataLocation(f.options);
 const original=await readFile(location.configFile);
 for(const code of ['EBUSY','EACCES']){
  let reads=0;
  const fs={...filesystem,async readFile(path,...args){
   if(path!==location.configFile)return readFile(path,...args);
   reads++;
   throw Object.assign(new Error('private'),{code,syscall:'open'});
  }};
  const current=await openDataLocation({...f.options,fs});
  assert.equal(current.state().status,'unavailable');
  assert.deepEqual(current.state().diagnostic,{stage:'read-config',code,syscall:'open'});
  if(code==='EBUSY')assert.ok(reads>1&&reads<=7);
  else assert.equal(reads,1);
  assert.deepEqual(await readFile(location.configFile),original);
 }
});

test('并发首次启动复用同一默认工程目录，两个服务均可读取列表',async t=>{
 const f=await setup(t);
 const [a,b]=await Promise.all([f.start(),f.start()]);
 for(const current of [a,b]){
  const response=await current.request('/api/projects');
  assert.equal(response.status,200,await response.text());
  assert.equal(current.location.root,a.location.root);
 }
 assert.equal(JSON.parse(await readFile(a.location.configFile)).directory,a.location.root);
});

test('首次启动可完成空默认目录的初始化，保留未识别的非空目录和旧安装',async t=>{
 const f=await setup(t),root=join(f.options.env.LOCALAPPDATA,'LayerScene','projects');
 await mkdir(root,{recursive:true});
 const foreign=join(root,'保留.txt');
 await writeFile(foreign,'原文件');
 assert.equal((await f.start()).location.state().status,'unavailable');
 assert.deepEqual(await filesystem.readdir(root),['保留.txt']);
 await rm(foreign);
 const legacy=join(f.options.installationRoot,'.runtime','editor-projects');
 await mkdir(legacy,{recursive:true});
 assert.equal((await f.start()).location.state().status,'selection-required');
 await filesystem.rmdir(legacy);
 const first=await f.start();
 assert.equal((await first.request('/api/projects')).status,200);
 assert.equal((await first.request('/api/projects',{name:'首次创建',width:512,height:512})).status,201);
 const next=await f.start(),projects=await (await next.request('/api/projects')).json();
 assert.equal(projects[0].name,'首次创建');
});

test('启动时目录离线会结束读取提示，恢复后刷新列表重新核对原目录',async t=>{
 const f=await setup(t),first=await f.start(),offline=join(f.temporary,'离线');
 await first.request('/api/projects',{name:'原工程',width:512,height:512});
 const {root,configFile}=first.location,before=await readFile(configFile);
 await rename(root,offline);
 const missing=await f.start(),page=await openEditorPage({origin:missing.origin});
 t.after(()=>page.dispose());
 assert.match(page.$('#projects').textContent,/刷新列表/);
 assert.equal((await missing.request('/api/projects')).status,503);
 await assert.rejects(stat(root),{code:'ENOENT'});
 await rename(offline,root);
 await page.click('#refresh-list');
 assert.equal(page.$('#projects').children.length,1);
 assert.equal(page.$('#notice').hidden,true);
 assert.equal(missing.location.state().status,'ready');
 assert.deepEqual(await readFile(configFile),before);
});

test('首次使用的稳定本机位置跨工作目录与程序升级保留工程，显式启动配置优先',async t=>{
 const f=await setup(t),first=await f.start();
 const state=await(await first.request('/api/data-location')).json();
 assert.equal(state.source,'default');assert.equal(state.status,'ready');
 assert.equal(state.currentDirectory,join(f.temporary,'本机 用户','LayerScene','projects'));
 const p=await(await first.request('/api/projects',{name:'持续工程',width:512,height:512})).json();
 const next=await f.start({installationRoot:join(f.temporary,'升级 程序')});
 assert.deepEqual((await(await next.request('/api/projects')).json()).map(p=>p.name),['持续工程']);
 assert.equal(next.location.root,first.location.root);
 for(const cwd of [join(f.temporary,'启动 位置一'),join(f.temporary,'启动 位置二')]){
  await mkdir(cwd);
  const script=`import {openDataLocation} from ${JSON.stringify(new URL('../../src/editor/data-location.js',import.meta.url).href)};import {createEditorServer} from ${JSON.stringify(new URL('../../src/editor/server.js',import.meta.url).href)};const location=await openDataLocation(${JSON.stringify(f.options)});const server=createEditorServer({root:location.root,dataLocation:location});await new Promise(r=>server.listen(0,'127.0.0.1',r));try{const origin='http://127.0.0.1:'+server.address().port;const html=await(await fetch(origin)).text();const token=html.match(/name="editor-token" content="([^"]+)"/)[1];console.log(JSON.stringify(await(await fetch(origin+'/api/projects',{headers:{'X-LayerScene-Token':token}})).json()));}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}`;
  const child=await promisify(execFile)(process.execPath,['--input-type=module','-e',script],{cwd,windowsHide:true,timeout:20000});
  assert.deepEqual(JSON.parse(child.stdout).map(p=>p.name),['持续工程']);
 }
 const explicit=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:first.location.root}});
 const overridden=await(await explicit.request('/api/data-location')).json();
 assert.equal(overridden.source,'environment');assert.equal(overridden.canSelect,false);
 assert.equal((await explicit.request('/api/data-location/existing',{directory:first.location.root})).status,409);
 assert.equal((await(await next.request('/api/projects')).json())[0].id,p.id);
});

test('目录权限和配置保存失败均保持原配置与工程，设置显示失败后可以重试并返回',async t=>{
 const f=await setup(t),first=await f.start(),target=join(f.temporary,'只读 模拟目录');await mkdir(target);
 const old=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:target}});
 await old.request('/api/projects',{name:'原有字节',width:512,height:512});
 const before=await readFile(first.location.configFile,'utf8');let denied='write';
 const controlled=await f.start({fs:{...filesystem,
  async writeFile(path,...args){if(denied==='write'&&path.startsWith(target)&&path.includes('.layerscene-check-'))throw Object.assign(new Error('read only'),{code:'EACCES'});return filesystem.writeFile(path,...args);},
  async rename(from,to){if(denied==='save'&&to===first.location.configFile)throw Object.assign(new Error('config read only'),{code:'EACCES'});return filesystem.rename(from,to);},
 }});
 const page=await openEditorPage({origin:controlled.origin});t.after(()=>page.dispose());
 await page.click('#settings-button');page.$('#data-existing-directory').value=target;
 await page.click('#data-location-select');assert.match(page.$('#data-location-feedback').textContent,/权限/);
 assert.equal(await readFile(first.location.configFile,'utf8'),before);
 denied='save';await page.click('#data-location-select');assert.match(page.$('#data-location-feedback').textContent,/保存失败/);
 assert.equal(await readFile(first.location.configFile,'utf8'),before);
 assert.equal((await(await controlled.request('/api/data-location')).json()).pendingDirectory,null);
 assert.equal((await controlled.request('/api/data-location/existing',{directory:'relative/data'})).status,400);
 assert.equal((await controlled.request('/api/data-location/existing',{directory:join(f.temporary,'不存在')})).status,409);
 denied=null;await page.click('#data-location-select');assert.match(page.$('#data-location-feedback').textContent,/下次启动/);
 await page.click('#data-location-back');assert.equal(page.$('#data-location-settings').hidden,true);
 const next=await f.start();assert.deepEqual((await(await next.request('/api/projects')).json()).map(p=>p.name),['原有字节']);
});

test('首次检测到当前安装的历史目录时明确引导接入，保留历史原图并拒绝任意空目录',async t=>{
 const f=await setup(t),legacy=join(f.options.installationRoot,'.runtime','editor-projects');await mkdir(legacy,{recursive:true});
 const old=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:legacy}});
 const p=await(await old.request('/api/projects',{name:'升级前工程',width:512,height:512})).json();
 await mkdir(join(legacy,p.id,'assets'));await writeFile(join(legacy,p.id,'assets','原始 素材.png'),Buffer.from([1,2,3,4]));
 const first=await f.start(),page=await openEditorPage({origin:first.origin});t.after(()=>page.dispose());
 assert.equal((await(await first.request('/api/data-location')).json()).status,'selection-required');
 assert.equal((await first.request('/api/projects')).status,503);
 assert.equal((await first.request('/api/shared-project-import',{})).status,503);
 assert.equal(await stat(first.location.root).then(()=>true,()=>false),false);
 const empty=join(f.temporary,'空目录');await mkdir(empty);
 assert.equal((await first.request('/api/data-location/existing',{directory:empty})).status,409);
 await page.click('#settings-button');assert.match(page.$('#data-location-feedback').textContent,/既有工程目录/);
 page.$('#data-existing-directory').value=legacy;await page.click('#data-location-select');
 const next=await f.start();assert.equal((await(await next.request('/api/projects')).json())[0].name,'升级前工程');
 assert.deepEqual(await readFile(join(legacy,p.id,'assets','原始 素材.png')),Buffer.from([1,2,3,4]));
});

test('已退役工程的原连接单保留未知事实与失效凭据，明确接入该数据根并冷启动不受其阻塞',async t=>{
 const f=await setup(t),legacy=join(f.options.installationRoot,'.runtime','editor-projects');await mkdir(legacy,{recursive:true});
 const old=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:legacy},serverOptions:{bindingOptions:{privateDirectory:join(f.options.env.LOCALAPPDATA,'LayerScene'),openClient:async()=>({status:'opened'})}}});
 const p=await(await old.request('/api/projects',{name:'待退役工程',width:160,height:96})).json();
 const begun=await old.request(`/api/projects/${p.id}/manual-binding/begin`,{confirmed:true});assert.equal(begun.status,200);
 const orderId=(await begun.json()).operation.id,orderPath=join(old.location.privateDirectory,'.connection-orders',orderId+'.json'),orderBytes=await readFile(orderPath),order=JSON.parse(orderBytes);
 const hostPath=join(legacy,'.host-operations','retired-host-operation.json');await mkdir(join(legacy,'.host-operations'),{recursive:true});
 const hostBytes=Buffer.from(JSON.stringify({kind:'threads.create',operationId:'retired-host-operation',workspaceId:p.id,projectId:'codex-project-separate-from-workspace',state:'prepared',delivery:{status:'queued'},initialization:{projectFile:join(legacy,p.id,'project.json')}}));await writeFile(hostPath,hostBytes);
 assert.equal(order.state,'awaiting-return');old.server.closeAllConnections();await new Promise(r=>old.server.close(r));
 const first=await f.start();assert.equal(first.location.state().status,'selection-required');
 assert.equal((await first.request('/api/data-location/existing',{directory:legacy})).status,409,'在途连接单仍属于可操作工程时须先核对');
 const offline=new ProjectService(legacy),plan=await offline.previewProjectRetirement(p.id);
 await offline.retireProject(p.id,{...plan,confirmed:true,deleteBackups:true,operationId:'retire-data-location-fixture'});
 const fresh=await offline.create({name:'当前工程',width:160,height:96});await offline.addText(fresh.id,{content:'继续创作'});await offline.save(fresh.id);
 const receiptPath=join(legacy,'.purged-projects',p.id+'.json'),receipt=JSON.parse(await readFile(receiptPath,'utf8'));
 for(const invalid of [{...receipt,retired:false},{...receipt,state:'removing'},{...receipt,id:fresh.id}]){
  await writeFile(receiptPath,JSON.stringify(invalid));
  assert.equal((await first.request('/api/data-location/existing',{directory:legacy})).status,409,'只有同根完整退役回执可解除原连接单占用');
 }
 await writeFile(receiptPath,JSON.stringify(receipt));
 const otherWorkspace={...JSON.parse(hostBytes),workspaceId:fresh.id,projectId:p.id,initialization:{projectFile:join(legacy,fresh.id,'project.json')}};
 await writeFile(hostPath,JSON.stringify(otherWorkspace));assert.equal((await first.request('/api/data-location/existing',{directory:legacy})).status,409,'Codex projectId相同不能替代实际workspace归属');await writeFile(hostPath,hostBytes);
 const privateHostPath=join(old.location.privateDirectory,'.host-operations','retired-private-host-operation.json');await mkdir(join(old.location.privateDirectory,'.host-operations'),{recursive:true});await writeFile(privateHostPath,hostBytes);
 const selected=await first.request('/api/data-location/existing',{directory:legacy});assert.equal(selected.status,200,await selected.text());
 const next=await f.start();assert.equal(next.location.root,await realpath(legacy));assert.equal(next.location.state().status,'ready');
 const reopened=await(await next.request(`/api/projects/${fresh.id}/open`,{})).json();assert.equal(reopened.pages[0].instances[0].content,'继续创作');
 assert.deepEqual(await readFile(orderPath),orderBytes,'不伪造旧连接单状态或变更凭据');
 assert.deepEqual(await readFile(hostPath),hostBytes,'旧宿主操作按workspaceId归属核对，不改写prepared事实');
 assert.deepEqual(await readFile(privateHostPath),hostBytes,'私有宿主记录必须有匹配原工程文件位置，且保留原字节');
 const late=await fetch(next.origin+'/api/manual-binding/'+orderId+'/result',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+order.callbackToken},body:JSON.stringify({projectId:p.id,operationId:order.id,digest:order.digest,proof:{}})});
 assert.equal(late.status,409);assert.match((await late.json()).error,/永久删除/);
 assert.deepEqual(await readFile(orderPath),orderBytes);
});

test('未保存编辑和未打开工程的未知请求阻止选择，选择后新出现的未决原回写阻止冷启动切换',async t=>{
 const f=await setup(t),first=await f.start(),target=join(f.temporary,'目标 项目');await mkdir(target);
 const old=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:target}});
 await old.request('/api/projects',{name:'目标工程',width:512,height:512});
 const p=await(await first.request('/api/projects',{name:'当前工程',width:512,height:512})).json();
 const page=await openEditorPage({origin:first.origin,projectId:p.id});t.after(()=>page.dispose());
 await page.click('#add-text');await page.click('#settings-button');page.$('#data-existing-directory').value=target;
 await page.click('#data-location-select');assert.match(page.$('#data-location-feedback').textContent,/未保存/);
 assert.equal((await first.request('/api/data-location/existing',{directory:target})).status,409);
 await page.click('#data-location-back');await page.click('#save-button');
 const disk=JSON.parse(await readFile(join(first.location.root,p.id,'project.json'),'utf8'));
 disk.visualDrafts={requests:[{requestId:'original-unknown',status:'unknown'}]};await writeFile(join(first.location.root,p.id,'project.json'),JSON.stringify(disk));
 const unopened=await f.start();
 assert.equal((await unopened.request('/api/data-location/existing',{directory:target})).status,409);
 disk.visualDrafts.requests[0].status='completed';await writeFile(join(first.location.root,p.id,'project.json'),JSON.stringify(disk));
 assert.equal((await unopened.request('/api/data-location/existing',{directory:target})).status,200);
 const privateRequests=join(first.location.root,'.routed-requests','editing');await mkdir(privateRequests,{recursive:true});
 await writeFile(join(privateRequests,'original.json'),JSON.stringify({record:{requestId:'late-original',status:'unknown',pendingReturn:{event:{status:'completed'}}}}));
 const blocked=await f.start();
 assert.equal(blocked.location.root,first.location.root);
 assert.match((await(await blocked.request('/api/data-location')).json()).message,/未切换/);
 assert.deepEqual((await(await blocked.request('/api/projects')).json()).map(p=>p.id),[p.id]);
});

test('原根只读仍核对未打开工程的未知请求，直接选择和冷启动均保留原请求位置',async t=>{
 const f=await setup(t),first=await f.start(),target=join(f.temporary,'安全目标');await mkdir(target);
 const old=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:target}});await old.request('/api/projects',{name:'目标工程',width:512,height:512});
 const p=await(await first.request('/api/projects',{name:'原请求工程',width:512,height:512})).json(),file=join(first.location.root,p.id,'project.json');
 const configuration=await readFile(first.location.configFile,'utf8'),disk=JSON.parse(await readFile(file,'utf8'));
 disk.visualDrafts={requests:[{requestId:'readonly-original',status:'unknown'}]};await writeFile(file,JSON.stringify(disk));
 const readonly={...filesystem,async writeFile(path,...args){if(path.startsWith(first.location.root)&&path.includes('.layerscene-check-'))throw Object.assign(new Error('source readonly'),{code:'EACCES'});return filesystem.writeFile(path,...args);}};
 const source=await f.start({fs:readonly});assert.equal(source.location.state().status,'unavailable');
 const page=await openEditorPage({origin:source.origin});t.after(()=>page.dispose());await page.click('#settings-button');page.$('#data-existing-directory').value=target;await page.click('#data-location-select');
 assert.match(page.$('#data-location-feedback').textContent,/原请求|任务/);assert.equal(await readFile(first.location.configFile,'utf8'),configuration);
 await page.click('#data-location-back');assert.equal(page.$('#data-location-settings').hidden,true);
 disk.visualDrafts.requests[0].status='completed';await writeFile(file,JSON.stringify(disk));
 assert.equal((await source.request('/api/data-location/existing',{directory:target})).status,200);
 const pendingConfiguration=await readFile(first.location.configFile,'utf8');disk.visualDrafts.requests[0].status='unknown';await writeFile(file,JSON.stringify(disk));
 const reopened=await f.start({fs:readonly}),state=(await reopened.request('/api/data-location')).json();
 assert.equal(reopened.location.root,first.location.root);assert.match((await state).message,/未切换.*原请求/);assert.equal(await readFile(first.location.configFile,'utf8'),pendingConfiguration);
 assert.equal(JSON.parse(await readFile(file,'utf8')).visualDrafts.requests[0].requestId,'readonly-original');
});

test('只读源的私有未决操作与不可核对的源分别阻止选择和冷启动，原配置保持',async t=>{
 const f=await setup(t),first=await f.start(),target=join(f.temporary,'既有目标');await mkdir(target);
 const old=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:target}});await old.request('/api/projects',{name:'目标',width:512,height:512});
 assert.equal((await first.request('/api/data-location/existing',{directory:target})).status,200);
 const pending=await readFile(first.location.configFile,'utf8'),records=join(first.location.privateDirectory,'.host-operations');await mkdir(records,{recursive:true});
 const original=join(records,'private-original.json');await writeFile(original,JSON.stringify({record:{operationId:'private-original',status:'unknown',pendingReturn:{status:'completed'}}}));
 let unreadable=false;
 const fs={...filesystem,
  async writeFile(path,...args){if(path.startsWith(first.location.root)&&path.includes('.layerscene-check-'))throw Object.assign(new Error('source readonly'),{code:'EACCES'});return filesystem.writeFile(path,...args);},
  async readdir(path,...args){if(unreadable&&path===first.location.root)throw Object.assign(new Error('source unreadable'),{code:'EACCES'});return filesystem.readdir(path,...args);},
 };
 const privateBlocked=await f.start({fs});assert.equal(privateBlocked.location.root,first.location.root);assert.match(privateBlocked.location.state().message,/未切换.*原操作/);
 assert.equal((await privateBlocked.request('/api/data-location/existing',{directory:target})).status,409);assert.equal(await readFile(first.location.configFile,'utf8'),pending);
 await writeFile(original,JSON.stringify({record:{operationId:'private-original',status:'completed'}}));unreadable=true;
 const unreadableSource=await f.start({fs});assert.equal(unreadableSource.location.root,first.location.root);assert.match(unreadableSource.location.state().message,/未切换/);
 assert.equal((await unreadableSource.request('/api/data-location/existing',{directory:target})).status,409);assert.equal(await readFile(first.location.configFile,'utf8'),pending);
 assert.equal(JSON.parse(await readFile(original,'utf8')).record.operationId,'private-original');
});

test('源根缺失时另一标签选择目录仍保护已加载工程的未保存修改',async t=>{
 const f=await setup(t),first=await f.start(),target=join(f.temporary,'恢复目标');await mkdir(target);
 const other=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:target}});await other.request('/api/projects',{name:'目标工程',width:512,height:512});
 const p=await(await first.request('/api/projects',{name:'已加载工程',width:512,height:512})).json();
 const page=await openEditorPage({origin:first.origin,projectId:p.id});t.after(()=>page.dispose());await page.click('#add-text');
 assert.equal((await(await first.request(`/api/projects/${p.id}`)).json()).editorDirty,true);
 const configuration=await readFile(first.location.configFile,'utf8'),retained=join(f.temporary,'暂存原根');await rename(first.location.root,retained);
 const selected=await first.request('/api/data-location/existing',{directory:target});assert.equal(selected.status,409);
 assert.equal(await readFile(first.location.configFile,'utf8'),configuration);assert.equal(first.location.state().pendingDirectory,null);
 await rename(retained,first.location.root);const current=await(await first.request(`/api/projects/${p.id}`)).json();
 assert.equal(current.editorDirty,true);assert.equal(current.pages[0].instances.length,1);assert.equal(current.id,p.id);
});

for(const missing of ['源根','工程子目录'])for(const state of ['未知请求','已保存工程','未保存修改']){
 if(missing==='源根'&&state==='未保存修改')continue;
 test(`${missing}缺失时目录选择保护已加载的${state}，恢复盘副本前不发布待启用位置`,async t=>{
  const f=await setup(t),first=await f.start(),target=join(f.temporary,'既有目标');await mkdir(target);
  const other=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:target}});await other.request('/api/projects',{name:'目标',width:512,height:512});
  const p=await(await first.request('/api/projects',{name:'内存原工程',width:512,height:512})).json(),projectDirectory=join(first.location.root,p.id),file=join(projectDirectory,'project.json');
  if(state==='未知请求'){
   const disk=JSON.parse(await readFile(file,'utf8'));disk.visualDrafts={requests:[{requestId:'cached-original',status:'unknown'}]};await writeFile(file,JSON.stringify(disk));
   assert.equal((await first.request(`/api/projects/${p.id}/open`,{})).status,200);
  }
  if(state==='未保存修改')assert.equal((await first.request(`/api/projects/${p.id}/text`,{content:'待保存文字'})).status,200);
  const currentBefore=await(await first.request(`/api/projects/${p.id}`)).json(),configuration=await readFile(first.location.configFile,'utf8');
  const original=missing==='源根'?first.location.root:projectDirectory,retained=join(f.temporary,'暂存盘副本');await rename(original,retained);
  const response=await first.request('/api/data-location/existing',{directory:target});assert.equal(response.status,409);
  assert.match((await response.json()).error,state==='未知请求'?/原请求/:/已加载工程.*缺失/);
  assert.equal(first.location.state().pendingDirectory,null);assert.equal(await readFile(first.location.configFile,'utf8'),configuration);
  await rename(retained,original);const after=await(await first.request(`/api/projects/${p.id}`)).json();assert.deepEqual(after,currentBefore);
 });
}

test('未加载工程的缺失源根可以明确选择既有目录并在冷重开后恢复',async t=>{
 const f=await setup(t),first=await f.start(),target=join(f.temporary,'合法恢复目标');await mkdir(target);
 const other=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:target}}),p=await(await other.request('/api/projects',{name:'待恢复工程',width:512,height:512})).json();
 await rename(first.location.root,join(f.temporary,'原空目录'));
 assert.equal((await first.request('/api/data-location/existing',{directory:target})).status,200);
 const reopened=await f.start();assert.equal(reopened.location.root,target);assert.equal(reopened.location.state().pendingDirectory,null);
 assert.deepEqual((await(await reopened.request('/api/projects')).json()).map(project=>project.id),[p.id]);
});

test('设置可从首页进入，接入中文空格既有目录仅待重启生效，返回后仍使用原工程',async t=>{
 const f=await setup(t),first=await f.start(),target=join(f.temporary,'既有 工程');await mkdir(target);
 const old=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:target}});
 const targetProject=await(await old.request('/api/projects',{name:'旧有项目',width:512,height:512})).json();
 const active=await(await first.request('/api/projects',{name:'当前项目',width:512,height:512})).json();
 const page=await openEditorPage({origin:first.origin});t.after(()=>page.dispose());
 assert.equal(page.$('#settings-button').disabled,false);
 await page.click('#settings-button');assert.equal(page.$('#data-location-settings').hidden,false);
 assert.equal(page.$('#data-current-directory').textContent,first.location.root);
 page.$('#data-existing-directory').value=target;
 await page.click('#data-location-select');
 assert.match(page.$('#data-location-feedback').textContent,/下次启动/);
 assert.equal(page.$('#data-current-directory').textContent,first.location.root);
 assert.equal(page.$('#data-pending-directory').textContent,target);
 await page.click('#data-location-back');assert.equal(page.$('#data-location-settings').hidden,true);
 assert.deepEqual((await(await first.request('/api/projects')).json()).map(p=>p.id),[active.id]);
 const reopened=await f.start({installationRoot:join(f.temporary,'程序 二')});
 assert.deepEqual((await(await reopened.request('/api/projects')).json()).map(p=>p.id),[targetProject.id]);
 assert.equal((await(await reopened.request('/api/data-location')).json()).pendingDirectory,null);
});

test('设置对话框打开后接收焦点，键盘在框内循环，Escape恢复入口与背景原交互状态',async t=>{
 const f=await setup(t),first=await f.start(),page=await openEditorPage({origin:first.origin,nativeFocus:true});t.after(()=>page.dispose());
 const header=page.document.querySelector('header'),home=page.$('#home'),editor=page.$('#editor');
 header.inert=false;home.inert=true;editor.inert=false;
 await page.click('#settings-button');
 assert.equal(page.document.activeElement?.id,'data-existing-directory');
 assert.equal(header.inert,true);assert.equal(home.inert,true);assert.equal(editor.inert,true);
 const dialog=page.$('#data-location-settings');
 const key=(key,shiftKey=false)=>{let prevented=false;dialog.onkeydown({key,shiftKey,preventDefault(){prevented=true;},stopPropagation(){}});assert.equal(prevented,true);};
 key('Tab');assert.equal(page.document.activeElement?.id,'data-location-select');
 key('Tab');assert.equal(page.document.activeElement?.id,'data-migration-directory');
 key('Tab');assert.equal(page.document.activeElement?.id,'data-migration-inspect');
 key('Tab');assert.equal(page.document.activeElement?.id,'data-migration-check');
 key('Tab');assert.equal(page.document.activeElement?.id,'data-location-back');
 key('Tab');assert.equal(page.document.activeElement?.id,'data-existing-directory');
 key('Tab',true);assert.equal(page.document.activeElement?.id,'data-location-back');
 key('Escape');
 assert.equal(dialog.hidden,true);assert.equal(page.document.activeElement?.id,'settings-button');
 assert.equal(header.inert,false);assert.equal(home.inert,true);assert.equal(editor.inert,false);
});

test('启动设置固定目录时焦点直接进入返回按钮，单一可用控件仍约束Tab并准确说明',async t=>{
 const f=await setup(t),first=await f.start();
 const explicit=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:first.location.root}});
 const page=await openEditorPage({origin:explicit.origin,nativeFocus:true});t.after(()=>page.dispose());
 await page.click('#settings-button');
 assert.equal(page.$('#data-existing-directory').disabled,true);
 assert.equal(page.document.activeElement?.id,'data-location-back');
 assert.equal(page.$('#data-location-feedback').textContent,'当前目录由启动设置指定，不能在此修改；调整启动设置后重新启动。');
 for(const shiftKey of [false,true]){
  page.$('#data-location-settings').onkeydown({key:'Tab',shiftKey,preventDefault(){},stopPropagation(){}});
  assert.equal(page.document.activeElement?.id,'data-location-back');
 }
 page.$('#data-location-settings').onkeydown({key:'Escape',preventDefault(){},stopPropagation(){}});
 assert.equal(page.document.activeElement?.id,'settings-button');assert.equal(page.$('#data-location-settings').hidden,true);
 await page.click('#settings-button');await page.click('#data-location-back');
 assert.equal(page.document.activeElement?.id,'settings-button');
});

test('保存数据位置等待期间焦点保留在对话框可用控件，返回后恢复设置入口',async t=>{
 const f=await setup(t),first=await f.start(),target=join(f.temporary,'焦点 验证');await mkdir(target);
 const old=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:target}});await old.request('/api/projects',{name:'既有工程',width:512,height:512});
 const page=await openEditorPage({origin:first.origin,nativeFocus:true});t.after(()=>page.dispose());
 await page.click('#settings-button');page.$('#data-existing-directory').value=target;
 const gate=page.delayNextResponse({path:'/api/data-location/existing',method:'POST'}),saving=page.click('#data-location-select');await gate.arrived;
 try{assert.equal(page.document.activeElement?.id,'data-location-back');assert.equal(page.$('#data-location-select').disabled,true);}
 finally{gate.release();await saving;}
 assert.equal(page.document.activeElement?.id,'data-location-back');
 await page.click('#data-location-back');assert.equal(page.document.activeElement?.id,'settings-button');
});

test('已配置目录缺失或结构损坏时保留配置、明确失败，设置仍可恢复到正确既有目录',async t=>{
 const f=await setup(t),first=await f.start();
 const originalConfig=await readFile(first.location.configFile,'utf8');
 await rm(first.location.root,{recursive:true,force:true});
 assert.equal((await first.request('/api/projects')).status,503);
 assert.equal((await first.request('/api/shared-project-import',{})).status,503);
 assert.equal(await stat(first.location.root).then(()=>true,()=>false),false);
 const missing=await f.start(),page=await openEditorPage({origin:missing.origin});t.after(()=>page.dispose());
 assert.equal((await missing.request('/api/projects')).status,503);
 assert.equal(await readFile(first.location.configFile,'utf8'),originalConfig);
 await page.click('#settings-button');assert.match(page.$('#data-location-feedback').textContent,/不可用/);
 const correct=join(f.temporary,'保留 旧工程');await mkdir(correct);
 const old=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:correct}});
 await old.request('/api/projects',{name:'待恢复项目',width:512,height:512});
 page.$('#data-existing-directory').value=correct;await page.click('#data-location-select');
 const restored=await f.start();assert.deepEqual((await(await restored.request('/api/projects')).json()).map(p=>p.name),['待恢复项目']);
 const p=(await(await restored.request('/api/projects')).json())[0];
 const originalProject=await readFile(join(correct,p.id,'project.json'),'utf8');
 await writeFile(join(correct,p.id,'project.json'),'{broken');
 const corrupt=await f.start();assert.equal((await corrupt.request('/api/projects')).status,503);
 const invalidConfig=JSON.stringify({schemaVersion:1,directory:123});await writeFile(first.location.configFile,invalidConfig);
 const badConfig=await f.start();assert.equal((await badConfig.request('/api/projects')).status,503);
 assert.equal(await readFile(first.location.configFile,'utf8'),invalidConfig);
 await writeFile(join(correct,p.id,'project.json'),originalProject);
 const override=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:correct}});
 assert.equal((await override.request('/api/projects')).status,200);
 assert.equal(await readFile(first.location.configFile,'utf8'),invalidConfig);
 assert.equal((await badConfig.request('/api/data-location/existing',{directory:correct})).status,200);
 const recovered=await f.start();assert.deepEqual((await(await recovered.request('/api/projects')).json()).map(p=>p.name),['待恢复项目']);
});

test('既有稳定用户数据先于安装目录的历史候选，配置丢失仍显示原工程',async t=>{
 const f=await setup(t),first=await f.start();
 await first.request('/api/projects',{name:'本机工程',width:512,height:512});
 await rm(first.location.configFile);
 await mkdir(join(f.options.installationRoot,'.runtime','editor-projects'),{recursive:true});
 const restarted=await f.start();
 assert.equal((await(await restarted.request('/api/data-location')).json()).status,'ready');
 assert.deepEqual((await(await restarted.request('/api/projects')).json()).map(p=>p.name),['本机工程']);
});

test('已配置目录重开后失去写权限时明确提示，保留原配置且设置仍可返回',async t=>{
 const f=await setup(t),first=await f.start();
 const configuration=await readFile(first.location.configFile,'utf8');
 const readonly=await f.start({fs:{...filesystem,async writeFile(path,...args){if(path.startsWith(first.location.root))throw Object.assign(new Error('denied'),{code:'EACCES'});return filesystem.writeFile(path,...args);}}});
 const state=await(await readonly.request('/api/data-location')).json();
 assert.equal(state.status,'unavailable');assert.match(state.message,/权限/);
 assert.equal(await readFile(first.location.configFile,'utf8'),configuration);
 const page=await openEditorPage({origin:readonly.origin});t.after(()=>page.dispose());
 await page.click('#settings-button');assert.match(page.$('#data-location-feedback').textContent,/权限/);
 await page.click('#data-location-back');assert.equal(page.$('#data-location-settings').hidden,true);
});

test('原服务端口仍占用时重复正常启动不提前提交待启用目录',async t=>{
 const f=await setup(t),first=await f.start(),target=join(f.temporary,'下次 数据');await mkdir(target);
 const old=await f.start({env:{...f.options.env,LAYERSCENE_EDITOR_ROOT:target}});await old.request('/api/projects',{name:'下次工程',width:512,height:512});
 assert.equal((await first.request('/api/data-location/existing',{directory:target})).status,200);
 const pending=await readFile(first.location.configFile,'utf8');
 await assert.rejects(promisify(execFile)(process.execPath,[fileURLToPath(new URL('../../src/editor/start.js',import.meta.url))],{
  cwd:f.temporary,windowsHide:true,timeout:10000,
  env:{...process.env,...f.options.env,LAYERSCENE_EDITOR_ROOT:'',LAYERSCENE_EDITOR_PORT:String(first.server.address().port)},
 }),error=>{assert.match(error.stderr,/已被占用/);return true;});
 assert.equal(await readFile(first.location.configFile,'utf8'),pending);
 assert.equal(first.location.root,JSON.parse(pending).directory);
});

test('显式目录重开保留同一管理原操作；本机配置接入其他目录仍只读取当前用户管理身份',async t=>{
 const f=await setup(t),target=join(f.temporary,'来源 用户目录');await mkdir(target);
 const envelopes=[],serverOptions={codex:{routing:true,verifyAvailability:async({binding,connectionGeneration})=>({...binding,status:'available',connectionGeneration,checkedAt:new Date().toISOString()}),checkCapabilities:async()=>Object.fromEntries(['identity','messageDelivery','fileAccess','callback'].map(k=>[k,{status:'verified',evidence:'受控管理边界'}])),transport:{async submit(value){envelopes.push(value);return {receipt:'controlled'};}}}};
 const env={...f.options.env,LAYERSCENE_EDITOR_ROOT:target},legacy=await f.start({env,serverOptions});
 const sourceProject=await(await legacy.request('/api/projects',{name:'来源工程',width:512,height:512})).json();await managed(legacy,sourceProject);
 await legacy.request('/api/host/projects',{operationId:'source-original',workspaceId:sourceProject.id});
 const e=envelopes.at(-1),headers={Authorization:'Bearer '+e.management.token};
 const claim=await(await legacy.request(e.management.url+'/claim',{inputDigest:e.management.inputDigest},headers)).json();
 const reopened=await f.start({env,serverOptions});
 assert.equal((await(await reopened.request('/api/host/operations/source-original')).json()).operation.operationId,'source-original');
 assert.equal((await reopened.request(e.management.url+'/result',{claimId:claim.claimId,inputDigest:e.management.inputDigest,status:'completed',result:{projects:[{projectId:'foreign-project',hostId:'foreign-host',projectKind:'local',label:'来源项目',path:target}]}},headers)).status,200);
 const local=await f.start({serverOptions}),localProject=await(await local.request('/api/projects',{name:'本机工程',width:512,height:512})).json();await managed(local,localProject);
 assert.deepEqual((await(await local.request('/api/host/projects')).json()).projects,[]);
 await local.request('/api/host/projects',{operationId:'local-original',workspaceId:localProject.id});
 assert.equal((await local.request('/api/data-location/existing',{directory:target})).status,409);
 const current=envelopes.at(-1),auth={Authorization:'Bearer '+current.management.token};
 const c=await(await local.request(current.management.url+'/claim',{inputDigest:current.management.inputDigest},auth)).json();
 await local.request(current.management.url+'/result',{claimId:c.claimId,inputDigest:current.management.inputDigest,status:'completed',result:{projects:[{projectId:'mine',hostId:'mine',projectKind:'local',label:'本机项目',path:local.location.root}]}},auth);
 assert.equal((await local.request('/api/data-location/existing',{directory:target})).status,200);
 const switched=await f.start({serverOptions});
 await switched.request(`/api/projects/${sourceProject.id}/open`,{});assert.deepEqual((await(await switched.request('/api/host/projects?workspaceId='+sourceProject.id)).json()).projects,[]);assert.equal((await(await switched.request('/api/host/operations/local-original')).json()).operation.operationId,'local-original');
 assert.equal(envelopes.length,2);
});

test('已配置目录的进程写入被拒绝时，503 保留阶段、系统调用与错误码，刷新按当前权限重检',async t=>{
 const f=await setup(t),first=await f.start();
 const config=await readFile(first.location.configFile,'utf8');
 let deny=true;
 const failed=await f.start({fs:{...filesystem,async writeFile(path,...args){
  if(deny&&path.startsWith(first.location.root))throw Object.assign(new Error('private path '+path),{code:'EACCES',syscall:'open'});
  return filesystem.writeFile(path,...args);
 }}});
 const response=await failed.request('/api/projects');
 assert.equal(response.status,503);
 const state=await(await failed.request('/api/data-location')).json();
 assert.equal(state.status,'unavailable');
 assert.equal(state.source,'configuration');
 assert.deepEqual(state.diagnostic,{stage:'test-write',syscall:'open',code:'EACCES'});
 assert.match(state.message,/写入/);
 assert.doesNotMatch(state.message,/private path/);
 assert.equal(await readFile(first.location.configFile,'utf8'),config);
 deny=false;
 assert.equal((await failed.request('/api/projects?retry=1')).status,200);
 const recovered=await(await failed.request('/api/data-location')).json();
 assert.equal(recovered.status,'ready');
 assert.equal(recovered.diagnostic,null);
 assert.equal(await readFile(first.location.configFile,'utf8'),config);
});

test('写入探针部分失败时清理本次文件，保留同名文件并限制诊断字段',async t=>{
 const f=await setup(t),first=await f.start();
 for(const scenario of ['partial','conflict','untrusted']){
  let probe;
  const fs={...filesystem,async writeFile(path,...args){
   if(!path.includes('.layerscene-check-'))return filesystem.writeFile(path,...args);
   probe=path;
   if(scenario==='partial'){
    await filesystem.writeFile(path,'L',{flag:'wx'});
    throw Object.assign(Error('disk'),{code:'ENOSPC',syscall:'write'});
   }
   if(scenario==='conflict'){
    await filesystem.writeFile(path,'原文件',{flag:'wx'});
    return filesystem.writeFile(path,...args);
   }
   throw Object.assign(Error('do not leak'),{code:'EUSER_NAME_SECRET',syscall:'private-user-name'});
  }};
  const location=await openDataLocation({privateDirectory:first.location.privateDirectory,env:{},fs});
  const {status,diagnostic}=location.state();
  assert.equal(status,'unavailable');
  if(scenario==='partial'){
   assert.deepEqual(diagnostic,{stage:'test-write',code:'ENOSPC',syscall:'write'});
   await assert.rejects(stat(probe),{code:'ENOENT'});
  }else if(scenario==='conflict')assert.equal(await readFile(probe,'utf8'),'原文件');
  else assert.deepEqual(diagnostic,{stage:'test-write',code:'INVALID_DATA',syscall:null});
 }
});
test('损坏的工程标记诊断保留解析阶段和失败种类，原内容保持不变',async t=>{
 const f=await setup(t),first=await f.start();
 const marker=join(first.location.root,'.layerscene-data.json');
 await writeFile(marker,'{');
 const state=(await openDataLocation({privateDirectory:first.location.privateDirectory,env:{}})).state();
 assert.equal(state.status,'unavailable');
 assert.deepEqual(state.diagnostic,{stage:'read-marker',syscall:null,code:'INVALID_JSON'});
 assert.equal(await readFile(marker,'utf8'),'{');
});

test('首次配置发布后的同一进程不会在目录失联时重建空工程库',async t=>{
 const f=await setup(t),first=await f.start(),moved=join(f.temporary,'已离线');
 const project=await (await first.request('/api/projects',{name:'保留工程',width:512,height:512})).json();
 const {root,configFile}=first.location,before=await readFile(configFile);
 await rename(root,moved);
 assert.equal((await first.request('/api/projects')).status,503);
 for(let i=0;i<2;i++)assert.equal((await first.request('/api/projects?retry=1')).status,503);
 await assert.rejects(stat(root),{code:'ENOENT'});
 assert.deepEqual(await readFile(configFile),before);
 await rename(moved,root);
 assert.equal((await(await first.request('/api/projects?retry=1')).json())[0].id,project.id);
});
test('启用既有位置成功后按实际位置更新归属，失败时保留原目录并诊断目标',async t=>{
 const f=await setup(t),first=await f.start(),other=join(f.temporary,'共用目录');
 const {root,configFile}=first.location;
 const identity={role:'windows-user',allowed:true,privateOwner:'current',projectOwner:'current'};
 const config=JSON.stringify({schemaVersion:1,directory:root,pendingDirectory:other});
 await writeFile(configFile,config);
 const inspectProjectOwner=async directory=>directory===other?'other':'current';
 const offline=await f.start({identity,inspectProjectOwner});
 assert.equal(offline.location.root,root);
 assert.equal(offline.location.state().identity.projectOwner,'current');
 assert.deepEqual(offline.location.state().diagnostic,{stage:'resolve',syscall:'realpath',code:'ENOENT'});
 assert.equal(await readFile(configFile,'utf8'),config);
 await mkdir(other);
 await writeFile(join(other,'.layerscene-data.json'),'{"schemaVersion":1}');
 for(const [syscall,code] of [['rename','EACCES'],['rename','ENOSPC']]){
  const fs={...filesystem,async rename(from,to){
   if(to===configFile)throw Object.assign(new Error('私有调试信息'),{syscall,code});
   return filesystem.rename(from,to);
  }};
  const denied=await f.start({identity,inspectProjectOwner,fs});
  assert.equal(denied.location.root,root);
  assert.deepEqual(denied.location.state().diagnostic,{stage:'publish',syscall,code});
  assert.match(denied.location.state().message,new RegExp(code));
  assert.doesNotMatch(denied.location.state().message,/私有调试信息/);
  assert.equal(await readFile(configFile,'utf8'),config);
 }
 const selected=await f.start({identity,inspectProjectOwner});
 assert.equal(selected.location.root,other);
 assert.equal(selected.location.state().identity.projectOwner,'other');
 assert.equal(selected.location.state().diagnostic,null);
});
