import {productionMembers,normalReference} from '../../public/editor/creative-scope.js';
import {fillReviewPosition,isProgressFill} from './progress-fill.js';
import {productionWorkflow} from './component-production-workflow.js';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {basename,dirname,join,relative} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {validateAnnotations,validateObservations} from './component-observations.js';
import {readRows} from './component-list-file.js';
import {readSource,textLimit} from './canvas-sources.js';

const boundary=/不包含|不包括|不含|不纳入|排除|包含|包括/g;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const revisions=new Map();
export async function exclusiveRevision(path,action){
 const key=process.platform==='win32'?path.toLowerCase():path;
 const current=(revisions.get(key)??Promise.resolve()).catch(()=>{}).then(action);
 revisions.set(key,current);
 try{return await current;}finally{if(revisions.get(key)===current)revisions.delete(key);}
}
export function describeReviewRow(row){
 const clauses=[...row.description.matchAll(boundary)];
 const scope={includes:[],excludes:[]};
 for(const [index,match] of clauses.entries()){
  const text=row.description.slice(match.index+match[0].length,clauses[index+1]?.index).split(/[。；;\n]/,1)[0]
   .replace(/^[：:\s]+|[，,、。\s]+$/g,'');
  if(text)scope[['包含','包括'].includes(match[0])?'includes':'excludes'].push(text);
 }
 return {...row,includes:scope.includes.join('；')||null,excludes:scope.excludes.join('；')||null};
}

export const reviewListVersion=entry=>entry.listRevision??entry.provenance?.revision??1;
export const reviewVersion=entry=>entry.review?.version??0;
const reviewSource=entry=>({...entry.basis,id:entry.basisId??entry.original.id});
const reviewDraft=entry=>({rows:entry.rows,version:reviewListVersion(entry),
 basis:{pageId:entry.itemId,inputDigest:entry.artifact.sha256}});
const usableText=(value,max=1000)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const validBox=([width,height],box)=>Array.isArray(box)&&box.length===4&&box.every(Number.isInteger)&&
 box[0]>=0&&box[1]>=0&&box[0]<box[2]&&box[1]<box[3]&&box[2]<=width&&box[3]<=height;

function reviewItems(entry,positions){
 const source=reviewSource(entry),draft=reviewDraft(entry);
 const values=positions.map(position=>{
  const row=entry.rows.find(row=>row.id===position.componentId);
  return {...position,sourceReferenceId:source.id,sourceSha256:source.sha256,
   includes:row.includes??'',excludes:row.excludes??''};
 });
 const complete=value=>value.includes&&value.excludes&&usableText(value.evidence);
 const observations=validateObservations({observations:values.filter(complete).map(value=>({...value,
  status:'observed',observationMethod:'actual-image-review'}))},draft,source);
 const pending=values.filter(value=>!complete(value));
 const annotations=validateAnnotations({annotations:pending},draft,source).map((value,index)=>({...value,evidence:pending[index].evidence??null}));
 return {observations,annotations};
}

export function listReview(entry){
 const version=reviewVersion(entry),ordinaryTexts=entry.review?.ordinaryTexts??[];
 const positions=entry.review?.positions??entry.provenance?.positions??[];
 const {observations,annotations}=reviewItems(entry,positions);
 const pending=entry.rows.map(row=>({componentId:row.id,
  position:!positions.some(value=>value.componentId===row.id&&usableText(value.evidence)),
  boundary:!row.includes||!row.excludes})).filter(value=>value.position||value.boundary);
 return {version,listVersion:reviewListVersion(entry),observations,annotations,ordinaryTexts,pending,
  approval:entry.review?.approval??null};
}

export function saveListObservation(service,entry,input){
 if(!entry.rows.some(row=>row.id===input.componentId))throw service.editError('请选择当前五列清单中的组件。',409);
 const prior=entry.review?.positions??entry.provenance?.positions??[];
 const previous=prior.find(value=>value.componentId===input.componentId);
 if(input.evidence!=null&&!usableText(input.evidence))throw service.editError('请填写在此图版上的实际位置观察依据。');
 const next={...previous,componentId:input.componentId,referenceBBox:input.referenceBBox,
  evidence:input.evidence===null?null:input.evidence?.trim()??previous?.evidence??null};
 if(isDeepStrictEqual(previous,next))return false;
 const positions=entry.rows.map(row=>row.id===next.componentId?next:prior.find(value=>value.componentId===row.id)).filter(Boolean);
 reviewItems(entry,positions);
 entry.review={...entry.review,version:reviewVersion(entry)+1,positions};
 return true;
}

export const validLayerOrder=value=>Number.isInteger(value)&&Math.abs(value)<=10000;
const effectColor=v=>typeof v==='string'&&/^#[\da-f]{6}$/i.test(v);
const effectNumber=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
export function validObservedTextStyle(style){
 return !!style&&typeof style==='object'&&!Array.isArray(style)&&
  Object.keys(style).every(key=>['appearance','fontFamily','fontSize','color','textAlign','fontWeight','stroke','shadow'].includes(key))&&
  (style.stroke==null||effectColor(style.stroke.color)&&effectNumber(style.stroke.width,0,20)&&Object.keys(style.stroke).length===2)&&
  (style.shadow==null||effectColor(style.shadow.color)&&effectNumber(style.shadow.blur,0,100)&&
   effectNumber(style.shadow.offsetX,-100,100)&&effectNumber(style.shadow.offsetY,-100,100)&&Object.keys(style.shadow).length===4)&&
  (style.appearance===undefined||usableText(style.appearance,300))&&
  (style.fontFamily===undefined||usableText(style.fontFamily,200)&&!/[\x00-\x1f]/.test(style.fontFamily))&&
  (style.fontSize===undefined||Number.isFinite(style.fontSize)&&style.fontSize>=1&&style.fontSize<=1000)&&
  (style.color===undefined||typeof style.color==='string'&&/^#[\da-f]{6}$/i.test(style.color))&&
  (style.textAlign===undefined||['left','center','right'].includes(style.textAlign))&&
  (style.fontWeight===undefined||Number.isInteger(style.fontWeight)&&style.fontWeight>=100&&style.fontWeight<=900);
}

export function textStyleIssue(style){
 if(style==null||validObservedTextStyle(style))return null;
 const names={fontFamily:'字体',fontSize:'字号',fontWeight:'字重',textAlign:'对齐',color:'颜色',appearance:'外观',stroke:'描边',shadow:'阴影'};
 const field=Object.keys(style).find(key=>!validObservedTextStyle({[key]:style[key]}));
 return '请核对原图文字的'+(Object.hasOwn(names,field)?names[field]:'样式')+'参数。';
}

function textObservations(service,entry,values){
 if(!Array.isArray(values)||values.length>200)throw service.editError('普通文字观察须为独立列表。');
 const {width,height,sha256}=entry.basis;
 return values.map((value,index)=>{
  const {content,classification,purpose,referenceBBox,style,evidence,z}=value??{};
  const issue=textStyleIssue(style);
  if(issue)throw service.editError('普通文字第 '+(index+1)+' 项，'+issue);
  if(!usableText(content)||!['fixed','variable','uncertain'].includes(classification)||!usableText(purpose,250)||
   !usableText(evidence)||!validBox([width,height],referenceBBox)||z!==undefined&&!validLayerOrder(z))
   throw service.editError('普通文字第 '+(index+1)+' 项，请核对显示内容、原图坐标、用途、层序及实际观察依据。');
  return {content,classification,purpose,referenceBBox,style:style??null,evidence,...(z!==undefined?{z}:{}),sourceSha256:sha256};
 });
}

export function saveListTexts(service,entry,values){
 const ordinaryTexts=textObservations(service,entry,values);
 if(isDeepStrictEqual(ordinaryTexts,entry.review?.ordinaryTexts??[]))return false;
 entry.review={...entry.review,version:reviewVersion(entry)+1,ordinaryTexts};
 return true;
}

export function registeredReview(service,entry,input){
 if(input.observations===undefined&&input.ordinaryTexts===undefined)return;
 if(!entry.canonical||input.sha256!==entry.artifact.sha256||input.sourceSha256!==entry.basis.sha256)
  throw service.editError('登记观察时须核对同级权威清单及实际依据图的原字节。',409);
 const next={...entry.review,version:reviewVersion(entry)+1};
 if(input.observations!==undefined){
  if(!Array.isArray(input.observations)||input.observations.length>entry.rows.length||input.observations.some(value=>
   !entry.rows.some(row=>row.id===value?.componentId)||!usableText(value.evidence)||
   value.observationMethod!=='actual-image-review'||value.status!=='observed'))
   throw service.editError('请提交与当前清单成员对应的实际图版观察。');
  const positions=input.observations.map(fillReviewPosition);
  const prior=entry.review?.positions??entry.provenance?.positions??[];
  next.positions=[...prior.filter(value=>!positions.some(position=>value.componentId===position.componentId)),...positions];
  reviewItems(entry,next.positions);
 }
 if(input.ordinaryTexts!==undefined)next.ordinaryTexts=textObservations(service,entry,input.ordinaryTexts);
 const {version,...content}=next,{version:priorVersion,...prior}=entry.review??{};
 if(!isDeepStrictEqual(content,prior))entry.review=next;
}

// 仅调整制作副本。按原顺序交换正常参考和首框，同时更新覆盖物指向的底座序号。
export function productionObservations(rows,observations){
 const normal=new Map();
 for(const row of rows){
  const observed=observations.find(o=>o.componentId===row.id);
  const index=observed?.palette?normalReference(observed,row.id)?.index:observed?.instanceDetails?.findIndex(d=>!d.presentation?.grayscale);
  if(index>0)normal.set(row.englishName,index);
 }
 if(!normal.size)return observations;
 const copy=structuredClone(observations);
 for(const item of copy){
  const index=normal.get(rows.find(row=>row.id===item.componentId)?.englishName);
  if(index){
   const details=item.instanceDetails;
   [item.referenceBBox,item.repeatBoxes[index-1]]=[item.repeatBoxes[index-1],item.referenceBBox];
   if(item.progress){details[0].progress??=item.progress;delete item.progress;}
   [details[0],details[index]]=[details[index],details[0]];
  }
  for(const detail of item.instanceDetails??[]){
   const moved=normal.get(detail.owner),prior=detail.ownerInstance??0;
   if(moved&&(prior===0||prior===moved))detail.ownerInstance=prior===0?moved:0;
  }
 }
 return copy;
}

export async function confirmListReview(service,entry,input,resolveReuse,projectReuseId,originalWorkflow){
 const {componentIds,callLimit,attemptPolicy,intent,endAt='components'}=input;
 const listOnly=intent==='list-only',reuseOnly=intent==='reuse';
 if(!['list-only','reuse','production'].includes(intent)||!Array.isArray(componentIds)||
  new Set(componentIds).size!==componentIds.length||componentIds.some(id=>!entry.rows.some(row=>row.id===id))||
  !componentIds.length&&(entry.rows.length||!listOnly))
  throw service.editError('请明确选择当前图版这份清单的成员与交付阶段。',409);
 const chosen=entry.rows.filter(row=>componentIds.includes(row.id)),review=listReview(entry);
 const pendingFill=review.observations.find(item=>item.question&&componentIds.includes(item.componentId)&&isProgressFill(entry.rows.find(row=>row.id===item.componentId),item));
 if(!listOnly&&pendingFill)throw service.editError(pendingFill.componentId+' 满条待核对，'+pendingFill.question,409);
 if(intent==='production'){
  const blocked=productionMembers({rows:entry.rows,observations:review.observations}).find(item=>item.reason&&componentIds.includes(item.id));
  if(blocked)throw service.editError(blocked.reason,409);
 }
 const first=attemptPolicy==='stop-on-first-failure';
 if(!listOnly&&(!reuseOnly||endAt==='layout')&&(review.pending.some(row=>componentIds.includes(row.componentId))||
  chosen.some(row=>!['透明PNG','单图'].includes(row.outputType))))
  throw service.editError('制作范围中的组件位置、边界和输出类型须先逐项核对。',409);
 const componentCallLimits=intent==='production'?Object.fromEntries(chosen.map(row=>[row.id,first?1:row.outputType==='单图'?4:6])):{};
 const maximum=Object.values(componentCallLimits).reduce((total,value)=>total+value,0);
 if(listOnly?(callLimit!=null&&callLimit!==0||attemptPolicy!=null||input.endAt!==undefined):
  !['components','layout'].includes(endAt)||(reuseOnly?callLimit!==0||attemptPolicy!=null:
   !(first||attemptPolicy==='within-approved-retries')||!Number.isInteger(callLimit)||callLimit<1||callLimit>maximum))
  throw service.editError('请核对制作调用上限与停止条件。',409);
 const assets=reuseOnly?await resolveReuse(chosen.map(row=>row.id)):undefined;
 if(input.expectedAssets!==undefined&&(!reuseOnly||!isDeepStrictEqual(input.expectedAssets,assets)))
  throw service.editError('原审核 PNG 已变化，请刷新并核对所选组件。',409);
 const stopConditions=listOnly?['list-reviewed']:reuseOnly?['scope-complete','reuse-unavailable']:
  ['scope-complete','call-limit','five-consecutive-infrastructure-failures',...(first?['first-failure']:['original-skill-stop'])];
 const phaseCallLimits=intent!=='production'?{}:{
  ...(chosen.some(row=>row.outputType==='透明PNG')?{direct:1,solid:first?1:2,alpha:first?1:2}:{}),
  ...(chosen.some(row=>row.outputType==='单图')?{single:first?1:3,recovery:first?0:1}:{})
 };
 const references=intent==='production'?productionObservations(entry.rows,review.observations):[];
 const authorization={actor:'user',intent,sourcePath:entry.basis.path,sourceSha256:entry.basis.sha256,sourceVersionId:reviewSource(entry).id,
  listPath:entry.artifact.path,listSha256:entry.artifact.sha256,listVersion:review.listVersion,listEntryId:entry.id,
  componentIds:chosen.map(row=>row.id),componentCallLimits,callLimit:listOnly?0:callLimit,phaseCallLimits,stopConditions,
  ...(reuseOnly?{endAt,assets,...(projectReuseId?{projectReuseId}:{})}:{}),
  ...(intent!=='production'?{}:{routingPolicy:'transparent-first-v3',attemptPolicy,endAt,
   members:chosen.map(row=>({row,observation:references.find(item=>item.componentId===row.id)}))})};
 const {id,confirmedAt,observationVersion,workflow,...prior}=review.approval??{};
 if(isDeepStrictEqual(prior,authorization)&&observationVersion===review.version-1)return false;
 if(intent==='production')authorization.workflow=(await productionWorkflow(service,originalWorkflow)).workflow;
 const approval={...authorization,id:randomUUID(),confirmedAt:new Date().toISOString(),observationVersion:review.version};
 const approvals=[...(entry.review?.approvals??[]),approval];
 entry.review={...entry.review,version:reviewVersion(entry)+1,approval,approvals};
 entry.confirmation={actor:approval.actor,confirmedAt:approval.confirmedAt,componentIds:approval.componentIds,
  evidence:listOnly?'用户在图版上确认所选清单范围':reuseOnly?'用户确认复用所选组件已审核的 PNG':
   '用户在图版上确认所选组件、制作调用上限和停止条件'};
 return true;
}

function revisedDescription(description,includes,excludes){
 const sentences=description.match(/[^。；;]+[。；;]?/gu)??[];
 let added=false;
 const updated=sentences.map(sentence=>{
  const index=sentence.search(boundary);
  if(index<0)return sentence;
  const prefix=sentence.slice(0,index);
  if(added)return prefix;
  added=true;
  return prefix+'包含'+includes+'，排除'+excludes+'。';
 }).join('');
 if(added)return updated;
 return updated+(/[。；;]$/u.test(updated)?'':'。')+'包含'+includes+'，排除'+excludes+'。';
}

export async function prepareBoundaryRevision(service,entry,input,member={}){
 const row=entry.rows.find(row=>row.id===input.componentId);
 if(!row)throw service.editError('请选择当前五列清单中的组件。',409);
 const {name=row.name,outputType=row.outputType,observed=row}=member;
 if(!usableText(name,80)||/[\r\n\p{Cf}]/u.test(name)||name!==name.trim())throw service.editError('请填写 1 至 80 字的单行组件名称。');
 if(!['透明PNG','单图','白底组件','黑底组件'].includes(outputType))throw service.editError('请选择有效的组件输出类型。');
 const terms=['includes','excludes'].map(key=>typeof input[key]==='string'?input[key].trim():null);
 const [includes,excludes]=terms;
 const changed=includes!==(observed.includes??'')||excludes!==(observed.excludes??'');
 if(changed&&terms.some(value=>!usableText(value,450)||/[\r\n。；;]|\p{Cf}/u.test(value)||value.search(boundary)>=0))
  throw service.editError('请分别填写单行的包含和排除内容。可使用逗号连接各项。');
 if(!changed&&name===row.name&&outputType===row.outputType)return null;
 const nextDescription=changed?revisedDescription(row.description,includes,excludes):row.description;
 const {path,sha256}=entry.artifact;
 const bytes=await readSource(service,path,textLimit);
 if(digest(bytes)!==sha256)throw service.editError('权威清单已变化，请核对原文件后重试。',409);
 const source=bytes.toString('utf8');
 const next=source.split(/(\r?\n)/).map(line=>{
  const cells=line.split(/(?<!\\)\|/u);
  if(cells.length!==7||cells[1].trim()!==row.id)return line;
  for(const [index,value] of [[2,name],[3,nextDescription],[4,outputType]])
   cells[index]=cells[index].replace(/^(\s*).+?(\s*)$/su,(_match,before,after)=>before+value.replaceAll('|','\\|')+after);
  return cells.join('|');
 }).join('');
 const revisedBytes=Buffer.from(next,'utf8'),nextSha=digest(revisedBytes),rows=readRows(service,revisedBytes).map(describeReviewRow);
 const nextRow=rows.find(item=>item.id===row.id);
 if(nextRow?.name!==name||nextRow.outputType!==outputType||nextSha===sha256||
  (changed&&(nextRow.includes!==includes||nextRow.excludes!==excludes)))
  throw service.editError('修订后的包含和排除内容无法与五列清单对应，请核对用词和分隔。');
 const listRevision=reviewListVersion(entry)+1;
 const nextEntry={id:randomUUID(),kind:'list',itemId:entry.itemId,original:entry.original,basisId:entry.basisId,basis:entry.basis,
  artifact:{path,sha256:nextSha,byteLength:revisedBytes.length},rows,canonical:true,evidence:null,parentListId:entry.id,listRevision,
  review:{version:reviewVersion(entry)+1,positions:entry.review?.positions??entry.provenance?.positions??[],
   ordinaryTexts:entry.review?.ordinaryTexts??[]},
  reason:'拆分范围已修订，请核对新的五列清单和制作范围。'};
 listReview(nextEntry);
 return {entry:nextEntry,markdown:next,backupPath:path.slice(0,-3)+'.rev-'+reviewListVersion(entry)+'.md'};
}

export async function validateAuthorityRevision(service,revision,validateList){
 const temporary=revision.entry.artifact.path+'.'+randomUUID()+'.tmp.md';
 try{
  await writeFile(temporary,revision.markdown,{flag:'wx'});
  await validateList(temporary);
 }catch(error){
  if(error.status)throw error;
  throw service.editError('无法在源图同级校验权威清单，请核对目录的写入权限。',409);
 }finally{await rm(temporary,{force:true}).catch(()=>{});}
}

export async function replaceAuthorityList(service,previous,revision,recoverOnly=false){
 const {path,sha256}=previous.artifact;
 const actualFile=async()=>relative(join(await realpath(dirname(path)),basename(path)),await realpath(path))==='';
 const current=await readSource(service,path,textLimit);
 const currentDigest=digest(current);
 if(currentDigest===revision.entry.artifact.sha256&&currentDigest!==sha256){
  if(digest(await readSource(service,revision.backupPath,textLimit))!==sha256)
   throw service.editError('原清单修订备份的字节已变化，请核对。',409);
  return true;
 }
 if(recoverOnly)return false;
 if(currentDigest!==sha256||!await actualFile())
  throw service.editError('同级权威清单已变化，请核对当前文件后重新登记。',409);
 const temporary=path+'.'+randomUUID()+'.tmp.md';
 try{
  await writeFile(temporary,revision.markdown,{flag:'wx'});
  await writeFile(revision.backupPath,current,{flag:'wx'}).catch(error=>{if(error.code!=='EEXIST')throw error;});
  if(!(await lstat(revision.backupPath)).isFile()||digest(await readSource(service,revision.backupPath,textLimit))!==sha256)
   throw service.editError('原清单修订备份已被其他内容占用，请核对该版本。',409);
  if(digest(await readSource(service,path,textLimit))!==sha256||!await actualFile())
   throw service.editError('保存期间权威清单已变化，请重新核对。',409);
  await rename(temporary,path);
  return true;
 }catch(error){
  if(error.status)throw error;
  throw service.editError('无法保存同级权威清单，请核对文件写入权限和当前版本。',409);
 }finally{await rm(temporary,{force:true}).catch(()=>{});}
}
