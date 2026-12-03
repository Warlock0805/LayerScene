import {createHash,randomUUID} from 'node:crypto';
import {realpath} from 'node:fs/promises';
import {basename,dirname,extname,join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {imageLimit,imageName,localPath,readSource,textLimit} from './canvas-sources.js';
import {rebaseObservations,validateObservations} from './component-observations.js';
import {decodeImportImage} from './import-image-decode.js';
import {latestPageSourceReference,pageSourceImage,visualPageState} from './page-state.js';

const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const shaPattern=/^[0-9a-f]{64}$/;
const projectImage=/^(?:references\/[0-9a-f-]+\.(?:png|jpe?g|webp)|assets\/[0-9a-f-]+\.png|visual-drafts\/[0-9a-f-]+\/(?:original|composed)\.png)$/i;
const columns=['id','name','description','outputType','englishName'];
const header=['组件编号','组件名称','组件描述','输出类型','组件英文名'];
const decodeText=new TextDecoder('utf-8',{fatal:true});
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const samePath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const text=(value,max=1000)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const mediaType=extension=>extension==='png'?'image/png':extension==='webp'?'image/webp':'image/jpeg';

function columnsOf(line){
 if(!line.startsWith('|')||!line.endsWith('|'))return [];
 const cells=[''];
 for(let index=1;index<line.length-1;index++){
  const char=line[index];
  if(char==='\\'&&line[index+1]==='|'&&index+1<line.length-1){cells[cells.length-1]+='|';index++;}
  else if(char==='|')cells.push('');
  else cells[cells.length-1]+=char;
 }
 return cells.map(cell=>cell.trim());
}

// 仅投影 skill 已校验的五列表。实际范围、文字归属与正式确认仍由原 skill 管理。
export function readRows(service,bytes){
 let markdown;
 try{markdown=decodeText.decode(bytes);}catch{throw service.editError('权威组件清单须为 UTF-8 Markdown');}
 const lines=markdown.trim().split(/\r?\n/).map(line=>line.trim());
 const [head,separator,...body]=lines.map(columnsOf);
 if(lines.length>202||/[\p{Cf}]/u.test(markdown)||markdown.includes('```')||/<!--|-->/.test(markdown)||
    !isDeepStrictEqual(head,header)||separator?.length!==5||!separator.every(value=>/^:?-{3,}:?$/.test(value)))
  throw service.editError('权威组件清单须使用原 skill 的固定五列 Markdown 表格');
 const names=new Set();
 return body.map((values,index)=>{
  const [id,name,description,outputType,englishName]=values;
  if(values.length!==5||id!==`C${String(index+1).padStart(2,'0')}`||!text(name,80)||!text(description)||
   !['透明PNG','单图','白底组件','黑底组件'].includes(outputType)||!/^([a-z0-9]+)(-[a-z0-9]+)*$/.test(englishName)||names.has(englishName))
   throw service.editError(`权威组件清单第 ${index+1} 行无效，请运行原 skill 的 validate-list`);
  names.add(englishName);
  return Object.fromEntries(columns.map((key,i)=>[key,values[i]]));
 });
}

export function sourceVersions(project,pageId){
 const references=(project.referencePlanning?.references??[]).filter(ref=>!ref.deletedAt);
 const imported=(project.imageImport?.batches??[]).flatMap(batch=>batch.items).find(item=>item.status==='imported'&&item.pageId===pageId);
 const original=latestPageSourceReference(project,pageId);
 const visual=visualPageState(project,pageId),candidates=visual.candidates.filter(candidate=>!project.visualSourceTrash?.includes(candidate.id));
 const selectedReference=references.find(ref=>ref.id===visual.selection?.referenceId);
 const sources=[];
 function add(source,kind,name,external,referenceAlias){
  if(!source||!idPattern.test(source.id)||!shaPattern.test(source.sha256)||!projectImage.test(source.file)||sources.some(item=>item.id===source.id)||
   ![source.width,source.height].every(value=>Number.isInteger(value)&&value>0))return;
  const {id,width,height,sha256,file}=source;
  sources.push({id,kind,name,width,height,sha256,file,external,referenceAlias});
 }
 if(imported)add({...imported.source,id:imported.referenceId},'original',imported.source.name,imported.source.localPath);
 if(original)add(original,'original',original.name,original.source?.localPath);
 if(!sources.length){
  const fallback=pageSourceImage(project,pageId);
  if(fallback?.kind==='asset')add({...fallback,file:`assets/${fallback.id}.png`},'original',fallback.name);
  else{
   const reference=references.find(ref=>ref.id===fallback?.id&&!ref.source?.candidateId);
   add(reference,'original',reference?.name,reference?.source?.localPath);
  }
 }
 for(const reference of references.filter(ref=>ref.source?.kind==='page-source'&&ref.source.pageId===pageId))
  add(reference,'original',reference.name,reference.source.localPath);
 for(const [index,candidate] of candidates.entries()){
  const adopted=candidate.id===visual.selection?.candidateId;
  const reference=adopted?selectedReference:references.find(ref=>ref.source?.kind==='visual-draft'&&ref.source.candidateId===candidate.id);
  const priorSource=candidate.skill?.sourceVersionId;
  const derivesFromDraft=priorSource&&(candidates.some(item=>item.id===priorSource)||
   references.some(item=>item.id===priorSource&&item.source?.kind==='visual-draft'));
  const kind=candidate.parentCandidateId||derivesFromDraft?'revision':'candidate';
  const sourcePath=candidate.sourceFilePath??reference?.source?.sourceFilePath;
  const name=sourcePath?basename(sourcePath):candidate.revisionMessage||`视觉稿 ${index+1}`;
  const distinct=reference&&reference.sha256!==candidate.sha256;
  if(distinct)add(reference,adopted?'selected-visual':kind,`${name}（审核稿）`,reference.source?.sourceFilePath);
  add(candidate,adopted&&!distinct?'selected-visual':kind,name,sourcePath,distinct?undefined:reference?.id);
 }
 const defaultSourceId=sources.find(item=>item.kind==='selected-visual')?.id??
  sources.find(item=>item.id===original?.id)?.id??sources.find(item=>item.kind==='original')?.id??null;
 return {sources,defaultSourceId};
}

function listState(project,pageId,source){
 return (project.canvasComponentLists??[]).filter(record=>record.pageId===pageId&&record.sourceVersionId===source.id&&record.sourceSha256===source.sha256);
}

export function isAuthorityListPath(filePath,listPath){
 const extension=extname(filePath).slice(1).toLowerCase(),stem=basename(filePath,extname(filePath));
 const name=basename(listPath),legalNames=[`${stem}(组件列表).md`,`${stem}-${extension}(组件列表).md`];
 return imageName.test(filePath)&&samePath(dirname(filePath),dirname(listPath))&&
  (legalNames.some(value=>samePath(value,name))||new RegExp(`^${escapePattern(stem)}-${extension}-[a-f0-9]{12}\\(组件列表\\)\\.md$`,'i').test(name));
}

export function componentProductionListPath(authorityPath,revisionId){
 const name=basename(authorityPath),key=digest(process.platform==='win32'?name.toLowerCase():name).slice(0,16);
 return join(dirname(authorityPath),'.layerscene-component-lists',`${key}.${revisionId}.md`);
}
export function isComponentProductionList(authorityPath,path){
 const revisionId=basename(path,'.md').split('.').at(-1);
 return idPattern.test(revisionId)&&samePath(componentProductionListPath(authorityPath,revisionId),path);
}

function visibleList(record){
 if(!record)return null;
 const {id,version,listSha256,listPath,backupPath,rows,observations,ordinaryTexts,artworkTexts}=record;
 return {id,version,listSha256,filePath:backupPath??listPath,rows,observations,ordinaryTexts,artworkTexts};
}

export function createCanvasComponentObservation(service,previews){
 const invalid=(message,status)=>service.editError(message,status);
 async function scope({projectId,pageId,sourceVersionId}){
  if(!idPattern.test(projectId??'')||!idPattern.test(pageId??'')||sourceVersionId!=null&&!idPattern.test(sourceVersionId))
   throw invalid('请核对组件分析所用的工程、界面及具体图片版本');
  const project=await service.readCanvasProject(projectId);
  const page=service.pageFor(project,pageId),{sources,defaultSourceId}=sourceVersions(project,pageId);
  const selected=sourceVersionId??defaultSourceId;
  const source=sources.find(item=>item.id===selected||(selected&&item.referenceAlias===selected));
  if(sourceVersionId&&!source)throw invalid('该界面没有指定的图片版本，请重新核对',404);
  return {project,page,sources,defaultSourceId,source};
 }
 const imageUrl=(projectId,pageId,source)=>`/api/canvas/component-observation/image?${new URLSearchParams({projectId,pageId,sourceVersionId:source.id})}`;
 function describe(projectId,pageId,source){
  const {id,kind,name,width,height,sha256}=source;
  return {id,kind,name,width,height,sha256,imageUrl:imageUrl(projectId,pageId,source)};
 }
 const sourcePaths=(projectId,source)=>[source.external,join(service.directory(projectId),source.file)].filter(Boolean);
 async function sourceBytes(filePath,sourceSha256){
  const bytes=await readSource(service,filePath,imageLimit);
  if(digest(bytes)!==sourceSha256)throw invalid('源图内容已经变化，请核对原图片版本后重试',409);
  return bytes;
 }
 async function sourceInput(projectId,source,requested){
  const paths=sourcePaths(projectId,source);
  let failure;
  for(const path of paths){
   try{
    const filePath=localPath(service,await realpath(path));
    if(requested&&!samePath(filePath,requested))continue;
    await sourceBytes(filePath,source.sha256);
    return filePath;
   }catch(error){failure=error;}
  }
  if(requested)throw invalid('原请求绑定的图片文件已变化或暂不可读，请恢复相同原图后重试',409);
  throw invalid(`图片版本暂不可读，请检查原图或工程中的副本${failure?.message?`（${failure.message}）`:''}`,409);
 }
 async function snapshot(input,source,materialsRoot){
  const {listSha256}=input,filePath=localPath(service,input.filePath),listPath=localPath(service,input.listPath);
  if(!materialsRoot&&!isAuthorityListPath(filePath,listPath))
   throw invalid('请提供所选源图同级由原 skill 保存的权威组件清单');
  const resolved=await realpath(listPath).catch(()=>null);
  if(!resolved||!samePath(resolved,listPath))throw invalid('权威组件清单须为源图同级实际文件');
  const bytes=await readSource(service,listPath,textLimit,materialsRoot);
  if(!shaPattern.test(listSha256??'')||digest(bytes)!==listSha256)throw invalid('权威清单字节已变化，请核对已校验的清单及摘要',409);
  const rows=readRows(service,bytes);
  const {ordinaryTexts=[],artworkTexts=[],observations=[]}=input;
  if(!Array.isArray(ordinaryTexts)||ordinaryTexts.length>200||ordinaryTexts.some(item=>!text(item?.content)||!['fixed','variable','uncertain'].includes(item.classification))||
   !Array.isArray(artworkTexts)||artworkTexts.length>200||artworkTexts.some(item=>!text(item?.content)||!rows.some(row=>row.id===item.componentId))||
   !Array.isArray(observations)||observations.length>rows.length)
   throw invalid('请核对普通文字、艺术字及实际组件观察和清单成员');
  return {
   listPath,listSha256,bytes,rows,
   ordinaryTexts:ordinaryTexts.map(({content,classification})=>({content,classification})),
   artworkTexts:artworkTexts.map(({content,componentId})=>({content,componentId})),
   observations:observations.map(value=>({...value,sourceReferenceId:value?.sourceReferenceId??source.id,sourceSha256:value?.sourceSha256??source.sha256}))
  };
 }
 function bindObservations(result,source,{id,version,pageId,previous}){
  const values=result.observations;
  const retained=previous?rebaseObservations(previous,result.rows).filter(item=>!values.some(value=>value.componentId===item.componentId)).map(({componentId,referenceBBox,includes,excludes,evidence,observationMethod,status})=>({componentId,referenceBBox,includes,excludes,evidence,observationMethod,status,sourceReferenceId:source.id,sourceSha256:source.sha256})):[];
  return validateObservations({observations:[...retained,...values]},{rows:result.rows,version,basis:{pageId,inputDigest:id}},source);
 }
 return {
  async state(input){
   const {project,page,sources,defaultSourceId}=await scope(input);
   const projectRevision=project.revision;
   if(input.projectRevision===String(projectRevision))return {unchanged:true,projectRevision};
   return {projectRevision,defaultSourceId,sources:sources.map(source=>({...describe(project.id,page.id,source),lists:listState(project,page.id,source).map(visibleList)}))};
  },
  async image(input){
   const {project,source}=await scope(input);
   if(!source)throw invalid('当前界面暂无可观察图片',404);
   const path=join(service.directory(project.id),source.file);
   return {bytes:await sourceBytes(path,source.sha256),mime:mediaType(extname(path).slice(1).toLowerCase())};
  },
  async prepare(input){
   const {project,page,source}=await scope(input);
   if(!source)throw invalid('当前界面暂无可观察图片，请设置原图或明确选择视觉稿',404);
   const records=listState(project,page.id,source),latest=records.at(-1)??null;
   const selected=input.componentRevision?records.find(record=>record.id===input.componentRevision):latest;
   if(input.componentRevision&&!selected)throw invalid('这份清单修订不属于所选图片版本',409);
   const component=selected?.rows.find(row=>row.id===input.componentId)??null;
   if(input.componentId&&!component)throw invalid('选中组件已变化，请核对画布中的具体清单和成员',409);
   const filePath=await sourceInput(project.id,source);
   const list=visibleList(selected);
   const listStatus=selected?(selected===latest?'current':'historical'):'not-registered';
   const listFileStatus=list?await readSource(service,list.filePath,textLimit).then(bytes=>digest(bytes)===list.listSha256?'verified':'changed').catch(()=>'unavailable'):null;
   return {filePath,source:describe(project.id,page.id,source),list,listStatus,listFileStatus,authorityListPath:selected?.listPath??null,
    component:component?{...component,observation:selected.observations.find(value=>value.componentId===component.id)??null}:null,
    target:{projectId:project.id,pageId:page.id,sourceVersionId:source.id,sourceSha256:source.sha256,filePath,
     baseRevisionId:selected?.id??null,baseListSha256:selected?.listSha256??null,componentId:component?.id??null}};
  },
  async verifiedPreviousList(target){
   const {projectId,pageId,sourceVersionId,sourceSha256,revisionId,listPath,listVersion,listSha256}=target;
   const project=await service.readCanvasProject(projectId);
   const record=listState(project,pageId,{id:sourceVersionId,sha256:sourceSha256}).find(record=>
    record.id===revisionId&&record.version===listVersion&&record.listSha256===listSha256&&samePath(record.listPath,listPath));
   if(!record?.backupPath)return null;
   const current=await readSource(service,listPath,textLimit).catch(()=>null);
   if(current&&digest(current)===listSha256)return null;
   await sourceBytes(target.filePath,sourceSha256);
   const backup=await realpath(record.backupPath);
   if(!samePath(backup,record.backupPath)||digest(await readSource(service,backup,textLimit))!==listSha256)return null;
   return backup;
  },
  async registerHistorical({projectId,pageId,sourceVersionId,sourcePath,sourceSha256,listPath,listSha256,listVersion,materialsRoot}){
   return service.protectHistoryDuring(projectId,async()=>{
    await service.open(projectId,{onlyIfClosed:true});
    const {project,source}=await scope({projectId,pageId,sourceVersionId});
    if(!source||source.sha256!==sourceSha256||digest(await readSource(service,sourcePath,imageLimit,materialsRoot))!==sourceSha256)
     throw invalid('原图与要打开的界面图片版本不符。',409);
    const result=await snapshot({filePath:sourcePath,listPath,listSha256},source,materialsRoot);
    const original=listState(project,pageId,source);
    const previous=original.find(record=>record.listSha256===listSha256&&samePath(record.backupPath??record.listPath,listPath));
    if(previous)return visibleList(previous);
    const record={id:randomUUID(),version:listVersion,pageId,sourceVersionId,sourceSha256,baseRevisionId:null,
     listPath:result.listPath,listSha256,rows:result.rows,ordinaryTexts:[],artworkTexts:[],observations:[]};
    // 已有当前清单时，把旧清单登记为可选历史修订。
    await service.save(projectId,{canvasComponentLists:[record,...(project.canvasComponentLists??[])]},project.revision);
    return visibleList(record);
   });
  },
  async publish(input){
   const target=input.target??{},{projectId,pageId,sourceVersionId,sourceSha256,baseRevisionId,baseListSha256}=target;
   if(!idPattern.test(projectId??'')||!idPattern.test(sourceVersionId??'')||!shaPattern.test(sourceSha256??'')||
    (baseRevisionId===null?baseListSha256!==null:!idPattern.test(baseRevisionId??'')||!shaPattern.test(baseListSha256??'')))
    throw invalid('请使用分析或修订发起时返回的原目标');
   return service.protectHistoryDuring(projectId,async()=>{
    await service.open(projectId,{onlyIfClosed:true});
    const {project,source}=await scope(target);
    if(source.id!==sourceVersionId||source.sha256!==sourceSha256)throw invalid('源图已变化，请核对原图片版本',409);
    const filePath=await sourceInput(projectId,source,localPath(service,target.filePath));
    const records=listState(project,pageId,source),latest=records.at(-1)??null;
    const previous=baseRevisionId?records.find(record=>record.id===baseRevisionId&&record.listSha256===baseListSha256):null;
    if(baseRevisionId&&!previous||target.componentId&&!previous?.rows.some(row=>row.id===target.componentId))throw invalid('修订发起时的清单或组件不属于该图片版本',409);
    const result=await snapshot({...input,filePath},source);
    if(previous&&!samePath(previous.listPath,result.listPath))throw invalid('请修订原 skill 的同一份权威组件清单',409);
    const priorCommit=records.find(record=>record.baseRevisionId===baseRevisionId&&record.listSha256===result.listSha256&&samePath(record.listPath,result.listPath));
    const id=priorCommit?.id??randomUUID(),version=priorCommit?.version??((latest?.version??0)+1);
    const record={id,version,pageId,sourceVersionId,sourceSha256,baseRevisionId,listPath:result.listPath,listSha256:result.listSha256,
     rows:result.rows,ordinaryTexts:result.ordinaryTexts,artworkTexts:result.artworkTexts,observations:bindObservations(result,source,{id,version,pageId,previous})};
    if(priorCommit){
     const {backupPath,...existing}=priorCommit;
     if(isDeepStrictEqual(existing,record))return {projectId,pageId,sourceVersionId,revisionId:id,listSha256:record.listSha256,filePath:backupPath??record.listPath};
    }
    if((latest?.id??null)!==baseRevisionId)throw invalid('该图片版本已有新清单修订，请从画布重新核对最新清单后继续',409);
    let backupPath;
    if(previous&&previous.listSha256!==record.listSha256){
     backupPath=input.backupPath?localPath(service,input.backupPath):null;
     const prefix=basename(previous.listPath,'.md');
     if(!backupPath||!samePath(dirname(backupPath),dirname(previous.listPath))||
      !new RegExp(`^${escapePattern(prefix)}\\.rev-[1-9]\\d*\\.md$`,'i').test(basename(backupPath))||
      !(await realpath(backupPath).then(path=>samePath(path,backupPath)).catch(()=>false))||
      digest(await readSource(service,backupPath,textLimit))!==previous.listSha256)
      throw invalid('请先由原 skill 保存上一修订的原字节备份，再登记新的权威清单',409);
    }
    const existing=project.canvasComponentLists??[],next=existing.map(item=>backupPath&&!item.backupPath&&item.pageId===pageId&&
     item.sourceVersionId===sourceVersionId&&item.sourceSha256===sourceSha256&&item.listSha256===previous.listSha256&&samePath(item.listPath,previous.listPath)?
     {...item,backupPath}:item);
    await service.save(projectId,{canvasComponentLists:[...next,record],validate:()=>{
     const current=service.current(projectId),active=sourceVersions(current,pageId).sources.find(value=>value.id===sourceVersionId);
     if(!current.pages.some(page=>page.id===pageId)||active?.sha256!==sourceSha256||(current.canvasComponentLists??existing)!==existing)
      throw invalid('保存期间原界面、图片或清单已变化，请核对发起时的目标',409);
    }});
    return {projectId,pageId,sourceVersionId,revisionId:id,listSha256:record.listSha256,filePath:record.listPath};
   });
  },
  async preview(input){
   const filePath=localPath(service,await realpath(localPath(service,input.filePath)).catch(()=>input.filePath));
   const extension=extname(filePath).slice(1).toLowerCase();
   if(!imageName.test(filePath))throw invalid('请提供 PNG、JPG/JPEG 或 WebP 源图');
   const bytes=await readSource(service,filePath,imageLimit),sha256=digest(bytes);
   if(!shaPattern.test(input.sourceSha256??'')||input.sourceSha256!==sha256)throw invalid('预览的源图内容已变化，请核对原分析图片',409);
   const {mime,width,height}=await decodeImportImage(service,bytes,extension);
   const source={id:randomUUID(),name:basename(filePath),width,height,sha256};
   const result=await snapshot({...input,filePath},source);
   const observations=bindObservations(result,source,{id:randomUUID(),version:1,pageId:null});
   return previews.createObservation({filePath,bytes,mime,source,listPath:result.listPath,listBytes:result.bytes,
    rows:result.rows,ordinaryTexts:result.ordinaryTexts,artworkTexts:result.artworkTexts,observations});
  }
 };
}

function escapePattern(text){
 return text.replace(/[.*+?^$${}()|[\]\\]/g,'\\$&');
}
