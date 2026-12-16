import {createHash} from 'node:crypto';
import {realpath} from 'node:fs/promises';
import {extname,join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {imageLimit,localPath,readSource,validId} from './canvas-sources.js';
import {sourceVersions} from './canvas-component-observation.js';
import {restyleId} from './canvas-restyle.js';
import {imageVersionCanvas,imageVersionEditLocation} from './image-version-canvas.js';
import {isImageVersionNodeDeleted,visualCanvasFit} from './page-state.js';
import {assertRequestExecution} from './portable-project.js';
import {decodeImportImage} from './import-image-decode.js';
import {fitsRegionSource,pngSize} from './png.js';
import {ProjectError} from './project-service.js';
import {storeVerifiedProjectFile} from './project-batch-attachments.js';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const validSha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const editUrl=({projectId,pageId})=>`/api/projects/${projectId}/pages/${pageId}/image-edits`;
const records=project=>project.visualDrafts?.imageVersionEdits??[];
const pendingVisualDrafts=()=>({input:null,approvals:[],attempts:[],requests:[],candidates:[],selection:null});
const dimensions=({width,height})=>({width,height});
const maxEditInstructions=10000;
const legacySizeFailure='原返回图片与底图尺寸不同，无法按原像素选区合成。';

export function createImageVersionEdits(service,{readObservedImage,readLayered,regionalEdit}={}){
 const error=(message,status)=>service.editError(message,status);
 async function sourcePng(project,target){
  const {projectId,pageId,nodeId,versionId}=target;
  if(![projectId,pageId,nodeId,versionId].every(validId))throw error('请核对工程、界面、图版及其保存版本。');
  const node=imageVersionCanvas(project,pageId).nodes.find(node=>node.id===nodeId);
  if(!node||node.versionId!==versionId)throw error('图版已变化，请重新打开改图预览。',409);
  const source=sourceVersions(project,pageId).sources.find(item=>item.id===nodeId);
  if(node.kind==='layered'){
   const layered=await readLayered?.(service,target);
   if(layered)return {...layered,name:node.name};
   throw error('请先生成这个分层图版的完整预览。',409);
  }
  let bytes,mime;
  if(source){
   const directory=await realpath(service.directory(projectId));
   bytes=await readSource(service,join(directory,source.file),imageLimit,directory);
   if(digest(bytes)!==source.sha256)throw error('图版图片已变化，请核对工程素材。',409);
   mime=extname(source.file).slice(1).toLowerCase();
  }else{
   const archive=await readObservedImage?.({projectId,pageId,sourceVersionId:nodeId});
   if(!archive?.bytes||digest(archive.bytes)!==node.preview.sha256)throw error('回接图版图片暂不可用，请核对原批次。',409);
   bytes=archive.bytes;
   mime=archive.mime?.split('/')[1];
  }
  const image=await decodeImportImage(service,bytes,mime);
  return {bytes:image.png,sha256:digest(image.png),...dimensions(image),name:node.name};
 }
 const requestFolder=(id,requestId)=>join(service.directory(id),'visual-drafts','image-edits',requestId);
 function describe(project,record){
  const {requestId}=record,location=imageVersionEditLocation(project,record),{source}=location;
  const folder=requestFolder(project.id,requestId);
  const withUrl=(image,attempt,kind)=>!image||image.decodeError?image:{...image,url:`${editUrl(source)}/${requestId}/${attempt.id}/${kind}`};
  const attempts=record.attempts.map(attempt=>attempt.result?{...attempt,result:{...attempt.result,
   raw:withUrl(attempt.result.raw,attempt,'returned'),review:withUrl(attempt.result.review,attempt,'reviewed')}}:attempt);
  return {...record,...location,attempts,input:{...record.input,path:join(folder,'source.png'),url:`${editUrl(source)}/${requestId}/source`},
   reference:record.reference&&{...record.reference,path:join(folder,'reference.png'),url:`${editUrl(source)}/${requestId}/reference`}};
 }
 const scope=async({projectId,pageId})=>{
  if(![projectId,pageId].every(validId))throw error('请核对工程和界面。');
  const project=await service.readCanvasProject(projectId);
  service.pageFor(project,pageId);
  return project;
 };
 function referencePng(value){
  if(value==null)return null;
  if(typeof value.name!=='string'||!value.name.trim()||value.name.length>200||typeof value.png!=='string')
   throw error('请选择有名称且可读取的参考图片。');
  const bytes=Buffer.from(value.png,'base64');
  return {bytes,description:{name:value.name,sha256:digest(bytes),...pngSize(bytes)}};
 }
 async function preview(target,bytesRequested=false){
  const project=await scope(target);
  const image=await sourcePng(project,target);
  const {sha256,width,height}=image;
  if(bytesRequested){
   if(sha256!==target.sha256)throw error('图版图片已变化，请重新核对。',409);
   return image.bytes;
  }
  const {nodeId,versionId}=target;
  const page=service.pageFor(project,target.pageId);
  return {sha256,width,height,designSize:dimensions(page),projectName:project.name,pageName:page.name,url:`${editUrl(target)}/preview.png?`+new URLSearchParams({nodeId,versionId,sha256})};
 }
 function findRequest(project,{pageId,requestId}){
  if(!validId(requestId))throw error('请核对图版改图原请求标识。');
  const record=records(project).find(item=>item.requestId===requestId&&item.source.pageId===pageId);
  if(!record)throw error('这个界面没有该图版改图原请求。',404);
  return record;
 }
 async function read(target){
  const project=await scope(target);
  return describe(project,findRequest(project,target));
 }
 async function frozenImage(target,asset){
  const record=await read(target);
  const expected=asset==='source'?record.input:record.reference;
  if(!expected)throw error('这次改图没有参考图。',404);
  const bytes=await readSource(service,expected.path,imageLimit,await realpath(requestFolder(target.projectId,target.requestId)));
  if(digest(bytes)!==expected.sha256)throw error('原请求图片摘要与已冻结版本不符。',409);
  return bytes;
 }
 async function returnedImage(target,attemptId,kind){
  if(!validId(attemptId))throw error('请核对原执行标识。');
  const record=findRequest(await scope(target),target);
  const result=record.attempts.find(attempt=>attempt.id===attemptId)?.result;
  const expected=kind==='returned'?result?.raw:result?.review;
  if(!expected||expected.decodeError)throw error('该原执行没有登记此图片。',404);
  const folder=await realpath(join(requestFolder(target.projectId,target.requestId),attemptId));
  const bytes=await readSource(service,join(folder,kind+'.png'),imageLimit,folder);
  if(digest(bytes)!==expected.sha256)throw error('回执图片内容已变化，请核对原文件。',409);
  return bytes;
 }
 async function start(target,input){
  const {projectId,pageId}=target,{requestId,nodeId,versionId,sha256,callLimit}=input;
  const mode=input.mode??'whole';
  const multiple=mode==='region'&&input.regions!==undefined;
  const instructions=typeof input.instructions==='string'?input.instructions.trim():'';
  if(![requestId,nodeId,versionId].every(validId)||!validSha(sha256)||!multiple&&(!instructions||instructions.length>maxEditInstructions)||
   !Number.isInteger(callLimit)||callLimit<1||callLimit>20)
   throw error('请核对实际底图、修改要求和 1 至 20 次图片调用上限。');
  const source={projectId,pageId,nodeId,versionId,sha256},reference=referencePng(input.reference);
  if(mode!=='whole'&&(mode!=='region'||!regionalEdit))throw error('请核对制作范围。');
  const approval={source,instructions,callLimit,mode,reference:reference?.description??null};
  function freezeRegions(image){
   if(mode!=='region')return;
   if(!multiple){approval.region=regionalEdit.freeze(input,image);return;}
   if(input.region!==undefined||!Array.isArray(input.regions)||!input.regions.length||input.regions.length>100)
    throw error('请确认本次局部重绘的 1 至 100 个编号选区。');
   const numbers=new Set();
   approval.regions=input.regions.map(region=>{
    const number=region?.number,note=typeof region?.instructions==='string'?region.instructions.trim():'';
    if(!Number.isSafeInteger(number)||number<1||numbers.has(number))throw error('请使用互不重复的正整数选区编号。');
    if(!note||note.length>maxEditInstructions)throw error('请填写选区 '+number+' 的修改要求。');
    numbers.add(number);
    return {number,...regionalEdit.freeze({region},image),instructions:note};
   }).sort((a,b)=>a.number-b.number);
   approval.instructions=approval.regions.map(region=>'选区 '+region.number+'：'+region.instructions).join('\n');
   if(approval.instructions.length>maxEditInstructions)throw error('局部重绘的修改要求合计最多 10000 字。');
  }
  return service.protectHistoryDuring(projectId,async()=>{
   if(!service.projects.has(projectId))await service.open(projectId,{onlyIfClosed:true});
   const project=service.current(projectId),revision=project.revision;
   const designSize=dimensions(service.pageFor(project,pageId));
   const prior=records(project).find(item=>item.requestId===requestId);
   if(prior){
    if(input.designSize&&!isDeepStrictEqual(input.designSize,prior.designSize))throw error('原请求的设计画幅已冻结。',409);
    freezeRegions(prior.input);
    if(Object.keys(approval).some(key=>!isDeepStrictEqual(approval[key],prior[key])))throw error('原请求的确认内容已冻结。',409);
    return describe(project,prior);
   }
   if(input.designSize&&!isDeepStrictEqual(input.designSize,designSize))throw error('界面设计尺寸已变化，请重新预览。',409);
   const image=await sourcePng(project,source);
   if(image.sha256!==sha256)throw error('实际底图与已核对的图版摘要不同，请重新预览。',409);
   freezeRegions(image);
   const folder=requestFolder(projectId,requestId);
   await storeVerifiedProjectFile(service,folder,'source.png',image.bytes);
   if(reference)await storeVerifiedProjectFile(service,folder,'reference.png',reference.bytes);
   const record={requestId,...approval,designSize,sourceName:image.name,input:{sha256,...dimensions(image)},
    ...(mode==='whole'&&input.designSize?{confirmedDesignRatio:true}:{}),
    status:'queued',reason:null,attempts:[],createdAt:new Date().toISOString()};
   const visualDrafts=structuredClone(project.visualDrafts??pendingVisualDrafts());
   (visualDrafts.imageVersionEdits??=[]).push(record);
   await service.save(projectId,{canvasRestyle:{visualDrafts}},revision);
   return describe(project,record);
  });
 }
 async function update(target,attemptId,change,{beginning=false}={}){
  const {projectId,pageId}=target;
  if(![projectId,pageId,attemptId].every(validId))throw error('请核对原请求和执行标识。');
  return service.protectHistoryDuring(projectId,async()=>{
   if(!service.projects.has(projectId))await service.open(projectId,{onlyIfClosed:true});
   const project=service.current(projectId),revision=project.revision;
   service.pageFor(project,pageId);
   const prior=findRequest(project,target);
   assertRequestExecution(service,projectId,prior.requestId);
   if(imageVersionEditLocation(project,prior).archived)throw error('该历史请求的制作范围和额度归原工程。',409);
   if(beginning&&isImageVersionNodeDeleted(service.pageFor(project,pageId),prior.source.nodeId))
    throw error('该请求的来源节点已删除，请先撤销节点删除。',409);
   const visualDrafts=structuredClone(project.visualDrafts);
   const record=visualDrafts.imageVersionEdits.find(item=>item.requestId===prior.requestId);
   const changed=await change(record,record.attempts.find(item=>item.id===attemptId),visualDrafts,project);
   if(changed)
    await service.save(projectId,{canvasRestyle:{visualDrafts}},revision);
   return {...describe(project,record),...(beginning?{dispatchGranted:changed}:{})};
  });
 }
 async function begin(target,{attemptId}){
  return update(target,attemptId,async(record,attempt)=>{
   if(attempt)return false;
   if(record.status==='completed')throw error('本次改图已有后继图版。',409);
   if(record.status==='running')throw error('原请求仍在执行，请沿用已登记的执行标识。',409);
   if(record.attempts.length>=record.callLimit)throw error('原请求已用完确认的图片调用额度。',409);
   await frozenImage(target,'source');
   if(record.reference)await frozenImage(target,'reference');
   record.status='running';
   record.reason=null;
   record.attempts.push({id:attemptId,status:'running',startedAt:new Date().toISOString()});
   return true;
  },{beginning:true});
 }
 async function resultImage(path,folder,filename){
  const bytes=await readSource(service,path,imageLimit);
  const image={sha256:digest(bytes),originalPath:path};
  try{Object.assign(image,pngSize(bytes));}
  catch(cause){
   if(!(cause instanceof ProjectError))throw cause;
   image.decodeError=(filename==='returned.png'?'原返回':'审核图')+'无法解码。'+cause.message;
   return {image};
  }
  await storeVerifiedProjectFile(service,folder,filename,bytes);
  return {bytes,image};
 }
 async function sync(target,{attemptId,status,reason,resultPath,reviewPath}){
  if(!['failed','completed'].includes(status))throw error('请提供原执行的失败回执或实际返回的 PNG。');
  const note=typeof reason==='string'?reason.trim():'';
  if(note.length>4000||status==='failed'&&(!note||resultPath!==undefined||reviewPath!==undefined))
   throw error('请记录可以核对的原失败原因。');
  const evidence=status==='failed'?{status,reason:note}:{status,reason:note||null,resultPath:localPath(service,resultPath),
   reviewPath:reviewPath===undefined?null:localPath(service,reviewPath)};
  return update(target,attemptId,async(record,attempt,visualDrafts,project)=>{
   if(!attempt)throw error('原执行尚未登记，请沿已确认范围开始执行。',409);
   let output,outcome={status,reason:evidence.reason};
   if(attempt.receipt){
    if(!isDeepStrictEqual(attempt.receipt,evidence))throw error('该执行已有不同回执，请查看原记录。',409);
    // 仅允许用原回执和工程内已校验的文件恢复最后一次旧版尺寸误判。
    const {raw,review,nodeId}=attempt.result??{};
    if(record.mode!=='region'||status!=='completed'||record.status!=='failed'||attempt!==record.attempts.at(-1)||
     attempt.status!=='failed'||attempt.reason!==legacySizeFailure||nodeId||!raw||!review||
     !fitsRegionSource(record.input,raw)||!fitsRegionSource(record.input,review))return false;
    if(isImageVersionNodeDeleted(service.pageFor(project,target.pageId),record.source.nodeId))
     throw error('该请求的来源节点已删除，请先撤销节点删除。',409);
    await returnedImage(target,attemptId,'returned');
    output=await returnedImage(target,attemptId,'reviewed');
    if(visualDrafts.candidates.some(candidate=>candidate.requestId===record.requestId))
     throw error('该请求已有后继图版，请核对原记录。',409);
    attempt.result.recovery={reason:attempt.reason,finishedAt:attempt.finishedAt,recoveredAt:new Date().toISOString()};
   }else if(status==='completed'){
    const folder=join(requestFolder(record.source.projectId,record.requestId),attemptId);
    const raw=await resultImage(evidence.resultPath,folder,'returned.png');
    const review=evidence.reviewPath?await resultImage(evidence.reviewPath,folder,'reviewed.png'):null;
    attempt.result={raw:raw.image,review:review?.image??null};
    let failure=raw.image.decodeError??review?.image.decodeError;
    if(!failure&&record.confirmedDesignRatio&&visualCanvasFit(record.designSize,(review??raw).image).mode==='contain'){
     const {width,height}=record.designSize;
     failure='整图与已确认的设计画幅 '+width+' × '+height+' 比例不符，请核对返回图。';
    }
    if(!failure&&record.mode==='region'){
     if(!fitsRegionSource(record.input,raw.image))failure='原返回图片与底图尺寸不同，宽或高相差超过 2 像素。';
     else if(review&&!fitsRegionSource(record.input,review.image))failure='审核图片与底图尺寸不同，宽或高相差超过 2 像素。';
    }
    if(failure)outcome={status:'failed',reason:failure};
    else output=(review??raw).bytes;
   }
   if(output&&record.mode==='region'){
    const base=await frozenImage(target,'source');
    try{output=await regionalEdit.compose(base,output,record.regions??record.region);}
    catch(cause){
     if(attempt.receipt||!(cause instanceof ProjectError))throw cause;
     outcome={status:'failed',reason:cause.message};
     output=null;
    }
   }
   if(output){
    const {source,requestId}=record;
    const id=restyleId(['image-version-edit',requestId,attemptId]),file='visual-drafts/'+id+'/original.png';
    const sha256=digest(output),size=pngSize(output);
    await storeVerifiedProjectFile(service,join(service.directory(source.projectId),'visual-drafts',id),'original.png',output);
    const {nodeId,versionId,sha256:sourceSha256}=source;
    visualDrafts.candidates.push({id,pageId:source.pageId,file,requestId,createdAt:new Date().toISOString(),
     status:'candidate',sha256,...size,revisionMessage:record.instructions,
     imageVersionEdit:{parent:{nodeId,versionId,sha256:sourceSha256},...(record.region?{region:record.region}:{}),
      ...(record.regions?{regions:record.regions}:{})}});
    Object.assign(attempt.result,{nodeId:id,sha256});
   }
   Object.assign(attempt,outcome,{receipt:evidence,finishedAt:new Date().toISOString()});
   Object.assign(record,outcome);
   return true;
  });
 }
 return {preview,start,read,frozenImage,returnedImage,begin,sync};
}
