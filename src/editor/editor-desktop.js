import {createLocalCodexIdentity} from './local-codex-identity.js';
import {createDesktopMainChat} from './desktop-main-chat.js';

export function createEditorDesktop({connect,...base},{createIdentity=createLocalCodexIdentity,makeMain=createDesktopMainChat}={}){
 const main=(context,identity)=>makeMain({...context,verifyCaller:identity.inspectInheritedCaller,
  readProjectCatalog:identity.readProjectCatalog,inspectThreadProject:identity.inspectThreadProject});
 if(connect&&!base.desktopPipe)delete base.callerThreadId;
 let identity=createIdentity(base),create=main(base,identity);
 if(!connect||create)return {nativeIdentity:identity,createMainThread:create};

 // 保留原有的主聊天逐次核验。接入仅更新内存中的桌面连接，不认领任务或发送业务消息。
 async function attach({desktopPipe,callerThreadId}){
  if(create||base.desktopPipe&&base.desktopPipe!==desktopPipe)return false;
  const context={...base,desktopPipe,callerThreadId};
  const candidate=createIdentity(context);
  const caller=await candidate.inspectInheritedCaller({threadId:callerThreadId});
  if(!caller||caller.host!=='local'||caller.archived||caller.threadId!==callerThreadId)return false;
  const state=await candidate.verifyAvailability({binding:caller});
  if(state.status!=='available'||create)return false;
  const start=main(context,candidate);
  if(!start)return false;
  create=start;identity=candidate;
  return true;
 }
 const createMainThread=input=>create(input);
 createMainThread.available=()=>!!create;
 createMainThread.moveCreatedThread=input=>create.moveCreatedThread(input);
 createMainThread.moveCreatedThread.available=()=>typeof create?.moveCreatedThread==='function';
 // 仅这两项原生核验依赖桌面连接，其余检查沿用同一用户的原索引和回执范围。
 const nativeIdentity={...identity,verifyAvailability:input=>identity.verifyAvailability(input),
  verifyTaskRecovery:input=>identity.verifyTaskRecovery(input)};
 return {nativeIdentity,createMainThread,connect:attach};
}
