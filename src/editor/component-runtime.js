import {installationRoot,pluginRoot,bundledPython} from './installation.js';
import { lstat, readFile, readdir, access, mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { join, dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';

const bundle=fileURLToPath(new URL('resources/component-workflow/black-white-pair-ui-assets-2026-10-27/',installationRoot));
const previousCanvasRelease={version:'black-white-pair-ui-assets-2026-12-16',fingerprint:'20e4716199146cf678f24ba2a8b91d79eb11809efd7379f9614dac0f88dcdbc3',
 root:fileURLToPath(new URL('resources/component-workflow/black-white-pair-ui-assets-2026-12-16/',installationRoot))};
export const stateWorkflowVersion='black-white-pair-ui-assets-2026-12-21';
export const canvasWorkflowVersion=stateWorkflowVersion+'-p1';
const stateRelease={version:stateWorkflowVersion,fingerprint:'a1349a97ad03ec12016bec0a745612102855124ba254209514fcb6de049dad2a',
 root:fileURLToPath(new URL('resources/component-workflow/'+stateWorkflowVersion+'/',installationRoot))};
const canvasRelease={version:canvasWorkflowVersion,fingerprint:'ef6dd213ca31f13687349929476005f2d60ac8e1de22f88c43b4c42e88ac1eaf',
 root:fileURLToPath(new URL('resources/component-workflow/'+canvasWorkflowVersion+'/',installationRoot))};
const optimizedRelease={version:'black-white-pair-ui-assets-2026-12-16-optimized',fingerprint:'9e301f7217430cae45fb7bd0d6fabca92900859409aeb4506b1ef8eb04c3b0ba',
 root:fileURLToPath(new URL('resources/component-workflow/black-white-pair-ui-assets-2026-12-16-optimized/',installationRoot))};
export const historicalReleases={
  "change-ui-style": {
    "version": "change-ui-style-2026-12-16",
    "source": "change-ui-style 原始规则、引用、执行与验证脚本",
    "folder": "resources/style-workflow/change-ui-style-2026-12-16",
    "fingerprint": "55ceaa4d9e11fca38b6db0fd15879ae841051854c928701e93fc5145f20c7656"
  },
  "open-canvas": {
    "version": "open-canvas-2026-12-16",
    "source": "叠境插件随附入口",
    "folder": "resources/canvas-workflow/open-canvas-2026-12-16",
    "fingerprint": "e8feabb245e09b2e00a0f4f0d542047ef656fadf8a60cb3f69b1ea9414e77f17"
  }
};
export const previousCanvasEntry={version:'open-canvas-2026-12-21-p1',
 folder:'resources/canvas-workflow/open-canvas-2026-12-21-p1',
 fingerprint:'abccc0bcd59b03ff57a6e201f2bdd0a23dc9ca57761fb5df869ffb5b9668e7c5'};
export const canvasEntry0129={version:'open-canvas-2026-12-24',
 folder:'resources/canvas-workflow/open-canvas-2026-12-24',
 fingerprint:'dff008c6c7332c4054974433ac9de2d92b7f783a3cc08750adbc0d0c4d515eaa'};
const bundledReleases={
  "change-ui-style": {
    "version": "change-ui-style-2026-12-21-p1",
    "source": "change-ui-style 原始规则、引用、执行与验证脚本",
    "folder": "resources/style-workflow/change-ui-style-2026-12-21-p1",
    "fingerprint": "b3985644d909774962244ebfc4b68f2f0bc6b902f642251173ae344f353b3680"
  },
  "open-canvas": {
    "version": "open-canvas-2026-12-25",
    "source": "叠境插件随附入口",
    "folder": "plugins/layerscene/skills/open-canvas",
    "fingerprint": "f806fd04b6c857be7bf25d35af1eefc1cde335c1f7020d294b46d60e52585065"
  }
};
const managed=fileURLToPath(new URL('../../.runtime/component-runtime/',import.meta.url));
const digest=value=>createHash('sha256').update(value).digest('hex');
const probe=fileURLToPath(new URL('./component-runtime-probe.py',import.meta.url));
const version='black-white-pair-ui-assets-2026-10-27',fingerprint='b10e672e57544d6e4c0a2e656625cbdcc678ed792beb4aa12fbec61e672fea24';
const successorVersion='black-white-pair-ui-assets-2026-11-07-successor',successorFingerprint='7669e5735542fdb2c90311a46b7b4541b033fe45acf609e03dd9f4716cac101a';
const intermediateVersion='black-white-pair-ui-assets-2026-11-08-alpha-intermediate',intermediateFingerprint='bf5cea194aff54cdd81131eb0aaa01e678dd85066f367ab6648526c234217b54';

const singleVersion='black-white-pair-ui-assets-2026-11-09-alpha-single',singleFingerprint='e4921a0a848acb3b579f600da8587a3e0355f93d959dc470ab1dd5a43c6f674f';

const solidSingleVersion='black-white-pair-ui-assets-2026-11-09-solid-alpha-single',solidSingleFingerprint='e395cd9e59a14ec851f24c9c36b23683cf68e8e6671d3b859c5f074af120770d';

async function ruleDirectory(root){
 if(!(await lstat(resolve(root))).isDirectory())throw new Error('工作流须使用独立目录，不能链接到其他规则目录');
}
async function readRule(root,path){
 const file=join(root,path),stat=await lstat(file);
 if(!stat.isFile()||stat.nlink!==1)throw new Error(path+' 需要独立的规则文件，不能使用链接');
 return readFile(file);
}

function run(executable,args,{timeoutMs=30000}={}) {
 return new Promise((resolve,reject)=>{
  const child=spawn(executable,args,{windowsHide:true,shell:false,env:{...process.env,PYTHONIOENCODING:'utf-8',PYTHONDONTWRITEBYTECODE:'1'},stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='';const timer=setTimeout(()=>child.kill(),timeoutMs);
  child.stdout.on('data',b=>{stdout+=b;if(stdout.length>1024*1024)child.kill();});child.stderr.on('data',b=>{stderr=(stderr+b).slice(-2000);});
  child.once('error',error=>{clearTimeout(timer);reject(error);});
  child.once('close',code=>{clearTimeout(timer);code===0?resolve(stdout):reject(new Error(stderr||`进程退出或等待超时：${code}`));});
 });
}

export function createWorkflowRuntime(options={}) {
 const {resolveDevelopment,skillRoot=bundle,currentVersion=version,releases=[{version,fingerprint,root:skillRoot},previousCanvasRelease,optimizedRelease,stateRelease,canvasRelease,{version:successorVersion,fingerprint:successorFingerprint,root:fileURLToPath(new URL(`resources/component-workflow/${successorVersion}/`,installationRoot))},{version:intermediateVersion,fingerprint:intermediateFingerprint,root:fileURLToPath(new URL(`resources/component-workflow/${intermediateVersion}/`,installationRoot))},{version:singleVersion,fingerprint:singleFingerprint,root:fileURLToPath(new URL(`resources/component-workflow/${singleVersion}/`,installationRoot))},{version:solidSingleVersion,fingerprint:solidSingleFingerprint,root:fileURLToPath(new URL(`resources/component-workflow/${solidSingleVersion}/`,installationRoot))}],runtimeDirectory=managed,configFile=runtimeDirectory+'.json',runProcess=run,inspectCanvasPlugin}=options;
 let {python=bundledPython||process.env.LAYERSCENE_PYTHON||'python'}=options;
 // 发布目录是工具自身的受验证资源表；任务中保存的旧绝对路径不参与定位。
 const catalog=structuredClone(releases);
 let preparation,installation,lastInstallation,selected=false,settingsPreparation,lastStatus,selectionBusy=false,decoderPreparations=0;
 let operation={phase:'idle',message:'尚未准备运行环境'};
 const progress=(phase,message)=>{operation={phase,message,updatedAt:new Date().toISOString()};};
 const loaded=(async()=>{try{const config=JSON.parse(await readFile(configFile,'utf8'));if(typeof config.python==='string'&&isAbsolute(config.python)){python=config.python;selected=true;}}catch(error){if(error.code!=='ENOENT')progress('configuration_error','解释器配置不可读取，请重新选择并保存解释器');}})();
 const guide=bundledPython?'请从可信市场 ZIP 恢复完整运行时，或在“图片与组件依赖”中选择兼容的 Python 和 Pillow 解释器':'打开“图片与组件依赖”，按安装引导安装 Python 3.12，选择解释器后重新检查；无需设置环境变量';
 const supportedPython=observed=>observed.python?.[0]===3&&observed.python[1]>=10;
 const conflict=()=>Object.assign(new Error('解释器设置正在验证或运行依赖正在准备，请完成后重试'),{status:409});
 async function selectPython(executable){
  await loaded;
  if(selectionBusy||installation||settingsPreparation||preparation||decoderPreparations)throw conflict();
  if(typeof executable!=='string'||!isAbsolute(executable)||executable.includes('\0')){const error=new Error('请选择 Python 解释器程序的完整绝对路径');error.status=400;throw error;}
  selectionBusy=true;
  try{
  let observed;try{observed=JSON.parse(await runProcess(executable,['-B',probe]));if(!supportedPython(observed))throw new Error('版本不兼容，需要 Python 3.10 或更高的 Python 3 版本');}
  catch(cause){const error=new Error(`解释器未保存：${cause.message}；${guide}`);error.status=422;throw error;}
  const temporary=configFile+'.'+randomUUID()+'.tmp';
  try{await mkdir(dirname(configFile),{recursive:true});await writeFile(temporary,JSON.stringify({python:executable})+'\n',{mode:0o600,flag:'wx'});await rename(temporary,configFile);}
  catch(cause){await rm(temporary,{force:true}).catch(()=>{});const error=new Error(`解释器未保存：配置目录不可写；${cause.message}`);error.status=503;throw error;}
  python=executable;selected=true;progress('idle','解释器已验证并保存');return await settingsStatus();
  }finally{selectionBusy=false;}
 }
 function installRuntime(previousInstallation) {
  if(bundledPython)throw new Error(guide);
  // 同一轮检查即使晚于安装结束，也复用该轮结果；下一次主动准备仍可重试。
  if(installation)return installation;
  if(lastInstallation!==previousInstallation)return lastInstallation;
  installation=(async()=>{
   progress('creating','正在工具管理的目录中创建独立 Python 环境');
   await runProcess(python,['-B','-m','venv',runtimeDirectory],{timeoutMs:120000});
   const executable=join(runtimeDirectory,process.platform==='win32'?'Scripts/python.exe':'bin/python');
   progress('downloading','正在从 PyPI 下载并安装 Pillow 10.3.0（包含图片解码与透明处理）');
   await runProcess(executable,['-B','-m','pip','install','--disable-pip-version-check','--no-input','--require-virtualenv','--index-url','https://pypi.org/simple','Pillow==10.3.0'],{timeoutMs:180000});
   progress('verifying','正在核对图片解码与透明处理能力');
  })().finally(()=>{installation=null;});
  lastInstallation=installation;
  return installation;
 }
 async function imagePython() {
  await loaded;
  await installation?.catch(()=>{});
  if(selected){try{const observed=JSON.parse(await runProcess(python,['-B',probe]));const parts=observed.pillow?.split('.').map(Number);if(supportedPython(observed)&&parts&&(parts[0]>10||parts[0]===10&&parts[1]>=3)&&observed.capabilities&&observed.jpeg&&observed.webp)return python;}catch{}}
  if(bundledPython)return bundledPython;
  const executable=join(runtimeDirectory,process.platform==='win32'?'Scripts/python.exe':'bin/python');
  try{await access(executable);return executable;}catch{return python;}
 }
 async function imageDecoderStatus() {
  try {
   const observed=JSON.parse(await runProcess(await imagePython(),['-B','-c','import json,sys,PIL; from PIL import features; print(json.dumps({"python":list(sys.version_info[:3]),"pillow":PIL.__version__,"jpeg":features.check("jpg"),"webp":features.check("webp")}))']));
   const v=observed.pillow.split('.').map(Number),ready=observed.python[0]===3&&observed.python[1]>=10&&(v[0]>10||v[0]===10&&v[1]>=3)&&observed.jpeg&&observed.webp;
   return {ready,...observed,...(!ready?{error:'图片导入需要 Python 3.10+、Pillow 10.3.0+ 和 JPEG/WebP 解码支持；请在图片与组件依赖设置中选择兼容解释器或重新准备工具依赖'}:{})};
  }catch(error){return {ready:false,error:`图片解码依赖不可用：${error.message}`};}
 }
 async function prepareImageDecoder() {
  if(selectionBusy)throw conflict();
  decoderPreparations++;
  try{
  const previousInstallation=installation?null:lastInstallation;
  const prior=await imageDecoderStatus();if(prior.ready)return prior;
   if(bundledPython)return {...prior,error:guide};
  try {
   await installRuntime(previousInstallation);
   return await imageDecoderStatus();
  }catch(error){return {ready:false,error:`图片解码依赖准备失败：${error.message}；核对 Python 与网络后重试`};}
  }finally{decoderPreparations--;}
 }
 async function workflow(expected) {
  const enabled=await resolveDevelopment?.('black-white-pair-ui-assets',expected);
  if(enabled)return enabled;
  const release=catalog.find(r=>r.version===(expected?.version??currentVersion)&&(!expected||r.fingerprint===expected.fingerprint));
  if(!release)throw new Error(`原组件任务所需工作流 ${expected?.version??currentVersion} / ${expected?.fingerprint??'未知指纹'} 未随工具提供，请保全原成果并恢复对应版本的 LayerScene`);
  const skillRoot=release.root;
  const manifest=await componentManifest(release);
  for(const sub of ['scripts','references'])await ruleDirectory(join(skillRoot,sub));
  const listed=Object.keys(manifest.files).sort();
  const paths=['SKILL.md',...(await readdir(join(skillRoot,'scripts'))).filter(p=>p.endsWith('.py')).map(p=>'scripts/'+p),...(await readdir(join(skillRoot,'references'))).filter(p=>p.endsWith('.md')).map(p=>'references/'+p)].sort();
  if(JSON.stringify(paths)!==JSON.stringify(listed)){
   const missing=listed.find(path=>!paths.includes(path));
   throw new Error('随附组件工作流资源不完整，'+(missing?missing+' 缺失':paths.find(path=>!listed.includes(path))+' 未登记')+'，请恢复对应 LayerScene 版本');
  }
  for(const path of paths)if(digest(await readRule(skillRoot,path))!==manifest.files[path])throw new Error(`随附组件工作流指纹不符：${path}，请恢复对应 LayerScene 版本`);
  return {version:manifest.version,fingerprint:release.fingerprint,root:skillRoot,skillFile:join(skillRoot,'SKILL.md'),files:manifest.files};
 }
 async function componentManifest(release){
  const skillRoot=release.root;
  await ruleDirectory(skillRoot);
  let manifest;try{manifest=JSON.parse(await readRule(skillRoot,'manifest.json'));}
  catch(error){throw new Error(`工作流 ${release.version} 的 manifest.json ${error.code==='ENOENT'?'缺失':'不可读取'}，请恢复该版本的随附组件资源；已有 PNG 和原审核记录可继续查看`);}
  if(manifest.schema!=='layerscene-component-workflow-v1'||manifest.version!==release.version||manifest.dependencies?.pillow!=='10.3.0')throw new Error(`工作流 ${release.version} 的随附清单不兼容，请恢复对应 LayerScene 版本；已有 PNG 和原审核记录可继续查看`);
  const listed=Object.keys(manifest.files).sort();
  if(digest(JSON.stringify(Object.fromEntries(listed.map(path=>[path,manifest.files[path]]))))!==release.fingerprint)throw new Error('随附组件工作流不属于已验证发布版本，请恢复对应 LayerScene 版本');
  return manifest;
 }
 async function trustedWorkflowFiles(name,release=bundledReleases[name]){
  if(name==='black-white-pair-ui-assets')return (await componentManifest(catalog.find(r=>r.version===canvasWorkflowVersion))).files;
  const {version,fingerprint}=release;
  const manifest=JSON.parse(await readFile(new URL('./bundled-workflows.json',import.meta.url),'utf8'));
  const files=manifest[release===bundledReleases[name]?name:version]?.files;
  if(!files||digest(JSON.stringify(files))!==fingerprint)throw new Error(version+' 清单指纹不符');
  return files;
 }
 async function requireBundledWorkflow(name,expected) {
  try{
   const enabled=await resolveDevelopment?.(name,expected);
   if(enabled)return enabled;
   if(name==='black-white-pair-ui-assets'){
    const current=catalog.find(r=>r.version===canvasWorkflowVersion);
    const result=await workflow(expected??{version:canvasWorkflowVersion,fingerprint:current?.fingerprint});
    return {name,...result};
   }
   const release=Object.hasOwn(bundledReleases,name)&&
    (expected?.version===historicalReleases[name].version?historicalReleases[name]:
     name==='open-canvas'&&expected?.version===canvasEntry0129.version?canvasEntry0129:
     name==='open-canvas'&&expected?.version===previousCanvasEntry.version?previousCanvasEntry:bundledReleases[name]);
   if(!release||expected&&(release.version!==expected.version||release.fingerprint!==expected.fingerprint))throw new Error('无法核对原工作流版本和指纹 '+(expected?.version??name));
   const {version,fingerprint}=release;
   const files=await trustedWorkflowFiles(name,release);
   const root=fileURLToPath(release.folder.startsWith('plugins/layerscene/')?
    new URL('skills/open-canvas/',pluginRoot):new URL(release.folder+'/',installationRoot));
   await ruleDirectory(root);
   if(name==='change-ui-style'){
    for(const sub of ['scripts','references'])await ruleDirectory(join(root,sub));
    for(const path of await readdir(join(root,'scripts'))){
     if(path!=='__pycache__'&&!Object.hasOwn(files,'scripts/'+path))throw new Error('scripts/'+path+' 未登记');
    }
   }
   for(const [path,hash] of Object.entries(files)){
    let content;
    try{content=await readRule(root,path);}
    catch(error){throw new Error(path+(error.code==='ENOENT'?' 缺失':' 不可读取'));}
    // 插件入口按 Git 文本格式核对，换风格和组件资源保留随附原始字节。
    const input=name==='open-canvas'?content.toString('utf8').replaceAll('\r\n','\n'):content;
    if(digest(input)!==hash)throw new Error(path+' 摘要不符');
   }
   return {name,version,fingerprint,root,skillFile:join(root,'SKILL.md'),files};
  }catch(cause){
   throw Object.assign(new Error(name+' 规则不可用，'+cause.message+'。请恢复原版本随附资源后重新检查'),{status:503,version:cause.version});
  }
 }
 async function check(expected) {
  await loaded;
  await installation?.catch(()=>{});
  let rules;const issues=[];
  try{rules=await workflow(expected);}catch(error){issues.push({dependency:'workflow',message:`组件规则不可用：${error.message}`,action:'恢复对应版本的 LayerScene 随附组件资源，然后重新检查'});}
  await installation?.catch(()=>{});
  const managedPython=join(runtimeDirectory,process.platform==='win32'?'Scripts/python.exe':'bin/python');
  const executable=await imagePython(),source=executable===bundledPython?'bundled':executable===managedPython?'managed':selected?'selected':'system';
  const dependencies={python:{required:'>=3.10',executable,source},pillow:{required:'>=10.3.0',managedVersion:'10.3.0'}};
  try {
   const observed=JSON.parse(await runProcess(executable,['-B',probe]));
   dependencies.python.actual=observed.python.join('.');dependencies.python.executable=observed.executable;dependencies.pillow.actual=observed.pillow;dependencies.pillow.capabilities=observed.capabilities===true;
   if(!supportedPython(observed))issues.push({dependency:'python',message:'组件工作流需要 Python 3.10 或更高的 Python 3 版本',action:guide});
   const parts=/^(\d+)\.(\d+)\.(\d+)$/.exec(observed.pillow??'');
   const supported=parts&&(Number(parts[1])>10||Number(parts[1])===10&&Number(parts[2])>=3);
   if(!supported||observed.capabilities!==true)issues.push({dependency:'pillow',message:`组件工作流需要 Pillow 10.3.0+ 及 PNG、裁区和透明合成能力，当前为 ${observed.pillow??'未安装'}${observed.capabilityError?'（'+observed.capabilityError+'）':''}`,action:'打开“图片与组件依赖设置”，点击“准备图片与组件依赖”，由工具创建独立运行目录并安装经过验证的版本；兼容的现有环境直接复用'});
  }catch(error){issues.push({dependency:'python',message:`组件运行依赖检查失败：${error.message}`,action:guide});}
  return {ready:issues.length===0,workflow:rules,dependencies,issues,imageCapability:'codex-builtin'};
 }
 async function requireReady(expected,{requireBinding=false}={}) {
  if(requireBinding&&(!expected||typeof expected.version!=='string'||!expected.version||!/^[a-f0-9]{64}$/.test(expected.fingerprint??''))){const error=new Error('原组件任务缺少完整工作流版本与指纹，禁止使用当前规则替代；请保全原工程并核对原任务记录，已有 PNG 和原审核记录可继续查看');error.status=409;throw error;}
  const result=await check(expected);
  if(!result.ready){const error=new Error(result.issues.map(i=>`${i.message}；${i.action}`).join('。'));error.status=503;throw error;}
  return result;
 }
 async function requireWorkflow(expected) {
  try{const {files,...binding}=await workflow(expected);return binding;}
  catch(cause){const error=new Error(`组件规则不可用：${cause.message}；请恢复对应版本的 LayerScene 随附组件资源后重试`);error.status=503;throw error;}
 }
 async function prepare() {
  if(selectionBusy)throw conflict();
  if(preparation)return preparation;
  preparation=(async()=>{
   const previousInstallation=installation?null:lastInstallation;
   const prior=await check();if(prior.ready||!prior.workflow)return prior;
   if(bundledPython)return prior;
   let base;try{base=JSON.parse(await runProcess(python,['-B',probe]));}catch{return prior;}
   if(base.python[0]!==3||base.python[1]<10)return prior;
   try {
    await installRuntime(previousInstallation);
    return await check();
   }catch(error){return {...prior,ready:false,issues:[{dependency:'runtime',message:`组件运行依赖准备失败：${error.message}`,action:'核对 Python、运行目录写入权限及 PyPI 网络连接，然后点击“准备组件运行依赖”重试；已有成果可继续查看和保存'}]};}
  })();
  try{return await preparation;}finally{preparation=null;}
 }
 async function workflowStatus(name,label){
  const version=bundledReleases[name]?.version??canvasWorkflowVersion;
  const source=bundledReleases[name]?.source??'叠境随附组件工作流';
  try{
   const release=await requireBundledWorkflow(name);
   return {name,label,version:release.version,source:release.version===version?source:'开发版已验证规则',ready:true,fingerprint:release.fingerprint,fileCount:Object.keys(release.files).length};
  }catch(error){
   return {name,label,version:error.version??version,source,ready:false,message:label+' 受影响。'+error.message};
  }
 }
 async function capabilityStatus(){
  let plugin;
  try{plugin=await inspectCanvasPlugin?.();}catch{/* 插件无法连接时仍可检查本地资源。 */}
  const pluginTool=(id,label)=>({id,label:label+(plugin?.version?' · '+plugin.version:''),
   status:plugin?.[id]?.status??'unknown',message:plugin?.[id]?.message??'未取得插件工具清单，请在原聊天核对已加载的工具和参数。'});
  return [
   pluginTool('imageEdit','插件图版改图'),pluginTool('observation','插件组件观察'),
   pluginTool('singleRestyle','插件单页换风格'),pluginTool('batchRestyle','插件批量换风格'),
   {id:'analysis',label:'订阅直连分析',status:'unknown',message:'请从「更多 → ChatGPT 订阅」核对账号和模型。'},
   {id:'imageGeneration',label:'宿主生图',status:'unknown',message:'请从「更多 → Codex 连接设置」核对连接，再在原聊天核对图片工具。'},
   {id:'delegation',label:'独立委派',status:'unknown',message:'请在原聊天核对图片级委派和独立透明执行能力。'}
  ];
 }
 async function settingsStatus({refresh=false}={}){
  await loaded;
  if(!refresh&&settingsPreparation&&lastStatus)return {...lastStatus,operation:{...operation}};
  const component=await check(),decoder=await imageDecoderStatus();
  const pythonReady=!!component.dependencies?.python.actual&&!component.issues.some(i=>i.dependency==='python');
  const [workflows,capabilities]=await Promise.all([
   Promise.all([workflowStatus('black-white-pair-ui-assets','画布组件分析与制作'),workflowStatus('change-ui-style','换风格与历史复核'),workflowStatus('open-canvas','插件打开画布')]),
   capabilityStatus()
  ]);
  lastStatus={workflows,capabilities,bundled:!!bundledPython,ready:component.ready&&decoder.ready,dependencies:component.dependencies??{},workflow:component.workflow,issues:component.issues,decoder,
   checks:[{id:'python',name:'基础 Python 解释器',ready:pythonReady,detail:pythonReady?component.dependencies.python.actual:'图片解码、组件制作和换风格脚本受影响。'+guide},{id:'decoder',name:'JPEG / WebP 图片解码',ready:decoder.ready,detail:decoder.ready?'解码能力已就绪':decoder.error},{id:'transparency',name:'PNG 裁区与透明合成',ready:component.dependencies?.pillow.capabilities===true,detail:component.dependencies?.pillow.actual??'需要 Pillow 10.3.0+'},{id:'workflow',name:'随附组件规则（旧版任务）',ready:!!component.workflow,detail:component.workflow?.version??component.issues.find(i=>i.dependency==='workflow')?.message}],
   selectedPython:selected?python:(isAbsolute(component.dependencies?.python.executable??'')?component.dependencies.python.executable:''),runtimeDirectory,operation:{...operation},download:{package:'Pillow==10.3.0',source:'https://pypi.org/simple',description:'仅在工具管理的独立目录中安装 Pillow 10.3.0，需要网络和目录写入权限；兼容的已有环境直接复用。'},guide:{url:'https://www.python.org/downloads/',installerUrl:'https://docs.python.org/3/using/windows.html',message:guide}};
  return lastStatus;
 }
 async function prepareSettings(){
  if(selectionBusy)throw conflict();
  if(settingsPreparation){await settingsPreparation;return settingsStatus();}
  settingsPreparation=(async()=>{
   progress('checking','正在检查基础解释器、图片解码、透明处理与随附组件规则');
   // 准备期间的状态查询返回最近检查结果及当前进度。
   const prior=await settingsStatus({refresh:true});if(prior.ready){progress('ready','图片与组件依赖已就绪，复用现有兼容环境');return;}
   try{
    if(prior.decoder.ready&&prior.issues.every(issue=>issue.dependency==='workflow')){
     progress('failed','图片依赖已就绪，请按规则检查结果恢复缺失的随附资源。');return;
    }
    if(bundledPython){progress('failed',guide);return;}
    // 创建环境核对基础解释器；旧工具环境的失败正是本次准备要修复的状态。
    const base=JSON.parse(await runProcess(python,['-B',probe]));
    if(!supportedPython(base)||base.python[1]>12)throw new Error('工具管理的 Pillow 10.3.0 环境需要 Python 3.10–3.12；请选择 Python 3.12 后重试，兼容的现有完整环境可直接复用');
    await installRuntime(installation?null:lastInstallation);
   }catch(error){const detail=error.message;progress('failed',/EACCES|EPERM|permission|权限|只读|read.only/i.test(detail)?`运行目录权限不足：${detail}；请选择可写的工具数据目录后重试`:/network|timeout|connection|网络|代理|SSL|TLS|certificate|download/i.test(detail)?`网络下载失败：${detail}；检查 PyPI 网络、代理和证书后重试`:`运行环境准备失败：${detail}；核对版本与运行目录后重试`);}
  })();
  try{await settingsPreparation;}finally{settingsPreparation=null;}
  const result=await settingsStatus();if(operation.phase!=='failed')progress(result.ready?'ready':'failed',result.ready?'图片与组件依赖已就绪，可以继续导入和组件制作':'准备完成，部分能力仍不可用；请查看各项检查结果');
  return {...result,operation:{...operation}};
 }
 const withDevelopment=resolveDevelopment=>createWorkflowRuntime({...options,resolveDevelopment});
 return {withDevelopment,check,inspectCanvasPlugin,trustedWorkflowFiles,requireBundledWorkflow,requireReady,requireWorkflow,requireWorkflowVersion:requested=>{const release=catalog.find(r=>r.version===requested);return requireWorkflow(release?{version:release.version,fingerprint:release.fingerprint}:{version:requested});},prepare,imagePython,imageDecoderStatus,prepareImageDecoder,settingsStatus,prepareSettings,selectPython};
}
