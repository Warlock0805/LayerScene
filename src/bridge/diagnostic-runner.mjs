import {readFile,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function regular(path){if(!isAbsolute(path)||(await lstat(path)).isSymbolicLink()||!(await lstat(path)).isFile())throw Error('诊断文件必须是限定常规文件');return readFile(path);}
async function run(){
 const args=process.argv.slice(2),options={};if(args.length!==14)throw Error('诊断参数不符');for(let i=0;i<args.length;i+=2){if(!/^--(?:message-path|message-sha256|request-id|thread-id|operation-id|digest|runner-sha256)$/.test(args[i])||Object.hasOwn(options,args[i]))throw Error('诊断参数不符');options[args[i]]=args[i+1];}
 const runnerPath=fileURLToPath(import.meta.url);if(hash(await regular(runnerPath))!==options['--runner-sha256'])throw Error('诊断脚本摘要不符');
 const bytes=await regular(options['--message-path']);if(hash(bytes)!==options['--message-sha256'])throw Error('诊断信封摘要不符');
 const marker='LAYERSCENE_REQUEST_JSON\n',source=bytes.toString('utf8'),index=source.lastIndexOf(marker);if(index<0)throw Error('诊断信封格式不符');let request;try{request=JSON.parse(source.slice(index+marker.length));}catch{throw Error('诊断信封格式不符');}
 const d=request.diagnostic;if(request.requestId!==options['--request-id']||request.targetThreadId!==options['--thread-id']||request.context?.kind!=='host-diagnostic'||d?.executionProtocol!=='local-runner-v1'||d.operationId!==options['--operation-id']||d.digest!==options['--digest']||d.runner?.path!==runnerPath||d.runner?.sha256!==options['--runner-sha256'])throw Error('诊断信封身份不符');
 if(!Number.isFinite(d.expiresAt)||Date.now()>=d.expiresAt)throw Error('诊断已过期');
 const callback=new URL(request.callback?.url);if(callback.protocol!=='http:'||callback.hostname!=='127.0.0.1'||callback.username||callback.password||callback.search||callback.hash||callback.pathname!=='/api/host/diagnostics/'+encodeURIComponent(d.operationId)+'/result'||typeof request.callback.token!=='string'||!request.callback.token)throw Error('诊断回写地址不符');
 if(!Array.isArray(d.files)||d.files.length>100||new Set(d.files.map(f=>f.path)).size!==d.files.length)throw Error('诊断资料范围不符');
 const files=[];for(const file of d.files){if(!/^[a-f0-9]{64}$/.test(file.sha256))throw Error('诊断资料摘要不符');const sha256=hash(await regular(file.path));if(sha256!==file.sha256)throw Error('诊断资料摘要不符');files.push({path:file.path,sha256,readable:true});}
 let response;try{response=await fetch(callback,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+request.callback.token,'Content-Type':'application/json'},body:JSON.stringify({operationId:d.operationId,digest:d.digest})});}catch{throw Error('本机诊断回写失败');}if(!response.ok)throw Error('本机诊断回写未确认');await response.body?.cancel();
 process.stdout.write(JSON.stringify({operationId:d.operationId,digest:d.digest,files}));
}
run().catch(error=>{const allowed=/^诊断|^本机诊断/.test(error.message);process.stderr.write(allowed?error.message:'诊断执行失败');process.exitCode=1;});
