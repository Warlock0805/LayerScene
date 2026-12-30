import {listIdentity,observationEvidence,observationConflict} from './component-list-evidence.js';
import {layerCapabilities} from './project-features.js';
import {textRoleChange} from './text-binding.js';
import {planRevision,replayRevision,saveRevision,bindRevision} from './revision-sync.js';
import {inspectRevision,revisionMetadata,manualVersion} from './manual-revision.js';
import {layoutAdoption} from './page-state.js';
import {controlIssue,updatedPresentation} from './instance-presentation.js';
import {createHash,createHmac,randomBytes} from 'node:crypto';
import {mkdir,readFile,readdir,realpath,rm,stat} from 'node:fs/promises';
import {basename,dirname,join,relative} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {stableId} from './batch-workbench-layout.js';
import {imageLimit,localPath,readSource,textLimit,validId} from './canvas-sources.js';
import {imageVersionCanvas,withImageVersionAdoption} from './image-version-canvas.js';
import {decodeImportImage} from './import-image-decode.js';
import {describePageLayout} from './page-export.js';
import {visualCanvasPlacement} from './page-state.js';
import {layersOnCanvas} from './canvas-assembly.js';
import {assertEditable,validateLayerOrganization} from './layer-operations.js';
import {layerStackUnits,removeDegenerateGroups,resizedLayerGeometry} from '../../public/editor/layer-organization.js';
import {defaultImageVersionTextStyle} from '../../public/editor/text-renderer.js';
import {pngSize} from './png.js';
import {storeVerifiedProjectFile} from './project-batch-attachments.js';
import {archivedFileDigest} from './portable-project.js';

const digest=value=>createHash('sha256').update(value).digest('hex');
const validHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const sameOrigin=(left,right)=>['batchId','itemId','versionId'].every(field=>left?.[field]===right?.[field]);
const validList=list=>validId(list?.id)&&validHash(list?.sha256)&&Number.isSafeInteger(list.version)&&list.version>0;
const sameList=(left,right)=>left?.id===right?.id&&left?.sha256===right?.sha256&&left?.version===right?.version;
function agreesWithList(binding,list){
 return (!binding?.listId||binding.listId===list?.id)&&(!binding?.listSha256||binding.listSha256===list?.sha256)&&
  (!binding?.listVersion||binding.listVersion===list?.version)&&
  (binding?.observationVersion==null||!observationConflict(binding,list));
}
function agreesWithSource(binding,source,list){
 return !binding||binding.versionId===source?.versionId&&binding.sha256===source?.sha256&&agreesWithList(binding,list);
}
export function reviewList(candidates,frozen,binding){
 const options=candidates.filter(c=>(!binding?.listId||binding.listId===c.id)&&(!frozen||c.id===frozen.id));
 if(options.length!==1)return;
 const [entry]=options,list={...entry,sha256:entry.listSha256};
 if(frozen&&!sameList(frozen,list)||!frozen&&!binding?.listId&&entry.baseRevisionId)return;
 if(frozen?.observationVersion!=null&&Array.isArray(frozen.observations)){
  if(!agreesWithList(binding,frozen))return;
  return {...frozen,listSha256:frozen.sha256};
 }
 if(!agreesWithList(binding,list)||observationConflict(frozen?.observationVersion!=null?frozen:binding,list))return;
 return entry;
}

// 沿父图补齐无清单指针的历史稿。多版同源时只能使用已留存的清单身份。
export function matchRestorationList(layers,lists,source,binding){
 const entry=reviewList(lists,null,binding);
 if(!entry||!validList({...entry,sha256:entry.listSha256})||!Array.isArray(entry.rows)||
   !agreesWithSource(binding,source,{...entry,sha256:entry.listSha256}))return;
 const members=new Map(),associations={};
 for(const layer of layers){
  if(layer.type!=='image'||layer.restorationMember?.key==='__popup_mask__')continue;
  if(layer.canvasPlacement?.sourceVersionId&&layer.canvasPlacement.sourceVersionId!==source.versionId)return;
  const member=layer.restorationMember,definition=layer.componentDefinition;
  if(!member?.id&&!member?.key&&!definition?.id&&!definition?.englishName)return;
  const name=layer.name.replace(/\s*·\s*\d+$/,'');
  const rows=entry.rows.filter(r=>(!member?.id||member.id===r.id)&&(!member?.key||member.key===r.englishName)&&
   (!definition?.id||definition.id===r.id)&&(!definition?.englishName||definition.englishName===r.englishName)&&
   (member?.key||definition?.englishName||r.name===name));
  if(rows.length!==1)return;
  const [row]=rows;
  associations[layer.id]={id:row.id,key:row.englishName};
  members.set(row.id,{id:row.id,name:row.name,key:row.englishName});
 }
 if(!members.size||!binding?.listId&&members.size!==entry.rows.length)return;
 return {entry,members:[...members.values()],associations};
}

const uuid='[a-f0-9-]{36}';
export const imageVersionAdoption=layoutAdoption;
export const imageVersionFilePattern=new RegExp('^image-version-canvas/(?:assets/[a-f0-9]{64}\\.png|'+uuid+'/'+uuid+'/'+uuid+'/(?:(?:layout|restoration|restoration-evidence)\\.json|preview\\.png|thumbnail\\.png)|evidence/[a-f0-9]{64}\\.(?:png|jpg|webp|md))$');
const base='/api/projects/';
const canvasRoute=({projectId,pageId})=>base+projectId+'/pages/'+pageId+'/image-version-canvas';
const versionRoute=ref=>canvasRoute(ref)+'/nodes/'+ref.nodeId+'/versions/'+ref.versionId;
const root=(service,id)=>join(service.directory(id),'image-version-canvas');
const versionRoot=(service,ref)=>join(root(service,ref.projectId),ref.pageId,ref.nodeId,ref.versionId);
const assetsRoot=(service,id)=>join(root(service,id),'assets');
const assetRoute=(id,sha256)=>base+id+'/image-version-canvas/assets/'+sha256+'.png';
const present=path=>stat(path).then(info=>info.isFile(),error=>{if(error.code!=='ENOENT')throw error;return false;});
const numeric=(value,min,max)=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max;
const ownedRef=ref=>[ref.projectId,ref.pageId,ref.nodeId,ref.versionId].every(validId);
const byVersion=(nodes,ref)=>nodes.find(node=>node.id===ref.nodeId&&node.versionId===ref.versionId);
const linked=(canvas,ref)=>canvas.adoptions?.some(item=>item.nodeId===ref.nodeId&&item.versionId===ref.versionId)||
 canvas.nodes?.some(node=>node.parent?.nodeId===ref.nodeId&&node.parent.versionId===ref.versionId||
  node.qualityOrigin?.nodeId===ref.nodeId&&node.qualityOrigin.versionId===ref.versionId||
  node.id===ref.nodeId&&(node.componentLayoutHistory?.includes(ref.versionId)||node.qualityOrigin?.previousVersionId===ref.versionId))||
 canvas.adoptedNodeId===ref.nodeId&&canvas.adoptedVersionId===ref.versionId;

export async function readLayeredImageVersionPng(service,ref){
 if(!ownedRef(ref))return null;
 const directory=versionRoot(service,ref),path=join(directory,'preview.png');
 if(!await present(path))return null;
 const bytes=await readSource(service,path,imageLimit,await realpath(directory));
 return {bytes,sha256:digest(bytes),...pngSize(bytes),path};
}

async function storeLayeredFile(service,directory,name,bytes){
 await mkdir(directory,{recursive:true});
 await storeVerifiedProjectFile(service,await realpath(directory),name,bytes);
}

export async function storeLayeredAsset(service,id,bytes,versionId,componentId,expected){
 const asset=describeLayeredAsset(service,bytes,versionId,componentId,expected);
 await storeLayeredFile(service,assetsRoot(service,id),asset.sha256+'.png',bytes);
 return asset;
}

function describeLayeredAsset(service,bytes,versionId,componentId,expected){
 const sha256=digest(bytes),size=pngSize(bytes);
 if(expected&&sha256!==expected)throw service.editError('图层素材摘要已变化，请核对原始素材。',409);
 return {versionId,componentId,sha256,mime:'image/png',...size};
}

const evidenceExtensions={'image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp','text/markdown':'.md'};
const evidenceRoot=(service,id)=>join(root(service,id),'evidence');

function evidenceFile(service,{mime,sha256}){
 const extension=evidenceExtensions[mime];
 if(typeof extension!=='string'||!validHash(sha256))throw service.editError('请选择有摘要的图版还原依据。',400);
 return sha256+extension;
}

export async function readLayeredImageVersionEvidence(service,projectId,evidence){
 const file=evidenceFile(service,evidence);
 if(!validId(projectId))throw service.editError('请选择有效的图版工程。',400);
 const directory=evidenceRoot(service,projectId);
 const bytes=await readSource(service,join(directory,file),evidence.mime==='text/markdown'?textLimit:imageLimit,directory);
 if(digest(bytes)!==evidence.sha256)throw service.editError('图版还原依据的摘要已变化。',409);
 return bytes;
}

export async function writeLayeredImageVersionSnapshot(service,ref,{layout,assets,restoration,evidence=[],automaticLayout,revisionHistory}){
 if(!ownedRef(ref))throw service.editError('请选择此界面的有效图版。',400);
 const frozen=await Promise.all(assets.map(async ({bytes,versionId,componentId,sha256,...metadata})=>{
  const stored=await storeLayeredAsset(service,ref.projectId,bytes,versionId,componentId,sha256);
  if(metadata.protected)return {...metadata,...stored};
  return metadata.edgeCrop?{...stored,edgeCrop:metadata.edgeCrop,
   ...(metadata.qualityRule==='edge-trim'?{qualityRule:'edge-trim'}:{})}:stored;
 }));
 await Promise.all(evidence.map(async ({bytes,...item})=>{
  const file=evidenceFile(service,item);
  if(digest(bytes)!==item.sha256)throw service.editError('图版还原依据的摘要已变化。',409);
  await storeLayeredFile(service,evidenceRoot(service,ref.projectId),file,bytes);
 }));
 const snapshot={layout,assets:frozen,...(revisionHistory?{revisionHistory}:{}),...(restoration?{restoration}:{}),...(automaticLayout?{automaticLayout}:{})};
 await storeLayeredFile(service,versionRoot(service,ref),'layout.json',Buffer.from(JSON.stringify(snapshot)));
 return snapshot;
}

export function createLayeredImageVersions(service,{workbenchLayout,observations,readArchive,readBatchList,readLegacyLayout}){
 const error=(message,status=409)=>service.editError(message,status);
 const fieldError=function(message,status=400){return error(message,status);};
 const refFor=(project,page,node)=>({projectId:project.id,pageId:page.id,nodeId:node.id,versionId:node.versionId});
 const graph=(project,page)=>imageVersionCanvas(project,page.id);
 const storedGraph=page=>page.imageVersionCanvas??{};
 async function savedVersions(project,page,node){
  const ref=refFor(project,page,node);
  if(!ownedRef(ref))return [];
  const directory=dirname(versionRoot(service,ref));
  const entries=await readdir(directory,{withFileTypes:true}).catch(cause=>{
   if(cause.code==='ENOENT')return [];
   throw cause;
  });
  const versions=[];
  for(const entry of entries){
   if(!entry.isDirectory()||!validId(entry.name)||entry.name===node.versionId)continue;
   const previous={...ref,versionId:entry.name};
   if(await present(join(directory,entry.name,'layout.json'))&&
    (linked(storedGraph(page),previous)||await present(join(directory,entry.name,'preview.png'))))versions.push(previous);
  }
  return versions;
 }
 const requireRef=ref=>{if(!ownedRef(ref))throw error('请选择此界面的有效图版。',400);};

 const store=(directory,name,bytes)=>storeLayeredFile(service,directory,name,bytes);
 const storeAsset=(...args)=>storeLayeredAsset(service,...args);

 async function readAttachedVersion(originalLayout,registered){
  if(!registered)throw error('回接分层稿缺少原登记版次。',404);
  const {batchId,itemId,versionId}=originalLayout;
  const result=await workbenchLayout.readEditableVersion(batchId,itemId,versionId);
  const {version}=result;
  if(version.fingerprint!==registered.fingerprint||version.source.sha256!==registered.sourceSha256||
   registered.sourceVersionId&&version.source.versionId!==registered.sourceVersionId||
   registered.listEntryId&&version.listEntryId!==registered.listEntryId||
   registered.listSha256&&version.list?.sha256!==registered.listSha256||
   registered.listVersion&&version.listVersion!==registered.listVersion)
   throw error('回接分层稿与原登记版次不一致。');
  return result;
 }

 const layoutFile='layout.json',supplement='restoration-evidence.json';
 const versionFilePath=(ref,file)=>['image-version-canvas',ref.pageId,ref.nodeId,ref.versionId,file].join('/');

 async function readVersionFile(ref,file){
  const bytes=await readFile(join(versionRoot(service,ref),file)).catch(cause=>{
   if(cause.code!=='ENOENT')throw cause;
   return null;
  });
  return bytes&&{bytes,path:versionFilePath(ref,file),sha256:digest(bytes)};
 }

 async function readSnapshot(ref){
  const file=await readVersionFile(ref,layoutFile);
  if(!file)return null;
  try{
   const snapshot=JSON.parse(file.bytes.toString('utf8'));
   return snapshot&&{snapshot,path:file.path,sha256:file.sha256};
  }catch(cause){
   if(!(cause instanceof SyntaxError))throw cause;
   throw error(layoutFile+' 损坏，请核对原保存版或恢复备份。');
  }
 }
 function unverifiedRestoration(message,status=409){
  return Object.assign(error('回接组件清单证据 '+message+'，待核对原备份或原登记清单。',status),{supplementalRestorationEvidence:true});
 }

 async function archivedRestoration(ref,snapshot){
  const origin=snapshot.restoration?.originalLayout??snapshot.restoration;
  if(!origin?.batchId)return null;
  async function archived(target,file){
   const saved=await readVersionFile(target,file);
   if(!saved)return null;
   const {bytes,path,sha256}=saved;
   let evidence;
   try{evidence=JSON.parse(bytes.toString('utf8'));}
   catch(cause){if(!(cause instanceof SyntaxError))throw cause;}
   if(!sameOrigin(evidence?.originalLayout,origin)||!validId(evidence.source?.versionId)||
    !validHash(evidence.source?.sha256)||!['image/png','image/jpeg','image/webp'].includes(evidence.source?.mime)||
    ![evidence.source.width,evidence.source.height].every(value=>Number.isSafeInteger(value)&&value>0)||
    !Array.isArray(evidence.members)||evidence.members.some(member=>!member||typeof member!=='object'||Array.isArray(member))||
    (file===supplement||evidence.list!=null)&&!validList(evidence.list)||
    evidence.missingList!=null&&!validList(evidence.missingList))
    throw unverifiedRestoration(file+' 损坏或与原保存版次不一致');
   return {evidence,path,sha256};
  }
  const readEvidence=async target=>await archived(target,supplement)??await archived(target,'restoration.json');
  let saved=await readEvidence(ref);
  const originalId=origin.versionId;
  if(!saved&&validId(originalId)&&(ref.nodeId!==originalId||ref.versionId!==originalId)){
   const target={...ref,nodeId:originalId,versionId:originalId};
   saved=await readEvidence(target);
   if(!saved){
    const record=await readSnapshot(target).catch(cause=>{
     if(!cause.status||cause.status>=500)throw cause;
     throw unverifiedRestoration(cause.message);
    });
    const original=record?.snapshot.restoration;
    if(original?.originalLayout){
     if(!sameOrigin(original.originalLayout,origin))throw unverifiedRestoration('与原保存版次不一致');
     saved={evidence:original,path:record.path,sha256:record.sha256};
    }
   }
  }
  return saved;
 }


 function registeredRestoration(project,ref,origin){
  const attachment=project.canvasBatchAttachments?.find(item=>item.pageId===ref.pageId&&
   item.batchId===origin.batchId&&item.itemId===origin.itemId);
  return attachment?.restorations.find(item=>item.id===origin.versionId);
 }

 async function verifiedArchivedEvidence(project,record){
  if(!project.portableRecovery||!record?.path)return false;
  const archivedDigest=await archivedFileDigest(service,project,record.path).catch(cause=>{throw unverifiedRestoration(cause.message);});
  if(archivedDigest&&archivedDigest!==record.sha256&&record.path.endsWith('/'+layoutFile))
   throw unverifiedRestoration(layoutFile+' 与原归档摘要不一致');
  return archivedDigest===record.sha256;
 }

 function verifyAttachedRestoration(registered,origin,value,baseline,componentSource,verifiedArchive){
  const {source,list,missingList,originalLayout}=value;
  const matchesSource=expected=>source?.sha256===expected.sha256&&source?.versionId===expected.versionId;
  if(!sameOrigin(originalLayout,origin)||!registered||registered.sourceSha256!==source?.sha256||
   registered.sourceVersionId&&registered.sourceVersionId!==source.versionId||
   baseline?.source&&!matchesSource(baseline.source)||componentSource&&!matchesSource(componentSource))
   throw unverifiedRestoration('与原登记保存版次不一致',404);
  const evidence=list??missingList,expected=baseline?.list??baseline?.missingList;
  if(!evidence)return;
  if(!validList(evidence)||registered.listSha256&&registered.listSha256!==evidence.sha256||
   registered.listEntryId&&registered.listEntryId!==evidence.id||registered.listVersion&&registered.listVersion!==evidence.version||
   expected&&!sameList(evidence,expected)||!agreesWithList(componentSource,evidence)||
   list&&!expected&&!verifiedArchive&&!(registered.listEntryId&&registered.listSha256))
   throw unverifiedRestoration('与原登记组件清单不一致',404);
 }

 // 仅沿本页确切父版取证。旧编辑稿没有清单指针时，要求整图摘要、清单和组件身份同时吻合。
 async function verifiedLayerParent(ref,link,binding){
  const target={projectId:ref.projectId,pageId:ref.pageId,nodeId:link.nodeId,versionId:link.versionId};
  requireRef(target);
  const parent=await readSnapshot(target);
  if(!parent||link.layoutSha256&&link.layoutSha256!==parent.sha256)return;
  if(link.sha256&&(await readLayeredImageVersionPng(service,target))?.sha256!==link.sha256)return;
  if(!link.sha256&&!link.layoutSha256){
   // 早期另存稿只登记父节点和版次。沿实际保存版核对定稿及清单原件，缺证时留待确认。
   const proof=parent.snapshot.restoration;
   if(!validHash(proof?.source?.sha256)||!validList(proof.list)||!agreesWithSource(binding,proof.source,proof.list))return;
   await readLayeredImageVersionEvidence(service,ref.projectId,proof.source);
   await readLayeredImageVersionEvidence(service,ref.projectId,{mime:'text/markdown',sha256:proof.list.sha256});
  }
  return parent;
 }
 async function inheritedRestoration(project,ref,record,freeze,binding){
  const page=service.pageFor(project,ref.pageId),canvas=graph(project,page);
  let n=byVersion(canvas.nodes,ref);
  const visited=new Set();
  while(n?.kind==='layered'&&n.parent&&!visited.has(n.id)){
   visited.add(n.id);
   const next=byVersion(canvas.nodes,n.parent)??canvas.nodes.find(v=>v.kind==='layered'&&v.id===n.parent.nodeId&&n.parent.layoutSha256);
   if(!next||page.deletedImageVersionNodes?.includes(next.id))return;
   if(next.kind==='layered'){
    const parent=await verifiedLayerParent(ref,n.parent,binding);
    if(!parent)return;
    const proof=parent.snapshot.restoration;
    if(proof?.source?.sha256&&validList(proof.list)&&!proof.originalLayout&&!proof.batchId){
     if(!agreesWithSource(binding,proof.source,proof.list))return;
     await readLayeredImageVersionEvidence(service,project.id,proof.source);
     await readLayeredImageVersionEvidence(service,project.id,{mime:'text/markdown',sha256:proof.list.sha256});
     return proof;
    }
    n=next;continue;
   }
   if(!n.parent.sha256||n.parent.sha256!==next.preview?.sha256)return;
   const matches=project.canvasComponentLists?.filter(c=>c.pageId===page.id&&c.sourceVersionId===next.versionId&&
    c.sourceSha256===n.parent.sha256&&validList({...c,sha256:c.listSha256}));
   const matched=matchRestorationList(record.snapshot.layout.layers,matches??[],{versionId:next.versionId,sha256:n.parent.sha256},binding);
   if(!matched)return;
   const {entry,members,associations}=matched;
   const {bytes,mime}=await observations.image({projectId:project.id,pageId:page.id,sourceVersionId:next.versionId});
   if(digest(bytes)!==n.parent.sha256)return;
   const source={nodeId:next.id,versionId:next.versionId,sha256:n.parent.sha256,width:next.preview.width,height:next.preview.height,mime};
   const {id,version,rows,ordinaryTexts,artworkTexts}=entry;
   const list={id,version,rows,ordinaryTexts,artworkTexts,sha256:entry.listSha256,...observationEvidence(entry)};
   const root=evidenceRoot(service,project.id);
   for(const item of [source,{mime:'text/markdown',sha256:list.sha256}]){
    const file=evidenceFile(service,item);
    if(await present(join(root,file)))await readLayeredImageVersionEvidence(service,project.id,item);
    else{
     if(!freeze)return;
     const data=item===source?bytes:(await observations.download({projectId:project.id,pageId:page.id,
      sourceVersionId:source.versionId,componentRevision:list.id})).bytes;
     if(digest(data)!==item.sha256)return;
     await storeLayeredFile(service,root,file,data);
    }
   }
   return {source,list,members,associations};
  }
 }
 async function resolvedRestoration(project,ref,record,adoption,freeze=false){
  const {snapshot}=record,original=snapshot.restoration;
  const frozen=adoption?.attachedRestoration;
  const origin=original?.originalLayout??original;
  const isAttached=origin?.batchId||attachedLayout(project,ref);
  const verifiedCache=isAttached&&await verifiedArchivedEvidence(project,record);
  if(!frozen&&!original&&!isAttached&&!project.portableRecovery){
   try{return await inheritedRestoration(project,ref,record,freeze,adoption?.componentSource);}
   catch(e){if(!e.status||e.status>=500)throw e;return;}
  }
  if(!origin?.batchId||original.generated){
   const proof=frozen??original;
   if(proof&&!agreesWithSource(adoption?.componentSource,proof.source,proof.list??proof.missingList))
    throw unverifiedRestoration('与采用版整图或清单修订不一致');
   return proof;
  }
  const cached=original.originalLayout?original:null;
  const stored=await archivedRestoration(ref,snapshot),archived=stored?.evidence;
  const registered=registeredRestoration(project,ref,origin);
  const hasRegisteredList=registered?.listEntryId&&registered.listSha256;
  const cachedList=cached?.list??cached?.missingList;
  const verifiedSupplement=archived?.list&&await verifiedArchivedEvidence(project,stored);
  let baseline=frozen??cached;
  if(project.portableRecovery&&record.path&&cachedList&&!verifiedCache&&!hasRegisteredList&&!(frozen?.list??frozen?.missingList)){
   if(verifiedSupplement)baseline=archived;
   else{
    const {version}=await readAttachedVersion(origin,registered).catch(cause=>{
     if(!cause.status||cause.status>=500)throw cause;
     throw unverifiedRestoration(layoutFile+' 缺少可核对的原归档组件清单');
    });
    baseline={source:version.source,list:{id:version.listEntryId,sha256:version.list?.sha256,version:version.listVersion}};
   }
  }
  for(const evidence of new Set([cached,frozen,archived].filter(Boolean)))
   verifyAttachedRestoration(registered,origin,evidence,baseline,adoption?.componentSource,evidence===archived&&verifiedSupplement);
  if(archived?.list&&frozen){
   const {missingList,...available}=frozen;
   return {...available,list:archived.list};
  }
  return (archived?.list?archived:null)??frozen??archived??original;
 }

 function withoutUnverifiedList(cause,fallback){
  if(!cause.supplementalRestorationEvidence)throw cause;
  return fallback&&{...fallback,list:null};
 }

 const attachedLayout=(project,ref)=>project.canvasBatchAttachments?.find(item=>
  item.pageId===ref.pageId&&item.restorations?.some(value=>value.id===ref.versionId));

 // 历史版次按原尺寸留存。只有编辑视图和新保存版使用当前界面的设计坐标。
 function designSnapshot(page,snapshot){
  const {layout}=snapshot;
  if(layout.width===page.width&&layout.height===page.height)return snapshot;
  const layers=layersOnCanvas(page,layout,layout.layers);
  return {...snapshot,layout:{...layout,width:page.width,height:page.height,layers}};
 }

 async function snapshotFor(project,page,ref,node,attachmentArchive){
  const saved=await readSnapshot(ref);
  if(saved){
   // 恢复副本使用自己的标准范围。原归档及已签名快照按历史字节保留。
   if(project.portableRecovery){
    const {assets,revisionHistory=[]}=saved.snapshot;
    for(const item of [...assets,...revisionHistory]){
     if(!item.preferredVersion||item.preferredVersion.projectId===project.id)continue;
     const known=project.versions.find(v=>v.id===item.versionId&&v.componentId===item.componentId&&v.sha256===item.sha256);
     if(known?.preferredVersion?.projectId===project.id)item.preferredVersion=known.preferredVersion;
    }
   }
   return saved;
  }
  if(node?.legacyLayoutKey){
   const legacy=await readLegacyLayout(project,page,node.legacyLayoutKey);
   return {snapshot:await writeLayeredImageVersionSnapshot(service,ref,legacy)};
  }
  const attached=node?.kind==='layered'&&attachedLayout(project,ref);
  if(attached){
   const originalLayout={batchId:attached.batchId,itemId:attached.itemId,versionId:ref.versionId};
   const registered=attached.restorations.find(value=>value.id===ref.versionId);
   const {version,assetBytes}=await readAttachedVersion(originalLayout,registered);
   const assets=[];
   for(const asset of version.assets){
    const bytes=await assetBytes(asset,attachmentArchive?{cache:false}:undefined);
    const frozen=describeLayeredAsset(service,bytes,asset.versionId,asset.componentId,asset.sha256);
    if(attachmentArchive)attachmentArchive.add('image-version-canvas/assets/'+frozen.sha256+'.png',bytes);
    else await store(assetsRoot(service,project.id),frozen.sha256+'.png',bytes);
    assets.push({...asset,...frozen});
   }
   return {snapshot:{layout:version.layout,assets,restoration:await freezeAttachedRestoration(project.id,originalLayout,version,attachmentArchive)}};
  }
  if(!node?.preview.url||!node.preview.sha256)throw error('这个图版的分层内容暂不可读。',404);
  let bytes,mime;
  if(node.preview.url.startsWith('/api/canvas/component-observation/image?')){
   ({bytes,mime}=await observations.image({projectId:project.id,pageId:page.id,sourceVersionId:node.id}));
  }else{
   const archive=await readArchive?.(node.preview.url);
   if(!archive)throw error('回接整图的原始素材暂不可读。',404);
   ({bytes,mime}=archive);
  }
  if(digest(bytes)!==node.preview.sha256)throw error('整图与所选图版的摘要不符。');
  const {png,width,height}=await decodeImportImage(service,bytes,{'image/jpeg':'jpeg','image/webp':'webp'}[mime]??'png');
  const versionId=stableId(ref.versionId,'底图素材'),componentId=stableId(versionId,'底图组件');
  const instances=[{id:stableId(ref.versionId,'底图图层'),type:'image',name:node.name.slice(0,120),componentId,versionId,
   ...visualCanvasPlacement(page,{width,height}),rotation:0,visible:true,locked:true}];
  const asset=await storeAsset(project.id,png,versionId,componentId);
  return {snapshot:{layout:describePageLayout(project,{id:page.id,name:page.name,width:page.width,height:page.height,groups:[],instances}),assets:[asset]}};
 }

 async function versionContext(ref){
  requireRef(ref);
  const project=await service.readCanvasProject(ref.projectId),page=service.pageFor(project,ref.pageId);
  const canvas=imageVersionCanvas(project,page.id,{includeDeleted:true});
  const node=byVersion(canvas.nodes,ref),directory=versionRoot(service,ref);
  if(!node&&!linked(canvas,ref)&&!linked(storedGraph(page),ref)&&!await present(join(directory,'preview.png')))
   throw error('该图版已有新保存版，请重新打开。',404);
  return {project,page,node};
 }

 async function load(ref){
  const {project,page,node}=await versionContext(ref);
  return {project,page,...await snapshotFor(project,page,ref,node)};
 }

 async function decorate(node,ref,{local=false}={}){
  if(!local&&!node.preview.layoutUrl)return node;
  const version=versionRoute(ref),directory=versionRoot(service,ref);
  const [full,thumb]=await Promise.all([present(join(directory,'preview.png')),present(join(directory,'thumbnail.png'))]);
  return {...node,preview:{...node.preview,layoutUrl:version+'/layers',
   ...(full?{url:version+'/preview'}:{}),
   ...(thumb?{thumbnailUrl:version+'/thumbnail',status:'ready'}:{status:'pending'})}};
 }

 async function decorateCanvas(project,page){
  const canvas=graph(project,page);
  const nodes=await Promise.all(canvas.nodes.map(node=>decorate(node,refFor(project,page,node),{local:node.layeredSnapshot})));
  const adoption=imageVersionAdoption(page),marker=adoption&&{nodeId:adoption.nodeId,versionId:adoption.versionId};
  if(adoption?.kind==='layered'){
   const ref={projectId:project.id,pageId:page.id,nodeId:adoption.nodeId,versionId:adoption.versionId};
   requireRef(ref);
   try{
    const record=await readSnapshot(ref);
    const restoration=record&&await resolvedRestoration(project,ref,record,adoption);
    if(restoration?.list){
     await readLayeredImageVersionEvidence(service,ref.projectId,{mime:'text/markdown',sha256:restoration.list.sha256});
     marker.hasList=true;
    }
   }catch(cause){if(!cause.status||cause.status>=500)throw cause;}
  }
  return {...canvas,nodes,designSize:{width:page.width,height:page.height},adoption:marker,adoptedVersionId:storedGraph(page).adoptedVersionId??adoption?.versionId??null};
 }

 // A superseded snapshot can be removed after saving. Only trust layer metadata
 // issued by this service for the same node, never arbitrary client fields.
 const historyKey=randomBytes(32);
 const signLayer=(ref,layer,asset)=>createHmac('sha256',historyKey)
  .update(JSON.stringify([ref.projectId,ref.pageId,ref.nodeId,layer,asset])).digest('hex');

 function checkedLayers(layers,previous,assets,explicitGroups){
  if(!Array.isArray(layers)||layers.length>2000)throw error('请选择有效的图层清单。',400);
  const ids=new Set(),prior=new Map(previous.layers.map(layer=>[layer.id,layer]));
  return layers.map(layer=>{
   if(!layer||!validId(layer.id)||ids.has(layer.id)||!['image','text'].includes(layer.type)||
    typeof layer.name!=='string'||!layer.name.trim()||layer.name.length>120||
    ![layer.x,layer.y].every(value=>numeric(value,-100000,100000))||
    ![layer.width,layer.height].every(value=>numeric(value,0.01,100000))||!numeric(layer.rotation,-3600,3600))
    throw error('图层名称、位置或尺寸无效。',400);
   ids.add(layer.id);
   const old=prior.get(layer.id),asset=assets.find(item=>item.versionId===layer.versionId);
   if(old&&old.type!==layer.type||layer.type==='image'&&(!asset||asset.componentId!==layer.componentId))
    throw error('图片图层没有对应的已保存素材或类型发生变化。',400);
   if(layer.type==='text'&&(typeof layer.content!=='string'||layer.content.length>10000))
    throw error('普通文字最多可保存 10000 字。',400);
   const {z,effectiveVisible,effectiveLocked,...existing}=old??{};
   const {id,type,name,x,y,width,height,rotation}=layer;
   const result={...existing,...resizedLayerGeometry(old,width,height),id,type,name,x,y,width,height,rotation,visible:layer.visible!==false,locked:layer.locked===true};
   if(existing.placementId){
    if(layer.placementId!==undefined&&layer.placementId!==existing.placementId||
      layer.controlId!==undefined&&layer.controlId!==existing.controlId)throw error('实例已变化，请核对当前页作用层。',400);
    if(layer.presentation!==undefined)result.presentation=updatedPresentation(existing.presentation,layer.presentation,message=>error(message,400));
    if(layer.interactable!==undefined)result.interactable=layer.interactable;
   }
   if(explicitGroups){
    if(layer.groupId===undefined)delete result.groupId;
    else result.groupId=layer.groupId;
   }
   if(type==='image')return {...result,versionId:asset.versionId,componentId:asset.componentId};
   if(layer.style!==undefined&&(!layer.style||typeof layer.style!=='object'||Array.isArray(layer.style)))
    throw error('文字样式无效。',400);
   const style=existing.style??defaultImageVersionTextStyle,role=layer.role??existing.role??'ordinary';
   const changes=Object.fromEntries(Object.entries(layer.style??{}).filter(([key,value])=>!isDeepStrictEqual(style[key],value)));
   service.validateText({style:changes,...(role!==existing.role?{role}:{})});
   return {...result,...textRoleChange(existing,role),role,content:layer.content,style:{...style,...changes}};
  });
 }

 function checkedGroups(groups,prior){
  if(!Array.isArray(groups)||groups.length>1000)throw error('分组数据无效。',400);
  return groups.map(group=>{
   if(!group||!validId(group.id)||typeof group.name!=='string'||!group.name.trim()||group.name.length>120||
    ['locked','visible'].some(key=>key in group&&typeof group[key]!=='boolean'))
    throw error('分组标识、名称或状态无效。',400);
   const saved=prior.find(item=>item.id===group.id);
   return {...saved,id:group.id,name:group.name,visible:group.visible!==false,locked:group.locked===true};
  });
 }

 async function publishSnapshot(ref,snapshot){
  await store(versionRoot(service,ref),'layout.json',Buffer.from(JSON.stringify(snapshot)));
 }

 const signUpload=(ref,operationId,asset)=>createHmac('sha256',historyKey)
  .update(JSON.stringify(['layer-upload',ref.projectId,ref.pageId,ref.nodeId,ref.versionId,operationId,asset])).digest('hex');

 async function revisionFor(ref,snapshot,input){
  const layer=snapshot.layout.layers.find(item=>item.id===input.instanceId);
  if(!layer)throw error('原图层已变化，请重新选择。');
  assertEditable(snapshot.layout,[layer],fieldError);
  const parent=snapshot.assets.find(item=>item.versionId===layer.versionId);
  const result=await inspectRevision(service,layer,parent,()=>asset(ref.projectId,parent.sha256),input);
  return {layer,parent,result};
 }

 async function uploadImage(ref,{operationId,id,componentId,png}){
  requireRef(ref);
  if(![operationId,id,componentId].every(validId)||typeof png!=='string')throw error('请选择有效的 PNG 图片。',400);
  const project=await service.readCanvasProject(ref.projectId),page=service.pageFor(project,ref.pageId);
  if(!byVersion(graph(project,page).nodes,ref))throw error('图版已更新，请从画布重新打开后再保存。');
  const asset=await storeAsset(project.id,Buffer.from(png,'base64'),id,componentId);
  return {id,componentId,asset,signature:signUpload(ref,operationId,asset)};
 }

 async function save(ref,input,branch){
  requireRef(ref);
  if(!validId(input?.operationId)||input.images!==undefined&&!Array.isArray(input.images))
   throw error('保存操作标识或素材无效。',400);
  return service.candidateOperation(ref.projectId,async()=>{
   await service.open(ref.projectId,{onlyIfClosed:true});
   const project=service.current(ref.projectId),page=service.pageFor(project,ref.pageId),revision=project.revision;
   const canvas=graph(project,page),stored=storedGraph(page);
   const adoptedVersionId=stored.adoptedVersionId??canvas.nodes.find(node=>node.id===canvas.adoptedNodeId)?.versionId??null;
   const adoption=canvas.adoptedLayered?.nodeId===ref.nodeId&&canvas.adoptedLayered.versionId===ref.versionId;
   const nodeId=branch?stableId(ref.nodeId,input.operationId,'分层节点'):ref.nodeId;
   const versionId=stableId(nodeId,input.operationId,'分层保存版');
   const nextRef={...ref,nodeId,versionId};
   const repeated=byVersion(canvas.nodes,nextRef);
   if(repeated)return {node:await decorate(repeated,nextRef,{local:true}),revision,imageVersionCanvas:stored,
    ...assetRecords((await readSnapshot(nextRef)).snapshot)};
   const source=byVersion(canvas.nodes,ref);
   if(!source)throw error('图版已更新，请从画布重新打开后再保存。');
   if(input.designSize&&(input.designSize.width!==page.width||input.designSize.height!==page.height))
    throw error('界面设计尺寸已变化，请重新打开分层稿后核对。',409);
   const record=await snapshotFor(project,page,ref,source),snapshot=designSnapshot(page,record.snapshot);
   const nextAssets=[...snapshot.assets,...(snapshot.revisionHistory??[])],priorLayers=[...snapshot.layout.layers];
   if(input.restore!==undefined&&(!Array.isArray(input.restore)||input.restore.length>2000))
    throw error('图层恢复记录无效。',400);
   for(const item of input.restore??[]){
    if(!item?.layer||item.signature!==signLayer(ref,item.layer,item.asset)||priorLayers.some(layer=>layer.id===item.layer.id))
     throw error('无法核对原图层，请重新打开分层稿。',400);
    priorLayers.push(item.layer);
    if(item.asset&&!nextAssets.some(asset=>asset.versionId===item.asset.versionId)){
     await asset(ref.projectId,item.asset.sha256);
     nextAssets.push(item.asset);
    }
   }
   const components=new Set(nextAssets.map(asset=>asset.componentId)),standards=[];
   for(const upload of input.images??[]){
    const componentId=upload?.componentId??upload?.id;
    if(!validId(upload?.id)||componentId!==upload.id&&!components.has(componentId))
     throw error('请选择有效的 PNG 图片。',400);
    if(nextAssets.some(item=>item.versionId===upload.id))throw error('上传素材标识与已有版本冲突。',400);
    let png=upload.png;
    if(typeof png!=='string'){
     const staged=upload.asset;
     if(!staged||staged.versionId!==upload.id||staged.componentId!==componentId||
       upload.signature!==signUpload(ref,input.operationId,staged))
      throw error('无法核对分项上传的图层素材，请重试。',400);
     if(!upload.revision){
      await asset(project.id,staged.sha256);
      nextAssets.push(staged);
      continue;
     }
     png=(await asset(project.id,staged.sha256)).toString('base64');
    }
    if(upload.revision){
     const {layer,parent,result}=await revisionFor(ref,snapshot,{...upload.revision,png});
     const targets=input.layers?.filter(item=>item.versionId===upload.id);
     if(targets?.length!==1||targets[0].id!==layer.id||layer.componentId!==componentId||result.preview.same)
      throw error('请核对当前实例和修订内容。');
     const saved=await storeAsset(project.id,result.bytes,upload.id,componentId);
     const metadata=revisionMetadata(layer,parent,result,{...ref,operationId:input.operationId,mode:upload.revision.mode,
      preferred:upload.revision.preferred},project);
     // 工程落盘前中断时，本次操作的不可变分层稿可能已写好。沿用首次时间，整份快照仍需逐字节核对。
     const staged=(await readSnapshot(nextRef))?.snapshot.assets.find(item=>item.versionId===upload.id);
     if(staged?.artRevision?.candidateId===input.operationId)metadata.artRevision.importedAt=staged.artRevision.importedAt;
     if(metadata.preferredVersion){
      if(project.versions.some(v=>v.id===upload.id))throw error('手修标准与已有工程版本冲突，请重新导入。');
      await storeVerifiedProjectFile(service,join(await realpath(service.directory(project.id)),'assets'),upload.id+'.png',result.bytes);
      const {versionId,...asset}=saved;
      standards.push({name:layer.name,version:{id:versionId,...asset,...metadata,
       originalFile:'assets/'+versionId+'.png',createdAt:metadata.artRevision.importedAt}});
     }
     nextAssets.push({...saved,...metadata});
    }else{
     nextAssets.push(await storeAsset(project.id,Buffer.from(png,'base64'),upload.id,componentId));
    }
   }
   const explicitGroups=input.groups!==undefined;
   const instances=checkedLayers(input.layers,{layers:priorLayers},nextAssets,explicitGroups);
   const conflict=controlIssue(instances);
   if(conflict)throw error(conflict,400);
   const {width,height}=snapshot.layout;
   const previous={instances:structuredClone(snapshot.layout.layers),groups:structuredClone(snapshot.layout.groups??[])};
   if(explicitGroups)removeDegenerateGroups(previous,{preserveState:true});
   const organization={instances,groups:explicitGroups?checkedGroups(input.groups,previous.groups):structuredClone(previous.groups)};
   const next=new Map(instances.map(layer=>[layer.id,layer]));
   const groupState={...previous,groups:previous.groups.map(group=>
    organization.groups.some(item=>item.id===group.id&&item.locked===false)?{...group,locked:false}:group)};
   for(const layer of previous.instances){
    const updated=next.get(layer.id);
    if(!updated){assertEditable(previous,[layer],fieldError);continue;}
    // Lock and visibility can be toggled explicitly. Layout and content follow the effective lock.
    const changed=['name','x','y','width','height','rotation','componentId','versionId','content','groupId','interactable'].some(key=>updated[key]!==layer[key])||
     !isDeepStrictEqual(updated.presentation,layer.presentation)||
     layer.type==='text'&&(updated.role!==(layer.role??'ordinary')||!isDeepStrictEqual(updated.style,layer.style??defaultImageVersionTextStyle));
    if(changed)assertEditable(groupState,[{...layer,locked:layer.locked&&updated.locked}],fieldError);
   }
   for(const unit of layerStackUnits(previous.instances)){
    const members=unit.layers.filter(layer=>next.has(layer.id));
    if(members.length<2)continue;
    const order=instances.filter(layer=>layer.groupId===unit.id&&members.some(member=>member.id===layer.id));
    const preserved=members.filter(layer=>next.get(layer.id).groupId===unit.id);
    if(order.some((layer,index)=>layer.id!==preserved[index]?.id))
     assertEditable(groupState,members.map(layer=>({...layer,locked:layer.locked&&next.get(layer.id).locked})),fieldError);
   }
   if(!explicitGroups)removeDegenerateGroups(organization,{preserveState:true});
   validateLayerOrganization(organization,fieldError);
   const priorAdoption=stored.adoptions?.find(item=>item.nodeId===ref.nodeId&&item.versionId===ref.versionId);
   const restoration=await resolvedRestoration(project,ref,record,priorAdoption,true).catch(cause=>
    withoutUnverifiedList(cause,snapshot.restoration));
   const used=new Set(instances.map(item=>item.versionId));
   const protectedIds=new Set();
   for(const item of nextAssets)if(item.origin==='manual-revision'){
    protectedIds.add(item.versionId);
    protectedIds.add(item.parentVersionId);
   }
   const revisionHistory=nextAssets.filter(item=>protectedIds.has(item.versionId)&&!used.has(item.versionId));
   for(const item of snapshot.revisionHistory??[])if(used.has(item.versionId))await asset(project.id,item.sha256);
   const nextSnapshot={...snapshot,...(protectedIds.size?{revisionHistory}:{}),...(restoration?{restoration}:{}),
    layout:describePageLayout(project,{id:page.id,name:page.name,width,height,groups:organization.groups,instances},revision+1),
    assets:nextAssets.filter(asset=>used.has(asset.versionId))};
   const {legacyLayoutKey,...sourceMetadata}=source;
   const node={...(branch?{}:sourceMetadata),id:nodeId,versionId,kind:'layered',...layerCapabilities(nextSnapshot.layout.layers),layeredSnapshot:true,status:'分层稿',
    name:branch?source.name+' · 分层分支':source.name,
    parent:branch?{nodeId:ref.nodeId,versionId:ref.versionId,...(source.kind==='layered'?
     {layoutSha256:record.sha256??digest(JSON.stringify(record.snapshot))}:{sha256:source.preview.sha256})}:source.parent,
    preview:{width,height}};
   const keepLayout=!branch&&source.kind==='layered'&&!!(node.requiredFeatures?.some(key=>!project.requiredFeatures?.includes(key))||protectedIds.size||source.componentRestoration||snapshot.restoration?.list||
    project.canvasComponentLists?.some(list=>list.pageId===page.id&&list.sourceVersionId===source.parent?.nodeId));
   if(keepLayout)node.componentLayoutHistory=[...(source.componentLayoutHistory??[]),ref.versionId];
   if(!record.path&&(keepLayout||branch||adoption||linked(stored,ref)||linked(canvas,ref)))await publishSnapshot(ref,record.snapshot);
   await publishSnapshot(nextRef,nextSnapshot);
   const nodes=[...(stored.nodes??[])];
   const index=nodes.findIndex(item=>item.id===nodeId);
   if(index<0)nodes.push(node);else nodes[index]=node;
   const p=await service.save(project.id,{imageVersionCanvas:{pageId:page.id,standards,manualRevision:input.images?.some(image=>image.revision),graph:{...stored,nodes,
    currentOriginalId:canvas.currentOriginalId,adoptedNodeId:canvas.adoptedNodeId,adoptedVersionId}}},revision);
   const directory=versionRoot(service,ref);
   if(!branch&&!keepLayout&&!adoption&&source.layeredSnapshot&&!linked(stored,ref)&&!linked(canvas,ref)&&!await present(join(directory,'preview.png'))){
    await Promise.all(['layout.json','thumbnail.png'].map(name=>rm(join(directory,name),{force:true}).catch(()=>{})));
   }
   return {node:await decorate(node,nextRef,{local:true}),revision:p.revision,imageVersionCanvas:storedGraph(service.pageFor(p,ref.pageId)),
    ...assetRecords(nextSnapshot)};
   function assetRecords({assets,revisionHistory}){
    return {assets,...(revisionHistory?{revisionHistory}:{})};
   }
  });
 }

 async function image(ref,thumbnail,input){
  requireRef(ref);
  const directory=versionRoot(service,ref),file=thumbnail?'thumbnail.png':'preview.png',path=join(directory,file);
  if(input===undefined){
   await service.readCanvasProject(ref.projectId);
   if(!await present(path))throw error('该版预览正在更新。',404);
   return readSource(service,path,imageLimit,await realpath(directory));
  }
  return service.candidateOperation(ref.projectId,async()=>{
   const {project,page,snapshot,path:layoutPath}=await load(ref),{width,height}=snapshot.layout;
   if(thumbnail&&!byVersion(graph(project,page).nodes,ref))throw error('该版缩略图已由新保存版代替。',404);
   const scale=thumbnail?Math.min(1,320/Math.max(width,height)):1;
   const expected={width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
   const bytes=typeof input.png==='string'?Buffer.from(input.png,'base64'):null,actual=pngSize(bytes);
   if(actual.width!==expected.width||actual.height!==expected.height)throw error('合成预览与图版画幅不符。',400);
   let png=await present(path)?await readSource(service,path,imageLimit,await realpath(directory)):null;
   if(!png){
    if(!thumbnail&&!layoutPath)await publishSnapshot(ref,snapshot);
    await store(directory,file,bytes);
    png=bytes;
   }
   return {...expected,url:versionRoute(ref)+(thumbnail?'/thumbnail':'/preview'),sha256:digest(png)};
  });
 }

 async function readOriginalRestorationList(originalLayout,list,{cache=false,readList}={}){
  const {batchId,itemId,versionId}=originalLayout;
  let bytes;
  try{bytes=await workbenchLayout.list(batchId,itemId,versionId,{cache});}
  catch(cause){
   if(!readList||!cause.status||cause.status>=500)throw cause;
   bytes=await readList();
  }
  if(digest(bytes)!==list.sha256)throw error('回接清单与原登记摘要不一致。');
  return bytes;
 }

 async function freezeAttachedRestoration(projectId,originalLayout,saved,archive){
  const {batchId,itemId,versionId}=originalLayout,scope=[batchId,itemId,versionId];
  const version=saved??(await workbenchLayout.readEditableVersion(...scope)).version;
  const {source,list,members}=version;
  async function capture(item,suffix,read){
   const name=evidenceFile(service,item),directory=evidenceRoot(service,projectId);
   let bytes,local;
   try{
    local=await present(join(directory,name));
    bytes=local?await readLayeredImageVersionEvidence(service,projectId,item):await read();
    if(digest(bytes)!==item.sha256)throw error('图版还原依据的摘要已变化。');
   }catch(cause){
    if(!cause.status||cause.status>=500)throw cause;
    archive?.omit(archive.path+'/'+suffix,cause,versionId);
    return false;
   }
   if(archive){
    archive.add('image-version-canvas/evidence/'+name,bytes);
    const path=archive.path+'/'+suffix;
    if(!local&&archive.pending?.has(path)&&!(archive.liveList&&suffix==='components.md'))
     archive.omit(path,error('原文件已可核对，请重新备份并恢复工程以补齐当前副本的证据。'),versionId);
    else archive.resolve(path);
   }else await store(directory,name,bytes);
   return true;
  }
  if(source.sha256&&source.mime)await capture(source,'source',async()=> (await workbenchLayout.image(...scope,undefined,{cache:!archive})).bytes);
  const listReady=list&&await capture({mime:'text/markdown',sha256:list.sha256},'components.md',()=>
   readOriginalRestorationList(originalLayout,list,{cache:!archive,readList:archive?.readList}));
  const listEvidence=list?{...list,id:version.listEntryId,version:version.listVersion}:null;
  return {source,members,originalLayout,list:listReady?listEvidence:null,
   ...(list&&!listReady?{missingList:listEvidence}:{})};
 }

 async function readAttachedVisual(projectId,visual){
  const {sha256,width,height}=visual;
  if(!validHash(sha256))throw error('回接整图缺少可核对的摘要。');
  const directory=evidenceRoot(service,projectId);
  for(const mime of ['image/png','image/jpeg','image/webp']){
   const filePath=join(directory,evidenceFile(service,{mime,sha256}));
   if(!await present(filePath))continue;
   const bytes=await readLayeredImageVersionEvidence(service,projectId,{mime,sha256});
   const size=width&&height?{width,height}:mime==='image/png'?pngSize(bytes):
    await decodeImportImage(service,bytes,mime==='image/webp'?'webp':'jpeg');
   return {bytes,mime,width:size.width,height:size.height,filePath};
  }
  const original=await readArchive(visual.url);
  if(!original||digest(original.bytes)!==sha256)throw error('回接整图与原登记摘要不一致。');
  return original;
 }

 async function attachedListBytes(projectId,{batchId,itemId,sourceSha256:originalSha256,list}){
  const {id,sha256,sourceSha256,version,status,url}=list??{};
  if(status!=='confirmed'||![batchId,itemId,id].every(validId)||![originalSha256,sourceSha256,sha256].every(validHash)||
   url!==`/api/batch-workbench/${batchId}/resume/${id}/list`)
   throw error('回接清单缺少可核对的确认登记。',404);
  const item={mime:'text/markdown',sha256};
  if(await present(join(evidenceRoot(service,projectId),evidenceFile(service,item))))
   return readLayeredImageVersionEvidence(service,projectId,item);
  const {bytes}=await readBatchList(batchId,id,{itemId,originalSha256,sourceSha256,sha256,version});
  if(digest(bytes)!==sha256)throw error('回接清单与原登记摘要不一致。');
  return bytes;
 }

 async function attachedList(projectId,batchId,itemId,listId){
  if(![projectId,batchId,itemId,listId].every(validId))throw error('请选择已回接的组件清单。',404);
  const project=await service.readCanvasProject(projectId),record=project.canvasBatchAttachments?.find(item=>
   item.batchId===batchId&&item.itemId===itemId&&item.list?.id===listId);
  if(!record)throw error('此工程没有回接这份组件清单。',404);
  return attachedListBytes(projectId,record);
 }

 function attachedListFallback(projectId,attachment,restoration){
  const {list}=attachment;
  if(list?.status==='confirmed'&&list.id===restoration.listEntryId&&list.sha256===restoration.listSha256&&
   list.sourceSha256===restoration.sourceSha256)
   return ()=>attachedListBytes(projectId,attachment);
 }

 async function archiveAttachments(project,add,resolve,pending){
  const omitted=new Map();
  const pages=new Map([...project.pages,...(project.deletedPages??[]).map(record=>record.page)].map(page=>[page.id,page]));
  const omit=(path,cause,versionId)=>omitted.set(path,{kind:'image-version-attachment',path,versionId,reason:cause.message});
  async function collect(path,versionId,read){
   try{await read();resolve(path);}
   catch(cause){
    if(cause.backupConflict||!cause.status||cause.status>=500)throw cause;
    omit(path,cause,versionId);
   }
  }
  for(const attachment of project.canvasBatchAttachments??[]){
   const {pageId,batchId,itemId,list,visual,restorations}=attachment;
   const page=pages.get(pageId);
   if(!page)continue;
   if(visual?.url&&(!pending||pending.has(visual.url)))await collect(visual.url,visual.id,async()=>{
    const {mime,bytes}=await readAttachedVisual(project.id,visual);
    add('image-version-canvas/evidence/'+evidenceFile(service,{mime,sha256:visual.sha256}),bytes);
   });
   if(list?.status==='confirmed'&&list.url)await collect(list.url,list.id,async()=>{
    const bytes=await attachedListBytes(project.id,attachment);
    add('image-version-canvas/evidence/'+evidenceFile(service,{mime:'text/markdown',sha256:list.sha256}),bytes);
   });
   for(const restoration of restorations??[]){
    if(restoration.status==='partial'||!restoration.url)continue;
    if(pending&&![restoration.url,restoration.url+'/source',restoration.url+'/components.md'].some(path=>pending.has(path)))continue;
    const ref={projectId:project.id,pageId,nodeId:restoration.id,versionId:restoration.id};
    await collect(restoration.url,restoration.id,async()=>{
     requireRef(ref);
     const path=versionFilePath(ref,layoutFile);
     const record=await readSnapshot(ref);
     const readList=attachedListFallback(project.id,attachment,restoration);
     const archive={add,omit,resolve,pending,path:restoration.url,liveList:!record,readList};
     const components=restoration.url+'/components.md';
     const keepPending=()=>omit(components,error('原清单已可核对，请重新备份并恢复工程以补齐当前副本的分层清单证据。'),restoration.id);
     if(!record){
      const {snapshot}=await snapshotFor(project,page,ref,{kind:'layered'},archive);
      add(path,Buffer.from(JSON.stringify(snapshot)));
      return;
     }
     const previous=record.snapshot.restoration,original=previous?.originalLayout??previous;
     if(!original||original.batchId!==batchId||original.itemId!==itemId||original.versionId!==restoration.id)
      throw error('回接分层依据与原登记版次不一致。');
     const cached=await resolvedRestoration(project,ref,record);
     const descriptive=cached?.originalLayout?cached:null;
     let version;
     if(!descriptive?.list){
      try{({version}=await readAttachedVersion(original,restoration));}
      catch(cause){if(!descriptive||!cause.status||cause.status>=500)throw cause;}
     }
     if(!version){
      const expectedList=descriptive.list??descriptive.missingList??(readList?{id:list.id,sha256:list.sha256,version:list.version}:null);
      if(!expectedList&&validHash(restoration.listSha256)&&validId(restoration.listEntryId))
       omit(restoration.url+'/components.md',error('此分层保存版已登记组件清单，原清单证据暂不可核对。'),restoration.id);
      version={source:descriptive.source,members:descriptive.members,list:expectedList,listEntryId:expectedList?.id,listVersion:expectedList?.version};
     }
     const archived=await freezeAttachedRestoration(project.id,original,version,archive);
     if(!descriptive){
      add(versionFilePath(ref,'restoration.json'),Buffer.from(JSON.stringify(archived)));
      if(pending&&archived.list)keepPending();
     }else if(!descriptive.list&&archived.list){
      if(pending)keepPending();
      else add(versionFilePath(ref,supplement),Buffer.from(JSON.stringify(archived)));
     }
    });
   }
  }
  return [...omitted.values()];
 }

 async function adopt(ref){
  requireRef(ref);
  return service.candidateOperation(ref.projectId,()=>adoptLocked(ref));
 }
 // 集中审核已持有工程锁，将审核记录与采用版本一次写入。
 async function adoptLocked(ref,qualityReviews,prepareOnly=false){
   requireRef(ref);
   await service.open(ref.projectId,{onlyIfClosed:true});
   const project=service.current(ref.projectId),page=service.pageFor(project,ref.pageId),revision=project.revision;
   const canvas=graph(project,page),stored=storedGraph(page),previous=canvas.nodes.find(n=>n.id===ref.nodeId)?.kind==='layered'?canvas.adoptedLayered:canvas.adoptedWhole;
   const expected=ref.expectedAdoptedVersionId===undefined?ref.expectedWholeId:ref.expectedAdoptedVersionId;
   if(expected!==undefined&&(previous?.implicit?null:previous?.versionId??null)!==expected)
    throw error(canvas.nodes.find(n=>n.id===ref.nodeId)?.kind==='layered'?'已采用分层稿发生变化，请刷新审核。':'已采用整图发生变化，请刷新审核。');
   const repeated=!previous?.implicit&&previous?.nodeId===ref.nodeId&&previous.versionId===ref.versionId;
   const node=byVersion(canvas.nodes,ref);
   if(!node&&!repeated)throw error('该图版已有新保存版，请重新核对后采用。');
   const saved=stored.adoptions?.findLast(item=>item.versionId===ref.versionId&&item.nodeId===ref.nodeId);
   const {name,kind}=node??previous;
   let componentSource,attachedRestoration,designSize={width:page.width,height:page.height};
   if(kind==='layered'){
    const record=await snapshotFor(project,page,ref,node),{snapshot}=record;
    const restoration=await resolvedRestoration(project,ref,record,saved,true);
    if(restoration?.originalLayout||restoration&&!snapshot.restoration)attachedRestoration=restoration;
    else if(restoration?.batchId&&!project.portableRecovery){
     const origin=restoration;
     const registered=registeredRestoration(project,ref,origin);
     if(!registered)throw unverifiedRestoration('缺少原保存版次登记');
     const {version}=await readAttachedVersion(origin,registered);
     attachedRestoration=await freezeAttachedRestoration(project.id,origin,version);
    }
    const {source,list}=attachedRestoration??restoration??{};
    if(list)await readLayeredImageVersionEvidence(service,ref.projectId,{mime:'text/markdown',sha256:list.sha256});
    if(source?.versionId)componentSource={versionId:source.versionId,sha256:source.sha256,...listIdentity(list),listVersion:list?.version};
    if(!record.path)await publishSnapshot(ref,snapshot);
    if(repeated){
     if(!prepareOnly)return previous;
     if(!attachedRestoration||saved?.attachedRestoration)return null;
     const supplemented=structuredClone(stored);
     for(const a of [...supplemented.adoptions??[],supplemented.adoptedLayered]){
      if(a?.nodeId!==node?.id||a.versionId!==ref.versionId)continue;
      a.attachedRestoration=attachedRestoration;
      a.componentSource={...a.componentSource,...componentSource};
     }
     return supplemented;
    }
    designSize={width:snapshot.layout.width,height:snapshot.layout.height};
   }else{
    if(repeated)return previous;
    const target={projectId:project.id,pageId:page.id,sourceVersionId:node.versionId};
    const {bytes,mime}=await observations.image(target);
    if(digest(bytes)!==node.preview.sha256)throw error('整图与所选图版的摘要不符。');
    const file=evidenceFile(service,{mime,sha256:node.preview.sha256});
    await store(evidenceRoot(service,project.id),file,bytes);
    componentSource={versionId:node.versionId,name,sha256:node.preview.sha256,
     width:node.preview.width,height:node.preview.height,file:'image-version-canvas/evidence/'+file,mime};
   }
   const adoption=saved?{...saved,...(attachedRestoration&&!saved.attachedRestoration?{
    attachedRestoration,componentSource:{...saved.componentSource,...componentSource}}:{})}:
    {nodeId:ref.nodeId,versionId:ref.versionId,name,kind,adoptedAt:new Date().toISOString(),componentSource,
    ...(designSize?{designSize}:{}),...(attachedRestoration?{attachedRestoration}:{})};
   const nextGraph=withImageVersionAdoption(stored,adoption);
   if(qualityReviews)nextGraph.qualityReviews=qualityReviews;
   if(prepareOnly)return nextGraph;
   await service.save(project.id,{imageVersionCanvas:{pageId:page.id,graph:nextGraph}},revision);
   return adoption;
 }

 async function asset(projectId,hash){
  if(!validId(projectId)||!validHash(hash))throw error('图层素材标识无效。',400);
  await service.readCanvasProject(projectId);
  const directory=assetsRoot(service,projectId);
  const bytes=await readSource(service,join(directory,hash+'.png'),imageLimit,await realpath(directory));
  if(digest(bytes)!==hash)throw error('工程中冻结的图层素材已变化。');
  return bytes;
 }

 async function verifiedComponentList(project,page,ref,record){
  const adoption=storedGraph(page).adoptions?.find(item=>item.nodeId===ref.nodeId&&item.versionId===ref.versionId);
  const restoration=await resolvedRestoration(project,ref,record,adoption);
  const {list}=restoration??{};
  if(!list)throw error(restoration?.missingList||restoration?.originalLayout?
   '此分层保存版的原组件清单待核对。找回原清单后，请重新备份并恢复工程。':'此分层保存版没有对应的组件清单。',404);
  const evidence={mime:'text/markdown',sha256:list.sha256};
  const bytes=await readLayeredImageVersionEvidence(service,ref.projectId,evidence);
  return {restoration,list,bytes,filePath:join(evidenceRoot(service,ref.projectId),evidenceFile(service,evidence))};
 }

 async function verifiedOriginalListPath(project,ref,restoration,list){
  const origin=restoration.originalLayout;
  let path;
  if(origin){
   const registered=registeredRestoration(project,ref,origin);
   const {version}=await readAttachedVersion(origin,registered);
   if(!sameList({id:version.listEntryId,version:version.listVersion,sha256:version.list?.sha256},list))return null;
   path=version.list.path;
  }else if(restoration.source?.versionId){
   const original=await observations.download({projectId:ref.projectId,pageId:ref.pageId,
    sourceVersionId:restoration.source.versionId,componentRevision:list.id});
   if(original.archived)return null;
   path=original.filePath;
  }
  if(!path)return null;
  const registered=localPath(service,path),actual=await realpath(registered);
  if(relative(registered,actual)||digest(await readSource(service,actual,textLimit,dirname(actual)))!==list.sha256)return null;
  return actual;
 }

 // 初始生成版不一定有预览图，只在已登记的还原节点内部读取它作为手调对照。
 async function restorationEdits(project,page,node){
  const ref=refFor(project,page,node),initial={...ref,versionId:node.componentRestoration.id};
  requireRef(ref);requireRef(initial);
  const original=(await readSnapshot(initial))?.snapshot,saved=(await readSnapshot(ref))?.snapshot;
  if(!original||!saved||original.restoration?.generated?.id!==initial.versionId||
   saved.restoration?.generated?.id!==initial.versionId)
   throw error('原还原稿或手动保存版已缺失，请核对图版备份后重试。');
  return {baseline:original.automaticLayout??original.layout,saved};
 }
 // 节点按创建顺序排列，编辑旧节点时不会改变它的位置。
 async function latestEdit(project,page,candidates){
  let latest,revision=-1;
  for(const node of candidates){
   const ref=refFor(project,page,node);
   requireRef(ref);
   const value=(await readSnapshot(ref))?.snapshot.layout.revision;
   if(!Number.isSafeInteger(value))throw error('手动保存版缺失，请核对图版备份。');
   if(value>=revision){latest=node;revision=value;}
  }
  return latest;
 }
 async function revisionBoards(project,input){
  const boards=[];
  for(const page of project.pages){
   const canvas=graph(project,page);
   async function collect(node,historical=false){
    const ref=refFor(project,page,node);
    requireRef(ref);
    const record=historical?await readSnapshot(ref):await snapshotFor(project,page,ref,node);
    if(!record)return;
    const {snapshot}=record;
    const assets=new Map(snapshot.assets.map(item=>[item.versionId,item]));
    async function stage(rows,version,result,frame,updates){
     for(const id of new Set(rows.map(row=>row.from)))await asset(project.id,assets.get(id).sha256);
     const byId=new Map(rows.map(row=>[row.instanceId,row]));
     const instances=snapshot.layout.layers.map(layer=>byId.has(layer.id)?bindRevision(layer,byId.get(layer.id),frame):layer);
     const used=new Set(instances.map(item=>item.versionId));
     const versionId=stableId(node.id,input.operationId,'同步保存版'),nextRef={...ref,versionId};
     const saved=await storeAsset(project.id,result.bytes,version.id,version.componentId);
     const prior=(await readSnapshot(nextRef))?.snapshot.assets.find(item=>item.versionId===version.id);
     const {origin,protected:keep,reviewStatus,artRevision,preferredVersion}=version;
     const revision={...saved,origin,protected:keep,reviewStatus,parentVersionId:version.parentVersionId,
      artRevision:{...artRevision,importedAt:prior?.artRevision?.importedAt??artRevision.importedAt},preferredVersion};
     const all=[...snapshot.assets,...(snapshot.revisionHistory??[]),revision];
     for(const id of new Set(rows.filter(row=>row.color).map(row=>row.to))){
      const {variant,png}=updates.get(id);
      const asset=await storeAsset(project.id,png,id,variant.componentId);
      all.push({...asset,origin:variant.origin,reviewStatus:variant.reviewStatus,
       parentVersionId:version.id,recipe:variant.recipe});
     }
     const {width,height,groups}=snapshot.layout;
     const layout=describePageLayout(project,{id:page.id,name:page.name,width,height,groups:groups??[],instances},project.revision+1);
     if(!record.path)await publishSnapshot(ref,snapshot);
     await publishSnapshot(nextRef,{...snapshot,layout,assets:all.filter(item=>used.has(item.versionId)),
      revisionHistory:all.filter(item=>!used.has(item.versionId))});
     const {legacyLayoutKey,...metadata}=node;
     const after={...metadata,versionId,layeredSnapshot:true,status:'分层稿',preview:{width,height},
      componentLayoutHistory:[...(node.componentLayoutHistory??[]),ref.versionId]};
     const before=storedGraph(page).nodes?.find(item=>item.id===node.id)??null;
     return {pageId:page.id,nodeId:node.id,instanceIds:rows.map(row=>row.instanceId),before,after};
    }
    boards.push({page,node,layout:snapshot.layout,layers:snapshot.layout.layers,assets,stage,historical,
     snapshotDigest:digest(JSON.stringify(snapshot))});
   }
   for(const node of canvas.nodes){
    if(node.kind!=='layered')continue;
    if(node.legacyLayoutKey&&input.nodeId!==node.id)continue;
    try{await collect(node);}
    catch(cause){
     if(node.id===input.nodeId||!cause.status&&cause.code!=='ENOENT')throw cause;
     boards.push({page,node,unavailable:true});
    }
   }
   for(const entry of storedGraph(page).adoptions??[]){
    if(entry.kind==='layered')await collect({id:entry.nodeId,versionId:entry.versionId,name:entry.name},true);
   }
  }
  return boards;
 }

 async function syncRevision(ref,input){
  requireRef(ref);
  return service.protectHistoryDuring(ref.projectId,async()=>{
   const {projectId:id}=ref;
   await service.open(id,{onlyIfClosed:true});
   const project=service.current(id),revision=project.revision;
   const command={...input,...ref};
   if(replayRevision(service,project,command))return structuredClone(project);
   if(!validId(input.operationId))throw error('请重新核对修订选项。',400);
   const {snapshot}=await load(ref);
   const {layer,parent,result}=await revisionFor(ref,snapshot,input);
   if(result.preview.same||!Object.hasOwn(result.preview.frames,input.mode??'keep'))throw error('请核对修订内容。');
   const plan=await planRevision(service,project,command,result,parent);
   const version=manualVersion(id,layer,parent,result,command,project);
   return saveRevision(service,project,command,plan,version,result,revision);
  });
 }

 return {syncRevision,revisionBoards,async inspectRevision(ref,input){
  const {project,snapshot}=await load(ref);
  const {parent,result}=await revisionFor(ref,snapshot,input);
  if(!result.preview.same&&validId(input.operationId))
   result.preview.sync=(await planRevision(service,project,{...input,...ref},result,parent)).preview;
  return result.preview;
 },async qualityParent(ref,link,binding){
  return !!await verifiedLayerParent(ref,link,binding);
 },async qualitySnapshot(ref){
  requireRef(ref);
  const record=await readSnapshot(ref);
  if(!record)throw error('分层稿尚未保存到工程，请先核对图版。');
  if(!record.snapshot.restoration){
   const project=service.current(ref.projectId);
   const page=service.pageFor(project,ref.pageId);
   const adoption=storedGraph(page).adoptions?.findLast(a=>a.nodeId===ref.nodeId&&a.versionId===ref.versionId);
   const restoration=await resolvedRestoration(project,ref,record,adoption);
   if(restoration)record.snapshot.restoration=restoration;
  }
  return record.snapshot;
 },async saveQualitySnapshot(ref,snapshot,generated){
  requireRef(ref);
  for(const [hash,bytes] of generated){
   if(digest(bytes)!==hash)throw error('修正素材校验失败。');
   await store(assetsRoot(service,ref.projectId),hash+'.png',bytes);
  }
  await publishSnapshot(ref,snapshot);
 },decorateCanvas,savedVersions,adopt,adoptLocked,asset,image,uploadImage,save,restorationEdits,latestEdit,readAttachedVisual,attachedList,archiveAttachments,async componentList(ref){
  const {project,page,node}=await versionContext(ref);
  const saved=await readSnapshot(ref);
  const attached=!saved&&node?.kind==='layered'&&attachedLayout(project,ref);
  if(attached){
   const {batchId,itemId}=attached,originalLayout={batchId,itemId,versionId:ref.versionId};
   const registered=registeredRestoration(project,ref,originalLayout);
   const {version}=await readAttachedVersion(originalLayout,registered);
   const {list,listEntryId,listVersion}=version;
   if(!validList({id:listEntryId,version:listVersion,sha256:list?.sha256}))throw error('此分层保存版没有可核对的组件清单。',404);
   const item={mime:'text/markdown',sha256:list.sha256};
   if(await present(join(evidenceRoot(service,project.id),evidenceFile(service,item))))
    return readLayeredImageVersionEvidence(service,project.id,item);
   return readOriginalRestorationList(originalLayout,list,{readList:attachedListFallback(project.id,attached,registered)});
  }
  const record=saved??await snapshotFor(project,page,ref,node);
  return (await verifiedComponentList(project,page,ref,record)).bytes;
 },async componentListFolder(ref){
  const {project,page,node}=await versionContext(ref);
  const adoption=imageVersionAdoption(page);
  if(adoption?.kind!=='layered'||adoption.nodeId!==ref.nodeId||adoption.versionId!==ref.versionId)
   throw error('请从当前采用的分层保存版打开组件清单文件夹。');
  const record=await snapshotFor(project,page,ref,node);
  const {restoration,list,filePath}=await verifiedComponentList(project,page,ref,record);
  const original=await verifiedOriginalListPath(project,ref,restoration,list).catch(cause=>{
   if(cause.code==='ENOENT'||cause.code==='ENOTDIR'||cause.status>=400&&cause.status<500)return null;
   throw cause;
  });
  const path=original??await realpath(filePath);
  return {directory:dirname(path),fileName:basename(path),archived:!original};
 },async previewInfo(ref){
  requireRef(ref);
  await service.readCanvasProject(ref.projectId);
  const result=await readLayeredImageVersionPng(service,ref);
  if(!result)throw error('该版预览尚未合成。',404);
  const {sha256,width,height}=result;
  return {sha256,width,height,url:versionRoute(ref)+'/preview'};
 },async layers(ref,{history=false,design=false}={}){
  const record=await load(ref),{project,page}=record;
  const snapshot=history||design?designSnapshot(page,record.snapshot):record.snapshot;
  const adoption=storedGraph(page).adoptions?.find(item=>item.nodeId===ref.nodeId&&item.versionId===ref.versionId);
  const restoration=await resolvedRestoration(project,ref,record,adoption).catch(cause=>
   withoutUnverifiedList(cause,adoption?.attachedRestoration??snapshot.restoration));
  if(restoration?.associations)for(const layer of snapshot.layout.layers){
   const member=restoration.associations[layer.id];
   if(member&&layer.type==='image')layer.restorationMember??=member;
  }
  const assets=new Map(snapshot.assets.map(item=>[item.versionId,item]));
  const {automaticLayout,...visibleSnapshot}=snapshot;
  return {...visibleSnapshot,...(restoration?{restoration}:{}),
   ...(history?{history:Object.fromEntries(snapshot.layout.layers.map(layer=>[layer.id,signLayer(ref,layer,assets.get(layer.versionId))]))}:{}),
   layout:{...snapshot.layout,projectId:project.id,projectName:project.name,pageId:page.id,pageName:page.name},
   assets:snapshot.assets.map(asset=>({...asset,url:assetRoute(project.id,asset.sha256)}))};
 }};
}
