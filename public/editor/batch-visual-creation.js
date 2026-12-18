import { originalTaskActions } from './task-recovery.js';
import { batchVisualRepairPolicy, batchVisualStopCondition, COMPONENT_PAGE_SCOPE, visualPageItems } from './page-state.js';
import { createStyleReferencePicker, globalStyleImage } from './global-style-library.js';
import { batchRecoveryAction, batchRecoveryIssues, batchRecoveryMessage, paintBatchRecoveryIssues } from './batch-task-management.js';
import { readEditorPng } from './scoped-references.js';

export function initBatchVisualCreation({root,api,styleCatalog,getProject,acceptProject,onBack,onPage,onEditSettings,onResult,onSingle,onHistory,onRestoreSubmission,onTextSample}) {
 const requestControls=new Map();
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id='batch-visual-'+id;return n;};
 const button=(text,id,fn)=>{const n=el('button',text,id);n.type='button';n.onclick=()=>{if(!n.disabled)return act(fn);};return n;};
 const field=(text,n)=>{const label=el('label',text);label.append(n);return label;};
 const defaults={functions:'实际查看原图并保留全部功能、普通文字与数值',visualRequirements:'',creationControls:{style:'change',layout:'preserve',layoutRequirements:''},scope:'为每张所选图片生成一份整体视觉稿',maxCalls:5,stopCondition:batchVisualStopCondition};
 const drafts=new Map(),candidateDrafts=new Map();let projectId,batchId,reviewId,returnTo,busy=false,timer,visible=false,actionScope,checkingReviewId,itemEditors=new Map(),state={batches:[]},recoveryByReview={},recoveryFeedback,restyle=false,restyleItems;
 const own=()=>getProject()?.id===projectId;
 const pageScope=()=>batchId===COMPONENT_PAGE_SCOPE;
 const currentBatch=()=>pageScope()?{id:batchId,items:visualPageItems(getProject())}:getProject()?.imageImport?.batches.find(b=>b.id===batchId);
 const data=()=>state.batches.find(b=>b.batchId===batchId);
 const currentReview=()=>data()?.reviews.find(r=>r.id===reviewId)??(restyle?undefined:data()?.reviews.at(-1));
 const selectedCandidate=m=>m.candidates?.find(c=>c.id===m.selection?.candidateId);
 const awaitingPlacement=m=>{const candidate=selectedCandidate(m);return !!candidate&&!candidate.canvasPlacement;};
 const adopted=m=>!!selectedCandidate(m)?.canvasPlacement;
 const selectable=(review,candidate)=>!review?.workflowVersion||candidate.canvasReview?.status==='pass';
 const resultTabLabels={progress:'排队与执行',attention:'需处理',available:'审核通过待选用',adopted:'已选用 / 已入画布'};
 const resultTabOrder=['attention','available','progress','adopted'];
 const attentionStatuses=new Set(['blocked','failed','result-rejected','closed','unknown']);
 function resultTab(review,member,needsAttention){
  if(awaitingPlacement(member)&&selectable(review,selectedCandidate(member)))return 'available';
  if(adopted(member)||member.candidates?.some(candidate=>candidate.onCanvas))return 'adopted';
  const current=member.candidates?.find(candidate=>candidate.requestId===member.requestId);
  if(current?.archivedReview)return current.archivedReview==='running'?'progress':'attention';
  if(current?.supplementalCanvasReview&&current.canvasReview?.status==='pass')return 'available';
  if(needsAttention.has(member.itemId)||attentionStatuses.has(member.status))return 'attention';
  if(member.repairPending||member.status!=='completed')return 'progress';
  return member.candidates?.some(candidate=>selectable(review,candidate))?'available':'attention';
 }
 const key=()=>projectId+':'+batchId+(restyle?':restyle'+(restyleItems?':'+[...restyleItems].sort().join(','):''):'');
 const scopedItems=()=>currentBatch().items.filter(item=>!restyleItems||restyleItems.has(item.id));
 const itemLabel=(name,source)=>source.businessState?name+' · '+source.businessState:name;
 function sourcePreview(itemId,name,source,id){
  const image=el('img'),label=itemLabel(name,source)+' · 原图';
  image.src=pageScope()?`/api/projects/${projectId}/${source.referenceId?'references':'assets'}/${source.referenceId??source.source.id}`:
   `/api/projects/${projectId}/image-import-source/${batchId}?itemId=${encodeURIComponent(itemId)}`;
  image.loading='lazy';image.alt='原图：'+name;image.className='batch-visual-preview';
  return previewThumbnail(image,label,id+'-'+itemId);
 }
 const generationIds=d=>(d?.itemIds??[]).filter(id=>!d.styleImages?.[id]);
 const placedStyleImage=(pageId,choice)=>getProject().pages.find(page=>page.id===pageId)?.instances.some(layer=>layer.versionId===choice?.operationId);
 const usedStylePlacement=choice=>getProject().versions.some(version=>version.id===choice?.operationId);
 const pendingStyleImages=d=>(d?.itemIds??[]).flatMap(id=>{
  const item=currentBatch().items.find(item=>item.id===id),choice=d.styleImages?.[id];
  return item&&choice&&!usedStylePlacement(choice)?[{item,choice}]:[];
 });
 const candidateKey=r=>`layerscene-batch-visual-candidates-${projectId}-${batchId}-${r.id}`;
 function pending(r){const k=candidateKey(r);if(!candidateDrafts.has(k)){let value;try{value=JSON.parse(localStorage.getItem(k)??'{}');}catch{}candidateDrafts.set(k,value&&typeof value==='object'?value:{});}return candidateDrafts.get(k);}
 function stageCandidate(r,itemId,candidateId){const choices={...pending(r),[itemId]:candidateId};localStorage.setItem(candidateKey(r),JSON.stringify(choices));candidateDrafts.set(candidateKey(r),choices);}
 function viewCandidate(r,m,candidateId){
  const scope={projectId,batchId},review=r.id;
  return onResult?.({pageId:m.source.pageId,batchId,candidateId,returnToBatchTasks:returnTo,range:{kind:'batch',batchId,reviewId:review,itemId:m.itemId,approvalId:m.approvalId},onCandidateDraft:async value=>{
   if(!matchesScope(scope)||currentReview()?.id!==review)throw new Error('原批次总览已切换，请返回原范围核对');
   await refresh();
   if(!matchesScope(scope)||currentReview()?.id!==review)throw new Error('原批次总览已切换，请返回原范围核对');
   const member=currentReview().members.find(member=>member.itemId===m.itemId);
   if(!member?.candidates.some(c=>c.id===value.candidateId))throw new Error('候选不属于原总览图项与批准，请重新核对');
   if(!member.candidates.some(c=>c.id===value.candidateId&&selectable(currentReview(),c)))throw new Error('本图通过独立审核后才可选用');
   stageCandidate(currentReview(),m.itemId,value.candidateId);
  }});
 }
 const heading=el('h2','界面创作 · 多项范围'),back=button('返回画布','back',()=> (returnTo??onBack)()),status=el('p',null,'status'),form=el('div',null,'settings'),items=el('div',null,'items'),summary=el('p',null,'review-summary'),results=el('div',null,'results'),direction=el('section',null,'direction');
 const preview=el('div',null,'image-preview'),previewCard=el('section'),previewHeader=el('div'),previewTitle=el('h2',null,'image-preview-title'),
  previewImage=el('img',null,'image-preview-content'),previewError=el('p','图片暂时无法预览。');
 const closePreviewButton=el('button','关闭','image-preview-close');
 closePreviewButton.type='button';closePreviewButton.onclick=()=>closeImagePreview();
 preview.className='modal-overlay';previewCard.className='card modal-card batch-image-preview-card';previewHeader.className='batch-image-preview-header';
 preview.hidden=previewError.hidden=true;
 preview.setAttribute('role','dialog');preview.setAttribute('aria-modal','true');preview.setAttribute('aria-labelledby',previewTitle.id);
 previewError.setAttribute('role','status');previewImage.onload=()=>{previewError.hidden=true;};previewImage.onerror=()=>{previewError.hidden=false;};
 preview.onclick=event=>{if(event.target===preview)closeImagePreview();};
 preview.onkeydown=event=>{
  event.stopPropagation();
  if(event.key==='Escape'){event.preventDefault();closeImagePreview();}
  if(event.key==='Tab'){event.preventDefault();closePreviewButton.focus();}
 };
 previewHeader.append(previewTitle,closePreviewButton);previewCard.append(previewHeader,previewImage,previewError);
 preview.append(previewCard);document.body.append(preview);
 let previewTriggerId;
 function closeImagePreview(restoreFocus=true){
  if(preview.hidden)return;
  preview.hidden=true;
  if(restoreFocus){
   const trigger=document.getElementById(previewTriggerId);
   let shown=!!trigger;
   for(let node=trigger;node;node=node.parentElement)if(node.hidden)shown=false;
   (shown?trigger:back).focus();
  }
  previewTriggerId=undefined;
 }
 function previewThumbnail(image,label,id){
  const trigger=el('button',null,'preview-'+id);trigger.type='button';trigger.className='batch-image-preview-trigger';
  trigger.setAttribute('aria-label','查看大图 · '+label);trigger.title='查看大图';trigger.append(image);
  trigger.onclick=()=>{
   previewTriggerId=trigger.id;previewTitle.textContent=label;previewImage.alt=label;
   previewError.hidden=true;previewImage.src=image.src;preview.hidden=false;closePreviewButton.focus();
  };
  return trigger;
 }
 const resultTabs=el('nav',null,'result-tabs'),emptyResults=el('p','此分页暂无图项。','empty-results');
 const resultTabButtons=new Map();
 let activeResultTab,manualResultTab,resultTabScope;
 resultTabs.className='visual-steps';resultTabs.hidden=emptyResults.hidden=true;resultTabs.setAttribute('aria-label','批量图项状态');
 for(const [id,label] of Object.entries(resultTabLabels)){
  const tab=button(label,'result-tab-'+id,()=>{manualResultTab=true;activeResultTab=id;updateResultTabs();});
  tab.setAttribute('aria-controls',results.id);
  resultTabButtons.set(id,tab);resultTabs.append(tab);
 }
 const skippedPanel=el('div',null,'skipped');skippedPanel.hidden=true;skippedPanel.setAttribute('aria-live','polite');
 const range=el('select',null,'range');
 for(const [value,text]of [['single','当前界面'],['batch','批量选择界面']]){
  const option=el('option',text);option.value=value;range.append(option);
 }
 range.onchange=()=>{if(range.value==='single'&&!busy)return onSingle?.();};
 const history=el('details'),historyChoice=el('select'),openHistory=el('button','查看所选批次');
 historyChoice.id='visual-import-batch';openHistory.id='visual-open-batch';openHistory.type='button';
 openHistory.onclick=()=>{if(!busy&&historyChoice.value)return onHistory?.(historyChoice.value);};
 history.append(el('summary','历史导入批次'),field('导入批次',historyChoice),openHistory);
 function renderHistory(){
  historyChoice.replaceChildren();
  for(const batch of getProject().imageImport?.batches??[]){
   const count=batch.items.filter(item=>item.status==='imported').length;
   if(!count)continue;
   const option=el('option',`${new Date(batch.createdAt).toLocaleString()} · ${count} 个界面`);option.value=batch.id;historyChoice.append(option);
  }
  if(!pageScope())historyChoice.value=batchId;
  history.hidden=!historyChoice.children.length;
 }
 const sort=el('select',null,'sort');for(const [value,label]of [['created','创建顺序'],['name','名称自然排序']]){const option=el('option',label);option.value=value;sort.append(option);}sort.value='created';
 const ordered=list=>sort.value==='name'?[...list].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true})):list;
 sort.onchange=()=>{cache();localStorage.setItem('layerscene-batch-visual-sort-'+projectId,sort.value);paintSettings();paintResults();};
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const review=button('保存设置并生成逐图总览','review',async()=>{
  cache();const d=drafts.get(key()),itemIds=generationIds(d);
  const placement=await placeSelectedStyleImages(d);
  if(!itemIds.length){status.textContent=placement;return;}
  try{
   const previous=data()?.reviews.find(r=>r.id===reviewId);
   const replaceReviewId=previous&&!previous.confirmedAt&&!previous.cancelledAt&&!d.continuationReviewId&&!previous.canvasOperationId?previous.id:undefined;
   await request('settings',{settings:sharedSettings(d),overrides:d.overrides,itemIds});
   const value=await request('review',{itemIds,replaceReviewId,mode:d.mode,representativeItemId:itemIds.includes(d.representativeItemId)?d.representativeItemId:itemIds[0],continuationReviewId:d.continuationReviewId});
   reviewId=value.review.id;visibleStep=value.review.members.length?'approval':'settings';persistQuick(d);paintSettings();paintResults();
   const confirmation=value.review.phase==='representative'&&restyle?'请核对试做的界面、风格来源和生图预算。':'请核对界面的生效设置、来源、范围与预算，再一次确认。';
   status.textContent=[placement,value.review.members.length?confirmation:''].filter(Boolean).join(' ');
  }catch(error){if(!placement)throw error;throw new Error(`${placement} 逐图总览未生成：${error.message}`);}
 });
 const generate=button('为所选界面生图','generate',generateSelected);generate.className='primary';
 const placeStyleImages=button('放入所选参考图','place-style-images',async()=>{
  cache();status.textContent=await placeSelectedStyleImages(drafts.get(key()));
 });
 async function placeSelectedStyleImages(d){
  const target={projectId,batchId},pending=pendingStyleImages(d);
  if(!pending.length)return '';
  status.textContent=`正在将 ${pending.length} 张风格参考图放入画布。`;
  let placed=0;const errors=[];
  for(const {item,choice} of pending){
   if(!matchesScope(target))throw new Error('已切换批次，原操作结果保留在原工程');
   let p;
   try{
    p=await api(`/api/projects/${target.projectId}/place-style-reference`,{pageId:item.pageId,...choice});
   }catch(error){errors.push(`${item.name}：${error.message}`);continue;}
   if(!matchesScope(target))throw new Error('已切换批次，原操作结果保留在原工程');
   acceptProject(p);placed++;
  }
  if(!matchesScope(target))throw new Error('已切换批次，原操作结果保留在原工程');
  paintSettings();
  return [placed?`已将 ${placed} 张风格参考图放入各自画布。`:'',errors.length?`参考图未能放入画布：${errors.join('；')}。请在设置中核对选图后重试。`:''].filter(Boolean).join(' ');
 }
 const quickMethod=el('select',null,'quick-method'),quickRequirements=el('textarea',null,'quick-requirements');
 const layoutHint=el('p','保留各页原图的功能、文案和状态。风格参考只用于配色、材质、边框和字形。','layout-hint');
 const quickBudget=el('input',null,'quick-budget'),quickBudgetHint=el('p',null,'quick-budget-hint');
 quickBudget.type='number';quickBudget.min=1;quickBudget.max=20;quickBudget.step=1;
 quickBudget.setAttribute('aria-describedby',quickBudgetHint.id);
 const quickBudgetField=field('每页最多生图次数（含首稿）',quickBudget);
 const validCallLimit=value=>Number.isInteger(value)&&value>=1&&value<=20;
 quickBudget.oninput=()=>{cache();updateActions();};
 const savedStyle=el('select',null,'saved-style'),stylePreview=el('div',null,'style-preview');
 const restyleReference=el('select',null,'restyle-reference'),referenceUpload=el('input',null,'restyle-reference-upload'),sampleSelection=el('div');
 const restyleDialog=el('dialog',null,'restyle-source-dialog'),restyleTitle=el('h2','选择风格来源','restyle-source-title');
 const restyleSummary=el('p',null,'restyle-import-summary'),restyleError=el('p',null,'restyle-source-status');
 const sourceButton=(text,id,action)=>{const n=el('button',text,id);n.type='button';n.onclick=()=>{if(!n.disabled)return action();};return n;};
 const restyleSource=sourceButton('选择风格来源','restyle-source',()=>showRestyleSource());
 const useSavedOption=sourceButton('使用已有风格','restyle-saved-option',()=>showRestyleSavedStyles());
 const sampleOption=sourceButton('选一张界面试样','restyle-sample-option',()=>chooseRestyleSource('sample'));
 const textOption=button('用文字生成风格样图','restyle-text-option',()=>openTextSample());
 const dismissSource=sourceButton('稍后选择','restyle-source-dismiss',()=>closeRestyleSource());
 const sourceOptions=el('section'),savedOptions=el('section');
 const savedTitle=el('h2','选择已保存风格','restyle-saved-title');
 const restyleSavedStyle=el('select',null,'restyle-saved-style'),restyleSavedPreview=el('div',null,'restyle-saved-preview');
 const savedEmpty=el('p','风格库暂无可用风格。可返回风格来源试做新风格。','restyle-saved-empty');
 const savedBack=sourceButton('返回风格来源','restyle-saved-back',()=>showRestyleSourceOptions());
 const savedApply=sourceButton('用于本批界面','restyle-saved-apply',()=>{
  const style=styleCatalog.choice(restyleSavedStyle.value,projectId);
  if(style?.available)chooseRestyleSource('saved',style.id);
 });
 savedApply.className='primary';
 restyleSavedStyle.onchange=()=>paintRestyleSavedStyles();
 restyleDialog.className='card restyle-source-dialog';restyleDialog.setAttribute('aria-labelledby',restyleTitle.id);
 restyleError.setAttribute('role','status');restyleError.hidden=restyleSummary.hidden=savedOptions.hidden=true;
 sourceOptions.append(restyleTitle,restyleSummary,useSavedOption,el('h3','设置新风格'),
  textOption,sampleOption,el('p','文字样图使用独立试样页。选界面试样可用风格参考图或填写风格描述。'),restyleError,dismissSource);
 savedOptions.append(savedTitle,field('可用风格',restyleSavedStyle),savedEmpty,restyleSavedPreview,savedBack,savedApply);
 restyleDialog.append(sourceOptions,savedOptions);
 restyleDialog.oncancel=event=>{
  event.preventDefault();
  if(busy)return;
  if(savedOptions.hidden)closeRestyleSource();else showRestyleSourceOptions();
 };
 document.body.append(restyleDialog);
 let textSampleScope;
 function showRestyleSource(summary){
  if(summary){
   restyleSummary.textContent=`已导入 ${summary.success} 张，重复 ${summary.skipped} 张，失败 ${summary.failed} 张。`;
   restyleSummary.hidden=false;
  }else restyleSummary.hidden=true;
  restyleError.hidden=true;restyleDialog.showModal();showRestyleSourceOptions();
 }
 function showRestyleSourceOptions(){
  sourceOptions.hidden=false;savedOptions.hidden=true;
  restyleDialog.setAttribute('aria-labelledby',restyleTitle.id);useSavedOption.focus();
 }
 function showRestyleSavedStyles(){
  sourceOptions.hidden=true;savedOptions.hidden=false;
  restyleDialog.setAttribute('aria-labelledby',savedTitle.id);
  paintRestyleSavedStyles(drafts.get(key()).settings.savedStyleId??'');
  (restyleSavedStyle.disabled?savedBack:restyleSavedStyle).focus();
 }
 function paintRestyleSavedStyles(id=restyleSavedStyle.value){
  paintSavedStyle(id,restyleSavedStyle,restyleSavedPreview,'请选择已保存风格');
  const available=styleCatalog.styles.some(style=>style.available);
  savedEmpty.hidden=available;restyleSavedStyle.disabled=!available;
  savedApply.disabled=!styleCatalog.choice(restyleSavedStyle.value,projectId)?.available;
 }
 function closeRestyleSource(){restyleDialog.close();restyleSource.focus();}
 function chooseRestyleSource(choice,styleId){
  cache();const d=drafts.get(key());d.restyleChoice=choice;
  if(styleId)setSavedStyle(d,styleId);
  persistQuick(d);paintSettings();updateActions();restyleDialog.close();
  (choice==='saved'?(review.disabled?savedStyle:review):sampleSelection.querySelector('select'))?.focus();
 }
 async function openTextSample(){
  restyleError.hidden=true;
  try{await onTextSample?.(textSampleScope);}
  catch(error){if(restyleDialog.open){restyleError.textContent=error.message;restyleError.hidden=false;}}
 }
 referenceUpload.type='file';referenceUpload.accept='.png,image/png';
 const referenceSettings=el('div');
 referenceSettings.append(sampleSelection,field('风格参考图（可选）',restyleReference),field('上传风格参考 PNG',referenceUpload));
 const restyleReferences=()=>getProject().referencePlanning?.references?.filter(reference=>!reference.deletedAt)??[];
 restyleReference.onchange=()=>{const d=drafts.get(key());d.restyleReferenceId=restyleReference.value;persistQuick(d);updateActions();};
 referenceUpload.onchange=()=>{
  const file=referenceUpload.files?.[0];if(!file)return;
  return act(async()=>{
   const scope=actionScope,d=drafts.get(key()),png=await readEditorPng(file);
   if(!visible||!restyle||!matchesScope(scope)||drafts.get(key())!==d)return;
   const result=await api(`/api/projects/${scope.projectId}/references`,{name:file.name,role:'style',png,includeReferenceId:true});
   if(!visible||!restyle||!matchesScope(scope)||drafts.get(key())!==d)return;
   referenceUpload.value='';d.restyleReferenceId=result.referenceId;acceptProject(result.project);persistQuick(d);paintSettings();
  });
 };
 for(const [value,text]of [['preserve','保留布局'],['change','修改布局']]){const o=el('option',text);o.value=value;quickMethod.append(o);}
 quickRequirements.rows=3;quickRequirements.maxLength=10000;quickRequirements.placeholder='例如：改为清爽的浅色扁平风格，保留原文字和功能';
 quickMethod.onchange=quickRequirements.oninput=()=>{cache();updateActions();};
 savedStyle.onchange=()=>{
  const d=drafts.get(key());
  setSavedStyle(d,savedStyle.value);
  cache();paintSettings();updateActions();savedStyle.focus();
 };
 function setSavedStyle(d,id){
  if(id)d.settings.savedStyleId=id;
  else delete d.settings.savedStyleId;
  if(restyle)d.selectedStyleDigest=styleCatalog.choice(id,projectId)?.digest;
  for(const [itemId,choice] of Object.entries(d.styleImages??{})){
   const effectiveId=d.overrides[itemId]?.savedStyleId??id;
   if(choice.styleId!==effectiveId)delete d.styleImages[itemId];
  }
  if(!restyle&&!d.continuationReviewId){
   if(id)d.mode='saved-style';
   else if(d.mode==='saved-style')d.mode='direct';
  }
 }
 function paintSavedStyle(id,select=savedStyle,previewBox=stylePreview,placeholder='按本次要求创作'){
  const styles=styleCatalog.styles,selected=styleCatalog.choice(id,projectId);
  const defaultOption=el('option',placeholder);defaultOption.value='';
  select.replaceChildren(defaultOption);
  for(const style of styles){
   const version=restyle?` · 第 ${style.number} 版`:'';
   const availability=style.available?(restyle?' · 可用':''):' · 参考图待恢复';
   const option=el('option',styleCatalog.optionLabel(style)+version+availability);
   option.value=style.id;option.disabled=!style.available;select.append(option);
  }
  if(id&&!selected){
   const option=el('option','原选风格不可用，请重新选择');option.value=id;option.disabled=true;select.append(option);
  }
  select.value=selected?.id??id??'';
  previewBox.replaceChildren();
  const preview=selected?.references.find(ref=>ref.id===selected.previewReferenceId);
  if(selected?.available&&preview){
   const image=el('img');image.src=globalStyleImage(selected,preview);
   image.alt=`${selected.name}的风格预览`;image.loading='lazy';image.className='batch-visual-preview';previewBox.append(image);
  }
 }
 async function generateSelected(){
  cache();const d=drafts.get(key()),itemIds=generationIds(d);
  if(!itemIds.length)throw new Error('请选择要生图的界面');
  const styleId=d.settings.savedStyleId;
  const maxCalls=Number(d.quickBudget);
  if(!validCallLimit(maxCalls))throw new Error('每页最多生图次数须为 1 至 20 的整数（含首稿）');
  const settings={...sharedSettings(d),scope:defaults.scope};
  const saved=d.canvasDraft,signature=JSON.stringify([itemIds,settings]);
  const previous=data()?.reviews.find(r=>r.canvasOperationId===saved?.operationId);
  const placed=previous?.members.every(m=>m.candidates?.some(c=>c.canvasPlacement));
  const canRestart=previous?.members.every(m=>m.status==='closed'||m.status==='failed'&&previous.repairPolicy!==batchVisualRepairPolicy);
  if(!saved||saved.signature!==signature||placed||previous?.cancelledAt||canRestart)d.canvasDraft={signature,operationId:crypto.randomUUID()};
  persistQuick(d);
  if(!data())await request('settings',{settings,overrides:{},itemIds});
  const {review:r}=await request('review',{itemIds,mode:styleId?'saved-style':'direct',canvasOperationId:d.canvasDraft.operationId,canvasSettings:settings});
  reviewId=r.id;
  if(!r.confirmedAt)await request('approve',{reviewId:r.id,reviewDigest:r.digest,confirmed:true,authorizationEvidence:`用户点击批量生图，确认每个所选界面最多 ${maxCalls} 次（含首张），独立审核通过后放入各自画布`});
  visibleStep='execution';paintResults();schedule();
  if(r.totalMaxCalls)await advanceBatch(currentReview());
  else status.textContent='所选图片已有任务，可在各图查看原请求。';
  paintResults();schedule();
 }
 const adoptDirection=button('采用代表方向并审阅剩余范围与预算','adopt',async()=>{const r=currentReview(),m=r.members[0];const value=await request('adopt',{reviewId:r.id,reviewDigest:r.digest,candidateId:m.selection.candidateId,confirmed:true,confirmationEvidence:'用户明确采用已选代表界面的具体视觉版本，进入剩余图项范围与预算审阅'});reviewId=value.review.id;visibleStep=value.review.confirmedAt?'execution':'approval';paintSettings();if(restyle)persistQuick(drafts.get(key()));paintResults();status.textContent=value.review.phase==='remaining'?'代表方向已采用。请核对剩余图项各自的功能、布局、风格依据和调用上限，再确认预算。':'本批次的代表方向已采用。';});
 const approve=button('一次确认本总览范围与预算','approve',async()=>{const r=currentReview();if(!r)throw new Error('请先生成逐图总览');await request('approve',{reviewId:r.id,reviewDigest:r.digest,confirmed:true,authorizationEvidence:'用户在批量总览明确点击一次确认，已核对每张图的来源、生效设置、范围、逐图与合计调用上限及停止条件'});status.textContent='本总览已确认，可提交所选图项。';visibleStep='execution';paintResults();});
 const canSubmit=m=>!m.submittedAt&&['approved','failed'].includes(m.status);
 const submission=el('p',null,'submission-status'),submissionPreflight=el('div',null,'submission-preflight');
 submission.setAttribute('role','status');submission.hidden=true;
 const advance=button('提交尚未开始的图项','advance',()=>advanceBatch(currentReview()));
 function submissionMessage(message){submission.textContent=message;submission.hidden=!message;}
 async function advanceBatch(r){
  const scope={projectId,batchId},waiting=new Set(r.members.filter(canSubmit).map(m=>m.itemId));
  status.textContent='';
  if(!waiting.size){submissionMessage('本总览没有待提交的图项，可在对应图项查看原请求。');return;}
  submissionMessage(`正在提交 ${waiting.size} 个图项，请稍候。`);
  try{
   const {review:after}=await request('advance',{reviewId:r.id});
   const checked=after.members.filter(m=>waiting.has(m.itemId));
   if(checked.some(m=>m.status==='planning')){submissionMessage('已开始整批逐页规划。规格核对完成后，会按底图依赖依次生图。');paintResults();schedule();return;}
   const scheduled=checked.filter(m=>m.status==='scheduled').length,submitted=checked.filter(m=>m.submittedAt).length,remaining=checked.filter(canSubmit).length;
   const unconfirmed=checked.length-submitted-scheduled-remaining;
   submissionMessage(`${scheduled?'本批图项已加入叠境队列，将依次送往主聊天。':`本次已提交 ${submitted} 项。`}${remaining?`还有 ${remaining} 项尚未提交。`:''}${unconfirmed?`有 ${unconfirmed} 项需核对状态。`:''}可在对应图项查看详情。`);
   paintResults();schedule();
  }catch(error){
   if(!matchesScope(scope))return;
   submissionMessage(submissionPreflight.children.length?'':`批量提交未完成。${error.message}。已确认范围保留。`);
   if(error.partialSubmission)await refresh().catch(()=>{});
  }
 }
 const adoptionFeedback=el('p',null,'adoption-feedback');
 adoptionFeedback.setAttribute('role','status');
 const choose=button('采用所选','select',async()=>{
  const r=currentReview(),choices=pending(r),scope=actionScope;
  const selections=r.members.flatMap(member=>{
   const candidateId=Object.hasOwn(choices,member.itemId)?choices[member.itemId]:selectedCandidate(member)?.id;
   return candidateId&&(candidateId!==member.selection?.candidateId||awaitingPlacement(member))&&member.candidates?.some(c=>c.id===candidateId&&selectable(r,c))?[{itemId:member.itemId,candidateId}]:[];
  });
  if(!selections.length){adoptionFeedback.textContent='请先在图片下方选择要采用的版本。';return;}
  adoptionFeedback.textContent=`正在采用 ${selections.length} 张图片…`;
  try{
   await request('select',{reviewId:r.id,selections,confirmed:true,confirmationEvidence:'用户在批次总览明确采用所选各图候选'});
   if(currentReview()?.id!==r.id)return;
   adoptionFeedback.textContent=`已采用 ${selections.length} 张图片并放入画布。`;
   status.textContent='所选视觉稿已采用并放入对应画布，可从组件制作明确开始分析。';
   activeResultTab='adopted';paintResults();
  }catch(error){
   if(matchesScope(scope)&&currentReview()?.id===r.id){
    adoptionFeedback.textContent='采用未完成。'+error.message;
    await refresh().catch(()=>{});
   }
   throw error;
  }
 });
 choose.setAttribute('aria-describedby',adoptionFeedback.id);
 let visibleStep='settings';const steps=el('nav'),stepButtons={},next=el('p',null,'next-step'),settingsStage=el('section',null,'settings-stage'),inspection=el('section',null,'overview-stage'),settingsTitle=el('h3','选择界面','settings-title'),stageTitle=el('h3',null,'stage-title'),approvalActions=el('div'),executionActions=el('div');settingsTitle.tabIndex=stageTitle.tabIndex=-1;
 const interruptedActions=el('div'),openInterruptedChat=el('a','打开主聊天','open-interrupted-chat');
 const resumeInterrupted=button('已恢复队列，继续派发','resume-interrupted',async()=>{
  await request('resume',{reviewId:currentReview().id,confirmed:true});
  status.textContent='正在核对主聊天并继续派发本批。';paintResults();schedule();
 });
 interruptedActions.append(openInterruptedChat,resumeInterrupted);
 steps.className='visual-steps';steps.setAttribute('aria-label','批量创作步骤');settingsStage.className=inspection.className='batch-visual-stage';
 for(const [id,label]of [['settings','1 · 设置'],['approval','2 · 总览确认'],['execution','3 · 制作与结果选用']]){const n=button(label,'step-'+id,()=>{visibleStep=id;showStep();});stepButtons[id]=n;steps.append(n);}
 const advanced=el('section',null,'stepped-settings');
 const enterStepped=button('切换到分步生图','enter-stepped',()=>switchFlow(true));
 const returnQuick=button('返回一键生图','return-quick',()=>switchFlow(false));
 function switchFlow(stepped){
  cache();const d=drafts.get(key());d.stepped=stepped;persistQuick(d);
  paintSettings();showStep();quickMethod.focus();
 }
 const reviewNotice=el('p','范围或样图已变化，请重新生成逐图总览，核对本次输入与次数。','review-notice');
 reviewNotice.setAttribute('role','status');
 advanced.append(form,reviewNotice,review,skippedPanel);
 const requirements=el('section',null,'requirements');
 const savedStyleField=field('选用全局风格',savedStyle),requirementField=field('创作或修改要求（可选）',quickRequirements);
 const rangeField=field('创作数量范围',range);
 const layoutField=field('布局控制',quickMethod),confirmedStyle=el('p','已采用代表样图，继续核对剩余界面的范围与预算。');
 requirements.className='card';
 requirements.append(el('h3','图片与创作要求'),restyleSource,confirmedStyle,layoutField,layoutHint,savedStyleField,stylePreview,referenceSettings,requirementField,
  quickBudgetField,quickBudgetHint,placeStyleImages,generate,enterStepped,returnQuick,advanced);
 settingsStage.append(settingsTitle,field('界面排序',sort),items,requirements,history);
 approvalActions.append(el('p','核对上方各图的生效设置、来源、范围与额度，再一次确认本总览。'),approve);
 const manualAdoption=el('div');manualAdoption.append(el('p','在图片下方选择要采用的版本。'),choose,adoptionFeedback,adoptDirection);
 const recoveryFooter=el('section',null,'recovery'),recoveryIssues=el('div',null,'recovery-issues'),recoveryNotice=el('p',null,'recovery-notice');
 recoveryNotice.setAttribute('role','status');
 const recover=button('','recover',async()=>{
  const r=currentReview(),scope=actionScope;
  recoveryNotice.textContent='正在核对本批可恢复的图项…';
  const response=await api(`/api/projects/${scope.projectId}/batch-visual/recover`,{batchId:scope.batchId,reviewId:r.id,confirmed:true});
  if(!visible||!matchesScope(scope)||currentReview()?.id!==r.id)return;
  recoveryFeedback={reviewId:r.id,message:batchRecoveryMessage(response),rejected:response.rejected};
  await refresh();schedule();
 });
 recoveryFooter.append(recoveryNotice,recoveryIssues,recover);
 executionActions.append(advance,submission,submissionPreflight,manualAdoption,recoveryFooter);
 inspection.append(stageTitle,summary,direction,resultTabs,emptyResults,results,approvalActions,executionActions);
 root.append(heading,back,status,rangeField,steps,next,interruptedActions,settingsStage,inspection);
 function updateActions(){
  const r=currentReview(),candidates=r?.members.some(m=>m.candidates?.length),unknown=r?.members.some(m=>m.status==='unknown');
  const d=drafts.get(key()),quick=!!r?.canvasOperationId,placed=quick?r.members.filter(m=>m.candidates?.some(c=>c.canvasPlacement)).length:0;
  range.disabled=openHistory.disabled=savedStyle.disabled=busy;
  adoptDirection.hidden=r?.phase!=='representative'||!!r.adoption||!!r.cancelledAt;adoptDirection.disabled=busy||!r?.members[0]?.selection;approve.disabled=busy||!r?.members.length||!!r.confirmedAt||!!r.cancelledAt;advance.disabled=busy||!r?.confirmedAt||!!r.cancelledAt||!!r.dispatchQueue?.pausedAt||checkingReviewId===r.id||!r.members.some(canSubmit);choose.disabled=busy||!candidates;
  const styleId=d?.settings.savedStyleId;
  const stepped=!!d?.stepped,maxCalls=Number(d?.quickBudget),validBudget=validCallLimit(maxCalls);
  const continuing=restyle&&!!d?.continuationReviewId;
  layoutHint.hidden=continuing||quickMethod.value!=='change';
  const sample=restyle&&!continuing&&d?.restyleChoice==='sample',useSaved=restyle&&!continuing&&d?.restyleChoice==='saved';
  const canReviewStyle=continuing||(useSaved?!!styleCatalog.choice(styleId,projectId)?.available:
   sample&&d.itemIds.includes(d.representativeItemId)&&!!(quickRequirements.value.trim()||restyleReferences().some(ref=>ref.id===d.restyleReferenceId)));
  rangeField.hidden=restyle;restyleSource.hidden=!restyle||continuing;confirmedStyle.hidden=!continuing;savedStyleField.hidden=stylePreview.hidden=restyle&&!useSaved;
  referenceSettings.hidden=!sample;requirementField.hidden=restyle&&!sample;
  restyleSource.disabled=restyleReference.disabled=referenceUpload.disabled=busy;
  useSavedOption.disabled=sampleOption.disabled=dismissSource.disabled=busy;textOption.disabled=busy||!textSampleScope;
  quickRequirements.placeholder=restyle?'例如：改成浅色纸质风格。也可以只选择上方参考图。':'例如：改为清爽的浅色扁平风格，保留原文字和功能';
  quickBudgetField.hidden=quickBudgetHint.hidden=restyle&&!sample&&!useSaved&&!continuing;
  layoutField.hidden=continuing;
  advanced.hidden=returnQuick.hidden=!stepped;generate.hidden=enterStepped.hidden=stepped;
  if(restyle||d?.continuationReviewId)returnQuick.hidden=true;
  quickBudget.disabled=busy;
  for(const {selected,imagePicker} of itemEditors.values()){
   selected.disabled=busy;imagePicker?.disable(busy||!selected.checked);
  }
  const generateIds=generationIds(d),direct=pendingStyleImages(d).length;
  const changedScope=r&&d&&!r.confirmedAt&&!quick&&(
   generateIds.length!==r.plannedItemIds.length||generateIds.some(id=>!r.plannedItemIds.includes(id))||
   r.phase!=='remaining'&&r.phase!==d.mode||
   r.phase==='representative'&&(r.members[0]?.itemId!==d.representativeItemId&&!r.skippedMembers?.some(m=>m.itemId===d.representativeItemId)||
    sample&&(d.restyleReferenceId||'')!==(r.settings.referenceBindings?.[0]?.referenceId??'')));
  reviewNotice.hidden=!changedScope;
  if(changedScope)approve.disabled=true;
  const trial=stepped&&d.mode==='representative'&&generateIds.length;
  const budgetIds=trial?[generateIds.includes(d.representativeItemId)?d.representativeItemId:generateIds[0]]:generateIds;
  const calls=budgetIds.reduce((total,id)=>total+(stepped?(d.overrides[id]?.maxCalls??maxCalls):maxCalls),0);
  placeStyleImages.hidden=stepped||!direct;placeStyleImages.disabled=busy;
  placeStyleImages.textContent=`直接放入 ${direct} 张参考图`;
  quickBudgetHint.textContent=direct&&!generateIds.length?'所选界面直接使用参考图，生图次数为 0。':validBudget
   ?trial?`先试做 1 张界面，最多生图 ${calls} 次（含首稿）。${batchVisualStopCondition}采用样图后再核对剩余界面。`
    :`每页最多生图 ${maxCalls} 次（含首稿）。明确的审核阻断项会自动修订。${batchVisualStopCondition}所选界面合计最多 ${calls} 次。`
   :'请输入 1 至 20 的整数，次数包含首稿。';
  enterStepped.disabled=returnQuick.disabled=busy;
  review.disabled=busy||!stepped||(generateIds.length?!validBudget:!direct)||restyle&&!canReviewStyle;
  review.textContent=restyle?(sample?'核对试做样图':'核对换风格范围'):direct&&!generateIds.length?'保存设置并放入参考图':'保存设置并生成逐图总览';
  generate.disabled=busy||!generateIds.length||stepped||!validBudget||!!styleId&&!styleCatalog.choice(styleId,projectId)?.available;
  generate.textContent=`生图 · ${generateIds.length} 张`;
  advance.hidden=quick&&!r.members.some(canSubmit);
  manualAdoption.hidden=quick;
  if(quick){next.textContent=`已放入画布 ${placed}/${r.members.length} 张${unknown?'，待核对的图片见下方':''}。`;}
  steps.hidden=!r;
  stepButtons.approval.hidden=quick;
  stepButtons.execution.textContent=quick?'生图结果':'3 · 制作与结果选用';
  stepButtons.settings.disabled=busy;stepButtons.approval.disabled=busy||!r?.members.length||!!changedScope;stepButtons.execution.disabled=busy||!r?.confirmedAt;
  for(const n of results.querySelectorAll('select'))n.disabled=busy||visibleStep!=='execution';
  if(!quick)next.textContent=!r?'':!r.confirmedAt?'下一步：在总览核对所选图项、范围与总额度，然后一次确认。':unknown?'下一步：核对原请求的未知结果；原请求和额度继续保留。':r.members.length&&r.members.every(adopted)?(r.phase==='representative'&&!r.adoption?'下一步：明确采用代表方向，再核对剩余界面的范围与预算。':'所选各图的采用结果已保存，可从组件制作明确开始分析。'):candidates?r.members.some(adopted)?'下一步：预览其余图项候选，选择后一次明确选用。':'下一步：预览各图候选，选择后一次明确选用。':'下一步：提交已确认图项；已有请求可在此核对进度，也可返回画布。';
  const scheduled=r?.members.filter(m=>m.status==='scheduled').length;
  const recovery=recoveryByReview[r?.id],feedback=recoveryFeedback?.reviewId===r?.id?recoveryFeedback:null;
  const recoveryAction=batchRecoveryAction(recovery);
  recover.hidden=!recoveryAction;
  recover.textContent=recoveryAction?.label??'';
  recover.disabled=busy;
  recoveryNotice.textContent=feedback?.message??(recovery?.queued?`${recovery.queued} 项自动修订检查已排队。`:recoveryAction?.reason??'');
  paintBatchRecoveryIssues(recoveryIssues,batchRecoveryIssues(recovery?.issues,feedback?.rejected));
  recoveryFooter.hidden=recover.hidden&&recoveryIssues.hidden&&!recoveryNotice.textContent;
  const interrupted=!r?.cancelledAt&&r?.dispatchQueue?.interruption;
  if(r?.dispatchQueue?.pausedAt)next.textContent='本批已暂停派发。已派发的图项仍可返回，可在「批量任务」继续派发。';
  else if(r?.dispatchQueue?.error)next.textContent=r.dispatchQueue.error;
  else if(interrupted)next.textContent=`Codex 主聊天的最近回合已中断。有 ${scheduled} 项仍在叠境等待，主聊天空闲后自动继续。若 Codex 的队列仍处于暂停，可打开主聊天查看。`;
  else if(r?.stylePlan?.status==='blocked')next.textContent=r.stylePlan.error+' 可从批量任务取消并修改。';
  else if(r?.members.some(m=>m.status==='planning'))next.textContent='正在逐页看图、区分界面类型和底图依赖，尚未生图。';
  else if(r?.dispatchQueue?.retryReadCheck)next.textContent=r.dispatchQueue.retryReadCheck.message;
  else if(scheduled&&r?.restartMessage)next.textContent=r.restartMessage;
  else if(scheduled&&r?.dispatchQueue?.hostWait)next.textContent=r.dispatchQueue.hostWait;
  else if(scheduled&&r?.dispatchQueue?.capacityWait)next.textContent=r.dispatchQueue.capacityWait;
  else if(scheduled)next.textContent=unknown?`已派发的待确认图项可核对原请求。另有 ${scheduled} 项留在叠境队列。`:`有 ${scheduled} 项在叠境排队，名额可用时自动派发。`;
  else if(r?.members.some(m=>m.status==='awaiting-base'))next.textContent='依赖页会在对应底图通过独立审核后继续。';
  interruptedActions.hidden=visibleStep==='settings'||!interrupted||!!r?.dispatchQueue?.error||!!r?.dispatchQueue?.pausedAt;
  resumeInterrupted.disabled=busy;
  if(interrupted)openInterruptedChat.setAttribute('href',`codex://threads/${interrupted.threadId}`);
  if(r?.cancelledAt)next.textContent='批量任务已取消。已有成果保留，已获生图许可的返回将保留为候选。';
  if(r?.workflow)next.textContent+=` 换风格工作流 ${r.workflow.version} · ${r.workflow.fingerprint.slice(0,12)}`;
  next.hidden=visibleStep==='settings'||!next.textContent;
 }
 function showStep(){
  const editing=visibleStep==='settings';settingsStage.hidden=!editing;inspection.hidden=editing;
  approvalActions.hidden=visibleStep!=='approval';executionActions.hidden=visibleStep!=='execution';
  stageTitle.textContent=currentReview()?.canvasOperationId?'生图结果':visibleStep==='approval'?'2 · 总览确认':'3 · 制作与结果选用';
  for(const [id,n]of Object.entries(stepButtons))n.setAttribute('aria-current',String(id===visibleStep));
  if(skippedPanel.parentElement!==(editing?advanced:inspection)){
   skippedPanel.remove();
   if(editing)advanced.append(skippedPanel);else results.before(skippedPanel);
  }
  updateResultTabs();updateActions();
 }
 const matchesScope=s=>getProject()?.id===s.projectId&&projectId===s.projectId&&batchId===s.batchId;
 async function act(fn){if(busy)return;busy=true;const scope={projectId,batchId},previousStep=visibleStep,previousFocus=document.activeElement;actionScope=scope;updateActions();try{await fn();}catch(e){if(matchesScope(scope)){status.textContent=e.message+'。设置与已有结果保留，可返回画布。';if(e.partialSubmission)await refresh().catch(()=>{});}}finally{busy=false;actionScope=null;updateActions();if(visible&&matchesScope(scope)&&!root.hidden){const focus=previousStep!==visibleStep||!previousFocus?.isConnected?(visibleStep==='settings'?settingsTitle:stageTitle):previousFocus;let shown=true;for(let node=focus;node;node=node.parentElement)if(node.hidden)shown=false;if(focus?.isConnected&&!focus.disabled&&shown)focus.focus();}}}
 async function request(action,body){const scope=actionScope??{projectId,batchId};if(!matchesScope(scope))throw new Error('已切换批次，请核对原批次结果');const id=scope.projectId,source=scope.batchId,value=await api(`/api/projects/${id}/batch-visual/${action}`,{batchId:source,...body});if(!matchesScope(scope))throw new Error('已切换批次，原操作结果保留在原工程');acceptProject(value.project);state={batches:getProject().batchVisualCreation?.batches??[]};if(value.batch)state.batches=state.batches.map(b=>b.batchId===source?value.batch:b);return value;}
 const quickKey=()=>`layerscene-batch-visual-quick-${key()}`;
 function requirementsText(settings){
  return (settings.creationControls.style==='preserve'?settings.creationControls.instructions:settings.visualRequirements)??'';
 }
 function updateSharedFields(d,layout,requirements){
  const controls={...d.settings.creationControls,layout};
  d.settings.visualRequirements=controls.style==='preserve'?'':requirements;
  if(controls.style==='preserve'&&requirements.trim())controls.instructions=requirements;
  else delete controls.instructions;
  d.settings.creationControls=controls;
 }
 function sharedSettings(d){
  if(restyle&&!d.continuationReviewId){
   const {settings,restyleChoice,restyleReferenceId}=d;
   const reference=restyleChoice==='sample'&&restyleReferences().find(ref=>ref.id===restyleReferenceId);
   const binding=reference?{referenceId:reference.id,purpose:'style',scope:'整个界面'}:null;
   return {...settings,scope:defaults.scope,maxCalls:Number(d.quickBudget),stopCondition:batchVisualStopCondition,
    savedStyleId:restyleChoice==='saved'?settings.savedStyleId:undefined,
    expectedSavedStyleDigest:restyleChoice==='saved'?d.selectedStyleDigest:undefined,
    visualRequirements:restyleChoice==='sample'?settings.visualRequirements:'',referenceBindings:binding?[binding]:[],referenceResolutions:[],
    creationControls:{...settings.creationControls,style:'change'}};
  }
  const {visualRequirements,savedStyleId,creationControls}=d.settings;
  const canUseDefault=creationControls.style==='change'&&!savedStyleId&&
   !d.settings.referenceBindings?.some(binding=>binding.purpose==='style'&&binding.scope==='整个界面');
  const fallback=creationControls.layout==='change'?'仅调整现有元素的排布，沿用原图外观。':'更新配色与视觉质感，保留原图的功能、文字和信息层级。';
  const requirements=visualRequirements.trim()||(canUseDefault?fallback:'');
  return {...d.settings,maxCalls:Number(d.quickBudget),stopCondition:batchVisualStopCondition,visualRequirements:requirements,creationControls:{...creationControls,
   layoutRequirements:creationControls.layout==='change'?creationControls.layoutRequirements??'':''}};
 }
 function persistQuick(d){
  localStorage.setItem(quickKey(),JSON.stringify({quickMethod:d.settings.creationControls.layout,quickRequirements:requirementsText(d.settings),
   savedStyleId:d.settings.savedStyleId??'',styleDigest:restyle?d.selectedStyleDigest:styleCatalog.choice(d.settings.savedStyleId,projectId)?.digest,quickBudget:d.quickBudget,sharedBudget:true,stepped:d.stepped,canvasDraft:d.canvasDraft,itemIds:d.itemIds,styleImages:d.styleImages,
   ...(restyle?{restyleChoice:d.restyleChoice,restyleReferenceId:d.restyleReferenceId,representativeItemId:d.representativeItemId,reviewId}:{})}));
 }
 function setRepresentative(d){
  if(!d.itemIds.includes(d.representativeItemId))d.representativeItemId=restyle&&d.itemIds.length!==1?undefined:d.itemIds[0];
 }
 function cache(){
  const d=drafts.get(key());if(!d)return;
  d.itemIds=[...itemEditors].filter(([,e])=>e.selected.checked).map(([id])=>id);
  setRepresentative(d);
  updateSharedFields(d,quickMethod.value||'preserve',quickRequirements.value);
  d.quickBudget=quickBudget.value;
  if(validCallLimit(Number(d.quickBudget)))d.settings.maxCalls=Number(d.quickBudget);
  persistQuick(d);
 }
 function summaryText(value){
  const style=styleCatalog.choice(value.savedStyleId,projectId);
  const styleLabel=value.savedStyle?`${value.savedStyle.name} · 第 ${value.savedStyle.number} 版`:style?.name??(value.savedStyleId?'请重新选择风格':'本次要求');
  return `功能：${value.functions??''}；尺寸：${value.width??'沿用原图'} × ${value.height??'沿用原图'}；风格：${value.creationControls?.style==='preserve'?'保留':'修改'} ${value.visualRequirements??''}；布局：${value.creationControls?.layout==='preserve'?'保留':'调整'} ${value.creationControls?.layoutRequirements??''}；细节：${value.detailTarget?.description??'整体创作'}；范围：${value.scope}；每页最多生图 ${value.maxCalls} 次（含首稿）；参考：${(value.referenceBindings??[]).map(b=>`${b.referenceId} / ${b.purpose} / ${b.scope}`).join('；')}；风格依据：${styleLabel}`;
 }
 function editSettings(itemId){
  cache();const d=drafts.get(key()),item=currentBatch().items.find(i=>i.id===(itemId??d.itemIds[0])&&i.status==='imported')??currentBatch().items.find(i=>i.status==='imported');
  if(!item)throw new Error('请先导入图片');
  const scope={projectId,batchId},effective={...d.settings,maxCalls:Number(d.quickBudget),...d.overrides[itemId],stopCondition:batchVisualStopCondition,creationControls:{...d.settings.creationControls,...d.overrides[itemId]?.creationControls}},page=getProject().pages.find(p=>p.id===item.pageId);
  return onEditSettings?.({batchId,pageId:item.pageId,itemId,reviewId,returnToBatchTasks:returnTo,...(!itemId?{dimensionPolicy:effective.width!==undefined||effective.height!==undefined?'explicit':'source'}:{}),settings:{source:{kind:'current-image',referenceId:item.referenceId},mode:'visual-draft',range:{kind:'single',pageIds:[item.pageId]},input:{width:page.width,height:page.height,...effective,detailTarget:effective.detailTarget??null,pageId:item.pageId,structureReferenceId:item.referenceId},approval:effective,...(itemId?{styleImageChoice:d.styleImages[itemId]??null}:{})},onSettings:async value=>{
   if(!matchesScope(scope))throw new Error('原批次已切换，请返回原工程核对');
   const {pageId,structureReferenceId,...input}=value.input,allowed=['width','height','functions','visualRequirements','creationControls','referenceBindings','referenceResolutions','savedStyleId','detailTarget','preservation'];
   const setting=Object.fromEntries(allowed.filter(k=>input[k]!==undefined).map(k=>[k,input[k]]));Object.assign(setting,{scope:value.approval.scope,maxCalls:value.approval.maxCalls,stopCondition:batchVisualStopCondition});
   if(itemId){
    d.overrides[itemId]=setting;
    if(value.styleImageChoice)d.styleImages[itemId]=value.styleImageChoice;
    else delete d.styleImages[itemId];
   }else{d.settings=setting;setSavedStyle(d,setting.savedStyleId);quickBudget.value=d.quickBudget=String(setting.maxCalls);}
   await request('settings',{settings:sharedSettings(d),overrides:d.overrides,itemIds:d.itemIds});
   persistQuick(d);
  }});
 }
 function paintSettings(fromImport=false){
  const saved=data(),r=currentReview();let d=drafts.get(key());
  const importedIds=scopedItems().filter(i=>i.status==='imported').map(i=>i.id);
  if(!fromImport&&r?.phase==='remaining'&&!r.cancelledAt&&d?.copiedReviewId!==r.id&&d?.continuationReviewId!==r.id)d={settings:structuredClone(r.settings),overrides:structuredClone(r.overrides),itemIds:r.plannedItemIds,mode:'direct',stepped:true,quickBudget:d?.quickBudget,continuationReviewId:r.id};
  d??={settings:{...defaults,...(restyle?{}:saved?.settings),creationControls:{...defaults.creationControls,...(restyle?{layout:getProject()?.projectStyles?.production?.layout==='in_place'?'preserve':'change'}:saved?.settings?.creationControls)}},overrides:restyle?{}:saved?.overrides??{},mode:r?.phase==='direct'?'direct':saved?.settings?.savedStyleId?'saved-style':'representative',representativeItemId:r?.phase==='representative'?r.members[0]?.itemId:undefined,itemIds:fromImport||restyle?importedIds:r?.plannedItemIds??importedIds};
  if(!restyle)d.representativeItemId??=d.itemIds[0];drafts.set(key(),d);
  if(d.stepped===undefined){
   let stored;try{stored=JSON.parse(localStorage.getItem(quickKey())||'null');}catch{}
   d.stepped=stored?.stepped??!!(r&&!r.canvasOperationId);
   d.styleImages=stored?.styleImages??{};
   d.canvasDraft=stored?.canvasDraft;
   if((!stored?.stepped||stored.sharedBudget)&&validCallLimit(Number(stored?.quickBudget)))d.quickBudget=String(stored.quickBudget);
   if(typeof stored?.savedStyleId==='string'){
    setSavedStyle(d,stored.savedStyleId);
    if(restyle&&stored.styleDigest)d.selectedStyleDigest=stored.styleDigest;
   }
   const hasRequirements=typeof stored?.quickRequirements==='string'&&(stored.stepped!==undefined||stored.quickRequirements.trim());
   updateSharedFields(d,stored?.quickMethod??d.settings.creationControls.layout,hasRequirements?stored.quickRequirements:requirementsText(d.settings));
   if(!r&&Array.isArray(stored?.itemIds))d.itemIds=stored.itemIds.filter(id=>importedIds.includes(id));
   if(restyle){d.restyleChoice=stored?.restyleChoice??'';d.restyleReferenceId=stored?.restyleReferenceId;d.representativeItemId=stored?.representativeItemId;}
  }
  d.styleImages??={};
  if(fromImport)d.stepped=false;
  if(restyle){
   d.stepped=true;d.itemIds=d.itemIds.filter(id=>importedIds.includes(id));setRepresentative(d);
   if(!d.continuationReviewId)d.mode=d.restyleChoice==='saved'?'saved-style':'representative';
   const blank=el('option','不使用参考图');blank.value='';restyleReference.replaceChildren(blank);
   for(const reference of restyleReferences()){
    const option=el('option',reference.name);option.value=reference.id;restyleReference.append(option);
   }
   restyleReference.value=d.restyleReferenceId??'';
  }
  d.quickBudget??=String((d.stepped?r?.settings.maxCalls??saved?.settings?.maxCalls:r?.canvasOperationId?r.settings.maxCalls:undefined)??defaults.maxCalls);
  quickBudget.value=d.quickBudget;
  quickMethod.value=d.settings.creationControls.layout;quickRequirements.value=requirementsText(d.settings);
  paintSavedStyle(d.settings.savedStyleId);
  form.replaceChildren();const mode=el('select',null,'mode');
  for(const [value,label]of [['representative','先确认一张代表界面'],['direct','一次确认所选界面'],['saved-style','沿用已保存风格，一次确认所选界面']]){
   const option=el('option',label);option.value=value;mode.append(option);
  }
  mode.value=d.mode;mode.disabled=!!d.continuationReviewId;
  mode.onchange=()=>{cache();d.mode=mode.value;paintSettings();updateActions();};
  const representative=el('select',null,'representative');
  if(restyle){const placeholder=el('option','选择一张界面作为试做图');placeholder.value='';representative.append(placeholder);}
  for(const item of scopedItems().filter(i=>i.status==='imported'&&d.itemIds.includes(i.id))){
   const option=el('option',itemLabel(item.name,item));option.value=item.id;representative.append(option);
  }
  representative.value=d.representativeItemId??'';
  representative.onchange=()=>{d.representativeItemId=representative.value||undefined;if(restyle)persistQuick(d);updateActions();};
  representative.disabled=d.mode!=='representative';
  const representativeField=field('代表界面',representative);representativeField.hidden=representative.disabled;
  if(restyle)sampleSelection.replaceChildren(representativeField);
  else{
   form.append(field('分步方式',mode),representativeField);
   if(d.mode==='representative')form.append(el('p','先制作并采用代表界面的视觉稿，再核对剩余界面。'));
   form.append(button('编辑尺寸、参考与预算','edit-shared',()=>editSettings()));
  }
  for(const {imagePicker} of itemEditors.values())imagePicker?.close();
  items.replaceChildren();itemEditors=new Map();
  for(const item of ordered(scopedItems().filter(i=>(pageScope()||i.status==='imported')&&(!d.continuationReviewId||r.plannedItemIds.includes(i.id))))){
   const card=el('article'),selected=el('input',null,'item-'+item.id);selected.type='checkbox';
   selected.disabled=item.status!=='imported';selected.checked=!selected.disabled&&d.itemIds.includes(item.id);
   if(selected.disabled){card.className='card';card.append(field(item.name,selected),el('p','请先在该界面导入原图。'));items.append(card);continue;}
   const effective={...d.settings,...d.overrides[item.id],creationControls:{...d.settings.creationControls,...d.overrides[item.id]?.creationControls}};
   selected.onchange=()=>{cache();paintSettings();updateActions();};const options=el('details');options.hidden=!d.stepped||restyle;
   options.append(el('summary','本图高级设置'),el('p',d.overrides[item.id]?'设置来源：本图覆盖':'设置来源：统一设置'),el('p',summaryText(effective)),button('编辑本图完整设置','edit-'+item.id,()=>editSettings(item.id)));
   if(d.overrides[item.id])options.append(button('使用统一设置','reset-'+item.id,async()=>{cache();delete d.overrides[item.id];if(d.styleImages[item.id]?.styleId!==d.settings.savedStyleId)delete d.styleImages[item.id];await request('settings',{settings:d.settings,overrides:d.overrides});paintSettings();}));
   const choice=d.styleImages[item.id],style=styleCatalog.choice(choice?.styleId??(d.stepped?effective.savedStyleId:d.settings.savedStyleId),projectId);
   const imagePicker=createStyleReferencePicker('batch-visual-style-image-'+item.id,referenceId=>{
    cache();
    if(referenceId)d.styleImages[item.id]={styleId:style.id,styleDigest:style.digest,referenceId,operationId:crypto.randomUUID()};
    else delete d.styleImages[item.id];
    persistQuick(d);paintSettings();updateActions();
    document.getElementById(imagePicker.trigger.id)?.focus();
   });
   imagePicker.show(style,choice,!selected.checked);
   if(restyle)imagePicker.root.hidden=true;
   card.className='card';card.append(field(itemLabel(item.name,item),selected),sourcePreview(item.id,item.name,item,'input'),imagePicker.root);
   if(choice){
    const applied=placedStyleImage(item.pageId,choice),fresh=style?.digest===choice.styleDigest&&style.available;
    card.append(el('p',applied?'参考图已放入画布。':usedStylePlacement(choice)?'图层已移除，可重新选择后放入。':
     fresh?'待放入参考图。此界面不计入生图。':'风格已更新或不可用，请重新预览并选择参考图。'));
   }
   card.append(options);
   items.append(card);itemEditors.set(item.id,{selected,imagePicker});
  }
 }
 const labels={review:'待确认',approved:'已确认，尚未提交',scheduled:'在叠境排队，尚未派发',planning:'正在预处理，尚未生图','awaiting-base':'等待同族底图',blocked:'需要处理',submitting:'正在提交',queued:'已排队，尚未实际开始',running:'正在执行',dispatched:'已领取实际调用，等待原返回',completed:'已完成，等待明确选用',failed:'本项失败，先核对原请求',closed:'已结束等待，未生图',unknown:'结果未知，先核对原请求'};
 function paintSkipped(r){
  const skipped=r?.skippedMembers??[];
  skippedPanel.replaceChildren();skippedPanel.hidden=!skipped.length;
  if(!skipped.length)return;
  skippedPanel.append(el('p',r.members.length?`已跳过 ${skipped.length} 个结果待核对的界面。其余界面可继续确认。`:'所选界面均有结果待核对的原请求。核对后可重新生成总览。'));
  const target={projectId,batchId};
  for(const m of ordered(skipped)){
   const row=el('div'),requestId=m.priorRequestId,key=`${projectId}:${batchId}:skipped:${requestId}`;
   if(!requestControls.has(key))requestControls.set(key,originalTaskActions({api,base:`/api/projects/${projectId}`,stage:'visual',requestId,pageId:m.source.pageId,
    prefix:'batch-visual-skipped-'+m.itemId,isCurrent:()=>visible&&matchesScope(target),refresh}));
   row.append(el('p',`${m.name}：${m.error}`),requestControls.get(key));skippedPanel.append(row);
  }
 }
 const resultCards=new Map();
 let resultOrder;
 function updateResultTabs(){
  const r=currentReview(),filtering=visibleStep==='execution'&&!!r;
  resultTabs.hidden=!filtering;emptyResults.hidden=true;
  if(!filtering){for(const {card} of resultCards.values())card.hidden=false;return;}
  const scope=candidateKey(r);
  if(resultTabScope!==scope){resultTabScope=scope;activeResultTab=undefined;manualResultTab=false;}
  const recovery=recoveryByReview[r.id],blocked=new Set([...(recovery?.issues??[]).map(issue=>issue.itemId),...(recovery?.expiredRepairItemIds??[])]);
  const groups=new Map(r.members.map(member=>[member.itemId,resultTab(r,member,blocked)]));
  const counts=Object.fromEntries(Object.keys(resultTabLabels).map(id=>[id,0]));
  for(const group of groups.values())counts[group]++;
  const focused=document.activeElement,editingCandidate=focused?.tagName==='SELECT'&&results.contains(focused);
  if(!activeResultTab||!manualResultTab&&!editingCandidate&&!counts[activeResultTab])
   activeResultTab=resultTabOrder.find(id=>counts[id])??'progress';
  let visibleCount=0;
  for(const [itemId,{card}] of resultCards){
   if(!editingCandidate||!card.contains(focused))card.hidden=groups.get(itemId)!==activeResultTab;
   if(!card.hidden)visibleCount++;
  }
  emptyResults.hidden=visibleCount>0;
  for(const [id,tab] of resultTabButtons){
   tab.textContent=`${resultTabLabels[id]} ${counts[id]}`;
   tab.setAttribute('aria-current',String(id===activeResultTab));
  }
 }
 function renderResultCard(itemId,card,signature){
  const previous=resultCards.get(itemId)?.card;
  if(previous){previous.before(card);previous.remove();}
  else results.append(card);
  resultCards.set(itemId,{card,signature});
 }
 function archivedReviewLabel(candidate){
  if(candidate?.archivedReview==='running')return '图片已保存，正在等待独立审核回执。';
  if(candidate?.archivedReview==='missing')return '图片已保存，独立审核待补';
  if(candidate?.canvasReview?.status==='failed')return '图片已保存，独立审核未通过。';
  if(candidate?.canvasReview?.status==='uncertain')return '已收到独立审核，部分检查仍待核实。';
 }
 function paintResults(){
  const r=currentReview(),selected=r?pending(r):{},members=ordered(r?.members??[]);
  const order=JSON.stringify([projectId,batchId,r?.id,members.map(m=>m.itemId)]);
  if(resultOrder!==order){
   resultOrder=order;resultCards.clear();results.replaceChildren();
  }
  paintSkipped(r);direction.replaceChildren();direction.hidden=!r?.representative;if(r?.representative){const basis=r.representative,image=el('img');image.src=`/api/projects/${projectId}/visual-images/${basis.candidateId}`;image.alt=`已采用代表方向：${basis.name} · 版本 ${basis.version}`;image.style.width='100%';image.style.height='220px';image.style.objectFit='contain';image.className='batch-visual-preview';const details=el('details');details.append(el('summary','代表方向来源版本'),el('p',JSON.stringify(basis)));direction.append(el('h4',`已采用代表方向：${basis.name} · 版本 ${basis.version}`),image,details);}
  const remaining=r?r.plannedItemIds.length-r.members.length-(r.skippedMembers?.length??0):0;
  summary.textContent=r?`${r.phase==='representative'?'代表界面':r.phase==='remaining'?'剩余界面':r.phase==='saved-style'?'已有满意风格':'直接批量'} · ${r.confirmedAt?'已确认':'待确认'} · ${r.members.length} 张图 · 总调用上限：${r.totalMaxCalls}；每图额度分别分配，原调用记录保留。${r.phase==='representative'&&remaining>0?`剩余 ${remaining} 张图，采用方向后另行核对范围与预算。`:r.representative?`风格依据：${r.representative.name} · 版本 ${r.representative.version}；各图功能与布局独立保留。`:''}`:'尚未生成逐图总览。';
  summary.hidden=!r;
  if(r?.repairPolicy)summary.textContent+=batchVisualStopCondition;
  for(const m of members){
   const previous=resultCards.get(m.itemId),signature=JSON.stringify([m,selected[m.itemId],!!r.overrides?.[m.itemId],r.canvasOperationId,r.workflowVersion,r.repairPolicy,r.autoRepair]);
   // 原生下拉框被替换会收起，焦点离开后再刷新该卡片。
   if(previous&&(previous.signature===signature||document.activeElement?.id==='batch-visual-candidate-'+m.itemId))continue;
   const card=el('article');card.className='card batch-visual-result';
   const retry=m.canRetry&&button('重试此图','retry-'+m.itemId,async()=>{
    await request('retry',{reviewId:r.id,itemId:m.itemId,requestId:m.requestId,confirmed:true});
    submissionMessage(`已将「${m.name}」重新加入本批队列，沿用原需求和剩余生图次数。`);
    paintResults();schedule();
   });
   const current=m.candidates?.find(candidate=>candidate.requestId===m.requestId),auditLabel=archivedReviewLabel(current);
   const supplements=(m.candidates??[]).filter(candidate=>candidate.archivedReview==='missing').map(candidate=>{
    const control=button('补审','supplement-review-'+candidate.id,async()=>{
     const scope={projectId,batchId};
     await api(`/api/projects/${scope.projectId}/batch-visual/supplement-review`,{batchId:scope.batchId,reviewId:r.id,itemId:m.itemId,candidateId:candidate.id});
     if(matchesScope(scope)){await refresh();schedule();}
    });
    control.setAttribute('aria-label',`补审 ${m.name} · 版本 ${candidate.versionNumber??m.candidates.indexOf(candidate)+1}`);
    const section=el('div');
    if(candidate!==current)section.append(el('p',`版本 ${candidate.versionNumber??m.candidates.indexOf(candidate)+1} · 图片已保存，独立审核待补`));
    if(candidate.archivedReviewError)section.append(el('p',candidate.archivedReviewError));
    section.append(control);
    return section;
   });
   if(r.canvasOperationId){
    const placed=m.candidates?.find(c=>c.onCanvas);
    const latest=m.candidates?.at(-1),limit=r.autoRepair&&m.effective?`每页最多生图 ${m.effective.maxCalls} 次（含首稿）。已用 ${m.callsUsed} / ${m.effective.maxCalls} 次。 `:'';
    let message=m.error&&['failed','unknown'].includes(m.status)?`${labels[m.status]}：${m.error}`:m.error??(m.waitingForReceipt?'正在等待主聊天签收，生图尚未开始。':labels[m.status]??m.status);
    if(placed)message='已放入对应画布';
    else if(m.repairPending)message='独立审核发现阻断项，正在准备自动修订。';
    else if(current?.archivedReview)message=auditLabel;
    else if(m.status==='completed'&&latest)message=m.repairMessage||latest.autoRepairFailure||
     (r.autoRepair&&m.callsUsed>=m.effective.maxCalls&&latest.canvasReview?.status==='failed'?'已用完本次生图次数，最后一张已保留。':
      auditLabel??'原结果已保存为候选，可打开查看审核结论。');
    card.append(el('h3',itemLabel(m.name,m.source)),el('p',limit+message),...supplements);
    if(m.independentSource)card.append(el('p','历史请求使用本页原图独立生图'));
    if(m.input){
     const record=el('details',null,'record-'+m.itemId);
     record.append(el('summary','原图、创作要求与回执'),sourcePreview(m.itemId,m.name,m.source,'source'),
      el('p',summaryText({...m.effective,...m.input})),
      el('p',`原请求：${m.requestId} · 提交：${m.submittedAt??'尚未提交'} · 结束：${m.execution?.endedAt??'尚未结束'}`));
     card.append(record);
    }
    if(placed)card.append(button('打开对应画布','page-'+m.itemId,()=>{onPage(m.source.pageId);onBack();}));
    if(m.priorRequestId||m.requestId&&(m.submittedAt||m.status==='unknown')){
     const target={projectId,batchId},requestId=m.priorRequestId??m.requestId,k=projectId+':'+batchId+':'+requestId;
     if(!requestControls.has(k))requestControls.set(k,originalTaskActions({api,base:`/api/projects/${projectId}`,stage:'visual',requestId,pageId:m.source.pageId,
      prefix:'batch-visual-original-'+m.itemId,isCurrent:()=>visible&&matchesScope(target),refresh}));
     card.append(requestControls.get(k));
    }
    if(retry)card.append(retry);
    if(!m.repairPending&&latest&&['completed','failed','closed'].includes(m.status))
     card.append(button('查看原结果','result-'+m.itemId,()=>viewCandidate(r,m,placed?.id??latest.id)));
    renderResultCard(m.itemId,card,signature);continue;
   }
   const source=el('details');source.append(el('summary','来源版本与冻结要求'),el('p',JSON.stringify(m.source)),el('p',JSON.stringify(m.input)));
   const status=m.waitingForReceipt?'正在等待主聊天签收，生图尚未开始':`${labels[m.status]??m.status}${m.execution?.queueReason?'；'+m.execution.queueReason:''}`;
   const savedChoice=selectedCandidate(m);
   const memberMessage=savedChoice?(savedChoice.onCanvas?'已放入画布，可供后续分析':
    awaitingPlacement(m)?'已选用，待放入画布。可点击「采用所选」补放。':'已选用，原图层已移出画布'):
    m.repairPending?'独立审核发现阻断项，正在准备自动修订。':m.repairMessage??auditLabel??status;
   card.append(el('h3',itemLabel(m.name,m.source)),sourcePreview(m.itemId,m.name,m.source,'source'),el('p',`${memberMessage}${m.error&&!auditLabel?'：'+m.error:''}`),...supplements,el('p',`风格：${m.input.creationControls.style==='change'?'修改':'保留'}；${m.input.visualRequirements}。布局：${m.input.creationControls.layout==='change'?'修改':'保留'}；${m.input.creationControls.layoutRequirements}`),el('p',`设置来源：${r.overrides[m.itemId]?'本图覆盖':'统一设置'}`),el('p',`细节目标：${m.input.detailTarget?.description??'整体创作'}`),el('p',`功能与内容：${m.input.functions}；目标：${m.input.width} × ${m.input.height}`),el('p',`范围：${m.effective.scope}；每页最多生图 ${m.effective.maxCalls} 次（含首稿）；已用 ${m.callsUsed??0} 次${r.repairPolicy?'':'；停止条件：'+m.effective.stopCondition}`),el('p',`参考：${m.input.savedStyle?`${m.input.savedStyle.name} · 第 ${m.input.savedStyle.number} 版`:''} ${(m.input.referenceBindings??[]).map(b=>`${b.reference?.name??b.referenceId} / ${b.purpose} / ${b.scope}`).join('；')}`),source);
   card.append(el('p',`提交：${m.submittedAt??'尚未提交'}；实际开始：${m.execution?.startedAt??'尚未开始'}；结束：${m.execution?.endedAt??'尚未结束'}`));
   if(m.independentSource)card.append(el('p','历史请求使用本页原图独立生图'));
   if(m.requestId&&(m.submittedAt||['submitting','queued','running','dispatched','unknown'].includes(m.status))){
    const target={projectId,batchId};
    const key=projectId+':'+batchId+':'+m.requestId;
    if(!requestControls.has(key))requestControls.set(key,originalTaskActions({api,base:`/api/projects/${projectId}`,stage:'visual',requestId:m.requestId,pageId:m.source.pageId,
     prefix:'batch-visual-original-'+m.itemId,isCurrent:()=>visible&&matchesScope(target),refresh}));
    card.append(requestControls.get(key));
   }
   if(retry)card.append(retry);
   const choice=el('select',null,'candidate-'+m.itemId);choice.dataset.itemId=m.itemId;const empty=el('option','暂不选用此项');empty.value='';choice.append(empty);
   const candidateLabel=id=>{const index=(m.candidates??[]).findIndex(c=>c.id===id),candidate=m.candidates?.[index];return candidate?`版本 ${candidate.versionNumber??index+1} · ${new Date(candidate.createdAt).toLocaleString()}`:'历史候选';};
   for(const c of m.candidates??[]){const image=el('img');image.src=`/api/projects/${projectId}/visual-images/${c.id}`;image.alt='候选：'+m.name;image.className='batch-visual-preview';card.append(previewThumbnail(image,`${m.name} · ${candidateLabel(c.id)}`,'candidate-'+c.id));source.append(el('p',`${candidateLabel(c.id)} · 候选 ${c.id}`));const o=el('option',candidateLabel(c.id));o.value=c.id;o.disabled=!selectable(r,c);if(o.disabled)o.textContent+=c.canvasReview?.status==='failed'?' · 独立审核未通过':' · 独立审核待确认';choice.append(o);}
   choice.value=Object.hasOwn(selected,m.itemId)?(m.candidates?.some(c=>c.id===selected[m.itemId]&&selectable(r,c))?selected[m.itemId]:''):(savedChoice&&selectable(r,savedChoice)?savedChoice.id:'');choice.onchange=()=>stageCandidate(r,m.itemId,choice.value);
   const view=button('查看与修订本图候选','result-'+m.itemId,()=>viewCandidate(r,m,choice.value||m.candidates.at(-1)?.id)),candidateStatus=el('p',m.candidates?.length?
    (m.candidates.some(c=>selectable(r,c))?'可比较、修订并待选审核通过的候选。':'本图候选须通过独立审核后才能选用。可打开查看审核结果。'):
    m.hasRemovedCandidates?'候选已从图版移除，可从工程任务核对原请求。':
    ['awaiting-base','blocked','planning'].includes(m.status)?m.error??labels[m.status]:m.status==='scheduled'?'等待叠境派发本图。':m.submittedAt||m.status==='unknown'?'候选尚未保存，可在本图核对原请求。':m.approvalId?'本图已确认范围与预算，可提交生成。':'本图尚未确认范围与预算，且没有已保存候选；请先明确确认并提交。','candidate-status-'+m.itemId);
   view.disabled=!m.candidates?.length;view.setAttribute('aria-describedby',candidateStatus.id);card.append(field('本图待选候选（在总览一次选用）',choice),candidateStatus);
   if(savedChoice)card.append(el('p',`已选用 ${candidateLabel(savedChoice.id)}`));
   card.append(view,button('打开对应界面','page-'+m.itemId,()=>{onPage(m.source.pageId);onBack();}));renderResultCard(m.itemId,card,signature);
  }
  showStep();
 }
 async function refresh(){
  const id=projectId,batch=batchId,scope={projectId:id,batchId:batch},value=await api(`/api/projects/${id}/batch-visual?recovery=1`);
  if(!matchesScope(scope))return;
  state=value;recoveryByReview=value.recovery??{};
  const project=getProject();
  const canvasChanged=currentReview()?.members.some(m=>{
   const page=project.pages.find(p=>p.id===m.source.pageId);
   return m.candidates?.some(c=>c.canvasPlacement&&c.onCanvas!==!!page?.instances.some(layer=>layer.id===c.canvasPlacement.instanceId&&layer.versionId===c.canvasPlacement.versionId));
  });
  if(canvasChanged){const saved=await api(`/api/projects/${id}`);if(matchesScope(scope))acceptProject(saved);}
  if(matchesScope(scope))paintResults();
 }
 function schedule(){clearTimeout(timer);if(visible)timer=setTimeout(async()=>{try{if(!busy)await refresh();}catch(e){if(own())status.textContent=e.message;}schedule();},1500);}
 styleCatalog.onChange(()=>{
  if(!own()||!currentBatch())return;
  paintSettings();updateActions();
  if(restyleDialog.open&&!savedOptions.hidden)paintRestyleSavedStyles();
 });
 return {
  async open(options={}){
   projectId=getProject().id;sort.value=localStorage.getItem('layerscene-batch-visual-sort-'+projectId)??'created';
   restyle=options.restyle===true;restyleItems=restyle&&options.itemIds?new Set(options.itemIds):undefined;
   textSampleScope=restyle&&options.sourceImportBatchId?{batchId:options.batchId,itemIds:options.itemIds,sourceImportBatchId:options.sourceImportBatchId}:undefined;
   batchId=options.batchId??batchId;reviewId=options.reviewId;visible=true;range.value='batch';
   if(restyle&&!reviewId){try{reviewId=JSON.parse(localStorage.getItem(quickKey())||'null')?.reviewId;}catch{}}
   returnTo=options.onReturn;back.textContent=returnTo?'返回批量任务':'返回画布';status.textContent='';adoptionFeedback.textContent='';submissionMessage('');recoveryByReview={};recoveryFeedback=null;
   const scope={projectId,batchId};
   heading.textContent=restyle?'选择换风格方式':'界面设计';
   renderHistory();
   if(options.showSelection){
    state={batches:getProject().batchVisualCreation?.batches??[]};
    visibleStep='settings';paintSettings();showStep();
   }
   try{await Promise.all([refresh(),styleCatalog.refresh().catch(()=>{})]);}
   catch(error){
    if(!visible||!matchesScope(scope))return;
    if(!restyle)throw error;
    state={batches:getProject().batchVisualCreation?.batches??[]};
    status.textContent=`暂时无法刷新批量设计记录：${error.message}`;
   }
   if(!visible||!matchesScope(scope)||!currentBatch())return;
   const r=currentReview(),fromImport=options.fromImport&&!r?.canvasOperationId;
   reviewId=r?.id;
   if(options.editReview&&r?.id===options.reviewId){
    const itemIds=r.plannedItemIds.filter(id=>currentBatch().items.some(item=>item.id===id&&item.status==='imported'));
    const settings=structuredClone(r.settings);
    if(r.phase==='remaining'){
     const referenceId=r.representative?.referenceId;
     const binding=r.members[0]?.effective?.referenceBindings?.find(b=>b.referenceId===referenceId&&b.purpose==='style'&&b.scope==='整个界面');
     if(binding){
      settings.referenceBindings=[...(settings.referenceBindings??[]).filter(b=>!(b.referenceId===referenceId&&b.purpose==='style'&&b.scope==='整个界面')),structuredClone(binding)];
      settings.referenceResolutions=[...(settings.referenceResolutions??[]).filter(b=>!(b.purpose==='style'&&b.scope==='整个界面')),{referenceId,purpose:'style',scope:'整个界面'}];
     }
    }
    drafts.set(key(),{settings,overrides:structuredClone(r.overrides),itemIds,
     mode:r.phase==='remaining'?(r.settings.savedStyleId?'saved-style':'direct'):r.phase,
     representativeItemId:r.phase==='representative'?r.members[0]?.itemId:undefined,
     stepped:!r.canvasOperationId,quickBudget:String(r.members.find(member=>member.effective)?.effective.maxCalls??5),copiedReviewId:r.id});
    status.textContent='已载入原批次设置。确认修改后提交新批次。';
   }
   visibleStep=restyle||options.showSelection||options.returnToSettings||options.editReview||fromImport?'settings':r?.confirmedAt?'execution':r?.members.length?'approval':'settings';
   paintSettings(fromImport);
   const d=drafts.get(key());
   if(restyle&&options.chooseStyleSource&&!d.continuationReviewId&&options.itemIds){
    d.itemIds=scopedItems().filter(item=>item.status==='imported').map(item=>item.id);
    setRepresentative(d);paintSettings();
   }
   if(restyle&&options.savedStyleId){
    if(styleCatalog.choice(options.savedStyleId,projectId)?.available){
     d.restyleChoice='saved';setSavedStyle(d,options.savedStyleId);persistQuick(d);paintSettings();
    }else status.textContent='所选风格不可用，请重新选择风格。';
   }
   paintResults();schedule();
   (options.showSelection?range:back).focus();
   if(restyle&&options.chooseStyleSource&&!d.continuationReviewId)showRestyleSource(options.importSummary);
   if(visibleStep==='execution'&&r?.members.some(canSubmit))await onRestoreSubmission?.(batchId,r.id);
  },
  setSubmissionCheck(id){checkingReviewId=id;updateActions();},
  refresh,
  returnToSettings(message){status.textContent=message;visibleStep='settings';showStep();settingsTitle.focus();},
  close(){if(visible)cache();if(restyleDialog.open)restyleDialog.close();closeImagePreview(false);visible=false;checkingReviewId=undefined;clearTimeout(timer);}
 };
}
