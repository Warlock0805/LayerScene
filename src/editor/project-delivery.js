import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdir,mkdtemp,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readSource,sourceDirectory,validId} from './canvas-sources.js';
import {writeArtDeliveryManifest,writeArtDeliveryPage} from './batch-workbench-art-delivery.js';
import {writeProgramDeliveryManifest,writeProgramDeliveryPage} from './batch-workbench-program-delivery.js';
import {archivedProjectDeliveryReceipts} from './portable-project.js';
import {imageVersionAdoption} from './image-version-layered.js';
import {deliveryDigestPattern as digestPattern,deliveryFolders as folder,deliveryIdPattern as deliveryPattern,
 deliveryReceiptRoot,projectDeliveryId,validProjectDeliveryRecord} from './project-delivery-record.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const digest=value=>sha(JSON.stringify(value));
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');

const listIssue='该还原版本的五列组件清单待补齐。';
const excludedIssue='本次未选入。';
const isFormal=page=>page.status==='confirmed'&&!page.artIssues.length;
const scopeOf=({itemId,versionId,reviewDigest,confirmationId=null})=>({itemId,versionId,reviewDigest,confirmationId});
const pageOrigin=({originalLayout})=>originalLayout&&{batchId:originalLayout.batchId,itemId:originalLayout.itemId,
 versionId:originalLayout.versionId};

export function createProjectDelivery(service,restorations,restyle,{workbench,workbenchLayout,openDirectory}){
 const error=(message,status=409)=>service.editError(message,status);

 async function available(read){
  try{return await read();}
  catch(cause){if(!cause.status||cause.status>=500)throw cause;return null;}
 }

 async function reviewPage(id,page){
  const {id:itemId,name,instances,canvasLayoutVersions,businessState=null}=page;
  const adoption=imageVersionAdoption(page);
  const summary={itemId,name,businessState,versionId:adoption?.versionId??null,reviewDigest:null,confirmationId:null,
   status:'unavailable',issues:[],artIssues:[],...(adoption?{adoptedName:adoption.name}:{})};
  if(adoption&&adoption.kind!=='layered')
   return {...summary,issues:['已采用整图。请生成分层还原稿并明确采用。']};
  if(!adoption&&(!instances.length||!canvasLayoutVersions?.current||canvasLayoutVersions.current==='manual'))
   return {...summary,issues:['尚未采用可编辑还原稿。']};
  const state=await available(()=>restorations.state(id,itemId));
  if(!state||state.needsSave)return {...summary,issues:['请先保存当前界面编辑。']};
  const versionId=state.currentVersionId,{confirmationId,reviewDigest}=state.adaptation;
  const evidence=await restorations.reviewForDelivery(id,itemId,{versionId,confirmationId});
  const {version,review}=evidence;
  const issues=[...state.dependencies,...version.missing.map(({name,reason})=>name+' · '+reason)];
  const source=version.source.sha256&&version.source.mime?{versionId:version.source.versionId,sha256:version.source.sha256}:null;
  if(!source||adoption&&!await available(evidence.sourceBytes))issues.push('此保存版没有可核对的定稿图。');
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

 async function page(id,pageId){
  if(![id,pageId].every(validId))throw error('请选择当前工程界面。',400);
  const project=await service.readCanvasProject(id);
  return reviewPage(id,service.pageFor(project,pageId));
 }

 const receiptRoot=id=>join(service.directory(id),deliveryReceiptRoot);
 const receiptPath=(id,deliveryId)=>join(receiptRoot(id),deliveryId+'.json');
 async function storedReceipt(id,deliveryId){
  try{
   const record=JSON.parse(await readFile(receiptPath(id,deliveryId),'utf8'));
   if(!validProjectDeliveryRecord(record,deliveryId,id))throw error('交付回执的原工程、版次或清单摘要无效。');
   return record;
  }catch(cause){if(cause.code!=='ENOENT')throw cause;return null;}
 }
 async function remember(result){
  const {projectId,deliveryId}=result;
  const path=receiptPath(projectId,deliveryId);
  await mkdir(receiptRoot(projectId),{recursive:true});
  const existing=await storedReceipt(projectId,deliveryId);
  if(existing)return;
  const temporary=path+'.'+randomUUID()+'.tmp';
  try{await writeFile(temporary,json(result),{flag:'wx'});await rename(temporary,path);}
  finally{await rm(temporary,{force:true});}
 }

 async function resultAt(directory,deliveryId,projectId,{details=false}={}){
  const occupied=await lstat(directory).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
  if(!occupied)return null;
  if(!occupied.isDirectory()||occupied.isSymbolicLink())throw error('交付目录已被占用，请选择其他位置。');
  try{
   const receipt=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
   if(receipt.kind!=='layerscene-project-delivery'||receipt.deliveryId!==deliveryId||receipt.projectId!==projectId)
    throw error('交付目录已存在，请核对该目录的清单。');
   const packages={},manifests={};
   for(const [key,name] of Object.entries(folder)){
    const path=join(directory,name),manifest=await readFile(join(path,'manifest.json'));
    if(sha(manifest)!==receipt[key]?.sha256)throw error('已有交付清单的摘要不符，请核对原交付目录。');
    packages[key]={...receipt[key],directory:path};
    manifests[key]=JSON.parse(manifest);
    if(manifests[key].deliveryId!==deliveryId||manifests[key].projectId!==projectId)
     throw error('两份包的版次与总交付清单不一致，请核对原交付目录。');
   }
   const {art,program}=manifests;
   const formal=receipt.pages.length>0&&art.pages.length===receipt.pages.length&&program.pages.length===receipt.pages.length&&
    receipt.pages.every(scope=>{
    const a=art.pages.find(value=>value.itemId===scope.itemId),p=program.pages.find(value=>value.itemId===scope.itemId);
    return a?.status==='confirmed'&&a.versionId===scope.versionId&&!!scope.confirmationId&&
     a.confirmation?.id===scope.confirmationId&&a.confirmation.reviewDigest===scope.reviewDigest&&
     p?.status==='confirmed'&&digest(scopeOf(p))===digest(scopeOf(scope));
   });
   if(details){
    packages.program.files=program.files;
    packages.art.files=[...art.files];
    for(const entry of art.pages){
     const manifestPath=entry.manifest.path;
     const bytes=await readSource(service,join(packages.art.directory,manifestPath),8*1024*1024,packages.art.directory);
     if(sha(bytes)!==entry.manifest.sha256)throw error('美术页清单的摘要不符，请核对原交付目录。');
     packages.art.files.push(entry.manifest,...JSON.parse(bytes).files.map(file=>({...file,path:entry.directory+'/'+file.path})));
    }
   }
   return {...receipt,directory,...packages,formal,createdAt:program.createdAt,excluded:program.excluded,
    pageNames:Object.fromEntries(program.pages.map(page=>[page.itemId,page.name])),availability:'available'};
  }catch(cause){
   if(cause.status)throw cause;
   throw error('已有交付目录的清单待核对，请检查目录或选择其他位置。');
  }
 }

 async function readReceipt(id,deliveryId,{details=false}={}){
  if(!validId(id)||!deliveryPattern.test(deliveryId))throw error('请选择已生成的交付。',400);
  const project=await service.readCanvasProject(id);
  const saved=await storedReceipt(id,deliveryId);
  if(!saved){
   const [archived]=await archivedProjectDeliveryReceipts(service,project,deliveryId);
   if(archived)return archived;
   throw error('此工程没有指定的交付回执。',404);
  }
  try{
   const result=await resultAt(saved.directory,deliveryId,id,{details});
   if(result&&Object.keys(folder).every(key=>result[key].sha256===saved[key].sha256))return result;
   if(result)throw error('交付清单摘要已变化，请核对原交付目录。');
   return {...saved,availability:'moved',issue:'交付目录已移动，请核对原目录。'};
  }catch(cause){
   if(!cause.status||cause.status>=500)throw cause;
   return {...saved,availability:'needs-review',issue:cause.message};
  }
 }

 async function receipts(id,pageId,{summaryOnly=false}={}){
  if(!validId(id)||pageId&&!validId(pageId))throw error('请选择当前工程界面。',400);
  const project=await service.readCanvasProject(id);
  const entries=await readdir(receiptRoot(id)).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return [];});
  const records=new Map();
  for(const name of entries){
   const deliveryId=name.slice(0,-5);
   if(!name.endsWith('.json')||!deliveryPattern.test(deliveryId))continue;
   const record=await storedReceipt(id,deliveryId);
   if(record&&(!pageId||record.pages.some(page=>page.itemId===pageId)))
    records.set(deliveryId,summaryOnly?record:await readReceipt(id,deliveryId));
  }
  for(const record of await archivedProjectDeliveryReceipts(service,project))
   if(!records.has(record.deliveryId)&&(!pageId||record.pages.some(page=>page.itemId===pageId)))
    records.set(record.deliveryId,record);
  return {receipts:[...records.values()].sort((a,b)=>b.createdAt.localeCompare(a.createdAt))};
 }

 function deliveryScope(id,{mode='all',planDigest,selected}){
  if(!validId(id)||!['all','partial'].includes(mode)||typeof planDigest!=='string'||!digestPattern.test(planDigest)||
   !Array.isArray(selected)||!selected.length||selected.some(page=>!validId(page?.itemId))||
   new Set(selected.map(page=>page.itemId)).size!==selected.length)
   throw error('请核对本次交付的范围和版次。',400);
  return {mode,planDigest,selected:selected.map(scopeOf),
   deliveryId:projectDeliveryId(id,mode,planDigest,selected.map(page=>page.itemId))};
 }
 async function scope(id,input){
  const checked=deliveryScope(id,input);
  await service.readCanvasProject(id);
  return checked;
 }
 async function deliver(id,input){
  const {mode,planDigest,deliveryId}=deliveryScope(id,input),{selected,formalOnly=false}=input;
  return service.candidateOperation(id,async()=>{
   const project=await service.readCanvasProject(id);
   const saved=await storedReceipt(id,deliveryId);
   const parent=saved?null:await sourceDirectory(service,input.directory);
   const directory=saved?.directory??join(parent,'叠境工程交付-'+deliveryId);
   const prior=await resultAt(directory,deliveryId,id);
   if(prior){
    if(formalOnly&&!prior.formal)throw error('此回执对应联调预览，请先完成所选页面的待处理项。');
    if(prior.pages.some(page=>digest(scopeOf(page))!==digest(scopeOf(selected.find(item=>item.itemId===page.itemId)??{}))))
     throw error('所选页面与原交付回执的保存版次不一致。');
    if(saved&&Object.keys(folder).some(key=>prior[key].sha256!==saved[key].sha256))
     throw error('交付清单摘要已变化，请核对原交付目录。');
    await remember(prior);
    return prior;
   }
   if(saved)throw error('本次交付目录已移动，请沿原回执核对交付位置。');
   const plan=await review(id);
   if(plan.planDigest!==planDigest)throw error('工程的页面或确认版次已变化，请重新核对交付范围。');
   const blocked=plan.pages.filter(page=>!isFormal(page));
   if(mode==='all'&&blocked.length)throw error('整批交付等待以下页面齐备：'+
    blocked.map(page=>'「'+page.name+'」'+[...page.issues,...page.artIssues].join('；')).join('；'));
   const submitted=new Map(selected.map(value=>[value.itemId,value]));
   const included=plan.pages.filter(page=>submitted.has(page.itemId));
   if(included.length!==selected.length||mode==='all'&&included.length!==plan.pages.length||
    included.some(page=>page.status==='unavailable'||digest(scopeOf(page))!==digest(scopeOf(submitted.get(page.itemId)))))
    throw error('页面范围或保存版次已变化，请重新核对交付范围。');
   if(formalOnly&&included.some(page=>blocked.includes(page)))
    throw error('所选正式交付范围仍有待处理项，请核对所选页面。');
   const excluded=plan.pages.filter(page=>!submitted.has(page.itemId)).map(page=>({...page,
    issues:page.issues.length||page.artIssues.length?[...page.issues,...page.artIssues]:[excludedIssue]}));
   const artMode=included.every(page=>page.status!=='confirmed'||page.artIssues.length)?'draft':mode;
   let staging;
   try{
    staging=await mkdtemp(join(parent,'.pending-project-delivery-'));
    const artPath=join(staging,folder.art),programPath=join(staging,folder.program),artPages=[],writtenPages=[];
    await mkdir(artPath);await mkdir(programPath);
    for(const [index,page] of included.entries()){
     const {itemId,versionId,reviewDigest,confirmationId}=page,{fonts:submittedFonts,previews}=submitted.get(itemId);
     if(!confirmationId&&!Array.isArray(previews))throw error('请提交本次联调预览的实际合成。',400);
     const evidence=await restorations.reviewForDelivery(id,itemId,{versionId,confirmationId,previews});
     const {version,review,previewBytes}=evidence;
     if(review.reviewDigest!==reviewDigest)throw error('适配确认已变化，请重新核对交付。');
     const fonts=submittedFonts===undefined?review.fonts??(!version.layout.layers.some(layer=>layer.type==='text')?[]:null):submittedFonts;
     if(formalOnly&&fonts===null)throw error('「'+page.name+'」的当前确认版缺少字体观察，请从原画布核对字体或接续原交付回执。');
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
    if(!published)await rename(staging,directory);
    const result=published??await resultAt(directory,deliveryId,id);
    await remember(result);
    return result;
   }catch(cause){
    if(cause.status)throw cause;
    if(['EEXIST','ENOTEMPTY','EPERM'].includes(cause.code)){
     const existing=await resultAt(directory,deliveryId,id);
     if(existing){await remember(existing);return existing;}
    }
    throw error(`写入工程双交付失败（${cause.code??'文件操作异常'}），请核对目录与磁盘空间。`,500);
   }finally{
    if(staging)await rm(staging,{recursive:true,force:true}).catch(()=>{});
   }
  });
 }

 async function open(id,{directory,deliveryId,package:kind}){
  if(!validId(id)||!deliveryPattern.test(deliveryId)||!(kind==='directory'||Object.hasOwn(folder,kind)))
   throw error('请选择已生成的交付。',400);
  await service.readCanvasProject(id);
  let result;
  if(directory===undefined)result=await readReceipt(id,deliveryId);
  else{
   const parent=await sourceDirectory(service,directory);
   result=await resultAt(join(parent,'叠境工程交付-'+deliveryId),deliveryId,id);
  }
  if(!result)throw error('此交付目录已移动，请在原位置核对。',404);
  if(result.availability!=='available')throw error(result.issue);
  const target=kind==='directory'?result.directory:result[kind].directory;
  try{await openDirectory(target);}
  catch{throw error('无法打开交付目录，请检查本机文件管理器及目录权限后重试。',500);}
  return {directory:target};
 }

 return {review,page,scope,deliver,open,receipts,readReceipt};
}
