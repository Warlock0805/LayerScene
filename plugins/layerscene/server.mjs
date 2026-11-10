import {readFile} from 'node:fs/promises';
import {createInterface} from 'node:readline';

const scopeIndex=process.argv.indexOf('--scope');
const scopePath=scopeIndex<0?process.env.LAYERSCENE_PLUGIN_SCOPE:process.argv[scopeIndex+1];
if(!scopePath)throw new Error('请使用 --scope 或 LAYERSCENE_PLUGIN_SCOPE 指定已批准的单工程范围文件');
const scope=JSON.parse(await readFile(scopePath,'utf8')),origin=new URL(scope.origin??'http://127.0.0.1:4325/');
if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw new Error('入口必须为本机 127.0.0.1 HTTP 服务');
for(const key of ['projectId','pageId','instanceId','targetThreadId'])if(typeof scope[key]!=='string'||!scope[key]||scope[key].length>128||!/^[-\w]+$/.test(scope[key]))throw new Error(`范围缺少有效 ${key}`);
if(!['interface-design','component-production'].includes(scope.role))throw new Error('范围需要明确界面设计或组件制作职责');
const panelUri='ui://layerscene/canvas-v1.html';
const metadata={ui:{resourceUri:panelUri},'openai/ui':{entrypoints:[{type:'thread'},{type:'global'}]}};
const identity={projectId:scope.projectId,pageId:scope.pageId,instanceId:scope.instanceId,role:scope.role,targetThreadId:scope.targetThreadId,hostIdentity:'unverified',localEntry:origin.href};
let token;
async function entryToken(signal=AbortSignal.timeout(5000)){
 const response=await fetch(origin,{redirect:'error',signal});if(!response.ok)throw new Error('本地入口不可用');
 const value=(await response.text()).match(/name="editor-token" content="([^"]+)"/)?.[1];if(!value)throw new Error('本地入口没有提供工程访问凭据');return value;
}
async function api(path,body,headers={},signal){
 signal?.throwIfAborted();
 if(!token)token=await entryToken(signal);
 const request=()=>fetch(new URL(path,origin),{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-layerscene-token':token,...headers},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:signal??AbortSignal.timeout(10000)});
 let response=await request();
 if(body===undefined&&response.status===403){
  const fresh=await entryToken(signal);
  if(fresh!==token){token=fresh;response=await request();}
 }
 const value=await response.json();if(!response.ok)throw Object.assign(new Error(value.error??`本地入口返回 ${response.status}`),{status:response.status});return value;
}
async function readTarget(){
 const p=await api(`/api/projects/${scope.projectId}`),page=p.pages.find(p=>p.id===scope.pageId),target=page?.instances.find(i=>i.id===scope.instanceId);
 if(!target||target.type!=='text')throw new Error('范围内普通文字目标不存在；请核对原工程，不自动换目标');
 return {...identity,textSubmissionAllowed:scope.allowSubmit===true&&scope.role==='component-production',projectName:p.name,revision:p.revision,pageName:page.name,page:{id:page.id,width:page.width,height:page.height},target};
}
const requestSchema={type:'object',properties:{requestId:{type:'string',minLength:1,maxLength:128}},required:['requestId'],additionalProperties:false};
const definitions=[{name:'layerscene_read_target',description:'读取已批准单工程的普通文字目标。职责与聊天来自范围文件，宿主身份仍需独立核验。',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true},_meta:metadata},
 {name:'layerscene_submit_text_edit',description:'明确提交范围内文字候选请求。保留现有生产聊天核验；不调用图片工具、不自动采用。重复 requestId 只核对原请求。',inputSchema:{...requestSchema,properties:{...requestSchema.properties,text:{type:'string',minLength:1,maxLength:4000}},required:['requestId','text']},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},
 {name:'layerscene_request_state',description:'查询原请求的真实状态与候选；未知或断连不重发。',inputSchema:requestSchema,annotations:{readOnlyHint:true}}];
const cleanRequest=value=>{
 if(value.targetThreadId!==scope.targetThreadId||value.context?.projectId!==scope.projectId||value.context?.pageId!==scope.pageId||value.context?.instanceId!==scope.instanceId)throw new Error('原请求超出限定工程、文字目标或聊天范围');
 const {requestId,status,lastConfirmedStatus,reasonCode,response,error,application,source,text}=value;
 return {...identity,requestId,status,lastConfirmedStatus,reasonCode,response,error,application,source,text};
};
async function session(){return (await api('/api/codex/binding')).sessionToken;}
async function requestState(requestId){
 // 附加状态共用从查询开始计时的期限，为宿主 10 秒等待留出回包余量。
 const candidateDeadline=AbortSignal.timeout(8000);
 const value=cleanRequest(await api(`/api/codex/requests/${encodeURIComponent(requestId)}`,undefined,{'x-layerscene-session':await session()}));
 const candidateId=value.application?.candidateId;if(!candidateId)return value;
 value.currentCandidate={candidateId,status:'unverified'};
 try{
  const p=await api(`/api/projects/${scope.projectId}`,undefined,{},candidateDeadline),page=p.pages?.find(p=>p.id===scope.pageId),target=page?.instances?.find(i=>i.id===scope.instanceId);
  const candidate=p.instanceEditing?.candidates?.find(c=>c.id===candidateId&&c.requestId===value.requestId&&value.requestId===requestId&&c.pageId===scope.pageId&&c.instanceId===scope.instanceId);
  if(p.id===scope.projectId&&target?.type==='text'&&candidate&&['candidate','conflict','adopted'].includes(candidate.status))value.currentCandidate={candidateId,status:candidate.status,...(typeof candidate.adoptedAt==='string'?{adoptedAt:candidate.adoptedAt}:{}),...(Number.isInteger(p.revision)?{revision:p.revision}:{})};
 }catch{}
 return value;
}
async function call(name,args={}){
 if(!args||typeof args!=='object'||Array.isArray(args))throw new Error('工具参数必须为对象');
 if(name==='layerscene_read_target'){if(Object.keys(args).length)throw new Error('读取入口不接受范围覆盖');return readTarget();}
 if(!['layerscene_submit_text_edit','layerscene_request_state'].includes(name))throw new Error('未知工具');
 const allowed=name==='layerscene_submit_text_edit'?['requestId','text']:['requestId'];
 if(Object.keys(args).some(k=>!allowed.includes(k)))throw new Error('工具不接受范围覆盖或额外操作');
 if(typeof args.requestId!=='string'||!/^[-\w]{1,128}$/.test(args.requestId))throw new Error('需要稳定的原请求标识');
 if(name==='layerscene_request_state')return requestState(args.requestId);
 if(scope.allowSubmit!==true||scope.role!=='component-production')throw new Error('此范围只允许读取；文字候选提交需要组件制作职责及明确许可');
 if(typeof args.text!=='string'||!args.text.trim()||args.text.length>4000)throw new Error('需要 1 至 4000 字的明确文字修改要求');
 try{const original=await requestState(args.requestId);if(original.text!==args.text)throw new Error('原请求标识已用于另一要求；请核对原请求');return original;}catch(error){if(error.status!==404)throw error;}
 const target=await readTarget();
 const value=await api('/api/codex/requests',{requestId:args.requestId,targetThreadId:scope.targetThreadId,text:args.text,context:{projectId:scope.projectId,pageId:scope.pageId,instanceId:scope.instanceId,inputRevision:target.revision,targetSnapshot:target.target}},{'x-layerscene-session':await session()});
 return cleanRequest(value);
}
const panel=await readFile(new URL('./entry.html',import.meta.url),'utf8');
async function dispatch(method,params={}){
 switch(method){
  case 'initialize':return {protocolVersion:'2024-11-05',capabilities:{tools:{},resources:{}},serverInfo:{name:'layerscene',version:'0.1.2'}};
  case 'ping':return {};
  case 'tools/list':return {tools:definitions};
  case 'tools/call':try{const value=await call(params.name,params.arguments);return {content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value};}catch(error){return {isError:true,content:[{type:'text',text:error.message}]};}
  case 'resources/list':return {resources:[{uri:panelUri,name:'叠境工程入口',mimeType:'text/html;profile=mcp-app'}]};
  case 'resources/read':if(params.uri!==panelUri)throw new Error('未知资源');return {contents:[{uri:panelUri,mimeType:'text/html;profile=mcp-app',text:panel}]};
  default:throw new Error('不支持此方法');
 }
}
const callIndex=process.argv.indexOf('--call');
if(callIndex>=0){const input=JSON.parse(process.argv[callIndex+1]);try{console.log(JSON.stringify(await call(input.name,input.arguments)));}catch(error){console.error(error.message);process.exitCode=1;}}
else{
 const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
 for await(const line of lines){let input;try{input=JSON.parse(line);if(input.id===undefined)continue;const result=await dispatch(input.method,input.params);console.log(JSON.stringify({jsonrpc:'2.0',id:input.id,result}));}catch(error){console.log(JSON.stringify({jsonrpc:'2.0',id:input?.id??null,error:{code:-32603,message:error.message}}));}}
}
