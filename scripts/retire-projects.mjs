import {readFile,writeFile,readdir,lstat,realpath} from 'node:fs/promises';
import {resolve,isAbsolute,dirname,join} from 'node:path';
import {createConnection} from 'node:net';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {ProjectService} from '../src/editor/project-service.js';
import {editorPrivateDirectory} from '../src/editor/data-location.js';
import {purgeReceipt} from '../src/editor/project-purge.js';

const usage='用法：node scripts/retire-projects.mjs --root <工程根绝对路径> --plan <计划绝对路径> [--execute --confirmed --writers-stopped]';
const args=process.argv.slice(2),values={};
for(let i=0;i<args.length;i++){
 const key=args[i];
 if(['--execute','--confirmed','--writers-stopped','--help'].includes(key)){values[key]=true;continue;}
 if(!['--root','--plan'].includes(key)||!args[i+1]||args[i+1].startsWith('--'))throw Error(usage);
 values[key]=args[++i];
}
if(values['--help']){console.log(usage);process.exit(0);}
for(const key of ['--root','--plan'])if(!isAbsolute(values[key]??''))throw Error(usage);
const root=resolve(values['--root']),planFile=resolve(values['--plan']);
async function noLinks(path){
 for(let current=path;;current=dirname(current)){
  if((await lstat(current)).isSymbolicLink())throw Error('维护路径包含重解析链接，停止处理：'+current);
  if(dirname(current)===current)break;
 }
}
await noLinks(root);
const actualRoot=await realpath(root);
const service=new ProjectService(actualRoot,{globalStyleDirectory:join(editorPrivateDirectory(),'.global-styles')});
const ids=async()=> (await readdir(actualRoot,{withFileTypes:true})).filter(e=>/^[0-9a-f-]{36}$/.test(e.name)).map(e=>e.name).sort();
if(!values['--execute']){
 const projects=[];
 for(const id of await ids())projects.push(await service.previewProjectRetirement(id));
 const plan={schemaVersion:1,root:actualRoot,operationId:randomUUID(),createdAt:new Date().toISOString(),projects};
 await writeFile(planFile,JSON.stringify(plan,null,2),{flag:'wx'});
 console.log(JSON.stringify({plan:planFile,root:actualRoot,projects:projects.map(p=>({id:p.id,name:p.name,directory:p.directory,revision:p.revision,backups:p.backups.files,pendingWorkCount:p.pendingWorkCount})),action:'请核对计划；执行前保存工程并停止产品服务、派发及相关写入。'},null,2));
}else{
 if(!values['--confirmed']||!values['--writers-stopped'])throw Error('执行需明确确认计划，并确认已保存工程、停止产品服务及相关派发和写入');
 const online=await new Promise((done,reject)=>{const socket=createConnection({host:'127.0.0.1',port:4325});socket.once('connect',()=>{socket.destroy();done(true);});socket.once('error',e=>{socket.destroy();if(e.code==='ECONNREFUSED')done(false);else reject(e);});socket.setTimeout(2000,()=>{socket.destroy();reject(Error('无法核对产品服务状态'));});});
 if(online)throw Error('产品服务仍在 127.0.0.1:4325 运行，请先保存工程并停止服务');
 const plan=JSON.parse(await readFile(planFile,'utf8'));
 if(plan.schemaVersion!==1||plan.root!==actualRoot||!Array.isArray(plan.projects)||! /^[\w-]{1,100}$/.test(plan.operationId??''))throw Error('计划身份与指定工程根不符');
 const frozenIds=plan.projects.map(p=>p.id).sort();
 if(new Set(frozenIds).size!==frozenIds.length)throw Error('计划包含重复工程');
 for(const id of await ids())if(!frozenIds.includes(id))throw Error('出现计划外工程，请重新核对完整范围：'+id);
 // 整组先核对，避免末项已变化时仍处理前面的工程。已冻结的原操作可中断续跑。
 for(const project of plan.projects){
  service.directory(project.id);
  const input={...project,confirmed:true,deleteBackups:true,operationId:plan.operationId};
  const receipt=await purgeReceipt(service,project.id);
  if(receipt){if(receipt.retired!==true||!isDeepStrictEqual(receipt.input,input))throw Error('工程已有其他清理范围：'+project.id);}
  else if(!isDeepStrictEqual(await service.previewProjectRetirement(project.id),project))throw Error('工程或备份内容已变化，请重新核对计划：'+project.id);
 }
 const results=[];
 for(const project of plan.projects)results.push(await service.retireProject(project.id,{...project,confirmed:true,deleteBackups:true,operationId:plan.operationId}));
 console.log(JSON.stringify({root:actualRoot,operationId:plan.operationId,results,remainingProjects:await service.list({includeDeleted:true}),action:'可在统一产品地址重启服务，核对旧入口拒绝及新工程创建、保存和重开。'},null,2));
}
