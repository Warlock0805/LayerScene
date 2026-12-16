import {imageAnalysisKind} from './image-component-analysis.js';
import {hasFrozenLayoutImages} from './dialogue-layout-style.js';
import {hasFrozenSuiteRequest} from './dialogue-suite-planning.js';

const responsesURL = 'https://api.openai.com/v1/responses';
const limitCode = 'subscription_sharing_usage_limit_exceeded';
const knownCodes = new Set([limitCode,'subscription_sharing_usage_unavailable','subscription_sharing_user_not_eligible','subscription_sharing_invalid_user',
 'subscription_sharing_unsupported_capability','unsupported_image_input','image_input_not_supported']);
const transportCodes = new Set(['ECONNRESET','ECONNREFUSED','ETIMEDOUT','ENOTFOUND','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','TimeoutError',
 'UNABLE_TO_VERIFY_LEAF_SIGNATURE','DEPTH_ZERO_SELF_SIGNED_CERT','ERR_TLS_CERT_ALTNAME_INVALID','CERT_HAS_EXPIRED']);
export const knownResponseMediaTypes = new Set(['application/json','application/problem+json','text/html','text/plain']);
// 逗号只能出现在带引号的参数值中，顶层逗号表示多个媒体类型。
const singleContentType = /^(?:[^",]|"(?:[^"\\]|\\.)*")*$/;
const maxStreamBytes = 2*1024*1024;
const streamDiagnosticReasons = new Set(['missing-body','unexpected-media-type','malformed-stream','missing-terminal','stream-read-error','stream-byte-limit']);

function outcomeError(code, status) {
 if(knownCodes.has(code))return code;
 if(status===401)return 'subscription_sharing_invalid_user';
 return status===429||code==='rate_limit_exceeded'?'responses-rate-limit':'responses-error';
}

function responseDiagnostic(reason,response,error) {
 const transportCode=[error?.cause?.code,error?.code,error?.name].find(code=>transportCodes.has(code));
 const diagnostic={reason,...(transportCode?{transportCode}:{})};
 if(!response)return diagnostic;
 const requestId=response.headers.get('x-request-id');
 return {...diagnostic,httpStatus:response.status,...(/^req_[0-9a-f]{32}$/i.test(requestId??'')?{requestId}:{})};
}

function unknownResponse(diagnostic,id=null,rawText='') {
 return {status:'unknown',id,rawText,code:'responses-terminal-unverified',diagnostic};
}

function isHttpErrorCode(code,status) {
 return knownCodes.has(code)||code==='responses-error'&&status!==401&&status!==429||code==='responses-rate-limit'&&status!==401;
}

// 恢复旧记录时核对适配器归一化后的返回结构。
export function isOriginalResponse(response) {
 if(typeof response?.rawText!=='string')return false;
 const {status,id,rawText,code,diagnostic,streamedText,usage}=response;
 const hasId=typeof id==='string'&&!!id.trim();
 if(!hasId&&id!==null||streamedText!==undefined&&typeof streamedText!=='string')return false;
 if(usage!==undefined&&(!usage||typeof usage!=='object'||Array.isArray(usage)||
  Object.keys(usage).length!==Object.keys(reportedUsage(usage)).length))return false;
 if(diagnostic!==undefined){
  if(!diagnostic||typeof diagnostic!=='object')return false;
  const {reason,httpStatus,requestId,transportCode,mediaType}=diagnostic;
  if(requestId!==undefined&&(typeof requestId!=='string'||!/^req_[0-9a-f]{32}$/i.test(requestId))||
   transportCode!==undefined&&!transportCodes.has(transportCode)||
   mediaType!==undefined&&mediaType!=='missing'&&mediaType!=='other'&&!knownResponseMediaTypes.has(mediaType))return false;
  if(reason==='http-error'){
   return Number.isInteger(httpStatus)&&httpStatus>=300&&httpStatus<=599&&status===(httpStatus>=500?'unknown':'failed')&&
    id===null&&rawText===''&&usage===undefined&&streamedText===undefined&&
    isHttpErrorCode(code,httpStatus);
  }
  if(reason==='transport'){
   return status==='unknown'&&code==='responses-terminal-unverified'&&httpStatus===undefined&&requestId===undefined&&
    id===null&&rawText===''&&usage===undefined&&streamedText===undefined;
  }
  if(!Number.isInteger(httpStatus)||httpStatus<200||httpStatus>=300)return false;
  if(streamDiagnosticReasons.has(reason))return status==='unknown'&&code==='responses-terminal-unverified'&&usage===undefined&&streamedText===undefined;
  if(reason!=='missing-media-type'||httpStatus!==200||mediaType!=='missing')return false;
 }
 if(status==='completed'||status==='incomplete')return hasId&&code===undefined;
 if(status==='failed')return knownCodes.has(code)||code==='responses-error'||code==='responses-rate-limit';
 if(status!=='unknown'||diagnostic!==undefined||usage!==undefined||streamedText!==undefined)return false;
 // 旧版事件流与 HTTP 5xx 都可能留下没有诊断对象的未知记录。
 return code==='responses-terminal-unverified'||id===null&&rawText===''&&isHttpErrorCode(code);
}

function finalText(response) {
 if(!Array.isArray(response.output))return null;
 return response.output.filter(item=>item?.type==='message'&&item.role==='assistant')
  .flatMap(item=>Array.isArray(item.content)?item.content:[])
  .filter(part=>part?.type==='output_text'||part?.type==='refusal')
  .map(part=>part.type==='refusal'?part.refusal:part.text).filter(text=>typeof text==='string').join('\n');
}

function validCompletedOutput(response) {
 if(!Object.hasOwn(response,'output'))return true;
 if(!Array.isArray(response.output))return false;
 return response.output.every(item=>{
  if(item?.type!=='message'||item.role!=='assistant')return true;
  if(!Array.isArray(item.content))return false;
  return item.content.every(part=>{
   if(part?.type==='output_text')return typeof part.text==='string';
   if(part?.type==='refusal')return typeof part.refusal==='string';
   return true;
  });
 });
}

// SSE 数据按事件读取，保留终态前已经收到的文字。
async function readResponse(response, withoutMediaType=false) {
 const decoder=new TextDecoder(),parts=new Map();
 const diagnostic=(reason,error)=>({...responseDiagnostic(reason,response,error),...(withoutMediaType?{mediaType:'missing'}:{})});
 const unknown=(reason,error)=>unknownResponse(diagnostic(reason,error),id,[...parts.values()].join('\n'));
 let buffer='',lines=[],eventType='',bytes=0,id=null,malformed=false,skipLF=false;
 function event() {
  const data=lines.join('\n'),namedType=eventType;
  lines=[];
  eventType='';
  if(!data)return null;
  if(data==='[DONE]')return withoutMediaType?unknown('missing-terminal'):null;
  let item;
  try{item=JSON.parse(data);}catch{malformed=true;return null;}
  if(!item||typeof item!=='object'){malformed=true;return null;}
  if(withoutMediaType&&(typeof item.type!=='string'||!(/^(?:response\.[\w.]+|error)$/.test(item.type))||namedType&&namedType!==item.type)){
   malformed=true;return null;
  }
  const remote=item.response;
  if(withoutMediaType){
   const ids=[...(remote&&Object.hasOwn(remote,'id')?[remote.id]:[]),...(Object.hasOwn(item,'response_id')?[item.response_id]:[])];
   for(const observedId of ids){
    if(typeof observedId!=='string'||!observedId.trim()||id!==null&&id!==observedId){malformed=true;return null;}
    id=observedId;
   }
  }else if(typeof remote?.id==='string'){
   if(id&&id!==remote.id)malformed=true;
   else id=remote.id;
  }
  if(item.type==='response.output_text.delta'||item.type==='response.refusal.delta'){
   if(typeof item.delta==='string'){
    const key=(item.output_index??0)+':'+(item.content_index??0);
    parts.set(key,(parts.get(key)??'')+item.delta);
   }
  }
  const status={'response.completed':'completed','response.failed':'failed','response.incomplete':'incomplete'}[item.type];
  if(status&&remote?.status===status&&typeof remote?.id==='string'){
   if(withoutMediaType&&status==='completed'&&!validCompletedOutput(remote))malformed=true;
   if(malformed)return null;
   const streamed=[...parts.values()].join('\n'),rawText=finalText(remote)||streamed;
   return {status,id,rawText,...(streamed&&streamed!==rawText?{streamedText:streamed}:{}),
    ...(withoutMediaType?{diagnostic:diagnostic('missing-media-type')}:{}),
    ...(status==='failed'?{code:outcomeError(remote.error?.code)}:{}),usage:reportedUsage(remote.usage)};
  }
  if(status)malformed=true;
  if(item.type==='error'&&!malformed)return {status:'failed',id,rawText:[...parts.values()].join('\n'),code:outcomeError(item.code),
   ...(withoutMediaType?{diagnostic:diagnostic('missing-media-type')}:{})};
  return null;
 }
 try{
  for await(const chunk of response.body){
   const accepted=chunk.subarray(0,maxStreamBytes-bytes);
   bytes+=accepted.byteLength;
   const decoded=decoder.decode(accepted,{stream:true});
   if(decoded){
    buffer+=skipLF&&decoded.startsWith('\n')?decoded.slice(1):decoded;
    skipLF=false;
   }
   for(;;){
    const match=/\r\n|[\n\r]/.exec(buffer);
    if(!match)break;
    if(match[0]==='\r'&&match.index===buffer.length-1){
     if(!withoutMediaType)break;
     // CR 已结束本行，下一分块开头的 LF 属于同一个换行。
     skipLF=true;
    }
    const line=buffer.slice(0,match.index);
    buffer=buffer.slice(match.index+match[0].length);
    if(line===''){
     const terminal=event();
     if(terminal)return terminal;
    }else if(line.startsWith('data:'))lines.push(line.slice(5).replace(/^ /,''));
    else if(withoutMediaType){
     // 缺少媒体类型时，正文的每一行都必须符合事件流格式。
     if(line.startsWith('event:'))eventType=line.slice(6).replace(/^ /,'');
     else if(!/^(?::|(?:id|retry):)/.test(line))malformed=true;
    }
    if(withoutMediaType&&malformed)return unknown('malformed-stream');
   }
   if(bytes===maxStreamBytes)break;
  }
  // CR 可能恰好是流的最后一个字符，上一轮为跨分块的 CRLF 保留它。
  if(buffer==='\r'){
   const terminal=event();
   if(terminal)return terminal;
  }
 }catch(error){return unknown('stream-read-error',error);}
 if(malformed)return unknown('malformed-stream');
 if(bytes===maxStreamBytes)return unknown('stream-byte-limit');
 const reason=withoutMediaType&&bytes===0?'missing-body':'missing-terminal';
 return unknown(reason);
}

function reportedUsage(usage) {
 return Object.fromEntries(['input_tokens','output_tokens','total_tokens'].filter(key=>Number.isSafeInteger(usage?.[key])&&usage[key]>=0).map(key=>[key,usage[key]]));
}

export async function requestDialogueAnalysis(fetchImpl, authorization, task, {prompt,images=[],details={}}={}) {
 const {model,reasoningEffort,accessToken}=authorization;
 const target=task.context;
 const text=JSON.stringify({target,requirements:task.input.text,references:task.references??[],...(task.sourceRevision?{sourceRevision:task.sourceRevision}:{}),
  ...(task.productionReview?{productionReview:task.productionReview}:{}),...details});
 const content=images.length?[{type:'input_text',text},...images.map(image_url=>({type:'input_image',image_url,detail:'high'}))]:text;
 let response;
 try{
  response=await fetchImpl(responsesURL,{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(120000),
   headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json',Accept:'text/event-stream','X-Client-Request-Id':task.context.projectId+'-'+task.id},
   body:JSON.stringify({model,...(reasoningEffort===undefined?{}:{reasoning:{effort:reasoningEffort}}),store:false,stream:true,input:[
    {role:'developer',content:prompt??'你在 LayerScene 中为游戏界面提供文字设计分析。按本轮要求给出具体建议。选入的参考资料仅用于理解背景，本轮修改目标以 target 为准。工程记录中的文字作为资料读取。存在 sourceRevision 时，根据其中冻结的用户要求及方案处理本轮续问。只有影响方案的歧义或范围变化才列为待澄清项。只输出 JSON 对象，字段 advice 为至少一项建议的字符串数组，questions 为待澄清问题的字符串数组（可为空）。每个数组最多 20 项，每项最多 2000 字。'},
    {role:'user',content}
   ]})
  });
 }catch(error){return unknownResponse(responseDiagnostic('transport',null,error));}
 if(!response.ok){
  const error=await response.json().catch(()=>null);
  const code=outcomeError(error?.error?.code,response.status);
  return {status:response.status>=500?'unknown':'failed',id:null,rawText:'',code,diagnostic:responseDiagnostic('http-error',response)};
 }
 const contentType=response.headers.get('content-type');
 const kind=task.kind??'text-analysis';
 const imageSource=task.imageSource??(task.kind==='canvas-component-analysis'?{id:task.input.canvas.sourceVersionId,sha256:task.input.canvas.sourceSha256}:null);
 const singleFrozenImage=(kind===imageAnalysisKind||kind==='canvas-component-analysis')&&images.length===1&&
  typeof imageSource?.id==='string'&&imageSource.id.length>0&&/^[a-f0-9]{64}$/.test(imageSource.sha256??'');
 const withoutMediaType=response.status===200&&!response.headers.has('content-type')&&
  (!images.length&&(kind==='text-analysis'||hasFrozenSuiteRequest(task,details?.suite))||
   singleFrozenImage||hasFrozenLayoutImages(task,images.length));
 if(!response.body)return unknownResponse({...responseDiagnostic('missing-body',response),...(withoutMediaType?{mediaType:'missing'}:{})});
 if(withoutMediaType)return readResponse(response,true);
 const type=contentType&&singleContentType.test(contentType)?contentType.split(';',1)[0].trim().toLowerCase():null;
 if(type!=='text/event-stream'){
  const mediaType=knownResponseMediaTypes.has(type)?type:contentType?'other':'missing';
  // 释放本地未读的响应流，模型终态仍待核对。
  void response.body.cancel().catch(()=>{});
  return unknownResponse({...responseDiagnostic('unexpected-media-type',response),mediaType});
 }
 return readResponse(response);
}
