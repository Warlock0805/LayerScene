import {spawn} from 'node:child_process';
import {readFile,readdir,realpath} from 'node:fs/promises';
import {join,isAbsolute,dirname} from 'node:path';

const rejected=message=>Object.assign(new Error(message),{delivery:'rejected'});
async function wrapperIn(home){
 const directory=join(home,'plugins','cache','openai-bundled','codex-app-tools'),versions=(await readdir(directory,{withFileTypes:true})).filter(e=>e.isDirectory()&&/^\d+\.\d+\.\d+$/.test(e.name)).map(e=>e.name).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}));
 for(const version of versions){const root=join(directory,version),manifest=JSON.parse(await readFile(join(root,'.codex-plugin','plugin.json'),'utf8'));if(manifest.name==='codex-app-tools'&&manifest.author?.name==='OpenAI')return realpath(join(root,'server.mjs'));}
 throw rejected('当前客户端的正式桌面工具包装尚不可读，请使用连接说明或选择已有聊天。');
}
function contents(result){if(result?.isError)throw new Error('桌面工具未完成原操作：'+(result.content?.find(c=>c.type==='text')?.text??'请核对宿主返回'));return (result?.content??[]).flatMap(c=>{try{return c.type==='text'?[JSON.parse(c.text)]:[];}catch{return [];}});}

async function withDesktopTools({codexHome,desktopPipe,callerThreadId,nodePath=process.env.CODEX_MCP_NODE_PATH||process.execPath,serverPath,timeoutMs=30000},operation){
  let path;try{path=serverPath?await realpath(serverPath):await wrapperIn(codexHome);}catch{throw rejected('当前客户端的正式桌面工具包装不可读，请使用连接说明或选择已有聊天。');}if(!isAbsolute(path)||!isAbsolute(nodePath))throw rejected('正式桌面工具需要明确的本机路径。');
  const child=spawn(nodePath,[path],{cwd:dirname(path),windowsHide:true,shell:false,env:{...process.env,CODEX_APP_TOOLS_PIPE_PATH:desktopPipe},stdio:['pipe','pipe','pipe']}),pending=new Map(),ended=new Promise(resolve=>child.once('close',resolve));let sequence=0,buffer='',invoking=false,closed=false;
  const fail=error=>{for(const item of pending.values()){clearTimeout(item.timer);item.reject(error);}pending.clear();};
  child.once('error',()=>fail(Object.assign(new Error('正式桌面工具连接未能建立，请核对原操作。'),invoking?{}:{delivery:'rejected'})));child.once('close',()=>{closed=true;fail(Object.assign(new Error('正式桌面工具连接已结束，请核对原操作。'),invoking?{}:{delivery:'rejected'}));});
  child.stdin.on('error',()=>fail(Object.assign(new Error('正式桌面工具输入已断开，请核对原操作。'),invoking?{}:{delivery:'rejected'})));
  child.stderr.on('data',()=>{});child.stdout.on('data',chunk=>{buffer+=chunk;if(Buffer.byteLength(buffer)>8*1024*1024){fail(new Error('桌面工具返回超过核验范围，请核对原操作。'));child.kill();return;}let at;while((at=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,at);buffer=buffer.slice(at+1);let value;try{value=JSON.parse(line);}catch{continue;}const item=pending.get(value.id);if(!item)continue;pending.delete(value.id);clearTimeout(item.timer);if(value.error)item.reject(Object.assign(new Error('正式桌面工具拒绝原操作：'+String(value.error.message??'结构待核对').slice(0,500)),{nativeReturn:value}));else item.resolve(value.result);}});
  const request=(method,params)=>new Promise((resolve,reject)=>{if(closed)return reject(new Error('桌面工具连接已结束'));const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Object.assign(new Error('桌面工具请求超时，请核对同一原操作。'),invoking?{}:{delivery:'rejected'}));},timeoutMs);pending.set(id,{resolve,reject,timer});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n',error=>{if(error){pending.delete(id);clearTimeout(timer);reject(Object.assign(new Error('桌面工具请求未能写入，请核对原操作。'),invoking?{}:{delivery:'rejected'}));}});});
  const tool=(name,args)=>request('tools/call',{name,arguments:args,_meta:{'openai/threadId':callerThreadId}});
  const invoke=(name,args)=>{invoking=true;return tool(name,args);};
  try{
   await request('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'layerscene-project-preparation',version:'1'}});child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
   const catalog=await request('tools/list',{});
   return await operation({hasTool:name=>catalog?.tools?.some(t=>t.name===name),tool,invoke});
  }catch(error){if(!invoking)error.delivery='rejected';throw error;}finally{child.stdin.end();child.kill();fail(new Error('桌面工具原操作已结束。'));await ended;}
}

// 新建聊天须再次核验服务启动时继承的调用者。
export function createDesktopMainChat({verifyCaller,readProjectCatalog,inspectThreadProject,...desktop}={}){
 const {desktopPipe,callerThreadId}=desktop;
 if(!desktopPipe||!callerThreadId||!verifyCaller)return undefined;
 async function requireCaller(){
  const caller=await verifyCaller({threadId:callerThreadId});if(caller?.host!=='local'||caller.threadId!==callerThreadId||caller.archived)throw rejected('产品启动调用者尚未通过原生核验，请从同一 Codex 客户端恢复连接。');
  return caller;
 }
 async function selectedLocalProject(tool,projectId){
   const listed=contents(await tool('list_projects',{})),local=p=>p.hostId==='local'&&p.projectKind==='local';
   const projects=listed.flatMap(value=>Array.isArray(value)?value:value.projects??[]).filter(local);
   let target=projects.find(p=>p.projectId===projectId);
   if(!target){
    const catalog=await readProjectCatalog?.();
    const equivalent=catalog?.projects.find(p=>local(p)&&(p.projectId===projectId||p.aliases?.includes(projectId)));
    if(equivalent)target=projects.find(p=>p.projectId===equivalent.projectId||equivalent.aliases?.includes(p.projectId));
   }
   if(!target)throw rejected('所选项目未出现在当前桌面真实本机目录，请核对原选择。');
   return target;
 }
 async function create({projectId,title,prompt}){
  const caller=await requireCaller();
  return withDesktopTools(desktop,async({hasTool,tool,invoke})=>{
   if(!['list_projects','create_thread'].every(hasTool))throw rejected('当前正式桌面工具缺少工程主聊天创建能力。');
   const target=await selectedLocalProject(tool,projectId);
   let rawResult;try{rawResult=await invoke('create_thread',{title,prompt,target:{type:'project',projectId:target.projectId,environment:{type:'local'}}});}catch(error){if(!error.nativeReturn)throw error;rawResult=error.nativeReturn;}let values=[];try{values=contents(rawResult);}catch{}const result=values.find(v=>v&&typeof v==='object')??{};
   return {threadId:result.threadId===caller.threadId?undefined:result.threadId,hostId:result.hostId,rawResult,caller:{host:'local',threadId:caller.threadId}};
  });
 }
 if(inspectThreadProject)create.moveCreatedThread=async({projectId,threadId})=>{
  const caller=await requireCaller();
  if(threadId===caller.threadId)throw rejected('当前执行聊天不可作为本次新建主聊天移动');
  return withDesktopTools(desktop,async({hasTool,tool,invoke})=>{
   if(!['list_projects','move_thread_to_project'].every(hasTool))throw rejected('当前桌面未提供移动聊天到项目的能力');
   const target=await selectedLocalProject(tool,projectId),status=await inspectThreadProject({threadId,projectId});
   if(status==='matched')return;
   if(status!=='unassigned')throw rejected('原聊天的项目归属已变化，请在 Codex 核对');
   contents(await invoke('move_thread_to_project',{threadId,hostId:'local',projectId:target.projectId}));
  });
 };
 return create;
}
