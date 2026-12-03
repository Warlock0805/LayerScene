import {readFile} from 'node:fs/promises';
import {canvasTarget} from './canvas-sources.mjs';

export const batchWorkbenchPanelUri='ui://layerscene/batch-workbench-v1.html';
export const batchWorkbenchPanelMetadata={ui:{resourceUri:batchWorkbenchPanelUri},'openai/ui':{entrypoints:[{type:'thread'}]}};
export const batchWorkbenchPanel={uri:batchWorkbenchPanelUri,name:'叠境批次工作台',mimeType:'text/html;profile=mcp-app'};
export const projectCanvasReusePanel={uri:'ui://layerscene/project-canvas-reuse-v1.html',name:'叠境工程界面复用确认',mimeType:'text/html;profile=mcp-app'};
const projectPanelMetadata={ui:{resourceUri:projectCanvasReusePanel.uri},'openai/ui':{entrypoints:[{type:'thread'}]}};

const uuid={type:'string',pattern:'^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$'};
const digest={type:'string',pattern:'^[a-f0-9]{64}$'};
const credential={requestId:uuid,authorization:digest};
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
const projectApp={ui:{resourceUri:projectCanvasReusePanel.uri,visibility:['app']}};
const tool=(name,description,inputSchema,meta)=>({name,description,inputSchema,
 annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true},...(meta?{_meta:meta}:{})});

const claim=schema({batchId:uuid,kind:{type:'string',enum:['sample','visuals','component-production']},approvalId:uuid,listEntryId:uuid,afterAdoptionId:uuid},
 ['batchId','kind','approvalId']);
const host=schema({batchId:uuid,...credential,stage:{type:'string',enum:['accepted','rejected','unknown']}},['batchId','requestId','authorization','stage']);
const receipt=schema({batchId:uuid,...credential,stage:{type:'string',enum:['started','completed','failed']},reason:{type:'string',maxLength:2000}},
 ['batchId','requestId','authorization','stage']);

const reuseRead=schema({batchId:uuid},['batchId']);
const projectReuseOpen=schema({batchId:uuid,reuseId:uuid,canvasUrl:{type:'string'}},['canvasUrl']);
const projectReuseTarget=schema({batchId:uuid,projectId:uuid,pageId:uuid,reuseId:uuid},['batchId','projectId','pageId']);
const reuseTarget=schema({batchId:uuid,listEntryId:uuid},['batchId','listEntryId']);
const reuseAsset=schema({componentId:{type:'string',pattern:'^C[0-9]{2,3}$'},artifactId:digest,sha256:digest},
 ['componentId','artifactId','sha256']);
const reusePrepare=schema({...reuseTarget.properties,assets:{type:'array',minItems:1,maxItems:200,items:reuseAsset}},
 [...reuseTarget.required,'assets']);

function executionBridge(definition,action){
 return [definition,async (_origin,args,api)=>{
  validate(args,definition.inputSchema);
  const {batchId,...body}=args;
  return api(`/api/batch-workbench/${batchId}/chat-execution/${action}`,body);
 }];
}

const executionTools=[
 [tool('layerscene_claim_batch_execution','从工作台确认领取一次任务。',claim,app),'claim'],
 [tool('layerscene_note_batch_execution','登记同一工作台任务的实际宿主结果。',host,app),'host'],
 [tool('layerscene_return_batch_execution','仅沿当前聊天收到的原工作台请求登记开始、实际完成或具体失败。',receipt),'receipt']
].map(([definition,action])=>executionBridge(definition,action));

async function readReuse(_origin,args,api){
 validate(args,reuseRead);
 const {pages}=await api(`/api/batch-workbench/${args.batchId}/production`);
 return {pages:pages.map(({name,listEntryId,members,execution,request})=>({
  name,listEntryId,execution,reused:request?.reused?.length??0,
  assets:members.filter(member=>member.reusable).map(member=>{
   const asset=member.adopted??member.artifacts.find(asset=>asset.kind==='qualified'&&!member.decisions.some(decision=>
    decision.artifactId===asset.id&&decision.verdict==='reject'));
   return {componentId:member.id,name:member.name,artifactId:asset.id,sha256:asset.sha256};
  })
 })).filter(page=>page.assets.length||page.execution)};
}

async function readProjectReuse(_origin,args,api){
 validate(args,projectReuseTarget);
 const {batchId,...target}=args;
 return api(`/api/batch-workbench/${batchId}/project-canvas-reuse?`+new URLSearchParams(target));
}

async function openProjectReuse(origin,args,api){
 validate(args,projectReuseOpen);
 const {url,projectId,pageId}=canvasTarget(origin,args.canvasUrl);
 if(url.searchParams.has('canvasPreview')||!projectId||!pageId)throw new Error('请先在右侧叠境画布确定原工程界面。');
 let projectReuse;
 if(args.batchId)projectReuse=await readProjectReuse(origin,{batchId:args.batchId,projectId,pageId,...(args.reuseId?{reuseId:args.reuseId}:{})},api);
 else{
  const {records}=await api('/api/canvas/project-reuse?'+new URLSearchParams({projectId,pageId}));
  const matching=args.reuseId?records.filter(value=>value.reuseId===args.reuseId):records;
  if(matching.length!==1)throw new Error(matching.length?'当前界面有多条登记，请在画布选择要打开的范围。':'当前界面暂无已登记的复用范围。');
  [projectReuse]=matching;
 }
 return {url:url.href,projectReuse};
}

async function confirmProjectReuse(_origin,args,api){
 validate(args,projectReuseTarget);
 const {batchId,...target}=args;
 return api(`/api/batch-workbench/${batchId}/project-canvas-reuse/confirm`,target);
}

async function prepareReuse(_origin,{batchId,listEntryId,assets,...extra},api){
 validate({batchId,listEntryId,...extra},reuseTarget);
 if(!Array.isArray(assets)||!assets.length||assets.length>200)throw new Error('请勾选要复用的审核 PNG。');
 for(const asset of assets)validate(asset,reuseAsset);
 const base=`/api/batch-workbench/${batchId}`;
 const {entries}=await api(base+'/resume');
 const entry=entries.find(entry=>entry.id===listEntryId&&entry.current&&entry.status==='confirmed');
 if(!entry)throw new Error('请核对当前图版与组件清单。');
 const {entries:updated}=await api(base+'/resume',{action:'confirm-review',entryId:listEntryId,
  sha256:entry.artifact.sha256,sourceSha256:entry.basis.sha256,reviewVersion:entry.review.version,
  componentIds:assets.map(asset=>asset.componentId),expectedAssets:assets,intent:'reuse',callLimit:0});
 const approvalId=updated.find(entry=>entry.id===listEntryId).review.approval.id;
 return api(base+'/production/dispatch',{listEntryId,approvalId});
}

export const batchWorkbenchExecutionTools=[...executionTools,
 [{...tool('layerscene_open_project_canvas_reuse','从当前工程画布打开已登记的单页复用确认和原请求回执。',projectReuseOpen,projectPanelMetadata),
  title:'打开工程界面复用确认',annotations:{readOnlyHint:true}},openProjectReuse],
 [{...tool('layerscene_read_project_canvas_reuse','读取工程原界面的已登记复用范围与原请求回执。',projectReuseTarget,projectApp),
  annotations:{readOnlyHint:true}},readProjectReuse],
 [tool('layerscene_confirm_project_canvas_reuse','确认工程原界面这一条已登记复用范围，调用额度为 0。',projectReuseTarget,projectApp),confirmProjectReuse],
 executionBridge(tool('layerscene_note_project_canvas_reuse','登记工程界面复用请求的实际宿主结果。',host,projectApp),'host'),
 [{...tool('layerscene_read_native_batch_reuse','读取当前批次已审核的 PNG 和原生回执。',reuseRead,app),
  annotations:{readOnlyHint:true}},readReuse],
 [tool('layerscene_prepare_native_batch_reuse','确认复用所选审核 PNG，调用额度为 0。',reusePrepare,app),prepareReuse]
];

export async function readBatchWorkbenchPanel(origin){
 const html=await readFile(new URL('./batch-workbench-panel.html',import.meta.url),'utf8');
 return {...batchWorkbenchPanel,text:html.replace('/* 本机编辑器地址 */ null',()=>JSON.stringify(origin.origin)),
  _meta:{ui:{csp:{frameDomains:[origin.origin]}}}};
}
