import {planRevision,saveRevision,replayRevision} from './revision-sync.js';
import {realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {validId} from './canvas-sources.js';
import {stableId} from './batch-workbench-layout.js';
import {storeVerifiedProjectFile} from './project-batch-attachments.js';
import {createHash} from 'node:crypto';
import {compareArtPng,readExternalArtPng} from './batch-workbench-art-revisions.js';
import {pngCoverage} from './png.js';
import {layerIsLocked} from '../../public/editor/layer-organization.js';
import {revisionScope} from './preferred-version.js';

export async function inspectRevision(service,layer,parent,readOriginal,input){
 const {parentVersionId,parentSha256,fileName,png}=input;
 if(layer?.type!=='image'||!parent||layer.versionId!==parentVersionId||parent.sha256!==parentSha256||
    layer.componentId!==parent.componentId)
  throw service.editError('原图层或版本已变化，请重新选择。',409);
 const original=await readOriginal().catch(cause=>{
  if(cause.status||cause.code==='ENOENT')throw service.editError('原 PNG 缺失或摘要异常，请重连原件或重新导入。',409);
  throw cause;
 });
 if(createHash('sha256').update(original).digest('hex')!==parentSha256)
  throw service.editError('原 PNG 摘要异常，请重连原件或重新导入。',409);
 const before=pngCoverage(original);
 const {source,bytes}=await readExternalArtPng(service,{fileName,png});
 const {width,height,alphaBounds}=source,after={width,height,alphaBounds};
 const scale=Math.min(layer.width/width,layer.height/height);
 const frames={keep:{width:layer.width,height:layer.height},fit:{width:width*scale,height:height*scale},native:{width,height}};
 const warnings=compareArtPng(before,after);
 return {bytes,source,preview:{same:parentSha256===source.sha256,before,after,frames,warnings}};
}

export function revisionMetadata(layer,parent,{source,preview},{operationId,pageId,nodeId,mode='keep',preferred},project){
 const {scope,componentDefinition}=revisionScope(project,pageId,layer,parent);
 return {origin:'manual-revision',reviewStatus:'pending',protected:true,parentVersionId:layer.versionId,
  styleVersionId:scope.styleVersionId,...(preferred===true?{preferredVersion:scope}:{}),
  artRevision:{candidateId:operationId,importedAt:new Date().toISOString(),pageId,...(nodeId?{nodeId}:{}),
   instanceId:layer.id,replacesVersionId:layer.versionId,replacesSha256:parent.sha256,source,
   componentDefinition,...(scope.color?{color:scope.color}:{}),
   comparison:preview.warnings,mode}};
}

export function manualVersion(id,layer,parent,result,input,project){
 const {source}=result,key=stableId(id,'manual-revision',input.operationId);
 return {id:key,componentId:layer.componentId,createdAt:new Date().toISOString(),mime:source.mime,
  sha256:source.sha256,width:source.width,height:source.height,originalFile:'assets/'+key+'.png',
  ...revisionMetadata(layer,parent,result,input,project)};
}

export async function projectRevision(service,id,input){
 const {pageId,instanceId,expectedRevision}=input;
 if(input.nodeId!==undefined)throw service.editError('请从对应的图版编辑器导入修订。',400);
 if(input.action==='apply-revision'&&replayRevision(service,service.current(id),input))return structuredClone(service.current(id));
 service.checkEditorRevision(id,expectedRevision);
 const project=service.current(id),page=service.pageFor(project,pageId);
 const layer=page.instances.find(item=>item.id===instanceId);
 if(!layer||layerIsLocked(page,layer))throw service.editError('请先解锁图片图层。',400);
 const parent=project.versions.find(item=>item.id===layer.versionId);
 const result=await inspectRevision(service,layer,parent,()=>service.asset(id,layer.versionId),input);
 const {preview,bytes}=result;
 if(input.action==='inspect-revision'){
  if(!preview.same&&validId(input.operationId))preview.sync=(await planRevision(service,project,input,result,parent)).preview;
  return preview;
 }
 if(preview.same)return structuredClone(project);
 const {operationId,mode='keep'}=input;
 if(!validId(operationId)||!Object.hasOwn(preview.frames,mode))throw service.editError('请重新核对修订选项。',400);
 const version=manualVersion(id,layer,parent,result,input,project),key=version.id;
 if(project.versions.some(item=>item.id===key))throw service.editError('该修订已保存，请刷新后核对。',409);
 if(input.sync){
  const plan=await planRevision(service,project,input,result,parent);
  return saveRevision(service,project,input,plan,version,result,expectedRevision);
 }
 const instances=structuredClone(page.instances),target=instances.find(item=>item.id===instanceId);
 delete target.reuse;
 Object.assign(target,preview.frames[mode],{versionId:key});
 await storeVerifiedProjectFile(service,join(await realpath(service.directory(id)),'assets'),key+'.png',bytes);
 if(service.current(id)!==project)throw service.editError('工程已重开，请重新核对原图层。',409);
 return service.save(id,{restorationAdditions:{components:[],versions:[version],pageId,instances,reboundInstances:[instanceId]}},expectedRevision);
}
