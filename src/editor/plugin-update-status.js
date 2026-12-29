import {readFile,readdir,lstat,rename} from 'node:fs/promises';
import {join,relative,basename,dirname} from 'node:path';
import {requireUpdate as ensure} from './plugin-release.js';
import {saveProgress,planHash,verifyEnvironment,updateInventory,codex} from './plugin-switch.js';

export const validOperation=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(id);
const read=async(dir,name)=>readFile(join(dir,name+'.json'),'utf8').then(JSON.parse,error=>{
 if(error.code!=='ENOENT')throw error;
 return null;
});
const folderName=/^switch-[\w-]+$/;
const manual='请保留市场、原件和备份，按安装与恢复说明核对 active.json、plan.json 和实际安装。';
function alive(pid){
 if(!Number.isSafeInteger(pid)||pid<=0)return true;
 try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}
}
function receiptId(record){
 if(record?.operationId)return record.operationId;
 // 旧画布以备份目录区分操作。只返回末级名称，保留旧版原始回执。
 const id=record?.folder&&basename(record.folder);
 return folderName.test(id)?id:null;
}
export async function readOperation(directory,operationId){
 ensure(operationId===undefined||validOperation(operationId),'操作编号无效。');
 const active=await read(directory,'active'),recovery=await read(directory,'recovery');
 let receipt=await read(directory,'switch');
 if(active&&(!operationId||receiptId(active)===operationId)){
  ensure(typeof active.folder==='string'&&folderName.test(relative(directory,active.folder))&&
   (await lstat(active.folder)).isDirectory(),'交接目录异常。'+manual);
  const plan=await read(active.folder,'plan');
  const local=await read(active.folder,'switch');
  ensure(plan&&plan.folder===active.folder&&(!active.planHash||active.planHash===planHash(plan))&&
   active.operationId===plan.operationId&&(!local||local.operationId===plan.operationId&&local.id===plan.id),
   '交接记录不一致。'+manual);
  receipt=local??{operationId:plan.operationId,folder:plan.folder,target:plan.version,id:plan.id,phase:'已备份'};
 }else if(operationId&&receiptId(receipt)!==operationId){
  receipt=null;
  const entries=await readdir(directory,{withFileTypes:true}).catch(error=>{if(error.code!=='ENOENT')throw error;return [];});
  for(const entry of entries){
   if(!entry.isDirectory()||!folderName.test(entry.name))continue;
   const item=await read(join(directory,entry.name),'switch');
   if(receiptId(item)===operationId){receipt=item;break;}
  }
 }
 if(!receipt&&!active&&!recovery)return null;
 if(operationId&&receiptId(receipt)!==operationId)return null;
 const running=active&&(alive(active.worker)||alive(active.owner));
 const protectedCopy=!!recovery;
 const interrupted=!!active&&!running;
 const phase=receipt?.phase??(protectedCopy?'恢复保护':receipt?.target&&receipt.installed===receipt.target&&receipt.editor===receipt.target?'已复验':'待核对');
 const pending=!active&&phase==='已复验';
 return {operationId:receiptId(receipt),candidateId:receipt?.id??null,sha256:receipt?.sha256??null,phase,targetVersion:receipt?.target??null,
  installedVersion:receipt?.installed??null,editorVersion:receipt?.editor??null,
  backup:receipt?.folder?basename(receipt.folder):null,
  active:!!active,interrupted,protectedCopy,failure:receipt?.failure??null,rollback:receipt?.rollback??null,
  chat:'待复验',next:running?'正在交接，请按原操作编号查询。':
   receipt?.rollback?.failure?.code==='CACHE_IN_USE'?'请保存工作并重启 Codex 释放占用。'+manual:interrupted?manual:
   protectedCopy?'恢复保护已启用。请先另存兼容副本中的新编辑，再核对原市场和备份。':
   pending?'本机已更新，当前聊天待复验。请重开聊天，必要时重启 Codex，再从关于叠境复验。':
   receipt?.phase==='已取消'||receipt?.phase==='已停止'?'请核对阻塞项，保留下载并重新确认。':manual};
}

// 仅在正式启动时收尾。中间阶段、未知进程和兼容副本保留保护，查询本身始终只读。
export async function reconcileStartup(directory,{old,current,home,run=codex}){
 const active=await read(directory,'active');
 if(!active)return;
 const state=await readOperation(directory);
 ensure(state.interrupted&&!state.protectedCopy&&active.planHash,'正在切换或交接未完成。'+state.next);
 const plan=await read(active.folder,'plan');
 const complete=state.phase==='已复验';
 const untouched=['已备份','已受理','已停止','已取消'].includes(state.phase)&&!await read(plan.folder,'executing');
 ensure((complete||untouched)&&home===plan.home&&current===(complete?plan.version:plan.current)&&
  (!complete||state.installedVersion===current&&state.editorVersion===current),manual);
 const market=await verifyEnvironment({old,current,home,run});
 ensure(!relative(market,complete?plan.target:plan.previous),manual);
 if(untouched){
  const inventory=await updateInventory(plan.root,dirname(directory));
  ensure(inventory.dataDigest===plan.dataDigest&&inventory.configDigest===plan.configDigest,manual);
 }
 const latest=await read(directory,'active');
 ensure(latest?.planHash===active.planHash,manual);
 if(untouched)await saveProgress(plan,{phase:'已停止',installed:current,editor:null,
  failure:state.failure,message:'已核对原安装和工程，切换尚未执行。请使用已下载的候选重新确认。'});
 await rename(join(directory,'active.json'),join(plan.folder,'reconciled.json'));
}
