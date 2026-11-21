import { originalTaskActions } from './task-recovery.js';

export function initBatchVisualCreation({root,api,getProject,acceptProject,onBack,onPage,onEditSettings,onResult}) {
 const requestControls=new Map();
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id='batch-visual-'+id;return n;};
 const button=(text,id,fn)=>{const n=el('button',text,id);n.type='button';n.onclick=()=>{if(!n.disabled)return act(fn);};return n;};
 const field=(text,n)=>{const label=el('label',text);label.append(n);return label;};
 const defaults={functions:'实际查看原图并保留全部功能、普通文字与数值',visualRequirements:'',creationControls:{style:'change',layout:'preserve',layoutRequirements:''},scope:'为每张所选图片生成一份整体视觉稿',maxCalls:1,stopCondition:'取得一份返回即停止；失败或未知时暂停本项并核对原调用'};
 const drafts=new Map(),candidateDrafts=new Map();let projectId,batchId,reviewId,busy=false,timer,visible=false,actionScope,itemEditors=new Map(),state={batches:[]};
 const own=()=>getProject()?.id===projectId;
 const currentBatch=()=>getProject()?.imageImport?.batches.find(b=>b.id===batchId);
 const data=()=>state.batches.find(b=>b.batchId===batchId);
 const currentReview=()=>data()?.reviews.find(r=>r.id===reviewId)??data()?.reviews.at(-1);
 const adopted=m=>m.candidates?.some(c=>c.id===m.selection?.candidateId);
 const key=()=>projectId+':'+batchId;
 const candidateKey=r=>`layerscene-batch-visual-candidates-${projectId}-${batchId}-${r.id}`;
 function pending(r){const k=candidateKey(r);if(!candidateDrafts.has(k)){let value;try{value=JSON.parse(localStorage.getItem(k)??'{}');}catch{}candidateDrafts.set(k,value&&typeof value==='object'?value:{});}return candidateDrafts.get(k);}
 function stageCandidate(r,itemId,candidateId){const choices={...pending(r),[itemId]:candidateId};localStorage.setItem(candidateKey(r),JSON.stringify(choices));candidateDrafts.set(candidateKey(r),choices);}
 function viewCandidate(r,m,candidateId){
  const scope={projectId,batchId},review=r.id;
  return onResult?.({pageId:m.source.pageId,batchId,candidateId,range:{kind:'batch',batchId,reviewId:review,itemId:m.itemId,approvalId:m.approvalId},onCandidateDraft:async value=>{
   if(!matchesScope(scope)||currentReview()?.id!==review)throw new Error('原批次总览已切换，请返回原范围核对');
   await refresh();
   if(!matchesScope(scope)||currentReview()?.id!==review)throw new Error('原批次总览已切换，请返回原范围核对');
   const member=currentReview().members.find(member=>member.itemId===m.itemId);
   if(!member?.candidates.some(c=>c.id===value.candidateId))throw new Error('候选不属于原总览图项与批准，请重新核对');
   stageCandidate(currentReview(),m.itemId,value.candidateId);
  }});
 }
 const heading=el('h2','界面创作 · 多项范围'),back=button('返回画布','back',onBack),status=el('p',null,'status'),form=el('div',null,'settings'),items=el('div',null,'items'),summary=el('p',null,'review-summary'),results=el('div',null,'results'),direction=el('section',null,'direction');
 const sort=el('select',null,'sort');for(const [value,label]of [['created','创建顺序'],['name','名称自然排序']]){const option=el('option',label);option.value=value;sort.append(option);}sort.value='created';
 const ordered=list=>sort.value==='name'?[...list].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true})):list;
 sort.onchange=()=>{cache();localStorage.setItem('layerscene-batch-visual-sort-'+projectId,sort.value);paintSettings();paintResults();};
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const review=button('保存设置并生成逐图总览','review',async()=>{cache();const d=drafts.get(key());await request('settings',{settings:d.settings,overrides:d.overrides});const value=await request('review',{itemIds:d.itemIds,mode:d.mode,representativeItemId:d.representativeItemId,continuationReviewId:d.continuationReviewId});reviewId=value.review.id;visibleStep='approval';paintSettings();paintResults();status.textContent='请核对各图生效设置、来源、范围、调用上限及停止条件，再一次确认。';});
 const generate=button('生图所选图片','generate',generateSelected);generate.className='primary';
 const quickMethod=el('select',null,'quick-method'),quickRequirements=el('textarea',null,'quick-requirements');
 for(const [value,text]of [['preserve','保留布局，更新风格'],['change','调整布局与风格']]){const o=el('option',text);o.value=value;quickMethod.append(o);}
 quickRequirements.rows=3;quickRequirements.maxLength=10000;quickRequirements.placeholder='例如：改为清爽的浅色扁平风格，保留原文字和功能';
 quickMethod.onchange=quickRequirements.oninput=()=>{cache();updateActions();};
 async function generateSelected(){
  cache();const d=drafts.get(key());
  if(!d.itemIds.length)throw new Error('请选择要生图的图片');
  const requirements=d.quickRequirements.trim()||'更新配色与视觉质感，保留原图的功能、文字和信息层级。';
  const layoutRequirements=d.quickMethod==='change'?(d.quickRequirements.trim()||'优化间距和对齐，沿用原图的信息层级。'):'';
  const settings={...defaults,visualRequirements:requirements,
   creationControls:{...defaults.creationControls,layout:d.quickMethod,layoutRequirements}};
  const saved=d.canvasDraft,signature=JSON.stringify([d.itemIds,settings]);
  const previous=data()?.reviews.find(r=>r.canvasOperationId===saved?.operationId);
  const placed=previous?.members.every(m=>m.candidates?.some(c=>c.canvasPlacement));
  if(!saved||saved.signature!==signature||placed||previous?.members.every(m=>['closed','failed'].includes(m.status)))d.canvasDraft={signature,operationId:crypto.randomUUID()};
  persistQuick(d);
  if(!data())await request('settings',{settings,overrides:d.overrides});
  const {review:r}=await request('review',{itemIds:d.itemIds,mode:'direct',canvasOperationId:d.canvasDraft.operationId,canvasSettings:settings});
  reviewId=r.id;
  if(!r.confirmedAt)await request('approve',{reviewId:r.id,reviewDigest:r.digest,confirmed:true,authorizationEvidence:'用户点击批量生图，确认每个所选页面一张并放入各自画布'});
  visibleStep='execution';paintResults();schedule();
  if(r.totalMaxCalls)await request('advance',{reviewId:r.id});
  status.textContent=r.totalMaxCalls?'':'所选图片已有任务，可在各图查看原请求。';
  paintResults();schedule();
 }
 const adoptDirection=button('采用代表方向并审阅剩余范围与预算','adopt',async()=>{const r=currentReview(),m=r.members[0];const value=await request('adopt',{reviewId:r.id,reviewDigest:r.digest,candidateId:m.selection.candidateId,confirmed:true,confirmationEvidence:'用户明确采用已选代表界面的具体视觉版本，进入剩余图项范围与预算审阅'});reviewId=value.review.id;visibleStep=value.review.confirmedAt?'execution':'approval';paintSettings();paintResults();status.textContent=value.review.phase==='remaining'?'代表方向已采用。请核对剩余图项各自的功能、布局、风格依据和调用上限，再确认预算。':'本批次的代表方向已采用。';});
 const approve=button('一次确认本总览范围与预算','approve',async()=>{const r=currentReview();if(!r)throw new Error('请先生成逐图总览');await request('approve',{reviewId:r.id,reviewDigest:r.digest,confirmed:true,authorizationEvidence:'用户在批量总览明确点击一次确认，已核对每张图的来源、生效设置、范围、逐图与合计调用上限及停止条件'});status.textContent='本总览已确认，可提交所选图项。';visibleStep='execution';paintResults();});
 const advance=button('提交尚未开始的图项','advance',async()=>{const r=currentReview();if(!r)throw new Error('请先生成并确认总览');await request('advance',{reviewId:r.id});status.textContent='已处理可提交的图项。已有请求可在对应图项核对。';paintResults();schedule();});
 const choose=button('一次明确选用所选候选','select',async()=>{const selections=[];for(const select of results.querySelectorAll('select'))if(select.value)selections.push({itemId:select.dataset.itemId,candidateId:select.value});if(!selections.length)throw new Error('请先选择至少一个图项的候选');await request('select',{reviewId:currentReview().id,selections,confirmed:true,confirmationEvidence:'用户在批次总览预览比较后，明确点击一次选用所选各图候选'});status.textContent='所选视觉稿已采用并保存，可从组件制作明确开始分析。';paintResults();});
 let visibleStep='settings';const steps=el('nav'),stepButtons={},next=el('p',null,'next-step'),settingsStage=el('section',null,'settings-stage'),inspection=el('section',null,'overview-stage'),settingsTitle=el('h3','1 · 设置','settings-title'),stageTitle=el('h3',null,'stage-title'),approvalActions=el('div'),executionActions=el('div');settingsTitle.tabIndex=stageTitle.tabIndex=-1;
 steps.className='visual-steps';steps.setAttribute('aria-label','批量创作步骤');settingsStage.className=inspection.className='batch-visual-stage';
 for(const [id,label]of [['settings','1 · 设置'],['approval','2 · 总览确认'],['execution','3 · 制作与结果选用']]){const n=button(label,'step-'+id,()=>{visibleStep=id;showStep();});stepButtons[id]=n;steps.append(n);}
 const advanced=el('details');advanced.append(el('summary','高级批量设置'),form,review);
 settingsStage.append(settingsTitle,field('处理方式',quickMethod),field('补充要求（可选）',quickRequirements),items,generate,advanced);
 approvalActions.append(el('p','核对上方各图的生效设置、来源、范围与额度，再一次确认本总览。'),approve);
 const manualAdoption=el('div');manualAdoption.append(el('h4','预览并明确选用结果'),el('p','在上方各图选择需要采用的候选，再一次明确选用。'),choose,adoptDirection);
 executionActions.append(advance,manualAdoption);
 inspection.append(stageTitle,summary,direction,results,approvalActions,executionActions);
 root.append(heading,back,status,field('图项排序',sort),steps,next,settingsStage,inspection);
 function updateActions(){
  const r=currentReview(),candidates=r?.members.some(m=>m.candidates?.length),unknown=r?.members.some(m=>m.status==='unknown');
  const d=drafts.get(key()),quick=!!r?.canvasOperationId,placed=quick?r.members.filter(m=>m.candidates?.some(c=>c.canvasPlacement)).length:0;
  adoptDirection.hidden=r?.phase!=='representative'||!!r.adoption;adoptDirection.disabled=busy||!r?.members[0]?.selection;review.disabled=busy;approve.disabled=busy||!r||!!r.confirmedAt;advance.disabled=busy||!r?.confirmedAt||!r.members.some(m=>!m.submittedAt&&['approved','failed'].includes(m.status));choose.disabled=busy||!candidates;
  generate.disabled=busy||!d?.itemIds.length;generate.textContent=`生图 · ${d?.itemIds.length??0} 张`;
  advance.hidden=quick&&!r.members.some(m=>!m.submittedAt&&['approved','failed'].includes(m.status));
  manualAdoption.hidden=quick;
  if(quick){next.textContent=`已放入画布 ${placed}/${r.members.length} 张${unknown?'，待核对的图片见下方':''}。`;}
  steps.hidden=!r;
  stepButtons.approval.hidden=quick;
  stepButtons.execution.textContent=quick?'生图结果':'3 · 制作与结果选用';
  stepButtons.settings.disabled=busy;stepButtons.approval.disabled=busy||!r;stepButtons.execution.disabled=busy||!r?.confirmedAt;
  for(const n of results.querySelectorAll('select'))n.disabled=busy||visibleStep!=='execution';
  if(!quick)next.textContent=!r?'':!r.confirmedAt?'下一步：在总览核对所选图项、范围与总额度，然后一次确认。':unknown?'下一步：核对原请求的未知结果；原请求和额度继续保留。':r.members.length&&r.members.every(adopted)?(r.phase==='representative'&&!r.adoption?'下一步：明确采用代表方向，再核对剩余界面的范围与预算。':'所选各图的采用结果已保存，可从组件制作明确开始分析。'):candidates?r.members.some(adopted)?'下一步：预览其余图项候选，选择后一次明确选用。':'下一步：预览各图候选，选择后一次明确选用。':'下一步：提交已确认图项；已有请求可在此核对进度，也可返回画布。';
 }
 function showStep(){settingsStage.hidden=visibleStep!=='settings';inspection.hidden=visibleStep==='settings';approvalActions.hidden=visibleStep!=='approval';executionActions.hidden=visibleStep!=='execution';stageTitle.textContent=currentReview()?.canvasOperationId?'生图结果':visibleStep==='approval'?'2 · 总览确认':'3 · 制作与结果选用';for(const [id,n]of Object.entries(stepButtons))n.setAttribute('aria-current',String(id===visibleStep));updateActions();}
 const matchesScope=s=>getProject()?.id===s.projectId&&projectId===s.projectId&&batchId===s.batchId;
 async function act(fn){if(busy)return;busy=true;const scope={projectId,batchId},previousStep=visibleStep,previousFocus=document.activeElement;actionScope=scope;updateActions();try{await fn();}catch(e){if(matchesScope(scope)){status.textContent=e.message+'。设置与已有结果保留，可返回画布。';if(e.partialSubmission)await refresh().catch(()=>{});}}finally{busy=false;actionScope=null;updateActions();if(visible&&matchesScope(scope)&&!root.hidden){const focus=previousStep!==visibleStep||!previousFocus?.isConnected?(visibleStep==='settings'?settingsTitle:stageTitle):previousFocus;let shown=true;for(let node=focus;node;node=node.parentElement)if(node.hidden)shown=false;if(focus?.isConnected&&!focus.disabled&&shown)focus.focus();}}}
 async function request(action,body){const scope=actionScope??{projectId,batchId};if(!matchesScope(scope))throw new Error('已切换批次，请核对原批次结果');const id=scope.projectId,source=scope.batchId,value=await api(`/api/projects/${id}/batch-visual/${action}`,{batchId:source,...body});if(!matchesScope(scope))throw new Error('已切换批次，原操作结果保留在原工程');acceptProject(value.project);state={batches:getProject().batchVisualCreation?.batches??[]};if(value.batch)state.batches=state.batches.map(b=>b.batchId===source?value.batch:b);return value;}
 const quickKey=()=>`layerscene-batch-visual-quick-${key()}`;
 function persistQuick(d){localStorage.setItem(quickKey(),JSON.stringify({quickMethod:d.quickMethod,quickRequirements:d.quickRequirements,canvasDraft:d.canvasDraft,itemIds:d.itemIds}));}
 function cache(){const d=drafts.get(key());if(!d)return;d.itemIds=[...itemEditors].filter(([,e])=>e.selected.checked).map(([id])=>id);if(!d.itemIds.includes(d.representativeItemId))d.representativeItemId=d.itemIds[0];d.quickMethod=quickMethod.value||'preserve';d.quickRequirements=quickRequirements.value;persistQuick(d);}
 function summaryText(value){return `功能：${value.functions??''}；尺寸：${value.width??'沿用原图'} × ${value.height??'沿用原图'}；风格：${value.creationControls?.style==='preserve'?'保留':'修改'} ${value.visualRequirements??''}；布局：${value.creationControls?.layout==='preserve'?'保留':'调整'} ${value.creationControls?.layoutRequirements??''}；细节：${value.detailTarget?.description??'整体创作'}；范围：${value.scope}；调用上限：${value.maxCalls}；停止：${value.stopCondition}；参考：${(value.referenceBindings??[]).map(b=>`${b.referenceId} / ${b.purpose} / ${b.scope}`).join('；')}；风格依据：${value.savedStyleId??'本次要求'}`;}
 function editSettings(itemId){
  cache();const d=drafts.get(key()),item=currentBatch().items.find(i=>i.id===(itemId??d.itemIds[0])&&i.status==='imported')??currentBatch().items.find(i=>i.status==='imported');
  if(!item)throw new Error('请先导入图片');
  const scope={projectId,batchId},effective={...d.settings,...d.overrides[itemId],creationControls:{...d.settings.creationControls,...d.overrides[itemId]?.creationControls}},page=getProject().pages.find(p=>p.id===item.pageId);
  return onEditSettings?.({batchId,pageId:item.pageId,itemId,...(!itemId?{dimensionPolicy:effective.width!==undefined||effective.height!==undefined?'explicit':'source'}:{}),settings:{source:{kind:'current-image',referenceId:item.referenceId},mode:'visual-draft',range:{kind:'single',pageIds:[item.pageId]},input:{width:page.width,height:page.height,...effective,detailTarget:effective.detailTarget??null,pageId:item.pageId,structureReferenceId:item.referenceId},approval:effective},onSettings:async value=>{
   if(!matchesScope(scope))throw new Error('原批次已切换，请返回原工程核对');
   const {pageId,structureReferenceId,...input}=value.input,allowed=['width','height','functions','visualRequirements','creationControls','referenceBindings','referenceResolutions','savedStyleId','detailTarget','preservation'];
   const setting=Object.fromEntries(allowed.filter(k=>input[k]!==undefined).map(k=>[k,input[k]]));Object.assign(setting,{scope:value.approval.scope,maxCalls:value.approval.maxCalls,stopCondition:value.approval.stopCondition});
   if(itemId)d.overrides[itemId]=setting;else d.settings=setting;
   await request('settings',{settings:d.settings,overrides:d.overrides});
  }});
 }
 function paintSettings(fromImport=false){
  const saved=data(),r=currentReview();let d=drafts.get(key());
  const importedIds=currentBatch().items.filter(i=>i.status==='imported').map(i=>i.id);
  if(!fromImport&&r?.phase==='remaining'&&d?.continuationReviewId!==r.id)d={settings:structuredClone(r.settings),overrides:structuredClone(r.overrides),itemIds:r.members.map(m=>m.itemId),mode:'direct',continuationReviewId:r.id};
  d??={settings:{...defaults,...saved?.settings},overrides:saved?.overrides??{},mode:r?.phase==='direct'?'direct':saved?.settings?.savedStyleId?'saved-style':'representative',representativeItemId:r?.phase==='representative'?r.members[0].itemId:undefined,itemIds:fromImport?importedIds:r?.plannedItemIds??importedIds};
  d.representativeItemId??=d.itemIds[0];drafts.set(key(),d);
  if(d.quickMethod===undefined){let stored;try{stored=JSON.parse(localStorage.getItem(quickKey())||'null');}catch{};d.quickMethod=stored?.quickMethod??'preserve';d.quickRequirements=stored?.quickRequirements??saved?.settings?.visualRequirements??'';d.canvasDraft=stored?.canvasDraft;if(!r&&Array.isArray(stored?.itemIds))d.itemIds=stored.itemIds.filter(id=>currentBatch().items.some(i=>i.id===id&&i.status==='imported'));}
  quickMethod.value=d.quickMethod;quickRequirements.value=d.quickRequirements;
  form.replaceChildren();const mode=el('select',null,'mode');for(const [value,label]of [['representative','新风格：先确认一张代表界面（推荐）'],['direct','直接批量：按当前方向处理全部所选界面'],['saved-style','已有满意风格：直接批量']]){const o=el('option',label);o.value=value;mode.append(o);}mode.value=d.mode;mode.disabled=!!d.continuationReviewId;mode.onchange=()=>{cache();d.mode=mode.value;paintSettings();};const representative=el('select',null,'representative');for(const item of currentBatch().items.filter(i=>i.status==='imported'&&d.itemIds.includes(i.id))){const o=el('option',item.name);o.value=item.id;representative.append(o);}representative.value=d.representativeItemId??'';representative.onchange=()=>{d.representativeItemId=representative.value;};representative.disabled=d.mode!=='representative';form.append(field('批量方式',mode),field('代表界面（默认推荐第一张，可更换）',representative),el('p',d.mode==='representative'?'本次仅准备代表界面；采用具体视觉版本后，再核对剩余界面的范围与预算。':'所选界面将按逐图总览一次确认；请核对共同风格方向。'));form.append(el('h3','统一设置'),el('p',summaryText(d.settings)),button('编辑统一设置','edit-shared',()=>editSettings()));items.replaceChildren();itemEditors=new Map();
  for(const item of ordered(currentBatch().items.filter(i=>i.status==='imported'&&(!d.continuationReviewId||r.members.some(m=>m.itemId===i.id))))){
   const card=el('article'),selected=el('input',null,'item-'+item.id);selected.type='checkbox';selected.checked=d.itemIds.includes(item.id);
   const effective={...d.settings,...d.overrides[item.id],creationControls:{...d.settings.creationControls,...d.overrides[item.id]?.creationControls}};
   selected.onchange=()=>{cache();paintSettings();updateActions();};const options=el('details');
   options.append(el('summary','本图高级设置'),el('p',d.overrides[item.id]?'设置来源：本图覆盖':'设置来源：统一设置'),el('p',summaryText(effective)),button('编辑本图完整设置','edit-'+item.id,()=>editSettings(item.id)));
   if(d.overrides[item.id])options.append(button('使用统一设置','reset-'+item.id,async()=>{cache();delete d.overrides[item.id];await request('settings',{settings:d.settings,overrides:d.overrides});paintSettings();}));
   card.className='card';card.append(field(item.name,selected),options);
   items.append(card);itemEditors.set(item.id,{selected});
  }
 }
 const labels={review:'待确认',approved:'已确认，尚未提交',submitting:'正在提交',queued:'已排队，尚未实际开始',running:'正在执行',dispatched:'已领取实际调用，等待原返回',completed:'已完成，等待明确选用',failed:'本项失败，核对原因后继续',closed:'已结束等待，未生图',unknown:'结果未知，先核对原请求'};
 function paintResults(){
  const r=currentReview(),selected=r?pending(r):{};results.replaceChildren();direction.replaceChildren();direction.hidden=!r?.representative;if(r?.representative){const basis=r.representative,image=el('img');image.src=`/api/projects/${projectId}/visual-images/${basis.candidateId}`;image.alt=`已采用代表方向：${basis.name} · 版本 ${basis.version}`;image.style.width='100%';image.style.height='220px';image.style.objectFit='contain';image.className='batch-visual-preview';const details=el('details');details.append(el('summary','代表方向来源版本'),el('p',JSON.stringify(basis)));direction.append(el('h4',`已采用代表方向：${basis.name} · 版本 ${basis.version}`),image,details);}
  summary.textContent=r?`${r.phase==='representative'?'代表界面':r.phase==='remaining'?'剩余界面':r.phase==='saved-style'?'已有满意风格':'直接批量'} · ${r.confirmedAt?'已确认':'待确认'} · ${r.members.length} 张图 · 总调用上限：${r.totalMaxCalls}；每图额度分别分配，原调用记录保留。${r.phase==='representative'?`剩余 ${r.plannedItemIds.length-1} 张图，采用方向后另行核对范围与预算。`:r.representative?`风格依据：${r.representative.name} · 版本 ${r.representative.version}；各图功能与布局独立保留。`:''}`:'尚未生成逐图总览。';
  summary.hidden=!!r?.canvasOperationId;
  for(const m of ordered(r?.members??[])){
   const card=el('article');card.className='card batch-visual-result';const original=el('img');original.src=`/api/projects/${projectId}/image-import-source/${batchId}?itemId=${encodeURIComponent(m.itemId)}`;original.alt='原图：'+m.name;original.className='batch-visual-preview';
   if(r.canvasOperationId){
    const placed=m.candidates?.find(c=>c.canvasPlacement);
    card.append(el('h3',m.name),el('p',placed?'已放入对应画布':m.priorRequestId?m.error:
     m.candidates?.length?(m.status==='completed'?'原结果已保存为候选，可打开查看。':'图片已返回，等待放入画布'):(labels[m.status]??m.status)+(m.error?'：'+m.error:'')));
    if(placed)card.append(button('打开对应画布','page-'+m.itemId,()=>{onPage(m.source.pageId);onBack();}));
    else if(m.priorRequestId||m.requestId&&(m.submittedAt||m.status==='unknown')){
     const target={projectId,batchId},requestId=m.priorRequestId??m.requestId,k=projectId+':'+batchId+':'+requestId;
     if(!requestControls.has(k))requestControls.set(k,originalTaskActions({api,base:`/api/projects/${projectId}`,stage:'visual',requestId,pageId:m.source.pageId,
      prefix:'batch-visual-original-'+m.itemId,isCurrent:()=>visible&&matchesScope(target),refresh}));
     card.append(requestControls.get(k));
    }
    if(!placed&&m.status==='completed'&&m.candidates?.length)
     card.append(button('查看原结果','result-'+m.itemId,()=>viewCandidate(r,m,m.candidates.at(-1).id)));
    results.append(card);continue;
   }
   const source=el('details');source.append(el('summary','来源版本与冻结要求'),el('p',JSON.stringify(m.source)),el('p',JSON.stringify(m.input)));
   card.append(el('h3',m.name),original,el('p',`${adopted(m)?'已采用，可供后续分析':labels[m.status]??m.status}${m.error?'：'+m.error:''}${m.execution?.queueReason?'；'+m.execution.queueReason:''}`),el('p',`风格：${m.input.creationControls.style==='change'?'修改':'保留'}；${m.input.visualRequirements}。布局：${m.input.creationControls.layout==='change'?'修改':'保留'}；${m.input.creationControls.layoutRequirements}`),el('p',`设置来源：${r.overrides[m.itemId]?'本图覆盖':'统一设置'}`),el('p',`细节目标：${m.input.detailTarget?.description??'整体创作'}`),el('p',`功能与内容：${m.input.functions}；目标：${m.input.width} × ${m.input.height}`),el('p',`范围：${m.effective.scope}；每图调用上限：${m.effective.maxCalls}；已调用：${m.callsUsed??0}；停止条件：${m.effective.stopCondition}`),el('p',`参考：${m.input.savedStyle?.name??''} ${(m.input.referenceBindings??[]).map(b=>`${b.reference?.name??b.referenceId} / ${b.purpose} / ${b.scope}`).join('；')}`),source);
   card.append(el('p',`提交：${m.submittedAt??'尚未提交'}；实际开始：${m.execution?.startedAt??'尚未开始'}；结束：${m.execution?.endedAt??'尚未结束'}`));
   if(m.requestId&&(m.submittedAt||['submitting','queued','running','dispatched','unknown'].includes(m.status))){
    const target={projectId,batchId};
    const key=projectId+':'+batchId+':'+m.requestId;
    if(!requestControls.has(key))requestControls.set(key,originalTaskActions({api,base:`/api/projects/${projectId}`,stage:'visual',requestId:m.requestId,pageId:m.source.pageId,
     prefix:'batch-visual-original-'+m.itemId,isCurrent:()=>visible&&matchesScope(target),refresh}));
    card.append(requestControls.get(key));
   }
   const choice=el('select',null,'candidate-'+m.itemId);choice.dataset.itemId=m.itemId;const empty=el('option','暂不选用此项');empty.value='';choice.append(empty);
   const candidateLabel=id=>{const index=(m.candidates??[]).findIndex(c=>c.id===id),candidate=m.candidates?.[index];return candidate?`版本 ${index+1} · ${new Date(candidate.createdAt).toLocaleString()}`:'历史候选';};
   for(const c of m.candidates??[]){const image=el('img');image.src=`/api/projects/${projectId}/visual-images/${c.id}`;image.alt='候选：'+m.name;image.className='batch-visual-preview';card.append(image);source.append(el('p',`${candidateLabel(c.id)} · 候选 ${c.id}`));const o=el('option',candidateLabel(c.id));o.value=c.id;choice.append(o);}
   choice.value=Object.hasOwn(selected,m.itemId)?(m.candidates?.some(c=>c.id===selected[m.itemId])?selected[m.itemId]:''):(adopted(m)?m.selection.candidateId:'');choice.onchange=()=>stageCandidate(r,m.itemId,choice.value);const view=button('查看与修订本图候选','result-'+m.itemId,()=>viewCandidate(r,m,choice.value||m.candidates.at(-1)?.id)),candidateStatus=el('p',m.candidates?.length?'可在同一候选界面比较与修订，选择本图待选候选后返回；在此总览一次明确选用。':m.submittedAt||m.status==='unknown'?'候选尚未保存，可在本图核对原请求。':m.approvalId?'本图已确认范围与预算，可提交生成。':'本图尚未确认范围与预算，且没有已保存候选；请先明确确认并提交。','candidate-status-'+m.itemId);view.disabled=!m.candidates?.length;view.setAttribute('aria-describedby',candidateStatus.id);card.append(field('本图待选候选（在总览一次选用）',choice),candidateStatus,el('p',m.selection?`已采用 ${candidateLabel(m.selection.candidateId)}，可供后续分析`:'生成结果保留为候选，等待明确选用'),view,button('打开对应界面','page-'+m.itemId,()=>{onPage(m.source.pageId);onBack();}));results.append(card);
  }
  showStep();
 }
 async function refresh(){const id=projectId,batch=batchId,value=await api(`/api/projects/${id}/batch-visual`);if(matchesScope({projectId:id,batchId:batch})){state=value;const r=currentReview();if(r?.canvasOperationId&&r.members.some(m=>m.candidates?.some(c=>c.canvasPlacement&&!getProject().versions.some(v=>v.id===c.canvasPlacement.versionId)))){const p=await api(`/api/projects/${id}`);if(matchesScope({projectId:id,batchId:batch}))acceptProject(p);}if(matchesScope({projectId:id,batchId:batch}))paintResults();}}
 function schedule(){clearTimeout(timer);if(visible)timer=setTimeout(async()=>{try{if(!busy)await refresh();}catch(e){if(own())status.textContent=e.message;}schedule();},1500);}
 return {async open(options={}){projectId=getProject().id;sort.value=localStorage.getItem('layerscene-batch-visual-sort-'+projectId)??'created';batchId=options.batchId??batchId;reviewId=options.reviewId;visible=true;const scope={projectId,batchId};await refresh();if(!visible||!matchesScope(scope)||!currentBatch())return;const r=currentReview(),fromImport=options.fromImport&&!r?.canvasOperationId;reviewId=r?.id;visibleStep=fromImport?'settings':r?.confirmedAt?'execution':r?'approval':'settings';heading.textContent=`界面创作 · ${currentBatch().items.length} 项图片范围`;paintSettings(fromImport);paintResults();schedule();back.focus();},returnToSettings(){visibleStep='settings';showStep();settingsTitle.focus();},close(){if(visible)cache();visible=false;clearTimeout(timer);}};
}
