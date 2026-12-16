import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {extname,isAbsolute,join,relative} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {localPath,readSource,validId} from './canvas-sources.js';
import {readRestyleJob,restyleDependencies as dependencies,restyleId,validRestyleStem} from './canvas-restyle.js';
import {restyleWorkflow,boundRestyleWorkflow} from './batch-restyle-skill.js';
import {visualPageState} from './page-state.js';

const hashPattern=/^[a-f0-9]{64}$/;
const key=stem=>stem.toLowerCase();

export function manifestMembers(service,job,directory){
 const stems=new Set();
 if(!job.items.length||job.items.length>500)throw service.editError('请选择原制作清单中的 1 至 500 张图片');
 return job.items.map(item=>{
  if(!validRestyleStem(item?.stem)||stems.has(key(item.stem))||typeof item.requirement_version!=='string'||
   !item.requirement_version||!hashPattern.test(item.source?.sha256??'')||
   item.depends_on!=null&&(!Array.isArray(item.depends_on)||!item.depends_on.every(validRestyleStem))||
   item.base_stem!=null&&!validRestyleStem(item.base_stem))
   throw service.editError('原制作清单中的页面、来源或依赖记录无效，请用原 skill 核对');
  const sourcePath=localPath(service,item.source.path),ext=extname(sourcePath);
  const child=relative(directory,sourcePath);
  if(!ext||!child||isAbsolute(child)||/^\.\.(?:[\\/]|$)/.test(child)||
   child.slice(0,-ext.length).replaceAll('\\','/')!==item.stem||job.recursive!==true&&item.stem.includes('/'))
   throw service.editError(`「${item.stem}」不在原制作清单登记的取图范围内`);
  stems.add(key(item.stem));
  return {stem:item.stem,sourcePath,sourceSha256:item.source.sha256,version:item.requirement_version};
 });
}

function chooseWork(service,job,rows){
 const items=new Map(job.items.map(item=>[key(item.stem),item])),groups=new Map();
 for(const row of rows){
  if(!groups.has(row.sourceSha256))groups.set(row.sourceSha256,[]);
  groups.get(row.sourceSha256).push(row);
 }
 const referenced=new Set(job.items.flatMap(dependencies));
 const submitted=new Set(job.calls.filter(call=>validRestyleStem(call?.item_id)&&call.version===items.get(key(call.item_id))?.requirement_version).map(call=>key(call.item_id)));
 for(const group of groups.values()){
  const used=group.filter(row=>referenced.has(key(row.stem))||submitted.has(key(row.stem)));
  const canonical=used[0]??group[0],aliases=new Set(group.map(row=>key(row.stem)));
  if(used.length>1||group.some(row=>dependencies(items.get(key(row.stem))).some(dep=>aliases.has(dep))))
   throw service.editError(`同一来源「${group.map(row=>row.stem).join('、')}」存在依赖冲突或多份原调用，请用原 skill 核对页面 stem 和调用记录`,409);
  for(const row of group)row.workStem=canonical.stem;
 }
 const follows=new Map(rows.map(row=>[key(row.stem),row]));
 const targets=new Map(rows.filter(row=>row.workStem===row.stem).map(row=>[key(row.stem),row]));
 const checked=new Set(),visiting=new Set();
 function visit(stem){
  if(checked.has(stem))return;
  if(visiting.has(stem))throw service.editError(`原制作清单的依赖在来源除重后形成循环：${targets.get(stem)?.stem}`,409);
  visiting.add(stem);
  for(const dep of dependencies(items.get(stem))){
   const parent=follows.get(dep);
   if(!parent)throw service.editError(`「${targets.get(stem).stem}」的原依赖不存在：${dep}`,409);
   visit(key(parent.workStem));
  }
  visiting.delete(stem);checked.add(stem);
 }
 for(const stem of targets.keys())visit(stem);
}

async function checkedAlias(service,row,directory){
 const bytes=await readSource(service,row.sourcePath,25*1024*1024,directory);
 if(createHash('sha256').update(bytes).digest('hex')!==row.sourceSha256)
  throw service.editError('重复来源的文件摘要已变化，请用原 skill 核对来源',409);
}

export function createCanvasBatchRestyles(service,restyles,importBatches){
 const active=new Map(),directory=join(service.root,'.canvas-restyle-batches');
 function batchPath(batchId){
  if(!validId(batchId))throw service.editError('请提供原换风格批次标识');
  return join(directory,`${batchId}.json`);
 }
 async function load(batchId){
  try{return JSON.parse(await readFile(batchPath(batchId),'utf8'));}
  catch(error){if(error.code==='ENOENT')return null;throw error;}
 }
 async function persist(record){
  await mkdir(directory,{recursive:true});
  const temporary=join(directory,`${randomUUID()}.tmp`);
  try{await writeFile(temporary,JSON.stringify(record),{flag:'wx'});await rename(temporary,batchPath(record.batchId));}
  finally{await rm(temporary,{force:true});}
 }
 async function exclusive(batchId,action){
  const operation=(active.get(batchId)??Promise.resolve()).catch(()=>{}).then(action);
  active.set(batchId,operation);
  try{return await operation;}finally{if(active.get(batchId)===operation)active.delete(batchId);}
 }
 async function targetsFor(binding,rows,targets,importOperationId){
  const {projectId}=binding,result=new Map();
  if(importOperationId){
   const imported=await importBatches.state({operationId:importOperationId,projectId});
   if(!imported.batchId)throw service.editError('请先完成已确认的原图批次导入',409);
   const project=await service.readCanvasProject(projectId),originals=project.imageImport.batches.flatMap(batch=>batch.items).filter(item=>item.status==='imported');
   for(const row of rows){
    const matches=imported.items.filter(item=>item.sha256===row.sourceSha256&&item.pageAvailable);
    const ids=new Set(matches.map(item=>item.pageId));
    if(ids.size>1)throw service.editError(`「${row.stem}」对应多个界面，请明确指定目标`,409);
    if(ids.size){
     const pageId=[...ids][0],original=originals.find(item=>item.pageId===pageId&&item.source.sha256===row.sourceSha256);
     result.set(row.workStem,{pageId,sourceVersionId:original?.referenceId,association:matches.some(item=>item.status==='imported')?'imported':'reused'});
    }
   }
   for(const item of imported.items){
    if(rows.some(row=>!relative(row.sourcePath,item.filePath??item.sourcePath)))continue;
    const canonical=rows.find(row=>row.sourceSha256===item.sha256&&row.stem===row.workStem);
    if(canonical){
     const sourcePath=item.filePath??item.sourcePath;
     rows.push({stem:item.relativePath,sourcePath,sourceSha256:item.sha256,workStem:canonical.stem,fromImport:true});
    }else if(item.status==='failed'){
     rows.push({stem:item.relativePath,sourcePath:item.sourcePath,workStem:null,error:item.error??'原图导入失败'});
    }
   }
  }else for(const target of targets??[]){
   const row=rows.find(row=>row.stem===target.stem);
   if(!row)throw service.editError(`原制作清单没有登记目标来源「${target.stem}」`);
   const record={pageId:target.pageId,...(target.sourceVersionId?{sourceVersionId:target.sourceVersionId}:{})};
   const prior=result.get(row.workStem);
   if(prior&&!isDeepStrictEqual(prior,record))throw service.editError(`重复来源「${row.stem}」指向不同界面或源图版本，请核对目标`,409);
   result.set(row.workStem,record);
  }
  return result;
 }
 async function view(record,job,{sync=false}={}){
  const {rows,batchId,scope,projectId,manifestPath,instructions,styleReferencePath}=record;
  const binding=await boundRestyleWorkflow(service,record.workflow)
   .catch(error=>({workflow:record.workflow,workflowIssue:error.message}));
  const jobItems=new Map(job.items.map(item=>[key(item.stem),item])),results=new Map();
  let projectStatus=null,styleEvidence;
  for(const row of rows.filter(row=>row.workStem===row.stem)){
   const original=jobItems.get(key(row.stem));
   let response;
   try{
    if(!row.requestId){
     if(binding.workflowIssue)throw service.editError(binding.workflowIssue,409);
     if(row.error)throw service.editError(row.error);
     if(!original||original.requirement_version!==row.version||original.source?.sha256!==row.sourceSha256||
      relative(row.sourcePath,localPath(service,original.source.path)))throw service.editError('原制作清单中的来源或需求版本已变化，请在聊天核对原请求',409);
     styleEvidence??=await restyles.styleEvidence(styleReferencePath);
     const start=await restyles.start({manifestPath,stem:row.stem,sourcePath:row.sourcePath,styleReferencePath,instructions,
      ...(projectId?{projectId,pageId:row.pageId,sourceVersionId:row.sourceVersionId}:{})},{loaded:job,batchId,styleEvidence,workflow:record.workflow});
     row.requestId=start.requestId;
     row.sourceVersionId=start.sourceVersionId;
     if(start.designSize)row.designSize=start.designSize;
    }
    response=sync?await restyles.sync({requestId:row.requestId},{loaded:job,batch:true}):{status:original?.status??'historical'};
   }catch(error){
    if(!error.status)throw error;
    response={status:'needs_review',reason:error.message};
   }
   const waitingFor=original?.requirement_version===row.version?dependencies(original).filter(dep=>jobItems.get(dep)?.status!=='accepted')
    .map(dep=>jobItems.get(dep)?.stem??dep):[];
   const family=original?.family??null,kind=original?.kind??null;
   const {status,reason,calls=[],files}=response;
   const candidates=(response.candidates??[]).map(candidate=>({
    id:candidate.id,sha256:candidate.sha256,sourceFilePath:candidate.sourceFilePath,status:candidate.skillStatus,reason:candidate.reason,
    imageUrl:projectId?`/api/projects/${projectId}/visual-original-images/${candidate.id}`:
     `/api/canvas/restyle/batches/${batchId}/images/${row.requestId}/${candidate.id}${candidate.skillStatus==='accepted'?'?formal=1':''}`,
   }));
   results.set(row.stem,{requestId:row.requestId??null,requirementVersion:row.version,status,reason:reason??original?.blocked_reason??null,waitingFor,family,kind,
    baseStem:original?.base_stem??null,dependencies:original?dependencies(original).map(dep=>jobItems.get(dep)?.stem??dep):[],
    calls,files,candidates,designSize:row.designSize,pageId:row.pageId??null,sourceVersionId:row.sourceVersionId??null,association:row.association??null});
  }
  if(projectId){
   try{projectStatus=await service.readCanvasProject(projectId);}
   catch(error){if(!error.status)throw error;}
  }
  const items=rows.map(row=>{
   const result=results.get(row.workStem),page=projectStatus?.pages.find(page=>page.id===row.pageId);
   const selectedCandidateId=page?visualPageState(projectStatus,page.id).selection?.candidateId??null:null;
   const duplicate=row.workStem!==null&&row.workStem!==row.stem;
   return {stem:row.stem,sourcePath:row.sourcePath,sourceSha256:row.sourceSha256??null,workStem:row.workStem,pageId:null,association:null,
    ...result,...(duplicate?{association:'reused'}:{}),
    ...(row.error?{status:'needs_review',reason:row.error,waitingFor:[],calls:[],files:null,candidates:[]}:{}),
    pageName:page?.name??null,pageAvailable:!!page,selectedCandidateId};
  });
  const workItems=items.filter(row=>row.stem===row.workStem&&row.requestId).map(({stem,requestId,requirementVersion,sourcePath,status,dependencies,waitingFor,family,kind,baseStem,designSize})=>
   ({stem,requestId,requirementVersion,sourcePath,status,dependencies,waitingFor,family,kind,baseStem,designSize}));
  const aliases=new Set(rows.filter(row=>row.workStem&&row.workStem!==row.stem).map(row=>key(row.stem)));
  const duplicateCalls=job.calls.filter(call=>typeof call.item_id==='string'&&aliases.has(key(call.item_id))).map(call=>({stem:call.item_id,id:call.id,status:call.status}));
  return {...binding,batchId,manifestPath,delivery:record.delivery,projectId,scope,styleReferencePath,outputDirectory:record.outputDirectory,items,workItems,
   decisions:job.decisions,budget:job.budget,duplicateCalls};
 }
 async function start({manifestPath,instructions,workflowFingerprint,delivery='file',projectId=null,targets,importOperationId}){
  if(typeof instructions!=='string'||!instructions.trim()||instructions.length>10000||!['file','page'].includes(delivery)||
   (delivery==='page'?(!validId(projectId)||(!importOperationId&&!targets)||!!importOperationId&&!!targets):projectId!=null||targets!==undefined||importOperationId!==undefined)||
   importOperationId!==undefined&&!validId(importOperationId)||
   targets!==undefined&&(!Array.isArray(targets)||!targets.length||targets.length>500||targets.some(target=>!validRestyleStem(target?.stem)||
    !validId(target.pageId)||target.sourceVersionId!==undefined&&!validId(target.sourceVersionId))))
   throw service.editError('请核对本次换风格要求和交付方式，界面交付请明确指定原图导入批次或逐图界面');
  const path=await realpath(localPath(service,manifestPath)).catch(error=>{throw service.editError(`无法打开原制作清单：${error.code??error.message}`);});
  const job=await readRestyleJob(service,path),sourceDir=localPath(service,job.source_dir),rows=manifestMembers(service,job,sourceDir);
  const batchId=restyleId([path,rows.map(row=>[row.stem,row.version])]);
  const binding={batchId,manifestPath:path,delivery,projectId,instructions,targets:targets??null,importOperationId:importOperationId??null,
   scope:{directory:sourceDir,recursive:job.recursive===true},styleReferencePath:localPath(service,job.style_ref?.path),outputDirectory:localPath(service,job.output_dir)};
  return exclusive(batchId,async()=>{
   const previous=await load(batchId);
   const workflow=previous?previous.workflow:(await restyleWorkflow(service)).workflow;
   if(workflowFingerprint!==undefined&&workflowFingerprint!==workflow?.fingerprint)
    throw service.editError('换风格工作流已变化，请重新核对随附版本和批次输入。',409);
   if(previous){
    const {rows,workflow,...existing}=previous;
    if(!isDeepStrictEqual(existing,binding))throw service.editError('原制作清单已有批次，请使用原批次标识继续',409);
    return view(previous,job,{sync:true});
   }
   chooseWork(service,job,rows);
   const pageTargets=await targetsFor(binding,rows,targets,importOperationId);
   for(const row of rows){
    if(!row.workStem)continue;
    if(delivery==='page'){
     const target=pageTargets.get(row.workStem);
     if(target)Object.assign(row,target);
     else row.error='本批来源尚无已明确关联的工程界面';
    }
   if(row.workStem!==row.stem){
    try{await checkedAlias(service,row,row.fromImport?undefined:sourceDir);}
     catch(error){if(!error.status)throw error;row.error=error.message;}
    }
   }
   const record={...binding,workflow,rows},result=await view(record,job);
   await persist(record);
   return result;
  });
 }
 async function sync({batchId}){
  return exclusive(batchId,async()=>{
   const record=await load(batchId);
   if(!record)throw service.editError('未找到原换风格批次，请核对聊天中的批次标识',404);
   const job=await readRestyleJob(service,record.manifestPath),previous=structuredClone(record.rows);
   const result=await view(record,job,{sync:true});
   if(!isDeepStrictEqual(record.rows,previous))await persist(record);
   return result;
  });
 }
 return {start,sync,image:(batchId,requestId,callId,formal)=>restyles.batchImage(batchId,requestId,callId,formal)};
}
