import {businessState,canvasTarget,clearCanvasComponentLocation} from './canvas-sources.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';

const uuid='^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$',isId=new RegExp(uuid);
const localPath={type:'string',description:'已明确选定的本机完整绝对路径'};
const properties={
 action:{type:'string',enum:['prepare','start','retry','state']},
 operationId:{type:'string',pattern:uuid,description:'为本次批次生成一个 UUID，后续操作沿用'},
 canvasUrl:{type:'string',description:'当前右侧叠境画布的完整地址，或已核对目标工程的画布地址'},
 purpose:{type:'string',enum:['import','restyle'],description:'仅在聊天已经明确仅导入或换风格时，在 prepare 传入相应用途'},
 createProject:{type:'boolean',description:'用户明确要求用本批图片从空画布建立工程时，准备范围传 true'},
 files:{type:'array',minItems:1,maxItems:500,description:'用户选定的本机原图',items:{
  type:'object',properties:{filePath:localPath,businessState},required:['filePath'],additionalProperties:false}},
 attachments:{type:'array',minItems:1,maxItems:500,description:'真实可读取的聊天附件原件',items:{
  type:'object',properties:{filePath:localPath,fileName:{type:'string',description:'宿主同时提供的原文件名'},businessState},required:['filePath'],additionalProperties:false}},
 directory:localPath,
 recursive:{type:'boolean',description:'用户明确要求包含子目录时传 true'},
 directoryStates:{type:'array',maxItems:500,description:'指定目录内已知的业务状态',items:{type:'object',properties:{
  relativePath:{type:'string',description:'使用 / 分隔的选定目录相对路径'},businessState},required:['relativePath','businessState'],additionalProperties:false}},
 materialsDirectory:{...localPath,description:'用户已核对并确认的附件保存目录'},
 itemId:{type:'string',pattern:uuid,description:'重试原批次成员时传对应成员 ID'}
};
export const canvasBatchImagesTool={
 name:'layerscene_batch_images',
 description:'核对选定的本机原图、聊天附件或目录的实际图片范围，在叠境工程画布预览和导入、查看批次及待纳入目录项，或重试原项。先 prepare，再向用户展示实际成员。使用返回的 url 打开批次总览。',
 inputSchema:{type:'object',properties,required:['action','operationId','canvasUrl'],additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function useCanvasBatchImages(origin,args,api){
 const {action,operationId,canvasUrl,createProject,purpose,files,attachments,directory,recursive,directoryStates,materialsDirectory,itemId}=args;
 if(Object.keys(args).some(key=>!Object.hasOwn(properties,key))||!properties.action.enum.includes(action)||
  typeof operationId!=='string'||!isId.test(operationId))
  throw new Error('请提供明确的整批导入操作和本次批次标识。');
 if(purpose!==undefined&&!properties.purpose.enum.includes(purpose)||
  action!=='prepare'&&[createProject,purpose,files,attachments,directory,recursive,directoryStates].some(value=>value!==undefined)||
  action!=='prepare'&&action!=='retry'&&materialsDirectory!==undefined||
  (action==='retry'?typeof itemId!=='string'||!isId.test(itemId):itemId!==undefined))
  throw new Error('后续操作沿用已经核对的批次范围，重试时请指定原批次成员。');
 const {url,projectId,pageId}=canvasTarget(origin,canvasUrl);
 await ensureCanvasEditor(origin);
 const base='/api/canvas/image-batches',path=base+'/'+operationId;
 const signal=AbortSignal.timeout(action==='start'?180000:45000);
 let result;
 if(action==='prepare')result=await api(base+'/prepare',{projectId,pageId,operationId,createProject,purpose,files,attachments,directory,recursive,directoryStates,materialsDirectory},{},signal);
 else if(action==='state')result=await api(path+(projectId?'?'+new URLSearchParams({projectId}):''),undefined,{},signal);
 else result=await api(path+'/'+action,{projectId,itemId,materialsDirectory},{},signal);
 url.searchParams.delete('canvasPreview');
 url.searchParams.delete('canvasRestyleBatch');
 url.searchParams.set('canvasBatch',operationId);
 clearCanvasComponentLocation(url,result.projectId??projectId,result.pageId??null);
 if(result.projectId)url.searchParams.set('projectId',result.projectId);
 if(result.pageId)url.searchParams.set('pageId',result.pageId);
 else url.searchParams.delete('pageId');
 return {...result,url:url.href};
}
