import {createHash} from 'node:crypto';
import {lstat,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {localPath} from './canvas-sources.js';

const stamp=path=>lstat(path,{bigint:true}).then(
 info=>[info.ino,info.size,info.ctimeNs,info.mtimeNs].join(':'),
 error=>error.code??'unavailable');
const children=async(path,pattern)=>{
 try{
  if(!(await lstat(path)).isDirectory())return [];
  return (await readdir(path,{withFileTypes:true})).filter(entry=>entry.isDirectory()&&pattern.test(entry.name))
   .map(entry=>join(path,entry.name)).sort();
 }catch{return [];}
};

// 这里只判断是否需要重新核对。成员状态和 PNG 仍须由原工作流完整验证。
export async function ledgerVersion(service,output,files=[]){
 const directory=localPath(service,output);
 const paths=['two-stage-contract.json','component-list.md','infrastructure-policy.json','timeout-circuit-reset.json',
  'workflow-paused.json','delivery-qualification.json','standalone-acceptance.json'].map(name=>join(directory,name));
 paths.push(directory,...files.filter(Boolean).map(file=>localPath(service,file)));
 const ids=await children(join(directory,'stages'),/^C\d{2,3}$/);
 const stages=await Promise.all(ids.map(path=>children(path,/^(direct|single|solid|alpha|recovery)$/)));
 for(const stage of stages.flat())paths.push(join(stage,'component-progress.json'),join(stage,'temp'));
 const stamps=await Promise.all(paths.map(stamp));
 return createHash('sha256').update(JSON.stringify([paths,stamps])).digest('hex');
}

export function latestQualified(members){
 let latest=null;
 for(const member of members)for(const asset of member.artifacts){
  if(asset.kind!=='qualified'||!Number.isFinite(asset.modifiedAtMs)||latest&&asset.modifiedAtMs<=latest.mtimeMs)continue;
  latest={componentId:member.componentId??member.id,imageUrl:asset.imageUrl,name:member.row?.name??member.name,mtimeMs:asset.modifiedAtMs};
 }
 return latest;
}

// 按原预留与逐件回执核对。跨调用的重复指纹会降低可证实返回总数，不能用汇总数判定回退。
export function regressed(previous,current){
 const before=previous.summary,after=current.summary;
 if(before.reserved_calls>after.reserved_calls)return true;
 return previous.members.some((member,index)=>{
  const next=current.members[index];
  if(!next)return true;
  const assets=next.artifacts??next.assets;
  if((member.artifacts??member.assets).some(old=>['qualified','rejected'].includes(old.kind)&&
     !assets.some(a=>a.kind===old.kind&&a.attemptId===old.attemptId&&a.sha256===old.sha256)))return true;
  return member.stages.some(stage=>{
   const later=next.stages.find(item=>item.phase===stage.phase);
   if(!later)return true;
   if(stage.usage?.attemptIds?.some((id,i)=>later.usage?.attemptIds?.[i]!==id))return true;
   if(stage.status==='deferred_timeout'&&['pending','prepared'].includes(later.status)&&
      later.usage?.attemptIds?.includes(stage.attemptId))return false;
   if(later.attemptId!==stage.attemptId)return stage.attemptId&&before.reserved_calls===after.reserved_calls&&
     !assets.some(asset=>asset.attemptId===stage.attemptId&&asset.kind==='rejected');
   const order=['call_reserved','dispatched','saved','reviewed','committed','done'];
   if(order.includes(later.status)&&order.indexOf(stage.status)>order.indexOf(later.status))return true;
   return stage.resultFingerprint&&stage.resultFingerprint!==later.resultFingerprint;
  });
 });
}

// 画布以原请求保存投影。工作台按需直接读账本，使用相同的轻量变化标识通知打开的页面。
export function installComponentAutoSync({server,service,canvasComponentProduction:production,beginMutation,interval=2000}){
 const observed=new Map();
 let timer,closed=false;
 const active=()=>!closed&&server.listening;
 async function inputs(name){
  const run=await production.readRecord(name);
  const {target,requestId,outputDirectory}=run;
  if(run.materialsRoot||name!==`${target.projectId}_${target.pageId}_${requestId}.json`)return null;
  return {requestId,outputDirectory,issue:!!run.authorityError,files:[target.filePath,target.listPath,
   ...run.members.flatMap(m=>m.artifacts.map(a=>a.path))]};
 }
 async function scan(){
  const names=new Set(await production.recordNames());
  for(const key of observed.keys())if(!names.has(key))observed.delete(key);
  for(const name of names){
   if(!active())break;
   try{
    const file=join(service.root,'.canvas-component-production',name);
    const marker=await stamp(file);
    const saved=observed.get(name);
    if(saved?.marker===marker&&Date.now()<saved.checkAfter)continue;
    const input=saved?.marker===marker?saved.input:await inputs(name);
    if(!input){observed.set(name,{marker,input,checkAfter:Infinity});continue;}
    const version=await ledgerVersion(service,input.outputDirectory,input.files);
    let wait=saved?.wait??0,retryAt=saved?.retryAt??Infinity;
    if(saved?.version!==version||Date.now()>=retryAt||input.issue&&retryAt===Infinity){
     if(!active())break;
     const current=await production.sync({requestId:input.requestId},{active,beginMutation});
     wait=!current.authorityError&&current.summary.all_components_delivered?15*interval:0;
     retryAt=current.authorityError?Date.now()+5*interval:Infinity;
    }
    observed.set(name,{marker,input,version,checkAfter:Date.now()+wait,wait,retryAt});
   }catch{
    // 单个离线目录或未写完的记录留到下次核对，不阻塞其他工程。
    observed.delete(name);
   }
  }
 }
 async function tick(){
  try{if(!server.sameRegistration||await server.sameRegistration())await scan();}catch{ /* 数据目录暂不可用，稍后重试。 */ }
  if(active())timer=setTimeout(tick,interval).unref();
 }
 server.once('listening',()=>{timer=setTimeout(tick,interval).unref();});
 server.once('close',()=>{closed=true;clearTimeout(timer);observed.clear();});
}
