import {writeFile} from 'node:fs/promises';
const origin='http://127.0.0.1:4325',projectId='82304035-e1f4-4d1d-9503-f25d275c85c3';
const html=await(await fetch(origin)).text(),token=html.match(/name="editor-token" content="([^"]+)"/)[1];
async function api(suffix,body){const r=await fetch(origin+'/api/projects/'+projectId+'/manual-binding'+suffix,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Token':token},...(body===undefined?{}:{body:JSON.stringify(body)})});const v=await r.json();if(!r.ok)throw Error(r.status+' '+JSON.stringify(v));return v;}
const before=await api('');
if(before.bound||before.operation?.resultReceived)throw Error('原连接已有结果，停止重建，先核对原状态');
if(before.operation?.id!=='6e56cad6-139e-4d62-9c32-5f111d8538ad'||before.operation?.expired!==true)throw Error('原连接状态与本次到期恢复不符');
await api('/cancel',{});
const next=await api('/begin',{confirmed:true,role:'planning'}),o=next.operation;
if(!o||o.projectId!==projectId||o.expired)throw Error('新连接单尚未准备');
const record={at:new Date().toISOString(),projectId,operationId:o.id,digest:o.digest,state:o.state,expiresAt:o.expiresAt,orderPath:'C:/Users/Administrator/AppData/Local/LayerScene/.connection-orders/'+o.id+'.json',deliverySource:'开发主代理按用户明确批准，经既有正式队列发送；不是人类亲手输入',replacesExpiredOperationId:before.operation.id};
await writeFile('E:/LayerScene/.scratch/workflow-reliability/execution/zero-current-connection.json',JSON.stringify(record,null,2)+'\n');
console.log(JSON.stringify(record,null,2));
