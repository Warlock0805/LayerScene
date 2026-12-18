import {assertDirectionDispatch,directionReplacementFor} from './direction-replacement.js';
import {assertNewProductionApproval,assertProductionDispatch,withWorkflowAdmission} from './workflow-task-control.js';
import { constants, copyFileSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { ProjectError } from './project-service.js';
import { digest } from './reference-planning.js';
import { pngSize } from './png.js';
import { guardRedesignInput, guardRedesignVisualApproval, guardRedesignRequest, guardRedesignSelection } from './scene-redesign.js';
import { batchVisualRepairIssues,batchVisualRepairPolicy,batchVisualRetryControls,cancelledBatchVisualApproval,canvasReviewHasUnconfirmedRequirements,canvasReviewIssueRows,legacyVisualScreenshotFunctions,matchesVisualDetailSource,pausedBatchVisualApproval,requiresCanvasRestyleReview,visualCanvasFit,visualCanvasReviewPending,visualDetailCandidate,visualDetailForkFor,visualDetailSourceFor,visualFunctionsForSource,visualPageState,visualRevisionParts,visualScreenshotFunctions,visualUnresolvedAttempt } from './page-state.js';
import { assertApprovalExecution, requestArtifact } from './portable-project.js';
import {effectiveProjectStyle} from './project-creative.js';
import { frozenStyleArtifacts } from './saved-styles.js';
import { stylePageFor } from './style-pages.js';
import { isVisualCandidateRemoved } from './page-state.js';
import { archivedReviewRequestId } from './routed-request-store.js';
import { scopedReferenceInput, checkScopedReference, isPrimaryScopedReference } from './scoped-references.js';
import { freezeDetailTarget, detailTargetPrompt } from './detail-target.js';
import {boundRestyleWorkflow} from './batch-restyle-skill.js';
import { batchLayoutContentRule, batchStyleReferenceRule, freezeVisualPreservation, customVisualPreservation, assertVisualSource, assertVisualCandidateReviewed, visualReviewResult, visualArtifact, visualCandidateSourceConflict, canvasRevisionReview, canvasRestyleReview, canvasRestyleReviewResult, quickVisualUsesFrozenImage, matchesVisualSourcePage, visualDisplayRule, visualRegionalLayoutRule, visualSourcePageDigest } from './visual-preservation.js';
import { visualDetailSourceConflict } from '../../public/editor/detail-target.js';
import {hostImageCapacity,withHostImageAdmission} from './host-image-capacity.js';
import {archiveNativeVisualReturn,decodeVisualPng,installVisualReturnFile,readVisualReturn,visualReturnParametersFile,visualReturnProtocol} from './visual-return.js';
import {approvedStyleBase,stylePageForApproval,stylePageInstructions} from './batch-visual-style.js';

const clone=value=>structuredClone(value);
const text=(value,max=10000)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const fail=(message,status=400)=>{throw new ProjectError(message,status);};
const visualFinishDetails=[
 '未要求重排的控件保留原顺序和位置。单改控件外观时在原槽位内完成，保持相邻入口完整。',
 '图标突出可辨认的功能主体。角色和场景主体先用清楚的轮廓和大色块组织形体，再刻画标志性特征和关键材质细节。',
 '远景用大色块和清楚的明暗关系交代远近，保留场景识别所需的轮廓和层次。控件之间及文字、数值和主按钮周围留出干净空间。',
 '主体保留体积明暗、结构转折和接触阴影。同类控件统一光照、描边和投影，各种材质保留实际尺寸下可辨的纹理、反光和边缘软硬。',
 '精简无关碎纹、多余叠框和重复亮边。装饰服务于功能识别、风格表达或状态反馈，集中在少数关键位置，省略无关建筑、道具、浮雕、粒子和光轨。',
 '主要视觉焦点保留细致刻画，最强高光优先服务主操作、选中态和重要反馈。',
].join('');
const visualFinishPrompt='以本次需求和选定参考为准，按游戏内实际显示尺寸绘制。有底图时，逐项保留未要求改动的功能入口、文案以及选中、完成和锁定状态。'+visualDisplayRule+visualFinishDetails;
const sourceFunctionDefaults=new Set([visualScreenshotFunctions,legacyVisualScreenshotFunctions,'实际查看原图并保留其中全部页面功能、普通文字与数值。']);

function visualImageRole(image,redrawControls,revision,{batch,lockContent}){
 const {purpose,scope,notes,primary}=image;
 if(purpose==='family-base')return revision?'已验收的同族底图，仅用于校对共享区域和未变化内容。实际编辑第 1 张候选。':
  '已验收的同族底图，是本次唯一编辑底稿。保持共享区域、未变化内容及其视觉语言。';
 if(purpose==='revision-source')return '本次实际修改底图（所选生成版本）。在这张图上落实本次要求，保持其余功能、状态、布局与外观。';
 if(purpose==='layout-source'&&lockContent)return '本页原图，作为本页功能、文案和状态的依据。';
 if(purpose==='layout-source')return '原图，用于保留功能与状态。保留资源图标的含义和对应的数字展示，保持区域提醒、选中与锁定状态。本次要求明确改动的内容按要求更新。';
 const whole=!scope||scope==='整个界面';
 const label=purpose==='content'?'功能与状态参考':purpose==='style'?'整体风格参考':purpose==='layout'?'结构参考':'局部组件参考';
 const guidance=purpose==='style'?(batch?batchStyleReferenceRule:revision?'为本次明确修改目标在适用范围内提供外观依据':whole?'决定整张图的外观':'决定指定范围的外观'):
  purpose==='layout'?(revision?'仅为本次要求调整的目标提供位置、尺寸或层级依据':visualRegionalLayoutRule)+'。作为结构参考时，本图的配色、边框、雕饰、字形和光轨均排除在外观依据之外':
  purpose==='content'?'只核对本次要求涉及的功能、数量、身份、文案、数值和状态。布局与外观按修改底图、本次要求及其专用参考执行':'决定指定组件的造型和材质';
 const controls=!batch&&purpose==='style'&&whole&&redrawControls?
  '。标题、主按钮、两侧图标和底栏等实际存在的控件，逐项按本图的边框粗细、底板配色、字形、材质及光效重绘':'';
 const scopeNote=scope&&(revision||!whole||notes||primary)?`。适用范围：${scope}`:'';
 return `${label}，${guidance}${controls}${scopeNote}${notes?'。要求：'+notes:''}${primary?'。本范围主要参考':''}。`;
}
function archivedCanvasReviewTask(record,candidate){
 const c=record.context,target={width:c.input.width,height:c.input.height},original={width:candidate.width,height:candidate.height};
 const {mode}=visualCanvasFit(target,original);
 const scope={requestId:record.requestId,inputDigest:c.inputDigest,candidate:{path:candidate.path,sha256:candidate.sha256},
  canvasDisplay:{target,original,mode},
  requirements:{functions:c.input.functions,visualRequirements:c.input.visualRequirements,instructions:c.input.creationControls?.instructions,revision:c.revisionMessage},
  images:c.canvasReview.images,checks:c.canvasReview.checks};
 return {kind:'archived-visual-review',imageCalls:0,message:[
  '你在本回合负责独立视觉审核。当前审核任务对应用户已批准并已归档的整体视觉稿，本回合的授权范围是只读查看以下冻结图片并返回逐项结论。',
  '尺寸、布局和可读性按画布适配后的显示效果核对。canvasDisplay 记录目标尺寸、原 PNG 尺寸和适配方式：exact 按比例铺满，cover 等比铺满并居中裁切，contain 等比缩放后居中完整显示。等比适配后满足目标要求时，原 PNG 像素宽高不同可通过。仅将实际发生的裁切遮挡、边缘内容缺失、留边导致的目标不符或其他违反明确要求的情况判为失败。',
  '核对候选与每张参考图的 SHA-256，再用 view_image 实际逐张查看。按 checks 给出每项 status（pass、failed、uncertain 或 advice）和实际观察 evidence，必要时给出最多 180 字的 revisionInstruction。同一处可独立修订的偏差在相关检查项使用相同的 issueKey。原审核复核项 prior-issues 只重复其他检查中已列出的偏差时，填写 duplicateIssueKeys，列出这些问题的 issueKey。若仍有仅该项发现的问题，请明确写出具体偏差。',
  ...(c.canvasReview.checks.some(check=>check.id==='display-details')?['全部必审要求满足时，对应必审项填 pass，状态含义与相对次序相同的显示差异可在 display-details 填 advice。违反明确要求、进度状态错误或参考图内容串入时，在对应必审项填 failed 并注明位置。该口径也用于逐页规格和原审核复核。']:[]),
  ...(c.approval?.repairPolicy===batchVisualRepairPolicy?['如果阻断项能在本页已批准范围内修复，填写 revisionInstruction，明确位置、目标和改动。暂时无法确认的项目标记 uncertain。叠境只会自动修订有明确修订指令的阻断项。']:[]),
  '返回 JSON，包含 role=independent-reviewer、method=actual-image-comparison、实际 reviewerId、inputDigest、candidateSha256、已实际核对的 sourceSha256s。items 是以检查编号为键的对象，例如 {"layout":{"status":"pass","evidence":"实际观察"}}。仅在此回合回复审核结果。图片调用上限为 0，文件与画布操作由叠境处理。',
  JSON.stringify(scope),
 ].join('\n')};
}
export async function frozenVisualStyleReferences(service,id,input){
 if(input.savedStyle?.id!==input.savedStyleId)fail('已保存风格版本与需求不符，请重新选择',409);
 return frozenStyleArtifacts(service,id,input.savedStyle);
}
// 当前会话 image_gen.imagegen 的实际参数；画布尺寸只进入提示词。
export const visualToolContract={tool:'image_gen.imagegen',schemaVersion:'2026-10-31-session',properties:{prompt:'string',referenced_image_paths:'string[]?',num_last_images_to_include:'number?',transparent_background:'boolean'},referenceRule:'referenced_image_paths 与 num_last_images_to_include 互斥；新图均省略',responseSchema:'unknown'};
export function createVisualDrafts(service,planning,{generatedImagesRoot}={}) {
 const preparing=new Map(),preparingPages=new Set(),selecting=new Map();
 const state=(id,pageId)=>{const p=service.current(id);p.visualDrafts??={input:null,approvals:[],attempts:[],requests:[],candidates:[],selection:null};return pageId?visualPageState(p,pageId):p.visualDrafts;};
 const inputFor=(s,pageId)=>visualPageState({visualDrafts:s},pageId).input;
 const inputByDigest=(s,value)=>{const match=value.pageId?inputFor(s,value.pageId):[s.input,...Object.values(s.pageInputs??{})].find(i=>i?.digest===value.inputDigest);return match&&inputFor(s,match.pageId)?.digest===match.digest?match:null;};
 const changed=async id=>{service.current(id).revision++;await service.save(id);return clone(service.current(id));};
 function assertFrozenBatchStyle(project,context){
  const frozen=context.batchStyle;
  if(!frozen)return;
  const scope=stylePageForApproval(project,context.approvalId);
  if(!scope?.spec||scope.review.stylePlan.digest!==frozen.planDigest||scope.review.cancelledAt)fail('整批逐页计划已变化或停止，请核对原批次。',409);
  // 已派发的历史请求沿原冻结范围归档。新请求按逐页规格核对底图。
  if(frozen.independentSource){
   if(!scope.review.dispatchQueue?.independentPageIds?.includes(context.pageId))fail('本页的底图依据已变化，请核对原批次。',409);
   return;
  }
  if(!frozen.base)return;
  const base=approvedStyleBase(project,scope.review,scope.spec);
  if(base?.id!==frozen.base.id||base.sha256!==frozen.base.sha256)fail('同族底图已更改，请按新底图重新核对当前页面。',409);
 }
 function assertDetailBranchSource(project,page,input){
  const source=input?.detailTarget?.source;
  if(!page?.visualDetailBranch||source?.kind!=='candidate'||page.visualDetailBranch.source.id!==source.id)return null;
  const candidate=visualDetailCandidate(project,page,source.id);
  if(!matchesVisualDetailSource(candidate,source))fail('独立局部修改的原图或具体版本已变化，请核对工程中的原记录',409);
  return candidate;
 }
 const imageFile=(id,file)=>{if(typeof file!=='string'||isAbsolute(file))fail('视觉图片文件须属于当前工程',409);const root=resolve(service.directory(id)),path=resolve(root,file),within=relative(root,path);if(!within||within.startsWith('..')||isAbsolute(within))fail('视觉图片文件须属于当前工程',409);return path;};
 async function checkedStructureReference(id, frozen) {
  const project=service.current(id),fields=['id','role','sha256','width','height','file'],local=await requestArtifact(service,id,frozen);
  const matches=()=>{const ref=planning.state(id).references.find(r=>r.id===frozen?.id);return ref&&frozen.role==='structure'&&fields.every(k=>ref[k]===frozen[k])&&(project.portableRecovery||service.dataMigration||ref.path===frozen.path)&&isAbsolute(local.path)&&resolve(service.directory(id),frozen.file)===resolve(local.path);};
  if(!matches())fail('上传结构参考的角色、摘要、尺寸或原图路径已变化，请恢复原输入后核对',409);
  const bytes=await planning.image(id,frozen.id),size=pngSize(bytes);
  if(service.current(id)!==project||!matches()||digest(bytes)!==frozen.sha256||size.width!==frozen.width||size.height!==frozen.height)fail('上传结构参考与冻结原图的摘要或尺寸不符，停止视觉调用',409);
 }
 async function saveInput(id,value,{validateOnly=false,layeredSource=false}={}) {
  const {revisionOf,revisionRegion}=value;
  if(revisionOf!==undefined){
   if(!text(revisionOf,100)||!text(value.visualRequirements,4000))fail('请选择生成版本并填写4000字以内的本次修改要求');
   const project=service.current(id),page=service.pageFor(project,value.pageId);
   if(stylePageFor(project,page.id))fail('请在正式风格页面已批准的视觉探索范围内修订',409);
   value={pageId:page.id,width:page.width,height:page.height,sourceCandidateId:revisionOf,
    functions:visualScreenshotFunctions,visualRequirements:value.visualRequirements,
    referenceBindings:value.referenceBindings??[],referenceResolutions:value.referenceResolutions??[]};
  }
  if(value.referenceBindings===undefined){const usage=planning.state(id).pageReferenceUsages?.[value.pageId];if(usage)value={...value,...usage};}
  if(!layeredSource)guardRedesignInput(service,id,value);
  const inherited=!value.savedStyleId&&!revisionOf&&!value.detailTarget&&value.creationControls?.style!=='preserve'&&effectiveProjectStyle(service.current(id),value.pageId);
  if(inherited)value={...value,savedStyleId:inherited.id};
  const missing=[];
  if(!Number.isInteger(value.width)||value.width<1||value.width>8192)missing.push('目标宽度（1 至 8192 的整数）');
  if(!Number.isInteger(value.height)||value.height<1||value.height>8192)missing.push('目标高度（1 至 8192 的整数）');
  if(!text(value.functions))missing.push('功能内容（页面元素、文案与数值）');
  if(!value.creationControls&&!revisionOf&&!value.detailTarget&&value.savedStyleId&&value.structureReferenceId)
   value={...value,creationControls:{style:'change',layout:service.current(id).projectStyles?.production?.layout==='in_place'?'preserve':'change'}};
  const controls=value.creationControls??(value.detailTarget?{style:'preserve',layout:'preserve'}:null);
  if(controls){
   if(!['preserve','change'].includes(controls.style)||!['preserve','change'].includes(controls.layout))fail('请选择风格与布局各自的保留或修改方式');
   if(controls.instructions!==undefined&&(typeof controls.instructions!=='string'||controls.instructions.length>10000))fail('创作或修改要求须为10000字以内的文字');
   if(controls.text!==undefined&&!['preserve','change'].includes(controls.text))fail('请选择文字的保留或修改方式');
   if(controls.text==='change'&&controls.style==='preserve'&&!value.detailTarget&&!text(controls.instructions))fail('请补充本次文字修改要求');
   if(controls.layoutRequirements!==undefined&&(typeof controls.layoutRequirements!=='string'||controls.layoutRequirements.length>10000))fail('布局要求须为10000字以内的文字');
   if(controls.style==='preserve'&&controls.layout==='preserve'&&controls.text!=='change'&&!value.detailTarget)fail('当前风格与布局均保留，请指定需要修改的一项或进入细节修改');
   if(value.detailTarget&&(controls.style!=='preserve'||controls.layout!=='preserve'))fail('细节修改保留整体风格与布局，请将具体变化写入目标与修改意见');
  }
  if((!controls||controls.style==='change')&&!text(value.visualRequirements)&&!value.savedStyleId&&!(Array.isArray(value.referenceBindings)&&value.referenceBindings.some(b=>b?.purpose==='style'&&b.scope==='整个界面')))missing.push('视觉要求（配色、材质或风格方向）');
  if(missing.length)fail(`请补充：${missing.join('；')}`);
  const p=service.current(id),page=service.pageFor(p,value.pageId),s=state(id);
  if((page.width!==value.width||page.height!==value.height)&&page.instances.length)fail('生图目标尺寸须与当前画布一致。请先在画布上方选择「调整画布尺寸」。');
  const body={pageId:page.id,width:value.width,height:value.height,functions:value.functions.trim(),visualRequirements:controls?.style==='preserve'?'':value.visualRequirements?.trim()??''};
  if(controls)body.creationControls={style:controls.style,layout:controls.layout,layoutRequirements:controls.layoutRequirements?.trim()??'',...(controls.text==='change'?{text:'change'}:{}),...(controls.instructions?.trim()?{instructions:controls.instructions.trim()}:{})};
  if(value.sourceCandidateId!==undefined){
   if(value.structureReferenceId||value.detailTarget)fail('请选择一个整图创作原图');
   const candidate=visualPageState(p,page.id).candidates.find(c=>c.id===value.sourceCandidateId&&!isVisualCandidateRemoved(p,page,c.id));
   if(!candidate)fail('请选择当前界面的生成版本作为原图');
   const source=visualDetailSourceFor(candidate);
   if(digest(await image(id,candidate.id))!==source.sha256||service.current(id)!==p||isVisualCandidateRemoved(p,page,candidate.id)||!matchesVisualDetailSource(candidate,source))fail('保存期间生成版本已变化，请重新选择原图',409);
   body.sourceCandidateId=candidate.id;body.sourceCandidate=source;
   body.functions=visualFunctionsForSource(body.functions,candidate.id,controls?.text);
   if(revisionOf!==undefined){
    body.revisionOf=candidate.id;
    if(revisionRegion!==undefined)body.revisionRegion=freezeDetailTarget({kind:'region',description:body.visualRequirements,region:revisionRegion},source).region;
   }
  }
  if(value.structureReferenceId&&!value.detailTarget?.sourceCandidateId){
   const ref=planning.state(id).references.find(r=>r.id===value.structureReferenceId&&!r.deletedAt&&r.role==='structure');
   if(!ref)fail('请选择已上传的有效截图结构参考');
   await checkedStructureReference(id,ref);
   if(service.current(id)!==p)fail('保存期间工程已变化，请重新核对截图与输入',409);
   body.structureReferenceId=ref.id;body.structureReference=clone(ref);
   body.functions=visualFunctionsForSource(body.functions,ref.id,controls?.text);
  }
  Object.assign(body,await scopedReferenceInput(service,planning,id,value,{revision:revisionOf!==undefined}));
  if(service.current(id)!==p)fail('保存期间工程已变化，请重新核对参考与输入',409);
  if(value.savedStyleId){
   const style=inherited?structuredClone(inherited):validateOnly?await service.globalStyles.current(value.savedStyleId,id):await service.globalStyles.freeze(value.savedStyleId,id);
   if(inherited)await frozenStyleArtifacts(service,id,style);
   if(service.current(id)!==p)fail('保存期间工程已变化，请重新选择风格',409);
   if(value.expectedSavedStyleDigest!==undefined&&value.expectedSavedStyleDigest!==(style.libraryDigest??style.digest))
    fail('所选风格已更新，请重新预览并选择风格版本',409);
   body.savedStyleId=value.savedStyleId;body.savedStyle=style;
  }
  if(value.detailTarget?.sourceCandidateId){
   const candidate=visualDetailCandidate(p,page,value.detailTarget.sourceCandidateId);
   if(!candidate||isVisualCandidateRemoved(p,page,candidate.id))fail('请选择可用的视觉稿版本，或先恢复已删除的局部修改原图',409);
   await image(id,candidate.id);if(service.current(id)!==p||isVisualCandidateRemoved(p,page,candidate.id))fail('保存期间工程已变化，请重新选择局部原版本',409);body.sourceCandidateId=candidate.id;
  }
  if(controls&&(controls.layout==='preserve'||controls.style==='preserve'&&!body.savedStyle)&&!body.structureReference){
   const selected=visualPageState(p,page.id).selection,candidate=s.candidates.find(c=>c.id===selected?.candidateId);
   if(candidate&&!isVisualCandidateRemoved(p,page,candidate.id)&&!body.sourceCandidateId){await image(id,candidate.id);if(service.current(id)!==p||isVisualCandidateRemoved(p,page,candidate.id))fail('保存期间工程已变化，请重新选择视觉依据',409);body.sourceCandidateId=candidate.id;}
  }
  if(value.detailTarget){
   const candidate=s.candidates.find(c=>c.id===body.sourceCandidateId),ref=body.structureReference;
   const source=candidate?visualDetailSourceFor(candidate):ref?{kind:'reference',id:ref.id,interfaceVersionId:ref.source?.candidateId??ref.id,file:ref.file,sha256:ref.sha256,width:ref.width,height:ref.height}:null;
   body.detailTarget=freezeDetailTarget(value.detailTarget,source);
  }
  body.preservation=freezeVisualPreservation(service,id,{...page,width:value.width,height:value.height},body,value.preservation);
  for(const layer of body.preservation.layers)if(layer.instance.type==='image')layer.assetSha256=digest(await service.asset(id,layer.instance.versionId));
  if(controls?.layout==='preserve'&&!(layeredSource&&page.instances.some(n=>n.type==='image'))&&!body.structureReference&&!body.sourceCandidateId&&!body.referenceBindings?.some(b=>b.purpose==='layout'&&b.scope==='整个界面'))fail('保留布局需要可读取的原界面截图或已采用视觉稿，请先选择布局依据');
  if(controls?.style==='preserve'&&!(layeredSource&&page.instances.some(n=>n.type==='image'))&&!body.structureReference&&!body.sourceCandidateId&&!body.savedStyle&&!body.referenceBindings?.some(b=>b.purpose==='style'&&b.scope==='整个界面')&&!stylePageFor(p,page.id))fail('保留风格需要可读取的原界面截图、已采用视觉稿或已选风格，请先选择风格依据');
  if(validateOnly)return clone(body);
  const previous={input:s.input,pageInput:s.pageInputs?.[page.id],width:page.width,height:page.height,revision:p.revision},nextInput={...body,digest:digest(body)};
  s.pageInputs??={};if(s.input)s.pageInputs[s.input.pageId]??=clone(s.input);
  s.input=nextInput;s.pageInputs[page.id]=clone(s.input);page.width=value.width;page.height=value.height;
  try{return await changed(id);}catch(error){
   if(s.input===nextInput)s.input=previous.input;
   if(s.pageInputs[page.id]?.digest===nextInput.digest){if(previous.pageInput)s.pageInputs[page.id]=previous.pageInput;else delete s.pageInputs[page.id];if(page.width===value.width&&page.height===value.height){page.width=previous.width;page.height=previous.height;}}
   if(p.revision===previous.revision+1)p.revision=previous.revision;
   throw error;
  }
 }
 async function forkDetail(id,value){return service.candidateOperation(id,async()=>{
  if(typeof value.operationId!=='string'||!/^[-\w]{1,100}$/.test(value.operationId)||typeof value.pageId!=='string')fail('请选择原界面并提供稳定的操作标识');
  const p=service.current(id),s=state(id),kind='fork-visual-detail';
  const operation={operationId:value.operationId,pageId:value.pageId,inputDigest:value.inputDigest};
  const sameOperation=p.pageOperations?.find(record=>record.operationId===operation.operationId);
  if(sameOperation&&(sameOperation.kind!==kind||!isDeepStrictEqual(sameOperation.input,operation)))fail('此操作已有其他范围，请核对原记录',409);
  const prior=sameOperation??visualDetailForkFor(p,operation.pageId,operation.inputDigest);
  if(prior){
   if(!p.pages.some(page=>page.id===prior.pageId))fail('原独立局部修改页面已移出当前画布，请通过重做或恢复页面找回',409);
   return {project:clone(p),pageId:prior.pageId};
  }
  const sourcePage=service.pageFor(p,value.pageId),input=inputFor(s,sourcePage.id),source=input?.detailTarget?.source;
  if(input?.digest!==value.inputDigest||source?.kind!=='candidate'||!input.preservation||!visualUnresolvedAttempt(p,sourcePage.id))fail('请核对仍待处理的原视觉请求，并先保存基于具体视觉版本的局部修改需求',409);
  const conflict=visualDetailSourceConflict(input);
  if(conflict)fail(conflict,409);
  const ownCandidate=()=>visualPageState(p,sourcePage.id).candidates.find(c=>c.id===source.id);
  const candidate=ownCandidate();
  if(!matchesVisualDetailSource(candidate,source))fail('所选视觉稿图片或版本已变化，请重新核对原图',409);
  await image(id,candidate.id);
  const validate=()=>{
   if(service.current(id)!==p||p.revision!==revision||!p.pages.includes(sourcePage)||inputFor(s,sourcePage.id)?.digest!==input.digest||!visualUnresolvedAttempt(p,sourcePage.id)||!matchesVisualDetailSource(ownCandidate(),source))fail('原页面的需求、视觉稿或请求状态已变化，请重新核对',409);
  };
  const {digest:previousDigest,preservation,...original}=input,revision=p.revision;
  validate();
  const binding=p.conversationBindings.interfaces.find(v=>v.pageIds.includes(sourcePage.id));
  const page=service.appendPage({...p,pages:[...p.pages]},{name:sourcePage.name.slice(0,110)+' · 局部修改',width:input.width,height:input.height});
  page.visualDetailBranch={sourcePageId:sourcePage.id,inputDigest:previousDigest,source:clone(source)};
  const record={operationId:operation.operationId,kind,input:operation,pageId:page.id};
  const body={...clone(original),pageId:page.id};
  body.preservation=freezeVisualPreservation(service,id,page,body,{rules:preservation.rules});
  const visualDetailFork={page,input:{...body,digest:digest(body)},record,interfaceId:binding.id};
  return {project:await service.save(id,{visualDetailFork,validate}),pageId:page.id};
 });}
 async function approve(id,value,{batch=false,repairPolicy}={}) {
  const s=state(id),input=inputByDigest(s,value);
  if(!input||value.inputDigest!==input.digest)fail('文字输入已变化，请保存并审阅当前输入后确认',409);
  const detailConflict=visualDetailSourceConflict(input);
  if(detailConflict)fail(detailConflict,409);
  assertVisualSource(service,id,input,{approval:value});
  if(guardRedesignVisualApproval(service,id,{...value,pageId:input.pageId})){await service.save(id);return clone(service.current(id));}
  if(!text(value.scope,2000))fail('请明确本次整体视觉稿探索范围');
  if(!Number.isInteger(value.maxCalls)||value.maxCalls<1||value.maxCalls>20)fail('视觉稿调用上限须为 1 至 20 的整数');
  if(!text(value.stopCondition,2000))fail('请填写视觉稿探索停止条件');
  if(!['user','agent-validation'].includes(value.actor)||!['production','validation'].includes(value.purpose)||!text(value.authorizationEvidence,2000))fail('请记录实际确认者、用途及授权依据');
  if(value.actor==='agent-validation'&&value.purpose!=='validation')fail('代理验收确认须使用验收用途');
  const autoRepair=value.autoRepair===true;
  const batchRepair=batch&&repairPolicy===batchVisualRepairPolicy;
  if(autoRepair&&(value.actor!=='user'||value.purpose!=='production'||value.authorizationSource!=='local-editor-explicit-confirmation'||
    !batchRepair&&(input.detailTarget||!input.revisionOf&&value.canvasLayer!==true)))fail('自动修订须由用户确认本次生图或修订的完整次数');
  if(value.canvasLayer===true&&(!autoRepair&&value.maxCalls!==1||value.actor!=='user'||input.detailTarget))fail('直接生图须由用户确认探索范围与调用次数');
  if(value.authorizationSource!==undefined&&!['prior-chat-approval','local-editor-explicit-confirmation'].includes(value.authorizationSource))fail('授权来源须为既有聊天批准或编辑器明确确认');
  const project=service.current(id),page=project.pages.find(p=>p.id===input.pageId),branchSource=assertDetailBranchSource(project,page,input);
  if(branchSource){
   await image(id,branchSource.id);
   if(service.current(id)!==project||!project.pages.includes(page)||inputFor(s,page.id)?.digest!==input.digest)fail('核对原图期间页面需求已变化，请重新审阅范围与预算',409);
   assertDetailBranchSource(project,page,input);
  }
  await service.globalStyles.checkNewUse(id,input);
  if(service.current(id)!==project||inputFor(s,page.id)?.digest!==input.digest)fail('工程或创作要求已变化，请重新审阅范围与预算',409);
  const approval={id:randomUUID(),inputDigest:input.digest,input:clone(input),scope:value.scope,maxCalls:value.maxCalls,stopCondition:value.stopCondition,actor:value.actor,purpose:value.purpose,authorizationSource:value.authorizationSource??'local-editor-explicit-confirmation',authorizationEvidence:value.authorizationEvidence,callAuthorized:value.actor==='user',toolContract:clone(visualToolContract),createdAt:new Date().toISOString()};
  if(value.canvasLayer===true)approval.canvasLayer=true;
  if(autoRepair)approval.autoRepair=true;
  if(autoRepair&&batchRepair)approval.repairPolicy=repairPolicy;
  if(batch)approval.batch=true;
  const revision=project.revision;
  s.approvals.push(approval);
  try{return await changed(id);}catch(error){
   if(service.current(id)===project){s.approvals=s.approvals.filter(a=>a.id!==approval.id);if(project.revision===revision+1)project.revision=revision;}
   throw error;
  }
 }
 async function image(id,candidateId,{original=false}={}) {
  const candidate=state(id).candidates.find(c=>c.id===candidateId);if(!candidate)fail('视觉稿候选不存在',404);
  const artifact=original?candidate:visualArtifact(candidate);
  let bytes;try{bytes=await readFile(imageFile(id,artifact.file));}catch(error){if(error.code==='ENOENT')fail(`视觉稿图片缺失：${artifact.file}，请恢复对应 PNG`,404);throw error;}if(digest(bytes)!==artifact.sha256)fail('视觉稿 PNG 摘要不符，请恢复对应原图',409);return bytes;
 }
 function archivedReviewCandidate({projectId,pageId,candidateId}){
  const s=state(projectId),candidate=s.candidates.find(item=>item.id===candidateId&&item.pageId===pageId);
  const record=candidate&&s.requests.find(item=>item.requestId===candidate.requestId);
  const attempt=candidate&&s.attempts.find(item=>item.id===candidate.attemptId&&item.requestId===record?.requestId);
  if(!record?.context?.canvasReview||!attempt?.dispatchedAt||record.context.attemptId!==attempt.id||
   record.context.approvalId!==candidate.approvalId||record.context.inputDigest!==candidate.inputDigest)
   fail('缺少本候选的原审核范围或原生图调用记录，无法补审。',409);
  assertAvailableCandidate(service.current(projectId),pageId,candidate.id);
  return {candidate,record};
 }
 function archivedReviewInput(scope){
  const {candidate,record}=archivedReviewCandidate(scope);
  const task=archivedCanvasReviewTask(record,candidate);
  return {record,request:{requestId:archivedReviewRequestId(candidate.id),targetThreadId:record.targetThreadId,
   text:task.message,context:{kind:task.kind,imageCalls:0,...scope,originalRequestId:record.requestId,candidateSha256:candidate.sha256}}};
 }
 async function prepareArchivedReview(input){
  const {projectId,candidateId}=input.context,project=service.current(projectId);
  const {candidate,record}=archivedReviewCandidate(input.context);
  if(!visualCanvasReviewPending(candidate))fail('本候选已有独立审核结论。',409);
  if(candidate.awaitingCanvasReview&&['running','queued','submitting'].includes(record.status)&&
   Date.now()<Date.parse(record.responseWait?.expiresAt))fail('原独立审核仍在进行，请等待回执。',409);
  await Promise.all([image(projectId,candidateId,{original:true}),readVisualReturn(candidate.rawResultPath,candidate.rawResultSha256)]);
  assertCurrentCandidate(projectId,project,candidate);
  return {context:input.context};
 }
 async function acceptArchivedReview(job,event){
  const {projectId:id,candidateId,originalRequestId,candidateSha256}=job.context;
  const result=await service.candidateOperation(id,async()=>{
   const project=service.current(id),{candidate,record}=archivedReviewCandidate(job.context);
   if(record.requestId!==originalRequestId||candidate.sha256!==candidateSha256)fail('补审与已归档原请求或候选不符',409);
   const verdict=canvasRestyleReviewResult(record.context,candidate.sha256,record.execution?.executorId,event.result?.canvasReview);
   if(!verdict.reviewerId||visualCanvasReviewPending({canvasReview:verdict}))fail('补审需要原候选及全部参考图的独立核对证据',409);
   if(!visualCanvasReviewPending(candidate))return {candidateId,status:candidate.canvasReview.status};
   const [png]=await Promise.all([image(id,candidateId,{original:true}),readVisualReturn(candidate.rawResultPath,candidate.rawResultSha256)]);
   assertCurrentCandidate(id,project,candidate);
   if(!visualCanvasReviewPending(candidate))return {candidateId,status:candidate.canvasReview.status};
   const {canvasReview,awaitingCanvasReview}=candidate,revision=project.revision;
   candidate.canvasReview=verdict;
   candidate.supplementalCanvasReview=true;
   delete candidate.awaitingCanvasReview;
   try{await changed(id);}catch(error){
    candidate.canvasReview=canvasReview;
    delete candidate.supplementalCanvasReview;
    if(awaitingCanvasReview)candidate.awaitingCanvasReview=true;
    if(project.revision===revision+1)project.revision=revision;
    throw error;
   }
   if(verdict.status==='pass'&&record.context.approval.canvasLayer)return {record,candidate,png};
   return {candidateId,status:verdict.status};
  });
  return result.record?finishCanvas(result.record,result.candidate,result.png):result;
 }
 function assertAvailableCandidate(project,pageId,candidateId){
  if(isVisualCandidateRemoved(project,service.pageFor(project,pageId),candidateId))fail('该图版已删除，请先恢复。',409);
 }
 function assertCurrentCandidate(id,project,candidate,pageId=candidate.pageId){
  if(service.current(id)!==project||!project.visualDrafts?.candidates.includes(candidate))fail('核对期间工程或候选版本已变化，请重新查看视觉稿',409);
  assertAvailableCandidate(project,pageId,candidate.id);
 }
 async function review(id,value){return service.candidateOperation(id,async()=>{
  const project=service.current(id),s=state(id),candidate=s.candidates.find(c=>c.id===value.candidateId),input=s.attempts.find(a=>a.id===candidate?.attemptId)?.context?.input;
  if(!candidate||!input)fail('待审核视觉稿不存在',404);
  assertAvailableCandidate(project,input.pageId,candidate.id);
  assertVisualSource(service,id,input,{candidate});
  await image(id,candidate.id);
  await checkPreservationAssets(id,input);
  assertCurrentCandidate(id,project,candidate,input.pageId);
  assertVisualSource(service,id,input,{candidate});
  candidate.preservationReview=visualReviewResult(service,candidate,input,value);
  candidate.reviewRequired=true;
  return changed(id);
 });}
 async function checkPreservationAssets(id,input,approval){
  const source=input.preservation?.source;
  if(source){
   let bytes;try{bytes=await readFile(imageFile(id,source.file));}catch(error){if(error.code==='ENOENT')fail('保留源图缺失，请恢复冻结原图后重新核对',409);throw error;}
   if(digest(bytes)!==source.sha256)fail('保留源图摘要已变化，请恢复冻结原图后重新核对',409);
  }
  if(quickVisualUsesFrozenImage(input,approval))return;
  for(const layer of input.preservation?.layers??[])if(layer.assetSha256&&digest(await service.asset(id,layer.instance.versionId))!==layer.assetSha256)fail('保留图层素材摘要已变化，请恢复对应原素材',409);
 }
 async function composition(id,value){return service.candidateOperation(id,async()=>{
  const project=service.current(id),s=state(id),candidate=s.candidates.find(c=>c.id===value.candidateId),input=s.attempts.find(a=>a.id===candidate?.attemptId)?.context?.input,contract=input?.preservation;
  if(!candidate||!contract?.region||!contract.source)fail('请先冻结有准确矩形及源图的细节修改',409);
  assertAvailableCandidate(project,input.pageId,candidate.id);
  assertVisualSource(service,id,input);
  const source=await readFile(imageFile(id,contract.source.file)),original=await image(id,candidate.id,{original:true});
  assertCurrentCandidate(id,project,candidate);
  assertVisualSource(service,id,input);
  if(digest(source)!==contract.source.sha256)fail('组合原图摘要已变化，请恢复冻结源图',409);
  if(candidate.width!==contract.source.width||candidate.height!==contract.source.height)fail('候选与原图尺寸不同，无法精确组合；请保留原结果并核对范围',409);
  const page=service.pageFor(project,candidate.pageId),snapshot={candidateId:candidate.id,inputDigest:candidate.inputDigest,candidateSha256:candidate.sha256,sourceSha256:contract.source.sha256,region:clone(contract.region),pageDigest:visualSourcePageDigest(page),layout:{width:candidate.width,height:candidate.height,layers:[{id:'source',type:'image',versionId:'source',x:0,y:0,width:candidate.width,height:candidate.height,rotation:0,effectiveVisible:true},{id:'candidate',type:'image',versionId:'candidate',x:0,y:0,width:candidate.width,height:candidate.height,rotation:0,clip:clone(contract.region),effectiveVisible:true}]},assets:[{versionId:'source',png:source.toString('base64')},{versionId:'candidate',png:original.toString('base64')}]};
  candidate.compositionRequest={digest:digest(snapshot),pageDigest:snapshot.pageDigest,sourceSha256:snapshot.sourceSha256,candidateSha256:candidate.sha256};await service.save(id);
  return {...snapshot,snapshotDigest:digest(snapshot)};
 });}
 async function finishComposition(id,value){return service.candidateOperation(id,async()=>{
  const project=service.current(id),s=state(id),candidate=s.candidates.find(c=>c.id===value.candidateId),input=s.attempts.find(a=>a.id===candidate?.attemptId)?.context?.input,request=candidate?.compositionRequest;
  const checkSnapshot=()=>{
   if(!request||!input?.preservation||candidate.compositionRequest!==request||request.digest!==value.snapshotDigest||
    value.inputDigest!==candidate.inputDigest||request.candidateSha256!==candidate.sha256)
    fail('组合快照或画布版本已变化，请重新组合',409);
   const page=service.pageFor(project,candidate.pageId);
   assertAvailableCandidate(project,page.id,candidate.id);
   if(!matchesVisualSourcePage(page,{digest:request.pageDigest,snapshot:input.preservation.sourcePage.snapshot}))
    fail('组合快照或画布版本已变化，请重新组合',409);
  };
  checkSnapshot();
  assertVisualSource(service,id,input);const original=await image(id,candidate.id,{original:true}),source=await readFile(imageFile(id,input.preservation.source.file));
  assertCurrentCandidate(id,project,candidate);
  checkSnapshot();
  if(digest(original)!==request.candidateSha256||digest(source)!==request.sourceSha256)fail('原图或原始返回已变化，组合停止',409);
  const png=Buffer.from(value.png??'','base64'),size=pngSize(png);if(size.width!==candidate.width||size.height!==candidate.height)fail('组合结果尺寸与冻结源图不符',409);
  const file=`visual-drafts/${candidate.attemptId}/composite-${request.digest}.png`,path=resolve(service.directory(id),file),sha256=digest(png);
  const temporary=join(dirname(path),`composite-${randomUUID()}.tmp`);
  const validate=()=>{assertCurrentCandidate(id,project,candidate);checkSnapshot();};
  await writeFile(temporary,png,{flag:'wx'}).catch(async error=>{
   if(error.code!=='EEXIST')await rm(temporary,{force:true}).catch(()=>{});
   throw error;
  });
  try{
   validate();
   // 最后一次快照校验和正式文件、候选记录发布处于同一同步窗口。
   try{copyFileSync(temporary,path,constants.COPYFILE_EXCL);}catch(error){
    if(error.code!=='EEXIST')throw error;
    if(digest(await readFile(path))!==sha256)fail('此组合快照已保存其他图片，请核对已保存结果',409);
    validate();
   }
   const effective={file,path,sha256,...size,snapshotDigest:request.digest,sourceSha256:request.sourceSha256,originalSha256:candidate.sha256,region:clone(input.preservation.region)};
   if(candidate.effective?.sha256!==effective.sha256)delete candidate.preservationReview;
   candidate.effective=effective;
   return await changed(id);
  }finally{await rm(temporary,{force:true}).catch(()=>{});}
 });}
 async function select(id,value) {
  const operation=(selecting.get(id)??Promise.resolve()).catch(()=>{}).then(()=>selectCandidate(id,value));selecting.set(id,operation);
  try{return await operation;}finally{if(selecting.get(id)===operation)selecting.delete(id);}
 }
 async function restoreInput(id,value) {
  return service.candidateOperation(id,async()=>{
   const p=service.current(id),s=state(id),candidate=s.candidates.find(c=>c.id===value.candidateId),attempt=s.attempts.find(a=>a.id===candidate?.attemptId),frozen=attempt?.context;
   if(!candidate||!frozen?.input)fail('该候选缺少原始输入记录，请恢复原工程请求记录',409);
   const page=service.pageFor(p,value.pageId??frozen.pageId),previousInputDigest=inputFor(s,page.id)?.digest;
   if(page.id!==frozen.pageId)fail('历史视觉稿不属于当前界面',409);
   assertAvailableCandidate(p,page.id,candidate.id);
   guardRedesignInput(service,id,frozen.input);
   if(page.instances.length&&(page.width!==frozen.input.width||page.height!==frozen.input.height))fail('当前图层画布与历史尺寸不同，请先核对已有图层',409);
   await image(id,candidate.id);
   if(service.current(id)!==p||inputFor(state(id),page.id)?.digest!==previousInputDigest)fail('恢复期间工程或页面输入已变化，请重新核对版本',409);
   assertAvailableCandidate(p,page.id,candidate.id);
   s.input=clone(frozen.input);(s.pageInputs??={})[page.id]=clone(frozen.input);
   s.restoredRevision={pageId:page.id,candidateId:candidate.id,parentCandidateId:frozen.parentCandidateId??null,revisionMessage:frozen.revisionMessage??null,revisionScope:frozen.revisionScope??null};
   (s.pageRestoredRevisions??={})[page.id]=clone(s.restoredRevision);
   page.width=frozen.input.width;page.height=frozen.input.height;
   return changed(id);
  });
 }
 async function selectCandidate(id,value) {
  const project=service.current(id),s=state(id),candidate=s.candidates.find(c=>c.id===value.candidateId),input=inputByDigest(s,value);
  guardRedesignSelection(service,id,value.candidateId,input?.pageId);
  if(!input||!visualPageState(service.current(id),input.pageId).candidates.some(c=>c.id===candidate?.id)||candidate.inputDigest!==input.digest||value.inputDigest!==input.digest)fail('候选与当前输入不符，请先核对尺寸、功能及视觉范围',409);
  assertAvailableCandidate(project,input.pageId,candidate.id);
  if(input.revisionOf&&candidate.canvasReview?.status!=='pass')fail('修订版须通过独立审核后再采用',409);
  if(value.actor!=='user'||!text(value.confirmationEvidence,2000))fail('请选择并记录用户对该视觉稿版本的明确确认');
  const {file,sha256}=visualArtifact(candidate),stillCurrent=()=>{
   assertCurrentCandidate(id,project,candidate,input.pageId);
   assertFrozenBatchStyle(project,s.attempts.find(attempt=>attempt.id===candidate.attemptId)?.context??{});
   const artifact=visualArtifact(candidate);
   if(inputFor(s,input.pageId)?.digest!==input.digest||artifact.file!==file||artifact.sha256!==sha256)fail('采用期间页面输入或视觉稿图片已变化，请重新核对',409);
   assertVisualSource(service,id,input,{candidate});
  };
  assertVisualSource(service,id,input,{candidate});
  await checkPreservationAssets(id,input);
  stillCurrent();
  if(value.review){const frozen=s.attempts.find(a=>a.id===candidate.attemptId)?.context?.input;candidate.preservationReview=visualReviewResult(service,candidate,frozen,value.review);await changed(id);}
  stillCurrent();
  assertVisualCandidateReviewed(service,id,candidate);
  const bytes=await image(id,candidate.id),plan=planning.state(id);
  stillCurrent();
  let reference=plan.references.find(r=>r.source?.kind==='visual-draft'&&r.source.candidateId===candidate.id);
  if(reference&&reference.sha256!==visualArtifact(candidate).sha256)fail('已采用视觉依据与实际组合不一致，请核对原版本',409);
  if(!reference){await planning.upload(id,{name:`视觉稿-${s.candidates.indexOf(candidate)+1}.png`,role:'structure',png:bytes.toString('base64')});stillCurrent();reference=plan.references.at(-1);reference.source={kind:'visual-draft',candidateId:candidate.id,attemptId:candidate.attemptId,inputDigest:candidate.inputDigest,rawResultPath:candidate.rawResultPath,originalSha256:candidate.sha256,...(candidate.effective?{compositionSnapshotDigest:candidate.effective.snapshotDigest}:{})};}
  guardRedesignSelection(service,id,value.candidateId,input.pageId);
  stillCurrent();
  assertVisualCandidateReviewed(service,id,candidate);
  s.pageSelections??={};if(s.selection){const old=s.candidates.find(c=>c.id===s.selection.candidateId),oldPage=s.selection.pageId??s.attempts.find(a=>a.id===old?.attemptId)?.context?.pageId;if(oldPage)s.pageSelections[oldPage]??=clone(s.selection);}
  if(visualPageState(project,input.pageId).selection?.candidateId!==candidate.id)service.bumpTargets(id,service.pageFor(project,input.pageId).instances.map(i=>i.id));
  candidate.acceptedSourceTargets=Object.fromEntries((input.preservation?.layers??[]).map(({instance})=>[instance.id,service.targetVersion(id,service.pageFor(project,input.pageId).instances.find(n=>n.id===instance.id))]));
  s.selection={pageId:input.pageId,candidateId:candidate.id,referenceId:reference.id,inputDigest:input.digest,target:{width:input.width,height:input.height},actor:value.actor,confirmationEvidence:value.confirmationEvidence,confirmedAt:new Date().toISOString()};s.pageSelections[input.pageId]=clone(s.selection);
  plan.draft=[...plan.versions].reverse().find(d=>d.basis.pageId===input.pageId&&(d.basis.interfaceVersionId??plan.references.find(r=>r.id===d.basis.visualBasis?.referenceId)?.source?.candidateId)===candidate.id)??null;
  candidate.status='user-confirmed';return changed(id);
 }
 async function checkOriginalQueue(record){
  const c=record.context,id=c.projectId,s=state(id),attempt=s.attempts.find(item=>item.id===c.attemptId&&item.requestId===record.requestId);
  const approval=s.approvals.find(item=>item.id===c.approvalId),project=service.current(id);
  if(!attempt||attempt.dispatchedAt||attempt.completedAt||attempt.approvalId!==c.approvalId||attempt.requestDigest!==c.requestDigest||
     !approval?.callAuthorized||!isDeepStrictEqual(approval,c.approval)||inputFor(s,c.pageId)?.digest!==c.inputDigest||
     s.attempts.filter(a=>a.approvalId===approval.id&&a.dispatchedAt).length>=approval.maxCalls)
   fail('原视觉稿、输入、批准或剩余额度待核对',409);
  assertApprovalExecution(service,id,c.approvalId);
  assertDirectionDispatch(project,{...c,requestId:record.requestId});
  guardRedesignRequest(service,id,c.pageId);
  assertVisualSource(service,id,c.input,{approval});
  assertDetailBranchSource(project,service.pageFor(project,c.pageId),c.input);
  await checkPreservationAssets(id,c.input,approval);
  for(const binding of c.referenceBindings??[])await checkScopedReference(service,planning,id,binding.reference);
  if(inputFor(s,c.pageId)?.digest!==c.inputDigest||attempt.dispatchedAt)fail('核对期间原视觉稿范围或许可已有变化',409);
 }
 async function finishCanvas(record,candidate,png){
  const c=record.context,project=service.current(c.projectId),s=state(c.projectId);
  const newer=s.attempts.slice(s.attempts.findIndex(attempt=>attempt.id===c.attemptId)+1).some(item=>item.context?.pageId===c.pageId);
  let conflict=newer||!!directionReplacementFor(project,{...c,requestId:record.requestId})||inputFor(s,c.pageId)?.digest!==c.inputDigest;
  if(c.batchStyle)try{assertFrozenBatchStyle(project,c);}catch(error){if(error.status!==409)throw error;conflict=true;}
  if(candidate.awaitingCanvasReview)
   return {status:'awaiting-canvas-review',requestStatus:'running',candidateId:candidate.id,reviewTask:archivedCanvasReviewTask(record,candidate),message:'原图与完整返回已保存，等待独立审核。'};
  if(c.canvasReview&&candidate.canvasReview?.status!=='pass'){
   const failed=candidate.canvasReview?.status==='failed';
   return {status:failed?'review-failed':'review-unconfirmed',candidateId:candidate.id,
    message:failed?'逐项核对未通过，原图已保存。可查看具体问题并修订。':visualCanvasReviewPending(candidate)?
     '原图已保存，等待独立审核回传。':'独立审核已回传，部分检查仍需核实。'};
  }
  if(c.approval.canvasLayer&&!conflict){
   const placement=await service.placeVisualPng(c.projectId,candidate.id,png,quickVisualUsesFrozenImage(c.input,c.approval)?{width:c.input.width,height:c.input.height}:undefined);
   if(placement)return {status:'applied',candidateId:candidate.id,placement,message:'视觉稿已作为新图层放入原画布。'};
   conflict=true;
  }
  if(cancelledBatchVisualApproval(project,c.approvalId))
   return {status:'conflict',candidateId:candidate.id,message:'批量任务已取消，本次返回保留为候选。'};
  return {status:conflict?'conflict':'applied',candidateId:candidate.id,message:conflict?'画布或本次需求已变化，原返回保留为候选。':'视觉稿已保存原始返回及 PNG，请查看并明确选择版本；组件预算另行确认。'};
 }
 const hooks={
  async prepareRequest(value) {
   assertApprovalExecution(service,value.context?.projectId,value.context?.approvalId);
   const key=`${value.context?.projectId}:${value.requestId}`,signature=digest({text:value.text,context:value.context,targetThreadId:value.targetThreadId});
   const prior=preparing.get(key);if(prior){if(prior.signature!==signature)fail('此请求标识已用于其他视觉稿内容',409);return prior.promise;}
   const pageKey=`${value.context?.projectId}:${value.context?.pageId}`;if(preparingPages.has(pageKey))fail('原视觉稿请求仍在准备，请等待后核对已有记录');preparingPages.add(pageKey);
   const promise=prepare(value);preparing.set(key,{signature,promise});try{return await promise;}catch(error){preparing.delete(key);throw error;}finally{preparingPages.delete(pageKey);}
  },
  async progressRequest(record,event) {return withHostImageAdmission(service,()=>withWorkflowAdmission(service,record.context.projectId,async()=>{
   assertApprovalExecution(service,record.context.projectId,record.context.approvalId);
   const c=record.context,s=state(c.projectId),attempt=s.attempts.find(a=>a.id===c.attemptId),r=event.result;
   if(!r)return {status:'running',message:'聊天已开始处理；尚未取得实际生图执行授权。'};
   if(r.operation==='image-call-unconfirmed'){
    if(r.attemptId!==c.attemptId||r.requestDigest!==c.requestDigest||!attempt?.dispatchedAt||attempt.completedAt||record.pendingReturn||
       record.executionContract&&r.executorId!==record.execution?.executorId)fail('生图结果状态与原调用或执行者不符',409);
    return {status:'image-return-unconfirmed',requestStatus:'unknown',dispatchGranted:false,
     message:'已取得生图许可，但工具未返回可确认的结果。可核对原请求或打开原聊天。'};
   }
   const detailConflict=visualDetailSourceConflict(c.input);
   if(r.operation==='claim-dispatch'&&!attempt.dispatchedAt&&detailConflict)fail(detailConflict,409);
   if(r.operation==='claim-dispatch'){
    assertDirectionDispatch(service.current(c.projectId),{...c,requestId:record.requestId});
    assertProductionDispatch(service,'visual',record);
   }
   if(r.operation==='image-started'){
    if(!record.context.dialogueProductionIntentId)assertDirectionDispatch(service.current(c.projectId),{...c,requestId:record.requestId});
    if(r.attemptId!==attempt.id||!attempt.dispatchedAt||attempt.completedAt||typeof r.evidence!=='string'||!r.evidence.trim())fail('视觉工具实际开始须绑定已领取的原attempt及真实依据',409);
    attempt.startedAt??=new Date().toISOString();attempt.startEvidence??=r.evidence;await service.save(c.projectId);return {status:'image-started',dispatchGranted:false};
   }
   if(r.operation!=='claim-dispatch'||r.attemptId!==c.attemptId||r.inputDigest!==c.inputDigest||!isDeepStrictEqual(r.parameters,c.parameters))fail('执行握手与冻结 attempt、输入或实际参数不符',409);
   const automaticScopeChanged=()=>{
    if(!c.autoRepairOf&&!c.dialogueBatchRepair)return false;
    const current=service.current(c.projectId),scope=visualPageState(current,c.pageId),activePage=current.pages.find(item=>item.id===c.pageId);
    return !activePage||scope.input?.digest!==c.inputDigest||scope.approvals.findLast(a=>a.inputDigest===c.inputDigest)?.id!==c.approvalId||
     (activePage.sourceImageReplacement?.referenceId??null)!==c.pageSourceReplacementId||current.visualSourceTrash?.includes(c.parentCandidateId)||
     record.conversation&&service.conversationState(c.projectId,{pageId:c.pageId}).planning.current?.id!==record.conversation.bindingGeneration;
   };
   const automaticStopped={status:'auto-repair-scope-changed',requestStatus:'failed',dispatchGranted:false,message:'原图、需求或主聊天已变化，本次修订未生图。'};
   if(!attempt.dispatchedAt&&automaticScopeChanged())return automaticStopped;
   guardRedesignRequest(service,c.projectId,c.pageId);
   assertVisualSource(service,c.projectId,c.input,{approval:c.approval});
   const project=service.current(c.projectId),page=service.pageFor(project,c.pageId);
   assertDetailBranchSource(project,page,c.input);
   await checkPreservationAssets(c.projectId,c.input,c.approval);
   for(const binding of c.referenceBindings??[])await checkScopedReference(service,planning,c.projectId,binding.reference);
   if(c.creationSourceCandidate&&digest(await image(c.projectId,c.creationSourceCandidate.id))!==c.creationSourceCandidate.sha256)fail('创作依据与冻结原版本不符，停止调用',409);
   if(c.parentCandidate&&digest(await image(c.projectId,c.parentCandidate.id))!==c.parentCandidate.sha256)fail('修订参考与冻结原图不符，停止调用',409);
   if(c.savedStyle){
    const frozen=await frozenVisualStyleReferences(service,c.projectId,c.input);
    if(!isDeepStrictEqual(frozen,c.styleReferences))fail('已保存风格与冻结请求不符，请恢复图片与记录',409);
   }
   for(const ref of c.savedStyle?[]:c.styleReferences??[])await service.styleReference(c.projectId,{versionId:c.styleVersionId,referenceId:ref.id});
   const stylePage=stylePageFor(service.current(c.projectId),c.pageId);
   if(stylePage?.mode==='restyle'||c.styleCreationId){
    if(!stylePage||stylePage.mode!=='restyle'||stylePage.id!==c.styleCreationId||stylePage.digest!==c.styleCreationDigest||!isDeepStrictEqual(await requestArtifact(service,c.projectId,stylePage.structure),c.structureReference))fail('上传转换结构范围与冻结视觉请求不符，请核对原请求',409);
    await checkedStructureReference(c.projectId,c.structureReference);
    if(stylePageFor(service.current(c.projectId),c.pageId)!==stylePage||!isDeepStrictEqual(await requestArtifact(service,c.projectId,stylePage.structure),c.structureReference))fail('领取期间上传结构范围已变化，停止视觉调用',409);
   }else if(c.structureReference){
    const input=inputFor(s,c.pageId);
    if(!input?.structureReference||!isDeepStrictEqual(await requestArtifact(service,c.projectId,input.structureReference),c.structureReference))fail('截图与冻结视觉请求不符，请核对原请求',409);
    await checkedStructureReference(c.projectId,c.structureReference);
   }
   if(attempt.dispatchedAt)return {status:'already-claimed',dispatchGranted:false,message:'此调用已领取，禁止再次调用；先核对原返回。'};
   if(automaticScopeChanged())return automaticStopped;
   if(inputFor(s,c.pageId)?.digest!==c.inputDigest)fail('文字输入已变化，停止该旧范围调用并审阅当前范围',409);
   const approval=s.approvals.find(a=>a.id===c.approvalId);
   if(!approval?.callAuthorized||s.attempts.filter(a=>a.approvalId===c.approvalId&&a.dispatchedAt).length>=approval.maxCalls)fail('视觉稿预算不足，停止调用');
   if(!(await hostImageCapacity(service,{excludeVisualId:attempt.id,excludePlanningRequestId:record.requestId})).available)fail('设计与组件制作共享的两个图片执行位置已占用，等待原调用结束或核对未知记录',409);
   if(automaticScopeChanged())return automaticStopped;
   if(c.batchStyle)try{
    await boundRestyleWorkflow(service,c.batchStyle.workflow);
    assertFrozenBatchStyle(project,c);
    if(c.batchStyle.base&&digest(await image(c.projectId,c.batchStyle.base.id,{original:true}))!==c.batchStyle.base.sha256)
     fail('同族底图的原文件与逐页规格不一致。',409);
   }catch(error){
    if(error.status!==409&&error.status!==503&&error.code!=='ENOENT')throw error;
    return {status:'batch-style-basis-changed',requestStatus:'failed',dispatchGranted:false,
     message:error.code==='ENOENT'?'同族底图文件已缺失，本图尚未生图。':error.message};
   }
   if(record.responseWait?.status==='expired'||record.responseWait?.status==='waiting'&&Date.now()>=Date.parse(record.responseWait.expiresAt))
    fail('原视觉稿已超出生图许可领取时限，请核对原请求',409);
   attempt.dispatchedAt=new Date().toISOString();attempt.status='dispatched';attempt.actualParameters=clone(r.parameters);
   await service.save(c.projectId);
   return {status:'dispatch-authorized',dispatchGranted:true,attemptId:attempt.id,parameters:clone(c.parameters),storage:clone(c.storage),message:'仅本次响应授权执行一次冻结的内置生图调用；回执丢失时停止核对。'};
  }));},
  async onRecordChange(record) {
   assertApprovalExecution(service,record.context.projectId,record.context.approvalId);
   const s=state(record.context.projectId),prior=s.requests.find(r=>r.requestId===record.requestId);
   const {persisting,...safe}=record;if(safe.application){const {project,...application}=safe.application;safe.application=application;}
   if(prior)Object.assign(prior,clone(safe));else s.requests.push(clone(safe));
   const attempt=s.attempts.find(a=>a.id===record.context.attemptId);
   if(!attempt.candidateId&&['failed','unknown'].includes(record.status)){attempt.status=record.status;attempt.error=record.error;}
   else if(!attempt.dispatchedAt)attempt.status=record.status;
   await service.save(record.context.projectId);
  },
  async terminalProgressRequest(record,event){
   const c=record.context,r=event.result,id=c.projectId;
   const result=await service.candidateOperation(id,async()=>{
    assertApprovalExecution(service,id,c.approvalId);
    const original=record.application,project=service.current(id),s=state(id),attempt=s.attempts.find(item=>item.id===c.attemptId);
    const candidate=s.candidates.find(item=>item.id===r.candidateId&&item.attemptId===c.attemptId&&item.requestId===record.requestId);
    if(record.status!=='completed'||!c.canvasReview||!attempt?.dispatchedAt||!candidate?.canvasReview||
      candidate.id!==original?.candidateId||candidate.awaitingCanvasReview||r.projectId!==id||r.pageId!==c.pageId||
      r.attemptId!==c.attemptId||r.requestDigest!==c.requestDigest)fail('补审与已归档原请求或候选不符',409);
    const reviewed=canvasRestyleReviewResult(c,candidate.sha256,record.execution?.executorId,r.canvasReview);
    if(!reviewed.reviewerId)fail('补审需要原候选及全部参考图的独立核对证据',409);
    if(original.status!=='review-unconfirmed'){
     if(isDeepStrictEqual(candidate.canvasReview,reviewed))return {application:original};
     fail('原候选已有补审结论，请沿原记录核对',409);
    }
    if(candidate.canvasReview.status!=='uncertain'&&!isDeepStrictEqual(candidate.canvasReview,reviewed))fail('原候选已有独立审核结论',409);
    const [png]=await Promise.all([image(id,candidate.id,{original:true}),readVisualReturn(candidate.rawResultPath,candidate.rawResultSha256)]);
    assertCurrentCandidate(id,project,candidate);
    if(!isDeepStrictEqual(candidate.canvasReview,reviewed)){
     const previous=candidate.canvasReview,revision=project.revision;
     candidate.canvasReview=reviewed;
     try{await changed(id);}catch(error){candidate.canvasReview=previous;if(project.revision===revision+1)project.revision=revision;throw error;}
    }
    return {candidate,png};
   });
   return result.application??finishCanvas(record,result.candidate,result.png);
  },
  async completeRequest(record,event) {
   assertApprovalExecution(service,record.context.projectId,record.context.approvalId);
   const c=record.context,r=event.result;let s=state(c.projectId),attempt=s.attempts.find(a=>a.id===c.attemptId);
   const archiveOnly=r?.operation==='archive-visual-return';
   if(archiveOnly&&!c.canvasReview)fail('本次视觉稿无需单独等待入画布审核',409);
   if(!attempt.dispatchedAt)fail('尚无本次实际调用记录，不能接收视觉稿',409);
   if(!r||r.projectId!==c.projectId||r.pageId!==c.pageId||r.inputDigest!==c.inputDigest||r.requestDigest!==c.requestDigest||r.attemptId!==c.attemptId||r.rawResultPath!==c.storage.rawResultPath)fail('结果与冻结工程、页面、输入、attempt 或唯一路径不符',409);
   if(!/^[0-9a-f]{64}$/.test(r.rawResultSha256??''))fail('原始结果 JSON 摘要不符，停止接收并保全同一工具返回',409);
   if(!/^[0-9a-f]{64}$/.test(r.png?.sha256??''))fail('原始 PNG 摘要不符，停止接收并保全同一工具返回',409);
   const archived=await readVisualReturn(c.storage.rawResultPath,r.rawResultSha256).catch(error=>{
    if(error.code==='ENOENT'&&r.generatedReturn&&c.storage.returnProtocol===visualReturnProtocol)return null;
    throw error;
   });
   const {bytes:png,size}=archived?await decodeVisualPng(archived.object,r.png):await archiveNativeVisualReturn(c.storage,r,generatedImagesRoot);
   await installVisualReturnFile(c.storage.candidatePngPath,png);
   s=state(c.projectId);attempt=s.attempts.find(a=>a.id===c.attemptId);
   const existing=s.candidates.find(a=>a.attemptId===attempt.id);
   if(existing){
    if(existing.sha256!==r.png.sha256||existing.rawResultSha256!==r.rawResultSha256||!isDeepStrictEqual(existing.pngSource,r.png))fail('同一调用已有不同的原返回或图片归属',409);
    if(existing.awaitingCanvasReview&&!archiveOnly){
     existing.canvasReview=canvasRestyleReviewResult(c,existing.sha256,record.execution?.executorId,r.canvasReview);
     delete existing.awaitingCanvasReview;
     await changed(c.projectId);
    }else await service.save(c.projectId);
    return finishCanvas(record,existing,png);
   }
   const candidate={id:c.interfaceVersionId??randomUUID(),reviewRequired:true,pageId:c.pageId,interfaceId:c.interfaceId,interfaceVersionId:c.interfaceVersionId,parentVersionId:c.parentVersionId??c.parentCandidateId??null,...(c.input.detailTarget?{detailTarget:clone(c.input.detailTarget)}:{}),attemptId:attempt.id,requestId:record.requestId,approvalId:c.approvalId,inputDigest:c.inputDigest,parentCandidateId:c.parentCandidateId,revisionMessage:c.revisionMessage,path:c.storage.candidatePngPath,file:`visual-drafts/${attempt.id}/original.png`,rawResultPath:c.storage.rawResultPath,rawResultSha256:r.rawResultSha256,sha256:r.png.sha256,pngSource:clone(r.png),...size,status:'pending-user-review',source:clone(event.source),createdAt:new Date().toISOString()};
   if(c.canvasReview)candidate.canvasReview=canvasRestyleReviewResult(c,candidate.sha256,record.execution?.executorId,archiveOnly?null:r.canvasReview);
   if(archiveOnly)candidate.awaitingCanvasReview=true;
   s.candidates.push(candidate);attempt.status='completed';attempt.candidateId=candidate.id;attempt.completedAt=new Date().toISOString();delete attempt.error;
   await changed(c.projectId);
   return finishCanvas(record,candidate,png);
  },
 };
 function automaticRepairInput(id,pageId,{allowPreflightFailure=false}={}){
  const project=service.current(id),page=project.pages.find(item=>item.id===pageId);
  if(!page)return null;
  const s=visualPageState(project,pageId),attempt=s.attempts.at(-1);
  const approval=s.approvals.find(a=>a.id===attempt?.approvalId),record=s.requests.find(item=>item.requestId===attempt?.requestId);
  if(!approval?.autoRepair||!approval.callAuthorized||attempt.context.dialogueBatchRepair||!attempt.dispatchedAt||record?.status!=='completed'||record.application?.status!=='review-failed'||
     pausedBatchVisualApproval(project,approval.id)||attempt.context.batchStyle?.independentSource||
     !isDeepStrictEqual(approval,attempt.context.approval)||
     project.portableRecovery?.requestIds?.includes(record.requestId)||s.input?.digest!==attempt.inputDigest||s.approvals.findLast(a=>a.inputDigest===attempt.inputDigest)?.id!==approval.id||
     (page.sourceImageReplacement?.referenceId??null)!==attempt.context.pageSourceReplacementId||page.width!==s.input.width||page.height!==s.input.height||
     directionReplacementFor(project,{...attempt.context,requestId:attempt.requestId})||visualUnresolvedAttempt(project,pageId,{forNewBatch:approval.batch})||
     s.attempts.filter(item=>item.approvalId===approval.id&&item.dispatchedAt).length>=approval.maxCalls)return null;
  try{assertApprovalExecution(service,id,approval.id);assertProductionDispatch(service,'visual',record);}catch{return null;}
  const candidate=s.candidates.find(item=>item.id===record.application.candidateId&&item.attemptId===attempt.id);
  if(candidate?.supplementalCanvasReview)return null;
  const review=candidate?.canvasReview;
  const explicitBatchRepair=approval.repairPolicy===batchVisualRepairPolicy;
  if(!candidate||candidate.autoRepairFailure&&!allowPreflightFailure||candidate.canvasPlacement||project.visualSourceTrash?.includes(candidate.id)||!review?.reviewerId||review.status!=='failed'||
     !explicitBatchRepair&&canvasReviewHasUnconfirmedRequirements(review,attempt.context))return null;
  const issues=explicitBatchRepair?batchVisualRepairIssues(review):canvasReviewIssueRows(review,true).filter(item=>item.outcome==='blocking');
  if(!issues.length)return null;
  const instructions=issues.map(item=>`${item.label}：${item.revisionInstruction??item.evidence}`).join('\n');
  return {requestId:'visual-repair-'+digest(record.requestId).slice(0,48),targetThreadId:record.targetThreadId,text:'按独立审核修订当前候选',
   context:{projectId:id,pageId,inputDigest:attempt.inputDigest,approvalId:approval.id,autoRepairOf:record.requestId,
    parentCandidateId:candidate.id,revisionMessage:instructions.slice(0,4000),revisionScope:'within-approved-scope'}};
 }
 function dialogueRepairInput(id,{pageName,requirements,requestId,targetThreadId}){
  if(!text(pageName,250)||!text(requirements,4000))fail('请输入“修图 页面名：具体修改要求”。修改要求最多 4000 字。',400);
  const project=service.current(id),pages=project.pages.filter(page=>page.name===pageName);
  if(pages.length!==1)fail(pages.length?'有多个界面叫「'+pageName+'」。请先在工作区将它们改成不同名称。':'找不到界面「'+pageName+'」。请使用工作区中的完整界面名。',409);
  const [page]=pages,pageState=visualPageState(project,page.id);
  const approval=pageState.approvals.findLast(item=>item.inputDigest===pageState.input?.digest);
  const review=project.batchVisualCreation?.batches.flatMap(batch=>batch.reviews)
   .find(item=>item.members.some(member=>member.approvalId===approval?.id&&member.source.pageId===page.id));
  if(!approval?.batch||!approval.callAuthorized||!review||review.cancelledAt)fail('「'+pageName+'」没有仍可修订的原批次授权。请在批量任务中核对。',409);
  if(visualUnresolvedAttempt(project,page.id,{forNewBatch:true}))fail('「'+pageName+'」的原请求仍在处理或结果待核对。请在原批次核对后再修图。',409);
  if(pageState.attempts.filter(item=>item.approvalId===approval.id&&item.dispatchedAt).length>=approval.maxCalls)fail('「'+pageName+'」已用完原批次的生图次数。请在界面设计里确认新的次数。',409);
  assertApprovalExecution(service,id,approval.id);
  const candidate=pageState.candidates.findLast(item=>item.approvalId===approval.id&&!project.visualSourceTrash?.includes(item.id));
  if(!candidate)fail('「'+pageName+'」在原批次没有已保存的候选图。请先在批量任务中核对原结果。',409);
  assertNewProductionApproval(service,project,'visual',requestId,approval.id,{autoRepairOf:candidate.requestId});
  const scope=stylePageForApproval(project,approval.id),spec=scope?.spec;
  if(scope&&(!spec||spec.blockedReason))fail(spec?.blockedReason??'原批次尚无本页的逐页规格，请先在批量任务核对。',409);
  const base=spec?.basePageId?approvedStyleBase(project,scope.review,spec):null;
  if(spec?.basePageId&&!base){
   const baseName=project.pages.find(item=>item.id===spec.basePageId)?.name;
   fail(`「${pageName}」需要${baseName?'「'+baseName+'」':'同族底图'}通过独立审核。请先在原批次核对底图。`,409);
  }
  const previous=pageState.attempts.find(item=>item.id===candidate.attemptId)?.context.batchStyle?.base;
  const useFamilyBase=!!base&&(previous?.id!==base.id||previous.sha256!==base.sha256||/(?:恢复|换回|修复|对齐).{0,10}(?:底图|下层界面)/u.test(requirements));
  return {requestId,targetThreadId,text:'按工程对话修订批量候选',context:{projectId:id,pageId:page.id,inputDigest:pageState.input.digest,
   approvalId:approval.id,parentCandidateId:candidate.id,revisionMessage:requirements,revisionScope:'within-approved-scope',
   dialogueBatchRepair:{pageName,originalRequestId:candidate.requestId,baseId:base?.id??null,useFamilyBase},
   ...(base?{familyBase:{id:base.id,path:resolve(service.directory(id),base.file),file:base.file,sha256:base.sha256}}:{})}};
 }
 function validateDialogueRepair(value){
  const c=value.context,pageName=c.dialogueBatchRepair?.pageName;
  const expected=dialogueRepairInput(c.projectId,{pageName,requirements:c.revisionMessage,requestId:value.requestId,targetThreadId:value.targetThreadId});
  if(!isDeepStrictEqual(expected.context,c))fail('原批次的候选、底图或授权已变化，请重新核对后发送修图要求。',409);
 }
 async function checkAutomaticRepairMaterials(id,context){
  const {pageId,parentCandidateId,approvalId,autoRepairOf}=context,project=service.current(id),s=state(id,pageId);
  const original=s.attempts.find(attempt=>attempt.requestId===autoRepairOf),frozen=original?.context,input=frozen?.input,approval=frozen?.approval;
  const parent=s.candidates.find(candidate=>candidate.id===parentCandidateId&&candidate.attemptId===original?.id);
  if(!parent||!input||approval?.id!==approvalId||parent.canvasReview?.candidateSha256!==visualArtifact(parent).sha256)
   fail('原修订候选、审核图片或批准依据已变化，请核对原批次。',409);
  assertVisualSource(service,id,input,{approval});
  await image(id,parent.id);
  await checkPreservationAssets(id,input,approval);
  if(input.structureReference)await checkedStructureReference(id,input.structureReference);
  if(input.sourceCandidateId){
   const page=service.pageFor(project,pageId),candidate=input.detailTarget?.source?.kind==='candidate'?
    visualDetailCandidate(project,page,input.sourceCandidateId):state(id).candidates.find(item=>item.id===input.sourceCandidateId);
   const conflict=visualCandidateSourceConflict(input,visualArtifact(candidate));
   if(conflict||!candidate)fail(conflict??'本页使用的生成原图已缺失。',409);
   await image(id,candidate.id);
  }
  for(const {reference} of frozen.referenceBindings??[])await checkScopedReference(service,planning,id,reference);
  if(input.savedStyleId)await frozenVisualStyleReferences(service,id,input);
 }
 async function prepare(value) {
  const c=value.context,p=service.current(c?.projectId),s=state(p.id),i=inputFor(s,c.pageId),approval=s.approvals.find(a=>a.id===c.approvalId),page=p.pages.find(p=>p.id===c.pageId);
  guardRedesignRequest(service,p.id,c.pageId);
  if(!i||c.inputDigest!==i.digest||!page||i.pageId!==page.id)fail('请保存并核对当前文字输入及页面尺寸',409);
  const automatic=c.autoRepairOf!==undefined;
  const dialogueRepair=c.dialogueBatchRepair!==undefined;
  if(dialogueRepair)validateDialogueRepair(value);
  if(automatic){
   const expected=automaticRepairInput(p.id,page.id);
   if(expected?.requestId!==value.requestId||expected.targetThreadId!==value.targetThreadId||!isDeepStrictEqual(expected.context,c))fail('自动修订与原审核、授权或当前界面不符',409);
  }else if(!dialogueRepair&&approval?.autoRepair&&(!approval.batch||approval.canvasLayer||!c.parentCandidateId)){
   const retired=new Set(batchVisualRetryControls(p,approval.id).map(control=>control.requestId));
   if(s.attempts.some(attempt=>attempt.approvalId===approval.id&&!retired.has(attempt.requestId)))fail('本次自动修订授权已有原请求，请核对原进度或重新确认生图次数',409);
  }
  const pageSourceReplacementId=page.sourceImageReplacement?.referenceId??null;
  const detailConflict=visualDetailSourceConflict(i);
  if(detailConflict)fail(detailConflict,409);
  assertVisualSource(service,p.id,i,{approval});
  if(i.sourceCandidateId&&isVisualCandidateRemoved(p,page,i.sourceCandidateId))fail('创作依据版本已删除，请恢复原版本或重新选择原图',409);
  if(!i.preservation)fail('历史输入须先保存当前保留要求并审阅，再开始新的视觉调用',409);
  await checkPreservationAssets(p.id,i,approval);
  if(!approval||approval.inputDigest!==i.digest||!approval.callAuthorized)fail('请先确认有效的用户视觉稿范围与预算；代理流程验收不授权生图');
  const priorRequest=c.autoRepairOf??c.dialogueBatchRepair?.originalRequestId;
  assertNewProductionApproval(service,p,'visual',value.requestId,approval.id,{autoRepairOf:priorRequest});
  if(s.attempts.some(a=>a.requestId===value.requestId))fail('原请求已保存；服务重启后须核对原聊天结果，不能重新派发',409);
  if(visualUnresolvedAttempt(p,page.id,{forNewBatch:approval.batch}))fail('原视觉稿请求仍待核实，停止新的调用');
  if(s.attempts.filter(a=>a.approvalId===approval.id&&a.dispatchedAt).length>=approval.maxCalls)fail('视觉稿预算已用尽，请审阅后另行确认预算');
  if(c.revisionMessage!==undefined&&!text(c.revisionMessage,4000))fail('请填写具体视觉稿修订意见');
  const revising=!!i.revisionOf;
  if(revising&&!automatic&&(c.parentCandidateId||c.revisionMessage!==undefined))fail('请使用当前已保存的底图和本次修改要求',409);
  const parent=c.parentCandidateId?visualArtifact(s.candidates.find(a=>a.id===c.parentCandidateId)):null;
  if(c.parentCandidateId&&!parent)fail('修订依据的视觉稿候选不存在');
  if(parent&&isVisualCandidateRemoved(p,page,parent.id))fail('修订依据版本已删除，请恢复原版本或重新选择',409);
  if(parent&&!visualPageState(p,c.pageId).candidates.some(candidate=>candidate.id===parent.id))fail('修订依据必须属于当前目标页面，请选择本页视觉稿候选',409);
  if(parent&&!c.revisionMessage)fail('请填写基于所选视觉稿的修订意见');
  if(parent&&i.detailTarget&&!automatic&&parent.id!==i.detailTarget.source.id)fail('局部修订依据与已保存的细节原图不同，请先更新细节原图和目标再确认范围',409);
  if(parent&&c.revisionScope!=='within-approved-scope')fail('修订前须明确保留已批准功能、尺寸和范围；范围变化时先更新文字需求并重新确认');
  if(parent)await image(p.id,parent.id);
  const stylePage=stylePageFor(p,page.id);
  const styleReferences=[];let structureReference=i.structureReference?clone(i.structureReference):null;
  if(structureReference)await checkedStructureReference(p.id,structureReference);
  if(i.savedStyleId)styleReferences.push(...await frozenVisualStyleReferences(service,p.id,i));
  if(stylePage){
   const library=await service.styleVersions(p.id,{pageId:page.id}),formal=library.versions.find(v=>v.id===stylePage.styleVersionId);
   if(!formal?.available)fail('正式风格依赖待恢复，停止新的视觉调用',409);
   for(const ref of stylePage.style.references){await service.styleReference(p.id,{versionId:stylePage.styleVersionId,referenceId:ref.id});styleReferences.push({...await requestArtifact(service,p.id,ref),role:'style'});}
   if(stylePage.mode==='restyle'){structureReference=clone(stylePage.structure);await checkedStructureReference(p.id,structureReference);}
   if(i.functions!==stylePage.content||i.digest!==stylePage.visualInputDigest)fail('同风格页面的内容或独立视觉探索范围已变化',409);
   if(service.current(p.id)!==p||stylePageFor(p,page.id)!==stylePage||structureReference&&!isDeepStrictEqual(stylePage.structure,structureReference))fail('准备期间上传转换或正式风格页面范围已变化，停止视觉请求',409);
  }
  if(structureReference)structureReference=await requestArtifact(service,p.id,structureReference);
  const lockContent=approval.batch===true&&i.creationControls?.layout==='change'&&!i.detailTarget;
  const referenceBindings=[];for(const binding of i.referenceBindings??[]){
   if(lockContent&&binding.purpose==='content')continue;
   referenceBindings.push({...clone(binding),reference:await checkScopedReference(service,planning,p.id,binding.reference)});
  }
  const creationSource=i.sourceCandidateId?visualArtifact(i.detailTarget?.source?.kind==='candidate'?visualDetailCandidate(p,page,i.sourceCandidateId):s.candidates.find(candidate=>candidate.id===i.sourceCandidateId)):null;
  const sourceConflict=visualCandidateSourceConflict(i,creationSource);
  if(sourceConflict)fail(sourceConflict,409);
  if(i.sourceCandidateId&&!creationSource)fail('创作依据版本缺失，请恢复原候选',409);
  if(creationSource)await image(p.id,creationSource.id);
  const creationSourcePath=creationSource?resolve(service.directory(p.id),creationSource.file):null;
  const controls=i.creationControls??{style:'change',layout:structureReference?'preserve':'change',layoutRequirements:''};
  const functions=visualFunctionsForSource(i.functions,i.structureReferenceId,controls.text);
  const preservationLabels={layout:'布局',text:'普通文字',values:'数值',overlay:'蒙层',artwork:'美术',changeArea:'变化区域'};
  const preservationPrompt=customVisualPreservation(i).map(([key,value])=>`${preservationLabels[key]??key}：${value}`);
  const candidates=visualPageState(p,page.id).candidates;
  const visualRequest=revising?null:visualRevisionParts(i.visualRequirements,candidates),instructionRequest=revising?null:visualRevisionParts(controls.instructions,candidates);
  const independentReview=approval.batch||approval.autoRepair||approval.canvasLayer&&requiresCanvasRestyleReview(i);
  const batchStyleScope=approval.batch?stylePageForApproval(p,approval.id):null;
  const batchSpec=batchStyleScope?.spec;
  if(batchStyleScope&&(!batchSpec||!structureReference||batchSpec.sourceSha256!==structureReference.sha256||batchSpec.blockedReason))
   fail(batchSpec?.blockedReason??'本图需要完成整批逐页规划，并核对同一次原图。',409);
  if(batchSpec)await boundRestyleWorkflow(service,batchStyleScope.review.workflow);
  const familyBase=batchSpec?.basePageId?approvedStyleBase(p,batchStyleScope.review,batchSpec):null;
  if(batchSpec?.basePageId&&!familyBase)fail('同族底图尚未通过独立审核。',409);
  const familyImage=familyBase?{id:familyBase.id,path:resolve(service.directory(p.id),familyBase.file),file:familyBase.file,sha256:familyBase.sha256,purpose:'family-base'}:null;
  if(familyImage)await image(p.id,familyImage.id,{original:true});
  const resetFamilyBase=!!c.dialogueBatchRepair?.useFamilyBase;
  const parentPath=parent?resolve(service.directory(p.id),parent.file):null;
  const sourceImages=[
   ...(parent&&!resetFamilyBase?[{path:parentPath,sha256:parent.sha256,purpose:'revision-source'}]:[]),
   ...(creationSource?[{path:creationSourcePath,sha256:creationSource.sha256,purpose:!parent&&!i.detailTarget?'revision-source':'layout-source'}]:[]),
   ...(structureReference?[{path:structureReference.path,sha256:structureReference.sha256,purpose:'layout-source'}]:[]),
  ];
  const styleImages=styleReferences.map(({path,sha256,name})=>({path,sha256,name,purpose:'style'}));
  const referenceOrder={content:0,style:1,layout:2,component:3};
  const scopedImages=referenceBindings.toSorted((a,b)=>referenceOrder[a.purpose]-referenceOrder[b.purpose]).map(binding=>{
   const {reference,purpose,scope,notes}=binding;
   return {path:reference.path,sha256:reference.sha256,name:reference.name,purpose,scope,...(notes?{notes}:{}),...(isPrimaryScopedReference(binding,i.referenceResolutions)?{primary:true}:{})};
  });
  const references=[...styleImages,...scopedImages];
  const styleInputs=references.filter(image=>image.purpose==='style'),layoutInputs=references.filter(image=>image.purpose==='layout');
  const otherInputs=references.filter(image=>!['style','layout'].includes(image.purpose));
  const batchRevision=!!(batchSpec&&(revising||automatic||parent));
  const targetedRepair=automatic||dialogueRepair;
  const includeBatchStyle=batchRevision&&targetedRepair?/(?:沿用|按|对照|参考|匹配).{0,16}(?:风格|配色|材质|字形)|重绘/.test(c.revisionMessage):
   !familyImage||batchSpec?.includeStyle||batchRevision;
  const includeBatchLayout=batchRevision&&targetedRepair?/(?:使用|按|对照).{0,16}结构参考/.test(c.revisionMessage):!familyImage||batchRevision;
  const orderedImages=batchSpec?[
   ...((!batchRevision||resetFamilyBase)&&familyImage?[familyImage]:[]),...sourceImages,...(batchRevision&&!resetFamilyBase&&familyImage?[familyImage]:[]),
   ...(includeBatchStyle?styleInputs:[]),...(includeBatchLayout?layoutInputs:[]),...otherInputs,
  ]:[...sourceImages,...references];
  const imagesByPath=new Map();
  for(const image of orderedImages){
   if(!imagesByPath.has(image.path))imagesByPath.set(image.path,[]);
   imagesByPath.get(image.path).push(image);
  }
  const redrawControls=!revising&&!automatic&&!i.detailTarget&&scopedImages.some(image=>image.purpose==='layout');
  const reviewScope={batch:approval.batch,lockContent};
  const referencePrompt=[...imagesByPath.values()].map((images,index)=>
   `第 ${index+1} 张是`+[...new Set(images.map(image=>visualImageRole(image,redrawControls,!resetFamilyBase&&(revising||automatic||dialogueRepair),reviewScope)))].join('同时作为'));
  const revisionBase=revising||automatic||dialogueRepair?candidates.find(candidate=>candidate.id===(automatic||dialogueRepair?parent.id:i.revisionOf)):null;
  const canvasReview=revisionBase?canvasRevisionReview(dialogueRepair?{...i,visualRequirements:c.revisionMessage}:i,orderedImages,revisionBase,s.attempts.find(attempt=>attempt.id===revisionBase.attemptId)?.context?.canvasReview,reviewScope):
   independentReview?canvasRestyleReview({...i,visualRequirements:visualRequest.requirements,creationControls:{...controls,instructions:instructionRequest.requirements}},orderedImages,reviewScope):null;
  if(dialogueRepair)canvasReview.checks.find(check=>check.id==='requirements').requirement+=`\n本次修改要求：${c.revisionMessage}`;
  const pageInstructions=batchSpec?stylePageInstructions(batchSpec,{revision:batchRevision&&!resetFamilyBase,hasBase:!!familyImage}):[];
  if(batchSpec&&canvasReview)canvasReview.checks.push({id:'page-specification',label:'页面要素、层级与同族底图',blocking:true,allowAdvice:false,
   requirement:'按以下逐页规格对照本页原图与成图。核对控件增删、状态、蒙层、手势和遮挡。附有同族底图时须实际对照底图，检查共享区域及下层界面的布局、造型、材质、文案和未变化状态；有实质偏差须判失败。普通数字、进度与提醒按本页内容与状态的标准核对。\n'+
    stylePageInstructions(batchSpec,{hasBase:!!familyImage}).join('\n')});
  const requirements=[...new Set([visualRequest?.requirements,instructionRequest?.requirements].filter(Boolean))];
  const distinctFunctions=!sourceFunctionDefaults.has(functions)&&![i.visualRequirements,controls.instructions,...requirements].includes(functions);
  const styleBasis=stylePage?.style??i.savedStyle;
  const styleRule=styleBasis&&(!batchSpec||includeBatchStyle)?`${approval.batch?'将以下已选风格规则用于配色、材质、边框和字形':'沿用已选风格的配色、造型及材质'}：${JSON.stringify(styleBasis.rules)}。`:'';
  const region=i.revisionRegion;
  const canvasGuidance=`绘制完整界面，目标画布比例按 ${i.width} × ${i.height} 设计。将关键内容留在画面内，便于叠境按目标画布等比适配。工具原生输出尺寸可与目标画布不同。`;
  const finish=lockContent?'按游戏内实际显示尺寸绘制。'+visualDisplayRule+visualFinishDetails:visualFinishPrompt;
  const prompt=(dialogueRepair?[
   ...referencePrompt,...pageInstructions,
   ...(lockContent?[batchLayoutContentRule]:[]),
   ...(styleRule?[styleRule]:[]),
   `本次修改要求：${c.revisionMessage}`,
   resetFamilyBase?'在第 1 张已验收底图上恢复本页的前景和状态。仅在逐页规格列出的区域内编辑，继承共享区及下层的原有外观。':
    '在第 1 张已保存的候选上修图。其余布局、外观、文字、功能和状态沿用候选图。',
   ...detailTargetPrompt(i.detailTarget),
   ...(region?[`圈选范围（原底图坐标）：x=${region.x}，y=${region.y}，宽=${region.width}，高=${region.height}。保持范围外内容。`]:[]),
   '成品感规则只应用于本次需要修改的目标。',canvasGuidance,'',finish,
  ]:automatic?[
   ...referencePrompt,
   ...pageInstructions,
   ...(lockContent?[batchLayoutContentRule]:[]),
   '原用户要求（用于核对本次批准范围）：'+[...new Set([i.visualRequirements,controls.instructions,distinctFunctions?functions:null,controls.layoutRequirements].filter(Boolean))].join('\n'),
   '本次只修复以下已确认的审核阻断项：',c.revisionMessage,
   '在第 1 张候选图上落实本次修复。审核意见服从原用户要求、指定参考用途和原范围。其余外观、布局、文字、功能和状态沿用候选图。',
   ...detailTargetPrompt(i.detailTarget),
   ...(region?[`圈选范围（原底图坐标）：x=${region.x}，y=${region.y}，宽=${region.width}，高=${region.height}。按原底图定位同一目标，保持范围外内容。`]:[]),
   canvasGuidance,'',finish,
  ]:revising?[
   ...referencePrompt,
   ...pageInstructions,
   ...(lockContent?[batchLayoutContentRule]:[]),
   '本次修改要求：'+i.visualRequirements,
   '以本次修改要求为准，仅修改明确涉及的对象及其必要关联部分。参考图只用于本次指定用途和范围。其余区域沿用底图的外观、布局、文字、功能和状态。',
   ...(region?[`圈选范围（底图原像素）：x=${region.x}，y=${region.y}，宽=${region.width}，高=${region.height}。仅修改矩形内的目标，外围沿用底图。成品感规则只应用于圈选区域。`]:
    ['成品感规则只应用于本次要求涉及的目标。']),
   canvasGuidance,
   '',finish,
  ]:[
   ...referencePrompt,
   ...pageInstructions,
   ...(lockContent?[batchLayoutContentRule]:[]),
   ...(requirements.length?[(lockContent?'本次需求（限布局与外观）：':'本次需求：')+requirements.join('\n')]:[]),
   ...(distinctFunctions&&!lockContent?[`功能与内容：${functions}`]:[]),
   ...(parent?[`修订要求：${c.revisionMessage}`]:[]),
   ...(visualRequest.revision||instructionRequest.revision?[visualRequest.revision||instructionRequest.revision]:[]),
   canvasGuidance,
   ...detailTargetPrompt(i.detailTarget),
   ...(!i.detailTarget&&!lockContent?['明确换题材时，按新题材重做标题、角色、图标、字形、关卡地块及徽章、场景与背景，保留原功能和状态。']:[]),
   ...(lockContent?[]:controls.text==='change'?['文字控制：按明确要求修改普通文字与数值，其余功能文案和数字展示保留。']:sourceImages.length?['保留原功能文案和可读的数字展示，按本次题材要求处理标题、专名及字形。']:[]),
   ...(controls.style==='preserve'&&!i.detailTarget?['风格控制：保留选定风格，按明确要求修改。']:[]),
   ...(styleRule?[styleRule]:[]),
   ...(controls.layout==='preserve'&&!i.detailTarget&&!familyImage?['布局控制：保留关键功能控件的外框位置和宽高。画布比例变化时按原布局等比例适配。']:[]),
   ...(controls.layout==='change'&&!controls.layoutRequirements&&structureReference&&!familyImage&&!i.detailTarget?['布局控制：修改布局，按目标画幅重新组织功能区、层级和阅读顺序，保留全部入口、文字含义、数值与交互状态。']:[]),
   ...(controls.layout==='change'&&controls.layoutRequirements?[`布局控制：按本次要求执行${familyImage?'，调整限于已列明的变化区域':''}。${controls.layoutRequirements}`]:[]),
   ...(lockContent?[]:preservationPrompt),
   ...(i.detailTarget?['成品感规则应用于指定的细节或圈选区域。']:familyImage?['成品感规则只应用于列出的变化区域。']:[]),
   '',
   finish,
  ]).join('\n');
  const attemptId=randomUUID(),directory=resolve(service.directory(p.id),'visual-drafts',attemptId),parameters={prompt,...(imagesByPath.size?{referenced_image_paths:[...imagesByPath.keys()]}:{}),transparent_background:false};
  const frozen={kind:'visual-draft',...(canvasReview?{canvasReview}:{}),...(referenceBindings.length?{referenceBindings}:{}),...(i.savedStyle?{savedStyle:clone(i.savedStyle),styleReferences}:{}),...(creationSource?{creationSourceCandidate:{id:creationSource.id,file:creationSource.file,path:creationSourcePath,sha256:creationSource.sha256}}:{}),...(stylePage?{styleVersionId:stylePage.styleVersionId,styleDigest:stylePage.style.digest,styleReferences}:{}),...(structureReference?{...(stylePage?{styleCreationId:stylePage.id,styleCreationDigest:stylePage.digest}:{}),structureReference}:{}),projectId:p.id,pageId:page.id,interfaceId:p.conversationBindings.interfaces.find(v=>v.pageIds.includes(page.id))?.id,interfaceVersionId:attemptId,parentVersionId:i.detailTarget?.source.interfaceVersionId??parent?.id??creationSource?.id??visualPageState(p,page.id).selection?.candidateId??null,inputDigest:i.digest,input:clone(i),approvalId:approval.id,approval:clone(approval),attemptId,parameters,toolContract:clone(visualToolContract),parentCandidateId:parent?.id??null,parentCandidate:parent?{id:parent.id,file:parent.file,path:parentPath,sha256:parent.sha256}:null,revisionMessage:c.revisionMessage??null,revisionScope:c.revisionScope??null,storage:{directory,rawResultPath:join(directory,'raw-result.json'),candidatePngPath:join(directory,'original.png')}};
  const parameterBytes=Buffer.from(JSON.stringify(parameters),'utf8');
  if(batchSpec)frozen.batchStyle={...clone(batchSpec),workflow:clone(batchStyleScope.review.workflow),planDigest:batchStyleScope.review.stylePlan.digest,...(familyImage?{base:familyImage}:{})};
  frozen.storage.parametersSha256=digest(parameterBytes);
  frozen.storage.returnProtocol=visualReturnProtocol;
  if(automatic)frozen.autoRepairOf=c.autoRepairOf;
  if(dialogueRepair)frozen.dialogueBatchRepair=clone(c.dialogueBatchRepair);
  frozen.pageSourceReplacementId=pageSourceReplacementId;
  frozen.requestDigest=digest(frozen);
  if(service.current(p.id)!==p||!p.pages.includes(page)||inputFor(s,page.id)?.digest!==i.digest||
     (page.sourceImageReplacement?.referenceId??null)!==pageSourceReplacementId)fail('准备期间页面原图或视觉稿需求已变化，请重新审阅范围',409);
  if(automatic&&automaticRepairInput(p.id,page.id)?.requestId!==value.requestId)fail('自动修订准备期间原审核或授权已变化',409);
  if(dialogueRepair)validateDialogueRepair(value);
  assertNewProductionApproval(service,p,'visual',value.requestId,approval.id,{autoRepairOf:priorRequest});
  assertDetailBranchSource(p,page,i);
  // 在第一个异步写入前占用本次探索，防止不同请求标识同时越过预算检查。
  const attempt={id:attemptId,requestId:value.requestId,approvalId:approval.id,inputDigest:i.digest,requestDigest:frozen.requestDigest,status:'submitting',context:clone(frozen),createdAt:new Date().toISOString()};s.attempts.push(attempt);
  try{
   await mkdir(directory,{recursive:true});
   await writeFile(join(directory,visualReturnParametersFile),parameterBytes,{flag:'wx',mode:0o600});
   await service.save(p.id);
  }catch(error){attempt.status='failed';attempt.error='派发前保存失败，未领取生图执行权';throw error;}
  return {context:frozen};
 }
 async function discardUndeliveredAttempt({projectId,attemptId},requestId){
  return service.candidateOperation(projectId,async()=>{
   const s=state(projectId),index=s.attempts.findIndex(attempt=>attempt.id===attemptId&&attempt.requestId===requestId);
   const attempt=s.attempts[index];
   if(!attempt||attempt.status!=='submitting'||attempt.dispatchedAt||s.requests.some(record=>record.requestId===requestId))return false;
   s.attempts.splice(index,1);
   try{await service.save(projectId);}catch(error){s.attempts.splice(index,0,attempt);throw error;}
   preparing.delete(`${projectId}:${requestId}`);
   return true;
  });
 }
 return {state,saveInput,validateInput:(id,value)=>saveInput(id,value,{validateOnly:true}),forkDetail,approve,image,review,composition,finishComposition,select,restoreInput,checkOriginalQueue,discardUndeliveredAttempt,automaticRepairInput,checkAutomaticRepairMaterials,dialogueRepairInput,validateDialogueRepair,archivedReviewInput,prepareArchivedReview,acceptArchivedReview,hooks};
}
