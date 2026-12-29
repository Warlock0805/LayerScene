import {createHash,randomUUID} from 'node:crypto';
import {mkdir,open,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {validId} from './canvas-sources.js';
import {componentStyleId} from './project-creative.js';
import {componentPng,pngCoverage} from './png.js';
import {defaultImageVersionTextStyle} from '../../public/editor/text-renderer.js';
import {resizedLayerGeometry} from '../../public/editor/layer-organization.js';
import {componentPixelSize,observedPlacement,sourceToCanvas} from './page-state.js';
export {observedPlacement,sourceToCanvas};

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const isDigest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const round=value=>Math.round(value*100)/100;

// 只转换可编辑副本的坐标，历史布局与素材保留原尺寸。
export function layersOnCanvas(canvas,source,layers){
 if(source.width===canvas.width&&source.height===canvas.height)return layers;
 const {scale,offsetX,offsetY}=sourceToCanvas(canvas,source);
 const copy=structuredClone(layers);
 for(const layer of copy){
  layer.x=offsetX+layer.x*scale;layer.y=offsetY+layer.y*scale;
  const width=Math.max(.01,layer.width*scale),height=Math.max(.01,layer.height*scale);
  Object.assign(layer,resizedLayerGeometry(layer,width,height),{width,height});
  if(layer.type==='text'){
   const style=layer.style??=structuredClone(defaultImageVersionTextStyle);
   style.fontSize=Math.max(1,Math.min(1000,style.fontSize*scale));
   if(style.stroke)style.stroke.width=Math.min(20,style.stroke.width*scale);
   if(style.shadow)for(const key of ['offsetX','offsetY','blur'])
    style.shadow[key]=Math.max(-100,Math.min(100,style.shadow[key]*scale));
  }
 }
 return copy;
}

export function createCanvasAssembly(service,observation,production){
 const invalid=(message,status=409)=>service.editError(message,status);
 function group(input){
  const {projectId,pageId,sourceVersionId,revisionId,revision,selected,position}=input;
  if(![projectId,pageId,sourceVersionId,revisionId].every(validId)||!Number.isSafeInteger(revision)||
   !Array.isArray(selected)||!selected.length||selected.length>200||
   selected.some(item=>!isDigest(item?.requestId)||!isDigest(item?.artifactId))||
   new Set(selected.map(item=>item.requestId+item.artifactId)).size!==selected.length)
   throw invalid('请核对当前界面、清单修订和所选合格组件。',400);
  if(position!==undefined&&(selected.length!==1||!['x','y'].every(key=>Number.isFinite(position?.[key]))))
   throw invalid('请为单件组件指定有效的画布位置。',400);
  return {projectId,pageId,sourceVersionId,revisionId,revision,
   selected:selected.map(({requestId,artifactId})=>({requestId,artifactId})),
   ...(position===undefined?{}:{position:{x:round(position.x),y:round(position.y)}})};
 }
 function assertCurrent({projectId,revision},project){
  if(service.current(projectId)!==project||project.revision!==revision)
   throw invalid('预览后工程已更新，请重新核对当前界面并预览。');
 }
 async function plan(input){
  const {projectId,pageId,sourceVersionId,revisionId,position}=input;
  const project=service.current(projectId),page=service.pageFor(project,pageId);
  assertCurrent(input,project);
  const {sources}=await observation.state({projectId,pageId});
  const source=sources.find(item=>item.id===sourceVersionId),list=source?.lists.find(item=>item.id===revisionId);
  if(!list)throw invalid('所选清单修订已不可用，请重新选择。');
  if(position&&(position.x<0||position.y<0||position.x>=page.width||position.y>=page.height))
   throw invalid('请将组件放到实际画布范围。',400);
  const checked=new Map(),deliveries=[],pending=[];
  for(const selected of input.selected){
   const value=await production.delivery({...input,...selected},checked);
   const {row,imageUrl,readBytes}=value;
   const box=list.observations.find(item=>item.componentId===row.id)?.referenceBBox;
   if(!position&&!box){pending.push({...selected,name:row.name});continue;}
   const {width,height,alphaBounds}=pngCoverage(await readBytes(),row);
   if(!alphaBounds)throw invalid(`「${row.name}」的组件 PNG 完全透明，请核对原审核素材。`);
   const [left,top,right,bottom]=alphaBounds,visibleWidth=right-left,visibleHeight=bottom-top;
   const manualScale=Math.min(1,page.width/visibleWidth,page.height/visibleHeight);
   const bounds=position?{...position,...componentPixelSize(visibleWidth*manualScale,visibleHeight*manualScale),rotation:0}:
    observedPlacement(box,sourceToCanvas(page,source),{integerSize:true,source,canvas:page});
   const entry={...selected,name:row.name,imageUrl:visibleWidth===width&&visibleHeight===height?imageUrl:imageUrl+'&trim=1',...bounds,
    ...(position?{}:{referenceBBox:box})};
   deliveries.push({...value,entry});
  }
  assertCurrent(input,project);
  const entries=deliveries.map(item=>item.entry);
  const preview={projectId,pageId,revision:input.revision,entries,pending,
   digest:digest({input,entries,pending,sources:deliveries.map(item=>item.source)})};
  return {project,page,preview,deliveries};
 }
 async function preview(input){
  return (await plan(group(input))).preview;
 }
 function layoutFingerprint(input,{page,preview,deliveries}){
  const {revision,...scope}=input;
  const {width,height,instances,groups}=page;
  return digest({scope,width,height,instances,groups,entries:preview.entries,pending:preview.pending,
   sources:deliveries.map(item=>item.source)});
 }
 async function previewLayout(raw){
  const input=group({...raw,revision:service.current(raw.projectId).revision}),layout=await plan(input);
  return {...layout.preview,digest:layoutFingerprint(input,layout)};
 }
 async function apply(raw,layoutDigest){
  const {projectId,pageId,operationId,previewDigest}=raw;
  const batch=layoutDigest!==undefined;
  if(!validId(projectId)||!validId(operationId)||!(batch?isDigest(layoutDigest):raw.position!==undefined||isDigest(previewDigest)))
   throw invalid('请先预览布局并确认采用。',400);
  return service.candidateOperation(projectId,async()=>{
   const current=service.current(projectId),prior=current.canvasAssemblyOperations?.find(item=>item.operationId===operationId);
   const input=group(batch?{...raw,revision:current.revision}:raw);
   if(prior){
    const comparable=batch?{...input,revision:prior.input.revision}:input;
    if(!isDeepStrictEqual(prior.input,comparable)||prior.previewDigest!==previewDigest||prior.layoutDigest!==layoutDigest)
     throw invalid('采用操作已属于另一组组件或画布位置。');
    return {project:structuredClone(current),instanceIds:prior.instanceIds};
   }
   const layout=await plan(input),{project,preview,deliveries}=layout;
   const stale=batch?layoutFingerprint(input,layout)!==layoutDigest:input.position===undefined&&previewDigest!==preview.digest;
   if(stale)throw invalid('界面图层、合格素材或观察布局已变化，请重新预览。');
   if(batch&&preview.pending.length)throw invalid('部分组件的位置待确认，请手动放置后重新预览。');
   if(!deliveries.length)throw invalid('所选组件的位置待确认，请手动放置。');
   const assetDir=join(service.directory(projectId),'assets');
   await mkdir(assetDir,{recursive:true});
   const changes=[],createdFiles=[];
   try{
    for(const {row,source,readBytes,entry} of deliveries){
     const {bytes,sha256,width:assetWidth,height:assetHeight}=componentPng(await readBytes(),source.sha256,row);
     const versions=[...project.versions,...changes.flatMap(change=>change.version?[change.version]:[])];
     const available=versions.filter(item=>item.canvasDelivery&&!project.libraryTrash?.includes(item.id));
     const previous=available.find(item=>item.canvasDelivery.requestId===source.requestId&&item.canvasDelivery.artifactId===source.artifactId&&item.sha256===sha256);
     const sameComponent=available.find(item=>item.canvasDelivery.pageId===pageId&&item.canvasDelivery.revisionId===source.revisionId&&item.canvasDelivery.row.id===row.id);
     const componentId=(previous??sameComponent)?.componentId??randomUUID();
     const component=previous||sameComponent?null:{id:componentId,name:row.name};
     const versionId=previous?.id??randomUUID();
     const version=previous?null:{id:versionId,componentId,styleVersionId:componentStyleId(project,pageId),createdAt:new Date().toISOString(),mime:'image/png',
      sha256,width:assetWidth,height:assetHeight,originalFile:`assets/${versionId}.png`,canvasDelivery:{...source,row}};
     if(version){
      const file=join(assetDir,`${version.id}.png`),handle=await open(file,'wx');
      createdFiles.push(file);
      try{await handle.writeFile(bytes);}finally{await handle.close();}
     }else if(!bytes.equals(await service.asset(projectId,versionId)))
      throw invalid('工程内原 PNG 摘要不符，请恢复原素材后重试。');
     const {x,y,width,height,rotation,referenceBBox}=entry;
     const instance={id:randomUUID(),type:'image',name:row.name,componentId,versionId,x,y,width,height,rotation,
      ...(referenceBBox?{canvasPlacement:{referenceBBox,sourceVersionId:source.sourceVersionId}}:{})};
     changes.push({component,version,instance});
    }
    const instanceIds=changes.map(item=>item.instance.id);
    assertCurrent(input,project);
    const operation={operationId,input,instanceIds,...(batch?{layoutDigest}:previewDigest===undefined?{}:{previewDigest})};
    const saved=await service.save(projectId,{canvasAssembly:{pageId,changes,operation},validate:()=>assertCurrent(input,project)},input.revision);
    return {project:saved,instanceIds};
   }catch(error){
    await Promise.allSettled(createdFiles.map(file=>rm(file,{force:true})));
    throw error;
   }
  });
 }
 return {preview,apply,previewLayout,applyLayout:(raw,layoutDigest)=>apply(raw,layoutDigest)};
}
