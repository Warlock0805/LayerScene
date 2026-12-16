import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';

const component='black-white-pair-ui-assets';
const names=[component,'change-ui-style','open-canvas'];
const digest=value=>createHash('sha256').update(value).digest('hex');

async function plainDirectory(path){
 if(!(await lstat(path)).isDirectory())throw new Error('只接受本机普通目录，请检查链接或路径');
}

async function inspectSource(source,current){
 await plainDirectory(source);
 const changes=[],missing=[],contents=new Map();
 for(const [path,hash] of Object.entries(current.files)){
  const file=join(source,path);
  try{
   if(path.includes('/'))await plainDirectory(join(source,path.split('/')[0]));
   const stat=await lstat(file);
   if(!stat.isFile()||stat.nlink!==1||stat.size>4*1024*1024)throw new Error(path+' 需要 4 MiB 以内的独立普通文件');
   let content=await readFile(file);
   if(current.name==='open-canvas')content=Buffer.from(content.toString('utf8').replaceAll('\r\n','\n'));
   contents.set(path,content);
   if(digest(content)!==hash)changes.push(path);
  }catch(error){
   if(error.code!=='ENOENT')throw error;
   missing.push(path);
  }
 }
 const files=Object.fromEntries([...contents].map(([path,content])=>[path,digest(content)]));
 return {changes,missing,contents,files,fingerprint:digest(JSON.stringify(files))};
}

export function createWorkflowDevelopment(runtime,{skillsDirectory,directory}){
 const candidates=new Map();
 async function inspect(name){
  const source=join(skillsDirectory,name);
  const item={name,source};
  try{
   const current=await runtime.requireBundledWorkflow(name);
   item.version=current.version;
   await plainDirectory(skillsDirectory);
   const {changes,missing,fingerprint:sourceFingerprint}=await inspectSource(source,current);
   return {...item,sourceFingerprint,changes,missing,status:missing.length?'incomplete':changes.length?'changed':'same'};
  }catch(error){
   if(error.code==='ENOENT')return {...item,status:'missing'};
   return {...item,status:'blocked',message:error.message};
  }
 }
 async function sync(name,expected){
  const current=await runtime.requireBundledWorkflow(name);
  await plainDirectory(skillsDirectory);
  const {contents,changes,missing,files,fingerprint}=await inspectSource(join(skillsDirectory,name),current);
  if(missing.length)throw new Error('缺少 '+missing.join('、')+'，请补齐后重新检查');
  if(!changes.length||fingerprint!==expected)throw new Error('来源已变化，请重新检查后再同步');
  const id=randomUUID(),root=join(directory,id),version=name+'-dev-'+fingerprint.slice(0,16);
  await mkdir(directory,{recursive:true});
  await plainDirectory(directory);
  await mkdir(root);
  for(const [path,content] of contents){
   await mkdir(dirname(join(root,path)),{recursive:true});
   await writeFile(join(root,path),content,{flag:'wx'});
  }
  if(name===component){
   const manifest={schema:'layerscene-component-workflow-v1',version,files,dependencies:{python:'>=3.10',pillow:'10.3.0'}};
   await writeFile(join(root,'manifest.json'),JSON.stringify(manifest),{flag:'wx'});
  }
  const candidate={id,name,version,fingerprint,changes,status:'pending'};
  candidates.set(name,{candidate,release:{name,version,fingerprint,files,root,skillFile:join(root,'SKILL.md')}});
  return candidate;
 }
 async function handle({action,name,sourceFingerprint}={}){
  if(!names.includes(name))throw Object.assign(new Error('请选择受管理工作流'),{status:400});
  if(action==='sync')return sync(name,sourceFingerprint);
  throw Object.assign(new Error('请选择工作流操作'),{status:400});
 }
 async function report(){
  return Promise.all(names.map(async name=>({...await inspect(name),candidate:candidates.get(name)?.candidate})));
 }
 return {report,handle};
}
