import {stableId} from './batch-workbench-layout.js';
import {componentStyleId} from './project-creative.js';
import {freezeColorPlan,producePalette,paletteIsCurrent} from './production-palette.js';
import {productionObservations} from './batch-workbench-list-review.js';
import {productionMembers} from '../../public/editor/creative-scope.js';
import {fillRequirements,isProgressFill} from './progress-fill.js';
import {runListGuard} from './component-analysis-rules.js';
import {pendingRecognition} from './canvas-recognition.js';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {link,lstat,mkdir,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {workflowSource} from './workflow-source.js';
import {productionWorkflow} from './component-production-workflow.js';
import {latestQualified,regressed} from './component-auto-sync.js';
import {basename,dirname,join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual,promisify} from 'node:util';
import {componentProductionListPath} from './canvas-component-observation.js';
import {componentPng} from './png.js';
import {imageLimit,readSource,sourceDirectory,textLimit,validId} from './canvas-sources.js';
import {isImageVersionNodeDeleted} from './page-state.js';

const exec=promisify(execFile);
const adapter=fileURLToPath(new URL('./canvas-component-production.py',import.meta.url));
const workbenchAdapter=fileURLToPath(new URL('./batch-workbench-component-skill.py',import.meta.url));
const productionDirectory=service=>join(service.root,'.canvas-component-production');
async function productionRecordNames(service){
 return (await readdir(productionDirectory(service)).catch(error=>{if(error.code==='ENOENT')return [];throw error;}))
  .filter(name=>/^[a-f0-9-]{36}_[a-f0-9-]{36}_[a-f0-9]{64}\.json$/.test(name));
}
async function readProductionRecord(service,name){
 return JSON.parse(await readFile(join(productionDirectory(service),name),'utf8'));
}
export async function readCanvasProductionRecords(service,projectId,pageId){
 const files=(await productionRecordNames(service)).filter(name=>name.startsWith(`${projectId}_${pageId}_`));
 return Promise.all(files.map(name=>readProductionRecord(service,name)));
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const samePath=(left,right)=>typeof left==='string'&&typeof right==='string'&&relative(left,right)==='';
const rowFields={name:'组件名称',description:'组件描述',outputType:'输出类型',englishName:'组件英文名'};
const messages={
 call_reserved:'结果待核对，请沿原调用核对返回。',
 dispatched:'待恢复保存，请使用同一份原返回。',
 saved:'候选已保存，等待单件审核。',
 reviewed:'已审核，等待提交原 PNG。',
 committed:'原 PNG 已提交，等待交付。',
 deferred_timeout:'本次调用已登记超时，按原账本核对。',
 artifact_missing:'原文件暂时不可用，请核对原记录。'
};

function memberState(member,summary,paused){
 const latest=member.stages.at(-1),id=member.row['组件编号'];
 if(member.qualification==='qualified')return {status:'qualified',reason:member.reason};
 if(summary.blocked?.some(item=>item.component_id===id&&item.state==='blocked_infrastructure'))
  return {status:'needs-attention',reason:'基础设施异常，已暂跳过该组件，保留原调用待核对。'};
 if(summary.failed?.includes(id)||summary.blocked?.some(item=>item.component_id===id)||
  ['call_reserved','dispatched','rejected_content','deferred_timeout','artifact_missing'].includes(latest?.status))
  return {status:'needs-attention',reason:latest?.reason??messages[latest?.status]??'请核对原制作记录。'};
 if(summary.pending_delivery?.includes(id))return {status:'in-progress',reason:'已审核，等待原 PNG 交付。'};
 if(paused)return {status:'needs-attention',reason:'原制作已暂停。'};
 if(summary.stop_reason==='approved_call_limit'||summary.stop_reason==='timeout_circuit')
  return {status:'needs-attention',reason:summary.stop_reason==='approved_call_limit'?'已达原批准调用上限。':(summary.infrastructure_failure_limit===5?'连续 5 次基础设施异常，已暂停新增派发。':'原工作流已暂停新增派发，请核对超时记录。')};
 if(member.qualification==='pending'||member.qualification==='rejected')
  return {status:'needs-attention',reason:member.reason};
 if(latest&&!['pending','prepared'].includes(latest.status))
  return {status:'in-progress',reason:messages[latest.status]??null};
 return {status:'pending',reason:null};
}

export function createCanvasComponentProduction(service,observation,overrideDirectory){
 // 安装选择仅指定工具内的已验证版本，脚本路径由随附清单解析。
 const resolveWorkflow=request=>productionWorkflow(service,request,overrideDirectory&&basename(overrideDirectory));
 const base='/api/canvas/component-production';
 const directory=()=>productionDirectory(service);
 const operations=new Map();
 const unavailable=message=>service.editError(message,409);
 const records=()=>productionRecordNames(service);
 const readRecord=name=>readProductionRecord(service,name);
 async function locate(id){
  if(!/^[a-f0-9]{64}$/.test(id??''))throw service.editError('请提供原组件制作请求标识');
  return (await records()).find(name=>name.endsWith(`_${id}.json`))??null;
 }
 async function exclusive(id,action){
  const earlier=operations.get(id)??Promise.resolve(),current=earlier.catch(()=>{}).then(action);
  operations.set(id,current);
  try{return await current;}finally{if(operations.get(id)===current)operations.delete(id);}
 }
 async function persist(name,record){
  await mkdir(directory(),{recursive:true});
  const temp=join(directory(),`${randomUUID()}.tmp`);
  try{
   await writeFile(temp,JSON.stringify(record),{flag:'wx'});
   await rename(temp,join(directory(),name));
  }finally{await rm(temp,{force:true});}
 }
 async function readAuthority(outputDirectory,materialsRoot,request){
  const {workflow,root}=await resolveWorkflow(request);
  try{
   const python=await service.workflowRuntime.imagePython();
   const {stdout}=await exec(python,['-B',adapter,root,outputDirectory,...(materialsRoot?[materialsRoot]:[])],{timeout:35000,windowsHide:true,maxBuffer:8*1024*1024,
    encoding:'utf8',env:{...process.env,PYTHONIOENCODING:'utf-8'}});
   return {...JSON.parse(stdout),workflow};
  }catch(error){
   let detail;
   try{detail=JSON.parse(error.stdout).error;}catch{}
   throw unavailable(`原组件制作记录待核对：${detail??(error.code==='ENOENT'?'当前 Python 或原 skill 不可用。':'请核对原 skill 安装和原账本目录。')}`);
  }
 }
 async function validateList(path,allowEmpty=false){
  const {root}=await resolveWorkflow();
  try{
   const python=await service.workflowRuntime.imagePython();
   await runListGuard(python,root,path,allowEmpty);
  }catch(error){
   throw service.editError('原 skill 无法校验五列清单：'+(error.stderr?.trim()||'请核对原 skill 与 Python 运行环境。'),409);
  }
 }
 async function workbenchOperation(action,input){
  if(action==='initialize'){
   // 原工作流以同一份 visual_spec 驱动制作和逐项视觉审核。
   for(const {row,observation} of input.scope.members){
    if(!observation?.fill)continue;
    const spec=input.specs[row.id]?.visualSpec;
    if(observation.question)throw unavailable(row.id+' 满条待核对，'+observation.question);
    for(const [key,value] of Object.entries(fillRequirements(observation))){
     if(typeof spec?.[key]!=='string'||!spec[key].trim())throw unavailable(row.id+' 满条的视觉规格缺少 '+key);
     spec[key]+='。'+value;
    }
   }
  }
  const skillDirectory=(await resolveWorkflow(input.scope)).root;
  const python=await service.workflowRuntime.imagePython();
  try{
   const {stdout}=await new Promise((resolve,reject)=>{
    const child=execFile(python,['-B',workbenchAdapter,skillDirectory,action],{timeout:45000,windowsHide:true,
     maxBuffer:8*1024*1024,encoding:'utf8',env:{...process.env,PYTHONIOENCODING:'utf-8'}},
    (error,stdout)=>error?reject(Object.assign(error,{stdout})):resolve({stdout}));
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(input),'utf8');
   });
   return JSON.parse(stdout);
  }catch(error){
   let detail;
   try{detail=JSON.parse(error.stdout).error;}catch{}
   throw unavailable(`原组件制作需核对：${detail??'请检查原工作目录和原 skill 运行环境。'}`);
  }
 }
 async function frozenListPath(list,authorityListPath,subset){
  const path=componentProductionListPath(authorityListPath,subset?stableId(list.id,subset.digest):list.id),folder=dirname(path);
  try{
   await mkdir(folder,{recursive:true});
   const actual=await sourceDirectory(service,folder);
   if(!samePath(actual,folder))throw unavailable('冻结制作清单须位于权威清单目录中的实际文件夹。');
   const exists=()=>lstat(path).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
   if(!await exists()){
    const bytes=await readSource(service,list.filePath,textLimit);
    if(sha(bytes)!==list.listSha256)throw unavailable('冻结制作清单时，原清单字节已变化，请重新核对。');
    const temporary=join(folder,randomUUID()+'.tmp');
    try{
     await writeFile(temporary,subset?.bytes??bytes,{flag:'wx'});
     await link(temporary,path).catch(error=>{if(error.code!=='EEXIST')throw error;});
    }finally{await rm(temporary,{force:true});}
   }
   if(!(await exists())?.isFile()||sha(await readSource(service,path,textLimit,folder))!==(subset?.sha256??list.listSha256))
    throw unavailable('原冻结制作清单已变化，请核对对应修订和已确认的文件。');
  }catch(error){
   if(error.status)throw error;
   throw unavailable(`无法保存制作清单修订「${path}」（${error.code??error.message}），请核对素材目录。`);
  }
  return path;
 }
 async function prepare(input){
  const result=await prepareFromObservation(await observation.prepare(input),input.componentIds,{approvalId:input.componentApproval});
  return {...result,workflowSource:workflowSource(await resolveWorkflow(result.approval))};
 }
 async function prepareFromObservation(prepared,selectedIds,{legacy=false,approvalId,batch}={}){
  const {source,list,target,authorityListPath}=prepared;
  if(source.removed)throw unavailable('来源图版已删除，请先恢复节点。');
  if(list?.archived)throw service.editError('归档清单可查看。请在当前工程登记清单并确认制作范围。',409);
  if(prepared.listFileStatus!=='verified'||!list?.rows.length)
   throw service.editError('请先在选定图片版本登记并核对原 skill 的权威组件清单',409);
  let approval=approvalId&&list.approvals.find(value=>value.id===approvalId&&value.intent==='production');
  if(list.inheritance&&!approval)throw unavailable('请在继承后的组件观察中确认本次制作成员和额度。');
  if(approvalId&&(!approval||selectedIds&&!isDeepStrictEqual(selectedIds,approval.componentIds)))
   throw unavailable('请沿用画布冻结的制作确认及其实际成员。');
  if(approval?.stopConditions?.includes('unknown-result')){
   const runs=await readCanvasProductionRecords(service,target.projectId,target.pageId);
   const run=runs.find(r=>r.target.approvalId===approval.id&&r.target.revisionId===list.id&&r.summary.policy_sha256);
   if(run){
    if(run.authorityError)throw unavailable(run.authorityError);
    approval={...approval,originalStopConditions:approval.stopConditions,policySha256:run.summary.policy_sha256,
     stopConditions:approval.stopConditions.map(condition=>condition==='unknown-result'?'five-consecutive-infrastructure-failures':condition)};
   }
  }
  // 已有批准只读取其冻结成员。新请求在准备与登记时核对同一组可制作基础件。
  const scope=approval?[]:productionMembers(list);
  const componentIds=approval?.componentIds??selectedIds??(target.componentId?[target.componentId]:
   scope.filter(item=>item.action==='generate').map(item=>item.id));
  const blocked=scope.find(item=>item.reason&&Array.isArray(componentIds)&&componentIds.includes(item.id));
  if(blocked)throw unavailable(blocked.reason);
  if(!componentIds?.length&&scope.length&&scope.every(item=>item.reason))throw unavailable(scope[0].reason);
  if(!Array.isArray(componentIds)||!componentIds.length||new Set(componentIds).size!==componentIds.length||
   componentIds.some(id=>!list.rows.some(row=>row.id===id)))
   throw service.editError('请核对本次制作所选的清单成员',409);
  if(list.inheritance?.items.some(item=>pendingRecognition(item)&&list.rows.some(row=>row.englishName===item.key&&componentIds.includes(row.id))))
   throw unavailable('请先重新识别变化组件并应用结果。');
  const references=approval?[]:productionObservations(list.rows,list.observations);
  const members=list.rows.filter(row=>componentIds.includes(row.id)).map(row=>({...row,
   observation:approval?approval.members.find(item=>item.row.id===row.id).observation:
    references.find(item=>item.componentId===row.id)??null
  }));
  const pendingFill=members.find(row=>row.observation?.question&&isProgressFill(row,row.observation));
  if(pendingFill)throw unavailable(pendingFill.id+' 满条待核对，'+pendingFill.observation.question);
  const {projectId,pageId,sourceVersionId,sourceSha256,filePath}=target;
  let subset;
  if(batch&&!approval&&!legacy&&members.length!==list.rows.length){
   const lines=['| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |','| --- | --- | --- | --- | --- |'];
   for(const [i,row] of members.entries())lines.push('| '+['C'+String(i+1).padStart(2,'0'),row.name,row.description,row.outputType,row.englishName]
    .map(value=>value.replaceAll('|','\\|')).join(' | ')+' |');
   const bytes=Buffer.from(lines.join('\n')+'\n');
   const style=componentStyleId(await service.readCanvasProject(projectId),pageId);
   const digest=sha(JSON.stringify([batch.batchId,batch.workflow?.fingerprint,list.id,list.observationVersion,list.listSha256,scope,members,style]));
   subset={bytes,sha256:sha(bytes),digest,style};
  }
  return {source,members,...(subset?{style:subset.style}:{}),...(prepared.corrections?{corrections:prepared.corrections}:{}),...(approval?{approval}:{}),target:{projectId,pageId,sourceVersionId,sourceSha256,filePath,
   revisionId:list.id,...(!legacy?{authorityListPath}:{}),listPath:legacy?list.filePath:await frozenListPath(list,authorityListPath,subset),
   ...(subset?{productionListSha256:subset.sha256,productionPlanDigest:subset.digest}:{}),
   listSha256:list.listSha256,listVersion:list.version,componentIds:members.map(row=>row.id),...(approval?{approvalId:approval.id}:{})
  }};
 }
 function projectAuthority(authority,target,members,requestId){
  const original=authority.confirmation.entries.some(entry=>samePath(entry.component_list_path,target.listPath)&&
   entry.component_list_sha256===(target.productionListSha256??target.listSha256)&&entry.revision===target.listVersion);
  const sameList=samePath(authority.listPath,target.listPath);
  if(!samePath(authority.sourcePath,target.filePath)||authority.sourceSha256!==target.sourceSha256||
   !original||authority.listVersion!==target.listVersion||sameList&&authority.listSha256!==(target.productionListSha256??target.listSha256)||
   authority.members.length!==members.length)
   throw unavailable('原 skill 的源图、确认清单、修订或制作范围与发起目标不符。');
  const {summary,paused}=authority;
  const projected=authority.members.map((member,index)=>{
   const row=members[index],stageComponentId=member.row['组件编号'];
   if(sameList&&stageComponentId!==(target.productionListSha256?'C'+String(index+1).padStart(2,'0'):row.id)||Object.entries(rowFields).some(([key,column])=>row[key]!==member.row[column]))
    throw unavailable('原 skill 制作成员与冻结清单不符，请核对五列原文及成员顺序。');
   const artifacts=member.assets.map(item=>{
    const id=sha(JSON.stringify([item.kind,item.phase,item.attemptId,item.path,item.sha256]));
    return {...item,id,imageUrl:`${base}/image?${new URLSearchParams({requestId,artifactId:id})}`};
   });
   return {componentId:row.id,stageComponentId,row,...memberState(member,summary,paused),stages:member.stages,artifacts};
  });
  return {summary,paused,members:projected,latestQualified:latestQualified(projected)};
 }
 async function start({target,outputDirectory},{checkConfirmation,allowLegacyListPath=false,batch}={}){
  if(!target||!validId(target.revisionId)||!Array.isArray(target.componentIds))
   throw service.editError('请沿用准备时冻结的图片版本、清单修订和成员。');
  const path=await sourceDirectory(service,outputDirectory);
  const requestId=sha(process.platform==='win32'?path.toLowerCase():path);
  return exclusive(target.approvalId??requestId,async()=>{
   const previous=await locate(requestId);
   if(previous){
    const record=await readRecord(previous);
    if(!isDeepStrictEqual(target,record.target))throw unavailable('原制作目录已属于另一冻结目标，请沿用原请求。');
    await checkConfirmation?.(record.confirmation);
    return record;
   }
   if(target.approvalId){
    const prefix=`${target.projectId}_${target.pageId}_`;
    for(const name of (await records()).filter(name=>name.startsWith(prefix))){
     const original=await readRecord(name);
     if(original.target.approvalId===target.approvalId)
      throw unavailable(`这份制作确认已对应原请求 ${original.requestId}，请沿原切图目录继续。`);
    }
   }
   const prepared=await observation.prepare({...target,componentRevision:target.revisionId},target.filePath);
   const ready=await prepareFromObservation(prepared,target.componentIds,{legacy:allowLegacyListPath&&!target.authorityListPath,approvalId:target.approvalId,batch});
   if(!isDeepStrictEqual(ready.target,target))throw unavailable('制作发起时的源图、清单或修订已变化，请核对后再继续。');
   if(!ready.approval&&!batch&&productionMembers(prepared.list).some(m=>m.baseId&&target.componentIds.includes(m.baseId)))
    throw unavailable('母版及改色依赖须在画布确认后再制作。');
   const authority=await readAuthority(path,undefined,ready.approval??batch);
   if(authority.summary.reserved_calls!==0)throw unavailable('该目录已有调用记录，请恢复原请求或从已有成果入口查看。');
   for(const [index,member] of ready.members.entries()){
    const {observation}=member;
    if(!observation?.fill)continue;
    const {position,visualSpec}=authority.members[index]??{};
    if(!isDeepStrictEqual(position?.referenceBBox,observation.referenceBBox)||
       Object.entries(fillRequirements(observation)).some(([key,value])=>!visualSpec?.[key]?.includes(value)))
     throw unavailable(member.id+' 满条的原图范围或审核要求与制作规格不符。');
   }
   if(ready.approval){
    const {approval}=ready;
    if(authority.confirmation.confirmation_id!==approval.id||authority.route!==approval.routingPolicy||
     (authority.summary.infrastructure_failure_limit??null)!==(approval.stopConditions?.includes('five-consecutive-infrastructure-failures')?5:null)||
     authority.summary.call_limit!==approval.callLimit||!isDeepStrictEqual(authority.summary.phase_call_limits,approval.phaseCallLimits)||
     authority.members.some(({position},index)=>!isDeepStrictEqual(position?.referenceBBox,ready.members[index]?.observation.referenceBBox)))
     throw unavailable('原 skill 契约与画布冻结的制作确认不一致，请核对确认标识、成员观察、路线与额度。');
   }
   const members=ready.members.map(({observation,...row})=>row);
   const production=projectAuthority(authority,target,members,requestId);
   let colorPlan=ready.approval?.colorPlan;
   if(batch&&target.productionListSha256){
    const callLimit=authority.summary.call_limit;
    if(!samePath(authority.listPath,target.listPath)||!Number.isInteger(callLimit)||callLimit<1||
       callLimit>members.reduce((n,row)=>n+(row.outputType==='单图'?4:6),0)||
       authority.members.some(({position},i)=>!isDeepStrictEqual(position?.referenceBBox,ready.members[i].observation?.referenceBBox)))
     throw unavailable('请核对整批确认内实际制作成员、正常观察位置与调用上限。');
    colorPlan=freezeColorPlan(prepared.list,ready.source,{componentIds:target.componentIds,callLimit,workflow:authority.workflow},ready.style);
   }
   await checkConfirmation?.(authority.confirmation);
   const record={requestId,target,workflow:authority.workflow,...(colorPlan?{colorPlan,...(batch?{batchId:batch.batchId}:{})}:{}),outputDirectory:path,contractPath:join(path,'two-stage-contract.json'),
    contractSha256:authority.contractSha256,route:authority.route,confirmation:authority.confirmation,
    ...production,registeredAt:new Date().toISOString()};
   await service.candidateOperation(target.projectId,async()=>{
    const project=await service.readCanvasProject(target.projectId);
    const page=service.pageFor(project,target.pageId);
    if(isImageVersionNodeDeleted(page,target.sourceVersionId))
     throw unavailable('来源图版已删除，请先恢复节点。');
    await persist(`${target.projectId}_${target.pageId}_${requestId}.json`,record);
   });
   return record;
  });
 }
 async function sync({requestId},automatic,derive=true){
  const run=await exclusive(requestId,async()=>{
   const name=await locate(requestId);
   if(!name)throw service.editError('找不到原组件制作请求，请核对聊天中的请求标识。',404);
   const record=await readRecord(name);
   if(record.requestId!==requestId||name!==`${record.target.projectId}_${record.target.pageId}_${requestId}.json`)
    throw unavailable('原组件请求与工程或界面标识不一致。');
   let current;
   try{
    const authority=await readAuthority(record.outputDirectory,record.materialsRoot,record);
    if(record.contractSha256!==authority.contractSha256||regressed(record,authority))
     throw unavailable('原契约或调用历史发生变化，请沿原工作目录核对。');
    if(record.summary.policy_sha256&&record.summary.policy_sha256!==authority.summary.policy_sha256||
       authority.summary.policy_sha256&&(authority.confirmation.confirmation_id!==record.target.approvalId||
       authority.summary.infrastructure_failure_limit!==5))
     throw unavailable('异常处理补充记录与原制作确认不匹配，请核对原任务。');
    current={...record,...projectAuthority(authority,record.target,record.members.map(item=>item.row),requestId),authorityError:null};
   }catch(error){
    if(!error.status)throw error;
    const backup=!record.target.authorityListPath&&await observation.verifiedPreviousList(record.target).catch(()=>null);
    const recovery=backup?` 原确认仍绑定原清单路径「${record.target.listPath}」。已核对同一修订的原字节备份「${backup}」，可用于核对原确认路径；原 skill 仍须校验该路径上的原字节。`:'';
    current={...record,authorityError:error.message+recovery};
   }
   if(!isDeepStrictEqual(current,record)){
    if(automatic&&!automatic.active())return record;
    const release=await automatic?.beginMutation?.();
    try{
     if(automatic&&current.authorityError){
      // 已删除图版仅展示历史证据。离线错误交给扫描器重试，不覆盖原审核投影。
      const {projectId,pageId,sourceVersionId}=record.target;
      const project=await service.readCanvasProject(projectId);
      if(isImageVersionNodeDeleted(service.pageFor(project,pageId),sourceVersionId))return current;
     }
     if(automatic&&(!automatic.active()||!isDeepStrictEqual(await readRecord(name),record)))return record;
     await persist(name,current);
    }finally{release?.();}
   }
   return current;
  });
  if(!run.colorPlan||!derive||automatic&&!automatic.active())return run;
  // 先释放原请求锁，避免与还原时持有的工程写锁互相等待。
  const release=await automatic?.beginMutation?.();
  try{
   const variants=await producePalette(service,run,image);
   if(isDeepStrictEqual(variants,run.variants))return run;
   return await exclusive(requestId,async()=>{
    const name=await locate(requestId),latest=await readRecord(name);
    if(!isDeepStrictEqual(latest,run))return latest;
    const updated={...run,variants};
    await persist(name,updated);
    return updated;
   });
  }finally{release?.();}
 }
 async function review({requestId,planDigest,baseId,versionIds,verdict}){
  const run=await sync({requestId});
  const approved=run.variants?.filter(v=>v.baseId===baseId);
  if(!approved?.length||run.authorityError||!['adopt','reject'].includes(verdict)||
     run.colorPlan.digest!==planDigest||approved.some(v=>v.status!=='ready')||
     !isDeepStrictEqual(approved.map(v=>v.versionId),versionIds))
   throw unavailable('请核对母版和全部派生件的原版本后再审核。');
  return exclusive(requestId,async()=>{
   const name=await locate(requestId);
   if(!isDeepStrictEqual(run,await readRecord(name)))throw unavailable('原请求已变化，请刷新后审核。');
   const {projectId,pageId,sourceVersionId,revisionId}=run.target;
   const {list,listStatus}=await observation.prepare({projectId,pageId,sourceVersionId,componentRevision:revisionId});
   if(listStatus!=='current'||!paletteIsCurrent(list,run.colorPlan))
    throw unavailable('原清单或观察已变化，请先核对最新范围。');
   const decision={verdict,baseVersionId:approved[0].baseVersionId,versionIds,planDigest};
   if(!isDeepStrictEqual(run.colorReviews?.[baseId],decision)){
    run.colorReviews={...run.colorReviews,[baseId]:decision};
    await persist(name,run);
   }
   return decision;
  });
 }
 async function registerHistorical({target,list,outputDirectory,materialsRoot,contractSha256,verificationWorkflow}){
  const requestId=sha(JSON.stringify(['historical',target.projectId,target.pageId,target.sourceVersionId,list.id,outputDirectory,contractSha256]));
  const prior=await locate(requestId);
  const authority=await readAuthority(outputDirectory,materialsRoot,prior?await readRecord(prior):{workflow:verificationWorkflow});
  if(authority.contractSha256!==contractSha256)throw unavailable('原契约已变化，请重新核对历史制作依据。');
  const members=authority.members.map(member=>list.rows.find(row=>row.englishName===member.row['组件英文名']));
  if(members.some(row=>!row))throw unavailable('原制作成员与登记的历史清单不符。');
  const frozen={...target,revisionId:list.id,listPath:list.filePath,listSha256:list.listSha256,
   listVersion:authority.listVersion,componentIds:members.map(row=>row.id)};
  const record={requestId,target:frozen,workflow:authority.workflow,outputDirectory,materialsRoot,contractPath:join(outputDirectory,'two-stage-contract.json'),
   contractSha256:authority.contractSha256,route:authority.route,confirmation:authority.confirmation,
   ...projectAuthority(authority,frozen,members,requestId),registeredAt:new Date().toISOString()};
  return exclusive(requestId,async()=>{
   const previous=await locate(requestId),name=`${frozen.projectId}_${frozen.pageId}_${requestId}.json`;
   if(previous){
    const original=await readRecord(previous);
    if(original.workflow&&!isDeepStrictEqual(record.workflow,original.workflow))throw unavailable('请沿用原请求的历史核对版本。');
    record.registeredAt=original.registeredAt;
   }
   await persist(name,record);
   return record;
  });
 }
 async function state({projectId,pageId,sourceVersionId,componentRevision},{includeHistory=false}={}){
  if(![projectId,pageId,sourceVersionId,componentRevision].every(validId))
   throw service.editError('请核对正在查看的工程、界面、图版和清单修订。');
  const all=await readCanvasProductionRecords(service,projectId,pageId);
  const runs=all.filter(item=>item.target.sourceVersionId===sourceVersionId&&(includeHistory||item.target.revisionId===componentRevision))
   .sort((a,b)=>a.registeredAt.localeCompare(b.registeredAt));
  // 旧短条的审核只对原规格有效。单件核对后再供观察、跨修订继承和还原共同使用，保留原账本。
  if(runs.some(run=>run.members.some(m=>m.status==='qualified'))){
   const project=await service.readCanvasProject(projectId);
   for(const {members,target} of runs){
    const list=project.canvasComponentLists?.find(l=>l.id===target.revisionId&&l.pageId===pageId&&l.sourceVersionId===sourceVersionId);
    if(!list?.inheritance?.barReview)continue;
    const approval=list.approvals?.find(a=>a.id===target.approvalId&&a.intent==='production');
    for(const member of members){
     if(member.status!=='qualified')continue;
     const row=list.rows.find(r=>r.id===member.componentId);
     if(!list.inheritance.barReview.keys.includes(row?.englishName))continue;
     const old=list.inheritance.items.find(i=>i.key===row.englishName)?.referenceAsset;
     const bound=approval?.members?.find(m=>m.row.id===row.id)?.observation;
     const current=list.observations.find(o=>o.componentId===row.id);
     if(target.projectId!==projectId||target.pageId!==pageId||target.sourceSha256!==list.sourceSha256||
       target.listSha256!==list.listSha256||target.listVersion!==list.version||!isDeepStrictEqual(target.componentIds,approval?.componentIds)||
       !bound?.fill||!isDeepStrictEqual(member.row,row)||!isDeepStrictEqual(bound.row,row)||
       !['referenceBBox','includes','excludes','fill'].every(k=>isDeepStrictEqual(bound[k],current?.[k]))||
       member.artifacts.some(a=>a.kind==='qualified'&&a.sha256===old?.sha256)){
      member.status='needs-attention';
      member.reason='请核对满条规格、制作确认及原审核，旧短条仅供参考。';
     }
    }
   }
  }
  return {runs};
 }
 async function image({requestId,artifactId,trim}){
  const name=await locate(requestId);
  const record=name&&await readRecord(name);
  const member=record?.members.find(entry=>entry.artifacts.some(item=>item.id===artifactId));
  const artifact=member?.artifacts.find(item=>item.id===artifactId);
  if(!artifact)throw service.editError('未找到原请求的 PNG 记录。',404);
  const bytes=await readSource(service,artifact.path,imageLimit,record.materialsRoot??record.outputDirectory);
  if(sha(bytes)!==artifact.sha256)throw unavailable('PNG 原字节已变化，请沿原制作记录核对。');
  return trim==='1'&&artifact.kind==='qualified'?componentPng(bytes,artifact.sha256,member.row).bytes:bytes;
 }
 async function delivery({projectId,pageId,sourceVersionId,revisionId,requestId,artifactId},checked){
  if(!checked.has(requestId))checked.set(requestId,sync({requestId},undefined,false));
  const record=await checked.get(requestId),target=record.target;
  if(record.authorityError)throw unavailable(record.authorityError);
  if(target.projectId!==projectId||target.pageId!==pageId||target.sourceVersionId!==sourceVersionId||target.revisionId!==revisionId)
   throw unavailable('该组件交付属于其他界面、图片版本或清单修订。');
  const member=record.members.find(item=>item.status==='qualified'&&item.artifacts.some(asset=>asset.id===artifactId&&asset.kind==='qualified'));
  if(!member)throw unavailable('所选组件尚未通过原审核并交付。');
  const artifact=member.artifacts.find(asset=>asset.id===artifactId);
  const readBytes=async()=>{
   const bytes=await image({requestId,artifactId});
   if(sha(bytes)!==artifact.sha256)throw unavailable('PNG 原字节已变化，请沿原制作记录核对。');
   return bytes;
  };
  return {readBytes,row:member.row,imageUrl:artifact.imageUrl,source:{projectId,pageId,sourceVersionId,revisionId,
   sourceSha256:target.sourceSha256,listSha256:target.listSha256,contractSha256:record.contractSha256,
   requestId,artifactId,path:artifact.path,recordPath:artifact.recordPath,phase:artifact.phase,attemptId:artifact.attemptId,sha256:artifact.sha256}};
 }
 return {prepare,prepareFromObservation,start,sync,state,image,review,delivery,readAuthority,validateList,registerHistorical,workbenchOperation,
  binding:resolveWorkflow,recordNames:records,readRecord};
}
