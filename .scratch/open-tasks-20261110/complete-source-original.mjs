import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const requestFile='E:/LayerScene/.runtime/editor-projects/.component-requests/queue-messages/e7dfac73c895f5d24ac8312889af94f18b08182fd4faa0c60b2ae386d84cc743-da7e146e-bec9-453a-8183-8c43fd44fc17.txt';
const bytes=await readFile(requestFile);
if(createHash('sha256').update(bytes).digest('hex')!=='36feb5501db2c67a210c6fd1d21161169f08bb578735ddd3d8765cd8cc5151f3')throw Error('原请求摘要变化，停止');
const envelope=JSON.parse(bytes.toString('utf8').split(/LAYERSCENE_REQUEST_JSON\r?\n/)[1]);
const c=envelope.currentSessionPreparation?.completion;
if(envelope.requestId!=='prepare-5046258ad99bba288063ce88b7febd164ae41860d76111dfda31bbcb71228453'||envelope.targetThreadId!=='01a1c4b8-db07-7c71-8622-ba707280649b'||c?.body?.operationId!=='first-main-c79ff3b342d163f386213a4f8237cb8a309fbeb3f297fcd2c27bca322f73788c'||c.body.threadId!==envelope.targetThreadId||c.url!=='http://127.0.0.1:4325/api/projects/4097515c-3aca-4862-b3d5-45cd7a7c2ddf/current-session/complete')throw Error('原身份或回写对象不匹配，停止');
const outputName=process.argv[2]??'source-main-original-completion.json';
if(!/^source-main-original-completion(?:-\d+)?\.json$/.test(outputName))throw Error('需要限定的新补存证据文件名');
const out=new URL('./'+outputName,import.meta.url);
try{await readFile(out);throw Error('已有本次补存证据，仅核对原结果');}catch(e){if(e.code!=='ENOENT')throw e;}
const response=await fetch(c.url,{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:JSON.stringify(c.body)});
const redact=(key,value)=>/token|authorization|bearer|secret|credential/i.test(key)?'[凭据省略]':value;
const result={at:new Date().toISOString(),originalRequestId:envelope.requestId,operationId:c.body.operationId,status:response.status,value:await response.json()};
const safe=JSON.stringify(result,redact,2)+'\n';await writeFile(out,safe);console.log(safe);
