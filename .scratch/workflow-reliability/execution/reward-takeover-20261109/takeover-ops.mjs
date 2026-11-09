import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const base=new URL('./',import.meta.url),origin='http://127.0.0.1:4325';
const projectId='82304035-e1f4-4d1d-9503-f25d275c85c3',pageId='25af3006-165a-48b0-ac11-36e55a8f1792';
const batchId='fb91383e-f6c2-4692-a973-4cc2ea73ec14',approvalId='6c074d91-ee15-42ab-9256-5713d63a9b9e';
const threadId='01a1bf35-7941-7682-9f38-5ed8886d4381',bindingId='ae146812-1de8-432e-9b59-e2ed21d30c81';
const diagnosticId='probe-247a028a30f1bd6f3526b6d85cc43c873f30b4dfe165ff000162a29c7d94fe21';
const stopOperationId='reward-retire-unstarted-20261109-v1';
const baseline=JSON.parse(await readFile(new URL('project-r63.json',base),'utf8'));
const oldBatch=baseline.sceneAssembly.batches.find(b=>b.id===batchId),page=baseline.pages.find(p=>p.id===pageId);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const requireThat=(condition,message)=>{if(!condition)throw Error(message);};
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)?.[1];
requireThat(token,'编辑器连接凭据不可用');
async function api(path,body){
 const response=await fetch(origin+'/api/projects/'+projectId+path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,Origin:origin,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const value=await response.json();if(!response.ok)throw Error(`原操作 ${path} 返回 ${response.status}：${value.error??'状态待核对'}`);return value;
}
async function save(name,value){await writeFile(new URL(name,base),JSON.stringify(value,null,2)+'\n',{flag:'wx'});}
async function preflight(){
 const p=await api(''),old=p.sceneAssembly.batches.find(b=>b.id===batchId);
 requireThat(p.conversationBindings.editing.current?.id===bindingId&&p.conversationBindings.editing.current.threadId===threadId,'新主聊天绑定已变化');
 requireThat(isDeepStrictEqual(p.pages,baseline.pages),'接续前页面内容已变化');
 requireThat(isDeepStrictEqual(p.componentGeneration,baseline.componentGeneration),'原组件任务已变化');
 requireThat(isDeepStrictEqual(old,oldBatch),'原暂停批次已变化');
 requireThat(isDeepStrictEqual(p.referencePlanning.approvals.find(a=>a.id===approvalId),baseline.referencePlanning.approvals.find(a=>a.id===approvalId)),'原批准已变化');
 const diagnostic=await api('/conversations/diagnostics/'+diagnosticId);
 return {p,diagnostic:diagnostic.operation};
}
const mode=process.argv[2];
if(mode==='preview'){
 const {p,diagnostic}=await preflight();
 console.log(JSON.stringify({projectId,revision:p.revision,diagnostic:{operationId:diagnostic.operationId,state:diagnostic.state},oldBatchId:batchId,oldBatchDigest:hash(oldBatch),stopped:!!p.executionStops?.some(s=>s.operationId===stopOperationId),newMainThreadId:threadId,maximumCalls:4,memberBudgets:[{componentId:'C01',maxCalls:2},{componentId:'C02',maxCalls:2}]}));
}else if(mode==='retire'){
 const {p,diagnostic}=await preflight();requireThat(diagnostic.state==='verified','原资料宿主核验尚未完成');
 requireThat(!p.executionStops?.some(s=>s.batchId===batchId),'原停止已存在，只核对已保存结果');
 const expected=await api('/retire-unstarted-batch?batchId='+batchId);
 requireThat(expected.expectedBatchDigest===hash(oldBatch)&&isDeepStrictEqual(expected.expectedMemberRequestIds,oldBatch.members.map(m=>m.requestId))&&expected.expectedPageId===pageId,'停止目标与冻结范围不符');
 const body={operationId:stopOperationId,batchId,expectedPageId:pageId,expectedBatchDigest:hash(oldBatch),expectedMemberRequestIds:oldBatch.members.map(m=>m.requestId),evidence:'用户于2026-11-09直接批准接续方案v1：永久停止已证明未开始的原奖励批次并保留历史，由新主聊天确认同上限替代制作。工程与私有原记录均为未领取queued；无初始化、调用、候选或交付；原聊天确认领取HTTP未发送且图片调用0。旧批准停用后，替代C01/C02各最多2次，整个奖励样本实际累计最多4次。'};
 const r=await api('/retire-unstarted-batch',body);
 const result={at:new Date().toISOString(),operationId:stopOperationId,stopId:r.stop.id,batchId,projectId,revision:r.project.revision,retired:true,approvalId,memberRequestIds:expected.expectedMemberRequestIds,maximumActualRewardCalls:4};
 await save('retirement-result.json',result);console.log(JSON.stringify(result));
}else if(mode==='confirm'){
 const {p,diagnostic}=await preflight();requireThat(diagnostic.state==='verified','原资料宿主核验尚未完成');
 const stop=p.executionStops?.find(s=>s.operationId===stopOperationId&&s.batchId===batchId);
 requireThat(stop?.approvals.some(a=>a.approvalId===approvalId),'原批准的永久停止尚未保存');
 const s=await api('/continuous-state/'+pageId),d=s.draft;
 requireThat(!s.batch&&d?.digest===oldBatch.listDigest&&s.analysis?.isCurrentDraft,'当前清单或批次已变化，先核对原操作');
 requireThat(isDeepStrictEqual(s.scope.newComponentIds,['C01','C02'])&&!s.scope.blockedComponentIds.length&&s.scope.members.every(m=>!m.approvalId&&!m.requestId),'替代范围仍有其他可执行批准或任务');
 requireThat(d.rows.length===2&&d.rows.every((r,i)=>r.id===['C01','C02'][i]&&r.outputType==='透明PNG'),'组件清单不符');
 requireThat(isDeepStrictEqual(d.ordinaryTexts.map(t=>t.content),['领取奖励','金币 +100','确认']),'独立文字范围不符');
 const body={pageId,listDigest:d.digest,componentIds:['C01','C02'],actor:'user',purpose:'production',route:'transparent-first-v3',maxCalls:4,memberBudgets:[{componentId:'C01',maxCalls:2},{componentId:'C02',maxCalls:2}],stopCondition:baseline.referencePlanning.approvals.find(a=>a.id===approvalId).stopCondition,expectedPageDigest:s.pageDigest,expectedScope:{members:s.scope.members,blockedComponentIds:s.scope.blockedComponentIds,newComponentIds:s.scope.newComponentIds},productionReview:{coverage:'full',preservation:oldBatch.confirmation.productionReview.preservation,preservedLayerIds:page.instances.map(i=>i.id),textDependencies:d.ordinaryTexts.map((t,i)=>({textIndex:i,content:t.content,kind:'component',componentId:i<2?'C01':'C02'}))}};
 await save('replacement-confirmation-input.json',{at:new Date().toISOString(),userApproval:'接续方案v1直接批准；旧批次已永久停止；同一奖励样本实际累计最多4次。',body});
 const r=await api('/continuous-create',body),b=r.batch;
 const result={at:new Date().toISOString(),projectId,pageId,batchId:b.id,listDigest:b.listDigest,oldBatchId:batchId,oldStopId:stop.id,newMainThreadId:threadId,newApprovalIds:[...new Set(b.members.map(m=>m.approvalId))],members:b.members.map(m=>({componentId:m.componentId,requestId:m.requestId,taskId:m.taskId??null,maxCalls:m.maxCalls})),maximumActualRewardCalls:4,revision:r.project.revision};
 await save('replacement-result.json',result);console.log(JSON.stringify(result));
}else throw Error('仅支持 preview、retire 或 confirm；未知结果只核对原记录，不重复提交。');
