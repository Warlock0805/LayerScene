import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const prep=JSON.parse(await readFile(new URL('./representative-preparation.json',import.meta.url))),order=prep.prepared.draft.preparation.operation.operation;
const orderPath=join(process.env.LOCALAPPDATA,'LayerScene','.connection-orders',order.id+'.json');
const message=`本次为LayerScene已确认任务的真实连接验收，仅初始化当前已有界面设计聊天。操作标识 ${order.id}，冻结摘要 ${order.digest}。读取本机连接单 ${orderPath}，以实际原生接收消息及项目归属核对当前聊天身份；不用模型自报替代核验。核对连接单summary的SHA-256(UTF-8 JSON.stringify(summary))与上述摘要完全一致、未过期且projectId为 ${prep.projectId}。服务现有本机只读身份适配器支持proof选择器为{threadId:"01a1af6f-c5f7-73b2-938b-63f8967e3b8b",projectId:"ab321b9f-c672-447a-87b3-13efdb30a346"}，选择器本身不是证明，服务会核验本次userMessage和原生元数据。向连接单callbackUrl认证POST，Authorization仅取单内callbackToken，正文{projectId:连接单projectId,operationId:连接单id,digest:连接单digest,proof:上述选择器}。使用functions.exec→exec_command执行单次读单和回环回写；Windows需require_escalated。不要展示凭据，不写工程、不生成图片、不创建或联系其他聊天。后续正式任务由服务另行投递；本消息图片调用上限0。`;
const result=spawnSync('C:/Users/Administrator/AppData/Local/OpenAI/Codex/bin/896a0166b774037a/codex.exe',['queue','--thread','01a1af6f-c5f7-73b2-938b-63f8967e3b8b','--message',message],{encoding:'utf8',windowsHide:true});
await writeFile(new URL('./initial-binding-queue.json',import.meta.url),JSON.stringify({orderId:order.id,digest:order.digest,targetThreadId:'01a1af6f-c5f7-73b2-938b-63f8967e3b8b',exitCode:result.status,stdout:result.stdout,stderr:result.stderr,at:new Date().toISOString()},null,2));
console.log(result.stdout);if(result.status)process.exit(result.status??1);
