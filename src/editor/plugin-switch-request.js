import {legacyFeatures} from './project-features.js';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {sha} from './plugin-release.js';
import {pendingResourceWork} from './resource-presence.js';
import {setTimeout as delay} from 'node:timers/promises';
import {ProjectError} from './project-service.js';

const fail=message=>{throw new ProjectError(message,409);};
export function createSwitchRequest({pluginUpdates,dataLocation,service,batchWorkbench,batchWorkbenchExecution,prepareHandoff}){
 const windows=new Map();
 let challenge=null,busy=false,locked=false,requests=0,changed=false;
 function windowState({windowId,leave,challenge:ack,projectId,revision,blocked}){
  if(!/^[0-9a-f-]{36}$/.test(windowId))fail('无效的窗口标识。');
  if(challenge&&(leave||!windows.has(windowId)))changed=true;
  if(leave)windows.delete(windowId);
  else if(challenge&&challenge===ack)windows.set(windowId,{challenge,projectId,revision,blocked:blocked!==false});
  else if(!windows.has(windowId))windows.set(windowId,{});
  return {challenge};
 }
 return {
  windowState,
  async summary(){
   const unsaved=[],tasks=[];
   for(const [id,p] of service.projects){
    const bytes=await readFile(join(service.directory(id),'project.json')).catch(()=>null);
    if(!bytes||sha(bytes)!==service.savedDigests.get(id))unsaved.push(p.name+'（需核对磁盘）');
    else if(p.revision!==JSON.parse(bytes).revision)unsaved.push(p.name);
    for(const item of pendingResourceWork(p,undefined,{includePendingReturns:true}))tasks.push(p.name+' · '+item.kind+' · '+item.reason);
   }
   return {unsaved,tasks};
  },
  begin(){
   if(locked)fail('正在切换版本，请稍后重试。');
   requests++;
   return ()=>requests--;
  },
  async confirm({id,confirmed,windowId},res){
   if(confirmed!==true)fail('请先确认更新。');
   if(busy)fail('已有更新检查正在进行。');
   if(!windows.has(windowId))fail('请刷新画布再确认切换。');
   if(!dataLocation||!prepareHandoff)fail('请从已安装的正式版画布确认切换。');
   busy=true;
   let unlock,helper,committed=false;
   const release=()=>{
    unlock?.();
    helper?.cancel?.();
    busy=locked=false;challenge=null;
   };
   try{
    const candidate=await pluginUpdates.candidate(id);
    challenge=randomUUID();changed=false;
    const deadline=Date.now()+6500;
    while([...windows.values()].some(w=>w.challenge!==challenge)){
     if(changed||Date.now()>=deadline)fail('部分窗口未响应或已变化，请核对并关闭闲置窗口后重试。');
     await delay(40);
    }
    locked=true;
    if(requests)fail('仍有请求正在处理，请稍后重试。');
    unlock=await dataLocation.prepareUpdate(service,{windows:[...windows.values()],workflows:candidate.release.workflows,projectFeatures:candidate.release.projectFeatures??legacyFeatures,batchWorkbench,batchWorkbenchExecution});
    helper=await prepareHandoff(candidate);
    if(changed||res.destroyed)fail('窗口已变化，请重新确认。');
    res.once('close',()=>{if(!committed)release();});
    res.once('finish',()=>{committed=true;helper.commit();});
    return {folder:helper.folder,version:candidate.release.productVersion};
   }catch(error){
    release();
    fail('已延后切换，下载已保留。'+(error.code==='ENOENT'?'请核对 Codex 命令、工作流及安装路径。':error.message));
   }
  }
 };
}
