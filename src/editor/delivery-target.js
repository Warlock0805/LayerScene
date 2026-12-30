import {basename,dirname,join,relative} from 'node:path';
import {constants,copyFile,lstat,mkdir,readdir,rename} from 'node:fs/promises';
import {localPath,readSource,sourceDirectory} from './canvas-sources.js';
import {deliveryFolders,projectFolder} from './project-delivery-record.js';

const reserved=new Set([...Object.values(deliveryFolders),projectFolder,'manifest.json']);
export const hasDeliveryFiles=names=>names.some(name=>reserved.has(name.toLowerCase()));

export async function deliveryEntries(service,directory){
 const info=await lstat(directory).catch(error=>{if(error.code!=='ENOENT')throw error;});
 if(!info)return null;
 if(!info.isDirectory()||info.isSymbolicLink())throw service.editError('交付目录已被占用，请核对原目录。',409);
 return (await readdir(directory)).sort();
}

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
 if(!hasDeliveryFiles(existingNames))return {parent,directory,existingNames};
 const receipt=await readSource(service,join(directory,'manifest.json'),8*1024*1024,directory)
  .then(bytes=>JSON.parse(bytes)).catch(()=>null);
 if(receipt?.deliveryId===id)return {parent,directory};
 return {parent:directory,directory:join(directory,name)};
}

// 另一批交付可能已经移走，不能再用现有文件推断原来是否使用了编号子目录。
export async function reissueTarget(service,value,{directory,deliveryId}){
 const request=await deliveryTarget(service,value,deliveryId,false);
 const named='叠境工程交付-'+deliveryId,output=artOutput(directory);
 const exact=!relative(request.directory,directory);
 const child=output&&!relative(output,request.directory)&&!relative(join(output,named),directory);
 const direct=basename(directory)===named&&!relative(request.parent,directory);
 if(!exact&&!child&&!direct)throw service.editError('请在工程交付中选择原交付位置重新导出。',409);
 const existingNames=await deliveryEntries(service,directory);
 if(existingNames&&hasDeliveryFiles(existingNames))throw service.editError('原交付目录的内容已变化，请重新核对。',409);
 const parent=dirname(directory);
 return {parent,directory,existingNames,createParent:!existingNames&&(directory===output||parent===output)};
}

// 预建目录保留原有资料和权限，交付名称必须空闲。最后独占写入回执。
export async function publishDelivery(service,staging,{directory,existingNames},includeProject=false){
 if(!existingNames)return rename(staging,directory);
 const info=await lstat(directory);
 if(!info.isDirectory()||info.isSymbolicLink()||JSON.stringify((await readdir(directory)).sort())!==JSON.stringify(existingNames))
  throw service.editError('交付目录已变化，请保留现有内容并重新核对。',409);
 const moved=[];
 try{
  for(const name of [...Object.values(deliveryFolders),...(includeProject?[projectFolder]:[])]){
   await rename(join(staging,name),join(directory,name));
   moved.push(name);
  }
  await copyFile(join(staging,'manifest.json'),join(directory,'manifest.json'),constants.COPYFILE_EXCL);
 }catch(error){
  for(const name of moved.reverse())await rename(join(directory,name),join(staging,name));
  throw error;
 }
}
