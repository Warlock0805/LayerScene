import {createHash} from 'node:crypto';
import {validId} from './canvas-sources.js';
import {imageVersionCanvas} from './image-version-canvas.js';
import {decodeImportImage} from './import-image-decode.js';
import {defaultVisualStyleName,preferredVisualStyleName,visualPageState} from './page-state.js';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const mediaExtensions={'image/png':'png','image/jpeg':'jpeg','image/webp':'webp'};

export function createImageVersionStyleSource(service,{readImage,readLegacyEvidence}){
 const unavailable=()=>Object.assign(service.editError('图版已变化或图片暂不可核对，请重新打开该节点。',409),
  {errorCode:'IMAGE_VERSION_STYLE_SOURCE_CHANGED'});
 function match(project,{projectId,pageId,nodeId,versionId,sha256}){
  if(![projectId,pageId,nodeId,versionId].every(validId)||project.id!==projectId||
   !/^[0-9a-f]{64}$/.test(sha256??'')||!project.pages.some(page=>page.id===pageId))throw unavailable();
  const canvas=imageVersionCanvas(project,pageId),node=canvas.nodes.find(item=>item.id===nodeId);
  if(!node||node.versionId!==versionId||node.preview.sha256!==sha256||
   !(node.kind==='candidate'||node.kind==='original'&&(canvas.adoptedWhole?.nodeId??canvas.adoptedNodeId)===nodeId))throw unavailable();
  return node;
 }
 async function read(project,target){
  const node=match(project,target);
  let image;
  try{
   const {bytes,mime}=await readImage({projectId:target.projectId,pageId:target.pageId,sourceVersionId:node.versionId});
   const extension=mediaExtensions[mime];
   if(!extension||digest(bytes)!==target.sha256)throw unavailable();
   image=await decodeImportImage(service,bytes,extension);
  }catch{throw unavailable();}
  const previewSha256=digest(image.png);
  if(image.width!==node.preview.width||image.height!==node.preview.height||
   target.previewSha256!==undefined&&previewSha256!==target.previewSha256)throw unavailable();
  return {node,bytes:image.png,previewSha256,width:image.width,height:image.height};
 }
 async function preview(target,asImage){
  if(!validId(target.projectId))throw unavailable();
  const project=await service.readCanvasProject(target.projectId);
  const result=await read(project,target);
  if(asImage){
   if(target.previewSha256!==result.previewSha256)throw unavailable();
   match(await service.readCanvasProject(target.projectId),target);
   return result.bytes;
  }
  const {node,previewSha256,width,height}=result;
  const state=visualPageState(project,target.pageId);
  const alias=project.referencePlanning?.references.find(ref=>ref.id===node.id&&!ref.deletedAt&&ref.source?.kind==='visual-draft');
  const candidate=state.candidates.find(item=>item.id===(alias?.source.candidateId??node.id));
  const attempt=state.attempts.find(item=>item.id===candidate?.attemptId)?.context;
  const legacy=node.legacyRestyle?await readLegacyEvidence(target).catch(()=>null):null;
  const context={input:{
   visualRequirements:[node.imageVersionEdit?.instructions,attempt?.input?.visualRequirements,legacy?.instructions,legacy?.prompt]
    .filter(Boolean).join('\n'),
   creationControls:{instructions:attempt?.input?.creationControls?.instructions},
  },savedStyle:attempt?.savedStyle?{name:attempt.savedStyle.name,rules:attempt.savedStyle.rules}:null};
  const inheritedName=candidate?defaultVisualStyleName(state,candidate):null;
  const title=node.name.split(/\r?\n/,1)[0].replace(/\.(?:png|jpe?g|webp)$/i,'').trim();
  const suggestedName=preferredVisualStyleName(context)||
   (inheritedName&&inheritedName!=='自定义风格'?inheritedName:(title||'图版')+' · 风格').slice(0,120);
  match(await service.readCanvasProject(target.projectId),target);
  const {projectId,pageId,nodeId,versionId,sha256}=target;
  const params=new URLSearchParams({nodeId,versionId,sha256,previewSha256});
  return {name:node.name,width,height,context,suggestedName,previewSha256,
   previewUrl:`/api/projects/${projectId}/pages/${pageId}/image-version-canvas/style-preview.png?`+params};
 }
 return {preview,read,match,unavailable};
}
