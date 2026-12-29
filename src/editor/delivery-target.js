import {basename,dirname,join,relative} from 'node:path';
import {constants,copyFile,lstat,mkdir,readdir,rename} from 'node:fs/promises';
import {localPath,readSource,sourceDirectory} from './canvas-sources.js';
import {deliveryFolders} from './project-delivery-record.js';

export function artOutput(path){
 for(let dir=path;dir&&dirname(dir)!==dir;dir=dirname(dir)){
  if(basename(dir).toLowerCase()==='art')return join(dir,'UI','AI输出');
 }
}

export async function deliveryTarget(service,value,id,create=true){
 const path=localPath(service,value),name='叠境工程交付-'+id,output=artOutput(path);
 if(!output||![output,dirname(output),dirname(dirname(output))].some(p=>relative(path,p)==='')){
  const parent=await sourceDirectory(service,value);
  return {parent,directory:join(parent,name)};
 }
 const root=await sourceDirectory(service,dirname(dirname(output))),parent=join(root,'UI'),directory=join(parent,'AI输出');
 if(create)await mkdir(parent,{recursive:true});
 for(const dir of [parent,directory]){
  const stat=await lstat(dir).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(!stat)return {parent,directory};
  if(!stat.isDirectory()||stat.isSymbolicLink())throw service.editError('请核对 UI 和 AI输出 目录，需为本机普通文件夹。');
 }
 const existingNames=(await readdir(directory)).sort();
 const reserved=new Set([...Object.values(deliveryFolders),'manifest.json']);
 if(!existingNames.some(name=>reserved.has(name.toLowerCase())))return {parent,directory,existingNames};
 const receipt=await readSource(service,join(directory,'manifest.json'),8*1024*1024,directory)
  .then(bytes=>JSON.parse(bytes)).catch(()=>null);
 if(receipt?.deliveryId===id)return {parent,directory};
 return {parent:directory,directory:join(directory,name)};
}

// 预建目录保留原有资料和权限，三个交付名称必须空闲。最后独占写入回执。
export async function publishDelivery(service,staging,{directory,existingNames}){
 if(!existingNames)return rename(staging,directory);
 const info=await lstat(directory);
 if(!info.isDirectory()||info.isSymbolicLink()||JSON.stringify((await readdir(directory)).sort())!==JSON.stringify(existingNames))
  throw service.editError('交付目录已变化，请保留现有内容并重新核对。',409);
 const moved=[];
 try{
  for(const name of Object.values(deliveryFolders)){
   await rename(join(staging,name),join(directory,name));
   moved.push(name);
  }
  await copyFile(join(staging,'manifest.json'),join(directory,'manifest.json'),constants.COPYFILE_EXCL);
 }catch(error){
  for(const name of moved.reverse())await rename(join(directory,name),join(staging,name));
  throw error;
 }
}
