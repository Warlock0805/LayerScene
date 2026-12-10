import {createHash} from 'node:crypto';
import {mkdir,readFile,realpath,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {stableId} from './batch-workbench-layout.js';
import {imageLimit,readSource,textLimit,validId} from './canvas-sources.js';
import {imageVersionCanvas,withImageVersionAdoption} from './image-version-canvas.js';
import {decodeImportImage} from './import-image-decode.js';
import {describePageLayout} from './page-export.js';
import {assertEditable,validateLayerOrganization} from './layer-operations.js';
import {layerStackUnits,removeDegenerateGroups} from '../../public/editor/layer-organization.js';
import {defaultImageVersionTextStyle} from '../../public/editor/text-renderer.js';
import {pngSize} from './png.js';
import {storeVerifiedProjectFile} from './project-batch-attachments.js';

const digest=value=>createHash('sha256').update(value).digest('hex');
const validHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const uuid='[a-f0-9-]{36}';
export const imageVersionAdoption=page=>page?.imageVersionCanvas?.adoptions?.at(-1)??null;
export const imageVersionFilePattern=new RegExp('^image-version-canvas/(?:assets/[a-f0-9]{64}\\.png|'+uuid+'/'+uuid+'/'+uuid+'/(?:(?:layout|restoration|restoration-evidence)\\.json|preview\\.png|thumbnail\\.png)|evidence/[a-f0-9]{64}\\.(?:png|jpg|webp|md))$');
const base='/api/projects/';
const canvasRoute=({projectId,pageId})=>base+projectId+'/pages/'+pageId+'/image-version-canvas';
const versionRoute=ref=>canvasRoute(ref)+'/nodes/'+ref.nodeId+'/versions/'+ref.versionId;
const root=(service,id)=>join(service.directory(id),'image-version-canvas');
const versionRoot=(service,ref)=>join(root(service,ref.projectId),ref.pageId,ref.nodeId,ref.versionId);
const assetsRoot=(service,id)=>join(root(service,id),'assets');
const assetRoute=(id,sha256)=>base+id+'/image-version-canvas/assets/'+sha256+'.png';
const readSnapshot=async (directory,file='layout.json')=>JSON.parse(await readFile(join(directory,file),'utf8').catch(error=>{
 if(error.code!=='ENOENT')throw error;
 return 'null';
}));
const present=path=>stat(path).then(info=>info.isFile(),error=>{if(error.code!=='ENOENT')throw error;return false;});
const numeric=(value,min,max)=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max;
const ownedRef=ref=>[ref.projectId,ref.pageId,ref.nodeId,ref.versionId].every(validId);
const byVersion=(nodes,ref)=>nodes.find(node=>node.id===ref.nodeId&&node.versionId===ref.versionId);
const linked=(canvas,ref)=>canvas.adoptions?.some(item=>item.nodeId===ref.nodeId&&item.versionId===ref.versionId)||
 canvas.nodes?.some(node=>node.parent?.nodeId===ref.nodeId&&node.parent.versionId===ref.versionId)||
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

async function storeLayeredAsset(service,id,bytes,versionId,componentId,expected){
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

export async function writeLayeredImageVersionSnapshot(service,ref,{layout,assets,restoration,evidence=[]}){
 if(!ownedRef(ref))throw service.editError('请选择此界面的有效图版。',400);
 const frozen=await Promise.all(assets.map(({bytes,versionId,componentId,sha256})=>
  storeLayeredAsset(service,ref.projectId,bytes,versionId,componentId,sha256)));
 await Promise.all(evidence.map(async ({bytes,...item})=>{
  const file=evidenceFile(service,item);
  if(digest(bytes)!==item.sha256)throw service.editError('图版还原依据的摘要已变化。',409);
  await storeLayeredFile(service,evidenceRoot(service,ref.projectId),file,bytes);
 }));
 const snapshot={layout,assets:frozen,...(restoration?{restoration}:{})};
 await storeLayeredFile(service,versionRoot(service,ref),'layout.json',Buffer.from(JSON.stringify(snapshot)));
 return snapshot;
}

export function createLayeredImageVersions(service,{workbenchLayout,observations,readArchive,readBatchList,readLegacyLayout}){
 const error=(message,status=409)=>service.editError(message,status);
 const fieldError=function(message,status=400){return error(message,status);};
 const refFor=(project,page,node)=>({projectId:project.id,pageId:page.id,nodeId:node.id,versionId:node.versionId});
 const graph=(project,page)=>imageVersionCanvas(project,page.id);
 const storedGraph=page=>page.imageVersionCanvas??{};
 const requireRef=ref=>{if(!ownedRef(ref))throw error('请选择此界面的有效图版。',400);};

 const store=(directory,name,bytes)=>storeLayeredFile(service,directory,name,bytes);
 const storeAsset=(...args)=>storeLayeredAsset(service,...args);

 async function readAttachedVersion(originalLayout,registered){
  const {batchId,itemId,versionId}=originalLayout;
  const result=await workbenchLayout.readEditableVersion(batchId,itemId,versionId);
  const {version}=result;
  if(version.fingerprint!==registered.fingerprint||version.source.sha256!==registered.sourceSha256||
   registered.sourceVersionId&&version.source.versionId!==registered.sourceVersionId||
   registered.listEntryId&&version.listEntryId!==registered.listEntryId||
   registered.listSha256&&version.list?.sha256!==registered.listSha256)
   throw error('回接分层稿与原登记版次不一致。');
  return result;
 }

 async function archivedRestoration(ref,snapshot){
  const previous=snapshot.restoration?.originalLayout??snapshot.restoration;
  if(!previous?.batchId)return null;
  async function archived(directory){
   const file='restoration-evidence.json';
   let supplement;
   try{supplement=await readSnapshot(directory,file);}
   catch(cause){
    if(!(cause instanceof SyntaxError))throw cause;
    throw Object.assign(error('回接组件清单证据 '+file+' 损坏，待核对原备份或原登记清单。'),{supplementalRestorationEvidence:true});
   }
   return supplement??await readSnapshot(directory,'restoration.json');
  }
  let saved=await archived(versionRoot(service,ref));
  const originalId=previous.versionId;
  if(!saved&&validId(originalId)&&(ref.nodeId!==originalId||ref.versionId!==originalId)){
   const directory=versionRoot(service,{...ref,nodeId:originalId,versionId:originalId});
   saved=await archived(directory);
   if(!saved){
    const original=(await readSnapshot(directory))?.restoration;
    if(original?.originalLayout)saved=original;
   }
  }
  if(saved&&['batchId','itemId','versionId'].some(field=>saved.originalLayout?.[field]!==previous[field]))
   throw error('回接分层依据与原保存版次不一致。');
  return saved;
 }

 async function resolvedRestoration(project,ref,snapshot,adoption){
  const frozen=adoption?.attachedRestoration;
  if(frozen?.list)return frozen;
  if(!frozen&&snapshot.restoration?.originalLayout&&snapshot.restoration.list)return snapshot.restoration;
  const archived=await archivedRestoration(ref,snapshot);
  if(!frozen)return archived??snapshot.restoration;
  const {list,source,originalLayout}=archived??{};
  const origin=frozen.originalLayout;
  if(!list||!source||!origin||['batchId','itemId','versionId'].some(field=>originalLayout?.[field]!==origin[field])||
   source.sha256!==frozen.source?.sha256||source.versionId!==frozen.source?.versionId||
   source.sha256!==adoption.componentSource?.sha256||source.versionId!==adoption.componentSource?.versionId)return frozen;
  const attachment=project.canvasBatchAttachments?.find(item=>item.pageId===ref.pageId&&
   item.batchId===origin.batchId&&item.itemId===origin.itemId);
  const registered=attachment?.restorations.find(item=>item.id===origin.versionId);
  const {missingList,...available}=frozen;
  if(!validHash(list.sha256)||!validId(list.id)||!Number.isInteger(list.version)||list.version<1||
   registered?.sourceSha256!==source.sha256||registered.sourceVersionId!==source.versionId||
   registered.listSha256&&registered.listSha256!==list.sha256||registered.listEntryId&&registered.listEntryId!==list.id)
   return frozen;
  if(missingList?(missingList.id!==list.id||missingList.sha256!==list.sha256||missingList.version!==list.version):
   !(registered.listSha256&&registered.listEntryId))return frozen;
  return {...available,list};
 }

 async function snapshotFor(project,page,ref,node,attachmentArchive){
  const saved=await readSnapshot(versionRoot(service,ref));
  if(saved)return saved;
  if(node?.legacyLayoutKey){
   const legacy=await readLegacyLayout(project,page,node.legacyLayoutKey);
   return writeLayeredImageVersionSnapshot(service,ref,legacy);
  }
  const attached=project.canvasBatchAttachments?.find(item=>item.pageId===page.id&&item.restorations?.some(value=>value.id===ref.versionId));
  if(node?.kind==='layered'&&attached){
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
   return {layout:version.layout,assets,restoration:await freezeAttachedRestoration(project.id,originalLayout,version,attachmentArchive)};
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
   x:0,y:0,width,height,rotation:0,visible:true,locked:true}];
  const asset=await storeAsset(project.id,png,versionId,componentId);
  return {layout:describePageLayout(project,{id:page.id,name:page.name,width,height,groups:[],instances}),assets:[asset]};
 }

 async function load(ref){
  requireRef(ref);
  const project=await service.readCanvasProject(ref.projectId),page=service.pageFor(project,ref.pageId),canvas=graph(project,page);
  const node=byVersion(canvas.nodes,ref),directory=versionRoot(service,ref);
  if(!node&&!linked(canvas,ref)&&!linked(storedGraph(page),ref)&&!await present(join(directory,'preview.png')))
   throw error('该图版已有新保存版，请重新打开。',404);
  const snapshot=await snapshotFor(project,page,ref,node);
  return {project,page,snapshot};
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
  if(adoption?.attachedRestoration&&!adoption.componentSource?.listId){
   const ref={projectId:project.id,pageId:page.id,nodeId:adoption.nodeId,versionId:adoption.versionId};
   requireRef(ref);
   const snapshot=await readSnapshot(versionRoot(service,ref));
   if(snapshot){
    try{
     const {list}=await resolvedRestoration(project,ref,snapshot,adoption);
     if(list){
      await readLayeredImageVersionEvidence(service,ref.projectId,{mime:'text/markdown',sha256:list.sha256});
      marker.hasList=true;
     }
    }catch(cause){if(!cause.status||cause.status>=500)throw cause;}
   }
  }
  return {...canvas,nodes,adoption:marker,adoptedVersionId:adoption?.versionId??storedGraph(page).adoptedVersionId??null};
 }

 function checkedLayers(layers,previous,assets){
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
   const result={...existing,id,type,name,x,y,width,height,rotation,visible:layer.visible!==false,locked:layer.locked===true};
   if(type==='image')return {...result,versionId:asset.versionId,componentId:asset.componentId};
   const style={...(existing.style??defaultImageVersionTextStyle)};
   const fontSize=layer.style?.fontSize??style.fontSize,color=layer.style?.color??style.color;
   if(!numeric(fontSize,1,1000)||typeof color!=='string'||!/^#[a-f0-9]{6}$/i.test(color))throw error('文字字号或颜色无效。',400);
   return {...result,role:existing.role??'ordinary',content:layer.content,style:{...style,fontSize,color}};
  });
 }

 async function publishSnapshot(ref,snapshot){
  await store(versionRoot(service,ref),'layout.json',Buffer.from(JSON.stringify(snapshot)));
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
   const adoption=canvas.adoptedNodeId===ref.nodeId&&adoptedVersionId===ref.versionId;
   const nodeId=branch?stableId(ref.nodeId,input.operationId,'分层节点'):ref.nodeId;
   const versionId=stableId(nodeId,input.operationId,'分层保存版');
   const nextRef={...ref,nodeId,versionId};
   const repeated=byVersion(canvas.nodes,nextRef);
   if(repeated)return {node:await decorate(repeated,nextRef,{local:true}),revision};
   const source=byVersion(canvas.nodes,ref);
   if(!source)throw error('图版已更新，请从画布重新打开后再保存。');
   const snapshot=await snapshotFor(project,page,ref,source);
   const nextAssets=[...snapshot.assets];
   for(const upload of input.images??[]){
    if(!validId(upload?.id)||typeof upload.png!=='string')throw error('请选择有效的 PNG 图片。',400);
    const asset=await storeAsset(project.id,Buffer.from(upload.png,'base64'),upload.id,upload.id);
    if(nextAssets.some(item=>item.versionId===asset.versionId))throw error('上传素材标识与已有版本冲突。',400);
    nextAssets.push(asset);
   }
   const instances=checkedLayers(input.layers,snapshot.layout,nextAssets);
   const {width,height}=snapshot.layout;
   const previous={instances:snapshot.layout.layers,groups:snapshot.layout.groups};
   const organization={instances,groups:structuredClone(previous.groups??[])};
   const next=new Map(instances.map(layer=>[layer.id,layer]));
   for(const layer of previous.instances){
    const updated=next.get(layer.id);
    if(!updated){assertEditable(previous,[layer],fieldError);continue;}
    // Lock and visibility can be toggled explicitly. Layout and content follow the effective lock.
    const changed=['name','x','y','width','height','rotation','componentId','versionId','content'].some(key=>updated[key]!==layer[key])||
     ['fontSize','color'].some(key=>updated.style?.[key]!==layer.style?.[key]);
    if(changed)assertEditable(previous,[{...layer,locked:layer.locked&&updated.locked}],fieldError);
   }
   for(const unit of layerStackUnits(previous.instances)){
    const members=unit.layers.filter(layer=>next.has(layer.id));
    if(members.length<2)continue;
    const order=instances.filter(layer=>layer.groupId===unit.id);
    if(order.some((layer,index)=>layer.id!==members[index]?.id))
     assertEditable(previous,members.map(layer=>({...layer,locked:layer.locked&&next.get(layer.id).locked})),fieldError);
   }
   removeDegenerateGroups(organization,{preserveState:true});
   validateLayerOrganization(organization,fieldError);
   const archived=await archivedRestoration(ref,snapshot).catch(cause=>{
    if(!cause.supplementalRestorationEvidence)throw cause;
    return null;
   });
   const nextSnapshot={...snapshot,...(archived?{restoration:archived}:{}),
    layout:describePageLayout(project,{id:page.id,name:page.name,width,height,groups:organization.groups,instances},revision+1),
    assets:nextAssets.filter(asset=>instances.some(layer=>layer.versionId===asset.versionId))};
   const {legacyLayoutKey,...sourceMetadata}=source;
   const node={...(branch?{}:sourceMetadata),id:nodeId,versionId,kind:'layered',layeredSnapshot:true,status:'分层稿',
    name:branch?source.name+' · 分层分支':source.name,
    parent:branch?{nodeId:ref.nodeId,versionId:ref.versionId,sha256:source.preview.sha256}:source.parent,
    preview:{width,height}};
   if(branch||adoption||linked(stored,ref)||linked(canvas,ref))await publishSnapshot(ref,snapshot);
   await publishSnapshot(nextRef,nextSnapshot);
   const nodes=[...(stored.nodes??[])];
   const index=nodes.findIndex(item=>item.id===nodeId);
   if(index<0)nodes.push(node);else nodes[index]=node;
   const p=await service.save(project.id,{imageVersionCanvas:{pageId:page.id,graph:{...stored,nodes,
    currentOriginalId:canvas.currentOriginalId,adoptedNodeId:canvas.adoptedNodeId,adoptedVersionId}}},revision);
   const directory=versionRoot(service,ref);
   if(!branch&&!adoption&&source.layeredSnapshot&&!linked(stored,ref)&&!linked(canvas,ref)&&!await present(join(directory,'preview.png'))){
    await Promise.all(['layout.json','thumbnail.png'].map(name=>rm(join(directory,name),{force:true}).catch(()=>{})));
   }
   return {node:await decorate(node,nextRef,{local:true}),revision:p.revision};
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
   const {project,page,snapshot}=await load(ref),{width,height}=snapshot.layout;
   if(thumbnail&&!byVersion(graph(project,page).nodes,ref))throw error('该版缩略图已由新保存版代替。',404);
   const scale=thumbnail?Math.min(1,320/Math.max(width,height)):1;
   const expected={width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
   const bytes=typeof input.png==='string'?Buffer.from(input.png,'base64'):null,actual=pngSize(bytes);
   if(actual.width!==expected.width||actual.height!==expected.height)throw error('合成预览与图版画幅不符。',400);
   let png=await present(path)?await readSource(service,path,imageLimit,await realpath(directory)):null;
   if(!png){
    if(!thumbnail)await publishSnapshot(ref,snapshot);
    await store(directory,file,bytes);
    png=bytes;
   }
   return {...expected,url:versionRoute(ref)+(thumbnail?'/thumbnail':'/preview'),sha256:digest(png)};
  });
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
    if(!local&&archive.pending?.has(path))
     archive.omit(path,error('原文件已可核对，请重新备份并恢复工程以补齐当前副本的证据。'),versionId);
    else archive.resolve(path);
   }else await store(directory,name,bytes);
   return true;
  }
  if(source.sha256&&source.mime)await capture(source,'source',async()=> (await workbenchLayout.image(...scope,undefined,{cache:!archive})).bytes);
  const listReady=list&&await capture({mime:'text/markdown',sha256:list.sha256},'components.md',async()=>{
   try{return await workbenchLayout.list(...scope,{cache:!archive});}
   catch(cause){
    if(!archive?.readList||!cause.status||cause.status>=500)throw cause;
    return archive.readList();
   }
  });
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
     const path=['image-version-canvas',pageId,ref.nodeId,ref.versionId].join('/');
     const matchesList=list?.status==='confirmed'&&list.id===restoration.listEntryId&&list.sha256===restoration.listSha256&&
      list.sourceSha256===restoration.sourceSha256;
     const archive={add,omit,resolve,pending,path:restoration.url,
      ...(matchesList?{readList:()=>attachedListBytes(project.id,attachment)}:{})};
     const snapshot=await readSnapshot(versionRoot(service,ref));
     if(!snapshot){
      const output=await snapshotFor(project,page,ref,{kind:'layered'},archive);
      add(path+'/layout.json',Buffer.from(JSON.stringify(output)));
      return;
     }
     const previous=snapshot.restoration,original=previous?.originalLayout??previous;
     if(!original||original.batchId!==batchId||original.itemId!==itemId||original.versionId!==restoration.id)
      throw error('回接分层依据与原登记版次不一致。');
     const cached=await archivedRestoration(ref,snapshot)??(previous.originalLayout?previous:null);
     const cachedList=cached?.list??cached?.missingList;
     if(cached&&(cached.source?.sha256!==restoration.sourceSha256||
      restoration.sourceVersionId&&cached.source.versionId!==restoration.sourceVersionId||
      cachedList&&(restoration.listSha256&&cachedList.sha256!==restoration.listSha256||
       restoration.listEntryId&&cachedList.id!==restoration.listEntryId)))
      throw error('已保全的回接图层依据与原登记摘要不一致。');
     let version;
     if(!cached?.list){
      try{({version}=await readAttachedVersion(original,restoration));}
      catch(cause){if(!cached||!cause.status||cause.status>=500)throw cause;}
     }
     if(!version){
      const expectedList=cached.list??cached.missingList??(matchesList?{id:list.id,sha256:list.sha256,version:list.version}:null);
      if(!expectedList&&validHash(restoration.listSha256)&&validId(restoration.listEntryId))
       omit(restoration.url+'/components.md',error('此分层保存版已登记组件清单，原清单证据暂不可核对。'),restoration.id);
      version={source:cached.source,members:cached.members,list:expectedList,listEntryId:expectedList?.id,listVersion:expectedList?.version};
     }
     const archived=await freezeAttachedRestoration(project.id,original,version,archive);
     if(!cached)add(path+'/restoration.json',Buffer.from(JSON.stringify(archived)));
     else if(!cached.list&&archived.list){
      const components=restoration.url+'/components.md';
      if(pending?.has(components))
       omit(components,error('原清单已可核对，请重新备份并恢复工程以补齐当前副本的分层清单证据。'),restoration.id);
      else add(path+'/restoration-evidence.json',Buffer.from(JSON.stringify(archived)));
     }
    });
   }
  }
  return [...omitted.values()];
 }

 async function adopt(ref){
  requireRef(ref);
  return service.candidateOperation(ref.projectId,async()=>{
   await service.open(ref.projectId,{onlyIfClosed:true});
   const project=service.current(ref.projectId),page=service.pageFor(project,ref.pageId),revision=project.revision;
   const canvas=graph(project,page),stored=storedGraph(page),previous=stored.adoptions?.at(-1);
   if(previous?.nodeId===ref.nodeId&&previous.versionId===ref.versionId)return previous;
   const node=byVersion(canvas.nodes,ref);
   if(!node)throw error('该图版已有新保存版，请重新核对后采用。');
   const saved=stored.adoptions?.find(item=>item.versionId===ref.versionId&&item.nodeId===ref.nodeId);
   const {name,kind}=node;
   let componentSource,attachedRestoration,designSize;
   if(kind==='layered'){
    const snapshot=await snapshotFor(project,page,ref,node);
    await publishSnapshot(ref,snapshot);
    if(snapshot.restoration?.originalLayout)attachedRestoration=await resolvedRestoration(project,ref,snapshot);
    else if(snapshot.restoration?.batchId)
     attachedRestoration=await archivedRestoration(ref,snapshot)??await freezeAttachedRestoration(project.id,snapshot.restoration);
    designSize={width:snapshot.layout.width,height:snapshot.layout.height};
    const {source,list}=attachedRestoration??snapshot.restoration??{};
    if(source?.versionId)componentSource={versionId:source.versionId,sha256:source.sha256,listId:list?.id};
   }else{
    const target={projectId:project.id,pageId:page.id,sourceVersionId:node.versionId};
    const {bytes,mime}=await observations.image(target);
    if(digest(bytes)!==node.preview.sha256)throw error('整图与所选图版的摘要不符。');
    const file=evidenceFile(service,{mime,sha256:node.preview.sha256});
    await store(evidenceRoot(service,project.id),file,bytes);
    componentSource={versionId:node.versionId,name,sha256:node.preview.sha256,
     width:node.preview.width,height:node.preview.height,file:'image-version-canvas/evidence/'+file,mime};
   }
   const adoption=saved??{nodeId:ref.nodeId,versionId:ref.versionId,name,kind,adoptedAt:new Date().toISOString(),componentSource,
    ...(designSize?{designSize}:{}),...(attachedRestoration?{attachedRestoration}:{})};
   const nextGraph=withImageVersionAdoption(stored,adoption);
   await service.save(project.id,{imageVersionCanvas:{pageId:page.id,graph:nextGraph}},revision);
   return adoption;
  });
 }

 async function asset(projectId,hash){
  if(!validId(projectId)||!validHash(hash))throw error('图层素材标识无效。',400);
  await service.readCanvasProject(projectId);
  const directory=assetsRoot(service,projectId);
  const bytes=await readSource(service,join(directory,hash+'.png'),imageLimit,await realpath(directory));
  if(digest(bytes)!==hash)throw error('工程中冻结的图层素材已变化。');
  return bytes;
 }

 return {decorateCanvas,adopt,asset,image,save,readAttachedVisual,attachedList,archiveAttachments,async componentList(ref){
  const {snapshot,page,project}=await load(ref);
  const adoption=storedGraph(page).adoptions?.find(item=>item.nodeId===ref.nodeId&&item.versionId===ref.versionId);
  const restoration=await resolvedRestoration(project,ref,snapshot,adoption);
  const {list}=restoration??{};
  if(!list)throw error(restoration?.missingList||restoration?.originalLayout?
   '此分层保存版的原组件清单待核对。找回原清单后，请重新备份并恢复工程。':'此分层保存版没有对应的组件清单。',404);
  return readLayeredImageVersionEvidence(service,ref.projectId,{mime:'text/markdown',sha256:list.sha256});
 },async previewInfo(ref){
  requireRef(ref);
  await service.readCanvasProject(ref.projectId);
  const result=await readLayeredImageVersionPng(service,ref);
  if(!result)throw error('该版预览尚未合成。',404);
  const {sha256,width,height}=result;
  return {sha256,width,height,url:versionRoute(ref)+'/preview'};
 },async layers(ref){
  const {project,page,snapshot}=await load(ref);
  const adoption=storedGraph(page).adoptions?.find(item=>item.nodeId===ref.nodeId&&item.versionId===ref.versionId);
  const restoration=await resolvedRestoration(project,ref,snapshot,adoption).catch(cause=>{
   if(!cause.supplementalRestorationEvidence)throw cause;
   return adoption?.attachedRestoration??snapshot.restoration;
  });
  return {...snapshot,...(restoration?{restoration}:{}),
   layout:{...snapshot.layout,projectId:project.id,projectName:project.name,pageId:page.id,pageName:page.name},
   assets:snapshot.assets.map(asset=>({...asset,url:assetRoute(project.id,asset.sha256)}))};
 }};
}
