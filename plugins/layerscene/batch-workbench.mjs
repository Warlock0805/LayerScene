import {ensureCanvasEditor} from './editor-launch.mjs';

const uuid='^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
const isId=new RegExp(uuid);
const pathProperty={type:'string',description:'用户明确指定的本机绝对路径'};
const businessState={type:'string',minLength:1,maxLength:120,description:'用户已明确指定的业务状态'};

export const batchWorkbenchTool={
 name:'layerscene_batch_workbench',title:'打开批次工作台',
 description:'在当前 Codex 聊天旁打开界面创作批次工作台。传入本机素材可以保存为新批次，传 batchId 可重开已保存批次。',
 inputSchema:{type:'object',properties:{
  batchId:{type:'string',pattern:uuid,description:'已保存批次的标识'},
  operationId:{type:'string',pattern:uuid,description:'一次新建操作的稳定 UUID，重试沿用'},
  files:{type:'array',minItems:1,maxItems:500,items:{type:'object',properties:{filePath:pathProperty,businessState},required:['filePath'],additionalProperties:false}},
  attachments:{type:'array',minItems:1,maxItems:500,items:{type:'object',properties:{
   filePath:{type:'string',description:'宿主已提供且本机可读取的聊天附件原件绝对路径'},
   fileName:{type:'string',description:'宿主提供的可核对原始名称'},businessState
  },required:['filePath'],additionalProperties:false}},
  materialsDirectory:{...pathProperty,description:'用户已经核对并确认的聊天附件原件保存目录'},
  directory:{...pathProperty,description:'用户明确选择的本机素材目录'},
  recursive:{type:'boolean',description:'用户明确包含素材目录的子目录时传 true'},
  directoryStates:{type:'array',items:{type:'object',properties:{
   relativePath:{type:'string',description:'使用 / 分隔的素材目录相对路径'},businessState
  },required:['relativePath','businessState'],additionalProperties:false}},
  workingDirectory:pathProperty
 },additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function useBatchWorkbench(origin,args,api){
 const {batchId,...input}=args;
 if(Object.keys(args).some(key=>!Object.hasOwn(batchWorkbenchTool.inputSchema.properties,key))||
  batchId!==undefined&&(!isId.test(batchId)||Object.keys(input).length))throw new Error('请明确打开原批次，或选择素材建立新批次。');
 await ensureCanvasEditor(origin);
 const url=new URL('/batch-workbench',origin),signal=AbortSignal.timeout(45000);
 const batch=batchId?await api(`/api/batch-workbench/${batchId}`,undefined,{},signal):Object.keys(input).length?
  await api('/api/batch-workbench',input,{},signal):null;
 if(batch)url.searchParams.set('batchId',batch.id);
 return batch?{url:url.href,batch}:{url:url.href};
}
