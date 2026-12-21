import {readFile,open,unlink} from 'node:fs/promises';
import {join,basename,dirname,isAbsolute} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ProjectError} from './project-service.js';
import {createHash,randomUUID} from 'node:crypto';
import {pngSize} from './png.js';
import {zipFiles} from './zip.js';
import {canvasWorkflowVersion} from './component-runtime.js';
import {description,diagnostics} from '../../public/editor/feedback-report.js';

async function version(){
 const path=basename(new URL('../../',import.meta.url).pathname)==='app'?'../../../plugin.json':'../../plugins/layerscene/plugin.json';
  try{
   const manifest=JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));
   if(manifest.name==='layerscene'&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(manifest.version))return manifest.version;
  }catch{}
 return '未知';
}

// 目录仅来自本机系统选择器。用户选择的路径走标准输出，不插入脚本。
async function chooseLocalDirectory(){
 const script=`
 $ErrorActionPreference = 'Stop'
 Add-Type -AssemblyName System.Windows.Forms
 $picker = New-Object System.Windows.Forms.FolderBrowserDialog
 try {
  $picker.Description = '选择本机文件夹保存叠境反馈包'
  $picker.ShowNewFolderButton = $false
  if ($picker.ShowDialog() -eq 'OK') {
   $dir = $picker.SelectedPath
   if ($dir -notmatch '^[A-Za-z]:' -or ([IO.DriveInfo]::new($dir)).DriveType -notin 'Fixed','Removable','Ram') { exit 1 }
   [Console]::Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($dir)))
  }
 } finally { $picker.Dispose() }`;
 try{
  const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-STA','-Command',script],{windowsHide:true});
  return Buffer.from(stdout,'base64').toString('utf8');
 }catch{throw new ProjectError('请选择可用的本机文件夹，并检查系统目录选择器权限。');}
}

export function createFeedback({chooseDirectory=chooseLocalDirectory,openDirectory,openFile=open}={}){
 const receipts=new Map();
 const product=version();
 async function environment(){
  return {platform:process.platform,arch:process.arch,productVersion:await product,pluginVersion:await product,
   workflowVersion:canvasWorkflowVersion,capabilities:{localEditor:'就绪',chat:'未知'}};
 }
 async function save(input){
  const env=await environment(),{operations,errors,omissions}=diagnostics(input.operations);
  const files=new Map([['问题描述.md',Buffer.from(description(input.fields))]]);
  function optional(key,name,content){
   if(input.include?.[key]===false)omissions.push(name+' 已取消');
   else if(!content)omissions.push(name+' 缺少记录');
   else files.set(name,Buffer.from(content));
  }
  optional('environment','environment.json',JSON.stringify(env,null,2));
  optional('operations','operations.json',operations.length&&JSON.stringify(operations,null,2));
  optional('errors','errors.log',errors.join('\n'));
  if(input.screenshot!==undefined){
   const prefix='data:image/png;base64,';
   if(typeof input.screenshot!=='string'||!input.screenshot.startsWith(prefix)||input.screenshot.length>32*1024*1024)
    throw new ProjectError('截图无效，请移除后重新选择。');
   const png=Buffer.from(input.screenshot.slice(prefix.length),'base64');
   pngSize(png);
   files.set('attachments/screenshot.png',png);
  }
  const directory=await chooseDirectory();
  if(!directory)return {cancelled:true};
  if(!isAbsolute(directory))throw new ProjectError('请选择本机目录');
  const feedbackId=randomUUID();
  const manifest={schemaVersion:1,feedbackId,productVersion:env.productVersion,createdAt:new Date().toISOString(),omissions,
   files:[...files].map(([path,data])=>({path,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}))};
  files.set('manifest.json',Buffer.from(JSON.stringify(manifest,null,2)));
  const path=join(directory,'LayerScene-'+feedbackId+'.zip');
  const archive=zipFiles(files);
  let handle;
  try{
   handle=await openFile(path,'wx');
   try{await handle.writeFile(archive);}finally{await handle.close();}
  }catch(error){
   if(handle)await unlink(path).catch(()=>{throw new ProjectError('写入失败，请手动检查目录中的未完成文件 '+basename(path));});
   if(error.code==='EEXIST')throw new ProjectError('同名反馈包已存在，请重试生成新编号。');
   if(error.code==='ENOSPC')throw new ProjectError('磁盘空间不足，请清理空间或选择其他本机目录后重试。');
   throw new ProjectError('反馈包写入失败，请检查目录权限后重试。');
  }
  if(receipts.size>=100)receipts.delete(receipts.keys().next().value);
  receipts.set(feedbackId,path);
  return {feedbackId,path};
 }
 async function reveal({feedbackId}){
  const path=receipts.get(feedbackId);
  if(!path)throw new ProjectError('回执已失效，请复制导出路径。');
  try{await openDirectory(dirname(path));}
  catch{throw new ProjectError('无法打开文件夹，请复制路径后手动查看。');}
  return {path};
 }
 return {environment,save,reveal};
}
