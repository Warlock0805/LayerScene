import {compactOption,checkCompact,compactWorkbench} from './component-production-summary.mjs';

const uuid={type:'string',pattern:'^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$'};
const digest={type:'string',pattern:'^[a-f0-9]{64}$'};
const binding=['taskId','packageSha256'];
const execution=['listEntryId','approvalId',...binding,'arguments'];
const actionFields={read:['listEntryId'],claim:['listEntryId','approvalId','requestId','authorization'],sync:['listEntryId','approvalId'],
 handoff:['listEntryId','approvalId','requestId','authorization'],progress:['listEntryId','approvalId'],usage:['listEntryId','approvalId'],
 initialize:['listEntryId','approvalId',...binding,'specs'],advance:execution,resume:execution,
 'defer-infrastructure':execution,accept:execution,commit:execution,reject:execution};

export const batchWorkbenchComponentAssetsTool={
 name:'layerscene_batch_component_assets',title:'接续组件制作与 PNG 审核',
 description:'复用通过 claim 回接原审核 PNG，额度为 0。制作须用户确认并授权委派，handoff 取得任务包，按返回命令 assign，每图一名全新上下文执行者连续处理全图授权成员，只传包路径、摘要、taskId 和必要操作。图片执行者用任务包命令 take，后续写入仅用该命令，核对 workflowSource 后仅按 take 返回的内置规则执行，禁止读取个人 Skill。日常传 compact:true，initialize 按实际观察初始化一次，保存链路就绪后才 advance，仅 generate 边界授权一次冻结请求。每次 alpha 使用全新执行者。保全完整返回到任务指定的 returns，原 attempt accept，真实审核后 commit 或 reject。进度自动回接，按需 progress、usage 查看摘要或消耗，read、sync 取完整详情。五次策略下，工具结束且连接、断流或服务异常时用 defer-infrastructure 登记，连续 5 次暂停。reconcile 只恢复原调用，resume 须确认旧执行者已结束。',
 inputSchema:{type:'object',required:['action','batchId'],additionalProperties:false,properties:{
  action:{type:'string',enum:Object.keys(actionFields)},batchId:uuid,listEntryId:uuid,approvalId:uuid,requestId:uuid,authorization:digest,
  compact:compactOption,taskId:digest,packageSha256:digest,
  specs:{type:'array',description:'逐件实际观察的视觉规格及透明组件的回退选色',items:{
   type:'object',required:['componentId','effectsKind','visualSpec'],additionalProperties:false,properties:{
    componentId:{type:'string',pattern:'^C[0-9]{2,3}$'},location:{type:'string'},effectsKind:{type:'string',enum:['none','present']},
    visualSpec:{type:'object',required:['subject','geometry','appearance','details','exclusions','completion','effects'],additionalProperties:false,
     properties:Object.fromEntries(['subject','geometry','appearance','details','exclusions','completion','effects'].map(key=>[key,{type:'string'}]))},
    fallback:{type:'object',required:['background','reason'],additionalProperties:false,
     properties:{background:{type:'string',enum:['black','white']},reason:{type:'string'}}}
   }}},
  arguments:{type:'object',description:'原 skill 事务参数。advance 可选 retry_check，resume 可选 circuit_reset_reason。defer-infrastructure 提交 component_id、phase、attempt_id、kind（connection_error、stream_error 或 service_error）、observed_error（工具原始错误）。accept 提交 component_id（工作台清单编号）、phase、attempt_id、result_json_path、expected_result_fingerprint、expected_image_sha256、forwarded。commit 提交相同身份和 review_note，reject 提交相同身份、candidate_sha256、reason、review。'}
 }},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function useBatchWorkbenchComponentAssets(_origin,args,api){
 const {action,batchId,compact,...input}=args;
 checkCompact(compact);
 const fields=actionFields[action],isId=value=>typeof value==='string'&&new RegExp(uuid.pattern).test(value);
 if(!Object.hasOwn(actionFields,action)||!isId(batchId)||Object.keys(input).some(field=>!fields.includes(field))||
  input.listEntryId!==undefined&&!isId(input.listEntryId)||
  binding.some(key=>key in input)&&!binding.every(key=>typeof input[key]==='string'&&new RegExp(digest.pattern).test(input[key]))||
  (input.requestId!==undefined||input.authorization!==undefined)&&(!isId(input.requestId)||!new RegExp(digest.pattern).test(input.authorization))||
  !['read','sync'].includes(action)&&(!isId(input.listEntryId)||!isId(input.approvalId)))
  throw new Error('请沿用右侧已保存批次、权威清单和制作确认。');
 const base=`/api/batch-workbench/${batchId}/production`;
 const signal=AbortSignal.timeout(60000);
 if(action==='progress'||action==='usage')return api(`${base}/${action}?${new URLSearchParams(input)}`,undefined,{},signal);
 const result=action==='read'?await api(input.listEntryId?`${base}?listEntryId=${input.listEntryId}`:base,undefined,{},signal):
  await api(`${base}/${action}`,input,{},signal);
 return compact&&action!=='handoff'?compactWorkbench(result):result;
}
