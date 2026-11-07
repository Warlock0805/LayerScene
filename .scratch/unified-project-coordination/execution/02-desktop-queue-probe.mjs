import {readFile,writeFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile),codexHome='C:/Users/Administrator/.codex',threadId='01a1b40e-a7d4-7b20-9b74-a8a631366c26',requestId='suite-b51153e62c8a2e3f1aa5898b04b284e515399b1467e448617bf266a5d566ebab',marker='UPC02_QUEUE_ONCE_20261107',executable='C:/Users/Administrator/AppData/Local/OpenAI/Codex/bin/896a0166b774037a/codex.exe';
const file=new URL('../evidence/02-desktop-queue-probe.json',import.meta.url);
const snapshot=()=>{const db=new DatabaseSync(codexHome+'/queue_1.sqlite',{readOnly:true});try{return db.prepare('SELECT id,thread_id,queue_order,created_at_ms,updated_at_ms FROM queued_items WHERE thread_id = ? ORDER BY queue_order').all(threadId);}finally{db.close();}};
const processes=async()=>{const {stdout}=await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'codex.exe' -and $_.CommandLine -match 'app-server' } | ForEach-Object { [pscustomobject]@{pid=$_.ProcessId;parentPid=$_.ParentProcessId;path=$_.ExecutablePath} } | ConvertTo-Json -Compress"],{windowsHide:true});return JSON.parse(stdout);};
const before={time:new Date().toISOString(),queue:snapshot(),processes:await processes()};
await writeFile(file,JSON.stringify({marker,threadId,requestId,executable,codexHome,action:'once-notification',before,status:'intent-registered'},null,2),{flag:'wx'});
const message=`${marker}。这是已批准的工程主聊天消息队列零图片核验，只读取并报告 LayerScene 原设计请求 ${requestId} 的现有状态。该请求已完成且已领取；不得重发、重新领取执行、创建任务、创建聊天、修改工程、生成图片或启动新的Codex/AppServer/CODEX_HOME。工程为 dc7daf79-1057-486a-8633-ed49b722933c，服务 http://127.0.0.1:4325/。只核对现有公开原请求记录并向本聊天简短报告；图片调用上限0。`;
let result;try{const {stdout,stderr}=await run(executable,['queue','--thread',threadId,'--message',message],{windowsHide:true,timeout:15000,maxBuffer:65536,env:{...process.env,CODEX_HOME:codexHome}});result={status:'returned',stdout,stderr};}catch(error){result={status:error.killed?'unknown':'failed',code:error.code,stdout:error.stdout,stderr:error.stderr};}
const after={time:new Date().toISOString(),queue:snapshot(),processes:await processes()};
await writeFile(file,JSON.stringify({marker,threadId,requestId,executable,codexHome,action:'once-notification',before,result,after},null,2));
console.log(JSON.stringify({status:result.status,stdout:result.stdout,stderr:result.stderr,newQueueIds:after.queue.filter(x=>!before.queue.some(y=>y.id===x.id)).map(x=>x.id),sameAppServerPids:JSON.stringify(before.processes)===JSON.stringify(after.processes)}));
