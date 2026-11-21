import { isDeepStrictEqual } from 'node:util';
import { digest } from './reference-planning.js';

export const preservationKeys=['layout','text','values','overlay','artwork','changeArea'];
export const visualArtifact=candidate=>candidate?.effective?{...candidate,...candidate.effective}:candidate;
export function visualCandidateSourceConflict(input,candidate){
 const source=input?.sourceCandidate??input?.detailTarget?.source;
 return source?.kind==='candidate'&&(!source.file||!candidate||candidate.id!==source.id||candidate.file!==source.file||candidate.sha256!==source.sha256)?
  '所选视觉稿图片已变化，请回到「页面需求」核对源图并重新保存和审阅':null;
}
export function freezeVisualPreservation(service,id,page,input,value={}){
 const fail=message=>{throw service.editError(message,409);};
 if(!value||typeof value!=='object')fail('保留要求须分别列出六项内容');
 const defaults={layout:input.creationControls?.layout==='change'?'按已确认要求调整布局':'保留原布局',text:input.creationControls?.text==='change'?'仅按明确要求修改普通文字':'保留普通文字',values:input.creationControls?.text==='change'?'仅按明确要求修改数值':'保留原数值',overlay:'保留原有蒙层与模态层次，逐项实际核对',artwork:input.creationControls?.style==='preserve'?'保留原美术，仅修改明确目标':'按视觉要求调整美术',changeArea:input.detailTarget?.kind==='region'?'仅修改冻结矩形，外围使用原图':'按已确认功能与视觉要求修改，边界须实际核对'};
 const rules=Object.fromEntries(preservationKeys.map(k=>[k,value.rules?.[k]??defaults[k]]));
 if(preservationKeys.some(k=>typeof rules[k]!=='string'||!rules[k].trim()||rules[k].length>4000))fail('请分别填写布局、普通文字、数值、蒙层、美术和变化区域');
 const prior=input.sourceCandidateId?visualArtifact(service.current(id).visualDrafts?.candidates.find(c=>c.id===input.sourceCandidateId)):null;
 const source=input.detailTarget?.source??input.structureReference??(prior?{kind:'candidate',id:prior.id,file:prior.file,sha256:prior.sha256,width:prior.width,height:prior.height}:null),region=input.detailTarget?.kind==='region'?input.detailTarget.region:null;
 const ids=value.preservedLayerIds??page.instances.map(n=>n.id);
 if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(key=>!page.instances.some(n=>n.id===key)))fail('保留图层不属于当前源界面');
 const layers=page.instances.filter(n=>ids.includes(n.id)).map(instance=>({instance:structuredClone(instance),targetVersion:service.targetVersion(id,instance)}));
 return {schemaVersion:1,rules,source:source?structuredClone(source):null,sourcePage:{id:page.id,digest:digest(page),snapshot:structuredClone(page)},region:region?structuredClone(region):null,layers,precision:region?'region-composite':layers.length?'layers-and-review':'actual-review-required',pending:region?[]:['整图返回的文字、蒙层与美术须独立实际审核；提示词不构成精确保留证明']};
}
export function quickVisualUsesFrozenImage(input,approval){
 return approval?.canvasLayer===true&&!!input?.preservation?.source&&!input.detailTarget&&!!(input.structureReferenceId||input.sourceCandidateId);
}
export function assertVisualSource(service,id,input,{candidate,approval}={}){
 const preservation=input?.preservation;if(!preservation)return;
 const page=service.current(id).pages.find(p=>p.id===preservation.sourcePage.id);
 if(quickVisualUsesFrozenImage(input,approval)){
  if(!page||page.width!==input.width||page.height!==input.height)throw service.editError('目标页面或画布尺寸已变化，请按当前尺寸重新生图',409);
  return;
 }
 if(!page||(preservation.source||preservation.layers.length)&&digest(page)!==preservation.sourcePage.digest||preservation.layers.some(({instance,targetVersion})=>{const n=page.instances.find(n=>n.id===instance.id);return !isDeepStrictEqual(n,instance)||service.targetVersion(id,n)!==(candidate?.acceptedSourceTargets?.[instance.id]??targetVersion);}))throw service.editError('保留源图层或页面版本已变化，请重新保存并审阅范围；原结果保留',409);
}
export function assertVisualCandidateReviewed(service,id,candidate){
 if(!candidate)return;
 const input=service.current(id).visualDrafts?.attempts.find(a=>a.id===candidate.attemptId)?.context?.input;
 const result=candidate.preservationReview,artifact=visualArtifact(candidate);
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

export function canvasRestyleReview(input,images){
 const requested=[input.functions,input.visualRequirements,input.creationControls?.instructions,...(input.referenceBindings??[]).map(binding=>binding.notes)].filter(Boolean).join('\n');
 const redrawClauses=requested.split(/[，,。；;！？!?\r\n]|(?:并|同时)(?=保留|维持|沿用|不改)/).filter(clause=>
  /重绘|重画|重做|重新绘制|重新设计|重新制作|换风格|改为|改成|换成|替换|调整|修改/.test(clause)&&
  !/^\s*(?:请)?(?:不要|不用|无需|禁止|不改|保留|维持|沿用)/.test(clause));
 const hasStyleReference=images.some(image=>image.purpose==='style');
 const checks=[
  {id:'layout',label:'关键控件的位置与尺寸',blocking:true,requirement:'按同等显示尺寸对照设置、资源与状态栏、功能入口、关卡导航、主按钮和底栏等实际存在的关键控件，以及用户明确要求固定的对象。指出实质位移、缩放、缺失、间距或遮挡变化。同一外框内的轮廓和描边微差，以及保持控件关系的树冠、云雾和远景变化可接受。'},
  {id:'style',label:hasStyleReference?'参考风格':'视觉风格',blocking:false,requirement:hasStyleReference?'比较选定风格参考中的配色、材质、纹样、明暗和边框语言，为仍沿用底图风格的部位提出具体修改。':'对照本次风格要求，提出配色、材质、纹样、明暗或边框的具体优化。'},
  ...[
   [/图标|徽章|按钮图形/,'icons','图标','逐个核对指定图标的轮廓、底板、边框和材质是否重绘，列出仍沿用旧造型的图标名称。'],
   [/关卡|地块|浮岛|关卡节点/,'terrain','关卡地块','对照指定关卡地块与徽章的造型、结构和材质，指出未重绘的关卡或部位。'],
   [/士兵|武将|人物|角色/,'characters','士兵与角色','对照指定士兵与角色的造型、装备和材质，列出仍沿用旧形象的对象。'],
   [/字形|字体|字效|(?:文字|文案|数值).{0,20}(?:风格|笔画|材质)|(?:重绘|重画|重做).{0,20}(?:文字|文案)/,'lettering','字形与文案','按要求核对标题、标签、按钮和数值的字形、笔画、描边与材质，并核对明确要求替换的文案。'],
  ].filter(([pattern])=>redrawClauses.some(clause=>pattern.test(clause))).map(([,id,label,requirement])=>({id,label,blocking:true,requirement:'本项只对用户明确要重绘的目标作硬性判定。'+requirement+' 保留可识别的功能符号，核对造型、底板、材质或字形是否实质改变。范围内没有明确重绘目标时记录实际情况。'})),
  {id:'requirements',label:'可见功能、文案与其余明确要求',blocking:true,requirement:'核对静态图可见的功能入口、状态、文案及数值，确保原内容按要求保留，以及明确要求修改的内容和重绘项目已经落实。点击行为、动画和没有呈现的弹层留待交互验证。'},
  {id:'icon-readability',label:'实际尺寸下的图标辨识度',blocking:false,requirement:'以本次要求和选定参考为准，按游戏内实际显示尺寸查看图标的轮廓、大色块及识别细节。指出难以区分的图标位置和原因；范围内没有图标时如实记录。'},
  {id:'lighting-hierarchy',label:'光效层级',blocking:false,requirement:'按本次要求和选定参考对照同类控件的光照方向、描边粗细和投影，检查背景与次要装饰的对比、主操作和选中态等反馈的清晰度，以及文字和数值周围的阅读空间。指出具体位置和原因。'},
  {id:'material-consistency',label:'材质一致性',blocking:false,requirement:'按本次要求和选定参考核对同类材质是否一致、不同材质的质感与反光是否符合各自特征。指出具体位置和原因。'},
 ];
 return {protocol:'canvas-restyle-review-v2',images,checks};
}

export function canvasRestyleReviewResult(context,candidateSha256,executorId,value){
 const {checks,images}=context.canvasReview;
 const requiredDigests=[...new Set(images.map(image=>image.sha256))].sort();
 const valid=value?.method==='actual-image-comparison'&&value.role==='independent-reviewer'&&
  typeof value.reviewerId==='string'&&value.reviewerId.trim()&&value.reviewerId.trim()!==executorId&&
  value.inputDigest===context.inputDigest&&value.candidateSha256===candidateSha256&&Array.isArray(value.sourceSha256s)&&value.sourceSha256s.every(sha=>typeof sha==='string')&&
  isDeepStrictEqual([...new Set(value.sourceSha256s)].sort(),requiredDigests);
 const items=checks.map(({id,label,blocking})=>{
  const item=valid&&value.items?.[id];
  const check={id,label,...(typeof blocking==='boolean'?{blocking}:{})};
  if(!item||!['pass','failed','uncertain'].includes(item.status)||typeof item.evidence!=='string'||!item.evidence.trim()||item.evidence.length>2000)
   return {...check,status:'uncertain',evidence:'缺少对照原图与本次返回的独立核对记录。'};
  const revisionInstruction=typeof item.revisionInstruction==='string'?item.revisionInstruction.replace(/\s+/g,' ').trim():'';
  return {...check,status:item.status,evidence:item.evidence.trim(),...(item.status==='failed'&&revisionInstruction&&revisionInstruction.length<=180?{revisionInstruction}:{})};
 });
 const required=items.filter(item=>item.blocking!==false);
 const status=required.some(item=>item.status==='failed')?'failed':required.every(item=>item.status==='pass')?'pass':'uncertain';
 return {status,inputDigest:context.inputDigest,candidateSha256,sourceSha256s:requiredDigests,...(valid?{reviewerId:value.reviewerId.trim()}:{}),items};
}
