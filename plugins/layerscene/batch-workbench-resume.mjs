import {relative} from 'node:path';
import {ensureCanvasEditor} from './editor-launch.mjs';

const uuid='^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
const id={type:'string',pattern:uuid};
const file={type:'string',description:'用户明确指定的本机绝对路径'};
const sha={type:'string',pattern:'^[0-9a-f]{64}$'};
const inputSchema={type:'object',properties:{
 action:{enum:['register','confirm']},
 kind:{enum:['visual','list'],description:'登记效果图或五列组件清单'},
 itemId:id,
 filePath:file,
 basisId:{anyOf:[id,{type:'null'}],description:'所选清单依据图的登记版本 ID。选用原图时传 null'},
 entryId:id,
 sha256:sha,
 sourceSha256:sha,
 componentIds:{type:'array',uniqueItems:true,maxItems:200,items:{type:'string',pattern:'^C[0-9]{2,3}$'}},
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
 description:'在已保存的批次登记可读取的旧效果图或五列组件清单，核对其依据与范围并打开对应阶段。明确取得用户确认时可登记具体版本及成员。省略 input 时打开已保存的接续工作。',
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
