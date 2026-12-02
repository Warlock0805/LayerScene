import {execFile} from 'node:child_process';
import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {promisify} from 'node:util';

const exec=promisify(execFile);

export async function runRestyleSkill(service,command,manifestPath,...args){
 const python=await service.workflowRuntime.imagePython();
 const script=resolve(process.env.CODEX_HOME??resolve(homedir(),'.codex'),'skills','change-ui-style','scripts','ui_style_job.py');
 try{
  const {stdout}=await exec(python,['-B',script,command,manifestPath,...args],{
   timeout:35000,maxBuffer:8*1024*1024,windowsHide:true,encoding:'utf8',env:{...process.env,PYTHONIOENCODING:'utf-8'}
  });
  return stdout;
 }catch(error){
  throw service.editError(`原 change-ui-style 清单操作待核对，${error.stderr?.trim()||error.code||error.message}`,409);
 }
}
