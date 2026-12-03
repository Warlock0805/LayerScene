import {canvasTarget} from './canvas-sources.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';

const id={type:'string',pattern:'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$'};
const sha256={type:'string',pattern:'^[a-f0-9]{64}$'};
const path={type:'string',description:'本机绝对路径'};
const componentIds={type:'array',minItems:1,maxItems:200,uniqueItems:true,items:{type:'string',pattern:'^C[0-9]{2,3}$'}};
const scopeFields={projectId:id,pageId:id,sourceVersionId:id,sourceSha256:sha256,filePath:path,
 revisionId:id,listPath:{...path,description:'原 skill 确认和实际制作使用的冻结清单路径'},listSha256:sha256,listVersion:{type:'integer',minimum:1},componentIds};
export const componentProductionTool={
 name:'layerscene_component_production',
 description:'连接右侧画布与 black-white-pair-ui-assets 的原组件制作。prepare 核对所选图片、清单修订和成员。用户确认后由原 skill 初始化，在首个调用前用 start 绑定原目录。“sync”按原请求回接原账本、候选、失败和经审核交付的 PNG。',
 inputSchema:{type:'object',additionalProperties:false,required:['action'],properties:{
  action:{type:'string',enum:['prepare','start','sync']},
  canvasUrl:{type:'string',description:'从当前右侧组件观察复制的完整定位'},
  componentIds:{...componentIds,description:'仅在用户明确指定范围时填写，默认使用画布点选成员或所选修订全部成员'},
  target:{type:'object',additionalProperties:false,required:Object.keys(scopeFields),properties:{...scopeFields,
   authorityListPath:{...path,description:'画布观察与后续修订使用的源图同级权威清单路径'},approvalId:id},description:'prepare 返回的原目标'},
  outputDirectory:{...path,description:'经原 skill 初始化的图级切图目录，包含 two-stage-contract.json'},
  requestId:{...sha256,description:'start 返回的原请求标识'}
 }},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function useComponentProduction(origin,{action,canvasUrl,...input},api){
 const fields={prepare:['componentIds'],start:['target','outputDirectory'],sync:['requestId']};
 if(!Object.hasOwn(fields,action)||Object.keys(input).some(key=>!fields[action].includes(key)))
  throw new Error('请提供原制作操作及其对应的参数。');
 const canvas=canvasUrl===undefined&&action!=='prepare'?null:canvasTarget(origin,canvasUrl);
 if(action==='prepare'){
  const {url,projectId,pageId}=canvas;
  if(!projectId||!pageId||url.searchParams.has('canvasPreview'))
   throw new Error('请定位当前右侧画布中用于制作的工程和界面。');
  const componentApproval=url.searchParams.get('componentApproval');
  Object.assign(input,{projectId,pageId,sourceVersionId:url.searchParams.get('componentSource'),componentApproval,
   componentRevision:url.searchParams.get('componentRevision'),componentId:!componentApproval&&input.componentIds===undefined?url.searchParams.get('componentId'):null});
 }
 await ensureCanvasEditor(origin);
 const result=await api('/api/canvas/component-production/'+action,input,{},AbortSignal.timeout(45000));
 if(!canvas||action==='prepare')return result;
 const {target}=result,url=new URL(origin);
 const selectors={canvas:canvas.url.searchParams.get('canvas'),projectId:target.projectId,pageId:target.pageId,
  componentSource:target.sourceVersionId,componentRevision:target.revisionId,
  componentId:target.componentIds.length===1?target.componentIds[0]:null,componentApproval:target.approvalId};
 for(const [key,value] of Object.entries(selectors))if(value)url.searchParams.set(key,value);
 return {...result,originalPageUrl:url.href};
}
