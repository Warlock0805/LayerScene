const uuid={type:'string',pattern:'^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$'};
const callId={type:'string',pattern:'^[a-f0-9]{32}$'};
const path={type:'string',description:'可读取的本机绝对路径'};
const fields={
 read:[],bind:['referenceId','manifestPath','mode','targets'],
 select:['referenceId','operationId','itemIds','finishAtVisuals'],
 begin:['referenceId','selectionId','itemId','operationId','plan','inFlightCallIds','coordinatorLease'],
 recover:['runId','callId','resultPath','handle','resolution','note'],
 issue:['runId','callId','kind','defect','note'],
};

export const batchWorkbenchRestyleTool={
 name:'layerscene_batch_visuals',title:'接续已确认的余图换风格',
 description:'读取已锁定样图、授权余图及对应的内置换风格制作记录，禁止按名称读取个人 Skill。首次调用前用 bind 绑定唯一 schema-5 清单，已有成果用 mode=reuse 核对原记录。read 先处理原在途或未知调用，再处理已有候选。begin 由原清单分配调用 ID，只有 maySubmit=true 才允许按返回的编辑对象、内容、风格和底图实际提交一次 image_gen。仅持有同一 coordinatorLease 的协调者可传入亲自核实仍在执行的 inFlightCallIds 以开始独立页。立即用 recover 回接同一次原始返回。新审查和晋级仍使用原 skill 的命令，issue 登记确切疑点。正式采用、样图原样复用及共享关系在右侧由用户确认。',
 inputSchema:{type:'object',additionalProperties:false,required:['action','batchId'],properties:{
  action:{type:'string',enum:Object.keys(fields)},batchId:uuid,referenceId:uuid,selectionId:uuid,itemId:uuid,operationId:uuid,runId:uuid,
  manifestPath:path,mode:{type:'string',enum:['current','reuse']},
  targets:{type:'array',items:{type:'object',properties:{stem:{type:'string'},itemId:uuid},required:['stem','itemId'],additionalProperties:false}},
  itemIds:{type:'array',items:uuid},finishAtVisuals:{type:'boolean'},callId,inFlightCallIds:{type:'array',items:callId},coordinatorLease:uuid,
  plan:{type:'object',additionalProperties:false,required:['route','method','tool','edit_object','scope','base_compatibility'],properties:{
   route:{type:'string',enum:['first_redraw','family_extension','semantic_repair','geometric_fix']},
   method:{type:'string',enum:['full_screen_generate','full_canvas_edit']},tool:{type:'string'},edit_object:path,
   scope:{type:'string'},base_compatibility:{type:'string'},diagnosis:{type:'string'},substantive_change:{type:'string'}
  }},
  resultPath:path,handle:{type:'string'},resolution:{type:'string',enum:['failed','unrecoverable']},
  kind:{type:'string',enum:['specific','taste','authorization']},defect:{type:'string'},note:{type:'string'}
 }},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function useBatchWorkbenchRestyle(origin,args,api){
 const {action,batchId,...input}=args;
 if(!Object.hasOwn(fields,action)||!new RegExp(uuid.pattern).test(batchId??'')||Object.keys(input).some(key=>!fields[action].includes(key)))
  throw new Error('请提供已保存批次和确切的余图操作。');
 const base=`/api/batch-workbench/${batchId}/restyle`;
 const result=await api(action==='read'?base:`${base}/${action}`,action==='read'?undefined:input,{},AbortSignal.timeout(90000));
 const url=new URL('/batch-workbench',origin);
 url.searchParams.set('batchId',batchId);
 const target=input.itemId??result.recovery?.itemId;
 if(target)url.hash=`batch-restyle-${target}`;
 return {url:url.href,...result};
}
