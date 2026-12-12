import {createHash,randomUUID} from 'node:crypto';
import {join,relative} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {availableSourceBytes,folderImages,validId} from './canvas-sources.js';
import {canvasMaterialRelocation,imageDecodeIssue,pngHeaderSize} from './page-state.js';

const intake=batch=>batch?.input?.canvasIntake;
const folderBatches=project=>(project.imageImport?.batches??[]).filter(batch=>intake(batch)?.source.kind==='folder');
const samePath=(a,b)=>!relative(a,b);
export const materialPathKey=path=>process.platform==='win32'?path.toLowerCase():path;

export function canvasBatchFolder(project,batch){
 return canvasMaterialRelocation(project,batch.id)?.directory??intake(batch).source.directory;
}

export function canvasBatchFolders(project){
 return folderBatches(project).map(batch=>({directory:canvasBatchFolder(project,batch),
  operationId:batch.operationId,createdAt:batch.createdAt,count:batch.items.length}));
}

export function canvasFolderScope(project,directory){
 return folderBatches(project).filter(batch=>samePath(directory,canvasBatchFolder(project,batch)));
}

export async function checkedMaterialFile(service,path,directory,{preview=false}={}){
 const {bytes,availability,error}=await availableSourceBytes(service,path,directory);
 if(!bytes)return {availability,...(preview&&error?{decodeIssue:error}:{})};
 const size=preview&&pngHeaderSize(bytes),issue=size&&imageDecodeIssue(size);
 return {sha256:createHash('sha256').update(bytes).digest('hex'),...(size?{dimensions:size}:{}),...(issue?{decodeIssue:issue}:{})};
}

async function inspect(service,project,operationId,path,{canonical}={}){
 const batch=folderBatches(project).find(batch=>batch.operationId===operationId);
 if(!batch)throw service.editError('请在工程中选择已登记的素材目录',404);
 const fromDirectory=canvasBatchFolder(project,batch);
 const group=canvasFolderScope(project,fromDirectory);
 const recursive=group.some(member=>intake(member).source.recursive);
 const {directory,files}=await folderImages(service,path,recursive,{allowEmpty:true});
 if(canonical&&!samePath(directory,path))throw service.editError('素材目录的新位置已变化，请重新核对',409);
 const inventory=new Map();
 for(const file of files){
  inventory.set(materialPathKey(file.relativePath),{...file,...await checkedMaterialFile(service,file.filePath,directory)});
 }
 const registered=new Set(canvasFolderScope(project,directory).flatMap(batch=>intake(batch).entries.map(entry=>materialPathKey(entry.relativePath))));
 const items=[],pages=new Map(project.pages.map(page=>[page.id,page]));
 for(const member of group){
  const entries=new Map(intake(member).entries.map(entry=>[entry.id,entry]));
  for(const item of member.items){
   const entry=entries.get(item.id);
   const key=materialPathKey(entry.relativePath),file=inventory.get(key);
   registered.add(key);
   const sha256=item.source?.sha256??item.sha256??entry.sha256??null;
   const availability=!file?'missing':file.availability??(!sha256?'unverified':file.sha256===sha256?'available':'changed');
   const pageId=item.pageId??item.duplicateOf?.pageId??null,page=pages.get(pageId);
   items.push({id:item.id,batchId:member.id,name:item.name,relativePath:entry.relativePath,
    businessState:item.businessState??null,sha256,pageId,pageName:page?.name??item.duplicateOf?.pageName??item.name,pageAvailable:!!page,
    originalPath:item.source?.localPath??item.filePath??entry.sourcePath,availability,
    candidatePath:file?.filePath??join(directory,entry.relativePath),
    ...(availability==='available'?{verifiedPath:file.filePath}:{}),
    ...(availability==='changed'||availability==='unverified'?{currentSha256:file.sha256}:{})});
  }
 }
 return {projectId:project.id,operationId,fromDirectory,directory,recursive,batchIds:group.map(batch=>batch.id),
  items,pending:[...inventory].filter(([path])=>!registered.has(path)).map(([,file])=>file)};
}

export function createCanvasMaterialRelocation(service){
 const previews=new Map();
 function validate(projectId,operationId){
  if(!validId(projectId)||!validId(operationId))throw service.editError('请核对原工程及素材导入批次');
 }
 return {
  async preview({projectId,operationId,directory}){
   validate(projectId,operationId);
   const data=await inspect(service,await service.readCanvasProject(projectId),operationId,directory);
   const id=randomUUID();
   if(previews.size>=24)previews.delete(previews.keys().next().value);
   previews.set(id,{data,expires:Date.now()+30*60*1000});
   return {id,...data};
  },
  async relocate({projectId,operationId,relocationId}){
   validate(projectId,operationId);
   if(!validId(relocationId))throw service.editError('请先核对新素材目录');
   return service.operateCanvasImageBatch(projectId,null,async project=>{
    const records=project.imageImport?.materialRelocations??[];
    const prior=records.find(record=>record.id===relocationId&&record.operationId===operationId);
    if(prior)return prior;
    const preview=previews.get(relocationId);
    if(!preview||preview.expires<=Date.now()){
     previews.delete(relocationId);
     throw service.editError('目录迁移核对已失效，请重新核对',409);
    }
    const {data}=preview;
    if(data.projectId!==projectId||data.operationId!==operationId)throw service.editError('请使用原工程与导入批次确认迁移',409);
    const current=await inspect(service,project,operationId,data.directory,{canonical:true});
    if(!isDeepStrictEqual(data,current))throw service.editError('核对后素材文件或原范围发生变化，请重新核对',409);
    const id=relocationId,record={id,...data,confirmedAt:new Date().toISOString(),items:data.items.map(item=>({...item,relocationId:id}))};
    await service.save(projectId,{canvasMaterialRelocation:record});
    previews.delete(id);
    return record;
   });
  }
 };
}
