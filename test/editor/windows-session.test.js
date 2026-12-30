import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {startTestServer} from '../../test-support/test-server.js';
import {openDataLocation} from '../../src/editor/data-location.js';
import {createEditorServer} from '../../src/editor/server.js';

async function directory(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'叠境 登录用户 ')));
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
 return root;
}
test('运行账号与安装用户分开核对，已知沙箱账号不依赖继承的用户名或目录',async t=>{
 const {inspectWindowsSession}=await import('../../plugins/layerscene/windows-session.mjs');
 const root=await directory(t);
 const facts={sid:'S-1-5-21-0000-1111-2222-1002',privateOwner:'current',projectOwner:'other',profileMatches:true,interactive:true};
 let probes=0;
 const check=(username='本机 用户',overrides={})=>inspectWindowsSession(root,{username,readIdentity:async()=>{probes++;return {...facts,...overrides};}});
 for(const name of ['CodexSandboxOffline','codexsandboxonline','MACHINE\\CodexSandboxOffline']){
  const state=await check(name);
  assert.equal(state.role,'codex-sandbox');assert.equal(state.allowed,false);
 }
 assert.equal(probes,0);
 const initial=await check();
 assert.equal(initial.role,'windows-user');assert.equal(initial.allowed,true);
 assert.equal(initial.projectOwner,'other');
 assert.doesNotMatch(JSON.stringify(initial),/本机 用户|S-1-5|用户名|2222/);
 await writeFile(join(root,'windows-session.json'),JSON.stringify({schemaVersion:1,owner:'a'.repeat(64)}));
 assert.equal((await check()).role,'identity-mismatch');
 assert.equal((await check()).allowed,false);
 assert.equal((await check('用户',{sid:'S-1-5-18'})).allowed,false);
 for(const value of ['null','false','0','[]','{}','{']){
  await writeFile(join(root,'windows-session.json'),value);
  assert.equal((await check()).allowed,false,value);
 }
});


test('身份冲突仅允许脱敏反馈下载，禁止目录写入、升级和打开系统窗口',async t=>{
 const dir=await directory(t),identity={role:'identity-mismatch',allowed:false};
 const privateDirectory=join(dir,'原用户');
 await mkdir(privateDirectory);
 const state=await openDataLocation({identity,privateDirectory,env:{},platform:'win32'});
 const calls=[];
 const {origin,server}=await startTestServer(()=>createEditorServer({root:state.root,dataLocation:state,
  openDirectory:async()=>calls.push('open'),feedbackOptions:{chooseDirectory:async()=>calls.push('choose')}}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const page=await fetch(origin);
 assert.equal(page.headers.get('X-LayerScene-Data'),'unavailable');
 assert.equal(page.headers.get('X-LayerScene-Account'),'identity-mismatch');
 const token=(await page.text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const api=(path,body)=>fetch(origin+'/api/'+path,{headers:{'X-LayerScene-Token':token},
  method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
 const location=await (await api('data-location')).json();
 assert.equal(location.canSelect,false);
 assert.equal(location.diagnostic.code,'EDITOR_IDENTITY');
 assert.match(location.message,/登录用户/);
 assert.match(location.message,/原账号/);
 for(const [p,body] of [['projects'],['projects?retry=1'],['projects',{name:'test'}],['data-location/existing',{directory:dir}],
  ['feedback/export',{destination:'local'}],['feedback/open',{}],['updates/preview',{}]]){
  assert.equal((await api(p,body)).status,503,p);
 }
 const env=await (await api('feedback/environment')).json();
 assert.equal(env.dataLocation.identity.role,'identity-mismatch');
 assert.doesNotMatch(JSON.stringify(env),/原用户|Users|[A-Z]:\\/);
 const res=await api('feedback/download',{fields:{category:'工程',problem:'无法访问'}});
 assert.equal(res.status,200);
 assert.equal((await res.arrayBuffer()).byteLength>100,true);
 assert.deepEqual(calls,[]);
 assert.deepEqual(await readdir(privateDirectory),[]);
 await assert.rejects(state.prepareUpdate(),/登录用户/);
});


test('复用画布先看数据状态，主页正常但工程不可用时提供反馈入口并阻止升级',async t=>{
 const {ensureCanvasEditor}=await import('../../plugins/layerscene/editor-launch.mjs');
 const {openCanvas}=await import('../../plugins/layerscene/canvas-open.mjs');
 const dir=await directory(t);
 const dataLocation=await openDataLocation({privateDirectory:dir,env:{LAYERSCENE_EDITOR_ROOT:join(dir,'不在线')}});
 const {origin,server}=await startTestServer(()=>createEditorServer({root:dataLocation.root,dataLocation}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const result=await openCanvas(new URL(origin),{projectName:'项目'},async()=>{throw Error('目录不可用时不读取工程');});
 assert.equal(result.url,new URL(origin).href);
 assert.match(result.workflowIssue,/反馈/);
 await assert.rejects(ensureCanvasEditor(new URL(origin),{update:true}),/安装程序|工程目录/);
 await assert.rejects(ensureCanvasEditor(new URL(origin)),/工程目录/);
});

test('Windows 安装版在沙箱中只等待登录用户的编辑器，拒绝自行创建子进程',{skip:process.platform!=='win32'},async t=>{
 const {pathToFileURL}=await import('node:url');
 const {copyFile}=await import('node:fs/promises');
 const dir=await directory(t);
 for(const file of ['editor-launch.mjs','windows-session.mjs'])await copyFile(join('plugins/layerscene',file),join(dir,file));
 await writeFile(join(dir,'plugin.json'),JSON.stringify({version:'0.1.35',extensions:{'com.openai':{requires_local_executor:true}}}));
 const {ensureCanvasEditor}=await import(pathToFileURL(join(dir,'editor-launch.mjs')));
 const {createServer}=await import('node:http');
 const {origin,server}=await startTestServer(()=>createServer());
 await new Promise(r=>server.close(r));
 await assert.rejects(ensureCanvasEditor(new URL(origin),{inspect:async()=>({role:'codex-sandbox',allowed:false}),waitMs:20}),/登录用户/);
 assert.deepEqual((await readdir(dir)).sort(),['editor-launch.mjs','plugin.json','windows-session.mjs']);
});


test('登录只使用本机安装包核验通过的唯一编辑器，保护开发版、陌生文件和处理中操作',async t=>{
 const {verifiedEditor}=await import('../../src/editor/windows-session.js');
 const {sha}=await import('../../src/editor/plugin-release.js');
 const root=await directory(t),home=join(root,'中文 用户'),market=join(root,'官方'),updates=join(root,'updates');
 const version='0.1.35',cache=join(home,'plugins/cache/layerscene-local/layerscene'),install=join(cache,version);
 await mkdir(market);await mkdir(updates);
 const files=[];
 for(const [path,data] of [['runtime/node/node.exe','test-exe'],['plugin.json',JSON.stringify({name:'layerscene',version})],['app/src/editor/start.js','entry']]){
  const file=join(install,path);
  await mkdir(join(file,'..'),{recursive:true});await writeFile(file,data);
  files.push({path:'layerscene/'+path,size:Buffer.byteLength(data),sha256:sha(data)});
 }
 const release=JSON.stringify({productVersion:version,files});
 await writeFile(join(market,'release.json'),release);
 const input={root,home,version,market,releaseDigest:sha(release),pin:'0'.repeat(64)};
 assert.equal(await verifiedEditor(input),install);
 await assert.rejects(verifiedEditor({...input,releaseDigest:'a'.repeat(64)}),/清单/);
 for(const content of ['{}','null','']){
  await writeFile(join(updates,'active.json'),content);
  await assert.rejects(verifiedEditor(input),/升级/);
 }
 await rm(join(updates,'active.json'));
 await mkdir(join(cache,'dev'));
 await assert.rejects(verifiedEditor(input),/安装/);
 await rm(join(cache,'dev'),{recursive:true});
 await writeFile(join(install,'extra.js'),'custom');
 await assert.rejects(verifiedEditor(input),/文件/);
 await rm(join(install,'extra.js'));
 await writeFile(join(install,'app/src/editor/start.js'),'other');
 await assert.rejects(verifiedEditor(input),/校验/);
 assert.equal(await readFile(join(install,'app/src/editor/start.js'),'utf8'),'other');
});


test('Windows 当前用户快捷方式只指向固定启动器，同版本修复和未知快捷方式保护',{skip:process.platform!=='win32'},async t=>{
 const {execFile}=await import('node:child_process');
 const {promisify}=await import('node:util');
 const {resolve}=await import('node:path');
 const dir=await directory(t);
 const fixture=join(dir,'check.cs'),exe=join(dir,'test.exe');
 await writeFile(fixture,String.raw`
using System;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
class Build {
 public const string Version="0.1.35",Commit="abcdef00",Pin="fixed",ReleaseDigest="test";
 public static readonly string[,] StartupFiles=new string[0,0];
}
class Check{
 [STAThread] static void Main(){
  Console.OutputEncoding=Encoding.UTF8;
  try{Run();}catch(Exception error){
   Console.Error.WriteLine(error.GetType().Name+" "+error.Message+" "+error.HResult);
   Environment.ExitCode=1;
  }
 }
 static void Run(){
  string root=Directory.GetCurrentDirectory(), home=Path.Combine(root,"用户目录"), programs=Path.Combine(root,"菜单"),startup=Path.Combine(root,"登录");
  // 旧安装器已提交了菜单，但还没有机会登记用户标记。新安装器的启动器目录不同。
  string older=Path.Combine(root,"launcher","0.1.35-9f86d081884c","LayerScene.exe");
  string next=Path.Combine(root,"launcher","0.1.35-27ab0953e33c","LayerScene.exe");
  Directory.CreateDirectory(Path.GetDirectoryName(older));
  Directory.CreateDirectory(Path.GetDirectoryName(next));
  File.WriteAllText(older,"test");
  File.WriteAllText(next,"next");
  string earlierMenu=Path.Combine(root,"首版菜单"),earlierLogin=Path.Combine(root,"首版启动");
  string journal=Path.Combine(Path.GetDirectoryName(older),"registration.pending");
  var unfinished=new WindowsSession.Registration(root,home,older,earlierMenu,earlierLogin);
  var prior=File.ReadAllBytes(journal);
  unfinished.Commit();
  File.Delete(Path.Combine(root,"windows-session.json"));
  File.Delete(Path.Combine(earlierLogin,"叠境.lnk"));
  File.WriteAllBytes(journal,prior);
  WindowsSession.PreflightAt(root,home,next,earlierMenu,earlierLogin);
  for(int fault=0;fault<3;fault++){
   File.WriteAllText(older,fault==0?"different":"test");
   File.WriteAllBytes(journal,fault==1?new byte[]{1,2,3}:prior);
   bool rejected=false;
   try{WindowsSession.PreflightAt(root,fault==2?home+"2":home,next,earlierMenu,earlierLogin);}catch{rejected=true;}
   if(!rejected)throw new Exception("unverified old shortcut");
  }
  new WindowsSession.Registration(root,home,next,earlierMenu,earlierLogin).Commit();
  if(!File.Exists(journal)||!File.ReadAllText(Path.Combine(root,"windows-session.json")).Contains("27ab0953e33c"))throw new Exception("prior login journal");
  File.Delete(Path.Combine(root,"windows-session.json"));
  string entry=Path.Combine(root,"叠境.exe");
  File.WriteAllText(entry,"test");
  Action install=()=>new WindowsSession.Registration(root,home,entry,programs,startup).Commit();
  WindowsSession.PreflightAt(root,home,entry,programs,startup);
  if(Directory.Exists(programs)||Directory.Exists(startup))throw new Exception("preflight");
  bool changed=false;
  try{WindowsSession.PreflightAt(root,home,entry,programs,startup,new string('0',64));}catch(Exception error){changed=error.Message.Contains("启动文件");}
  if(!changed||File.ReadAllText(entry)!="test"||Directory.Exists(startup))throw new Exception("protected launcher");
  WindowsSession.PreflightAt(root,home,entry,programs,startup,"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08");
  string link=Path.Combine(startup,"叠境.lnk");
  var abort=new WindowsSession.Registration(root,home,entry,programs,startup);
  if(File.Exists(link)||File.Exists(Path.Combine(root,"windows-session.json")))throw new Exception("premature publication");
  string cache=Path.Combine(root,"安装目录"),pending=Path.Combine(root,"registration.pending");
  abort.CancelIfNotInstalled(cache);
  if(File.Exists(pending))throw new Exception("early cancel");
  var verified=new WindowsSession.Registration(root,home,entry,programs,startup);
  Directory.CreateDirectory(Path.Combine(cache,Build.Version));
  verified.CancelIfNotInstalled(cache);
  if(!File.Exists(pending))throw new Exception("lost registration after plugin verification");
  if(File.Exists(link)||File.Exists(Path.Combine(programs,"叠境.lnk"))||File.Exists(Path.Combine(root,"windows-session.json")))throw new Exception("rollback");
  install();install();
  if(!File.Exists(link)||!File.Exists(Path.Combine(programs,"叠境.lnk")))throw new Exception("links");
  dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
  Func<string,dynamic> read=file=>shell.NameSpace(Path.GetDirectoryName(file)).ParseName(Path.GetFileName(file)).GetLink;
  if(read(Path.Combine(programs,"叠境.lnk")).Arguments!="--manual")throw new Exception("menu");
  dynamic shortcut=read(link);
  if(!String.Equals((string)shortcut.Path,entry,StringComparison.OrdinalIgnoreCase)||!String.IsNullOrEmpty(shortcut.Arguments))throw new Exception("target");
  var updated=Path.Combine(root,"第二版本","叠境.exe");
  Directory.CreateDirectory(Path.GetDirectoryName(updated));
  File.WriteAllText(updated,"updated");
  WindowsSession.PreflightAt(root,home,updated,programs,startup);
  string marker=Path.Combine(root,"windows-session.json");
  var oldMarker=File.ReadAllBytes(marker);
  var oldLink=File.ReadAllBytes(link);
  var oldMenu=File.ReadAllBytes(Path.Combine(programs,"叠境.lnk"));
  // 模拟安装进程在启动项登记后中断，下一次运行仍能回到同一份原始登记。
  new WindowsSession.Registration(root,home,updated,programs,startup);
  if(!System.Linq.Enumerable.SequenceEqual(oldMarker,File.ReadAllBytes(marker))||
     !System.Linq.Enumerable.SequenceEqual(oldLink,File.ReadAllBytes(link)))throw new Exception("backup order");
  var resumed=new WindowsSession.Registration(root,home,updated,programs,startup);
  resumed.CancelIfNotInstalled(cache);
  using(var lockMarker=File.Open(marker,FileMode.Open,FileAccess.Read,FileShare.Read)){
   bool protectedMarker=false;
   try{new WindowsSession.Registration(root,home,updated,programs,startup);}catch(IOException){protectedMarker=true;}
   if(!protectedMarker)throw new Exception("unprotected marker");
  }
  if(!System.Linq.Enumerable.SequenceEqual(oldMarker,File.ReadAllBytes(marker))||
     !System.Linq.Enumerable.SequenceEqual(oldLink,File.ReadAllBytes(link))||
     !System.Linq.Enumerable.SequenceEqual(oldMenu,File.ReadAllBytes(Path.Combine(programs,"叠境.lnk"))))
      throw new Exception("resume rollback");
  using(var locked=File.Open(link,FileMode.Open,FileAccess.Read,FileShare.Read)){
   bool protectedLink=false;
   try{new WindowsSession.Registration(root,home,updated,programs,startup);}catch(IOException){protectedLink=true;}
   if(!protectedLink||!System.Linq.Enumerable.SequenceEqual(oldMenu,File.ReadAllBytes(Path.Combine(programs,"叠境.lnk")))||
      !System.Linq.Enumerable.SequenceEqual(oldMarker,File.ReadAllBytes(marker)))throw new Exception("partial registration");
  }
  var racing=new WindowsSession.Registration(root,home,updated,programs,startup);
  using(var lockDuringCommit=File.Open(marker,FileMode.Open,FileAccess.Read,FileShare.Read)){
   bool reversed=false;
   try{racing.Commit();}catch(IOException){reversed=true;}
   if(!reversed||!System.Linq.Enumerable.SequenceEqual(oldLink,File.ReadAllBytes(link))||
      !System.Linq.Enumerable.SequenceEqual(oldMenu,File.ReadAllBytes(Path.Combine(programs,"叠境.lnk"))))
      throw new Exception("commit protection");
  }
  shortcut=read(link);shortcut.Description="本机修改";shortcut.Save();
  bool changedByUser=false;
  try{new WindowsSession.Registration(root,home,updated,programs,startup);}catch{changedByUser=true;}
  if(!changedByUser||read(link).Description!="本机修改")throw new Exception("concurrent edit");
  File.WriteAllBytes(link,oldLink);
  new WindowsSession.Registration(root,home,updated,programs,startup).Commit();
  File.Delete(Path.Combine(programs,"叠境.lnk"));
  new WindowsSession.Registration(root,home,updated,programs,startup);
  File.Delete(link);
  new WindowsSession.Registration(root,home,updated,programs,startup).Commit();
  if(!File.Exists(link)||!File.Exists(Path.Combine(programs,"叠境.lnk")))throw new Exception("resumed repair");
  File.Delete(link);
  new WindowsSession.Registration(root,home,updated,programs,startup);
  Directory.Delete(startup);
  new WindowsSession.Registration(root,home,updated,programs,startup).Commit();
  if(!File.Exists(link))throw new Exception("missing startup directory");
  shortcut=read(link);
  if(!String.Equals((string)read(Path.Combine(programs,"叠境.lnk")).Path,updated,StringComparison.OrdinalIgnoreCase))throw new Exception("retry");
  shortcut.Arguments="--custom";shortcut.Save();
  bool custom=false;
  try{WindowsSession.PreflightAt(root,home,updated,programs,startup);}catch{custom=true;}
  if(!custom||read(link).Arguments!="--custom")throw new Exception("arguments");
  shortcut.Arguments="";shortcut.Path=Path.Combine(root,"other.exe");shortcut.Save();
  bool blocked=false;
  try{install();}catch{blocked=true;}
  if(!blocked||!String.Equals((string)read(link).Path,Path.Combine(root,"other.exe"),StringComparison.OrdinalIgnoreCase))throw new Exception("conflict");
  Console.WriteLine("PASS isolated login links");
 }
}`);
 const run=promisify(execFile),options={cwd:dir,windowsHide:true,timeout:25000};
 const csc=join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
 await run(csc,['/nologo','/codepage:65001','/main:Check','/out:'+exe,'/reference:System.Web.Extensions.dll,Microsoft.CSharp.dll,System.Security.dll,System.Windows.Forms.dll',resolve('scripts/windows-session.cs'),fixture],options);
 assert.match((await run(exe,[],options)).stdout,/PASS isolated login links/);
});

test('登录启动核对真实响应、目标版本、服务身份和工程健康，保护端口上的其他进程',async t=>{
 const {createServer}=await import('node:http');
 const {inspectCanvas}=await import('../../src/editor/windows-session.js');
 const version='0.1.35';
 const headers={};
 const {origin,server}=await startTestServer(()=>createServer((req,res)=>{
  assert.equal(req.url,'/');
  res.writeHead(200,headers);res.end('unchanged');
 }));
 t.after(()=>new Promise(r=>server.close(r)));
 const probe=()=>inspectCanvas(version,Number(new URL(origin).port));
 await assert.rejects(probe(),/端口/);
 Object.assign(headers,{'X-LayerScene-Canvas':'1','X-LayerScene-Version':'0.1.31'});
 await assert.rejects(probe(),/版本/);
 headers['X-LayerScene-Version']=version;
 await assert.rejects(probe(),/身份/);
 headers['X-LayerScene-Account']='windows-user';
 headers['X-LayerScene-Data']='unavailable';
 assert.equal(await probe(),'unavailable');
 headers['X-LayerScene-Data']='ready';
 assert.equal(await probe(),'ready');
 await assert.rejects(inspectCanvas(version,Number(new URL(origin).port),undefined,true),/身份/);
 headers['X-LayerScene-Account']='identity-mismatch';
 await assert.rejects(probe(),/身份/);
 await new Promise(r=>server.close(r));
 assert.equal(await probe(),null);
});

test('同版不同登录用户、不同安装位置不能互相复用，探测不发送用户名或目录',async t=>{
 const {createServer}=await import('node:http');
 const {installationProbe,installationReply}=await import('../../plugins/layerscene/windows-session.mjs');
 const {inspectCanvas}=await import('../../src/editor/windows-session.js');
 const local={directory:'C:\\中文 账号\\.codex\\plugins\\cache\\layerscene-local\\layerscene\\0.1.35',privateDirectory:'C:\\中文 账号\\AppData\\Local\\LayerScene',username:'登录用户甲'};
 const other={...local,privateDirectory:'C:\\账号乙\\AppData\\Local\\LayerScene',username:'登录用户乙'};
 const version='0.1.35';
 let seen=0;
 const {origin,server}=await startTestServer(()=>createServer((req,res)=>{
  seen++;
  assert.doesNotMatch(JSON.stringify(req.headers),/AppData|用户名|账号|用户甲|codex/i);
  res.setHeader('X-LayerScene-Canvas','1');
  res.setHeader('X-LayerScene-Version',version);
  res.setHeader('X-LayerScene-Data','ready');
  res.setHeader('X-LayerScene-Account','windows-user');
  const reply=installationReply(req.headers,local);
  if(reply)res.setHeader('X-LayerScene-Installation',reply);
  res.end();
 }));
 t.after(()=>new Promise(r=>server.close(r)));
 const inspect=scope=>inspectCanvas(version,Number(new URL(origin).port),installationProbe(scope));
 assert.equal(await inspect(local),'ready');
 assert.equal(await inspect({...local,directory:local.directory.toUpperCase()+'\\'}),'ready');
 assert.equal(await inspect({...local,username:'CodexSandboxOffline'}),'ready');
 await assert.rejects(inspect(other),/登录用户|安装位置/);
 await assert.rejects(inspect({...local,username:other.username}),/登录用户|安装位置/);
 await assert.rejects(inspect({...other,username:'CodexSandboxOffline'}),/登录用户|安装位置/);
 await assert.rejects(inspect({...local,directory:'C:\\其他安装'}),/登录用户|安装位置/);
 assert.equal(seen,7);
});

test('原安装器经聊天升级后再次升级失败并回退，重启以原签名和独立回执核对兼容副本',{skip:!process.env.LAYERSCENE_TEST_MARKET},async t=>{
 const {verifiedEditor}=await import('../../src/editor/windows-session.js');
 const {verifyManifest,verifyMarket}=await import('../../src/editor/plugin-release.js');
 const {copyFile}=await import('node:fs/promises');
 const {dirname,basename}=await import('node:path');
 const zip=process.env.LAYERSCENE_TEST_MARKET,manifest=join(dirname(zip),'LayerScene-release.json');
 const pin=(await readFile('scripts/build-windows-installer.mjs','utf8')).match(/const pin='([a-f0-9]+)'/)[1];
 const proof=verifyManifest(JSON.parse(await readFile(manifest)),pin);
 const root=await directory(t),home=join(root,'codex'),version=proof.metadata.productVersion;
 const cache=join(home,'plugins/cache/layerscene-local/layerscene',version),updates=join(root,'updates');
 const {files}=verifyMarket({name:basename(zip),bytes:await readFile(zip)},proof);
 for(const [path,bytes] of files){
  if(!path.startsWith('layerscene/'))continue;
  const dest=join(cache,path.slice('layerscene/'.length));
  await mkdir(dirname(dest),{recursive:true});await writeFile(dest,bytes,{flag:'wx'});
 }
 const candidate='candidate-abcdef',archive=join(updates,candidate),success=join(updates,'switch-123456');
 await mkdir(archive,{recursive:true});await mkdir(success);
 await copyFile(zip,join(archive,basename(zip)));await copyFile(manifest,join(archive,basename(manifest)));
 const receipt=JSON.stringify({id:candidate,operationId:'previous',phase:'已复验',target:version,installed:version,editor:version,sha256:proof.asset.sha256,folder:success});
 await writeFile(join(success,'switch.json'),receipt);
 await writeFile(join(updates,'switch.json'),receipt);
 const input={root,home,version:'0.1.34',pin};
 assert.equal(await verifiedEditor(input),cache);
 const failure=join(updates,'switch-654321'),recoveryRoot=join(failure,'recovery-ABCDEF');
 await mkdir(recoveryRoot,{recursive:true});
 for(const phase of ['已取消','已停止']){
  const cancelled=JSON.stringify({phase,operationId:'stopped',target:'0.1.99',installed:version,editor:phase==='已取消'?version:null,folder:failure});
  const ticket=join(failure,phase==='已取消'?'cancelled.json':'finished.json');
  await writeFile(join(updates,'switch.json'),cancelled);
  await assert.rejects(verifiedEditor(input));
  await writeFile(join(failure,'switch.json'),cancelled);
  await writeFile(ticket,JSON.stringify({folder:failure,operationId:'stopped'}));
  assert.equal(await verifiedEditor(input),cache);
  await writeFile(join(failure,'executing.json'),'{}');
  await assert.rejects(verifiedEditor(input));
  await rm(join(failure,'executing.json'));await rm(ticket);
 }
 const rollback=JSON.stringify({phase:'已回退',operationId:'failed',target:'0.1.99',rollback:{ok:true},installed:version,editor:version,recoveryRoot,folder:failure});
 await writeFile(join(updates,'switch.json'),rollback);
 await assert.rejects(verifiedEditor(input));
 await writeFile(join(updates,'recovery.json'),JSON.stringify({operationId:'failed',version,root:recoveryRoot}));
 assert.equal(await verifiedEditor(input),cache);
 await assert.rejects(verifiedEditor({...input,pin:'0'.repeat(64)}),/签名/);
 await writeFile(join(success,'switch.json'),receipt.replace(proof.asset.sha256,'0'.repeat(64)));
 await assert.rejects(verifiedEditor(input));
 assert.equal(await readFile(join(updates,'switch.json'),'utf8'),rollback);
});
test('启动器保留当前显式工程目录，只有未指定时才使用原启动记录',async t=>{
 const {editorEnvironment}=await import('../../src/editor/windows-session.js');
 const root=await directory(t),previous=join(root,'上次 目录'),current=join(root,'本次 目录');
 await writeFile(join(root,'editor-launch.json'),JSON.stringify({schemaVersion:1,dataRoot:previous}));
 const env=await editorEnvironment(root,'home',{LAYERSCENE_EDITOR_ROOT:current,LAYERSCENE_UPDATE_NONCE:'private',NODE_OPTIONS:'untrusted'});
 assert.equal(env.LAYERSCENE_EDITOR_ROOT,current);
 assert.equal(env.LAYERSCENE_UPDATE_NONCE,undefined);
 assert.equal(env.NODE_OPTIONS,undefined);
 assert.equal((await editorEnvironment(root,'home',{})).LAYERSCENE_EDITOR_ROOT,previous);
 await assert.rejects(editorEnvironment(root,'home',{LAYERSCENE_EDITOR_ROOT:'relative'}));
});

test('仅同一个 Windows 登录会话能接入宿主提供的现有桌面连接，沙箱、原文、重放和错误挑战不能接入',{skip:process.platform!=='win32'},async()=>{
 const {createDesktopOffer,sealDesktopOffer}=await import('../../plugins/layerscene/desktop-session.mjs');
 const received=[];
 const service=createDesktopOffer(async input=>{received.push(input);return true;});
 const foreign=createDesktopOffer(async()=>assert.fail('不能跨服务使用'));
 const challenge=service.challenge();
 const desktopPipe='\\\\.\\pipe\\codex-app-tools-test-1234',callerThreadId='12345678-1234-1234-1234-123456789abc';
 const env={CODEX_APP_TOOLS_PIPE_PATH:desktopPipe,CODEX_THREAD_ID:callerThreadId,UNRELATED:'must-not-leak'};
 assert.equal(await sealDesktopOffer(challenge,{username:'CodexSandboxOffline',env}),null);
 assert.equal(await sealDesktopOffer(challenge,{env:{...env,CODEX_APP_TOOLS_PIPE_PATH:'\\\\fileserver\\pipe\\test'}}),null);
 assert.equal(await sealDesktopOffer(challenge,{env:{...env,CODEX_THREAD_ID:'other'}}),null);
 const offer=await sealDesktopOffer(challenge,{env});
 assert.ok(offer?.proof);
 assert.doesNotMatch(JSON.stringify(offer),/codex-app-tools|12345678|must-not-leak/);
 assert.equal(await service.accept({desktopPipe,callerThreadId}),false);
 assert.equal(await foreign.accept(offer),false);
 assert.equal(await service.accept(offer),true);
 assert.equal(await service.accept(offer),false);
 assert.equal(service.challenge(),null);
 assert.deepEqual(received,[{desktopPipe,callerThreadId}]);
});
test('接入时先按本机索引和既有桌面只读能力核对，不能替换已连接的原聊天',async()=>{
 const {createEditorDesktop}=await import('../../src/editor/editor-desktop.js');
 const calls=[];
 let caller=true,available=false;
 const createIdentity=options=>({
  inspectInheritedCaller:async({threadId})=>caller?{threadId,host:'local',projectId:'known',archived:false}:null,
  verifyAvailability:async()=>{calls.push('inspect');return {status:available&&options.desktopPipe?'available':'unknown'};},
  verifyTaskRecovery:async()=>options.desktopPipe
 });
 const makeMain=options=>options.callerThreadId?Object.assign(()=>calls.push(options.callerThreadId),{moveCreatedThread(){}}):undefined;
 for(const partial of [{callerThreadId:'caller'},{desktopPipe:'local'}]){
  const incomplete=createEditorDesktop({codexHome:'current',connect:true,...partial},{createIdentity,makeMain});
  assert.equal(typeof incomplete.connect,'function');
  assert.equal(incomplete.createMainThread.available(),false);
  if(partial.desktopPipe){
   assert.equal(await incomplete.nativeIdentity.verifyTaskRecovery(),partial.desktopPipe);
   assert.equal(await incomplete.connect({desktopPipe:'changed',callerThreadId:'caller'}),false);
   assert.equal(await incomplete.nativeIdentity.verifyTaskRecovery(),partial.desktopPipe);
  }
 }
 const bridge=createEditorDesktop({codexHome:'current',connect:true},{createIdentity,makeMain});
 assert.equal(bridge.createMainThread.available(),false);
 assert.equal(bridge.createMainThread.moveCreatedThread.available(),false);
 const offer={desktopPipe:'local',callerThreadId:'caller'};
 assert.equal(await bridge.connect(offer),false);
 caller=false;available=true;
 assert.equal(await bridge.connect(offer),false);
 caller=true;
 assert.equal(await bridge.connect(offer),true);
 assert.equal(await bridge.connect({...offer,callerThreadId:'other'}),false);
 assert.equal(bridge.createMainThread.available(),true);
 assert.equal(bridge.createMainThread.moveCreatedThread.available(),true);
 assert.equal(await bridge.nativeIdentity.verifyTaskRecovery(),'local');
 assert.deepEqual(calls,['inspect','inspect']);
 await bridge.createMainThread({});
 assert.deepEqual(calls,['inspect','inspect','caller']);
});

test('安装版画布经登录服务连接同一用户的宿主，仅作只读能力核验，拒绝浏览器与重复提交',{skip:process.platform!=='win32'},async t=>{
 const {copyFile}=await import('node:fs/promises');
 const {randomUUID}=await import('node:crypto');
 const {pathToFileURL}=await import('node:url');
 const {DatabaseSync}=await import('node:sqlite');
 const {createServer}=await import('node:net');
 const {createEditorDesktop}=await import('../../src/editor/editor-desktop.js');
 const {createDesktopOffer}=await import('../../plugins/layerscene/desktop-session.mjs');
 const {installationReply}=await import('../../plugins/layerscene/windows-session.mjs');
 const root=await directory(t),home=join(root,'宿主'),plugin=join(root,'插件'),privateDirectory=join(root,'LayerScene');
 await mkdir(plugin);await mkdir(home);
 for(const file of ['editor-launch.mjs','canvas-open.mjs','canvas-sources.mjs','windows-session.mjs','desktop-session.mjs'])
  await copyFile(join('plugins/layerscene',file),join(plugin,file));
 const version='0.1.35';
 await writeFile(join(plugin,'plugin.json'),JSON.stringify({version,extensions:{'com.openai':{requires_local_executor:true}}}));
 const caller=randomUUID(),pipe='\\\\.\\pipe\\codex-app-tools-'+randomUUID(),commands=[];
 const db=new DatabaseSync(join(home,'state_5.sqlite'));
 try{
  db.exec('CREATE TABLE threads(id TEXT PRIMARY KEY,project_id TEXT,cwd TEXT,archived INTEGER,name TEXT); CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT); CREATE TABLE project_roots(project_id TEXT,path TEXT,position INTEGER)');
  db.prepare('INSERT INTO threads VALUES(?,?,?,?,?)').run(caller,'project',root,0,'受控入口');
  db.prepare('INSERT INTO projects VALUES(?,?)').run('project','受控项目');
  db.prepare('INSERT INTO project_roots VALUES(?,?,?)').run('project',root,0);
 }finally{db.close();}
 await writeFile(join(home,'.codex-global-state.json'),'{}');
 const host=createServer(socket=>{
  let buffer=Buffer.alloc(0);
  socket.on('data',chunk=>{
   buffer=Buffer.concat([buffer,chunk]);
   if(buffer.length<4||buffer.length<4+buffer.readUInt32LE(0))return;
   const call=JSON.parse(buffer.subarray(4));
   commands.push(call.method);
   const body=Buffer.from(JSON.stringify({jsonrpc:'2.0',id:call.id,result:{tools:[{name:'list_threads'},{name:'send_message_to_thread'}]}}));
   const header=Buffer.alloc(4);header.writeUInt32LE(body.length);
   socket.end(Buffer.concat([header,body]));
  });
 });
 await new Promise((resolve,reject)=>host.once('error',reject).listen(pipe,resolve));
 t.after(()=>new Promise(resolve=>host.close(resolve)));
 const bridge=createEditorDesktop({codexHome:home,connect:true,requireDesktopConnection:true});
 const dataLocation=await openDataLocation({privateDirectory,installationRoot:plugin,env:{},identity:{allowed:true,role:'windows-user',interactive:true}});
 assert.equal(dataLocation.state().status,'ready',dataLocation.state().message);
 const {origin,server}=await startTestServer(()=>createEditorServer({root:dataLocation.root,dataLocation}));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 server.prependListener('request',(req,res)=>res.setHeader('X-LayerScene-Version',version));
 server.installationReply=headers=>installationReply(headers,{directory:plugin,privateDirectory});
 server.desktopOffer=createDesktopOffer(bridge.connect);
 const page=await fetch(origin);
 assert.equal(page.headers.get('x-layerscene-desktop'),null);
 const token=(await page.text()).match(/name="editor-token" content="([^"]+)"/)[1];
 const endpoint='/api/canvas/connect-desktop';
 const submit=(offer,headers={})=>fetch(origin+endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token,...headers},body:JSON.stringify(offer)});
 assert.equal((await submit({},{origin})).status,403);
 assert.equal((await submit({},{'X-LayerScene-Token':'x'})).status,403);
 assert.equal((await submit({proof:'A'.repeat(9200)})).status,413);
 assert.equal((await (await submit({desktopPipe:pipe,callerThreadId:caller})).json()).connected,false);
 assert.equal(bridge.createMainThread.available(),false);
 for(const [key,value] of Object.entries({LOCALAPPDATA:root,CODEX_APP_TOOLS_PIPE_PATH:pipe,CODEX_THREAD_ID:caller})){
  const old=process.env[key];process.env[key]=value;
  t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
 }
 const {openCanvas}=await import(pathToFileURL(join(plugin,'canvas-open.mjs')));
 const offers=[];
 const api=async(path,body)=>{
  if(path==='/api/canvas/open-workflow')return {workflow:{ready:true}};
  assert.equal(path,endpoint);
  offers.push(body);
  return (await submit(body)).json();
 };
 for(let i=0;i<2;i++){
  const opened=await openCanvas(new URL(origin),{},api);
  assert.equal(opened.workflow?.ready,true,opened.workflowIssue);
  assert.equal(bridge.createMainThread.available(),true);
 }
 assert.equal(offers.length,1);
 assert.deepEqual(Object.keys(offers[0]),['proof']);
 assert.equal((await (await submit(offers[0])).json()).connected,false);
 assert.deepEqual(commands,['tools/list']);
});

test('登录服务存活期间重新核对安装账号，记录变化不能复用原服务',async t=>{
 const {inspectWindowsSession}=await import('../../plugins/layerscene/windows-session.mjs');
 const {createHash}=await import('node:crypto');
 const root=await directory(t),sid='S-1-5-21-1000-2000-3000-1000',marker=join(root,'windows-session.json');
 const owner=createHash('sha256').update(sid).digest('hex');
 const state=await inspectWindowsSession(root,{username:'受控',readIdentity:async()=>({sid,profileMatches:true,privateOwner:'current'})});
 assert.equal(await state.sameRegistration(),true);
 const valid=JSON.stringify({schemaVersion:1,owner});
 await writeFile(marker,valid);assert.equal(await state.sameRegistration(),true);
 await writeFile(marker,JSON.stringify({schemaVersion:1,owner:'0'.repeat(64)}));
 assert.equal(await state.sameRegistration(),false);
 await rm(marker);assert.equal(await state.sameRegistration(),false);
 await writeFile(marker,valid);assert.equal(await state.sameRegistration(),true);
 assert.doesNotMatch(JSON.stringify(state),/S-1-5|[a-f0-9]{64}/);
});
test('只反馈服务监听期间不轮询工程组件记录',async t=>{
 const {ProjectService}=await import('../../src/editor/project-service.js');
 const {setTimeout:delay}=await import('node:timers/promises');
 const privateDirectory=await directory(t);
 const dataLocation=await openDataLocation({privateDirectory,env:{},identity:{role:'identity-mismatch',allowed:false}});
 const service=new ProjectService(dataLocation.root);
 const {server}=await startTestServer(()=>createEditorServer({root:dataLocation.root,service,dataLocation}));
 t.after(()=>new Promise(r=>server.close(r)));
 let reads=0;
 Object.defineProperty(service,'root',{get(){reads++;return dataLocation.root;}});
 await delay(2300);
 assert.equal(reads,0);
 assert.deepEqual(await readdir(privateDirectory),[]);
});

test('登录启动失败区分未完成更新和实际文件系统错误，仅保留安全的阶段及错误码',async t=>{
 const {execFile}=await import('node:child_process');
 const {promisify}=await import('node:util');
 const root=await directory(t),home=join(root,'宿主'),updates=join(root,'updates');
 await mkdir(updates);await writeFile(join(updates,'active.json'),'{}');
 const invoke=()=>promisify(execFile)(process.execPath,['src/editor/windows-session.js',root,home,root,'0.1.35','0'.repeat(64),'f'.repeat(64),'editor'],{timeout:5000,windowsHide:true});
 await assert.rejects(invoke(),error=>error.code===1&&/升级仍在进行/.test(error.stderr)&&!error.stderr.includes(root));
 await rm(join(updates,'active.json'));
 await assert.rejects(invoke(),error=>error.code===1&&/核对安装.*realpath.*ENOENT/.test(error.stderr)&&!error.stderr.includes(root));
});

test('已有服务登记变化时，新画布只能下载受限反馈，原窗口可保留工作',async t=>{
 const {installationProbe,installationReply,canvasHealth}=await import('../../plugins/layerscene/windows-session.mjs');
 const root=await directory(t),privateDirectory=join(root,'private'),directoryPath=join(root,'app');
 const dataLocation=await openDataLocation({privateDirectory,installationRoot:directoryPath,env:{},
  identity:{allowed:true,interactive:true,role:'windows-user'}});
 const {ProjectService}=await import('../../src/editor/project-service.js');
 const service=new ProjectService(dataLocation.root);
 let exportsRead=0,mutations=0;
 const begin=dataLocation.beginMutation;
 dataLocation.beginMutation=()=>{mutations++;return begin();};
 service.exportFile=async(id,exportId,file)=>{
  exportsRead++;
  return file==='preview.png'?{bytes:Buffer.from('preview'),type:'image/png'}:{bytes:Buffer.from('{}'),type:'application/json'};
 };
 const {origin,server}=await startTestServer(()=>createEditorServer({root:dataLocation.root,dataLocation,service}));
 t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 let valid=true;
 const scope={directory:directoryPath,privateDirectory};
 server.sameRegistration=async()=>valid;
 server.installationReply=headers=>installationReply(headers,scope);
 const page=async headers=>{
  const res=await fetch(origin,{headers});
  return {headers:res.headers,token:(await res.text()).match(/name="editor-token" content="([^"]+)"/)[1]};
 };
 const call=(token,path,body)=>fetch(origin+'/api/'+path,{headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},
  method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
 const before=await page();
 assert.ok(before.headers.get('set-cookie').startsWith('layerscene_editor='+before.token+';'));
 assert.equal((await call(before.token,'projects')).status,200);
 valid=false;
 const limited=await page(),probe=installationProbe(scope),detected=await page(probe.headers);
 assert.notEqual(limited.token,before.token);
 assert.equal(limited.headers.get('set-cookie'),null);
 assert.equal(detected.headers.get('set-cookie'),null);
 assert.equal(detected.token,limited.token);
 assert.equal(detected.headers.get('X-LayerScene-Registration'),'changed');
 assert.throws(()=>probe.verify(detected.headers),/变化/);
 assert.equal(canvasHealth(Object.fromEntries(detected.headers),probe).state,'restricted');
 assert.equal((await call(limited.token,'projects')).status,503);
 assert.equal((await call(limited.token,'feedback/export',{})).status,503);
 const cookie=before.headers.get('set-cookie').split(';')[0];
 for(const headers of [{cookie},{cookie,'sec-fetch-dest':'image','sec-fetch-site':'same-origin'},
  {cookie,'x-layerscene-token':limited.token},{cookie,'x-layerscene-token':'unverified'}]){
  assert.equal((await fetch(origin+'/api/projects',{headers})).status,503);
 }
 const headers={cookie,'sec-fetch-dest':'image','sec-fetch-site':'same-origin'};
 const project=origin+'/api/projects/12345678-1234-1234-1234-123456789abc/';
 const beforeMutations=mutations;
 const draft=await fetch(project+'pending-drafts/12345678-1234-1234-1234-123456789abc',{headers});
 const exported=await fetch(project+'exports/12345678-1234-1234-1234-123456789abc/manifest.json',{headers});
 assert.deepEqual([mutations-beforeMutations,exportsRead,draft.status,exported.status],[0,0,503,503]);
 const preview=await fetch(project+'exports/12345678-1234-1234-1234-123456789abc/preview.png',{headers});
 assert.equal(await preview.text(),'preview');
 assert.equal(exportsRead,1);
 for(const action of ['updates/preview','updates/apply','updates/switch','updates/chat','data-location/existing','data-location/migrate']){
  assert.equal((await call(before.token,action,{})).status,503,action);
 }
 for(const path of ['projects','canvas/context']){
  const response=await fetch(origin+'/api/'+path,{headers:{'X-LayerScene-Token':before.token,'X-LayerScene-Client':'mcp'}});
  assert.equal(response.status,503,path);
 }
 // 旧窗口仍能报告未保存的工作和正常离开。
 assert.equal((await call(before.token,'updates/window',{windowId:'12345678-1234-1234-1234-123456789abc',blocked:true})).status,200);
 assert.equal((await call(before.token,'projects')).status,200);
 for(const token of [before.token,limited.token]){
  const info=await (await call(token,'feedback/environment')).json();
  assert.equal(info.dataLocation.identity.role,'identity-mismatch');
  assert.equal(info.dataLocation.diagnostic.code,'LOGIN_RECORD');
  const res=await call(token,'feedback/download',{fields:{category:'工程',problem:'安装归属变化'}});
  assert.equal(res.status,200);assert.equal(res.headers.get('Content-Type'),'application/zip');
 }
 valid=true;
 assert.equal((await page()).token,before.token);
 assert.equal((await call(limited.token,'projects')).status,503);
});

test('原图、分层、工作台、适配与对比图允许按确切图片路径读取，草稿和非图片交付提前拦截',async()=>{
 const {canvasImagePath}=await import('../../src/editor/server.js');
 const imagePaths=[
  'projects/p/assets/v',
  'projects/p/references/r',
  'projects/p/visual-images/i',
  'projects/p/visual-original-images/i',
  'projects/p/image-import-source/f',
  'projects/p/saved-style-image/s',
  'projects/p/saved-style-source-image/s',
  'projects/p/style-reference/r',
  'projects/p/generation-candidate/v',
  'projects/p/image-version-canvas/assets/1111111111111111111111111111111111111111111111111111111111111111.png',
  'projects/p/pages/a/image-version-canvas/nodes/n/versions/v/thumbnail',
  'projects/p/pages/a/image-version-canvas/nodes/n/versions/v/preview',
  'projects/p/pages/a/image-version-canvas/nodes/n/versions/v/legacy-reference',
  'projects/p/pages/a/image-version-canvas/style-preview.png',
  'projects/p/exports/e/preview.png',
  'projects/p/creative/comparison',
  'projects/p/creative/image',
  'projects/p/production-experience/e/evidence/t/source',
  'projects/p/production-experience/e/evidence/t/result',
  'projects/p/pages/a/restoration/versions/v/adaptation/c/s.png',
  'projects/p/pages/a/restoration/versions/v/assets/c',
  'projects/p/pages/a/image-edits/r/reference',
  'projects/p/pages/a/image-edits/preview.png',
  'projects/p/pages/a/image-edits/r/a/reviewed',
  'projects/p/pages/a/image-edits/r/a/returned',
  'projects/p/pages/a/image-edits/r/source',
  'projects/p/pages/a/restoration/art-revisions/b/image',
  'batch-workbench/b/layout/i/versions/v/adaptation/c/viewport.png',
  'batch-workbench/b/layout/i/versions/v/source',
  'batch-workbench/b/layout/i/versions/v/assets/aid',
  'batch-workbench/b/layout/art-revisions/r/image',
  'batch-workbench/b/sources/s/image',
  'batch-workbench/b/resume/r/image',
  'batch-workbench/b/production/e/image/1111111111111111111111111111111111111111111111111111111111111111',
  'batch-workbench/b/restyle/t/images/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  'batch-workbench/b/style/images/a',
  'batch-workbench/b/style/references/r/image',
  'batch-workbench/b/style/explorations/e/reference',
  'global-styles/s/image',
  'canvas/component-production/image',
  'canvas/component-restoration/image',
  'canvas/component-observation/image',
  'canvas/restyle/batches/b/images/i/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  'canvas/preview/p/image',
  'canvas/skill-results/file',
  'image-version-comparisons/111111111111111111111111111111111111/left',
  'image-version-comparisons/111111111111111111111111111111111111/right'
 ];
 const protectedPaths=[
  'projects',
  'projects/p',
  'projects/p/pages/a/restoration',
  'projects/p/pages/a/image-version-canvas/nodes/n/versions/v/layers',
  'projects/p/pages/a/image-version-canvas/nodes/n/versions/v/legacy-request',
  'projects/p/pages/a/image-version-canvas/nodes/n/versions/v/preview-info',
  'projects/p/pages/a/restoration/versions/v/adaptation',
  'projects/p/pending-drafts/a',
  'projects/p/pending-drafts/image',
  'projects/p/exports/e/manifest.json',
  'projects/p/exports/e/preview.png/manifest.json',
  'projects/p/exports/e/components.md',
  'batch-workbench/b/layout/i/versions/v/list',
  'canvas/preview/p/list',
  'canvas/component-observation/download',
  'canvas/component-observation/state',
  'image-version-comparisons/111111111111111111111111111111111111/open'
 ];
 assert.deepEqual(imagePaths.filter(path=>!canvasImagePath('/api/'+path)),[]);
 assert.deepEqual(protectedPaths.filter(path=>canvasImagePath('/api/'+path)),[]);
});
