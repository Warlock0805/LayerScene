import {canvasTarget} from './canvas-sources.mjs';
import {ensureCanvasEditor} from './editor-launch.mjs';
import {compactOption,checkCompact,compactRun} from './component-production-summary.mjs';

const id={type:'string',pattern:'^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$'};
const sha256={type:'string',pattern:'^[a-f0-9]{64}$'};
const path={type:'string',description:'本机绝对路径'};
const componentIds={type:'array',minItems:1,maxItems:200,uniqueItems:true,items:{type:'string',pattern:'^C[0-9]{2,3}$'}};
const scopeFields={projectId:id,pageId:id,sourceVersionId:id,sourceSha256:sha256,filePath:path,
 revisionId:id,listPath:{...path,description:'原 skill 确认和实际制作使用的冻结清单路径'},listSha256:sha256,listVersion:{type:'integer',minimum:1},componentIds};
export const componentProductionTool={
 name:'layerscene_component_production',
 description:'prepare 核对画布范围。用户已确认制作并授权委派后，用 handoff 取得任务包，按返回命令 assign，每图一名全新上下文执行者连续制作该图全部授权成员，只传包路径、摘要、taskId 和必要操作。图片执行者用任务包命令 take，后续写入仅用该命令，先核对 workflowSource，再按 take 绑定的内置版本执行，禁止读取个人 Skill。每次 alpha 另用全新执行者。旧任务未交接时在初始化后、首个调用前用 start 绑定原目录。日常传 compact:true，进度自动回接，按需 progress 查摘要、usage 查统计、sync 手动核对原账本。恢复仅沿原任务。',
 inputSchema:{type:'object',additionalProperties:false,required:['action'],properties:{
  action:{type:'string',enum:['prepare','start','sync','handoff','progress','usage']},
  compact:compactOption,taskId:sha256,packageSha256:sha256,
  canvasUrl:{type:'string',description:'从当前右侧组件观察复制的完整定位'},
  componentIds:{...componentIds,description:'仅在用户明确指定范围时填写，默认使用画布点选成员或所选修订全部成员'},
  target:{type:'object',additionalProperties:false,required:Object.keys(scopeFields),properties:{...scopeFields,
   productionListSha256:{...sha256,description:'批次实际制作子清单的原字节摘要'},productionPlanDigest:sha256,authorityListPath:{...path,description:'画布观察与后续修订使用的源图同级权威清单路径'},approvalId:id},description:'prepare 返回的原目标'},
  outputDirectory:{...path,description:'图级切图目录。handoff 续作沿原目录，start 须已初始化原契约。'},
  requestId:{...sha256,description:'start 返回的原请求标识'}
 }},
 annotations:{readOnlyHint:false,destructiveHint:false}
};

export async function useComponentProduction(origin,{action,canvasUrl,compact,...input},api){
 checkCompact(compact);
 const fields={prepare:['componentIds'],start:['target','outputDirectory','taskId','packageSha256'],sync:['requestId'],
  handoff:['componentIds','outputDirectory'],progress:['requestId','taskId'],usage:['requestId']};
 const query=action==='progress'||action==='usage';
 const digest=value=>typeof value==='string'&&new RegExp(sha256.pattern).test(value);
 if(!Object.hasOwn(fields,action)||Object.keys(input).some(key=>!fields[action].includes(key)))
  throw new Error('请提供原制作操作及其对应的参数。');
 if(query&&(Object.keys(input).length!==1||!digest(input.requestId??input.taskId)))
  throw new Error('请提供原制作请求或任务标识。');
 if(action==='start'&&('taskId' in input||'packageSha256' in input)&&(!digest(input.taskId)||!digest(input.packageSha256)))
  throw new Error('请同时提供任务标识和任务包摘要。');
 const selected=action==='prepare'||action==='handoff';
 const canvas=canvasUrl===undefined&&!selected?null:canvasTarget(origin,canvasUrl);
 if(selected){
  const {url,projectId,pageId}=canvas;
  if(!projectId||!pageId||url.searchParams.has('canvasPreview'))
   throw new Error('请定位当前右侧画布中用于制作的工程和界面。');
  const componentApproval=url.searchParams.get('componentApproval');
  Object.assign(input,{projectId,pageId,sourceVersionId:url.searchParams.get('componentSource'),componentApproval,
   componentRevision:url.searchParams.get('componentRevision'),componentId:!componentApproval&&input.componentIds===undefined?url.searchParams.get('componentId'):null});
 }
 await ensureCanvasEditor(origin);
 const path='/api/canvas/component-production/'+action;
 if(query)return api(path+'?'+new URLSearchParams(input),undefined,{},AbortSignal.timeout(45000));
 const result=await api(path,input,{},AbortSignal.timeout(45000));
 if(action==='handoff')return result;
 if(action==='prepare'){
  // 已确认时 approval.members 与所选成员相同，保留完整授权，不重复发送观察内容。
  if(compact&&result.approval?.members)return {target:result.target,approval:result.approval,...(result.workflowSource?{workflowSource:result.workflowSource}:{})};
  return result;
 }
 const response=compact?compactRun(result):result;
 if(!canvas)return response;
 const {target}=result,url=new URL(origin);
 const selectors={canvas:canvas.url.searchParams.get('canvas'),projectId:target.projectId,pageId:target.pageId,
  componentSource:target.sourceVersionId,componentRevision:target.revisionId,
  componentId:target.componentIds.length===1?target.componentIds[0]:null,componentApproval:target.approvalId};
 for(const [key,value] of Object.entries(selectors))if(value)url.searchParams.set(key,value);
 return {...response,originalPageUrl:url.href};
}
