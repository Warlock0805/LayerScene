import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

export const diagnosticProtocol='local-runner-v1';
const shellQuote=value=>process.platform==='win32'?"'"+value.replaceAll("'","''")+"'":"'"+value.replaceAll("'","'\"'\"'")+"'";
export async function diagnosticRunner(){const path=fileURLToPath(new URL('./diagnostic-runner.mjs',import.meta.url));return {path,sha256:createHash('sha256').update(await readFile(path)).digest('hex')};}

// 公开代码只调用固定脚本；认证信息由脚本在本机进程内使用。
export function diagnosticExecution({path,sha256,requestId,targetThreadId,diagnostic}){
 const runner=diagnostic.runner,args=['--message-path',path,'--message-sha256',sha256,'--request-id',requestId,'--thread-id',targetThreadId,'--operation-id',diagnostic.operationId,'--digest',diagnostic.digest,'--runner-sha256',runner.sha256];
 const command=[shellQuote(process.execPath),shellQuote(runner.path),...args.map(shellQuote)].join(' '),cmd=process.platform==='win32'?'& '+command:command;
 const options={cmd,sandbox_permissions:'require_escalated',justification:'允许固定本机脚本核对已确认资料并向原本机诊断回写吗？'};
 const code='text(JSON.stringify({operationId:'+JSON.stringify(diagnostic.operationId)+',digest:'+JSON.stringify(diagnostic.digest)+',tools:ALL_TOOLS.filter(t=>/image_gen|view_image/.test(t.name)).map(t=>({name:t.name,description:t.description}))}));const result=await tools.exec_command('+JSON.stringify(options)+');text(result.output);'+(diagnostic.images??[]).map((path,index)=>'const viewed'+index+'=await tools.view_image({path:'+JSON.stringify(path)+'});image(viewed'+index+'.image_url);').join('');
 return {executionProtocol:diagnosticProtocol,runner,command:cmd,code};
}
