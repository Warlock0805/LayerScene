import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {zipFiles} from '../src/editor/zip.js';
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

async function collectApplication(){
 await include('plugins/.agents/plugins/marketplace.json','.agents/plugins/marketplace.json');
 await include('docs/plugin-install-windows.md','安装与恢复说明.md');
 files.set('layerscene/app/package.json',json({type:'module',version:product,layersceneRelease:true}));
 await inspectSource();
 for(const name of ['codex-editing','reference-planning','style-pages','suite-plan','visual-drafts','scene-assembly','component-generation','component-image-coordination',
  'adr/0003-project-and-interface-conversations','adr/0006-design-and-component-conversations','adr/0008-current-chat-coordination'])await include('docs/'+name+'.md');
 for(const name of ['AGENTS.md','CONTEXT.md','scripts/open-editor-folder.ps1','src/editor/bundled-workflows.json'])await include(name);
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
  config.mcpServers.layerscene.command='${PLUGIN_ROOT}/runtime/node/node.exe';
  files.set(name,json(config));
 }
}

async function collectWorkflows(){
 const {createWorkflowRuntime,historicalReleases}=await import('../src/editor/component-runtime.js');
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
 const release={schemaVersion:1,productVersion:product,tag:'v'+product,commit:git('rev-parse','HEAD'),pluginVersion:product,editorVersion:product,
  protocolVersion:'2024-11-05',requiredCapabilities:['layerscene_open_canvas','layerscene_component_observation'],workflows,
  platform:'win32',arch:'x64',runtimeVersions:versions,minReadableSchema:1,writableSchema:1,requiredMigrations:[],
  files:[...files].map(([path,data])=>({path,size:data.length,sha256:sha(data)}))};
 files.set('release.json',json(release));
 const zip=zipFiles(files);
 const name='LayerScene-'+product+'-win-x64.zip';
 await writeFile(join(output,name),zip,{flag:'wx'});
 console.log(JSON.stringify({name,size:zip.length,sha256:sha(zip),files:files.size,commit:release.commit}));
}finally{await rm(stage,{recursive:true,force:true});}
