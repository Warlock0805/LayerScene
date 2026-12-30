import {canvasTarget} from './canvas-sources.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';

const idPattern='^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
const digestPattern='^[0-9a-f]{64}$';
const receiptPattern='^[0-9a-f]{32}$';
const matches=(pattern,value)=>typeof value==='string'&&new RegExp(pattern).test(value);
const id={type:'string',pattern:idPattern};
const mode={type:'string',enum:['all','partial']};
const deliveryId={type:'string',pattern:receiptPattern};
const revision={itemId:id,versionId:id,confirmationId:id,reviewDigest:{type:'string',pattern:digestPattern}};
const sameKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const scopeFields=['mode','planDigest','selected','deliveryId'];
const pageFields=Object.keys(revision);
const pageScope=({itemId,versionId,confirmationId,reviewDigest})=>({itemId,versionId,confirmationId,reviewDigest});

export const projectDeliveryTool={
 name:'layerscene_project_delivery',
 description:'生成或查询画布的正式美术包、程序包和可继续编辑的叠境工程。prepare 核对整批或明确选页并返回保存版次与待处理项。用户明确要求交付后，submit 沿用返回的 scope 和用户选定的本机交付目录。state 沿原 deliveryId 读取同一回执。用 url 在原界面打开双包。',
 inputSchema:{type:'object',required:['action','canvasUrl'],additionalProperties:false,properties:{
  action:{type:'string',enum:['prepare','submit','state']},
  canvasUrl:{type:'string',description:'经核对的原工程画布完整地址'},
  mode,
  includeProject:{type:'boolean',description:'prepare 时默认附带可编辑的叠境工程。用户选择仅交付双包时传 false。'},
  pageIds:{type:'array',minItems:1,uniqueItems:true,items:id,description:'部分交付时用户已明确选定的所有界面 ID'},
  scope:{type:'object',required:scopeFields,additionalProperties:false,properties:{
   mode,includeProject:{type:'boolean'},planDigest:{type:'string',pattern:digestPattern},deliveryId,
   selected:{type:'array',minItems:1,items:{type:'object',required:pageFields,properties:revision,additionalProperties:false}}
  },description:'prepare 返回的原交付范围及保存版次'},
  directory:{type:'string',minLength:1,description:'用户为此次双包指定的已有本机绝对目录'},
  confirmed:{const:true,description:'用户已明确要求交付所核对的正式范围'},
  deliveryId:{...deliveryId,description:'原交付请求编号'}
 }},
 annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}
};

function uniqueIds(values){
 return Array.isArray(values)&&values.length>0&&values.every(value=>matches(idPattern,value))&&
  new Set(values).size===values.length;
}

function checkedScope(scope){
 if(!sameKeys(scope,typeof scope?.includeProject==='boolean'?[...scopeFields,'includeProject']:scopeFields)||!mode.enum.includes(scope.mode)||!matches(digestPattern,scope.planDigest)||
  !Array.isArray(scope.selected)||!scope.selected.every(page=>sameKeys(page,pageFields)&&
   pageFields.every(key=>matches(revision[key].pattern,page[key]))))
  throw new Error('请使用原交付范围、页面版次和适配确认。');
 const ids=scope.selected.map(page=>page.itemId);
 if(!uniqueIds(ids)||!matches(receiptPattern,scope.deliveryId))
  throw new Error('请求编号与原工程的交付范围不一致，请核对原请求。');
 return scope;
}

export async function useProjectDelivery(origin,args,api){
 const {action,canvasUrl,mode:requestedMode,pageIds,scope,directory,confirmed,deliveryId}=args;
 const accepted={prepare:['mode','pageIds','includeProject'],submit:['scope','directory','confirmed'],state:['deliveryId']};
 if(!Object.hasOwn(accepted,action)||Object.keys(args).some(key=>!['action','canvasUrl',...accepted[action]].includes(key))||
  action==='prepare'&&(args.includeProject!==undefined&&typeof args.includeProject!=='boolean'||requestedMode!==undefined&&!mode.enum.includes(requestedMode)||
   pageIds!==undefined&&(requestedMode!=='partial'||!uniqueIds(pageIds)))||
  action==='submit'&&(typeof directory!=='string'||!directory.trim()||confirmed!==true)||
  action==='state'&&!matches(receiptPattern,deliveryId))
  throw new Error('请核对正式交付操作、原请求和明确的提交范围。');
 const {url,projectId,pageId}=canvasTarget(origin,canvasUrl);
 if(!projectId)throw new Error('请先核对正式交付所属的原工程。');
 let request=action==='submit'?checkedScope(scope):null;
 const base='/api/projects/'+projectId,delivery=base+'/delivery';
 const signal=AbortSignal.timeout(90000);
 const get=path=>api(path,undefined,{},signal);
 const canonicalScope=({mode,planDigest,selected,includeProject})=>api(delivery+'/scope',{mode,planDigest,selected,...(includeProject===false?{includeProject}: {})},{},signal);
 function pageUrl(itemId,receipt){
  const address=new URL(origin);
  address.searchParams.set('canvas',url.searchParams.get('canvas'));
  address.searchParams.set('projectId',projectId);
  if(itemId)address.searchParams.set('pageId',itemId);
  if(receipt)address.searchParams.set('deliveryReceipt',receipt);
  return address.href;
 }
 const originalPageUrl=pageUrl(pageId);
 function pending(message,extra={}){
  return {status:'pending',projectId,message,originalPageUrl,...extra};
 }
 function unknown(id){
  return {status:'unknown',projectId,deliveryId:id,originalPageUrl,message:'暂未查到已完成的回执，请沿原交付编号继续核对。'};
 }
 async function receipt(id,expected){
  let value;
  try{value=await get(delivery+'/receipts/'+id);}
  catch(error){if(error.status===404)return null;throw error;}
  if(value.projectId!==projectId||value.deliveryId!==id||
   expected&&(expected.mode!==value.mode||expected.planDigest!==value.planDigest||
    expected.selected.length!==value.pages.length||!value.pages.every(page=>expected.selected.some(
     item=>JSON.stringify(pageScope(item))===JSON.stringify(pageScope(page))))))
   return pending('回执的工程或保存版次与原请求不一致，请核对原交付记录。',{deliveryId:id});
  if(!value.formal)return pending('请在原界面核对正式交付所需的保存版次和适配确认。',{deliveryId:id});
  if(expected&&value.availability==='moved')return null;
  const {art,program,shared,...summary}=value;
  const pack=({path,sha256,directory})=>({path,sha256,directory});
  const itemId=value.pages.some(page=>page.itemId===pageId)?pageId:value.pages[0].itemId;
  return {status:value.availability==='available'?'completed':'pending',projectId,deliveryId:id,
   originalPageUrl:pageUrl(itemId),url:pageUrl(itemId,id),receipt:{...summary,art:pack(art),program:pack(program),...(shared?{shared:pack(shared)}:{})}};
 }
 async function review(mode,pageIds){
  const plan=await get(delivery),selected=new Set(mode==='all'?plan.pages.map(page=>page.itemId):pageIds);
  const items=plan.pages.map(({itemId,name,businessState,status,issues,artIssues,...page})=>({
   ...pageScope({itemId,...page}),name,businessState,status,issues:[...issues,...artIssues],
   included:selected.has(itemId),url:pageUrl(itemId)
  }));
  const included=items.filter(item=>item.included),details={projectName:plan.projectName,items,
   originalPageUrl:pageUrl(pageId??included[0]?.itemId??items[0]?.itemId)};
  if(!mode||!selected.size)return pending('请明确整批交付，或指出本次交付的页面。',details);
  const missingPageIds=[...selected].filter(id=>!items.some(item=>item.itemId===id));
  if(missingPageIds.length)return pending('所选页面已不在此工程，请在原工程重新核对交付范围。',{...details,missingPageIds});
  if(included.some(item=>item.status!=='confirmed'||item.issues.length))
   return pending('请完成所选页面的待处理项，再核对正式交付。',details);
  const scope=await canonicalScope({mode,planDigest:plan.planDigest,selected:included.map(pageScope),includeProject:args.includeProject??request?.includeProject});
  const saved=await receipt(scope.deliveryId,scope);
  if(saved?.receipt)return saved;
  for(const item of included){
   const path=base+'/pages/'+item.itemId+'/restoration/versions/'+item.versionId;
   const adaptation=await get(path+'/adaptation?confirmationId='+item.confirmationId);
   if(adaptation.id!==item.confirmationId||adaptation.reviewDigest!==item.reviewDigest){
    item.issues.push('适配确认已变化，请在原界面复核。');
   }else if(!adaptation.fonts&&(await get(path)).layout.layers.some(layer=>layer.type==='text')){
    item.issues.push('当前确认版待核对字体。请在原界面检查画幅并确认适配。');
   }
  }
  if(saved)return saved;
  if(included.some(item=>item.issues.length))return pending('请在原界面核对所选页面的适配和字体。',details);
  return {status:'ready',projectId,...details,scope};
 }

 await ensureCanvasEditor(origin);
 if(action==='prepare')return review(requestedMode,pageIds);
 if(action==='state'){
  try{return await receipt(deliveryId)??unknown(deliveryId);}
  catch(error){if(!error.status||error.status>=500)return unknown(deliveryId);throw error;}
 }
 const id=request.deliveryId;
 if((await canonicalScope(request)).deliveryId!==id){
  // 旧版正式双包没有此选项。仅当原编号与双包范围严格匹配时沿用旧请求。
  const original={...request,includeProject:false};
  if(request.includeProject!==undefined||(await canonicalScope(original)).deliveryId!==id)
   throw new Error('请求编号与原工程的交付范围不一致，请核对原请求。');
  request=original;
 }
 const saved=await receipt(id,request);
 if(saved)return saved;
 try{
  const {mode,planDigest,selected}=request;
  await api(delivery,{mode,planDigest,selected,...(request.includeProject===false?{includeProject:false}:{}),directory:directory.trim(),formalOnly:true},{},signal);
 }catch(error){
  if(!error.status||error.status>=500)return unknown(id);
  // The route may reject a plan that changed while it was being submitted.
  const current=await review(request.mode,request.selected.map(page=>page.itemId)).catch(()=>null);
  if(current?.receipt&&current.deliveryId===id)return current;
  return pending(error.message,{deliveryId:id,items:current?.items,originalPageUrl:current?.originalPageUrl??originalPageUrl});
 }
 try{return await receipt(id,request)??unknown(id);}
 catch(error){if(!error.status||error.status>=500)return unknown(id);throw error;}
}
