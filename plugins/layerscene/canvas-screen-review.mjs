import {isAbsolute} from 'node:path';
import {canvasTarget,readCanvasContext} from './canvas-sources.mjs';

const uuid='^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
const sha='^[0-9a-f]{64}$';
const isId=value=>typeof value==='string'&&new RegExp(uuid).test(value);
const isSha=value=>typeof value==='string'&&new RegExp(sha).test(value);

export const adoptScreenTool={
 name:'layerscene_adopt_screen',
 title:'采用指定整图',
 description:'用户在当前聊天明确要求采用已核对的具体整图时，在原工程、界面提交画布使用的同一次采用并返回原回执。仅凭版号或候选顺序时返回待确认。',
 inputSchema:{type:'object',properties:{
  canvasUrl:{type:'string',description:'明确采用目标的完整叠境工程和界面地址'},
  operationId:{type:'string',pattern:uuid,description:'同一次采用的 UUID，重试和核对沿用原编号'},
  candidateId:{type:'string',pattern:uuid,description:'与用户当时看到或明确点名的整图对应的实际候选标识'},
  sha256:{type:'string',pattern:sha,description:'与用户当时看到或明确点名的整图对应的完整 SHA-256'},
  sourceFilePath:{type:'string',description:'用户明确指定且能在工程候选中核对的整图文件绝对路径'},
  versionNumber:{type:'integer',minimum:1,description:'用户所指的图版号，须同时提供当时图版对应的实际候选标识、摘要或文件'}
 },required:['canvasUrl','operationId'],additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function adoptScreen(origin,args,api){
 const {canvasUrl,operationId,candidateId,sha256,sourceFilePath,versionNumber}=args;
 if(Object.keys(args).some(key=>!Object.hasOwn(adoptScreenTool.inputSchema.properties,key))||
    !isId(operationId)||candidateId!==undefined&&!isId(candidateId)||sha256!==undefined&&!isSha(sha256)||
    sourceFilePath!==undefined&&(typeof sourceFilePath!=='string'||!isAbsolute(sourceFilePath))||
    versionNumber!==undefined&&(!Number.isSafeInteger(versionNumber)||versionNumber<1)){
  throw new Error('请提供原采用编号、完整画布地址及可核实的实际图版证据。');
 }
 const {projectId,pageId,url}=canvasTarget(origin,canvasUrl);
 if(!projectId||!pageId)throw new Error('请明确指定要采用整图的原工程和界面。');
 const originalPageUrl=new URL('/',url);
 originalPageUrl.search=new URLSearchParams({canvas:url.searchParams.get('canvas'),projectId,pageId});
 const reviewUrl=new URL(originalPageUrl);
 reviewUrl.searchParams.set('screenReview','1');
 const location={projectId,pageId,originalPageUrl:originalPageUrl.href,screenReviewUrl:reviewUrl.href};
 const read=()=>readCanvasContext(origin,{canvasUrl:originalPageUrl.href,screenReview:true},api);
 let context;
 try{context=await read();}
 catch(error){
  if(error.status===404||error.status===409)return {status:'pending-confirmation',operationId,...location,reason:error.message,candidates:[]};
  throw error;
 }
 const target={...location,projectName:context.projectName,pageName:context.page.name};
 const {page,receipts}=context.screenReview;
 if(!page)return {status:'pending-confirmation',operationId,...target,reason:'原界面已变化，请核对原目标。',candidates:[]};
 const candidates=page.candidates.map(({id,sha256,versionNumber,createdAt,pendingReview,imageUrl})=>
  ({id,sha256,versionNumber,createdAt,pendingReview,imageUrl:new URL(imageUrl,origin).href}));
 const pending=(reason,status='pending-confirmation')=>({status,reason,operationId,...target,candidates});
 const adopted=receipt=>({status:'adopted',operationId:receipt.id,...target,receipt});
 const matches=({id,sha256:actual,sourceFilePath:actualPath})=>(!candidateId||id===candidateId)&&
  (!sha256||actual===sha256)&&(!sourceFilePath||actualPath===sourceFilePath);
 const prior=receipts.find(receipt=>receipt.id===operationId);
 if(prior){
  const row=prior.pages.find(row=>row.pageId===pageId);
  const archived=page.candidates.find(candidate=>candidate.id===row?.id&&candidate.sha256===row?.sha256);
  if(prior.action==='adopt'&&row&&matches({...row,sourceFilePath:archived?.sourceFilePath})&&
     (!versionNumber||archived?.versionNumber===versionNumber))return adopted(prior);
  return pending('原确认编号已对应另一操作，请核对原回执。');
 }
 if(!candidateId&&!sha256&&!sourceFilePath){
  return pending(versionNumber?'请核对当时第 '+versionNumber+' 版对应的实际图版。':'请在原界面核对要采用的具体整图。');
 }
 const found=page.candidates.filter(matches);
 if(found.length!==1)return pending(found.length?'证据对应多个实际图版，请核对具体图版。':'指定图版已变化或不属于该界面，请核对原目标。');
 const candidate=found[0];
 if(versionNumber&&candidate.versionNumber!==versionNumber)return pending('当前档案无法将第 '+versionNumber+' 版与指定的实际图版对应。');
 const selectedReceipt=({page,receipts})=>{
  if(page.selection?.candidateId!==candidate.id||page.selection.sha256!==candidate.sha256)return null;
  return receipts.findLast(receipt=>receipt.action==='adopt'&&receipt.pages.some(row=>row.pageId===pageId&&
   row.id===candidate.id&&row.sha256===candidate.sha256));
 };
 const already=selectedReceipt(context.screenReview);
 if(already)return adopted(already);

 const route='/api/projects/'+projectId+'/screen-review';
 const input={batchId:candidate.batchId,scope:{kind:'page',pageId},choices:[{pageId,candidateId:candidate.id}]};
 let preview;
 try{preview=await api(route,{action:'preview',...input});}
 catch(error){
  if(error.status>=400&&error.status<500)return pending(error.message);
  throw error;
 }
 const row=preview.pages.find(row=>row.pageId===pageId);
 if(row?.candidate?.id!==candidate.id||row.candidate.sha256!==candidate.sha256||
    row.expectedSelectionId!==(page.selection?.id??null)){
  const latest=await read().catch(()=>null);
  const receipt=latest?.screenReview.page&&selectedReceipt(latest.screenReview);
  return receipt?adopted(receipt):pending('原界面、图版或采用状态已变化，请在原页重新核对。');
 }
 if(row.reason)return pending(row.reason);
 try{
  return adopted(await api(route,{action:'adopt',...input,digest:preview.digest,operationId}));
 }catch(error){
  const latest=await read().catch(()=>null);
  const receipt=latest?.screenReview.receipts.find(receipt=>receipt.id===operationId&&receipt.action==='adopt'&&
   receipt.pages.some(row=>row.pageId===pageId&&row.id===candidate.id&&row.sha256===candidate.sha256))??
   (latest?.screenReview.page?selectedReceipt(latest.screenReview):null);
  if(receipt)return adopted(receipt);
  if(error.status>=400&&error.status<500)return pending(error.message);
  return pending('暂未核实采用结果，请沿原确认编号查询回执。','result-unknown');
 }
}
