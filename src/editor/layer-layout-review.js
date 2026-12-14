import {capturePageExport} from './page-export.js';
import {layerReviewSource as sourceFor} from './page-state.js';
import {digest,layerDigest} from './layer-layout-state.js';
import {matchLayerPositions} from './layer-layout-match.js';


function layoutRevisions(project,page,{candidate,ref}){
 const drafts=project.visualDrafts;
 return drafts.candidates.filter(c=>{
  if(c.pageId!==page.id||c.parentVersionId!==candidate.id||project.visualSourceTrash?.includes(c.id)||
     page.deletedImageVersionNodes?.includes(c.id))return false;
  const input=drafts.approvals.find(a=>a.id===c.approvalId&&a.inputDigest===c.inputDigest)?.input;
  const review=c.canvasReview;
  return input?.revisionOf===candidate.id&&input.sourceCandidate?.sha256===candidate.sha256&&input.pageId===page.id&&
   input.referenceBindings?.some(b=>b.purpose==='layout'&&b.referenceId===ref.id&&b.reference?.sha256===ref.sha256)&&
   review?.status==='failed'&&review.candidateSha256===c.sha256&&review.inputDigest===c.inputDigest&&
   review.sourceSha256s?.includes(ref.sha256)&&review.sourceSha256s.includes(candidate.sha256)&&
   drafts.attempts.some(a=>a.id===c.attemptId&&a.candidateId===c.id&&a.requestId===c.requestId&&a.inputDigest===c.inputDigest);
 });
}

function skippedLayers(layers,matches){
 return layers.filter(layer=>!matches.some(m=>m.instanceId===layer.id)).map(layer=>{
  const reason=layer.effectiveLocked?'图层或所在组已锁定':!layer.effectiveVisible?'图层已隐藏':
   layer.type!=='image'?'普通文字':layer.sourceImage?'原图':layer.rotation||layer.clip||layer.imageFit==='cover'?'旋转、裁剪或铺满':
   '未匹配到尺寸和轮廓一致、位置明确的独立目标';
  return {instanceId:layer.id,name:layer.name,reason};
 });
}

export async function reviewLayerLayout(service,planning,visual,id,pageId,input,action){
 const applying=action==='apply';
 if(applying&&input.confirmed!==true)throw service.editError('请先预览并确认分层调整。',400);
 const {revision,candidateId}=input;
 service.checkEditorRevision(id,revision);
 const project=service.current(id),page=service.pageFor(project,pageId);
 const source=sourceFor(project,page,candidateId);
 if(!source)throw service.editError('请核对本页原审核未通过的候选、结构参考和设计画幅。',409);
 const {candidate,ref}=source;
 const revisions=layoutRevisions(project,page,source);
 const revisionCandidateId=input.revisionCandidateId===undefined&&revisions.length===1?revisions[0].id:input.revisionCandidateId??null;
 const selected=revisions.find(c=>c.id===revisionCandidateId);
 if(revisionCandidateId!==null&&!selected)throw service.editError('所选修订与原候选或布局参考不符，请重新预览。',409);
 const validate=()=>{
  service.checkEditorRevision(id,revision);
  if(service.current(id)!==project||!sourceFor(project,page,candidateId)||selected&&!layoutRevisions(project,page,source).includes(selected))throw service.editError('工程或原审核已变化，请重新核对。',409);
 };
 await visual.image(id,candidate.id,{original:true});
 if(selected)await visual.image(id,selected.id,{original:true});
 const reference=await planning.image(id,ref.id);
 const {snapshot}=await capturePageExport(service,id,project,page);
 if(snapshot.layout.layers.some(l=>l.assetStatus==='missing-or-invalid'))throw service.editError('图层素材缺失或已变化，请恢复原文件。',409);
 const matches=matchLayerPositions(reference,snapshot.layout,snapshot.assets);
 validate();
 const basis={projectId:id,pageId,revision,candidateId,candidateSha256:candidate.sha256,requestId:candidate.requestId,
  relatedRequests:[candidate,selected].filter(Boolean).map(c=>({candidateId:c.id,requestId:c.requestId,sha256:c.sha256})),
  referenceId:ref.id,referenceSha256:ref.sha256,matches};
 const previewDigest=digest({...basis,layerDigest:layerDigest(project,page)});
 if(!applying)return {matches,previewDigest,reference:reference.toString('base64'),snapshot,
  skipped:skippedLayers(snapshot.layout.layers,matches),revisionCandidateId,
  revisions:revisions.map(c=>({id:c.id,description:project.visualDrafts.approvals.find(a=>a.id===c.approvalId).input.visualRequirements}))};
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
