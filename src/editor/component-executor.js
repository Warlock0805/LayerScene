import {createHash} from 'node:crypto';
import {lstat,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sampleUsage} from './component-meter.js';

const editor='http://127.0.0.1:4325';
const check=(ok,message)=>{if(!ok)throw Error(message);};

async function localObject(path,sha256){
 const stat=await lstat(path);
 check(stat.isFile()&&stat.size<=8*1024*1024,'执行文件类型或大小无效。');
 const bytes=await readFile(path);
 if(sha256!==undefined)check(createHash('sha256').update(bytes).digest('hex')===sha256,'任务包摘要不匹配，请核对原包。');
 let value;
 try{value=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));}
 catch{throw Error('请使用 UTF-8 JSON 文件。');}
 check(value&&typeof value==='object'&&!Array.isArray(value),'请提供 JSON 对象。');
 return value;
}

// 只有导入模块的隔离测试可注入本地地址。命令行始终使用正式编辑器，执行身份取自当前宿主。
export async function executeComponent({action,packagePath,packageSha256,paramsPath},
 {origin=editor,env=process.env}={}){
 check(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin),'只允许本机叠境服务。');
 const actor=env.CODEX_THREAD_ID;
 check(actor&&/^[0-9a-f-]{36}$/i.test(actor),'需要当前 Codex 执行者的独立线程。');
 check(action&&packagePath&&/^[0-9a-f]{64}$/.test(packageSha256),'需要操作、任务包路径和完整 SHA-256。');
 const task=await localObject(packagePath,packageSha256);
 const alpha=action==='alpha-take'||action==='alpha-end';
 check(alpha?task.schema==='layerscene-alpha-v1'&&task.role==='alpha'&&task.attemptId&&task.packageSha256:
  task.schema==='layerscene-image-task-v1','执行动作与任务包角色不匹配。');
 const meter=phase=>sampleUsage({action:phase,packagePath,packageSha256,
  role:alpha?'alpha':'image',attemptId:alpha?task.attemptId:undefined},env);
 if(action==='alpha-end')return meter('end');
 check(!alpha||!paramsPath,'透明执行者仅使用原冻结输入。');
 const params=paramsPath?await localObject(paramsPath):{};
 const body={actor,action,taskId:task.taskId,packageSha256:alpha?task.packageSha256:packageSha256,
  ...(alpha?{alphaSha256:packageSha256,attemptId:task.attemptId}:{params})};
 const page=await fetch(origin+'/',{redirect:'error',signal:AbortSignal.timeout(10000)});
 const token=(await page.text()).match(/name="editor-token" content="([^"]+)"/)?.[1];
 check(page.ok&&token,'无法核实叠境编辑器实例。');
 const response=await fetch(origin+'/api/canvas/component-production/execute',{method:'POST',redirect:'error',
  headers:{'content-type':'application/json','x-layerscene-token':token},body:JSON.stringify(body),signal:AbortSignal.timeout(180000)});
 const result=await response.json();
 check(response.ok,result.error||'请检查原任务账本。');
 if(action==='take'||action==='alpha-take')await meter('begin');
 if(action==='finish'||action==='release')await meter('end');
 return result;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [action,packagePath,packageSha256,paramsPath]=process.argv.slice(2);
 try{
  check(process.argv.length<=6,'可选参数仅接受一个 JSON 文件路径。');
  console.log(JSON.stringify(await executeComponent({action,packagePath,packageSha256,paramsPath})));
 }catch(error){
  console.error(JSON.stringify({error:error.message,operation:'请核对原任务状态，原调用不得重新派发。'}));
  process.exitCode=1;
 }
}
