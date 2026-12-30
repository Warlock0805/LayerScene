import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {projectFeatures} from '../src/editor/project-features.js';
import {zipFiles} from '../src/editor/zip.js';
import {bundledNodeCommand} from '../src/editor/plugin-release.js';
import {inspectSource} from './check-plugin.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const versions={node:'24.22.2',python:'3.11.9',pillow:'10.3.0'};
const locks={
 'node-v24.22.2-win-x64.zip':'ca1bff5d8ead13c9f2ea404a176db46bd430704d5b5113734049fa365e7799e2',
 'python-3.11.9-embed-amd64.zip':'009d6bf7e3b2ddca3d784fa09f90fe54336d5b60f0e0f305c37f400bf83cfd3b',
 'pillow-10.3.0-cp311-cp311-win_amd64.whl':'8eb0908e954d093b02a543dc963984d6e99ad2b5e36503d8a0aaf040505f747d'
};
async function readInputs(inputs){
 const archives=[];
 for(const [name,digest] of Object.entries(locks)){
  const bytes=await readFile(join(inputs,name));
  if(sha(bytes)!==digest)throw new Error(name+' 摘要不符，请重新获取官方文件');
  archives.push(bytes);
 }
 return archives;
}

if(process.argv.length!==4)throw new Error('请提供依赖目录和输出目录');
const archives=await readInputs(resolve(process.argv[2]));

const output=resolve(process.argv[3]);
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trimEnd();
const product=JSON.parse(await readFile(join(root,'plugins/layerscene/plugin.json'))).version;
if(!/^\d+\.\d+\.\d+$/.test(product))throw new Error('插件版本无效');
const tracked=new Set(git('ls-files','-z','src','public','resources','plugins').split('\0'));
const files=new Map();
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const include=async (file,path='layerscene/app/'+file)=>files.set(path,await readFile(join(root,file)));

// 仓库说明同时保存旧工程验收记录，按运行协议标题收集交接资料。
async function collectProtocols(){
 const sections={
  'codex-editing':['启动与操作','提交与上下文','认证回写','保护与恢复'],
  'reference-planning':['使用入口','清单与确认','文件与协议'],
  'style-pages':['规划、预览与确认','制作与装配','公共接口','上传转换复用边界'],
  'suite-plan':['当前界面设计建议','工作台操作','工程与公共接口','同聊天规划协议'],
  'visual-drafts':['操作入口','工程状态与原文件','当前工具契约','一次实际调用协议'],
  'scene-assembly':['编辑器操作','稳定归属与预算','公共工程接口','原子性与状态','页级文字与装配收尾'],
  'component-generation':['使用入口','权威与文件','认证协调协议','已保全候选的零调用复核','批次业务确认','未开始批次永久停止'],
  'component-image-coordination':['任务包与原成员映射','主聊天派发与图片协调者写入','原事务循环','收尾与扩展边界','独立后继的执行归属','原 owner 恢复核对','普通文字分类排除','原批次零新增调用接续']
 };
 for(const [name,titles] of Object.entries(sections)){
  const file='docs/'+name+'.md';
  const [heading,...parts]=(await readFile(join(root,file),'utf8')).split(/(?=^## )/m);
  const selected=titles.map(title=>{
   const item=parts.find(part=>part.split(/\r?\n/,1)[0]==='## '+title);
   if(!item)throw new Error(file+' 缺少 '+title);
   return item;
  });
  files.set('layerscene/app/'+file,Buffer.from([heading,...selected].join('')));
 }
 for(const adr of ['0003-project-and-interface-conversations','0006-design-and-component-conversations','0008-current-chat-coordination']){
  const file='docs/adr/'+adr+'.md';
  const content=(await readFile(join(root,file),'utf8')).split(/\r?\n/).filter(line=>!/^实施(状态|与验收)/.test(line));
  files.set('layerscene/app/'+file,Buffer.from(content.join('\n')));
 }
 files.set('layerscene/app/AGENTS.md',Buffer.from('# 叠境工程操作\n\n通过当前账号的已绑定聊天，核对本次工程、目标页面、资料摘要和授权范围。按任务绑定的随附工作流执行，保留用户原图、编辑与工程版本。按原请求回写成果，遇到版本冲突或调用状态待确认时保留现场并提示核对。\n'));
}

async function collectApplication(){
 await include('plugins/.agents/plugins/marketplace.json','.agents/plugins/marketplace.json');
 await include('docs/plugin-install-windows.md','安装与恢复说明.md');
 files.set('layerscene/app/package.json',json({type:'module',version:product,layersceneRelease:true}));
 await inspectSource();
 await collectProtocols();
 for(const name of ['CONTEXT.md','scripts/open-editor-folder.ps1','src/editor/bundled-workflows.json'])await include(name);
 for(const name of tracked){
  if(/^(?:src\/(?:editor|bridge)\/[\w-]+\.(?:js|mjs|py)|public\/(?:editor|bridge)\/[\w-]+\.(?:js|html|css))$/.test(name)&&
   !/(?:^|[/-])(?:test|fixture|debug|demo|mock|example|development)(?:[.-])/.test(name))await include(name);
  if(/^plugins\/layerscene\/(?:[\w-]+\.mjs|(?:entry|batch-workbench-panel)\.html|(?:\.codex-plugin\/)?plugin\.json|\.?mcp\.json|canvas\.json)$/.test(name)&&
   !name.endsWith('/confirmation-fixture.mjs'))await include(name,name.slice(8));
 }
 for(const name of ['layerscene/plugin.json','layerscene/.codex-plugin/plugin.json']){
  const manifest=JSON.parse(files.get(name));
  if(manifest.version!==product||manifest.name!=='layerscene')throw new Error(name+' 版本或名称不符');
  if(manifest.extensions)manifest.extensions['com.openai'].requires_local_executor=true;
  else manifest.requires_local_executor=true;
  files.set(name,json(manifest));
 }
 for(const name of ['layerscene/mcp.json','layerscene/.mcp.json']){
  const config=JSON.parse(files.get(name));
  config.mcpServers.layerscene.command=bundledNodeCommand(product);
  files.set(name,json(config));
 }
}

async function collectWorkflows(){
 const {createWorkflowRuntime,historicalReleases,previousCanvasEntry,canvasEntry0129}=await import('../src/editor/component-runtime.js');
 const runtime=createWorkflowRuntime({configFile:join(stage,'unused.json')});
 const workflows=[];
 async function add({version,fingerprint,root:directory,files:resources},name){
  const folder=directory.slice(root.length).replaceAll('\\','/').replace(/\/$/,'');
  const path=folder.startsWith('plugins/')?folder.slice(8):'layerscene/'+folder;
  for(const file of Object.keys(resources)){
   const key=folder+'/'+file;
   if(!tracked.has(key))throw new Error(key+' 未纳入版本管理');
   await include(key,path+'/'+file);
  }
  workflows.push({name,version,fingerprint,path});
 }
 for(const entry of tracked){
  const component=entry.match(/^resources\/component-workflow\/([^/]+)\/manifest.json$/);
  if(component){
   const {files:resources}=JSON.parse(await readFile(join(root,entry)));
   await add({...await runtime.requireWorkflowVersion(component[1]),files:{...resources,'manifest.json':true}},'black-white-pair-ui-assets');
  }
  const guide=entry.match(/^resources\/(?:creative|style)-workflow\/((?:component-assembly|component-reuse|project-restyle)-v\d+)\/SKILL\.md$/);
  if(guide){
   const path='layerscene/'+entry;
   await include(entry,path);
   workflows.push({name:guide[1].split('-v')[0],version:guide[1],fingerprint:sha(files.get(path)),path:path.slice(0,-9)});
  }
 }
 for(const name of ['change-ui-style','open-canvas']){
  await add(await runtime.requireBundledWorkflow(name),name);
  await add(await runtime.requireBundledWorkflow(name,historicalReleases[name]),name);
 }
 for(const entry of [previousCanvasEntry,canvasEntry0129])await add(await runtime.requireBundledWorkflow('open-canvas',entry),'open-canvas');
 return workflows;
}

async function collectRuntime(){
 const node=join(stage,'node'),python=join(stage,'python');
 for(const dir of [node,python])await mkdir(dir);
 const extract=async(cwd,input,...names)=>{
  await writeFile(join(stage,'input.zip'),input);
  execFileSync('tar',['-xf','../input.zip',...names],{cwd,windowsHide:true});
 };
 const prefix='node-v'+versions.node+'-win-x64/';
 await extract(node,archives[0],'--strip-components','1',prefix+'node.exe',prefix+'LICENSE');
 await extract(python,archives[1]);
 await extract(python,archives[2],'PIL','pillow-'+versions.pillow+'.dist-info/LICENSE');
 await rm(join(stage,'input.zip'));
 await writeFile(join(python,'python311._pth'),'python311.zip\n.\n../../app/src/editor\nimport site\n');
 await writeFile(join(python,'sitecustomize.py'),await readFile(join(root,'scripts/windows-sitecustomize.py')));
 for(const file of await readdir(stage,{recursive:true,withFileTypes:true})){
  if(!file.isFile())continue;
  const absolute=join(file.parentPath,file.name);
  const path=absolute.slice(stage.length+1).replaceAll('\\','/');
  if(path.startsWith('python/PIL/')&&!/\.(?:py|pyd)$/.test(path))continue;
  files.set('layerscene/runtime/'+path,await readFile(absolute));
 }
}

await mkdir(output,{recursive:true});
const stage=await mkdtemp(join(output,'.build-'));
try{
 await collectApplication();
 const workflows=await collectWorkflows();
 await collectRuntime();
 for(const [name,data] of files){
  if(!name.startsWith('layerscene/runtime/python/PIL/')&&/\.(?:md|json|html|js|mjs|py|css|ps1)$/i.test(name)&&
   /[a-z]:[\\/](?:Users|LayerScene)[\\/]|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|sk-[a-z0-9]{30,}/i.test(data.toString()))
   throw new Error(name+' 含本机路径、私有标识或凭据，请核对分发内容');
 }
 const release={schemaVersion:1,productVersion:product,tag:'v'+product,commit:git('rev-parse','HEAD'),pluginVersion:product,editorVersion:product,
  protocolVersion:'2024-11-05',requiredCapabilities:['layerscene_open_canvas','layerscene_component_observation'],workflows,
  platform:'win32',arch:'x64',runtimeVersions:versions,minReadableSchema:1,writableSchema:1,projectFeatures,requiredMigrations:[],
  files:[...files].map(([path,data])=>({path,size:data.length,sha256:sha(data)}))};
 files.set('release.json',json(release));
 const zip=zipFiles(files);
 const name='LayerScene-'+product+'-win-x64.zip';
 await writeFile(join(output,name),zip,{flag:'wx'});
 console.log(JSON.stringify({name,size:zip.length,sha256:sha(zip),files:files.size,commit:release.commit}));
}finally{await rm(stage,{recursive:true,force:true});}
