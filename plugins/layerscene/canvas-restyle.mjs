import {randomUUID} from 'node:crypto';
import {canvasTarget} from './canvas-sources.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';

export const singleRestyleTool={
 name:'layerscene_single_restyle',
 description:'新任务用 workflow 定位随附规则，已有请求按 sync 返回的原 resources 接续，禁止读取个人 Skill。start 冻结单页文字试做或参考图清单。确认前可 cancel。确认后 begin 仅在 dispatch.maySubmit=true 时允许一次生图。文字试做用 return 回接，参考图按原清单回接。界面交付按 start 返回的 designSize 宽高比构图，原图保留原像素。文件交付默认不写入工程。',
 inputSchema:{type:'object',properties:{
  action:{type:'string',enum:['workflow','start','begin','return','cancel','sync'],description:'workflow 先读取随附规则、参考资料及脚本路径。start 在原 skill 首次 begin 前登记。sync 读取原请求和制作状态。'},
  delivery:{type:'string',enum:['file','page'],description:'仅用户明确要求给指定界面提供候选时传 page，其余默认 file。仅 start 使用。'},
  canvasUrl:{type:'string',description:'已从当前右侧画布核对的完整地址。page 交付 start 必须提供。sync 可用作当前文件预览背景，项目结果仍归原页。'},
  manifestPath:{type:'string',description:'由原 skill 执行 init 生成的 schema-5 图片清单绝对路径。仅 start 使用。'},
  stem:{type:'string',description:'原 skill 清单中的实际页面 stem。仅 start 使用。'},
  sourcePath:{type:'string',description:'当前请求明确的本机原图路径，须与清单中登记的图片一致。仅 start 使用。'},
  styleReferencePath:{type:'string',description:'本轮核对的风格参考绝对路径，须与清单中登记的图片一致。仅 start 使用。'},
  sourceVersionId:{type:'string',description:'明确要用指定界面的历史源图或候选时传对应标识。仅 start 的 page 交付使用。'},
  instructions:{type:'string',description:'当轮实际换风格要求与内容约束。仅 start 使用。'},
  operationId:{type:'string',description:'文字试做或明确返修的唯一操作 UUID，同次重试沿用。'},
  retryOf:{type:'string',description:'仅限参考图已确认失败或审核需返修时，begin 传入前次调用 ID 和新的 operationId，沿用剩余额度。'},
  promptPath:{type:'string',description:'文字试做的 UTF-8 提示词文件路径。'},
  callId:{type:'string',description:'文字试做的原调用标识。'},
  resultPath:{type:'string',description:'文字试做原始 PNG 路径。'},
  failure:{type:'string',description:'已核实的文字试做工具失败原因。'},
  workflowFingerprint:{type:'string',description:'准备时从 workflow 取得的随附版本指纹。'},
  confirmed:{type:'boolean',description:'仅已核实用户确认本页输入、交付和预算后传 true。'},
  planPath:{type:'string',description:'带参考图的 begin 使用的原脚本调用计划路径。'},
  requestId:{type:'string',description:'start 原样返回的原请求标识。begin、return、cancel 和 sync 沿用。'},
 },required:['action'],additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false},
};

export async function useSingleRestyle(origin,args,api){
 const {action,delivery='file',canvasUrl,requestId,manifestPath,stem,sourcePath,styleReferencePath,sourceVersionId,instructions}=args;
 if(action==='workflow'&&Object.keys(args).length===1){
  await ensureCanvasEditor(origin);
  return api('/api/canvas/restyle/workflow',{},{},AbortSignal.timeout(45000));
 }
 const path='/api/canvas/restyle/'+action;
 if(!['start','begin','return','cancel','sync'].includes(action)||Object.keys(args).some(key=>!Object.hasOwn(singleRestyleTool.inputSchema.properties,key)))
  throw new Error('请选择登记换风格请求或核对原请求。');
 const target=canvasUrl===undefined?null:canvasTarget(origin,canvasUrl);
 let body;
 if(action==='start'){
  const inputs=args.promptPath?[args.promptPath,args.operationId]:[manifestPath,styleReferencePath];
  if(requestId!==undefined||!['file','page'].includes(delivery)||![...inputs,stem,sourcePath,instructions].every(value=>typeof value==='string'&&value.trim()))
   throw new Error('请登记实际换风格指令、原图、风格参考和原 skill 的制作清单。');
  if(delivery==='page'&&!target?.pageId||delivery==='file'&&sourceVersionId!==undefined)
   throw new Error('请核对本次要提供候选的叠境工程、界面及源图版本。');
  body={manifestPath,stem,sourcePath,styleReferencePath,promptPath:args.promptPath,operationId:args.operationId,sourceVersionId,instructions,workflowFingerprint:args.workflowFingerprint,
   ...(delivery==='page'?{projectId:target.projectId,pageId:target.pageId}:{})};
 }else if(action==='return'){
  body={requestId,callId:args.callId,resultPath:args.resultPath,failure:args.failure};
 }else if(action==='begin'){
  body={requestId,confirmed:args.confirmed,planPath:args.planPath,retryOf:args.retryOf,operationId:args.operationId};
 }else{
  if(typeof requestId!=='string'||Object.keys(args).some(key=>!['action','canvasUrl','requestId'].includes(key)))
   throw new Error('核对原换风格请求只需要请求标识，以及用于文件预览的当前画布地址。');
  body={requestId};
 }
 await ensureCanvasEditor(origin);
 const result=await api(path,body,{},AbortSignal.timeout(45000));
 if(action!=='sync')return result;
 if(result.delivery==='page'){
  const original=new URL(origin);
  original.searchParams.set('canvas',target?.url.searchParams.get('canvas')??randomUUID());
  original.searchParams.set('projectId',result.projectId);
  original.searchParams.set('pageId',result.pageId);
  return {...result,originalPageUrl:original.href};
 }
 if(!result.previewId)return result;
 const preview=target?.url??new URL(origin);
 if(!target)preview.searchParams.set('canvas',randomUUID());
 preview.searchParams.delete('canvasBatch');
 preview.searchParams.delete('canvasRestyleBatch');
 preview.searchParams.set('canvasPreview',result.previewId);
 return {...result,url:preview.href};
}
