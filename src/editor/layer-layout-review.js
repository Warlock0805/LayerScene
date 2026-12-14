import {capturePageExport} from './page-export.js';
import {layerReviewSource as sourceFor} from './page-state.js';
import {digest,layerDigest} from './layer-layout-state.js';
import {matchLayerPositions} from './layer-layout-match.js';

export async function reviewLayerLayout(service,planning,visual,id,pageId,input,action){
 const applying=action==='apply';
 if(applying&&input.confirmed!==true)throw service.editError('请先预览并确认分层调整。',400);
 const {revision,candidateId}=input;
 service.checkEditorRevision(id,revision);
 const project=service.current(id),page=service.pageFor(project,pageId);
 const source=sourceFor(project,page,candidateId);
 if(!source)throw service.editError('请核对本页原审核未通过的候选、结构参考和设计画幅。',409);
 const {candidate,ref}=source;
 const validate=()=>{
  service.checkEditorRevision(id,revision);
  if(service.current(id)!==project||!sourceFor(project,page,candidateId))throw service.editError('工程或原审核已变化，请重新核对。',409);
 };
 await visual.image(id,candidate.id,{original:true});
 const reference=await planning.image(id,ref.id);
 const {snapshot}=await capturePageExport(service,id,project,page);
 if(snapshot.layout.layers.some(l=>l.assetStatus==='missing-or-invalid'))throw service.editError('图层素材缺失或已变化，请恢复原文件。',409);
 const matches=matchLayerPositions(reference,snapshot.layout,snapshot.assets);
 validate();
 const basis={projectId:id,pageId,revision,candidateId,candidateSha256:candidate.sha256,requestId:candidate.requestId,
  referenceId:ref.id,referenceSha256:ref.sha256,matches};
 const previewDigest=digest({...basis,layerDigest:layerDigest(project,page)});
 if(!applying)return {matches,previewDigest,reference:reference.toString('base64'),snapshot};
 if(!matches.length||input.previewDigest!==previewDigest)throw service.editError('未找到可确认的匹配或预览已变化，请重新核对。',409);
 const confirmedAt=new Date().toISOString();
 const applyLayerReview=target=>{
  const next=service.pageFor(target,pageId);
  for(const match of matches)Object.assign(next.instances.find(layer=>layer.id===match.instanceId),match.after);
  (target.layerLayoutReviews??={})[pageId]={...basis,savedRevision:revision+1,previewDigest,confirmedAt,layerDigest:layerDigest(target,next)};
 };
 const changed=matches.filter(m=>m.before.x!==m.after.x||m.before.y!==m.after.y).map(m=>m.instanceId);
 return service.save(id,{applyLayerReview,changed,validate},revision);
}
