import {createHash,randomUUID} from 'node:crypto';
import {basename} from 'node:path';
import {imageLimit,localPath,readSource,validId,validateCanvasImageName} from './canvas-sources.js';
import {pngCoverage} from './png.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const digest=value=>sha(JSON.stringify(value));
const referenceKey=({itemId,instanceId})=>itemId+'/'+instanceId;
const versionOf=entry=>entry.versions.find(version=>version.id===entry.currentVersionId);
const componentOrigin=(version,layer)=>[version.sourceProject?.projectId??version.layout.projectId,layer.componentId];
const imagePath=(base,itemId,versionId,assetId)=>[base,itemId,'versions',versionId,'assets',assetId].join('/');
const pixelSize=image=>image.width+' × '+image.height;
const boundsText=({alphaBounds})=>alphaBounds?
  alphaBounds.slice(0,2).join(', ')+' 至 '+alphaBounds.slice(2).join(', ')+' px':'完全透明';

export function compareArtPng(before,after){
 const warnings=[];
 if(before.width*after.height!==after.width*before.height)
  warnings.push({kind:'aspect-ratio',message:'PNG 比例变化（'+pixelSize(before)+' → '+pixelSize(after)+' px），请复核合成的显示比例。'});
 const axis=[before.width,before.height,before.width,before.height],
  nextAxis=[after.width,after.height,after.width,after.height];
 const changed=before.alphaBounds?.some((edge,index)=>edge*nextAxis[index]!==after.alphaBounds[index]*axis[index])??true;
 if(changed)warnings.push({kind:'alpha-bounds',message:'可见像素边界变化（'+boundsText(before)+' → '+boundsText(after)+'），请复核留白与对齐。'});
 return warnings;
}

export async function readExternalArtPng(service,{filePath,fileName,png}){
 const error=message=>service.editError(message,400);
 if(filePath!==undefined&&(fileName!==undefined||png!==undefined))throw error('请选择一个外部 PNG 来源。');
 const path=filePath===undefined?null:localPath(service,filePath);
 const name=path?basename(path):fileName;
 validateCanvasImageName(service,name);
 if(!/\.png$/i.test(name))throw error('请选择外部美术稿的 PNG 文件。');
 if(!path&&(typeof png!=='string'||!png.length||png.length>Math.ceil(imageLimit/3)*4||
   !/^(?:[A-Za-z0-9+/]+={0,2})$/.test(png)||png.length%4))
  throw error('请上传有效且不超过 25 MB 的 PNG 文件。');
 const bytes=path?await readSource(service,path,imageLimit):Buffer.from(png,'base64');
 const after=pngCoverage(bytes);
 if(!after.alphaBounds)throw error('改件完全透明，请检查 PNG 中是否包含可见内容。');
 return {bytes,source:{kind:'external-png',name,...(path?{path}:{}),sha256:sha(bytes),mime:'image/png',...after}};
}

export function createArtRevisions({service,workbench,storedBytes,savedProject,freeze,selectVersion,stableId,view,baseFor}){
 const error=(message,status=409)=>service.editError(message,status);
 const base=id=>baseFor(id)+'/art-revisions';
 function candidateOf(record,id){
  if(!validId(id))throw error('请选择已对照的改件。',400);
  const candidate=record.artRevisions?.find(candidate=>candidate.id===id);
  if(!candidate)throw error('当前批次未找到此改件。',404);
  return candidate;
 }

 async function inspect(id,{itemId,versionId,instanceId,filePath,fileName,png}){
  if(![itemId,versionId,instanceId].every(validId))throw error('请选择当前还原稿里的图片组件。',400);
  const {bytes,source}=await readExternalArtPng(service,{filePath,fileName,png});
  const {width,height,alphaBounds}=source,after={width,height,alphaBounds};
  const candidateId=randomUUID(),imageUrl=base(id)+'/'+candidateId+'/image';
  let result;
  await workbench.updateWorkflow(id,async record=>{
   const pages=record.pageRestorations??[],entry=pages.find(entry=>entry.itemId===itemId);
   const current=entry&&versionOf(entry),layer=current?.layout.layers.find(layer=>layer.id===instanceId&&layer.type==='image');
   if(!layer||current.id!==versionId)throw error('当前还原保存版已有变化，请重新选择组件。');
   const component=componentOrigin(current,layer),comparisons=[],references=[];
   for(const entry of pages){
    const version=versionOf(entry);
    for(const item of version.layout.layers){
     if(item.type!=='image'||componentOrigin(version,item).some((part,index)=>part!==component[index]))continue;
     const asset=version.assets.find(asset=>asset.versionId===item.versionId);
     if(!asset)throw error('「'+item.name+'」的原 PNG 尚未冻结，请核对保存版本。');
     let comparison=comparisons.find(value=>value.oldSha256===asset.sha256);
     if(!comparison){
      const before=pngCoverage(await storedBytes(record,asset));
      comparison={oldSha256:asset.sha256,before,after,warnings:compareArtPng(before,after),
       imageUrl:imagePath(baseFor(id),entry.itemId,version.id,asset.versionId)};
      comparisons.push(comparison);
     }
     references.push({itemId:entry.itemId,pageName:version.layout.pageName,restorationVersionId:version.id,
      instanceId:item.id,instanceName:item.name,componentId:item.componentId,versionId:item.versionId,
      x:item.x,y:item.y,width:item.width,height:item.height,z:item.z,visible:item.effectiveVisible,oldSha256:asset.sha256});
    }
   }
   await storedBytes(record,source,bytes);
   result={id:candidateId,importedAt:new Date().toISOString(),componentName:layer.name,source,imageUrl,references,comparisons};
   (record.artRevisions??=[]).push(result);
   return true;
  });
  return result;
 }

 function changes(candidate,id,current,project,pageId,references,createdAt){
  const page=service.pageFor(project,pageId);
  const selected=new Map(references.map(reference=>[reference.instanceId,reference]));
  const versions=new Map();
  const instances=page.instances.map(instance=>{
   const reference=selected.get(instance.id);
   if(!reference)return instance;
   const predecessor=current.layout.layers.find(layer=>layer.id===instance.id).version;
   const versionId=stableId(id,candidate.id,reference.versionId);
   const {source}=candidate;
   const componentDefinition=predecessor.artRevision?.componentDefinition??predecessor.canvasDelivery?.row??null;
   versions.set(versionId,{
    id:versionId,componentId:reference.componentId,createdAt,mime:source.mime,width:source.width,height:source.height,
    sha256:source.sha256,originalFile:'assets/'+versionId+'.png',
    artRevision:{candidateId:candidate.id,importedAt:candidate.importedAt,source,componentDefinition,
     replacesVersionId:reference.versionId,replacesSha256:reference.oldSha256,
     comparison:candidate.comparisons.find(comparison=>comparison.oldSha256===reference.oldSha256).warnings}
   });
   return {...instance,versionId};
  });
  return {instances,versions:[...versions.values()],pageDigest:digest({...page,instances})};
 }

 function checkedPage(record,itemId,versionId,project,expectedRevision){
  const entry=record.pageRestorations?.find(entry=>entry.itemId===itemId),current=entry&&versionOf(entry);
  if(!current||current.id!==versionId)throw error('还原保存版已有变化，请重新对照要采用的实例。');
  if(project?.id!==entry.projectId||project.revision!==expectedRevision||
    digest(service.pageFor(project,entry.pageId))!==current.layout.pageDigest)
   throw error('「'+current.layout.pageName+'」在编辑器中已有改动，请保存还原版本后重新对照。');
  return {entry,current};
 }

 async function adopt(id,candidateId,{selected}){
  if(!Array.isArray(selected)||!selected.length||selected.length>1000||
   !selected.every(item=>validId(item?.itemId)&&validId(item?.instanceId))||
   new Set(selected.map(referenceKey)).size!==selected.length)
   throw error('请选择要采用新 PNG 的具体实例。',400);
  const keys=selected.map(referenceKey).sort();
  let targets;
  await workbench.updateWorkflow(id,async record=>{
   const candidate=candidateOf(record,candidateId);
   if(candidate.adoption){
    if(digest(candidate.adoption.keys)!==digest(keys))throw error('这份改件已按另一个勾选范围保存，请重新对照。');
    targets=candidate.adoption.targets;
    return false;
   }
   const references=keys.map(key=>candidate.references.find(reference=>referenceKey(reference)===key));
   if(references.some(reference=>!reference||reference.oldSha256===candidate.source.sha256))
    throw error('请选择对照中已有实际变化的实例。',400);
   const groups=Map.groupBy(references,reference=>reference.itemId),createdAt=new Date().toISOString();
   targets=[];
   for(const [itemId,rows] of groups){
    const expected=record.pageRestorations.find(entry=>entry.itemId===itemId);
    const {project:saved}=await savedProject({projectId:expected.projectId});
    const project=await service.readCanvasProject(expected.projectId),expectedRevision=saved.revision;
    const {entry,current}=checkedPage(record,itemId,rows[0].restorationVersionId,project,expectedRevision);
    const {pageDigest}=changes(candidate,entry.projectId,current,project,entry.pageId,rows,createdAt);
    targets.push({itemId,baseVersionId:current.id,expectedRevision,pageDigest,references:rows,projectId:entry.projectId,pageId:entry.pageId});
   }
   candidate.adoption={keys,targets,createdAt};
   return true;
  });
  for(const target of targets){
   await workbench.updateWorkflow(id,async record=>{
    const candidate=candidateOf(record,candidateId),plan=candidate.adoption.targets.find(page=>page.itemId===target.itemId);
    if(plan.savedVersionId)return false;
    const {itemId,baseVersionId,expectedRevision,pageDigest,references,projectId,pageId}=plan;
    const entry=record.pageRestorations.find(entry=>entry.itemId===itemId),current=versionOf(entry);
    if(current.id!==baseVersionId)throw error('「'+current.layout.pageName+'」的保存版已有变化，请重新对照。');
    const project=await service.readCanvasProject(projectId);
    const expected=changes(candidate,projectId,current,project,pageId,references,candidate.adoption.createdAt);
    const page=service.pageFor(project,pageId);
    const updated=digest(page)===pageDigest&&project.revision===expectedRevision+1?
     project:await apply();
    async function apply(){
     checkedPage(record,itemId,baseVersionId,project,expectedRevision);
     const bytes=await storedBytes(record,candidate.source);
     const versions=expected.versions.filter(version=>!project.versions.some(existing=>existing.id===version.id));
     return service.extendRestorationProject({id:projectId,pageId,expectedRevision,
      instances:expected.instances,components:[],versions,
      assets:new Map(versions.map(version=>[version.id,bytes])),reboundInstances:references.map(reference=>reference.instanceId)});
    }
    const frozen=await freeze(record,updated,pageId,current);
    if(frozen.layout.pageDigest!==pageDigest)throw error('保存改件后的版面有变化，请重新核对。');
    selectVersion(entry,frozen);
    plan.savedVersionId=frozen.id;
    return true;
   });
  }
  return view(await workbench.read(id));
 }

 async function image(id,candidateId){
  const record=await workbench.read(id);
  return storedBytes(record,candidateOf(record,candidateId).source);
 }

 return {inspect,adopt,image};
}
