import {readOperation,validOperation} from './plugin-update-status.js';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {sha,UpdateError} from './plugin-release.js';
import {pendingResourceWork} from './resource-presence.js';
import {setTimeout as delay} from 'node:timers/promises';
import {ProjectError} from './project-service.js';

const fail=message=>{throw new ProjectError(message,409);};
export function createSwitchRequest({pluginUpdates,dataLocation,service,batchWorkbench,batchWorkbenchExecution,prepareHandoff}){
 const windows=new Map();
 let challenge=null,busy=false,locked=false,requests=0,changed=false;
 function windowState({windowId,leave,challenge:ack,projectId,revision,blocked}){
  if(!/^[0-9a-f-]{36}$/.test(windowId))fail('无效的窗口标识。');
  if(challenge&&(leave||!windows.has(windowId)||locked&&ack===challenge))changed=true;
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
  async confirm({id,confirmed,windowId,operationId=randomUUID(),sha256,currentVersion,environmentId},res,mode='canvas'){
   const preview=mode==='preview',chat=mode!=='canvas';
   if(!validOperation(operationId))fail('操作编号无效。');
   if(!preview&&confirmed!==true)fail('请先确认更新。');
   if(busy)fail('已有更新检查正在进行。');
   if(!chat&&!windows.has(windowId))fail('请刷新画布再确认切换。');
   if(!dataLocation||!prepareHandoff)fail('请从已安装的正式版画布确认切换。');
   busy=true;
   let unlock,helper,committed=false;
   const release=async()=>{
    unlock?.();
    try{await helper?.cancel?.();}
    finally{busy=locked=false;challenge=null;}
   };
   try{
    const directory=join(dataLocation.privateDirectory,'updates');
    const prior=await readOperation(directory,operationId);
    if(prior){
     if(prior.candidateId!==id||prior.sha256!==sha256)fail('操作编号已用于其他候选。');
     await release();
     return prior;
    }
    const latest=await readOperation(directory);
    if(latest?.active||latest?.protectedCopy)fail('已有切换或恢复保护，请先查询原操作。');
    const {currentVersion:current}=await pluginUpdates.status();
    if(chat&&(currentVersion!==current||environmentId!==pluginUpdates.environmentId))fail('当前编辑器版本已变化，请重新检查。');
    const candidate=await pluginUpdates.candidate(id);
    if(sha256!==candidate.sha256)fail('候选摘要已变化，请重新确认。');
    await dataLocation.assertAvailable();
    challenge=randomUUID();changed=false;
    const deadline=Date.now()+6500;
    while([...windows.values()].some(w=>w.challenge!==challenge)){
     if(changed||Date.now()>=deadline){
      const ids=[...windows].filter(([,w])=>w.challenge!==challenge).map(([id])=>id.slice(0,8));
      fail('窗口 '+ids.join('、')+' 未响应或已变化，请核对并关闭闲置窗口后重试。');
     }
     await delay(40);
    }
    locked=true;
    if(requests)fail('仍有请求正在处理，请稍后重试。');
    const blocked=[...windows].filter(([,w])=>w.blocked).map(([id])=>id.slice(0,8));
    if(blocked.length)fail('窗口 '+blocked.join('、')+' 有未应用的草稿，请先处理。');
    unlock=await dataLocation.prepareUpdate(service,{windows:[...windows.values()],candidate,current,operationId,preview,batchWorkbench,batchWorkbenchExecution});
    if(changed)fail('窗口已变化，请重新确认。');
    if(preview){await release();return {compatible:true};}
    helper=await prepareHandoff(candidate,{operationId,preflight:unlock});
    if(changed||res.destroyed)fail('窗口已变化，请重新确认。');
    res.once('close',()=>{if(!committed)release().catch(console.error);});
    res.once('finish',()=>{
     if(changed){release().catch(console.error);return;}
     committed=true;helper.commit();
    });
    return {operationId,candidateId:id,phase:'已受理',targetVersion:candidate.release.productVersion,
     ...(chat?{next:'正在释放旧版更新连接。请重连后按操作编号查询进度，等待安装、编辑器和聊天复验。'}:{folder:helper.folder,version:candidate.release.productVersion})};
   }catch(error){
    await release();
    const reason=error.code==='ENOSPC'?'备份空间不足，请释放空间。':
     error instanceof ProjectError||error instanceof UpdateError?error.message:'请核对 Codex 命令、工作流、安装路径和目录权限。';
    fail('已延后切换，下载已保留。'+(chat?reason.replace(/(?:[A-Za-z]:[\\/]|\/|\\\\).*/g,'（请在设置中核对路径）'):reason));
   }
  }
 };
}
