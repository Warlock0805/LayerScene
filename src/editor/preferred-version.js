import {createHash} from 'node:crypto';
import {componentStyleId} from './project-creative.js';
import {pngSize} from './png.js';

// 沿用修订来源的用途和配色，连续导回时也不能把单色修订扩大到其他配色。
export function revisionScope(project,pageId,layer,parent){
 const source=project.versions.find(v=>v.id===layer.versionId&&v.componentId===layer.componentId)??parent;
 const base=source.recipe&&project.versions.find(v=>v.id===source.recipe.baseVersionId&&v.componentId===layer.componentId);
 const componentDefinition=source.artRevision?.componentDefinition??source.canvasDelivery?.row??
  base?.artRevision?.componentDefinition??base?.canvasDelivery?.row??layer.componentDefinition??null;
 const color=source.artRevision?.color??source.recipe?.regions.map(r=>r.target).join(',');
 const styleVersionId=Object.hasOwn(source,'styleVersionId')?source.styleVersionId:componentStyleId(project,pageId);
 const scope={projectId:project.id,componentId:layer.componentId,styleVersionId,
  purpose:componentDefinition?.englishName??layer.componentId,...(color?{color}:{})};
 return {scope,componentDefinition};
}

export function preferredVersion(project,pageId,{componentId,purpose,color}){
 const style=componentStyleId(project,pageId);
 return project.versions.filter(v=>{
  const s=v.preferredVersion;
  return v.origin==='manual-revision'&&v.protected&&s?.projectId===project.id&&v.componentId===componentId&&
   s.componentId===componentId&&s.styleVersionId===style&&s.color===color&&s.purpose===(purpose??v.artRevision?.componentDefinition?.englishName??componentId)&&
   v.reviewStatus!=='rejected'&&!project.libraryTrash?.includes(v.id);
 }).sort((a,b)=>(b.artRevision?.importedAt??'').localeCompare(a.artRevision?.importedAt??'')||a.id.localeCompare(b.id))[0];
}

export async function preferredBytes(service,project,version){
 const bytes=await service.asset(project.id,version.id),{width,height}=pngSize(bytes);
 if(createHash('sha256').update(bytes).digest('hex')!==version.sha256||width!==version.width||height!==version.height)
  throw service.editError('手修标准版摘要或尺寸不符，请重新导入或重连原件。',409);
 return bytes;
}

export async function preferredColor(service,project,pageId,item){
 if(item.editVersionId||item.rebuildMask||item.projectId&&item.projectId!==project.id||
    item.styleVersionId!==undefined&&item.styleVersionId!==componentStyleId(project,pageId))return;
 const colors=item.regions?.map(r=>r.target)??[item.target];
 if(!colors.length||colors.some(c=>typeof c!=='string'||!/^#[0-9a-f]{6}$/i.test(c)))return;
 const version=preferredVersion(project,pageId,{...item,color:colors.join(',').toUpperCase()});
 if(!version)return;
 await preferredBytes(service,project,version);
 return version;
}
