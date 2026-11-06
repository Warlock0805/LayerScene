import {readFile,realpath,lstat} from 'node:fs/promises';
import {join,isAbsolute,win32,dirname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';

const pathKey=value=>typeof value==='string'?win32.normalize(value.replace(/^\\\\\?\\/, '')).replace(/[\\/]+$/,'').toLowerCase():'';

// 私有本机索引是兼容适配边界。只读取服务启动时明确允许的线程；schema 漂移安全返回未知。
// proof 中的 ID 仅作查询选择器；核验依据为宿主索引中的项目关系与实际用户消息事件。
export function createLocalCodexIdentity({codexHome,workspaceRoot,expectedRoot=workspaceRoot,allowedThreadIds,messageDirectory,now=()=>Date.now()}={}){
 if(!isAbsolute(codexHome??''))throw new Error('需要明确的本机 Codex 数据目录');
 if(messageDirectory&&!isAbsolute(messageDirectory))throw new Error('消息目录必须为本机绝对目录');
 const allowed=allowedThreadIds===undefined?null:new Set(allowedThreadIds);
 async function inspectThread({threadId,projectId}){
  if((allowed&&!allowed.has(threadId))||typeof threadId!=='string'||!/^[-\w]{1,128}$/.test(threadId)||typeof projectId!=='string')return null;
  let db;
  try{
   const global=JSON.parse(await readFile(join(codexHome,'.codex-global-state.json'),'utf8'));
   const nativeProjectId=global['app-server-project-id-by-legacy-project-id-by-host']?.['local:'+codexHome]?.[projectId]??projectId;
   db=new DatabaseSync(join(codexHome,'state_5.sqlite'),{readOnly:true});
   const thread=db.prepare('SELECT id,project_id,cwd,archived,name FROM threads WHERE id = ?').get(threadId);
   if(!thread)return null;
   if(thread.project_id!==nativeProjectId){
    // 当前桌面有尚未回填 project_id 的线程。仅在精确桌面归属与 host 同时匹配时采用其权威映射。
    const membership=global['thread-project-assignments']?.[threadId],host=global['thread-project-membership-host-ids']?.[threadId];
    if(thread.project_id!==null||membership?.projectKind!=='local'||membership.projectId!==projectId||host!=='local')return null;
   }
   const project=db.prepare('SELECT id,name FROM projects WHERE id = ?').get(nativeProjectId);
   const roots=db.prepare('SELECT path FROM project_roots WHERE project_id = ? ORDER BY position').all(nativeProjectId);
   const cwd=pathKey(thread.cwd);
   if(!project||!roots.some(root=>{const path=pathKey(root.path);return path&&(cwd===path||cwd.startsWith(path+'\\'));})||(expectedRoot&&!roots.some(root=>pathKey(root.path)===pathKey(expectedRoot))))return null;
   return {host:'local',threadId:thread.id,threadTitle:thread.name??'',projectId,projectName:project.name,nativeProjectId,archived:thread.archived===1,cwd:thread.cwd};
  }catch{return null;}finally{db?.close();}
 }
 async function verifyIdentity({proof,challenge}){
  if(!proof||typeof proof!=='object'||!challenge||typeof challenge.operationId!=='string'||typeof challenge.digest!=='string'||!challenge.operationId||!challenge.digest||!Number.isFinite(challenge.createdAt)||!Number.isFinite(challenge.expiresAt)||challenge.createdAt>=challenge.expiresAt)return null;
  if(now()<challenge.createdAt||now()>challenge.expiresAt)return null;
  const expectedProject=typeof challenge.expectedProject==='string'?challenge.expectedProject:challenge.expectedProject?.projectId;
  if((challenge.expectedHost&&challenge.expectedHost!=='local')||(challenge.expectedProject?.host&&challenge.expectedProject.host!=='local')||(expectedProject&&expectedProject!==proof.projectId))return null;
  const actual=await inspectThread(proof);if(!actual||actual.archived)return null;
  let db;
  try{
   db=new DatabaseSync(join(codexHome,'thread_history_1.sqlite'),{readOnly:true});
   // 查询限定线程的用户消息索引，只返回命中的原生事件元数据，不向调用者暴露聊天正文。
   let selectors=[challenge.operationId,challenge.digest];
   if(challenge.deliveryMessage){
    const delivery=challenge.deliveryMessage;
    if(!messageDirectory||!isAbsolute(delivery.path??'')||!/^[a-f0-9]{64}$/.test(delivery.sha256??''))return null;
    const [directory,path,details]=await Promise.all([realpath(messageDirectory),realpath(delivery.path),lstat(delivery.path)]);
    if(dirname(path)!==directory||details.isSymbolicLink()||!details.isFile()||details.size>8*1024*1024)return null;
    const bytes=await readFile(path);if(createHash('sha256').update(bytes).digest('hex')!==delivery.sha256)return null;
    const source=bytes.toString('utf8'),marker='LAYERSCENE_REQUEST_JSON\n',index=source.lastIndexOf(marker);if(index<0)return null;
    const envelope=JSON.parse(source.slice(index+marker.length));
    if(envelope.targetThreadId!==actual.threadId||envelope.management?.inputDigest!==challenge.digest||envelope.management?.url!==`/api/host/operations/${encodeURIComponent(challenge.operationId)}`||typeof envelope.requestId!=='string')return null;
    selectors=[delivery.sha256,'LAYERSCENE_REQUEST_FILE_JSON',envelope.requestId];
   }
   const filters=selectors.map(()=> ' AND instr(item_json, ?) > 0').join('');
   const events=db.prepare("SELECT item_id,turn_id,created_at_ms,item_type,item_json FROM thread_items WHERE thread_id = ? AND item_type IN ('userMessage','functionCallOutput') AND created_at_ms >= ? AND created_at_ms <= ?"+filters+' ORDER BY rollout_ordinal DESC LIMIT 8').all(actual.threadId,challenge.createdAt,challenge.expiresAt,...selectors);
   let senderThreadId;
   const event=events.find(event=>{
    if(event.item_type==='userMessage')return true;
    if(typeof challenge.expectedSenderThreadId!=='string'||!challenge.expectedSenderThreadId)return false;
    const item=JSON.parse(event.item_json);
    if(item.type!=='functionCallOutput'||item.namespace!=='codex_app'||!['create_thread','send_message_to_thread'].includes(item.name)||typeof item.output!=='string')return false;
    const match=item.output.match(/^<codex_delegation>\s*<source_thread_id>([^<]+)<\/source_thread_id>\s*<input>([\s\S]*)<\/input>\s*<\/codex_delegation>\s*$/);
    if(!match||match[1]!==challenge.expectedSenderThreadId||!selectors.every(value=>match[2].includes(value)))return false;
    senderThreadId=match[1];return true;
   });
   if(!event)return null;
   return {operationId:challenge.operationId,digest:challenge.digest,host:actual.host,projectId:actual.projectId,projectName:actual.projectName,threadId:actual.threadId,threadTitle:actual.threadTitle,nativeEvidence:{source:'local-codex-readonly-index',nativeProjectId:actual.nativeProjectId,itemId:event.item_id,turnId:event.turn_id,receivedAt:event.created_at_ms,eventType:event.item_type,...(senderThreadId?{senderThreadId}:{})}};
  }catch{return null;}finally{db?.close();}
 }
 async function verifyAvailability({binding,connectionGeneration}){
  const actual=binding?.host==='local'?await inspectThread(binding):null;
  return {host:binding?.host,threadId:binding?.threadId,projectId:binding?.projectId,connectionGeneration,checkedAt:new Date().toISOString(),status:actual?(actual.archived?'archived':'available'):'unknown'};
 }
 return {inspectThread,verifyIdentity,verifyAvailability};
}
