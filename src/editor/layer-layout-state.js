import {createHash} from 'node:crypto';
import {layerReviewSource as sourceFor} from './page-state.js';

export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function layerDigest(project,page){
 const {id,width,height,instances,groups}=page;
 const versions=new Set(instances.map(layer=>layer.versionId));
 return digest({id,width,height,instances,groups,current:page.canvasLayoutVersions?.current,
  assets:project.versions.filter(v=>versions.has(v.id)).map(v=>[v.id,v.sha256])});
}

function rootCandidate(project,candidate){
 const seen=new Set();
 while(candidate&&!seen.has(candidate.id)){
  seen.add(candidate.id);
  const parent=candidate.parentVersionId??candidate.parentCandidateId;
  if(!parent)return candidate.id;
  candidate=project.visualDrafts.candidates.find(c=>c.id===parent&&c.pageId===candidate.pageId);
 }
}

export function layerReviewState(project,page,candidate){
 if(!page)return;
 const record=project.layerLayoutReviews?.[page.id];
 if(!record)return;
 if(candidate){
  const root=project.visualDrafts.candidates.find(c=>c.id===record.candidateId);
  if(candidate.canvasReview?.status!=='failed'||!root||rootCandidate(project,candidate)!==root.id)return;
 }
 const source=sourceFor(project,page,record.candidateId);
 const current=source&&source.candidate.sha256===record.candidateSha256&&source.ref.sha256===record.referenceSha256&&
  record.layerDigest===layerDigest(project,page);
 return {status:current?'confirmed':'stale',candidateId:record.candidateId,requestId:record.requestId,
  savedRevision:record.savedRevision,confirmedAt:record.confirmedAt,count:record.matches.length};
}
