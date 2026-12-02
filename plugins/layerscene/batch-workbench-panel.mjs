import {readFile} from 'node:fs/promises';

export const batchWorkbenchPanelUri='ui://layerscene/batch-workbench-v1.html';
export const batchWorkbenchPanelMetadata={ui:{resourceUri:batchWorkbenchPanelUri},'openai/ui':{entrypoints:[{type:'thread'}]}};
export const batchWorkbenchPanel={uri:batchWorkbenchPanelUri,name:'叠境批次工作台',mimeType:'text/html;profile=mcp-app'};

const uuid={type:'string',pattern:'^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$'};
const credential={requestId:uuid,authorization:{type:'string',pattern:'^[a-f0-9]{64}$'}};
const schema=(properties,required)=>({type:'object',properties,required,additionalProperties:false});

function validate(args,input){
 if(!args||Object.keys(args).some(key=>!Object.hasOwn(input.properties,key))||input.required.some(key=>!Object.hasOwn(args,key)))
  throw new Error('请传入原批次请求的准确参数。');
 for(const [key,{type,pattern,enum:choices}] of Object.entries(input.properties)){
  if(args[key]===undefined)continue;
  if(typeof args[key]!==type||pattern&&!new RegExp(pattern).test(args[key])||choices&&!choices.includes(args[key]))
   throw new Error('请核对原批次及实际回执。');
 }
}

const app={ui:{resourceUri:batchWorkbenchPanelUri,visibility:['app']}};
const tool=(name,description,inputSchema,meta)=>({name,description,inputSchema,
 annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true},...(meta?{_meta:meta}:{})});

const claim=schema({batchId:uuid,kind:{type:'string',enum:['sample','visuals','component-production']},approvalId:uuid,listEntryId:uuid,afterAdoptionId:uuid},
 ['batchId','kind','approvalId']);
const host=schema({batchId:uuid,...credential,stage:{type:'string',enum:['accepted','rejected','unknown']}},['batchId','requestId','authorization','stage']);
const receipt=schema({batchId:uuid,...credential,stage:{type:'string',enum:['started','completed','failed']},reason:{type:'string',maxLength:2000}},
 ['batchId','requestId','authorization','stage']);

export const batchWorkbenchExecutionTools=[
 [tool('layerscene_claim_batch_execution','从工作台确认领取一次任务。',claim,app),'claim'],
 [tool('layerscene_note_batch_execution','登记同一工作台任务的实际宿主结果。',host,app),'host'],
 [tool('layerscene_return_batch_execution','仅沿当前聊天收到的原工作台请求登记开始、实际完成或具体失败。',receipt),'receipt']
].map(([definition,action])=>[definition,async (_origin,args,api)=>{
 validate(args,definition.inputSchema);
 const {batchId,...body}=args;
 return api(`/api/batch-workbench/${batchId}/chat-execution/${action}`,body);
}]);

export async function readBatchWorkbenchPanel(origin){
 const html=await readFile(new URL('./batch-workbench-panel.html',import.meta.url),'utf8');
 return {...batchWorkbenchPanel,text:html.replace('/* 本机编辑器地址 */ null',()=>JSON.stringify(origin.origin)),
  _meta:{ui:{csp:{frameDomains:[origin.origin]}}}};
}
