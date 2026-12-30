import {execFile} from 'node:child_process';
import {cp, mkdir, mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {basename, join, relative, resolve} from 'node:path';
import {compareFiles,marketRoot,pluginDirectory,prepareMarket,selectMarket} from './plugin-marketplace.mjs';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual, promisify} from 'node:util';
import {compatibility, installedPlugin, listTools, validCanvasCommand} from '../src/editor/plugin-compatibility.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const readJson=async path=>JSON.parse(await readFile(path,'utf8'));
const packageVersion=/^\d+\.\d+\.\d+$/;
const references=text=>new Set(text.match(/\blayerscene_\w+/g));
const difference=(expected,actual)=>[...expected].filter(name=>!actual.has(name));

function compareNames(expected,actual){
 const missing=difference(expected,actual),extra=difference(actual,expected);
 return [missing.length&&'缺少 '+missing.join('、'),extra.length&&'多出 '+extra.join('、')].filter(Boolean);
}

export async function inspectPackage(dir){
 const {version,tools}=await listTools(dir);
 if(typeof version!=='string'||!packageVersion.test(version))throw new Error('MCP 版本无效');
 for(const file of ['plugin.json','.codex-plugin/plugin.json']){
  const manifest=await readJson(join(dir,file));
  if(manifest.name!=='layerscene'||manifest.version!==version)
   throw new Error(`${file} 的 ${manifest.name} ${manifest.version} 与 MCP layerscene ${version} 不一致`);
  if(file.startsWith('.')&&manifest.mcpServers!=='./.mcp.json')throw new Error('请核对插件的 .mcp.json 入口');
 }
 for(const file of ['mcp.json','.mcp.json']){
  const command=(await readJson(join(dir,file))).mcpServers?.layerscene;
  if(!validCanvasCommand(file.startsWith('.')?{type:'stdio',...command}:command,version))
   throw new Error(file+' 未指向标准画布入口');
 }
 const config=await readJson(join(dir,'canvas.json'));
 if(!isDeepStrictEqual(config,{mode:'canvas',origin:'http://127.0.0.1:4325/'}))throw new Error('请核对正式画布地址和模式');
 const chat=new Set(),panel=new Set(),byName=new Map();
 for(const tool of tools){
  const {name,inputSchema}=tool;
  if(!/^layerscene_\w+$/.test(name)||inputSchema?.type!=='object')throw new Error('工具名称或参数无效 '+name);
  if(byName.has(name))throw new Error('重复注册 '+name);
  const {visibility,resourceUri}=tool._meta?.ui??{};
  if(visibility!==undefined&&(!Array.isArray(visibility)||!visibility.length||
    visibility.some(v=>!['app','model'].includes(v))))throw new Error('可见范围无效 '+name);
  const appOnly=visibility&&!visibility.includes('model');
  if(appOnly&&!resourceUri)throw new Error('缺少面板地址 '+name);
  (appOnly?panel:chat).add(name);
  byName.set(name,{inputSchema,visibility,resourceUri});
 }
 return {version,tools,chat,panel,byName};
}

async function checkCallers(dir,source){
 // 使用独立的调用方清单，即使三份 server.mjs 同时漏注册也能发现。
 for(const [file,names] of [['skills/open-canvas/SKILL.md',source.chat],['batch-workbench-panel.html',source.panel]]){
  const expected=references(await readFile(join(dir,file),'utf8'));
  const errors=compareNames(expected,names);
  if(!expected.size)throw new Error(file+' 未引用叠境工具');
  if(errors.length)throw new Error(file+' 与工具可见范围不符，'+errors.join('，'));
 }
}

export async function inspectSource(dir=join(root,'plugins','layerscene')){
 const source=await inspectPackage(dir);
 await checkCallers(dir,source);
 for(const check of Object.values(compatibility(source.version,source.tools))){
  if(check.status==='blocked')throw new Error('仓库工具参数不完整，'+check.message);
 }
 return source;
}

function comparePackage(source,other){
 const errors=compareNames(new Set(source.byName.keys()),new Set(other.byName.keys()));
 if(source.version!==other.version)errors.unshift(`版本 ${other.version} 与仓库 ${source.version} 不一致`);
 for(const [name,expected] of source.byName){
  const actual=other.byName.get(name);
  if(!actual)continue;
  if(!isDeepStrictEqual(expected.inputSchema,actual.inputSchema))errors.push(name+' 参数 inputSchema 不一致');
  if(!isDeepStrictEqual(expected.visibility,actual.visibility)||expected.resourceUri!==actual.resourceUri)
   errors.push(name+' 可见范围或面板地址不一致');
 }
 if(errors.length)throw new Error(errors.join('，'));
}

export function verifyChat(source,names){
 if(!Array.isArray(names)||names.some(n=>typeof n!=='string'||!/^(?:mcp__layerscene__)?layerscene_\w+$/.test(n)))
  throw new Error('请提供当前聊天叠境工具名称的 JSON 数组');
 const actual=new Set(names.map(name=>name.replace(/^mcp__layerscene__/,'')));
 const errors=compareNames(source.chat,actual);
 if(actual.size!==names.length)errors.push('清单包含重复工具');
 if(errors.length)throw new Error('当前聊天'+errors.join('，')+'。请重新打开聊天或重启 Codex 后重查，仍有差异请检查插件启用状态和宿主可见范围。');
}

async function codex(args){
 const {stdout}=await promisify(execFile)(process.env.LAYERSCENE_CODEX_EXECUTABLE||'codex',
  ['plugin',...args,'--json'],{windowsHide:true,timeout:30000});
 return JSON.parse(stdout);
}

async function stage(label,action,tip){
 try{return await action();}
 catch(error){throw new Error(label+'检查失败。'+error.message+'。'+tip,{cause:error});}
}

async function verifyPublication(source,dir){
 comparePackage(source,await inspectPackage(dir));
 await checkCallers(dir,source);
}

async function verifyInstallation(source,home,log){
 await stage('本机安装',async()=>{
  const dir=await installedPlugin(home);
  if(!dir)throw new Error('未找到唯一且入口有效的安装');
  const installed=await inspectPackage(dir);
  if(basename(dir)!==installed.version)throw new Error('缓存目录与 MCP 版本不一致');
  comparePackage(source,installed);
  await checkCallers(dir,installed);
  log('安装版本及工具一致 '+dir);
 },'请更新本机叠境插件并重查。');
}

async function recover({run,home,previous,target,old,backup,log}){
 await selectMarket(run,target,previous);
 log('已核对原发布源 '+previous);
 const installed=await installedPlugin(home).catch(error=>{
  if(error.code!=='ENOENT')throw error;
 });
 if(installed===old){
  try{await compareFiles(backup,old);return;}catch{/* 按备份核对原来源后再恢复。 */}
 }
 // 本机缓存可能含有独立修订。只有原来源和备份逐文件一致时才重新安装。
 await compareFiles(backup,await pluginDirectory(previous));
 await run(['add','layerscene@layerscene-local']);
 if(await installedPlugin(home)!==old)throw new Error('未能恢复原安装路径');
 await compareFiles(backup,old);
 log('已恢复原安装 '+old);
}

async function upgradePlugin(source,{run,home,backupRoot,releaseRoot,log}){
 const previous=await marketRoot(run);
 await pluginDirectory(previous);
 const old=await installedPlugin(home);
 if(!old)throw new Error('无法确认唯一的现有安装，请先核对叠境插件缓存。');
 const current=await inspectPackage(old);
 if(basename(old)!==current.version)throw new Error('升级前缓存目录与 MCP 版本不一致，请核对现有安装。');
 const install=current.version!==source.version;
 if(!install){
  await stage('同版本安装',async()=>{
   comparePackage(source,current);
   await checkCallers(old,current);
  },'工具已变化，请提升版本并重新发布。');
 }else if(source.version.localeCompare(current.version,'en',{numeric:true})<=0){
  throw new Error('目标版本须高于当前安装 '+current.version);
 }
 const target=await stage('发布源',()=>prepareMarket(releaseRoot,source.version,
  dir=>verifyPublication(source,dir)),'请核对仓库和已有版本目录，已保留原来源。');
 const switching=relative(previous,target)!=='';
 if(!install&&!switching){
  log('发布源和当前安装已匹配，跳过切换和安装。');
  return;
 }
 await mkdir(backupRoot,{recursive:true});
 const folder=await mkdtemp(join(backupRoot,'upgrade-'));
 const backup=join(folder,current.version);
 await cp(old,backup,{recursive:true,errorOnExist:true,force:false});
 await compareFiles(old,backup);
 comparePackage(current,await inspectPackage(backup));
 await writeFile(join(folder,'marketplace.json'),JSON.stringify({previous,target,version:current.version},null,2)+'\n');
 log('已备份当前安装 '+backup);
 try{
  await selectMarket(run,previous,target);
  log('已核对目标发布源 '+target);
  if(install){
   const result=await run(['add','layerscene@layerscene-local']);
   if(result.version!==source.version)throw new Error('Codex 安装结果与目标版本不一致');
  }
  await verifyInstallation(source,home,log);
  const active=await marketRoot(run);
  if(!active||relative(active,target)!=='')throw new Error('安装后发布源发生变化');
  await verifyPublication(source,await pluginDirectory(active));
 }catch(error){
  try{await recover({run,home,previous,target,old,backup,log});}
  catch(recovery){
   throw new Error(`升级失败。${error.message}。恢复未完成。${recovery.message}。原来源 ${previous}，备份 ${backup}`,{cause:error});
  }
  throw new Error('升级失败，已核对原来源和安装。'+error.message,{cause:error});
 }
}

export async function checkPlugin({run=codex,home,chat,upgrade=false,backupRoot=join(root,'.runtime','codex-plugin-backups'),
 releaseRoot=join(root,'.runtime','codex-plugin-release'),log=console.log}={}){
 const source=await stage('仓库',()=>inspectSource(),'请核对版本、工具注册和调用方。');
 log(`仓库 ${source.version}，共 ${source.tools.length} 个工具，聊天 ${source.chat.size} 个，面板专用 ${source.panel.size} 个。`);
 if(upgrade)await upgradePlugin(source,{run,home,backupRoot,releaseRoot,log});
 else{
  await stage('发布源',async()=>{
   const dir=await pluginDirectory(await marketRoot(run));
   await verifyPublication(source,dir);
   log('发布源一致 '+dir);
  },'请核对本机来源并运行 npm run plugin:upgrade。');
  await verifyInstallation(source,home,log);
 }
 if(chat===undefined)log('当前聊天待核对。请在目标聊天中用 npm run plugin:verify 核对宿主实际公开的工具名。');
 else{
  verifyChat(source,chat);
  log('当前聊天工具与公开清单一致。');
 }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const args=process.argv.slice(2);
  if(args.length>1||args.length&&!['--chat-stdin','--upgrade'].includes(args[0]))
   throw new Error('用法 npm run plugin:check、npm run plugin:verify 或 npm run plugin:upgrade');
  let chat;
  if(args[0]==='--chat-stdin'){
   if(process.stdin.isTTY)throw new Error('请通过标准输入提供当前聊天的工具名称数组');
   let input='';
   for await(const chunk of process.stdin.setEncoding('utf8'))input+=chunk;
   if(!input.trim())throw new Error('当前聊天清单为空，无法完成验收');
   chat=JSON.parse(input.trim());
   if(!Array.isArray(chat))throw new Error('需要当前聊天的工具名称数组');
  }
  await checkPlugin({upgrade:args[0]==='--upgrade',chat});
 }catch(error){console.error(error.message);process.exitCode=1;}
}
