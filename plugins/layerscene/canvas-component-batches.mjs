import {canvasTarget} from './canvas-sources.mjs';
import {componentProductionTool} from './component-production.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';

const id={type:'string',pattern:'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$'};
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const selection=object({pageId:id,sourceVersionId:id},['pageId']);
const target=componentProductionTool.inputSchema.properties.target;
export const batchComponentProductionTool={
 name:'layerscene_batch_component_production',
 description:'通过原 black-white-pair-ui-assets 整批分析和制作。prepare 冻结导入批次或明确界面的图片版本，使用原单页观察接口登记各图清单。原 skill 完成整批确认并初始化后，start 关联各图目录与一次确认。state 查看原批次，sync 按原请求核对进度，返回可在右侧打开的总览地址。',
 inputSchema:object({
  action:{type:'string',enum:['prepare','state','start','sync']},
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
 const {action,canvasUrl,batchId,...input}=args;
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
 const base='/api/canvas/component-batches/'+action;
 await ensureCanvasEditor(origin);
 const signal=AbortSignal.timeout(120000);
 const result=action==='state'?await api(base+'?'+new URLSearchParams(fields),undefined,{},signal):
  await api(base,{...input,...fields},{},signal);
 for(const key of ['canvasBatch','canvasRestyleBatch','canvasComponentBatchFrom'])url.searchParams.delete(key);
 url.searchParams.set('canvasComponentBatch',actualBatchId);
 return {...result,url:url.href};
}
