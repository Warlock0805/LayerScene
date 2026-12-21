import {componentStyleId} from './project-creative.js';
import {preferredVersion} from './preferred-version.js';
import {createHash} from 'node:crypto';
import {stableId} from './batch-workbench-layout.js';
import {deriveColorVariants} from './color-variants.js';
import {productionMembers} from '../../public/editor/creative-scope.js';
import {componentPng} from './png.js';
import {isImageVersionNodeDeleted} from './page-state.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

function groupDigest(list,items){
 return sha(JSON.stringify(items.map(({id})=>{
  const observed=list.observations.find(o=>o.componentId===id);
  if(!observed)return null;
  const {palette,question,referenceBBox,repeatBoxes,instanceDetails}=observed;
  return [id,palette,question,referenceBBox,repeatBoxes,instanceDetails?.map(d=>[d.placementId,d.occlusion,d.completeness,d.presentationReview])];
 })));
}

export function paletteIsCurrent(list,plan){
 return list.id===plan.listRevisionId&&list.listSha256===plan.listSha256&&groupDigest(list,plan.items)===plan.groupDigest;
}

export function freezeColorPlan(list,source,authorization,styleVersionId){
 const {componentIds,callLimit,workflow}=authorization;
 const items=productionMembers(list).filter(m=>componentIds.includes(m.baseId));
 if(!items.length)return;
 const plan={sourceVersionId:source.id,sourceSha256:source.sha256,listRevisionId:list.id,listSha256:list.listSha256,
  observationVersion:list.observationVersion??0,workflowFingerprint:workflow.fingerprint,styleVersionId,
  items,groupDigest:groupDigest(list,items),callLimit,algorithmVersion:'recolor-v1',gamut:'sRGB'};
 return {...plan,digest:sha(JSON.stringify(plan))};
}

// 只从原账本的已交付件读取母版。派生版本与原生图账本分开，按制作依赖分别恢复。
export async function producePalette(service,run,readImage){
 const {target,requestId,colorPlan,summary}=run;
 const {projectId,pageId,sourceVersionId,revisionId}=target;
 const {digest,...plan}=colorPlan;
 const project=await service.readCanvasProject(projectId);
 const record=project.canvasComponentLists?.find(l=>l.id===revisionId&&l.pageId===pageId&&l.sourceVersionId===sourceVersionId);
 const approval=record?.approvals?.find(a=>a.id===target.approvalId);
 const approved=run.batchId?record&&paletteIsCurrent(record,plan)&&target.productionPlanDigest&&
  run.confirmation.entries.some(e=>e.component_list_sha256===target.productionListSha256&&e.revision===target.listVersion):
  approval?.colorPlan?.digest===digest;
 const valid=sha(JSON.stringify(plan))===digest&&approved&&
  plan.algorithmVersion==='recolor-v1'&&plan.gamut==='sRGB'&&target.sourceSha256===plan.sourceSha256&&
  plan.workflowFingerprint===run.workflow.fingerprint&&target.listSha256===plan.listSha256&&
  sourceVersionId===plan.sourceVersionId&&revisionId===plan.listRevisionId&&plan.callLimit===summary.call_limit&&
  !isImageVersionNodeDeleted(service.pageFor(project,pageId),sourceVersionId);
 const variants=[];
 for(const base of plan.items.filter(m=>m.action==='generate')){
  const targets=plan.items.filter(m=>m.action==='recolor'&&m.baseId===base.id);
  const member=run.members.find(m=>m.componentId===base.id);
  const fields=({id,baseId,group,target})=>({id,baseId,group,target,requestId,remaining:Math.max(0,summary.call_limit-summary.reserved_calls)});
  const hold=(reason,status='review')=>variants.push(...targets.map(t=>({...fields(t),status,reason})));
  if(!valid||run.authorityError){hold(run.authorityError??'母版制作依据已变化，请核对原请求。');continue;}
  const artifact=member?.artifacts.findLast(a=>a.kind==='qualified');
  if(member?.status!=='qualified'||!artifact){
   hold(member?.reason??'等待母版技术检查和交付。',member?.status==='needs-attention'?'paused':'waiting');
   continue;
  }
  try{
   const row=member.row,original=await readImage({requestId,artifactId:artifact.id});
   const {bytes,width,height,sha256}=componentPng(original,artifact.sha256,row);
   const componentId=stableId(projectId,'canvas-component',pageId,sourceVersionId,row.englishName);
   const id=stableId(componentId,revisionId,artifact.id,artifact.sha256,...(sha256===artifact.sha256?[]:[sha256]));
   const version={id,componentId,width,height,sha256,styleVersionId:plan.styleVersionId,mime:'image/png',
    createdAt:run.registeredAt,originalFile:'assets/'+id+'.png',
    canvasDelivery:{projectId,pageId,sourceVersionId,revisionId,sourceSha256:target.sourceSha256,listSha256:target.listSha256,
     row,requestId,artifactId:artifact.id,sha256:artifact.sha256,contractSha256:run.contractSha256,
     path:artifact.path,recordPath:artifact.recordPath,phase:artifact.phase,attemptId:artifact.attemptId}};
   const items=targets.map(t=>({...t,componentId,purpose:row.englishName,sourceColor:base.target}));
   const result=await deriveColorVariants(service,projectId,{pageId,items},{version,bytes,name:row.name});
   for(const [i,item] of result.results.entries()){
    const output=result.project.versions.find(v=>v.id===item.versionId);
    variants.push({...fields(targets[i]),baseVersionId:id,baseSha256:sha256,status:item.status,
     ...(output?{versionId:output.id,componentId:output.componentId,sha256:output.sha256,
      imageUrl:'/api/projects/'+projectId+'/assets/'+output.id}:{reason:item.reason})});
   }
  }catch(error){hold(error.message);}
 }
 return variants;
}

function existingSource(project,list,group){
 const style=componentStyleId(project,list.pageId),sources=[];
 for(const original of project.versions){
  const d=original.canvasDelivery;
  if(!d?.row||!d.requestId||!d.artifactId||original.styleVersionId!==style||project.libraryTrash?.includes(original.id))continue;
  const source=project.canvasComponentLists.find(l=>l.id===d.revisionId&&l.pageId===d.pageId&&l.sourceVersionId===d.sourceVersionId);
  const page=project.pages.find(p=>p.id===d.pageId);
  if(!source||!page||isImageVersionNodeDeleted(page,d.sourceVersionId))continue;
  const observed=source.observations.find(o=>o.componentId===d.row.id);
  if(!observed?.palette||observed.palette.structureChanged||observed.palette.materialChanged||observed.question)continue;
  for(const member of group){
   const link=list.componentPlan?.links.find(l=>l.componentId===member.id);
   if(link&&(link.pageId!==source.pageId||link.sourceId!==d.row.id||link.revisionId!==source.id||
      link.sourceVersionId!==d.sourceVersionId||link.sourceSha256!==source.sourceSha256||
      link.sha256!==source.listSha256||link.observationVersion!==(source.observationVersion??0)))continue;
   const row=list.rows.find(r=>r.id===member.id),current=list.observations.find(o=>o.componentId===member.id);
   if(member.group!==observed.palette.group||member.target.toUpperCase()!==observed.palette.target.toUpperCase()||
      ['englishName','name','description','outputType'].some(k=>row[k]!==d.row[k])||
      current.includes!==observed.includes||current.excludes!==observed.excludes)continue;
   const standard=preferredVersion(project,list.pageId,{componentId:original.componentId,purpose:row.englishName});
   const adopted=project.pages.some(p=>p.instances.some(i=>i.versionId===original.id));
   sources.push({version:standard??original,member,purpose:row.englishName,rank:standard?0:adopted?1:2});
  }
 }
 return sources.sort((a,b)=>a.rank-b.rank||a.version.id.localeCompare(b.version.id))[0];
}

// 只在识别结果写入后处理本机派生。查看、预览及旧回执重放不发起新的制作。
export async function applyAvailablePalette(service,projectId,revisionId){
 const project=await service.readCanvasProject(projectId);
 const list=project.canvasComponentLists?.find(l=>l.id===revisionId);
 if(!list||list.approvals?.length||list.localPalette||!list.observations.some(o=>o.palette))return;
 const members=productionMembers(list),items=[],bases=[];
 const groups=new Map();
 for(const m of members){
  if(!m.group||m.action==='review')continue;
  const key=JSON.stringify([m.group,m.outputType]);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(m);
 }
 for(const group of groups.values()){
  if(group.length<2)continue;
  const source=existingSource(project,list,group);
  if(!source)continue;
  const {version,member,purpose}=source;
  const basis={componentId:version.componentId,baseVersionId:version.id,baseSha256:version.sha256,purpose,sourceColor:member.target,baseId:member.id};
  bases.push({...member,...basis,versionId:version.id,sha256:version.sha256,status:'ready',action:'reuse'});
  for(const target of group)if(target!==member&&target.action!=='reuse')items.push({...target,...basis,action:'recolor'});
 }
 if(!items.length)return;
 const {project:saved,results}=await deriveColorVariants(service,projectId,{pageId:list.pageId,items,expectedRevision:project.revision});
 const variants=results.map(({versionId,status,reason},index)=>{
  const version=saved.versions.find(v=>v.id===versionId);
  return {...items[index],status,...(version?{versionId,sha256:version.sha256}:{reason})};
 });
 const localPalette={items:[...bases,...variants],styleVersionId:componentStyleId(project,list.pageId),
  sourceSha256:list.sourceSha256,listSha256:list.listSha256,observationVersion:list.observationVersion??0};
 await service.protectHistoryDuring(projectId,()=>service.save(projectId,{canvasComponentLists:saved.canvasComponentLists.map(l=>
  l.id===revisionId?{...l,localPalette}:l)},saved.revision));
}
