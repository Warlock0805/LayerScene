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
 const valid=sha(JSON.stringify(plan))===digest&&approval?.colorPlan?.digest===digest&&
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
