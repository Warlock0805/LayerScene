import {randomUUID} from 'node:crypto';
import {canvasTarget} from './canvas-sources.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';

export const singleRestyleTool={
 name:'layerscene_single_restyle',
 description:'为 change-ui-style 的单图换风格冻结原请求，并从原 schema-5 制作清单回接候选与正式 PNG。界面交付按 start 返回的 designSize 宽高比构图，原图保留原像素。文件交付默认不写入工程。',
 inputSchema:{type:'object',properties:{
  action:{type:'string',enum:['start','sync'],description:'start 在原 skill 首次 begin 前登记。sync 读取原请求和制作状态。'},
  delivery:{type:'string',enum:['file','page'],description:'仅用户明确要求给指定界面提供候选时传 page，其余默认 file。仅 start 使用。'},
  canvasUrl:{type:'string',description:'已从当前右侧画布核对的完整地址。page 交付 start 必须提供。sync 可用作当前文件预览背景，项目结果仍归原页。'},
  manifestPath:{type:'string',description:'由原 skill 执行 init 生成的 schema-5 图片清单绝对路径。仅 start 使用。'},
  stem:{type:'string',description:'原 skill 清单中的实际页面 stem。仅 start 使用。'},
  sourcePath:{type:'string',description:'当前请求明确的本机原图路径，须与清单中登记的图片一致。仅 start 使用。'},
  styleReferencePath:{type:'string',description:'本轮核对的风格参考绝对路径，须与清单中登记的图片一致。仅 start 使用。'},
  sourceVersionId:{type:'string',description:'明确要用指定界面的历史源图或候选时传对应标识。仅 start 的 page 交付使用。'},
  instructions:{type:'string',description:'当轮实际换风格要求与内容约束。仅 start 使用。'},
  requestId:{type:'string',description:'start 原样返回的原请求标识。仅 sync 使用。'},
 },required:['action'],additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false},
};

export async function useSingleRestyle(origin,args,api){
 const {action,delivery='file',canvasUrl,requestId,manifestPath,stem,sourcePath,styleReferencePath,sourceVersionId,instructions}=args;
 const path=action==='start'?'/api/canvas/restyle/start':'/api/canvas/restyle/sync';
 if(!['start','sync'].includes(action)||Object.keys(args).some(key=>!Object.hasOwn(singleRestyleTool.inputSchema.properties,key)))
  throw new Error('请选择登记换风格请求或核对原请求。');
 const target=canvasUrl===undefined?null:canvasTarget(origin,canvasUrl);
 let body;
 if(action==='start'){
  if(requestId!==undefined||!['file','page'].includes(delivery)||![manifestPath,stem,sourcePath,styleReferencePath,instructions].every(value=>typeof value==='string'&&value.trim()))
   throw new Error('请登记实际换风格指令、原图、风格参考和原 skill 的制作清单。');
  if(delivery==='page'&&!target?.pageId||delivery==='file'&&sourceVersionId!==undefined)
   throw new Error('请核对本次要提供候选的叠境工程、界面及源图版本。');
  body={manifestPath,stem,sourcePath,styleReferencePath,sourceVersionId,instructions,
   ...(delivery==='page'?{projectId:target.projectId,pageId:target.pageId}:{})};
 }else{
  if(typeof requestId!=='string'||Object.keys(args).some(key=>!['action','canvasUrl','requestId'].includes(key)))
   throw new Error('核对原换风格请求只需要请求标识，以及用于文件预览的当前画布地址。');
  body={requestId};
 }
 await ensureCanvasEditor(origin);
 const result=await api(path,body,{},AbortSignal.timeout(45000));
 if(action==='start')return result;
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
