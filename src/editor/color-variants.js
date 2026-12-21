import {createHash,randomUUID} from 'node:crypto';
import {backupProject} from './portable-project.js';
import {open,readFile,unlink,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {validId} from './canvas-sources.js';
import {checkedQualifiedVersion} from './version-reuse.js';
import {componentStyleId} from './project-creative.js';
import {pngSize,encodeRgbaPng,samplePng} from './png.js';
import {recolorPng} from './recolor.js';
import {preferredColor} from './preferred-version.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

function variant(service,project,componentId,id){
 const version=project.versions.find(v=>v.id===id);
 if(!validId(id)||version?.origin!=='recolor'||version.componentId!==componentId||project.libraryTrash?.includes(id))
  throw service.editError('请重新选择可用的配色版本。');
 return version;
}

export async function checkedColorMask(service,id,version){
 const {recipe}=version,label='色区 '+recipe.regions.map((_,index)=>index+1).join('、')+' 的蒙版';
 const fail=reason=>{throw service.editError(label+reason+'，请重连原文件或重建蒙版。');};
 if(!validId(version.id)||recipe.maskFile!=='assets/'+version.id+'.mask.png')fail('路径无效');
 const mask=await readFile(join(service.directory(id),recipe.maskFile)).catch(()=>fail('缺失'));
 let size;
 try{size=pngSize(mask);}catch{fail('损坏');}
 if(size.width!==recipe.width||size.height!==recipe.height||size.width!==version.width||size.height!==version.height)
  fail('尺寸不匹配');
 if(sha(mask)!==recipe.maskSha256)fail('摘要不一致');
 return mask;
}

// 合格、采用和制作标准均从本工程读取。指定来源也经过同一套校验。
async function selectSource(service,project,pageId,item){
 const {componentId}=item,style=componentStyleId(project,pageId);
 if(!project.components.some(c=>c.id===componentId)||item.projectId&&item.projectId!==project.id||
    item.styleVersionId!==undefined&&item.styleVersionId!==style)
  throw service.editError('组件用途、工程或风格不匹配。');
 const previous=item.editVersionId!==undefined?variant(service,project,componentId,item.editVersionId):null;
 if(previous){
  if(!item.baseVersionId)throw service.editError('请选择配色母版。');
  if(!item.rebuildMask)await checkedColorMask(service,project.id,previous);
 }
 const candidates=[];
 for(const version of project.versions){
  if(item.baseVersionId!==undefined&&version.id!==item.baseVersionId)continue;
  if(version.componentId!==componentId||project.libraryTrash?.includes(version.id)||!version.sha256||
     ['recolor','candidate'].includes(version.origin)||version.presentation?.grayscale>0)continue;
  const task=version.generation&&project.componentGeneration?.tasks.find(t=>t.id===version.generation.taskId);
  const delivery=version.canvasDelivery,manual=version.origin==='manual-revision';
  const row=version.artRevision?.componentDefinition??delivery?.row??task?.row;
  const purpose=row?.englishName??componentId;
  if(item.purpose&&item.purpose!==purpose||row?.presentation?.grayscale>0)continue;
  const sourcePage=delivery?.pageId??task?.pageId;
  if(manual){
   const standard=version.preferredVersion;
   if(!standard||standard.projectId!==project.id||standard.componentId!==componentId||
      standard.purpose!==purpose||standard.styleVersionId!==style||standard.color||
      version.reviewStatus==='rejected')continue;
  }else{
   if(!row||!sourcePage||!project.pages.some(p=>p.id===sourcePage)||
      version.reviewStatus&&!['approved','qualified'].includes(version.reviewStatus)||
      (Object.hasOwn(version,'styleVersionId')?version.styleVersionId:delivery?.styleVersionId??componentStyleId(project,sourcePage))!==style||
      !task&&(!delivery.requestId||!delivery.artifactId))continue;
  }
  const adopted=project.instanceEditing?.candidates?.some(c=>c.versionId===version.id&&c.status==='adopted')||
   project.pages.some(page=>page.instances.some(i=>i.versionId===version.id));
  candidates.push({version,rank:manual?0:adopted?1:2});
 }
 candidates.sort((a,b)=>a.rank-b.rank||(a.rank===0?
  (b.version.artRevision?.importedAt??'').localeCompare(a.version.artRevision?.importedAt??''):0)||a.version.id.localeCompare(b.version.id));
 let problem='没有同工程同风格同用途的合格正常版，请核对组件来源。';
 for(const {version} of candidates){
  try{
   if(version.generation)await checkedQualifiedVersion(service,project.id,componentId,version.id);
   const bytes=await service.asset(project.id,version.id),{width,height}=pngSize(bytes);
   if(sha(bytes)!==version.sha256||width!==version.width||height!==version.height)
    throw service.editError('母版摘要或尺寸不符，请恢复原素材。');
   if(previous){
    const recipe=previous.recipe;
    if(version.id===recipe.baseVersionId&&version.sha256!==recipe.baseSha256)
     throw service.editError('原母版摘要已变化，请恢复原图或换来源。');
    if((width!==recipe.width||height!==recipe.height)&&!item.rebuildMask)
     throw service.editError('色区 '+recipe.regions.map((_,i)=>i+1).join('、')+' 的蒙版尺寸与新母版不符，请重建蒙版。');
   }
   return {base:version,bytes,...recolorPng(bytes,item)};
  }catch(error){problem=error.message;}
 }
 throw service.editError(problem);
}

function difference(bytes,png,{width,height}){
 const original=samplePng(bytes,width,height),changed=samplePng(png,width,height);
 for(let i=0;i<changed.length;i+=4){
  let diff=0;
  for(let k=0;k<3;k++)diff=Math.max(diff,Math.abs(changed[i+k]-original[i+k]));
  changed.set(diff?[255,255-diff,32,255]:[0,0,0,0],i);
 }
 return encodeRgbaPng(width,height,changed);
}

export function deriveColorVariants(service,id,{pageId,items,expectedRevision,action,item:edit,trackId,componentId,versionId},productionBase){
 return service.protectHistoryDuring(id,async()=>{
  if(productionBase){
   await service.open(id,{onlyIfClosed:true});
   expectedRevision=service.current(id).revision;
  }
  service.checkEditorRevision(id,expectedRevision);
  const project=service.current(id),versions=[],results=[],files=[],groups=new Map();
  let colorVariantBackup=project.colorVariantBackup;
  const tracks=structuredClone(project.colorVariantTracks??{}),components=[];
  function trackFor(componentId,versionId,key){
   variant(service,project,componentId,versionId);
   key??=Object.keys(tracks).find(id=>tracks[id].versionIds.includes(versionId))??versionId;
   const track=tracks[key]??(key===versionId?{versionIds:[key],currentVersionId:key,detached:false}:null);
   if(!track?.versionIds?.includes(versionId))throw service.editError('版本与配色历史不匹配，请重新选择。');
   return tracks[key]=track;
  }
  function save(){
   const changed=!isDeepStrictEqual(project.colorVariantTracks??{},tracks);
   return versions.length||changed?service.save(id,{colorVariants:versions,colorComponents:components,colorVariantBackup,
    ...(changed?{colorVariantTracks:tracks}:{})},expectedRevision):structuredClone(project);
  }
  if(typeof pageId!=='string')throw service.editError('请指定目标界面。');
  service.pageFor(project,pageId);
  if(['detach','attach','restore'].includes(action)){
   const track=trackFor(componentId,versionId,trackId);
   if(action==='restore'){
    const target=variant(service,project,componentId,versionId);
    if(sha(await service.asset(id,target.id))!==target.sha256)throw service.editError('历史配色 PNG 已变化，请找回原图。');
    track.currentVersionId=versionId;
   }else track.detached=action==='detach';
   return {project:await save()};
  }
  if(action==='preview'){
   try{
    const {base,bytes,png,mask,warnings}=await selectSource(service,project,pageId,edit);
    return {status:'ready',warnings,baseVersionId:base.id,png:png.toString('base64'),mask:mask.toString('base64'),
     diff:difference(bytes,png,base).toString('base64')};
   }catch(error){return {status:'review',reason:error.message};}
  }
  if(action!==undefined)throw service.editError('未知的配色操作。');
  if(!Array.isArray(items)||!items.length||items.length>200)throw service.editError('请选择 1 至 200 个配色目标。');
  async function saveAsset(name,bytes){
   const path=join(service.directory(id),'assets',name),file=await open(path,'wx');
   files.push(path);
   try{await file.writeFile(bytes);}finally{await file.close();}
  }
  async function preserve(){
   if(colorVariantBackup)return;
   const archive=await backupProject(service,id);
   colorVariantBackup='LayerScene-'+archive.id+'.layerscene.json';
   await writeFile(join(service.directory(id),colorVariantBackup),JSON.stringify(archive),{flag:'wx'});
  }
  try{
   if(productionBase){
    const {version,bytes,name}=productionBase;
    const existing=project.versions.find(v=>v.id===version.id);
    if(project.libraryTrash?.includes(version.id)||existing&&
       (existing.componentId!==version.componentId||existing.sha256!==version.sha256||
        !(await service.asset(id,existing.id)).equals(bytes)))
     throw service.editError('母版原件已变化，请核对工程版本。');
    if(!existing){
     await preserve();
     await saveAsset(version.id+'.png',bytes);
     versions.push(version);
     if(!project.components.some(c=>c.id===version.componentId))components.push({id:version.componentId,name});
    }
   }
   for(const item of items){
    const componentId=item?.componentId;
    let base,png,mask,recipe,prior,track;
    try{
     if(item?.difference!=='color'||item.structureChanged||item.materialChanged)
      throw service.editError('结构、材质或其他差异请分开处理，仅配色变化可直接派生。');
     if(item.occluded)throw service.editError('遮挡过多，请核对未遮挡的正常配色版本。');
     const fixed=await preferredColor(service,project,pageId,productionBase?
      {...item,styleVersionId:productionBase.version.styleVersionId}:item);
     if(fixed){
      results.push({componentId,versionId:fixed.id,status:'ready',reused:true,preferred:true});
      continue;
     }
     if(productionBase){
      base=productionBase.version;
      ({png,mask,recipe}=recolorPng(productionBase.bytes,item));
     }else ({base,png,mask,recipe}=await selectSource(service,project,pageId,item));
     Object.assign(recipe,{baseVersionId:base.id,baseSha256:base.sha256,maskSha256:sha(mask)});
     recipe.recipeDigest=sha(JSON.stringify(recipe));
     prior=[...project.versions,...versions].findLast(v=>v.componentId===componentId&&v.recipe?.recipeDigest===recipe.recipeDigest);
     if(prior){
      if(!validId(prior.id)||prior.origin!=='recolor'||prior.parentVersionId!==base.id||
         !isDeepStrictEqual(prior.recipe,{...recipe,maskFile:'assets/'+prior.id+'.mask.png'}))
       throw service.editError('配方与原记录不符，请核对版本后再试。');
      if(project.libraryTrash?.includes(prior.id))throw service.editError('相同配色已移入已删除素材，请先恢复。');
      try{await checkedColorMask(service,id,prior);}
      catch(error){
       if(!item.rebuildMask||prior.id!==item.editVersionId)throw error;
       prior=null;
      }
     }
     if(prior){
      const image=await readFile(join(service.directory(id),'assets',prior.id+'.png'));
      if(sha(image)!==prior.sha256||!image.equals(png))throw service.editError('已有配色文件摘要不符，请恢复蒙版和派生原图。');
     }
     if(item.editVersionId&&item.editVersionId!==prior?.id)track=trackFor(componentId,item.editVersionId,item.trackId);
    }catch(error){
     const reason=error.code?'已有配色文件缺失，请恢复蒙版和派生原图。':error.message;
     results.push({componentId,status:'review',reason});continue;
    }
    const versionId=prior?.id??randomUUID();
    if(track){
     if(!track.versionIds.includes(versionId))track.versionIds.push(versionId);
     track.currentVersionId=versionId;
    }
    if(!groups.has(base.id))groups.set(base.id,{componentId,baseVersionId:base.id,versionIds:[],imageCallLimit:0});
    const group=groups.get(base.id);
    if(!group.versionIds.includes(versionId))group.versionIds.push(versionId);
    results.push({componentId,versionId,status:'ready',reused:!!prior});
    if(prior)continue;
    await preserve();

    recipe.maskFile='assets/'+versionId+'.mask.png';
    await saveAsset(versionId+'.mask.png',mask);
    await saveAsset(versionId+'.png',png);
    versions.push({id:versionId,componentId,createdAt:new Date().toISOString(),mime:'image/png',
     origin:'recolor',recipe,styleVersionId:productionBase?base.styleVersionId:componentStyleId(project,pageId),reviewStatus:'pending',parentVersionId:base.id,width:base.width,height:base.height,
     sha256:sha(png),originalFile:'assets/'+versionId+'.png'});
   }
   const saved=await save();
   return {project:saved,results,groups:[...groups.values()]};
  }catch(error){
   await Promise.all(files.map(path=>unlink(path)));
   throw error;
  }
 });
}
