import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,rm,mkdir,writeFile,readFile,cp,rename} from 'node:fs/promises';
import {openDataLocation} from '../../src/editor/data-location.js';
import {ProjectService} from '../../src/editor/project-service.js';

async function fixture(t){
 const base=tmpdir().includes('#')?resolve('.runtime'):tmpdir();
 await mkdir(base,{recursive:true});
 const dir=await mkdtemp(join(base,'叠境 切换-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const location=await openDataLocation({env:{LOCALAPPDATA:dir},platform:'win32',installationRoot:join(dir,'app')});
 const service=new ProjectService(location.root);
 const {id}=await service.create({name:'原工程',width:640,height:480});
 const file=join(location.root,id,'project.json');
 return {dir,location,service,file,id,read:async()=>JSON.parse(await readFile(file))};
}

test('切换前保存已打开工程，拒绝保存锁、未知回执、历史规则缺失和外部改写',async t=>{
 const {location,service,id,file,read}=await fixture(t);
 const p=service.current(id);
 const workflow={name:'change-ui-style',version:'change-ui-style-v1',fingerprint:'a'.repeat(64)};
 const check=(workflows=[workflow])=>location.prepareUpdate(service,{workflows});
 p.name='我的编辑';p.revision++;
 const finish=await location.beginMutation();
 await assert.rejects(check(),/写入/);finish();
 p.visualDrafts={requests:[{status:'completed',pendingReturn:true,workflow,budget:3}]};
 await assert.rejects(check(),/回执/);
 assert.equal((await read()).name,'我的编辑');
 p.visualDrafts.requests[0].pendingReturn=false;p.revision++;
 await assert.rejects(check([]),/工作流/);
 const unlock=await check();
 await assert.rejects(location.beginMutation(),/更新/);
 unlock();
 assert.equal((await read()).visualDrafts.requests[0].budget,3);
 await writeFile(file,JSON.stringify({...await read(),name:'另一窗口'}));
 p.name='保留在内存';p.revision++;
 await assert.rejects(check(),/冲突/);
 assert.equal((await read()).name,'另一窗口');
 assert.equal(p.name,'保留在内存');
});

import {prepareSwitch,activateSwitch} from '../../src/editor/plugin-switch.js';
import {readdir} from 'node:fs/promises';
import {resolve,relative} from 'node:path';

async function switchSetup(t){
 const {location,dir,read,file}=await fixture(t);
 const home=join(dir,'宿主'),previous=join(dir,'市场'),source=join(previous,'layerscene');
 const cache=join(home,'plugins/cache/layerscene-local/layerscene');
 const copy=async(from,to)=>cp(from,to,{recursive:true,errorOnExist:true,force:false});
 await copy('plugins/.agents',join(previous,'.agents'));
 await copy('plugins/layerscene',source);
 const version=JSON.parse(await readFile(join(source,'plugin.json'))).version;
 const current='0.0.1',old=join(cache,current);
 const files=new Map();
 for(const entry of await readdir(previous,{recursive:true,withFileTypes:true})){
  if(!entry.isFile())continue;
  const path=join(entry.parentPath,entry.name);
  files.set(relative(previous,path).replaceAll('\\','/'),await readFile(path));
 }
 for(const path of ['plugin.json','.codex-plugin/plugin.json','server.mjs']){
  const f=join(source,path);
  await writeFile(f,(await readFile(f,'utf8')).replaceAll(version,current));
 }
 await copy(source,old);
 const calls=[];
 let market=previous,installed=old;
 const run=async args=>{
  if(args[0]==='list')return {installed:[{pluginId:'layerscene@layerscene-local',enabled:true,installed:true,
   version:basename(installed),source:{source:'local',path:join(market,'layerscene')}}]};
  if(args[1]==='list')return {marketplaces:market?[{name:'layerscene-local',root:market}]:[]};
  calls.push(args);
  if(args[1]==='remove')market=null;
  if(args[1]==='add')market=args[2];
  if(args[0]==='add'){
   const v=market===previous?current:version;
   await rename(installed,join(dir,'替换-'+calls.length));
   installed=join(cache,v);
   await copy(join(market,'layerscene'),installed);
   return {version:v};
  }
  return {};
 };
 const options={home,old,run,root:location.root,privateDirectory:location.privateDirectory,current,operationId:randomUUID(),
  candidate:{id:'candidate-abcdef',files,release:{productVersion:version,workflows:[],projectFeatures:['manual-revision-v1']}}};
 options.location=location;
 return {options,version,previous,file,read,calls,market:()=>market};
}
async function prechecked(options){
 options.preflight?.();
 options.preflight=await options.location.prepareUpdate(new ProjectService(options.root),options);
 return prepareSwitch(options);
}
test('宿主切换使用独立来源，保留备份并验证真实安装，重复执行仅核对',async t=>{
 const {options,previous,version,calls,market,read}=await switchSetup(t);
 const plan=await prechecked(options);
 assert.equal(calls.length,0);
 assert.equal(plan.previous,previous);
 const launch=async({version:active,root})=>{
  assert.equal(active,version);
  assert.equal(root,options.root);
 };
 const result=await activateSwitch(plan,{run:options.run,launch});
 assert.equal(result.installed,version);
 assert.equal(result.editor,version);
 assert.equal(market(),plan.target);
 assert.equal(calls.length,3);
 assert.deepEqual(JSON.parse(await readFile(join(plan.folder,'projects',(await read()).id,'project.json'))),await read());
 await activateSwitch(plan,{run:options.run,launch});
 assert.equal(calls.length,3);
});

for(const stage of ['安装','启动','恢复'])test(stage+'失败保留原件、备份与可执行的处置说明',async t=>{
 const {options,version,previous,file,market,read}=await switchSetup(t);
 const plan=await prechecked(options);
 const original=await read();
 let attempted=false;
 const run=async args=>{
  if(args[0]==='add'&&stage==='安装'&&!attempted){attempted=true;throw Error('拒绝安装');}
  if(args[2]===previous&&stage==='恢复')throw Error('拒绝恢复');
  return options.run(args);
 };
 const launched=[];
 const launch=async({root,version:active})=>{
  if(active===version){
   await writeFile(file,JSON.stringify({...original,schemaVersion:9}));
   throw Error('启动超时');
  }
  launched.push(root);
 };
 const result=await activateSwitch(plan,{run,launch});
 assert.match(result.message,new RegExp(stage+'失败'));
 assert.equal(result.failure.stage,stage==='安装'?'安装':'启动');
 assert.equal(result.rollback.ok,stage!=='恢复');
 if(stage==='恢复')assert.equal(result.rollback.failure.stage,'恢复');
 assert.equal((await read()).schemaVersion,stage==='安装'?1:9);
 if(stage==='恢复'){
  assert.equal(result.editor,null);
  assert.ok(result.message.includes(plan.folder));
  assert.deepEqual(launched,[]);
 }else{
  assert.equal(market(),previous);
  assert.equal(result.editor,options.current);
  assert.equal(launched.length,1);
  assert.notEqual(launched[0],options.root);
  assert.notEqual(launched[0],join(plan.folder,'projects'));
  const recovered=JSON.parse(await readFile(join(launched[0],original.id,'project.json')));
  assert.equal(recovered.schemaVersion,1);
  assert.equal(recovered.id,original.id);
 }
});
test('来源漂移不触碰第三方登记，已有同版本目录不能被覆盖',async t=>{
 const {options,calls}=await switchSetup(t);
 const plan=await prechecked(options);
 const manifest=join(plan.target,'layerscene/plugin.json');
 await writeFile(manifest,'changed');
 await assert.rejects(prepareSwitch(options),/冲突/);
 assert.equal(await readFile(manifest,'utf8'),'changed');
 await assert.rejects(activateSwitch(plan,{run:options.run}),/目标发布/);
 await writeFile(manifest,options.candidate.files.get('layerscene/plugin.json'));
 const run=async args=>args[1]==='list'?{marketplaces:[{name:'layerscene-local',root:options.home}]}:options.run(args);
 await assert.rejects(activateSwitch(plan,{run}),/来源/);
 assert.equal(calls.length,0);
});

test('独立交接程序使用备份入口，等待原服务交接后才执行，拒绝不一致的启动身份',async t=>{
 const {options}=await switchSetup(t);
 const plan=await prechecked(options);
 const {startWorker,launchEditor}=await import('../../src/editor/plugin-handoff.js');
 const script=join(plan.folder,'独立进程.mjs');
 await writeFile(script,"process.send({phase:'ready'});process.once('message',()=>{process.send({phase:'received'});process.disconnect()})");
 const handoff=await startWorker(plan,{entry:script,node:process.execPath});
 await handoff.commit();
 const impostor=join(plan.folder,'异常入口.mjs');
 await writeFile(impostor,"process.send({version:'other',root:'other'});setInterval(()=>{},1000)");
 await assert.rejects(launchEditor({version:'1.0.0',dir:plan.folder,root:options.root},{entry:impostor,node:process.execPath}),/身份/);
});

test('聊天名称和离线样本分别核对，面板工具保持专用，缺字段时不重复安装',async t=>{
 const {verifyChatEvidence}=await import('../../src/editor/plugin-chat-check.js');
 const {listTools}=await import('../../src/editor/plugin-compatibility.js');
 const {tools}=await listTools(resolve('plugins/layerscene'));
 const names=tools.filter(item=>item._meta?.ui?.visibility?.join()!=='app').map(item=>'mcp__layerscene__'+item.name);
 const fields='target?: { productionPlanDigest?: string; productionListSha256?: string; }';
 const input={names,single:fields,batch:'items: Array<{ '+fields+' }>',
  probe:{observations:[{instanceDetails:[{placementId:'A',presentation:{grayscale:0.4},interactable:false}],palette:{target:'#4b81bf',protect:[{x:0,y:0,width:1,height:1}]}}],
   seriesObservations:[{instanceDetails:[{placementId:'B',presentation:{grayscale:0.4},interactable:true}]}],
   ordinaryTexts:[{placementId:'T',presentation:{grayscale:1},interactable:null}]}};
 assert.match((await verifyChatEvidence(input)).message,/已生效/);
 assert.match((await verifyChatEvidence({...input,names:names.slice(1)})).message,/待刷新/);
 assert.match((await verifyChatEvidence({...input,single:'target?: unknown'})).message,/待刷新/);
 delete input.probe.observations[0].instanceDetails[0].presentation;
 assert.match((await verifyChatEvidence(input)).message,/待刷新/);
});

import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {inspectMarket} from '../../src/editor/plugin-release.js';
import {basename} from 'node:path';
import {encodeRgbaPng} from '../../src/editor/png.js';
import {sha} from '../../src/editor/plugin-release.js';
import {startWorker,launchEditor} from '../../src/editor/plugin-handoff.js';
const zip=process.env.LAYERSCENE_TEST_ZIP;
test('随包 Node 从备份启动独立交接程序，隔离临时画布核对工程和依赖', {skip:!zip},async t=>{
 const {dir,location,service,id,read}=await fixture(t);
 const candidate=inspectMarket(basename(zip),await readFile(zip));
 const bytes=encodeRgbaPng(1,1,Buffer.from([180,40,20,255]));
 await service.importPng(id,{name:'手修图',bytes});
 const p=service.current(id);
 p.versions[0].origin='manual-revision';
 p.versions[0].protected=true;
 p.visualDrafts={requests:[{status:'completed',workflow:candidate.release.workflows[0],budget:5,consumed:2}]};
 await service.save(id);
 const before=await read(),delivery=join(dir,'已交付');
 await mkdir(delivery);
 await writeFile(join(delivery,'claim.png'),bytes,{flag:'wx'});
 const unlock=await location.prepareUpdate(service,{workflows:candidate.release.workflows});
 t.after(unlock);
 const version=candidate.release.productVersion,current='0.0.1';
 const previous=join(dir,'旧来源'),home=join(dir,'宿主'),cache=join(home,'plugins/cache/layerscene-local/layerscene');
 const old=join(cache,current);
 await mkdir(previous);
 execFileSync('tar',['-xf',resolve(zip)],{cwd:previous});
 const source=join(previous,'layerscene');
 for(const path of ['plugin.json','.codex-plugin/plugin.json','server.mjs','app/package.json']){
  const file=join(source,path);
  await writeFile(file,(await readFile(file,'utf8')).replaceAll(version,current));
 }
 for(const name of ['mcp.json','.mcp.json']){
  const file=join(source,name),config=JSON.parse(await readFile(file));
  config.mcpServers.layerscene.command='${PLUGIN_ROOT}/runtime/node/node.exe';
  await writeFile(file,JSON.stringify(config));
 }
 await cp(source,old,{recursive:true});
 let registered=previous;
 const run=async args=>{
  if(args[0]==='list')return {installed:[{pluginId:'layerscene@layerscene-local',enabled:true,installed:true,
   version:registered===previous?current:version,source:{source:'local',path:join(registered,'layerscene')}}]};
  if(args[1]==='list')return {marketplaces:registered?[{name:'layerscene-local',root:registered}]:[]};
  if(args[1]==='remove')registered=null;
  if(args[1]==='add')registered=args[2];
  if(args[0]==='add'){
   await rename(old,join(dir,'旧缓存'));
   await cp(join(registered,'layerscene'),join(cache,version),{recursive:true});
   return {version};
  }
 };
 const fromPackage=await import(pathToFileURL(join(old,'app/src/editor/plugin-switch.js')));
 unlock();
 const {openDataLocation:open}=await import(pathToFileURL(join(old,'app/src/editor/data-location.js')));
 const local=await open({env:{LOCALAPPDATA:dir}});
 const options={candidate:{...candidate,id:'candidate-abcdef'},operationId:randomUUID(),current,home,old,privateDirectory:local.privateDirectory,root:local.root,run};
 const preflight=await local.prepareUpdate(service,options);
 t.after(preflight);
 const plan=await fromPackage.prepareSwitch({...options,preflight});
 const standby=await startWorker(plan);
 standby.cancel();
 const app=join(cache,version,'app/src/editor');
 const entry=join(dir,'核对.mjs');
 await writeFile(entry,[
  "import {createEditorServer} from "+JSON.stringify(pathToFileURL(join(app,'server.js')).href),
  "import {openDataLocation} from "+JSON.stringify(pathToFileURL(join(app,'data-location.js')).href),
  "process.env.CODEX_HOME="+JSON.stringify(home)+";",
  "const dataLocation=await openDataLocation({env:{LOCALAPPDATA:"+JSON.stringify(dir)+"}});",
  "await dataLocation.assertAvailable();",
  "const root=dataLocation.root,nonce=process.env.LAYERSCENE_UPDATE_NONCE;",
  "const server=createEditorServer({root,dataLocation});",
  "await server.checkUpdate();server.handoff=nonce;",
  "server.listen(0,'127.0.0.1',()=>process.send({root,nonce,version:"+JSON.stringify(version)+",port:server.address().port}));",
  "process.once('message',()=>{process.send({phase:'active'});process.disconnect();server.close();});"
 ].join('\n'));
 const result=await fromPackage.activateSwitch(plan,{run,launch:info=>launchEditor(info,{entry,port:0})});
 assert.equal(result.editor,version,JSON.stringify(result));
 assert.deepEqual(await read(),before);
 assert.equal(sha(await service.asset(id,p.versions[0].id)),sha(bytes));
 assert.deepEqual(await readdir(delivery),['claim.png']);
 assert.deepEqual(await readFile(join(delivery,'claim.png')),bytes);
});

test('独立制作记录按原工作流检查调用及迟到回执，未打开工程也不遗漏',async t=>{
 const {location,service,id,read}=await fixture(t);
 const p=await read();
 const directory=join(location.root,'.canvas-component-production');
 await mkdir(directory);
 const file=join(directory,id+'_'+p.pages[0].id+'_'+'a'.repeat(64)+'.json');
 const workflow={version:'black-white-pair-ui-assets-2026-12-16',fingerprint:'a'.repeat(64)};
 const check=()=>location.prepareUpdate(new ProjectService(location.root),{workflows:[workflow]});
 const record={workflow,summary:{reserved_calls:2,call_limit:6},members:[{stages:[{status:'deferred_timeout'}]}]};
 await writeFile(file,JSON.stringify(record));
 await assert.rejects(check(),/组件制作/);
 assert.deepEqual(JSON.parse(await readFile(file)),record);
 record.members[0].stages[0].status='committed';
 await writeFile(file,JSON.stringify(record));
 const unlock=await check();
 unlock();
 assert.equal(service.current(id).name,'原工程');
});

test('临时文件写入时另一程序改动原工程，切换保存拒绝替换',async t=>{
 const {service,id,location,file,read}=await fixture(t);
 const external={...await read(),name:'外部工具'};
 service.projectFileIO={async writeFile(path,bytes){
  await writeFile(path,bytes);await writeFile(file,JSON.stringify(external));
 }};
 const p=service.current(id);
 p.name='待确认编辑';p.revision++;
 await assert.rejects(location.prepareUpdate(service,{workflows:[]}),/冲突/);
 assert.deepEqual(await read(),external);
 assert.equal(p.name,'待确认编辑');
});

test('切换核对工程冻结批次中的设计与增量工作流版本及摘要',async t=>{
 const {service,id,location}=await fixture(t);
 const dir=join(service.directory(id),'.creative-batches');
 await mkdir(dir);
 const design={version:'project-restyle-v7',sha256:'a'.repeat(64)};
 const incremental={version:'component-reuse-v3',sha256:'b'.repeat(64)};
 const scope={batchId:id,projectId:id,workflows:{design,incremental}};
 await writeFile(join(dir,id+'.json'),JSON.stringify({scope,hash:sha(JSON.stringify(scope)),paused:true}));
 const check=(...workflows)=>location.prepareUpdate(service,{workflows});
 const candidate=[design,incremental].map(({version,sha256})=>({version,fingerprint:sha256}));
 await assert.rejects(check(candidate[1]),/project-restyle-v7/);
 await assert.rejects(check(candidate[0],{...candidate[1],fingerprint:design.sha256}),/component-reuse-v3/);
 (await check(...candidate))();
 await writeFile(join(dir,id+'.json'),JSON.stringify({scope,hash:sha(JSON.stringify(scope)),paused:true,
  progress:{A:{state:'failed',unknown:true}}}));
 await assert.rejects(check(...candidate),/未知回执/);
});

test('本地排队和已暂停订阅核对原工作流后允许切换，在途及待回执仍阻止',async t=>{
 const {service,id,location}=await fixture(t);
 const p=service.current(id);
 const workflow={name:'change-ui-style',version:'change-ui-style-v1',fingerprint:'a'.repeat(64)};
 const task={context:{projectId:id},id:'A',status:'queued',workflow};
 p.projectDialogue={tasks:[task],controls:[{stage:'dialogue-analysis',requestId:'A',state:'paused'}]};
 const check=async(workflows=[workflow])=>{
  await service.save(id);
  return location.prepareUpdate(service,{workflows});
 };
 await assert.rejects(check([]),/工作流/);
 (await check())();
 task.inFlight=true;
 await assert.rejects(check(),/在途/);
 task.inFlight=false;
 task.pendingReturn=true;
 await assert.rejects(check(),/回执/);
 task.pendingReturn=false;
 task.status='unknown';
 await assert.rejects(check(),/回执/);
});

import {randomUUID} from 'node:crypto';
import {createLayeredImageVersions,writeLayeredImageVersionSnapshot} from '../../src/editor/image-version-layered.js';
import {describePageLayout} from '../../src/editor/page-export.js';

test('回退副本保留斜线文字、图版布局与本机修订图片，清除外部路径',async t=>{
 const {options,read,version}=await switchSetup(t);
 const {id}=await read(),service=new ProjectService(options.root);
 await service.open(id);
 const bytes=encodeRgbaPng(1,1,Buffer.from([180,40,20,255]));
 await service.importPng(id,{name:'手修图',bytes});
 await service.addText(id,{content:'/100'});
 const project=service.current(id),page=project.pages[0],instance=page.instances.find(l=>l.type==='image');
 project.components[0].sourcePath=join(options.root,'外部.png');
 const node={id:randomUUID(),versionId:randomUUID(),kind:'layered',name:'/帮助',layeredSnapshot:true,preview:{width:640,height:480}};
 page.imageVersionCanvas={nodes:[node]};
 const ref={projectId:id,pageId:page.id,nodeId:node.id,versionId:node.versionId};
 await writeLayeredImageVersionSnapshot(service,ref,{layout:describePageLayout(project,page),assets:[{versionId:instance.versionId,componentId:instance.componentId,bytes}]});
 await service.save(id);
 const plan=await prechecked(options);
 const result=await activateSwitch(plan,{run:options.run,launch:async input=>{if(input.version===version)throw Error('启动超时');}});
 const copy=new ProjectService(result.recoveryRoot),opened=await copy.open(id);
 assert.equal(opened.pages[0].instances.find(l=>l.type==='text').content,'/100');
 assert.equal(opened.pages[0].imageVersionCanvas.nodes[0].name,'/帮助');
 assert.equal(opened.components[0].sourcePath,undefined);
 const layered=createLayeredImageVersions(copy,{});
 const {layout}=await layered.layers(ref);
 assert.equal(layout.layers.find(l=>l.type==='image').versionId,instance.versionId);
 assert.deepEqual(await layered.asset(id,sha(bytes)),bytes);
});

test('缺少工程预检时底层切换拒绝预建的空目录，保留原市场',async t=>{
 const {options,calls}=await switchSetup(t);
 const root=join(options.privateDirectory,'empty');
 await mkdir(root);
 await assert.rejects(prepareSwitch({...options,root}),/预检/);
 assert.deepEqual(await readdir(root),[]);
 assert.deepEqual(calls,[]);
});

test('正式启动入口通过 IPC 交回目录错误，保留退出码兜底且不泄露路径',async t=>{
 const {dir,location}=await fixture(t);
 const root=join(dir,'private-name');
 await mkdir(root);
 await writeFile(location.configFile,JSON.stringify({schemaVersion:1,directory:root}));
 const {createServer}=await import('node:net');
 const listener=createServer();
 await new Promise(done=>listener.listen(0,'127.0.0.1',done));
 const port=listener.address().port;
 await new Promise(done=>listener.close(done));
 const options={entry:resolve('src/editor/start.js'),node:process.execPath,port,
  env:{...process.env,LOCALAPPDATA:dir,XDG_DATA_HOME:dir,LAYERSCENE_EDITOR_ROOT:'',LAYERSCENE_EDITOR_PORT:String(port)}};
 await assert.rejects(launchEditor({dir,root,version:'1.0.0'},options),error=>
  error.code==='DATA_UNRECOGNIZED'&&error.stage==='data'&&!error.message.includes(dir));
 assert.deepEqual(await readdir(root),[]);
 const entry=join(dir,'exit.mjs');
 await writeFile(entry,"console.error('secret');process.exit(7)");
 await assert.rejects(launchEditor({dir,root},{...options,entry}),/提前退出，代码 7/);
});

import {readOperation,reconcileStartup} from '../../src/editor/plugin-update-status.js';
import {saveProgress,planHash,requireBackupSpace} from '../../src/editor/plugin-switch.js';

test('仅允许有效的原预检，拦截工程、备份、来源和计划变化',async t=>{
 const {options,file,calls,read}=await switchSetup(t);
 const plan=await prechecked(options);
 await assert.rejects(prepareSwitch({...options,operationId:'other'}),/预检/);
 await assert.rejects(activateSwitch({...plan},{run:options.run}),/预检/);
 const data=await readFile(file);
 await writeFile(file,JSON.stringify({...await read(),name:'外部修改'}));
 await assert.rejects(activateSwitch(plan,{run:options.run}),/工程内容变化/);
 await writeFile(file,data);
 await writeFile(join(plan.folder,'projects','.layerscene-data.json'),'modified');
 await assert.rejects(activateSwitch(plan,{run:options.run}),/工程备份/);
 options.preflight();
 await assert.rejects(prepareSwitch(options),/预检/);
 assert.deepEqual(calls,[]);
});

test('原配置仍完好时，配置备份丢失也必须在切换前停止',async t=>{
 const {options,calls}=await switchSetup(t);
 const name='client-connection.json';
 await writeFile(join(options.privateDirectory,name),'{"connection":"local"}');
 const plan=await prechecked(options);
 await rm(join(plan.folder,name));
 await assert.rejects(activateSwitch(plan,{run:options.run,launch:async()=>{}}),/配置备份/);
 assert.deepEqual(calls,[]);
});

test('升级恢复只使用活动交接对应的计划，拒绝混用旧计划或失效的操作编号',async t=>{
 const {options,calls}=await switchSetup(t);
 const plan=await prechecked(options),directory=join(plan.privateDirectory,'updates');
 const ticket={folder:plan.folder,owner:2147483647,worker:2147483647,operationId:plan.operationId,
  migrated:true,planHash:planHash(plan)};
 const active=join(directory,'active.json'),converted=join(plan.folder,'installer-plan.json');
 await writeFile(active,JSON.stringify(ticket));
 await writeFile(converted,JSON.stringify(plan));
 await assert.rejects(readOperation(directory),/交接记录/);
 const marked={...plan,migrated:true};
 await writeFile(converted,JSON.stringify(marked));
 await writeFile(active,JSON.stringify({...ticket,planHash:planHash(marked)}));
 assert.equal((await readOperation(directory)).interrupted,true);
 await writeFile(active,JSON.stringify({...ticket,planHash:planHash(marked),operationId:'other'}));
 await assert.rejects(readOperation(directory),/交接记录/);
 assert.deepEqual(calls,[]);
});

test('活动进程和安装中断保持保护，备份后安全中断可在原服务启动时核对收尾',async t=>{
 const {options,calls}=await switchSetup(t);
 const plan=await prechecked(options),directory=join(plan.privateDirectory,'updates');
 const lock=join(directory,'active.json');
 const mark=async pid=>writeFile(lock,JSON.stringify({owner:pid,worker:pid,folder:plan.folder,operationId:plan.operationId,planHash:planHash(plan)}));
 await mark(process.pid);
 await saveProgress(plan,{phase:'已受理',installed:plan.current,editor:plan.current});
 const receipt=await readOperation(directory);
 assert.equal(receipt.operationId,plan.operationId);
 assert.equal(receipt.interrupted,false);
 assert.ok(!JSON.stringify(receipt).includes('宿主'));
 await assert.rejects(reconcileStartup(directory,options),/交接/);
 await mark(2147483647);
 for(const phase of ['安装','启动']){
  await saveProgress(plan,{phase,installed:null,editor:null});
  assert.equal((await readOperation(directory,plan.operationId)).interrupted,true);
  await assert.rejects(reconcileStartup(directory,options),/保留/);
  assert.ok(await readFile(lock));
 }
 await saveProgress(plan,{phase:'已受理',installed:plan.current,editor:plan.current});
 await reconcileStartup(directory,options);
 assert.equal((await readOperation(directory)).phase,'已停止');
 assert.ok(await readFile(join(plan.folder,'reconciled.json')));
 assert.deepEqual(calls,[]);
});

test('新版复验后中断只核对安装，按编号读取旧记录且兼容旧版画布成功回执',async t=>{
 const {options,calls}=await switchSetup(t);
 const plan=await prechecked(options),directory=join(plan.privateDirectory,'updates');
 await activateSwitch(plan,{run:options.run,launch:async()=>{}});
 await writeFile(join(directory,'active.json'),JSON.stringify({owner:2147483647,worker:2147483647,
  folder:plan.folder,operationId:plan.operationId,planHash:planHash(plan)}));
 await reconcileStartup(directory,{...options,old:join(plan.home,'plugins/cache/layerscene-local/layerscene',plan.version),current:plan.version});
 assert.equal(calls.length,3);
 await writeFile(join(directory,'switch.json'),JSON.stringify({folder:join(directory,'switch-old'),id:'legacy',
  installed:plan.current,editor:plan.current,target:plan.current,message:'sensitive'}));
 const latest=await readOperation(directory);
 assert.equal(latest.operationId,'switch-old');
 assert.equal(latest.phase,'已复验');
 assert.ok(!JSON.stringify(latest).includes('sensitive'));
 assert.equal((await readOperation(directory,plan.operationId)).installedVersion,plan.version);
 assert.equal(await readOperation(directory,'missing'),null);
});

test('交接仅接受本次身份的首个错误，忽略子进程提供的任意详情',async t=>{
 const {dir,location}=await fixture(t);
 const entry=join(dir,'errors.mjs');
 await writeFile(entry,[
  "process.send({phase:'failed',nonce:'other',code:'PORT_IN_USE',stage:'port'});",
  "process.send({phase:'failed',nonce:process.env.LAYERSCENE_UPDATE_NONCE,code:'DEPENDENCIES',stage:'dependencies',message:'private token'});",
  "process.send({phase:'failed',nonce:process.env.LAYERSCENE_UPDATE_NONCE,code:'PORT_IN_USE',stage:'port'});"
 ].join('\n'));
 await assert.rejects(launchEditor({dir,root:location.root},{entry,node:process.execPath}),error=>
  error.code==='DEPENDENCIES'&&!error.message.includes('private'));
});

test('备份按实际可用空间判断，不使用卷总容量',()=>{
 assert.throws(()=>requireBackupSpace({bsize:4096,bavail:1,blocks:1000},4097),/空间不足/);
 requireBackupSpace({bsize:4096,bavail:2},4097);
});

test('启动交接报告端口占用，原监听服务保持运行',async t=>{
 const {dir,location}=await fixture(t);
 const {createServer}=await import('node:net');
 const listener=createServer(socket=>socket.end());
 await new Promise(done=>listener.listen(0,'127.0.0.1',done));
 t.after(()=>listener.close());
 const port=listener.address().port;
 await assert.rejects(launchEditor({dir,root:location.root},{entry:resolve('src/editor/start.js'),port,node:process.execPath,
  env:{...process.env,LOCALAPPDATA:dir,XDG_DATA_HOME:dir,LAYERSCENE_EDITOR_PORT:String(port)}}),
  error=>error.code==='PORT_IN_USE'&&error.stage==='port');
 assert.ok(listener.listening);
});

for(const changed of [false,true])test('回退时旧 MCP 占用的缓存只允许原字节残留，外部修改保留 '+changed,async t=>{
 const {options,version,previous}=await switchSetup(t);
 const plan=await prechecked(options);
 let installed=false;
 const run=async args=>{
  if(args[0]!=='add')return options.run(args);
  // 模拟 CLI 重新安装时重新创建旧缓存，禁止它接触未经核对的文件。
  if(installed)await rename(options.old,join(plan.folder,'residue'));
  const result=await options.run(args);
  if(result.version===version){
   installed=true;
   await mkdir(options.old);
   await writeFile(join(options.old,'server.mjs'),changed?'other':await readFile(join(plan.backup,'server.mjs')));
  }
  return result;
 };
 const result=await activateSwitch(plan,{run,launch:async({version:active})=>{
  if(active===version)throw Object.assign(Error('依赖失败'),{code:'DEPENDENCIES',stage:'dependencies'});
 }});
 assert.equal(plan.previous,previous);
 assert.equal(result.failure.code,'DEPENDENCIES');
 assert.equal(result.rollback.ok,!changed);
 if(changed){
  assert.equal(await readFile(join(options.old,'server.mjs'),'utf8'),'other');
  assert.match(result.rollback.failure.reason,/未备份/);
 }else assert.equal(result.editor,options.current);
});

test('预检同时保护全局风格库和用户设置，备份后更改即停止',async t=>{
 const {options}=await switchSetup(t);
 const styles=join(options.privateDirectory,'.global-styles');
 await mkdir(styles,{recursive:true});
 await writeFile(join(styles,'styles.json'),'风格库');
 await writeFile(join(options.privateDirectory,'image-runtime.json'),'配置');
 await writeFile(join(options.privateDirectory,'client-connection.json'),'连接设置');
 await writeFile(join(options.privateDirectory,'windows-session.json'),'登录记录');
 const plan=await prechecked(options);
 assert.equal(await readFile(join(plan.folder,'.global-styles','styles.json'),'utf8'),'风格库');
 assert.equal(await readFile(join(plan.folder,'image-runtime.json'),'utf8'),'配置');
 assert.equal(await readFile(join(plan.folder,'client-connection.json'),'utf8'),'连接设置');
 assert.equal(await readFile(join(plan.folder,'windows-session.json'),'utf8'),'登录记录');
 await writeFile(join(styles,'styles.json'),'外部变动');
 await assert.rejects(activateSwitch(plan,{run:options.run}),/变化/);
});

for(const stage of ['已移除旧登记','已登记新版','已安装新版'])test('中断后沿用原备份继续切换 · '+stage,async t=>{
 const {options,version,calls}=await switchSetup(t);
 const plan=await prechecked(options);
 const {run}=options;
 await writeFile(join(plan.folder,'executing.json'),JSON.stringify({operationId:plan.operationId}));
 await run(['marketplace','remove','layerscene-local']);
 if(stage!=='已移除旧登记')await run(['marketplace','add',plan.target]);
 if(stage==='已安装新版')await run(['add','layerscene@layerscene-local']);
 let launched=0;
 const result=await activateSwitch(plan,{run,resume:true,launch:async input=>{assert.equal(input.version,version);launched++;}});
 assert.equal(launched,1);
 assert.equal(result.phase,'已复验');
 assert.equal(result.folder,plan.folder);
 assert.equal(calls.filter(c=>c[0]==='add').length,1);
});

test('同一安装包重新运行复用已完成的备份文件，保留原操作号',async t=>{
 const {options}=await switchSetup(t);
 options.resumable=true;
 const plan=await prechecked(options);
 const file=join(plan.backup,'plugin.json');
 const {stat}=await import('node:fs/promises');
 const original=await stat(file);
 await rm(join(plan.backup,'canvas.json'));
 const next=await prechecked(options);
 assert.deepEqual(next,plan);
 assert.equal((await stat(file)).ino,original.ino);
 assert.ok((await stat(join(plan.backup,'canvas.json'))).size);
});

test('旧画布备份后写计划中断，重验项目和插件后接续原目录并保留残缺记录',async t=>{
 const {options}=await switchSetup(t);
 const plan=await prechecked(options);
 const partial='{"version":';
 await writeFile(join(plan.folder,'plan.json'),partial);
 options.resumable=true;
 options.resumeFolder=plan.folder;
 const restored=await prechecked(options);
 assert.equal(restored.folder,plan.folder);
 const saved=(await readdir(plan.folder)).find(name=>name.startsWith('legacy-'));
 assert.equal(await readFile(join(plan.folder,saved),'utf8'),partial);
 assert.deepEqual(JSON.parse(await readFile(join(plan.folder,'plan.json'))),JSON.parse(JSON.stringify(restored)));
});

test('升级标记仅在写入完成后独占发布，写入中断和并发竞争保留原操作',async t=>{
 const {createUpdateFile}=await import('../../src/editor/plugin-updates.js');
 const {dir}=await fixture(t);
 const path=join(dir,'active.json');
 const original='{"operationId":"ok"}';
 async function* partial(){
  yield '{"operationId":';
  await assert.rejects(readFile(path),{code:'ENOENT'});
  throw Error('写入中断');
 }
 await assert.rejects(createUpdateFile(path,partial()),/写入中断/);
 await assert.rejects(readFile(path),{code:'ENOENT'});
 await createUpdateFile(path,original);
 await assert.rejects(createUpdateFile(path,'{}'),{code:'EEXIST'});
 assert.equal(await readFile(path,'utf8'),original);
 assert.equal((await readdir(dir)).filter(name=>name.startsWith('active.json.')).length,0);
});

for(const changed of ['原样','旧版记录','副本已编辑','操作不符','备份已改'])test('回退中断后只接续已核实的同一份兼容副本 · '+changed,async t=>{
 const {resumeRollback}=await import('../../src/editor/plugin-switch.js');
 const {options,version,previous,calls,market,read}=await switchSetup(t);
 const plan=await prechecked(options),original=await read(),folder=plan.folder,dir=join(plan.privateDirectory,'updates');
 const run=async args=>{
  if(args[2]===previous)throw Error('模拟回退时中断');
  return options.run(args);
 };
 const failed=await activateSwitch(plan,{run,launch:async input=>{
  assert.equal(input.version,version);throw Error('模拟新版启动失败');
 }});
 assert.equal(failed.phase,'恢复失败');
 const marker=join(dir,'recovery.json'),record=JSON.parse(await readFile(marker));
 const file=join(record.root,original.id,'project.json');
 const ticket={folder,operationId:plan.operationId,planHash:planHash(plan),worker:2147483647,owner:2147483647};
 await writeFile(join(dir,'active.json'),JSON.stringify(ticket));
 if(changed==='旧版记录'){
  await writeFile(join(folder,'switch.json'),JSON.stringify({...failed,phase:'恢复'}));
  await writeFile(marker,JSON.stringify({operationId:record.operationId,root:record.root,original:record.original,version:record.version}));
 }
 if(changed==='副本已编辑')await writeFile(file,JSON.stringify({...original,name:'手工调整'}));
 if(changed==='操作不符')await writeFile(marker,JSON.stringify({...record,operationId:randomUUID()}));
 if(changed==='备份已改')await writeFile(join(plan.backup,'plugin.json'),'{}');
 const initial=calls.length,opened=[];
 const retry=()=>resumeRollback(plan,{run:options.run,launch:async input=>opened.push(input)});
 if(['原样','旧版记录'].includes(changed)){
  const done=await retry();
  assert.equal(done.phase,'已回退');
  assert.equal(done.rollback.ok,true);
  assert.equal(market(),previous);
  assert.equal(done.editor,options.current);
  assert.deepEqual(opened,[{dir:options.old,root:record.root,version:options.current,recovery:true}]);
 }else{
  await assert.rejects(retry(),/回退|兼容副本|备份/);
  assert.equal(calls.length,initial);
  assert.deepEqual(opened,[]);
 }
 assert.equal((await readdir(folder)).filter(name=>name.startsWith('recovery-')).length,1);
 assert.deepEqual(await read(),original);
});

for(const kind of ['文件未写完','清单未写完','缺文件','内容被替换'])test('新版缓存写入中断后，核对过的残件通过原命令回退 · '+kind,async t=>{
 const {options,version,calls,previous,market,read}=await switchSetup(t);
 const plan=await prechecked(options),{run}=options,original=await read();
 await writeFile(join(plan.folder,'executing.json'),JSON.stringify({operationId:plan.operationId}));
 await run(['marketplace','remove','layerscene-local']);
 await run(['marketplace','add',plan.target]);
 await run(['add','layerscene@layerscene-local']);
 const name=kind==='清单未写完'?'plugin.json':'server.mjs';
 const file=join(plan.home,'plugins/cache/layerscene-local/layerscene',version,name);
 const bytes=await readFile(file);
 if(kind==='缺文件')await rename(file,join(plan.folder,'test-missing'));
 else await writeFile(file,kind==='内容被替换'?'foreign':bytes.subarray(0,bytes.length-12));
 const launch=[],before=calls.length;
 const retry=()=>activateSwitch(plan,{run,resume:true,launch:async item=>launch.push(item)});
 if(kind==='内容被替换'){
  await assert.rejects(retry(),/缓存|未备份/);
  assert.equal(calls.length,before);assert.equal((await readFile(file)).toString(),'foreign');
  assert.equal(launch.length,0);
 }else{
  const result=await retry();
  assert.equal(result.phase,'已回退',result.message);
  assert.equal(market(),previous);
  assert.deepEqual(launch.map(r=>[r.version,r.recovery]),[[plan.current,true]]);
  assert.equal(calls.slice(before).filter(c=>c[0]==='add').length,1);
 }
 assert.deepEqual(await read(),original);
});

for(const scenario of ['直接回退','接续回退','新版缓存待核对'])test('新版市场文件丢失时按缓存状态保护原安装 · '+scenario,async t=>{
 const {resumeRollback}=await import('../../src/editor/plugin-switch.js');
 const {options,previous,calls,market,read}=await switchSetup(t);
 const plan=await prechecked(options),original=await read(),opened=[];
 const launch=async input=>opened.push(input);
 const run=async args=>{
  if(args[0]==='add'&&market()===plan.target){
   if(scenario==='新版缓存待核对')await options.run(args);
   await rename(join(plan.target,'layerscene','server.mjs'),join(plan.folder,'test-missing.mjs'));
   throw Error('安装时目标市场文件丢失');
  }
  if(scenario==='接续回退'&&args[2]===previous)throw Error('回退时中断');
  return options.run(args);
 };
 let result=await activateSwitch(plan,{run,launch});
 if(scenario!=='直接回退'){
  assert.equal(result.phase,'恢复失败');
  const ticket={folder:plan.folder,operationId:plan.operationId,planHash:planHash(plan),worker:2147483647,owner:2147483647};
  await writeFile(join(plan.privateDirectory,'updates','active.json'),JSON.stringify(ticket));
  const retry=()=>resumeRollback(plan,{run:options.run,launch});
  if(scenario==='新版缓存待核对'){
   const before=calls.length;
   await assert.rejects(retry(),/目标发布/);
   assert.equal(calls.length,before);
   assert.equal(market(),plan.target);
   assert.equal(opened.length,0);
   assert.deepEqual(await read(),original);
   return;
  }
  result=await retry();
 }
 assert.equal(result.phase,'已回退',result.message);
 assert.equal(market(),previous);
 assert.equal(calls.filter(args=>args[0]==='add').length,0);
 assert.deepEqual(opened,[{dir:options.old,root:result.recoveryRoot,version:plan.current,recovery:true}]);
 assert.deepEqual(await read(),original);
});

for(const state of ['缺文件','原样','未知文件','执行编号变化','签名来源不符','已有新版缓存'])test('安装回执未写入恢复阶段，中断后核验签名包和现场 · '+state,async t=>{
 const {resumeRollback,saveProgress}=await import('../../src/editor/plugin-switch.js');
 const {options,previous,market,read,calls}=await switchSetup(t);
 const plan=await prechecked(options),original=await read();
 const signedMarket=join(plan.folder,'signed-market');
 await cp(plan.target,signedMarket,{recursive:true});
 const active={folder:plan.folder,operationId:plan.operationId,planHash:planHash(plan),worker:2147483647,owner:2147483647};
 await writeFile(join(plan.privateDirectory,'updates','active.json'),JSON.stringify(active));
 await writeFile(join(plan.folder,'executing.json'),JSON.stringify({operationId:state==='执行编号变化'?randomUUID():plan.operationId}));
 await saveProgress(plan,{phase:'安装',installed:null,editor:null});
 await options.run(['marketplace','remove','layerscene-local']);
 await options.run(['marketplace','add',plan.target]);
 if(state==='已有新版缓存')await options.run(['add','layerscene@layerscene-local']);
 if(state!=='原样')await rename(join(plan.target,'layerscene','server.mjs'),join(plan.folder,'missing-file.mjs'));
 if(state==='未知文件')await writeFile(join(plan.target,'custom.js'),'custom');
 if(state==='签名来源不符')await writeFile(join(signedMarket,'layerscene','server.mjs'),'unrelated');
 const opened=[],before=calls.length;
 const retry=()=>resumeRollback(plan,{run:options.run,signedMarket,launch:async entry=>opened.push(entry)});
 if(state==='缺文件'){
  const result=await retry();
  assert.equal(result.phase,'已回退',result.message);
  assert.equal(market(),previous);
  assert.deepEqual(opened,[{dir:options.old,root:result.recoveryRoot,version:plan.current,recovery:true}]);
  assert.equal(calls.filter(c=>c[0]==='add').length,0);
 }else{
  await assert.rejects(retry(),/回退|原操作|执行|未备份|签名|候选/);
  assert.equal(calls.length,before);
  assert.equal(market(),plan.target);
  assert.equal(opened.length,0);
  assert.equal(JSON.parse(await readFile(join(plan.folder,'switch.json'))).phase,'安装');
 }
 assert.deepEqual(await read(),original);
});
