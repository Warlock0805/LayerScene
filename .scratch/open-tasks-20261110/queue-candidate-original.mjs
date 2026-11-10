import {readFile,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
const output=new URL('./candidate-original-identity-delivery.json',import.meta.url);
try{await readFile(output);throw Error('原投递已有记录，停止重复发送');}catch(e){if(e.code!=='ENOENT')throw e;}
const ledgerFile=new URL('./zero-image-authorization.json',import.meta.url),ledger=JSON.parse((await readFile(ledgerFile,'utf8')).replace(/^\uFEFF/,''));
if(ledger.used.identityDeliveries!==2||ledger.used.newMainChats!==2||ledger.limits.imageCalls!==0)throw Error('原预算状态不符，停止');
ledger.used.identityDeliveries=3;ledger.events.push({at:new Date().toISOString(),action:'同一候选原连接单第3次身份接收准备',status:'reserved',operationId:'1e7739f1-b6e3-4f95-acb0-463a10e4dde2'});await writeFile(ledgerFile,JSON.stringify(ledger,null,2)+'\n');
await writeFile(output,JSON.stringify({state:'submitting',at:new Date().toISOString(),threadId:'01a1c4c5-8897-7e72-88d6-7a0f28e1bea6'})+'\n',{flag:'wx'});
const message=await readFile(new URL('./candidate-original-identity-message.txt',import.meta.url),'utf8');
const result=await new Promise(resolve=>{const child=spawn('codex',['queue','--thread','01a1c4c5-8897-7e72-88d6-7a0f28e1bea6','--message',message],{windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']});let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);child.once('error',e=>resolve({state:'not-started',error:e.message}));child.once('close',code=>resolve({state:code===0?'accepted':'unknown',code,stdout:out.slice(-1000),stderr:err.slice(-1000)}));});
await writeFile(output,JSON.stringify({at:new Date().toISOString(),...result},null,2)+'\n');console.log(JSON.stringify(result));
