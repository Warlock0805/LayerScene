import {ProjectError} from './project-service.js';

export function approvedPhaseLimits(approval,componentId,outputType){
 const limits=approval.memberBudgets?.find(member=>member.componentId===componentId)?.phaseCallLimits;
 if(limits===undefined)return undefined;
 const maximum=outputType==='单图'?{single:3,recovery:1}:{direct:2,solid:3,alpha:3};
 if(!limits||typeof limits!=='object'||Array.isArray(limits)||Object.keys(limits).length!==Object.keys(maximum).length||Object.entries(maximum).some(([phase,max])=>!Number.isInteger(limits[phase])||limits[phase]<(phase==='recovery'?0:1)||limits[phase]>max))throw new ProjectError('逐件阶段调用上限须完整覆盖原路线并位于允许范围内',409);
 return structuredClone(limits);
}
