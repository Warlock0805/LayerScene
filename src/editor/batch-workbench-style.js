import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdir,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {imageLimit,localPath,readSource,textLimit,validId} from './canvas-sources.js';
import {decodeImportImage} from './import-image-decode.js';
import {restyleWorkflow,boundRestyleWorkflow} from './batch-restyle-skill.js';
import {restyleId} from './canvas-restyle.js';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const text=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max;
const now=()=>new Date().toISOString();
const empty=()=>({explorations:[],references:[],pendingReference:null});
const explorationStop=['已有可对照的候选，等待用户采用或明确返修','达到已确认调用额度','调用失败或结果不明，先核对原请求'];
const remainingStop=['所选页面均有可审候选','达到已确认调用额度','调用失败、结果不明或需要人工判断'];

function recommendation(batch){
 const available=batch.items.filter(item=>item.sources.some(source=>source.availability==='available'));
 const rank=(a,b)=>Number(!!a.businessState)-Number(!!b.businessState)||b.version.width*b.version.height-a.version.width*a.version.height;
 const item=[...available].sort(rank)[0];
 if(!item)return null;
 return {itemId:item.id,sourceId:item.sources.find(source=>source.availability==='available').id,
  reason:'优先推荐未登记为特定业务状态且画面尺寸较大的素材，请对照主要控件和文字确认代表性。'};
}

export function createBatchWorkbenchStyle(service,workbench,restyles){
 const error=(message,status=409)=>service.editError(message,status);
 const bad=message=>error(message,400);
 const state=record=>record.sampleStyle??empty();
 const current=record=>state(record).explorations.at(-1)??null;

 async function view(batch){
  const {explorations,references,pendingReference}=state(batch);
  const active=explorations.at(-1)??null;
  const execution=batch.chatExecution?.find(value=>value.kind==='sample'&&value.approvalId===active?.id);
  const current=execution?{...active,execution:{status:execution.status,requestId:execution.requestId,reason:execution.reason}}:active;
  const binding=active?.approval&&active.original?.mode!=='reuse'?
   await boundRestyleWorkflow(service,active.approval.workflow).catch(error=>({workflowIssue:error.message})):{};
  return {...binding,batchId:batch.id,workingDirectory:batch.workingDirectory,recommendation:recommendation(batch),current,explorations,
   reference:references.at(-1)??null,references,pendingReference};
 }

 function fields(input,keys){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!keys.includes(key)))
   throw bad('请核对本次样图操作的实际参数。');
 }

 async function readBound(file,limit,root){
  const path=localPath(service,file?.path),bytes=await readSource(service,path,limit,root).catch(cause=>{throw error(cause.message);});
  if(digest(bytes)!==file.sha256)throw error(`原文件版本已变化，请核对「${path}」。`);
  return bytes;
 }

 async function sourceFor(record,itemId,sourceId){
  const item=record.items.find(row=>row.id===itemId),source=item?.sources.find(row=>row.id===sourceId);
  if(!source)throw error('请从本批次的有效登记素材中选择样图。');
  const selected={itemId,sourceId,path:source.path,name:item.name,businessState:item.businessState,...item.version};
  await readBound(selected,imageLimit,record.scope.sourceRoot);
  return selected;
 }

 async function readImage(path,extension){
  path=localPath(service,path);
  const bytes=await readSource(service,path,imageLimit);
  const {mime,width,height}=await decodeImportImage(service,bytes,extension??path.split('.').at(-1).toLowerCase());
  return {image:{path:await realpath(path),sha256:digest(bytes),mime,width,height},bytes};
 }

 async function keepImage(record,bytes,sha256){
  const base=dirname(record.recordPath),directory=join(base,`${record.id}-style-images`),path=join(directory,`${sha256}.png`);
  await mkdir(directory,{recursive:true});
  if(!(await lstat(directory)).isDirectory()||!(await lstat(base)).isDirectory())throw error('样图留存位置须为实际工作目录。');
  const prior=await lstat(path).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
  if(prior){
   if(!prior.isFile())throw error('样图留存位置已被占用。');
   await readBound({path,sha256},imageLimit,base);
   return path;
  }
  const temporary=join(directory,`${randomUUID()}.tmp`);
  try{
   await writeFile(temporary,bytes,{flag:'wx'});
   await rename(temporary,path);
  }finally{await rm(temporary,{force:true}).catch(()=>{});}
  return path;
 }

 function requireCurrent(record,explorationId){
  const active=current(record);
  if(!validId(explorationId)||active?.id!==explorationId)throw error('样图提案已变化，请在工作台核对当前探索。');
  return active;
 }

 function requireApproval(exploration){
  if(!exploration.approval)throw error('请先在工作台明确确认样图、探索额度及停止条件。');
  return exploration.approval;
 }

 function matchCandidate(record,candidateId){
  for(const exploration of state(record).explorations){
   const candidate=exploration.candidates.find(row=>row.id===candidateId);
   if(candidate)return {exploration,candidate};
  }
  throw error('未找到该已登记样图候选。',404);
 }

 function hasOpenCall(exploration){
  return exploration?.calls.some(call=>['awaiting-result','unknown'].includes(call.status));
 }

 async function mutate(id,action){return view(await workbench.updateWorkflow(id,action));}

 async function propose(id,input){
  fields(input,['operationId','selection','itemId','sourceId','instructions','referencePath','limit']);
  const {operationId,selection,itemId,sourceId,instructions,referencePath,limit}=input;
  if(!validId(operationId)||!['manual','recommended'].includes(selection)||!validId(itemId)||!validId(sourceId)||
   typeof instructions!=='string'||instructions.length>10000||!instructions.trim()&&!referencePath||
   !Number.isInteger(limit)||limit<1||limit>3)throw bad('请选代表页，填写风格方向或提供参考图，并核对 1 至 3 次样图调用。');
  return mutate(id,async record=>{
   const section=record.sampleStyle??=empty();
   const source=await sourceFor(record,itemId,sourceId),reference=referencePath? (await readImage(referencePath)).image:null;
   const proposal={selection,source,reference,instructions:instructions.trim()||'沿所选参考图确定视觉风格',limit,stop:explorationStop};
   const prior=section.explorations.find(row=>row.id===operationId);
   if(prior){
    if(!isDeepStrictEqual(prior.proposal,proposal))throw error('该提案标识已对应另一组样图输入。');
    return false;
   }
   if(hasOpenCall(current(record)))throw error('仍有样图调用等待核对，请先回接原请求。');
   section.explorations.push({id:operationId,proposal,approval:null,used:0,calls:[],candidates:[],revisions:[]});
   section.pendingReference=null;
   return true;
  });
 }

 async function approve(id,input){
  fields(input,['explorationId']);
  return mutate(id,async record=>{
   const active=requireCurrent(record,input.explorationId);
   if(active.approval)return false;
   const {source,reference}=active.proposal;
   await readBound(source,imageLimit,record.scope.sourceRoot);
   if(reference)await readBound(reference,imageLimit);
   const {workflow}=await restyleWorkflow(service);
   active.approval={...active.proposal,workflow,confirmedAt:now()};
   return true;
  });
 }

 async function begin(id,input){
  fields(input,['explorationId','operationId','promptPath','scope']);
  const {explorationId,operationId,promptPath,scope}=input;
  if(!validId(operationId)||!text(scope,4000))throw bad('请提供单次调用标识、原提示词和实际制作范围。');
  let maySubmit=false;
  const result=await mutate(id,async record=>{
   const active=requireCurrent(record,explorationId),approval=requireApproval(active);
   await boundRestyleWorkflow(service,approval.workflow);
   if(approval.reference||active.original)throw error('本次样图请沿已选的 change-ui-style 原清单登记调用。');
   const path=localPath(service,promptPath),bytes=await readSource(service,path,textLimit);
   let promptText;
   try{promptText=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
   catch{throw bad('原提示词须为可读取的 UTF-8 文本。');}
   const prior=active.calls.find(call=>call.id===operationId);
   const prompt={path,sha256:digest(bytes)};
   if(prior){
    if(!isDeepStrictEqual(prompt,prior.plan.prompt)||scope.trim()!==prior.plan.scope)throw error('同一调用标识已登记其他原提示词或范围。');
    return false;
   }
   const latest=active.calls.at(-1);
   if(active.used>=approval.limit||hasOpenCall(active)||latest?.status==='failed'||
    latest?.status==='returned'&&active.revisions.at(-1)?.candidateId!==latest.id||
    state(record).references.some(reference=>reference.explorationId===active.id))throw error('已到样图停止条件，请核对已有候选、额度或原调用结果。');
   await readBound(approval.source,imageLimit,record.scope.sourceRoot);
   const candidate=latest&&active.candidates.find(candidate=>candidate.id===latest.id);
   const revision=candidate?active.revisions.at(-1):null;
   if(candidate)await candidateBytes(record,candidate);
   const plan={route:candidate?'semantic_repair':'first_redraw',method:candidate?'full_canvas_edit':'full_screen_generate',tool:'image_gen',
    scope:scope.trim(),prompt,promptText,inputs:{source:approval.source,style:approval.instructions,
     ...(candidate?{editObject:{path:candidate.pinnedPath,sha256:candidate.image.sha256},revision}: {})}};
   active.calls.push({id:operationId,status:'awaiting-result',plan,createdAt:now()});
   active.used++;
   maySubmit=true;
   return true;
  });
  return {...result,dispatch:{callId:operationId,maySubmit}};
 }

 async function returned(id,input){
  fields(input,['explorationId','operationId','resultPath','handle','failure']);
  const {explorationId,operationId,resultPath,handle,failure}=input;
  if(!validId(operationId)||(!resultPath&&!text(failure,2000))||resultPath&&failure!==undefined||handle!==undefined&&!text(handle,500))
   throw bad('请回接同一次工具调用的原始 PNG，或登记已核实的工具失败。');
  return mutate(id,async record=>{
   const active=requireCurrent(record,explorationId),call=active.calls.find(row=>row.id===operationId);
   if(!call?.plan?.promptText||active.original)throw error('该回执没有对应的原单图探索调用。');
   const receipt=handle?{handle:handle.trim()}:{};
   if(!resultPath){
    if(call.status==='failed'&&call.reason===failure.trim())return false;
    if(call.status!=='awaiting-result')throw error('该调用已回接，请保留原结果记录。');
    Object.assign(call,receipt,{status:'failed',reason:failure.trim(),returnedAt:now()});
    return true;
   }
   const {image,bytes}=await readImage(resultPath,'png');
   if(image.sha256===active.approval.source.sha256)throw error('原返回与源图是同一字节版本，请核对本次样图结果。');
   const prior=active.candidates.find(candidate=>candidate.id===operationId);
   if(prior&&prior.image.sha256===image.sha256)return false;
   if(call.status!=='awaiting-result')throw error('该调用已回接另一结果，请保留原记录。');
   const pinnedPath=await keepImage(record,bytes,image.sha256);
   Object.assign(call,receipt,{status:'returned',returnedAt:now()});
   active.candidates.push({id:operationId,image,pinnedPath,origin:'text-exploration',status:'awaiting-review',callId:operationId});
   return true;
  });
 }

 async function revise(id,input){
  fields(input,['explorationId','candidateId','note']);
  if(!validId(input.candidateId)||!text(input.note,4000))throw bad('请注明具体候选及需要调整的内容。');
  return mutate(id,record=>{
   const active=requireCurrent(record,input.explorationId),approval=requireApproval(active),latest=active.calls.at(-1);
   if(active.original||active.used>=approval.limit||latest?.status!=='returned'||latest.id!==input.candidateId||
    state(record).references.some(reference=>reference.explorationId===active.id))throw error('该候选需要沿原 skill 或新授权处理。');
   const note=input.note.trim(),prior=active.revisions.at(-1);
   if(prior?.candidateId===input.candidateId&&prior.note===note)return false;
   active.revisions.push({candidateId:input.candidateId,note,confirmedAt:now()});
   return true;
  });
 }

 async function syncEvidence(record,active,input){
  const approval=requireApproval(active);
  if(!active.original&&active.calls.length)throw error('请沿原单图探索记录回接已登记的调用。');
  await readBound(approval.source,imageLimit,record.scope.sourceRoot);
  if(approval.reference)await readBound(approval.reference,imageLimit);
  const evidence=await restyles.sampleEvidence({recordPath:input.manifestPath,stem:input.stem,sourceSha256:approval.source.sha256});
  const original={kind:'change-ui-style',manifestPath:evidence.recordPath,stem:evidence.stem,mode:input.mode,version:evidence.version,
   direction:evidence.direction,reference:evidence.reference,prompt:evidence.prompt,status:evidence.status};
  if(approval.reference&&approval.reference.sha256!==original.reference.sha256)
   throw error('原清单的风格参考与本次已确认的参考图版不符。');
  if(active.original&&['manifestPath','stem','mode','version'].some(key=>active.original[key]!==original[key]))
   throw error('该授权已绑定另一原制作记录，请保留已有调用并在工作台确认新探索。');
  const charged=evidence.calls.filter(call=>!['exact_copy','deterministic_geometry'].includes(call.plan?.method)).length;
  if(input.mode==='current'){
   if(!active.original)await boundRestyleWorkflow(service,approval.workflow);
   if(!active.original&&evidence.callCount)throw error('本次试做须在原清单首个调用前绑定，已有结果可按原记录接续。');
   const budget=[evidence.budget?.batch_limit,evidence.budget?.page_limit,evidence.pageLimit];
   if(!approval.reference||approval.instructions!==evidence.direction||evidence.decisions.layout!=='in_place'||
    evidence.decisions.target!=='keep'||evidence.decisions.language!=='original'||evidence.itemCount!==1||evidence.callCount!==evidence.calls.length||
    budget.some(limit=>!Number.isInteger(limit)||limit<1||limit>approval.limit)||charged>Math.min(...budget)||
    evidence.calls.some(call=>call.version!==evidence.version||!(Date.parse(call.createdAt)>=Date.parse(approval.confirmedAt))||
     call.styleReference&&call.styleReference.sha256!==approval.reference.sha256))
    throw error('原清单的样图、方向、需求版本、调用时间或额度超出本次授权，请沿原记录核对。');
   original.limit=Math.min(...budget);
  }else if(!evidence.calls.some(call=>call.image))throw error('已有清单缺少可核对的样图候选。');
  if(active.calls.some(prior=>!evidence.calls.some(call=>call.id===prior.id)))throw error('原清单缺少已经登记的调用，请核对原记录。');
  const calls=evidence.calls.map(call=>({...call,skillStatus:call.status,
   status:['submitted','generating'].includes(call.status)?'awaiting-result':call.status}));
  const candidates=evidence.calls.filter(call=>call.image).map(call=>({
   id:restyleId([active.id,original.manifestPath,original.stem,call.id]),callId:call.id,image:call.image,
   origin:original.kind,status:call.files?'qualified':call.issue?'needs-review':call.status,
   ...(call.files?{files:call.files}:{}),...(call.issue?{issue:call.issue}:{})
  }));
  if(record.projectStyleSample)for(const candidate of candidates){
   const prior=active.candidates.find(row=>row.id===candidate.id&&row.image.sha256===candidate.image.sha256);
   candidate.pinnedPath=prior?.pinnedPath??await keepImage(record,await candidateBytes(record,candidate),candidate.image.sha256);
  }
  const used=input.mode==='current'?charged:0;
  if(isDeepStrictEqual({original,calls,candidates,used},{original:active.original,calls:active.calls,candidates:active.candidates,used:active.used}))return false;
  Object.assign(active,{original,calls,candidates,used});
  return true;
 }

 async function sync(id,input){
  fields(input,['explorationId','manifestPath','stem','mode']);
  if(!['current','reuse'].includes(input.mode))throw bad('请选择本次制作或已有成果，并核对原清单与页面。');
  return mutate(id,record=>syncEvidence(record,requireCurrent(record,input.explorationId),input));
 }

 async function reuse(id,input){
  fields(input,['operationId','itemId','sourceId','manifestPath','stem']);
  const {operationId,itemId,sourceId,stem}=input;
  if(!validId(operationId)||!validId(itemId)||!validId(sourceId))throw bad('请选择代表界面及原换风格清单。');
  const manifestPath=localPath(service,input.manifestPath);
  return mutate(id,async record=>{
   const section=state(record),prior=section.explorations.find(row=>row.id===operationId);
   if(prior){
    const originalPath=prior.original?.manifestPath;
    if(prior.original?.mode!=='reuse'||prior.approval.source.itemId!==itemId||prior.approval.source.sourceId!==sourceId||
     prior.original.stem!==stem||originalPath!==manifestPath&&originalPath!==await realpath(manifestPath).catch(()=>null))
     throw error('该操作标识已关联另一原制作记录。');
    return false;
   }
   if(hasOpenCall(current(record)))throw error('仍有样图调用等待核对，请先回接原请求。');
   const source=await sourceFor(record,itemId,sourceId);
   const proposal={selection:'manual',source,reference:null,instructions:'沿用已登记的换风格成果',limit:0,stop:['核对原候选后采用']};
   const active={id:operationId,proposal,approval:{...proposal,confirmedAt:now()},used:0,calls:[],candidates:[],revisions:[]};
   await syncEvidence(record,active,{manifestPath,stem,mode:'reuse'});
   active.proposal.instructions=active.approval.instructions=active.original.direction;
   (record.sampleStyle??=section).explorations.push(active);
   section.pendingReference=null;
   return true;
  });
 }

 async function remainingFor(record,sampleId,remainingItemIds,limit){
  const reuseOnly=Boolean(record.projectStyleSample)&&limit===0;
  if(!Array.isArray(remainingItemIds)||remainingItemIds.length>record.items.length||remainingItemIds.some(id=>!validId(id)||id===sampleId)||
   new Set(remainingItemIds).size!==remainingItemIds.length||!Number.isSafeInteger(limit)||limit<0||
   !remainingItemIds.length&&limit!==0||!reuseOnly&&remainingItemIds.length&&limit<remainingItemIds.length)
   throw bad(record.projectStyleSample?'请核对余图范围。采用已有审核成果时额度为零，开展制作时至少为每页确认一次调用。':
    '请核对余图范围。仅交付样图时余图为零，选择余图时至少为每页确认一次调用。');
  const items=[];
  for(const itemId of remainingItemIds){
   const item=record.items.find(row=>row.id===itemId);
   if(!item)throw error('所选余图已不在批次登记范围，请重新核对。');
   let ready;
   for(const source of item.sources){
    ready=await sourceFor(record,itemId,source.id).catch(()=>null);
    if(ready)break;
   }
   if(!ready)throw error(`余图「${item.name}」需要核对已登记文件版本。`);
   items.push(ready);
  }
  const stop=!items.length?['已采用样图后交付']:reuseOnly?['采用已有审核成果，需生图时另行确认额度']:remainingStop;
  return {items,limit,stop};
 }

 async function candidateBytes(record,candidate){
  return readBound({...candidate.image,path:candidate.pinnedPath??candidate.image.path},imageLimit,
   candidate.pinnedPath?dirname(record.recordPath):undefined);
 }

 async function verifyCandidate(record,exploration,candidate){
  if(exploration.original){
   const original=exploration.original;
   const evidence=await restyles.sampleEvidence({recordPath:original.manifestPath,stem:original.stem,sourceSha256:exploration.approval.source.sha256});
   const call=evidence.calls.find(call=>call.id===candidate.callId);
   if(!call?.files||!isDeepStrictEqual(call.image,candidate.image)||!isDeepStrictEqual(call.files,candidate.files))
    throw error('原 skill 的采用版或验收文件已变化，请核对原记录后刷新候选。');
  }
  return candidateBytes(record,candidate);
 }

 async function review(id,input){
  fields(input,['operationId','candidateId','remainingItemIds','limit']);
  if(!validId(input.operationId)||!validId(input.candidateId))throw bad('请核对拟采用的已登记候选版本。');
  return mutate(id,async record=>{
   const section=state(record),{candidate,exploration}=matchCandidate(record,input.candidateId),approval=requireApproval(exploration);
   if(hasOpenCall(current(record))||!['awaiting-review','qualified'].includes(candidate.status))
    throw error('请先核对在途请求及候选的原审查状态。');
   await readBound(approval.source,imageLimit,record.scope.sourceRoot);
   await verifyCandidate(record,exploration,candidate);
   const remaining=await remainingFor(record,approval.source.itemId,input.remainingItemIds,input.limit);
   const draft={id:input.operationId,candidateId:candidate.id,explorationId:exploration.id,image:candidate.image,source:approval.source,remaining};
   const prior=section.references.find(reference=>reference.id===draft.id)??section.pendingReference;
   if(prior?.id===draft.id){
    const {confirmedAt,pinnedPath,workflow,...priorDraft}=prior;
    if(!isDeepStrictEqual(priorDraft,draft))throw error('同一确认标识已对应另一候选或余图范围。');
    return false;
   }
   section.pendingReference=draft;
   return true;
  });
 }

 async function lock(id,input){
  fields(input,['decisionId']);
  if(!validId(input.decisionId))throw bad('请核对当前待确认的风格参考。');
  return mutate(id,async record=>{
   const section=state(record),draft=section.pendingReference;
   if(section.references.some(reference=>reference.id===input.decisionId))return false;
   if(draft?.id!==input.decisionId)throw error('待确认的风格参考已变化，请重新核对。');
   const {candidate,exploration}=matchCandidate(record,draft.candidateId);
   if(!isDeepStrictEqual(candidate.image,draft.image)||!['awaiting-review','qualified'].includes(candidate.status)||hasOpenCall(current(record)))
    throw error('样图候选或调用状态已变化，请重新核对。');
   for(const item of [draft.source,...draft.remaining.items])await readBound(item,imageLimit,record.scope.sourceRoot);
   const bytes=await verifyCandidate(record,exploration,candidate),pinnedPath=await keepImage(record,bytes,draft.image.sha256);
   const binding=draft.remaining.limit>0?{workflow:(await restyleWorkflow(service)).workflow}:{};
   section.references.push({...draft,...binding,pinnedPath,confirmedAt:now()});
   section.pendingReference=null;
   return true;
  });
 }

 return {read:async id=>view(await workbench.read(id)),propose,approve,begin,return:returned,revise,sync,reuse,review,lock,
  async inputReference(id,explorationId){
   const batch=await workbench.read(id),reference=state(batch).explorations.find(row=>row.id===explorationId)?.proposal.reference;
   if(!reference)throw error('未找到该提案已登记的参考图。',404);
   return {bytes:await readBound(reference,imageLimit),mime:reference.mime};
  },
  async candidateImage(id,candidateId){
   const batch=await workbench.read(id),{candidate}=matchCandidate(batch,candidateId);
   return {bytes:await candidateBytes(batch,candidate),mime:candidate.image.mime};
  },
  async reviewedImage(id,candidateId){
   const batch=await workbench.read(id),{candidate,exploration}=matchCandidate(batch,candidateId);
   if(candidate.status!=='qualified')throw error('请先核对样图的原审核记录。');
   return {bytes:await verifyCandidate(batch,exploration,candidate),mime:candidate.image.mime};
  },
  async referenceImage(id,referenceId){
   const batch=await workbench.read(id),reference=state(batch).references.find(row=>row.id===referenceId);
   if(!reference)throw error('未找到该已锁定的风格参考。',404);
   return {bytes:await candidateBytes(batch,reference),mime:reference.image.mime};
  }
 };
}
