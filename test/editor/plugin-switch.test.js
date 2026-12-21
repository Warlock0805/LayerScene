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
 const options={home,old,run,root:location.root,privateDirectory:location.privateDirectory,current,
  candidate:{id:'candidate-abcdef',files,release:{productVersion:version}}};
 return {options,version,previous,file,read,calls,market:()=>market};
}
test('宿主切换使用独立来源，保留备份并验证真实安装，重复执行仅核对',async t=>{
 const {options,previous,version,calls,market,read}=await switchSetup(t);
 const plan=await prepareSwitch(options);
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
 const plan=await prepareSwitch(options);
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
 const plan=await prepareSwitch(options);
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
 const plan=await prepareSwitch(options);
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
 await cp(source,old,{recursive:true});
 let registered=previous;
 const run=async args=>{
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
 const plan=await fromPackage.prepareSwitch({candidate:{...candidate,id:'candidate-abcdef'},current,home,old,privateDirectory:location.privateDirectory,root:location.root,run});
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
 const plan=await prepareSwitch(options);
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
