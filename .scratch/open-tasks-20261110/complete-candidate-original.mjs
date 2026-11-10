import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const order=JSON.parse(await readFile('C:/Users/Administrator/AppData/Local/LayerScene/.connection-orders/1e7739f1-b6e3-4f95-acb0-463a10e4dde2.json','utf8'));
const digest='520af5dd1a6f09fdb4623e3dbbf92772034ff7bc487f644fe0937128c6e00e19';
if(order.id!=='1e7739f1-b6e3-4f95-acb0-463a10e4dde2'||order.digest!==digest||createHash('sha256').update(JSON.stringify(order.summary)).digest('hex')!==digest||Date.now()>=order.expiresAt)throw Error('原单身份或摘要、窗口不符');
const returned=order.returns?.find(r=>r.result?.proof?.threadId==='01a1c4c5-8897-7e72-88d6-7a0f28e1bea6'&&r.result?.proof?.projectId==='ed5dcd3b-4390-4d60-969f-cdf5b98e8743');
if(!returned||returned.digest!==createHash('sha256').update(JSON.stringify(returned.result)).digest('hex'))throw Error('未找到同一原已保全返回');
const output=new URL('./candidate-original-completion.json',import.meta.url);try{await readFile(output);throw Error('已有补存结果，只核对原操作');}catch(e){if(e.code!=='ENOENT')throw e;}
if(order.callbackUrl!=='http://127.0.0.1:4325/api/manual-binding/'+order.id+'/result')throw Error('原回写地址不符');
const response=await fetch(order.callbackUrl,{method:'POST',headers:{Authorization:'Bearer '+order.callbackToken,'Content-Type':'application/json'},body:JSON.stringify(returned.result)});
const value=await response.json();if(value.project)value.project={id:value.project.id,revision:value.project.revision};
const result={at:new Date().toISOString(),originalReturnDigest:returned.digest,status:response.status,value};
await writeFile(output,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
