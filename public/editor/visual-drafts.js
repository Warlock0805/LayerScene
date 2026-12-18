import {createImagePicker,referenceImageOption} from './image-picker.js';
import { initScopedReferences,readEditorPng } from './scoped-references.js';
import { preserveDetails } from './disclosure-state.js';
import { canvasReviewIssueRows,canvasReviewItemCanRevise,latestCanvasVisual,legacyVisualScreenshotFunctions,matchesVisualDetailSource,pageSourceImage,requiresCanvasRestyleReview,stoppedProductionApprovalMessage,visualApprovalStopped,visualDetailCandidate,visualDetailForkFor,visualFunctionsForSource,visualPageState,visualPreservationFormDefaults,visualRevisionParts,visualRevisionReferenceLabels,visualRevisionReferencePlan,visualScreenshotFunctions,visualStoppedBeforeExecution,visualUnresolvedAttempt,visualVersionNumber } from './page-state.js';
import { batchVisualStopCondition, COMPONENT_PAGE_SCOPE, isVisualCandidateRemoved, visualStyleSourceReady } from './page-state.js';
import { createDetailTarget, visualDetailSourceConflict } from './detail-target.js';
import { renderPagePreview } from './export-panel.js';
import { workflowPreflightDetails } from './business-operation.js';
import { mountPreflightActions } from './preflight-actions.js';
import { createStyleReferencePicker, globalStyleImage } from './global-style-library.js';
export function initVisualDrafts({root,getProject,getPage=()=>getProject().pages[0],acceptProject,api,styleCatalog,recoveryApi=api,conversations,onBack,onRedesign,previewRoot,onLayer,onSource,onBatch,onStyleCreated,onSaveAsStyle,onDetailBranch,onDetailSource,onLayoutPlanning,onBinding,onDeleteSource}) {
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const field=(label,n)=>{const l=el('label',label);l.append(n);return l;};
 const input=(id,value='',type='text')=>{const n=el('input',null,id);n.value=value;n.type=type;return n;};
 const area=(id,value='')=>{const n=el('textarea',null,id);n.rows=3;n.value=value;n.maxLength=10000;return n;};
 const options=(id,list)=>{const n=el('select',null,id);for(const [v,label]of list){const o=el('option',label);o.value=v;n.append(o);}n.value=list[0]?.[0]??'';return n;};
 const button=(id,text,fn)=>{const n=el('button',text,id);n.type='button';n.onclick=fn;return n;};
 const heading=el('div');heading.className='planning-heading';heading.append(el('h1','界面设计'),button('visual-back','返回画布',async()=>{cache();clearTimeout(timer);const back=returnTo;root.hidden=true;await (back??onBack)();}));
 const dialogueHandoff=el('section');dialogueHandoff.id='visual-dialogue-handoff';dialogueHandoff.hidden=true;
 heading.append(dialogueHandoff);
 const layoutPlanning=onLayoutPlanning?button('visual-project-dialogue','布局与风格建议',onLayoutPlanning):null;
 if(layoutPlanning)heading.append(layoutPlanning);
 const range=options('visual-range',[['single','当前界面'],['batch','批量选择界面']]),
  rangeTools=el('section',null,'visual-range-tools'),rangeField=field('创作数量范围',range);
 rangeTools.append(rangeField);range.setAttribute('aria-label','创作数量范围');rangeField.setAttribute('for',range.id);
 const status=el('p','填写需求后点击生图，图片返回时自动放入画布。','visual-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const creationMode=options('visual-creation-mode',[['visual-draft','整体视觉稿 · 文字创作或原图换风格'],['style-new-page','沿用正式风格创建独立页面'],['style-restyle','当前原图转换为正式风格新页面']]),modeSummary=el('p',null,'visual-mode-summary'),modeField=field('创作模式',creationMode);
 const source=el('section',null,'visual-input-step');source.className='card';source.append(el('h2','1 · 页面功能与视觉方向'),modeField,modeSummary);
 const width=input('visual-width','512','number'),height=input('visual-height','512','number');for(const n of [width,height]){n.min=1;n.max=8192;}
 const sizePolicy=options('visual-size-policy',[['source','沿用各界面画布尺寸'],['explicit','指定统一尺寸']]),sizePolicyField=field('目标尺寸来源',sizePolicy);sizePolicy.setAttribute('aria-label','目标尺寸来源');sizePolicyField.setAttribute('for',sizePolicy.id);sizePolicyField.hidden=true;
 const functions=area('visual-functions'),requirements=area('visual-requirements');functions.placeholder='例如：奖励展示，一个背景、一块带圆孔木牌；文案奖励展示、领取、100';requirements.placeholder='例如：改成暖色木质，保留布局和文字；或设计包含奖励与领取按钮的新界面';
 const styleControl=options('visual-style-control',[['change','修改风格'],['preserve','保留风格']]),layoutControl=options('visual-layout-control',[['change','修改布局'],['preserve','保留布局']]),layoutRequirements=area('visual-layout-requirements');layoutRequirements.placeholder='例如：标题在上方，奖励图标居中，领取按钮在底部';
 const textControl=options('visual-text-control',[['preserve','保留文字与数字展示'],['change','按要求修改文字与数值']]);
 const functionsField=field('功能内容、页面元素、普通文案与数值',functions),styleField=field('创作或修改要求',requirements),layoutField=field('布局要求（可选）：位置、比例与组织关系',layoutRequirements),controlSummary=el('p',null,'visual-control-summary');
 const save=button('visual-save-input','保存创作需求',saveInput);save.className='primary';
 const generate=button('visual-generate-one','确认并生图',generateOne);generate.className='primary';
 const makeCallLimit=id=>{const control=input(id,'5','number');control.min=1;control.max=20;control.step=1;return control;};
 const quickBudget=makeCallLimit('visual-quick-budget'),quickBudgetField=field('最多生图次数（含首张）',quickBudget);
 const quickReview=el('p',null,'visual-quick-review');
 quickReview.style.whiteSpace='pre-line';
 const cancelDesign=button('visual-cancel-design','取消并保留输入',()=>heading.querySelector('button').onclick());
 const sourceMode=options('visual-source-mode',[['text','文字描述'],['screenshot','当前界面图片'],['layered','当前分层界面']]),sourceReference={value:''},sourceSummary=el('p',null,'visual-source-summary');
 const sourcePicker=createImagePicker({id:'visual-image-source',rowPrefix:'visual-image',label:'本次使用图片',onDelete:onDeleteSource&&deleteSource,
  onChange:value=>{imageChoice=value;showControls();cache();}});
 const screenshot=el('section',null,'visual-source');screenshot.append(sourcePicker.root,sourceSummary);source.append(field('创作来源',sourceMode));
 function deleteSource(kind,id,trigger){
  if(busy)return;
  const target=freeze();
  return onDeleteSource(kind,id,p=>{
   if(!current(target))return;
   const returnFocus=document.activeElement===trigger;
   render(p);cache();
   if(returnFocus){
    const replacement=document.getElementById(trigger.id);
    (replacement&&!replacement.disabled&&(!replacement.getClientRects||replacement.getClientRects().length)?replacement:sourceMode).focus();
   }
  });
 }
 const savedStyle=options('visual-saved-style',[['','按本次视觉要求创作']]),savedStylePreview=el('div'),savedStyleSummary=el('p',null,'visual-saved-style-summary');savedStylePreview.className='reference-grid';
 let styleImageChoice;
 const styleImagePicker=createStyleReferencePicker('visual-style-image',referenceId=>{
  const style=styleCatalog.find(savedStyle.value);
  styleImageChoice=referenceId?{styleId:style.id,styleDigest:style.digest,referenceId,operationId:crypto.randomUUID()}:null;
  showStep();cache();
 });
 const useStyleImage=button('visual-place-style-image','直接放入画布',()=>guarded(async target=>{
  const selected=styleImageChoice,ref=currentStyleImage();
  if(!ref)throw new Error('请重新预览并选择风格参考图');
  const p=await api(target.base+'/place-style-reference',{pageId:target.pageId,...selected});
  if(!current(target))return;
  acceptProject(p);message(`已将「${ref.name}」放入当前画布。`);
 }));
 function currentStyleImage(){
  const style=styleCatalog.find(savedStyle.value),selected=styleImageChoice;
  return selected&&style?.available&&selected.styleId===style.id&&selected.styleDigest===style.digest&&
   style.references.find(ref=>ref.id===selected.referenceId);
 }
 const formalStyle=options('visual-formal-style',[]),pageName=input('visual-page-name'),ordinaryContent=area('visual-ordinary-content'),artworkContent=area('visual-artwork-content'),formalFields=el('section',null,'visual-formal-fields');
 formalFields.append(field('正式风格版本',formalStyle),field('独立新页面名称',pageName),field('需保留普通文字与数值（每行一项）',ordinaryContent),field('需保留艺术字（每行一项）',artworkContent));
 source.append(field('选用全局风格',savedStyle),styleImagePicker.root,useStyleImage,savedStyleSummary,savedStylePreview,formalFields);
 const targetSizeHint=el('p');
 source.append(screenshot,sizePolicyField,field('目标宽度（画布像素）',width),field('目标高度（画布像素）',height),functionsField,field('风格控制',styleControl),styleField,field('布局控制',layoutControl),layoutField,controlSummary,targetSizeHint);
 const detailRoot=el('section',null,'visual-detail-target'),detail=createDetailTarget({root:detailRoot,onChange:()=>{if(detail.enabled){styleControl.value='preserve';layoutControl.value='preserve';}showControls();showStep();cache();},onLayer,onDelete:onDeleteSource&&deleteSource});source.append(detailRoot);
 const preservationKeys=['layout','text','values','overlay','artwork','changeArea'],preservationControls={},preservationPanel=el('details',null,'visual-preservation'),preservationSummary=el('p',null,'visual-preservation-summary');preservationPanel.append(el('summary','保留要求与实际变化范围'));
 for(const [k,label]of [['layout','布局'],['text','普通文字'],['values','数值'],['overlay','蒙层'],['artwork','美术'],['changeArea','变化区域']]){const n=area('visual-preserve-'+k,visualPreservationFormDefaults[k]);preservationControls[k]=n;preservationPanel.append(field(label,n));}source.append(preservationPanel,preservationSummary);
 const approval=el('section',null,'visual-approval-step');approval.className='card';const approvalHeading=el('h2','2 · 确认整体视觉稿探索');approval.append(approvalHeading);
 const inputReview=el('p',null,'visual-input-review'),detailReview=el('p',null,'visual-detail-review'),detailExecution=el('p',null,'visual-detail-execution');inputReview.style.whiteSpace='pre-line';approval.append(inputReview,detailReview);
 const detailBranch=el('div'),detailBranchNote=el('p'),forkDetail=button('visual-fork-detail','基于此原图另建独立局部修改',()=>guarded(async target=>{
  const input=ensureSaved(),key=target.projectId+':'+input.digest;
  const prior=visualDetailForkFor(getProject(),target.pageId,input.digest);
  if(!prior&&!detailBranchOperations.has(key))detailBranchOperations.set(key,crypto.randomUUID());
  const result=await api(target.base+'/fork-visual-detail',{operationId:prior?.operationId??detailBranchOperations.get(key),pageId:target.pageId,inputDigest:input.digest});
  if(!current(target))return;
  acceptProject(result.project);
  await onDetailBranch(result.pageId);
 }));
 const detailBranchOperations=new Map();
 detailBranch.append(detailBranchNote,forkDetail);approval.append(detailBranch);
 const scope=area('visual-scope','当前页面的一份整体视觉稿'),budget=input('visual-budget','1','number');budget.min=1;budget.max=20;
 const stop=area('visual-stop','取得一份返回后停止；失败或未知停止核对');
 const approve=button('visual-approve','确认视觉稿范围与预算',approveInput),summary=el('p',null,'visual-budget-summary');approve.className='primary';
 const scopeLabel=field('本次探索范围',scope),budgetLabel=el('label'),budgetText=el('span'),stopLabel=field('停止条件',stop),confirmationNote=el('p','点击确认即记录本次用户操作、范围、预算与停止条件。'),batchStopNote=el('p',batchVisualStopCondition),budgetNote=el('p','视觉稿预算独立记录。组件清单与制作调用额度在后续页面另行确认。');
 budgetLabel.append(budgetText,budget);approval.append(scopeLabel,budgetLabel,stopLabel,confirmationNote,batchStopNote,approve,summary,budgetNote);
 const execution=el('section',null,'visual-execution-step'),executionTitle=el('h2'),resultHint=el('p',null,'visual-result-hint');
 execution.className='card';resultHint.setAttribute('role','status');resultHint.hidden=true;execution.append(executionTitle,resultHint);
 const submit=button('visual-submit','提交 Codex 生成整体视觉稿',()=>send(false));submit.className='primary';
 const preflight=el('section',null,'visual-preflight'),preflightStatus=el('p'),preflightChecks=el('ul');
 preflightStatus.setAttribute('role','status');preflightStatus.setAttribute('aria-live','polite');
 const openBinding=button('visual-preflight-binding','前往项目与聊天',()=>{
  if(!bindingNeeded||!current(bindingNeeded.target)||busy)return;
  cache();
  return onBinding?.(bindingNeeded.wait,bindingNeeded.returnFocus,clearPreflight);
 });
 let handoffReview;
 const confirmHandoff=button('visual-handoff-start','确认并开始制作',()=>{if(handoffReview)return send(handoffReview.isRevision,handoffReview);});
 preflight.append(preflightStatus,preflightChecks,openBinding,confirmHandoff);
 preflight.hidden=openBinding.hidden=confirmHandoff.hidden=true;
 let bindingNeeded=null,preflightActions=null,quickPreflightBlocked=false;
 const gallery=el('div',null,'visual-candidates');gallery.className='reference-grid';
 const choice=options('visual-choice',[['','请选择视觉稿版本']]),selection=el('p',null,'visual-selection');
 const restore=button('visual-restore-input','恢复所选版本的输入',restoreInput);
 const select=button('visual-select','确认所选视觉稿作为视觉依据',selectCandidate);
 const reviewPanel=el('section',null,'visual-preservation-review'),reviewControls={},reviewSummary=el('p',null,'visual-review-preservation-summary'),reviewStatus=el('p',null,'visual-preservation-review-status');reviewPanel.append(el('h3','独立实际对照保留要求'),reviewSummary);
 reviewPanel.append(el('p','按游戏内实际显示尺寸核对图标辨识度、光效层级和材质一致性，在「美术的实际观察」中记录问题的具体位置和原因。细节修订时仅在指定目标或圈选区域核对这些项目。','visual-review-finish'));
 for(const [k,label]of [['layout','布局'],['text','普通文字'],['values','数值'],['overlay','蒙层'],['artwork','美术'],['changeArea','变化区域']]){const status=options('visual-review-'+k,[['uncertain','待核对'],['pass','通过'],['failed','未通过']]),evidence=area('visual-review-evidence-'+k);reviewControls[k]={status,evidence};reviewPanel.append(field(label,status),field(label+'的实际观察',evidence));}
 const compose=button('visual-compose','按冻结矩形组合原图与候选',()=>guarded(async target=>{const snapshot=await api(target.base+'/prepare-visual-composition',{candidateId:choice.value});const png=await renderPagePreview(snapshot);const p=await api(target.base+'/finish-visual-composition',{candidateId:choice.value,inputDigest:snapshot.inputDigest,snapshotDigest:snapshot.snapshotDigest,png});if(!current(target))return;acceptProject(p);candidateKey=null;render(p);message('实际组合已保存，外围使用原图。请查看组合图并逐项审核；原始返回独立保留。');}));
 const recordReview=button('visual-record-review','保存实际对照结果',()=>guarded(async target=>{const c=candidateState(getProject(),pageId).candidates.find(c=>c.id===choice.value);if(!c)throw new Error('请选择待审核候选');const p=await api(target.base+'/review-visual',{candidateId:c.id,inputDigest:c.inputDigest,candidateSha256:c.effective?.sha256??c.sha256,actor:'user',reviewer:'用户独立实际对照',observationMethod:'actual-image-comparison',items:Object.fromEntries(preservationKeys.map(k=>[k,{status:reviewControls[k].status.value,evidence:reviewControls[k].evidence.value.trim()}]))});if(!current(target))return;acceptProject(p);render(p);message('实际保留审核已保存；未通过或待核对项须返回修改，不能采用。');}));reviewPanel.append(compose,recordReview,reviewStatus);
 const revisionPicker=createImagePicker({id:'visual-revision-source',label:'修订依据的原始版本',placeholder:'请选择修订依据版本',onChange:value=>{
  if(legacyRevisionTools.hidden){choice.value=value;renderReview();}
  cache();
 },onDelete:onDeleteSource&&deleteSource});
 const revisionSource=revisionPicker.trigger,revision=area('visual-revision'),sameScope=input('visual-same-scope','','checkbox'),revise=button('visual-revise','按修订意见生成新版本',()=>send(true));revision.maxLength=4000;revision.placeholder='选择原版本后填写具体修订意见；需要剩余预算';
 const availability=el('p',null,'visual-execution-availability');
 const originalActions=el('section',null,'visual-original-actions'),originalStatus=el('p',null,'visual-original-status');
 originalStatus.setAttribute('role','status');
 const originalCheckFeedback=el('p',null,'visual-original-check-feedback');
 originalCheckFeedback.setAttribute('role','status');
 const originalDetails=el('details',null,'visual-original-details'),originalId=el('p');
 originalDetails.append(el('summary','原请求编号'),originalId);originalDetails.hidden=true;
 const originalCheck=button('visual-original-check','核对原请求',checkOriginal);
 const originalContinue=button('visual-original-continue','继续本次生图',()=>recoverOriginal(async(target,original)=>{
  if(!verifiedPreflightMatches(original))return;
  const {draftId,revision}=original.recheckPreflight;
  verifiedPreflight=null;updateAvailability();
  let result;
  try{result=await recoveryApi(target.base+'/pending-drafts/'+encodeURIComponent(draftId)+'/submit',
   {confirmed:true,revision,continueVerifiedPreflight:true});}
  catch(error){
   if(current(target)){
    const latest=await readOriginal(target,original.requestId).catch(()=>undefined);
    if(current(target)&&latest){acceptOriginal(latest);updateAvailability();}
   }
   throw error.preflight?new Error(preflightBlockedMessage(error)):error;
  }
  if(!current(target))return;
  if(result.error&&result.notDispatched)throw new Error(result.error);
  active=original.requestId;await poll(true);
 }));
 originalContinue.className='primary';originalContinue.hidden=true;
 const originalRetry=button('visual-original-retry','重新检查并继续生图',()=>recoverOriginal(async(target,original)=>{
  const retry=original.continueCheck;if(!retry)return;
  await recoveryApi(target.base+'/pending-drafts/'+encodeURIComponent(retry.draftId)+'/retry-preflight',{confirmed:true,diagnosticId:retry.diagnosticId});
  if(current(target))await poll(true);
 }));
 originalRetry.className='primary';
 const retryGeneration=button('visual-original-regenerate','重新生图',()=>recoverOriginal(async(target,original)=>{
  const {inputDigest}=await endVisualWait(target,original);
  if(current(target))await generateOne({savedInputDigest:inputDigest});
 }));
 retryGeneration.className='primary';
 async function endVisualWait(target,original){
  const result=await recoveryApi(target.base+'/visual-end-unstarted',{confirmed:true,pageId:target.pageId,requestId:original.requestId});
  if(current(target))await poll(true);
  return result;
 }
 const originalResume=button('visual-original-resume','继续已保存草稿',()=>recoverOriginal(async(target,original)=>{
  const checked=await readOriginal(target,original.requestId);
  if(!current(target))return;
  const draft=checked?.readyDraft;
  if(!draft||draft.id!==original.readyDraft?.id){
   acceptOriginal(checked);originalCheckFeedback.textContent='当前草稿或请求状态已变化，请查看核对结果。';updateAvailability();return;
  }
  const recordKey=key()+'-unverified-requests';
  let ids=[];try{const value=JSON.parse(localStorage.getItem(recordKey)||'[]');if(Array.isArray(value))ids=value;}catch{}
  localStorage.setItem(recordKey,JSON.stringify([...new Set([...ids,original.requestId])]));
  localStorage.setItem(key()+'-resumed-draft',JSON.stringify(draft));
  resumedDraft=draft;
  acceptOriginal({requestId:draft.requestId,state:'not_dispatched',blocking:false,
   message:`已切回尚未发送的草稿。请点击上方「${quickFlow()?'继续生图':'提交 Codex 生成整体视觉稿'}」。`});
  updateAvailability();if(!submit.disabled)submit.focus();
 }));
 const originalSave=button('visual-original-save','恢复保存原视觉稿',()=>recoverOriginal(async(target,original)=>{
  await recoveryApi(target.base+'/recover-task-return',{stage:'visual',requestId:original.requestId});
  if(current(target))await poll(true);
 }));
 const originalOpen=button('visual-original-open','打开原聊天',()=>recoverOriginal(async(target,original)=>{
  if(!original.openOperationId)original.openOperationId=crypto.randomUUID();
  const result=await recoveryApi(target.base+'/conversations/open',{role:'planning',expectedThreadId:original.targetThreadId,
   operationId:original.openOperationId,viaDesktopLink:true});
  if(current(target))originalCheckFeedback.textContent=result.operation?.delivery?.status==='accepted'?
   '已请 Codex 打开聊天。若窗口没有切换，可在 Codex 中直接选择该工程主聊天。':result.operation?.message??'尚未确认聊天已打开。';
 }));
 originalActions.hidden=true;originalActions.append(originalStatus,retryGeneration,originalRetry,originalCheck,originalContinue,originalResume,originalSave,originalOpen,originalCheckFeedback,originalDetails);
 const versionTools=el('div',null,'visual-version-tools');
 const legacyRevisionTools=el('div');
 legacyRevisionTools.append(field('视觉稿修订意见',revision),field('修订保留已批准的功能、尺寸和范围；范围变化时先更新需求并重新确认',sameScope),revise);
 versionTools.append(detailExecution,availability,field('查看与选择版本',choice),restore,reviewPanel,select,selection,revisionPicker.root,legacyRevisionTools);
 const reviseImage=button('visual-revise-image','修订这张图',()=>openCandidateRevision(resultCandidate(candidateState(getProject(),pageId))));
 reviseImage.className='primary';
 const revisionStep=el('section',null,'visual-revision-step');revisionStep.className='card';revisionStep.hidden=true;
 const revisionBasis=el('p',null,'visual-revision-basis'),revisionPreview=el('img',null,'visual-revision-preview');
 revisionPreview.style.maxWidth='100%';revisionPreview.style.maxHeight='360px';revisionPreview.alt='本次修订底图';
 const revisionRequirements=area('visual-revision-requirements');revisionRequirements.maxLength=4000;
 revisionRequirements.placeholder='例如：将领取按钮改成木质，保留原文字与位置。';
 const adoptReview=button('visual-adopt-review','采用审核意见',()=>{
  const suggestion=visualRevisionParts('',[],revisionBase()?.canvasReview).revision.split('\n').slice(1).join('\n');
  if(suggestion&&!revisionRequirements.value.includes(suggestion))
   revisionRequirements.value=[revisionRequirements.value.trim(),suggestion].filter(Boolean).join('\n\n');
  cache();revisionRequirements.focus();
 });
 const revisionBack=button('visual-revision-back','返回生图结果',()=>goTo('execution',reviseImage));
 const submitRevision=button('visual-submit-revision','生成修订版',submitCandidateRevision);submitRevision.className='primary';
 const revisionBudget=makeCallLimit('visual-revision-budget');
 function setImageCallLimit(value){quickBudget.value=revisionBudget.value=value;}
 const revisionArea=el('div');
 revisionStep.append(el('h2','修订这张图'),revisionBasis,revisionPreview,field('本次修改要求',revisionRequirements),adoptReview,revisionArea);
 const editRequirements=button('visual-edit-requirements','返回修改需求',()=>{
  if(!(originalRequest?.closeUnstarted||originalRequest?.stopCheck)||focusTask){
   returnToGenerationOrRevision();return;
  }
  return recoverOriginal(async(target,original)=>{
   if(original.stopCheck){
    await recoveryApi(target.base+'/pending-drafts/'+encodeURIComponent(original.stopCheck.draftId)+'/stop-visual-preflight',
     {confirmed:true,requestId:original.stopCheck.requestId??original.requestId});
    if(current(target))await poll(true);
   }else await endVisualWait(target,original);
   if(current(target))returnToGenerationOrRevision();
  });
 });
 const compareVersions=button('visual-compare-versions','比较版本',()=>{advancedFlow=true;goTo('execution',choice);});
 const saveAsStyle=button('visual-save-as-style','保存为风格',()=>{
  const candidate=styleResultCandidate(candidateState(getProject(),pageId));
  if(candidate)return onSaveAsStyle?.(candidate.id,saveAsStyle);
 });
 const viewProgress=button('visual-view-progress','查看生图结果',()=>goTo('execution',executionTitle));
 const enterStepped=button('visual-enter-stepped','切换到分步生图',()=>{advancedFlow=true;goTo('input',requirements);});
 const returnQuick=button('visual-return-quick','返回一键生图',()=>{advancedFlow=false;goTo('input',requirements);});
 executionTitle.tabIndex=-1;
 const canvasReviewPanel=el('section',null,'visual-canvas-review'),canvasReviewHeading=el('h3'),canvasReviewItems=el('ul'),canvasReviewImage=el('a','查看本次原图');
 canvasReviewImage.target='_blank';canvasReviewImage.rel='noopener';canvasReviewPanel.hidden=true;
 canvasReviewPanel.append(canvasReviewHeading,canvasReviewItems,canvasReviewImage);
 execution.append(preflight,submit,originalActions,canvasReviewPanel,saveAsStyle,reviseImage,editRequirements,compareVersions,...(previewRoot?[]:[gallery]),versionTools);
 let styleKey=null;
 const history=el('details');history.className='card';history.append(el('summary','请求与实际调用记录'));const historyList=el('div');history.append(historyList);
 const steps=el('nav',null,'visual-steps');steps.className='visual-steps';steps.setAttribute('aria-label','视觉稿步骤');
 let visibleStep='input',advancedFlow=false;const stepNodes={input:source,approval,execution},stepButtons={};
 for(const [id,label] of [['input','1 · 页面需求'],['approval','2 · 范围与预算'],['execution','3 · 结果与版本']]){const b=button('visual-step-'+id,label,()=>{visibleStep=id;showStep();});stepButtons[id]=b;steps.append(b);}
 const registeredModes=new Map();
 function registerCreationMode(mode){if(!mode?.id||!mode.label||typeof mode.save!=='function')throw new Error('创作模式需要标识、名称和明确保存动作');registeredModes.set(mode.id,mode);const o=el('option',mode.label);o.value=mode.id;creationMode.append(o);}
 function showMode(){const formal=creationMode.value.startsWith('style-'),custom=registeredModes.get(creationMode.value);formalFields.hidden=!formal;ordinaryContent.parentElement.hidden=artworkContent.parentElement.hidden=creationMode.value!=='style-restyle';savedStyle.parentElement.hidden=formal;savedStyleSummary.hidden=savedStylePreview.hidden=false;detailRoot.hidden=formal||!!custom;modeField.hidden=!!settingsSession||!!focusTask;creationMode.disabled=batchResult();save.textContent=formal?'保存需求并建立独立新页面':custom?.saveLabel??'保存创作需求';modeSummary.textContent=formal?'结果属于独立新页面，保留原页面、原图及正式风格；创建后从组件分析与组件制作入口逐项核对和执行。':custom?.description??'结果为当前界面的整体视觉稿候选；已保存风格仅提供视觉方向，正式风格另有组件与布局审核。';if(formal){visibleStep='input';sourceMode.value=entryMode=creationMode.value==='style-restyle'?'screenshot':'text';}sourceMode.disabled=formal||!!settingsSession||!!custom||batchResult();for(const option of sourceMode.children)if(option.value==='layered')option.hidden=!custom;sourceMode.value=custom?'layered':entryMode;showScreenshot();if(formal)renderFormalPreview();width.disabled=height.disabled=!!custom||!!settingsSession?.dimensionPolicy&&sizePolicy.value==='source';functions.readOnly=!!custom;layoutControl.disabled=!!custom||detail.enabled;if(custom&&!custom.showExecution?.()&&previewRoot)previewRoot.hidden=true;if(custom){width.value=String(getPage().width);height.value=String(getPage().height);styleControl.disabled=false;layoutControl.value=custom.layout??'change';layoutField.hidden=layoutControl.value==='preserve';const content=custom.content?.();if(content!==undefined)functions.value=content;}for(const mode of registeredModes.values())mode.configure?.({active:mode===custom,root,settings:readSettings()});budget.max=String(custom?.maxBudget?.()??20);approvalHeading.textContent=custom?.budgetHeading??'2 · 确认整体视觉稿探索';budgetNote.textContent=custom?.budgetNote??'视觉稿预算独立记录。组件清单与制作调用额度在后续页面另行确认。';showModeFeedback();const saveTarget=custom?.saveContainer?.()??source;if(save.parentElement!==saveTarget){if(save.parentElement)save.remove();saveTarget.append(save);}}
 let visualDraft;
 creationMode.onchange=async()=>{
  if(creationMode.value!=='visual-draft'){
   visualDraft??={entryMode,functions:functions.value,width:width.value,height:height.value,layout:layoutControl.value};
  }else if(visualDraft){
   entryMode=visualDraft.entryMode;
   functions.value=visualDraft.functions;width.value=visualDraft.width;height.value=visualDraft.height;
   layoutControl.value=visualDraft.layout;visualDraft=null;
  }
  visibleStep='input';
  showMode();showControls();showDimensions();renderSavedPreview();showStep();cache();await poll();
 };
 const canUseQuickFlow=()=>creationMode.value==='visual-draft'&&!settingsSession&&!focusTask&&!resultContext&&!detail.enabled;
 const quickFlow=()=>canUseQuickFlow()&&!advancedFlow;
 function goTo(step,focus){visibleStep=step;showStep();cache();focus?.focus();}
 function showStep(){
  if(focusTask)visibleStep='execution';
  showMode();
  const quick=quickFlow();
  if(quick&&visibleStep==='approval')visibleStep='input';
  if(visibleStep!=='input'){sourcePicker.close();detail.close();referenceEditor.close();}
  if(visibleStep!=='input')styleImagePicker.close();
  if(visibleStep!=='revision'){revisionReferences.close();for(const picker of revisionAutoPickers)picker.close();}
  if(visibleStep!=='execution'||quick)revisionPicker.close();
  for(const [id,node] of Object.entries(stepNodes)){
   node.hidden=settingsSession?id==='execution':id!==visibleStep;
   stepButtons[id].setAttribute('aria-current',String(id===visibleStep));
  }
  revisionStep.hidden=visibleStep!=='revision';
  if(layoutPlanning)layoutPlanning.hidden=!revisionStep.hidden;
  steps.hidden=history.hidden=quick||!!settingsSession||!revisionStep.hidden;
  enterStepped.hidden=!quick;
  returnQuick.hidden=!revisionStep.hidden||!advancedFlow||!canUseQuickFlow();
  sourceTitle.textContent=quick?'图片与创作要求':'1 · 图片与创作要求';
  executionTitle.textContent=quick?'生图结果':'3 · 提交与查看视觉稿';
  versionTools.hidden=!!quick;
  if(previewRoot)previewRoot.hidden=!revisionStep.hidden||quick||!candidateState(getProject(),pageId).candidates.length;
  else gallery.hidden=quick;
  save.hidden=quick||!!settingsSession;
  approve.hidden=inputReview.hidden=summary.hidden=!!settingsSession;
  budgetText.textContent=settingsSession?'每页最多生图次数（含首稿）':'最多实际生图调用次数（含失败或未知调用）';
  stopLabel.hidden=confirmationNote.hidden=!!settingsSession;
  batchStopNote.hidden=!settingsSession;
  settingsApply.hidden=!settingsSession;
  rangeTools.hidden=!revisionStep.hidden||!!settingsSession||!!focusTask||registeredModes.has(creationMode.value)||quick&&visibleStep==='execution';
  if(creationMode.value!=='visual-draft'){
   const custom=registeredModes.get(creationMode.value);
   steps.hidden=true;source.hidden=false;approval.hidden=!custom;approve.hidden=true;execution.hidden=history.hidden=!custom?.showExecution?.();
   if(custom&&!custom.showExecution?.()&&previewRoot)previewRoot.hidden=true;
  }
 }
 const settingsApply=button('visual-settings-apply','应用设置并返回批次',async()=>{if(!settingsSession||settingsApply.disabled)return;const editor=settingsSession,target=freeze(),back=returnTo;settingsApply.disabled=true;try{const settings=readSettings();if(editor.styleImageSelectable){if(styleImageChoice&&!currentStyleImage())throw new Error('请重新预览并选择风格参考图');settings.styleImageChoice=styleImageChoice;}cache();await editor.onSettings(settings);if(!current(target)||settingsSession!==editor)return;localStorage.removeItem(key());editor.applied=true;await back?.();}catch(error){if(current(target))message(error.message+'。设置保留，请核对后重新应用。');}finally{if(current(target))settingsApply.disabled=false;}});
 root.append(heading,status,rangeTools,steps,returnQuick,source,approval,execution,revisionStep,history,settingsApply);
 if(previewRoot)previewRoot.append(gallery);
 let projectId=null,pageId=null,binding=null,busy=false,timer=null,active=null,candidateKey=null,session=0,focusTask=null,focusLocated=false,entryMode='text',sourceKey=null,cachedWorkspace=null,settingsSession=null,returnTo=null,resultContext=null,adviceDraft=null,adviceDraftReferences,adviceDraftRevision;
 let imageChoice='auto',revisionBaseId='',revisionReferenceOverrides={},revisionAutoKey='',revisionAutoPickers=[];
 let originalRequest=null,originalProblem='',originalLoaded=false,checkingOriginal=false,pollSequence=0,resumedDraft=null,verifiedPreflight=null;
 function verifiedPreflightMatches(original){
  const recovery=original?.recheckPreflight;
  return !!(recovery&&verifiedPreflight&&verifiedPreflight.requestId===original.requestId&&
   verifiedPreflight.draftId===recovery.draftId&&verifiedPreflight.revision===recovery.revision);
 }
 const controls={creationMode,pageName,formalStyle,ordinaryContent,artworkContent,savedStyleId:savedStyle,styleControl,layoutControl,textControl,layoutRequirements,structureReferenceId:sourceReference,width,height,functions,visualRequirements:requirements,scope,maxCalls:budget,stopCondition:stop,parentCandidateId:revisionSource,revisionMessage:revision,imageCallLimit:quickBudget};
 for(const [k,n]of Object.entries(preservationControls))controls['preserve_'+k]=n;

 let automaticScope=null;
 const defaults=Object.fromEntries(Object.entries(controls).map(([k,n])=>[k,n.value]));
 const labels={submitting:'正在提交消息',queued:'已排队，尚待实际执行',running:'聊天正在处理',dispatched:'已领取一次实际调用，等待原返回',unknown:'结果待核实，请核对原请求',completed:'已保存返回',failed:'执行失败'};
 const quickNotSubmitted='需求已保存，生图尚未提交。点击「继续生图」开始。';
 const quickResultLabels={submitting:'正在提交生图请求，请稍候。',queued:'生图请求已提交，正在排队。',running:'生图请求已提交，正在处理。',dispatched:'已开始生图，等待图片返回。'};
 const base=()=>`/api/projects/${projectId}`,key=()=>settingsSession?`layerscene-visual-settings-${projectId}-${pageId}-${settingsSession.settingsKey}`:batchResult()?`layerscene-visual-result-${projectId}-${pageId}-${resultContext.range.batchId}-${resultContext.range.reviewId}-${resultContext.range.itemId}`:`layerscene-visual-input-${projectId}-${pageId}`,message=v=>{status.textContent=v;};
 const referenceRoot=el('div');
 async function uploadReference(file,purpose){
  const target=freeze();if(!current(target)||focusTask)return;
  const png=await readEditorPng(file);if(!current(target))return;
  const result=await api(target.base+'/references',{name:file.name,role:purpose==='layout'?'structure':'style',png,includeReferenceId:true});
  if(!current(target))return;
  acceptProject(result.project);return result.referenceId;
 }
 const referenceControls={el,input,area,options,field,button,getProject,base,onChange:()=>cache(),onDelete:onDeleteSource&&deleteSource,onUpload:uploadReference};
 const referenceEditor=initScopedReferences({root:referenceRoot,...referenceControls});
 const revisionReferenceDetails=el('details',null,'visual-revision-references'),revisionReferenceRoot=el('div');
 revisionReferenceDetails.append(el('summary','本次参考图（可选）'),el('p','可上传图片或选择工程已有素材，为本次修订指定用途和范围。'),revisionReferenceRoot);
 const revisionReferences=initScopedReferences({root:revisionReferenceRoot,idPrefix:'visual-revision',explicitSelection:true,...referenceControls});
 const revisionAttachments=el('section',null,'visual-revision-attachments');
 const revisionAttachmentSummary=el('p',null,'visual-revision-attachment-summary'),revisionAutoList=el('div');
 revisionAttachments.append(el('h3','本次发送的图片'),revisionAttachmentSummary,revisionAutoList);
 const revisionDetail=createDetailTarget({root:revisionArea,revision:true,onChange:()=>{
  revisionPreview.hidden=revisionDetail.enabled;cache();
 }});
 revisionRequirements.oninput=cache;
 revisionStep.append(revisionAttachments,revisionReferenceDetails,field('最多生图次数（含本次修订）',revisionBudget),el('p','审核发现明确阻断项时会自动修订，通过后停止。'),submitRevision,revisionBack);
 const advanced=el('details',null,'visual-advanced');advanced.append(el('summary','高级设置'),enterStepped);
 const common=[modeField,modeSummary,sourceMode.parentElement,screenshot,width.parentElement,height.parentElement,functions.parentElement,savedStyle.parentElement,styleImagePicker.root,useStyleImage,styleField,layoutControl.parentElement,field('文字控制',textControl),controlSummary,detailRoot];
 const extra=[savedStyleSummary,savedStylePreview,formalFields,sizePolicyField,targetSizeHint,styleControl.parentElement,layoutField,referenceRoot,preservationPanel,preservationSummary];
 for(const node of [...common,...extra])if(node?.parentElement)node.remove();
 const sourceTitle=el('h2');
 source.replaceChildren(sourceTitle,...common,advanced,quickBudgetField,quickReview,generate,cancelDesign,viewProgress,save);advanced.append(...extra);
 const adviceSection=el('details',null,'visual-advice'),adviceStatus=el('p',null,'visual-advice-status'),adviceResults=el('pre',null,'visual-advice-results');adviceStatus.setAttribute('role','status');adviceStatus.setAttribute('aria-live','polite');
 const adviceRevision=area('visual-advice-revision'),adviceRevisionField=field('修改要求',adviceRevision);
 adviceRevision.placeholder='例如：保留标题位置，把领取按钮移到左下角。';
 adviceRevision.oninput=cache;
 function adviceRequests(p){return (p.suitePlanning?.requests??[]).filter(r=>r.context.phase==='design-advice'&&r.context.pageId===pageId);}
 function availableAdvice(requests){return requests.findLast(r=>r.status==='completed'&&r.application?.advice&&
  (adviceDraft===null||r.context.instructions===adviceDraft.trim()||r.requestId===adviceDraftRevision?.parentRequestId));}
 function adviceInput(){
  if(adviceDraft!==null&&requirements.value===adviceDraft)return {instructions:adviceDraft.trim(),...adviceDraftReferences};
  const references=referenceEditor.value();
  const instructions=[requirements.value.trim(),functions.value.trim(),layoutRequirements.value.trim()].filter(Boolean).join('\n');
  return {instructions,...references};
 }
 async function submitAdvice(target,revision){
  if(referenceEditor.uploading)throw new Error('请等待参考图上传完成');
  const input=adviceInput();
  if(!input.instructions&&!input.referenceBindings?.length&&!revision)throw new Error('请先填写页面内容或设计要求');
  if(input.instructions.length>requirements.maxLength)throw new Error(`请将设计要求精简到 ${requirements.maxLength} 字以内再获取建议`);
  const value=await api(target.base+'/suite-request',{phase:'design-advice',pageId:target.pageId,...input,...(revision?{adviceRevision:revision}:{})});
  if(!current(target))return;acceptProject(value.project);renderAdvice(value.project);
 }
 const adviceSubmit=button('visual-request-advice','获取设计建议（零图片）',()=>guarded(target=>submitAdvice(target)));
 const adviceRevise=button('visual-revise-advice','生成修订建议',()=>guarded(target=>{
  const prior=availableAdvice(adviceRequests(getProject())),instructions=adviceRevision.value.trim();
  if(!prior||!instructions)throw new Error('请填写要调整的内容');
  return submitAdvice(target,{parentRequestId:prior.requestId,instructions});
 }));
 const adviceCheck=button('visual-advice-check','核对原建议请求',()=>poll(true));
 const adviceApply=button('visual-apply-advice','采用建议',()=>{
  if(adviceApply.hidden||adviceApply.disabled||adviceSection.hidden||!current(freeze()))return;
  const advice=adviceResults.textContent.trim(),original=requirements.value;
  if(!original.includes(advice))requirements.value=original?`${original}\n\n${advice}`:advice;
  goTo('input',requirements);
  const end=requirements.value.length;
  requirements.setSelectionRange?.(end,end);
  if(end>requirements.maxLength)message(`建议已追加，请将创作或修改要求精简到 ${requirements.maxLength} 字以内再生图。`);
 });
 adviceCheck.hidden=adviceApply.hidden=adviceRevisionField.hidden=adviceRevise.hidden=true;
 adviceSection.append(el('summary','设计建议（可选）'),el('p','查看已选参考原图，按每张图的用途和适用范围给出文字建议。'),adviceSubmit,adviceStatus,adviceCheck,adviceResults,adviceRevisionField,adviceRevise,adviceApply);advanced.append(adviceSection);
 function renderAdvice(p){
  adviceSection.hidden=!!settingsSession||!!focusTask||creationMode.value!=='visual-draft';
  const records=adviceRequests(p),result=availableAdvice(records);
  const request=records.findLast(r=>adviceDraft===null||r.context.instructions===adviceDraft.trim());
  const waiting=request&&!['completed','failed','closed'].includes(request.status);
  const input=waiting?adviceInput():null;
  const sameInput=waiting&&request.context.instructions===input.instructions&&
   JSON.stringify((request.context.referenceBindings??[]).map(({reference,...binding})=>binding))===JSON.stringify(input.referenceBindings??[])&&
   JSON.stringify(request.context.referenceResolutions??[])===JSON.stringify(input.referenceResolutions??[]);
  adviceSubmit.hidden=!!result;
  adviceSubmit.disabled=busy||!!sameInput;
  adviceCheck.hidden=!waiting;
  adviceStatus.textContent=request?(request.application?.message??request.error??labels[request.status]??'原请求已保存，等待处理'):adviceDraft!==null?'零图片设计建议草稿已恢复；请单独开始原操作，图片调用上限为 0。':'';
  if(waiting&&result)adviceStatus.textContent+=' 下方显示上一版建议。';
  adviceResults.textContent=result?.application.advice??'';
  adviceApply.hidden=adviceRevisionField.hidden=adviceRevise.hidden=!result||!!batchResult();
  adviceRevise.disabled=busy||!!waiting||!adviceRevision.value.trim();
  adviceApply.disabled=busy||!!waiting;
 }
 const freeze=()=>({session,projectId,pageId,base:base()}),current=t=>t.session===session&&t.projectId===getProject()?.id&&t.pageId===getPage()?.id&&!root.hidden;
 function cache(){if(!projectId||focusTask||settingsSession?.applied)return;try{localStorage.setItem(key(),JSON.stringify({...Object.fromEntries(Object.entries(controls).map(([k,n])=>[k,n.value])),...referenceEditor.value(),workspace:{entryMode,visualDraft,visibleStep,advancedFlow,sizePolicy:sizePolicy.value,detailTarget:detail.draft(),choice:choice.value,sameScope:sameScope.checked,adviceRevision:adviceRevision.value,imageChoice,styleImageChoice,...(revisionBaseId?{revision:{baseId:revisionBaseId,requirements:revisionRequirements.value,detail:revisionDetail.draft(),referenceOverrides:revisionReferenceOverrides,...revisionReferences.value()}}:{})}}));}catch{}if(getProject()?.id===projectId&&getPage()?.id===pageId)updateAvailability();}
 function usesCurrentCanvas(){return !settingsSession&&!focusTask&&!resultContext&&creationMode.value==='visual-draft'&&getPage().instances.length>0;}
 function showDimensions(){
  const current=usesCurrentCanvas();
  sizePolicyField.hidden=!settingsSession?.dimensionPolicy;
  if(current){width.value=String(getPage().width);height.value=String(getPage().height);}
  targetSizeHint.textContent=current?'生图沿用当前画布尺寸。可在画布上方点击「调整画布尺寸」。':'目标尺寸用于确定设计比例。原始生成图片按返回尺寸保存。';
  width.disabled=height.disabled=current||registeredModes.has(creationMode.value)||!!settingsSession?.dimensionPolicy&&sizePolicy.value==='source';
 }
 sizePolicy.onchange=()=>{showDimensions();cache();};
 const canPickImage=()=>entryMode==='screenshot'&&creationMode.value==='visual-draft'&&!detail.enabled&&!settingsSession&&!resultContext&&!focusTask;
 const referenceFor=p=>p.referencePlanning?.references.find(r=>r.id===sourceReference.value&&!r.deletedAt);
 function automaticImage(p,state,reference){
  const latest=latestCanvasVisual(p,pageId);
  const chosenAt=state.selection?.referenceId===reference?.id?state.selection?.confirmedAt:reference?.source?.createdAt;
  return latest&&(!chosenAt||latest.createdAt>chosenAt)?latest:null;
 }
 function chosenImage(p){
  if(!canPickImage()||imageChoice==='original')return null;
  const state=visualPageState(p,pageId),page=getPage();
  const sourceId=imageChoice!=='auto'?imageChoice:visibleStep!=='input'?state.input?.sourceCandidate?.id:null;
  if(sourceId)return state.candidates.find(c=>c.id===sourceId&&!isVisualCandidateRemoved(p,page,c.id));
  if(visibleStep!=='input'&&state.input)return null;
  return automaticImage(p,state,referenceFor(p));
 }
 function inputValue(){
  if(referenceEditor.uploading)throw new Error('请等待参考图上传完成');
  const detailTarget=creationMode.value==='visual-draft'&&detail.enabled?detail.value():null;
  const candidateId=entryMode==='text'&&quickFlow()&&(layoutControl.value==='preserve'||styleControl.value==='preserve'&&!savedStyle.value)
   ?visualPageState(getProject(),pageId).selection?.candidateId:chosenImage(getProject())?.id;
  const missingSelection=canPickImage()&&!candidateId&&imageChoice!=='auto'&&imageChoice!=='original';
  const structureReferenceId=!candidateId&&!missingSelection&&!detailTarget?.sourceCandidateId&&(entryMode==='screenshot'||detailTarget)?referenceFor(getProject())?.id:'';
  const functionContent=visualFunctionsForSource(functions.value.trim(),structureReferenceId||candidateId,textControl.value)||(candidateId?visualScreenshotFunctions:requirements.value.trim());
  const page=getPage(),size=usesCurrentCanvas()?{width:page.width,height:page.height}:{width:Number(width.value),height:Number(height.value)};
  return {...referenceEditor.value(),preservation:{rules:Object.fromEntries(preservationKeys.map(k=>[k,preservationControls[k].value]))},pageId:page.id,...size,functions:functionContent,visualRequirements:styleControl.value==='preserve'?'':requirements.value.trim(),creationControls:{style:styleControl.value,layout:layoutControl.value,layoutRequirements:layoutControl.value==='preserve'?'':layoutRequirements.value.trim(),...(textControl.value==='change'?{text:'change'}:{}),...(styleControl.value==='preserve'&&requirements.value.trim()?{instructions:requirements.value.trim()}:{})},...(savedStyle.value?{savedStyleId:savedStyle.value}:{}),...(structureReferenceId?{structureReferenceId}:{}),...(candidateId?{sourceCandidateId:candidateId}:{}),...(detailTarget?{detailTarget}:{})};
 }
 function designSummary(input,includeTarget=true){
  const project=getProject(),page=getPage(),controls=input.creationControls;
  const references=new Map((project.referencePlanning?.references??[]).filter(ref=>!ref.deletedAt).map(ref=>[ref.id,ref.name]));
  const source=input.sourceCandidateId?(entryMode==='text'?'文字描述 · 已采用版本 ':'生成版本 ')+visualVersionNumber(visualPageState(project,page.id).candidates,input.sourceCandidateId):
   input.structureReferenceId?references.get(input.structureReferenceId):entryMode==='text'?'文字描述':'请选择图片';
  const style=input.savedStyle??styleCatalog.find(input.savedStyleId);
  const names={style:'风格参考',layout:'结构参考',component:'组件参考',content:'内容参考'};
  const requirements=[...new Set([input.functions,input.visualRequirements,controls?.instructions,controls?.layoutRequirements].filter(Boolean))];
  return [
   ...(includeTarget?[`${project.name} · ${page.name} · ${input.width} × ${input.height}`,
   `来源：${source} · ${entryMode==='screenshot'&&controls?.style==='change'?'换风格 · ':''}${controls?.layout==='preserve'?'保留布局':'修改布局'}`]:[]),
   style?`风格：${style.name} · ${(style.references??[]).map(ref=>ref.name).join('、')}`:controls?.style==='preserve'?'保留原风格':'按本次要求和参考图创作',
   ...(input.referenceBindings??[]).map(ref=>`${names[ref.purpose]}：${ref.reference?.name??references.get(ref.referenceId)??'待选择'}（${ref.scope}）${ref.notes??''}`),
   ...requirements,
  ].join('\n');
 }
 function approvalValue(){return {scope:scope.value,maxCalls:Number(budget.value),stopCondition:stop.value,actor:'user',purpose:'production',authorizationSource:'local-editor-explicit-confirmation',authorizationEvidence:'用户在本地编辑器明确点击确认视觉稿范围与预算，已审阅本次范围、调用上限及停止条件'};}
 function showScreenshot(){
  const candidate=creationMode.value==='visual-draft'&&detail.enabled&&detail.draft().sourceKey.startsWith('candidate:');
  screenshot.hidden=entryMode!=='screenshot'||registeredModes.has(creationMode.value)||candidate;
  functionsField.hidden=entryMode==='screenshot'&&creationMode.value==='visual-draft'&&['',visualScreenshotFunctions,legacyVisualScreenshotFunctions].includes(functions.value.trim());
  const p=getProject(),state=visualPageState(p,pageId),reference=referenceFor(p),current=chosenImage(p);
  const generated=state.candidates.filter(c=>!isVisualCandidateRemoved(p,getPage(),c.id));
  sourcePicker.root.hidden=!canPickImage()||(!reference&&!generated.length&&imageChoice==='auto');
  if(!sourcePicker.root.hidden){
   const automatic=automaticImage(p,state,reference);
   const option=c=>visualImageOption(c,`生成版本 ${visualVersionNumber(state.candidates,c.id)}`);
   const original=reference&&{kind:'reference',id:reference.id,value:'original',name:`${reference.source?.kind==='page-source'?'导入原图':'界面原图'} · ${reference.name}`,url:`${base()}/references/${reference.id}`,width:reference.width,height:reference.height};
   const auto=automatic?option(automatic):original;
   sourcePicker.render([{...auto,kind:null,value:'auto',name:auto?`自动 · ${auto.name}`:'自动 · 等待可用图片'},...(original?[original]:[]),...generated.map(option)],imageChoice,'请重新选择图片');
  }else sourcePicker.close();
  const image=current?.effective??current;
  sourceSummary.textContent=current?`本次使用：生成版本 ${visualVersionNumber(state.candidates,current.id)} · ${image.width} × ${image.height}`:
   canPickImage()&&imageChoice!=='auto'&&imageChoice!=='original'?'所选生成版本已不可用，请重新选择本次使用图片。':
   reference?`当前界面图片：${reference.name} · ${reference.width} × ${reference.height}；在主工作区查看或更换。`:'当前界面尚未绑定图片，请在主工作区选择图片。';
 }
 function visualImageOption(candidate,name){
  const image=candidate.effective??candidate;
  return {id:candidate.id,value:candidate.id,kind:'visual',name,url:`${base()}/visual-images/${candidate.id}?v=${image.sha256}`,width:image.width,height:image.height};
 }
 function ensureSaved({historical=false}={}){const i=visualPageState(getProject(),pageId).input,conflict=visualDetailSourceConflict(i);if(i?.revisionOf&&visibleStep==='execution'&&!resultContext)return i;if(conflict&&!historical)throw new Error(conflict);const v=inputValue(),savedStructure=conflict?undefined:i?.structureReferenceId??undefined;
  const savedValue=k=>{
   if(k==='functions')return visualFunctionsForSource(i.functions,i.structureReferenceId??i.sourceCandidate?.id,i.creationControls?.text);
   if(k==='creationControls')return i.creationControls??{style:'change',layout:i.structureReferenceId?'preserve':'change',layoutRequirements:''};
   if(k==='preservation')return {rules:i.preservation?.rules};
   if(k==='referenceBindings')return (i[k]??[]).map(({reference,...b})=>b);
   if(k==='referenceResolutions')return i[k]??[];
   return i[k];
  };
  if(!i||(i.savedStyle?.projectDefault?'':i.savedStyleId??'')!==savedStyle.value||i.sourceCandidate?.id!==v.sourceCandidateId||savedStructure!==v.structureReferenceId||JSON.stringify(i.detailTarget?{kind:i.detailTarget.kind,description:i.detailTarget.description,...(i.detailTarget.kind==='region'?{region:i.detailTarget.region}:{}),...(i.detailTarget.source.kind==='candidate'?{sourceCandidateId:i.detailTarget.source.id}:{})}:null)!==JSON.stringify(v.detailTarget??null)||Object.keys(v).filter(k=>k!=='detailTarget').some(k=>JSON.stringify(savedValue(k))!==JSON.stringify(v[k])))throw new Error('创作需求存在未保存修改，请先保存后审阅范围与预算');return i;}
 const batchResult=()=>resultContext?.range?.kind==='batch';
 function candidateState(project,id){
  const state=visualPageState(project,id),page=project.pages.find(item=>item.id===id);
  const candidates=state.candidates.filter(c=>!c.skill&&!isVisualCandidateRemoved(project,page,c.id)&&
   (!batchResult()||c.approvalId===resultContext.range.approvalId));
  return {...state,candidates};
 }
 function resultCandidate(state){
  const requestId=active??originalRequest?.requestId;
  return quickFlow()?state.candidates.findLast(item=>item.requestId===requestId)??state.candidates.at(-1):
   state.candidates.find(item=>item.id===choice.value);
 }
 function styleResultCandidate(state){
  const requestId=active??originalRequest?.requestId;
  const candidate=quickFlow()&&requestId?state.candidates.findLast(item=>item.requestId===requestId):resultCandidate(state);
  if(!candidate)return null;
  const context=state.attempts.find(attempt=>attempt.id===candidate.attemptId)?.context;
  return visualStyleSourceReady(candidate,context)?candidate:null;
 }
 function creationInput(state){
  return state.input?.revisionOf?state.attempts.findLast(attempt=>!attempt.context?.input?.revisionOf)?.context?.input:state.input;
 }
 function revisionBase(project=getProject()){
  return visualPageState(project,pageId).candidates.find(item=>item.id===revisionBaseId&&!isVisualCandidateRemoved(project,getPage(),item.id));
 }
 function loadRevisionDraft(draft){
  revisionBaseId=draft?.baseId??'';
  revisionRequirements.value=draft?.requirements??'';
  revisionReferenceOverrides={...draft?.referenceOverrides};
  revisionReferences.load(draft??{});
  revisionDetail.restore(draft?.detail);
  revisionReferenceDetails.open=!!draft?.referenceBindings?.length;
 }
 function openCandidateRevision(candidate,draft){
  if(!candidate)return;
  if(draft||revisionBaseId!==candidate.id)loadRevisionDraft({baseId:candidate.id,...draft});
  renderCandidateRevision();
  message('');goTo('revision',revisionRequirements);
 }
 function returnToGenerationOrRevision(){
  const state=visualPageState(getProject(),pageId),i=state.input;
  if(i?.revisionOf&&!state.candidates.some(candidate=>candidate.inputDigest===i.digest)){
   const candidate=state.candidates.find(candidate=>candidate.id===i.revisionOf);
   if(candidate){openCandidateRevision(candidate,revisionBaseId===candidate.id?undefined:storedRevisionDraft(i));return;}
  }
  const input=state.attempts.findLast(attempt=>!attempt.context?.input?.revisionOf)?.context?.input;
  if(imageChoice==='auto'&&entryMode==='screenshot'&&input){
   imageChoice=input.sourceCandidate?.id??(input.structureReferenceId?'original':'auto');
  }
  message('');goTo('input',requirements);
 }
 function storedRevisionDraft(input){
  return {baseId:input.revisionOf,requirements:input.visualRequirements,
   detail:input.revisionRegion?{kind:'region',region:input.revisionRegion}:null,
   referenceBindings:input.referenceBindings,referenceResolutions:input.referenceResolutions};
 }
 function revisionAttachmentsFor(project=getProject()){
  const manual=revisionReferences.value();
  const automatic=visualRevisionReferencePlan(project,pageId,revisionBaseId,revisionRequirements.value,manual.referenceBindings,revisionReferenceOverrides);
  const bindings=automatic.filter(entry=>entry.reference&&!entry.removed).map(({purpose,scope,reference})=>({referenceId:reference.id,purpose,scope}));
  return {automatic,manual,referenceBindings:[...manual.referenceBindings,...bindings],referenceResolutions:manual.referenceResolutions,
   unresolved:automatic.some(entry=>!entry.reference&&!entry.removed)};
 }
 function renderRevisionAttachments(project,candidate,attachments){
  const references=project.referencePlanning?.references.filter(ref=>!ref.deletedAt)??[];
  const names=new Map(references.map(ref=>[ref.id,ref.name]));
  const labels={...visualRevisionReferenceLabels,component:'局部组件参考'};
  const lines=attachments.referenceBindings.filter(binding=>binding.referenceId).map(binding=>
   `${labels[binding.purpose]}：${names.get(binding.referenceId)??'图片不可用'}（${binding.scope}）`);
  revisionAttachmentSummary.textContent=candidate?
   [`底图：生成版本 ${visualVersionNumber(visualPageState(project,pageId).candidates,candidate.id)}`,...lines].join(' · '):'请返回结果页选择有效底图。';
  const key=JSON.stringify([references.map(ref=>[ref.id,ref.name,ref.width,ref.height]),attachments.automatic]);
  if(key===revisionAutoKey)return;
  revisionAutoKey=key;
  for(const picker of revisionAutoPickers)picker.close();
  revisionAutoPickers=[];
  const items=references.map(ref=>referenceImageOption(ref,base()));
  revisionAutoList.replaceChildren(...attachments.automatic.map(entry=>{
   const {purpose,reference,ambiguous,removed}=entry,label=labels[purpose],row=el('div',null,'visual-revision-auto-'+purpose);
   if(removed){
    row.append(el('p',label+'已移除'),button('visual-revision-restore-auto-'+purpose,'恢复自动选择',()=>{
     delete revisionReferenceOverrides[purpose];cache();
    }));return row;
   }
   const picker=createImagePicker({id:'visual-revision-replace-auto-'+purpose,label:'更换'+label,placeholder:'选择图片',onChange:value=>{
    revisionReferenceOverrides[purpose]=value;cache();
   }});
   picker.render(items,reference?.id??'');
   revisionAutoPickers.push(picker);
   if(!reference)row.append(el('p',ambiguous?'找到多张可能的'+label+'，请选择一张或移除。':'找不到此版本的'+label+'，请选择一张或移除。'));
   row.append(picker.root,button('visual-revision-remove-auto-'+purpose,'移除'+label,()=>{
    revisionReferenceOverrides[purpose]=null;cache();
   }));
   return row;
  }));
 }
 function renderCandidateRevision(){
  const project=getProject(),candidate=revisionBase(project);
  if(candidate){
   const label='生成版本 '+visualVersionNumber(visualPageState(project,pageId).candidates,candidate.id);
   const option=visualImageOption(candidate,label);
   revisionBasis.textContent='修改底图：'+label;
   if(revisionPreview.getAttribute('src')!==option.url)revisionPreview.src=option.url;
   revisionDetail.render([{...option,kind:'candidate',key:'candidate:'+candidate.id,label}]);
  }else{revisionBasis.textContent='底图不可用。可返回结果页选择其他版本，或恢复此版本。';revisionDetail.render([]);}
  revisionPreview.hidden=!candidate||revisionDetail.enabled;
  adoptReview.hidden=!candidate?.canvasReview?.items.some(canvasReviewItemCanRevise);
  revisionReferences.render();
  const attachments=revisionAttachmentsFor(project);
  renderRevisionAttachments(project,candidate,attachments);
  return attachments;
 }
 function canvasReviewCandidate(state){
  const requestId=focusTask?.requestId??active??originalRequest?.requestId;
  const approval=approvalFor(state);
  const candidate=state.candidates.findLast(item=>requestId?item.requestId===requestId:item.approvalId===approval?.id);
  return candidate?.canvasReview?candidate:null;
 }
 function renderCanvasReview(candidate){
  canvasReviewPanel.hidden=!candidate||creationMode.value!=='visual-draft';
  if(canvasReviewPanel.hidden)return;
  const review=candidate.canvasReview;
  const attempt=visualPageState(getProject(),pageId).attempts.find(a=>a.id===candidate.attemptId);
  const items=canvasReviewIssueRows(review,!!(attempt?.context?.input?.revisionOf||attempt?.context?.autoRepairOf));
  canvasReviewHeading.hidden=canvasReviewItems.hidden=!items.length;
  const advice=items.some(item=>item.outcome==='advice');
  canvasReviewHeading.textContent=items.length?({pass:advice?'关键项通过，有优化建议':'逐项核对通过',failed:'逐项核对未通过',uncertain:'逐项核对仍有待核实项'})[review.status]:'';
  const labels={blocking:'阻止入画布',pending:'待核实，暂缓入画布',advice:'优化建议',optional:'可选核对',passed:'通过'};
  canvasReviewItems.replaceChildren(...items.map(item=>el('li',`${labels[item.outcome]} · ${item.label} · ${item.evidence}`)));
  canvasReviewImage.href=`${base()}/visual-original-images/${candidate.id}`;
 }
 function approvalFor(s){if(batchResult())return s.approvals.find(a=>a.id===resultContext.range.approvalId&&a.inputDigest===s.input?.digest);if(resultContext){const candidate=s.candidates.find(c=>c.id===choice.value)??s.candidates.find(c=>c.id===resultContext.candidateId);return s.approvals.find(a=>a.id===candidate?.approvalId&&a.inputDigest===s.input?.digest);}return s.approvals.filter(a=>a.inputDigest===s.input?.digest).at(-1);}
 function showModeFeedback(){const mode=registeredModes.get(creationMode.value),feedback=mode?.feedback?.(),next=typeof mode?.defaultScope==='function'?mode.defaultScope():mode?.defaultScope;if(next&&(scope.value===defaults.scope||scope.value===automaticScope)){scope.value=next;automaticScope=next;}else if(!mode&&scope.value===automaticScope){scope.value=defaults.scope;automaticScope=null;}if(feedback){inputReview.textContent=feedback.input;summary.textContent=feedback.budget;}}
 function updateAvailability(){showModeFeedback();
  renderAdvice(getProject());
  const s=candidateState(getProject(),pageId),a=approvalFor(s),candidate=s.candidates.find(c=>c.id===choice.value),used=a?s.attempts.filter(t=>t.approvalId===a.id&&t.dispatchedAt).length:0,readOnly=focusTask?'原请求仅供查看，请返回正常创作界面。':settingsSession?'请先应用批次设置并返回总览。':'';
  let inputReason='';try{ensureSaved({historical:true});}catch(error){inputReason=error.message;}
  const project=getProject(),savedSource=s.input?.detailTarget?.source,pendingAttempt=visualUnresolvedAttempt(project,pageId);
  const priorFork=visualDetailForkFor(project,pageId,s.input?.digest),existingFork=project.pages.some(page=>page.id===priorFork?.pageId);
  detailBranch.hidden=forkDetail.hidden=!onDetailBranch||!!readOnly||!!resultContext||creationMode.value!=='visual-draft'||(!existingFork&&(!pendingAttempt||!!priorFork))||
   savedSource?.kind!=='candidate'||!matchesVisualDetailSource(s.candidates.find(c=>c.id===savedSource.id),savedSource);
  forkDetail.disabled=busy||!!inputReason||!!visualDetailSourceConflict(s.input);
  forkDetail.textContent=existingFork?'继续此原图的独立局部修改':'基于此原图另建独立局部修改';
  detailBranchNote.textContent=existingFork?'此原图和修改范围已有独立页面，可打开继续。':'原请求仍待核对。可保留原请求和原图，另建局部修改页面并单独审阅新预算。';
  const v=approvalValue(),budgetChanged=a&&!s.input?.revisionOf&&['scope','maxCalls','stopCondition'].some(k=>v[k]!==a[k]);
  const approvalReason=!a?.callAuthorized?'请先确认当前输入的视觉稿范围与预算。':
   visualApprovalStopped(project,a.id)?stoppedProductionApprovalMessage:'';
  const blockedOriginal=active||originalRequest?.blocking;
  const quick=quickFlow();
  const reviewedCandidate=canvasReviewCandidate(s);
  renderCanvasReview(reviewedCandidate);
  saveAsStyle.hidden=!onSaveAsStyle||!!readOnly||creationMode.value!=='visual-draft'||!styleResultCandidate(s);
  saveAsStyle.disabled=busy||!!blockedOriginal;
  const revisable=resultCandidate(s),revisionAvailable=!!revisable&&
   !readOnly&&!resultContext&&creationMode.value==='visual-draft'&&
   !project.stylePages?.creations.some(creation=>creation.pageId===pageId);
  reviseImage.hidden=!revisionAvailable;
  reviseImage.disabled=busy||!!blockedOriginal;
  legacyRevisionTools.hidden=revisionAvailable&&!s.restoredRevision?.revisionMessage;
  if(visibleStep==='revision'){
   const attachments=renderCandidateRevision();
   submitRevision.disabled=busy||!originalLoaded||!!blockedOriginal||!revisionBase(project)||!revisionRequirements.value.trim()||attachments.unresolved;
  }
  renderStyleImagePicker();
  const directStyleImage=!styleImagePicker.root.hidden&&!!styleImageChoice;
  generate.hidden=!quick||directStyleImage;
  quickBudgetField.hidden=quickReview.hidden=cancelDesign.hidden=!quick||directStyleImage;
  cancelDesign.disabled=busy;
  if(!quickReview.hidden&&visibleStep==='input'){
   try{quickReview.textContent=designSummary(inputValue())+'\n'+`本次 1 张，含首稿和自动修订，合计最多 ${quickBudget.value||'待填写'} 次。${automaticStop}`;}
   catch(error){quickReview.textContent=error.message;}
  }
  useStyleImage.hidden=!directStyleImage||!!settingsSession;
  const alreadyPlaced=getPage().instances.some(layer=>layer.versionId===styleImageChoice?.operationId);
  const usedOperation=getProject().versions.some(version=>version.id===styleImageChoice?.operationId);
  useStyleImage.disabled=busy||!currentStyleImage()||usedOperation;
  useStyleImage.textContent=alreadyPlaced?'已放入画布':usedOperation?'重新选择后放入':'直接放入画布';
  save.hidden=!!settingsSession||quick||directStyleImage;
  generate.disabled=busy||!originalLoaded||!!blockedOriginal;
  viewProgress.hidden=!quick||!(originalRequest||originalProblem||active||s.requests.length||s.candidates.length);
  viewProgress.textContent=blockedOriginal?'查看生图进度':'查看生图结果';
  compareVersions.hidden=!quick||!s.candidates.length;
  submit.hidden=!!originalRequest?.recheckPreflight||quick&&(quickPreflightBlocked||!!blockedOriginal||!a||used>=a.maxCalls||['completed','preflight_failed'].includes(originalRequest?.state));
  submit.textContent=quick?'继续生图':'提交 Codex 生成整体视觉稿';
  const submitReason=readOnly||(blockedOriginal?'原请求正在处理或需要核对，请查看下方状态。':visualDetailSourceConflict(s.input)||(!s.input?'请先保存创作需求。':approvalReason||(used>=a.maxCalls?(resultContext?'当前候选原批准的视觉稿预算已用尽，请返回正常创作入口另行审阅范围与预算。':'当前批准的视觉稿预算已用尽，请重新审阅范围与预算。'):inputReason||budgetChanged?'需求或批准范围已有修改，请保存并重新审阅确认。':!originalLoaded?'正在核对提交条件。':'')));
  const candidateReason=!s.candidates.length?'当前没有已保存候选，请先明确提交并等待结果。':!candidate?'请选择本界面的已保存候选。':'';
  const batchCandidateReason=batchResult()&&candidate?.approvalId!==resultContext.range.approvalId?'候选不属于本批次原批准，请选择本图范围内的版本。':'';
  const selectReason=readOnly||candidateReason||batchCandidateReason||inputReason||(candidate?.inputDigest!==s.input?.digest?'请先恢复所选候选的原始输入，再核对选用。':'');
  const restoreReason=readOnly||candidateReason;
  const reviseReason=submitReason||candidateReason||batchCandidateReason||(isVisualCandidateRemoved(project,getPage(),revisionSource.value)?'修订依据已删除，请选择其他版本或恢复原版本。':!revisionSource.value?'请选择修订依据版本。':!revision.value.trim()?'请填写本次修订意见。':!sameScope.checked?'请核对修订仍在原批准范围内。':'');
  for(const [node,reason]of [[submit,submitReason],[select,selectReason],[restore,restoreReason],[revise,reviseReason]]){node.disabled=busy||!!reason;node.title=reason;node.setAttribute('aria-describedby',availability.id);}
  if(batchResult()){save.disabled=approve.disabled=true;save.title=approve.title='当前为批次冻结范围，请返回总览编辑设置并重新审阅。';}
  availability.textContent=blockedOriginal?'':(submitReason||'需求和预算已确认。')+(s.candidates.length?'':' 当前没有已保存的候选。');
  resultHint.hidden=!quick||!preflight.hidden||!!(originalRequest||originalProblem);
  if(!resultHint.hidden){
   const latest=a&&s.candidates.findLast(c=>c.approvalId===a.id);
   const lastAttempt=a&&s.attempts.findLast(attempt=>attempt.approvalId===a.id);
   const hint=!originalLoaded?'正在核对生图状态，请稍候。':
    busy?'正在准备提交生图，请稍候。':
    latest?.canvasPlacement?'图片已作为新图层放入当前画布。':
    latest?'图片已返回，点击「比较版本」查看。':
    ['failed','result-rejected','closed'].includes(lastAttempt?.status)?'本次生图已结束。需求已保存，可返回修改需求。':
    !submitReason?quickNotSubmitted:
    '生图尚未提交，返回核对需求后即可开始。';
   if(resultHint.textContent!==hint)resultHint.textContent=hint;
  }
  originalActions.hidden=creationMode.value!=='visual-draft'||quick&&!preflight.hidden||!(originalRequest||originalProblem||originalCheckFeedback.textContent);
  const canEndWaiting=originalRequest?.closeUnstarted&&!focusTask;
  retryGeneration.hidden=!canEndWaiting||!quick||!originalRequest.retryUnstarted;
  editRequirements.hidden=!quick&&!revisionAvailable;
  editRequirements.textContent=canEndWaiting?'结束等待并修改需求':originalRequest?.stopCheck&&!focusTask?'结束检查并修改需求':
   s.input?.revisionOf&&!s.candidates.some(candidate=>candidate.inputDigest===s.input.digest)?'返回修改要求':revisionAvailable?'重新生成':'返回修改需求';
  const canRecheck=!focusTask&&!batchResult()&&!!originalRequest?.recheckPreflight;
  originalCheck.hidden=canEndWaiting||!(canRecheck||blockedOriginal||originalProblem)||originalRequest?.state==='checking_host'&&!originalProblem;
  originalCheck.textContent=canRecheck?'核对原检查':'核对原请求';
  originalContinue.hidden=!canRecheck||!verifiedPreflightMatches(originalRequest);
  originalRetry.hidden=!originalRequest?.continueCheck||!!focusTask;
  originalResume.hidden=!conversations||!originalRequest?.readyDraft||!!focusTask||batchResult();
  originalSave.hidden=originalRequest?.state!=='save_failed'||!!focusTask;
  originalOpen.hidden=canEndWaiting||!originalRequest?.targetThreadId||
   originalRequest.state!=='unknown'&&!originalRequest.hostCheckDelayed&&!originalRequest.hostCheckApprovalDenied&&!originalRequest.repairBlocked;
  originalDetails.hidden=!originalRequest?.requestId||!['unknown','failed','preflight_failed','save_failed'].includes(originalRequest.state);
  if(!originalDetails.hidden)originalId.textContent=originalRequest.requestId;
  if(!originalActions.hidden){
   const unsent=quick&&originalRequest?.state==='not_dispatched'&&!resumedDraft?quickNotSubmitted:'';
   const requestState=originalRequest?.state,progress=quick&&quickResultLabels[requestState];
   const attempt=s.attempts.find(attempt=>attempt.requestId===originalRequest?.requestId);
   const checksBeforePlacement=attempt?!!attempt.context?.canvasReview:a?.canvasLayer&&requiresCanvasRestyleReview(s.input);
   const progressTail=progress&&requestState!=='submitting'?(checksBeforePlacement?'关键项核对通过后会自动放入画布。':'图片返回后会自动放入画布。'):'';
   const text=originalProblem||unsent||originalRequest?.message||(progress&&progress+progressTail)||labels[requestState];
   if(text&&originalStatus.dataset.message!==text){originalStatus.dataset.message=text;originalStatus.textContent=text;}
  }
 }
 async function guarded(fn){if(busy)return;if(focusTask){message('正在只读查看原请求，请返回画布后从正常创作入口继续。');return;}const target=freeze(),origin=document.activeElement,mode=creationMode.value,restoreFocus=origin===save;let moved=false;const track=event=>{if(event.target!==origin&&event.target!==document.body)moved=true;};document.addEventListener('focusin',track,true);busy=true;for(const n of [save,approve,submit,revise,restore,select])n.disabled=true;try{cache();await fn(target);}catch(error){if(current(target))message(`${error.message}。输入保留，可继续修订或返回画布。`);}finally{document.removeEventListener('focusin',track,true);if(target.session===session){busy=false;save.disabled=approve.disabled=false;updateAvailability();if(restoreFocus&&!moved&&current(target)&&mode===creationMode.value&&(document.activeElement===origin||document.activeElement===document.body)){const preferred=registeredModes.get(mode)?.focusAfterSave?.(),safe=node=>{if(!node?.isConnected||node.disabled)return false;for(let parent=node;parent;parent=parent.parentElement)if(parent.hidden)return false;return true;};const next=[preferred,save,approve,heading.querySelector('button')].find(safe);next?.focus();}}}}
 function controlValues(i){return {...Object.fromEntries(Object.entries(i?.preservation?.rules??{}).map(([k,v])=>['preserve_'+k,v])),...(i?.creationControls?.instructions?{visualRequirements:i.creationControls.instructions}:{}),textControl:i?.creationControls?.text??'preserve',styleControl:i?.creationControls?.style??'change',layoutControl:i?.creationControls?.layout??((i?.structureReferenceId||!i&&entryMode==='screenshot'&&getProject()?.projectStyles?.production?.layout==='in_place')?'preserve':'change'),layoutRequirements:i?.creationControls?.layoutRequirements??''};}
 function showControls(){
  showScreenshot();
  if(entryMode==='screenshot')functions.value=visualFunctionsForSource(functions.value,sourceReference.value,textControl.value);
  styleControl.disabled=layoutControl.disabled=detail.enabled;styleField.hidden=false;layoutField.hidden=layoutControl.value==='preserve';controlSummary.textContent=`文字：${textControl.value==='preserve'?'保留文字与数字展示':'按明确要求修改'}；风格：${styleControl.value==='preserve'?'沿用已选图片或风格依据':'按风格要求创作'}；布局：${layoutControl.value==='preserve'?(quickFlow()&&styleControl.value==='change'?'锁定关键控件与指定元素的位置和尺寸，场景装饰可随风格调整':'锁定元素位置与尺寸，外观按本次要求重绘'):'按页面需求与布局要求组织'}。保留项需有可读取的截图、已采用版本或已选风格依据。`;
 }
 function render(p,initial=false){preserveDetails(root,projectId+':'+getPage().id,()=>renderContent(p,initial));locateOriginal();}
 function renderContent(p,initial=false){
  if(p.id!==projectId||getProject()?.id!==projectId)return;
  renderAdvice(p);
  const s=candidateState(p,pageId),pageCandidates=visualPageState(p,pageId).candidates;
  const saved=s.input,target=saved?.detailTarget,detailSource=target?.source;
  const detailVersion=detailSource?.kind==='candidate'?visualVersionNumber(pageCandidates,detailSource.id):0;
  const detailSourceLabel=detailSource?.kind==='candidate'?detailVersion?`视觉稿版本 ${detailVersion}`:'所选视觉稿':saved?.structureReference?.name??'原界面图片';
  inputReview.textContent=saved?`来源：${target?detailSourceLabel:saved.structureReference?.name??(saved.sourceCandidateId?'已选视觉稿版本':'文字描述')}；当前界面 ${getPage().name} · ${saved.width} × ${saved.height}；风格：${saved.creationControls?.style==='preserve'?'保留':'修改'}；文字：${saved.creationControls?.text==='change'?'按要求修改':'保留'}；布局：${(saved.creationControls?.layout??(saved.structureReferenceId?'preserve':'change'))==='preserve'?'保留':'调整'}。结果为当前界面的整屏视觉稿候选。\n${designSummary(saved,false)}`:'请先保存当前界面的创作需求，再审阅范围与预算。';
  const conflict=visualDetailSourceConflict(saved),detailText=target?`本次细节修改：${target.description}；原图来源：${detailSourceLabel} · ${detailSource.id}；源界面版本 ${detailSource.interfaceVersionId}；源图 SHA-256 ${detailSource.sha256}；${target.kind==='region'?`原图像素区域 x=${target.region.x}，y=${target.region.y}，width=${target.region.width}，height=${target.region.height}`:'按文字定位目标'}；外围内容、布局与风格保留。${conflict?' '+conflict+'。':''}`:'';detailReview.textContent=detailExecution.textContent=detailText;detailReview.hidden=detailExecution.hidden=!target;
  sourceMode.value=entryMode;
  const refs=p.referencePlanning?.references.filter(r=>!r.deletedAt&&r.role==='structure')??[],nextSourceKey=JSON.stringify(refs),own=pageSourceImage(p,pageId);
  if(initial||sourceKey!==nextSourceKey){sourceKey=nextSourceKey;const previous=sourceReference.value;sourceReference.value=!initial&&refs.some(r=>r.id===previous)?previous:own?.kind==='reference'?own.id:s.input?.structureReferenceId??'';}

  let initialStyleId;
  if(initial){const persisted=[...(p.sceneRedesign?.versions??[]).filter(v=>v.pageId===pageId||v.sourcePage.id===pageId).map(v=>({...v,creationSettings:v.creationSettings??{mode:'scene-redesign',input:{visualRequirements:v.requirements},approval:{scope:v.scope,maxCalls:v.maxCalls,stopCondition:v.stopCondition}}})),...(p.sceneVisuals?.proposals??[]).filter(v=>v.pageId===pageId)].filter(v=>v.creationSettings).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).at(-1)?.creationSettings,input=creationInput(s),creation=p.stylePages?.creations.find(c=>c.pageId===pageId),values={...defaults,structureReferenceId:sourceReference.value,width:getPage().width,height:getPage().height,...(persisted?{...persisted.input,...controlValues(persisted.input),...persisted.approval,creationMode:persisted.mode}:{}),...(creation?{...creation.creationSettings?.input,...creation.creationSettings?.approval,functions:creation.content,visualRequirements:creation.instructions,creationMode:'visual-draft',layoutControl:creation.mode==='restyle'&&getProject()?.projectStyles?.production?.layout==='in_place'?'preserve':'change'}:{}),...input,...controlValues(input),...(!input&&creation?{layoutControl:creation.mode==='restyle'&&getProject()?.projectStyles?.production?.layout==='in_place'?'preserve':'change'}:{}),...(s.input?.revisionOf?s.approvals.findLast(approval=>approval.inputDigest===input?.digest):approvalFor(s))};let cached;try{cached=JSON.parse(localStorage.getItem(key())??(getProject().pages[0].id===pageId?localStorage.getItem(`layerscene-visual-input-${projectId}`):null)??'null');}catch{}
   for(const [k,n]of Object.entries(controls)){if(cached?.[k]!==undefined)n.value=cached[k];else if(values[k]!==undefined)n.value=String(values[k]);}
   initialStyleId=cached?.savedStyleId??(values.savedStyle?.projectDefault?'':values.savedStyleId??'');
   setImageCallLimit(cached?.imageCallLimit??cached?.quickMaxCalls??cached?.revisionMaxCalls??quickBudget.value);
   referenceEditor.load(cached?.referenceBindings!==undefined?cached:input?.referenceBindings!==undefined?input:persisted?.input?.referenceBindings!==undefined?persisted.input:creation?.creationSettings?.input?.referenceBindings!==undefined?creation.creationSettings.input:p.referencePlanning?.pageReferenceUsages?.[pageId]??{});cachedWorkspace=cached?.workspace??null;visualDraft=cachedWorkspace?.visualDraft;styleImageChoice=cachedWorkspace?.styleImageChoice??null;loadRevisionDraft(!settingsSession&&!resultContext&&!focusTask?(cachedWorkspace?.revision??(s.input?.revisionOf?storedRevisionDraft(s.input):null)):null);detail.restore(cachedWorkspace?.detailTarget??input?.detailTarget);sameScope.checked=cachedWorkspace?.sameScope??false;}

  if(initial){adviceRevision.value=cachedWorkspace?.adviceRevision??'';imageChoice=cachedWorkspace?.imageChoice??'auto';}
  if(!refs.some(r=>r.id===sourceReference.value))sourceReference.value=own?.kind==='reference'?own.id:'';
  if(isVisualCandidateRemoved(p,getPage(),imageChoice)||imageChoice==='original'&&!sourceReference.value)imageChoice='auto';
  referenceEditor.render();
  renderDetail(p);showControls();showDimensions();
  renderStyles(p,initial,initialStyleId);
  select.textContent=batchResult()?'设为本图待选候选并返回总览':p.sceneRedesign?.versions.some(v=>v.pageId===pageId)?'核对保留内容与新布局':'确认所选视觉稿作为视觉依据';
  const a=approvalFor(s),used=a?s.attempts.filter(t=>t.approvalId===a.id&&t.dispatchedAt).length:0;
  summary.textContent=a?`已确认范围：${a.scope}；最多 ${a.maxCalls} 次，已领取 ${used} 次，剩余 ${a.maxCalls-used} 次。停止条件：${a.stopCondition}。${a.callAuthorized?'实际用户批准':'代理流程验收，尚无调用授权'}。`:'当前创作需求尚待确认视觉稿范围、预算和停止条件。';
  const nextKey=s.candidates.map(c=>`${c.id}:${visualVersionNumber(pageCandidates,c.id)}:${c.status}:${c.effective?.sha256??''}:${c.preservationReview?.reviewedAt??''}`).join('|')+'|selection:'+s.selection?.candidateId;
  if(initial||nextKey!==candidateKey){candidateKey=nextKey;const previous=choice.value;choice.replaceChildren();const empty=el('option','请选择视觉稿版本');empty.value='';choice.append(empty);gallery.replaceChildren();for(const c of s.candidates){const number=visualVersionNumber(pageCandidates,c.id),card=el('article'),img=el('img'),link=el('a','查看原始 PNG');card.dataset.candidateId=c.id;img.src=`${base()}/visual-images/${c.id}?v=${c.effective?.sha256??c.sha256}`;img.alt=`视觉稿版本 ${number}`;link.href=`${base()}/visual-original-images/${c.id}`;link.target='_blank';link.rel='noopener';card.append(img,el('p',`版本 ${number} · 原图 ${c.width} × ${c.height} · ${c.id===s.selection?.candidateId?'当前已采用':'当前未采用'}`),link);gallery.append(card);const o=el('option',`版本 ${number}`);o.value=c.id;choice.append(o);}choice.value=initial&&s.candidates.some(c=>c.id===cachedWorkspace?.choice)?cachedWorkspace.choice:s.candidates.some(c=>c.id===previous)?previous:s.selection?.candidateId??s.candidates.at(-1)?.id??'';}
  if(!s.candidates.some(c=>c.id===revisionSource.value))revisionSource.value=choice.value;
  renderRevisionPicker(p,s.candidates,pageCandidates);
  const selected=s.selection;selection.textContent=batchResult()?'当前为批量总览中的本图：此处选择只保存待选草稿，返回总览后一次明确选用所选各图。':selected?`已确认视觉稿版本 ${visualVersionNumber(pageCandidates,selected.candidateId)}；目标画布 ${selected.target.width} × ${selected.target.height}。${selected.inputDigest===s.input?.digest?'可从组件分析入口审阅并明确开始分析。':'当前输入已变化，请重新审阅。'}`:'查看原图后明确选用版本；分析从组件分析入口开始。';
  historyList.replaceChildren();for(const request of [...s.requests].reverse()){const entry=el('details');entry.id='visual-request-'+request.requestId;entry.tabIndex=-1;entry.dataset.disclosureKey='visual-request:'+request.requestId;entry.append(el('summary',`${labels[request.status]??request.status}`),el('p',`请求 ${request.requestId}${request.execution?.queueReason?' · '+request.execution.queueReason:''}${request.execution?.reservedAt?' · 名额预留 '+new Date(request.execution.reservedAt).toLocaleString():''}${request.execution?.startedAt?' · 实际开始 '+new Date(request.execution.startedAt).toLocaleString():''}${request.execution?.endedAt?' · 执行结束 '+new Date(request.execution.endedAt).toLocaleString():''}`),el('p',request.error??request.application?.message??'请求已持久化，排队与实际生图分别记录。'));historyList.append(entry);}for(const a of [...s.attempts].reverse()){const entry=el('p',`调用 ${a.id} · ${labels[a.status]??a.status} · ${a.dispatchedAt?'实际执行权已领取，计入预算':'尚未领取实际调用'}${a.error?' · '+a.error:''}`);historyList.append(entry);}
  if(initial){
   const savedStep=(!settingsSession&&!focusTask&&!resultContext&&cachedWorkspace?.visibleStep==='revision'&&revisionBase(p))?'revision':cachedWorkspace?.entryMode===entryMode&&stepNodes[cachedWorkspace?.visibleStep]?cachedWorkspace.visibleStep:null;
   advancedFlow=cachedWorkspace?.advancedFlow??(a?!a.canvasLayer:savedStep==='approval'||!!s.input&&!savedStep);
   visibleStep=savedStep??(a?'execution':advancedFlow&&s.input&&(s.input.detailTarget?.source?.kind==='candidate'||!!s.input.structureReferenceId===(entryMode==='screenshot'))?'approval':'input');
  }
  stepButtons.approval.disabled=!s.input;stepButtons.execution.disabled=!a&&!s.candidates.length;showStep();updateAvailability();
  renderReview();
 }
 function renderRevisionPicker(p,candidates=candidateState(p,pageId).candidates,pageCandidates=visualPageState(p,pageId).candidates){
  revisionPicker.render(candidates.map(c=>visualImageOption(c,`版本 ${visualVersionNumber(pageCandidates,c.id)}`)),revisionSource.value,
   revisionSource.value?'修订依据不可用，请重新选择':'请选择修订依据版本');
 }
 function renderReview(){const s=visualPageState(getProject(),pageId),c=s.candidates.find(c=>c.id===choice.value),i=s.attempts.find(a=>a.id===c?.attemptId)?.context?.input;reviewPanel.hidden=!c;compose.hidden=!i?.preservation?.region||!!c?.effective;reviewStatus.textContent=c?.preservationReview?'保留审核：'+({pass:'逐项通过',failed:'未通过，须返回修改',uncertain:'仍有待核对项'}[c.preservationReview.status]):'请实际查看当前图片及原图，逐项记录；生成者自报不能代替审核。';const summary=value=>value?Object.entries(value.rules).map(([k,v])=>({layout:'布局',text:'普通文字',values:'数值',overlay:'蒙层',artwork:'美术',changeArea:'变化区域'}[k]+'：'+v)).join('；')+'。'+value.pending.join('；'):'';preservationSummary.textContent=summary(s.input?.preservation);reviewSummary.textContent=summary(i?.preservation);const key=c?.id+':'+(c?.effective?.sha256??c?.sha256);if(reviewPanel.dataset.key!==key){reviewPanel.dataset.key=key;for(const k of preservationKeys){reviewControls[k].status.value=c?.preservationReview?.items?.[k]?.status??'uncertain';reviewControls[k].evidence.value=c?.preservationReview?.items?.[k]?.evidence??'';}}}
 function locateOriginal(){
  if(!focusTask)return;const s=visualPageState(getProject(),pageId),request=s.requests.find(r=>r.requestId===focusTask.requestId),candidate=s.candidates.find(c=>c.requestId===focusTask.requestId||request?.context?.attemptId&&c.attemptId===request.context.attemptId);
  choice.value=candidate?.id??'';revisionSource.value=choice.value;choice.disabled=true;revisionPicker.disable(true);renderRevisionPicker(getProject());for(const card of gallery.children)card.hidden=card.dataset.candidateId!==candidate?.id;visibleStep='execution';showStep();history.open=true;
  for(const n of [save,approve,submit,revise,restore,select,...Object.values(stepButtons)])n.disabled=true;
  message(`只读查看原视觉稿请求 ${focusTask.requestId}；${request?.application?.message??request?.error??(candidate?'原候选已定位，当前采用版本保持。':'原请求记录与返回待核对。')}`);
  const entry=historyList.querySelector?.('#visual-request-'+focusTask.requestId);if(entry){entry.open=true;if(!focusLocated){entry.scrollIntoView?.({block:'start'});entry.focus?.();focusLocated=true;}}
 }
 function renderDetail(p){
  const state=visualPageState(p,pageId),ref=p.referencePlanning?.references.find(r=>r.id===sourceReference.value&&!r.deletedAt);
  const source=state.input?.detailTarget?.source;
  const candidates=batchResult()?state.candidates.filter(c=>c.approvalId===resultContext.range.approvalId||(source?.kind==='candidate'&&c.id===source.id)):state.candidates;
  const page=getPage(),branch=page.visualDetailBranch;
  const branchSource=branch&&!isVisualCandidateRemoved(p,page,branch.source.id)&&visualDetailCandidate(p,page,branch.source.id)?branch.source:null;
  const detailOption=(c,label)=>({...visualImageOption(c,label),kind:'candidate',key:'candidate:'+c.id,label});
  detail.render([
   ...(ref?[{...referenceImageOption(ref,base()),key:'reference:'+ref.id,label:'原界面：'+ref.name}]:[]),
   ...(branchSource?[detailOption(branchSource,'独立局部修改原图 · '+branchSource.interfaceVersionId)]:[]),
   ...candidates.filter(c=>!c.skill&&!isVisualCandidateRemoved(p,page,c.id)).map(c=>detailOption(c,'视觉稿版本 '+visualVersionNumber(state.candidates,c.id)))
  ]);
 }
 function renderFormalPreview(){const style=getProject().styleLibrary?.versions.find(s=>s.id===formalStyle.value);savedStyleSummary.textContent=style?`正式风格“${style.name}” v${style.number} · 配色：${style.rules.palette}；造型：${style.rules.shape}；材质：${style.rules.material}。仅适用的具体合格版本可复用，独立新页仍须核对内容与布局。`:'当前工程尚无可用正式风格，请在风格管理核对组件、布局并定稿。已保存风格可在整体视觉稿模式作为视觉方向选用。';savedStylePreview.replaceChildren();for(const ref of style?.references??[]){const img=el('img');img.src=`${base()}/style-reference/${style.id}?referenceId=${ref.id}`;img.alt=`正式风格参考：${ref.name}`;savedStylePreview.append(img);}}
 formalStyle.onchange=()=>{cache();renderFormalPreview();};
 function renderStyleImagePicker(){
  const applicable=creationMode.value==='visual-draft'&&(!settingsSession||settingsSession.styleImageSelectable)&&!focusTask&&!resultContext;
  styleImagePicker.show(applicable?styleCatalog.find(savedStyle.value):null,applicable?styleImageChoice:null,busy);
 }
 function renderSavedPreview(){
  renderStyleImagePicker();
  if(creationMode.value.startsWith('style-')){renderFormalPreview();return;}
  const state=getProject().projectStyles;
  const style=savedStyle.value?styleCatalog.find(savedStyle.value):state?.overrides?.[pageId]??state?.default;
  savedStyleSummary.textContent=style?`${style.name} · 配色：${style.rules.palette}；造型：${style.rules.shape}；材质：${style.rules.material}。`:
   savedStyle.value?'原选风格已删除或不可用，请重新选择。':'按本次需求填写视觉要求，也可从全局风格库选择。';
  savedStylePreview.replaceChildren();
  for(const ref of style?.references??[]){const img=el('img');img.src=style.projectDefault?'/api/projects/'+getProject().id+'/creative/image?version='+style.digest+'&pageId='+pageId+'&referenceId='+ref.id:globalStyleImage(style,ref);img.alt=ref.name;savedStylePreview.append(img);}
 }
 function renderStyles(p,initial,previous=savedStyle.value){
  const list=styleCatalog.styles,next=JSON.stringify(list);
  if(initial||styleKey!==next){
   styleKey=next;savedStyle.replaceChildren();
   const inherited=p.projectStyles?.overrides?.[pageId]??p.projectStyles?.default;
   const empty=el('option',inherited?'默认 · '+inherited.name+' v'+inherited.number:'按本次视觉要求创作');empty.value='';savedStyle.append(empty);
   for(const style of list){
    const option=el('option',styleCatalog.optionLabel(style));option.value=style.id;option.disabled=!style.available;savedStyle.append(option);
   }
   const selected=styleCatalog.choice(previous,p.id);
   if(previous&&!selected){const option=el('option','原选风格不可用，请重新选择');option.value=previous;option.disabled=true;savedStyle.append(option);}
   savedStyle.value=selected?.id??previous;
  }
  renderSavedPreview();
 }
 styleCatalog.onChange(()=>{if(!root.hidden&&getProject()?.id===projectId){renderStyles(getProject(),false);updateAvailability();}});
 savedStyle.onchange=()=>{styleImageChoice=null;renderSavedPreview();showStep();cache();};
 async function bridge(path,value,confirmedHandoff,resumeDraftId){if(conversations)return conversations.bridge('/api/visual-codex',path,value,{inlinePreflight:true,confirmedHandoff,resumeDraftId,autoCheckBoundChat:!confirmedHandoff});const r=await fetch(`/api/visual-codex${path}`,{method:value===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LayerScene-Session':binding.sessionToken},body:value===undefined?undefined:JSON.stringify(value)});const v=await r.json();if(!r.ok)throw new Error(v.error);return v;}
 function clearPreflight(){
  bindingNeeded=null;
  quickPreflightBlocked=false;
  handoffReview=null;
  preflightActions?.remove();preflightActions=null;
  preflight.hidden=openBinding.hidden=confirmHandoff.hidden=true;
  preflightChecks.replaceChildren();
 }
 function showPreflight(error,target,isRevision,context){
  const compact=quickFlow()&&!isRevision;
  function paint(error,ready=false){
   const {items,binding}=workflowPreflightDetails(error);
   bindingNeeded=!ready&&binding&&onBinding?{target,wait:binding,returnFocus:isRevision?revise:submit}:null;
   openBinding.hidden=!bindingNeeded;
   openBinding.textContent=compact?(binding?.replace?'更换主聊天':'绑定主聊天'):(binding?.replace?'前往项目与聊天换绑':'前往项目与聊天绑定');
   preflightChecks.hidden=compact;
   if(compact){
    const report=error.preflight??{},checks=report.checks??[],diagnostic=report.diagnostic;
    const blocked=checks.find(check=>['unavailable','denied','blocked'].includes(check.status));
    const access=checks.find(check=>check.id==='artifact-access'&&!check.ready);
    let reason=items.find(item=>item.message&&item.message!=='尚未核验')?.message??'请先检查主聊天连接。';
    if(binding)reason=binding.replace?'原主聊天已不可用，请更换主聊天。':'请先绑定工程主聊天。';
    else if(report.renewal)reason='主聊天连接需要续期。';
    else if(blocked)reason=blocked.detail??blocked.message??'主聊天暂时无法生图。';
    else if(diagnostic&&diagnostic.state!=='verified')
     reason=['submitting','waiting','pending-native'].includes(diagnostic.state)?'正在检查主聊天。':diagnostic.message??'主聊天检查尚未完成。';
    else if(diagnostic)reason='主聊天检查已完成，生图条件仍待核对。';
    else if(report.canDiagnose)reason='生图前需要检查主聊天。';
    else if(access)reason='主聊天读取工程资料的权限待核对。';
    quickPreflightBlocked=!ready;
    preflightChecks.replaceChildren();
    preflightStatus.textContent=ready?'检查通过。点击「继续生图」提交。':reason.replace(/[。.!?！？]*$/,'。')+'需求已保存，生图尚未提交。';
    updateAvailability();
    return;
   }
   preflightChecks.replaceChildren(...(ready?[]:items).map(({label,message,details})=>{
    const item=el('li',label?`${label}：${message}`:message);item.append(...details.map(text=>el('p',text)));return item;
   }));
   preflightStatus.textContent=ready?'预检已通过，当前输入和预算已保留。':(isRevision?'修订':'生成')+'暂未提交，当前输入和预算已保留。';
  }
  preflight.hidden=false;
  paint(error);
  const actions=mountPreflightActions({root:preflight,prefix:'visual-preflight',api:recoveryApi,error,projectId:target.projectId,
   context:{...context,kind:'visual-draft',role:'planning'},isCurrent:()=>current(target)&&preflightActions===actions,
   compact,hasBindingAction:()=>!!bindingNeeded,readyButton:submit,
   onReport:report=>paint({preflight:report,conversationWait:report.conversationWait,message:report.message},report.ready)});
  preflightActions=actions;
  preflight.tabIndex=-1;
  preflight.focus();
 }
 function showHandoffReview(review,isRevision){
  handoffReview={...review,isRevision};
  preflightChecks.hidden=false;
  const {requirements,revisionId,target,approvals}=review.summary;
  preflightStatus.textContent='核对制作交接后，确认开始。';
  preflightChecks.replaceChildren(el('li',`${target.pageName} · 方案 ${revisionId} · ${requirements}`),
   ...approvals.map(approval=>el('li',`已批准最多 ${approval.maxCalls} 次图片调用 · ${approval.stopCondition}`)),
   ...review.changes.map(change=>el('li',change)));
  preflight.hidden=confirmHandoff.hidden=false;
  confirmHandoff.focus();
 }
 function setOriginalBusy(value){
  checkingOriginal=value;
  retryGeneration.disabled=editRequirements.disabled=originalCheck.disabled=originalContinue.disabled=originalRetry.disabled=originalResume.disabled=originalSave.disabled=originalOpen.disabled=value;
 }
 function preflightBlockedMessage(error){
  const {items}=workflowPreflightDetails(error);
  const reason=items.find(item=>item.message&&item.message!=='尚未核验')?.message;
  return '预检仍未通过。'+(reason??'请核对当前主聊天的业务能力。');
 }
 async function checkOriginal(){
  if(checkingOriginal)return;
  if(originalRequest?.recheckPreflight&&!focusTask&&!batchResult())return recoverOriginal(async(target,original)=>{
   const {draftId,revision}=original.recheckPreflight;
   verifiedPreflight=null;updateAvailability();
   originalCheckFeedback.textContent='正在核对原检查和当前预检条件…';
   const report=await recoveryApi(target.base+'/pending-drafts/'+encodeURIComponent(draftId)+'/preflight',{});
   if(!current(target)||originalRequest?.requestId!==original.requestId||originalRequest.recheckPreflight?.revision!==revision)return;
   if(report.ready){
    verifiedPreflight={requestId:original.requestId,draftId,revision};
    originalCheckFeedback.textContent='预检已通过。点击「继续本次生图」即可提交。';
   }else originalCheckFeedback.textContent=preflightBlockedMessage({preflight:report,conversationWait:report.conversationWait,message:report.message});
   updateAvailability();
  });
  const target=freeze();
  setOriginalBusy(true);
  originalCheckFeedback.textContent='正在核对原请求…';
  try{
   const checked=await poll(true);
   if(!current(target))return;
   const results={unknown:originalRequest?.readyDraft?'已找到当前页面尚未发送的草稿。可点击「继续已保存草稿」。':originalRequest?.targetThreadId?'已核对，结果仍待确认。可打开原聊天查看是否已有原图。':
    '已核对，结果仍待确认，尚无原聊天归属。可展开「原请求编号」查看本次核对对象。',
    not_dispatched:'已核对，原任务尚未发送。请使用上方的提交按钮继续。',
    save_failed:'已核对，原图已返回，可以恢复保存。',
    completed:'已核对，原视觉稿已保存。',failed:'已核对，原请求失败，原因见上方。',closed:'已核对，原请求已结束。'};
   originalCheckFeedback.textContent=checked?(results[originalRequest?.state]??(originalRequest?'已核对，最新状态见上方。':'已核对，当前没有可核对的原请求。')):
    '本次核对未完成，请再次点击「核对原请求」。';
  }finally{
   if(current(target)){setOriginalBusy(false);updateAvailability();}
  }
 }
 async function recoverOriginal(action){
  if(checkingOriginal||!originalRequest)return;
  const target=freeze(),original=originalRequest;
  setOriginalBusy(true);
  originalCheckFeedback.textContent='';
  try{await action(target,original);}
  catch(error){if(current(target))originalCheckFeedback.textContent=error.message;}
  finally{if(current(target))setOriginalBusy(false);}
 }
 async function readOriginal(target,requestId){
  const query=new URLSearchParams({pageId:target.pageId,...(requestId?{requestId}:{})});
  return (await recoveryApi(target.base+'/visual-request-status?'+query)).original;
 }
 function acceptOriginal(original){
  if(!checkingOriginal&&original?.state!==originalRequest?.state)originalCheckFeedback.textContent='';
  if(original?.requestId===originalRequest?.requestId&&originalRequest?.openOperationId)
   original.openOperationId=originalRequest.openOperationId;
  originalProblem='';originalLoaded=true;
  originalRequest=original;
  active=original?.blocking?original.requestId:null;
  if(!focusTask&&!settingsSession){
   const originalKey=key()+'-original-request';
   if(active){if(localStorage.getItem(originalKey)!==active)localStorage.setItem(originalKey,active);}
   else localStorage.removeItem(originalKey);
  }
 }
 async function poll(explicit=false){
  clearTimeout(timer);
  if(root.hidden||!projectId||settingsSession||registeredModes.get(creationMode.value)?.poll===false)return;
  if(!explicit&&busy){timer=setTimeout(poll,1500);return;}
  const target=freeze(),seq=++pollSequence,isCurrent=()=>seq===pollSequence&&current(target);
  try{
   const p=await api(target.base);
   if(!isCurrent())return;
   const pending=visualPageState(p,target.pageId).requests.findLast(r=>
    !['completed','failed','closed'].includes(r.status)&&!visualStoppedBeforeExecution(p,r.requestId));
   const requestId=focusTask?.requestId??active??pending?.requestId??(originalRequest?.watchHostCheck||originalRequest?.state==='awaiting_review'||originalRequest?.autoRepair?originalRequest.requestId:undefined);
   if(!originalLoaded||requestId||explicit){
    const original=await readOriginal(target,requestId);
    if(!isCurrent())return;
    acceptOriginal(original);
   }
   acceptProject(p);render(p);
   return true;
  }catch(error){
   if(isCurrent()){
    originalProblem='状态暂时读不到。请在这里再次核对。';
    originalLoaded=false;updateAvailability();
   }
  }finally{
   if(isCurrent()){locateOriginal();timer=setTimeout(poll,1500);}
  }
 }
 const styleOperations=new Map();
 async function saveInput(){if(batchResult())return;return guarded(async target=>{if(registeredModes.has(creationMode.value)){const result=await registeredModes.get(creationMode.value).save(readSettings());if(current(target)&&result?.message)message(result.message);return;}if(creationMode.value.startsWith('style-')){const restyle=creationMode.value==='style-restyle',lines=n=>n.value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);if(restyle&&!sourceReference.value)throw new Error('当前界面尚未绑定图片，请在主工作区选择图片');const body={creationSettings:readSettings(),sourcePageId:target.pageId,name:pageName.value.trim(),width:Number(width.value),height:Number(height.value),styleVersionId:formalStyle.value,instructions:[requirements.value.trim(),`风格控制：${styleControl.value==='preserve'?'保留正式风格':'采用正式风格并结合本次要求'}；布局控制：${layoutControl.value==='preserve'?'保留源图组织与布局':'按本次布局要求调整'}`,layoutRequirements.value.trim()].filter(Boolean).join('\n'),...(restyle?{structureReferenceId:sourceReference.value,restyleContent:{functions:lines(functions),ordinaryTexts:lines(ordinaryContent),artworkTexts:lines(artworkContent)}}:{content:functions.value.trim()})};const signature=JSON.stringify(body);if(!styleOperations.has(signature))styleOperations.set(signature,crypto.randomUUID());const result=await api(target.base+'/'+(restyle?'restyle':'style')+'-page-start',{...body,operationId:styleOperations.get(signature)});if(!current(target))return;acceptProject(result.project);message('独立新页面已建立并保存。请从组件分析入口明确开始规划，再核对内容、正式风格与复用清单。');onStyleCreated?.(result.creation);return;}const value=inputValue();if(entryMode==='screenshot'&&!value.structureReferenceId&&!value.sourceCandidateId&&!value.detailTarget?.sourceCandidateId)throw new Error('当前界面尚未绑定图片，请在主工作区选择图片');const p=await api(target.base+'/visual-input',{...value,pageId:target.pageId});if(!current(target))return;acceptProject(p);advancedFlow=true;visibleStep='approval';render(p);cache();message('创作需求已保存，请审阅当前探索范围与预算。');});}
 async function approveInput(){if(batchResult())return;return guarded(async target=>{const i=ensureSaved(),c=getProject().stylePages?.creations.find(c=>c.pageId===pageId),result=await api(target.base+(c?'/style-page-explore':'/approve-visual'),c?{creationId:c.id,input:inputValue(),...approvalValue(),evidence:approvalValue().authorizationEvidence}:{...approvalValue(),inputDigest:i.digest}),p=result.project??result;if(!current(target))return;acceptProject(p);visibleStep='execution';render(p);message('视觉稿范围、预算与停止条件已确认并保存，可提交生成。');});}
 function confirmedCallLimit(control){
  const value=Number(control.value);
  if(!Number.isInteger(value)||value<1||value>20)throw new Error('最多生图次数须为 1 至 20 的整数');
  setImageCallLimit(String(value));
  return value;
 }
 const automaticStop='审核通过、次数用尽、无法确认结果或当前任务范围变化时停止。';
 async function submitCandidateRevision(){return guarded(async target=>{
  const maxCalls=confirmedCallLimit(revisionBudget);
  const candidate=revisionBase(),requirements=revisionRequirements.value.trim();
  if(!candidate||!requirements)throw new Error('请选择生成版本并填写本次修改要求');
  if(revisionReferences.uploading)throw new Error('请等待本次参考图上传完成');
  const region=revisionDetail.value()?.region;
  if(revisionDetail.enabled&&!region)throw new Error('请在修改底图上圈选本次修改范围');
  const {referenceBindings,referenceResolutions,unresolved}=revisionAttachmentsFor();
  if(unresolved)throw new Error('请在本次发送的图片中选定参考，或移除待选择的用途');
  const value={pageId:target.pageId,revisionOf:candidate.id,visualRequirements:requirements,
   referenceBindings,referenceResolutions,...(region?{revisionRegion:region}:{})};
  const outstanding=await readOriginal(target,null);
  if(!current(target))return;
  acceptOriginal(outstanding);
  if(active){goTo('execution',executionTitle);return;}
  let p=await api(target.base+'/visual-input',value);
  if(!current(target))return;
  acceptProject(p);
  const state=visualPageState(p,target.pageId),draft=state.input;
  const canvasLayer=!!candidate.canvasPlacement||state.approvals.some(approval=>approval.id===candidate.approvalId&&approval.canvasLayer);
  const scopeText='基于选定生成版本，按本次修改要求生成并按独立审核自动修订';
  p=await api(target.base+'/approve-visual',{pageId:target.pageId,inputDigest:draft.digest,scope:scopeText,maxCalls,autoRepair:true,
   stopCondition:automaticStop,actor:'user',purpose:'production',
   authorizationSource:'local-editor-explicit-confirmation',authorizationEvidence:`用户点击「生成修订版」，确认最多 ${maxCalls} 次`,canvasLayer});
  if(!current(target))return;
  acceptProject(p);
  advancedFlow=false;visibleStep='execution';render(p);cache();executionTitle.focus();
  await submitVisual(target,false,undefined,draft.digest);
 });}
 async function generateOne({savedInputDigest}={}){return guarded(async target=>{
  const maxCalls=confirmedCallLimit(quickBudget);
  if(active||!originalLoaded)throw new Error('请先查看原请求状态');
  const value=savedInputDigest?null:inputValue();
  if(!savedInputDigest&&!requirements.value.trim()&&!layoutRequirements.value.trim()&&!functions.value.trim())throw new Error('请先输入创作需求');
  if(value&&entryMode==='screenshot'&&!value.structureReferenceId&&!value.sourceCandidateId)throw new Error('请先选择本次使用的图片');
  clearPreflight();
  const outstanding=await readOriginal(target,null);
  if(!current(target))return;
  acceptOriginal(outstanding);
  if(active){goTo('execution',executionTitle);return;}
  let p=savedInputDigest?getProject():await api(target.base+'/visual-input',{...value,pageId:target.pageId});
  if(!current(target))return;
  acceptProject(p);
  const state=visualPageState(p,target.pageId);
  if(savedInputDigest&&state.input?.digest!==savedInputDigest)throw new Error('已保存需求有变化，请审阅后重新生图');
  const scopeText='为当前界面生成视觉稿，按独立审核自动修订，通过后放入画布';
  const stopText=automaticStop;
  const latest=approvalFor(state);
  if(!latest?.autoRepair||!latest.canvasLayer||latest.maxCalls!==maxCalls||state.attempts.some(attempt=>attempt.approvalId===latest.id)){
   p=await api(target.base+'/approve-visual',{inputDigest:state.input.digest,scope:scopeText,maxCalls,autoRepair:true,stopCondition:stopText,
    actor:'user',purpose:'production',authorizationSource:'local-editor-explicit-confirmation',authorizationEvidence:`用户点击「确认并生图」，确认最多 ${maxCalls} 次`,canvasLayer:true});
   if(!current(target))return;
   acceptProject(p);
  }
  const approved=approvalFor(visualPageState(p,target.pageId));
  scope.value=approved?.scope??scopeText;budget.value=String(approved?.maxCalls??maxCalls);stop.value=approved?.stopCondition??stopText;
  visibleStep='execution';render(p);cache();executionTitle.focus();
  await submitVisual(target,false,undefined,savedInputDigest);
 });}
 async function send(isRevision,reviewed){return guarded(target=>submitVisual(target,isRevision,reviewed));}
 async function submitVisual(target,isRevision,reviewed,savedInputDigest){
  clearPreflight();
  const s=visualPageState(getProject(),pageId),i=savedInputDigest?s.input:ensureSaved(),a=approvalFor(s);
  if(savedInputDigest&&i?.digest!==savedInputDigest)throw new Error('已保存需求有变化，请审阅后重新生图');
  if(active||!originalLoaded)throw new Error('请先核对当前视觉稿状态');if(!a)throw new Error('请先确认视觉稿范围与预算');
  const v=approvalValue();if(!i.revisionOf&&['scope','maxCalls','stopCondition'].some(k=>v[k]!==a[k]))throw new Error('范围、预算或批准信息已有修改，请重新确认');if(isRevision&&(!choice.value||!revision.value.trim()))throw new Error('请选择视觉稿并填写修订意见');if(isRevision&&!sameScope.checked)throw new Error('请核对修订仍在已批准范围内；范围变化时先更新需求和预算');
  const original=await readOriginal(target,null).catch(()=>undefined);
  if(!current(target))return;
  if(original===undefined){originalProblem='状态暂时读不到。请在这里再次核对。';originalLoaded=false;return;}
  acceptOriginal(original);
  if(active)return;
  const draft=!isRevision&&!reviewed&&resumedDraft?.inputDigest===i.digest&&resumedDraft.approvalId===a.id?resumedDraft:null;
  const connection=await api('/api/visual-codex/binding');
  if(!current(target))return;
  binding=connection;
  const requestId=reviewed?.requestId??draft?.requestId??crypto.randomUUID();active=requestId;
  const context={projectId,pageId:i.pageId,inputDigest:i.digest,approvalId:a.id,...(isRevision?{parentCandidateId:revisionSource.value||choice.value,revisionMessage:revision.value,revisionScope:'within-approved-scope'}:{})};
  try{
   const submitted=await bridge('/requests',{requestId,targetThreadId:binding.targetThreadId,text:isRevision?revision.value:i.revisionOf?'按本次修改要求生成一张修订版':'生成已确认范围的一份整体视觉稿',context},reviewed,draft?.id);
   if(current(target)){active=submitted?.requestId??submitted?.automaticDraft?.operation.input.requestId??requestId;if(draft){resumedDraft=null;localStorage.removeItem(key()+'-resumed-draft');}}
  }
  catch(error){
   if(current(target)&&error.originalRequestId){
    active=error.originalRequestId;await poll(true);return;
   }
   if(current(target)&&error.cancelled){
    active=null;
    if(error.handoffReview){showHandoffReview(error.handoffReview,isRevision);return;}
    if(error.preparationRequired){showPreflight(error,target,isRevision,context);return;}
   }
   if(current(target)&&error.notDispatched){active=null;throw error;}
   if(current(target)&&!error.cancelled){await poll(true);return;}
   throw error;
  }
  if(current(target)){message('');await poll(true);}
 }
 async function restoreInput(){return guarded(async target=>{if(!choice.value)throw new Error('请选择需要恢复的视觉稿版本');const before=Object.fromEntries(Object.entries(controls).map(([k,n])=>[k,n.value])),previousScope=sameScope.checked,previousReferences=JSON.stringify(referenceEditor.value()),previousDetail=JSON.stringify(detail.draft());const p=await api(target.base+'/restore-visual-input',{candidateId:choice.value,pageId:target.pageId});if(!current(target))return;acceptProject(p);const s=visualPageState(p,target.pageId);if(s.input?.revisionOf){openCandidateRevision(s.candidates.find(candidate=>candidate.id===s.input.revisionOf),storedRevisionDraft(s.input));return;}const values={...s.input,savedStyleId:s.input?.savedStyleId??'',...controlValues(s.input),...approvalFor(s),parentCandidateId:s.restoredRevision?.parentCandidateId??choice.value,revisionMessage:s.restoredRevision?.revisionMessage??''};for(const [k,n] of Object.entries(controls))if(values[k]!==undefined&&n.value===before[k])n.value=String(values[k]);if(sameScope.checked===previousScope)sameScope.checked=s.restoredRevision?.revisionScope==='within-approved-scope';if(JSON.stringify(referenceEditor.value())===previousReferences)referenceEditor.load(s.input);if(JSON.stringify(detail.draft())===previousDetail)detail.restore(s.input?.detailTarget);entryMode=s.input?.structureReferenceId||s.input?.sourceCandidate?'screenshot':'text';imageChoice=s.input?.sourceCandidate?.id??(s.input?.structureReferenceId?'original':'auto');visibleStep='input';cache();render(p);message('所选版本的原始输入已恢复。比较后可明确采用，继续修订前请核对当前范围与预算。');});}
 async function selectCandidate(){const selectionTarget=freeze(),batch=batchResult();await guarded(async target=>{if(batchResult()){
   const context=resultContext,back=returnTo,i=ensureSaved({historical:true}),candidate=visualPageState(getProject(),pageId).candidates.find(c=>c.id===choice.value);
   if(!candidate||candidate.approvalId!==context.range.approvalId||candidate.inputDigest!==i.digest)throw new Error('请选择本批次原批准范围内的候选');
   if(!context.onCandidateDraft)throw new Error('请返回批次总览选择候选');
   await context.onCandidateDraft({candidateId:candidate.id});if(!current(target)||resultContext!==context)return;await back?.();return;
  }if(getProject().sceneRedesign?.versions.some(v=>v.pageId===target.pageId)&&onRedesign){onRedesign();return;}const i=ensureSaved({historical:true});const p=await api(target.base+'/select-visual',{candidateId:choice.value,inputDigest:i.digest,actor:'user',confirmationEvidence:'用户在整体视觉稿面板查看并明确选择该候选作为视觉依据'});if(!current(target))return;acceptProject(p);const c=p.stylePages?.creations.find(c=>c.pageId===target.pageId);if(c){const result=await api(target.base+'/style-page-use-visual',{creationId:c.id});if(!current(target))return;acceptProject(result.project);}render(getProject());message('所选视觉稿已确认并保存。可继续比较版本，或从组件分析入口明确开始分析。');cache();});if(batch&&current(selectionTarget)&&!select.disabled)select.focus();}

 sourceMode.onchange=async()=>{if(focusTask||settingsSession||batchResult())return;entryMode=sourceMode.value;visibleStep='input';cache();if(onSource)return onSource(entryMode);render(getProject());};
 range.onchange=()=>{if(range.value==='batch'&&!range.disabled)return onBatch?.(COMPONENT_PAGE_SCOPE);};
 choice.onchange=()=>{revisionSource.value=choice.value;renderRevisionPicker(getProject());renderReview();cache();updateAvailability();};sameScope.onchange=cache;
 for(const n of Object.values(controls))if(n!==creationMode)n.oninput=cache;
 quickBudget.oninput=()=>{revisionBudget.value=quickBudget.value;cache();};
 revisionBudget.oninput=()=>{quickBudget.value=revisionBudget.value;cache();};
 for(const n of [styleControl,layoutControl,textControl])n.onchange=()=>{showControls();cache();};
 // 单项设置供同一创作界面的设计版本、风格复用与批量成员消费；读取和加载均不提交任务。
 function readSettings(){const input=inputValue();if(registeredModes.has(creationMode.value))delete input.detailTarget;if(creationMode.value.startsWith('style-')){delete input.savedStyleId;delete input.detailTarget;}if(settingsSession?.dimensionPolicy&&sizePolicy.value==='source'){delete input.width;delete input.height;}return {source:{kind:registeredModes.has(creationMode.value)?'layered-page':entryMode==='screenshot'?'current-image':'text',...(entryMode==='screenshot'&&sourceReference.value?{referenceId:sourceReference.value}:{})},mode:creationMode.value,...(creationMode.value.startsWith('style-')?{modeInput:{name:pageName.value,styleVersionId:formalStyle.value,ordinaryTexts:ordinaryContent.value,artworkTexts:artworkContent.value}}:{}),range:{kind:'single',pageIds:[pageId]},input,approval:approvalValue()};}
 function loadSettings(settings){
  if(focusTask)throw new Error('原请求仅供查看，请返回正常创作界面设置');
  if(settings.mode&&!['visual-draft','style-new-page','style-restyle',...registeredModes.keys()].includes(settings.mode))throw new Error('该创作模式需要对应的版本或外观处理流程');if(settingsSession&&settings.mode&&settings.mode!=='visual-draft')throw new Error('当前批次仅处理整体视觉稿');creationMode.value=settings.mode??'visual-draft';
  if(settings.range&&(settings.range.kind!=='single'||settings.range.pageIds?.length!==1||settings.range.pageIds[0]!==pageId))throw new Error('单项设置的处理范围必须是当前界面');
  if(settings.input?.pageId&&settings.input.pageId!==pageId)throw new Error('创作输入不属于当前界面');
  if(settings.source&&!['text','current-image',...(registeredModes.has(settings.mode)?['layered-page']:[])].includes(settings.source.kind))throw new Error('请选择文字或当前界面图片来源');
  if(settings.modeInput){pageName.value=settings.modeInput.name??'';formalStyle.value=settings.modeInput.styleVersionId??'';ordinaryContent.value=settings.modeInput.ordinaryTexts??'';artworkContent.value=settings.modeInput.artworkTexts??'';}
  const value=settings.input??{},sourceKind=settings.source?.kind??(value.structureReferenceId?'current-image':entryMode==='screenshot'?'current-image':'text'),referenceId=settings.source?.referenceId??value.structureReferenceId??(pageSourceImage(getProject(),pageId)?.kind==='reference'?pageSourceImage(getProject(),pageId).id:'');
  if(settingsSession?.styleImageSelectable&&Object.hasOwn(settings,'styleImageChoice'))styleImageChoice=settings.styleImageChoice;
  if(sourceKind==='current-image'&&referenceId&&!(getProject().referencePlanning?.references??[]).some(r=>r.id===referenceId&&!r.deletedAt&&r.role==='structure'))throw new Error('当前界面图片不可读取，请在主工作区核对');
  const values={...value,...(value.creationControls?controlValues(value):{}),...settings.approval};
  for(const [k,n]of Object.entries(controls))if(values[k]!==undefined)n.value=String(values[k]);
  if(value.savedStyleId)renderStyles(getProject(),true,value.savedStyleId);
  entryMode=sourceKind==='current-image'?'screenshot':'text';sourceReference.value=referenceId;
  if(value.referenceBindings!==undefined||value.referenceResolutions!==undefined)referenceEditor.load(value);
  if(value.detailTarget!==undefined)detail.restore(value.detailTarget);
  visibleStep='input';render(getProject());cache();message('单项设置已载入，请保存需求并审阅本次范围与预算。');
 }
 return {readSettings,loadSettings,registerCreationMode,refreshModeFeedback:showModeFeedback,close(){sourcePicker.close();styleImagePicker.close();detail.close();referenceEditor.close();revisionReferences.close();revisionPicker.close();cache();clearTimeout(timer);session++;busy=false;root.hidden=true;if(previewRoot)previewRoot.hidden=true;},async open(options={}){
  sourcePicker.close();styleImagePicker.close();detail.close();referenceEditor.close();revisionReferences.close();revisionPicker.close();cache();clearTimeout(timer);clearPreflight();
  adviceDraft=typeof options.adviceDraft==='string'?options.adviceDraft:null;adviceDraftReferences=options.adviceDraftReferences;adviceDraftRevision=options.adviceDraftRevision;resultContext=options.results?{candidateId:options.candidateId,range:options.range,onCandidateDraft:options.onCandidateDraft}:null;settingsSession=options.onSettings?{onSettings:options.onSettings,settingsKey:options.settingsKey,dimensionPolicy:options.dimensionPolicy,styleImageSelectable:options.styleImageSelectable}:null;
  const sourcePageId=getPage().visualDetailBranch?.sourcePageId,sourceExists=()=>getProject()?.pages.some(page=>page.id===sourcePageId);
  const returnToSource=!options.onReturn&&onDetailSource&&sourceExists();
  returnTo=options.onReturn??(returnToSource?()=>sourceExists()?onDetailSource(sourcePageId):onBack():null);
  heading.querySelector('button').textContent=options.returnLabel??(options.onReturn?'返回批量总览':returnToSource?'返回原画布':'返回画布');

  focusTask=options.requestId?options:null;focusLocated=false;for(const n of [save,approve,submit,revise,restore,select,...Object.values(stepButtons)])n.disabled=false;choice.disabled=false;revisionPicker.disable(false);
  const pageState=visualPageState(getProject(),getPage().id),previousInput=creationInput(pageState);
  settingsApply.disabled=false;session++;entryMode=options.entry??(options.settings?.source?.kind==='current-image'||previousInput?.structureReferenceId||previousInput?.sourceCandidate?'screenshot':'text');busy=false;projectId=getProject().id;pageId=getPage().id;root.hidden=false;active=null;candidateKey=null;sourceKey=null;
  originalRequest=null;originalLoaded=false;originalProblem='';originalStatus.dataset.message='';originalCheckFeedback.textContent='';resumedDraft=null;verifiedPreflight=null;
  originalDetails.open=false;
  setOriginalBusy(false);
  if(resultContext)choice.value=revisionSource.value=resultContext.candidateId??'';
  formalStyle.replaceChildren();for(const style of getProject().styleLibrary?.versions??[]){const o=el('option',`${style.name} · 正式 v${style.number}`);o.value=style.id;formalStyle.append(o);}
  const opening=session;
  await styleCatalog.refresh().catch(()=>{});
  if(opening!==session||root.hidden||getProject()?.id!==projectId||getPage()?.id!==pageId)return;
  render(getProject(),true);
  creationMode.value=settingsSession||focusTask?'visual-draft':options.mode??(options.results?'visual-draft':creationMode.value??'visual-draft');formalStyle.value=options.styleVersionId??((getProject().styleLibrary?.versions??[]).some(style=>style.id===formalStyle.value)?formalStyle.value:getProject().styleLibrary?.selectedVersionId??getProject().styleLibrary?.versions.at(-1)?.id??'');showMode();showStep();
  sizePolicy.value=settingsSession?.dimensionPolicy?(cachedWorkspace?.sizePolicy??settingsSession.dimensionPolicy):'explicit';showDimensions();
  sourceMode.disabled=!!settingsSession||batchResult()||creationMode.value.startsWith('style-')||registeredModes.has(creationMode.value);
  range.value=batchResult()?'batch':'single';range.disabled=batchResult()||!!settingsSession||!!focusTask;
  if(options.sourceReferenceId){sourceReference.value=options.sourceReferenceId;if(!functions.value.trim())functions.value=visualScreenshotFunctions;if(!previousInput?.sourceCandidate&&previousInput?.structureReferenceId!==options.sourceReferenceId){visibleStep='input';showStep();}renderDetail(getProject());showControls();cache();}
  if(options.settings&&!(settingsSession&&localStorage.getItem(key())))loadSettings(options.settings);
  if(adviceDraft!==null){requirements.value=adviceDraft;if(adviceDraftRevision)adviceRevision.value=adviceDraftRevision.instructions;visibleStep='input';advanced.open=adviceSection.open=true;showStep();cache();}
  dialogueHandoff.hidden=!options.productionIntent;
  dialogueHandoff.replaceChildren();
  if(options.productionIntent){
   const apply=()=>{
    functions.value=options.dialogueRequirements;
    requirements.value=options.dialogueAdvice;
    visibleStep='input';showStep();cache();
   };
   dialogueHandoff.append(el('p',options.productionIntent.text+' · 方案 '+options.productionIntent.revisionId),
    el('pre',options.dialogueAdvice),button('visual-apply-dialogue-plan','填入方案要求',apply));
   if(!visualPageState(getProject(),pageId).input)apply();
  }
  if(options.savedStyleId){creationMode.value='visual-draft';if(styleCatalog.find(options.savedStyleId)?.available){savedStyle.value=options.savedStyleId;visibleStep='input';renderSavedPreview();showStep();cache();}else{message('所选风格不可用，请从全局风格库重新选择。');return;}}
  if(settingsSession){settingsApply.textContent=options.settingsLabel??'应用设置并返回批次';message('在同一创作表单编辑本项设置，应用后返回批次总览审阅。');showStep();return;}
  if(options.results){if(options.candidateId&&visualPageState(getProject(),pageId).candidates.some(c=>c.id===options.candidateId)){choice.value=revisionSource.value=options.candidateId;renderRevisionPicker(getProject());}visibleStep='execution';showStep();}
  if(!focusTask){
   active=localStorage.getItem(key()+'-original-request');
   if(!batchResult()&&!options.productionIntent)try{resumedDraft=JSON.parse(localStorage.getItem(key()+'-resumed-draft')||'null');}catch{}
  }
  if(options.textStyleSample){
   if(!previousInput&&!functions.value.trim())functions.value='展示标题、内容面板、主次按钮、图标与数字标签，用于核对配色、材质、边框和文字。';
   requirements.placeholder='例如：暖色木质搭配圆角厚边框，突出按钮层级';
  }else requirements.placeholder='例如：改成暖色木质，保留布局和文字；或设计包含奖励与领取按钮的新界面';
  message(options.textStyleSample?'填写风格描述，核对样图后可保存为风格，并用于这批界面。':batchResult()?'比较本图候选并保存待选版本，返回批量总览后一次明确选用。':getPage().visualDetailBranch?'独立局部修改页面已保存，请核对原视觉版本、修改范围和本页预算。':quickFlow()?'':entryMode==='screenshot'?'沿用主工作区的当前图片，填写本次风格、布局或细节修改要求。':'填写页面功能与外观，审阅整体视觉稿范围和独立预算。');await poll();
 }};
}
