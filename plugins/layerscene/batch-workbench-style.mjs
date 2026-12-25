const idPattern='^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
const id=new RegExp(idPattern),idField={type:'string',pattern:idPattern};
const path={type:'string',description:'实际可读取的本机绝对路径'};
const actions={read:[],begin:['explorationId','operationId','promptPath','scope'],return:['explorationId','operationId','resultPath','handle','failure'],
 sync:['explorationId','manifestPath','stem','mode']};

export const batchWorkbenchStyleTool={
 name:'layerscene_batch_style',title:'接续已确认的样图探索',
 description:'读取工作台明确确认的样图和额度。只按绑定的内置换风格规则执行，禁止按名称查找个人 Skill。文字探索使用 begin 登记真实提示词并取得单次提交许可，随后用 return 回接原结果。有参考的本次试做在原清单首个调用前用 sync 绑定，再沿同一原清单接续。已有结果也可用 sync 核对原清单。采用与授权由工作台中的用户确认。',
 inputSchema:{type:'object',properties:{
  action:{type:'string',enum:Object.keys(actions)},batchId:idField,explorationId:idField,operationId:idField,
  promptPath:{...path,description:'文字探索的原 UTF-8 提示词文件'},scope:{type:'string',maxLength:4000},
  resultPath:{...path,description:'同一次调用实际返回的 PNG 原文件'},handle:{type:'string',description:'工具实际给出的句柄',maxLength:500},
  failure:{type:'string',description:'经核实的实际工具失败。等待返回时沿原标识核对。',maxLength:2000},
  manifestPath:path,stem:{type:'string',maxLength:300},mode:{type:'string',enum:['current','reuse']}
 },required:['action','batchId'],additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function useBatchWorkbenchStyle(origin,args,api){
 const {action,batchId,...input}=args;
 if(!Object.hasOwn(actions,action)||!id.test(batchId??'')||Object.keys(input).some(key=>!actions[action].includes(key)))
  throw new Error('请提供已保存批次与明确的样图操作。');
 const base=`/api/batch-workbench/${batchId}/style`;
 const {workingDirectory,current,reference,pendingReference,recommendation,dispatch}=await api(action==='read'?base:`${base}/${action}`,
  action==='read'?undefined:input,{},AbortSignal.timeout(45000));
 const url=new URL('/batch-workbench',origin);url.searchParams.set('batchId',batchId);
 return {url:url.href,batchId,workingDirectory,current,reference,pendingReference,recommendation,...(dispatch?{dispatch}:{})};
}
