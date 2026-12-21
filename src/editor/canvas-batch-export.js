import {createHash,randomUUID} from 'node:crypto';
import {renameSync} from 'node:fs';
import {lstat,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {validId} from './canvas-sources.js';
import {buildPageExportFiles,capturePageExport,pageExportFingerprint,writePageExportFiles} from './page-export.js';
import {guidePath} from './program-guide.js';

const lifetime=30*60*1000;
const exportRoot=(service,id)=>join(service.directory(id),'exports');
function pageFolder(name,index){
 const safeName=Array.from(name.replace(/[\x00-\x1f<>:"/\\|?*]/g,'_').trim()).slice(0,48).join('').replace(/[. ]+$/,'');
 return `${String(index+1).padStart(3,'0')}-${safeName||'界面'}`;
}

export function createCanvasBatchExports(service,openDirectory,componentBatches){
 const pending=new Map();
 function failure(message,status,pages=[]){
  return Object.assign(service.editError(message,status),{batchExportPages:pages.map(({pageId,pageName})=>({pageId,pageName}))});
 }
 function assertPages(project,pages){
  const changed=pages.filter(page=>page.fingerprint!==pageExportFingerprint(project,page.pageId));
  if(changed.length)throw failure('所选界面已变化，请核对后重新导出。',409,changed);
 }
 async function discard(batch){
  pending.delete(batch.exportId);
  if(batch.temp)await rm(batch.temp,{recursive:true,force:true}).catch(()=>{});
 }
 async function result(id,exportId){
  const directory=join(exportRoot(service,id),exportId);
  let manifest;
  try{
   if(!(await lstat(directory)).isDirectory())throw service.editError('本次交付目录不可用。',404);
   manifest=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
  }catch(error){
   if(error.code==='ENOENT'||error instanceof SyntaxError)throw service.editError('未找到本次批量交付。',404);
   throw error;
  }
  if(manifest?.kind!=='canvas-batch-export'||manifest.exportId!==exportId||manifest.projectId!==id||!Array.isArray(manifest.pages))
   throw service.editError('未找到本次批量交付。',404);
  return {...manifest,directory};
 }
 async function start(id,{operationId,pageIds,revision,batchKind='images',includeOriginals=false}){
  if(typeof includeOriginals!=='boolean')throw service.editError('请选择是否附带高清原始素材。');
  if(!validId(operationId)||!Array.isArray(pageIds)||!pageIds.length||pageIds.length>500||!pageIds.every(validId)||
     new Set(pageIds).size!==pageIds.length||!Number.isSafeInteger(revision))throw service.editError('请勾选本次要导出的实际界面。');
  for(const batch of pending.values())if(batch.projectId===id&&batch.expiresAt<=Date.now())await discard(batch);
  if([...pending.values()].filter(batch=>batch.projectId===id).length>=4)
   throw service.editError('该工程已有多项批量导出进行中，请等待当前导出完成。',429);
  if(!['images','component'].includes(batchKind))throw service.editError('请选择实际的图片导入或组件批次。');
  const project=service.current(id);
  const items=batchKind==='component'?await componentBatches.exportMembers(id,operationId):
   project.imageImport?.batches.find(item=>item.operationId===operationId&&item.input.canvasIntake)?.items;
  if(!items)throw service.editError('未找到本工程的图片导入批次。',404);
  const members=new Map(items.map(item=>[item.pageId??item.duplicateOf?.pageId,item]));
  if(pageIds.some(pageId=>!members.has(pageId)))throw service.editError('所选界面不属于本次批次。',409);
  const pages=pageIds.map((pageId,index)=>{
   const page=project.pages.find(item=>item.id===pageId),member=members.get(pageId),pageName=page?.name??member.pageName??member.name;
   return {pageId,pageName,folder:pageFolder(pageName,index),fingerprint:page&&pageExportFingerprint(project,pageId)};
  });
  const missing=pages.filter(page=>!page.fingerprint);
  if(missing.length)throw failure('所选界面当前不可用，请恢复界面后重试。',409,missing);
  if(project.revision!==revision)throw service.editError('工程已更新，请核对界面后重新导出。',409);
  await service.save(id,undefined,revision);
  assertPages(service.current(id),pages);
  const exportId=randomUUID();
  pending.set(exportId,{exportId,projectId:id,operationId,revision,pages,includeOriginals,expiresAt:Date.now()+lifetime});
  return {exportId,revision};
 }
 async function advance(id,action,input){
  const {exportId,pageId}=input;
  if(!validId(exportId))throw service.editError('批量导出标识无效。',404);
  if(action==='open'){
   const delivery=await result(id,exportId);
   try{await openDirectory(delivery.directory);}
   catch{throw service.editError('无法打开交付目录，请检查本机文件管理器及目录权限。',500);}
   return {directory:delivery.directory};
  }
  const batch=pending.get(exportId);
  if(!batch||batch.projectId!==id){
   if(action==='finish')return result(id,exportId);
   if(action==='cancel')return {cancelled:true};
   throw service.editError('本次导出快照已失效，请重新导出所选界面。',404);
  }
  if(action==='cancel'){await discard(batch);return {cancelled:true};}
  if(batch.expiresAt<=Date.now()){
   await discard(batch);
   throw service.editError('本次导出快照已失效，请重新导出所选界面。',404);
  }
  batch.expiresAt=Date.now()+lifetime;
  const page=batch.pages.find(page=>page.pageId===pageId);
  const affected=action==='finish'?batch.pages:page?[page]:[];
  try{
   const project=service.current(id);
   if(action==='finish'){
    if(batch.pages.some(page=>!page.delivery))throw failure('仍有界面等待写入交付。',409,batch.pages.filter(page=>!page.delivery));
    const manifest={schemaVersion:1,kind:'canvas-batch-export',exportId,projectId:id,operationId:batch.operationId,revision:batch.revision,
     pages:batch.pages.map(page=>page.delivery)};
    const directory=join(exportRoot(service,id),exportId);
    await writeFile(join(batch.temp,'manifest.json'),JSON.stringify(manifest,null,2),{flag:'wx'});
    const occupied=await lstat(directory).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(occupied)throw failure('交付目标已被占用，已有交付可继续查看。',409,batch.pages);
    await service.projectWriteOperation(id,()=>{
     // 与在途保存串行，界面指纹核对和原子发布之间不让出执行。
     assertPages(service.current(id),batch.pages);
     renameSync(batch.temp,directory);
    });
    pending.delete(exportId);
    return {...manifest,directory};
   }
   if(!page)throw service.editError('该界面不在本次勾选范围内。',409);
   assertPages(project,[page]);
   if(action==='prepare-page'){
    if(page.delivery||batch.active&&batch.active.pageId!==pageId)throw failure('请按本次勾选顺序导出界面。',409,[page]);
    const frozen=structuredClone(project);
    const {snapshot,record}=await capturePageExport(service,id,frozen,service.pageFor(frozen,pageId),{revision:batch.revision});
    assertPages(service.current(id),[page]);
    const missing=record.quality.issues.find(issue=>issue.kind==='asset');
    if(missing)throw failure(`请恢复该界面的原始素材。${missing.message}`,409,[page]);
    batch.active=record;
    return snapshot;
   }
   if(page.delivery)return page.delivery;
   if(batch.active?.pageId!==pageId)throw failure('请先核对该界面的导出快照。',409,[page]);
   const {files,quality}=await buildPageExportFiles(service,id,batch.active,{png:input.png,fonts:input.fonts,includeOriginals:batch.includeOriginals});
   if(!batch.temp){
    const root=exportRoot(service,id);
    await mkdir(root,{recursive:true});
    batch.temp=await mkdtemp(join(root,`.pending-batch-${exportId}-`));
   }
   await writePageExportFiles(join(batch.temp,page.folder),files);
   assertPages(service.current(id),[page]);
   const index=path=>({path:page.folder+'/'+path,bytes:files.get(path).length,sha256:createHash('sha256').update(files.get(path)).digest('hex')});
   const {pageDigest,adoptedVersionId}=batch.active.layout;
   page.delivery={pageId,pageName:page.pageName,folder:page.folder,pageDigest,revision:batch.revision,
    ...(adoptedVersionId?{adoptedVersionId}:{}),manifest:index('manifest.json'),guide:index(guidePath),quality:quality.status};
   batch.active=null;
   return page.delivery;
  }catch(error){
   await discard(batch);
   if(error.batchExportPages)throw error;
   throw failure(error.status?error.message:`写入交付失败（${error.code??'文件操作异常'}），请检查交付目录与磁盘空间。`,error.status??500,affected);
  }
 }
 return (id,action,input)=>service.candidateOperation(id,()=>action==='start'?start(id,input??{}):advance(id,action,input??{}));
}
