// 页面读模型不改变历史记录、批准摘要或原始素材。
export const batchVisualStopCondition='独立审核通过、次数用完或没有明确可修复项时停止；调用失败或结果未知时，先核对原请求。';
export const batchVisualRepairPolicy='explicit-review';
export function analysisRecheckInstructions(instructions='') {
 return '实际查看原图，对照 context.previousDraft 中已保存的用户清单修订与待核验标注，核实组件边界及普通文字归属；保留用户已明确的拆分意图，仅在关键冲突时提出具体问题。'+(instructions.trim()?' 补充要求：'+instructions.trim():'');
}
export function orderedPages(project,mode='created') {
 return project.pages.map((page,index)=>{const time=Date.parse(page.createdAt);return {page,index,time:Number.isFinite(time)?time:-Infinity};})
  .sort((a,b)=>(mode==='name'?a.page.name.localeCompare(b.page.name,'zh-CN',{numeric:true}):a.time-b.time)||a.index-b.index)
  .map(entry=>entry.page);
}
export const imageUploadLimit=25*1024*1024;
export const imageUploadIssue='上传图片上限为 25 MB，请缩小后重试';
export function imageDecodeIssue({width,height}){
 const size=`${width} × ${height}`;
 if(![width,height].every(n=>Number.isInteger(n)&&n>=1&&n<=8192))return `${size} · 图片解码要求宽高各为 1 至 8192 像素`;
 if(width*height>32_000_000)return `${size} · 图片解码上限为 3200 万像素，请缩小原图`;
 return '';
}
export function pngHeaderSize(bytes){
 if(bytes.length<24||bytes[0]!==137||String.fromCharCode(...bytes.slice(12,16))!=='IHDR')return null;
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 return {width:view.getUint32(16),height:view.getUint32(20)};
}
export function designSizeNotice({width,height}){
 if(![width,height].every(n=>Number.isInteger(n)&&n>=1&&n<=8192))return '画布宽高须为 1 至 8192 的整数。';
 return width*height>32_000_000?'可保留设计画幅。整屏 PNG 合成与适配预览上限为 3200 万像素，使用前请缩小画布。':'';
}
export function duplicateImport(project,batch,sha256,businessState=null) {
 const pages=new Map(project.pages.map(page=>[page.id,page]));
 const matches=item=>item.status==='imported'&&item.source?.sha256===sha256&&(item.businessState??null)===businessState;
 const batchResult=(origin,item)=>({batchId:origin.id,itemId:item.id,relativePath:item.relativePath,pageId:item.pageId,
  pageName:pages.get(item.pageId)?.name??item.name.replace(/\.[^.]+$/,'').slice(0,120).trim()});
 const first=batch?.items.find(item=>matches(item)&&pages.has(item.pageId));
 if(first)return batchResult(batch,first);
 for(const page of project.pages){
  if((page.businessState??null)!==businessState)continue;
  const reference=latestPageSourceReference(project,page.id);
  if(reference&&(reference.source?.sha256??reference.sha256)===sha256)return {pageId:page.id,pageName:page.name,referenceId:reference.id,relativePath:reference.name};
  const source=!reference&&pageSourceImage(project,page.id);
  if(source?.kind==='asset'&&source.sha256===sha256)return {pageId:page.id,pageName:page.name,relativePath:source.name};
 }
 for(const origin of project.imageImport?.batches??[]){
  if(origin===batch)continue;
  const item=origin.items.find(item=>matches(item)&&pages.has(item.pageId));
  if(item)return batchResult(origin,item);
 }
 return null;
}
export function batchImageLayerVersions(project) {
 const referenceIds=new Set((project.imageImport?.batches??[]).flatMap(batch=>batch.items.filter(item=>item.status==='imported').map(item=>item.referenceId)));
 const recordedIds=new Set(project.imageImport?.legacyLayerVersionIds??[]);
 const linkedVersions=new Map();
 for(const page of [...project.pages,...(project.deletedPages??[]).map(entry=>entry.page)]){
  for(const layer of page.instances){
   if(layer.type==='image'&&layer.sourceImage&&referenceIds.has(layer.sourceImage.referenceId))linkedVersions.set(layer.versionId,layer.sourceImage.sha256);
  }
 }
 return project.versions.filter(version=>version.batchImageLayer||recordedIds.has(version.id)||
  (!version.generation&&version.sha256&&linkedVersions.get(version.id)===version.sha256));
}
export function componentLibraryVersions(project) {
 const pageImages=new Set(batchImageLayerVersions(project).map(version=>version.id));
 return project.versions.filter(version=>!pageImages.has(version.id));
}
export const visualScreenshotFunctions='沿用当前原图的页面功能和元素';
export const legacyVisualScreenshotFunctions='保留当前原图的全部功能内容、普通文案与数值';
export const visualPreservationFormDefaults={
 layout:'按已确认布局控制执行',
 text:'保留未明确要求修改的全部普通文字',
 values:'保持对应区域的数字可读，明确指定的数值按要求执行',
 overlay:'保留原蒙层与模态层次，须实际对照',
 artwork:'按已确认风格控制执行',
 changeArea:'按已确认范围执行；圈选时仅合入矩形内候选',
};
export const visualRegionalLayoutLabel='大区域的相对位置';
export const requiresCanvasRestyleReview=input=>!!input?.revisionOf||input?.creationControls?.style==='change'||input?.creationControls?.layout==='change'||
 input?.referenceBindings?.some(binding=>binding.purpose==='style')===true;
export function visualFunctionsForSource(value,structureReferenceId,textControl){
 return structureReferenceId&&textControl==='change'&&value?.trim()===legacyVisualScreenshotFunctions?visualScreenshotFunctions:value;
}
const revisionDefaults={
 layout:'将资源与状态栏、功能入口、关卡导航、主按钮和底栏的外框对齐底图。场景与装饰保持控件间距和遮挡关系。',
 style:'用参考图的配色、底板、边框和材质统一主要控件，收敛偏离参考的颜色与高光。',
 icons:'在原控件外框内重绘指定图标的主体、底板和描边，保留每个图标的功能含义。',
 terrain:'按参考重绘关卡地块及徽章，保留各节点的外框、顺序与选中、完成、锁定状态。',
 characters:'按参考重绘指定角色与士兵的比例、装备和材质，保持原有站位。',
 lettering:'重新绘制指定字形，保持文案与数字可读，落实明确的内容替换。',
 requirements:'对照底图与创作要求，补齐缺失的功能入口、文案、数字展示与区域提醒。',
 'icon-readability':'优化容易混淆的图标，强化轮廓和大色块，让功能在实际显示尺寸下可辨。',
 'lighting-hierarchy':'降低背景、次要装饰与光轨亮度，突出主操作和选中态，留出文字阅读空间。',
 'material-consistency':'统一同类控件的材质和边缘处理，按参考分别表现石、木与金属的质感和反光。'
};
const regionalRevisionDefaults={
 layout:'按结构参考调整各大区域的相对位置，区内可重新组织并保留功能入口。',
 icons:'按风格参考重绘指定图标的主体、底板和描边，保留功能含义。',
 terrain:'按风格参考重绘关卡地块及徽章，保留节点顺序和选中、完成、锁定状态。',
 characters:'按本次风格要求重绘指定角色与士兵的形象、装备和材质，保留玩法职责。',
};
export const canvasReviewItemCanRevise=item=>item.status==='failed'||item.status==='advice';
export function visualCanvasFit(canvas,original){
 const delta=Math.abs(canvas.width*original.height-canvas.height*original.width);
 // 等比适配与铺满在非基准轴上相差不足一个画布像素时，采用整像素画布外框。
 if(delta<Math.min(original.width,original.height))return {mode:delta?'cover':'exact',width:canvas.width,height:canvas.height};
 const scale=Math.min(canvas.width/original.width,canvas.height/original.height);
 return {mode:'contain',width:original.width*scale,height:original.height*scale};
}
export function visualCanvasPlacement(canvas,original){
 const {mode,width,height}=visualCanvasFit(canvas,original);
 return {x:(canvas.width-width)/2,y:(canvas.height-height)/2,width,height,...(mode==='cover'?{imageFit:'cover'}:{})};
}
// 观察框与分层装配共用相同的等比缩放、居中偏移和像素取整。
export function sourceToCanvas(canvas,source){
 const scale=Math.min(canvas.width/source.width,canvas.height/source.height);
 return {scale,offsetX:(canvas.width-source.width*scale)/2,offsetY:(canvas.height-source.height*scale)/2};
}
// 对齐到设计画布。接近同一比例的图片直接对齐边缘，其他比例保留居中留边。
export function mappingForReview(canvas,source){
 const {scale,offsetX,offsetY}=sourceToCanvas(canvas,source);
 const fill=visualCanvasFit(canvas,source).mode!=='contain'||Math.max(offsetX,offsetY)<=1;
 const width=fill?canvas.width:Math.max(1,Math.round(source.width*scale));
 const height=fill?canvas.height:Math.max(1,Math.round(source.height*scale));
 const x=Math.floor((canvas.width-width)/2),y=Math.floor((canvas.height-height)/2);
 const map=(box,inverse=false)=>box?.map((v,i)=>{
  const d=i%2?y:x,n=i%2?source.height:source.width,size=i%2?height:width;
  return Math.round(inverse?(v-d)*n/size:d+v*size/n);
 });
 const clip=(box,w,h)=>{
  if(!box)return;
  const l=Math.min(w-1,Math.max(0,box[0])),t=Math.min(h-1,Math.max(0,box[1]));
  return [l,t,Math.max(l+1,Math.min(w,box[2])),Math.max(t+1,Math.min(h,box[3]))];
 };
 return {x,y,width,height,toDesign:b=>clip(map(b),canvas.width,canvas.height),toSource:b=>clip(map(b,true),source.width,source.height)};
}
export function componentPixelSize(width,height){
 return {width:Math.max(1,Math.round(width)),height:Math.max(1,Math.round(height))};
}
export function observedPlacement(box,{scale,offsetX,offsetY},{integerSize=false,source,canvas}={}){
 if(integerSize&&source&&canvas&&box[0]===0&&box[1]===0&&box[2]===source.width&&box[3]===source.height
  &&visualCanvasFit(canvas,source).mode!=='contain')
  return {x:0,y:0,width:canvas.width,height:canvas.height,rotation:0};
 const round=value=>Math.round(value*100)/100;
 const width=(box[2]-box[0])*scale,height=(box[3]-box[1])*scale;
 const size=integerSize?componentPixelSize(width,height):{width:Math.max(.01,round(width)),height:Math.max(.01,round(height))};
 return {x:round(offsetX+box[0]*scale),y:round(offsetY+box[1]*scale),...size,rotation:0};
}
export const missingCanvasReviewEvidence='缺少对照原图与本次返回的独立核对记录。';
export function canvasReviewEvidenceItems(review){
 return review?.reviewerId?(review.items??[]).filter(item=>item.evidence&&item.evidence!==missingCanvasReviewEvidence):[];
}
export function canvasReviewIssueRows(review,strictRevision=false){
 const rows=canvasReviewEvidenceItems(review).map(item=>{
  const required=item.blocking!==false;
  const outcome=item.status==='pass'?'passed':
   required&&item.status==='failed'?'blocking':
   required&&(item.status==='uncertain'||strictRevision&&item.status==='advice')?'pending':
   item.status==='uncertain'?'optional':'advice';
  return {...item,outcome};
 });
 const order={blocking:0,pending:1,advice:2,optional:3,passed:4};
 const direct=rows.filter(row=>row.id!=='prior-issues'&&row.issueKey&&row.outcome!=='passed');
 const reportedKeys=new Set(),reportedEvidence=new Map();
 return rows.toSorted((a,b)=>order[a.outcome]-order[b.outcome]||Number(a.id==='prior-issues')-Number(b.id==='prior-issues')).flatMap(row=>{
  if(row.outcome==='passed')return [row];
  const compound=row.id==='prior-issues'&&row.duplicateIssueKeys?.length;
  if(compound&&row.duplicateIssueKeys.every(key=>direct.some(item=>item.issueKey===key&&order[item.outcome]<=order[row.outcome])))return [];
  const key=compound?undefined:row.issueKey;
  const evidence=row.evidence.replace(/\s+/g,' ').trim().replace(/[。.!！?？]$/,'');
  const already=reportedEvidence.get(evidence);
  if(key?reportedKeys.has(key)||already?.has(undefined):already)return [];
  if(key)reportedKeys.add(key);
  if(already)already.add(key);
  else reportedEvidence.set(evidence,new Set([key]));
  return [compound?{...row,issueKey:undefined}:row];
 });
}
export function visualCanvasReviewPending(candidate){
 return !!(candidate?.awaitingCanvasReview||candidate?.canvasReview?.status==='uncertain'&&!canvasReviewEvidenceItems(candidate.canvasReview).length);
}
export function canvasReviewHasUnconfirmedRequirements(review,context){
 const strictRevision=context?.input?.revisionOf||context?.autoRepairOf;
 return review?.items.some(item=>item.blocking!==false&&(item.status==='uncertain'||strictRevision&&item.status==='advice'))??false;
}
export function batchVisualRepairIssues(review){
 return canvasReviewIssueRows({...review,items:(review?.items??[]).filter(item=>item.revisionInstruction)},true).filter(item=>item.outcome==='blocking');
}
function canvasRevisionSection(review,legacy=false,grouped=false){
 const issues=(grouped?canvasReviewIssueRows(review):review?.items)?.filter(canvasReviewItemCanRevise)??[];
 if(!issues.length)return '';
 const blockingFailure=item=>item.status==='failed'&&item.blocking!==false;
 const items=legacy?issues:issues.toSorted((a,b)=>Number(blockingFailure(b))-Number(blockingFailure(a)));
 const seen=new Set(),lines=new Set();
 const regionalLayout=review.items.some(item=>item.id==='layout'&&item.label===visualRegionalLayoutLabel);
 for(const item of items){
  if(!legacy&&item.issueKey){
   if(seen.has(item.issueKey))continue;
   seen.add(item.issueKey);
  }
  const fallback=(regionalLayout?regionalRevisionDefaults[item.id]:undefined)??revisionDefaults[item.id];
  lines.add(legacy?item.label+'：'+item.evidence:item.revisionInstruction??fallback??'按本次要求核对'+item.label+'涉及的目标。');
 }
 return '针对上次核对结果修订：\n'+[...lines].map(line=>'- '+line).join('\n');
}
export function visualRevisionParts(value,candidates,review){
 let requirements=value??'',priorReview;
 for(const candidate of candidates){
  const prior=candidate.canvasReview;
  for(const section of new Set([canvasRevisionSection(prior,true),canvasRevisionSection(prior),canvasRevisionSection(prior,false,true)])){
   if(!section||!requirements.includes(section))continue;
   requirements=requirements.replaceAll(section,'');priorReview=prior;
  }
 }
 return {requirements:requirements.trim(),revision:canvasRevisionSection(review??priorReview,false,true)};
}
export const isImageVersionNodeDeleted=(page,nodeId)=>page?.deletedImageVersionNodes?.includes(nodeId)===true;
export function isVisualCandidateRemoved(project,page,candidateId){
 if(project.visualSourceTrash?.includes(candidateId)||isImageVersionNodeDeleted(page,candidateId))return true;
 if(!page?.deletedImageVersionNodes?.length)return false;
 const candidate=project.visualDrafts?.candidates?.find(item=>item.id===candidateId);
 const sha256=candidate?.effective?.sha256;
 if(!sha256||sha256===candidate.sha256)return false;
 // 旧结果入口显示合成审核图。这张图可独立于原始返回被移出画布。
 return project.referencePlanning?.references?.some(ref=>ref.source?.kind==='visual-draft'&&
  ref.source.candidateId===candidateId&&ref.sha256===sha256&&isImageVersionNodeDeleted(page,ref.id))===true;
}

export function visualPageState(project,pageId) {
 const s={approvals:[],attempts:[],requests:[],candidates:[],...project.visualDrafts};
 if(!pageId)return s;
 const candidatePage=c=>c.pageId??s.attempts.find(a=>a.id===c.attemptId)?.context?.pageId??s.approvals.find(a=>a.id===c.approvalId)?.input?.pageId;
 const input=s.pageInputs?.[pageId]??(s.input?.pageId===pageId?s.input:null);
 const selection=s.pageSelections?.[pageId]??(s.selection&&(s.selection.pageId===pageId||candidatePage(s.candidates.find(c=>c.id===s.selection.candidateId)??{})===pageId)?s.selection:null);
 return {...s,input,selection,restoredRevision:s.pageRestoredRevisions?.[pageId]??(s.restoredRevision?.pageId===pageId?s.restoredRevision:null),candidates:s.candidates.filter(c=>candidatePage(c)===pageId),attempts:s.attempts.filter(a=>a.context?.pageId===pageId),requests:s.requests.filter(r=>r.context?.pageId===pageId)};
}

export const visualRevisionReferenceLabels={content:'功能与状态参考',style:'风格参考',layout:'结构参考'};

export function visualRevisionReferencePlan(project,pageId,baseId,requirements,manual=[],overrides={}){
 const clauses=requirements.split(/[。；;，,！!？?\r\n]+|并且|同时|且|但是/).map(part=>part.replace(/^[-*\s]+/,''))
  .filter(part=>!/^(?:请)?(?:不要|不用|不必|无需|不再|不参考|不按|忽略|禁止|别)/.test(part));
 const needs={
  content:clauses.some(part=>/(?:原图|原始(?:图片|截图|战场图|界面图)|最初(?:的)?截图)/.test(part)&&
   /核对|恢复|补回|还原|单位|角色|士兵|功能|入口|资源|文案|文字|数值|红点|数量|身份|状态/.test(part)),
  style:clauses.some(part=>/(?:风格|配色|材质)(?:参考|样图)|风格图|(?:按|参照|对照|贴近|更像)[^。]{0,20}(?:之前|上次|先前)[^。]{0,12}(?:风格|配色|材质)/.test(part)||
   !/结构|布局|原图/.test(part)&&/(?:按|对照|参照|贴近|更像)[^。]{0,20}参考(?:图)?[^。]{0,25}(?:重绘|外观|风格|配色|材质)/.test(part)),
  layout:clauses.some(part=>/结构参考|布局参考|结构图|布局图|重排|重新布局|调整布局|修改布局|更改布局/.test(part)),
 };
 const purposes=Object.keys(needs).filter(purpose=>(needs[purpose]||typeof overrides[purpose]==='string')&&
  !manual.some(binding=>binding.referenceId&&binding.purpose===purpose));
 if(!purposes.length)return [];
 const state=visualPageState(project,pageId),lineage=[],seen=new Set();
 let candidate=state.candidates.find(item=>item.id===baseId);
 while(candidate&&!seen.has(candidate.id)){
  seen.add(candidate.id);
  const context=state.attempts.find(item=>item.id===candidate.attemptId)?.context;
  if(context)lineage.push(context);
  const parent=context?.input?.revisionOf??context?.parentCandidateId??context?.input?.sourceCandidateId??candidate.parentVersionId;
  candidate=state.candidates.find(item=>item.id===parent);
 }
 const references=project.referencePlanning?.references.filter(ref=>!ref.deletedAt)??[];
 const byId=new Map(references.map(ref=>[ref.id,ref]));
 const original=lineage.findLast(context=>context.input?.structureReferenceId||context.structureReference?.id);
 const defaults={content:'本次明确要求核对的内容与状态',style:'本次明确要求修改的外观',layout:'本次明确要求调整的布局'};
 return purposes.map(purpose=>{
  const scope=defaults[purpose];
  if(Object.hasOwn(overrides,purpose)){
   const chosen=overrides[purpose];
   return {purpose,scope,removed:chosen===null,reference:byId.get(chosen)};
  }
  const prior=lineage.find(context=>context.referenceBindings?.some(binding=>binding.purpose===purpose)||
   purpose==='style'&&context.styleReferences?.length);
  let choices=prior?.referenceBindings?.filter(binding=>binding.purpose===purpose)??[];
  if(!choices.length&&purpose==='style'){
   choices=(prior?.styleReferences??[]).flatMap(asset=>byId.has(asset.id)?[{referenceId:asset.id,scope}]:
    references.filter(ref=>ref.sha256===asset.sha256).map(ref=>({referenceId:ref.id,scope})));
  }
  if(purpose==='content'&&original)
   choices=[{referenceId:original.input?.structureReferenceId??original.structureReference.id,scope}];
  const candidates=[...new Map(choices.map(binding=>[binding.referenceId,binding])).values()];
  const mentioned=candidates.filter(binding=>{
   const name=byId.get(binding.referenceId)?.name?.replace(/\.[^.]+$/,'');
   return name&&requirements.includes(name)||binding.scope&&binding.scope!=='整个界面'&&binding.scope!==scope&&requirements.includes(binding.scope);
  });
  const preferred=candidates.filter(binding=>prior?.input?.referenceResolutions?.some(rule=>rule.purpose===purpose&&rule.scope===binding.scope&&rule.referenceId===binding.referenceId));
  const pool=mentioned.length?mentioned:preferred.length?preferred:candidates;
  const selection=pool.length===1?pool[0]:null;
  return {purpose,scope,reference:byId.get(selection?.referenceId),ambiguous:pool.length>1};
 });
}

export function latestCanvasVisual(project,pageId){
 const page=project.pages.find(p=>p.id===pageId);
 return visualPageState(project,pageId).candidates.findLast(candidate=>{
  const placement=candidate.canvasPlacement;
  return placement&&!isVisualCandidateRemoved(project,page,candidate.id)&&page?.instances.some(layer=>layer.id===placement.instanceId&&layer.versionId===placement.versionId&&layer.visible!==false&&!page.groups?.some(group=>group.id===layer.groupId&&group.visible===false));
 });
}

export const visualVersionNumber=(candidates,id)=>candidates.findIndex(candidate=>candidate.id===id)+1;

export function visualStyleCanvasSource(candidate,context){
 const review=candidate?.canvasReview;
 return !!(candidate?.canvasPlacement&&context&&!candidate.awaitingCanvasReview&&
  (!context.canvasReview&&!review||review?.status==='pass'&&review.reviewerId&&
   review.inputDigest===candidate.inputDigest&&review.candidateSha256===(candidate.effective?.sha256??candidate.sha256)));
}

export function visualStyleSourceReady(candidate,context){
 const review=candidate?.preservationReview;
 if(context?.approval?.batch&&candidate?.canvasReview?.status!=='pass')return false;
 return visualStyleCanvasSource(candidate,context)||!!(context&&review?.status==='pass'&&
  review.inputDigest===candidate.inputDigest&&review.candidateSha256===(candidate.effective?.sha256??candidate.sha256)&&
  (!context.input?.preservation?.region||candidate.effective));
}

function namedStyle(value) {
  const name = value?.trim();
  return name && (/风格$/.test(name) ? name : `${name}风格`);
}

function referenceStyleName(filename) {
  const name = filename?.replace(/\.[^.]+$/, '')
    .replace(/^(?:整体)?风格(?:参考图?|图)[\s_：:—–-]*/, '')
    .replace(/[\s_：:—–-]*(?:整体)?风格(?:参考图?|图)$/, '').trim();
  return name && !/^(?:(?:整体)?风格|参考图?|(?:img|dsc|image|screenshot)[\s_-]*\d*|\d+)$/i.test(name) ? namedStyle(name) : null;
}

export function preferredVisualStyleName(context) {
  const input=context?.input;
  const instructions=[input?.visualRequirements,input?.creationControls?.instructions].filter(Boolean).join('\n');
  const explicit=instructions.match(/^[ \t]*风格名称[：:]([^\r\n]+)/m)?.[1].trim();
  const theme=instructions.match(/[“「"]([^”」"\r\n]{1,30})[”」"][ \t]*(?:风格|题材)/)?.[1];
  return (explicit||namedStyle(theme)||context?.savedStyle?.name)?.slice(0,120);
}

export function defaultVisualStyleName(state, candidate) {
  const seen = new Set();
  while (candidate && !seen.has(candidate.id)) {
    seen.add(candidate.id);
    const context = state.attempts.find(attempt => attempt.id === candidate.attemptId)?.context;
    const input = context?.input;
    const styleName = preferredVisualStyleName(context);
    if (styleName) return styleName;

    const bindings = context?.referenceBindings ?? input?.referenceBindings ?? [];
    const names = new Set([
      ...bindings.filter(binding => binding.purpose === 'style').map(binding => binding.reference?.name),
      ...(context?.styleReferences ?? []).map(reference => reference.name)
    ].map(referenceStyleName).filter(Boolean));
    if (names.size === 1) return [...names][0].slice(0, 120);
    if (names.size > 1) break;

    candidate = state.candidates.find(parent => context?.autoRepairOf && parent.requestId === context.autoRepairOf)
      ?? state.candidates.find(parent => parent.id === input?.revisionOf);
  }
  return '自定义风格';
}

export function canvasLayerName(project,pageId,layer){
 if(layer.type!=='image'||layer.name!=='生成的视觉稿')return layer.name;
 const candidates=visualPageState(project,pageId).candidates;
 const candidate=candidates.find(({canvasPlacement})=>canvasPlacement?.instanceId===layer.id&&canvasPlacement.versionId===layer.versionId);
 return candidate?'生成版本 '+visualVersionNumber(candidates,candidate.id):layer.name;
}

export function visualSourceName(project,candidate){
 const state=visualPageState(project);
 const pageId=candidate.pageId??state.attempts.find(a=>a.id===candidate.attemptId)?.context?.pageId??state.approvals.find(a=>a.id===candidate.approvalId)?.input?.pageId;
 const page=project.pages.find(p=>p.id===pageId)??project.deletedPages?.find(r=>r.page.id===pageId)?.page;
 const number=visualVersionNumber(visualPageState(project,pageId).candidates,candidate.id);
 return (page?page.name+' · ':'')+'生成版本 '+number;
}

export function directionReplacementFor(project,target){
 const approvalId=target.approval?.id??target.approvalId;
 return (project.directionReplacements?.records??[]).find(record=>record.affected.some(a=>
  a.requestId&&a.requestId===target.requestId||
  a.stage==='component'&&a.approvalId===approvalId&&a.pageId===target.pageId&&a.componentId===target.componentId||
  a.stage==='visual'&&a.approvalId===approvalId&&a.pageId===target.pageId));
}
function visualExecutionStopped(project,requestId){
 return project.projectDialogue?.controls?.findLast(control=>control.stage==='visual'&&control.requestId===requestId)?.state==='stopped';
}
export const stoppedProductionApprovalMessage='原批准对应的执行安排已结束，请为新任务明确确认制作范围与预算。';
export const visualRequestAlreadyUsedMessage='此请求标识已用于其他视觉稿，请核对原请求。';
export function cancelledBatchVisualApproval(project,approvalId){
 return !!approvalId&&(project.batchVisualCreation?.batches??[]).some(batch=>
  batch.reviews.some(review=>review.cancelledAt&&review.members.some(member=>member.approvalId===approvalId)));
}
export function pausedBatchVisualApproval(project,approvalId){
 return !!approvalId&&(project.batchVisualCreation?.batches??[]).some(batch=>
  batch.reviews.some(review=>review.dispatchQueue?.pausedAt&&review.members.some(member=>member.approvalId===approvalId)));
}
export function batchVisualRetryControls(project,approvalId){
 return (project.projectDialogue?.controls??[]).filter(control=>control.stage==='visual'&&control.state==='stopped'&&
  control.batchRetry?.approvalId===approvalId&&control.batchRetry?.requestId);
}
export function visualApprovalStopped(project,approvalId,requestId,autoRepairOf){
 const retries=batchVisualRetryControls(project,approvalId),latest=retries.at(-1)?.batchRetry.requestId;
 const linkedRetry=latest&&(requestId===latest||autoRepairOf);
 return cancelledBatchVisualApproval(project,approvalId)||(project.visualDrafts?.attempts??[]).some(attempt=>attempt.approvalId===approvalId&&attempt.requestId&&
  attempt.requestId!==requestId&&!project.portableRecovery?.requestIds?.includes(attempt.requestId)&&visualExecutionStopped(project,attempt.requestId)&&
  !(linkedRetry&&retries.some(control=>control.requestId===attempt.requestId)));
}
export const visualDispatchWaitExpired=record=>record?.status==='unknown'&&record.reasonCode==='response-timeout'&&
 record.responseWait?.status==='expired'&&(record.responseWait.phase==='visual-dispatch'||!record.responseWait.phase&&!record.execution?.startedAt);
export function visualReservationExpiredBeforeStart(record,project){
 const wait=record?.responseWait,execution=record?.execution;
 if(record?.context?.kind!=='visual-draft'||record.status!=='unknown'||record.reasonCode!=='response-timeout'||
    record.lastConfirmedStatus!=='queued'||!wait?.directHandoff||!wait.handoffReceived||wait.phase||
    wait.status!=='expired'||!(Date.parse(wait.expiresAt)<=Date.now())||execution?.state!=='reserved'||
    !execution.reservedAt||execution.startedAt||execution.endedAt||record.application?.status!=='execution-reserved'||
    record.application.executionGranted!==true||record.application.dispatchGranted||record.pendingReturn||record.persistenceError||record.source)return false;
 if(!project)return true;
 const attempt=project.visualDrafts?.attempts?.find(item=>item.requestId===record.requestId&&item.id===record.context.attemptId);
 return !!attempt&&attempt.status==='unknown'&&!attempt.startedAt&&!attempt.dispatchedAt&&!attempt.completedAt&&
  !project.visualDrafts.candidates?.some(item=>item.requestId===record.requestId||item.attemptId===attempt.id);
}
export function visualStoppedBeforeExecution(project,requestId){
 const attempt=project.visualDrafts?.attempts?.find(item=>item.requestId===requestId);
 if(attempt&&!attempt.dispatchedAt&&!attempt.startedAt&&cancelledBatchVisualApproval(project,attempt.approvalId))return true;
 if(!visualExecutionStopped(project,requestId))return false;
 const record=project.visualDrafts?.requests?.find(item=>item.requestId===requestId),execution=record?.execution;
 return !!attempt&&!attempt.dispatchedAt&&!attempt.startedAt&&(visualDispatchWaitExpired(record)||!execution?.reservedAt&&!execution?.executorId&&!execution?.startedAt);
}
export function visualUnresolvedAttempt(project,pageId,{forNewBatch=false}={}){
 return visualPageState(project,pageId).attempts.some(a=>
  !['completed','failed','result-rejected'].includes(a.status)&&!directionReplacementFor(project,{...a.context,requestId:a.requestId})&&
  !(forNewBatch&&cancelledBatchVisualApproval(project,a.approvalId))&&
  !visualStoppedBeforeExecution(project,a.requestId));
}
export function visualDetailForkFor(project,pageId,inputDigest){
 return (project.pageOperations??[]).find(record=>record.kind==='fork-visual-detail'&&record.input.pageId===pageId&&record.input.inputDigest===inputDigest);
}
export function visualDetailSourceFor(candidate){
 if(!candidate)return null;
 const artifact=candidate.effective?{...candidate,...candidate.effective}:candidate;
 return {kind:'candidate',id:candidate.id,interfaceVersionId:candidate.interfaceVersionId??candidate.id,file:artifact.file,sha256:artifact.sha256,width:artifact.width,height:artifact.height};
}
export function matchesVisualDetailSource(candidate,source){
 const expected=visualDetailSourceFor(candidate);
 return !!expected&&!!source&&Object.keys(expected).every(key=>expected[key]===source[key]);
}
export function visualDetailCandidate(project,page,candidateId){
 if(!page)return null;
 const local=visualPageState(project,page.id).candidates.find(c=>c.id===candidateId);
 if(local)return local;
 const branch=page.visualDetailBranch;
 if(branch?.source.id!==candidateId)return null;
 const original=visualPageState(project,branch.sourcePageId).candidates.find(c=>c.id===candidateId);
 return matchesVisualDetailSource(original,branch.source)?original:null;
}

export const COMPONENT_PAGE_SCOPE='current-pages';
export function componentPageItems(project){return project.pages.map(page=>({id:page.id,pageId:page.id,name:page.name,relativePath:page.name,status:'imported',pageScope:true}));}
export function visualPageItems(project){
 return componentPageItems(project).map(item=>{
  const source=pageSourceImage(project,item.pageId),page=project.pages.find(page=>page.id===item.pageId);
  if(!source)return {...item,status:'unavailable'};
  return {...item,businessState:page.businessState,source:{...source,width:page.width,height:page.height},
   ...(source.kind==='reference'?{referenceId:source.id}:{})};
 });
}
// 当前界面的源图只用于预览和新任务输入，不作为已拆分组件或已审核图层。
export function latestPageSourceReference(project,pageId) {
 const page=project.pages.find(p=>p.id===pageId);
 const layers=[...page?.instances??[],...page?.canvasLayoutVersions?.parked.manual?.instances??[]];
 return (project.referencePlanning?.references??[]).findLast(ref=>!ref.deletedAt&&ref.source?.kind==='page-source'&&ref.source.pageId===pageId&&
  (!ref.source.canvasLayer||layers.some(layer=>layer.sourceImage?.referenceId===ref.id||
   layer.type==='image'&&layer.versionId===ref.source.versionId&&(!ref.source.layerId||layer.id===ref.source.layerId))));
}
export function canvasMaterialRelocation(project,batchId) {
 return project.imageImport?.materialRelocations?.findLast(record=>record.batchIds.includes(batchId));
}
export function canvasRelocatedSource(project,batchId,itemId) {
 return canvasMaterialRelocation(project,batchId)?.items.find(item=>item.batchId===batchId&&item.id===itemId);
}
export function canvasVerifiedInputHistory(project,pageId,sha256) {
 return (project.imageImport?.materialRelocations??[]).flatMap(record=>record.items)
  .filter(item=>item.pageId===pageId&&item.sha256===sha256&&item.verifiedPath)
  .map(item=>item.verifiedPath);
}
export function canvasPageInputPath(project,pageId) {
 let alternative=null;
 for(const batch of project.imageImport?.batches??[]){
  for(const item of batch.items){
   if((item.pageId??item.duplicateOf?.pageId)!==pageId)continue;
   const relocated=canvasRelocatedSource(project,batch.id,item.id);
   const path=relocated?relocated.verifiedPath:item.source?.localPath;
   if(path&&item.status==='imported')return path;
   alternative??=relocated?.verifiedPath;
  }
 }
 return alternative??null;
}
export function canvasPageSources(project,pageId) {
 const sources=new Map();
 for(const batch of project.imageImport?.batches??[]){
  for(const item of batch.items){
   if((item.pageId??item.duplicateOf?.pageId)!==pageId)continue;
   const originalPath=item.source?.localPath??item.filePath;
   if(!originalPath&&item.status!=='imported')continue;
   const relocated=canvasRelocatedSource(project,batch.id,item.id);
   const filePath=relocated?relocated.verifiedPath??null:originalPath??null;
   const sourcePath=batch.input?.canvasIntake?.entries.find(entry=>entry.id===item.id)?.sourcePath??batch.input?.canvasSource?.sourcePath??originalPath;
   const sha256=item.source?.sha256??item.sha256;
   const key=JSON.stringify([sourcePath,filePath,sha256]);
   const saved=sources.get(key)?.originalFile;
   const originalFile=item.status==='imported'?{batchId:batch.id,itemId:item.id}:saved;
   sources.set(key,{name:item.name,sourcePath,filePath,sha256,
    ...(originalFile?{originalFile}:{}),
    ...(batch.input?.canvasIntake?{importOperationId:batch.operationId}:{}),
    ...(relocated?{originalPath,candidatePath:relocated.candidatePath,availability:relocated.availability,relocationId:relocated.relocationId}:{})});
  }
 }
 return [...sources.values()];
}
export function pageSourceImage(project,pageId) {
 const page=project.pages.find(p=>p.id===pageId);if(!page)return null;
 const plan=project.referencePlanning??{},refs=(plan.references??[]).filter(r=>!r.deletedAt),visual=visualPageState(project,pageId);
 const selected=refs.find(r=>r.id===visual.selection?.referenceId),uploaded=latestPageSourceReference(project,pageId);
 const recentUpload=uploaded&&(!selected||uploaded.source.createdAt>visual.selection.confirmedAt)?uploaded:null;
 const analysis=(project.continuousCreation?.analyses??[]).find(a=>a.key===project.continuousCreation?.selectedAnalyses?.[pageId]);
 const sourceSelection=analysis?.batchSource??analysis?.dialogueSource,activeSource=sourceSelection&&sourceSelection.visualSelectionId===(visual.selection?.candidateId??null)&&(sourceSelection.pageSourceReferenceId??null)===(uploaded?.id??null)?sourceSelection.referenceId:null;
 const draft=[...(plan.versions??[])].reverse().find(d=>d.basis?.pageId===pageId);
 const imported=(project.imageImport?.batches??[]).flatMap(b=>b.items).find(i=>i.status==='imported'&&i.pageId===pageId);
 const creation=(project.stylePages?.creations??[]).find(c=>c.pageId===pageId);
 const ids=[activeSource,recentUpload?.id,selected?.id,analysis?.visualBasis?.referenceId,draft?.basis?.visualBasis?.referenceId,visual.input?.structureReferenceId,creation?.structure?.id,imported?.referenceId,uploaded?.id];

 const standalones=refs.filter(r=>r.role==='structure'&&!r.source?.canvasLayer);
 const reference=ids.map(id=>refs.find(r=>r.id===id)).find(Boolean)??(project.pages.length===1&&standalones.length===1?standalones[0]:null);
 if(reference)return {kind:'reference',id:reference.id,name:reference.name,width:reference.width,height:reference.height,sha256:reference.sha256};
 const sourceLayers=page.canvasLayoutVersions?.parked.manual?.instances??page.instances,layer=sourceLayers[0];
 if(sourceLayers.length===1&&layer.type==='image'&&!visual.candidates.some(c=>project.visualSourceTrash?.includes(c.id)&&c.canvasPlacement?.instanceId===layer.id&&c.canvasPlacement.versionId===layer.versionId)){
  const version=project.versions.find(v=>v.id===layer.versionId);
  if(version)return {kind:'asset',id:version.id,name:layer.name,width:version.width,height:version.height,sha256:version.sha256};
 }
 return null;
}
export function pageDraft(project,pageId) {
 const plan=project.referencePlanning;if(!plan)return null;
 const analyses=(project.continuousCreation?.analyses??[]).filter(a=>belongsToCurrentVersion(project,pageId,a)),a=analyses.find(a=>a.key===project.continuousCreation?.selectedAnalyses?.[pageId])??[...analyses].reverse().find(a=>a.pageId===pageId),input=(plan.requests??[]).find(r=>r.requestId===a?.requestId)?.context?.inputDigest??a?.draftInputDigest;
 const versions=[...(plan.versions??[])].reverse().filter(d=>d.basis?.pageId===pageId&&belongsToCurrentVersion(project,pageId,d.basis));
 return versions.find(d=>input&&d.basis.inputDigest===input)??versions[0]??(!visualPageState(project,pageId).selection?[...(plan.versions??[])].reverse().find(d=>d.basis?.pageId===pageId):null)??(plan.draft?.basis?.pageId===pageId&&belongsToCurrentVersion(project,pageId,plan.draft.basis)?plan.draft:null);
}

// 正式页面的规划仍是同一份实际清单；完整编辑器读取其当前审阅状态。
export function stylePageDraft(project,pageId,{review=true}={}) {
 const c=project.stylePages?.creations?.find(c=>c.pageId===pageId),plan=c?.plan;if(!plan)return null;
 const referenceId=c.preview?.referenceId??c.visualSource?.referenceId??c.structure?.id??null,reference=project.referencePlanning?.references.find(r=>r.id===referenceId);
 const reviewed=review&&c.planReview?.planDigest===plan.digest?project.referencePlanning.versions.find(d=>d.digest===c.planReview.listDigest):null,sameSource=v=>(!v.sourceReferenceId||v.sourceReferenceId===referenceId)&&(!v.sourceSha256||v.sourceSha256===reference?.sha256);
 const annotations=reviewed?[]:plan.annotations?.filter(sameSource)??(reference?plan.layout.images.filter(m=>m.sourceBBox[2]<=reference.width&&m.sourceBBox[3]<=reference.height).map(m=>({componentId:m.componentId,referenceBBox:m.sourceBBox,includes:plan.rows.find(r=>r.id===m.componentId).description,excludes:'独立普通文字及其他组件'})):[]);
 return {...structuredClone(plan),reviewDigest:reviewed?.digest??null,version:plan.listVersion??1,observations:structuredClone((reviewed?.observations??plan.observations??[]).filter(sameSource)),annotations:structuredClone(annotations),basis:{kind:'style-page-plan',projectId:project.id,pageId,creationId:c.id,styleVersionId:c.styleVersionId,styleDigest:c.style.digest,inputDigest:plan.analysisInputDigest,references:structuredClone([...(reference?[reference]:[]),...c.style.references.filter(r=>r.id!==referenceId)]),visualBasis:{mode:'uploaded',referenceId}}};
}

export function basisVersionId(project,basis) {
 return basis?.interfaceVersionId??project.referencePlanning?.references?.find(r=>r.id===basis?.visualBasis?.referenceId)?.source?.candidateId??basis?.visualBasis?.referenceId??null;
}
export function currentInterfaceVersionId(project,pageId) {
 const visualSelection=visualPageState(project,pageId).selection?.candidateId??null;
 const analysis=project.continuousCreation?.analyses?.find(a=>a.pageId===pageId&&a.key===project.continuousCreation?.selectedAnalyses?.[pageId]);
 // 批量显式分析原图或选用结果时，清单归属跟随该来源；视觉选用变化后原分析仅保留历史。
 const batchSource=analysis?.batchSource;
 const dialogueSource=analysis?.dialogueSource;
 if(dialogueSource&&dialogueSource.visualSelectionId===visualSelection){
  const refs=project.referencePlanning?.references??[];
  const uploaded=latestPageSourceReference(project,pageId);
  if((uploaded?.id??null)===dialogueSource.pageSourceReferenceId&&refs.some(item=>item.id===dialogueSource.referenceId&&!item.deletedAt))
   return dialogueSource.interfaceVersionId;
  if(uploaded)return uploaded.id;
 }
 return (batchSource&&batchSource.visualSelectionId===visualSelection?batchSource.interfaceVersionId:visualSelection??project.referencePlanning?.pageVersionSelections?.[pageId])??null;
}
export function belongsToCurrentVersion(project,pageId,basis) {
 const selected=currentInterfaceVersionId(project,pageId);
 return !selected||basisVersionId(project,basis)===selected;
}

export function currentPageAssemblies(project,pageId) {
 const draft=pageDraft(project,pageId);if(!draft)return [];
 return (project.sceneAssembly?.batches??[]).filter(batch=>batch.pageId===pageId&&batch.listDigest===draft.digest&&belongsToCurrentVersion(project,pageId,{...draft.basis,interfaceVersionId:batch.interfaceVersionId??basisVersionId(project,draft.basis)})&&batch.appliedPlanDigest&&batch.plans?.some(plan=>plan.digest===batch.appliedPlanDigest));
}

export function layerReviewSource(project,page,candidateId){
 const drafts=project.visualDrafts;
 const candidate=drafts?.candidates?.find(c=>c.id===candidateId&&c.pageId===page.id);
 if(!candidate||project.visualSourceTrash?.includes(candidateId)||page.deletedImageVersionNodes?.includes(candidateId))return;
 const review=candidate.canvasReview;
 const approval=drafts.approvals?.find(a=>a.id===candidate.approvalId&&a.inputDigest===candidate.inputDigest);
 const ref=approval?.input?.structureReference;
 const source=pageSourceImage(project,page.id);
 const attempt=drafts.attempts?.find(a=>a.id===candidate.attemptId);
 if(!candidate.requestId||!candidate.inputDigest||!candidate.sha256||attempt?.requestId!==candidate.requestId||
    attempt.approvalId!==candidate.approvalId||attempt.candidateId!==candidateId||attempt.inputDigest!==candidate.inputDigest||
    review?.status!=='failed'||review.inputDigest!==candidate.inputDigest||review.candidateSha256!==candidate.sha256||
    !ref?.id||!ref.sha256||ref.role!=='structure'||approval.input.pageId!==page.id||!review.sourceSha256s?.includes(ref.sha256)||
    source?.id!==ref.id||source.sha256!==ref.sha256||page.width!==approval.input.width||page.height!==approval.input.height)return;
 return {candidate,ref};
}

// 旧工程按采用记录顺序恢复每类最后一次选择，重新采用旧版时保留原时间和来源。
export function currentImageAdoption(page,layered){
 const canvas=page?.imageVersionCanvas,history=canvas?.adoptions??[];
 const matches=item=>!!item?.nodeId&&!!item.versionId&&(item.kind==='layered')===layered&&
  !page.deletedImageVersionNodes?.includes(item.nodeId);
 const selected=canvas?.[layered?'adoptedLayered':'adoptedWhole'];
 const exact=pointer=>pointer&&history.findLast(item=>matches(item)&&item.nodeId===pointer.nodeId&&item.versionId===pointer.versionId);
 return exact(selected)??exact({nodeId:canvas?.adoptedNodeId,versionId:canvas?.adoptedVersionId})??history.findLast(matches)??null;
}
export function visualAdoption(page){
 return currentImageAdoption(page,false)??currentImageAdoption(page,true);
}
export function layoutAdoption(page){
 return currentImageAdoption(page,true)??currentImageAdoption(page,false);
}
