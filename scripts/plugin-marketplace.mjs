import {cp,lstat,mkdir,mkdtemp,readFile,readdir,rename,rm} from 'node:fs/promises';
import {isAbsolute,join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const repository=fileURLToPath(new URL('../plugins',import.meta.url));
const manifest=join('.agents','plugins','marketplace.json');
const name='layerscene-local';

export async function marketRoot(run){
 const {marketplaces}=await run(['marketplace','list']);
 const matches=marketplaces.filter(item=>item.name===name);
 if(!matches.length)return null;
 if(matches.length!==1||!isAbsolute(matches[0].root))throw new Error('无法确认唯一的 layerscene-local 来源');
 return resolve(matches[0].root);
}

export async function pluginDirectory(dir){
 if(!dir)throw new Error('本机尚未登记 layerscene-local 来源');
 const data=JSON.parse(await readFile(join(dir,manifest),'utf8'));
 const [plugin]=data.plugins;
 if(data.name!==name||data.plugins.length!==1||plugin?.name!=='layerscene'||
    plugin.source?.source!=='local'||plugin.source.path!=='./layerscene')
  throw new Error('请核对 layerscene-local 来源及其唯一的叠境插件');
 return join(dir,'layerscene');
}

// 只处理已确认的本地来源。CLI 返回后重新读登记，避免把命令执行成功当作切换成功。
export async function selectMarket(run,expected,target){
 const current=await marketRoot(run);
 if(current&&relative(current,target)==='')return;
 // Codex 将 # 后的部分解释为 Git 引用。切换前确保新旧本地目录都能重新登记。
 if(target.includes('#')||current?.includes('#'))throw new Error('本地发布源路径含有 #，Codex 无法登记该路径');
 if(current){
  if(!expected||relative(current,expected)!=='')throw new Error('来源已被其他操作改变，已保留当前登记 '+current);
  await run(['marketplace','remove',name]);
 }
 await run(['marketplace','add',target]);
 const actual=await marketRoot(run);
 if(!actual||relative(actual,target)!=='')throw new Error('Codex 未登记目标发布源 '+target);
}

// 已发布目录保持原样。检查运行文件，避免同一版本指向另一份实现。
export async function compareFiles(expected,actual,{ignoreReadme=false}={}){
 async function files(dir){
  const names=[];
  for(const entry of await readdir(dir,{recursive:true,withFileTypes:true})){
   const path=relative(dir,join(entry.parentPath,entry.name));
   if(entry.isSymbolicLink())throw new Error('插件目录包含链接 '+path);
   if(entry.isFile()&&!(ignoreReadme&&path==='README.md'))names.push(path);
  }
  return names.sort();
 }
 const a=await files(expected),b=await files(actual);
 if(a.join('\n')!==b.join('\n'))throw new Error('插件文件清单不一致 '+actual);
 for(const path of a){
  const left=await readFile(join(expected,path)),right=await readFile(join(actual,path));
  if(!left.equals(right))throw new Error('插件文件内容不一致 '+path);
 }
}

export async function prepareMarket(releaseRoot,version,verify){
 const parent=resolve(releaseRoot,version),target=join(parent,'plugins');
 const existing=await lstat(target).catch(error=>{if(error.code!=='ENOENT')throw error;});
 async function check(dir){
  const plugin=await pluginDirectory(dir);
  await verify(plugin);
  await compareFiles(join(repository,'layerscene'),plugin,{ignoreReadme:true});
 }
 if(existing){
  if(!existing.isDirectory())throw new Error('发布目录异常 '+target);
  await check(target);
  return target;
 }
 await mkdir(parent,{recursive:true});
 const staging=await mkdtemp(join(parent,'.prepare-'));
 try{
  await cp(join(repository,manifest),join(staging,manifest));
  await cp(join(repository,'layerscene'),join(staging,'layerscene'),{recursive:true});
  await check(staging);
  await rename(staging,target);
 }catch(error){
  await rm(staging,{recursive:true,force:true});
  throw error;
 }
 return target;
}
