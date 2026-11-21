import {createHash,randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {copyFile,link,lstat,readFile,realpath,stat,unlink,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {dirname,isAbsolute,join,relative,sep} from 'node:path';
import {ProjectError} from './project-service.js';
import {pngSize} from './png.js';

export const visualReturnLimit=80*1024*1024;
export const visualReturnParametersFile='tool-parameters.json';
export const visualReturnProtocol='native-png-return-v1';
export const nativeRawTemplateLimit=16*1024;
const pngLimit=25*1024*1024;
const dataPrefix='data:image/png;base64,';
const base64=/^[A-Za-z0-9+/=\r\n]+$/;
const fail=(message,status=400)=>{throw new ProjectError(message,status);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

export function nativeImagePath(hint){
 if(typeof hint!=='string')return null;
 return /(?:^|\n)Generated images are saved to [^\r\n]+? as ([^\r\n]+\.png) by default\.(?:\r?\n|$)/.exec(hint)?.[1]??null;
}

export async function installVisualReturnFile(path,bytes){
 const temporary=join(dirname(path),`.visual-return-${randomUUID()}.tmp`);
 try{
  await writeFile(temporary,bytes,{flag:'wx',mode:0o600});
  try{
   try{await link(temporary,path);}catch(error){
    if(!['EPERM','ENOTSUP','EOPNOTSUPP','ENOSYS'].includes(error.code))throw error;
    await copyFile(temporary,path,constants.COPYFILE_EXCL);
   }
  }catch(error){
   if(error.code!=='EEXIST')throw error;
   const info=await lstat(path);
   if(info.isDirectory())fail('视觉稿保存路径被目录占用，排除占用后可恢复保存',500);
   if(!info.isFile()||info.size!==bytes.length||!bytes.equals(await readFile(path)))
    fail('既有视觉稿返回与本次字节不同，拒绝覆盖',409);
  }
 }finally{await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}

export async function archiveNativeVisualReturn(storage,result,imagesRoot=join(process.env.CODEX_HOME||join(homedir(),'.codex'),'generated_images')){
 const template=result.generatedReturn?.template;
 if(typeof template!=='string'||Buffer.byteLength(template)>nativeRawTemplateLimit||result.png?.pointer!=='/image_url'||result.png.encoding!=='data-url')
  fail('本机工具返回清单无效');
 let object;
 try{object=JSON.parse(template);}catch{fail('本机工具返回清单无法解析');}
 const file=nativeImagePath(object?.output_hint);
 if(!object||object.image_url!==null||!file||!isAbsolute(file))fail('缺少实际工具返回中的本机 PNG 路径');
 const location=path=>{
  const parts=path.split(sep);
  return parts.length===2&&/^[0-9a-f-]{36}$/i.test(parts[0])&&/^exec-[0-9a-f-]{36}\.png$/i.test(parts[1]);
 };
 if(!location(relative(imagesRoot,file)))fail('工具返回图片不在宿主生图目录',409);
 const actual=await realpath(file);
 if(!location(relative(await realpath(imagesRoot),actual)))fail('工具返回图片路径与宿主生图目录不匹配',409);
 const info=await lstat(file);
 if(!info.isFile()||info.size>pngLimit)fail('宿主原始 PNG 必须是 25 MB 以内的文件');
 const bytes=await readFile(actual),size=pngSize(bytes);
 if(sha(bytes)!==result.png.sha256)fail('宿主 PNG 与本次图片工具返回摘要不符',409);
 object.image_url=dataPrefix+bytes.toString('base64');
 const raw=Buffer.from(JSON.stringify(object));
 if(sha(raw)!==result.rawResultSha256)fail('完整工具返回与实际生成回执摘要不符',409);
 await installVisualReturnFile(storage.rawResultPath,raw);
 return {bytes,size};
}

export async function readVisualReturn(path,expected){
 const info=await stat(path);
 if(!info.isFile()||info.size>visualReturnLimit)fail('原始结果 JSON 须为 80 MB 以内的完整文件');
 const bytes=await readFile(path),sha256=sha(bytes);
 if(expected!==undefined&&sha256!==expected)fail('原始结果 JSON 摘要不符，停止接收并保全同一工具返回',409);
 let object;
 try{object=JSON.parse(bytes.toString('utf8'));}catch{fail('原始结果 JSON 无法完整解析，停止并保全同一工具返回');}
 return {bytes,sha256,object};
}

function pointerValue(object,pointer){
 if(typeof pointer!=='string'||(pointer!==''&&!pointer.startsWith('/')))fail('请指定实际返回 PNG 的 JSON Pointer');
 let value=object;
 for(const segment of pointer===''?[]:pointer.slice(1).split('/').map(value=>value.replaceAll('~1','/').replaceAll('~0','~'))){
  if(!value||typeof value!=='object'||!Object.hasOwn(value,segment))fail('PNG 的 JSON Pointer 在完整原始返回中不存在');
  value=value[segment];
 }
 return value;
}

const pngPath=value=>value.length<=32767&&isAbsolute(value)&&/\.png$/i.test(value);

export async function decodeVisualPng(object,source){
 const value=pointerValue(object,source?.pointer);
 let bytes;
 if(typeof value==='string'&&source.encoding==='data-url'&&value.startsWith(dataPrefix)&&base64.test(value.slice(dataPrefix.length)))
  bytes=Buffer.from(value.slice(dataPrefix.length),'base64');
 else if(typeof value==='string'&&source.encoding==='base64'&&base64.test(value))bytes=Buffer.from(value,'base64');
 else if(typeof value==='string'&&source.encoding==='path'&&pngPath(value)){
  const info=await stat(value);
  if(!info.isFile()||info.size>pngLimit)fail('返回 PNG 超过 25 MB 或不是文件');
  bytes=await readFile(value);
 }else fail('须用实际返回的 JSON Pointer 明确指定 PNG 数据或绝对文件路径；不能猜测返回结构');
 const size=pngSize(bytes),sha256=sha(bytes);
 if(source.sha256!==undefined&&sha256!==source.sha256)fail('原始 PNG 摘要不符，停止接收并保全同一工具返回',409);
 return {bytes,sha256,size};
}

export function findVisualPng(object){
 const pending=[{pointer:'',value:object}],found=[];
 while(pending.length){
  const {pointer,value}=pending.pop();
  if(typeof value==='string'){
   const encoding=value.startsWith(dataPrefix)?'data-url':value.startsWith('iVBORw0KGgo')?'base64':pngPath(value)?'path':null;
   if(encoding)found.push({pointer,encoding});
  }else if(value&&typeof value==='object'){
   for(const [key,child] of Object.entries(value))pending.push({pointer:pointer+'/'+key.replaceAll('~','~0').replaceAll('/','~1'),value:child});
  }
 }
 if(found.length!==1)fail('完整返回已保存。请按实际返回指定唯一 PNG 字段后补存同一次图片');
 return found[0];
}
