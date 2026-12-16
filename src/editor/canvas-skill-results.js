import {createHash} from 'node:crypto';
import {readdir} from 'node:fs/promises';
import {basename,dirname,extname,isAbsolute,join,relative,sep} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {restyleId,validRestyleStem} from './canvas-restyle.js';
import {isImageVersionNodeDeleted} from './page-state.js';
import {frozenListAuthority,isNamedAuthorityList,readRows,sourceVersions} from './canvas-component-observation.js';
import {imageLimit,imageName,localPath,readSource,sourceDirectory,textLimit,validId,validateCanvasImageName} from './canvas-sources.js';
import {decodeImportImage} from './import-image-decode.js';

const base='/api/canvas/skill-results';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const jsonLimit=8*1024*1024;
const listPattern=/\(组件列表\)\.md$/i;
const englishPattern=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const sourceNames=['.png','.jpg','.jpeg','.webp'];
const unknownDelivery='缺少可核对的正式交付记录。';
const excluded=new Set(['references','runner-evidence','stage-lists','__pycache__']);
const within=(directory,path)=>{const name=relative(directory,path);return name!==''&&!isAbsolute(name)&&name!=='..'&&!name.startsWith('..'+sep);};
const equalPath=(left,right)=>typeof left==='string'&&typeof right==='string'&&relative(left,right)==='';
const fileKey=path=>process.platform==='win32'?path.toLowerCase():path;
const partName=path=>basename(path,extname(path));
const parseJSON=bytes=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));

function sourceCopyPath(recordPath,directory,record){
 if(!record||typeof record.source_path!=='string'||!isAbsolute(record.source_path)||!imageName.test(record.source_path)||
  !/^[a-f0-9]{64}$/.test(record.source_sha256??'')||equalPath(record.source_path,record.source_copy_path))return null;
 const name=basename(recordPath);
 let parent;
 if(name==='two-stage-contract.json'&&record.schema==='solid-then-alpha-v1'&&Array.isArray(record.rows))parent=directory;
 else if(name==='component-progress.json'&&[1,2,3].includes(record.schema_version)&&Array.isArray(record.components))
  parent=record.schema_version===1?join(directory,'_inputs'):directory;
 if(parent&&equalPath(record.source_copy_path,join(parent,'source-image'+extname(record.source_path))))return record.source_copy_path;
 return null;
}

function missingFile(file){
 return file&&{...file,status:'needs-review',available:false,url:null,reason:'原文件或归属记录已缺失。'};
}

function missingEntry(entry){
 return {...entry,canLink:false,reason:'原来源记录已缺失，请核对原素材目录。',
  source:missingFile(entry.source),list:missingFile(entry.list),originalList:missingFile(entry.originalList),record:missingFile(entry.record),
  ...(entry.evidence?{evidence:entry.evidence.map(missingFile)}:{}),
  files:entry.files.map(missingFile),members:entry.members.map(member=>({...member,adoptable:false,status:'needs-review',files:member.files.map(missingFile)}))};
}

function retainMissing({result,sourceCopies},previous){
 const ids=new Set(result.entries.map(entry=>entry.id));
 const missing=(previous?.entries??[]).filter(entry=>!ids.has(entry.id)).flatMap(entry=>{
  if(entry.id!==restyleId(['unbound',entry.directory]))return [missingEntry(entry)];
  const files=entry.files.filter(file=>!sourceCopies.has(fileKey(file.path)));
  return files.length?[missingEntry({...entry,files})]:[];
 });
 return {...result,entries:[...result.entries,...missing]};
}

async function inventory(service,root){
 const pending=[root],files=[],directories=[];
 let seen=0;
 while(pending.length){
  const directory=pending.pop();
  for(const entry of await readdir(directory,{withFileTypes:true})){
   if(++seen>30000)throw service.editError('指定目录的文件过多，请选择具体的原 skill 素材目录');
   if(entry.name.startsWith('.')||entry.isSymbolicLink())continue;
   const path=join(directory,entry.name);
   if(entry.isFile())files.push(path);
   if(entry.isDirectory()&&!excluded.has(entry.name.toLowerCase())&&!entry.name.endsWith('.audit-preview')){
    directories.push(path);pending.push(path);
   }
  }
 }
 return {files:files.sort((a,b)=>a.localeCompare(b,'zh-CN')),directories};
}

export function createCanvasSkillResults(service,observation,componentProduction,restyles){
 function fileScope(projectId,registrationId,root){
  const known=new Map(),used=new Set();
  function scoped(path){
   if(typeof path!=='string'||!isAbsolute(path))return null;
   try{const actual=localPath(service,path);return within(root,actual)?actual:null;}catch{return null;}
  }
  async function bytes(path,limit){
   const actual=scoped(path);
   if(!actual)throw service.editError('文件超出指定素材目录，请选择包含原文件的共同目录。',409);
   return readSource(service,actual,limit,root);
  }
  async function file(kind,ref,status,reason=null){
   const path=typeof ref==='string'?ref:ref?.path;
   if(typeof path!=='string'||!path)return null;
   const actual=scoped(path);
   if(actual&&kind!=='record')used.add(actual);
   const expectedSha256=ref?.sha256??null,asset={id:restyleId([kind,path]),kind,path,status,reason,available:false};
   let contents=actual?known.get(actual):null;
   if(!contents&&actual){
    try{
    const image=['source','reference','formal','candidate','intermediate'].includes(kind);
    if(image&&!imageName.test(actual))throw service.editError('图片须为 PNG、JPG/JPEG 或 WebP。');
    const raw=await bytes(actual,image?imageLimit:kind==='list'?textLimit:jsonLimit);
     const dimensions=image?await decodeImportImage(service,raw,extname(actual).slice(1).toLowerCase()):{};
     contents={sha256:hash(raw),mime:dimensions.mime??'text/plain; charset=utf-8',
      ...(image?{width:dimensions.width,height:dimensions.height}:{})};
     known.set(actual,contents);
    }catch(error){asset.reason=[reason,error.message].filter(Boolean).join(' ');}
   }
   if(!contents)return {...asset,status:'needs-review',reason:asset.reason??'文件超出指定素材目录。'};
   const matches=!expectedSha256||contents.sha256===expectedSha256;
   return {...asset,...contents,expectedSha256,available:true,status:matches?status:'needs-review',
    reason:matches?reason:'文件摘要与原记录不符，请从原备份恢复相符文件后再核对。',url:`${base}/file?${new URLSearchParams({projectId,registrationId,fileId:asset.id,sha256:contents.sha256})}`};
  }
  return {file,bytes,scoped,used};
 }

 async function componentEntry(scope,{directory,recordPath=null,sourcePath,listPath,files}){
  const {file,bytes}=scope;
  let raw=null,authority=null,prior=null,reason=null;
  if(recordPath){
   try{raw=parseJSON(await bytes(recordPath,jsonLimit));}catch(error){reason=error.message;}
   const copy=scope.scoped(sourceCopyPath(recordPath,directory,raw));
   if(copy)scope.sourceCopies.add(fileKey(copy));
   if(raw?.schema==='solid-then-alpha-v1'){
    prior=scope.snapshot?.entries.find(entry=>equalPath(entry.directory,directory)&&entry.contractSha256===raw.contract_sha256);
    try{authority=await componentProduction.readAuthority(directory,scope.root,
     prior?.verificationWorkflow?{workflow:prior.verificationWorkflow}:undefined);}
    catch(error){reason=error.message;}
   }else if(!reason)reason='原制作记录缺少当前可核对的父契约。';
  }
  const source=await file('source',sourcePath??{path:raw?.source_path,sha256:raw?.source_sha256},'available');
  const list=await file('list',listPath??{path:raw?.component_list_path,sha256:raw?.component_list_sha256},'available');
  let rows=[];
  if(list?.available){
   try{rows=readRows(service,await bytes(list.path,textLimit));}catch(error){list.status='needs-review';list.reason=error.message;}
  }
  if(!rows.length&&Array.isArray(raw?.rows))rows=raw.rows.filter(row=>/^C\d{2,3}$/.test(row?.['组件编号']??'')&&englishPattern.test(row?.['组件英文名']??'')).map(row=>({
   id:row['组件编号'],name:row['组件名称'],description:row['组件描述'],outputType:row['输出类型'],englishName:row['组件英文名']}));
  const members=[];
  for(const row of rows){
   const member=authority?.members.find(item=>item.row['组件编号']===row.id&&item.row['组件英文名']===row.englishName);
   const memberFiles=[];
   for(const artifact of member?.assets??[]){
    const kind=artifact.kind==='qualified'?'formal':artifact.kind==='intermediate'?'intermediate':'candidate';
    const result=await file(kind,artifact,kind==='formal'?'qualified':kind,artifact.reason??null);
    if(result)memberFiles.push({...result,phase:artifact.phase,attemptId:artifact.attemptId,recordPath:artifact.recordPath});
   }
   const official=join(directory,row.englishName+'.png');
   if((recordPath||files.includes(official))&&!memberFiles.some(asset=>equalPath(asset.path,official))){
    memberFiles.push(await file('formal',official,'needs-review',member?.reason??reason??unknownDelivery));
   }
   for(const candidate of files.filter(path=>within(directory,path)&&!scope.used.has(path)&&
    (equalPath(dirname(path),join(directory,'temp'))&&partName(path)===row.englishName||
     within(join(directory,'stages',row.id),path)&&/\.candidate\.png$/i.test(path))))
    memberFiles.push(await file('candidate',candidate,'candidate'));
   const qualified=memberFiles.some(asset=>asset.status==='qualified');
   members.push({...row,status:qualified?'qualified':memberFiles.length||reason?'needs-review':'pending',reason:qualified?null:member?.reason??reason??unknownDelivery,
    adoptable:qualified,files:memberFiles});
  }
  const confirmedLists=authority?.confirmation.entries.filter(item=>item.revision===authority.listVersion)??[];
  const matchingFrozen=source&&confirmedLists.filter(item=>
   frozenListAuthority(source.path,item.component_list_path,source.sha256));
  const confirmedList=matchingFrozen?.find(item=>equalPath(item.component_list_path,authority.listPath))??
   (matchingFrozen?.length===1?matchingFrozen[0]:null)??confirmedLists.find(item=>source&&
    isNamedAuthorityList(source.path,item.component_list_path,source.sha256))??
   confirmedLists.find(item=>equalPath(item.component_list_path,authority.listPath));
  const originalList=confirmedList?await file('list',{path:confirmedList.component_list_path,sha256:confirmedList.component_list_sha256},'available'):null;
  const canLink=!!(source?.status==='available'&&originalList?.status==='available'&&authority);
  return {id:restyleId(['components',recordPath??directory,list?.path]),skill:'black-white-pair-ui-assets',title:source?basename(source.path):basename(directory),
   directory,source,list,originalList,canLink,members,files:[],record:await file('record',recordPath,'available'),reason,
   listVersion:authority?.listVersion??null,contractSha256:authority?.contractSha256??prior?.contractSha256??null,
   verificationWorkflow:authority?.workflow??prior?.verificationWorkflow};
 }

 async function styleEntries(scope,recordPath,job){
  const {scoped}=scope,entries=[];
  const moved=isAbsolute(job.source_dir)&&!equalPath(scope.root,job.source_dir)&&!scoped(job.source_dir);
  async function file(kind,ref,status,reason){
   // 原清单中的绝对路径仅作定位依据。副本只供预览，晋级校验仍须在原目录进行。
   if(moved&&typeof ref?.path==='string'&&isAbsolute(ref.path)&&!scoped(ref.path)&&/^[a-f0-9]{64}$/.test(ref.sha256??'')){
    const path=scoped(join(dirname(recordPath),relative(job.source_dir,ref.path)));
    if(path&&scope.inventory.includes(path))return scope.file(kind,{...ref,path},status,reason);
   }
   return scope.file(kind,ref,status,reason);
  }
  for(const item of job.items.filter(item=>validRestyleStem(item?.stem))){
   const source=await file('source',item.source,'available'),files=[];
   const evidence=[await file('reference',job.style_ref,'available'),await file('prompt',item.prompt,'available')];
   let reason,workflow=restyles.registeredWorkflow(scope.project,recordPath,item);
   const rawFormal=item.status==='accepted'?item.output:null;
   const formalPath=scoped(join(job.output_dir,`${item.stem}.png`));
   let formal=null;
   if(rawFormal&&moved){
    reason='清单记录的原目录不在本次范围内。请恢复原目录及审核文件，再核对原文件。';
    formal=await file('formal',rawFormal,'needs-review',reason);
   }else if(rawFormal){
    try{
     workflow=(await restyles.verifyHistorical({recordPath,job,item,root:scope.root,project:scope.project})).workflow;
     formal=await file('formal',rawFormal,'qualified');
    }
    catch(error){reason=error.message;formal=await file('formal',rawFormal,'needs-review',reason);}
   }else if(formalPath&&scope.inventory.includes(formalPath))formal=await file('formal',formalPath,'needs-review',unknownDelivery);
   if(formal)files.push(formal);
   const calls=(Array.isArray(job.calls)?job.calls:[]).filter(call=>call?.item_id===item.stem&&call.result?.path);
   if(item.output&&!rawFormal&&!calls.some(call=>equalPath(call.result.path,item.output.path)))files.push(await file('candidate',item.output,'candidate'));
   for(const call of calls){
    const candidate=await file('candidate',call.result,'candidate',call.review?.note??call.resolution_note??null);
    if(candidate)files.push({...candidate,callId:call.id,recordPath});
    for(const [kind,ref] of [['snapshot',call.snapshot],['review',call.verification]]){
     const record=await file(kind,ref,'available');
     if(record)evidence.push({...record,callId:call.id});
    }
   }
   evidence.push(await file('promotion',item.verification,'available'));
   const fallbackComponents=formalPath&&formalPath.replace(/\.png$/,'.components.json');
   const list=await file('list',item.components??(scope.inventory.includes(fallbackComponents)?fallbackComponents:null),'available');
   entries.push({id:restyleId(['style',recordPath,item.stem]),skill:'change-ui-style',title:item.stem,directory:dirname(recordPath),
    workflow,requirementVersion:item.requirement_version,schemaVersion:job.schema_version,direction:job.decisions.style,evidence:evidence.filter(Boolean),
    source,list,canLink:source?.status==='available'&&formal?.status==='qualified',members:[],files:files.filter(Boolean),record:await file('record',recordPath,'available'),reason});
  }
  return entries;
 }

 async function scan(project,registration){
  const projectId=project.id;
  const {id:registrationId,directory}=registration;
  const scope=fileScope(projectId,registrationId,directory),entries=[];
  const {files,directories}=await inventory(service,directory);
  const sourceCopies=new Set();
  Object.assign(scope,{project,root:directory,inventory:files,sourceCopies,
   snapshot:project.canvasSkillResults?.find(item=>item.id===registrationId)?.snapshot});
  const componentDirs=new Set();
  for(const path of files.filter(path=>basename(path)==='two-stage-contract.json')){
   const output=dirname(path);
   entries.push(await componentEntry(scope,{directory:output,recordPath:path,files}));componentDirs.add(output);
  }
  for(const path of files.filter(path=>listPattern.test(path))){
   if(scope.used.has(path))continue;
   const name=basename(path).replace(listPattern,''),parent=dirname(path);
   const candidates=sourceNames.map(ext=>join(parent,name+ext)).filter(path=>files.includes(path));
   const suffix=/^(.+)-(png|jpe?g|webp)(?:-([a-f0-9]{12}))?$/i.exec(name);
   if(!candidates.length&&suffix){
    const candidate=join(parent,`${suffix[1]}.${suffix[2]}`);
    if(files.includes(candidate)&&(!suffix[3]||await scope.bytes(candidate,imageLimit).then(bytes=>hash(bytes).startsWith(suffix[3].toLowerCase())).catch(()=>false)))
     candidates.push(candidate);
   }
   const output=join(parent,name+'切图');
   if(componentDirs.has(output))continue;
   const progress=join(output,'component-progress.json');
   const related=await componentEntry(scope,{directory:output,sourcePath:candidates.length===1?candidates[0]:null,listPath:path,
    recordPath:files.includes(progress)?progress:null,files});
   if(candidates.length!==1)related.reason='需核对五列清单所对应的唯一源图。';
   entries.push(related);componentDirs.add(output);
  }
  for(const path of files.filter(path=>basename(path)==='component-progress.json'&&!componentDirs.has(dirname(path))&&
   !relative(directory,path).split(sep).includes('stages'))){
   const output=dirname(path);
   entries.push(await componentEntry(scope,{directory:output,recordPath:path,files}));componentDirs.add(output);
  }
  const jobFiles=files.filter(path=>extname(path).toLowerCase()==='.json'&&
   !relative(directory,path).split(sep).some(part=>['candidate','stages','temp'].includes(part.toLowerCase()))&&
   !['two-stage-contract.json','component-progress.json','workflow-paused.json','delivery-qualification.json','standalone-acceptance.json'].includes(basename(path)));
  for(const path of jobFiles){
   const job=await scope.bytes(path,jsonLimit).then(parseJSON).catch(()=>null);
   if(typeof job?.source_dir!=='string'||typeof job.output_dir!=='string'||!job.decisions||!Array.isArray(job.items))continue;
   entries.push(...await styleEntries(scope,path,job));
  }
  for(const folder of [directory,...directories].filter(folder=>/切图$|^ai生成$|^candidate$/.test(basename(folder)))){
   const kind=basename(folder)==='candidate'?'candidate':'formal';
   const leftover=files.filter(path=>!scope.used.has(path)&&!sourceCopies.has(fileKey(path))&&imageName.test(path)&&
    (equalPath(dirname(path),folder)||kind==='candidate'&&/[/\\]calls[/\\][a-f0-9]{32}[/\\]raw\.png$/i.test(path)&&within(folder,path)||
     basename(folder).endsWith('切图')&&equalPath(dirname(path),join(folder,'temp'))));
   if(!leftover.length)continue;
   const artifacts=[];
   for(const path of leftover){
    const role=equalPath(dirname(path),join(folder,'temp'))?'candidate':kind;
    artifacts.push(await scope.file(role,path,role==='candidate'?'candidate':'needs-review',unknownDelivery));
   }
   entries.push({id:restyleId(['unbound',folder]),skill:basename(folder).endsWith('切图')?'black-white-pair-ui-assets':'change-ui-style',
    title:`待匹配文件 · ${relative(directory,folder)||basename(folder)}`,directory:folder,source:null,list:null,members:[],files:artifacts,record:null,reason:unknownDelivery});
  }
  return {result:{projectId,registrationId,directory,entries},sourceCopies};
 }

 async function projectFor(projectId){
  if(!validId(projectId))throw service.editError('请先在右侧画布选择要登记成果的工程。');
  return service.readCanvasProject(projectId);
 }
 async function state({projectId,registrationId,preview}){
  const project=await projectFor(projectId),registrations=project.canvasSkillResults??[];
  if(!registrationId)return {registrations:registrations.map(({id,directory})=>({id,directory}))};
  const registration=registrations.find(item=>item.id===registrationId);
  if(!registration)throw service.editError('该工程没有登记这个素材目录。',404);
  let archive;
  try{archive=retainMissing(await scan(project,registration),registration.snapshot);}
  catch(error){return {...registration.snapshot,entries:registration.snapshot.entries.map(missingEntry),reason:`原素材目录待核对：${error.message}`,unavailable:true};}
  if(preview==='1'){
   const matches=new Map();
   for(const entry of archive.entries){
    if(!entry.canLink)continue;
    const sha=entry.source.sha256;
    if(!matches.has(sha))matches.set(sha,[]);
    entry.targets=matches.get(sha);
   }
   for(const page of project.pages){
    for(const source of sourceVersions(project,page.id).sources){
     if(!isImageVersionNodeDeleted(page,source.id))matches.get(source.sha256)?.push({
      pageId:page.id,pageName:page.name,businessState:page.businessState,
      sourceVersionId:source.id,sourceName:source.name
     });
    }
   }
   for(const entry of archive.entries){
    if(entry.canLink)entry.previewDigest=hash(JSON.stringify(entry));
   }
  }
  return archive;
 }
 async function register({projectId,pageId,directory}){
  const project=await projectFor(projectId);
  if(pageId)service.pageFor(project,pageId);
  directory=await sourceDirectory(service,directory);
  const id=restyleId(['history',projectId,process.platform==='win32'?directory.toLowerCase():directory]);
  const scanned=await scan(project,{id,directory});
  return service.protectHistoryDuring(projectId,async()=>{
   if(!service.projects.has(projectId))await service.open(projectId,{onlyIfClosed:true});
   const current=service.current(projectId);
   const registrations=current.canvasSkillResults??[];
   const previous=registrations.find(item=>equalPath(item.directory,directory));
   const result=retainMissing(scanned,previous?.snapshot),record={id,directory,snapshot:result};
   const legacyManifestDigests={...previous?.legacyManifestDigests};
   for(const candidate of current.visualDrafts?.candidates??[]){
    const {skill}=candidate;
    if(!skill||skill.legacyEvidence||!equalPath(skill.materialsRoot,directory)||
     Object.hasOwn(legacyManifestDigests,skill.manifestPath))continue;
    const sha256=await restyles.legacyRegistrationDigest(current,candidate);
    legacyManifestDigests[skill.manifestPath]=sha256??null;
   }
   if(Object.keys(legacyManifestDigests).length)record.legacyManifestDigests=legacyManifestDigests;
   if(!result.entries.length)throw service.editError('指定目录未发现原 skill 清单、制作记录或约定目录中的交付文件。',404);
   if(current.canvasMaterialsDirectory===directory&&isDeepStrictEqual(record,previous))return result;
   await service.save(projectId,{canvasSkillResults:[...registrations.filter(item=>item!==previous),record],canvasMaterialsDirectory:directory},current.revision);
   return result;
  });
 }
 async function file({projectId,registrationId,fileId,sha256}){
  const project=await projectFor(projectId),record=project.canvasSkillResults?.find(item=>item.id===registrationId);
  if(!record)throw service.editError('该工程没有登记这个素材目录。',404);
  const snapshot=await state({projectId,registrationId});
  const asset=snapshot.entries.flatMap(entry=>[entry.source,entry.list,entry.originalList,entry.record,...entry.files,...(entry.evidence??[]),...entry.members.flatMap(member=>member.files)])
   .find(asset=>asset?.id===fileId&&asset.available);
  if(!asset||snapshot.unavailable)throw service.editError('原文件当前不可用，请核对原素材目录。',404);
  if(sha256!==asset.sha256)throw service.editError('文件摘要与已查看的记录不符，请刷新核对。',409);
  const bytes=await readSource(service,asset.path,asset.mime.startsWith('image/')?imageLimit:jsonLimit,record.directory);
  if(hash(bytes)!==asset.sha256)throw service.editError('原文件在读取时发生变化，请刷新核对。',409);
  return {bytes,mime:asset.mime};
 }
 async function link({projectId,pageId,registrationId,entryId,sourceVersionId,previewDigest}){
  const preview=previewDigest===undefined?undefined:'1';
  const archive=await state({projectId,registrationId,preview}),entry=archive.entries?.find(item=>item.id===entryId);
  if(archive.unavailable||!entry?.canLink)throw service.editError(entry?.skill==='change-ui-style'?
   entry.reason??'请恢复原图和正式稿的审核依据后核对。':'原源图、清单或制作证据待核对，当前无法打开组件观察。',409);
  if(preview){
   const matches=entry.targets.length?entry.targets.some(target=>target.pageId===pageId&&target.sourceVersionId===sourceVersionId):!pageId&&!sourceVersionId;
   if(!matches||previewDigest!==entry.previewDigest)throw service.editError('原成果或对应图版已变化，请重新核对原文件。',409);
  }
  const {directory}=archive,{source,originalList}=entry;
  let view=pageId?await observation.state({projectId,pageId}):null;
  let sourceVersion=view?.sources.find(item=>item.sha256===source.sha256&&(!sourceVersionId||item.id===sourceVersionId));
  if(sourceVersionId&&!sourceVersion)throw service.editError('所选界面或图版已变化，请重新核对原文件。',409);
  if(!sourceVersion){
   const name=basename(source.path),bytes=await readSource(service,source.path,imageLimit,directory);
   validateCanvasImageName(service,name);
   if(hash(bytes)!==source.sha256)throw service.editError('原图文件已变化，请先核对原文件。',409);
   const imported=await service.importCanvasImage(projectId,{operationId:restyleId(['history-source',entry.id,source.sha256]),name,sourcePath:source.path,bytes});
   pageId=imported.pageId;
   view=await observation.state({projectId,pageId});
   sourceVersion=view.sources.find(item=>item.sha256===source.sha256);
  }
  if(!sourceVersion)throw service.editError('未找到原图对应的具体图片版本。',409);
  const target={projectId,pageId,sourceVersionId:sourceVersion.id,sourceSha256:source.sha256,filePath:source.path};
  if(entry.skill==='change-ui-style')return restyles.registerHistorical({target,recordPath:entry.record.path,stem:entry.title,root:directory});
  const list=await observation.registerHistorical({...target,sourcePath:source.path,listPath:originalList.path,listSha256:originalList.sha256,
   listVersion:entry.listVersion,materialsRoot:directory});
  const production=await componentProduction.registerHistorical({target,list,outputDirectory:entry.directory,materialsRoot:directory,
   contractSha256:entry.contractSha256,verificationWorkflow:entry.verificationWorkflow});
  return {projectId,pageId,sourceVersionId:sourceVersion.id,revisionId:list.id,requestId:production.requestId};
 }
 return {register,state,file,link};
}
