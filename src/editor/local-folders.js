import {mkdir,writeFile,rename,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {ProjectError} from './project-service.js';

export function localFolder(root,kind){
 if(!['projects','backups'].includes(kind))throw new ProjectError('请选择工程文件夹或备份文件夹');
 return kind==='projects'?resolve(root):resolve(root,'.backups');
}
const executeFile=promisify(execFile);
function startExplorer(path){
 return new Promise((accept,reject)=>{
  // 资源管理器是用户明确要求显示的交互窗口，不能继承后台辅助进程的隐藏启动标记。
  const child=spawn('explorer.exe',[path],{shell:false,windowsHide:false,stdio:'ignore'});
  child.once('error',reject);child.once('spawn',()=>{child.unref();accept();});
 });
}
export async function openSystemDirectory(path,{platform=process.platform,run=executeFile,launch=startExplorer}={}){
 path=resolve(path);
 if(platform==='win32'){
  await launch(path);
  const script=await readFile(new URL('../../scripts/open-editor-folder.ps1',import.meta.url),'utf8');
  for(let verification=0;verification<2;verification++){
   const result=await run('powershell.exe',['-NoProfile','-NonInteractive','-STA','-Command',script],{windowsHide:true,timeout:12000,maxBuffer:65536,env:{...process.env,LAYERSCENE_OPEN_FOLDER:path}});
   const receipt=JSON.parse(result.stdout.trim());
   if(receipt.opened!==true||resolve(receipt.path).toLowerCase()!==resolve(path).toLowerCase())throw new Error('未核对到目标文件夹窗口');
  }
 }else await run(platform==='darwin'?'open':'xdg-open',[path],{timeout:10000,maxBuffer:65536});
}
export async function openLocalFolder(root,input,openDirectory=openSystemDirectory){
 if(!input||Object.keys(input).some(k=>k!=='kind'))throw new ProjectError('只能打开固定的工程或备份文件夹');
 const path=localFolder(root,input.kind);
 try{await mkdir(path,{recursive:true});await openDirectory(path);}
 catch{throw new ProjectError('无法打开文件夹，请检查本机文件管理器及目录权限后重试',500);}
 return {kind:input.kind,path};
}
export async function retainLocalBackup(root,archive){
 const directory=localFolder(root,'backups');
 const temporary=join(directory,'.'+randomUUID()+'.tmp'),path=join(directory,'LayerScene-'+archive.id+'.layerscene.json');
 try{await mkdir(directory,{recursive:true});await writeFile(temporary,JSON.stringify(archive),{flag:'wx'});await rename(temporary,path);}
 catch{await rm(temporary,{force:true}).catch(()=>{});throw new ProjectError('备份文件保存失败，请检查备份目录权限及磁盘空间后重试',500);}
 return path;
}
