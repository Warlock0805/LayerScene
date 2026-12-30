import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {setupAction} from '../../scripts/windows-upgrade.mjs';

test('安装器区分新装、旧版升级、同版修复与降级，并拒绝非正式来源',()=>{
 const root=join(process.cwd(),'私有目录'),target='0.1.33';
 const action=(version,market=join(root,'markets',version+'-1234abcd'))=>setupAction({version,market,root,target});
 assert.equal(setupAction({root,target}),'install');
 const verifiedMarket=join(root,'markets',target+'-1234abcd');
 assert.equal(setupAction({root,target,market:verifiedMarket,verifiedMarket}),'install');
 assert.throws(()=>setupAction({root,target,market:join(root,'markets','0.1.31-1234abcd'),verifiedMarket}),/版本|来源/);
 assert.throws(()=>setupAction({root,target,market:join(root,'dev'),verifiedMarket:join(root,'dev')}),/版本|来源/);
 assert.equal(action('0.1.29'),'upgrade');
 assert.equal(action('0.1.31',join(root,'updates','markets','0.1.31')),'upgrade');
 assert.equal(action(target),'repair');
 assert.throws(()=>action('0.1.34'),/降级/);
 assert.throws(()=>action('0.1.31',join(root,'dev')),/来源/);
 assert.throws(()=>action('0.1.31',join(root,'markets','0.1.30-1234abcd')),/来源/);
});

import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

test('构建安装器拒绝未经信任的清单，随包公钥不能建立信任',{skip:process.platform!=='win32'||!process.env.LAYERSCENE_TEST_MARKET},async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-signature-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const input=process.env.LAYERSCENE_TEST_MARKET;
 const envelope=JSON.parse(await readFile(join(input,'..','LayerScene-release.json')));
 await writeFile(join(root,'LayerScene-release.json'),JSON.stringify({...envelope,signature:'AA=='}));
 await assert.rejects(promisify(execFile)(process.execPath,['scripts/build-windows-installer.mjs',input,root,join(root,'LayerScene-release.json')]),e=>/签名或清单无效/.test(e.stderr));
});

import {legacySwitch} from '../../scripts/windows-upgrade.mjs';
test('旧版画布发起切换前完成窗口应答，未受理时撤销登记',async()=>{
 const calls=[];
 const api=async(path,input)=>{
  calls.push({path,input});
  if(path==='switch')throw Error('未保存工程');
  return {challenge:'窗口核对'};
 };
 await assert.rejects(legacySwitch(api,'candidate-123456'),/未保存工程/);
 assert.deepEqual(calls.map(c=>c.path),['window','switch','window','window','window']);
 assert.equal(calls[3].input.blocked,false);
 assert.equal(calls[3].input.challenge,'窗口核对');
 assert.equal(calls[4].input.leave,true);
 assert.equal(new Set(calls.map(c=>c.input.windowId)).size,1);
});

import {verifyOrigin} from '../../scripts/windows-upgrade.mjs';
import {mkdir,realpath} from 'node:fs/promises';
import {sha} from '../../src/editor/plugin-release.js';
import {zipFiles} from '../../src/editor/zip.js';
test('本地发布证明须与已验签的整个市场包匹配，单独更改发布摘要不能取得信任',async t=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-origin-')));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const version='0.1.33',market=join(root,'markets',version+'-abcdabcd');
 await mkdir(market,{recursive:true});
 const meta=Buffer.from(JSON.stringify({productVersion:version,commit:'abcdabcd',files:[]}));
 await writeFile(join(market,'release.json'),meta);
 const proof={market,root,version,releaseSha:sha(meta),zipFiles,archiveSha:sha(zipFiles([['release.json',meta]]))};
 await verifyOrigin(proof);
 await assert.rejects(verifyOrigin({...proof,archiveSha:'0'.repeat(64)}),/来源/);
 await writeFile(join(market,'extra.js'),'');
 await assert.rejects(verifyOrigin(proof),/来源/);
});

test('临时 Codex 命令只用于安装，常驻编辑器保留现有用户环境',async()=>{
 const {editorEnvironment}=await import('../../scripts/windows-upgrade.mjs');
 const env={CODEX_HOME:'test',LAYERSCENE_CODEX_EXECUTABLE:'temporary/codex.exe'};
 assert.deepEqual(editorEnvironment(env,true),{CODEX_HOME:'test'});
 assert.equal(env.LAYERSCENE_CODEX_EXECUTABLE,'temporary/codex.exe');
 assert.deepEqual(editorEnvironment(env,false),env);
});

for(const current of ['0.1.29','0.1.31'])test('旧版活动记录仅按唯一检查点和原计划识别截断内容 '+current,async t=>{
 const {interruptedHandoff,partialExecution}=await import('../../scripts/windows-upgrade.mjs');
 const root=await realpath(await mkdtemp(join(tmpdir(),'ls-handoff-')));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const directory=join(root,'updates'),folder=join(directory,'switch-abc123'),home=join(root,'home');
 await mkdir(folder,{recursive:true});
 const id='candidate-12ab34',target='0.1.33',sha256='b'.repeat(64),previous=join(root,'markets',current+'-12345678');
 const legacy=current==='0.1.29',operationId=legacy?undefined:'de596ec2-93aa-4f9d-b69d-92fbca16bc8c';
 const checkpoint={id,current,target,sha256,operationId,root:join(root,'projects'),home,previous,folders:[]};
 const marker=join(directory,'legacy-'+sha(JSON.stringify([home,current,id,sha256])).slice(0,32)+'.json');
 await writeFile(marker,JSON.stringify(checkpoint));
 const plan={id,current,version:target,folder,home,previous,privateDirectory:root,root:checkpoint.root,operationId,
  ...(legacy?{}:{sha256}),target:join(directory,'markets',target),old:join(home,'plugins/cache/layerscene-local/layerscene',current),
  backup:join(folder,'layerscene')};
 await writeFile(join(folder,'plan.json'),JSON.stringify(plan));
 const lock=join(directory,'active.json');
 const full=Buffer.from(JSON.stringify(legacy?{folder}:{folder,worker:1448,owner:1320,operationId,planHash:sha(JSON.stringify(plan))}));
 const inspect=()=>interruptedHandoff({directory,home,target,sha256});
 for(const end of [0,1,full.length-1,Math.floor(full.length/2)]){
  await writeFile(lock,full.subarray(0,end));
  const recovery=await inspect();
  assert.equal(recovery.ticket.folder,folder);
  assert.equal(recovery.ticket.operationId,operationId);
  assert.deepEqual(await readFile(lock),full.subarray(0,end));
 }
 await writeFile(lock,full);
 assert.equal(await inspect(),null);
 await writeFile(lock,'{"folder":"wrong');
 await assert.rejects(inspect(),/交接/);
 await writeFile(lock,full.subarray(0,7));
 await mkdir(join(directory,'switch-def456'));
 await assert.rejects(inspect(),/交接/);
 if(!legacy){
  const partial=Buffer.from(JSON.stringify({operationId})).subarray(0,-5);
  assert.equal(partialExecution(plan,partial,'已受理'),true);
  assert.throws(()=>partialExecution(plan,partial,'安装'),/执行/);
  assert.throws(()=>partialExecution(plan,Buffer.from('{"operationId":"other'),'已受理'),/执行/);
  assert.throws(()=>partialExecution({...plan,migrated:true},partial,'已受理'),/执行/);
 }
});

test('0.1.29 接续在切换交接记录前后再次中断，仍以同一计划恢复执行',async()=>{
 const {resumeExecution}=await import('../../scripts/windows-upgrade.mjs');
 const legacy={current:'0.1.29'},migrated={...legacy,migrated:true,operationId:'run-1'};
 const complete=Buffer.from(JSON.stringify({operationId:migrated.operationId}));
 assert.equal(resumeExecution(legacy,null),true);
 assert.equal(resumeExecution(migrated,null),true);
 assert.equal(resumeExecution(migrated,complete),true);
 assert.equal(resumeExecution({...migrated,migrated:false},null),false);
 assert.equal(resumeExecution({current:'0.1.31',operationId:'other',migrated:true},null),false);
});

for(const version of ['0.1.29','0.1.31'])test('旧版 '+version+' 首页正常但目录 503 时只给出安全恢复路径，不发起交接',async()=>{
 const {runningCanvas}=await import('../../scripts/windows-upgrade.mjs');
 let ready=false;
 const calls=[];
 const dataRoot=join(process.cwd(),'默认工程');
 async function request(url,init){
  const path=new URL(url).pathname;
  calls.push([path,init?.method??'GET']);
  if(path==='/')return new Response('<meta name="editor-token" content="checked">',{headers:{
   'X-LayerScene-Canvas':'1','X-LayerScene-Version':version}});
  if(path==='/api/data-location')return Response.json({currentDirectory:dataRoot,status:ready?'ready':'unavailable'});
  assert.fail('旧服务不可用时不触发写入');
 }
 await assert.rejects(runningCanvas(version,dataRoot,request),/重启 Windows.*先.*安装.*Codex/);
 assert.deepEqual(calls,[['/','GET'],['/api/data-location','GET']]);
 ready=true;
 assert.equal(typeof await runningCanvas(version,dataRoot,request),'function');
 await assert.rejects(runningCanvas(version,join(dataRoot,'其他'),request),/位置/);
 const length=calls.length;
 await assert.rejects(runningCanvas(version,dataRoot,request,{probe:{verify(){throw Error('登录用户不是服务用户');}}}),/登录用户/);
 assert.deepEqual(calls.slice(length),[['/','GET']]);
});

for(const version of ['0.1.29','0.1.31'])test('中断回退只认原计划的兼容副本和私有目录 '+version,async()=>{
 const {runningCanvas}=await import('../../scripts/windows-upgrade.mjs');
 const root=join(process.cwd(),'私有目录'),folder=join(root,'updates','switch-ABCDEF'),copy=join(folder,'recovery-ABCDEF');
 const plan={privateDirectory:root,current:version,folder};
 let location={currentDirectory:copy,status:'ready',privateDirectory:join(folder,'private')};
 const request=async url=>new URL(url).pathname==='/'?new Response('<meta name="editor-token" content="checked">',{headers:{
  'X-LayerScene-Canvas':'1','X-LayerScene-Version':version}}):Response.json(location);
 const check=(expected=copy,recoveryPlan=plan)=>runningCanvas(version,expected,request,{privateDirectory:root,recoveryPlan});
 await assert.rejects(runningCanvas(version,copy,request,{privateDirectory:root}),/位置/);
 assert.equal(typeof await check(),'function');
 await assert.rejects(check(copy,{...plan,current:'0.1.28'}),/回退/);
 await assert.rejects(check(copy,{...plan,folder:root}),/回退/);
 location.privateDirectory=root;
 await assert.rejects(check(),/位置/);
 location.currentDirectory=join(root,'recovery-ABCDEF');
 await assert.rejects(check(location.currentDirectory),/回退/);
});
test('升级与登录使用相同的显式数据位置，接续必须仍是同一工程目录',async()=>{
 const {editorDataRoot}=await import('../../plugins/layerscene/windows-session.mjs');
 const first=join(process.cwd(),'原工程'),second=join(process.cwd(),'新工程');
 const launch={schemaVersion:1,dataRoot:first};
 assert.equal(editorDataRoot(launch,second),second);
 assert.equal(editorDataRoot(launch),first);
 assert.equal(editorDataRoot(undefined),undefined);
 assert.throws(()=>editorDataRoot(null),/位置/);
 assert.throws(()=>editorDataRoot(launch,'相对目录'),/位置/);
 assert.throws(()=>editorDataRoot({schemaVersion:1,dataRoot:'相对目录'},second),/位置/);
 assert.throws(()=>editorDataRoot(launch,second,first),/位置/);
 assert.equal(editorDataRoot(launch,second,second),second);
});

for(const version of ['0.1.29','0.1.31'])test(version+' 启动即不可用的旧画布须同时核对服务、目录、未保存工程、任务与备份后才能交接',async()=>{
 const {runningCanvas,verifyEditorRestart}=await import('../../scripts/windows-upgrade.mjs');
 const dir=join(process.cwd(),'核对目录'),project=join(dir,'工程');
 const candidate={id:'candidate-abc123',sha256:'1'.repeat(64),release:{productVersion:'0.1.35',commit:'2'.repeat(40)}};
 const staged=[{id:candidate.id,metadata:candidate.release,...(version==='0.1.31'?{sha256:candidate.sha256}:{})}];
 const health={status:'unavailable',source:'configuration',privateDirectory:dir,currentDirectory:project,pendingDirectory:null};
 let state=health,listStatus=503,token='original',summary={currentVersion:version,staged,unsaved:[],tasks:[]};
 const request=async(url,options)=>{
  const {pathname}=new URL(url);
  if(pathname==='/')return new Response('<meta name="editor-token" content="'+token+'">',{headers:{
   'X-LayerScene-Canvas':'1','X-LayerScene-Version':version}});
  assert.equal(options.headers['X-LayerScene-Token'],token);
  if(pathname==='/api/data-location')return Response.json(state);
  if(pathname==='/api/projects')return Response.json({error:'目录不可用'},{status:listStatus});
  if(pathname==='/api/updates/status'){
   assert.deepEqual(JSON.parse(options.body),{});
   return Response.json(summary);
  }
  assert.fail('不得向不可用服务发起安装、切换或工程写请求 '+pathname);
 };
 const inspect=()=>runningCanvas(version,project,request,{privateDirectory:dir,recoverStartup:true});
 const original=await inspect();
 assert.equal(original.startupUnavailable,true);
 const verify=()=>verifyEditorRestart(original,inspect,candidate);
 await verify();
 const prior=summary;
 for(const changes of [{unsaved:['草稿']},{tasks:['有待核对的任务']},{tasks:undefined},{staged:[]},{currentVersion:'0.1.28'},
  {staged:[{...staged[0],metadata:{...candidate.release,commit:'f'.repeat(40)}}]}]){
  summary={...prior,...changes};
  await assert.rejects(verify,/核对|未保存|任务|变化/);
 }
 summary=prior;
 token='replacement';
 await assert.rejects(verify,/变化|核对/);
 token='original';
 for(const changes of [{privateDirectory:join(dir,'其他')},{currentDirectory:join(project,'其他')},
  {pendingDirectory:join(dir,'迁移')},{source:'explicit'},{identity:{allowed:false}}]){
  state={...health,...changes};
  await assert.rejects(inspect);
 }
 state=health;listStatus=200;
 await assert.rejects(inspect);
 state={...health,status:'ready'};
 assert.equal(typeof await inspect(),'function');
 await assert.rejects(verify,/变化|核对/);
});

for(const version of ['0.1.29','0.1.31','0.1.35'])test(version+' 在线迁移 MCP 在确认和备份后重新核对同一服务，不向旧版提交新入口',async()=>{
 const {runningCanvas,verifyEditorRestart}=await import('../../scripts/windows-upgrade.mjs');
 const dir=join(process.cwd(),'用户'),project=join(dir,'工程');
 const candidate={id:'candidate-abcdef',sha256:'1'.repeat(64),release:{productVersion:'0.1.36',commit:'2'.repeat(40)}};
 const staged=[{id:candidate.id,sha256:candidate.sha256,metadata:candidate.release}];
 const location={source:'configuration',privateDirectory:dir,currentDirectory:project,status:'ready'};
 let token='original',state=location;
 const clean={currentVersion:version,staged,tasks:[],unsaved:[]};
 let summary=clean;
 const request=async(url,options)=>{
  const path=new URL(url).pathname;
  if(path==='/')return new Response('<meta name="editor-token" content="'+token+'">',{headers:{
   'X-LayerScene-Canvas':'1','X-LayerScene-Version':version}});
  assert.equal(options.headers['X-LayerScene-Token'],token);
  if(path==='/api/data-location')return Response.json(state);
  assert.equal(path,'/api/updates/status');
  return Response.json(summary);
 };
 const inspect=()=>runningCanvas(version,project,request,{privateDirectory:dir,migrateMcp:true});
 const initial=await inspect();
 assert.equal(initial.migrateMcp,true);
 const check=()=>verifyEditorRestart(initial,inspect,candidate);
 await check();
 for(const change of [{tasks:['进行中']},{unsaved:['未保存']},{staged:[]},{currentVersion:'0.1.28'}]){
  summary={...clean,...change};
  await assert.rejects(check,/任务|核对/);
 }
 summary=clean;
 state={...location,pendingDirectory:'other'};
 await assert.rejects(check,/位置/);
 state=location;token='another';
 await assert.rejects(check,/变化/);
});

test('只有已验证的同版本原件能续用签名记录，插件内容或兼容性变动必须停止',async()=>{
 const {sameReleasePayload}=await import('../../scripts/windows-upgrade.mjs');
 const release={schemaVersion:1,productVersion:'0.1.35',commit:'1'.repeat(40),files:[{path:'a',size:12,sha256:'a'.repeat(64)}]};
 const next={...release,commit:'2'.repeat(40)};
 assert.ok(sameReleasePayload(release,next));
 assert.equal(sameReleasePayload({...release,files:[{...release.files[0],sha256:'c'.repeat(64)}]},next),false);
 assert.equal(sameReleasePayload({...release,productVersion:'0.1.36'},next),false);
 assert.equal(sameReleasePayload({...release,writableSchema:2},next),false);
});

test('安装器管道只允许首行带 Windows UTF-8 签名，逐步核对原始操作和随机标识',async()=>{
 const {spawnSync}=await import('node:child_process');
 const gate='a'.repeat(32);
 const module=new URL('../../scripts/windows-upgrade.mjs',import.meta.url);
 const code=`import {installerChannel} from '${module}';
 const confirm=installerChannel('${gate}');
 await confirm('register');await confirm('inspect');await confirm('stop');`;
 const check=input=>spawnSync(process.execPath,['--input-type=module','-e',code],{input,windowsHide:true,timeout:5000,encoding:'utf8'});
 const lines=[gate+':register',gate+':inspect',gate+':stop'].join('\r\n')+'\r\n';
 for(const input of [lines,'\uFEFF'+lines]){
  const result=check(input);
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout.replaceAll('\r',''),lines.replaceAll('\r',''));
 }
 for(const input of [lines.replace('inspect','stop'),lines.replace(gate,'b'.repeat(32)),lines.replace('\n','\n\uFEFF'),'\uFEFF\uFEFF'+lines,'']){
  assert.match(check(input).stderr,/未确认/);
 }
});
