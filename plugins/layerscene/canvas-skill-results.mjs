import {canvasTarget} from './canvas-sources.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';

export const openSkillResultsTool={
 name:'layerscene_open_skill_results',
 description:'从用户指定目录查看两个原 skill 的已有成果，核对原图、清单、候选和已交付文件，并在当前叠境工程记住该目录。返回当前聊天右侧应打开的 url。',
 inputSchema:{type:'object',additionalProperties:false,required:['canvasUrl','directory'],properties:{
  canvasUrl:{type:'string',description:'当前右侧已经核对工程的完整画布地址'},
  directory:{type:'string',description:'用户指定的本机素材目录绝对路径，应包含需要核对的源图、清单和原制作记录'}
 }},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function openSkillResults(origin,{canvasUrl,directory,...extra},api){
 if(typeof directory!=='string'||!directory.trim()||Object.keys(extra).length)
  throw new Error('请提供用户指定的原 skill 素材目录。');
 const {url,projectId,pageId}=canvasTarget(origin,canvasUrl);
 if(!projectId||url.searchParams.has('canvasPreview'))throw new Error('请先定位右侧画布中要登记成果的工程。');
 await ensureCanvasEditor(origin);
 const result=await api('/api/canvas/skill-results',{projectId,pageId,directory},{},AbortSignal.timeout(120000));
 const view=new URL(origin);
 for(const [key,value] of Object.entries({canvas:url.searchParams.get('canvas'),projectId,pageId,canvasSkillResults:result.registrationId}))
  if(value)view.searchParams.set(key,value);
 return {...result,url:view.href};
}
