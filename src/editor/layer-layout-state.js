import {createHash} from 'node:crypto';
import {layerReviewSource as sourceFor} from './page-state.js';

export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function layerDigest(project,page){
 const {id,width,height,instances,groups}=page;
 const versions=new Set(instances.map(layer=>layer.versionId));
 return digest({id,width,height,instances,groups,current:page.canvasLayoutVersions?.current,
  assets:project.versions.filter(v=>versions.has(v.id)).map(v=>[v.id,v.sha256])});
}

export function layerReviewState(project,page,candidate){
 if(!page)return;
 const record=project.layerLayoutReviews?.[page.id];
 if(!record)return;
 if(candidate&&(candidate.canvasReview?.status!=='failed'||!record.relatedRequests?.some(item=>
   item.candidateId===candidate.id&&item.requestId===candidate.requestId&&item.sha256===candidate.sha256)))return;
 const source=sourceFor(project,page,record.candidateId);
 const current=source&&source.candidate.sha256===record.candidateSha256&&source.ref.sha256===record.referenceSha256&&
  record.layerDigest===layerDigest(project,page);
 return {status:current?'confirmed':'stale',candidateId:record.candidateId,requestId:record.requestId,
  savedRevision:record.savedRevision,confirmedAt:record.confirmedAt,count:record.matches.length};
}
