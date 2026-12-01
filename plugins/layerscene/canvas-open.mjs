import {randomUUID} from 'node:crypto';
import {ensureCanvasEditor} from './editor-launch.mjs';

const idPattern='^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
const idExpression=new RegExp(idPattern);
const validId=value=>typeof value==='string'&&idExpression.test(value);

export const canvasOpenTool={
 name:'layerscene_open_canvas',
 description:'为当前 Codex 聊天准备完整叠境编辑器的本机地址。无参数时打开工程列表。返回成功后请在当前聊天右侧打开返回的 url。',
 inputSchema:{type:'object',properties:{
  projectId:{type:'string',pattern:idPattern,description:'用户明确指定的叠境工程标识'},
  pageId:{type:'string',pattern:idPattern,description:'该工程内用户明确指定的界面标识'}
 },additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function openCanvas(origin,args){
 const {projectId,pageId}=args;
 if(Object.keys(args).some(key=>key!=='projectId'&&key!=='pageId')||
  projectId!==undefined&&!validId(projectId)||pageId!==undefined&&(!validId(pageId)||!projectId)){
  throw new Error('请提供明确的叠境工程及其界面标识。打开工程列表时请省略参数。');
 }
 await ensureCanvasEditor(origin);
 const url=new URL(origin);
 url.searchParams.set('canvas',randomUUID());
 if(projectId)url.searchParams.set('projectId',projectId);
 if(pageId)url.searchParams.set('pageId',pageId);
 return {url:url.href};
}
