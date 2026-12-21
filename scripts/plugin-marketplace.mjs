import {cp,lstat,mkdir,mkdtemp,rename,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const repository=fileURLToPath(new URL('../plugins',import.meta.url));
const manifest=join('.agents','plugins','marketplace.json');
import {compareFiles,pluginDirectory} from '../src/editor/plugin-marketplace.js';
export {marketRoot,pluginDirectory,selectMarket,compareFiles} from '../src/editor/plugin-marketplace.js';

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
