import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createWorkflowRuntime } from './component-runtime.js';
import { pngSize } from './png.js';

const script=fileURLToPath(new URL('./import-image-decode.py',import.meta.url));
export async function decodeImportImage(service,bytes,extension) {
 if(extension==='png')return {png:bytes,...pngSize(bytes),mime:'image/png'};
 const runtime=service.workflowRuntime??createWorkflowRuntime(),python=await runtime.imagePython();
 const png=await new Promise((resolve,reject)=>{
  const child=spawn(python,['-B',script,extension==='webp'?'WEBP':'JPEG'],{windowsHide:true,shell:false,env:{...process.env,PYTHONIOENCODING:'utf-8'},stdio:['pipe','pipe','pipe']});
  const chunks=[];let size=0,error='';
  const timer=setTimeout(()=>{child.kill();reject(new Error('图片解码超时，请核对图片后重试'));},30000);
  child.stdout.on('data',chunk=>{size+=chunk.length;if(size>25*1024*1024){child.kill();return;}chunks.push(chunk);});
  child.stderr.on('data',chunk=>{error=(error+chunk).slice(-3000);});
  child.stdin.on('error',()=>{});
  child.on('error',()=>{clearTimeout(timer);reject(new Error('图片解码依赖不可用，请打开“图片与组件依赖设置”准备图片解码依赖后重试'));});
  child.on('close',code=>{clearTimeout(timer);code===0&&size<=25*1024*1024?resolve(Buffer.concat(chunks)):reject(new Error(error||'图片解码失败或工作副本超过 25 MB'));});
  child.stdin.end(bytes);
 });
 return {png,...pngSize(png),mime:extension==='webp'?'image/webp':'image/jpeg'};
}
