import {fillIssue} from './progress-fill.js';
import {stateFields,stateIssue,controlIssue} from './instance-presentation.js';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { ProjectError } from './project-service.js';

const rowValue=row=>Object.fromEntries(['id','name','description','outputType','englishName'].map(key=>[key,row[key]]));
const rowDigest=row=>createHash('sha256').update(JSON.stringify(rowValue(row))).digest('hex');
const validBox=(box,source)=>Array.isArray(box)&&box.length===4&&box.every(Number.isInteger)&&box[0]>=0&&box[1]>=0&&box[0]<box[2]&&box[1]<box[3]&&box[2]<=source?.width&&box[3]<=source?.height;
const text=value=>typeof value==='string'&&value.trim().length>0&&value.length<=10000;
const observed=value=>value?.status==='observed'&&value.observationMethod==='actual-image-review'&&['includes','excludes','evidence'].every(key=>text(value[key]));

const visualFields=['structure','color','material','direction','effects','bounds'];
export function observationDetails({appearance,question,overlays,palette}={},rows,owner){
 const note=value=>text(value)&&value.length<=1000;
 if(appearance!==undefined&&(!appearance||visualFields.some(key=>!note(appearance[key]))))
  throw new ProjectError(owner+' 的结构、颜色、材质、朝向、效果归属或边界依据缺失');
 if(question!==undefined&&!note(question))throw new ProjectError(owner+' 的待核对问题无效');
 if(overlays!==undefined&&(!Array.isArray(overlays)||overlays.length>200||new Set(overlays).size!==overlays.length||
    overlays.some(key=>!rows.some(row=>row?.englishName===key&&row?.id!==owner))))
  throw new ProjectError(owner+' 的独立覆盖物缺项、重复或归属冲突');
 if(palette!==undefined){
  const ratio=v=>Number.isInteger(v)&&v>=0;
  if(!palette||!note(palette.group)||palette.group.length>128||!note(palette.evidence)||palette.difference!=='color'||
    typeof palette.target!=='string'||!/^#[a-f\d]{6}$/i.test(palette.target)||
    ['structureChanged','materialChanged'].some(k=>palette[k]!==undefined&&typeof palette[k]!=='boolean')||
    Object.keys(palette).some(k=>!['group','evidence','difference','target','protect','structureChanged','materialChanged'].includes(k))||
    palette.protect!==undefined&&(!Array.isArray(palette.protect)||palette.protect.length>100||
     palette.protect.some(r=>!r||!ratio(r.x)||!ratio(r.y)||!ratio(r.width)||!ratio(r.height)||!r.width||!r.height||Object.keys(r).length!==4)))
   throw new ProjectError(owner+' 的同款依据、目标色或母版保护区无效');
 }
 return {...(palette?{palette:structuredClone(palette)}:{}),...(appearance?{appearance:Object.fromEntries(visualFields.map(key=>[key,appearance[key]]))}:{}),
  ...(question?{question}:{}),...(overlays?{overlays:[...overlays]}:{})};
}

// 每个位置与自己的层序、宿主实例按原图框下标对应，首框的下标为 0。
export function instanceIssue(item,source,rows,values){
 const {referenceBBox,repeatBoxes=[],instanceDetails}=item;
 const id=item.componentId??item.id;
 if(!Array.isArray(repeatBoxes)||repeatBoxes.length>100)return id+' 的重复框须为不超过 100 项的列表';
 const boxes=[referenceBBox,...repeatBoxes];
 if(instanceDetails!==undefined&&(!Array.isArray(instanceDetails)||instanceDetails.length!==boxes.length))
  return id+' 的实例详情须与首框及重复框一一对应';
 const seen=new Set(),owners=new Set();
 for(const [i,box] of boxes.entries()){
  const label=id+' 第 '+(i+1)+' 个实例';
  if(!validBox(box,source))return label+' 的原图观察框越界或无效';
  if(seen.has(box.join(',')))return label+' 的原图观察框重复';
  seen.add(box.join(','));
  if(!instanceDetails)continue;
  const detail=instanceDetails[i];
  if(!detail||typeof detail!=='object'||Array.isArray(detail)||Object.keys(detail).some(k=>!['owner','ownerInstance','z','progress','presentationReview','occlusion','completeness',...stateFields].includes(k))||
    detail.presentationReview!==undefined&&!text(detail.presentationReview))
   return label+' 的实例详情无效';
  if([detail.occlusion,detail.completeness].some(v=>v!==undefined&&(!Number.isFinite(v)||v<0||v>1)))return label+' 的遮挡率与完整度应在 0 到 1 之间';
  const issue=stateIssue(detail);
  if(issue)return label+' 的'+issue;
  const {owner,ownerInstance=0,z=item.z}=detail;
  if(z!==undefined&&(!Number.isInteger(z)||Math.abs(z)>10000))return label+' 的层序无效';
  if(owner===undefined&&detail.ownerInstance===undefined)continue;
  const row=rows.find(row=>row?.englishName===owner);
  const parent=values.find(value=>(value?.componentId??value?.id)===row?.id);
  const key=owner+'#'+ownerInstance;
  if(!row||row.id===id||!Number.isInteger(ownerInstance)||ownerInstance<0||ownerInstance>(parent?.repeatBoxes?.length??0)||owners.has(key))
   return label+' 的归属缺失、重复或与当前成员冲突';
  const parentZ=parent?.instanceDetails?.[ownerInstance]?.z??parent?.z;
  if(z!==undefined&&parentZ!==undefined&&z<=parentZ)return label+' 的层序须高于所属实例';
  owners.add(key);
 }
}

export function validPlacementDetails({referenceBBox,fillBounds,repeatBoxes},source){
 return fillBounds===undefined||validBox(fillBounds,source)&&!repeatBoxes?.length&&
  referenceBBox.every((v,i)=>i<2?v>=fillBounds[i]:v<=fillBounds[i]);
}
export function placementDetails({repeatBoxes,fillBounds,fill,progress,instanceDetails}={}){
 return {...(fill?{fill}:{}),...(progress?{progress}:{}),...(instanceDetails?{instanceDetails:structuredClone(instanceDetails)}:{}),...(repeatBoxes?{repeatBoxes}:{}),...(fillBounds?{fillBounds}:{})};
}

export function validateObservations(input,draft,source){
 if(input.observations===undefined||input.observations===null)return [];
 if(!Array.isArray(input.observations))throw new ProjectError('观察旁表须为独立列表');
 const seen=new Set();
 const validated=input.observations.map(value=>{
  if(!value||typeof value!=='object')throw new ProjectError('观察条目无效');
  const row=draft.rows.find(row=>row.id===value.componentId);
  if(!row||seen.has(value.componentId))throw new ProjectError('观察条目须唯一绑定当前清单成员');
  if(('row' in value&&!isDeepStrictEqual(value.row,rowValue(row)))||('rowDigest' in value&&value.rowDigest!==rowDigest(row)))throw new ProjectError('观察冻结行与当前清单行不符，请重新实际观察');
  if(('pageId' in value&&value.pageId!==draft.basis?.pageId)||('inputDigest' in value&&value.inputDigest!==draft.basis?.inputDigest))throw new ProjectError('观察条目的页面或冻结分析输入不符');
  seen.add(value.componentId);
  if(value.sourceReferenceId!==source?.id||value.sourceSha256!==source?.sha256)throw new ProjectError('观察来源须匹配当前整体视觉依据及摘要');
  if(!validBox(value.referenceBBox,source))throw new ProjectError('观察框须使用源图范围内的原始像素坐标');
  const issue=instanceIssue(value,source,draft.rows,draft.references?[...input.observations,...draft.references]:input.observations);
  if(issue)throw new ProjectError(issue);
  if(value.z!==undefined&&(!Number.isInteger(value.z)||Math.abs(value.z)>10000))throw new ProjectError(row.id+' 的层序无效');
  if(!validPlacementDetails(value,source))throw new ProjectError('共用实例或完整进度条的范围无效');
  const fillError=fillIssue(value,draft.rows,input.observations);
  if(fillError)throw new ProjectError(row.id+' '+fillError);
  if(!observed(value))return null;
  return {componentId:row.id,sourceReferenceId:source.id,sourceSha256:source.sha256,referenceBBox:[...value.referenceBBox],...placementDetails(value),...(value.z===undefined?{}:{z:value.z}),...observationDetails(value,draft.rows,row.id),includes:value.includes,excludes:value.excludes,evidence:value.evidence,observationMethod:value.observationMethod,status:'observed',version:draft.version,pageId:draft.basis?.pageId,inputDigest:draft.basis?.inputDigest,row:rowValue(row),rowDigest:rowDigest(row)};
 }).filter(Boolean);
 const issue=controlIssue(validated.flatMap(item=>item.instanceDetails??[]));
 if(issue)throw new ProjectError(issue);
 return validated;
}

// 用户划分可以先保存为待核验标注，只有明确实际观察才能进入 observations。
export function validateAnnotations(input,draft,source){
 if(input.annotations===undefined)return [];
 if(!Array.isArray(input.annotations)||input.annotations.length>200)throw new ProjectError('源图标注须为独立列表');
 const seen=new Set();
 const annotations=input.annotations.map(value=>{
  const label=/^C[0-9]{2,3}$/.test(value?.componentId)?value.componentId+' ':'';
  if(!value||!draft.rows.some(row=>row.id===value.componentId)||seen.has(value.componentId))throw new ProjectError(label+'源图标注须唯一对应当前清单成员');
  seen.add(value.componentId);
  if(value.sourceReferenceId&&value.sourceReferenceId!==source?.id||value.sourceSha256&&value.sourceSha256!==source?.sha256)throw new ProjectError(label+'源图标注来源与当前视觉依据不符');
  if(!validBox(value.referenceBBox,source))throw new ProjectError(label+'源图标注须使用源图范围内的原始像素坐标');
  if(['includes','excludes'].some(key=>typeof value[key]!=='string'||value[key].length>10000))throw new ProjectError(label+'源图标注须保留包含与排除内容');
  const issue=instanceIssue(value,source,draft.rows,input.annotations)??fillIssue(value,draft.rows,input.annotations);
  if(issue)throw new ProjectError(issue);
  if(!validPlacementDetails(value,source)||value.z!==undefined&&(!Number.isInteger(value.z)||Math.abs(value.z)>10000))
   throw new ProjectError(label+'标注范围或层序无效');
  return {componentId:value.componentId,sourceReferenceId:source.id,sourceSha256:source.sha256,referenceBBox:[...value.referenceBBox],
   ...placementDetails(value),...(value.z===undefined?{}:{z:value.z}),...observationDetails(value,draft.rows,value.componentId),includes:value.includes,excludes:value.excludes,status:'pending'};
 });
 const issue=controlIssue([...annotations.flatMap(item=>item.instanceDetails??[]),...(draft.ordinaryTexts??[])]);
 if(issue)throw new ProjectError(issue);
 return annotations;
}

export function rebaseObservations(previous,newRows){
 return (previous.observations??[]).filter(value=>{
  const row=newRows.find(row=>row.id===value.componentId),old=previous.rows?.find(row=>row.id===value.componentId);
  return row&&old&&isDeepStrictEqual(rowValue(old),rowValue(row))&&isDeepStrictEqual(value.row,rowValue(row))&&value.rowDigest===rowDigest(row)&&value.version===previous.version;
 }).map(value=>structuredClone(value));
}

export function observationFor(project,draft,row){
 if(draft.annotations?.some(value=>value.componentId===row.id))return null;
 const source=project.referencePlanning?.references?.find(value=>value.id===draft.basis?.visualBasis?.referenceId),frozen=draft.basis?.references?.find(value=>value.id===source?.id);
 if(!source||source.sha256!==frozen?.sha256||!draft.rows.some(value=>isDeepStrictEqual(rowValue(value),rowValue(row))))return null;
 const value=draft.observations?.find(value=>value.componentId===row.id&&observed(value)&&value.version===draft.version&&value.pageId===draft.basis.pageId&&value.inputDigest===draft.basis.inputDigest&&value.sourceReferenceId===source.id&&value.sourceSha256===source.sha256&&value.rowDigest===rowDigest(row)&&isDeepStrictEqual(value.row,rowValue(row))&&validBox(value.referenceBBox,source));
 if(value)return structuredClone(value);
 for(const task of project.componentGeneration?.tasks??[]){
  const approval=project.referencePlanning.approvals?.find(value=>value.id===task?.approval?.id),approvedDraft=project.referencePlanning.versions?.find(value=>value.digest===approval?.digest),identity=task?.identity;
  const originalSource=approvedDraft?.basis?.references?.find(value=>value.id===approvedDraft.basis?.visualBasis?.referenceId);
  if(!approval||!approvedDraft||!task.initialized||task.instance||task.projectId!==project.id||task.pageId!==draft.basis.pageId||approval.pageId!==draft.basis.pageId||approvedDraft.basis.pageId!==draft.basis.pageId||task.componentId!==row.id||!approval.componentIds?.includes(row.id)||!isDeepStrictEqual(task.approval,approval)||task.listDigest!==approvedDraft.digest||task.listVersion!==approvedDraft.version||approval.version!==approvedDraft.version||!isDeepStrictEqual(task.row,rowValue(row))||!isDeepStrictEqual(approvedDraft.rows?.find(value=>value.id===row.id),rowValue(row)))continue;
  if(originalSource?.id!==source.id||originalSource.sha256!==source.sha256||task.source?.id!==source.id||task.source.sha256!==source.sha256||!approval.references?.some(value=>value.id===source.id&&value.sha256===source.sha256))continue;
  const observation=identity?.observation;
  if(!['component-identity-v1','component-identity-v2','component-identity-v3'].includes(identity?.schema)||identity.source_sha256!==source.sha256||!validBox(identity.bbox,source)||observation?.status!=='observed'||!text(observation.location)||!text(identity.reference_sha256)||observation.reference_sha256!==identity.reference_sha256)continue;
  const includes=identity.schema==='component-identity-v3'?identity.visual_spec?.subject:observation.subject,excludes=identity.schema==='component-identity-v3'?identity.visual_spec?.exclusions:observation.exclusions;
  if(!text(includes)||!text(excludes))continue;
  return validateObservations({observations:[{componentId:row.id,sourceReferenceId:source.id,sourceSha256:source.sha256,referenceBBox:identity.bbox,includes,excludes,evidence:observation.location,observationMethod:'actual-image-review',status:'observed'}]},draft,source)[0];
 }
 return null;
}
