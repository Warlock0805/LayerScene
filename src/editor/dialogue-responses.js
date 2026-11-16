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

function finalText(response) {
 if(!Array.isArray(response.output))return null;
 return response.output.filter(item=>item?.type==='message'&&item.role==='assistant')
  .flatMap(item=>Array.isArray(item.content)?item.content:[])
  .filter(part=>part?.type==='output_text'||part?.type==='refusal')
  .map(part=>part.type==='refusal'?part.refusal:part.text).filter(text=>typeof text==='string').join('\n');
}

// SSE 数据按事件读取，保留终态前已经收到的文字。
async function readResponse(response) {
 const decoder=new TextDecoder(),parts=new Map();
 let buffer='',lines=[],bytes=0,id=null,malformed=false;
 function event() {
  const data=lines.join('\n');
  lines=[];
  if(!data||data==='[DONE]')return null;
  let item;
  try{item=JSON.parse(data);}catch{malformed=true;return null;}
  if(!item||typeof item!=='object'){malformed=true;return null;}
  const remote=item.response;
  if(typeof remote?.id==='string'){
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
   if(malformed)return null;
   const streamed=[...parts.values()].join('\n'),rawText=finalText(remote)||streamed;
   return {status,id,rawText,...(streamed&&streamed!==rawText?{streamedText:streamed}:{}),
    ...(status==='failed'?{code:outcomeError(remote.error?.code)}:{}),usage:reportedUsage(remote.usage)};
  }
  if(status)malformed=true;
  if(item.type==='error'&&!malformed)return {status:'failed',id,rawText:[...parts.values()].join('\n'),code:outcomeError(item.code)};
  return null;
 }
 try{
  for await(const chunk of response.body){
   const accepted=chunk.subarray(0,maxStreamBytes-bytes);
   bytes+=accepted.byteLength;
   buffer+=decoder.decode(accepted,{stream:true});
   for(;;){
    const match=/\r\n|[\n\r]/.exec(buffer);
    if(!match||match[0]==='\r'&&match.index===buffer.length-1)break;
    const line=buffer.slice(0,match.index);
    buffer=buffer.slice(match.index+match[0].length);
    if(line===''){
     const terminal=event();
     if(terminal)return terminal;
    }else if(line.startsWith('data:'))lines.push(line.slice(5).replace(/^ /,''));
   }
   if(bytes===maxStreamBytes)break;
  }
  // CR 可能恰好是流的最后一个字符，上一轮为跨分块的 CRLF 保留它。
  if(buffer==='\r'){
   const terminal=event();
   if(terminal)return terminal;
  }
 }catch(error){return unknownResponse(responseDiagnostic('stream-read-error',response,error),id,[...parts.values()].join('\n'));}
 const reason=malformed?'malformed-stream':bytes===maxStreamBytes?'stream-byte-limit':'missing-terminal';
 return unknownResponse(responseDiagnostic(reason,response),id,[...parts.values()].join('\n'));
}

function reportedUsage(usage) {
 return Object.fromEntries(['input_tokens','output_tokens','total_tokens'].filter(key=>Number.isSafeInteger(usage?.[key])&&usage[key]>=0).map(key=>[key,usage[key]]));
}

export async function requestDialogueAnalysis(fetchImpl, authorization, task, {prompt,images=[],details={}}={}) {
 const {model,accessToken}=authorization;
 const target=task.context;
 const text=JSON.stringify({target,requirements:task.input.text,references:task.references??[],...(task.sourceRevision?{sourceRevision:task.sourceRevision}:{}),
  ...(task.productionReview?{productionReview:task.productionReview}:{}),...details});
 const content=images.length?[{type:'input_text',text},...images.map(image_url=>({type:'input_image',image_url,detail:'high'}))]:text;
 let response;
 try{
  response=await fetchImpl(responsesURL,{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(120000),
   headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json',Accept:'text/event-stream','X-Client-Request-Id':task.context.projectId+'-'+task.id},
   body:JSON.stringify({model,store:false,stream:true,input:[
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
 if(!response.body)return unknownResponse(responseDiagnostic('missing-body',response));
 const contentType=response.headers.get('content-type');
 const type=contentType&&singleContentType.test(contentType)?contentType.split(';',1)[0].trim().toLowerCase():null;
 if(type!=='text/event-stream'){
  const mediaType=knownResponseMediaTypes.has(type)?type:contentType?'other':'missing';
  // 释放本地未读的响应流，模型终态仍待核对。
  void response.body.cancel().catch(()=>{});
  return unknownResponse({...responseDiagnostic('unexpected-media-type',response),mediaType});
 }
 return readResponse(response);
}
