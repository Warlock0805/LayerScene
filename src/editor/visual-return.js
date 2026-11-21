import {createHash} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {ProjectError} from './project-service.js';
import {pngSize} from './png.js';

export const visualReturnLimit=80*1024*1024;
export const visualReturnParametersFile='tool-parameters.json';
const pngLimit=25*1024*1024;
const dataPrefix='data:image/png;base64,';
const base64=/^[A-Za-z0-9+/=\r\n]+$/;
const fail=(message,status=400)=>{throw new ProjectError(message,status);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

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
