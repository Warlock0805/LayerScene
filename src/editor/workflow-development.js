import {createHash,randomUUID} from 'node:crypto';
import {createCanvasRestyles} from './canvas-restyle.js';
import {lstat,mkdir,mkdtemp,readFile,readdir,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join,posix,relative,resolve,sep} from 'node:path';

import {productionWorkflow} from './component-production-workflow.js';
import {componentAnalysisRules} from './component-analysis-rules.js';
import {prepareCanvasAnalysis,recognitionScope} from './canvas-recognition.js';
import {inspectBundledPlugin} from './plugin-compatibility.js';

const component='black-white-pair-ui-assets';
const names=[component,'change-ui-style','open-canvas'];
const digest=value=>createHash('sha256').update(value).digest('hex');

async function canonicalDirectory(path){
 try{return await realpath(path);}
 catch(error){
  if(error.code!=='ENOENT'||dirname(path)===path)throw error;
  return join(await canonicalDirectory(dirname(path)),basename(path));
 }
}

function contains(parent,child){
 const path=relative(parent,child);
 return path!=='..'&&!path.startsWith('..'+sep)&&!isAbsolute(path);
}

async function plainDirectory(path){
 if(!(await lstat(path)).isDirectory())throw new Error('只接受本机普通目录，请检查链接或路径');
}

async function inspectSource(source,current,normalize=true){
 await plainDirectory(source);
 const changes=[],missing=[],contents=new Map();
 for(const [path,hash] of Object.entries(current.files)){
  const file=join(source,path);
  try{
   if(path.includes('/'))await plainDirectory(join(source,path.split('/')[0]));
   const stat=await lstat(file);
   if(!stat.isFile()||stat.nlink!==1||stat.size>4*1024*1024)throw new Error(path+' 需要 4 MiB 以内的独立普通文件');
   let content=await readFile(file);
   if(normalize&&current.name==='open-canvas')content=Buffer.from(content.toString('utf8').replaceAll('\r\n','\n'));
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

function manifestFor({version,files}){
 return JSON.stringify({schema:'layerscene-component-workflow-v1',version,files,dependencies:{python:'>=3.10',pillow:'10.3.0'}});
}

function checkDistribution(path,content){
 const text=content.toString('utf8');
 if(text.includes('\0')||!Buffer.from(text).equals(content)||!text.trim())throw new Error(path+' 需要完整的 UTF-8 文本');
 if(/-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|client_secret)["']?\s*[:=]|\b(?:Basic|Bearer)\s+\S+|\bsk-[\w-]{16,}|[a-z]:[\\/]Users[\\/]|\/(?:home|Users)\/[\w.-]+\/|data:image\/\w+;base64,/i.test(text)){
  throw new Error(path+' 包含疑似凭据、个人路径或素材，请核对并移除个人数据');
 }
}

function checkReferences(release,contents){
 const entry=contents.get('SKILL.md').toString('utf8');
 if(entry.match(/^name:\s*([\w-]+)\s*$/m)?.[1]!==release.name)throw new Error('SKILL.md 工作流名称不符');
 for(const [path,content] of contents){
  if(!path.endsWith('.md'))continue;
  const text=content.toString('utf8');
  for(const [,link] of text.matchAll(/\]\(([^)]+)\)/g)){
   if(/^(?:https?:\/\/|#)/.test(link))continue;
   const ref=posix.join(posix.dirname(path),link.split('#')[0]);
   if(!contents.has(ref))throw new Error(path+' 引用未登记的 '+link);
  }
  for(const [ref] of text.matchAll(/(?:references|scripts)\/[\w.-]+\.(?:py|md)\b/g)){
   if(!contents.has(ref))throw new Error(path+' 引用缺失 '+ref);
  }
 }
}

async function verifyFiles(release){
 const {root,name,files}=release;
 await plainDirectory(dirname(root));
 await plainDirectory(root);
 const paths=Object.keys(files);
 if(name===component)paths.push('manifest.json');
 const allowed=new Set(paths.concat(paths.map(p=>p.split('/')[0])));
 for(const dir of new Set(paths.map(dirname))){
  const folder=join(root,dir);
  await plainDirectory(folder);
  for(const child of await readdir(folder)){
   const relative=posix.join(dir,child);
   if(!allowed.has(relative))throw new Error(relative+' 未登记，不能分发');
  }
 }
 if(name===component){
  const path=join(root,'manifest.json');
  if(!(await lstat(path)).isFile()||await readFile(path,'utf8')!==manifestFor(release))throw new Error('manifest.json 已变化');
 }
 const {contents,changes,missing}=await inspectSource(root,release,false);
 if(missing.length||changes.length)throw new Error([...missing,...changes].join('、')+' 缺失或摘要已变化');
 return contents;
}

// 在本地组装真实画布请求，冻结原版本后按候选目录重开。只返回可核对摘要。
async function analysisRegression(runtime,release){
 const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
 const source={id:'workflow-probe',width:1,height:1,sha256:digest(bytes)};
 const scope=recognitionScope(source);
 const observations={prepare:async()=>({source}),image:async()=>({bytes,mime:'image/png'})};
 const preview={
  async requireBundledWorkflow(name,expected){
   if(name===release.name&&(!expected||expected.version===release.version&&expected.fingerprint===release.fingerprint))return release;
   return runtime.requireBundledWorkflow(name,expected);
  }
 };
 async function build(resolver,{workflow,prompt}){
  const input=await prepareCanvasAnalysis({workflowRuntime:resolver},observations,{id:'probe'},'page',scope,true,workflow);
  if(input.images[0]!=='data:image/png;base64,'+bytes.toString('base64')||input.details.workflow.fingerprint!==workflow.fingerprint){
   throw new Error('受控识别请求的原图或工作流指纹不符');
  }
  if(!prompt||!input.prompt.includes(prompt))throw new Error('受控识别请求缺少原版阶段规则');
  return {version:workflow.version,fingerprint:workflow.fingerprint,request:digest(JSON.stringify([input.images,input.prompt]))};
 }
 const original=await componentAnalysisRules(runtime);
 const frozen=await build(runtime,original);
 const next=await componentAnalysisRules(preview);
 const analysis=await build(preview,next);
 const history=await build(preview,structuredClone(original));
 if(release.name===component&&analysis.fingerprint!==release.fingerprint)throw new Error('受控请求没有使用候选版本');
 if(history.request!==frozen.request)throw new Error('原工作流的识别请求无法恢复');
 const service={workflowRuntime:preview,editError:message=>new Error(message)};
 const current=await productionWorkflow(service);
 const recovered=await productionWorkflow(service,{workflow:{...original.workflow,stage:'production'}});
 if(current.workflow.fingerprint!==analysis.fingerprint||recovered.workflow.fingerprint!==original.workflow.fingerprint){
  throw new Error('组件制作与原任务的工作流版本不符');
 }
 const result={analysis,history,production:{current:current.workflow.version,original:recovered.workflow.version}};
 if(release.name==='change-ui-style'){
  const root=await mkdtemp(join(dirname(release.root),'restyle-check-'));
  try{
   const input={stem:'示例',instructions:'按积木风格试做',sourcePath:join(root,'示例.png'),promptPath:join(root,'提示词.md')};
   await writeFile(input.sourcePath,bytes);
   await writeFile(input.promptPath,input.instructions);
   const trials=workflowRuntime=>createCanvasRestyles({...service,workflowRuntime,root});
   const original=await trials(runtime).start({...input,operationId:randomUUID()});
   const next=await trials(preview).start({...input,operationId:randomUUID()});
   async function reopen({requestId,workflow}){
    const restored=await trials(preview).sync({requestId});
    if(restored.workflowIssue||restored.source.sha256!==source.sha256||restored.prompt.text!==input.instructions||
     restored.resources['SKILL.md']!==(await preview.requireBundledWorkflow(release.name,workflow)).skillFile)
     throw new Error('换风格试做无法按原输入与规则恢复');
    const {version,fingerprint}=restored.workflow;
    return {version,fingerprint,request:digest(JSON.stringify([fingerprint,restored.source.sha256,restored.prompt.sha256]))};
   }
   if(next.workflow.fingerprint!==release.fingerprint)throw new Error('换风格试做没有使用候选规则');
   result.restyle={current:await reopen(next),history:await reopen(original)};
  }finally{await rm(root,{recursive:true,force:true});}
 }
 return result;
}

function invalidate(candidate,error){
 candidate.status='failed';
 delete candidate.evidence;
 candidate.message=error.message+'。请修正来源后重新同步，或恢复运行依赖后重新验证。';
}

async function saveFiles(release,contents){
 const {root}=release;
 await mkdir(root);
 for(const [path,content] of contents){
  await mkdir(dirname(join(root,path)),{recursive:true});
  await writeFile(join(root,path),content,{flag:'wx'});
 }
 if(release.name===component)await writeFile(join(root,'manifest.json'),manifestFor(release),{flag:'wx'});
}

export function createWorkflowDevelopment(bundled,{skillsDirectory,directory}){
 const releases=join(directory,'releases');
 const switching=new Set();
 const indexPath=name=>join(releases,name+'.json');
 async function readIndex(name){
  try{
   await plainDirectory(directory);
   await plainDirectory(releases);
   return JSON.parse(await readFile(indexPath(name),'utf8'));
  }catch(error){
   if(error.code==='ENOENT')return {history:[]};
   throw new Error(name+' 开发版记录不可读，请恢复工具私有目录后重新检查');
  }
 }
 async function resolveDevelopment(name,expected){
  if(!names.includes(name)||expected&&!expected.version?.startsWith?.(name+'-dev-'))return;
  const index=await readIndex(name);
  const wanted=expected??index.active;
  if(!wanted)return;
  if(!wanted.version.startsWith(name+'-dev-'))return bundled.requireBundledWorkflow(name,wanted);
  const found=index.history.find(record=>record.version===wanted.version&&record.fingerprint===wanted.fingerprint);
  if(!found)throw Object.assign(new Error(wanted.version+' 缺少已验证版本，请恢复开发版工作流目录'),{version:wanted.version});
  // 文件表以随附清单为准。个人副本只能更新文档，脚本始终核对发行摘要。
  const base=await bundled.trustedWorkflowFiles(name);
  const {id,version,files,fingerprint}=found;
  if(!/^[0-9a-f-]{36}$/.test(id)||version!==name+'-dev-'+fingerprint.slice(0,16)||
     digest(JSON.stringify(files))!==fingerprint||JSON.stringify(Object.keys(files))!==JSON.stringify(Object.keys(base))||
     Object.keys(files).some(path=>path.endsWith('.py')&&files[path]!==base[path])){
   throw Object.assign(new Error(version+' 版本记录不符，请恢复已验证副本'),{version});
  }
  const root=join(releases,id);
  const release={name,version,fingerprint,files,root,skillFile:join(root,'SKILL.md')};
  try{await verifyFiles(release);}
  catch(error){throw Object.assign(new Error(version+' 缺件或损坏，'+error.message+'。请恢复已验证版本或切回上一版'),{version});}
  return release;
 }
 const runtime=bundled.withDevelopment(resolveDevelopment);
 async function switchRelease(input){
  const {name}=input;
  switching.add(name);
  try{
   const index=await readIndex(name);
   if(input.action==='rollback'){
    const target=index.previous;
    if(!target||input.version!==target.version||input.fingerprint!==target.fingerprint)throw new Error('前一版本已变化，请重新检查');
    await runtime.requireBundledWorkflow(name,target);
    const next={...index,active:target,previous:index.active};
    const temporary=join(releases,randomUUID()+'.tmp');
    await writeFile(temporary,JSON.stringify(next),{flag:'wx',mode:0o600});
    await rename(temporary,indexPath(name));
    candidates.delete(name);
    return target;
   }
   const {version,files,fingerprint,root}=await requireVerified(input);
   const current=await runtime.requireBundledWorkflow(name);
   const id=randomUUID();
   const saved={id,version,files,fingerprint};
   const release={...saved,name,root:join(releases,id)};
   await mkdir(releases,{recursive:true});
   await plainDirectory(releases);
   await saveFiles(release,await verifyFiles({...release,root}));
   const active={version,fingerprint};
   index.previous={version:current.version,fingerprint:current.fingerprint};
   index.active=active;
   index.history.unshift(saved);
   const temporary=join(releases,id+'.tmp');
   await writeFile(temporary,JSON.stringify(index),{flag:'wx',mode:0o600});
   await verifyFiles(release);
   await requireVerified(input);
   await rename(temporary,indexPath(name));
   candidates.delete(name);
   return active;
  }catch(error){throw new Error(error.message+'。请检查工具目录和候选后重试');}
  finally{switching.delete(name);}
 }
 const candidates=new Map();
 async function inspect(name){
  const source=join(skillsDirectory,name);
  const item={name,source};
  try{
   const {active,previous}=await readIndex(name);
   item.previous=previous;
   item.version=active?.version;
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
  for(const path of changes)checkDistribution(path,contents.get(path));
  const id=randomUUID(),root=join(directory,id),version=name+'-dev-'+fingerprint.slice(0,16);
  const from=await realpath(skillsDirectory),to=await canonicalDirectory(resolve(directory));
  if(contains(from,to)||contains(to,from))throw new Error('候选目录与个人来源重叠，请在独立目录准备候选');
  await mkdir(directory,{recursive:true});
  await plainDirectory(directory);
  await saveFiles({name,root,version,files},contents);
  const candidate={id,name,version,fingerprint,changes,status:'pending'};
  candidates.set(name,{candidate,release:{name,version,fingerprint,files,root,skillFile:join(root,'SKILL.md')}});
  return candidate;
 }
 async function validate({candidate,release}){
  if(candidate.status==='cancelled'||candidate.status==='checking')throw new Error('候选已取消或正在验证，请重新检查');
  candidate.status='checking';
  delete candidate.message;
  delete candidate.evidence;
  try{
   const contents=await verifyFiles(release);
   checkReferences(release,contents);
   for(const path of candidate.changes){
    if(path.endsWith('.py'))throw new Error(path+' 脚本已变化，需经代码审核并更新随附脚本清单');
   }
   const dependencies=await runtime.check();
   if(!dependencies.ready)throw new Error(dependencies.issues.map(issue=>issue.message).join('。'));
   if(candidate.status==='cancelled')return candidate;
   const decoder=await runtime.imageDecoderStatus();
   if(!decoder.ready)throw new Error(decoder.error);
   const plugin=await inspectBundledPlugin();
   for(const check of [plugin.imageEdit,plugin.observation]){
    if(check.status!=='ready')throw new Error(check.message);
   }
   if(release.name==='change-ui-style'){
    const installed=runtime.inspectCanvasPlugin?await runtime.inspectCanvasPlugin():plugin;
    for(const source of [plugin,installed]){
     for(const check of [source?.singleRestyle,source?.batchRestyle]){
      if(check?.status!=='ready')throw new Error(check?.message??'请在「更多」核对换风格插件入口。');
     }
    }
   }
   const entry=release.name==='open-canvas'?release:await runtime.requireBundledWorkflow('open-canvas');
   const rules=await readFile(entry.skillFile,'utf8');
   const tools=new Set(rules.match(/\blayerscene_\w+/g));
   for(const tool of tools){
    if(!plugin.names.includes(tool))throw new Error('插件未提供 '+tool);
   }
   for(const tool of ['layerscene_open_canvas','layerscene_component_observation','layerscene_image_version_edit','layerscene_single_restyle','layerscene_batch_restyle']){
    if(!tools.has(tool))throw new Error('插件 SKILL.md 缺少 '+tool+' 的调用指引');
   }
   const regression=await analysisRegression(runtime,release);
   await verifyFiles(release);
   if(candidate.status==='cancelled')return candidate;
   const {python,pillow}=dependencies.dependencies;
   candidate.evidence={...regression,plugin:plugin.version,python:python.actual,pillow:pillow.actual,
    fileCount:contents.size,verifiedAt:new Date().toISOString()};
   candidate.status='passed';
  }catch(error){
   if(candidate.status==='cancelled')return candidate;
   invalidate(candidate,error);
  }
  return candidate;
 }
 async function handle(input={}){
  const {action,name,sourceFingerprint,id}=input;
  if(!names.includes(name))throw Object.assign(new Error('请选择受管理工作流'),{status:400});
  if(switching.has(name))throw new Error('版本正在切换，请重新检查');
  if(action==='activate'||action==='rollback')return switchRelease(input);
  if(action==='sync'){
   switching.add(name);
   try{return await sync(name,sourceFingerprint);}
   finally{switching.delete(name);}
  }
  const entry=candidates.get(name);
  if(!entry||entry.candidate.id!==id)throw new Error('候选已更新，请重新检查');
  if(action==='validate')return validate(entry);
  if(action==='cancel'){
   entry.candidate.status='cancelled';
   delete entry.candidate.message;
   delete entry.candidate.evidence;
   return entry.candidate;
  }
  throw Object.assign(new Error('请选择工作流操作'),{status:400});
 }
 async function requireVerified({name,id,fingerprint}){
  const entry=candidates.get(name);
  const candidate=entry?.candidate;
  if(!candidate||candidate.id!==id||candidate.fingerprint!==fingerprint||candidate.status!=='passed'){
   throw new Error('请重新验证同一份候选');
  }
  const evidence=candidate.evidence;
  try{await verifyFiles(entry.release);}
  catch(error){
   if(evidence===candidate.evidence)invalidate(candidate,error);
   throw new Error(error.message+'。请重新同步并验证候选');
  }
  if(candidates.get(name)!==entry||evidence!==candidate.evidence)throw new Error('候选已更新，请重新检查');
  return structuredClone(entry.release);
 }
 async function report(){
  return Promise.all(names.map(async name=>{
   const item=await inspect(name);
   const entry=candidates.get(name);
   if(entry?.candidate.status==='passed'){
    try{await requireVerified(entry.candidate);}
    catch{/* 失效原因已写入对应候选。 */}
   }
   return {...item,candidate:candidates.get(name)?.candidate};
  }));
 }
 return {runtime,report,handle,requireVerified};
}
