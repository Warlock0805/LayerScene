import {currentImageAdoption} from './page-state.js';
import {sharedBoardObservations,sharedWriter,verifySharedFile} from './shared-project.js';
import {projectFolder} from './project-delivery-record.js';
import {listIdentity} from './component-list-evidence.js';
import {artOutput,deliveryEntries,deliveryTarget,hasDeliveryFiles,publishDelivery,reissueTarget} from './delivery-target.js';
import {deliveryLayerDecision,comparisonOrigin} from './layer-review.js';
import {creativeRecords} from './creative-records.js';
import {creativeFamilies,popupEvidence} from './delivery-families.js';
import {deliveryNames,programTextureSizes,interfaceFolders,interfaceOriginals} from './delivery-resources.js';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdir,mkdtemp,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {localPath,readSource,validId} from './canvas-sources.js';
import {writeArtDeliveryManifest,writeArtDeliveryPage} from './batch-workbench-art-delivery.js';
import {programGuideVersion,writeProgramDeliveryManifest,writeProgramDeliveryPage} from './batch-workbench-program-delivery.js';
import {archivedProjectDeliveryReceipts} from './portable-project.js';
import {imageVersionAdoption} from './image-version-layered.js';
import {readLayeredComparison,comparisonEvidence} from './delivery-comparison.js';
import {deliveryDigestPattern as digestPattern,deliveryFolders as folder,deliveryIdPattern as deliveryPattern,
 deliveryReceiptRoot,projectDeliveryId,receiptDeliveryId,readProjectDeliveryRecord} from './project-delivery-record.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const digest=value=>sha(JSON.stringify(value));
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');

const listIssue='该还原版本的五列组件清单待补齐。';
const excludedIssue='本次未选入。';
const isFormal=page=>page.status==='confirmed'&&!page.artIssues.length;
const scopeOf=({itemId,versionId,reviewDigest,confirmationId=null})=>({itemId,versionId,reviewDigest,confirmationId});
// 0.1.31 的正式双包摘要只包含分层交付依据。仅用该格式核对已有的原回执。
function priorDoubleDigest({planDigest,suggestedDirectory,...plan}){
 const pages=plan.pages.map(({wholeVersionId,wholeSha256,wholeComponents,wholeObservationDigest,...page})=>page);
 return digest({...plan,pages});
}
const pageOrigin=({originalLayout})=>originalLayout&&{batchId:originalLayout.batchId,itemId:originalLayout.itemId,
 versionId:originalLayout.versionId};

export function createProjectDelivery(service,restorations,restyle,{observations,components,workbench,workbenchLayout,openDirectory}){
 const error=(message,status=409)=>service.editError(message,status);

 async function available(read){
  try{return await read();}
  catch(cause){if(!cause.status||cause.status>=500)throw cause;return null;}
 }

 async function reviewPage(id,page,names,project,records){
  const {id:itemId,name,instances,canvasLayoutVersions,businessState=null}=page;
  const adoption=imageVersionAdoption(page),whole=currentImageAdoption(page,false);
  const summary={itemId,name,businessState,...(whole?{wholeVersionId:whole.versionId,wholeSha256:whole.componentSource?.sha256}:{}),versionId:adoption?.versionId??null,reviewDigest:null,confirmationId:null,
   status:'unavailable',issues:[],artIssues:[],...(adoption?{adoptedName:adoption.name}:{})};
  const legacyLayout=instances.length&&canvasLayoutVersions?.current&&canvasLayoutVersions.current!=='manual';
  if(adoption?.kind!=='layered'&&!legacyLayout)
   return {...summary,issues:[adoption?'已采用整图。请生成分层还原稿并明确采用。':'尚未采用可编辑还原稿。']};
  const state=await available(()=>restorations.state(id,itemId));
  if(!state||state.needsSave)return {...summary,issues:['请先保存当前界面编辑。']};
  const versionId=state.currentVersionId,{confirmationId,reviewDigest}=state.adaptation;
  const evidence=await restorations.reviewForDelivery(id,itemId,{versionId,confirmationId});
  const {version,review}=evidence;
  for(const asset of version.assets)names?.name(asset);
  const issues=[...state.dependencies,...version.missing.map(({name,reason})=>name+' · '+reason)];
  const source=version.source.sha256&&version.source.mime?{versionId:version.source.versionId,sha256:version.source.sha256}:null;
  if(!source||adoption&&!await available(evidence.sourceBytes))issues.push('此保存版没有可核对的定稿图。');
  if(!confirmationId)issues.push('当前保存版的还原与三画幅适配待确认。');
  const artIssues=await available(evidence.listBytes)?[]:[listIssue];
  const graph=page.imageVersionCanvas;
  const node=graph?.nodes?.find(n=>n.versionId===versionId||n.id===adoption?.nodeId&&adoption.versionId===versionId);
  const origin=comparisonOrigin(page,node);
  const priorLayer=origin&&await comparisonEvidence(service,{projectId:id,pageId:itemId,...origin});
  const decision=deliveryLayerDecision(page,versionId,records);
  if(decision?.decision==='repair')issues.push('当前分层稿已标记需要返修。');
  if(decision?.decision==='hold')issues.push('当前分层稿审核暂未处理。');
  const popup=source&&popupEvidence(project,{itemId,source},records);
  const componentSource=version.list&&listIdentity({...version.list,id:version.list.id??version.listEntryId});
  if(whole&&source){
   const revision=project.canvasComponentLists?.findLast(item=>item.pageId===itemId&&
    item.sourceVersionId===whole.versionId&&item.sourceSha256===summary.wholeSha256);
   if(revision){
    const target={projectId:id,pageId:itemId,sourceVersionId:whole.versionId,componentRevision:revision.id};
    const selection=await available(()=>components.sharedSelection(target));
    const independent=whole.versionId!==source.versionId||!componentSource||revision.id!==componentSource.listId||
     revision.listSha256!==componentSource.listSha256||componentSource.observationVersion!=null&&
     componentSource.observationVersion!==(revision.observationVersion??0);
    if(independent||selection?.changedSince(version))
     summary.wholeComponents={revisionId:revision.id,digest:selection?.digest??null};
   }
  }
  const board=sharedBoardObservations(project,summary,version);
  if(board)summary.wholeObservationDigest=digest(board);
  return {...summary,versionId,reviewDigest,confirmationId,
   ...(componentSource?{componentSource}:{}),...(priorLayer?{priorLayer}:{}),...(decision?{visualReview:decision}:{}),...(popup?{popupEvidence:popup}:{}),
   businessState:version.businessState??businessState,status:issues.length?'preview':'confirmed',issues,artIssues,
   source,originalLayout:pageOrigin(version)??null,viewports:review.viewports.map(({id,width,height})=>({id,width,height}))};
 }

 async function projectShares(project,pages,records,selected){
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
  return [...shares,...await creativeFamilies(service,project,pages,records)];
 }

 async function review(id){
  if(!validId(id))throw error('请选择当前工程。',400);
  const project=structuredClone(await service.readCanvasProject(id));
  const records=await creativeRecords(service).all(project.id);
  return buildPlan(project,records);
 }

 async function buildPlan(project,records){
  const {id}=project;
  let suggestedDirectory,latestAt;
  for(const name of await receiptNames(id)){
   const saved=await available(()=>storedReceipt(id,name.slice(0,-5)));
   const output=artOutput(saved?.directory);
   if(output&&(!latestAt||latestAt<saved.createdAt)){suggestedDirectory=output;latestAt=saved.createdAt;}
  }
  let seed=await readFile(join(receiptRoot(id),'component-names.json'),'utf8')
   .then(JSON.parse).catch(e=>{if(e.code!=='ENOENT')throw e;return [];});
  // 从隔离副本交付后，原工程首次重开沿用同工程的已发布名称表。
  if(!seed.length&&suggestedDirectory){
   const receipt=await readSource(service,join(suggestedDirectory,'manifest.json'),8*1024*1024,suggestedDirectory)
    .then(bytes=>JSON.parse(bytes)).catch(()=>null);
   if(receipt?.projectId===id&&receipt.kind==='layerscene-project-delivery'&&Array.isArray(receipt.catalog)&&
      receipt.catalog.every(a=>validId(a?.componentId)&&typeof a.englishName==='string')&&digest(receipt.catalog)===receipt.catalogDigest)
    seed=receipt.catalog;
  }
  const names=deliveryNames(seed),pages=[];
  for(const page of project.pages)pages.push(await reviewPage(id,page,names,project,records));
  const shares=await projectShares(project,pages,records),catalog=names.entries();
  const plan={catalog,deliveryProfile:5,projectId:id,projectName:project.name,pages,shares,componentSizing:'design',programGuideVersion};
  return {...plan,planDigest:digest(plan),suggestedDirectory};
 }

 async function page(id,pageId){
  if(![id,pageId].every(validId))throw error('请选择当前工程界面。',400);
  const project=await service.readCanvasProject(id);
  return reviewPage(id,service.pageFor(project,pageId),null,project,await creativeRecords(service).all(project.id));
 }

 const receiptRoot=id=>join(service.directory(id),deliveryReceiptRoot);
 const receiptPath=(id,deliveryId)=>join(receiptRoot(id),deliveryId+'.json');
 const storedReceipt=(id,deliveryId)=>readProjectDeliveryRecord(service,id,deliveryId);
 async function remember(result,previous){
  const {projectId,deliveryId}=result;
  const path=receiptPath(projectId,deliveryId);
  await mkdir(receiptRoot(projectId),{recursive:true});
  const existing=await storedReceipt(projectId,deliveryId);
  if(previous){
   if(!existing||digest(existing)!==digest(previous))throw error('交付回执已变化，请重新核对原工程。');
   await writeFile(path+'.'+randomUUID()+'.bak',json(existing),{flag:'wx'});
  }else if(existing)return;
  if(result.catalog?.length&&digest(result.catalog)===result.catalogDigest){
   const index=join(receiptRoot(projectId),'component-names.json'),temp=index+'.'+randomUUID()+'.tmp';
   try{await writeFile(temp,json(result.catalog),{flag:'wx'});await rename(temp,index);}
   finally{await rm(temp,{force:true});}
  }
  const temporary=path+'.'+randomUUID()+'.tmp';
  try{await writeFile(temporary,json(result),{flag:'wx'});await rename(temporary,path);}
  finally{await rm(temporary,{force:true});}
 }

 async function verifyFile(root,file,label,page){
  const location=label+(page?'「'+page.name+'」':'')+' · '+file.path;
  const fail=reason=>{throw error(location+' '+reason+'。请恢复原交付文件后重新核对回执。');};
  if(!digestPattern.test(file.sha256)||file.path.split('/').some(part=>!part||part==='.'||part==='..'||/[\\:\x00-\x1f]/.test(part)))
   fail('清单路径或摘要缺失');
  const path=join(root,file.path);
  const info=await lstat(path).catch(cause=>fail(cause.code==='ENOENT'?'文件缺失':'文件不可读'));
  if(!info.isFile()||info.isSymbolicLink())fail('文件类型不符');
  if(file.bytes!==undefined&&info.size!==file.bytes)fail('文件大小已变化');
  let bytes;
  try{bytes=await readSource(service,path,file.bytes??8*1024*1024,root);}
  catch{fail('文件不可读或大小已变化');}
  if(sha(bytes)!==file.sha256)fail('文件内容摘要不符');
  return bytes;
 }

 async function resultAt(directory,deliveryId,projectId,{details=false,saved}={}){
  const names=await deliveryEntries(service,directory);
  if(!names||!hasDeliveryFiles(names))return null;
  if(!names.includes('manifest.json'))
   throw error('交付总清单缺失，目录中仍有交付文件。请恢复原清单，或将原交付文件完整移走后重新导出。');
  try{
   const receipt=JSON.parse(await readSource(service,join(directory,'manifest.json'),8*1024*1024,directory));
   if(receipt.kind!=='layerscene-project-delivery'||receipt.deliveryId!==deliveryId||receipt.projectId!==projectId)
    throw error('交付目录已存在，请核对该目录的清单。');
   const ids=receipt.pages.map(page=>page.itemId);
   if(!ids.length||new Set(ids).size!==ids.length||receiptDeliveryId(receipt,ids)!==deliveryId)
    throw error('总清单与原交付范围不符，请核对原交付目录。');
   if(saved){
    for(const page of saved.pages){
     const actual=receipt.pages.find(value=>value.itemId===page.itemId);
     if(!actual||digest(scopeOf(actual))!==digest(scopeOf(page)))
      throw error('「'+(saved.pageNames[page.itemId]??page.itemId)+'」总清单版次或适配确认与原回执不符，请核对原交付目录。');
    }
   }
   const packages={},manifests={};
   for(const [key,name] of Object.entries(folder)){
    const path=join(directory,name),entry=receipt[key];
    if(entry?.path!==name+'/manifest.json'||saved&&saved[key].sha256!==entry.sha256)
     throw error(name+'清单与原回执不符，请核对原交付目录。');
    const manifest=await verifyFile(directory,entry,name+'包');
    packages[key]={...receipt[key],directory:path};
    manifests[key]=JSON.parse(manifest);
    if(manifests[key].deliveryId!==deliveryId||manifests[key].projectId!==projectId||
     manifests[key].planDigest!==receipt.planDigest||manifests[key].kind!=='layerscene-'+key+'-delivery'||
     manifests[key].pages.length!==ids.length)
     throw error('两份包的版次与总交付清单不一致，请核对原交付目录。');
   }
   if(receipt.shared){
    const entry=receipt.shared;
    if(entry.path!==projectFolder+'/manifest.json'||saved&&saved.shared?.sha256!==entry.sha256)
     throw error('叠境工程清单与原回执不符。');
    const index=JSON.parse(await verifyFile(directory,entry,'叠境工程'));
    if(index.kind!=='layerscene-shared-delivery'||index.deliveryId!==deliveryId||index.projectId!==projectId||
     index.planDigest!==receipt.planDigest||digest(index.pages)!==digest(receipt.pages)||index.files.length!==1)
     throw error('叠境工程与本次交付范围不符。');
    const path=join(directory,projectFolder);
    await verifySharedFile(service,path,index.files[0]);
    packages.shared={...entry,directory:path,...(details?{files:index.files}:{})};
   }
   const {art,program}=manifests;
   const inventory=new Map(program.files.map(file=>[file.path,file]));
   if(program.programGuideVersion!==receipt.programGuideVersion||
    program.programGuideVersion&&(program.guide!=='还原说明.md'||!inventory.has(program.guide)))
    throw error('程序包的还原说明缺失或版本不一致，请核对原交付目录。');
   for(const scope of receipt.pages){
    const a=art.pages.find(value=>value.itemId===scope.itemId),p=program.pages.find(value=>value.itemId===scope.itemId);
    if(!a||!p||a.versionId!==scope.versionId||digest(scopeOf(p))!==digest(scopeOf(scope))||
     (a.confirmation?.id??null)!==scope.confirmationId||a.confirmation&&a.confirmation.reviewDigest!==scope.reviewDigest)
     throw error('「'+(a?.name??p?.name??scope.itemId)+'」双包版次或适配确认不符，请核对原交付目录。');
    for(const descriptor of [p.layout,p.adaptation])
     if(!descriptor?.sha256||inventory.get(descriptor.path)?.sha256!==descriptor.sha256)
      throw error('程序包「'+p.name+'」缺少布局或适配清单依据，请核对原交付目录。');
   }
   for(const file of program.files){
    const page=program.pages.find(value=>file.path.startsWith(value.directory+'/'));
    const bytes=await verifyFile(packages.program.directory,file,'程序包',page);
    if(page&&file.path===page.adaptation.path){
     const {previews,viewports,versionId,reviewDigest,id}=JSON.parse(bytes);
     if(versionId!==page.versionId||reviewDigest!==page.reviewDigest||id!==page.confirmationId||
      new Set(viewports.map(view=>view.id)).size!==3)
      throw error('程序包「'+page.name+'」 · '+file.path+' 适配版次或画幅不符，请核对原交付目录。');
     for(const view of viewports){
      const preview=previews.find(image=>image.viewportId===view.id);
      const path=page.directory+'/preview-'+view.id+'.png';
      if(!preview?.sha256||inventory.get(path)?.sha256!==preview.sha256)
       throw error('程序包「'+page.name+'」 · '+path+' 清单缺少一致的预览摘要。请核对原交付目录和适配确认。');
     }
    }
   }
   const formal=art.pages.every(page=>page.status==='confirmed'&&page.confirmation?.id)&&
    program.pages.every(page=>page.status==='confirmed');
   if(saved&&saved.formal!==formal)throw error('正式交付状态与原回执不符，请核对双包清单。');
   const artFiles=[...art.files],artInventory=new Map(art.files.map(f=>[f.path,f.sha256]));
   for(const file of art.files)await verifyFile(packages.art.directory,file,'美术包');
   for(const entry of art.pages){
    const bytes=await verifyFile(packages.art.directory,entry.manifest,'美术包',entry);
    artFiles.push(entry.manifest);
    const page=JSON.parse(bytes);
    if(page.version.itemId!==entry.itemId||page.version.versionId!==entry.versionId||
     page.version.confirmation?.id!==entry.confirmation?.id)
     throw error('美术包「'+entry.name+'」页清单版次不符，请核对原交付目录。');
    const index=new Map(page.files.map(item=>[item.path,item.sha256]));
    if(receipt.deliveryProfile>=5&&entry.directory.split('/').length===2){
     const folder=entry.directory.split('/')[0];
     for(const asset of page.assets){
      if(!/^\.\.\/assets\/(?:\d+x\d+(?:_\d+)?\/)?[a-z0-9_]+\.png$/.test(asset.path)||
       !digestPattern.test(asset.sha256)||artInventory.get(folder+'/'+asset.path.slice(3))!==asset.sha256)
       throw error('美术包「'+entry.name+'」界面素材与总清单不符。');
      index.set(asset.path,asset.sha256);
     }
    }
    for(const item of [page.project,page.preview,{path:'layout.json'},...page.assets,
     ...(formal?[page.list,page.comparison]:[])])
     if(!index.has(item?.path)||item.sha256&&index.get(item.path)!==item.sha256)
      throw error('美术包「'+entry.name+'」 · '+(item?.path??'定稿')+' 清单依据缺失，请核对原交付目录。');
    for(const item of page.files){
     const file={...item,path:entry.directory+'/'+item.path};
     await verifyFile(packages.art.directory,file,'美术包',entry);
     artFiles.push(file);
    }
   }
   if(details){
    packages.program.files=program.files;
    packages.art.files=artFiles;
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
  const saved=await storedReceipt(id,deliveryId)??(await archivedProjectDeliveryReceipts(service,project,deliveryId))[0];
  if(!saved)throw error('此工程没有指定的交付回执。',404);
  return checkReceipt(saved,details);
 }

 async function checkReceipt(saved,details=false){
  const {projectId,deliveryId,sourceProjectId}=saved;
  try{
   const directory=localPath(service,saved.directory);
   if(basename(directory)!=='叠境工程交付-'+deliveryId&&directory!==artOutput(directory))throw error('回执目录与交付编号不符，请核对原交付目录。');
   const result=await resultAt(directory,deliveryId,sourceProjectId??projectId,{details,saved});
   if(!result)return {...saved,availability:sourceProjectId?'archived':'moved',
    issue:sourceProjectId?'原交付目录离线或已移动，请恢复原目录后重新核对回执。':
     '原交付文件已移走或目录离线。请恢复文件后重新核对，或在工程交付中选择原位置重新导出。'};
   return {...result,projectId,...(sourceProjectId?{sourceProjectId}:{})};
  }catch(cause){
   return {...saved,availability:'needs-review',issue:cause.status?cause.message:'无法读取原交付目录，请检查权限或连接后重新核对回执。'};
  }
 }

 // 已落盘的交付按 deliveryId 追加。仅用目录索引判断是否重读摘要，
 // 打开、核对及复用交付仍逐份验证回执和两个包的实际内容。
 async function receiptNames(id){
  const names=await readdir(receiptRoot(id)).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return [];});
  return names.filter(name=>name.endsWith('.json')&&deliveryPattern.test(name.slice(0,-5))).sort();
 }
 async function receiptIndex(id){
  return digest(await receiptNames(id));
 }
 async function receipts(id,pageId,{summaryOnly=false}={}){
  if(!validId(id)||pageId&&!validId(pageId))throw error('请选择当前工程界面。',400);
  const project=await service.readCanvasProject(id);
  const entries=await receiptNames(id);
  const records=new Map();
  for(const name of entries){
   const deliveryId=name.slice(0,-5);
   const record=await storedReceipt(id,deliveryId);
   if(record&&(!pageId||record.pages.some(page=>page.itemId===pageId)))
    records.set(deliveryId,summaryOnly?{...record,availability:'unchecked'}:await checkReceipt(record));
  }
  for(const record of await archivedProjectDeliveryReceipts(service,project))
   if(!records.has(record.deliveryId)&&(!pageId||record.pages.some(page=>page.itemId===pageId)))
    records.set(record.deliveryId,summaryOnly?record:await checkReceipt(record));
  return {receipts:[...records.values()].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
   ...(summaryOnly?{receiptIndex:digest(entries)}:{})};
 }

 function deliveryScope(id,{mode='all',planDigest,selected,includeOriginals=false,includeProject=mode!=='preview'&&Array.isArray(selected)&&selected.every(page=>page?.confirmationId)}){
  if(typeof includeProject!=='boolean'||includeProject&&mode==='preview')throw error('请核对叠境工程的交付选项。',400);
  if(typeof includeOriginals!=='boolean')throw error('请选择是否附带高清原始素材。',400);
  if(!validId(id)||!['all','partial','preview'].includes(mode)||typeof planDigest!=='string'||!digestPattern.test(planDigest)||
   !Array.isArray(selected)||!selected.length||selected.some(page=>!validId(page?.itemId))||
   new Set(selected.map(page=>page.itemId)).size!==selected.length)
   throw error('请核对本次交付的范围和版次。',400);
  return {mode,planDigest,includeProject,selected:selected.map(scopeOf),
   deliveryId:projectDeliveryId(id,mode,planDigest,selected.map(page=>page.itemId),{includeOriginals,includeProject})};
 }
 // 画布会重新读取计划。关闭共享工程时，仍可接续完全匹配的旧版双包请求。
 async function resolveScope(project,input,checked){
  const {id}=project;
  const saved=await storedReceipt(id,checked.deliveryId);
  if(saved||checked.mode==='preview')return {checked,saved};
  // 旧版选页联调请求未指定共享工程，适配已确认仍可能缺少正式美术清单。
  const legacyPartial=checked.mode==='partial'&&input.includeProject===undefined&&!input.formalOnly;
  if(checked.includeProject&&!legacyPartial)return {checked};
  if(!checked.includeProject&&!(await receiptNames(id)).length)return {checked};
  const records=await creativeRecords(service).all(id);
  const plan=await buildPlan(project,records);
  if(plan.planDigest===checked.planDigest){
   if(checked.includeProject){
    const ids=new Set(checked.selected.map(page=>page.itemId));
    const pages=plan.pages.filter(page=>ids.has(page.itemId));
    if(pages.length!==ids.size||pages.some(page=>page.status!=='confirmed')||!pages.some(page=>page.artIssues.length))
     return {checked,plan,records};
    checked=deliveryScope(id,{...input,includeProject:false});
    const prior=await storedReceipt(id,checked.deliveryId);
    if(prior)return {checked,saved:prior,plan,records};
   }
   const previous=deliveryScope(id,{...input,includeProject:false,planDigest:priorDoubleDigest(plan)});
   const receipt=previous.deliveryId!==checked.deliveryId&&await storedReceipt(id,previous.deliveryId);
   if(receipt?.formal&&!receipt.shared)return {checked:previous,saved:receipt,plan,records};
  }
  return {checked,plan,records};
 }
 async function scope(id,input){
  const request=deliveryScope(id,input);
  const {checked:{includeProject,...checked}}=await resolveScope(await service.readCanvasProject(id),input,request);
  return input.includeProject===false||request.includeProject!==includeProject?{...checked,includeProject}:checked;
 }
 async function deliver(id,input){
  const request=deliveryScope(id,input),{mode}=request,{selected,formalOnly=false}=input;
  if(formalOnly&&mode==='preview')throw error('请选择整批或选页正式交付。',400);
  return service.candidateOperation(id,async()=>{
   const project=await service.readCanvasProject(id);
   const resolved=await resolveScope(project,input,request);
   const {checked:{planDigest,deliveryId,includeProject},saved}=resolved;
   let target=saved??await deliveryTarget(service,input.directory,deliveryId);
   const prior=!target.existingNames&&await resultAt(target.directory,deliveryId,id,{saved});
   const submitted=new Map(selected.map(value=>[value.itemId,value]));
   const previous=prior||saved;
   if(previous?.pages.some(page=>digest(scopeOf(page))!==digest(scopeOf(submitted.get(page.itemId)??{}))))
    throw error('所选页面与原交付回执的保存版次不一致。');
   if(prior){
    if(formalOnly&&!prior.formal)throw error('此回执对应联调预览，请先完成所选页面的待处理项。');
    await remember(prior);
    return prior;
   }
   if(saved)target=await reissueTarget(service,input.directory,saved);
   const {parent,directory}=target;
   const records=resolved.records??await creativeRecords(service).all(project.id);
   const plan=resolved.plan??await buildPlan(project,records);
   if(plan.planDigest!==planDigest&&(!saved||saved.shared||!saved.formal||priorDoubleDigest(plan)!==planDigest))
    throw error('工程的页面或确认版次已变化，请重新核对交付范围。');
   const blocked=plan.pages.filter(page=>!isFormal(page));
   if(mode==='all'&&blocked.length)throw error('整批交付等待以下页面齐备：'+
    blocked.map(page=>'「'+page.name+'」'+[...page.issues,...page.artIssues].join('；')).join('；'));
   const included=plan.pages.filter(page=>submitted.has(page.itemId));
   if(included.length!==selected.length||mode==='all'&&included.length!==plan.pages.length||
    included.some(page=>page.status==='unavailable'||digest(scopeOf(page))!==digest(scopeOf(submitted.get(page.itemId)))))
    throw error('页面范围或保存版次已变化，请重新核对交付范围。');
   if((formalOnly||includeProject)&&included.some(page=>blocked.includes(page)))
    throw error('所选正式交付范围仍有待处理项，请核对所选页面。');
   const excluded=plan.pages.filter(page=>!submitted.has(page.itemId)).map(page=>({...page,
    issues:page.issues.length||page.artIssues.length?[...page.issues,...page.artIssues]:[excludedIssue]}));
   const artMode=mode==='preview'||included.every(page=>page.status!=='confirmed'||page.artIssues.length)?'draft':mode;
   const evidenceByPage=new Map();
   for(const {itemId,versionId,reviewDigest,confirmationId} of included){
    const {previews}=submitted.get(itemId);
    if(!confirmationId&&!Array.isArray(previews))throw error('请提交本次联调预览的实际合成。',400);
    const evidence=await restorations.reviewForDelivery(id,itemId,{versionId,confirmationId,previews});
    if(evidence.review.reviewDigest!==reviewDigest)throw error('适配确认已变化，请重新核对交付。');
    evidenceByPage.set(itemId,evidence);
   }
   const textureSize=programTextureSizes([...evidenceByPage.values()].map(e=>e.version));
   let staging,writer;
   try{
    if(target.createParent)await mkdir(parent,{recursive:true});
    staging=await mkdtemp(join(parent,'.pending-project-delivery-'));
    if(includeProject)writer=await sharedWriter(service,join(staging,projectFolder),plan.projectName);
    const names=deliveryNames(plan.catalog);
    const artPath=join(staging,folder.art),programPath=join(staging,folder.program),artPages=[],writtenPages=[];
    await mkdir(artPath);await mkdir(programPath);
    const folders=interfaceFolders(plan.pages,plan.shares);
    const artOriginals=interfaceOriginals(artPath,names,'assets');
    const programOriginals=interfaceOriginals(join(programPath,'pages'),names,'originals');
    for(const [index,page] of plan.pages.entries()){
     if(!submitted.has(page.itemId))continue;
     const {itemId,versionId,reviewDigest,confirmationId}=page,{fonts:submittedFonts}=submitted.get(itemId);
     const evidence=evidenceByPage.get(itemId);
     const {version,review,previewBytes}=evidence;
     evidenceByPage.delete(itemId);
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
     if(writer){
      const target={projectId:id,pageId:itemId,sourceVersionId:page.wholeVersionId};
      const whole=page.wholeVersionId&&(page.wholeComponents||page.wholeSha256!==version.source.sha256)?
       {...await observations.image(target),sha256:page.wholeSha256}:null;
      if(page.wholeComponents){
       const {revisionId,digest}=page.wholeComponents;
       const selection=await components.sharedSelection({...target,componentRevision:revisionId});
       if(selection.digest!==digest)throw error('整图组件已变化，请重新核对交付范围。');
       whole.selection=selection;
      }
      const board=sharedBoardObservations(project,page,version);
      if((board&&digest(board))!==page.wholeObservationDigest)throw error('整图组件位置已变化，请重新核对交付范围。');
      await writer.page(page,{version,original,list,assetBytes:readers.assetBytes,whole,board});
     }
     const design=review.previews.find(view=>view.viewportId==='design');
     const preview=await previewBytes(design);
     const draft=mode==='preview'||page.status!=='confirmed'||page.artIssues.length>0;
     const confirmation=confirmationId?{id:confirmationId,versionId,reviewDigest,actor:review.actor,confirmedAt:review.confirmedAt}:null;
     const artPaths=new Map(),interfaceFolder=folders.get(itemId);
     const before=page.priorLayer&&await readLayeredComparison(service,{projectId:id,pageId:itemId,...page.priorLayer});
     artPages.push(await writeArtDeliveryPage(service,artPath,{...page,status:draft?'draft':'confirmed',
      issues:[...page.issues,...page.artIssues],confirmation},index,{png:preview.toString('base64'),fonts},
     {...readers,before,names,artPaths,interfaceFolder,groupedOriginals:artOriginals,snapshot:{...snapshot,version:{...version,list:list?version.list:null}},batchId:id,mode:artMode,draft}));
     const {artIssues,viewports,source,...programPage}=page;
     if(before)programPage.priorLayer={...page.priorLayer,path:artPages.at(-1).directory+'/'+before.path,sha256:before.sha256};
     else if(page.priorLayer)programPage.issues=[...page.issues,'修正前的预览和分层快照缺失，请核对原备份。'];
     if(mode==='preview')programPage.status='preview';
     writtenPages.push(await writeProgramDeliveryPage(service,programPath,programPage,index,
      {...readers,names,artPaths,textureSize,interfaceFolder,groupedOriginals:programOriginals,pageDirectory:artPages.at(-1).directory,review,includeOriginals:input.includeOriginals,readPreview:view=>view===design?preview:previewBytes(view)}));
    }
    const common={deliveryId,batchId:id,batchName:plan.projectName,projectId:id,planDigest,excluded};
    await writeArtDeliveryManifest(artPath,{...common,mode:artMode,pages:artPages,groupFiles:artOriginals.files});
    const shares=await projectShares(project,plan.pages,records,submitted);
    await writeProgramDeliveryManifest(programPath,{...common,mode,writtenPages,shares,groupFiles:programOriginals.files.map(f=>({...f,path:'pages/'+f.path}))});
    if(writer){
     await writer.finish({...common,pages:included.map(scopeOf)});
     await writer.close();writer=null;
    }
    const manifests={};
    for(const [key,name] of Object.entries(includeProject?{...folder,shared:projectFolder}:folder))manifests[key]={path:name+'/manifest.json',
     sha256:sha(await readFile(join(staging,name,'manifest.json')))};
    const receipt={schemaVersion:1,kind:'layerscene-project-delivery',deliveryProfile:plan.deliveryProfile,catalog:plan.catalog,catalogDigest:digest(plan.catalog),programGuideVersion,projectId:id,deliveryId,planDigest,mode,
     ...(input.includeOriginals?{includeOriginals:true}:{}),pages:included.map(scopeOf),...manifests};
    await writeFile(join(staging,'manifest.json'),json(receipt),{flag:'wx'});
    if((await review(id)).planDigest!==plan.planDigest)throw error('交付期间的页面或确认版次已变化，请重新核对。');
    const published=target.existingNames?null:await resultAt(directory,deliveryId,id,{saved});
    if(!published)await publishDelivery(service,staging,target,includeProject);
    const result=published??await resultAt(directory,deliveryId,id);
    await remember(result,saved);
    return result;
   }catch(cause){
    if(cause.status)throw cause;
    if(!saved&&['EEXIST','ENOTEMPTY','EPERM'].includes(cause.code)){
     const existing=await resultAt(directory,deliveryId,id);
     if(existing){await remember(existing);return existing;}
    }
    throw error(`写入工程双交付失败（${cause.code??'文件操作异常'}），请核对目录与磁盘空间。`,500);
   }finally{
    if(writer)await writer.close();
    if(staging)await rm(staging,{recursive:true,force:true}).catch(()=>{});
   }
  });
 }

 async function open(id,{directory,deliveryId,package:kind}){
  if(!validId(id)||!deliveryPattern.test(deliveryId)||!(kind==='directory'||kind==='shared'||Object.hasOwn(folder,kind)))
   throw error('请选择已生成的交付。',400);
  await service.readCanvasProject(id);
  let result;
  if(directory===undefined)result=await readReceipt(id,deliveryId);
  else{
   const target=await deliveryTarget(service,directory,deliveryId,false);
   result=await resultAt(target.directory,deliveryId,id,{saved:await storedReceipt(id,deliveryId)});
  }
  if(!result)throw error('此交付目录已移动，请在原位置核对。',404);
  if(result.availability!=='available')throw error(result.issue);
  if(kind==='shared'&&!result.shared)throw error('本次交付未包含叠境工程。',404);
  const target=kind==='directory'?result.directory:result[kind].directory;
  try{await openDirectory(target);}
  catch{throw error('无法打开交付目录，请检查本机文件管理器及目录权限后重试。',500);}
  return {directory:target};
 }

 return {review,page,scope,deliver,open,receipts,receiptIndex,readReceipt};
}
