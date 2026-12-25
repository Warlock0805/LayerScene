import {randomUUID} from 'node:crypto';
import {canvasTarget} from './canvas-sources.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';

const properties={
 action:{type:'string',enum:['start','sync'],description:'start 在原 skill 首次 begin 前登记，sync 核对原批次状态和文件。'},
 canvasUrl:{type:'string',description:'已核对的右侧画布地址，界面交付 start 必须提供。sync 沿原目标回接，当前地址用于打开总览。'},
 workflowFingerprint:{type:'string',description:'start 使用随附换风格工作流核对的总指纹。'},
 manifestPath:{type:'string',description:'原 change-ui-style schema-5 图片制作清单的绝对路径。'},
 instructions:{type:'string',description:'已经确认的本轮实际换风格要求。'},
 delivery:{type:'string',enum:['file','page'],description:'默认 file。明确要求工程界面候选时传 page，先导入或核对目标界面。'},
 importOperationId:{type:'string',description:'界面交付时，已明确确认的原图导入 operationId，按原图摘要核对每个界面。'},
 targets:{type:'array',minItems:1,maxItems:500,description:'界面交付时，也可逐图指定已明确确认的目标界面和源图版本。',
  items:{type:'object',properties:{stem:{type:'string'},pageId:{type:'string'},sourceVersionId:{type:'string'}},required:['stem','pageId'],additionalProperties:false}},
 batchId:{type:'string',description:'start 返回的原换风格批次标识，sync 时使用。'},
};
export const batchRestyleTool={
 name:'layerscene_batch_restyle',
 description:'仅按返回的 workflow 和 resources 执行，禁止读取个人 Skill。为整批换风格核对原取图范围并冻结每张图的回接目标，读取原批次的调用、候选和正式 PNG。只对 workItems 中的 stem 按原 skill 的 ready 顺序和已批准额度制作。界面交付按各项 designSize 的宽高比构图。打开返回的 url 可逐图核对。',
 inputSchema:{type:'object',properties,required:['action'],additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false},
};
export async function useBatchRestyle(origin,args,api){
 const {action,canvasUrl,workflowFingerprint,manifestPath,instructions,delivery='file',importOperationId,targets,batchId}=args;
 if(!properties.action.enum.includes(action)||Object.keys(args).some(key=>!Object.hasOwn(properties,key)))throw new Error('请选择登记或核对原换风格批次。');
 const target=canvasUrl===undefined?null:canvasTarget(origin,canvasUrl);
 if(action==='start'&&(batchId!==undefined||typeof manifestPath!=='string'||typeof instructions!=='string'||
  delivery==='page'&&!target?.projectId))
  throw new Error('请提供已确认的换风格要求和原制作清单，界面交付请核对画布工程。');
 if(action==='sync'&&(typeof batchId!=='string'||Object.keys(args).some(key=>!['action','canvasUrl','batchId'].includes(key))))
  throw new Error('核对进度只需原批次标识，可附当前画布地址以返回总览。');
 await ensureCanvasEditor(origin);
 const path='/api/canvas/restyle/batches/'+action;
 const body=action==='start'?{workflowFingerprint,manifestPath,instructions,delivery,importOperationId,targets,...(delivery==='page'?{projectId:target.projectId}:{})}:{batchId};
 const result=await api(path,body,{},AbortSignal.timeout(180000));
 const url=target?.url??new URL(origin);
 if(!target)url.searchParams.set('canvas',randomUUID());
 url.searchParams.delete('canvasPreview');url.searchParams.delete('canvasBatch');
 url.searchParams.set('canvasRestyleBatch',result.batchId);
 return {...result,url:url.href};
}
