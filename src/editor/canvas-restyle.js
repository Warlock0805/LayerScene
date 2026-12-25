import {currentImageAdoption} from './page-state.js';
import {creativePlan,creativeFrame,frameIssue,correctFrame} from './creative-frame.js';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readdir,readFile,realpath,rename,rm,stat,writeFile} from 'node:fs/promises';
import {basename,join,resolve,extname,relative,isAbsolute} from 'node:path';
import {isDeepStrictEqual,promisify} from 'node:util';
import {restyleWorkflow,runBoundRestyleSkill} from './batch-restyle-skill.js';
import {fileURLToPath} from 'node:url';
import {canvasRestyleSource,localPath,readSource} from './canvas-sources.js';
import {decodeImportImage} from './import-image-decode.js';
import {archivedSourceProject} from './portable-project.js';
import {visualPageState,isImageVersionNodeDeleted,isVisualCandidateRemoved} from './page-state.js';

const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const hashPattern=/^[0-9a-f]{64}$/;
const imageLimit=25*1024*1024,jsonLimit=8*1024*1024;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const exec=promisify(execFile);
const legacyReview=fileURLToPath(new URL('./canvas-skill-restyle-review.py',import.meta.url));
export const restyleId=parts=>digest(JSON.stringify(parts)).slice(0,32).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5');
export function repairHoldingVisual(record,entryId){
 if(!entryId)return null;
 return record.visualProduction?.runs?.flatMap(run=>run.repairs??[]).findLast(repair=>
  repair.impact?.previousAdoptionId===entryId||repair.impact?.pages.some(page=>page.id===entryId)||
  repair.dependents?.some(page=>page.adoptionId===entryId))??null;
}
const text=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;

async function readJSON(service,path){
 const bytes=await readSource(service,path,jsonLimit);
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
 catch{throw service.editError(`无法读取权威 JSON「${path}」`);}
}

export async function readRestyleJob(service,path){
 const job=await readJSON(service,path);
 if(job?.schema_version!==5||!['image','project'].includes(job.decisions?.delivery)||!Array.isArray(job.items)||!Array.isArray(job.calls))
  throw service.editError('换风格回接需要 change-ui-style 的 schema-5 图片或工程制作清单');
 return job;
}

export const validRestyleStem=stem=>text(stem,300)&&stem.split('/').every(part=>!!part&&part!=='.'&&part!=='..'&&!/[\\:\x00-\x1f]/.test(part));
export function restyleDependencies(item){
 const values=[...(Array.isArray(item.depends_on)?item.depends_on:[]),item.base_stem].filter(validRestyleStem);
 return [...new Set(values.map(stem=>stem.toLowerCase()))];
}

function jobMember(service,job,stem){
 if(!validRestyleStem(stem))
  throw service.editError('请提供原 skill 清单中唯一的页面 stem');
 const matches=job.items.filter(item=>item?.stem===stem);
 if(matches.length!==1||!text(matches[0].requirement_version,128))throw service.editError('在原 skill 清单中找不到唯一页面及需求版本');
 return {job,item:matches[0]};
}

const requestDirectory=service=>join(service.root,'.canvas-restyle');
const requestPath=(service,id)=>join(requestDirectory(service),id+'.json');
async function readRegisteredRestyle(service,id){
 try{return JSON.parse(await readFile(requestPath(service,id),'utf8'));}
 catch(error){if(error.code==='ENOENT')return null;throw error;}
}

export async function pendingCanvasRestyle(service,project,pageId,versionIds,{allowReviewed=false,transferred}={}){
 const files=await readdir(requestDirectory(service)).catch(error=>{
  if(error.code!=='ENOENT')throw error;
  return [];
 });
 for(const name of files){
  if(!name.endsWith('.json')||!idPattern.test(name.slice(0,-5)))continue;
  const request=await readRegisteredRestyle(service,name.slice(0,-5)).catch(error=>{
   if(error instanceof SyntaxError)return null;
   throw error;
  });
  if(request?.projectId!==project.id||request.pageId!==pageId||request.delivery!=='page'||
   versionIds&&![request.sourceVersionId,request.requestedSourceVersionId].some(id=>versionIds.has(id)))continue;
  if(request.status==='cancelled')continue;
  if(request.mode==='trial'){
   if(request.status==='submitted')return request;
   continue;
  }
  const member=await readRestyleJob(service,request.manifestPath).then(job=>jobMember(service,job,request.stem)).catch(()=>null);
  if(!member)return request;
  const {job,item}=member;
  if(job.calls.some(call=>call?.item_id===request.stem&&call.version===request.requirementVersion&&call.status==='submitted'))return request;
  if(item.requirement_version!==request.requirementVersion||['rejected','blocked'].includes(item.status))continue;
  const summary=project.visualDrafts?.canvasRestyleRequests?.find(item=>item.id===request.requestId);
  if(transferred?.has(request.requestId)&&item.status==='prompt_ready'&&summary?.status==='prompt_ready'&&
     summary.calls?.length===0&&!job.calls.some(call=>call.item_id===request.stem))continue;
  if(allowReviewed&&item.status==='needs_repair'&&summary?.status==='needs_repair'&&
     !pageBudget(job,item,request.requirementVersion,request.budget).remaining&&
     project.visualDrafts.candidates?.some(c=>c.pageId===pageId&&c.skill?.requestId===request.requestId&&c.skillStatus==='needs_repair'))continue;
  if(item.status!=='accepted')return request;
  const synced=summary?.status==='accepted'&&project.visualDrafts.candidates?.some(candidate=>
   candidate.skill?.requestId===request.requestId&&candidate.skill.callId===item.active_call&&
   (candidate.skill.correction?.original.sha256??candidate.sha256)===item.output?.sha256&&candidate.skillStatus==='accepted');
  if(!synced)return request;
 }
 return null;
}

async function imageEvidence(service,path,root){
 path=localPath(service,path);
 const bytes=await readSource(service,path,imageLimit,root),extension=extname(path).slice(1).toLowerCase();
 if(!['png','jpeg','jpg','webp'].includes(extension))throw service.editError('请选择本机可读的 PNG、JPG/JPEG 或 WebP 图片');
 const {width,height}=await decodeImportImage(service,bytes,extension);
 return {path:await realpath(path),sha256:digest(bytes),width,height};
}

async function checkInputRecord(service,record,input){
 if(!record?.path||await realpath(localPath(service,record.path)).catch(()=>null)!==input.path||record.sha256!==input.sha256)
  throw service.editError('原 skill 清单中的原图或风格参考与本次目标不符',409);
}

function within(directory,path){
 const child=relative(directory,path);
 return !!child&&!isAbsolute(child)&&!/^\.\.(?:[\\/]|$)/.test(child);
}

async function matchedArtifact(service,artifact,{path,directory,limit=jsonLimit,label,root}){
 if(!artifact||!hashPattern.test(artifact.sha256??''))throw service.editError(`原 skill 未登记${label}的完整证据`,409);
 const actual=localPath(service,artifact.path);
 if(path&&relative(path,actual)||directory&&!within(directory,actual))throw service.editError(`${label}与原 skill 路径不符`,409);
 const bytes=await readSource(service,actual,limit,root);
 if(digest(bytes)!==artifact.sha256)throw service.editError(`${label}的文件摘要与原 skill 记录不符`,409);
 return bytes;
}

function decodeJSON(service,bytes,label){
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
 catch{throw service.editError(`无法读取原 skill 记录中的${label}`,409);}
}

async function readCallSnapshot(service,request,call){
 if(!/^[0-9a-f]{32}$/.test(call.id??''))throw service.editError('原 skill 调用标识无效',409);
 if(request.prompt&&(call.inputs?.prompt?.sha256!==request.prompt.sha256||
  relative(request.prompt.path,localPath(service,call.inputs.prompt.path))||!isDeepStrictEqual(call.inputs.decisions,request.decisions)))
  throw service.editError('本次调用提示词或方向与原请求不符，请核对清单。',409);
 const folder=join(request.directories.candidate,'calls',call.id);
 const root=request.materialsRoot;
 const snapshot=decodeJSON(service,await matchedArtifact(service,call.snapshot,{path:join(folder,'inputs.json'),label:'调用快照',root}),'调用快照');
 if(snapshot?.id!==call.id||snapshot?.item_id!==request.stem||snapshot.version!==request.requirementVersion||snapshot.method!==call.method||
  !isDeepStrictEqual(snapshot.inputs,call.inputs)||snapshot.inputs?.source?.sha256!==request.source.sha256||
  snapshot.inputs?.style_ref?.sha256!==request.styleReference.sha256||
  !hashPattern.test(snapshot.inputs?.contract_sha256??'')||
  relative(request.source.recordedPath,localPath(service,snapshot.inputs.source.path))||
  relative(request.styleReference.recordedPath,localPath(service,snapshot.inputs.style_ref.path)))
  throw service.editError('候选的原调用快照与已冻结的换风格请求不符',409);
 return snapshot;
}

async function readCandidate(service,request,call){
 const snapshot=await readCallSnapshot(service,request,call);
 const bytes=await matchedArtifact(service,call.result,{path:join(request.directories.candidate,'calls',call.id,'raw.png'),
  limit:imageLimit,label:'候选 PNG',root:request.materialsRoot});
 return {bytes,snapshot,...await decodeImportImage(service,bytes,'png')};
}

async function readFormal(service,request,job,item,call){
 const root=request.materialsRoot;
 const fail=()=>{throw service.editError('正式 PNG、原调用、审查报告和同名组件记录不匹配，请用 change-ui-style 核对原晋级',409);};
 if(call?.status!=='accepted'||call.review?.outcome!=='passed'||call.result?.sha256!==item.output?.sha256||
  !isDeepStrictEqual(call.inputs?.source,item.source)||!isDeepStrictEqual(call.inputs?.prompt,item.prompt)||
  !isDeepStrictEqual(call.inputs?.style_ref,job.style_ref))fail();
 const dependencies=new Map(Object.entries(call.inputs.dependencies??{}).map(([stem,record])=>[stem.toLowerCase(),record]));
 for(const stem of restyleDependencies(item)){
  const base=job.items.find(entry=>entry.stem?.toLowerCase()===stem),record=dependencies.get(stem);
  if(base?.status!=='accepted'||!isDeepStrictEqual(base.output,record))
   throw service.editError(`底图或依赖「${base?.stem??stem}」的原晋级记录已变化，请用 change-ui-style 核对`,409);
  await matchedArtifact(service,record,{path:join(request.directories.output,`${base.stem}.png`),limit:imageLimit,label:`依赖正式 PNG「${base.stem}」`,root});
  dependencies.delete(stem);
 }
 if(dependencies.size)throw service.editError('原调用的依赖记录与当前清单不符，请用 change-ui-style 核对',409);
 const raw=await readCandidate(service,request,call);
 const path=join(request.directories.output,`${request.stem}.png`),sameName=join(request.directories.output,`${request.stem}.components.json`);
 const copy=call.method==='exact_copy';
 const [formal,componentBytes,promoted,reviewed]=await Promise.all([
  matchedArtifact(service,item.output,{path,limit:imageLimit,label:'正式 PNG',root}),
  matchedArtifact(service,item.components,{path:sameName,label:'正式组件清单',root}),
  matchedArtifact(service,item.verification,{directory:request.directories.candidate,label:'晋级报告',root}),
  matchedArtifact(service,call.verification,{directory:request.directories.candidate,label:'候选审查报告',root}),
  ...(!copy||item.prompt?.sha256?[matchedArtifact(service,item.prompt,{label:'原提示词',root})]:[]),
 ]);
 const report=decodeJSON(service,promoted,'晋级报告'),review=decodeJSON(service,reviewed,'候选审查报告'),components=decodeJSON(service,componentBytes,'正式组件清单');
 const validReview=evidence=>evidence?.verification_schema_version===7&&evidence.ok===true&&evidence.machine_checks?.status==='passed'&&
  evidence.input_sha256===item.output.sha256&&evidence.method===call.method&&evidence.review_inputs?.source?.sha256===request.source.sha256&&
  evidence.review_inputs?.contract_sha256===call.inputs.contract_sha256&&
  hashPattern.test(evidence.review_inputs?.spec_sha256??'')&&
  (copy||evidence.visual_review?.status==='passed'&&evidence.review_inputs.prompt?.sha256===item.prompt.sha256&&
   evidence.review_inputs.manifest?.stem===request.stem&&evidence.review_inputs.manifest?.path===request.manifestPath);
 if(!formal.equals(raw.bytes)||!validReview(report)||!validReview(review)||report.input!==item.output.path||review.input!==call.result.path||
  report.promoted_from?.input!==call.result.path||report.promoted_from?.verification_report!==call.verification.path||
  report.promoted_from?.verification_sha256!==call.verification.sha256||report.components_sha256!==item.components.sha256||
  components?.schema_version!==1||components.item_id!==request.stem||components.image_sha256!==item.output.sha256||
  components.source_sha256!==request.source.sha256||components.spec_sha256!==review.review_inputs.spec_sha256||
  components.coordinate_space!=='source'||!isDeepStrictEqual(components.canvas_size,[request.source.width,request.source.height])||
  !Array.isArray(components.components)||!components.components.length)fail();
 const correction=review.frame_correction;
 if(correction||report.frame_correction){
  const aligned=correction?.aligned_report,original=correction?.original_report;
  if(!request.creativeBatchId||call.method!=='full_canvas_edit'||!isDeepStrictEqual(correction,report.frame_correction)||
     original?.input_sha256!==call.result.sha256||correction.original?.sha256!==call.result.sha256||
     aligned?.input_sha256!==correction.sha256||aligned?.ok!==true||aligned.machine_checks?.status!=='passed'||
     aligned.metrics?.base_sha256!==call.images.edit_object.sha256||
     !isDeepStrictEqual(aligned.review_inputs,review.review_inputs)||!isDeepStrictEqual(aligned.visual_review,review.visual_review))fail();
 }
 return {path,components:item.components,componentBytes,verification:item.verification,bytes:formal,width:raw.width,height:raw.height,correctionHash:correction?.sha256};
}

async function keepProjectFile(service,projectId,file,bytes){
 const path=join(service.directory(projectId),file),directory=resolve(path,'..');
 const previous=await readFile(path).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
 if(previous){if(!previous.equals(bytes))throw service.editError('工程内已有不同字节的同一版本，请核对原候选',409);return;}
 await mkdir(directory,{recursive:true});
 const temporary=join(directory,`${randomUUID()}.tmp`);
 try{await writeFile(temporary,bytes,{flag:'wx'});await rename(temporary,path);}
 finally{await rm(temporary,{force:true});}
}

function newVisualState(){return {input:null,approvals:[],attempts:[],requests:[],candidates:[],selection:null};}

async function selectRestyle(service,project,page,candidate,visualDrafts,plan,bytes,confirmationEvidence,confirmedAt){
 const {id:projectId}=project,{id:pageId}=page;
 if(isVisualCandidateRemoved(project,page,candidate.id))throw service.editError('该图版已删除，请先恢复。',409);
 const referenceId=restyleId([projectId,candidate.id,'structure']),file=`references/${referenceId}.png`;
 const existing=plan.references.find(ref=>ref.id===referenceId);
 if(existing?.deletedAt)throw service.editError('视觉稿引用已删除，请先恢复该参考图',409);
 await keepProjectFile(service,projectId,file,bytes);
 if(!existing)plan.references.push({id:referenceId,name:`${(candidate.skill?.stem??page.name).split('/').at(-1).slice(0,105)}-视觉稿.png`,role:'structure',
  file,path:join(service.directory(projectId),file),width:candidate.width,height:candidate.height,sha256:candidate.sha256,
  source:{kind:'visual-draft',candidateId:candidate.id,pageId,originalSha256:candidate.sha256,
   ...(candidate.skill?{skill:'change-ui-style',requestId:candidate.requestId,componentsPath:candidate.skill.componentsPath,componentsSha256:candidate.skill.componentsSha256}:{}),
   sourceFilePath:candidate.sourceFilePath}});
 visualDrafts.pageSelections??={};
 const old=visualDrafts.selection;
 const oldPage=old&&(old.pageId??project.pages.find(item=>visualPageState(project,item.id).selection?.candidateId===old.candidateId)?.id);
 if(oldPage)visualDrafts.pageSelections[oldPage]??=old;
 visualDrafts.selection=visualDrafts.pageSelections[pageId]={pageId,candidateId:candidate.id,referenceId,target:{width:page.width,height:page.height},
  actor:'user',confirmationEvidence,confirmedAt};
 candidate.status='user-confirmed';
 plan.draft=[...plan.versions].reverse().find(draft=>draft.basis?.pageId===pageId&&draft.basis?.visualBasis?.referenceId===referenceId)??null;
 const {id:versionId,width,height,sha256}=candidate,name=basename(candidate.sourceFilePath??candidate.file);
 const evidenceFile='image-version-canvas/evidence/'+sha256+'.png';
 await keepProjectFile(service,projectId,evidenceFile,bytes);
 return {nodeId:versionId,versionId,kind:'candidate',name,adoptedAt:confirmedAt,
  componentSource:{versionId,name,width,height,sha256,file:evidenceFile,mime:'image/png'}};
}

export async function saveScreenReview(service,project,receipt,results){
 const revision=project.revision,visualDrafts=structuredClone(project.visualDrafts??newVisualState());
 const plan=structuredClone(project.referencePlanning??{references:[],requests:[],versions:[],approvals:[],draft:null});
 const targets=[],adoptions=[];
 for(const {pageId,id,sourceFilePath,sha256,bytes,origin,local} of results){
  const page=service.pageFor(project,pageId);
  let candidate=visualDrafts.candidates.find(item=>item.id===id);
  if(isVisualCandidateRemoved(project,page,id))throw service.editError('该图版已删除，请先恢复。',409);
  if(!local){
   if(digest(bytes)!==sha256)throw service.editError('正式稿的图版摘要已变化，请刷新核对。',409);
   const file=`visual-drafts/${id}/original.png`,{width,height}=await decodeImportImage(service,bytes,'png');
   await keepProjectFile(service,project.id,file,bytes);
   if(!candidate){
    candidate={id,pageId,file,sourceFilePath,sha256,width,height,screenReview:origin,createdAt:receipt.confirmedAt};
    visualDrafts.candidates.push(candidate);
   }
  }
  const contents=bytes??await matchedArtifact(service,{path:join(service.directory(project.id),candidate.file),sha256},{limit:imageLimit,label:'已归档的视觉稿 PNG'});
  const adoption=await selectRestyle(service,project,page,candidate,visualDrafts,plan,contents,'用户在工程整图审核中采用该图版',receipt.confirmedAt);
  adoptions.push({pageId,adoption});
  targets.push(...page.instances.map(layer=>layer.id));
 }
 (visualDrafts.screenReviews??=[]).push(receipt);
 await service.save(project.id,{canvasRestyle:{visualDrafts,...(results.length?{referencePlanning:plan,targets,adoptions}:{})}},revision);
 return receipt;
}

async function savePageResult(service,request,response,results,checkHistoricalInputs){
 const {projectId,pageId,requestId}=request;
 return service.protectHistoryDuring(projectId,async()=>{
  if(!service.projects.has(projectId))await service.open(projectId,{onlyIfClosed:true});
  const project=service.current(projectId);
  const page=service.pageFor(project,pageId);
  const revision=project.revision,visualDrafts=structuredClone(project.visualDrafts??newVisualState());
  const operations=visualDrafts.canvasRestyleRequests??=[];
  if(checkHistoricalInputs){
   const [{call,formal}]=results;
   await checkHistoricalInputs();
   const prior=visualDrafts.candidates.find(candidate=>{
    const {skill}=candidate;
    return candidate.pageId===pageId&&candidate.skillStatus==='accepted'&&candidate.sha256===call.result.sha256&&
     !relative(candidate.sourceFilePath??'',formal.path)&&skill?.kind==='change-ui-style'&&skill.callId===call.id&&
     skill.sourceVersionId===request.sourceVersionId&&skill.sourceSha256===request.source.sha256&&skill.stem===request.stem&&
     skill.manifestPath===request.manifestPath&&operations.some(old=>old.id===skill.requestId&&old.pageId===pageId&&
      old.sourceVersionId===skill.sourceVersionId&&old.manifestPath===skill.manifestPath&&old.stem===skill.stem&&
      old.requirementVersion===request.requirementVersion);
   });
   if(prior)return [prior];
  }
  if(results.length&&[request.sourceVersionId,request.requestedSourceVersionId].some(id=>isImageVersionNodeDeleted(page,id))){
   const archived=results.map(({call,formal})=>visualDrafts.candidates.find(candidate=>
    candidate.id===restyleId([requestId,call.id])&&candidate.sha256===call.result.sha256&&
    (!formal||candidate.skillStatus==='accepted')));
   if(archived.every(Boolean))return archived;
   throw service.editError('原换风格任务的源图版已删除，请先恢复节点。',409);
  }
  const summary={id:requestId,pageId,sourceVersionId:request.sourceVersionId,manifestPath:request.manifestPath,stem:request.stem,
   ...(request.batchId?{batchId:request.batchId}:{}),
   ...(request.workflow?{workflow:request.workflow,instructions:request.instructions}:{}),
   ...(response.budget?{budget:response.budget}:{}),
   ...(request.mode==='trial'?{trialPrompt:request.prompt.text}:{}),
   requirementVersion:request.requirementVersion,status:response.status,reason:response.reason,calls:response.calls};
  const index=operations.findIndex(item=>item.id===requestId);
  if(index<0)operations.push(summary);
  else if(operations[index].status!=='accepted'||summary.status!=='historical')operations[index]=summary;
  const candidates=[];
  for(const {call,image,formal} of results){
   const {correction}=image,sha256=correction?.sha256??call.result.sha256;
   const id=restyleId(correction?[requestId,call.id,'frame',sha256]:[requestId,call.id]),previous=visualDrafts.candidates.find(item=>item.id===id);
   if(previous?.sha256&&previous.sha256!==sha256)throw service.editError('原调用已关联不同字节，需按原候选核对',409);
   if(previous?.skillStatus==='accepted'&&!formal){candidates.push(previous);continue;}
   const file=`visual-drafts/${id}/original.png`,sourceFilePath=formal?.path??call.result.path;
   await keepProjectFile(service,projectId,file,image.bytes);
   const skill={kind:'change-ui-style',requestId,callId:call.id,stem:request.stem,manifestPath:request.manifestPath,
    sourceVersionId:request.sourceVersionId,sourceSha256:request.source.sha256,styleReference:request.styleReference};
   if(correction)skill.correction=correction;
   if(request.materialsRoot)skill.materialsRoot=request.materialsRoot;
   const legacyEvidence=previous?previous.skill?.legacyEvidence:request.legacyEvidence;
   if(legacyEvidence)skill.legacyEvidence=legacyEvidence;
   const callSnapshotSha256=previous?previous.skill?.callSnapshotSha256:call.snapshot?.sha256;
   if(callSnapshotSha256)skill.callSnapshotSha256=callSnapshotSha256;
   const verification=previous?.skillStatus==='accepted'?previous.skill?.verification:formal?.verification;
   if(verification)skill.verification=verification;
   if(formal?.components){
    skill.componentsPath=formal.components.path;skill.componentsSha256=formal.components.sha256;
    skill.componentsFile=`visual-drafts/${id}/original.components.json`;
    await keepProjectFile(service,projectId,skill.componentsFile,formal.componentBytes);
   }
   const skillStatus=formal?'accepted':call.historical_return||call.status==='accepted'?'historical':call.status;
   const candidate={id,pageId,file,requestId,sourceFilePath,skill,skillStatus,
    status:previous?.status??'candidate',reason:call.review?.note??call.resolution_note??null,sha256,width:image.width,height:image.height,
    createdAt:previous?.createdAt??call.returned_at??new Date().toISOString()};
   if(previous)visualDrafts.candidates[visualDrafts.candidates.indexOf(previous)]=candidate;
   else visualDrafts.candidates.push(candidate);
   candidates.push(candidate);
  }
  await checkHistoricalInputs?.();
  if(!isDeepStrictEqual(visualDrafts,project.visualDrafts))await service.save(projectId,{canvasRestyle:{visualDrafts}},revision);
  return candidates;
 });
}

function pageSource(service,project,pageId,versionId){
 const current=canvasRestyleSource(service,project,pageId);
 if(!versionId||current?.id===versionId)return current;
 const candidate=visualPageState(project,pageId).candidates.find(item=>item.id===versionId&&item.sha256);
 if(candidate)return {id:candidate.id,sha256:candidate.sha256,path:join(service.directory(project.id),candidate.file),originalPath:candidate.sourceFilePath};
 const imported=project.imageImport?.batches.flatMap(batch=>batch.items).find(item=>item.referenceId===versionId&&item.pageId===pageId);
 const reference=project.referencePlanning?.references.find(item=>item.id===versionId&&!item.deletedAt&&(imported||item.source?.pageId===pageId));
 return reference?{id:reference.id,sha256:reference.sha256,originalSha256:imported?.source?.sha256}:null;
}

const aiSubmission=call=>['full_screen_generate','full_canvas_edit'].includes(call.method);
function pageBudget(job,item,version,approved){
 const used=job.calls.filter(aiSubmission);
 const pageUsed=used.filter(call=>call.item_id===item.stem&&call.version===version).length;
 const limit=Math.min(item.versions?.[version]?.limit??job.budget?.page_limit??3,approved?.limit??Infinity);
 const batchLimit=Math.min(job.budget?.batch_limit??Infinity,approved?.batchLimit??Infinity);
 return {limit,used:pageUsed,batchLimit:Number.isFinite(batchLimit)?batchLimit:null,batchUsed:used.length,
  remaining:Math.max(0,Math.min(limit-pageUsed,batchLimit-used.length))};
}

async function readPrompt(service,prompt,directory){
 const bytes=await matchedArtifact(service,prompt,{label:'本页提示词',directory,limit:1024*1024});
 let content;
 try{content=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{}
 if(!content?.trim())throw service.editError('请核对本页 UTF-8 提示词。',409);
 return {path:prompt.path,sha256:prompt.sha256,text:content};
}

export function createCanvasRestyles(service,previews){
 const operations=new Map();
 async function load(id){
  if(typeof id!=='string'||!idPattern.test(id))throw service.editError('请提供原换风格请求标识');
  return readRegisteredRestyle(service,id);
 }
 async function exclusive(id,action){
  const prior=operations.get(id)??Promise.resolve(),operation=prior.catch(()=>{}).then(action);
  operations.set(id,operation);
  try{return await operation;}finally{if(operations.get(id)===operation)operations.delete(id);}
 }
 async function persist(record){
  const destination=requestPath(service,record.requestId),directory=requestDirectory(service),temporary=join(directory,`${randomUUID()}.tmp`);
  await mkdir(directory,{recursive:true});
  try{await writeFile(temporary,JSON.stringify(record),{flag:'wx'});await rename(temporary,destination);}
  finally{await rm(temporary,{force:true});}
 }
 function requireOriginalCall(request,job){
  for(const first of [request.firstCall,...(request.repairs??[])])if(first&&!job.calls.some(call=>call?.id===first.id&&call.item_id===request.stem&&call.version===request.requirementVersion&&
   call.snapshot?.sha256===first.snapshotSha256&&aiSubmission(call)))
   throw service.editError('原清单未包含已登记的调用或输入快照，请先恢复原清单并核对回执。',409);
 }
 async function start({manifestPath,stem,sourcePath,styleReferencePath,instructions,projectId=null,pageId=null,sourceVersionId,workflowFingerprint,promptPath,operationId},{loaded,batchId,styleEvidence,workflow:expected,creativeBatchId}={}){
  if((projectId!=null||pageId!=null)&&(!idPattern.test(projectId??'')||!idPattern.test(pageId??''))||
   sourceVersionId!==undefined&&(!projectId||!idPattern.test(sourceVersionId))||!text(instructions,10000))
   throw service.editError('请提供明确的换风格指令及已核对的工程和界面目标');
  if(promptPath!==undefined){
   if(batchId||manifestPath!==undefined||styleReferencePath!==undefined)throw service.editError('文字试做与参考图清单请分别登记。');
   return trial({stem,sourcePath,instructions,projectId,pageId,sourceVersionId,workflowFingerprint,promptPath,operationId});
  }
  const path=localPath(service,manifestPath),{job,item}=jobMember(service,loaded??await readRestyleJob(service,path),stem);
  const [source,styleReference]=await Promise.all([imageEvidence(service,sourcePath),styleEvidence??imageEvidence(service,styleReferencePath)]);
  await Promise.all([checkInputRecord(service,item.source,source),checkInputRecord(service,job.style_ref,styleReference)]);
  source.recordedPath=localPath(service,item.source.path);
  styleReference.recordedPath=localPath(service,job.style_ref.path);
  const actualManifest=await realpath(path),requestId=restyleId([actualManifest,stem,item.requirement_version]);
  return exclusive(requestId,async()=>{
   const delivery=projectId?'page':'file',old=await load(requestId);
   const binding={requestId,manifestPath:actualManifest,stem,requirementVersion:item.requirement_version,source,styleReference,instructions,...(batchId?{batchId}:{}),
    ...(creativeBatchId?{creativeBatchId}:{}),projectId,pageId,requestedSourceVersionId:sourceVersionId??null,delivery,directories:{candidate:localPath(service,job.candidate_dir),
     output:localPath(service,job.output_dir),prompt:localPath(service,job.prompt_dir)}};
   if(old){
    const {sourceVersionId:previousVersion,designSize,workflow,prompt,outputPath,decisions,budget,status,reason,firstCall,repairs,...previous}=old;
    if(!isDeepStrictEqual(previous,binding))throw service.editError('同一份制作清单的这个页面与需求版本已有原请求，请沿原请求继续',409);
    requireOriginalCall(old,job);
    if(workflow)await restyleWorkflow(service,workflow);
    return {...old,status:status??item.status,...(budget?{budget:pageBudget(job,item,item.requirement_version,budget)}:{})};
   }
   const calls=job.calls.filter(call=>call?.item_id===stem&&call.version===item.requirement_version);
   if(calls.length)throw service.editError('该版本已有登记的制作调用，请沿原请求继续，或使用已有素材入口查看成果',409);
   const {workflow}=await restyleWorkflow(service,expected);
   if(workflowFingerprint!==undefined&&workflow.fingerprint!==workflowFingerprint)throw service.editError('换风格工作流已变化，请重新核对随附版本和输入。',409);
   binding.workflow=workflow;
   if(!batchId){
    binding.prompt=await readPrompt(service,item.prompt,binding.directories.prompt);
    binding.outputPath=join(binding.directories.output,stem+'.png');
    binding.decisions=job.decisions;
    binding.budget=pageBudget(job,item,item.requirement_version);
   }
   await register(binding);
   return {...binding,status:item.status};
  });
 }
 async function register(binding){
   const {projectId,pageId,requestedSourceVersionId:sourceVersionId,source}=binding;
   if(!projectId){
    await persist(binding);
    return binding;
   }
   return service.protectHistoryDuring(projectId,async()=>{
    const project=await service.readCanvasProject(projectId);
    const page=service.pageFor(project,pageId);
    const frozen=pageSource(service,project,pageId,sourceVersionId);
    if(!frozen||source.sha256!==frozen.sha256&&source.sha256!==frozen.originalSha256)
     throw service.editError('这张图片与指定界面的源图版本不符，请核对原图或要换风格的界面',409);
    binding.sourceVersionId=frozen.candidateId??frozen.id;
    binding.designSize={width:page.width,height:page.height};
    if([sourceVersionId,frozen.id,binding.sourceVersionId].some(id=>isImageVersionNodeDeleted(page,id)))
     throw service.editError('源图版已删除，请先恢复或选择可用的图版。',409);
    await persist(binding);
    return binding;
   });
 }
 async function trial({stem,sourcePath,instructions,projectId,pageId,sourceVersionId,workflowFingerprint,promptPath,operationId}){
  if(!idPattern.test(operationId??'')||!validRestyleStem(stem))throw service.editError('请核对试做页面和操作标识。');
  const requestId=restyleId(['trial',operationId]);
  return exclusive(requestId,async()=>{
   const old=await load(requestId);
   const {workflow}=await restyleWorkflow(service,old?.workflow);
   if(workflowFingerprint!==undefined&&workflowFingerprint!==workflow.fingerprint)throw service.editError('请重新核对随附版本。',409);
   const path=localPath(service,promptPath);
   const prompt=await readPrompt(service,{path,sha256:digest(await readSource(service,path,1024*1024))});
   const source=await imageEvidence(service,sourcePath);
   const binding={mode:'trial',requestId,workflow,stem,source,styleReference:null,instructions,manifestPath:null,
    projectId,pageId,requestedSourceVersionId:sourceVersionId??null,delivery:projectId?'page':'file',prompt,requirementVersion:'trial'};
   if(old){
    if(Object.entries(binding).some(([key,value])=>!isDeepStrictEqual(old[key],value)))throw service.editError('这次试做已绑定其他输入，请核对原请求。',409);
    return old;
   }
   return register({...binding,status:'prompt_ready',budget:{limit:1,used:0,remaining:1}});
  });
 }
 async function returned({requestId,callId,resultPath,failure}){
  return exclusive(requestId,async()=>{
   const request=await load(requestId);
   if(request?.mode!=='trial'||!request.call||request.call.id!==callId)throw service.editError('请核对原试做调用。',409);
   if(resultPath?failure!==undefined:!text(failure,2000))throw service.editError('请提供原始 PNG 或已核实的失败原因。');
   const result=resultPath?await imageEvidence(service,resultPath):null;
   if(result&&(extname(result.path).toLowerCase()!=='.png'||result.sha256===request.source.sha256))throw service.editError('请提供本次试做返回的原始 PNG。',409);
   if(request.status!=='submitted'){
    if(!isDeepStrictEqual(request.call.result,result)||request.call.reason!==failure)throw service.editError('原试做已登记其他回执。',409);
   }else{
    request.status=result?'returned':'failed';
    Object.assign(request.call,{result,status:request.status,reason:failure,returned_at:new Date().toISOString()});
    await persist(request);
   }
   return trialView(request);
  });
 }
 async function trialView(request){
  const {call,projectId,delivery}=request;
  const reason=call?.reason??(call?.status==='submitted'?'本页已登记一次试做，请核对原调用回执。':call?.result?'样图供核对方向，确认参考后再进入正式制作。':null);
  const response={...request,reason,calls:call?[call]:[],files:{prompt:request.prompt,candidate:call?.result??null,formal:null}};
  try{const bound=await restyleWorkflow(service,request.workflow);response.resources=bound.resources;response.workflowSource=bound.workflowSource;}
  catch(error){response.workflowIssue=error.message;}
  if(delivery==='file'&&call?.result){
   response.previewId=(await previews.create({filePath:call.result.path},call.result.sha256)).previewId;
  }else if(projectId){
   const results=[];
   if(call?.result){
    const bytes=await matchedArtifact(service,call.result,{limit:imageLimit,label:'试做样图'});
    results.push({call,image:{...call.result,bytes}});
   }
   response.candidates=await savePageResult(service,request,response,results);
  }
  return response;
 }
 async function cancel({requestId},supersededManifest,creativeBatchId){
  return exclusive(requestId,async()=>{
   const request=await load(requestId);
   if(!request?.workflow||request.batchId)throw service.editError('请从原单页请求取消。',409);
   if(supersededManifest&&(request.creativeBatchId!==creativeBatchId||request.manifestPath!==supersededManifest||!creativeBatchId&&request.decisions?.target!=='keep'))
    throw service.editError('旧画幅请求与原批次不符，请核对原清单。',409);
   if(request.status==='cancelled')return request;
   if(request.call||request.firstCall||request.manifestPath&&(await readRestyleJob(service,request.manifestPath)).calls.some(call=>
    call.item_id===request.stem&&call.version===request.requirementVersion))
    throw service.editError('本页已有调用，请核对原请求及回执。',409);
   Object.assign(request,{status:'cancelled',reason:creativeBatchId?'制作要求已修订，原计划未调用。':supersededManifest?'原画幅计划尚未调用，已改用设计画幅。':'已取消本页试做，未新增调用。'});
   await persist(request);
   if(request.projectId)await savePageResult(service,request,{...request,calls:[]},[]);
   return request;
  });
 }
 async function begin({requestId,confirmed,planPath,operationId,retryOf},creative){
  if(confirmed!==true)throw service.editError('请先确认本页原图、风格方向、提示词、交付目标和调用额度。');
  return exclusive(requestId,async()=>{
   const request=await load(requestId);
   if(!request?.workflow||request.batchId)throw service.editError('请沿原请求核对工作流与授权范围。',409);
   if(request.status==='cancelled')throw service.editError(request.reason,409);
   if(request.creativeBatchId||creative||request.projectId&&request.manifestPath&&within(join(service.directory(request.projectId),'.creative-batches'),request.manifestPath)){
    if(!creative||!request.creativeBatchId||request.creativeBatchId!==creative.batchId||
     request.projectId!==creative.projectId||request.pageId!==creative.pageId||!isDeepStrictEqual(request.designSize,creative.design))
     throw service.editError('请从原批次重新准备并核对设计画幅，暂停期间不能发起调用。',409);
   }
   if(request.mode==='trial'){
    if(request.call)return {requestId,dispatch:{maySubmit:false,callId:request.call.id},reason:'请核对原试做回执。'};
    await restyleWorkflow(service,request.workflow);
    await matchedArtifact(service,request.source,{limit:imageLimit,label:'试做原图'});
    await readPrompt(service,request.prompt);
    request.status='submitted';
    request.call={id:randomUUID(),status:request.status,createdAt:new Date().toISOString()};
    request.budget={limit:1,used:1,remaining:0};
    await persist(request);
    return {requestId,dispatch:{maySubmit:true,callId:request.call.id,source:request.source,prompt:request.prompt.text}};
   }
   const {manifestPath,stem,requirementVersion,workflow}=request;
   const {job,item}=jobMember(service,await readRestyleJob(service,manifestPath),stem);
   requireOriginalCall(request,job);
   const prior=job.calls.findLast(call=>call.item_id===stem&&call.version===requirementVersion);
   const latest=request.repairs?.at(-1)??request.firstCall;
   const repair=prior&&prior.id===retryOf&&latest?.id===prior.id&&['failed','needs_repair'].includes(prior.status)&&
    idPattern.test(operationId??'')&&!request.repairs?.some(entry=>entry.operationId===operationId);
   if(prior&&!repair)return {requestId,dispatch:{maySubmit:false,callId:prior.id},reason:'已登记调用，请核对原结果后继续。'};
   if(!prior&&retryOf!==undefined)throw service.editError('请核对需要返修的原调用。',409);
   const budget=pageBudget(job,item,requirementVersion);
   if(item.requirement_version!==requirementVersion||!budget.remaining||budget.limit!==request.budget.limit||
    budget.batchLimit!==request.budget.batchLimit||budget.used!==(request.firstCall?1:0)+(request.repairs?.length??0)||
    budget.batchUsed<request.budget.batchUsed+budget.used||
    !isDeepStrictEqual(job.decisions,request.decisions)||relative(request.directories.output,localPath(service,job.output_dir))||
    relative(request.directories.candidate,localPath(service,job.candidate_dir))||
    !isDeepStrictEqual(request.prompt,await readPrompt(service,item.prompt,request.directories.prompt)))
    throw service.editError('本页需求、交付目标、提示词或剩余额度已变化，请核对原请求。',409);
   await checkInputRecord(service,item.source,request.source);
   await checkInputRecord(service,job.style_ref,request.styleReference);
   const path=localPath(service,planPath),plan=await readJSON(service,path);
   if(creative){
    const frame=creativeFrame(request.designSize,request.source,creative.layout,creative.base);
    if(request.decisions.target!==frame.target||request.decisions.layout!==frame.layout||
     !request.prompt.text.startsWith(frame.instruction)||item.expected_size!=null||
     !isDeepStrictEqual(plan,creativePlan(request.designSize,request.source,request.prompt.text,creative.layout,creative.base)))
     throw service.editError('计划与冻结的设计画幅或布局不符，请使用批次准备的原计划。',409);
   }
   if(!aiSubmission(plan)||plan.tool!=='image_gen')throw service.editError('请核对原生图片调用计划。',409);
   const call=JSON.parse(await runBoundRestyleSkill(service,workflow,'begin',manifestPath,'--stem',stem,'--plan',path));
   const receipt={id:call.id,snapshotSha256:call.snapshot.sha256};
   if(repair)(request.repairs??=[]).push({...receipt,operationId,retryOf});
   else request.firstCall=receipt;
   await persist(request);
   return {requestId,dispatch:{maySubmit:true,callId:call.id,plan:call.plan,images:call.images,prompt:call.prompt_text}};
  });
 }
 async function sync({requestId},{loaded,batch=false,normalize=false}={}){
  return exclusive(requestId,async()=>{
   const request=await load(requestId);
   if(!request)throw service.editError('找不到原换风格请求，请核对聊天中的请求标识',404);
   if(request.status==='cancelled')return {...request,calls:[]};
   if(request.mode==='trial')return trialView(request);
   const {job,item}=jobMember(service,loaded??await readRestyleJob(service,request.manifestPath),request.stem);
   requireOriginalCall(request,job);
   const current=item.requirement_version===request.requirementVersion;
   const calls=job.calls.filter(call=>call?.item_id===request.stem&&call.version===request.requirementVersion);
   const active=current?calls.find(call=>call.id===item.active_call):null;
   let output,errorMessage;
   if(current&&item.status==='accepted'){
    try{output=await readFormal(service,request,job,item,active);}
    catch(error){if(!batch||!error.status)throw error;errorMessage=error.message;}
   }
   const response={...request,status:current?item.status:'historical',reason:current?(active?.review?.note??active?.resolution_note??item.blocked_reason??null):null,
    files:{prompt:current?item.prompt:null,formal:output?item.output:null,components:output?.components??null,verification:output?.verification??null},
    calls:calls.map(call=>({id:call.id,status:call.status,path:call.result?.path??null,reason:call.review?.note??call.resolution_note??null}))};
   if(request.workflow&&!batch){
    try{const bound=await restyleWorkflow(service,request.workflow);response.resources=bound.resources;response.workflowSource=bound.workflowSource;}
    catch(error){response.workflowIssue=error.message;}
    if(request.budget)response.budget=pageBudget(job,item,request.requirementVersion,request.budget);
   }else if(!request.workflow)response.workflowIssue='此原请求没有可核对的工作流版本，仅可查看和回接原有记录。';
   if(calls.some(call=>call.status==='submitted'))response.reason='原调用等待回执，请先核对同一次调用，避免重复提交。';
   if(errorMessage){response.status='needs_review';response.reason=errorMessage;}
   if(output&&request.delivery==='file'&&!batch){
    const {previewId}=await previews.create({filePath:output.path},item.output.sha256);
    response.previewId=previewId;
   }
   if(request.delivery==='page'||batch){
    const results=[];
    for(const [index,call] of calls.entries()){
     if(!call.result)continue;
     const formal=call===active?output:null;
     try{
      let image=formal??await readCandidate(service,request,call);
      if(request.creativeBatchId){
       // 继续使用原工作流的原件和证明。校正版独立归档，普通同步只能复用已经登记的校正。
       const project=await service.readCanvasProject(request.projectId);
       const previous=project.visualDrafts?.candidates?.find(c=>
        c.skill?.requestId===requestId&&c.skill.callId===call.id&&c.skill.correction);
       if((normalize&&call.status==='returned')||previous||formal?.correctionHash){
        const base=job.items.find(i=>i.stem===item.base_stem)?.output;
        const size=base&&await imageEvidence(service,base.path,request.directories.output);
        if(base&&size.sha256!==base.sha256)throw service.editError('底图摘要不符。',409);
        const fixed=correctFrame(request.designSize,image.bytes,size);
        if(previous&&previous.sha256!==fixed?.correction.sha256||formal?.correctionHash&&formal.correctionHash!==fixed?.correction.sha256)
         throw service.editError('校正版摘要不符。',409);
        if(fixed)image={...image,...fixed};
       }
       const reason=frameIssue(request.designSize,image);
       if(reason){
        response.status='needs_repair';response.reason=reason;
        Object.assign(response.files,{formal:null,components:null,verification:null});
        response.calls[index].reason=reason;
        results.push({call:{...call,status:'needs_repair',review:{note:reason}},image});
        continue;
       }
       if(!formal&&call.status==='returned')response.reason=(image.correction?'画幅已校正，校正版 ':'画幅通过，原图 ')+image.width+'×'+image.height+'，等待内容和布局审核。';
      }
      results.push({call,image,formal});
     }
     catch(error){response.calls[index].reason=[response.calls[index].reason,error.message].filter(Boolean).join('。');}
    }
    if(request.delivery==='page')response.candidates=await savePageResult(service,request,response,results);
    else response.candidates=results.map(({call,formal})=>({id:call.id,sha256:call.result.sha256,sourceFilePath:formal?.path??call.result.path,
     skillStatus:formal?'accepted':call.historical_return||call.status==='accepted'?'historical':call.status,reason:call.review?.note??call.resolution_note??null}));
   }
   return response;
  });
 }
 async function batchImage(batchId,requestId,callId,formal){
  const request=await load(requestId);
  if(!request||request.batchId!==batchId||request.delivery!=='file')throw service.editError('未找到原批次文件预览',404);
  const {job,item}=jobMember(service,await readRestyleJob(service,request.manifestPath),request.stem);
  const call=job.calls.find(call=>call.id===callId&&call.item_id===request.stem&&call.version===request.requirementVersion);
  if(!call?.result||formal&&(item.active_call!==callId||item.requirement_version!==request.requirementVersion||item.status!=='accepted'))
   throw service.editError('该原调用当前未提供此文件版本',404);
  return formal?readFormal(service,request,job,item,call):readCandidate(service,request,call);
 }
 async function adopt({projectId,pageId,candidateId,expectedSelectionId}){
  if(![projectId,pageId,candidateId].every(id=>typeof id==='string'&&idPattern.test(id))||
   expectedSelectionId!==null&&!idPattern.test(expectedSelectionId??''))throw service.editError('请核对工程、界面及已查看的视觉稿版本');
  return service.protectHistoryDuring(projectId,async()=>{
   const project=service.current(projectId),page=service.pageFor(project,pageId),state=visualPageState(project,pageId),revision=project.revision;
   const candidate=state.candidates.find(item=>item.id===candidateId&&item.skill?.kind==='change-ui-style');
   if(!candidate||candidate.skillStatus!=='accepted'||isVisualCandidateRemoved(project,page,candidate.id))throw service.editError('该界面只能采用原 skill 已验收晋级且可用的正式视觉稿',409);
   await verifyAdoptedFile(candidate,project);
   const adopted=currentImageAdoption(page,false);
   if(state.selection?.candidateId===candidateId&&(!adopted||adopted.versionId===candidateId))return structuredClone(project);
   if((state.selection?.candidateId??null)!==expectedSelectionId)throw service.editError('当前已采用视觉稿发生变化，请刷新、核对后再采用',409);
   const bytes=await matchedArtifact(service,{path:join(service.directory(projectId),candidate.file),sha256:candidate.sha256},{limit:imageLimit,label:'已归档的视觉稿 PNG'});
   const visualDrafts=structuredClone(project.visualDrafts),plan=structuredClone(project.referencePlanning??{references:[],requests:[],versions:[],approvals:[],draft:null});
   const adoption=await selectRestyle(service,project,page,visualDrafts.candidates.find(item=>item.id===candidate.id),visualDrafts,plan,bytes,
    '用户在界面换风格候选中明确采用该视觉稿',new Date().toISOString());
   return service.save(projectId,{canvasRestyle:{visualDrafts,referencePlanning:plan,adoptions:[{pageId,adoption}],
    targets:page.instances.map(layer=>layer.id)}},revision);
  });
 }
 async function verifyAdoptedFile(candidate,project){
  const request=project?.visualDrafts?.canvasRestyleRequests?.find(row=>row.id===candidate.skill?.requestId);
  if(!candidate.skill?.materialsRoot){
   if(request?.workflow)await historicalWorkflow(request.workflow,request.stem);
   return;
  }
  const {manifestPath,stem,materialsRoot}=candidate.skill;
  const {job}=await historicalJob(manifestPath,materialsRoot),item=job.items.find(item=>item?.stem===stem);
  const {sourceSha256,styleReference,verification,legacyEvidence,callSnapshotSha256,callId}=candidate.skill;
  const active=job.calls?.find(call=>call.id===item?.active_call);
  if(item?.status!=='accepted'||item.output?.sha256!==candidate.sha256||item.output.path!==candidate.sourceFilePath||
   item.source?.sha256!==sourceSha256||job.style_ref?.sha256!==styleReference?.sha256||
   verification&&(item.verification?.sha256!==verification.sha256||item.verification?.path!==verification.path)||
   legacyEvidence&&(legacyEvidence.schemaVersion!==job.schema_version||legacyEvidence.prompt&&item.prompt?.sha256!==legacyEvidence.prompt.sha256)||
   callSnapshotSha256&&(active?.id!==callId||active.snapshot?.sha256!==callSnapshotSha256))
   throw service.editError('原正式视觉稿或审核依据与登记不符，请恢复对应清单和文件后核对已有成果。',409);
  await verifyHistorical({recordPath:manifestPath,job,item,root:materialsRoot,project});
 }
 async function historicalJob(path,root){
  const bytes=await readSource(service,path,jsonLimit,root);
  const job=decodeJSON(service,bytes,'历史制作清单');
  if(!Array.isArray(job?.items))throw service.editError('原换风格清单缺少来源成员。',409);
  return {job,sha256:digest(bytes)};
 }
 function registeredWorkflow(project,recordPath,item){
  const prior=project?.canvasSkillResults?.flatMap(registration=>registration.snapshot.entries)
   .find(entry=>entry.skill==='change-ui-style'&&entry.record?.path===recordPath&&entry.title===item.stem&&
    entry.requirementVersion===item.requirement_version&&entry.workflow);
  return prior?.workflow;
 }
 async function historicalWorkflow(expected,stem){
  try{return await service.workflowRuntime.requireBundledWorkflow('change-ui-style',expected);}
  catch(error){throw service.editError(`「${stem}」正式稿待核对。${error.message}`,409);}
 }
 async function verifyHistorical({recordPath,job,item,root,project}){
  let skill,workflow;
  if(root||job.schema_version!==5){
   const version=item.requirement_version??String(job.schema_version);
   const original=project?.visualDrafts?.canvasRestyleRequests?.find(row=>row.workflow&&row.manifestPath===recordPath&&
    row.stem===item.stem&&row.requirementVersion===version);
   const expected=original?.workflow??(await load(restyleId([recordPath,item.stem,version])))?.workflow;
   const registered=registeredWorkflow(project,recordPath,item);
   skill=await historicalWorkflow(expected??registered,item.stem);
   workflow={version:skill.version,fingerprint:skill.fingerprint,original:!!(expected||registered?.original)};
  }
  if(job.schema_version!==5){
   try{
    const python=await service.workflowRuntime.imagePython();
    await exec(python,['-B',legacyReview,skill.root,root,recordPath,item.stem],{timeout:35000,windowsHide:true,encoding:'utf8',env:{...process.env,PYTHONIOENCODING:'utf-8'}});
    const bytes=await matchedArtifact(service,item.output,{limit:imageLimit,label:'正式 PNG',root});
    return {workflow,bytes,path:item.output.path,verification:item.verification,...await decodeImportImage(service,bytes,'png')};
   }catch(error){
    let detail;
    try{detail=JSON.parse(error.stdout).error;}catch{}
    throw service.editError(`原换风格审核待核对：${detail??'原 skill 或审查报告暂不可用。'}`,409);
   }
  }
  jobMember(service,job,item.stem);
  const directories={output:localPath(service,job.output_dir),candidate:localPath(service,job.candidate_dir)};
  const [source,styleReference]=await Promise.all([imageEvidence(service,item.source?.path,root),imageEvidence(service,job.style_ref?.path,root)]);
  await Promise.all([checkInputRecord(service,item.source,source),checkInputRecord(service,job.style_ref,styleReference)]);
  source.recordedPath=localPath(service,item.source.path);
  styleReference.recordedPath=localPath(service,job.style_ref.path);
  const request={manifestPath:recordPath,stem:item.stem,requirementVersion:item.requirement_version,directories,source,styleReference,materialsRoot:root};
  const active=job.calls?.filter(call=>call?.id===item.active_call&&call.item_id===item.stem&&call.version===item.requirement_version)??[];
  return {...await readFormal(service,request,job,item,active.length===1?active[0]:null),workflow};
 }
 async function sampleEvidence({recordPath,stem,sourceSha256,loaded}){
  recordPath=await realpath(localPath(service,recordPath)).catch(()=>null);
  if(!recordPath)throw service.editError('请核对可读取的原换风格清单。',409);
  const {job,item}=jobMember(service,loaded??await readRestyleJob(service,recordPath),stem);
  const [source,reference]=await Promise.all([imageEvidence(service,item.source?.path),imageEvidence(service,job.style_ref?.path)]);
  await Promise.all([checkInputRecord(service,item.source,source),checkInputRecord(service,job.style_ref,reference)]);
  if(source.sha256!==sourceSha256)throw service.editError('原换风格清单的源图与已确认样图版本不符。',409);
  const directories={candidate:localPath(service,job.candidate_dir)};
  const calls=[];
  const selected=job.calls.filter(call=>call?.item_id===stem&&call.inputs?.source?.sha256===source.sha256);
  if(new Set(selected.map(call=>call.id)).size!==selected.length)throw service.editError('原样图清单含重复调用标识。',409);
  for(const call of selected){
   const evidence={id:call.id,version:call.version,status:call.status,sequence:call.sequence,review:call.review??null,
    reason:call.review?.note??call.resolution_note??null,createdAt:call.created_at??null,returnedAt:call.returned_at??null};
   try{
    const request={stem,requirementVersion:call.version,directories,source:{sha256:source.sha256,recordedPath:localPath(service,call.inputs.source.path)},
     styleReference:{sha256:call.inputs.style_ref?.sha256,recordedPath:localPath(service,call.inputs.style_ref?.path)}};
    const raw=call.result?await readCandidate(service,request,call):null;
    const snapshot=raw?.snapshot??await readCallSnapshot(service,request,call);
    const validPrompt=call.method==='exact_copy'&&!call.inputs?.prompt?.sha256&&snapshot.prompt_text==null||
     text(snapshot.prompt_text,1024*1024)&&digest(snapshot.prompt_text)===call.inputs?.prompt?.sha256;
    if(!text(snapshot.plan?.scope,10000)||snapshot.plan.method!==call.method||!isDeepStrictEqual(snapshot.plan,call.plan)||snapshot.prompt_text!==call.prompt_text||!validPrompt)
     throw service.editError('原调用计划与提示词快照不匹配。',409);
    evidence.plan={...snapshot.plan,prompt:call.inputs.prompt,promptText:snapshot.prompt_text};
    evidence.snapshot=call.snapshot;
    evidence.styleReference=call.inputs.style_ref;
    evidence.dependencies=call.inputs.dependencies??{};
    if(raw){
     evidence.image={...call.result,width:raw.width,height:raw.height,mime:raw.mime};
     if(item.status==='accepted'&&item.active_call===call.id&&item.requirement_version===call.version){
      const formal=await verifyHistorical({recordPath,job,item});
      evidence.image={...item.output,width:formal.width,height:formal.height,mime:raw.mime};
      evidence.files={raw:call.result,formal:item.output,components:formal.components,review:call.verification,promotion:formal.verification};
     }
    }
   }catch(cause){evidence.issue=cause.message;}
   calls.push(evidence);
  }
  return {recordPath,source,reference,stem,version:item.requirement_version,status:item.status,direction:job.decisions.style,
   decisions:job.decisions,prompt:item.prompt,callCount:job.calls.length,itemCount:job.items.length,budget:job.budget,
   pageLimit:item.versions?.[item.requirement_version]?.limit,activeCall:item.active_call,calls};
 }
 async function registerHistorical({target,recordPath,stem,root}){
  const {job,sha256}=await historicalJob(recordPath,root),item=job.items.find(entry=>entry?.stem===stem);
  if(item?.status!=='accepted'||item.source?.sha256!==target.sourceSha256)
   throw service.editError('原正式视觉稿与所选源图不匹配。',409);
  const formal=await verifyHistorical({recordPath,job,item,root,project:await service.readCanvasProject(target.projectId)});
  const version=item.requirement_version??String(job.schema_version);
  const requestId=restyleId(['historical-restyle',target.projectId,target.pageId,target.sourceVersionId,recordPath,stem,version,item.output.sha256]);
  const request={...target,requestId,manifestPath:recordPath,stem,requirementVersion:version,source:item.source,styleReference:job.style_ref,materialsRoot:root};
  if(isLegacySchema(job)){
   const prompt=await readLegacyPrompt(job,item,root).then(()=>({
    path:localPath(service,item.prompt.path),sha256:item.prompt.sha256
   })).catch(cause=>{if(cause.status>=500)throw cause;return null;});
   request.legacyEvidence={schemaVersion:job.schema_version,prompt};
  }
  const call=job.calls?.find(call=>call?.id===item.active_call&&call.item_id===stem&&call.version===version)??
   {id:restyleId([recordPath,stem,version,item.output.sha256]),status:'accepted',result:item.output};
  const response={status:'accepted',reason:call.review?.note??null,calls:[{id:call.id,status:'accepted',path:call.result.path}]};
  const checkInputs=async()=>{
   if(digest(await readSource(service,recordPath,jsonLimit,root))!==sha256)
    throw service.editError('原换风格清单在核对时已变化，请重新登记。',409);
   if(request.legacyEvidence?.prompt)await readLegacyPrompt(job,item,root);
   if(call.snapshot)await matchedArtifact(service,call.snapshot,{root,label:'原调用快照'});
  };
  return exclusive(requestId,async()=>{
   const [candidate]=await savePageResult(service,request,response,[{call,image:formal,formal}],checkInputs);
   return {projectId:target.projectId,pageId:target.pageId,candidateId:candidate.id};
  });
 }
 const isLegacySchema=job=>[1,2,3,4].includes(job.schema_version);
 async function readLegacyPrompt(job,item,root){
  const path=join(localPath(service,job.prompt_dir),item.stem+'.md');
  const bytes=await matchedArtifact(service,item.prompt,{path,limit:1024*1024,label:'原提示词',root});
  const prompt=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  if(!text(prompt,1024*1024))throw service.editError('原提示词的正文暂待核对。',409);
  return prompt;
 }
 function registeredManifest(project,candidate){
  const {manifestPath,materialsRoot,stem,sourceSha256}=candidate.skill;
  const registration=project.canvasSkillResults?.find(value=>value.directory===materialsRoot);
  const entry=registration?.snapshot?.entries.find(item=>item.skill==='change-ui-style'&&item.title===stem&&
   item.canLink&&item.record?.path===manifestPath&&item.source?.sha256===sourceSha256&&item.files.some(file=>
    file.kind==='formal'&&file.status==='qualified'&&file.sha256===candidate.sha256&&file.path===candidate.sourceFilePath));
  if(!entry)return null;
  return Object.hasOwn(registration.legacyManifestDigests??{},manifestPath)?
   {sha256:registration.legacyManifestDigests[manifestPath],frozen:true}:{sha256:entry.record.sha256};
 }
 async function legacyRegistrationDigest(project,candidate){
  const registration=registeredManifest(project,candidate);
  if(registration?.frozen)return registration.sha256;
  const original=await archivedSourceProject(service,project).catch(cause=>{
   if(!cause.status||cause.status>=500)throw cause;
   return null;
  });
  const archived=original?.visualDrafts?.candidates?.find(item=>item.id===candidate.id);
  if(archived?.skill?.kind==='change-ui-style'&&archived.pageId===candidate.pageId&&archived.sha256===candidate.sha256&&
   archived.sourceFilePath===candidate.sourceFilePath&&archived.skill.callId===candidate.skill.callId&&
   archived.skill.requestId===candidate.skill.requestId&&archived.skill.sourceVersionId===candidate.skill.sourceVersionId&&
   archived.skill.sourceSha256===candidate.skill.sourceSha256&&archived.skill.manifestPath===candidate.skill.manifestPath&&
   archived.skill.materialsRoot===candidate.skill.materialsRoot&&archived.skill.stem===candidate.skill.stem)
   return registeredManifest(original,archived)?.sha256??null;
  if(!registration?.sha256||project.portableRecovery?.requestIds?.includes(candidate.skill.requestId))return null;
  const {manifestPath,materialsRoot}=candidate.skill;
  // 只有可核对为原登记时的扫描记录才能冻结为旧提示词依据。
  try{
   if(Math.floor((await stat(manifestPath)).mtimeMs)<=Date.parse(candidate.createdAt)&&
    digest(await readSource(service,manifestPath,jsonLimit,materialsRoot))===registration.sha256)return registration.sha256;
  }catch(cause){if(!cause.status&&cause.code!=='ENOENT'||cause.status>=500)throw cause;}
  return null;
 }
 async function verifyFrozenPromotion(candidate,call,prompt,candidateDirectory){
  const {verification,manifestPath,stem,materialsRoot,sourceSha256,componentsSha256}=candidate.skill;
  const report=decodeJSON(service,await matchedArtifact(service,verification,{
   directory:candidateDirectory,label:'原晋级报告',root:materialsRoot}),'原晋级报告');
  const review=report?.review_inputs,promotion=report?.promoted_from;
  if(report?.verification_schema_version!==7||report.ok!==true||report.machine_checks?.status!=='passed'||
   report.input!==candidate.sourceFilePath||report.input_sha256!==candidate.sha256||report.method!==call.method||
   promotion?.input!==call.result.path||promotion?.verification_sha256!==call.verification?.sha256||
   componentsSha256&&report.components_sha256!==componentsSha256||
   review?.source?.sha256!==sourceSha256||review?.manifest?.path!==manifestPath||review?.manifest?.stem!==stem||
   review?.contract_sha256!==call.inputs.contract_sha256||!hashPattern.test(prompt?.sha256??'')||
   review?.prompt?.sha256!==prompt.sha256)
   throw service.editError('原晋级报告与此调用的提示词不一致。',409);
 }

 async function candidateEvidence({projectId,pageId,versionId},referenceBytes=false){
  if(![projectId,pageId,versionId].every(id=>idPattern.test(id??'')))throw service.editError('请选择已登记的视觉图版。',404);
  const project=await service.readCanvasProject(projectId);
  service.pageFor(project,pageId);
  const visible=visualPageState(project,pageId);
  const alias=project.referencePlanning?.references.find(ref=>ref.id===versionId&&!ref.deletedAt&&ref.source?.kind==='visual-draft');
  const candidate=visible.candidates.find(item=>[versionId,alias?.source.candidateId].includes(item.id)&&
   item.skill?.kind==='change-ui-style'&&!project.visualSourceTrash?.includes(item.id));
  if(!candidate)throw service.editError('这个界面没有该图版的原换风格记录。',404);
  const {skill}=candidate,{requestId,callId,stem,manifestPath,materialsRoot,sourceSha256,styleReference}=skill;
  const summary=project.visualDrafts.canvasRestyleRequests?.find(row=>row.id===requestId&&row.pageId===pageId&&row.stem===stem&&row.manifestPath===manifestPath);
  const mime={'png':'image/png','jpg':'image/jpeg','jpeg':'image/jpeg','webp':'image/webp'}[extname(styleReference?.path??'').slice(1).toLowerCase()];
  const reference=mime&&hashPattern.test(styleReference?.sha256??'')?
   {name:basename(styleReference.path),sha256:styleReference.sha256}:null;
  if(referenceBytes){
   if(!reference)throw service.editError('原换风格记录没有登记参考图。',404);
   return {mime,bytes:await matchedArtifact(service,styleReference,{limit:imageLimit,label:'原调用参考图',root:materialsRoot})};
  }
  const result={requestId,callId,stem,version:summary?.requirementVersion,status:candidate.skillStatus,
   reason:candidate.reason,batchId:summary?.batchId,reference};
  if(summary?.workflow){
   Object.assign(result,{workflow:summary.workflow,budget:summary.budget,instructions:summary.instructions});
   if(summary.trialPrompt)return {...result,prompt:summary.trialPrompt};
  }
  try{
   const saved=await load(requestId);
   if(saved?.requestId===requestId&&saved.pageId===pageId&&[projectId,project.portableRecovery?.sourceProjectId].includes(saved.projectId)&&
    saved.stem===stem&&saved.manifestPath===manifestPath&&saved.source?.sha256===sourceSha256&&
    saved.styleReference?.sha256===reference?.sha256&&text(saved.instructions,10000))result.instructions=saved.instructions;
   const {job,sha256}=await historicalJob(manifestPath,materialsRoot);
   if(skill.legacyEvidence&&skill.legacyEvidence.schemaVersion!==job.schema_version)
    throw service.editError('原换风格清单的格式已变化。',409);
   if(isLegacySchema(job)){
    const items=job.items.filter(item=>item?.stem===stem),[item]=items;
    if(!materialsRoot||!validRestyleStem(stem)||items.length!==1||item.status!=='accepted'||candidate.skillStatus!=='accepted'||
     !summary||summary.sourceVersionId!==skill.sourceVersionId||item.source?.sha256!==sourceSha256||
     (item.requirement_version??String(job.schema_version))!==summary.requirementVersion||
     item.output?.sha256!==candidate.sha256||job.style_ref?.sha256!==styleReference?.sha256)
     throw service.editError('旧换风格清单与登记的正式稿不一致。',409);
    const outputPath=join(localPath(service,job.output_dir),stem+'.png');
    if(relative(outputPath,localPath(service,candidate.sourceFilePath)))
     throw service.editError('旧换风格清单的正式稿路径与登记不一致。',409);
    await matchedArtifact(service,item.output,{path:outputPath,limit:imageLimit,label:'原正式稿',root:materialsRoot});
    const {legacyEvidence}=skill;
    const prompt=legacyEvidence?.prompt;
    const bound=legacyEvidence?prompt&&prompt.sha256===item.prompt?.sha256&&
     relative(prompt.path,localPath(service,item.prompt.path))==='':await legacyRegistrationDigest(project,candidate)===sha256;
    if(!bound)throw service.editError('原提示词缺少可核对的登记摘要。',409);
    result.prompt=await readLegacyPrompt(job,item,materialsRoot);
    return result;
   }
   const call=job.calls?.find(value=>value.id===callId&&value.item_id===stem&&value.result?.sha256===candidate.sha256&&
    (!result.version||value.version===result.version));
   if(!call)throw service.editError('未找到匹配的原调用记录。',409);
   if(skill.callSnapshotSha256&&call.snapshot?.sha256!==skill.callSnapshotSha256)
    throw service.editError('原调用快照摘要已变化。',409);
   const candidateDirectory=localPath(service,job.candidate_dir);
   const snapshot=await readCallSnapshot(service,{stem,materialsRoot,requirementVersion:call.version,
    directories:{candidate:candidateDirectory},
    source:{sha256:sourceSha256,recordedPath:localPath(service,call.inputs?.source?.path)},
    styleReference:{sha256:reference?.sha256,recordedPath:localPath(service,styleReference.recordedPath??styleReference.path)}},call);
   result.version=call.version;
   const prompt=snapshot.inputs?.prompt;
   if(!skill.callSnapshotSha256)await verifyFrozenPromotion(candidate,call,prompt,candidateDirectory);
   if(text(snapshot.prompt_text,1024*1024)&&digest(snapshot.prompt_text)===prompt?.sha256)result.prompt=snapshot.prompt_text;
   else if(prompt)result.prompt=new TextDecoder('utf-8',{fatal:true}).decode(await matchedArtifact(service,prompt,
    {limit:1024*1024,label:'原调用提示词',root:materialsRoot}));
  }catch(cause){
   if(cause.status>=500)throw cause;
   result.issue='原调用记录或提示词暂待核对。';
  }
  return result;
 }

 const callSnapshot=({call,stem,version,source,reference,candidateDirectory})=>readCallSnapshot(service,{
  stem,requirementVersion:version,directories:{candidate:localPath(service,candidateDirectory)},
  source:{...source,recordedPath:localPath(service,source.path)},styleReference:{...reference,recordedPath:localPath(service,reference?.path)}
 },call);
 return {start,begin,returned,cancel,sync,adopt,batchImage,candidateEvidence,registeredWorkflow,verifyHistorical,registerHistorical,legacyRegistrationDigest,sampleEvidence,callSnapshot,verifyAdoptedFile,styleEvidence:path=>imageEvidence(service,path)};
}
