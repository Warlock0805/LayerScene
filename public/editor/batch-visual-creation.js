export function initBatchVisualCreation({root,api,getProject,acceptProject,onBack,onPage,onAnalyze}) {
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id='batch-visual-'+id;return n;};
 const button=(text,id,fn)=>{const n=el('button',text,id);n.type='button';n.onclick=()=>{if(!n.disabled)return act(fn);};return n;};
 const field=(text,n)=>{const label=el('label',text);label.append(n);return label;};
 const defaults={functions:'实际查看原图并保留全部功能、普通文字与数值',visualRequirements:'',creationControls:{style:'change',layout:'preserve',layoutRequirements:''},referenceBindings:[],scope:'为每张所选图片生成一份整体视觉稿',maxCalls:1,stopCondition:'取得一份返回即停止；失败或未知时暂停本项并核对原调用'};
 const drafts=new Map();let projectId,batchId,reviewId,busy=false,timer,visible=false,actionScope,settingsEditor,itemEditors=new Map(),state={batches:[]};
 const own=()=>getProject()?.id===projectId;
 const currentBatch=()=>getProject()?.imageImport?.batches.find(b=>b.id===batchId);
 const data=()=>state.batches.find(b=>b.batchId===batchId);
 const currentReview=()=>data()?.reviews.find(r=>r.id===reviewId)??data()?.reviews.at(-1);
 const adopted=m=>m.candidates?.some(c=>c.id===m.selection?.candidateId);
 const key=()=>projectId+':'+batchId;
 const heading=el('h2','批量风格与布局创作'),back=button('返回画布','back',onBack),status=el('p',null,'status'),form=el('div',null,'settings'),items=el('div',null,'items'),summary=el('p',null,'review-summary'),results=el('div',null,'results');
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const review=button('保存设置并生成逐图总览','review',async()=>{cache();const d=drafts.get(key());await request('settings',{settings:d.settings,overrides:d.overrides});const value=await request('review',{itemIds:d.itemIds});reviewId=value.review.id;visibleStep='approval';paintResults();status.textContent='请核对各图生效设置、来源、范围、调用上限及停止条件，再一次确认。';});
 const approve=button('一次确认本总览范围与预算','approve',async()=>{const r=currentReview();if(!r)throw new Error('请先生成逐图总览');await request('approve',{reviewId:r.id,reviewDigest:r.digest,confirmed:true,authorizationEvidence:'用户在批量总览明确点击一次确认，已核对每张图的来源、生效设置、范围、逐图与合计调用上限及停止条件'});status.textContent='本总览已确认，可提交所选图项。';visibleStep='execution';paintResults();});
 const advance=button('提交已确认图项 / 核对原请求','advance',async()=>{const r=currentReview();if(!r)throw new Error('请先生成并确认总览');await request('advance',{reviewId:r.id});status.textContent='各项已独立提交或核对。失败与未知项按原请求处理，其他独立项继续。';paintResults();schedule();});
 const choose=button('一次明确选用所选候选','select',async()=>{const selections=[];for(const select of results.querySelectorAll('select'))if(select.value)selections.push({itemId:select.dataset.itemId,candidateId:select.value});if(!selections.length)throw new Error('请先选择至少一个图项的候选');await request('select',{reviewId:currentReview().id,selections,confirmed:true,confirmationEvidence:'用户在批次总览预览比较后，明确点击一次选用所选各图候选'});status.textContent='所选视觉稿已采用并保存，可供后续批量分析使用。';paintResults();});
 let visibleStep='settings';const steps=el('nav'),stepButtons={},next=el('p',null,'next-step'),settingsStage=el('section',null,'settings-stage'),inspection=el('section',null,'overview-stage'),stageTitle=el('h3'),approvalActions=el('div'),executionActions=el('div');
 steps.className='visual-steps';steps.setAttribute('aria-label','批量创作步骤');settingsStage.className=inspection.className='batch-visual-stage';
 for(const [id,label]of [['settings','1 · 设置'],['approval','2 · 总览确认'],['execution','3 · 制作与结果选用']]){const n=button(label,'step-'+id,()=>{visibleStep=id;showStep();});stepButtons[id]=n;steps.append(n);}
 settingsStage.append(el('h3','1 · 设置'),el('p','选择本批次图项，设置统一风格与布局及单图覆盖，然后生成本次逐图总览。'),form,items,review);
 approvalActions.append(el('p','核对上方各图的生效设置、来源、范围与额度，再一次确认本总览。'),approve);
 executionActions.append(el('h4','已确认图项的制作'),advance,el('h4','预览并明确选用结果'),el('p','在上方各图选择需要采用的候选，再一次明确选用。'),choose);
 inspection.append(stageTitle,summary,results,approvalActions,executionActions);root.append(button('批量分析明确选用的结果','analyze',()=>onAnalyze?.(batchId)));
 root.append(heading,back,status,steps,next,settingsStage,inspection);
 function updateActions(){
  const r=currentReview(),candidates=r?.members.some(m=>m.candidates?.length),unknown=r?.members.some(m=>m.status==='unknown');
  review.disabled=busy;approve.disabled=busy||!r||!!r.confirmedAt;advance.disabled=busy||!r?.confirmedAt;choose.disabled=busy||!candidates;
  stepButtons.settings.disabled=busy;stepButtons.approval.disabled=busy||!r;stepButtons.execution.disabled=busy||!r?.confirmedAt;
  for(const n of results.querySelectorAll('select'))n.disabled=busy||visibleStep!=='execution';
  next.textContent=!r?'下一步：完成设置并生成逐图总览。':!r.confirmedAt?'下一步：在总览核对所选图项、范围与总额度，然后一次确认。':unknown?'下一步：核对原请求的未知结果；原请求和额度继续保留。':r.members.length&&r.members.every(adopted)?'所选各图的采用结果已保存，可继续批量分析。':candidates?r.members.some(adopted)?'下一步：预览其余图项候选，选择后一次明确选用。':'下一步：预览各图候选，选择后一次明确选用。':'下一步：提交已确认图项；已有请求可在此核对进度，也可返回画布。';
 }
 function showStep(){settingsStage.hidden=visibleStep!=='settings';inspection.hidden=visibleStep==='settings';approvalActions.hidden=visibleStep!=='approval';executionActions.hidden=visibleStep!=='execution';stageTitle.textContent=visibleStep==='approval'?'2 · 总览确认':'3 · 制作与结果选用';for(const [id,n]of Object.entries(stepButtons))n.setAttribute('aria-current',String(id===visibleStep));updateActions();}
 const matchesScope=s=>getProject()?.id===s.projectId&&projectId===s.projectId&&batchId===s.batchId;
 async function act(fn){if(busy)return;busy=true;const scope={projectId,batchId};actionScope=scope;updateActions();try{await fn();}catch(e){if(matchesScope(scope))status.textContent=e.message+'。设置与已有结果保留，可返回画布。';}finally{busy=false;actionScope=null;updateActions();}}
 async function request(action,body){const scope=actionScope??{projectId,batchId};if(!matchesScope(scope))throw new Error('已切换批次，请核对原批次结果');const id=scope.projectId,source=scope.batchId,value=await api(`/api/projects/${id}/batch-visual/${action}`,{batchId:source,...body});if(!matchesScope(scope))throw new Error('已切换批次，原操作结果保留在原工程');acceptProject(value.project);state={batches:getProject().batchVisualCreation?.batches??[]};if(value.batch)state.batches=state.batches.map(b=>b.batchId===source?value.batch:b);return value;}
 function editor(prefix,value) {
  const box=el('section'),controls={},select=(name,values,initial)=>{const n=el('select',null,prefix+'-'+name);for(const [v,label]of values){const o=el('option',label);o.value=v;n.append(o);}n.value=initial;return n;};
  for(const [name,label]of [['functions','页面功能与内容要求'],['visualRequirements','风格要求'],['layoutRequirements','布局要求'],['scope','探索范围'],['maxCalls','此图最多实际调用次数（含失败与未知）'],['stopCondition','停止条件']]){
   const n=el(name==='maxCalls'?'input':'textarea',null,prefix+'-'+name);n.value=String(name==='layoutRequirements'?value.creationControls?.layoutRequirements??'':value[name]??'');if(name==='maxCalls'){n.type='number';n.min=1;n.max=20;}controls[name]=n;box.append(field(label,n));
  }
  controls.style=select('style',[['change','修改风格'],['preserve','保留风格']],value.creationControls?.style??'change');controls.layout=select('layout',[['preserve','保留布局'],['change','修改布局']],value.creationControls?.layout??'preserve');
  box.append(field('风格控制',controls.style),field('布局控制',controls.layout));
  controls.savedStyle=select('saved-style',[['','使用本次风格要求与参考'],...(getProject().savedStyles?.styles??[]).map(s=>[s.id,s.name])],value.savedStyleId??'');box.append(field('已保存风格',controls.savedStyle));
  const refs=el('div'),conflicts=el('div'),bindings=(value.referenceBindings??[]).map(b=>({...b}));let resolutions=(value.referenceResolutions??[]).map(r=>({...r}));
  const groupKey=b=>b.purpose+':'+b.scope.replace(/\s/g,'').toLowerCase();
  const renderConflicts=()=>{conflicts.replaceChildren();const groups=new Map();for(const b of bindings){const k=groupKey(b);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(b);}let i=0;for(const group of groups.values()){if(new Set(group.map(b=>b.referenceId)).size<2)continue;const b=group[0],choice=select('primary-'+i++,[['','请选择主要参考'],...group.map(v=>[v.referenceId,getProject().referencePlanning?.references.find(r=>r.id===v.referenceId)?.name??v.referenceId])],resolutions.find(r=>groupKey(r)===groupKey(b))?.referenceId??'');choice.onchange=()=>{resolutions=resolutions.filter(r=>groupKey(r)!==groupKey(b));if(choice.value)resolutions.push({purpose:b.purpose,scope:b.scope,referenceId:choice.value});};conflicts.append(field('同用途、同范围的主要参考：'+b.scope,choice));}};
  const renderRefs=()=>{refs.replaceChildren();for(const [i,b]of bindings.entries()){
   const row=el('div'),source=select('reference-'+i,[['','请选择参考图'],...(getProject().referencePlanning?.references??[]).filter(r=>!r.deletedAt).map(r=>[r.id,r.name])],b.referenceId??''),purpose=select('purpose-'+i,[['style','风格'],['layout','布局'],['component','局部组件']],b.purpose??'style'),scope=el('input'),notes=el('input');scope.value=b.scope??'整个界面';notes.value=b.notes??'';
   source.onchange=()=>{b.referenceId=source.value;renderConflicts();};purpose.onchange=()=>{b.purpose=purpose.value;renderConflicts();};scope.oninput=()=>{b.scope=scope.value;renderConflicts();};notes.oninput=()=>b.notes=notes.value;
   row.append(field('参考图',source),field('用途',purpose),field('范围',scope),field('要求',notes),button('移除此用途',prefix+'-remove-'+i,()=>{bindings.splice(i,1);renderRefs();}));refs.append(row);
  }renderConflicts();};renderRefs();
  box.append(el('p','多张参考分别标注用途和适用范围；原图始终作为本图功能内容依据。'),refs,conflicts,button('增加参考用途',prefix+'-add-reference',()=>{bindings.push({referenceId:'',purpose:'style',scope:'整个界面',notes:''});renderRefs();}));
  return {box,value(){return {functions:controls.functions.value,visualRequirements:controls.visualRequirements.value,creationControls:{style:controls.style.value,layout:controls.layout.value,layoutRequirements:controls.layoutRequirements.value},scope:controls.scope.value,maxCalls:Number(controls.maxCalls.value),stopCondition:controls.stopCondition.value,referenceBindings:bindings.map(b=>({...b})),referenceResolutions:resolutions.map(r=>({...r})),savedStyleId:controls.savedStyle.value};}};
 }
 function cache(){if(!settingsEditor)return;const overrides={},itemIds=[];for(const [id,e]of itemEditors){if(e.selected.checked)itemIds.push(id);if(e.override.checked)overrides[id]=e.editor.value();}drafts.set(key(),{settings:settingsEditor.value(),overrides,itemIds});}
 function paintSettings(){
  const saved=data(),d=drafts.get(key())??{settings:{...defaults,...saved?.settings},overrides:saved?.overrides??{},itemIds:currentReview()?.members.map(m=>m.itemId)??currentBatch().items.filter(i=>i.status==='imported').map(i=>i.id)};
  form.replaceChildren();settingsEditor=editor('shared',d.settings);form.append(el('h3','统一设置'),settingsEditor.box);items.replaceChildren();itemEditors=new Map();
  for(const item of currentBatch().items.filter(i=>i.status==='imported')){
   const card=el('article'),selected=el('input',null,'item-'+item.id),override=el('input',null,'override-'+item.id);selected.type=override.type='checkbox';selected.checked=d.itemIds.includes(item.id);override.checked=!!d.overrides[item.id];
   const value={...d.settings,...d.overrides[item.id],creationControls:{...d.settings.creationControls,...d.overrides[item.id]?.creationControls}},itemEditor=editor('item-'+item.id,value);itemEditor.box.hidden=!override.checked;
   override.onchange=()=>{itemEditor.box.hidden=!override.checked;};
   card.className='card';card.append(field(item.name,selected),field('为此图单独覆盖设置',override),itemEditor.box);items.append(card);itemEditors.set(item.id,{selected,override,editor:itemEditor});
  }
 }
 const labels={review:'待确认',approved:'已确认，尚未提交',submitting:'正在提交',queued:'已排队，尚未实际开始',running:'正在执行',dispatched:'已领取实际调用，等待原返回',completed:'已完成，等待明确选用',failed:'本项失败，核对原因后继续',unknown:'结果未知，先核对原请求'};
 function paintResults(){
  const r=currentReview(),selected=new Map(Array.from(results.querySelectorAll('select'),n=>[n.dataset.itemId,n.value]));results.replaceChildren();
  summary.textContent=r?`${r.confirmedAt?'已确认':'待确认'} · ${r.members.length} 张图 · 总调用上限：${r.totalMaxCalls}；每图额度分别分配，原调用记录保留。`:'尚未生成逐图总览。';
  for(const m of r?.members??[]){
   const card=el('article');card.className='card batch-visual-result';const original=el('img');original.src=`/api/projects/${projectId}/image-import-source/${batchId}?itemId=${encodeURIComponent(m.itemId)}`;original.alt='原图：'+m.name;original.className='batch-visual-preview';
   const source=el('details');source.append(el('summary','来源版本与冻结要求'),el('p',JSON.stringify(m.source)),el('p',JSON.stringify(m.input)));
   card.append(el('h3',m.name),original,el('p',`${adopted(m)?'已采用，可供后续分析':labels[m.status]??m.status}${m.error?'：'+m.error:''}${m.execution?.queueReason?'；'+m.execution.queueReason:''}`),el('p',`风格：${m.input.creationControls.style==='change'?'修改':'保留'}；${m.input.visualRequirements}。布局：${m.input.creationControls.layout==='change'?'修改':'保留'}；${m.input.creationControls.layoutRequirements}`),el('p',`功能与内容：${m.input.functions}；目标：${m.input.width} × ${m.input.height}`),el('p',`范围：${m.effective.scope}；每图调用上限：${m.effective.maxCalls}；已调用：${m.callsUsed??0}；停止条件：${m.effective.stopCondition}`),el('p',`参考：${m.input.savedStyle?.name??''} ${(m.input.referenceBindings??[]).map(b=>`${b.reference?.name??b.referenceId} / ${b.purpose} / ${b.scope}`).join('；')}`),source);
   card.append(el('p',`提交：${m.submittedAt??'尚未提交'}；实际开始：${m.execution?.startedAt??'尚未开始'}；结束：${m.execution?.endedAt??'尚未结束'}`));
   const choice=el('select',null,'candidate-'+m.itemId);choice.dataset.itemId=m.itemId;const empty=el('option','暂不选用此项');empty.value='';choice.append(empty);
   for(const c of m.candidates??[]){const image=el('img');image.src=`/api/projects/${projectId}/visual-images/${c.id}`;image.alt='候选：'+m.name;image.className='batch-visual-preview';card.append(image);const o=el('option',`${c.id} · ${c.createdAt}`);o.value=c.id;choice.append(o);}
   choice.value=selected.get(m.itemId)??(adopted(m)?m.selection.candidateId:'');card.append(field('本图明确选用的候选',choice),el('p',m.selection?`已采用 ${m.selection.candidateId}，可供后续分析`:'生成结果保留为候选，等待明确选用'),button('打开对应界面','page-'+m.itemId,()=>{onPage(m.source.pageId);onBack();}));results.append(card);
  }
  showStep();
 }
 async function refresh(){const id=projectId,batch=batchId,value=await api(`/api/projects/${id}/batch-visual`);if(matchesScope({projectId:id,batchId:batch})){state=value;paintResults();}}
 function schedule(){clearTimeout(timer);if(visible)timer=setTimeout(async()=>{try{await refresh();}catch(e){if(own())status.textContent=e.message;}schedule();},1500);}
 return {async open(options={}){projectId=getProject().id;batchId=options.batchId??batchId;visible=true;const scope={projectId,batchId};await refresh();if(!matchesScope(scope)||!currentBatch())return;reviewId=currentReview()?.id;visibleStep=currentReview()?.confirmedAt?'execution':currentReview()?'approval':'settings';heading.textContent=`批量风格与布局创作 · ${currentBatch().items.length} 项`;paintSettings();paintResults();schedule();},close(){if(visible)cache();visible=false;clearTimeout(timer);}};
}
