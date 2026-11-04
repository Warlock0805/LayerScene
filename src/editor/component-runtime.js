import { readFile, readdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';

const bundle=fileURLToPath(new URL('../../resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',import.meta.url));
const managed=fileURLToPath(new URL('../../.runtime/component-runtime/',import.meta.url));
const digest=value=>createHash('sha256').update(value).digest('hex');
const probe=fileURLToPath(new URL('./component-runtime-probe.py',import.meta.url));
const version='black-white-pair-ui-assets-2026-10-27',fingerprint='b10e672e57544d6e4c0a2e656625cbdcc678ed792beb4aa12fbec61e672fea24';

function run(executable,args,{timeoutMs=30000}={}) {
 return new Promise((resolve,reject)=>{
  const child=spawn(executable,args,{windowsHide:true,shell:false,env:{...process.env,PYTHONIOENCODING:'utf-8',PYTHONDONTWRITEBYTECODE:'1'},stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='';const timer=setTimeout(()=>child.kill(),timeoutMs);
  child.stdout.on('data',b=>{stdout+=b;if(stdout.length>1024*1024)child.kill();});child.stderr.on('data',b=>{stderr=(stderr+b).slice(-2000);});
  child.once('error',error=>{clearTimeout(timer);reject(error);});
  child.once('close',code=>{clearTimeout(timer);code===0?resolve(stdout):reject(new Error(stderr||`进程退出或等待超时：${code}`));});
 });
}

export function createWorkflowRuntime({skillRoot=bundle,currentVersion=version,releases=[{version,fingerprint,root:skillRoot}],python=process.env.LAYERSCENE_PYTHON||'python',runtimeDirectory=managed,runProcess=run}={}) {
 // 发布目录是工具自身的受验证资源表；任务中保存的旧绝对路径不参与定位。
 const catalog=structuredClone(releases);
 let preparation,installation,lastInstallation;
 function installRuntime(previousInstallation) {
  // 同一轮检查即使晚于安装结束，也复用该轮结果；下一次主动准备仍可重试。
  if(installation)return installation;
  if(lastInstallation!==previousInstallation)return lastInstallation;
  installation=(async()=>{
   await runProcess(python,['-B','-m','venv',runtimeDirectory],{timeoutMs:120000});
   const executable=join(runtimeDirectory,process.platform==='win32'?'Scripts/python.exe':'bin/python');
   await runProcess(executable,['-B','-m','pip','install','--disable-pip-version-check','--no-input','--require-virtualenv','--index-url','https://pypi.org/simple','Pillow==10.3.0'],{timeoutMs:180000});
  })().finally(()=>{installation=null;});
  lastInstallation=installation;
  return installation;
 }
 async function imagePython() {
  await installation?.catch(()=>{});
  const executable=join(runtimeDirectory,process.platform==='win32'?'Scripts/python.exe':'bin/python');
  try{await access(executable);return executable;}catch{return python;}
 }
 async function imageDecoderStatus() {
  try {
   const observed=JSON.parse(await runProcess(await imagePython(),['-B','-c','import json,sys,PIL; from PIL import features; print(json.dumps({"python":list(sys.version_info[:3]),"pillow":PIL.__version__,"jpeg":features.check("jpg"),"webp":features.check("webp")}))']));
   const v=observed.pillow.split('.').map(Number),ready=observed.python[0]===3&&observed.python[1]>=10&&(v[0]>10||v[0]===10&&v[1]>=3)&&observed.jpeg&&observed.webp;
   return {ready,...observed,...(!ready?{error:'图片导入需要 Python 3.10+、Pillow 10.3.0+ 和 JPEG/WebP 解码支持'}:{})};
  }catch(error){return {ready:false,error:`图片解码依赖不可用：${error.message}`};}
 }
 async function prepareImageDecoder() {
  const previousInstallation=installation?null:lastInstallation;
  const prior=await imageDecoderStatus();if(prior.ready)return prior;
  try {
   await installRuntime(previousInstallation);
   return await imageDecoderStatus();
  }catch(error){return {ready:false,error:`图片解码依赖准备失败：${error.message}；核对 Python 与网络后重试`};}
 }
 async function workflow(expected) {
  const release=catalog.find(r=>r.version===(expected?.version??currentVersion)&&(!expected||r.fingerprint===expected.fingerprint));
  if(!release)throw new Error(`原组件任务所需工作流 ${expected?.version??currentVersion} / ${expected?.fingerprint??'未知指纹'} 未随工具提供，请保全原成果并恢复对应版本的 LayerScene`);
  const skillRoot=release.root;
  let manifest;try{manifest=JSON.parse(await readFile(join(skillRoot,'manifest.json'),'utf8'));}
  catch(error){throw new Error(`工作流 ${release.version} 的 manifest.json ${error.code==='ENOENT'?'缺失':'不可读取'}，请恢复该版本的随附组件资源；已有 PNG 和原审核记录可继续查看`);}
  if(manifest.schema!=='layerscene-component-workflow-v1'||manifest.version!==release.version||manifest.dependencies?.pillow!=='10.3.0')throw new Error(`工作流 ${release.version} 的随附清单不兼容，请恢复对应 LayerScene 版本；已有 PNG 和原审核记录可继续查看`);
  const paths=['SKILL.md',...(await readdir(join(skillRoot,'scripts'))).filter(p=>p.endsWith('.py')).map(p=>'scripts/'+p),...(await readdir(join(skillRoot,'references'))).filter(p=>p.endsWith('.md')).map(p=>'references/'+p)].sort();
  if(JSON.stringify(paths)!==JSON.stringify(Object.keys(manifest.files).sort()))throw new Error('随附组件工作流资源不完整，请恢复对应 LayerScene 版本');
  for(const path of paths)if(digest(await readFile(join(skillRoot,path)))!==manifest.files[path])throw new Error(`随附组件工作流指纹不符：${path}，请恢复对应 LayerScene 版本`);
  const actual=digest(JSON.stringify(Object.fromEntries(paths.map(p=>[p,manifest.files[p]]))));
  if(actual!==release.fingerprint)throw new Error('随附组件工作流不属于已验证发布版本，请恢复对应 LayerScene 版本');
  return {version:manifest.version,fingerprint:actual,root:skillRoot,skillFile:join(skillRoot,'SKILL.md'),files:manifest.files};
 }
 async function check(expected) {
  await installation?.catch(()=>{});
  let rules;
  try{rules=await workflow(expected);}catch(error){return {ready:false,imageCapability:'codex-builtin',issues:[{dependency:'workflow',message:`组件规则不可用：${error.message}`,action:'恢复对应版本的 LayerScene 随附组件资源，然后重新检查'}]};}
  await installation?.catch(()=>{});
  const managedPython=join(runtimeDirectory,process.platform==='win32'?'Scripts/python.exe':'bin/python');
  let executable=python,source='system';try{await access(managedPython);executable=managedPython;source='managed';}catch{}
  const dependencies={python:{required:'>=3.10',executable,source},pillow:{required:'>=10.3.0',managedVersion:'10.3.0'}};const issues=[];
  try {
   const observed=JSON.parse(await runProcess(executable,['-B',probe]));
   dependencies.python.actual=observed.python.join('.');dependencies.python.executable=observed.executable;dependencies.pillow.actual=observed.pillow;dependencies.pillow.capabilities=observed.capabilities===true;
   if(observed.python[0]!==3||observed.python[1]<10)issues.push({dependency:'python',message:'组件工作流需要 Python 3.10 或更高的 Python 3 版本',action:'安装兼容 Python 后通过 LAYERSCENE_PYTHON 指定解释器，重新检查'});
   const parts=/^(\d+)\.(\d+)\.(\d+)$/.exec(observed.pillow??'');
   const supported=parts&&(Number(parts[1])>10||Number(parts[1])===10&&Number(parts[2])>=3);
   if(!supported||observed.capabilities!==true)issues.push({dependency:'pillow',message:`组件工作流需要 Pillow 10.3.0+ 及 PNG、裁区和透明合成能力，当前为 ${observed.pillow??'未安装'}${observed.capabilityError?'（'+observed.capabilityError+'）':''}`,action:'点击“准备组件运行依赖”，由工具创建独立运行目录并安装经过验证的版本；兼容的现有环境直接复用'});
  }catch(error){issues.push({dependency:'python',message:`组件运行依赖检查失败：${error.message}`,action:'核对 Python 3.10+ 解释器是否可用；可通过 LAYERSCENE_PYTHON 指定，然后重新检查'});}
  return {ready:issues.length===0,workflow:rules,dependencies,issues,imageCapability:'codex-builtin'};
 }
 async function requireReady(expected,{requireBinding=false}={}) {
  if(requireBinding&&(!expected||typeof expected.version!=='string'||!expected.version||!/^[a-f0-9]{64}$/.test(expected.fingerprint??''))){const error=new Error('原组件任务缺少完整工作流版本与指纹，禁止使用当前规则替代；请保全原工程并核对原任务记录，已有 PNG 和原审核记录可继续查看');error.status=409;throw error;}
  const result=await check(expected);
  if(!result.ready){const error=new Error(result.issues.map(i=>`${i.message}；${i.action}`).join('。'));error.status=503;throw error;}
  return result;
 }
 async function requireWorkflow() {
  try{const {files,...binding}=await workflow();return binding;}
  catch(cause){const error=new Error(`组件规则不可用：${cause.message}；请恢复对应版本的 LayerScene 随附组件资源后重试`);error.status=503;throw error;}
 }
 async function prepare() {
  if(preparation)return preparation;
  preparation=(async()=>{
   const previousInstallation=installation?null:lastInstallation;
   const prior=await check();if(prior.ready||!prior.workflow)return prior;
   let base;try{base=JSON.parse(await runProcess(python,['-B',probe]));}catch{return prior;}
   if(base.python[0]!==3||base.python[1]<10)return prior;
   try {
    await installRuntime(previousInstallation);
    return await check();
   }catch(error){return {...prior,ready:false,issues:[{dependency:'runtime',message:`组件运行依赖准备失败：${error.message}`,action:'核对 Python、运行目录写入权限及 PyPI 网络连接，然后点击“准备组件运行依赖”重试；已有成果可继续查看和保存'}]};}
  })();
  try{return await preparation;}finally{preparation=null;}
 }
 return {check,requireReady,requireWorkflow,prepare,imagePython,imageDecoderStatus,prepareImageDecoder};
}
