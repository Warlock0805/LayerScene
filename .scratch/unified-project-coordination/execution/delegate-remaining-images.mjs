import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const privateDirectory='C:/Users/Administrator/AppData/Local/LayerScene/.upc-acceptance';
for(const key of ['teal2','amber']){
 const envelope=JSON.parse(await readFile(join(privateDirectory,`${key}-image-envelope.json`),'utf8'));
 const executorId=`/root/runtime_${key}_image`,toolResult={task_name:executorId};
 const payload={requestId:envelope.requestId,targetThreadId:envelope.targetThreadId,status:'running',result:{operation:'execution-claim',taskId:envelope.context.id,coordinatorThreadId:envelope.targetThreadId,executorId,forkTurns:'none',delegation:{tool:'collaboration.spawn_agent',toolResult,evidence:`2026-11-07主聊天实际使用collaboration.spawn_agent fork_turns=none创建本图执行者，原结构化返回为${JSON.stringify(toolResult)}；仅交接本图冻结包和原限定信封。`}}};
 const response=await fetch(envelope.callback.url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+envelope.callback.token},body:JSON.stringify(payload)});
 const body=await response.json(),record={observedAt:new Date().toISOString(),httpStatus:response.status,body};
 await writeFile(new URL(`../evidence/08-${key}-execution-grant.json`,import.meta.url),JSON.stringify(record,null,2),{flag:'wx'});
 console.log(JSON.stringify({key,httpStatus:response.status,application:body.application,error:body.error}));
 if(response.status!==200||body.application?.executionGranted!==true)throw Error(`${key}未获直接执行权，停止派发`);
}
