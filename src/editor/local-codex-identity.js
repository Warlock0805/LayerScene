import {readFile,realpath,lstat,open} from 'node:fs/promises';
import {join,isAbsolute,win32,dirname} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {createConnection} from 'node:net';
import {isDeepStrictEqual} from 'node:util';
import {wakeClaimExecution} from '../bridge/diagnostic-loader.js';

let sqlite;
async function openIndex(path){sqlite??=import('node:sqlite');const {DatabaseSync}=await sqlite;return new DatabaseSync(path,{readOnly:true});}

const pathKey=value=>typeof value==='string'?win32.normalize(value.replace(/^\\\\\?\\/, '')).replace(/[\\/]+$/,'').toLowerCase():'';

// MCP 调用包装与原生持久化仅在 false/缺省错误标记及 null/缺省字段上等价。
function equivalentToolResult(left,right){
 const normalize=value=>value&&typeof value==='object'&&!Array.isArray(value)&&Array.isArray(value.content)&&Object.keys(value).every(k=>['content','isError','structuredContent','_meta'].includes(k))&&(value.isError===undefined||value.isError===false)?{content:value.content,structuredContent:value.structuredContent??null,_meta:value._meta??null}:null;
 const a=normalize(left),b=normalize(right);return a!==null&&b!==null&&isDeepStrictEqual(a,b);
}

// 只解码已观察到的 PowerShell -Command 显示封套，不执行或展开任何 shell 表达式。
function nativeCommand(value){
 try{
 const wrapper=typeof value==='string'?value.match(/^("(?:[^"\\]|\\.)*") -Command ([\s\S]+)$/):null;
 if(!wrapper||!/[\\/](?:pwsh|powershell)\.exe$/i.test(JSON.parse(wrapper[1])))return null;
 let remaining=wrapper[2],decoded='';
 while(remaining){
  let part;
  if((part=remaining.match(/^'([^']*)'/s)))decoded+=part[1];
  else if((part=remaining.match(/^"(?:[^"\\]|\\.)*"/s)))decoded+=JSON.parse(part[0]);
  else if((part=remaining.match(/^\\([\\'"])/)))decoded+=part[1];
  else if((part=remaining.match(/^[^\s'"\\;&|<>()$`]+/)))decoded+=part[0];
  else return null;
  remaining=remaining.slice(part[0].length);
 }
 return decoded;
 }catch{return null;}
}

// 私有本机索引是兼容适配边界。只读取服务启动时明确允许的线程；schema 漂移安全返回未知。
// proof 中的 ID 仅作查询选择器；核验依据为宿主索引中的项目关系与实际用户消息事件。
export function createLocalCodexIdentity({codexHome,workspaceRoot,expectedRoot=workspaceRoot,allowedThreadIds,messageDirectory,currentSessionDirectory,currentSessionMessageDirectory,desktopPipe,requireDesktopConnection=false,now=()=>Date.now()}={}){
 if(!isAbsolute(codexHome??''))throw new Error('需要明确的本机 Codex 数据目录');
 if(messageDirectory&&!isAbsolute(messageDirectory))throw new Error('消息目录必须为本机绝对目录');
 if(currentSessionDirectory&&!isAbsolute(currentSessionDirectory))throw new Error('当前聊天挑战目录必须为本机绝对目录');
 if(currentSessionMessageDirectory&&!isAbsolute(currentSessionMessageDirectory))throw new Error('当前聊天交付目录必须为本机绝对目录');
 const allowed=allowedThreadIds===undefined?null:new Set(allowedThreadIds);
 const desktopIndex=join(codexHome,'.codex-global-state.sqlite');
 async function readProjectState(){
  try{await lstat(desktopIndex);}catch(error){
   if(error.code!=='ENOENT')throw error;
   return JSON.parse(await readFile(join(codexHome,'.codex-global-state.json'),'utf8'));
  }
  const db=await openIndex(desktopIndex);
  try{
   const rows=db.prepare('SELECT key,value FROM settings WHERE scope=? AND key IN (?,?,?)').all('global',
    'app-server-project-id-by-legacy-project-id-by-host','thread-project-assignments','thread-project-membership-host-ids');
   return Object.fromEntries(rows.map(({key,value})=>[key,JSON.parse(value)]));
  }finally{db.close();}
 }
 const projectAliases=state=>state['app-server-project-id-by-legacy-project-id-by-host']?.['local:'+codexHome]??{};
 const nativeProject=(aliases,id)=>Object.hasOwn(aliases,id)?aliases[id]:id;
 async function lookupThread({threadId,projectId}){
  if((allowed&&!allowed.has(threadId))||typeof threadId!=='string'||!/^[-\w]{1,128}$/.test(threadId)||typeof projectId!=='string')return null;
  let db;
  try{
   const global=await readProjectState();
   const aliases=projectAliases(global),nativeProjectId=nativeProject(aliases,projectId);
   db=await openIndex(join(codexHome,'state_5.sqlite'));
   const thread=db.prepare('SELECT id,project_id,cwd,archived,name FROM threads WHERE id = ?').get(threadId);
   if(!thread)return null;
   const membership=global['thread-project-assignments']?.[threadId],host=global['thread-project-membership-host-ids']?.[threadId];
   const mapped=membership?.projectKind==='local'&&host==='local'?nativeProject(aliases,membership.projectId):null;
   if(thread.project_id!==null&&thread.project_id!==nativeProjectId||thread.project_id===null&&mapped&&mapped!==nativeProjectId)return {status:'other-project'};
   const project=db.prepare('SELECT id,name FROM projects WHERE id = ?').get(nativeProjectId);
   const roots=db.prepare('SELECT path FROM project_roots WHERE project_id = ? ORDER BY position').all(nativeProjectId);
   const cwd=pathKey(thread.cwd);
   if(!project||!roots.some(root=>{const path=pathKey(root.path);return path&&(cwd===path||cwd.startsWith(path+'\\'));})||(expectedRoot&&!roots.some(root=>pathKey(root.path)===pathKey(expectedRoot))))return null;
   if(thread.project_id===nativeProjectId||mapped===nativeProjectId)return {status:'matched',identity:{host:'local',threadId:thread.id,threadTitle:thread.name??'',projectId,projectName:project.name,nativeProjectId,archived:thread.archived===1,cwd:thread.cwd}};
   if(thread.archived===0&&!membership&&(host===undefined||host==='local')&&roots.some(root=>pathKey(root.path)===cwd))return {status:'unassigned'};
   return null;
  }catch{return null;}finally{db?.close();}
 }
 async function inspectThread(input){return (await lookupThread(input))?.identity??null;}
 async function inspectThreadProject(input){return (await lookupThread(input))?.status??'unknown';}
 // 本机索引仅提供选择器，不声明客户端在线或聊天已完成身份核验。
 async function inspectInheritedCaller({threadId}){let db;try{const global=await readProjectState();db=await openIndex(join(codexHome,'state_5.sqlite'));const thread=db.prepare('SELECT project_id FROM threads WHERE id = ?').get(threadId),membership=global['thread-project-assignments']?.[threadId];if(!thread||membership&&global['thread-project-membership-host-ids']?.[threadId]!=='local')return null;const projectId=membership?.projectId??thread.project_id;if(typeof projectId!=='string')return null;return inspectThread({threadId,projectId});}catch{return null;}finally{db?.close();}}
 async function readProjectCatalog(){
  let db;
  try{
   db=await openIndex(join(codexHome,'state_5.sqlite'));
   const global=await readProjectState(),projects=[];
   const mapping=Object.entries(projectAliases(global));
   for(const project of db.prepare('SELECT id,name FROM projects ORDER BY name,id').all()){
    const roots=db.prepare('SELECT path FROM project_roots WHERE project_id = ? ORDER BY position').all(project.id);
    const root=roots.find(row=>typeof row.path==='string'&&(isAbsolute(row.path)||win32.isAbsolute(row.path)));
    if(!root||typeof project.name!=='string'||!project.name.trim())continue;
    const legacyIds=mapping.filter(([,nativeId])=>nativeId===project.id).map(([legacyId])=>legacyId);
    const projectId=legacyIds.length===1?legacyIds[0]:project.id;
    const aliases=[...new Set([project.id,...legacyIds])].filter(id=>id!==projectId);
    projects.push({projectId,hostId:'local',projectKind:'local',label:project.name,path:root.path,...(aliases.length?{aliases}:{})});
   }
   return {projects,source:'local-codex-readonly-index',selectionOnly:true};
  }catch{return null;}finally{db?.close();}
 }
 async function readProjectThreads({projectId}){
  let db;
  try{
   const catalog=await readProjectCatalog();
   if(!catalog?.projects.some(p=>p.projectId===projectId||p.aliases?.includes(projectId)))return null;
   const global=await readProjectState();
   const aliases=projectAliases(global),nativeId=nativeProject(aliases,projectId);
   db=await openIndex(join(codexHome,'state_5.sqlite'));
   const ids=new Set(db.prepare('SELECT id FROM threads WHERE project_id = ? AND archived = 0').all(nativeId).map(row=>row.id));
   for(const [threadId,membership]of Object.entries(global['thread-project-assignments']??{})){
    if(membership?.projectKind==='local'&&nativeProject(aliases,membership.projectId)===nativeId&&global['thread-project-membership-host-ids']?.[threadId]==='local')ids.add(threadId);
   }
   const threads=[];
   for(const threadId of ids){
    const actual=await inspectThread({threadId,projectId});
    if(actual&&!actual.archived)threads.push({threadId,hostId:'local',projectId,title:actual.threadTitle||threadId});
   }
   return {threads,source:'local-codex-readonly-index',selectionOnly:true};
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
   db=await openIndex(join(codexHome,'thread_history_1.sqlite'));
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
    const management=envelope.management?.inputDigest===challenge.digest&&envelope.management?.url===`/api/host/operations/${encodeURIComponent(challenge.operationId)}`;
    const diagnostic=envelope.context?.kind==='host-diagnostic'&&envelope.diagnostic?.operationId===challenge.operationId&&envelope.diagnostic?.digest===challenge.digest;
    if(envelope.targetThreadId!==actual.threadId||(!management&&!diagnostic)||typeof envelope.requestId!=='string')return null;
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
 // 此接口只核验宿主接受当前聊天的精确文件面板请求，不代表面板已显示或业务已批准。
 async function verifyCurrentSession({proof,challenge}={}){
  if(now()>challenge?.expiresAt)return null;
  return readCurrentSessionEvidence({proof,challenge});
 }
 // 仅供服务核对已保存绑定。重新读取原证据及当前项目归属，原挑战时间和内容保持原样。
 async function verifyCurrentSessionContinuity({proof,challenge,identity}={}){
  if(!identity?.nativeEvidence)return null;
  const actual=await readCurrentSessionEvidence({proof,challenge});
  if(!actual||['operationId','digest','host','projectId','threadId'].some(key=>actual[key]!==identity[key])||
   !isDeepStrictEqual(actual.nativeEvidence,identity.nativeEvidence))return null;
  return actual;
 }
 // 仅供服务恢复旧绑定缺失的活动证据。证据仍须来自原挑战有效期内的同一文件请求。
 async function recoverCurrentSessionIdentity({proof,challenge}={}){
  if(challenge?.digest!==challenge?.artifact?.sha256)return null;
  return readCurrentSessionEvidence({proof,challenge});
 }
 async function readCurrentSessionEvidence({proof,challenge}){
  if(!proof||typeof proof!=='object'||challenge?.mode!=='current-session-open-v1'||typeof challenge.operationId!=='string'||!challenge.operationId||typeof challenge.digest!=='string'||!challenge.digest||!Number.isFinite(challenge.createdAt)||!Number.isFinite(challenge.expiresAt)||challenge.createdAt>=challenge.expiresAt||now()<challenge.createdAt)return null;
  const expectedProject=typeof challenge.expectedProject==='string'?challenge.expectedProject:challenge.expectedProject?.projectId;
  if(!expectedProject||expectedProject!==proof.projectId||challenge.expectedHost!=='local'||(challenge.expectedProject?.host&&challenge.expectedProject.host!=='local')||(proof.host&&proof.host!=='local'))return null;
  const actual=await inspectThread(proof);if(!actual||actual.archived)return null;
  const artifact=challenge.artifact;
  if(!currentSessionDirectory||!isAbsolute(artifact?.path??'')||!/^[a-f0-9]{64}$/.test(artifact?.sha256??''))return null;
  let db;
  try{
   const [directory,path,details]=await Promise.all([realpath(currentSessionDirectory),realpath(artifact.path),lstat(artifact.path)]);
   if(dirname(path)!==directory||details.isSymbolicLink()||!details.isFile()||details.size>8*1024*1024)return null;
   const bytes=await readFile(path);if(createHash('sha256').update(bytes).digest('hex')!==artifact.sha256)return null;
   db=await openIndex(join(codexHome,'thread_history_1.sqlite'));
   const events=db.prepare("SELECT item_id,turn_id,created_at_ms,item_type,item_json FROM thread_items WHERE thread_id = ? AND item_type = 'mcpToolCall' AND created_at_ms >= ? AND created_at_ms <= ? ORDER BY rollout_ordinal DESC").all(actual.threadId,challenge.createdAt,challenge.expiresAt);
   let verified;
   for(const event of events){
    const item=JSON.parse(event.item_json);
    const args=item.arguments;
    if(item.server!=='codex_app'||item.tool!=='open_in_codex'||!isAbsolute(args?.target?.path??'')||pathKey(args.target.path)!==pathKey(artifact.path))continue;
    if(verified||item.type!=='mcpToolCall'||item.status!=='completed'||item.error!==null||typeof item.id!=='string'||!item.id||typeof event.item_id!=='string'||!event.item_id||typeof event.turn_id!=='string'||!event.turn_id)return null;
    if(!Number.isSafeInteger(event.created_at_ms)||!Number.isFinite(item.durationMs)||item.durationMs<0||event.created_at_ms+item.durationMs>Math.min(now(),challenge.expiresAt))return null;
    if(Object.keys(args).length!==1||args.target?.type!=='file'||Object.keys(args.target).length!==2)return null;
    const result=item.result;if(!Array.isArray(result?.content)||result.content.length!==1||Object.keys(result).some(key=>!['content','structuredContent','_meta'].includes(key))||result.content[0]?.type!=='text'||typeof result.content[0].text!=='string')return null;
    const receipt=JSON.parse(result.content[0].text);
    if(!receipt||!['queued','opened'].includes(receipt.status)||receipt.threadId!==actual.threadId||Object.keys(receipt).some(key=>!['status','threadId'].includes(key)))return null;
    if(result.structuredContent!=null&&(result.structuredContent.status!==receipt.status||result.structuredContent.threadId!==receipt.threadId||Object.keys(result.structuredContent).some(key=>!['status','threadId'].includes(key))))return null;
    verified={operationId:challenge.operationId,digest:challenge.digest,host:actual.host,projectId:actual.projectId,projectName:actual.projectName,threadId:actual.threadId,threadTitle:actual.threadTitle,nativeEvidence:{source:'local-codex-readonly-index',nativeProjectId:actual.nativeProjectId,itemId:event.item_id,callId:item.id,turnId:event.turn_id,receivedAt:event.created_at_ms,eventType:event.item_type,receiptStatus:receipt.status}};
   }
   return verified??null;
  }catch{return null;}finally{db?.close();}
 }
 // 只连接宿主显式提供的既有桌面工具管道，tools/list 不携带或伪造执行器聊天身份。
 async function desktopConnection(){
  if(!desktopPipe)return {status:'unknown',message:'当前服务没有可核对的既有桌面连接，请重新连接同一 Codex 客户端后核对原请求。'};
  if(process.platform==='win32'&&!desktopPipe.startsWith('\\\\.\\pipe\\'))return {status:'unknown',message:'当前桌面连接结构不兼容，请重新核对连接；原请求保留。'};
  return new Promise(resolve=>{const requestId=randomUUID(),socket=createConnection(desktopPipe);let bytes=Buffer.alloc(0),done=false;const finish=result=>{if(done)return;done=true;clearTimeout(timeout);socket.destroy();resolve(result);},timeout=setTimeout(()=>finish({status:'unreachable',message:'当前桌面连接暂时不可达，请恢复同一客户端连接后核对原请求。'}),1500);
   socket.once('error',()=>finish({status:'unreachable',message:'当前桌面连接已断开，请打开同一 Codex 客户端并重新核对原请求。'}));socket.once('connect',()=>{const body=Buffer.from(JSON.stringify({jsonrpc:'2.0',id:requestId,method:'tools/list',params:{threadStartKind:'all'}})),header=Buffer.alloc(4);header.writeUInt32LE(body.length);socket.write(Buffer.concat([header,body]));});
   socket.on('data',part=>{bytes=Buffer.concat([bytes,part]);if(bytes.length>8*1024*1024+4)return finish({status:'unknown',message:'桌面连接响应结构不兼容；原请求保留。'});if(bytes.length<4)return;const size=bytes.readUInt32LE(0);if(size>8*1024*1024)return finish({status:'unknown',message:'桌面连接响应结构不兼容；原请求保留。'});if(bytes.length<4+size)return;try{const response=JSON.parse(bytes.subarray(4,4+size));finish(response.id===requestId&&!response.error&&Array.isArray(response.result?.tools)&&['list_threads','send_message_to_thread'].every(name=>response.result.tools.some(t=>t.name===name))?{status:'available'}:{status:'unknown',message:'桌面连接能力结构不兼容，请重新核对连接；原请求保留。'});}catch{finish({status:'unknown',message:'桌面连接响应无法核对；原请求保留。'});}});
  });
 }
 async function verifyAvailability({binding,connectionGeneration}){
  const actual=binding?.host==='local'?await inspectThread(binding):null,base={host:binding?.host,threadId:binding?.threadId,projectId:binding?.projectId,connectionGeneration,checkedAt:new Date(now()).toISOString()};
  if(!actual&&binding?.host==='local'){
   const current=await inspectInheritedCaller({threadId:binding.threadId});
   if(current&&current.projectId!==binding.projectId)return {...base,projectId:current.projectId,status:'moved'};
  }
  if(!actual||actual.archived)return {...base,status:actual?'archived':'unknown'};
  if(desktopPipe||requireDesktopConnection){const desktop=await desktopConnection();if(desktop.status!=='available')return {...base,...desktop};}
  let history,activity={state:'unknown'};
  const turnStates={inProgress:'busy',completed:'idle',failed:'idle',interrupted:'interrupted'};
  try{history=await openIndex(join(codexHome,'thread_history_1.sqlite'));const turn=history.prepare('SELECT turn_id,status FROM thread_turns WHERE thread_id = ? ORDER BY rollout_ordinal DESC LIMIT 1').get(actual.threadId);if(turn&&Object.hasOwn(turnStates,turn.status))activity={state:turnStates[turn.status],turnId:turn.turn_id};}catch{}finally{history?.close();}
  const messages={busy:'工程主聊天当前忙碌；本次已确认任务持久排队，获得处理机会后沿原请求执行。',idle:'工程主聊天当前空闲；提交后通过既有桌面队列唤醒，实际执行以原认证回执为准。',interrupted:'工程主聊天的最近回合已中断。请在 Codex 核对队列是否需要继续。'};
  return {...base,status:'available',activity,...(messages[activity.state]?{message:messages[activity.state]}:{})};
 }
 async function verifyDiagnosticDenial({threadId,codexProjectId,workspaceId,requestId,role,pointer,createdAt,expiresAt,diagnosticCode}){
  if(!messageDirectory||pointer?.requestId!=='wake-'+requestId||pointer.targetThreadId!==threadId||!isAbsolute(pointer.path??'')||
    !/^[a-f0-9]{64}$/.test(pointer.sha256??'')||!Number.isFinite(createdAt)||!Number.isFinite(expiresAt)||createdAt>=expiresAt)return null;
  const actual=await inspectThread({threadId,projectId:codexProjectId});
  if(!actual||actual.archived)return null;
  let state,handle;
  try{
   const [directory,noticePath,details]=await Promise.all([realpath(messageDirectory),realpath(pointer.path),lstat(pointer.path)]);
   if(dirname(noticePath)!==directory||details.isSymbolicLink()||!details.isFile()||details.size>1024*1024)return null;
   const bytes=await readFile(noticePath);
   if(createHash('sha256').update(bytes).digest('hex')!==pointer.sha256)return null;
   const marker='LAYERSCENE_REQUEST_JSON\n',source=bytes.toString('utf8'),start=source.lastIndexOf(marker);
   if(start<0)return null;
   const notice=JSON.parse(source.slice(start+marker.length));
   if(notice.requestId!==pointer.requestId||notice.targetThreadId!==threadId||notice.context?.kind!=='current-session-wake'||
     notice.context.projectId!==workspaceId||notice.currentSessionClaim?.requestId!==requestId||notice.currentSessionClaim.role!==role)return null;
   state=await openIndex(join(codexHome,'state_5.sqlite'));
   const row=state.prepare('SELECT rollout_path FROM threads WHERE id = ?').get(threadId);
   if(!row?.rollout_path)return null;
   const [rollout,home]=await Promise.all([realpath(row.rollout_path),realpath(codexHome)]),key=pathKey(rollout),base=pathKey(home);
   if(!['sessions','archived_sessions'].some(dir=>key.startsWith(base+'\\'+dir+'\\'))||!key.endsWith('.jsonl'))return null;
   handle=await open(rollout,'r');
   const stat=await handle.stat(),offset=Math.max(0,stat.size-2*1024*1024),buffer=Buffer.alloc(stat.size-offset);
   await handle.read(buffer,0,buffer.length,offset);
   const lines=buffer.toString('utf8').split('\n');if(offset)lines.shift();
   const records=lines.flatMap(line=>{try{
    const r=JSON.parse(line),at=Date.parse(r.timestamp);
    return r.type==='response_item'&&r.metadata?.client_authored!==true&&at>=createdAt&&at<=Math.min(now(),expiresAt)?[r.payload]:[];
   }catch{return [];}});
   const turnOf=item=>item.internal_chat_message_metadata_passthrough?.turn_id;
   const wakePointer='LAYERSCENE_REQUEST_FILE_JSON\n'+JSON.stringify({requestId:pointer.requestId,targetThreadId:threadId,path:pointer.path,sha256:pointer.sha256});
   const wakeTurn=records.find(item=>item.type==='message'&&item.role==='user'&&Array.isArray(item.content)&&
    item.content.some(part=>part.type==='input_text'&&typeof part.text==='string'&&part.text.includes(wakePointer)));
   const turn=turnOf(wakeTurn??{});if(!turn)return null;
   const expected=diagnosticCode??wakeClaimExecution(pointer,notice.visualPreflight);
   const items=records.slice(records.indexOf(wakeTurn)+1).filter(item=>turnOf(item)===turn);
   const call=items.findLast(item=>item.type==='custom_tool_call'&&item.name==='exec'&&typeof item.call_id==='string'&&item.input?.trimEnd()===expected.trimEnd());
   if(!call)return null;
   const outputs=items.slice(items.indexOf(call)+1).filter(item=>item.type==='custom_tool_call_output'&&item.call_id===call.call_id);
   if(outputs.length!==1||!Array.isArray(outputs[0].output))return null;
   const output=outputs[0].output.filter(block=>['input_text','text'].includes(block.type)&&typeof block.text==='string').map(block=>block.text).join('\n');
   const rejected=output.startsWith('Script failed\n')&&output.includes('\nexec_command failed: CreateProcess { message: "Rejected(\\"This action was rejected due to unacceptable risk.');
   return rejected?{stage:diagnosticCode?'diagnostic':'claim'}:null;
  }catch{return null;}finally{state?.close();await handle?.close();}
 }
 async function verifyProbe({proof,challenge}){
  let identity;
  if(challenge?.currentSessionChallenge!==undefined){
   // 原挑战由服务的私有活动会话记录提供；不得从 HTTP 回调复制或接受客户端自报身份。
   const expectedProject=typeof challenge.expectedProject==='string'?challenge.expectedProject:challenge.expectedProject?.projectId;
   if(!proof||typeof challenge.operationId!=='string'||!challenge.operationId||typeof challenge.digest!=='string'||!challenge.digest||!Number.isFinite(challenge.createdAt)||!Number.isFinite(challenge.expiresAt)||challenge.createdAt>=challenge.expiresAt||now()<challenge.createdAt||now()>challenge.expiresAt||challenge.expectedHost!=='local'||!expectedProject||expectedProject!==proof.projectId||(challenge.expectedProject?.host&&challenge.expectedProject.host!=='local'))return null;
   const established=challenge.currentSessionChallenge;
   identity=established.establishedIdentity
    ?await verifyCurrentSessionContinuity({proof,challenge:established,identity:established.establishedIdentity})
    :await verifyCurrentSession({proof,challenge:established});
   if(!identity||identity.projectId!==expectedProject||identity.host!==challenge.expectedHost)return null;
  }else identity=await verifyIdentity({proof,challenge});
  if(!identity||typeof challenge.command!=='string'||!challenge.command||typeof challenge.code!=='string'||!challenge.code||!Array.isArray(challenge.files)||!challenge.files.length)return null;
  const files=challenge.files.map(f=>({path:f.path,sha256:f.sha256,readable:true}));
  if(files.some(f=>!isAbsolute(f.path??'')||!/^[a-f0-9]{64}$/.test(f.sha256??''))||new Set(files.map(f=>pathKey(f.path))).size!==files.length)return null;
  let state,history,handle;
  try{
   let executionCode=challenge.code;
   if(challenge.executionProtocol!==undefined){
    const delivery=challenge.deliveryMessage,runner=challenge.runner;
    const deliveryDirectory=challenge.currentSessionChallenge!==undefined?currentSessionMessageDirectory:messageDirectory;
    if(challenge.executionProtocol!=='local-runner-v1'||challenge.loaderCode!==undefined||!deliveryDirectory||!delivery||!isAbsolute(delivery.path??'')||!/^[a-f0-9]{64}$/.test(delivery.sha256??'')||!isAbsolute(runner?.path??'')||!/^[a-f0-9]{64}$/.test(runner?.sha256??''))return null;
    const [directory,path,directoryDetails,details,runnerDetails]=await Promise.all([realpath(deliveryDirectory),realpath(delivery.path),lstat(deliveryDirectory),lstat(delivery.path),lstat(runner.path)]);
    if(!directoryDetails.isDirectory()||directoryDetails.isSymbolicLink()||dirname(path)!==directory||details.isSymbolicLink()||!details.isFile()||details.size>8*1024*1024||runnerDetails.isSymbolicLink()||!runnerDetails.isFile()||runnerDetails.size>8*1024*1024)return null;
    const [bytes,runnerBytes]=await Promise.all([readFile(path),readFile(runner.path)]);
    if(createHash('sha256').update(bytes).digest('hex')!==delivery.sha256||createHash('sha256').update(runnerBytes).digest('hex')!==runner.sha256)return null;
    const source=bytes.toString('utf8'),marker='LAYERSCENE_REQUEST_JSON\n',index=source.lastIndexOf(marker);if(index<0)return null;
    const envelope=JSON.parse(source.slice(index+marker.length)),diagnostic=envelope.diagnostic,images=challenge.images??[];
    if(envelope.context?.kind!=='host-diagnostic'||envelope.requestId!==challenge.operationId||envelope.targetThreadId!==proof.threadId||diagnostic?.executionProtocol!==challenge.executionProtocol||diagnostic.operationId!==challenge.operationId||diagnostic.digest!==challenge.digest||diagnostic.expiresAt!==challenge.expiresAt||diagnostic.runner?.path!==runner.path||diagnostic.runner?.sha256!==runner.sha256)return null;
    if(!Array.isArray(diagnostic.files)||diagnostic.files.length!==files.length||!diagnostic.files.every((f,i)=>f?.path===files[i].path&&f.sha256===files[i].sha256)||!Array.isArray(images)||!Array.isArray(diagnostic.images)||diagnostic.images.length!==images.length||!diagnostic.images.every((path,i)=>path===images[i]))return null;
   }
   if(challenge.loaderCode!==undefined){
    const delivery=challenge.deliveryMessage;
    if(typeof challenge.loaderCode!=='string'||!challenge.loaderCode||!messageDirectory||!delivery||!isAbsolute(delivery.path??'')||!/^[a-f0-9]{64}$/.test(delivery.sha256??''))return null;
    const [directory,path,details]=await Promise.all([realpath(messageDirectory),realpath(delivery.path),lstat(delivery.path)]);
    if(dirname(path)!==directory||details.isSymbolicLink()||!details.isFile()||details.size>8*1024*1024)return null;
    const bytes=await readFile(path);if(createHash('sha256').update(bytes).digest('hex')!==delivery.sha256)return null;
    const source=bytes.toString('utf8'),marker='LAYERSCENE_REQUEST_JSON\n',index=source.lastIndexOf(marker);if(index<0)return null;
    const envelope=JSON.parse(source.slice(index+marker.length));
    if(envelope.context?.kind!=='host-diagnostic'||envelope.targetThreadId!==proof.threadId||envelope.diagnostic?.operationId!==challenge.operationId||envelope.diagnostic?.digest!==challenge.digest||envelope.diagnostic?.code!==challenge.code)return null;
    executionCode=challenge.loaderCode;
   }
   state=await openIndex(join(codexHome,'state_5.sqlite'));
   const row=state.prepare('SELECT rollout_path FROM threads WHERE id = ?').get(proof.threadId);if(!row?.rollout_path)return null;
   const [path,home]=await Promise.all([realpath(row.rollout_path),realpath(codexHome)]),key=pathKey(path),base=pathKey(home);
   if(!['sessions','archived_sessions'].some(dir=>key.startsWith(base+'\\'+dir+'\\'))||!key.endsWith('.jsonl'))return null;
   handle=await open(path,'r');const stat=await handle.stat(),offset=Math.max(0,stat.size-16*1024*1024),buffer=Buffer.alloc(stat.size-offset);await handle.read(buffer,0,buffer.length,offset);
   const lines=buffer.toString('utf8').split('\n');if(offset)lines.shift();
   const records=lines.flatMap(line=>{try{const r=JSON.parse(line),time=Date.parse(r.timestamp);return r.type==='response_item'&&time>=challenge.createdAt&&time<=challenge.expiresAt?[r]:[];}catch{return [];}});
   const calls=records.filter(r=>r.payload?.type==='custom_tool_call'&&r.payload.name==='exec'&&r.payload.input?.trimEnd()===executionCode.trimEnd());
   history=await openIndex(join(codexHome,'thread_history_1.sqlite'));
   for(const call of calls){
    const output=records.find(r=>r.payload?.type==='custom_tool_call_output'&&r.payload.call_id===call.payload.call_id&&Date.parse(r.timestamp)>=Date.parse(call.timestamp));if(!Array.isArray(output?.payload?.output))continue;
    const values=output.payload.output.flatMap(item=>{try{return ['input_text','text'].includes(item.type)&&typeof item.text==='string'?[JSON.parse(item.text.trim())]:[];}catch{return [];}});
    const exactFiles=value=>value&&value.operationId===challenge.operationId&&value.digest===challenge.digest&&Object.keys(value).every(k=>['operationId','digest','files'].includes(k))&&Array.isArray(value.files)&&value.files.length===files.length&&value.files.every((f,index)=>f&&Object.keys(f).length===3&&Object.keys(f).every(k=>['path','sha256','readable'].includes(k))&&f.path===files[index].path&&f.sha256===files[index].sha256&&f.readable===true);
    if(!values.some(exactFiles))continue;
    const turnId=call.payload.internal_chat_message_metadata_passthrough?.turn_id;if(!turnId||output.payload.internal_chat_message_metadata_passthrough?.turn_id!==turnId)continue;
    const commands=history.prepare("SELECT item_id,item_json,created_at_ms FROM thread_items WHERE thread_id = ? AND turn_id = ? AND item_type = 'commandExecution' AND created_at_ms >= ? AND created_at_ms <= ? ORDER BY rollout_ordinal DESC LIMIT 32").all(proof.threadId,turnId,challenge.createdAt,challenge.expiresAt);
    for(const record of commands){
     const item=JSON.parse(record.item_json);if(item.type!=='commandExecution'||item.source!=='unifiedExecStartup'||item.status!=='completed'||item.exitCode!==0)continue;
     const command=item.command===challenge.command?item.command:nativeCommand(item.command);
     const secrets=[...challenge.command.matchAll(/\bBearer ([a-f0-9]{64})/g)].map(match=>match[1]);
     const redact=value=>typeof value==='string'?secrets.reduce((text,secret)=>text.replaceAll(secret,'[REDACTED_SECRET]'),value):value;
     if(redact(command)!==redact(challenge.command))continue;
     let stdout;try{stdout=JSON.parse(item.aggregatedOutput.trim());}catch{continue;}if(!exactFiles(stdout))continue;
     const catalog=values.find(v=>v?.operationId===challenge.operationId&&v.digest===challenge.digest&&Array.isArray(v.tools)&&v.tools.every(t=>typeof t.name==='string'&&typeof t.description==='string'));
     const images=challenge.images??[],imageBlocks=output.payload.output.filter(item=>(item.type==='input_image'&&typeof item.image_url==='string'&&item.image_url.startsWith('data:image/'))||(item.type==='image'&&typeof item.data==='string'&&item.data.length>0&&/^image\//.test(item.mimeType??''))).length;
     const imagesAllowed=Array.isArray(images)&&new Set(images).size===images.length&&images.every(path=>files.some(file=>file.path===path)&&challenge.code.includes('tools.view_image({path:'+JSON.stringify(path)+'})'));
     const viewedImages=imagesAllowed&&images.length===imageBlocks?[...images]:[];
     return {status:'verified',files,viewedImages,nativeEvidence:{...identity.nativeEvidence,callId:call.payload.call_id,turnId,commandItemId:record.item_id,commandReceivedAt:record.created_at_ms,toolCompletedAt:Date.parse(output.timestamp),imageBlocks},...(catalog?{catalog}:{})};
    }
   }
   return null;
  }catch{return null;}finally{state?.close();history?.close();await handle?.close();}
 }
 async function verifyTaskRecovery({proof,challenge}={}){
  const original=challenge?.original;
  if(!['collaboration.list_agents','codex_app.read_thread'].includes(proof?.tool)||proof.operationId!==challenge?.operationId||proof.digest!==challenge?.digest||!Number.isFinite(challenge?.createdAt)||!Number.isFinite(challenge?.expiresAt)||challenge.createdAt>=challenge.expiresAt||now()<challenge.createdAt||now()>challenge.expiresAt||original?.expectedHost!=='local'||typeof original.executorId!=='string')return null;
  const actual=await inspectThread({threadId:original.targetThreadId,projectId:original.expectedProject});if(!actual||actual.archived)return null;
  if(desktopPipe||requireDesktopConnection){if((await desktopConnection()).status!=='available')return null;}
  if(proof.tool==='codex_app.read_thread')return verifyReopenedOwner({proof,challenge,actual});
  let state,handle;
  try{
   state=await openIndex(join(codexHome,'state_5.sqlite'));
   const row=state.prepare('SELECT rollout_path FROM threads WHERE id = ?').get(actual.threadId);if(!row?.rollout_path)return null;
   const [path,home]=await Promise.all([realpath(row.rollout_path),realpath(codexHome)]),key=pathKey(path),base=pathKey(home);
   if(!['sessions','archived_sessions'].some(dir=>key.startsWith(base+'\\'+dir+'\\'))||!key.endsWith('.jsonl'))return null;
   handle=await open(path,'r');const stat=await handle.stat(),offset=Math.max(0,stat.size-16*1024*1024),buffer=Buffer.alloc(stat.size-offset);await handle.read(buffer,0,buffer.length,offset);
   const lines=buffer.toString('utf8').split('\n');if(offset)lines.shift();
   const records=lines.flatMap(line=>{try{const r=JSON.parse(line),at=Date.parse(r.timestamp);return r.type==='response_item'&&at>=challenge.createdAt&&at<=Math.min(now(),challenge.expiresAt)?[r]:[];}catch{return [];}});
   const candidates=[];
   for(const call of records.filter(r=>r.payload?.type==='function_call'&&r.payload.status==='completed'&&r.payload.namespace==='collaboration'&&r.payload.name==='list_agents'&&(!proof.callId||r.payload.call_id===proof.callId))){
    const args=JSON.parse(call.payload.arguments),turnId=call.payload.internal_chat_message_metadata_passthrough?.turn_id;
    if(!args||Object.keys(args).some(k=>k!=='path_prefix')||(args.path_prefix!==undefined&&(typeof args.path_prefix!=='string'||!original.executorId.startsWith(args.path_prefix+'/')&&original.executorId!==args.path_prefix))||!turnId)continue;
    const outputs=records.filter(r=>r.payload?.type==='function_call_output'&&r.payload.call_id===call.payload.call_id&&Date.parse(r.timestamp)>=Date.parse(call.timestamp));if(outputs.length!==1)continue;
    const output=outputs[0];if(output.payload.internal_chat_message_metadata_passthrough?.turn_id!==turnId||typeof output.payload.output!=='string')continue;
    const result=JSON.parse(output.payload.output);if(!isDeepStrictEqual(result,proof.toolResult)||!Array.isArray(result?.agents))continue;
    const owners=result.agents.filter(a=>a?.agent_name===original.executorId);if(owners.length!==1)continue;
    const status=owners[0].agent_status==='running'?'running':owners[0].agent_status&&typeof owners[0].agent_status==='object'&&Object.keys(owners[0].agent_status).length===1&&typeof owners[0].agent_status.completed==='string'?'completed':null;if(!status)continue;
    candidates.push({operationId:challenge.operationId,digest:challenge.digest,executorId:original.executorId,status,nativeEvidence:{source:'local-codex-readonly-rollout',threadId:actual.threadId,callId:call.payload.call_id,turnId,tool:'collaboration.list_agents',toolCompletedAt:Date.parse(output.timestamp),toolResultSha256:createHash('sha256').update(output.payload.output).digest('hex')}});
   }
   return candidates.length===1?candidates[0]:null;
  }catch{return null;}finally{state?.close();await handle?.close();}
 }
 // 协作 registry 随宿主退出而消失。兼容通道只证明原生同一 child，不创建或替换 owner。
 async function verifyReopenedOwner({proof,challenge,actual}){
  const original=challenge.original;if(typeof proof.threadId!=='string'||!/^[-\w]{1,128}$/.test(proof.threadId)||proof.threadId===actual.threadId)return null;
  let state,history;
  async function rollout(path,{head=false}={}){
   const [resolved,home]=await Promise.all([realpath(path),realpath(codexHome)]),key=pathKey(resolved),base=pathKey(home);
   if(!['sessions','archived_sessions'].some(dir=>key.startsWith(base+'\\'+dir+'\\'))||!key.endsWith('.jsonl'))return null;
   const handle=await open(resolved,'r');try{const stat=await handle.stat();if(!head&&stat.size>64*1024*1024)return null;const size=head?Math.min(stat.size,128*1024):stat.size,buffer=Buffer.alloc(size);await handle.read(buffer,0,size,0);return buffer.toString('utf8').split('\n').flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}});}finally{await handle.close();}
  }
  try{
   state=await openIndex(join(codexHome,'state_5.sqlite'));
   const root=state.prepare('SELECT rollout_path FROM threads WHERE id = ?').get(actual.threadId),child=state.prepare('SELECT id,project_id,cwd,archived,rollout_path,source FROM threads WHERE id = ?').get(proof.threadId);
   if(!child||child.archived!==0||pathKey(child.cwd)!==pathKey(actual.cwd)||(child.project_id!==null&&child.project_id!==actual.nativeProjectId))return null;
   const source=JSON.parse(child.source),spawnSource=source?.subagent?.thread_spawn;
   if(spawnSource?.parent_thread_id!==actual.threadId||spawnSource.agent_path!==original.executorId||spawnSource.depth!==1)return null;
   const childRecords=await rollout(child.rollout_path,{head:true}),metas=childRecords?.filter(r=>r.type==='session_meta');if(metas?.length!==1)return null;
   const meta=metas[0].payload;
   if(meta?.id!==child.id||meta.parent_thread_id!==actual.threadId||meta.thread_source!=='subagent'||meta.agent_path!==original.executorId||pathKey(meta.cwd)!==pathKey(actual.cwd)||!isDeepStrictEqual(meta.source,source))return null;
   const records=await rollout(root?.rollout_path);if(!records)return null;
   const spawns=[];
   for(const call of records.filter(r=>r.type==='response_item'&&r.metadata?.client_authored!==true&&r.payload?.type==='function_call'&&r.payload.status==='completed'&&r.payload.namespace==='collaboration'&&r.payload.name==='spawn_agent'&&Date.parse(r.timestamp)<challenge.createdAt)){
    const args=JSON.parse(call.payload.arguments),turnId=call.payload.internal_chat_message_metadata_passthrough?.turn_id;if(args.fork_turns!=='none'||args.task_name!==original.executorId.split('/').at(-1)||!turnId)continue;
    const outputs=records.filter(r=>r.type==='response_item'&&r.metadata?.client_authored!==true&&r.payload?.type==='function_call_output'&&r.payload.call_id===call.payload.call_id);
    if(outputs.length!==1)continue;const output=outputs[0];
    if(output.payload.internal_chat_message_metadata_passthrough?.turn_id!==turnId||Date.parse(output.timestamp)<Date.parse(call.timestamp)||Date.parse(output.timestamp)>=challenge.createdAt||Date.parse(metas[0].timestamp)<Date.parse(call.timestamp)||Date.parse(metas[0].timestamp)>Date.parse(output.timestamp)+5000)continue;
    const result=JSON.parse(output.payload.output);if(result?.task_name!==original.executorId||Object.keys(result).length!==1)continue;spawns.push({callId:call.payload.call_id,turnId});
   }
   if(spawns.length!==1)return null;
   history=await openIndex(join(codexHome,'thread_history_1.sqlite'));
   const events=history.prepare("SELECT item_id,turn_id,created_at_ms,item_json FROM thread_items WHERE thread_id = ? AND item_type = 'mcpToolCall' AND created_at_ms >= ? AND created_at_ms <= ?").all(actual.threadId,challenge.createdAt,Math.min(now(),challenge.expiresAt)),candidates=[];
   for(const event of events){
    const item=JSON.parse(event.item_json),args=item.arguments;
    if(item.type!=='mcpToolCall'||item.server!=='codex_app'||item.tool!=='read_thread'||item.status!=='completed'||item.error!==null||typeof item.id!=='string'||item.id!==event.item_id||!event.turn_id||(proof.callId&&item.id!==proof.callId)||!Number.isSafeInteger(event.created_at_ms)||!Number.isFinite(item.durationMs)||item.durationMs<0||event.created_at_ms+item.durationMs>Math.min(now(),challenge.expiresAt))continue;
    if(args?.threadId!==child.id||args.hostId!=='local'||args.turnLimit!==1||args.cursor!==undefined||Object.keys(args).some(k=>!['threadId','hostId','turnLimit','includeOutputs','maxOutputCharsPerItem'].includes(k))||!equivalentToolResult(item.result,proof.toolResult))continue;
    if(!Array.isArray(item.result?.content)||item.result.content.length!==1||item.result.content[0]?.type!=='text'||typeof item.result.content[0].text!=='string')continue;
    const receipt=JSON.parse(item.result.content[0].text);
    if(receipt?.schemaVersion!==1||receipt.thread?.id!==child.id||receipt.thread.kind!=='codex'||receipt.thread.hostId!=='local'||pathKey(receipt.thread.cwd)!==pathKey(actual.cwd)||!['notLoaded','idle'].includes(receipt.thread.status?.type)||receipt.page?.order!=='newest_first'||receipt.page.limit!==1||receipt.turns?.length!==1||(item.result.structuredContent!=null&&!isDeepStrictEqual(item.result.structuredContent,receipt)))continue;
    const turn=receipt.turns[0],latest=history.prepare('SELECT turn_id,status FROM thread_turns WHERE thread_id = ? ORDER BY rollout_ordinal DESC LIMIT 1').get(child.id);
    if(turn?.status!=='completed'||turn.error!==null||latest?.turn_id!==turn.id||latest.status!=='completed')continue;
    candidates.push({operationId:challenge.operationId,digest:challenge.digest,executorId:original.executorId,status:'completed',ownerTransport:{tool:'collaboration.followup_task'},nativeEvidence:{source:'local-codex-readonly-index-and-rollout',threadId:actual.threadId,callId:item.id,turnId:event.turn_id,tool:'codex_app.read_thread',toolCompletedAt:event.created_at_ms+item.durationMs,toolResultSha256:createHash('sha256').update(JSON.stringify(item.result)).digest('hex'),ownerThreadId:child.id,ownerTurnId:turn.id,spawnCallId:spawns[0].callId,spawnTurnId:spawns[0].turnId}});
   }
   return candidates.length===1?candidates[0]:null;
  }catch{return null;}finally{state?.close();history?.close();}
 }
 async function verifyVisualExecutorExit({targetThreadId,executorId,marker,receivedAt,expiresAt}){
  if(!/^\/root\/[\w-]{1,150}$/.test(executorId)||!Number.isFinite(receivedAt)||!(now()<expiresAt))return false;
  let state,history;
  try{
   state=await openIndex(join(codexHome,'state_5.sqlite'));
   const parent=state.prepare('SELECT id,cwd FROM threads WHERE id = ? AND archived = 0').get(targetThreadId);
   if(!parent)return false;
   const children=state.prepare(`SELECT id,cwd FROM threads WHERE archived = 0 AND json_valid(source)
    AND json_extract(source,'$.subagent.thread_spawn.parent_thread_id') = ?
    AND json_extract(source,'$.subagent.thread_spawn.depth') = 1
    AND json_extract(source,'$.subagent.thread_spawn.agent_path') = ? LIMIT 2`).all(parent.id,executorId);
   if(children.length!==1||pathKey(children[0].cwd)!==pathKey(parent.cwd))return false;
   const childId=children[0].id;
   history=await openIndex(join(codexHome,'thread_history_1.sqlite'));
   const turn=history.prepare('SELECT turn_id,status FROM thread_turns WHERE thread_id = ? ORDER BY rollout_ordinal DESC LIMIT 1').get(childId);
   if(!['completed','failed','interrupted'].includes(turn?.status))return false;
   const items=history.prepare('SELECT item_type,item_json,created_at_ms FROM thread_items WHERE thread_id = ? AND turn_id = ? LIMIT 32').all(childId,turn.turn_id);
   if(items.length===32||!items.every(item=>['userMessage','functionCallOutput','reasoning','agentMessage'].includes(item.item_type)))return false;
   let delivered=false;
   for(const item of items){
    if(!['userMessage','functionCallOutput'].includes(item.item_type))continue;
    const value=JSON.parse(item.item_json);
    const text=item.item_type==='userMessage'?value.content?.find(part=>part.type==='text')?.text:
     typeof value.output==='string'?value.output.match(/^<codex_delegation>\s*<source_thread_id>([^<]+)<\/source_thread_id>\s*<input>([\s\S]*)<\/input>\s*<\/codex_delegation>\s*$/)?.slice(1):undefined;
    if(item.item_type==='functionCallOutput'&&(!Array.isArray(text)||text[0]!==parent.id))return false;
    const message=Array.isArray(text)?text[1]:text;
    if(item.created_at_ms>=receivedAt&&item.created_at_ms<expiresAt&&message?.startsWith(marker+'\n'))delivered=true;
   }
   return delivered;
  }catch{return false;}finally{state?.close();history?.close();}
 }
 // 已归档的原生执行者仍可证明原回合已经结束。此查询只用于计算并发容量。
 async function verifyArchivedVisualExecutorExit({targetThreadId,executorId,receivedAt,startedAt}){
  if(!/^\/root\/[\w-]{1,150}$/.test(executorId)||!Number.isFinite(receivedAt)||!Number.isFinite(startedAt)||receivedAt>startedAt)return null;
  const time=value=>Number.isSafeInteger(value)?value*(value<1e12?1000:1):NaN;
  const terminal=['completed','failed','interrupted'];
  let state,history;
  try{
   state=await openIndex(join(codexHome,'state_5.sqlite'));
   const parent=state.prepare('SELECT id,cwd,project_id,archived FROM threads WHERE id = ?').get(targetThreadId);
   if(parent?.archived!==1||!pathKey(parent.cwd))return null;
   const children=state.prepare(`SELECT id,cwd,project_id,archived FROM threads WHERE json_valid(source)
    AND json_extract(source,'$.subagent.thread_spawn.parent_thread_id') = ?
    AND json_extract(source,'$.subagent.thread_spawn.depth') = 1
    AND json_extract(source,'$.subagent.thread_spawn.agent_path') = ? LIMIT 2`).all(parent.id,executorId);
   const child=children[0];
   if(children.length!==1||child.archived!==1||pathKey(child.cwd)!==pathKey(parent.cwd)||
    child.project_id!==null&&child.project_id!==parent.project_id)return null;
   if(state.prepare(`SELECT id FROM threads WHERE json_valid(source)
    AND json_extract(source,'$.subagent.thread_spawn.parent_thread_id') = ? LIMIT 1`).get(child.id))return null;
   history=await openIndex(join(codexHome,'thread_history_1.sqlite'));
   const own=history.prepare('SELECT * FROM thread_turns WHERE thread_id = ? ORDER BY rollout_ordinal DESC LIMIT 1').get(child.id);
   if(!own?.root_turn_id||!terminal.includes(own.status))return null;
   const root=history.prepare('SELECT status,started_at,completed_at FROM thread_turns WHERE thread_id = ? AND turn_id = ?').get(parent.id,own.root_turn_id);
   const start=time(own.started_at),end=time(own.completed_at),rootStart=time(root?.started_at),rootEnd=time(root?.completed_at);
   if(!terminal.includes(root?.status)||![start,end,rootStart,rootEnd].every(Number.isFinite)||rootStart>receivedAt||
    start+999<receivedAt||start>startedAt||startedAt>end+999||receivedAt>rootEnd+999||end>now())return null;
   return {endedAt:new Date(Math.max(end,startedAt)).toISOString(),threadId:child.id,turnId:own.turn_id,status:own.status};
  }catch{return null;}finally{state?.close();history?.close();}
 }
 // 缺失与读取失败需明确区分。仅访问本机原生索引，不推定原执行已结束。
 async function checkMissingVisualExecutor(targetThreadId,{marker,receivedAt,startedAt}){
  let state,history;
  try{
   state=await openIndex(join(codexHome,'state_5.sqlite'));
   if(state.prepare('SELECT 1 FROM threads WHERE id=?').get(targetThreadId))return '原主聊天仍有记录，请在原聊天核对。';
   if(state.prepare(`SELECT 1 FROM threads WHERE instr(source,?)>0 OR
    (json_valid(source) AND json_extract(source,'$.subagent.thread_spawn.parent_thread_id')=?) LIMIT 1`).get(targetThreadId,targetThreadId))
    return '原主聊天仍有执行者记录，请核对执行状态。';
   history=await openIndex(join(codexHome,'thread_history_1.sqlite'));
   if(history.prepare('SELECT 1 FROM thread_turns WHERE thread_id=? LIMIT 1').get(targetThreadId)||
      history.prepare('SELECT 1 FROM thread_items WHERE thread_id=? LIMIT 1').get(targetThreadId))
    return '原主聊天仍有历史记录，请核对原回合。';
   // 子执行者索引可能已移除，按签收至实际开始的窄时间窗查原委派。历史正文只按线程、回合读取。
   const turns=history.prepare(`SELECT thread_id,turn_id FROM thread_turns
    WHERE started_at BETWEEN ? AND ? OR started_at BETWEEN ? AND ?`).all(
     receivedAt-999,startedAt,Math.floor(receivedAt/1000),Math.floor(startedAt/1000));
   const messages=history.prepare(`SELECT item_json FROM thread_items WHERE thread_id=? AND turn_id=?
    AND item_type IN ('userMessage','functionCallOutput') AND instr(item_json,?)>0`);
   for(const turn of turns)for(const row of messages.iterate(turn.thread_id,turn.turn_id,marker)){
    const item=JSON.parse(row.item_json);
    const delegation=typeof item.output==='string'&&item.output.match(/^<codex_delegation>\s*<source_thread_id>([^<]+)<\/source_thread_id>\s*<input>([\s\S]*)<\/input>\s*<\/codex_delegation>\s*$/);
    const text=delegation&&delegation[1]===targetThreadId?delegation[2]:item.content?.find(part=>part.type==='text')?.text;
    if(text?.startsWith(marker+'\n'))return '原执行者仍有历史记录，请核对原回合。';
   }
   return true;
  }catch{return '无法读取本机聊天或历史索引，请恢复原生记录核验。';}
  finally{state?.close();history?.close();}
 }
 return {inspectThread,inspectThreadProject,inspectInheritedCaller,readProjectCatalog,readProjectThreads,verifyIdentity,verifyCurrentSession,verifyCurrentSessionContinuity,recoverCurrentSessionIdentity,verifyAvailability,verifyProbe,verifyDiagnosticDenial,verifyTaskRecovery,verifyVisualExecutorExit,verifyArchivedVisualExecutorExit,checkMissingVisualExecutor};
}
