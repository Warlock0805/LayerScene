import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';
const call=await localApi(),projectId='dc7daf79-1057-486a-8633-ed49b722933c',pageId='e5854a74-ee3e-4d91-9400-8e43d22e2cd6';
const response=await call(`/api/projects/${projectId}/continuous-state/${pageId}`);assert.equal(response.status,200);
const state=response.body,member=state.scope.members.find(member=>member.componentId==='C01'),card=state.cards.find(card=>card.componentId==='C01');
assert.equal(member.qualified,true);assert.equal(card.status,'qualified');assert.equal(card.error,null);assert.equal(card.versionId,'3b29625d-ff19-489e-aa08-e5656a7cab48');assert.equal(state.assembly.qualified,2);
const result={verifiedAt:new Date().toISOString(),projectId,pageId,currentMember:member,currentCard:{componentId:card.componentId,status:card.status,error:card.error,requestId:card.requestId,taskId:card.taskId,versionId:card.versionId,instanceId:card.instanceId},assemblyQualified:state.assembly.qualified,layoutStatus:state.assembly.layout.status,scope:'真实进程冷重开后只读核对当前制作范围和卡片合格投影，原请求历史保持',newImageCalls:0};
await writeFile(new URL('../evidence/07-alpha-single-current-production-verification.json',import.meta.url),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({scopeQualified:true,cardStatus:card.status,cardError:card.error,assemblyQualified:2,layout:result.layoutStatus}));
