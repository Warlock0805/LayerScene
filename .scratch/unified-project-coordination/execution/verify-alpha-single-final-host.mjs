import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {localApi} from './local-api.mjs';
const evidence=new URL('../evidence/',import.meta.url),sha=value=>createHash('sha256').update(value).digest('hex'),projectId='dc7daf79-1057-486a-8633-ed49b722933c';
const claim=JSON.parse(await readFile(new URL('07-alpha-single-final-host-claim.json',evidence),'utf8')),status=JSON.parse(await readFile(new URL('07-alpha-single-final-host-status-after.json',evidence),'utf8'));
assert.equal(claim.claimGranted,true);assert.equal(status.status.claimed,true);assert.equal(status.status.claimable,false);assert.equal(claim.requestId,status.requestId);
const nativePath='C:/Users/Administrator/.codex/sessions/2026/11/07/rollout-2026-11-07T11-30-21-01a1b40e-a7d4-7b20-9b74-a8a631366c26.jsonl';
const rows=(await readFile(nativePath,'utf8')).split('\n').flatMap((raw,index)=>{try{return [{raw,line:index+1,row:JSON.parse(raw)}];}catch{return [];}});
const matches=rows.filter(item=>item.row.type==='response_item'&&item.row.payload?.type==='custom_tool_call'&&item.row.payload.name==='exec'&&item.row.payload.input?.trimEnd()===claim.instructions.code.trimEnd());assert.equal(matches.length,1,'终验诊断必须对应唯一完全相同原生exec');
const call=await localApi(),diagnostic=await call(`/api/projects/${projectId}/conversations/diagnostics/${claim.requestId}`);assert.equal(diagnostic.status,200);assert.equal(diagnostic.body.operation.state,'verified');
const files=[];for(const file of diagnostic.body.operation.requiredFiles){assert.equal(sha(await readFile(file.path)),file.sha256,file.path);files.push({path:file.path,sha256:file.sha256});}
const project=await call(`/api/projects/${projectId}`);assert.equal(project.status,200);assert.equal(project.body.revision,108);assert.equal(project.body.editorDirty,false);
const renewed=JSON.parse(await readFile(new URL('02-editing-renew17-complete.json',evidence),'utf8'));assert.equal(renewed.state,'ready');assert.equal(renewed.expired,false);assert.equal(renewed.bindingId,'35aca6ba-05c0-4340-90cb-4fd162538693');assert.equal(renewed.sessionId,'abb32cfe-d18b-4871-a405-86e3636f3936');
const result={verifiedAt:new Date().toISOString(),projectId,requestId:claim.requestId,state:'verified',claimed:true,claimable:false,nativeExecution:{path:nativePath,line:matches[0].line,rawLineSha256:sha(matches[0].raw),callId:matches[0].row.payload.call_id,exactCodeSha256:sha(claim.instructions.code.trimEnd())},files,requiredFileCount:files.length,originalConnection:{operationId:renewed.operationId,bindingId:renewed.bindingId,sessionId:renewed.sessionId,threadId:renewed.threadId,state:renewed.state,expiresAt:renewed.expiresAt},projectRevision:108,projectSaved:true,newImageCalls:0,scope:'文档同步及最终集成审查后，原主聊天原生执行独立零图片资料诊断；原业务和图片不重派、不创建聊天或Codex环境'};
await writeFile(new URL('07-alpha-single-final-host-verification.json',evidence),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({requestId:claim.requestId,state:'verified',files:files.length,claimed:true,claimable:false,projectRevision:108,newImageCalls:0}));
