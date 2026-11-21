import {randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {copyFile,link,lstat,mkdtemp,readFile,rmdir,unlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,isAbsolute,join} from 'node:path';
import {decodeVisualPng,findVisualPng,readVisualReturn,visualReturnParametersFile} from '../editor/visual-return.js';

const stagingPrefix='layerscene-visual-return-';
const stagingName='tool-return.json';

async function ownAttemptDirectory(directory){
 if(!isAbsolute(directory??'')||basename(dirname(directory))!=='visual-drafts'||!/^[-\w]+$/.test(basename(directory)))
  throw new Error('保存路径须属于本次视觉稿专用目录');
 const info=await lstat(directory);
 if(!info.isDirectory()||info.isSymbolicLink())throw new Error('视觉稿保存目录不可用');
}

async function install(path,bytes){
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
   if(!info.isFile()||info.size!==bytes.length||!bytes.equals(await readFile(path)))
    throw new Error('既有视觉稿返回与本次字节不同，拒绝覆盖');
  }
 }finally{await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}

async function save(stagingPath,directory,pointer,encoding){
 await ownAttemptDirectory(directory);
 const rawResultPath=join(directory,'raw-result.json'),pngPath=join(directory,'original.png');
 // PNG 字段未知时可从已安装的同次原始 JSON 明确选用实际字段。
 const fromArchive=stagingPath===rawResultPath;
 if(!fromArchive){
  if(!isAbsolute(stagingPath??'')||basename(stagingPath)!==stagingName||!basename(dirname(stagingPath)).startsWith(stagingPrefix))
   throw new Error('返回保存只接受本次专用临时文件或已保全的原始返回');
  if(!(await lstat(stagingPath)).isFile())throw new Error('工具返回临时文件不可读');
 }
 const raw=await readVisualReturn(stagingPath);
 if(!fromArchive)await install(rawResultPath,raw.bytes);
 const source=pointer===undefined?findVisualPng(raw.object):{pointer,encoding};
 const png=await decodeVisualPng(raw.object,source);
 await install(pngPath,png.bytes);
 if(!fromArchive){
  await unlink(stagingPath).catch(()=>{});
  await rmdir(dirname(stagingPath)).catch(()=>{});
 }
 return {rawResultPath,rawResultSha256:raw.sha256,pngPath,png:{...source,sha256:png.sha256}};
}

try{
 const [operation,first,second,pointer,encoding]=process.argv.slice(2);
 if(operation==='prepare'){
  await ownAttemptDirectory(first);
  if(!/^[0-9a-f]{64}$/.test(second??''))throw new Error('缺少本次冻结工具参数摘要');
  const {object:parameters}=await readVisualReturn(join(first,visualReturnParametersFile),second);
  if(!parameters||typeof parameters.prompt!=='string')throw new Error('本次冻结工具参数无效');
  const directory=await mkdtemp(join(tmpdir(),stagingPrefix));
  console.log(JSON.stringify({stagingPath:join(directory,stagingName),parameters}));
 }else if(operation==='save')console.log(JSON.stringify(await save(second,first,pointer,encoding)));
 else throw new Error('请选择准备或保存同一次视觉稿返回');
}catch(error){
 console.error(JSON.stringify({error:error.message}));
 process.exitCode=1;
}
