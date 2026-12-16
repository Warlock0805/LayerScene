const uuid={type:'string',pattern:'^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$'};
const digest={type:'string',pattern:'^[a-f0-9]{64}$'};
const actionFields={read:['listEntryId'],claim:['listEntryId','approvalId','requestId','authorization'],sync:['listEntryId','approvalId'],
 initialize:['listEntryId','approvalId','specs'],advance:['listEntryId','approvalId','arguments'],resume:['listEntryId','approvalId','arguments'],
 'defer-infrastructure':['listEntryId','approvalId','arguments'],
 accept:['listEntryId','approvalId','arguments'],commit:['listEntryId','approvalId','arguments'],reject:['listEntryId','approvalId','arguments']};

export const batchWorkbenchComponentAssetsTool={
 name:'layerscene_batch_component_assets',title:'接续组件制作与 PNG 审核',
 description:'先 claim 领取右侧确认。scope.intent 为 reuse 时，claim 已回接冻结的审核 PNG，调用额度为 0，继续登记同一请求回执。制作确认按 black-white-pair-ui-assets 执行；read 或 sync 核对原结果及可复用正式件。initialize 使用实际观察的视觉规格初始化一次。保存链路和执行者就绪后才 advance；仅 generate 边界授权一次冻结的 image_gen 请求，alpha 由全新隔离执行者执行。收到真实返回后保全完整返回到原 inputDirectory/returns，以原 attempt accept。实际审核后 commit 或 reject，最后 sync 回接同一批次。五次异常策略下，工具结束且连接、断流或服务异常时用 defer-infrastructure 登记，保留原调用；连续 5 次异常暂停，否则继续 advance。reconcile 只恢复原调用，resume 须确认旧执行者已结束。',
 inputSchema:{type:'object',required:['action','batchId'],additionalProperties:false,properties:{
  action:{type:'string',enum:Object.keys(actionFields)},batchId:uuid,listEntryId:uuid,approvalId:uuid,requestId:uuid,authorization:digest,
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
 const {action,batchId,...input}=args;
 const fields=actionFields[action],isId=value=>typeof value==='string'&&new RegExp(uuid.pattern).test(value);
 if(!Object.hasOwn(actionFields,action)||!isId(batchId)||Object.keys(input).some(field=>!fields.includes(field))||
  input.listEntryId!==undefined&&!isId(input.listEntryId)||
  (input.requestId!==undefined||input.authorization!==undefined)&&(!isId(input.requestId)||!new RegExp(digest.pattern).test(input.authorization))||
  !['read','sync'].includes(action)&&(!isId(input.listEntryId)||!isId(input.approvalId)))
  throw new Error('请沿用右侧已保存批次、权威清单和制作确认。');
 const base=`/api/batch-workbench/${batchId}/production`;
 if(action==='read')return api(input.listEntryId?`${base}?listEntryId=${input.listEntryId}`:base,undefined,{},AbortSignal.timeout(60000));
 return api(`${base}/${action}`,input,{},AbortSignal.timeout(60000));
}
