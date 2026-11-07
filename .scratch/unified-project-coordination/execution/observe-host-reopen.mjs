import {writeFile,appendFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {localApi} from './local-api.mjs';
const destination=resolve(process.argv[2]??'');
const permitted=resolve('E:/LayerScene/.scratch/unified-project-coordination/evidence')+'\\';
if(!destination.toLowerCase().startsWith(permitted.toLowerCase()))throw Error('观察日志必须位于本专项证据目录');
const projectId='dc7daf79-1057-486a-8633-ed49b722933c',requestId='6a29e251-1989-43e4-8290-dcb8353a7bc3';
const hash=value=>createHash('sha256').update(value).digest('hex');
await writeFile(destination,JSON.stringify({kind:'observer-start',observedAt:new Date().toISOString(),projectId,requestId,pipeSha256:hash(process.env.CODEX_APP_TOOLS_PIPE_PATH??''),scope:'仅观察真实宿主可用性变化及原已保存候选；不创建请求、调用图片或恢复账本'})+'\n',{flag:'wx'});
const emit=event=>appendFile(destination,JSON.stringify({observedAt:new Date().toISOString(),...event})+'\n');
async function original(){
 const p=JSON.parse(await readFile(`E:/LayerScene/.runtime/editor-projects/${projectId}/project.json`,'utf8'));
 const t=p.componentGeneration.tasks.find(v=>v.requestId===requestId);
 const image=p.componentImageCoordination.images.find(v=>v.members.some(m=>m.requestId===requestId));
 const raw=await readFile(`E:/LayerScene/.runtime/editor-projects/${projectId}/generation/325c57d5-f028-4f16-82b6-fcaf111e808a/returns/e58ae37ccde24cda94bd840a78119e7d.json`);
 return {revision:p.revision,requestId,taskId:t.id,status:t.status,requestStatus:t.requestStatus,inFlight:t.inFlight,attemptId:t.attempt?.attempt_id,executorId:image.owner.executorId,runId:image.owner.runId,imageCoordinationId:image.id,phase:t.attempt?.phase,maxCalls:t.maxCalls,rawResultSha256:hash(raw)};
}
let prior=null,offline=false;const deadline=Date.now()+10*60*1000;
while(Date.now()<deadline){
 let state;
 try{
  const call=await localApi();const r=await call(`/api/projects/${projectId}/conversations/availability`,{role:'editing'});
  const a=r.body.availability;state={httpStatus:r.status,status:a?.status??'service-error',ready:r.body.ready===true,bindingId:a?.bindingId??null,checkedAt:a?.checkedAt??null,message:typeof a?.message==='string'?a.message.slice(0,2000):null};
 }catch(error){state={httpStatus:null,status:'service-unreachable',ready:false,message:error.message.slice(0,1000)};}
 if(state.status!==prior){await emit({kind:'availability-change',...state,original:await original()});prior=state.status;}
 if(state.status==='unreachable')offline=true;
 if(offline&&state.status==='available'){await emit({kind:'offline-then-reachable',original:await original()});process.exit(0);}
 await new Promise(done=>setTimeout(done,5000));
}
await emit({kind:'observer-deadline',offlineObserved:offline,original:await original()});
process.exitCode=2;
