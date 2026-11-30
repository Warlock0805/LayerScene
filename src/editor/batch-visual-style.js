import {lstat,readFile} from 'node:fs/promises';
import {isAbsolute,join} from 'node:path';
import {digest} from './reference-planning.js';
import {ProjectError} from './project-service.js';
import {visualPageState} from './page-state.js';

const skillFiles=['SKILL.md','references/screen-checkpoints.md','references/prompt-templates.md','references/workflow-state.md','references/output-contract.md'];
const independent=new Set(['loading','full_screen_base']);
const dependent=new Set(['shared_frame_page','same_family_variant','modal_panel','floating_reward_overlay','guide_overlay']);
const fields=['current','shared','lower','occluded','changes'];
const fail=message=>{throw new ProjectError(message,409);};
const text=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;

export async function readBatchStyleSkill(directory){
 if(!isAbsolute(directory??''))fail('请在当前 Codex 宿主安装 change-ui-style。');
 try{return await Promise.all(skillFiles.map(async name=>{
  const path=join(directory,name),file=await lstat(path);
  if(!file.isFile()||file.size>256*1024)throw Error(name);
  return {name,path,sha256:digest(await readFile(path))};
 }));}catch{fail('change-ui-style 或所需规则文件不可读。请恢复宿主 Skill 后重新准备批次。');}
}

export const batchStylePlanInstructions=[
 '在本工程主聊天使用 $change-ui-style 处理已确认的整批界面。阶段为只读预处理，图片生成上限为 0，不建立另一个调用台账，不改工程。',
 '读取 context.skillFiles 指定的 SKILL.md 和专项规则，逐一核对文件 SHA-256。每组最多查看 8 张原图，实际查看 context.pages 每项 source 及必要的 references。分组观察后合并成一份计划再回写。以实际画面、遮挡和状态识别类型，文件名仅作定位。参考图的业务内容不属于本页。',
 '为每页填 kind、family、current（本层可见要素、确切文案和状态）、shared（通用区）、lower（下层）、occluded（被遮挡）、changes（允许变化的区域，依赖页不可填整屏）和 style（本页具体画法与适用风格锚点）。同族扩展、弹窗、引导及变体用同族底图，填写同批 pages 或 reusableBases 的真实 basePageId；没有可靠底图则在 blockedReason 说明原因，叠境会按本页原图独立处理。多状态页面逐级继承。仅同族新增内容需要时把 includeStyle 设为 true。',
 'Loading 逐项列明实际加载条、进度、文字、合规信息与现有控件。引导逐项列明蒙层、提示、手势方向和被高亮目标，写明哪些界面随底层一起压暗。对照目标原图与底图对应原图确认共享区域和未变状态；复用现有候选时实际查看 reusableBases 对应已验收版本。',
 '向当前信封的精确 callback.url 认证 POST。Bearer 使用当前 callback.token，仅在本机脚本内使用。JSON 为 {requestId,targetThreadId,status:"completed",response:"批次逐页计划已核对",source:{host:真实宿主,interface:"change-ui-style",responseId:实际回复标识},result:{planDigest:context.planDigest,imageCalls:0,pages:[{pageId,sourceSha256,kind,family,current,shared,lower,occluded,changes,style,basePageId?,blockedReason?,includeStyle?}]}}。每个 pageId 和 sourceSha256 必须来自本批实际查看的 source。kind 取 loading、full_screen_base、shared_frame_page、same_family_variant、modal_panel、floating_reward_overlay 或 guide_overlay。',
 '无法看图或读规则时用同一回调报告失败和具体原因。不得调用生图、推断未见内容、另投此次原请求或新建聊天。',
].join('\n');

export function validateBatchStylePlan(context,value){
 if(value?.planDigest!==context.planDigest||value.imageCalls!==0||!Array.isArray(value.pages)||value.pages.length!==context.pages.length)
  fail('需回传与本次冻结清单一致的完整逐页计划，生图调用必须为 0。');
 const inputs=new Map(context.pages.map(page=>[page.pageId,page.source.sha256]));
 const pages=new Map();
 for(const row of value.pages){
  if(!row||!inputs.has(row.pageId)||inputs.get(row.pageId)!==row.sourceSha256||pages.has(row.pageId)||!text(row.family,120)||!text(row.style,1200)||
     !fields.every(field=>Array.isArray(row[field])&&row[field].length<=80&&row[field].every(item=>text(item,240)))||!row.current.length||
     row.includeStyle!==undefined&&typeof row.includeStyle!=='boolean')fail('逐页规格无效或原图摘要不符。');
  if(independent.has(row.kind)){
   if(row.basePageId||row.blockedReason)fail('独立界面须使用本页原图，不能依赖其他页面。');
  }else if(!dependent.has(row.kind)||!row.changes.length||row.changes.some(region=>/^(?:全屏|整屏|整张|整个界面|全部画布|full)$/i.test(region.trim()))||
     row.basePageId===row.pageId||!(text(row.basePageId,200)||text(row.blockedReason,320))||row.basePageId&&row.blockedReason)
   fail('共享界面、变体或浮层需记录实际变化区域，并指定可核对的同族底图或说明缺少底图的原因。');
  pages.set(row.pageId,{pageId:row.pageId,sourceSha256:row.sourceSha256,kind:row.kind,family:row.family.trim(),style:row.style.trim(),
   ...Object.fromEntries(fields.map(field=>[field,row[field].map(item=>item.trim())])),...(row.basePageId?{basePageId:row.basePageId}:{}),
   ...(row.blockedReason?{blockedReason:row.blockedReason.trim()}:{}),...(row.includeStyle?{includeStyle:true}:{})});
 }
 const reusable=new Map((context.reusableBases??[]).map(base=>[base.pageId,base]));
 const bases=new Map(context.pages.map(page=>[page.pageId,page]));
 for(const row of pages.values()){
  const seen=new Set([row.pageId]);
  let next=row;
  while(next.basePageId){
   if(seen.has(next.basePageId))fail('同族底图依赖形成循环。');
   seen.add(next.basePageId);
   const base=pages.get(next.basePageId),external=reusable.get(next.basePageId);
   const baseKind=base?.kind??external?.kind;
   if((base&&base.family!==row.family)||!base&&!external||baseKind==='loading'||
      ['modal_panel','floating_reward_overlay','guide_overlay'].includes(next.kind)&&baseKind&&!['full_screen_base','shared_frame_page'].includes(baseKind))
    fail('底图须来自本工程可用的同族页面，浮层须使用完整功能页。');
   const target=bases.get(next.pageId),basis=base?bases.get(base.pageId):external;
   if(basis.styleBasis!==target.styleBasis||basis.width!==target.requested.width||basis.height!==target.requested.height)
    fail('同族底图的批准风格或画布尺寸与目标页面不一致。');
   if(!base)break;
   next=base;
  }
 }
 return [...pages.values()];
}

export function effectiveBatchStylePage(review,pageId){
 const spec=review.stylePlan?.pages?.find(item=>item.pageId===pageId);
 if(!spec||!review.dispatchQueue?.independentPageIds?.includes(pageId))return spec;
 const {basePageId,blockedReason,...page}=spec;
 return {...page,independentSource:true};
}

export function stylePageForApproval(project,approvalId){
 for(const batch of project.batchVisualCreation?.batches??[]){
  const review=batch.reviews.find(item=>item.styleWorkflow&&item.members.some(member=>member.approvalId===approvalId&&member.input.structureReference&&!member.input.detailTarget));
  if(review){const member=review.members.find(item=>item.approvalId===approvalId);return {review,member,spec:effectiveBatchStylePage(review,member.source.pageId)};}
 }
}

export function approvedStyleBase(project,review,spec){
 if(!spec?.basePageId)return null;
 const member=review.members.find(item=>item.source.pageId===spec.basePageId),state=project.visualDrafts;
 const external=review.stylePlan?.reusableBases?.find(item=>item.pageId===spec.basePageId);
 const page=project.pages.find(item=>item.id===spec.basePageId);
 if(!page)return null;
 const baseSpec=effectiveBatchStylePage(review,page.id);
 if(baseSpec?.blockedReason)return null;
 const requiredParent=baseSpec?.basePageId?approvedStyleBase(project,review,baseSpec):null;
 if(baseSpec?.basePageId&&!requiredParent)return null;
 const selected=external&&visualPageState(project,page.id).selection?.candidateId;
 for(const candidate of (state?.candidates??[]).toReversed()){
  if(candidate.pageId!==spec.basePageId||candidate.canvasReview?.status!=='pass'||project.visualSourceTrash?.includes(candidate.id))continue;
  const attempt=state.attempts.find(item=>item.id===candidate.attemptId);
  if((attempt?.context?.pageSourceReplacementId??null)!==(page.sourceImageReplacement?.referenceId??null))continue;
  if(requiredParent&&(attempt?.context?.batchStyle?.base?.id!==requiredParent.id||attempt.context.batchStyle.base.sha256!==requiredParent.sha256))continue;
  if(member?.approvalId&&member.approvalId===candidate.approvalId||selected===candidate.id&&external.candidateId===candidate.id&&external.sha256===candidate.sha256)return candidate;
 }
 return null;
}

export function stylePageInstructions(spec,{revision=false,hasBase=false}={}){
 if(revision)return [`按 change-ui-style 修订本页（${spec.kind}）。以第 1 张候选为编辑底图，只处理本次列出的缺陷，保护范围外的功能、状态、层级与外观。`];
 const sections=[['本层和关键文案／状态',spec.current],['共享区域',spec.shared],['下层界面',spec.lower],['被遮挡区',spec.occluded],['允许改动的区域',spec.changes]];
 return [`按 change-ui-style 的逐页规格处理。本页类型：${spec.kind}。`,
  ...sections.filter(([,items])=>items.length).map(([label,items])=>`${label}：${items.join('；')}。`),
  ...(hasBase?['在已验收同族底图上直接编辑整张画布。继承共享区域和下层界面，只在列明区域制作本页内容；遵循原图的前后遮挡，保留其余状态。']:
    ['按本页原图的功能和状态重绘当前层已列出的可见内容。参考图中的其他业务控件不属于本页，禁止新增入口。']),
  ...(spec.independentSource?['以本页原图为唯一功能和状态依据独立重绘。按原图保留可见下层、蒙层、遮挡和层级；被遮挡区域保持遮挡。'] : []),
  ...(spec.kind==='guide_overlay'?['逐项保留原引导的蒙层、提示、手势指向、目标高亮及其遮挡，底层控件随原蒙层压暗。']:[]),
  `本页风格：${spec.style}。`];
}
