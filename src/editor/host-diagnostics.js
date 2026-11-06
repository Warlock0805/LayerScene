import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
import {ProjectError} from './project-service.js';
import {visualPageState} from './page-state.js';

const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const clone=value=>structuredClone(value);
const quote=value=>"'"+String(value).replaceAll("'","''")+"'";
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));

// 诊断只登记宿主实际执行的只读证据；浏览器与聊天回写均不能自报能力。
export function createHostDiagnostics({service,transport,verifyProbe,checkArtifacts,getConnectionGeneration,directory=join(service.root,'.host-diagnostics'),now=()=>Date.now()}){
 let origin='',serial=Promise.resolve();
 const lock=fn=>{const next=serial.catch(()=>{}).then(fn);serial=next;return next;};
 const file=id=>join(directory,hash(id)+'.json');
 const read=async id=>{try{return JSON.parse(await readFile(file(id),'utf8'));}catch(error){if(error.code==='ENOENT')return null;throw new ProjectError('宿主诊断记录无法读取，请核对原操作',409);}};
 async function save(value){await mkdir(directory,{recursive:true});const temp=file(value.operationId)+'.'+randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(value),{mode:0o600});await rename(temp,file(value.operationId));}
 function selection(id,role){const s=service.conversationState(id);if(!['planning','editing'].includes(role))throw new ProjectError('聊天职责无效');const binding=s[role]?.current;if(!binding||!s.codexProject)throw new ProjectError('请先核验并保存本工程的职责聊天',409);return {binding,codexProject:s.codexProject};}
 const view=r=>r?{operationId:r.operationId,kind:'host-diagnostic',workspaceId:r.workspaceId,role:r.role,bindingId:r.binding.id,state:r.state,createdAt:r.createdAt,message:r.message??null,requiredFiles:r.files.map(f=>({path:f.path,sha256:f.sha256})),capabilities:r.capabilities??{}}:null;
 async function evidence(id,role,binding){const generation=await getConnectionGeneration(),r=await read('evidence-'+id+'-'+role);return r?.binding.id===binding.id&&r.connectionGeneration===generation?r:null;}
 async function finalize(r){
  if(!r||r.state==='verified'||!r.callbackReceived)return r;
  const current=selection(r.workspaceId,r.role);if(current.binding.id!==r.binding.id||await getConnectionGeneration()!==r.connectionGeneration){r.state='blocked';r.message='聊天或本机连接已变化，诊断证据保留在原归属';await save(r);return r;}
  const verified=await verifyProbe?.({proof:{threadId:r.binding.threadId,projectId:r.binding.projectId},challenge:{operationId:r.operationId,digest:r.digest,createdAt:r.createdAt,expiresAt:r.expiresAt,expectedProject:r.binding.projectId,expectedHost:r.binding.host,command:r.command,code:r.code,...(r.loaderCode?{loaderCode:r.loaderCode}:{}),files:clone(r.files),images:clone(r.images),...(r.deliveryMessage?{deliveryMessage:clone(r.deliveryMessage)}:{})}});
  if(verified?.status!=='verified'){r.state='pending-native';r.message='已收到诊断回写，等待核对当前聊天的实际执行记录';await save(r);return r;}
  const checked=r.files.every(f=>verified.files?.some(v=>v.path===f.path&&v.sha256===f.sha256&&v.readable===true));
  if(!checked){r.state='blocked';r.message='宿主实际读取的资料与冻结范围不符';await save(r);return r;}
  if(r.images.some(path=>!verified.viewedImages?.includes(path))){r.state='pending-native';r.message='文件指纹已核对，等待当前原图的实际读取记录';await save(r);return r;}
  const previous=await evidence(r.workspaceId,r.role,r.binding),files=new Map((previous?.files??[]).map(f=>[f.path,f]));for(const f of r.files)files.set(f.path,f);
  r.state='verified';r.message='当前职责聊天的只读诊断已通过';r.nativeEvidence=verified.nativeEvidence;
  const catalog=verified.catalog?.tools??[],hasGeneration=catalog.some(t=>/image_gen.*imagegen/.test(t.name)),hasView=catalog.some(t=>/view_image/.test(t.name)),viewed=r.images.every(path=>verified.viewedImages?.includes(path));
  r.capabilities={identity:{status:'verified'},messageDelivery:{status:'verified'},fileAccess:{status:'verified'},callback:{status:'verified'},...(hasGeneration?{imageGeneration:{status:'verified',evidenceKind:'native-tool-catalog',message:'当前聊天已实际列出图片工具契约；图片执行结果由原任务核对'}}:{}),...(hasView&&viewed?{imageRead:{status:'verified',evidenceKind:r.images.length?'native-image-read':'native-tool-catalog'}}:{}),...(verified.capabilities??{})};
  await save({...r,operationId:'evidence-'+r.workspaceId+'-'+r.role,files:[...files.values()]});await save(r);return r;
 }
 async function inspect(id,operationId){return lock(async()=>{const r=await read(operationId);if(!r||r.workspaceId!==id)throw new ProjectError('未找到本工程宿主诊断',404);return {operation:view(await finalize(r))};});}
 async function prepare(id,input){return lock(async()=>{
  if(input.confirmed!==true)throw new ProjectError('请明确确认当前任务的只读宿主准备',409);
  const {binding,codexProject}=selection(id,input.role),raw=clone(input.context??input),context={...raw.context,...raw};delete context.context;if(context.kind==='visual-draft'&&context.pageId){const visual=visualPageState(service.current(id),context.pageId);if(visual.input?.digest===context.inputDigest)context.visualInput=clone(visual.input);}const artifacts=await checkArtifacts({id,input:context,binding}),manifest=artifacts.manifest;
  if(artifacts.checks.some(c=>c.id==='artifacts'&&!c.ready))throw new ProjectError('必要资料尚未就绪，请恢复原任务资料',409);
  const previous=await evidence(id,input.role,binding),files=manifest.files.filter(f=>!previous?.files.some(old=>old.path===f.path&&old.sha256===f.sha256));
  const connectionGeneration=await getConnectionGeneration(),key='probe-'+hash({id,role:input.role,binding:binding.id,connectionGeneration,files:files.map(f=>[f.path,f.sha256]),images:files.filter(f=>/\.(?:png|webp|jpe?g)$/i.test(f.path)).map(f=>f.path)});
  const prior=await read(key);if(prior)return {operation:view(await finalize(prior))};
  if(!files.length&&previous)return {operation:view(previous)};
  const createdAt=now(),callbackToken=randomBytes(32).toString('hex'),r={operationId:key,workspaceId:id,role:input.role,binding:clone(binding),codexProject:clone(codexProject),connectionGeneration,files:files.map(f=>({path:f.path,sha256:f.sha256})),images:files.filter(f=>/\.(?:png|webp|jpe?g)$/i.test(f.path)).map(f=>f.path),createdAt,expiresAt:createdAt+30*60*1000,state:'prepared',tokenDigest:hash(callbackToken)};
  r.digest=hash({operationId:key,workspaceId:id,role:r.role,binding:r.binding,connectionGeneration,files:r.files,createdAt});
  const callbackUrl=origin+`/api/host/diagnostics/${key}/result`;
  // 固定命令包含本次一次性身份与限定文件；不遍历目录，不写工程，不调用图片。
  r.command="$ErrorActionPreference='Stop'; $paths=@("+r.files.map(f=>quote(f.path)).join(',')+"); $observed=@($paths | ForEach-Object { [ordered]@{path=$_;sha256=(Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash.ToLowerInvariant();readable=$true} }); $receipt=Invoke-RestMethod -Method Post -Uri "+quote(callbackUrl)+" -Headers @{Authorization="+quote('Bearer '+callbackToken)+"} -ContentType 'application/json' -Body "+quote(JSON.stringify({operationId:key,digest:r.digest}))+"; [ordered]@{operationId="+quote(key)+";digest="+quote(r.digest)+";files=$observed} | ConvertTo-Json -Depth 6 -Compress";
  r.code='text(JSON.stringify({operationId:'+JSON.stringify(key)+',digest:'+JSON.stringify(r.digest)+',tools:ALL_TOOLS.filter(t=>/image_gen|view_image/.test(t.name)).map(t=>({name:t.name,description:t.description}))}));const result=await tools.exec_command('+JSON.stringify({cmd:r.command,workdir:service.directory(id),sandbox_permissions:'require_escalated',justification:'允许读取已确认任务的限定资料并向本机LayerScene服务回写只读诊断结果吗？'})+');text(result.output);'+r.images.map(path=>'const viewed'+r.images.indexOf(path)+'=await tools.view_image({path:'+JSON.stringify(path)+'});image(viewed'+r.images.indexOf(path)+'.image_url);').join('');
  await save(r);r.state='submitting';await save(r);
  try{const receipt=await transport.submit({requestId:key,targetThreadId:binding.threadId,text:'核对当前任务的宿主只读能力',context:{kind:'host-diagnostic'},callback:{url:callbackUrl,token:callbackToken},diagnostic:{operationId:key,digest:r.digest,code:r.code,files:r.files,expiresAt:r.expiresAt}});if(receipt?.diagnosticMessage){r.deliveryMessage={path:receipt.diagnosticMessage.path,sha256:receipt.diagnosticMessage.sha256};if(receipt.diagnosticMessage.loaderCode)r.loaderCode=receipt.diagnosticMessage.loaderCode;}r.state='waiting';r.message='只读诊断已投递，等待实际执行记录';}
  catch(error){r.state=error.delivery==='rejected'?'failed':'unknown';r.message=error.delivery==='rejected'?'诊断消息未被接收，原任务与输入保留':'诊断投递结果未知，请核对原操作；不会重复投递';}
  await save(r);return {operation:view(r)};
 });}
 async function receive(operationId,token,input){return lock(async()=>{const r=await read(operationId);if(!r||!same(hash(token??''),r.tokenDigest))throw new ProjectError('宿主诊断凭据无效',403);if(input.operationId!==operationId||input.digest!==r.digest)throw new ProjectError('宿主诊断与原操作不符',409);r.callbackReceived=true;await save(r);return {operation:view(await finalize(r))};});}
 async function checkCapabilities({workspaceId,role,binding}){if(!binding)return {};const r=await evidence(workspaceId,role,binding);return clone(r?.capabilities??{});}
 async function verifyHostAccess({id,input,binding,manifest}){const role=input.role??binding.role,r=await evidence(id,role,binding);return {status:r?'verified':'unverified',host:binding.host,bindingId:binding.id,manifestDigest:manifest.digest,files:(r?.files??[]).map(f=>({...f,readable:true})),message:r?undefined:'当前资料尚未由本职责聊天实际读取；确认开始后自动核对'};}
 async function instructions(id,operationId){const r=await read(operationId);if(!r||r.workspaceId!==id)throw new ProjectError('未找到本工程宿主诊断',404);return {operation:view(r),code:r.loaderCode??r.code,...(r.loaderCode?{diagnosticCode:r.code}:{})};}
 return {setOrigin:value=>{origin=value;},prepare,inspect,receive,checkCapabilities,verifyHostAccess,instructions};
}
