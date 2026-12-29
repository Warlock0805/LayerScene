import {assemblyList} from '../../public/editor/creative-scope.js';
import {randomUUID} from 'node:crypto';

export const stateFields=['placementId','presentation','controlId','interactable','condition','actionHint','restoreWhen'];

export function instanceState(detail){
 return Object.fromEntries(stateFields.filter(k=>detail?.[k]!==undefined).map(k=>[k,structuredClone(detail[k])]));
}

export const presentationFeature='instance-grayscale-v1';
const identifier=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=128&&!/[\x00-\x1f]/.test(v);
const hasState=d=>stateFields.some(k=>d?.[k]!==undefined);
export const hasInstanceState=list=>list.seriesReview?.some(o=>o.instanceDetails?.some(hasState))||list.observations?.some(o=>o.instanceDetails?.some(hasState))||list.ordinaryTexts?.some(hasState);

export function stateIssue(d){
 const {placementId,controlId,presentation,interactable}=d;
 if(placementId!==undefined&&!identifier(placementId)||controlId!==undefined&&!identifier(controlId))return '实例或控件标识无效';
 if(presentation!==undefined){
  if(presentation?.state!==undefined&&!['normal','selected','disabled'].includes(presentation.state))return '控件状态须为正常、选中或禁用';
  if(!presentation||Array.isArray(presentation)||!Object.keys(presentation).length||
     Object.keys(presentation).some(k=>!['grayscale','state'].includes(k))||
     presentation.grayscale!==undefined&&(!Number.isFinite(presentation.grayscale)||presentation.grayscale<0||presentation.grayscale>1))
   return '灰度须在 0 到 1 之间，作用层须为当前页实例';
 }
 if(interactable!=null&&typeof interactable!=='boolean')return '交互须为可点击、不可点击或未知';
 for(const field of ['condition','actionHint','restoreWhen'])
  if(d[field]!==undefined&&(typeof d[field]!=='string'||d[field].length>1000))return '条件与动作须为千字以内的文字';
}

// 灰度和业务状态可以分别编辑。先校验传入值，避免空值被已有字段掩盖。
export function updatedPresentation(current,presentation,invalid){
 const issue=stateIssue({presentation});
 if(issue)throw invalid(issue);
 return {...current,...presentation};
}

export function controlMetadata(layer){
 const details={};
 if(layer.presentation?.state)details.state=layer.presentation.state;
 for(const key of ['interactable','condition','actionHint','restoreWhen']){
  if(layer[key]!=null&&layer[key]!=='')details[key]=layer[key];
 }
 return details;
}

export function controlIssue(layers){
 const ids=new Set(),controls=new Map();
 for(const layer of layers){
  const issue=stateIssue(layer);
  if(issue)return issue;
  const {placementId,controlId}=layer;
  if(placementId){
   if(ids.has(placementId))return '实例标识重复，请核对当前页位置。';
   ids.add(placementId);
  }
  if(!controlId)continue;
  const group=controls.get(controlId)??{};
  for(const [k,value] of Object.entries(controlMetadata(layer))){
   if(group[k]!=null&&group[k]!==value)return '同一控件的交互提示矛盾，请核对作用图层。';
   group[k]=value;
  }
  controls.set(controlId,group);
 }
}

export function changePresentation(current,changes,invalid){
 const next=structuredClone(current);
 const {observations,ordinaryTexts=[]}=assemblyList(next);
 if(!Array.isArray(changes)||!changes.length||changes.length>2000)throw invalid('请核对实例作用图层。');
 const seen=new Set();
 for(const change of changes){
  if(!change||change.pageId!==undefined&&change.pageId!==current.pageId||
   change.replaceState!==undefined&&typeof change.replaceState!=='boolean'||
   Object.keys(change).some(k=>!['pageId','componentId','instance','textIndex','replaceState',...stateFields].includes(k)))
   throw invalid('作用层须为当前页实例。');
  const {componentId,instance,textIndex}=change;
  let detail;
  if(Number.isInteger(textIndex)&&componentId===undefined&&instance===undefined)detail=ordinaryTexts[textIndex];
  else if(textIndex===undefined&&Number.isInteger(instance)&&instance>=0){
   const item=observations.find(o=>o.componentId===componentId);
   if(item&&instance<= (item.repeatBoxes?.length??0)){
    item.instanceDetails??=[item.referenceBBox,...(item.repeatBoxes??[])].map(()=>({}));
    for(const d of item.instanceDetails)d.placementId??=randomUUID();
    detail=item.instanceDetails[instance];
   }
  }
  if(!detail||seen.has(detail)||change.placementId!==undefined&&detail.placementId!==change.placementId)
   throw invalid('作用层已变化或重复，请核对当前页实例。');
  seen.add(detail);
  delete detail.presentationReview;
  detail.placementId??=randomUUID();
  for(const key of stateFields)if(key!=='placementId'){
   if(change[key]===undefined){
    if(change.replaceState)delete detail[key];
   }else if(key==='presentation')detail.presentation=updatedPresentation(change.replaceState?undefined:detail.presentation,change.presentation,invalid);
   else detail[key]=change[key];
  }
 }
 const issue=controlIssue([...observations.flatMap(o=>o.instanceDetails??[]),...ordinaryTexts]);
 if(issue)throw invalid(issue);
 const previous=current.observationVersion??0,observationVersion=previous+1;
 next.observationVersion=observationVersion;
 // 单独调整表现时仍沿用当前修订核实过的复用关系。
 if(current.localPalette?.observationVersion===previous)next.localPalette={...current.localPalette,observationVersion};
 if(current.sharedAssets)next.sharedAssets=current.sharedAssets.map(a=>
  a.targetRevision===current.id&&a.observationVersion===previous?{...a,observationVersion}:a);
 if(current.componentPlan?.version===previous&&current.componentPlan.listSha256===current.listSha256)
  next.componentPlan={...current.componentPlan,version:observationVersion};
 return next;
}


const boxes=item=>[item.referenceBBox,...(item.repeatBoxes??[])];
const review='原实例位置待核对';
const boxKey=box=>JSON.stringify(box);
// 仅在同一个来源图版内按成员和稳定位置重放。旧观察没有身份时，完整原图框必须唯一对应。
export function reconcilePlacements(values,rows,previous,allocate=()=>randomUUID()){
 const groups=new Map();
 for(const item of values){
  if(!item||!Array.isArray(item.repeatBoxes??[])||item.instanceDetails!==undefined&&
    (!Array.isArray(item.instanceDetails)||item.instanceDetails.length!==boxes(item).length))continue;
  const key=rows.find(r=>r.id===item.componentId)?.englishName;
  const id=previous?.rows.find(r=>r.englishName===key)?.id;
  const old=previous?.observations.find(o=>o.componentId===id);
  if(!old?.instanceDetails?.some(hasState)&&!item.instanceDetails?.some(hasState))continue;
  const originals=old?boxes(old):[];
  const matches=boxes(item).map((box,i)=>{
   const placementId=item.instanceDetails?.[i]?.placementId;
   return placementId?old?.instanceDetails?.findIndex(d=>d.placementId===placementId)??-1:
    originals.findIndex(v=>boxKey(v)===boxKey(box));
  });
  groups.set(key,{old,item,matches});
 }
 for(const {old,item,matches} of groups.values()){
  const prior=old?.instanceDetails;
  if(item.instanceDetails?.some(d=>!d||typeof d!=='object'||Array.isArray(d)))continue;
  item.instanceDetails=matches.map((index,i)=>{
   const incoming=item.instanceDetails?.[i]??{};
   const before=index>=0&&matches.indexOf(index)===matches.lastIndexOf(index)?prior?.[index]:undefined;
   const result={...before,...incoming};
   if(before?.presentation&&incoming.presentation&&!stateIssue({presentation:incoming.presentation}))
    result.presentation={...before.presentation,...incoming.presentation};
   if(!before&&prior?.some(hasState)&&!stateFields.slice(1).some(k=>incoming[k]!==undefined))result.presentationReview=review;
   result.placementId??=allocate(item,i);
   if(before?.owner&&incoming.ownerInstance===undefined&&groups.has(before.owner)){
    const parent=groups.get(before.owner).matches.indexOf(before.ownerInstance??0);
    if(parent<0){
     delete result.owner;
     delete result.ownerInstance;
     result.presentationReview='所属实例待核对';
    }else result.ownerInstance=parent;
   }
   if(index===0&&old?.progress&&item.progress===undefined&&result.progress===undefined)result.progress=old.progress;
   return result;
  });
 }
 return values;
}
