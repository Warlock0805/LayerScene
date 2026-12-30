import {randomUUID} from 'node:crypto';
import {link,open,mkdir,mkdtemp,readFile,writeFile,rm,readdir,stat,rename} from 'node:fs/promises';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {pluginRoot,releaseVersion,launchModule} from './installation.js';
import {sha,repository,compatible,newer,verifyManifest,verifyMarket,requireUpdate as ensure,maxZip,maxManifest,UpdateError} from './plugin-release.js';

// 先在同目录写完整内容。硬链接只创建新条目，不替换并发操作已占用的名字。
export async function createUpdateFile(path,contents){
 const temporary=path+'.'+randomUUID()+'.tmp';
 const file=await open(temporary,'wx');
 try{
  try{await file.writeFile(contents);await file.sync();}
  finally{await file.close();}
  await link(temporary,path);
 }finally{await rm(temporary,{force:true}).catch(()=>{});}
}

const manifestName='LayerScene-release.json';
const candidateId=/^candidate-[a-zA-Z0-9]{6}$/;
export function createPluginUpdates({directory,currentVersion,recovery=false,platform=process.platform,arch=process.arch,fetchImpl=fetch}){
 const trustFile=join(directory,'trusted.sha256');
 const environmentId=sha(JSON.stringify([resolve(process.env.CODEX_HOME||join(homedir(),'.codex')),
  resolve(fileURLToPath(pluginRoot)),resolve(directory)]));
 async function pin(){
  try{return (await readFile(trustFile,'utf8')).trim();}
  catch(error){if(error.code!=='ENOENT')throw error;return null;}
 }
 async function trust({fingerprint,confirmed}){
  ensure(!recovery,'请先核对恢复副本。');
  ensure(confirmed===true,'请确认已通过可信渠道核对指纹');
  ensure(typeof fingerprint==='string'&&/^[0-9a-f]{64}$/i.test(fingerprint),'请输入 64 位十六进制 SHA-256 指纹');
  await mkdir(directory,{recursive:true});
  try{await createUpdateFile(trustFile,fingerprint.toLowerCase());}
  catch(error){if(error.code!=='EEXIST')throw error;throw new UpdateError('已配置可信指纹，如需更换请联系管理员核对');}
  return status();
 }
 async function status(){
  const version=currentVersion??releaseVersion??JSON.parse(await readFile(new URL('plugin.json',pluginRoot))).version;
  const ids=await readdir(directory).catch(error=>{if(error.code!=='ENOENT')throw error;return [];});
  return {currentVersion:version,fingerprint:await pin(),candidates:ids.filter(id=>candidateId.test(id))};
 }
 async function validate(envelope){
  const {fingerprint,currentVersion}=await status();
  const result=verifyManifest(envelope,fingerprint);
  compatible(result.metadata,platform,arch);
  ensure(newer(result.metadata.productVersion,currentVersion),'请使用更高的正式版本');
  return result;
 }
 async function importPackage({name,bytes,envelope},signal){
  ensure(!recovery,'请先核对恢复副本和原市场。');
  const verified=await validate(envelope);
  verifyMarket({name,bytes},verified);
  ensure(!signal?.aborted,'已取消下载');
  const stage=await mkdtemp(join(directory,'.pending-'));
  const id='candidate-'+stage.slice(-6);
  try{
   await writeFile(join(stage,name),bytes,{flag:'wx'});
   await writeFile(join(stage,manifestName),JSON.stringify(envelope),{flag:'wx'});
   ensure(!signal?.aborted,'已取消下载');
   await rename(stage,join(directory,id));
   return {id,sha256:verified.asset.sha256,metadata:verified.metadata,signingKeyId:verified.signingKeyId};
  }catch(error){await rm(stage,{recursive:true,force:true});throw error;}
 }
 async function candidate(id){
  ensure(typeof id==='string'&&candidateId.test(id),'候选标识无效');
  const dir=join(directory,id),file=join(dir,manifestName);
  ensure((await stat(file)).size<=maxManifest,'签名清单过大');
  const verified=await validate(JSON.parse(await readFile(file)));
  const name=verified.asset.name,zip=join(dir,name);
  ensure((await stat(zip)).size===verified.asset.size,'ZIP 长度不符');
  return {id,sha256:verified.asset.sha256,...verifyMarket({name,bytes:await readFile(zip)},verified)};
 }
 const api='https://api.github.com/repos/'+repository+'/releases/';
 let offer;
 async function get(asset,limit,signal){
  try{return await receive(asset,limit,signal);}
  catch(error){
   if(error instanceof UpdateError)throw error;
   if(signal.aborted&&signal.reason?.name==='AbortError')throw new UpdateError('已取消下载');
   if(signal.aborted||error.name==='TimeoutError')throw new UpdateError('访问 GitHub 超时，请重新检查或手动选包');
   throw new UpdateError('网络不可用或连接中断，请重新检查或手动选包');
  }
 }
 async function receive(asset,limit,signal){
  const headers={Accept:asset?'application/octet-stream':'application/vnd.github+json'};
  const options={headers,credentials:'omit',redirect:'manual',signal};
  let response=await fetchImpl(api+(asset?'assets/'+asset.id:'latest'),options);
  if(asset&&response.status===302){
   await response.body?.cancel().catch(()=>{});
   const url=new URL(response.headers.get('location'));
   ensure(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&
    ['release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com'].includes(url.hostname),'GitHub 附件跳转地址不受信任');
   response=await fetchImpl(url.href,options);
  }
  if(response.status!==200){
   await response.body?.cancel().catch(()=>{});
   const status=response.status;
   if(status===429||status===403&&(response.headers.get('x-ratelimit-remaining')==='0'||response.headers.has('retry-after')))
    throw new UpdateError('GitHub 已限流，请稍后重试或手动选包');
   if([401,403,404].includes(status))
    throw new UpdateError('未找到正式发布或缺少访问权限。私有仓库请用自己的 GitHub 账号下载后手动选包');
   throw new UpdateError('GitHub 访问失败，请重新检查或手动选包');
  }
  const chunks=[];
  let size=0;
  for await(const chunk of response.body){
   size+=chunk.length;
   ensure(size<=limit,'GitHub 返回内容超过长度限制');
   chunks.push(chunk);
  }
  ensure(!asset||asset.size===size,'附件长度不符，请重新检查');
  return Buffer.concat(chunks);
 }
 async function check(){
  offer=null;
  const signal=AbortSignal.timeout(15000);
  const release=JSON.parse(await get(null,2*1024*1024,signal));
  const tag=release.tag_name;
  if(release.draft===true||release.prerelease===true)return {upToDate:true};
  ensure(release.draft===false&&release.prerelease===false&&typeof tag==='string'&&tag.startsWith('v'),'GitHub 正式版本标签无效');
  const {currentVersion,fingerprint}=await status();
  if(!newer(tag.slice(1),currentVersion))return {upToDate:true};
  ensure(fingerprint,'尚未配置可信签名指纹，请先向团队核对后重新检查');
  ensure(Array.isArray(release.assets),'GitHub 附件清单不完整');
  const pick=name=>{
   const items=release.assets.filter(a=>a.name===name);
   const asset=items[0];
   ensure(items.length===1&&Number.isSafeInteger(asset.id)&&asset.id>0&&asset.state==='uploaded','正式发布缺少对应平台附件或签名清单');
   return asset;
  };
  const manifest=pick(manifestName);
  ensure(manifest.size<=maxManifest,'签名清单过大');
  const envelope=JSON.parse(await get(manifest,maxManifest,signal));
  const {metadata,asset}=await validate(envelope);
  ensure(metadata.tag===tag,'GitHub 标签与签名清单不符');
  const zip=pick(asset.name);
  ensure(asset.size===zip.size&&(!zip.digest||zip.digest==='sha256:'+asset.sha256),'GitHub 附件长度或摘要不符');
  offer={tag,zip,envelope};
  return {metadata,asset,notes:typeof release.body==='string'?release.body:''};
 }
 async function download({tag,confirmed},signal){
  ensure(confirmed===true,'请先确认下载');
  ensure(offer&&offer.tag===tag,'请重新检查目标版本');
  const {zip,envelope}=offer;
  offer=null;
  const timeout=AbortSignal.timeout(180000);
  const bytes=await get(zip,zip.size,signal?AbortSignal.any([signal,timeout]):timeout);
  return importPackage({bytes,name:zip.name,envelope},signal);
 }
 async function overview(){
  const result=await status(),staged=[];
  for(const id of recovery?[]:result.candidates){
   try{
    const file=join(directory,id,manifestName);
    if((await stat(file)).size>maxManifest)continue;
    const {metadata,asset}=await validate(JSON.parse(await readFile(file)));
    staged.push({id,metadata,sha256:asset.sha256});
   }catch{/* 已安装或已失效的包不再提供切换。 */}
  }
  const progress=await readFile(join(directory,'switch.json'),'utf8').then(JSON.parse,()=>null);
  return {...result,staged,progress};
 }
 return {environmentId,status,overview,trust,importPackage,candidate,check,download};
}

// 手动选包按清单原始字节和 ZIP 顺序传入，避免大文件转成 base64。
export async function updateRequest(updates,action,req,res){
 try{
  const importing=action==='import',chunks=[];
  let size=0;
  for await(const chunk of req){
   size+=chunk.length;
   ensure(size<=(importing?maxZip+maxManifest:4096),'附件或请求过大');
   chunks.push(chunk);
  }
  const body=Buffer.concat(chunks);
  if(importing){
   const split=Number(req.headers['x-manifest-size']);
   ensure(Number.isInteger(split)&&split>0&&split<=maxManifest&&split<size,'签名清单长度无效');
   return await updates.importPackage({name:req.headers['x-zip-name'],envelope:JSON.parse(body.subarray(0,split)),bytes:body.subarray(split)});
  }
  const controller=new AbortController();
  res.once('close',()=>controller.abort());
  return await updates[action](JSON.parse(body),controller.signal);
 }catch(error){
  if(error instanceof UpdateError)throw error;
  if(error instanceof SyntaxError)throw new UpdateError('无法读取版本清单，请重新获取正式版');
  throw new UpdateError('无法检查或暂存更新，请检查附件、磁盘空间和目录权限');
 }
}

// 聊天只接受官方版本或已验签候选。检查和查询不连接画布，也不打开数据位置。
export async function chatUpdate(action,args,{origin,api,ensureCanvasEditor,envOptions,fetchImpl,verify}){
 const {editorPrivateDirectory}=await import(launchModule);
 const {readOperation,validOperation}=await import('./plugin-update-status.js');
 const {verifyEnvironment}=await import('./plugin-switch.js');
 const directory=join(envOptions?.privateDirectory??editorPrivateDirectory(),'updates');
 const home=process.env.CODEX_HOME||join(homedir(),'.codex');
 const old=resolve(fileURLToPath(pluginRoot));
 const updates=createPluginUpdates({directory,fetchImpl,...envOptions});
 const currentVersion=envOptions?.currentVersion??releaseVersion??JSON.parse(await readFile(new URL('plugin.json',pluginRoot))).version;
 const {operationId,candidateId,confirmed,targetVersion,sha256}=args;
 ensure(operationId===undefined||validOperation(operationId),'请核对操作编号。');
 if(action==='apply_update')ensure(operationId&&confirmed===true,'请明确确认本次候选和切换操作。');
 const prior=await readOperation(directory,operationId);
 if(action==='update_status'){
  const state=prior??{operationId:operationId??null,phase:operationId?'未找到该操作':'暂无更新记录',chat:'待复验'};
  if(prior&&!prior.active&&releaseVersion){
   try{
    await verifyEnvironment({home,old,current:currentVersion});
    state.installationVerified=currentVersion===prior.installedVersion;
   }catch{state.installationVerified=false;}
   if(!state.installationVerified&&!state.protectedCopy)state.next='实际安装与回执尚未核对，请检查 Codex 市场来源、启用状态与版本，保留备份。';
  }
  if(state.installationVerified&&prior.phase==='已复验'&&args.chatEvidence){
   const {verifyChatEvidence}=await import('./plugin-chat-check.js');
   const result=await verifyChatEvidence(args.chatEvidence);
   state.chat=result.ready?'已生效':'待复验';
   state.next=result.message;
  }
  return {...state,currentVersion};
 }
 if(action==='apply_update'&&prior){
  ensure(prior.candidateId===candidateId&&prior.sha256===sha256,'操作编号已用于其他候选，请核对原回执。');
  return prior;
 }
 const latest=operationId?await readOperation(directory):prior;
 if(latest?.active||latest?.protectedCopy)return {...latest,canPrepare:false};
 const {fingerprint}=await updates.status();
 const local={currentVersion,trusted:!!fingerprint,canPrepare:false};
 if(action==='check_update'&&args.versionOnly)return local;
 try{await (verify??verifyEnvironment)({home,old,current:currentVersion});}
 catch{return {...local,next:'请核对当前账号的 Codex CLI、CODEX_HOME、唯一的 layerscene-local 来源、启用状态及安装版本。原登记已保留。'};}
 if(action==='check_update'){
  const {staged}=await updates.overview();
  const candidates=staged.map(({id,metadata,sha256})=>({candidateId:id,targetVersion:metadata.productVersion,sha256}));
  let offer;
  try{offer=await updates.check();}
  catch(error){
   if(!(error instanceof UpdateError))throw error;
   const next=!fingerprint&&error.message.includes('指纹')?
    '请通过维护者独立渠道取得 Ed25519 公钥指纹，在「更多 → 关于叠境」核对并保存后重查。':error.message;
   return {...local,candidates,next};
  }
  if(offer.upToDate)return {...local,upToDate:true,candidates,next:'暂无更高的正式版本。'};
  return {...local,candidates,canPrepare:true,targetVersion:offer.metadata.productVersion,
   sha256:offer.asset.sha256,size:offer.asset.size,releaseNotes:offer.notes};
 }
 ensure(confirmed===true&&typeof sha256==='string'&&/^[0-9a-f]{64}$/.test(sha256),'请确认本次目标及已验证的摘要。');
 const preview=action==='prepare_update';
 let id=candidateId;
 if(preview&&!id){
  const offer=await updates.check();
  ensure(offer.metadata?.productVersion===targetVersion&&offer.asset.sha256===sha256,'目标版本或摘要已变化，请重新检查并确认下载。');
  id=(await updates.download({tag:offer.metadata.tag,confirmed})).id;
 }
 const candidate=await updates.candidate(id);
 ensure(candidate.sha256===sha256&&(!preview||candidate.release.productVersion===targetVersion),'暂存候选已变化，请重新核对。');
 const staged={candidateId:id,targetVersion:candidate.release.productVersion,sha256,signingKeyId:candidate.signingKeyId};
 try{
  await ensureCanvasEditor(origin,{update:true});
  const result=await api('/api/updates/'+(preview?'preview':'apply'),
   {id,sha256,currentVersion,operationId,confirmed,environmentId:updates.environmentId},{},AbortSignal.timeout(180000));
  return preview?{...staged,compatible:result.compatible,next:'请明确确认该候选与操作编号后切换。'}:result;
 }catch(error){
  const receipt=operationId&&await readOperation(directory,operationId);
  if(receipt&&receipt.candidateId===id&&receipt.sha256===sha256)return receipt;
  const reason=error.status===409&&error.message.startsWith('已延后切换')?error.message:
   /没有可识别/.test(error.message)?'工程目录中没有可识别的叠境数据，请在设置中核对位置。':
   /迁移|数据位置/.test(error.message)?'请在画布设置中核对数据位置、配置和待迁移状态。':
   /端口|4325/.test(error.message)?'请核对端口 4325 上的画布身份和版本，保留未知进程。':
   '画布交接尚未确认，请先查询原操作并核对本机服务。';
  return {...staged,operationId,compatible:false,next:reason};
 }
}
