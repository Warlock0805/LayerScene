import {workflowSource} from './workflow-source.js';
import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {promisify} from 'node:util';

const exec=promisify(execFile);

export async function restyleWorkflow(service,expected){
 const {name,version,fingerprint,files,root}=await service.workflowRuntime.requireBundledWorkflow('change-ui-style',expected)
  .catch(error=>{throw service.editError(error.message,error.status??503);});
 const resources=Object.fromEntries(Object.keys(files).map(key=>[key,join(root,key)]));
 const workflow={name,version,fingerprint,files};
 return {workflow,resources,workflowSource:workflowSource({workflow,root})};
}

export async function boundRestyleWorkflow(service,expected){
 if(!expected)throw service.editError('缺少原批次换风格工作流版本与指纹，请恢复原制作记录再接续。',409);
 return restyleWorkflow(service,expected);
}

export async function runBoundRestyleSkill(service,expected,command,manifestPath,...args){
 const python=await service.workflowRuntime.imagePython();
 const {resources}=await boundRestyleWorkflow(service,expected);
 const script=resources['scripts/ui_style_job.py'];
 try{
  const {stdout}=await exec(python,['-B',script,command,manifestPath,...args],{
   timeout:35000,maxBuffer:8*1024*1024,windowsHide:true,encoding:'utf8',env:{...process.env,PYTHONIOENCODING:'utf-8'}
  });
  return stdout;
 }catch(error){
  throw service.editError(`原 change-ui-style 清单操作待核对，${error.stderr?.trim()||error.code||error.message}`,409);
 }
}
