import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

export const diagnosticProtocol='local-runner-v1';
const shellQuote=value=>process.platform==='win32'?"'"+value.replaceAll("'","''")+"'":"'"+value.replaceAll("'","'\"'\"'")+"'";
export function nodeCommand(path,args){
 const command=[process.execPath,path,...args].map(shellQuote).join(' ');
 return process.platform==='win32'?'& '+command:command;
}
export async function diagnosticRunner(){const path=fileURLToPath(new URL('./diagnostic-runner.mjs',import.meta.url));return {path,sha256:createHash('sha256').update(await readFile(path)).digest('hex')};}

export function wakeClaimExecution({path,sha256,requestId,targetThreadId},visualPreflight){
 const runner=fileURLToPath(new URL('./wake-claim-runner.mjs',import.meta.url));
 const justification=visualPreflight?
  `允许固定脚本查询本次零图片检查 ${requestId.slice(5)}，并在叠境确认可领取时仅领取一次吗？关联生图请求 ${visualPreflight.visualRequestId} 仅用于标明归属。`:
  '允许固定脚本核对、领取并确认已批准的同一个叠境本机请求吗？';
 const options={cmd:nodeCommand(runner,[path,sha256,requestId,targetThreadId]),sandbox_permissions:'require_escalated',justification,yield_time_ms:20000,max_output_tokens:12000};
 return 'const result=await tools.exec_command('+JSON.stringify(options)+');text(result.output);';
}

// 公开代码只调用固定脚本；认证信息由脚本在本机进程内使用。
export function diagnosticExecution({path,sha256,requestId,targetThreadId,diagnostic}){
 const runner=diagnostic.runner,args=['--message-path',path,'--message-sha256',sha256,'--request-id',requestId,'--thread-id',targetThreadId,'--operation-id',diagnostic.operationId,'--digest',diagnostic.digest,'--runner-sha256',runner.sha256];
 const cmd=nodeCommand(runner.path,args);
 const options={cmd,sandbox_permissions:'require_escalated',justification:'允许固定本机脚本核对已确认资料并向原本机诊断回写吗？'};
 const code='text(JSON.stringify({operationId:'+JSON.stringify(diagnostic.operationId)+',digest:'+JSON.stringify(diagnostic.digest)+',tools:ALL_TOOLS.filter(t=>/image_gen|view_image/.test(t.name)).map(t=>({name:t.name,description:t.description}))}));const result=await tools.exec_command('+JSON.stringify(options)+');text(result.output);'+(diagnostic.images??[]).map((path,index)=>'const viewed'+index+'=await tools.view_image({path:'+JSON.stringify(path)+'});image(viewed'+index+'.image_url);').join('');
 return {executionProtocol:diagnosticProtocol,runner,command:cmd,code};
}
