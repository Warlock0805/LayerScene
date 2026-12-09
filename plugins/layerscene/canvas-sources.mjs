import {randomUUID} from 'node:crypto';
import {ensureCanvasEditor} from './editor-launch.mjs';

const uuid='^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
const isId=new RegExp(uuid);
const imageVersionParams=['nodeId','versionId','imageEdit','comparison'];
const componentParams=['componentSource','componentRevision','componentId','componentApproval','componentNode','componentNodeVersion'];
const canvasParams=['canvas','projectId','pageId','view','canvasPreview','canvasBatch','canvasRestyleBatch',
 'canvasComponentBatch','canvasComponentBatchFrom','canvasSkillResults','resume','restorationBatch','restorationItem',
 'screenReview','screenReviewBatch','materialPurpose','deliveryReceipt',...componentParams,...imageVersionParams];
const canvasUrlProperty={type:'string',description:'已从当前右侧画布或本次明确目标核对的完整叠境画布地址'};
export const businessState={type:'string',minLength:1,maxLength:120,description:'用户已明确指定的业务状态'};

export const canvasContextTool={
 name:'layerscene_canvas_context',
 description:'读取已核对叠境画布地址的工程、界面、素材目录及单图来源。指定 screenReview 读取当前原页的整图图版、返修意见和原批次。',
 inputSchema:{type:'object',properties:{canvasUrl:canvasUrlProperty,screenReview:{type:'boolean'}},required:['canvasUrl'],additionalProperties:false},
 annotations:{readOnlyHint:true}
};

export const singleImageTool={
 name:'layerscene_single_image',
 description:'将原图导入工程并复用完全相同的原图界面、保存真实可读的附件原件，或在画布中临时预览图片与清单。导入与预览后打开返回的 url。',
 inputSchema:{type:'object',properties:{
  action:{type:'string',enum:['import','save-attachment','preview']},
  canvasUrl:canvasUrlProperty,
  createProject:{type:'boolean',description:'空画布且用户明确要求以指定图片开始本地工程时传 true'},
  filePath:{type:'string',description:'用户指定且本机可读取的原文件绝对路径，或宿主提供的真实附件原件路径'},
  sourceKind:{type:'string',enum:['file','attachment'],description:'本机已有文件用 file，真实可读取的聊天附件用 attachment'},
  fileName:{type:'string',description:'附件原文件名。仅在宿主同时提供可核对的原名称时传入'},
  materialsDirectory:{type:'string',description:'用户已经核对并确认的附件保存目录的绝对路径'},
  businessState,
  operationId:{type:'string',pattern:uuid,description:'同一次导入生成一个 UUID，重试沿用'},
 },required:['action','filePath'],additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export function canvasTarget(origin,canvasUrl,{allowResume=false,keepDeliveryReceipt=false}={}){
 let url;
 try{url=new URL(canvasUrl);}catch{throw new Error('请核对当前右侧叠境画布的完整地址。');}
 if(url.origin!==origin.origin||url.pathname!=='/'||url.username||url.password||url.hash)
  throw new Error('请提供当前本机叠境服务的完整画布地址。');
 for(const [key,value] of url.searchParams){
  const valid=key==='deliveryReceipt'?/^[a-f0-9]{32}$/.test(value):
   key==='materialPurpose'?['import','restyle'].includes(value):key==='componentId'?/^C\d{2,3}$/.test(value):
   key==='view'?['layers','versions'].includes(value):['resume','screenReview'].includes(key)?value==='1':isId.test(value);
  if(!canvasParams.includes(key)||url.searchParams.getAll(key).length!==1||!valid)
   throw new Error('叠境画布地址的工程或界面定位无效，请重新核对。');
 }
 const projectId=url.searchParams.get('projectId'),pageId=url.searchParams.get('pageId');
 if(!url.searchParams.has('canvas')||pageId&&!projectId)throw new Error('请核对本次操作对应的画布、工程和界面。');
 if(url.searchParams.has('resume')&&!allowResume)throw new Error('请等待画布恢复后，使用当前显示的完整工程界面地址。');
 if(url.searchParams.has('restorationBatch')!==url.searchParams.has('restorationItem')||url.searchParams.has('restorationBatch')&&!pageId)throw new Error('请核对还原稿的原批次和界面。');
 if(url.searchParams.has('deliveryReceipt')&&!pageId)throw new Error('请核对正式交付回执所属的界面。');
 if(url.searchParams.has('view')&&!projectId||url.searchParams.has('nodeId')&&!pageId||
    imageVersionParams.slice(1).some(key=>url.searchParams.has(key))&&!url.searchParams.has('nodeId'))
  throw new Error('请核对图版或原任务所属的工程和界面。');
 if(url.searchParams.has('componentNode')!==url.searchParams.has('componentNodeVersion')||
    url.searchParams.has('componentNode')&&!url.searchParams.has('componentSource'))
  throw new Error('请核对组件观察的图版和保存版本。');
 if(url.searchParams.has('screenReview')&&!pageId||url.searchParams.has('screenReviewBatch')&&!url.searchParams.has('screenReview'))throw new Error('请核对整图审核的原界面。');
 if((url.searchParams.has('componentSource')&&!pageId)||(url.searchParams.has('componentRevision')&&!url.searchParams.has('componentSource'))||
  ((url.searchParams.has('componentId')||url.searchParams.has('componentApproval'))&&!url.searchParams.has('componentRevision')))
  throw new Error('请核对组件选中项所属的界面、图片版本和清单修订。');
 if(!keepDeliveryReceipt)url.searchParams.delete('deliveryReceipt');
 return {url,projectId,pageId};
}

export async function readCanvasContext(origin,args,api){
 if(Object.keys(args).some(key=>!['canvasUrl','screenReview'].includes(key))||args.screenReview!==undefined&&typeof args.screenReview!=='boolean')
  throw new Error('请提供已核对的完整画布地址和需要读取的阶段。');
 const {projectId,pageId,url}=canvasTarget(origin,args.canvasUrl),query=new URLSearchParams();
 if(projectId)query.set('projectId',projectId);
 if(pageId)query.set('pageId',pageId);
 if(!args.screenReview||!pageId)return api('/api/canvas/context?'+query);
 query.set('screenReview','1');
 const result=await api('/api/canvas/context?'+query);
 url.searchParams.set('screenReview','1');
 return {...result,screenReviewUrl:url.href};
}

export async function useSingleImage(origin,args,api){
 const {action,canvasUrl,createProject,filePath,operationId,sourceKind,fileName,materialsDirectory,businessState}=args;
 if(Object.keys(args).some(key=>!Object.hasOwn(singleImageTool.inputSchema.properties,key))||
  !['import','preview','save-attachment'].includes(action)||typeof filePath!=='string')throw new Error('请提供明确的单图操作和本机原文件绝对路径。');
 const target=canvasUrl===undefined&&action!=='import'?null:canvasTarget(origin,canvasUrl);
 const {url=new URL(origin),projectId=null,pageId=null}=target??{};
 if(!target)url.searchParams.set('canvas',randomUUID());
 if(action==='import'){
  if(typeof operationId!=='string'||!isId.test(operationId)||createProject!==undefined&&typeof createProject!=='boolean')
   throw new Error('导入需要稳定的操作标识及明确的叠境工程目标。');
  if(projectId?createProject===true:createProject!==true)throw new Error('请核对要导入的工程，或明确确认从空画布建立新工程。');
 }else if(createProject!==undefined||operationId!==undefined||businessState!==undefined)throw new Error('预览或保存附件只需要本次明确的文件与保存位置。');
 if((action==='save-attachment'||sourceKind==='attachment')&&!materialsDirectory)throw new Error('请先核对并确认附件的素材目录。');
 await ensureCanvasEditor(origin);
 const signal=AbortSignal.timeout(45000);
 if(action==='preview'){
  if(sourceKind!==undefined||materialsDirectory!==undefined||fileName!==undefined)throw new Error('临时预览请选择已经保存在本机的文件。');
  const result=await api('/api/canvas/preview',{filePath},{},signal);
  url.searchParams.delete('canvasBatch');
  url.searchParams.delete('canvasRestyleBatch');
  url.searchParams.set('canvasPreview',result.previewId);
  return {...result,url:url.href};
 }
 if(action==='save-attachment')return api('/api/canvas/save-attachment',{filePath,projectId,pageId,sourceKind,fileName,materialsDirectory},{},signal);
 const result=await api('/api/canvas/single-image',{filePath,operationId,projectId,pageId,createProject,sourceKind,fileName,materialsDirectory,businessState},{},signal);
 url.searchParams.delete('canvasPreview');
 url.searchParams.delete('canvasBatch');
 url.searchParams.delete('canvasRestyleBatch');
 clearCanvasPageLocation(url,result.projectId,result.pageId);
 url.searchParams.set('projectId',result.projectId);
 url.searchParams.set('pageId',result.pageId);
 return {...result,url:url.href};
}

export function clearCanvasPageLocation(url,projectId,pageId){
 if(url.searchParams.get('projectId')===(projectId??null)&&url.searchParams.get('pageId')===(pageId??null))return;
 for(const key of [...componentParams,...imageVersionParams,'view','restorationBatch','restorationItem','screenReview','screenReviewBatch'])
  url.searchParams.delete(key);
}
