import {randomUUID} from 'node:crypto';
import {canvasTarget} from './canvas-sources.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';

const idPattern='^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
const idExpression=new RegExp(idPattern);
const validId=value=>typeof value==='string'&&idExpression.test(value);
const validName=value=>typeof value==='string'&&value.trim().length>0&&value.length<=120;

export const canvasOpenTool={
 name:'layerscene_open_canvas',
 description:'为当前 Codex 聊天打开完整叠境工程画布，可按明确的工程和界面名称或标识定位。返回成功后请在当前聊天右侧打开返回的 url。继续创作前按 workflow.skillFile 读取本次核实的入口规则。出现 workflowIssue 时可继续查看工程，请先恢复规则再发起相关创作。',
 inputSchema:{type:'object',properties:{
  projectId:{type:'string',pattern:idPattern,description:'用户明确指定的叠境工程标识'},
  projectName:{type:'string',minLength:1,maxLength:120,description:'用户明确指定的完整叠境工程名称'},
  pageId:{type:'string',pattern:idPattern,description:'该工程内用户明确指定的界面标识'},
  pageName:{type:'string',minLength:1,maxLength:120,description:'该工程内用户明确指定的完整界面名称'},
  view:{type:'string',enum:['layers','versions'],description:'用户明确要求编辑分层或查看图版时指定'},
  nodeId:{type:'string',pattern:idPattern,description:'已核对并明确指定的图版节点标识'},
  materialPurpose:{type:'string',enum:['import','restyle'],description:'聊天已明确用途但尚未选素材路径时，直接进入素材选择'},
  currentCanvasUrl:{type:'string',description:'宿主实际显示的当前聊天右侧叠境画布完整地址'},
  recentCanvasUrl:{type:'string',description:'可从当前聊天的实际打开记录核实的最近叠境画布完整地址'}
 },additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

function verifiedAddress(origin,value,allowResume=false){
 if(typeof value!=='string')return null;
 try{return canvasTarget(origin,value,{allowResume,keepDeliveryReceipt:true}).url;}catch{return null;}
}

export async function openCanvas(origin,args,api){
 const {projectId,projectName,pageId,pageName,currentCanvasUrl,recentCanvasUrl,materialPurpose,view,nodeId}=args;
 const explicitProject=projectId||projectName,explicitView=view!==undefined||nodeId!==undefined;
 if(Object.keys(args).some(key=>!Object.hasOwn(canvasOpenTool.inputSchema.properties,key))||
  materialPurpose!==undefined&&!canvasOpenTool.inputSchema.properties.materialPurpose.enum.includes(materialPurpose)||
  view!==undefined&&!canvasOpenTool.inputSchema.properties.view.enum.includes(view)||
  [projectId,pageId,nodeId].some(value=>value!==undefined&&!validId(value))||
  [projectName,pageName].some(value=>value!==undefined&&!validName(value))||
  projectId&&projectName||pageId&&pageName||(pageId||pageName)&&!(projectId||projectName)){
  throw new Error('请提供明确的叠境工程及其界面。每项请选择标识或完整名称。');
 }
 const health=await ensureCanvasEditor(origin,{feedback:true});
 if(health?.issue)return {url:origin.href,workflowIssue:health.issue};
 async function opened(url){
  if(health?.challenge){
   try{
    const {sealDesktopOffer}=await import('./desktop-session.mjs');
    const offer=await sealDesktopOffer(health.challenge);
    if(offer)await api('/api/canvas/connect-desktop',offer);
   }catch{
    // 桌面接入不可用时仍可查看和编辑工程，创建或提交任务继续遵守既有连接核验。
   }
  }
  try{
   const {workflow,workflowIssue}=await api('/api/canvas/open-workflow');
   return workflow?{url,workflow}:{url,workflowIssue:workflowIssue||'请重新检查随附的打开画布规则'};
  }catch{return {url,workflowIssue:'未能核对打开画布规则，请检查编辑器版本和连接后重试'};}
 }
 const current=verifiedAddress(origin,currentCanvasUrl),recent=verifiedAddress(origin,recentCanvasUrl,true);
 if(!explicitProject&&!materialPurpose&&!explicitView){
  if(current)return opened(current.href);
  const focused=recent?.searchParams.get('view')==='layers'||
   ['nodeId','componentSource','deliveryReceipt','restorationItem','screenReview'].some(key=>recent?.searchParams.has(key));
  if(focused)return opened(recent.href);
 }
 const url=new URL(origin);
 url.searchParams.set('canvas',(current??recent)?.searchParams.get('canvas')??randomUUID());
 if(explicitProject){
  let id=projectId;
  if(projectName){
   const matches=(await api('/api/projects')).filter(project=>project.name===projectName.trim());
   if(matches.length!==1)throw new Error(matches.length?'找到多个同名工程，请从工程列表核对后指定工程标识。':'未找到指定工程，请核对完整工程名称。');
   id=matches[0].id;
  }
  const query=new URLSearchParams({projectId:id});
  if(pageId)query.set('pageId',pageId);
  if(pageName)query.set('pageName',pageName.trim());
  const target=await api('/api/canvas/context?'+query);
  url.searchParams.set('projectId',id);
  if(target.page)url.searchParams.set('pageId',target.page.id);
 }else if(current?.searchParams.has('projectId')){
  url.searchParams.set('projectId',current.searchParams.get('projectId'));
  if(current.searchParams.has('pageId'))url.searchParams.set('pageId',current.searchParams.get('pageId'));
 }else if(recent?.searchParams.has('projectId')){
  if(!explicitView)url.searchParams.set('resume','1');
  url.searchParams.set('projectId',recent.searchParams.get('projectId'));
  if(recent.searchParams.has('pageId'))url.searchParams.set('pageId',recent.searchParams.get('pageId'));
 }
 if(explicitView){
  const id=url.searchParams.get('projectId'),page=url.searchParams.get('pageId');
  const selected=nodeId??(!explicitProject?(current??recent)?.searchParams.get('nodeId'):null);
  if(!id||selected&&!page)throw new Error('请先核对指定图版或分层所属的工程界面。');
  if(selected){
   const graph=await api('/api/projects/'+id+'/pages/'+page+'/image-version-canvas');
   if(!graph.nodes.some(node=>node.id===selected))throw new Error('在该界面中找不到指定图版。');
   url.searchParams.set('nodeId',selected);
  }
  if(view)url.searchParams.set('view',view);
 }
 if(materialPurpose)url.searchParams.set('materialPurpose',materialPurpose);
 return opened(url.href);
}
