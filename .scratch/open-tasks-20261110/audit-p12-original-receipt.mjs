import {DatabaseSync} from 'node:sqlite';
import {readFile,writeFile} from 'node:fs/promises';
const base='.scratch/open-tasks-20261110/',threadId='01a1c63d-c6a1-7850-b0cf-522ef7f6f8ac',operationId='ff746704-ec2d-4773-b569-54b2f4988f0d',digest='0b23a4e08ff3a5137facd2e23666c400d000886181e0f64ad0e5a352302caceb';
const db=new DatabaseSync('C:/Users/Administrator/.codex/thread_history_1.sqlite',{readOnly:true});
let rows;
try{rows=db.prepare("SELECT item_id,turn_id,created_at_ms,item_type,item_json FROM thread_items WHERE thread_id=? AND item_type IN ('userMessage','functionCallOutput') AND created_at_ms>=? AND created_at_ms<=? AND instr(item_json,?)>0 AND instr(item_json,?)>0 ORDER BY rollout_ordinal DESC LIMIT 8").all(threadId,1794326584316,1794328384316,operationId,digest).map(row=>{const item=JSON.parse(row.item_json);return {itemId:row.item_id,turnId:row.turn_id,receivedAt:row.created_at_ms,eventType:row.item_type,namespace:item.namespace??null,tool:item.name??null,containsOriginalOperation:true,containsOriginalDigest:true};});}finally{db.close();}
const ledgerPath=base+'p12-authorization.json',ledger=JSON.parse((await readFile(ledgerPath,'utf8')).replace(/^\uFEFF/,''));
if(ledger.used.identityDeliveries!==2||ledger.used.textCandidateRequests!==0||ledger.used.diagnosticDeliveries!==0)throw Error('现场计数变化，停止写入旧结论');
if(!ledger.events.some(event=>event.action==='候选原回写身份被拒绝'))ledger.events.push({at:new Date().toISOString(),action:'候选原回写身份被拒绝',operationId,threadId,httpStatus:403,state:'identity-rejected',newIdentitySent:false,diagnosticSent:false,businessSent:false});
await writeFile(ledgerPath,JSON.stringify(ledger,null,2)+'\n');
const result={at:new Date().toISOString(),threadId,operationId,digest,query:'限定同一原操作的只读原生接收事件元数据；不输出聊天正文或凭据',events:rows,manualVerificationContract:'仅接受原生userMessage；functionCallOutput仅在挑战冻结expectedSenderThreadId时适用',originalOrderHasExpectedSender:false,publicResult:'p12-change-order-original-result-04.json',httpStatus:403,qualification:'真实宿主接收形态与原手动协议不匹配，未通过身份；没有修改信任契约或追加核验'};
await writeFile(base+'p12-native-receipt-audit.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
