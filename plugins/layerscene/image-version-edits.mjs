import {randomUUID} from 'node:crypto';
import {canvasTarget} from './canvas-sources.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const imageVersionEditTool={
 name:'layerscene_image_version_edit',
 description:'从叠境图版读取已确认的改图原请求。整图改图按 designSize 的宽高比设计完整界面，局部重绘按 input 的原始像素坐标与尺寸合成。按原额度登记执行并回写实际 PNG 或失败原因。',
 inputSchema:{type:'object',properties:{
  action:{type:'string',enum:['read','begin','sync']},
  canvasUrl:{type:'string',description:'「复制 Codex 接续指令」提供的原请求画布地址。'},
  requestId:{type:'string',description:'画布显示的改图原请求标识。'},
  attemptId:{type:'string',description:'每次图片调用前用新的 UUID 执行 begin，只有 dispatchGranted 为 true 时才发出一次调用。回写和重复同步沿用该 UUID。'},
  status:{type:'string',enum:['completed','failed'],description:'原调用已返回可读 PNG，或需要记录具体失败原因。仅 sync 使用。'},
  resultPath:{type:'string',description:'已实际返回的 PNG 的本机绝对路径。仅完成时使用。'},
  reviewPath:{type:'string',description:'当另有经过核对且用作后继图版的审核 PNG 时，传其本机绝对路径。'},
  reason:{type:'string',description:'失败的实际原因或本次制作结果备注。'},
 },required:['action','canvasUrl','requestId'],additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false},
};

export async function useImageVersionEdit(origin,args,api){
 const {action,canvasUrl,requestId,attemptId,status,resultPath,reviewPath,reason}=args;
 if(!['read','begin','sync'].includes(action)||!uuid.test(requestId??'')||
  Object.keys(args).some(key=>!Object.hasOwn(imageVersionEditTool.inputSchema.properties,key))||
  action!=='read'&&!uuid.test(attemptId??''))
  throw new Error('请核对图版改图的原请求和执行标识。');
 const focused=new URL(canvasUrl),nodeId=focused.searchParams.get('nodeId'),versionId=focused.searchParams.get('versionId');
 if(nodeId&&!uuid.test(nodeId)||versionId&&!uuid.test(versionId)||
  focused.searchParams.has('imageEdit')&&focused.searchParams.get('imageEdit')!==requestId)
  throw new Error('请使用这次改图原请求的画布地址。');
 for(const key of ['nodeId','versionId','view','imageEdit'])focused.searchParams.delete(key);
 if(!focused.searchParams.has('canvas'))focused.searchParams.set('canvas',randomUUID());
 const {url,projectId,pageId}=canvasTarget(origin,focused.href);
 if(!pageId)throw new Error('请核对本次改图对应的界面。');
 const path=`/api/projects/${projectId}/pages/${pageId}/image-edits/${requestId}`;
 await ensureCanvasEditor(origin);
 const timeout=()=>AbortSignal.timeout(45000);
 const frozen=await api(path,undefined,{},timeout());
 if(nodeId&&nodeId!==frozen.source.nodeId||versionId&&versionId!==frozen.source.versionId)
  throw new Error('画布所选图版与本次请求的冻结图版不符。');
 const result=action==='read'?frozen:await api(path+'/'+action,
  action==='begin'?{attemptId}:{attemptId,status,resultPath,reviewPath,reason},{},timeout());
 url.searchParams.set('view','versions');
 url.searchParams.set('nodeId',result.source.nodeId);
 url.searchParams.set('imageEdit',requestId);
 return {...result,originalTaskUrl:url.href,remainingCalls:result.archived||result.status==='completed'?0:result.callLimit-result.attempts.length};
}
