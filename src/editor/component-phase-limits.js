import {ProjectError} from './project-service.js';

export function approvedPhaseLimits(approval,componentId,outputType){
 const limits=approval.memberBudgets?.find(member=>member.componentId===componentId)?.phaseCallLimits;
 if(limits===undefined)return undefined;
 if(['alpha-single','alpha-solid-single'].includes(approval.continuationKind)){
  if(approval.schema!==`component-${approval.continuationKind}-approval-v1`||!approval.predecessorTaskId||outputType!=='透明PNG'||approval.maxCalls!==1||JSON.stringify(limits)!==JSON.stringify({direct:0,solid:0,alpha:1}))throw new ProjectError('单次透明续作须为独立direct0、solid0、alpha1',409);
  return structuredClone(limits);
 }
 if(approval.continuationKind==='alpha-intermediate'){
  if(approval.schema!=='component-alpha-intermediate-approval-v1'||!approval.predecessorTaskId||outputType!=='透明PNG'||approval.maxCalls!==2||JSON.stringify(limits)!==JSON.stringify({direct:0,solid:0,alpha:2}))throw new ProjectError('透明续作阶段预算须为独立direct0、solid0、alpha2',409);
  return structuredClone(limits);
 }
 if(approval.predecessorTaskId){
  if(outputType!=='透明PNG'||approval.maxCalls!==3||JSON.stringify(limits)!==JSON.stringify({direct:0,solid:1,alpha:2}))throw new ProjectError('后继阶段预算须为独立direct0、solid1、alpha2',409);
  return structuredClone(limits);
 }
 const maximum=outputType==='单图'?{single:3,recovery:1}:{direct:2,solid:3,alpha:3};
 if(!limits||typeof limits!=='object'||Array.isArray(limits)||Object.keys(limits).length!==Object.keys(maximum).length||Object.entries(maximum).some(([phase,max])=>!Number.isInteger(limits[phase])||limits[phase]<(phase==='recovery'?0:1)||limits[phase]>max))throw new ProjectError('逐件阶段调用上限须完整覆盖原路线并位于允许范围内',409);
 return structuredClone(limits);
}
