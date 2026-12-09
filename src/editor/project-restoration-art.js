import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {compareArtPng,readExternalArtPng} from './batch-workbench-art-revisions.js';
import {stableId} from './batch-workbench-layout.js';
import {validId} from './canvas-sources.js';
import {pngCoverage} from './png.js';
import {storeVerifiedProjectFile} from './project-batch-attachments.js';

const referenceKey=({pageId,instanceId})=>pageId+'/'+instanceId;
export function createProjectRestorationArt(service,{saved,frozen,lookup,directory,routeFor,json,storedBytes,assetBytes}){
 const error=(message,status=409)=>service.editError(message,status);
 const route=(id,pageId)=>routeFor(id,pageId)+'/art-revisions';
 const file=(id,pageId,candidateId)=>join(directory(id,pageId),'art',candidateId+'.json');
 async function candidateOf(id,pageId,candidateId){
  if(!validId(candidateId))throw error('请选择已对照的外部 PNG。',400);
  service.pageFor(await service.readCanvasProject(id),pageId);
  const candidate=await json(file(id,pageId,candidateId));
  if(!candidate)throw error('此界面没有指定的外部 PNG 对照。',404);
  return candidate;
 }
 async function inspect(id,pageId,{versionId,instanceId,...input}){
  if(!validId(instanceId))throw error('请选择保存稿中的图片图层。',400);
  const {bytes,source}=await readExternalArtPng(service,input);
  return service.candidateOperation(id,async()=>{
   const {project,current,version,needsSave,createdAt}=await lookup(id,pageId,versionId);
   const selected=version.layout.layers.find(layer=>layer.id===instanceId&&layer.type==='image');
   if(version.imageVersion)throw error('请从图版画布打开此分层节点后编辑。');
   if(needsSave||versionId!==current.id||!selected)throw error('请保存当前还原稿，再重新选择图片图层。');
   const {width,height,alphaBounds}=source,after={width,height,alphaBounds};
   const candidateId=randomUUID(),comparisons=[],references=[];
   const legacyShared=project.versions.some(asset=>asset.componentId===selected.componentId&&
    asset.componentId===stableId(stableId(id,'batch-png',asset.sha256),'component'));
   const matches=layer=>layer.type==='image'&&layer.componentId===selected.componentId&&
    (!legacyShared||layer.restorationMember?.key===selected.restorationMember?.key);
   for(const page of project.pages.filter(page=>page.instances.some(matches))){
    const savedVersion=page.id===pageId?version:await frozen(project,page,createdAt);
    for(const layer of savedVersion.layout.layers.filter(matches)){
     const asset=savedVersion.assets.find(asset=>asset.versionId===layer.versionId);
     if(!asset?.sha256)throw error('「'+layer.name+'」的原 PNG 待核对。');
     if(!comparisons.some(comparison=>comparison.oldSha256===asset.sha256)){
      const before=pngCoverage(await assetBytes(id,asset));
      comparisons.push({oldSha256:asset.sha256,before,after,warnings:compareArtPng(before,after),
       imageUrl:routeFor(id,page.id)+'/versions/'+savedVersion.id+'/assets/'+asset.versionId});
     }
     const {name:instanceName,x,y,width,height,z,effectiveVisible:visible,componentId,versionId}=layer;
     references.push({pageId:page.id,itemId:page.id,pageName:page.name,instanceId:layer.id,instanceName,x,y,width,height,z,visible,
      componentId,versionId,restorationVersionId:savedVersion.id,oldSha256:asset.sha256});
    }
   }
   await storedBytes(id,source,bytes);
   const candidate={id:candidateId,importedAt:new Date().toISOString(),componentName:selected.name,source,comparisons,references,
    imageUrl:route(id,pageId)+'/'+candidateId+'/image'};
   await storeVerifiedProjectFile(service,join(directory(id,pageId),'art'),candidateId+'.json',Buffer.from(JSON.stringify(candidate)));
   return candidate;
  });
 }
 async function adopt(id,pageId,candidateId,{selected}){
  if(!Array.isArray(selected)||!selected.length||selected.length>1000||
   selected.some(item=>!validId(item?.pageId)||!validId(item?.instanceId))||
   new Set(selected.map(referenceKey)).size!==selected.length)
   throw error('请选择要采用新 PNG 的具体实例。',400);
  const keys=selected.map(referenceKey).sort();
  return service.candidateOperation(id,async()=>{
   const candidate=await candidateOf(id,pageId,candidateId);
   const context=await saved(id,pageId),revision=context.live.revision;
   const prior=context.project.versions.find(version=>version.artRevision?.candidateId===candidateId)?.artRevision;
   const adoption={candidateId,keys};
   if(prior){
    if(JSON.stringify(prior.adoption.keys)!==JSON.stringify(keys))throw error('这份改件已按另一个勾选范围保存，请重新对照。');
    return {project:structuredClone(context.live),adoption};
   }
   if(context.project.revision!==revision)throw error('工程有未保存的编辑，请保存后重新对照改件。');
   const references=keys.map(key=>candidate.references.find(reference=>referenceKey(reference)===key));
   if(references.some(reference=>!reference||reference.oldSha256===candidate.source.sha256))
    throw error('请选择对照中已有实际变化的实例。',400);
   const {source}=candidate,bytes=await storedBytes(id,source),createdAt=new Date().toISOString();
   const versions=new Map(),pages=[];
   for(const [targetPageId,rows] of Map.groupBy(references,reference=>reference.pageId)){
    const {page,version,needsSave}=await saved(id,targetPageId);
    if(needsSave||version.imageVersion||rows.some(row=>row.restorationVersionId!==version.id))
     throw error('「'+page.name+'」的还原保存版已变化，请重新对照。');
    const selected=new Map(rows.map(row=>[row.instanceId,row]));
    const instances=page.instances.map(instance=>{
     const reference=selected.get(instance.id);
     if(!reference)return instance;
     const previous=version.layout.layers.find(layer=>layer.id===instance.id);
     const versionId=stableId(id,candidateId,reference.versionId);
     const key=previous.restorationMember?.key,definition=previous.componentDefinition;
     const componentDefinition=!key||definition?.englishName===key?definition:
      version.list?.rows?.find(row=>row.englishName===key)??null;
     versions.set(versionId,{id:versionId,componentId:reference.componentId,createdAt,mime:source.mime,width:source.width,
      height:source.height,sha256:source.sha256,originalFile:'assets/'+versionId+'.png',
      artRevision:{candidateId,importedAt:candidate.importedAt,source,componentDefinition,adoption,
       replacesVersionId:reference.versionId,replacesSha256:reference.oldSha256,
       comparison:candidate.comparisons.find(value=>value.oldSha256===reference.oldSha256).warnings}});
     return {...instance,versionId};
    });
    pages.push({pageId:targetPageId,instances,reboundInstances:rows.map(row=>row.instanceId)});
   }
   const assets=join(service.directory(id),'assets');
   for(const versionId of versions.keys())await storeVerifiedProjectFile(service,assets,versionId+'.png',bytes);
   const project=await service.save(id,{restorationAdditions:{pages,components:[],versions:[...versions.values()]}},revision);
   return {project,adoption};
  });
 }
 const image=async(id,pageId,candidateId)=>storedBytes(id,(await candidateOf(id,pageId,candidateId)).source);
 return {inspect,adopt,image};
}
