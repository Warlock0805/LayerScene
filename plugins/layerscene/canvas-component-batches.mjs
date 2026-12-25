import {canvasTarget} from './canvas-sources.mjs';
import {componentObservationTool} from './component-observation.mjs';
import {componentProductionTool} from './component-production.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';
import {compactOption,checkCompact,compactCanvasBatch} from './component-production-summary.mjs';

const id={type:'string',pattern:'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$'};
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const selection=object({pageId:id,sourceVersionId:id,analysisTarget:componentObservationTool.inputSchema.properties.analysisTarget},['pageId']);
const target=componentProductionTool.inputSchema.properties.target;
export const batchComponentProductionTool={
 name:'layerscene_batch_component_production',
 description:'分析仅用 workflowSource，制作、审核、返修和续作仅用原批次的 productionSource，禁止读取个人 Skill。prepare 按系列顺序冻结图片版本、目标层和识别规则。使用单页观察 publish 原样传回各图 analysisTarget 作为 target，同名系列填写 seriesObservations。state 核对 seriesValidated 与逐图件数。用户一次整批确认并授权委派后，按每图一名全新上下文执行者处理授权范围，任务包引用同一完整整批确认回执。每次 alpha 使用全新执行者。按 state 的 productionWorkflow 和 productionRoot 初始化，再用 start 关联各图目录和原确认。state 查看批次，sync 按原请求核对进度。日常传 compact:true，items 中 id 等于 workItemId 的项目为独立任务。',
 inputSchema:object({
  action:{type:'string',enum:['prepare','state','start','sync']},
  compact:compactOption,
  canvasUrl:{type:'string',description:'已核对的右侧画布完整地址'},
  batchId:{...id,description:'prepare 使用本次新 UUID，后续沿用本次批次 UUID 或总览实际定位'},
  importOperationId:{...id,description:'工单 03 原导入操作 UUID。默认纳入原导入的全范围并使用各界面已选用的图版'},
  selections:{type:'array',minItems:1,maxItems:500,items:selection,description:'使用导入批次时，可明确指定其中各页的其他图版。已有界面无导入批次时，逐页列出全部用户所选成员'},
  items:{type:'array',minItems:1,maxItems:500,items:object({memberId:id,target,
   outputDirectory:{type:'string',description:'在同一原确认后由 skill 初始化的图级切图目录的本机绝对路径'}}),
   description:'明确列出同一次原技能确认内的实际制作成员，target 取相同 workItem 的 productionTarget'},
  memberId:{...id,description:'sync 时可仅核对一个已经在本批登记的成员'},
 },['action','canvasUrl']),
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function useBatchComponentProduction(origin,args,api){
 const {action,canvasUrl,batchId,compact,...input}=args;
 checkCompact(compact);
 const rules={prepare:['importOperationId','selections'],state:[],start:['items'],sync:['memberId']};
 if(!Object.hasOwn(rules,action)||Object.keys(input).some(key=>!rules[action].includes(key)))
  throw new Error('请提供明确的组件批次操作和对应参数。');
 const {url,projectId}=canvasTarget(origin,canvasUrl);
 const idFromAddress=url.searchParams.get('canvasComponentBatch')??url.searchParams.get('canvasComponentBatchFrom');
 const actualBatchId=batchId??idFromAddress;
 if(!projectId||!actualBatchId||!new RegExp(id.pattern).test(actualBatchId)||url.searchParams.has('canvasPreview')||action==='prepare'&&!batchId)
  throw new Error('请定位原工程和明确的组件批次。准备新批次时应提供新的批次 UUID。');
 if(action==='prepare')input.importOperationId??=url.searchParams.get('canvasBatch')??undefined;
 const fields={projectId,batchId:actualBatchId};
 if(action==='prepare')input.chatAnalysis=true;
 const base='/api/canvas/component-batches/'+action;
 await ensureCanvasEditor(origin);
 const signal=AbortSignal.timeout(120000);
 const result=action==='state'?await api(base+'?'+new URLSearchParams(fields),undefined,{},signal):
  await api(base,{...input,...fields},{},signal);
 for(const key of ['canvasBatch','canvasRestyleBatch','canvasComponentBatchFrom'])url.searchParams.delete(key);
 url.searchParams.set('canvasComponentBatch',actualBatchId);
 return {...(compact?compactCanvasBatch(result):result),url:url.href};
}
