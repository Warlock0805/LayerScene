import { mkdir, readFile, writeFile, readdir, lstat, rm } from 'node:fs/promises';
import { resolve, join, isAbsolute, dirname } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import {checkedColorMask} from './color-mask.js';
import {imageVersionFilePattern} from './image-version-layered.js';
import {reviewedComponentFilePattern} from './canvas-component-observation.js';
import {restorationReviewFilePattern,restorationReviewRoot} from './project-restoration-review.js';
import { copyConversationSources } from './conversation-bindings.js';
import { rebindProductionExperienceImages } from './production-experience.js';
import { archivedDeliveryReceiptPath, deliveryReceiptPath, deliveryReceiptRoot, validProjectDeliveryRecord } from './project-delivery-record.js';
import { executionStopped, retainObservedExecution, retainUnsettledRequest } from './unstarted-batch-retirement.js';

export const PORTABLE_LIMIT = 256 * 1024 * 1024;
const digest = b => createHash('sha256').update(b).digest('hex');
const clone = v => structuredClone(v);
const fail = (s, message, status = 409) => { throw s.editError(message, status); };
const legacyMutation = path => /^(?:\.portable\/history\/[0-9a-f-]{36}\/)?generation\/(?:[^/]+\/)+\.workflow(?:-operation)?\.lock\.mutation$/i.test(path);
const blocked = (path,allowMutation=false) => path.toLowerCase().split('/').some((n,i,parts) => n.endsWith('.lock') || n.endsWith('.lock.mutation') && !(allowMutation&&i===parts.length-1&&/^\.workflow(?:-operation)?\.lock\.mutation$/.test(n)) || n === '.component-requests' || n === '.env' || n.endsWith('.tmp') || n.startsWith('.pending-'));
const restorationAdaptationPath=/^restoration-review\/[a-f0-9-]{36}\/adaptation\.json$/;
const archivedAdaptationPath=/^\.portable\/history\/[a-f0-9-]{36}\/(restoration-review\/[a-f0-9-]{36}\/adaptation\.json)$/;
const rows=v=>Array.isArray(v)?v:[];
function noCredentials(s,path,bytes) {
 if(!path.toLowerCase().endsWith('.json'))return;
 let value;try{value=JSON.parse(bytes.toString('utf8'));}catch{return;}
 const pending=[value];let count=0;
 while(pending.length){const current=pending.pop();if(!current||typeof current!=='object')continue;if(++count>200000)fail(s,`备份记录过于复杂：${path}`,400);
  for(const [key,v]of Object.entries(current)){
   if((/^(token|tokenDigest|tokenDigests|bearer|bearerToken|callbackToken|sessionToken|accessToken|refreshToken|apiKey)$/i.test(key)&&!(key==='token'&&value.schema==='dispatch-intent-v1'&&current===value))||key.toLowerCase()==='authorization'&&typeof v==='string'&&/^Bearer /i.test(v))fail(s,`文件含本机认证凭据，不能交付副本：${path}`,400);
   if(v&&typeof v==='object')pending.push(v);
  }
 }
}
const pathKey = p => resolve(p).replaceAll('\\', '/').toLowerCase();
function safePath(s, path) {
 if (typeof path !== 'string' || path.length > 600 || path.includes('\\') || /[:\x00-\x1f]/.test(path) || path.split('/').some(n => !n || n === '.' || n === '..' || /[. ]$/.test(n) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(n))) fail(s, '备份含不安全文件路径', 400);
 return path;
}
async function noLinks(s, path) {
 for (let p = resolve(path);;) {
  try { if ((await lstat(p)).isSymbolicLink()) fail(s, '工程路径包含重解析链接，请使用独立普通目录'); }
  catch(e) { if(e.code !== 'ENOENT') throw e; }
  const parent = dirname(p); if (parent === p) break; p = parent;
 }
}
function portable(s, id) { return s.current(id).portableRecovery; }
export function archivedTask(s, id, taskId) { return portable(s,id)?.taskIds?.includes(taskId) === true; }
export function assertTaskExecution(s, id, taskId) {
 const project=s.current(id),task=project.componentGeneration?.tasks.find(t=>t.id===taskId);
 if (executionStopped(project,'task',taskId)||executionStopped(project,'approval',task?.approval?.id)) fail(s,'该未开始任务已永久停止；原批准、请求与预算记录保留供核对，不能恢复执行。');
 if (archivedTask(s,id,taskId)) fail(s, '该历史任务的冻结路径属于原工程；请回原工程核对。副本可编辑、恢复素材与使用正式风格，原执行项尚无官方迁移机制。');
}
export function assertApprovalExecution(s, id, approvalId) {
 if (executionStopped(s.current(id),'approval',approvalId)) fail(s,'该原批准已永久停止，不再授予执行或图片调用许可。');
 if (portable(s,id)?.approvalIds?.includes(approvalId)) fail(s, '原工程的历史批准不授予副本派发权；请为副本当前范围另行确认新增预算。');
}
export function requestExecutionStopped(project,requestId) {
 const task=project.componentGeneration?.tasks.find(t=>t.requestId===requestId);
 return executionStopped(project,'request',requestId)||executionStopped(project,'approval',task?.approval?.id);
}
export function assertRequestExecution(s,id,requestId) {
 const project=s.current(id);
 if(requestExecutionStopped(project,requestId))fail(s,'该原请求已永久停止，不再领取执行权或接收执行回写。');
 if(portable(s,id)?.requestIds?.includes(requestId))fail(s,'该历史请求属于原工程；副本保留其状态，请回原工程核对，不重新投递原请求。');
}
export function updateComponentRequest(s,record,update,{background=false}={}) {
 const id=record.context?.projectId;
 if(typeof id!=='string'||record.context.kind==='page-closeout')return update();
 // 状态与请求快照共用永久停止的工程锁。后台通知遇到已停止范围时直接结束。
 const invoke=()=>{
  if(background&&(!s.projects.has(id)||requestExecutionStopped(s.current(id),record.requestId)))return;
  assertRequestExecution(s,id,record.requestId);
  return update();
 };
 // 领取已由准入锁登记，永久停止会核对该证据。让同页控制继续读取已领取的状态。
 if(record.execution?.reservedAt)return invoke();
 return s.candidateOperation(id,async()=>{
  try{return await invoke();}
  finally{retainUnsettledRequest(s,record);}
 });
}
export function assertBatchExecution(s,id,batch) {
 if(executionStopped(s.current(id),'batch',batch.id))fail(s,'该未开始批次已永久停止；原批准、请求与预算记录保留供核对，不能恢复执行。');
 for(const member of batch.members)if(member.kind!=='qualified-version'){
  assertApprovalExecution(s,id,member.approvalId);assertRequestExecution(s,id,member.requestId);
 }
}
export function portableHooks(s,hooks) {
 const result={...hooks};
 for(const key of ['prepareRequest','progressRequest','terminalProgressRequest','completeRequest','onRecordChange'])if(typeof hooks[key]==='function')result[key]=async(record,...args)=>{
  const invoke=async()=>{if(typeof record?.context?.projectId==='string')assertRequestExecution(s,record.context.projectId,record.requestId);try{return await hooks[key](record,...args);}finally{if(typeof record?.context?.projectId==='string')retainObservedExecution(s,record);}};
  // 执行权领取与未开始批次停止共用工程锁，避免异步检查后迟到领取。
  return key==='progressRequest'&&['execution-claim','execution-start','execution-wait'].includes(args[0]?.result?.operation)&&typeof record?.context?.projectId==='string'?s.candidateOperation(record.context.projectId,invoke):invoke();
 };
 return result;
}
function historicalRequestIds(project) {
 const ids=new Set(),pending=[project];
 while(pending.length){const value=pending.pop();if(!value||typeof value!=='object')continue;for(const [key,item]of Object.entries(value)){if(key==='requestId'&&typeof item==='string')ids.add(item);else if(item&&typeof item==='object')pending.push(item);}}
 return [...ids];
}

async function archiveIndex(s,id,p=portable(s,id)) {
 if(!p) return null;
 const path=join(s.directory(id),'.portable','index.json');await noLinks(s,path);
 const bytes=await readFile(path);
 if(digest(bytes)!==p.indexSha256)fail(s,'迁移依赖索引损坏，请恢复本副本的原始备份索引');
 return JSON.parse(bytes);
}
export async function archivedFileDigest(s,project,path) {
 const index=await archiveIndex(s,project.id,project.portableRecovery);
 return index?.files.find(file=>file.path===path)?.sha256??null;
}
export async function hasArchivedFile(s,project,path,sha256) {
 const archived=await archivedFileDigest(s,project,path);
 return !!archived&&(!sha256||sha256===archived);
}

export async function archivedSourceProject(s,project){
 const recovery=project.portableRecovery;
 if(!recovery)return null;
 const {archiveId,sourceProjectId}=recovery;
 const index=await archiveIndex(s,project.id,recovery);
 if(!/^[a-f0-9-]{36}$/.test(archiveId)||index.archiveId!==archiveId||index.source?.projectId!==sourceProjectId)
  fail(s,'原工程归档身份待核对');
 const path=join(s.directory(project.id),'.portable','project-'+archiveId+'.json');
 await noLinks(s,path);
 const bytes=await readFile(path).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
 if(!bytes)return null;
 if(index.projectSha256&&digest(bytes)!==index.projectSha256)fail(s,'原工程快照摘要待核对');
 let original;
 try{original=JSON.parse(bytes.toString('utf8'));}catch{fail(s,'\xe5\x8e\x9f\xe5\xb7\xa5\xe7\xa8\x8b\xe5\xbf\xab\xe7\x85\xa7\xe5\xbe\x85\xe6\xa0\xb8\xe5\xaf\xb9');}
 if(original?.id!==sourceProjectId)fail(s,'原工程快照身份待核对');
 return original;
}

function decodeDeliveryReceipt(s,bytes,deliveryId,projectId){
 let record;
 try{record=JSON.parse(bytes.toString('utf8'));}catch{}
 if(!validProjectDeliveryRecord(record,deliveryId,projectId))fail(s,'交付回执的原工程、版次或清单摘要无效。',400);
 return record;
}
export async function archivedProjectDeliveryReceipts(s,{id,portableRecovery},deliveryId){
 if(!portableRecovery)return [];
 const index=await archiveIndex(s,id,portableRecovery);
 const files=(index?.files??[]).flatMap(file=>{
  const recordId=file.path.match(archivedDeliveryReceiptPath)?.[1];
  return recordId&&(!deliveryId||recordId===deliveryId)?[{file,recordId}]:[];
 });
 return Promise.all(files.map(async({file,recordId})=>{
  const record=decodeDeliveryReceipt(s,await storedEntryBytes(s,id,file,file.sha256),recordId);
  return {...record,projectId:id,sourceProjectId:record.projectId,availability:'archived',
   issue:'交付回执已随工程恢复。双包文件需在原交付目录核对。'};
 }));
}
async function entryBytes(s,id,index,path,expected) {
 const key=pathKey(path), found=index.files.filter(f=>f.aliases?.some(a=>pathKey(a)===key));
 if(found.length!==1)fail(s,`历史依赖未保全或归属不唯一：${path}`);
 return storedEntryBytes(s,id,found[0],expected);
}
async function storedEntryBytes(s,id,f,expected) {
 const local=join(s.directory(id),safePath(s,f.path));await noLinks(s,local);
 const bytes=await readFile(local);
 if(digest(bytes)!==f.sha256 || expected && f.sha256!==expected)fail(s,`历史依赖摘要不符：${f.path}`);
 return bytes;
}
// 只解析归档证据的位置；不把路径映射注入原 skill，不提供锁或执行资格。
export async function archivedBytes(s,id,path,expected) {
 const index=await archiveIndex(s,id);if(!index) return null;
 return entryBytes(s,id,index,path,expected);
}
export async function archivedDialogueReturn(s,id,filename) {
 const index=await archiveIndex(s,id);
 if(!index)return null;
 const pattern=/^\.portable\/history\/[0-9a-f-]{36}\/generation\/project-dialogue\/[0-9a-f]{64}\.json$/;
 const files=index.files.filter(file=>pattern.test(file.path)&&file.path.endsWith('/'+filename));
 if(files.length!==1)return null;
 return JSON.parse(await entryBytes(s,id,index,files[0].aliases[0],files[0].sha256));
}
export async function readRequestImage(s,id,file,expected) {
 safePath(s,file);
 if(!/^(assets|references|visual-drafts)\//.test(file))fail(s,`新请求素材不属于工程图片目录：${file}`);
 const path=resolve(s.directory(id),file);await noLinks(s,path);
 let bytes;try{bytes=await readFile(path);}catch{fail(s,`新请求素材文件待恢复：${file}`);}
 if(!expected||digest(bytes)!==expected)fail(s,`新请求素材摘要不符：${file}`);
 return {path,bytes};
}
// 仅用于新请求的可读输入；正式快照、旧 creation 与原执行契约保持原字节。
export async function requestArtifact(s,id,artifact,file=artifact.file) {
 const result=clone(artifact);if(!portable(s,id))return s.resolveDataArtifact?s.resolveDataArtifact(id,result,file):result;
 if(!file){
  const index=await archiveIndex(s,id),key=typeof artifact.path==='string'?pathKey(artifact.path):null;
  const matches=index.files.filter(f=>key&&f.sha256===artifact.sha256&&f.aliases?.some(a=>pathKey(a)===key));
  if(matches.length!==1)fail(s,`新请求素材位置未保全或归属不唯一：${artifact.id??artifact.versionId??artifact.path}`);
  file=matches[0].path;
 }
 const {path}=await readRequestImage(s,id,file,artifact.sha256);
 return {...result,path};
}
export async function archivedQualification(s,id,version) {
 if(!archivedTask(s,id,version?.generation?.taskId))return null;
 const index=await archiveIndex(s,id),record=index.qualifications.find(q=>q.versionId===version.id);
 if(!record?.qualification || record.error)fail(s,`版本 ${version.id} 的原合格档案待恢复：${record?.error??'缺少源工程核验记录'}`);
 if(record.sha256!==version.sha256 || record.taskId!==version.generation.taskId || record.contractSha256!==version.generation.contractSha256)fail(s,`版本 ${version.id} 的原合格档案绑定不符`);
 // 全部原任务/批准及参考文件均绑定到备份内文件摘要，不访问旧绝对目录。
 for(const path of record.dependencies) {
  const file=index.files.find(f=>f.path===path);if(!file)fail(s,`原合格依赖缺失：${path}`);
  await entryBytes(s,id,index,file.aliases[0],file.sha256);
 }
 const bytes=await s.asset(id,version.id);if(digest(bytes)!==record.sha256)fail(s,`素材 ${version.id} 原图摘要不符`);
 return {...clone(record.qualification),path:join(s.directory(id),'assets',`${version.id}.png`),archived:true,dispatchGranted:false};
}

export async function backupProject(s,id) {
 const project=s.current(id),frozen=JSON.stringify(project),root=s.directory(id),files=[],omitted=[];
 await noLinks(s,root);
 const oldIndex=portable(s,id)?await archiveIndex(s,id):null;
 let total=0;
 async function visit(dir,prefix='',verifyOnly=false,inventory=[]) {
  for(const item of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
   const path=prefix+item.name;safePath(s,path);
   if(path==='project.json'||path==='.portable/index.json')continue;
   const activeAdaptation=path.match(archivedAdaptationPath)?.[1];
   if(activeAdaptation&&await lstat(join(root,activeAdaptation)).then(info=>info.isFile(),error=>{
    if(error.code!=='ENOENT')throw error;
    return false;
   }))continue;
   if(!prefix&&!['assets','references','generation','visual-drafts','exports','.portable','image-version-canvas','reviewed-components',restorationReviewRoot,deliveryReceiptRoot].includes(item.name)){if(!verifyOnly)omitted.push({path,reason:'不属于可编辑工程的登记目录'});continue;}
   if(prefix.startsWith(deliveryReceiptRoot+'/')&&!deliveryReceiptPath.test(path)){if(!verifyOnly)omitted.push({path,reason:'不属于工程交付回执'});continue;}
   if(blocked(path)){if(!verifyOnly)omitted.push({path,reason:'本机执行锁、临时文件或服务认证记录'});continue;}
   if(/^exports\/[0-9a-f-]{36}\/project\.layerscene\.json$/i.test(path)){if(!verifyOnly)omitted.push({path,reason:'完整工程交付副本由本次工程快照重新生成'});continue;}
   const source=join(root,path);await noLinks(s,source);
   if(item.isDirectory()){await visit(source,path+'/',verifyOnly,inventory);continue;}
   if(path.startsWith('reviewed-components/')&&!reviewedComponentFilePattern.test(path))continue;
   if(path.startsWith('image-version-canvas/')&&!imageVersionFilePattern.test(path))continue;
   if(path.startsWith(restorationReviewRoot+'/')&&!restorationReviewFilePattern.test(path))continue;
   if(!item.isFile())fail(s,`无法保全工程文件：${path}`);
   inventory.push(path);
   if(verifyOnly)continue;
   const bytes=await readFile(source);noCredentials(s,path,bytes);total+=bytes.length;
   if(total>PORTABLE_LIMIT||files.length>=10000)fail(s,'工程备份超过 256 MB 或 10000 文件限制，请分开管理工程');
   const prior=oldIndex?.files.find(f=>f.path===path),sha256=digest(bytes);
   if(prior&&path.startsWith('image-version-canvas/')&&path.endsWith('/layout.json')&&prior.sha256!==sha256)
    fail(s,'原归档分层布局摘要不符，请核对或恢复文件：'+path);
   const activeDeliveryId=path.match(deliveryReceiptPath)?.[1],archivedDeliveryId=path.match(archivedDeliveryReceiptPath)?.[1];
   if(activeDeliveryId)decodeDeliveryReceipt(s,bytes,activeDeliveryId,id);
   if(archivedDeliveryId){
    if(prior?.sha256!==sha256)fail(s,'历史交付回执与恢复档案的摘要不符。');
    decodeDeliveryReceipt(s,bytes,archivedDeliveryId);
   }
   files.push({path,sha256,size:bytes.length,base64:bytes.toString('base64'),aliases:[...new Set([resolve(source),...(prior?.aliases??[])])]});
  }
  return inventory;
 }
 await visit(root);
 const entries=new Map(files.map(file=>[file.path,file])),archiveOnly=new Set();
 const addAttachment=(path,bytes)=>{
  try{
   safePath(s,path);
   if(!imageVersionFilePattern.test(path)&&!reviewedComponentFilePattern.test(path))fail(s,'备份含未登记的图版证据路径。');
   noCredentials(s,path,bytes);
   const sha256=digest(bytes),existing=entries.get(path);
   if(existing){
    if(existing.sha256!==sha256)fail(s,'已保全的图版证据摘要冲突：'+path);
    return;
   }
   total+=bytes.length;
   if(total>PORTABLE_LIMIT||files.length>=10000)fail(s,'工程备份超过 256 MB 或 10000 文件限制，请分开管理工程');
   const file={path,sha256,size:bytes.length,base64:bytes.toString('base64'),aliases:[resolve(root,path)]};
   archiveOnly.add(path);entries.set(path,file);files.push(file);
  }catch(error){error.backupConflict=true;throw error;}
 };
 omitted.push(...await attachmentOmissions(s,project,oldIndex?.omitted,addAttachment));
 const projection=project.projectDialogue?.productionIntents?.length?await s.readDialogueProductionArchive?.(id):null;
 const snapshot=projection?.length?{...project,projectDialogue:{...project.projectDialogue,productionArchive:projection}}:null;
 const sourceBytes=Buffer.from(snapshot?JSON.stringify(snapshot):frozen);
 if(total+sourceBytes.length>PORTABLE_LIMIT||files.length>=10000)fail(s,'工程备份超过 256 MB 或 10000 文件限制，请分开管理工程');
 noCredentials(s,'project.json',sourceBytes);
 files.push({path:'project.json',sha256:digest(sourceBytes),size:sourceBytes.length,base64:sourceBytes.toString('base64'),aliases:[resolve(root,'project.json')]});
 const qualifications=[];
 for(const version of project.versions.filter(v=>v.generation)) {
  const task=rows(project.componentGeneration?.tasks).find(t=>t?.id===version.generation.taskId);
  const record={versionId:version.id,taskId:task?.id,contractSha256:version.generation.contractSha256,sha256:version.sha256};
  try {
   if(!task)throw new Error('本版本的原任务记录缺失');
   const qualification=await s.readQualifiedDelivery(id,version);
   if(qualification.summary?.qualification?.all_qualified!==true||qualification.sha256!==version.sha256)throw new Error('原skill合格交付与本版本不符');
   const asset=files.find(f=>f.path===`assets/${version.id}.png`);
   if(asset?.sha256!==version.sha256)throw new Error('原PNG缺失或摘要不符');
   const oldQualification=oldIndex?.qualifications.find(q=>q.versionId===version.id);
   const referencePaths=[...rows(task.references),task.source].filter(Boolean).flatMap(r=>[r.path,r.file?resolve(root,r.file):null]).concat(task.listing).filter(p=>typeof p==='string').map(pathKey);
   const dependencies=oldQualification?.dependencies?.filter(path=>!legacyMutation(path))??files.filter(f=>f.path.startsWith(`generation/${task.id}/`)||f.path.startsWith(`generation/approvals/${task.approval?.id}/`)||f.aliases.some(a=>referencePaths.includes(pathKey(a)))).map(f=>f.path);
   if(!dependencies.length)throw new Error('原审核档案缺失');
   qualifications.push({...record,qualification,dependencies});
  } catch(error) { qualifications.push({...record,error:error.message}); }
 }
 // 保存与回写期间的变化不能被包装成一致快照。备份不修改原工程。
 if(s.current(id)!==project||JSON.stringify(project)!==frozen)fail(s,'备份期间工程已变化；当前编辑保留，请保存后重新备份');
 const sourceFiles=files.filter(f=>f.path!=='project.json'&&!archiveOnly.has(f.path));
 for(const f of sourceFiles) {
  const path=join(root,f.path);await noLinks(s,path);
  if(digest(await readFile(path))!==f.sha256)fail(s,`备份期间文件已变化：${f.path}，请保全原返回后重试`);
 }
 const inventory=await visit(root,'',true);
 if(projection&&JSON.stringify(projection)!==JSON.stringify(await s.readDialogueProductionArchive(id)))
  fail(s,'备份期间制作交接状态已变化，请核对原请求后重新备份');
 if(JSON.stringify(inventory.sort())!==JSON.stringify(sourceFiles.map(f=>f.path).sort())||s.current(id)!==project||JSON.stringify(project)!==frozen)fail(s,'备份期间文件或工程已变化；请保全原返回后重新备份');
 const archive={format:'layerscene-editable-project',version:1,id:randomUUID(),createdAt:new Date().toISOString(),source:{projectId:project.id,directory:resolve(root)},files,qualifications,omitted};
 archive.digest=digest(JSON.stringify(archive));return archive;
}

export function packageArtDeliveryProject(s,project,assets) {
 const files=[];
 let total=0;
 for(const [path,bytes] of [['project.json',Buffer.from(JSON.stringify(project))],...assets]){
  safePath(s,path);noCredentials(s,path,bytes);
  total+=bytes.length;
  if(total>PORTABLE_LIMIT||files.length>=10000)fail(s,'此页可编辑交付超过 256 MB 或 10000 文件限制。');
  files.push({path,sha256:digest(bytes),size:bytes.length,base64:bytes.toString('base64'),aliases:[]});
 }
 const archive={format:'layerscene-editable-project',version:1,id:randomUUID(),createdAt:new Date().toISOString(),
  source:{kind:'art-delivery',projectId:project.id,versionId:project.artDelivery.versionId},files,qualifications:[],omitted:[]};
 archive.digest=digest(JSON.stringify(archive));return archive;
}

function decodeArchive(s,archive) {
 const artDelivery=archive?.source?.kind==='art-delivery';
 if(!archive||archive.format!=='layerscene-editable-project'||archive.version!==1||!/^[0-9a-f-]{36}$/.test(archive.id)||!Array.isArray(archive.files)||archive.files.length>10000||!Array.isArray(archive.qualifications)||!archive.source||
  !(artDelivery?archive.source.directory===undefined&&/^[0-9a-f-]{36}$/.test(archive.source.versionId):
   typeof archive.source.directory==='string'&&isAbsolute(archive.source.directory))||
  !/^[0-9a-f-]{36}$/.test(archive.source.projectId))fail(s,'不支持的工程备份格式',400);
 const {digest:expected,...body}=archive;
 if(digest(JSON.stringify(body))!==expected)fail(s,'备份清单摘要不符；原工程保持，请重新选择完整备份',400);
 const paths=new Set(),receiptIds=new Set(),decoded=[];let total=0;
 for(const f of archive.files) {
  if(!f||typeof f!=='object'||Array.isArray(f))fail(s,'备份文件记录损坏',400);
  const path=safePath(s,f.path),key=path.toLowerCase(),mutation=legacyMutation(path);
  if(key!=='project.json'&&!deliveryReceiptPath.test(path)&&!imageVersionFilePattern.test(path)&&!reviewedComponentFilePattern.test(path)&&!restorationReviewFilePattern.test(path)&&!['assets','references','generation','visual-drafts','exports','.portable'].includes(key.split('/')[0]))fail(s,`文件不属于工程登记目录：${path}`,400);
  if(blocked(path,mutation)||key==='.portable/index.json'||paths.has(key)||!Array.isArray(f.aliases)||
   (artDelivery?f.aliases.length!==0:!f.aliases.length||f.aliases.some(a=>typeof a!=='string'||!isAbsolute(a))))fail(s,`备份路径冲突或含本机执行文件：${path}`,400);
  if(artDelivery&&key!=='project.json'&&!['assets','references'].includes(key.split('/')[0]))
   fail(s,`文件不属于可编辑美术稿：${path}`,400);
  paths.add(key);
  if(typeof f.base64!=='string'||f.base64.length>PORTABLE_LIMIT*1.4||!Number.isSafeInteger(f.size)||f.size<0||f.size>PORTABLE_LIMIT)fail(s,`文件编码无效：${path}`,400);
  const bytes=Buffer.from(f.base64,'base64');total+=bytes.length;
  if(total>PORTABLE_LIMIT||bytes.length!==f.size||bytes.toString('base64')!==f.base64||digest(bytes)!==f.sha256)fail(s,`备份文件损坏：${path}`,400);
  if(mutation&&!bytes.equals(Buffer.from('0')))fail(s,`历史mutation锁标记损坏：${path}`,400);
  const activeDeliveryId=path.match(deliveryReceiptPath)?.[1],archivedDeliveryId=path.match(archivedDeliveryReceiptPath)?.[1];
  const receiptId=activeDeliveryId??archivedDeliveryId;
  if(receiptId){
   if(receiptIds.has(receiptId))fail(s,'备份含重复的交付回执编号。',400);
   receiptIds.add(receiptId);
   decodeDeliveryReceipt(s,bytes,receiptId,activeDeliveryId?archive.source.projectId:undefined);
  }
  noCredentials(s,path,bytes);decoded.push({...f,bytes});
 }
 for(const path of paths){const parts=path.split('/');while(parts.length>1){parts.pop();if(paths.has(parts.join('/')))fail(s,`备份中文件与目录冲突：${path}`,400);}}
 const source=decoded.find(f=>f.path==='project.json');if(!source)fail(s,'备份缺少 project.json',400);
 let project;try{project=JSON.parse(source.bytes.toString('utf8'));}catch{fail(s,'工程记录损坏：project.json',400);}
 if(project.schemaVersion!==1||typeof project.name!=='string'||!project.name.trim()||project.id!==archive.source.projectId||!Array.isArray(project.pages)||!project.pages.length||!Array.isArray(project.versions)||!Array.isArray(project.components))fail(s,'工程结构或备份来源不符',400);
 if(artDelivery&&(project.pages.length!==1||project.artDelivery?.versionId!==archive.source.versionId||archive.qualifications.length))
  fail(s,'美术交付与所含还原版本不符。',400);
 const activeFile=(value,prefix)=>{if(typeof value!=='string')return;safePath(s,value);if(!value.startsWith(prefix+'/'))fail(s,`工程引用路径不属于 ${prefix}：${value}`,400);};
 for(const ref of rows(project.referencePlanning?.references))if(ref)activeFile(ref.file,'references');
 for(const batch of rows(project.imageImport?.batches))for(const item of rows(batch?.items)){
  if(item?.source)activeFile(item.source.file,'references');
  if(item?.working)activeFile(item.working.file,'references');
 }
 for(const candidate of rows(project.visualDrafts?.candidates))if(candidate){activeFile(candidate.file,'visual-drafts');if(candidate.effective)activeFile(candidate.effective.file,'visual-drafts');}
 for(const draft of [...rows(project.referencePlanning?.versions),project.referencePlanning?.draft].filter(Boolean)){
  activeFile(draft.historyFile,'references');activeFile(draft.listFile,'references');
 }
 return {decoded,project};
}
export async function importProject(s,input) {
 const archive=input?.archive;
 const {decoded,project}=decodeArchive(s,archive),id=randomUUID(),root=s.directory(id);
 const {purgeReceipt}=await import('./project-purge.js');
 if(archive.source.directory&&pathKey(archive.source.directory)===pathKey(s.directory(archive.source.projectId))&&(await purgeReceipt(s,archive.source.projectId))?.retired)fail(s,'备份来源工程已退役，不能恢复为可操作工程');
 await noLinks(s,s.root);await mkdir(s.root,{recursive:true});
 // 目录身份由服务生成；独占建立，任何已有目录均不能覆盖。
 await mkdir(root);
 let published=false;
 try {
  const storedPath=path=>path.toLowerCase().startsWith('generation/')||deliveryReceiptPath.test(path)||restorationAdaptationPath.test(path)?
   `.portable/history/${archive.id}/${path}`:path;
  for(const f of decoded.filter(f=>f.path!=='project.json')) {
   const archived=storedPath(f.path);
   const destinations=restorationAdaptationPath.test(f.path)?[archived,f.path]:[archived];
   for(const path of destinations){
    const target=join(root,path);await mkdir(dirname(target),{recursive:true});await noLinks(s,target);await writeFile(target,f.bytes,{flag:'wx'});
   }
  }
  const projectFile=decoded.find(f=>f.path==='project.json');
  const index={archiveId:archive.id,source:clone(archive.source),projectSha256:projectFile.sha256,omitted:recoverableOmissions(archive.omitted),files:decoded.filter(f=>f.path!=='project.json').map(({bytes,base64,...f})=>({...f,path:storedPath(f.path)})),qualifications:clone(archive.qualifications).map(q=>({...q,...(Array.isArray(q.dependencies)?{dependencies:q.dependencies.map(storedPath)}:{})}))};
  const indexBytes=Buffer.from(JSON.stringify(index));await mkdir(join(root,'.portable'),{recursive:true});
  const snapshot=join(root,'.portable',`project-${archive.id}.json`);safePath(s,`.portable/project-${archive.id}.json`);await writeFile(snapshot,projectFile.bytes,{flag:'wx'});
  await writeFile(join(root,'.portable','index.json'),indexBytes,{flag:'wx'});
  copyConversationSources(project,archive.id);
  delete project.onboarding;
  rebindProductionExperienceImages(project,archive.source.projectId,id);
  for(const version of project.versions){
   if(version.origin==='manual-revision'&&version.preferredVersion?.projectId===project.id)version.preferredVersion.projectId=id;
  }
  project.id=id;project.name=`${project.name} · ${archive.source.kind==='art-delivery'?'美术编辑':'恢复副本'}`;
  project.portableRecovery={archiveId:archive.id,sourceProjectId:archive.source.projectId,sourceDirectory:archive.source.directory,indexSha256:digest(indexBytes),taskIds:rows(project.componentGeneration?.tasks).filter(t=>t&&typeof t.id==='string').map(t=>t.id),approvalIds:[...rows(project.referencePlanning?.approvals),...rows(project.componentGeneration?.revisionApprovals),...rows(project.visualDrafts?.approvals)].filter(a=>a&&typeof a.id==='string').map(a=>a.id),requestIds:historicalRequestIds(project),
   canvasListIds:rows(project.canvasComponentLists).filter(item=>item&&typeof item.id==='string').map(item=>item.id)};
  await writeFile(join(root,'project.json'),JSON.stringify(project,null,2),{flag:'wx'});
  const result=await s.open(id);published=true;
  return {project:result,recovery:await recoveryStatus(s,id)};
 } catch(error) {
  s.projects.delete(id);s.history.reset(id);
  throw s.editError(`恢复失败：${error.message}。原工程和备份保留，可返回工程列表重试。`,error.status??500);
 } finally {if(!published){await noLinks(s,root);await rm(root,{recursive:true,force:true});}}
}

function recoverableOmissions(omitted){
 return rows(omitted).filter(item=>item?.kind==='image-version-attachment'&&typeof item.path==='string'&&typeof item.reason==='string');
}

async function attachmentOmissions(s,project,inherited,add) {
 const omissions=new Map(recoverableOmissions(inherited).map(item=>[item.path,item]));
 const resolved=path=>omissions.delete(path);
 const pending=add?undefined:new Set(omissions.keys());
 const attachments=await s.archiveImageVersionAttachments?.(project,add??(()=>{}),resolved,pending)??[];
 const lists=await s.archiveCanvasComponentLists?.(project,(path,bytes)=>{add?.(path,bytes);resolved(path);})??[];
 for(const item of [...attachments,...lists])omissions.set(item.path,item);
 return [...omissions.values()];
}

export async function recoveryStatus(s,id) {
 const p=s.current(id),issues=[];
 const fonts=p.pages.flatMap(page=>page.instances.filter(n=>n.type==='text').map(n=>({pageId:page.id,pageName:page.name,instanceId:n.id,name:n.name,fontFamily:n.style.fontFamily})));
 for(const version of p.versions) {
  if(version.origin==='recolor'){
   try{
    await checkedColorMask(s,id,version);
    const base=p.versions.find(v=>v.id===version.parentVersionId&&v.componentId===version.componentId);
    if(!base||base.sha256!==version.recipe.baseSha256)throw new Error('请重连原配色母版。');
   }catch(error){issues.push({kind:'recolor',versionId:version.id,message:'配色 '+version.id+' · '+error.message});}
  }
  try{const bytes=await s.asset(id,version.id);if(version.sha256&&digest(bytes)!==version.sha256)throw new Error('原图摘要不符');}
  catch(e){issues.push({kind:'asset',versionId:version.id,message:`素材 ${version.id}：${e.message}`});}
 }
 if(p.componentGeneration?.tasks&&!Array.isArray(p.componentGeneration.tasks))issues.push({kind:'task',message:'componentGeneration.tasks 记录结构损坏，请恢复原任务记录；现有页面可继续编辑'});
 const tasks=rows(p.componentGeneration?.tasks).map((task,index)=>{
  if(!task||typeof task.id!=='string')return {index,issues:['任务记录损坏，请恢复原 project.json'],dispatchGranted:false,canContinue:false};
  return {task:clone(task),archived:archivedTask(s,id,task.id),canContinue:false,dispatchGranted:false,remainingCalls:task.recovery?.remainingCalls??null,nextAction:'reconcile_original_project',issues:archivedTask(s,id,task.id)?['历史状态保留；原冻结路径暂无官方迁移机制，请回原工程核对该执行项。']:[]};
 });
 if(p.portableRecovery) {
  try {
   const index=await archiveIndex(s,id);
   const omissions=await attachmentOmissions(s,p,index.omitted),missingPaths=new Set();
   for(const item of omissions){
    missingPaths.add(item.path);
    issues.push({kind:item.kind,path:item.path,versionId:item.versionId,message:item.path+' · '+item.reason});
   }
   for(const f of index.files)if(!missingPaths.has(f.path))try{await storedEntryBytes(s,id,f);}catch(e){issues.push({kind:'dependency',path:f.path,message:e.message});}
   for(const q of index.qualifications)if(q.error)issues.push({kind:'qualification',versionId:q.versionId,message:q.error});
  }catch(e){issues.push({kind:'archive',message:e.message});}
 }
 return {sourceProjectId:p.portableRecovery?.sourceProjectId??null,sourceDirectory:p.portableRecovery?.sourceDirectory??null,tasks,issues,fonts,dispatchGranted:false};
}
