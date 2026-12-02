import {relative} from 'node:path';
import {ensureCanvasEditor} from './editor-launch.mjs';

const uuid='^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
const id={type:'string',pattern:uuid};
const file={type:'string',description:'用户明确指定的本机绝对路径'};
const sha={type:'string',pattern:'^[0-9a-f]{64}$'};
const componentId={type:'string',pattern:'^C[0-9]{2,3}$'};
const bbox={type:'array',minItems:4,maxItems:4,items:{type:'integer',minimum:0},description:'所依据图版原始像素坐标 [左、上、右、下]'};
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const inputSchema={type:'object',properties:{
 action:{enum:['register','confirm']},
 kind:{enum:['visual','list'],description:'登记效果图或五列组件清单'},
 itemId:id,
 filePath:file,
 basisId:{anyOf:[id,{type:'null'}],description:'所选清单依据图的登记版本 ID。选用原图时传 null'},
 entryId:id,
 sha256:sha,
 sourceSha256:sha,
 componentIds:{type:'array',uniqueItems:true,maxItems:200,items:componentId},
 observations:{type:'array',maxItems:200,items:object({componentId,referenceBBox:bbox,evidence:{type:'string'},
  observationMethod:{const:'actual-image-review'},status:{const:'observed'}}),
  description:'登记清单时传入真实图版的已核对位置，使用 sha256 和 sourceSha256 锁定两份原件'},
 ordinaryTexts:{type:'array',maxItems:200,items:object({content:{type:'string'},
  classification:{enum:['fixed','variable','uncertain']},purpose:{type:'string'},referenceBBox:bbox,evidence:{type:'string'},
  style:object({appearance:{type:'string'},fontFamily:{type:'string'},fontSize:{type:'number'},color:{type:'string'},
   textAlign:{enum:['left','center','right']},fontWeight:{type:'integer'}},['appearance']),z:{type:'integer'}},
  ['content','classification','purpose','referenceBBox','evidence'])},
 evidence:{anyOf:[
  {type:'string',description:'用户明确确认所选效果图版本或清单成员的实际依据'},
  {type:'object',properties:{kind:{const:'project'},recordPath:file,pageId:id,candidateId:id},
   required:['kind','recordPath','pageId','candidateId'],additionalProperties:false},
  {type:'object',properties:{kind:{const:'restyle'},recordPath:file,stem:{type:'string'},materialsRoot:file},
   required:['kind','recordPath','stem','materialsRoot'],additionalProperties:false},
  {type:'object',properties:{outputDirectory:file,confirmationPath:file,materialsRoot:file},
   required:['outputDirectory'],additionalProperties:false}
 ]}
},required:['action'],additionalProperties:false};

export const batchResumeTool={
 name:'layerscene_batch_resume',title:'接续已有定稿或组件清单',
 description:'在已保存的批次登记可读取的效果图或原 skill 的五列组件清单，可随清单登记实际图版的组件位置及独立文字观察。在工作台核对依据与范围并打开对应阶段。明确取得用户确认时可登记具体版本及成员。省略 input 时打开已保存的接续工作。',
 inputSchema:{type:'object',properties:{batchId:id,input:inputSchema},required:['batchId'],additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function useBatchResume(origin,args,api){
 const {batchId,input}=args;
 if(typeof batchId!=='string'||!new RegExp(uuid).test(batchId)||Object.keys(args).some(key=>!['batchId','input'].includes(key))||
  input!==undefined&&(!input||typeof input!=='object'||Array.isArray(input)))
  throw new Error('请提供已保存的批次及明确的接续目标。');
 await ensureCanvasEditor(origin);
 const workflow=await api(`/api/batch-workbench/${batchId}/resume`,input,{},AbortSignal.timeout(45000));
 const url=new URL('/batch-workbench',origin);
 url.searchParams.set('batchId',batchId);
 const entryId=input?.action==='register'?workflow.entries.findLast(entry=>
  entry.itemId===input.itemId&&entry.kind===input.kind&&typeof input.filePath==='string'&&relative(entry.artifact.path,input.filePath)===''&&
  (input.kind==='visual'||(input.basisId??null)===entry.basisId))?.id:input?.entryId;
 if(entryId)url.searchParams.set('resumeEntryId',entryId);
 url.hash='batch-resume';
 return {url:url.href,workflow};
}
