import {createHash} from 'node:crypto';
import {lstat,mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {sourceDirectory,validId} from './canvas-sources.js';
import {writeArtDeliveryManifest,writeArtDeliveryPage} from './batch-workbench-art-delivery.js';
import {writeProgramDeliveryManifest,writeProgramDeliveryPage} from './batch-workbench-program-delivery.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const digest=value=>sha(JSON.stringify(value));
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const digestPattern=/^[a-f0-9]{64}$/;
const folder={art:'美术交付',program:'程序交付'};
const listIssue='该还原版本的五列组件清单待补齐。';
const excludedIssue='本次未选入。';
const scopeOf=({itemId,versionId,reviewDigest,confirmationId=null})=>({itemId,versionId,reviewDigest,confirmationId});
const pageOrigin=({originalLayout})=>originalLayout&&{batchId:originalLayout.batchId,itemId:originalLayout.itemId,
 versionId:originalLayout.versionId};

export function createProjectDelivery(service,restorations,restyle,{workbench,workbenchLayout,openDirectory}){
 const error=(message,status=409)=>service.editError(message,status);

 async function available(read){
  try{return await read();}
  catch(cause){if(!cause.status||cause.status>=500)throw cause;return null;}
 }

 async function reviewPage(id,{id:itemId,name,instances,canvasLayoutVersions,businessState=null}){
  const summary={itemId,name,businessState,versionId:null,reviewDigest:null,confirmationId:null,status:'unavailable',issues:[],artIssues:[]};
  if(!instances.length||!canvasLayoutVersions?.current||canvasLayoutVersions.current==='manual')
   return {...summary,issues:['尚未采用可编辑还原稿。']};
  const state=await available(()=>restorations.state(id,itemId));
  if(!state||state.needsSave)return {...summary,issues:['请先保存当前界面编辑。']};
  const versionId=state.currentVersionId,{confirmationId,reviewDigest}=state.adaptation;
  const evidence=await restorations.reviewForDelivery(id,itemId,{versionId,confirmationId});
  const {version,review}=evidence;
  const issues=[...state.dependencies,...version.missing.map(({name,reason})=>name+' · '+reason)];
  const source=version.source.sha256&&version.source.mime?{versionId:version.source.versionId,sha256:version.source.sha256}:null;
  if(!source)issues.push('此保存版没有可核对的定稿图。');
  if(!confirmationId)issues.push('当前保存版的还原与三画幅适配待确认。');
  const artIssues=await available(evidence.listBytes)?[]:[listIssue];
  return {...summary,versionId,reviewDigest,confirmationId,
   businessState:version.businessState??businessState,status:issues.length?'preview':'confirmed',issues,artIssues,
   source,originalLayout:pageOrigin(version)??null,viewports:review.viewports.map(({id,width,height})=>({id,width,height}))};
 }

 async function projectShares(project,pages,selected){
  const batches=new Map();
  function addPage(page,origin){
   const byItem=batches.get(origin.batchId)??new Map();
   const matching=byItem.get(origin.itemId)??[];
   byItem.set(origin.itemId,[...matching,{page,origin}]);batches.set(origin.batchId,byItem);
  }
  for(const page of pages)if(page.originalLayout)addPage(page,page.originalLayout);
  const generated=new Map(pages.filter(page=>!page.originalLayout&&page.source).map(page=>[page.itemId,page]));
  if(generated.size){
   for await(const {record} of workbench.registeredBatches()){
    if(record?.projectStyleSample?.projectId!==project.id||!record.visualProduction?.shares?.length)continue;
    for(const member of record.projectStyleSample.pages){
     const page=generated.get(member.pageId);
     if(!page||page.businessState!==member.businessState)continue;
     const candidate=project.visualDrafts?.candidates.find(item=>
      item.pageId===member.pageId&&item.id===page.source.versionId&&item.sha256===page.source.sha256);
     const origin=candidate?.screenReview;
     if(origin?.batchId!==record.id||origin.itemId!==member.itemId||origin.sourceSha256!==member.sourceSha256||
      origin.sourceVersionId!==member.sourceVersionId)continue;
     const adoptionIds=(record.resume?.entries??[]).filter(entry=>entry.kind==='visual'&&entry.itemId===member.itemId&&
      entry.artifact.sha256===page.source.sha256&&(origin.entryId===entry.id||
      origin.runId&&entry.adoption?.runId===origin.runId&&entry.adoption.callId===origin.callId)).map(entry=>entry.id);
     if(adoptionIds.length)addPage(page,{...origin,adoptionIds,sourceSha256:member.sourceSha256});
    }
   }
  }
  const shares=[];
  for(const [batchId,byItem] of batches){
   const historical=await available(()=>restyle.read(batchId));
   for(const share of historical?.shares??[]){
    let matched=false;
    const states=await Promise.all(share.states.map(async state=>{
     const {itemId,adoptionId,sha256,businessState,sourceSha256}=state;
     const candidates=byItem.get(itemId)??[];
     const exact=(await Promise.all(candidates.map(async ({page,origin})=>{
      if(page.source?.sha256!==sha256)return null;
      if(origin.adoptionIds)return origin.sourceSha256===sourceSha256&&origin.adoptionIds.includes(adoptionId)?page:null;
      if(page.source.versionId===adoptionId)return page;
      const {versionId}=origin;
      const saved=await available(()=>workbenchLayout.readEditableVersion(batchId,itemId,versionId));
      return saved?.version.source.versionId===adoptionId&&saved.version.source.sha256===sha256?page:null;
     }))).filter(Boolean);
     const included=selected?exact.filter(page=>selected.has(page.itemId)):[];
     const verified=included.length===1?included[0]:exact.length===1?exact[0]:null;
     const page=verified??(candidates.length===1&&candidates[0].page.originalLayout?candidates[0].page:null);
     if(!page)return state;
     matched=true;
     if(verified&&page.businessState===null)page.businessState=businessState;
     return {...state,itemId:page.itemId,originalItemId:itemId,...(verified&&page.source.versionId!==adoptionId?
      {adoptionId:page.source.versionId,originalAdoptionId:adoptionId}:{})};
    }));
    if(matched)shares.push({...share,states});
   }
  }
  return shares;
 }

 async function review(id){
  if(!validId(id))throw error('请选择当前工程。',400);
  const project=structuredClone(await service.readCanvasProject(id));
  const pages=[];
  for(const page of project.pages)pages.push(await reviewPage(id,page));
  const shares=await projectShares(project,pages);
  const plan={projectId:id,projectName:project.name,pages,shares};
  return {...plan,planDigest:digest(plan)};
 }

 async function resultAt(directory,deliveryId,projectId){
  const occupied=await lstat(directory).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
  if(!occupied)return null;
  if(!occupied.isDirectory()||occupied.isSymbolicLink())throw error('交付目录已被占用，请选择其他位置。');
  try{
   const receipt=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
   if(receipt.kind!=='layerscene-project-delivery'||receipt.deliveryId!==deliveryId||receipt.projectId!==projectId)
    throw error('交付目录已存在，请核对该目录的清单。');
   const packages={};
   for(const [key,name] of Object.entries(folder)){
    const path=join(directory,name),manifest=await readFile(join(path,'manifest.json'));
    if(sha(manifest)!==receipt[key]?.sha256)throw error('已有交付清单的摘要不符，请核对原交付目录。');
    packages[key]={...receipt[key],directory:path};
   }
   return {...receipt,directory,...packages};
  }catch(cause){
   if(cause.status)throw cause;
   throw error('已有交付目录的清单待核对，请检查目录或选择其他位置。');
  }
 }

 async function deliver(id,input){
  const {mode='all',planDigest,selected}=input;
  if(!validId(id)||!['all','partial'].includes(mode)||!digestPattern.test(planDigest)||
   !Array.isArray(selected)||!selected.length||selected.some(page=>!validId(page?.itemId))||
   new Set(selected.map(page=>page.itemId)).size!==selected.length)
   throw error('请核对本次交付的范围和版次。',400);
  const parent=await sourceDirectory(service,input.directory),selectedIds=selected.map(page=>page.itemId).sort();
  const deliveryId=digest([id,mode,planDigest,selectedIds]).slice(0,32);
  const directory=join(parent,'叠境工程交付-'+deliveryId);
  return service.candidateOperation(id,async()=>{
   const project=await service.readCanvasProject(id);
   const prior=await resultAt(directory,deliveryId,id);
   if(prior)return prior;
   const plan=await review(id);
   if(plan.planDigest!==planDigest)throw error('工程的页面或确认版次已变化，请重新核对交付范围。');
   const blocked=plan.pages.filter(page=>page.status!=='confirmed'||page.artIssues.length);
   if(mode==='all'&&blocked.length)throw error('整批交付等待以下页面齐备：'+
    blocked.map(page=>'「'+page.name+'」'+[...page.issues,...page.artIssues].join('；')).join('；'));
   const submitted=new Map(selected.map(value=>[value.itemId,value]));
   const included=plan.pages.filter(page=>submitted.has(page.itemId));
   if(included.length!==selected.length||mode==='all'&&included.length!==plan.pages.length||
    included.some(page=>page.status==='unavailable'||digest(scopeOf(page))!==digest(scopeOf(submitted.get(page.itemId)))))
    throw error('页面范围或保存版次已变化，请重新核对交付范围。');
   const excluded=plan.pages.filter(page=>!submitted.has(page.itemId)).map(page=>({...page,
    issues:page.issues.length||page.artIssues.length?[...page.issues,...page.artIssues]:[excludedIssue]}));
   const artMode=included.every(page=>page.status!=='confirmed'||page.artIssues.length)?'draft':mode;
   let staging;
   try{
    staging=await mkdtemp(join(parent,'.pending-project-delivery-'));
    const artPath=join(staging,folder.art),programPath=join(staging,folder.program),artPages=[],writtenPages=[];
    await mkdir(artPath);await mkdir(programPath);
    for(const [index,page] of included.entries()){
     const {itemId,versionId,reviewDigest,confirmationId}=page,{fonts,previews}=submitted.get(itemId);
     if(!confirmationId&&!Array.isArray(previews))throw error('请提交本次联调预览的实际合成。',400);
     const evidence=await restorations.reviewForDelivery(id,itemId,{versionId,confirmationId,previews});
     const {version,review,previewBytes}=evidence;
     if(review.reviewDigest!==reviewDigest)throw error('适配确认已变化，请重新核对交付。');
     const original=page.source&&await evidence.sourceBytes();
     const list=page.artIssues.length?null:await evidence.listBytes();
     const assets=new Map();
     const snapshot={version,layout:version.layout,assets:version.assets,source:version.source};
     const readers={snapshot,sourceBytes:async()=>original,listBytes:async()=>list,
      assetBytes:asset=>{
       if(!assets.has(asset.versionId))assets.set(asset.versionId,evidence.assetBytes(asset));
       return assets.get(asset.versionId);
      }};
     const design=review.previews.find(view=>view.viewportId==='design');
     const preview=await previewBytes(design);
     const draft=page.status!=='confirmed'||page.artIssues.length>0;
     const confirmation=confirmationId?{id:confirmationId,versionId,reviewDigest,actor:review.actor,confirmedAt:review.confirmedAt}:null;
     artPages.push(await writeArtDeliveryPage(service,artPath,{...page,status:draft?'draft':'confirmed',
      issues:[...page.issues,...page.artIssues],confirmation},index,{png:preview.toString('base64'),fonts},
     {...readers,snapshot:{...snapshot,version:{...version,list:list?version.list:null}},batchId:id,mode:artMode,draft}));
     const {artIssues,viewports,source,...programPage}=page;
     writtenPages.push(await writeProgramDeliveryPage(service,programPath,programPage,index,
      {...readers,review,readPreview:view=>view===design?preview:previewBytes(view)}));
    }
    const common={deliveryId,batchId:id,batchName:plan.projectName,projectId:id,planDigest,excluded};
    await writeArtDeliveryManifest(artPath,{...common,mode:artMode,pages:artPages});
    const shares=await projectShares(project,plan.pages,submitted);
    await writeProgramDeliveryManifest(programPath,{...common,mode,writtenPages,shares});
    const manifests={};
    for(const [key,name] of Object.entries(folder))manifests[key]={path:name+'/manifest.json',
     sha256:sha(await readFile(join(staging,name,'manifest.json')))};
    const receipt={schemaVersion:1,kind:'layerscene-project-delivery',projectId:id,deliveryId,planDigest,mode,
     pages:included.map(scopeOf),...manifests};
    await writeFile(join(staging,'manifest.json'),json(receipt),{flag:'wx'});
    if((await review(id)).planDigest!==planDigest)throw error('交付期间的页面或确认版次已变化，请重新核对。');
    const published=await resultAt(directory,deliveryId,id);
    if(published)return published;
    await rename(staging,directory);
    return await resultAt(directory,deliveryId,id);
   }catch(cause){
    if(cause.status)throw cause;
    if(['EEXIST','ENOTEMPTY','EPERM'].includes(cause.code)){
     const existing=await resultAt(directory,deliveryId,id);
     if(existing)return existing;
    }
    throw error(`写入工程双交付失败（${cause.code??'文件操作异常'}），请核对目录与磁盘空间。`,500);
   }finally{
    if(staging)await rm(staging,{recursive:true,force:true}).catch(()=>{});
   }
  });
 }

 async function open(id,{directory,deliveryId,package:kind}){
  if(!validId(id)||typeof deliveryId!=='string'||!/^[a-f0-9]{32}$/.test(deliveryId)||!Object.hasOwn(folder,kind))
   throw error('请选择已生成的交付。',400);
  await service.readCanvasProject(id);
  const parent=await sourceDirectory(service,directory);
  const result=await resultAt(join(parent,'叠境工程交付-'+deliveryId),deliveryId,id);
  if(!result)throw error('此交付目录已移动，请在原位置核对。',404);
  try{await openDirectory(result[kind].directory);}
  catch{throw error('无法打开交付目录，请检查本机文件管理器及目录权限后重试。',500);}
  return {directory:result[kind].directory};
 }

 return {review,deliver,open};
}
