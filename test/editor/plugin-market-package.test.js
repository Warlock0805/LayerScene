import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm,mkdir,rename} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {openEditorPage} from '../../test-support/editor-page.js';
import {startTestServer} from '../../test-support/test-server.js';

const inputs=process.env.LAYERSCENE_WINDOWS_INPUTS;
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function scratch(t){
 const dir=await mkdtemp(join(tmpdir(),'叠境 发行-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 return dir;
}

test('安装包仅接受锁定的完整依赖，缺包时不产生可供安装的文件',async t=>{
 const dir=await scratch(t);
 assert.throws(()=>execFileSync(process.execPath,['scripts/build-plugin-market.mjs',dir,dir],{stdio:'pipe'}),/node-v24\.22\.2-win-x64\.zip/);
 assert.deepEqual(await readdir(dir),[]);
});
test('实际市场 ZIP 在中文空格目录从随附入口运行，无系统 PATH 或个人 Skill', {skip:!inputs},async t=>{
 const dir=await scratch(t);
 const product=await json('plugins/layerscene/plugin.json');
 const zip=join(dir,'LayerScene-'+product.version+'-win-x64.zip');
 execFileSync(process.execPath,['scripts/build-plugin-market.mjs',inputs,dir],{stdio:'pipe'});
 const market=join(dir,'安装 来源');
 await mkdir(market);
 execFileSync('tar',['-xf',zip],{cwd:market});
 const release=await json(join(market,'release.json'));
 assert.equal(release.productVersion,product.version);
 assert.ok(release.projectFeatures.includes('manual-revision-v1'));
 assert.equal((await json(join(market,'.agents/plugins/marketplace.json'))).plugins[0].source.path,'./layerscene');
 const names=release.files.map(f=>f.path);
 for(const name of ['安装与恢复说明.md','layerscene/app/src/editor/start.js','layerscene/app/public/editor/index.html','layerscene/app/scripts/open-editor-folder.ps1',
  'layerscene/resources/creative-workflow/component-reuse-v3/SKILL.md','layerscene/runtime/node/LICENSE','layerscene/runtime/python/LICENSE.txt',
  'layerscene/runtime/python/pillow-10.3.0.dist-info/LICENSE','layerscene/.codex-plugin/plugin.json'])assert.ok(names.includes(name),name);
 for(const {path,size,sha256} of release.files){
  assert.doesNotMatch(path,/\b(?:test|scope\.json|\.env|node_modules|__pycache__|confirmation-fixture|\.runtime|auth\.json|project\.json|user-settings|\.git)\b|\.(log|tmp|bak|png|jpg|map)$/i);
  const bytes=await readFile(join(market,path));
  if(/\.(?:md|json|html|js|mjs|py)$/i.test(path))assert.ok(!/[a-z]:[\\/](?:Users|LayerScene)[\\/]|01a[0-9a-f]{5}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|sk-[a-z0-9]{30,}/i.test(bytes.toString()),path);
  assert.equal(bytes.length,size,path);
  assert.equal(sha(bytes),sha256,path);
 }
 let plugin=join(market,'layerscene');
 const env={PATH:'',SystemRoot:process.env.SystemRoot,LOCALAPPDATA:join(dir,'个人 空间'),USERPROFILE:dir,CODEX_HOME:join(dir,'账号')};
 const launch=async file=>{
  const config=(await json(join(plugin,file))).mcpServers.layerscene;
  const expand=s=>s.replaceAll('${PLUGIN_ROOT}',plugin);
  assert.equal(config.command,'./runtime/node/node.exe');
  const command=resolve(plugin,config.command);
  assert.equal(command,join(plugin,'runtime/node/node.exe'));
  const reply=execFileSync(command,config.args.map(expand),{cwd:expand(config.cwd),env,encoding:'utf8',
   input:'{"jsonrpc":"2.0","id":1,"method":"initialize"}\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n'});
  const messages=reply.trim().split('\n').map(JSON.parse);
  assert.equal(messages.find(m=>m.id===1).result.serverInfo.version,product.version);
  assert.ok(messages.find(m=>m.id===2).result.tools.some(tool=>tool.name==='layerscene_component_observation'));
 };
 await launch('mcp.json');
 await launch('.mcp.json');
 const probe=async()=>execFileSync(join(plugin,'runtime/node/node.exe'),['--input-type=module','-'],{
  input:await readFile('test-support/windows-market-probe.mjs'),cwd:plugin,env,encoding:'utf8',timeout:60000,windowsHide:true});
 assert.match(await probe(),/已保存/);
 const again=join(dir,'新版');
 await mkdir(again);
 execFileSync('tar',['-xf',zip],{cwd:again});
 plugin=join(again,'layerscene');
 assert.match(await probe(),/已重开并备份/);
 const list=async path=>(await readdir(path,{recursive:true,withFileTypes:true})).filter(f=>f.isFile()).length;
 assert.equal(await list(again),names.length+1);
 assert.equal(await list(market),names.length+1);
 const {createEditorServer}=await import(pathToFileURL(join(plugin,'app/src/editor/server.js')));
 const {server,origin}=await startTestServer(()=>createEditorServer({root:join(dir,'空白 工程'),componentOptions:{runtimeOptions:{inspectCanvasPlugin:null}}}));
 try{
  const page=await openEditorPage({origin});
  try{
   if(!page.$('#project-onboarding')?.hidden)await page.click('#project-onboarding-later');
   await page.click('#runtime-settings-button');
   assert.match(page.$('#runtime-settings-status').textContent,/已就绪/);
   assert.match(page.$('#runtime-python-guide').textContent,/随附/);
   assert.equal(page.$('#runtime-python-download').hidden,true);
   await page.click('#runtime-settings-back');
   assert.equal(page.$('#runtime-settings').hidden,true);
  }finally{await page.dispose();}
 }finally{server.closeAllConnections();await new Promise(done=>server.close(done));}
 await rename(join(plugin,'runtime/python/python.exe'),join(dir,'隔离.exe'));
 const issue=execFileSync(join(plugin,'runtime/node/node.exe'),['--input-type=module','-'],{
  input:"import {createWorkflowRuntime} from './app/src/editor/component-runtime.js'; console.log((await createWorkflowRuntime().prepareSettings()).operation.message);",
  cwd:plugin,env,encoding:'utf8'});
 assert.match(issue,/可信市场 ZIP/);
 assert.ok(!names.includes('layerscene/app/src/editor/workflow-development.js'));
});
