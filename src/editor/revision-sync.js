import {createHash} from 'node:crypto';
import {realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {storeVerifiedProjectFile} from './project-batch-attachments.js';
import {stableId} from './batch-workbench-layout.js';
import {planColorUpdates,stageColorUpdates} from './revision-colors.js';
import {layerIsLocked} from '../../public/editor/layer-organization.js';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

function signature(input){
 const {operationId,pageId,nodeId,instanceId,parentVersionId,parentSha256,png,sync,mode='keep',preferred=false}=input;
 return digest([operationId,pageId,nodeId,instanceId,parentVersionId,parentSha256,png,sync.token,sync.keys,mode,preferred]);
}

export function replayRevision(service,project,input){
 const entry=project.revisionSync?.find(edit=>edit.operationId===input.operationId);
 if(!entry)return false;
 if(!input.sync||entry.signature!==signature(input))throw service.editError('该操作已保存，请核对原同步范围。',409);
 return true;
}

function skipReason(board,layer,version,parent,current,color){
 if(board.historical)return '历史定稿';
 if(layerIsLocked(board.layout,layer))return '已锁定';
 if(!version)return '缺少版本';
 if(current)return null;
 if(layer.versionId!==parent.id&&(version.origin==='manual-revision'||version.protected||version.artRevision))return '独立手修';
 if(color)return version.sha256===color.sha256?color.reason:'配色素材摘要不符，请重连原件。';
 if(layer.versionId!==parent.id&&version.origin==='recolor')return '不同配色';
 if(layer.versionId!==parent.id||version.sha256!==parent.sha256)return '其他版本';
 return null;
}

export async function planRevision(service,project,input,result,parent){
 parent={...parent,id:parent.id??parent.versionId};
 const boards=project.pages.map(page=>({page,layout:page,layers:page.instances}));
 if(service.revisionBoards)boards.push(...await service.revisionBoards(project,input));
 const versions=new Map(project.versions.map(version=>[version.id,version]));
 const rows=[],to=stableId(project.id,'manual-revision',input.operationId);
 const colors=await planColorUpdates(service,project,parent,to,result);
 for(const board of boards){
  const {page,layers,node,historical}=board;
  if(board.unavailable){
   rows.push({pageId:page.id,pageName:page.name,nodeId:node.id,boardName:node.name,boardVersionId:node.versionId,
    reason:'图版暂不可读，请重连后重新预览',name:'引用待核对'});
   continue;
  }
  for(const layer of layers){
   if(layer.type!=='image'||layer.componentId!==parent.componentId)continue;
   const current=!historical&&page.id===input.pageId&&layer.id===input.instanceId&&
    node?.id===input.nodeId&&(!node||node.versionId===input.versionId);
   const version=board.assets?.get(layer.versionId)??versions.get(layer.versionId);
   const color=colors.get(layer.versionId);
   const reason=skipReason(board,layer,version,parent,current,color);
   const key=stableId(page.id,node?.id??'project',node?.versionId??'',historical?'adopted':'active',layer.id);
   rows.push({key,current,pageId:page.id,pageName:page.name,boardName:node?.name??(node?'已采用分层稿':'工程分层'),
    nodeId:node?.id,boardVersionId:node?.versionId,
    instanceId:layer.id,name:layer.name,from:layer.versionId,to,...color,reason});
  }
 }
 for(const color of colors.values()){
  if(!rows.some(row=>row.from===color.from))
   rows.push({...color,key:color.to,name:'尚未放置',boardName:'组件库',pageName:'组件库',library:true});
 }
 const token=digest([project.id,project.revision,project.pages,result.source.sha256,rows,boards.map(board=>board.snapshotDigest)]);
 return {boards,preview:{token,rows,count:rows.filter(row=>!row.reason).length}};
}

export function checkSelection(service,{rows,token},{sync}){
 const keys=new Set(Array.isArray(sync?.keys)?sync.keys:[]);
 const selected=rows.filter(row=>!row.reason&&keys.has(row.key));
 if(token!==sync?.token||!selected.some(row=>row.current)||selected.length!==keys.size||selected.length!==sync.keys.length)
  throw service.editError('同步范围或图版版本已变化，请重新预览并勾选。',409);
 return selected;
}

export function bindRevision(layer,row,frame){
 const copy={...layer,...(row.current?frame:{}),versionId:row.to};
 delete copy.reuse;
 return copy;
}

export async function saveRevision(service,project,input,plan,version,result,revision){
 const selected=checkSelection(service,plan.preview,input);
 const frame=result.preview.frames[input.mode??'keep'];
 const changes=selected.filter(row=>!row.nodeId&&!row.library).map(row=>{
  const before=service.pageFor(project,row.pageId).instances.find(layer=>layer.id===row.instanceId);
  return {pageId:row.pageId,instanceId:row.instanceId,before:structuredClone(before),after:bindRevision(before,row,frame)};
 });
 const versions=[];
 const updates=stageColorUpdates(project,selected,version,result);
 if(changes.length||updates.size||version.preferredVersion){
  if(project.versions.some(item=>item.id===version.id))throw service.editError('工程中已有此版本，请重新核对。',409);
  const directory=join(await realpath(service.directory(project.id)),'assets');
  await storeVerifiedProjectFile(service,directory,version.id+'.png',result.bytes);
  versions.push(version);
  for(const {variant,png,mask} of updates.values()){
   await storeVerifiedProjectFile(service,directory,variant.id+'.mask.png',mask);
   await storeVerifiedProjectFile(service,directory,variant.id+'.png',png);
   versions.push(variant);
  }
 }
 for(const board of plan.boards){
  if(!board.node||board.historical)continue;
  const rows=selected.filter(row=>row.nodeId===board.node.id&&row.pageId===board.page.id);
  if(rows.length)changes.push(await board.stage(rows,version,result,frame,updates));
 }
 const pageIds=[...new Set(selected.filter(row=>!row.library).map(row=>row.pageId))];
 const entry={operationId:input.operationId,signature:signature(input),pageIds,changes};
 if(version.preferredVersion)entry.standard={versionId:version.id,scope:version.preferredVersion};
 if(updates.size)entry.colors=[...updates.values()].flatMap(update=>update.colors);
 return publish(service,project,entry,versions,revision,undefined,selected.find(row=>row.current).name);
}

export function restoreRevision(service,id,syncId,direction){
 const project=service.current(id),entry=project.revisionSync?.find(item=>item.operationId===syncId);
 if(!entry||entry.applied!==(direction==='undo'))throw service.editError('同步历史已变化，请刷新后核对。',409);
 return publish(service,project,entry,[],project.revision,direction).then(saved=>({...saved,editorDirty:false}));
}

function publish(service,project,entry,versions,revision,direction,componentName){
 const {id}=project;
 const {operationId:syncId}=entry,applied=direction!=='undo';
 const changed=[...new Set(entry.changes.flatMap(item=>item.instanceIds??[item.instanceId]))];
 const validate=()=>{
  if(service.current(id)!==project||direction&&service.history.revisionTarget(id,direction)!==syncId)
   throw service.editError('同步历史已变化，请刷新后核对。',409);
  if(direction&&entry.standard&&!project.versions.some(v=>v.id===entry.standard.versionId))
   throw service.editError('后续制作标准已变化，请重新核对。',409);
  for(const change of entry.changes){
   const page=service.pageFor(project,change.pageId);
   const layer=change.nodeId?page.imageVersionCanvas?.nodes?.find(item=>item.id===change.nodeId):
    page.instances.find(item=>item.id===change.instanceId);
   if(digest(layer??null)!==digest(applied?change.before:change.after))
    throw service.editError('同步引用已变化，请重新核对。',409);
  }
 };
 validate();
 function applyLayerReview(target){
  for(const version of versions){
   if(version.preferredVersion&&!target.components.some(c=>c.id===version.componentId))
    target.components.push({id:version.componentId,name:componentName});
  }
  target.versions.push(...versions);
  if(entry.standard){
   const standard=target.versions.find(item=>item.id===entry.standard.versionId);
   if(applied)standard.preferredVersion={...entry.standard.scope,projectId:target.id};
   else delete standard.preferredVersion;
  }
  if(entry.colors){
   target.requiredFeatures=[...new Set([...(target.requiredFeatures??[]),'recolor-v1','recolor-v2'])];
   for(const {trackId,from,to} of entry.colors){
    const tracks=target.colorVariantTracks??={};
    const track=tracks[trackId]??={versionIds:[from],detached:false};
    if(!track.versionIds.includes(to))track.versionIds.push(to);
    track.currentVersionId=applied?to:from;
   }
  }
  for(const {pageId,nodeId,instanceId,before,after} of entry.changes){
   const page=service.pageFor(target,pageId);
   const replacement=structuredClone(applied?after:before);
   if(nodeId){
    const nodes=(page.imageVersionCanvas??={}).nodes??=[];
    const index=nodes.findIndex(node=>node.id===nodeId);
    if(!replacement)nodes.splice(index,1);
    else if(index<0)nodes.push(replacement);
    else nodes[index]=replacement;
   }else page.instances[page.instances.findIndex(layer=>layer.id===instanceId)]=replacement;
  }
  const receipt={...entry,applied,revision:revision+1};
  if(direction)target.revisionSync[target.revisionSync.findIndex(item=>item.operationId===syncId)]=receipt;
  else (target.revisionSync??=[]).push(receipt);
 }
 return service.save(id,{applyLayerReview,changed,syncId,direction,validate},revision);
}
