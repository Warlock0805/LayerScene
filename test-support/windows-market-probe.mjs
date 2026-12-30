// 通过标准输入交给包内 Node，仅从其工作目录加载随附模块。
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createWorkflowRuntime} from './app/src/editor/component-runtime.js';
import {inspectBundledPlugin,validCanvasCommand} from './app/src/editor/plugin-compatibility.js';
import {componentGuide} from './app/src/editor/creative-component-plan.js';
import {designGuide} from './app/src/editor/creative-policy.js';
import {openDataLocation} from './app/src/editor/data-location.js';
import {createEditorServer} from './app/src/editor/server.js';

const runtime=createWorkflowRuntime();
const result=await runtime.settingsStatus();
assert.ok(result.ready,JSON.stringify(result.issues));
assert.equal(result.dependencies.python.executable.toLowerCase(),join(process.cwd(),'runtime/python/python.exe').toLowerCase());
assert.equal(result.dependencies.pillow.actual,'10.3.0');
for(const rule of result.workflows)assert.ok(rule.ready,rule.message);
assert.equal((await componentGuide()).version,'component-reuse-v5');
assert.equal((await designGuide()).version,'project-restyle-v1');
const commands=JSON.parse(await readFile('mcp.json'));
assert.ok(validCanvasCommand(commands.mcpServers.layerscene,JSON.parse(await readFile('plugin.json')).version));
assert.equal((await inspectBundledPlugin()).observation.status,'ready');
const python=await runtime.imagePython();
execFileSync(python,['-B','-c','import canvas_skill_file_scope; from PIL import ImageFont; ImageFont.load_default()']);
for(const rule of ['black-white-pair-ui-assets','change-ui-style']){
 const {root}=await runtime.requireBundledWorkflow(rule);
 execFileSync(python,['-B',join(root,rule==='change-ui-style'?'scripts/ui_style_job.py':'scripts/workflow_guard.py'),'--help']);
}
console.log('随附依赖可用');
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdir,writeFile} from 'node:fs/promises';
import {encodeRgbaPng,samplePng} from './app/src/editor/png.js';
import {recolorPng} from './app/src/editor/recolor.js';
import {ensureCanvasEditor,resolveEditorLaunch,recordEditorLaunch,installationReply} from './editor-launch.mjs';
const oldRoot=join(process.env.USERPROFILE,'用户 工程');
const data=await openDataLocation();
const expected=join(process.cwd(),'app/src/editor/start.js');
if(data.state().source==='default'){
 assert.equal((await resolveEditorLaunch(4325)).entryPath,expected);
 await recordEditorLaunch(data.privateDirectory,{port:4325,entryPath:join(process.env.USERPROFILE,'旧版失效.js'),dataRoot:oldRoot});
 const revived=await resolveEditorLaunch(4325);
 assert.equal(revived.entryPath,expected);
 assert.equal(revived.dataRoot,oldRoot);
 await recordEditorLaunch(data.privateDirectory,{port:4325,entryPath:expected});
 await mkdir(oldRoot);
 await writeFile(join(oldRoot,'.layerscene-data.json'),'{"schemaVersion":1}');
 await data.selectExisting({directory:oldRoot});
}
// 临时用户目录中的独立模块测试。真实用户与登录入口另由 Windows 安装验收覆盖。
const location=await openDataLocation({identity:{allowed:true,role:'windows-user',interactive:true}});
assert.equal(location.root.toLowerCase(),oldRoot.toLowerCase());
await assert.rejects(location.inspectMigration({directory:join(process.cwd(),'runtime','数据')}),/安装目录/);
const start=async server=>{
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 return new URL('http://127.0.0.1:'+server.address().port);
};
const occupied=createServer((req,res)=>{res.setHeader('X-LayerScene-Canvas','1');res.end();});
const bad=await start(occupied);
try{
 await assert.rejects(ensureCanvasEditor(bad),/不兼容.*保存.*关闭/);
 assert.ok(occupied.listening);
}finally{occupied.close();}
const server=createEditorServer({root:location.root,dataLocation:location});
const origin=await start(server);
try{
 await assert.rejects(ensureCanvasEditor(origin),/登录用户或安装位置不符/);
 server.installationReply=headers=>installationReply(headers,{directory:process.cwd(),privateDirectory:location.privateDirectory});
 await ensureCanvasEditor(origin);
 const html=await (await fetch(origin)).text();
 const token=html.match(/name="editor-token" content="([^"]+)"/)[1];
 for(const name of ['app.js','feedback.js','feedback-report.js','runtime-settings.js','style.css']){
  assert.equal((await fetch(new URL(name,origin))).status,200,name);
 }
 const environment=await (await fetch(new URL('/api/feedback/environment',origin),{headers:{'x-layerscene-token':token}})).json();
 assert.equal(environment.productVersion,JSON.parse(await readFile('plugin.json')).version);
 const call=async(path,body)=>{
  const res=await fetch(new URL('/api/projects'+path,origin),{method:body?'POST':'GET',
   headers:{'content-type':'application/json','x-layerscene-token':token},body:JSON.stringify(body)});
  if(res.headers.get('content-type')?.startsWith('application/zip'))return Buffer.from(await res.arrayBuffer());
  const result=await res.json();
  assert.ok(res.ok,JSON.stringify(result));
  return result;
 };
 const original=encodeRgbaPng(8,8,Buffer.alloc(8*8*4,Buffer.from([44,109,214,255])));
 const {png:changedPng}=recolorPng(original,{target:'#D44952'});
 assert.deepEqual([...samplePng(changedPng,8,8).subarray(0,4)],[212,73,82,255]);
 const png=changedPng.toString('base64');
 if(data.state().source==='default'){
  const p=await call('',{name:'本地工程',width:128,height:128});
  await call('/'+p.id+'/import',{name:'线框.png',png,pageId:p.pages[0].id});
  const changed=await call('/'+p.id+'/text',{content:'重开可见'});
  await call('/'+p.id+'/save',{expectedRevision:changed.revision});
  const pageId=p.pages[0].id,creative='/'+p.id+'/creative';
  await call('/'+p.id+'/references',{pageId,name:'原图.png',role:'structure',canvasAction:'replace',png});
  const {scopeDigest}=await call(creative+'/scope');
  const batch=await call(creative+'/freeze',{operationId:crypto.randomUUID(),stage:'observe',pageIds:[pageId],explicitIds:[pageId],scopeDigest});
  const {batches:[{command}]}=await call(creative+'/scope');
  assert.ok(command.startsWith("& '"+process.execPath+"' "),command);
  assert.ok(batch.prompt.includes(command));
  assert.equal(batch.budget,0);
  console.log('已保存');
 }else{
  const projects=await call('');
  assert.deepEqual(projects.map(p=>p.name),['本地工程']);
  const base='/'+projects[0].id;
  const p=await call(base+'/open',{});
  assert.ok(JSON.stringify(p.pages).includes('重开可见'));
  const backup=await call(base+'/backup',{});
  assert.ok(backup.files.some(f=>f.base64===png));
  const archive=await call(base+'/export-selection',{pageId:p.pages[0].id,revision:p.revision,versionIds:[p.versions[0].id]});
  assert.ok(archive.includes(changedPng));
  assert.ok(archive.includes(Buffer.from('layout.json')));
  console.log('已重开并备份');
 }
}finally{server.closeAllConnections();server.close();}
