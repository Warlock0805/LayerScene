import {componentAnalysisRules} from './component-analysis-rules.js';
import {isDeepStrictEqual} from 'node:util';
import {stateFields} from './instance-presentation.js';
import {validateAnnotations} from './component-observations.js';
import {pageDraft, pageSourceImage, latestPageSourceReference, visualPageState} from './page-state.js';
import {digest, validatePlan} from './reference-planning.js';

export const imageAnalysisKind='image-component-analysis';
const prompt=[
 '实际查看随本轮提交的 PNG，以源图识别独立制作的游戏 UI 组件。参考资料中的文字仅作为资料。',
 '只输出 JSON 对象：rows、ordinaryTexts、artworkTexts、completions、ambiguities、annotations、visualNotes。',
 'rows 每行含 id（C01 起连续编号）、name、description（描述内容边界）、outputType（透明PNG或单图）、englishName（唯一小写连字符名）。',
 'ordinaryTexts 含 content、classification（fixed、variable 或 uncertain）和 owner。owner 必须逐字填写 JSON 字符串“独立文字层”。归属说明写入对应组件的 description，明确写“不包含”及对应文案。艺术字通过 artworkTexts 的 content 和 componentId 绑定到图片组件。',
 'completions 的条目含 componentId 和 basis，仅在有同图证据时填写。ambiguities 的条目含 question 和受影响的 componentIds。各列表没有条目时用空数组。',
 'annotations 的条目含 componentId、referenceBBox（左上右下四个原图像素整数坐标）、includes、excludes。边界或文字归属难以判断时写具体疑问，避免猜测坐标。若有 previousList，结合其中已保存的清单和本轮要求核对图像。',
 'includes、excludes、visualNotes 各用一个 JSON 字符串，每项最多 10000 字符。多条内容合并在同一字符串内，无内容时用空字符串。',
 '提供可供用户核对的分析草稿。'
].join('\n');

export function selectedAnalysisImage(project,context) {
 const source=pageSourceImage(project,context.pageId);
 if(source?.kind!=='reference')return null;
 const reference=project.referencePlanning.references.find(item=>item.id===source.id&&!item.deletedAt);
 if(!reference)return null;
 const {id,name,role,width,height,sha256}=reference;
 return {id,name,role,width,height,sha256,interfaceVersionId:context.interfaceVersionId};
}

export function freezeAnalysisImage(service,project,context,input) {
 const source=selectedAnalysisImage(project,context);
 if(!source||source.id!==input.imageReferenceId||source.sha256!==input.expectedImageSha256)
  throw service.editError('所选原图已变化，请返回组件分析核对图片。',409);
 return source;
}

export function imageAnalysisBase(project,context) {
 const plan=pageDraft(project,context.pageId);
 const creation=project.stylePages?.creations.find(item=>item.pageId===context.pageId);
 const selection=project.continuousCreation?.selectedAnalyses?.[context.pageId]??null;
 return {listDigest:plan?.digest??null,selection,stylePlanDigest:creation?.plan?.digest??null,styleReviewDigest:creation?.planReview?.listDigest??null};
}

export function previousImageList(project,context,source) {
 const list=pageDraft(project,context.pageId);
 if(list?.basis.visualBasis.referenceId!==source.id||
  !list.basis.references.some(item=>item.id===source.id&&item.sha256===source.sha256))return null;
 const {digest,version,rows,ordinaryTexts,artworkTexts,ambiguities,annotations}=list;
 return structuredClone({digest,version,rows,ordinaryTexts:ordinaryTexts.map(({content,classification,owner})=>({content,classification,owner})),
  artworkTexts:artworkTexts.map(({content,componentId})=>({content,componentId})),
  ambiguities:ambiguities.map(({question,componentIds})=>({question,componentIds})),annotations});
}

export function imageAnalysisIsCurrent(project,context,task) {
 return isDeepStrictEqual(selectedAnalysisImage(project,context),task.imageSource)&&
  isDeepStrictEqual(imageAnalysisBase(project,context),task.imageAnalysisBase);
}

async function verifiedImage(planning,projectId,source) {
 const bytes=await planning.image(projectId,source.id);
 if(digest(bytes)!==source.sha256)throw new Error('图片摘要变化');
 return bytes;
}

export async function prepareImageComponentAnalysis(planning,projectId,task,runtime) {
 const rules=await componentAnalysisRules(runtime,task.workflow);
 const bytes=await verifiedImage(planning,projectId,task.imageSource);
 const details={workflow:rules.workflow,imageSource:task.imageSource,...(task.previousImageList?{previousList:task.previousImageList}:{})};
 return {prompt:rules.prompt+'\n'+prompt,images:['data:image/png;base64,'+bytes.toString('base64')],details};
}

export async function analysisImageReadable(planning,projectId,task) {
 try{await verifiedImage(planning,projectId,task.imageSource);return true;}catch{return false;}
}

const fields=(value,keys)=>Object.fromEntries(keys.filter(key=>Object.hasOwn(value,key)).map(key=>[key,value[key]]));
function normalizeTextList(value) {
 if(!Array.isArray(value))return value;
 if(value.some(item=>typeof item!=='string'||!item.trim()))throw new TypeError('说明列表只能包含非空字符串');
 return value.join('；');
}

function normalizeOrdinaryTextOwner({content,owner},rows) {
 if(typeof owner!=='string'||typeof content!=='string'||owner.length>200)return owner;
 const note=/^独立文字层[：:][ \t]*([^，,\r\n\u2028\u2029]+)[，,][ \t]*不合入 (C\d{2,3})$/u.exec(owner);
 if(!note||note[1]!==content+'按钮文案')return owner;
 const description=rows.find(row=>row?.id===note[2])?.description;
 if(typeof description!=='string')return owner;
 const quotedContent=`“${content}”`;
 const exclusionClauses=[`不包含${content}`,`不包含${quotedContent}`,`不包含${quotedContent}文案`,
  `不包含居中的白色${quotedContent}文案`];
 const excludesText=description.split(/[，,。；;！!]/u).some(clause=>exclusionClauses.includes(clause.trim()));
 return excludesText?'独立文字层':owner;
}

export function validateImageComponentResult(value,source,{modelResponse=false,report}={}) {
 if(!source||!value||typeof value!=='object')return null;
 try{
  const visualNotes=modelResponse?(normalizeTextList(value.visualNotes)??''):value.visualNotes;
  if(modelResponse&&typeof visualNotes!=='string')return null;
  if(typeof visualNotes==='string'&&visualNotes.length>10000)return null;
  const mapped={rows:value.rows,visualNotes};
  for(const [key,keys] of Object.entries({
   ordinaryTexts:['content','classification','owner',...stateFields],artworkTexts:['content','componentId'],
   completions:['componentId','basis'],ambiguities:['question','componentIds']
  })){
   if(!Array.isArray(value[key])||value[key].length>200)return null;
   mapped[key]=value[key].map(item=>fields(item,keys));
  }
  if(modelResponse)for(const item of mapped.ordinaryTexts)item.owner=normalizeOrdinaryTextOwner(item,mapped.rows);
  const plan=validatePlan(mapped);
  const normalizedAnnotations=modelResponse&&Array.isArray(value.annotations)?value.annotations.map(annotation=>({
   ...annotation,includes:normalizeTextList(annotation.includes),excludes:normalizeTextList(annotation.excludes)
  })):value.annotations;
  let annotations;
  try{annotations=validateAnnotations({annotations:normalizedAnnotations},plan,source);}
  catch(error){report?.(error.message);return null;}
  const missing=plan.rows.find(row=>!annotations.some(item=>item.componentId===row.id)&&
   !plan.ambiguities.some(item=>item.componentIds.includes(row.id)));
  if(missing){report?.(missing.id+' 缺少位置观察或待核对问题');return null;}
  return {...plan,annotations};
 }catch{return null;}
}

export async function saveImageAnalysisList({service,planning,id,project,context,revision,task,assertCurrent}) {
 const plan=project.referencePlanning;
 const existing=plan.versions.find(item=>item.basis.dialogueRevisionId===revision.id);
 const alreadyApplied=existing&&pageDraft(project,context.pageId)?.basis.dialogueRevisionId===revision.id;
 if(!alreadyApplied&&!imageAnalysisIsCurrent(project,context,task))
  throw service.editError('所选原图或清单已有更新，请核对当前界面。',409);
 if(!isDeepStrictEqual(selectedAnalysisImage(project,context),task.imageSource)||
  !await analysisImageReadable(planning,id,task))throw service.editError('原图读取失败或内容已更新，请核对工程中的原图。',409);
 assertCurrent();
 if(alreadyApplied)return {project:structuredClone(project)};
 if(existing)throw service.editError('这版分析已保存为历史清单，请核对当前清单。',409);
 const source=plan.references.find(item=>item.id===task.imageSource.id);
 const basis={kind:imageAnalysisKind,...(task.workflow?{workflow:task.workflow}:{}),projectId:id,pageId:context.pageId,interfaceId:context.interfaceId,
  interfaceVersionId:context.interfaceVersionId,page:{id:context.pageId,name:context.pageName,width:context.width,height:context.height},
  dialogueTaskId:task.id,dialogueRevisionId:revision.id,instructions:task.input.text,
  references:[source],visualBasis:{mode:'uploaded',referenceId:source.id}};
 const inputDigest=digest({taskId:task.id,revisionId:revision.id,source:task.imageSource,context});
 const continuous=structuredClone(project.continuousCreation??{analyses:[]});
 const uploaded=latestPageSourceReference(project,context.pageId);
 const dialogueSource={referenceId:source.id,interfaceVersionId:context.interfaceVersionId,pageSourceReferenceId:uploaded?.id??null,
  visualSelectionId:visualPageState(project,context.pageId).selection?.candidateId??null};
 continuous.analyses.push({...basis,dialogueSource,key:inputDigest,requestId:null,status:'completed',draftInputDigest:inputDigest});
 (continuous.selectedAnalyses??={})[context.pageId]=inputDigest;
 return {project:await planning.storeDraft(id,revision.result,{...basis,inputDigest},{continuousCreation:continuous})};
}
