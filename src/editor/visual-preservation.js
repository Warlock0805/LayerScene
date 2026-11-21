import { isDeepStrictEqual } from 'node:util';
import { digest } from './reference-planning.js';

export const preservationKeys=['layout','text','values','overlay','artwork','changeArea'];
export const visualArtifact=candidate=>candidate?.effective?{...candidate,...candidate.effective}:candidate;
export function visualCandidateSourceConflict(input,candidate){
 const source=input?.sourceCandidate??input?.detailTarget?.source;
 return source?.kind==='candidate'&&(!source.file||!candidate||candidate.id!==source.id||candidate.file!==source.file||candidate.sha256!==source.sha256)?
  '所选视觉稿图片已变化，请回到「页面需求」核对源图并重新保存和审阅':null;
}
export function freezeVisualPreservation(service,id,page,input,value={}){
 const fail=message=>{throw service.editError(message,409);};
 if(!value||typeof value!=='object')fail('保留要求须分别列出六项内容');
 const defaults={layout:input.creationControls?.layout==='change'?'按已确认要求调整布局':'保留原布局',text:input.creationControls?.text==='change'?'仅按明确要求修改普通文字':'保留普通文字',values:input.creationControls?.text==='change'?'仅按明确要求修改数值':'保留原数值',overlay:'保留原有蒙层与模态层次，逐项实际核对',artwork:input.creationControls?.style==='preserve'?'保留原美术，仅修改明确目标':'按视觉要求调整美术',changeArea:input.detailTarget?.kind==='region'?'仅修改冻结矩形，外围使用原图':'按已确认功能与视觉要求修改，边界须实际核对'};
 const rules=Object.fromEntries(preservationKeys.map(k=>[k,value.rules?.[k]??defaults[k]]));
 if(preservationKeys.some(k=>typeof rules[k]!=='string'||!rules[k].trim()||rules[k].length>4000))fail('请分别填写布局、普通文字、数值、蒙层、美术和变化区域');
 const prior=input.sourceCandidateId?visualArtifact(service.current(id).visualDrafts?.candidates.find(c=>c.id===input.sourceCandidateId)):null;
 const source=input.detailTarget?.source??input.structureReference??(prior?{kind:'candidate',id:prior.id,file:prior.file,sha256:prior.sha256,width:prior.width,height:prior.height}:null),region=input.detailTarget?.kind==='region'?input.detailTarget.region:null;
 const ids=value.preservedLayerIds??page.instances.map(n=>n.id);
 if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(key=>!page.instances.some(n=>n.id===key)))fail('保留图层不属于当前源界面');
 const layers=page.instances.filter(n=>ids.includes(n.id)).map(instance=>({instance:structuredClone(instance),targetVersion:service.targetVersion(id,instance)}));
 return {schemaVersion:1,rules,source:source?structuredClone(source):null,sourcePage:{id:page.id,digest:digest(page),snapshot:structuredClone(page)},region:region?structuredClone(region):null,layers,precision:region?'region-composite':layers.length?'layers-and-review':'actual-review-required',pending:region?[]:['整图返回的文字、蒙层与美术须独立实际审核；提示词不构成精确保留证明']};
}
export function assertVisualSource(service,id,input,{candidate}={}){
 const preservation=input?.preservation;if(!preservation)return;
 const page=service.current(id).pages.find(p=>p.id===preservation.sourcePage.id);
 if(!page||(preservation.source||preservation.layers.length)&&digest(page)!==preservation.sourcePage.digest||preservation.layers.some(({instance,targetVersion})=>{const n=page.instances.find(n=>n.id===instance.id);return !isDeepStrictEqual(n,instance)||service.targetVersion(id,n)!==(candidate?.acceptedSourceTargets?.[instance.id]??targetVersion);}))throw service.editError('保留源图层或页面版本已变化，请重新保存并审阅范围；原结果保留',409);
}
export function assertVisualCandidateReviewed(service,id,candidate){
 if(!candidate)return;
 const input=service.current(id).visualDrafts?.attempts.find(a=>a.id===candidate.attemptId)?.context?.input;
 const result=candidate.preservationReview,artifact=visualArtifact(candidate);
 if(!result||result.status!=='pass'||result.candidateSha256!==artifact.sha256||result.inputDigest!==candidate.inputDigest||input?.preservation?.region&&!candidate.effective)throw service.editError('视觉稿保留要求未通过实际逐项审核；请核对失败或待确认项后返回修改',409);
}
export function visualReviewResult(service,candidate,input,value){
 const fail=message=>{throw service.editError(message,409);};
 if(value.actor!=='user'||value.observationMethod!=='actual-image-comparison'||typeof value.reviewer!=='string'||!value.reviewer.trim()||/model|生成者|模型/i.test(value.reviewer))fail('须由独立实际查看者逐项对照原图与当前候选，生成回写不能代替审核');
 if(value.inputDigest!==candidate.inputDigest||value.candidateSha256!==visualArtifact(candidate).sha256)fail('审核的输入或实际图片版本已变化，请重新查看');
 if(!preservationKeys.every(k=>['pass','failed','uncertain'].includes(value.items?.[k]?.status)&&typeof value.items[k].evidence==='string'&&value.items[k].evidence.trim()&&value.items[k].evidence.length<=4000))fail('六项保留要求须逐项记录实际观察及通过、失败或待核对结论');
 if(input.preservation?.region&&!candidate.effective)fail('请先完成原图与矩形内候选的真实组合，再审核实际采用图片');
 const statuses=preservationKeys.map(k=>value.items[k].status);
 return {actor:'user',reviewer:value.reviewer.trim(),observationMethod:value.observationMethod,inputDigest:candidate.inputDigest,candidateSha256:visualArtifact(candidate).sha256,items:structuredClone(value.items),status:statuses.includes('failed')?'failed':statuses.includes('uncertain')?'uncertain':'pass',reviewedAt:new Date().toISOString()};
}
