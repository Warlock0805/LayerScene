import {readFile,lstat} from 'node:fs/promises';
import {resolve,relative,isAbsolute,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {requestArtifact} from './portable-project.js';
import {matchesVisualDetailSource,visualDetailCandidate,visualPageState} from './page-state.js';
import {visualDetailSourceConflict} from '../../public/editor/detail-target.js';
import {visualArtifact,visualCandidateSourceConflict} from './visual-preservation.js';
import {frozenVisualStyleReferences} from './visual-drafts.js';
import {approvedComponentRevision,proposedComponentRevision,resolveRevisionMaterial} from './component-generation.js';

const installation=fileURLToPath(new URL('../../',import.meta.url));
const hash=value=>createHash('sha256').update(value).digest('hex');
const protocols={'editing':'codex-editing','reference-analysis':'reference-planning','style-page-analysis':'style-pages','suite-plan':'suite-plan','visual-draft':'visual-drafts','page-closeout':'scene-assembly','component-generation':'component-generation','component-generation-continue':'component-generation','component-generation-resume':'component-generation'};
const contained=(root,path)=>{const r=relative(root,path);return !isAbsolute(r)&&r!=='..'&&!r.startsWith('..\\')&&!r.startsWith('../');};
async function regular(path){for(let p=resolve(path);;p=dirname(p)){if((await lstat(p)).isSymbolicLink())throw new Error('资料路径包含重解析链接');if(dirname(p)===p)break;}if(!(await lstat(path)).isFile())throw new Error('资料不是普通文件');}
const issue=(id,name,status,detail,action,files=[])=>({id,name,ready:status==='ready',status,detail,...(action?{action}:{}),files});

// 仅从发布目录和当前工程的显式输入解析；不使用Codex聊天的工作目录查找规则。
export function createScopedArtifacts({service,installationRoot=installation,verifyHostAccess,workflowRuntime}={}){
 const root=resolve(installationRoot);
 async function hostCheck({id,input={},binding,manifest,sharedMainEvidence}){
  let access;
  if(verifyHostAccess&&binding)try{access=await verifyHostAccess({id,input:structuredClone(input),binding:structuredClone(binding),manifest:structuredClone(manifest),sharedMainEvidence});}catch(error){access={status:'unverified',message:error.message};}
  const familyBase=input.batchStyle?.base;
  let verifiedBase;
  if(familyBase&&binding?.id){
   const state=service.current(id).visualDrafts;
   const candidate=state?.candidates.find(item=>item.id===familyBase.id&&item.sha256===familyBase.sha256&&item.canvasReview?.status==='pass');
   const prior=candidate&&state.requests.find(item=>item.requestId===candidate.requestId);
   if(prior?.conversation?.bindingGeneration===binding.id&&prior.conversation.hostId===binding.host&&candidate.path===familyBase.path)verifiedBase=familyBase;
  }
  const verified=access?.status==='verified'&&access.host===binding?.host&&access.bindingId===binding?.id&&access.manifestDigest===manifest.digest&&manifest.files.every(file=>
   file.path===verifiedBase?.path&&file.sha256===verifiedBase.sha256||access.files?.some(f=>f.path===file.path&&f.sha256===file.sha256&&f.readable===true));
  return issue('artifact-access','宿主资料访问',verified?'ready':access?.status==='denied'?'denied':'unverified',verified?'当前工作聊天宿主的必要资料访问已核验':access?.message??'当前宿主的资料读取权限尚待核验；服务可读不能证明工作聊天可读',verified?null:'在当前 Codex 宿主核对下列资料的读取权限，授权后重新检查',verified?[]:manifest.files.map(f=>({path:f.path,sha256:f.sha256,source:f.source})));
 }
 // 只接受服务保存的原请求manifest；不得从HTTP正文选择此分支或替换历史位置。
 async function verifyFrozen({id,input={},binding,manifest,sharedMainEvidence}){
  const errors=[],{digest,...frozen}=manifest??{};
  if(manifest?.schema!=='layerscene-scoped-artifacts-v1'||manifest.project?.id!==id||hash(JSON.stringify(frozen))!==digest)errors.push({path:service.directory(id),message:'原资料交接记录缺失或摘要不符',action:'核对原请求的资料交接记录'});
  else for(const file of manifest.files){try{await regular(file.path);if(hash(await readFile(file.path))!==file.sha256)throw new Error('资料摘要与原冻结依据不符');}catch(error){errors.push({path:file.path,message:error.code==='ENOENT'?'原冻结资料缺失':error.message,action:'恢复原冻结路径及对应版本后核对原操作'});}}
  const checks=[issue('artifacts','原任务资料',errors.length?'blocked':'ready',errors.length?'原冻结资料待恢复':'原冻结资料已核对',errors.length?'恢复原冻结位置及指纹后重新检查':null,errors)];
  if(!errors.length){
   checks.push(await hostCheck({id,input,binding,manifest,sharedMainEvidence}));
   for(const file of manifest.files)try{await regular(file.path);if(hash(await readFile(file.path))!==file.sha256)throw new Error('宿主核验期间资料摘要已变化');}catch(error){errors.push({path:file.path,message:error.code==='ENOENT'?'宿主核验期间资料缺失':error.message,action:'恢复原冻结资料后核对原请求'});}
   if(errors.length)checks[0]=issue('artifacts','原任务资料','blocked','宿主核验期间原冻结资料已变化','恢复原冻结资料后核对原请求',errors);
  }
  return {checks,manifest};
 }
 async function check({id,input={},binding,sharedMainEvidence}){
  const files=[],errors=[],project=service.current(id),projectRoot=resolve(service.directory(id));
  async function add(path,source,relativePath,expected,version){
   try{await regular(path);const bytes=await readFile(path),sha256=hash(bytes);if(expected&&expected!==sha256)throw new Error('资料摘要与冻结依据不符');if(!files.some(f=>f.path===path))files.push({path,source,relativePath,sha256,bytes:bytes.length,version:version??sha256});}
   catch(error){errors.push({path,source,message:error.code==='ENOENT'?'资料缺失':error.message,action:source==='installation'?'恢复对应版本的 LayerScene 随附资料后重新检查':'恢复原素材或重新选择当前工程资料后重新检查'});}
  }
  const kind=input.kind??input.context?.kind??(input.role==='planning'?'planning':'editing'),protocol=protocols[kind];
  for(const path of ['AGENTS.md','CONTEXT.md','docs/adr/0003-project-and-interface-conversations.md','docs/adr/0006-design-and-component-conversations.md','docs/adr/0008-current-chat-coordination.md',...(protocol?['docs/'+protocol+'.md']:[])])await add(resolve(root,path),'installation',path);
  if(kind==='component-generation')await add(resolve(root,'docs/component-image-coordination.md'),'installation','docs/component-image-coordination.md');
  const context=input.context??input,materials=[],seen=new Set();
  let workflow;
  if(context.workflow||kind==='reference-analysis'||kind.startsWith('component-generation')){
   try{
    const runtime=workflowRuntime??service.workflowRuntime;if(!runtime)throw new Error('随附组件规则验证器不可用');
    workflow=await runtime.requireWorkflow(context.workflow);
    const release=JSON.parse(await readFile(join(workflow.root,'manifest.json'),'utf8'));
    await add(join(workflow.root,'manifest.json'),'workflow','manifest.json',undefined,workflow.version);
    for(const [path,expected]of Object.entries(release.files)){if(!contained(workflow.root,resolve(workflow.root,path)))throw new Error('随附规则路径越界');await add(resolve(workflow.root,path),'workflow',path,expected,workflow.version);}
   }catch(error){errors.push({path:context.workflow?.skillFile??root,source:'workflow',message:error.message,action:'恢复原任务对应版本的 LayerScene 随附组件规则后重新检查'});}
  }
  const collect=value=>{if(!value||typeof value!=='object'||seen.has(value))return;seen.add(value);if(typeof value.path==='string'&&typeof value.sha256==='string')materials.push(value);for(const [key,item]of Object.entries(value))if(!['artifacts','artifactManifest','handoff','conversation'].includes(key))collect(item);};
  let revision,revisionIssue;
  if(kind==='component-generation')try{
   const scope=context.instance?{...context,instanceId:context.instanceId??context.instance.id,approvalId:context.approvalId??context.approval?.id}:context;
   revision=scope.proposalId&&!scope.approvalId?proposedComponentRevision(service,project,scope):approvedComponentRevision(service,project,scope);
  }catch(error){revisionIssue=error.message;}
  const visual=kind==='visual-draft'&&context.pageId?visualPageState(project,context.pageId):null;
  const visualPage=visual&&project.pages.find(page=>page.id===context.pageId);
  const saved=visual?.input?.digest===context.inputDigest?visual?.input:null,source=saved?.detailTarget?.source;
  let detailIssue=visualDetailSourceConflict(saved);
  if(source?.kind==='candidate'&&!detailIssue){
   if(context.projectId&&context.projectId!==id)detailIssue='细节修改的来源工程与当前任务不符，请返回本工程核对原范围';
   else{
    const candidate=visualDetailCandidate(project,visualPage,saved.sourceCandidateId);
    detailIssue=visualCandidateSourceConflict(saved,visualArtifact(candidate));
    if(visualPage?.visualDetailBranch?.source.id===source.id&&!matchesVisualDetailSource(candidate,source))detailIssue='独立局部修改的原图或具体版本已变化，请核对工程中的原记录';
   }
   if(!detailIssue){
    materials.push({...source,path:resolve(projectRoot,source.file)});
   }
  }
  if(saved&&!detailIssue){
   collect(saved);
   const stylePage=project.stylePages?.creations.find(creation=>creation.pageId===context.pageId&&creation.visualInputDigest===saved.digest);
   if(stylePage){collect(stylePage.structure);collect(stylePage.style?.references);}
   const candidateIds=new Set([context.parentCandidateId,...(source?.kind==='candidate'?[]:[saved.sourceCandidateId])].filter(Boolean));
   for(const candidate of visual.candidates.filter(candidate=>candidateIds.has(candidate.id))){
    const artifact=visualArtifact(candidate);
    if(artifact?.file)materials.push({...artifact,path:resolve(projectRoot,artifact.file)});
   }
   if(saved.savedStyleId)try{materials.push(...await frozenVisualStyleReferences(service,id,saved));}
   catch(error){
    detailIssue=error.code==='ENOENT'?'已保存风格的冻结图片缺失，请恢复原图':error.message;
    errors.push({path:error.path??projectRoot,source:'project',message:detailIssue,action:'恢复已冻结的风格资料后重新检查'});
   }
  }
  if(!revision&&!detailIssue&&!revisionIssue){
   collect(context);
   for(const refId of context.referenceIds??input.referenceIds??[]){const ref=project.referencePlanning?.references?.find(r=>r.id===refId&&!r.deletedAt);if(ref)materials.push(ref);else errors.push({path:refId,source:'project',message:'选定参考已缺失',action:'重新选择当前工程参考后重新检查'});}
  }
  for(const material of revision?.materials??materials.map(reference=>({reference}))){
   const {reference}=material;
   try{
    // 素材只能通过已验证迁移索引或当前工程位置解析，不读取正文任意绝对路径。
    const local=revision?await resolveRevisionMaterial(service,id,material):await requestArtifact(service,id,reference),path=resolve(local.path??'');
    if(!isAbsolute(local.path??'')||!contained(projectRoot,path))throw new Error('资料不属于当前工程的受验证位置');
    await add(path,'project',relative(projectRoot,path).replaceAll('\\','/'),reference.sha256);
   }catch(error){errors.push({path:reference.path,source:'project',message:error.message,action:'恢复原素材或重新选择当前工程资料后重新检查'});}
  }
  const manifest={schema:'layerscene-scoped-artifacts-v1',kind,locations:{installation:root,data:resolve(service.root),project:projectRoot,codexWorkspace:{host:binding?.host??null,projectId:binding?.projectId??null,directory:binding?.cwd??binding?.workingDirectory??null}},project:{id,file:join(projectRoot,'project.json'),revision:project.revision,mutable:true},...(workflow?{workflow}:{}),files};
  manifest.digest=hash(JSON.stringify(manifest));
  const scopeIssue=detailIssue??revisionIssue;
  const checks=[issue('artifacts','任务资料',errors.length||scopeIssue?'blocked':'ready',scopeIssue??(errors.length?'必要资料待恢复':'必要资料的位置、版本和摘要已核对'),errors.length?'恢复下列资料后重新检查':null,errors)];
  if(errors.length||scopeIssue)return {checks,manifest};
  checks.push(await hostCheck({id,input,binding,manifest,sharedMainEvidence}));
  for(const file of files)try{await regular(file.path);if(hash(await readFile(file.path))!==file.sha256)throw new Error('宿主核验期间资料摘要已变化');}catch(error){errors.push({path:file.path,source:file.source,message:error.code==='ENOENT'?'宿主核验期间资料缺失':error.message,action:file.source==='installation'?'恢复对应版本的 LayerScene 随附资料后重新检查':'恢复原素材或重新选择当前工程资料后重新检查'});}
  if(errors.length)checks[0]=issue('artifacts','任务资料','blocked','宿主核验期间必要资料已变化','恢复下列资料后重新检查',errors);
  return {checks,manifest};
 }
 return {check,verifyFrozen};
}
