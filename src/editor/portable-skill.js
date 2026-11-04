import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createWorkflowRuntime } from './component-runtime.js';

// stdin 只传路径；原工程内不创建 transport、锁、许可或恢复事务。
export function createArchiveReader(options={}) {
 const runtime=options.runtime??createWorkflowRuntime(options);
 return async request=>{const ready=await runtime.requireReady(request.workflow,{requireBinding:true});return new Promise((resolve,reject)=>{
  const child=spawn(ready.dependencies.python.executable,['-B',fileURLToPath(new URL('./portable-skill.py',import.meta.url))],{windowsHide:true,shell:false,env:{...process.env,PYTHONIOENCODING:'utf-8'},stdio:['pipe','pipe','pipe']});
  let out='',stderr='';child.stdout.on('data',b=>{out+=b;if(out.length>2*1024*1024)child.kill();});child.stderr.on('data',b=>{stderr=(stderr+b).slice(-2000);});
  child.once('error',reject);child.once('close',code=>{try{const value=JSON.parse(out);if(code)reject(new Error(value.error??stderr));else resolve({...value,workflow:{version:ready.workflow.version,fingerprint:ready.workflow.fingerprint}});}catch{reject(new Error(`原skill档案核验失败：${stderr||code}`));}});
  child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify({skillRoot:ready.workflow.root,output:request.output}));
 });};
}
