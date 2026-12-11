import { isDeepStrictEqual } from 'node:util';
import { digest } from './reference-planning.js';
import { isImageVersionNodeDeleted, missingCanvasReviewEvidence, visualPreservationFormDefaults, visualRegionalLayoutLabel } from './page-state.js';

export const preservationKeys=['layout','text','values','overlay','artwork','changeArea'];
export const visualDisplayRule='普通展示数值在对应功能处用可读的数字呈现，允许示例数字不同。进度条保留空、低、中、高、满等可辨识状态和表达实际差异的相对次序。同一状态内允许填充比例变化。提醒放在对应功能区域，可用红点、红色感叹号等样式，区域内的位置、数量和样式可以调整。本次要求或保留规则里明确指定的数值、比例或提醒，按要求执行。';
export const batchLayoutContentRule='本页原图是唯一内容依据。逐项保留本页功能、文案和状态，包括按钮与入口的名称和数量、奖励、关卡、数值展示、提醒、选中、锁定以及弹窗和蒙层。调整现有元素的位置、尺寸与间距，保留其含义和信息层级。禁止借用参考图上的文案、数值、按钮、奖励或状态，原图无数字的进度条保持无数字。其他要求涉及替换页面内容时，按本页原图保留。既没有风格参考，也没有明确外观要求时，沿用本页原图外观。';
export const batchStyleReferenceRule='只借鉴配色、材质、边框和字形；按本页原图决定功能、文案、数值与状态，不复制参考图中的界面内容。';
const legacyValueRules=['保留未明确要求修改的全部数值','保留原数值','仅按明确要求修改数值','只改本次明确指定的数值'];
export const visualArtifact=candidate=>candidate?.effective?{...candidate,...candidate.effective}:candidate;
const visualSourcePage=({deletedImageVersionNodes,...page})=>page;
export const visualSourcePageDigest=page=>digest(visualSourcePage(page));
export function matchesVisualSourcePage(page,frozen){
 const currentDigest=visualSourcePageDigest(page);
 if(currentDigest===frozen.digest||digest(page)===frozen.digest)return true;
 // 旧请求保存的是包括删除标记的全页摘要。先核对原快照，再比较实际页面内容。
 const {snapshot}=frozen;
 return !!snapshot&&digest(snapshot)===frozen.digest&&visualSourcePageDigest(snapshot)===currentDigest;
}
export function visualCandidateSourceConflict(input,candidate){
 const source=input?.sourceCandidate??input?.detailTarget?.source;
 return source?.kind==='candidate'&&(!source.file||!candidate||candidate.id!==source.id||candidate.file!==source.file||candidate.sha256!==source.sha256)?
  '所选视觉稿图片已变化，请回到「页面需求」核对源图并重新保存和审阅':null;
}
const preservationDefaults=input=>input.revisionOf?{
 layout:'只调整本次明确指定的布局，其他位置沿用底图',
 text:'只改本次明确指定的普通文字',
 values:visualPreservationFormDefaults.values,
 overlay:'只改本次明确指定的蒙层或层次',
 artwork:'只改本次明确指定的外观及其必要关联部分',
 changeArea:input.revisionRegion?'只修改圈选矩形内的目标，外围沿用底图':'只修改本次明确指定的目标及其必要关联部分',
}:({
 layout:input.creationControls?.layout==='change'?'按已确认要求调整布局':'保留原布局',
 text:input.creationControls?.text==='change'?'仅按明确要求修改普通文字':'保留普通文字',
 values:visualPreservationFormDefaults.values,
 overlay:'保留原有蒙层与模态层次，逐项实际核对',
 artwork:input.creationControls?.style==='preserve'?'保留原美术，仅修改明确目标':'按视觉要求调整美术',
 changeArea:input.detailTarget?.kind==='region'?'仅修改冻结矩形，外围使用原图':'按已确认功能与视觉要求修改，边界须实际核对',
});
export function customVisualPreservation(input){
 const defaults=preservationDefaults(input),legacyArtwork='按已确认风格控制执行，保留未明确指定修改的原美术';
 return Object.entries(input.preservation?.rules??{}).filter(([key,value])=>
  typeof value==='string'&&![defaults[key],visualPreservationFormDefaults[key],...(key==='artwork'?[legacyArtwork]:key==='values'?legacyValueRules:[])].includes(value.trim()));
}
function reviewDisplayRequirements(input){
 const custom=customVisualPreservation(input).find(([key])=>key==='values')?.[1];
 return visualDisplayRule+'数字缺失或变成乱码、文字，提醒缺失或归错功能区域，低进度变满或次序颠倒等实质状态错误，须判失败。普通示例数字变化、同一状态内比例变化及同区域提醒样式变化，保留可读性与功能含义即通过。'+(custom?'本次明确保留规则为「'+custom+'」。':'');
}
export const visualRegionalLayoutRule='只参考各大区域的相对位置，区域内可以重新布局';
export const visualUsesRegionalLayout=input=>!input.detailTarget&&input.creationControls?.layout==='change'&&
 input.referenceBindings?.some(binding=>binding.purpose==='layout');

export function freezeVisualPreservation(service,id,page,input,value={}){
 const fail=message=>{throw service.editError(message,409);};
 if(!value||typeof value!=='object')fail('保留要求须分别列出六项内容');
 const defaults=preservationDefaults(input);
 const rules=Object.fromEntries(preservationKeys.map(k=>[k,value.rules?.[k]??defaults[k]]));
 if(preservationKeys.some(k=>typeof rules[k]!=='string'||!rules[k].trim()||rules[k].length>4000))fail('请分别填写布局、普通文字、数值、蒙层、美术和变化区域');
 const prior=input.sourceCandidateId?visualArtifact(service.current(id).visualDrafts?.candidates.find(c=>c.id===input.sourceCandidateId)):null;
 const source=input.detailTarget?.source??input.structureReference??(prior?{kind:'candidate',id:prior.id,file:prior.file,sha256:prior.sha256,width:prior.width,height:prior.height}:null),region=input.detailTarget?.kind==='region'?input.detailTarget.region:null;
 const ids=value.preservedLayerIds??page.instances.map(n=>n.id);
 if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(key=>!page.instances.some(n=>n.id===key)))fail('保留图层不属于当前源界面');
 const layers=page.instances.filter(n=>ids.includes(n.id)).map(instance=>({instance:structuredClone(instance),targetVersion:service.targetVersion(id,instance)}));
 const snapshot=structuredClone(visualSourcePage(page));
 return {schemaVersion:1,rules,source:source?structuredClone(source):null,sourcePage:{id:page.id,digest:digest(snapshot),snapshot},region:region?structuredClone(region):null,layers,precision:region?'region-composite':layers.length?'layers-and-review':'actual-review-required',pending:region?[]:['整图返回的文字、蒙层与美术须独立实际审核；提示词不构成精确保留证明']};
}
export function quickVisualUsesFrozenImage(input,approval){
 return approval?.canvasLayer===true&&!!input?.preservation?.source&&!input.detailTarget&&!!(input.structureReferenceId||input.sourceCandidateId);
}
export function assertVisualSource(service,id,input,{candidate,approval}={}){
 const preservation=input?.preservation;if(!preservation)return;
 const project=service.current(id),page=project.pages.find(p=>p.id===preservation.sourcePage.id);
 if(isImageVersionNodeDeleted(page,preservation.source?.id))throw service.editError('保留源图已删除，请先恢复节点。',409);
 if(quickVisualUsesFrozenImage(input,approval)){
  if(!page||page.width!==input.width||page.height!==input.height)throw service.editError('目标页面或画布尺寸已变化，请按当前尺寸重新生图',409);
  return;
 }
 let sourcePage=page;
 if(page&&!matchesVisualSourcePage(page,preservation.sourcePage)){
  const approvalId=approval?.id??candidate?.approvalId;
  const batchApproval=project.visualDrafts?.approvals.find(item=>item.id===approvalId&&item.batch&&!item.canvasLayer);
  if(batchApproval&&preservation.sourcePage.snapshot){
   // 同一批次批准内可继续修订已采用的候选。既有画布内容仍须匹配冻结快照。
   const originalLayers=new Set(preservation.sourcePage.snapshot.instances.map(layer=>layer.id));
   const placedImages=new Map(project.visualDrafts.candidates.filter(item=>item.approvalId===approvalId&&item.pageId===page.id&&
    item.inputDigest===input.digest&&item.canvasPlacement).map(item=>[item.canvasPlacement.instanceId,item.canvasPlacement.versionId]));
   sourcePage={...page,instances:page.instances.filter(layer=>originalLayers.has(layer.id)||placedImages.get(layer.id)!==layer.versionId)};
  }
 }
 if(!page||(preservation.source||preservation.layers.length)&&!matchesVisualSourcePage(sourcePage,preservation.sourcePage)||preservation.layers.some(({instance,targetVersion})=>{const n=page.instances.find(n=>n.id===instance.id);return !isDeepStrictEqual(n,instance)||service.targetVersion(id,n)!==(candidate?.acceptedSourceTargets?.[instance.id]??targetVersion);}))throw service.editError('保留源图层或页面版本已变化，请重新保存并审阅范围；原结果保留',409);
}
export function assertVisualCandidateReviewed(service,id,candidate){
 if(!candidate)return;
 const state=service.current(id).visualDrafts,context=state?.attempts.find(a=>a.id===candidate.attemptId)?.context,input=context?.input;
 if(context?.approval?.batch&&candidate.canvasReview?.status!=='pass')throw service.editError('本图须通过独立逐项审核后才能选用，请查看审核结论',409);
 const result=candidate.preservationReview,artifact=visualArtifact(candidate);
 if(!result&&context?.approval?.batch&&context.canvasReview&&!input?.preservation?.region){
  const review=candidate.canvasReview;
  const execution=state.requests?.find(request=>request.requestId===candidate.requestId)?.execution;
  if(review.inputDigest===candidate.inputDigest&&Array.isArray(review.items)){
   const verified=canvasRestyleReviewResult(context,artifact.sha256,execution?.executorId,{
    ...review,role:'independent-reviewer',method:'actual-image-comparison',items:Object.fromEntries(review.items.map(item=>[item.id,item]))
   });
   if(verified.status==='pass'&&verified.reviewerId)return;
  }
 }
 if(!result||result.status!=='pass'||result.candidateSha256!==artifact.sha256||result.inputDigest!==candidate.inputDigest||input?.preservation?.region&&!candidate.effective)throw service.editError('视觉稿保留要求未通过实际逐项审核；请核对失败或待确认项后返回修改',409);
}
export function visualReviewResult(service,candidate,input,value){
 const fail=message=>{throw service.editError(message,409);};
 if(value.actor!=='user'||value.observationMethod!=='actual-image-comparison'||typeof value.reviewer!=='string'||!value.reviewer.trim()||/model|生成者|模型/i.test(value.reviewer))fail('须由独立实际查看者逐项对照原图与当前候选，生成回写不能代替审核');
 if(value.inputDigest!==candidate.inputDigest||value.candidateSha256!==visualArtifact(candidate).sha256)fail('审核的输入或实际图片版本已变化，请重新查看');
 if(!preservationKeys.every(k=>['pass','failed','uncertain'].includes(value.items?.[k]?.status)&&typeof value.items[k].evidence==='string'&&value.items[k].evidence.trim()&&value.items[k].evidence.length<=4000))fail('六项保留要求须逐项记录实际观察及通过、失败或待核对结论');
 if(input.preservation?.region&&!candidate.effective)fail('请先完成原图与矩形内候选的真实组合，再审核实际采用图片');
 const statuses=preservationKeys.map(k=>value.items[k].status);
 return {actor:'user',reviewer:value.reviewer.trim(),observationMethod:value.observationMethod,inputDigest:candidate.inputDigest,candidateSha256:visualArtifact(candidate).sha256,items:structuredClone(value.items),status:statuses.includes('failed')?'failed':statuses.includes('uncertain')?'uncertain':'pass',reviewedAt:new Date().toISOString()};
}

export const canvasRestyleReviewProtocol='canvas-restyle-review-v3';

export function canvasRestyleReview(input,images,{batch=false,lockContent=false}={}){
 const requested=[input.functions,input.visualRequirements,input.creationControls?.instructions,...(input.referenceBindings??[]).map(binding=>binding.notes)].filter(Boolean).join('\n');
 const redrawClauses=lockContent?[]:requested.split(/[，,。；;！？!?\r\n]|(?:并|同时)(?=保留|维持|沿用|不改)/).filter(clause=>
  /重绘|重画|重做|重新绘制|重新设计|重新制作|换风格|改为|改成|换成|替换|调整|修改/.test(clause)&&
  !/^\s*(?:请)?(?:不要|不用|无需|禁止|不改|保留|维持|沿用)/.test(clause));
 const hasStyleReference=images.some(image=>image.purpose==='style');
 const adjustsLayout=input.creationControls?.layout==='change';
 const regionalLayout=visualUsesRegionalLayout(input);
 const checks=[
  {id:'layout',label:regionalLayout?visualRegionalLayoutLabel:'关键控件的位置与尺寸',blocking:true,requirement:regionalLayout?
   `结构参考${visualRegionalLayoutRule}。按参考范围核对区域关系、入口完整性和可读性，指出实质遮挡、区域错置或违反用户明确约束的问题。`:
   adjustsLayout?'依据本次布局要求核对控件布局、相对尺寸、间距、前后层级及可读性。允许重新组织位置，用户明确固定的约束须保留。核对遮挡、入口缺失和实质布局错误。':'按同等显示尺寸对照原图上的设置、资源与状态栏、功能入口、关卡导航、主按钮和底栏等关键控件，以及用户明确要求固定的对象。指出实质位移、缩放、缺失、间距或遮挡变化。同一外框内的轮廓和描边微差，以及保持控件关系的树冠、云雾和远景变化可接受。'},
  {id:'style',label:hasStyleReference?'参考风格':'视觉风格',blocking:hasStyleReference,requirement:hasStyleReference?(batch?
   batchStyleReferenceRule+' 对照指定范围内的外观，按实际图像给出证据。':'分别对照风格参考和结构参考。风格参考决定其适用范围的配色、材质、字形、图标画法、明暗、背景密度与留白。同一范围有多张参考时以标记 primary 的主要参考为准。外观明显偏离选定风格，例如在两图外观明显不同时仍沿用结构图的画法，须判失败并列出实际观察。已经体现参考风格的细节偏差记为优化建议。'):'对照本次风格要求，提出配色、材质、纹样、明暗或边框的具体优化。'},
  ...(batch?[{id:'source-content',label:'本页内容与状态',blocking:true,allowAdvice:false,requirement:(lockContent?batchLayoutContentRule:
   '逐项核对本页原图上的功能、文案、数值展示与状态。按本图明确授权执行改动。')+' 核对风格图中的入口、奖励、文字或数值是否串入本页。发现缺失、重复、错误替换或串入时判失败并注明位置，无法确认时标待核对。'+reviewDisplayRequirements(input)}]:[]),
  ...[
   [/图标|徽章|按钮图形/,'icons','图标','底板、边框、材质或主体画法存在实质重绘即可通过，保留功能符号和可辨识的轮廓。指定图标的主要画法基本沿用底图时，指出具体漏绘部位。关卡徽章归关卡地块项。'],
   [/关卡|地块|浮岛|关卡节点/,'terrain','关卡地块','分别核对要求重绘的地块和徽章，保留勾、锁等状态符号。具体地块或徽章基本沿用底图时，指出漏绘的节点。'],
   [/士兵|武将|人物|角色/,'characters','士兵与角色','保留角色的功能身份与交互关系，站位按布局控制。要求换题材时，角色和士兵采用新题材的形象、装备与职业表达。功能身份与题材替换归可见功能项，此处核对造型是否实质重绘。'],
   [/字形|字体|字效|(?:文字|文案|数值).{0,20}(?:风格|笔画|材质)|(?:重绘|重画|重做).{0,20}(?:文字|文案)/,'lettering','字形与文案','核对主要文字与用户点名的字形是否有实质重绘。整体字形已落实且文字内容正确时，可读、风格相容的小字仅有笔画或描边微差，记为优化建议。文案替换是否正确归可见功能项。'],
  ].filter(([pattern])=>redrawClauses.some(clause=>pattern.test(clause))).map(([,id,label,requirement])=>({id,label,blocking:true,requirement:'明确要求重绘的目标存在实质漏绘时才判失败。'+requirement})),
  {id:'requirements',label:'可见功能、文案与其余明确要求',blocking:true,requirement:lockContent?'核对横版或其他本次布局要求是否实现，保留本页原图内容，按用途应用选定风格。':
   '核对静态图中的功能入口、功能身份、实际状态和文案。'+reviewDisplayRequirements(input)+'明确换题材时，逐项核对标题与题材文案、角色及士兵、功能图标、关卡地块及徽章、背景是否按新题材实质重做。其中任一适用项目实质沿用旧题材，或者指定文案漏改，须判失败并列出具体位置。重绘手法归各重绘项。点击行为、动画和没有呈现的弹层留待交互验证。'},
  {id:'display-details',label:'数字、进度条与提醒的显示细节',blocking:false,requirement:'功能、可读性、状态含义及相对次序相同且满足本次明确要求时，数字、填充长度与角标外观的微调可记为优化建议。例如同一蓝条从约一成变为约三成，仍可清楚识别为低进度，且未颠倒次序。实际功能或状态错误、违反明确要求的差异归对应的必审项。'},
  {id:'icon-readability',label:'实际尺寸下的图标辨识度',blocking:false,requirement:'以本次要求和选定参考为准，按游戏内实际显示尺寸查看图标的轮廓、大色块及识别细节。指出难以区分的图标位置和原因；范围内没有图标时如实记录。'},
  {id:'lighting-hierarchy',label:'光效层级',blocking:false,requirement:'按本次要求和选定参考对照同类控件的光照方向、描边粗细和投影，检查背景与次要装饰的对比、主操作和选中态等反馈的清晰度，以及文字和数值周围的阅读空间。指出具体位置和原因。'},
  {id:'material-consistency',label:'材质一致性',blocking:false,requirement:'按本次要求和选定参考核对同类材质是否一致、不同材质的质感与反光是否符合各自特征。指出具体位置和原因。'},
 ];
 return {protocol:canvasRestyleReviewProtocol,images,checks};
}

export function canvasRevisionReview(input,images,base,previous,scope){
 const items=base.canvasReview?.items??[];
 const previousResolved=items.some(item=>item.id==='prior-issues'&&item.status==='pass');
 const issues=new Map((previousResolved?[]:previous?.priorIssues??[]).map(item=>[item.key,item]));
 for(const item of items){
  if(item.id==='prior-issues'||item.status!=='failed'||item.blocking===false)continue;
  const key=item.issueKey??item.id;
  issues.set(key,{key,label:item.label,evidence:item.evidence});
 }
 const priorIssues=[...issues.values()],region=input.revisionRegion??input.detailTarget?.region;
 const checks=[
  {id:'requirements',label:'本次修改与功能完整性',blocking:true,requirement:'对照修改底图和本次修改要求，逐项核对是否实际完成。检查功能入口、布局、文案及选中或锁定状态是否完整。'+reviewDisplayRequirements(input)+'写出具体漏改、误改或新增的对象。'},
  {id:'revision-scope',label:'修改范围与底图保留',blocking:true,requirement:region?
   `按底图原像素 x=${region.x}、y=${region.y}、宽=${region.width}、高=${region.height} 核对。范围外沿用底图，指出实际越界的改动。`:
   '按本次要求核对变化对象及其必要关联部分。逐项检查其余布局、风格和内容。数字、进度与提醒按功能完整性检查的口径核对。'},
 ];
 if(images.some(image=>['style','layout','component','content'].includes(image.purpose)))
  checks.push({id:'revision-references',label:'本次参考图的用途和范围',blocking:true,requirement:'按本次每张参考图冻结的用途和适用范围审核，范围内按明确修改要求落地，范围外保护原布局及功能。内容参考中的数字、进度与提醒按功能完整性检查的口径核对。'});
 if(priorIssues.length)
  checks.push({id:'prior-issues',label:'原审核阻断项',blocking:true,requirement:'对照以下问题和本次成图，按本次明确要求、画布适配与功能完整性检查的口径核对。符合本次尺寸、数字、进度与提醒规则的旧问题视为已解决。一般材质或描边优化归对应的外观项。依据成图给出逐项证据。\n'+
   priorIssues.map(item=>item.label+'：'+item.evidence).join('\n')});
 checks.push(...canvasRestyleReview(input,images,scope).checks.filter(check=>['source-content','display-details','icon-readability','lighting-hierarchy','material-consistency'].includes(check.id)));
 return {protocol:canvasRestyleReviewProtocol,images,checks,...(priorIssues.length?{priorIssues}:{})};
}

export function canvasRestyleReviewResult(context,candidateSha256,executorId,value){
 const {protocol,checks,images}=context.canvasReview;
 const allowAdvice=protocol===canvasRestyleReviewProtocol;
 const statuses=allowAdvice?['pass','failed','uncertain','advice']:['pass','failed','uncertain'];
 const requiredDigests=[...new Set(images.map(image=>image.sha256))].sort();
 const valid=value?.method==='actual-image-comparison'&&value.role==='independent-reviewer'&&
  typeof value.reviewerId==='string'&&value.reviewerId.trim()&&value.reviewerId.trim()!==executorId&&
  value.inputDigest===context.inputDigest&&value.candidateSha256===candidateSha256&&Array.isArray(value.sourceSha256s)&&value.sourceSha256s.every(sha=>typeof sha==='string')&&
  isDeepStrictEqual([...new Set(value.sourceSha256s)].sort(),requiredDigests);
 const validKey=key=>typeof key==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(key);
 const items=checks.map(({id,label,blocking,allowAdvice:checkAllowsAdvice})=>{
  const item=valid&&value.items?.[id];
  const check={id,label,...(typeof blocking==='boolean'?{blocking}:{})};
  if(!item||!statuses.includes(item.status)||typeof item.evidence!=='string'||!item.evidence.trim()||item.evidence.length>2000)
   return {...check,status:'uncertain',evidence:missingCanvasReviewEvidence};
  if(checkAllowsAdvice===false&&item.status==='advice')return {...check,status:'uncertain',evidence:item.evidence.trim()};
  const needsRevision=item.status==='failed'||item.status==='advice';
  const revisionInstruction=needsRevision&&typeof item.revisionInstruction==='string'?item.revisionInstruction.replace(/\s+/g,' ').trim():'';
  const issueKey=allowAdvice&&needsRevision&&typeof item.issueKey==='string'?item.issueKey.trim().toLowerCase():'';
  const duplicateIssueKeys=allowAdvice&&id==='prior-issues'&&item.status!=='pass'&&Array.isArray(item.duplicateIssueKeys)&&
   item.duplicateIssueKeys.length>0&&item.duplicateIssueKeys.length<=20&&item.duplicateIssueKeys.every(validKey)?[...new Set(item.duplicateIssueKeys)]:null;
  return {...check,status:item.status,evidence:item.evidence.trim(),...(revisionInstruction&&revisionInstruction.length<=180?{revisionInstruction}:{}),
   ...(validKey(issueKey)?{issueKey}:{}),...(duplicateIssueKeys?{duplicateIssueKeys}:{})};
 });
 const required=items.filter(item=>item.blocking!==false);
 const strictRevision=!!(context.input?.revisionOf||context.autoRepairOf);
 const status=required.some(item=>item.status==='failed')?'failed':
  required.every(item=>item.status==='pass'||!strictRevision&&item.status==='advice')?'pass':'uncertain';
 return {status,inputDigest:context.inputDigest,candidateSha256,sourceSha256s:requiredDigests,...(valid?{reviewerId:value.reviewerId.trim()}:{}),items};
}
