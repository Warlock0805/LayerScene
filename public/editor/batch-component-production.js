import { COMPONENT_PAGE_SCOPE, componentPageItems, pageSourceImage, visualPageState } from './page-state.js';
export function initBatchComponentProduction({root,api,getProject,acceptProject,onBack,onReview,onProduction}) {
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id='batch-component-'+id;return n;};
 const label=(text,n)=>{const e=el('label',text);e.append(n);return e;};
 let projectId,batchId,state={batches:[]},busy=false,epoch=0,visible=false,timer,visibleStep='analysis',feature='analysis';
 const drafts=new Map(),key=()=>projectId+':'+batchId+':'+feature,draftKey=()=>'layerscene-component-draft-'+key(),sortKey=()=>'layerscene-component-sort-'+key();
 const sort=el('select',null,'sort');for(const [value,text]of [['created','创建顺序'],['name','名称自然排序']]){const option=el('option',text);option.value=value;sort.append(option);}sort.value='created';
 const ordered=list=>sort.value==='name'?[...list].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true})):list;
 const heading=el('h2','组件分析'),back=el('button','返回画布','back'),items=el('div',null,'items'),status=el('p',null,'status'),prerequisites=el('p',null,'prerequisites'),results=el('div',null,'results'),summary=el('p',null,'summary'),frozen=el('div',null,'frozen');
 const sharedBudget=el('input',null,'shared-budget'),sharedStop=el('textarea',null,'shared-stop');sharedBudget.type='number';sharedBudget.min=1;sharedBudget.max=4;sharedBudget.value='1';sharedStop.value='合格即停；失败、未知或额度耗尽时核对原请求';
 const analysisView={mode:'original',instructions:''};
 const current=()=>batchId===COMPONENT_PAGE_SCOPE?state.workspace??state.batches.find(b=>b.batchId===batchId):state.batches.find(b=>b.batchId===batchId),analysis=()=>feature==='production'&&current()?.currentAnalysis?current().currentAnalysis:current()?.analyses.find(a=>a.id===current()?.selectedAnalysisId)??current()?.analyses.at(-1)??current()?.currentAnalysis,review=()=>current()?.reviews.at(-1);
 const activeOverrides=value=>batchId===COMPONENT_PAGE_SCOPE?Object.fromEntries(Object.entries(value??{}).filter(([id])=>scopeItems().some(i=>i.id===id))):value??{};
 const scopeItems=()=>batchId===COMPONENT_PAGE_SCOPE?componentPageItems(getProject()):(getProject()?.imageImport?.batches.find(b=>b.id===batchId)?.items??[]).filter(i=>i.status==='imported'&&getProject().pages.some(p=>p.id===i.pageId));
 const effectiveAnalysis=itemId=>({mode:analysisView.mode,intent:'current',instructions:analysisView.instructions,...current()?.analysisSettings,...(itemId?current()?.analysisSettings?.overrides?.[itemId]:{})});
 function effectiveSummary(itemId){const value=effectiveAnalysis(itemId),override=Object.hasOwn(current()?.analysisSettings?.overrides??{},itemId),instructions=(value.instructions??'').replace(/\s+/g,' ').trim(),brief=instructions.length>120?instructions.slice(0,120)+'…（完整内容见本图设置）':instructions||'未填写，沿用工具规则';return `${override?'本图覆盖':'沿用统一设置'} · 来源：${value.mode==='selected'?'明确选用的视觉结果':batchId===COMPONENT_PAGE_SCOPE?'当前界面图片':'导入原图'} · 方式：${value.intent==='recheck'?'对照已保存清单与标注补充核验':'分析当前图片'} · 补充要求：${brief}`;}
 const importedItem=itemId=>scopeItems().find(i=>i.id===itemId);
 const own=t=>visible&&t.epoch===epoch&&getProject()?.id===t.projectId&&batchId===t.batchId;
 const target=()=>({epoch,projectId,batchId});
 const button=(text,id,fn)=>{const n=el('button',text,id);n.type='button';n.onclick=async()=>{if(busy)return;const t=target();busy=true;try{await fn(t);}catch(e){if(own(t))status.textContent=e.message;}finally{if(own(t))busy=false;}};return n;};
 async function request(action,body,t=target()){
  const v=await api(`/api/projects/${t.projectId}/batch-components${action?'/'+action:''}`,body?{batchId:t.batchId,...body}:undefined);
  if(getProject()?.id===t.projectId&&v.project)acceptProject(v.project);
  if(own(t)){if(v.batch){state.batches=[...state.batches.filter(b=>b.batchId!==t.batchId),v.batch];if(t.batchId===COMPONENT_PAGE_SCOPE)state.workspace=v.batch;}else state=v;paint();}return v;
 }
 function scopeContext(){return {analysisId:analysis()?.id??null,reviewId:review()?.id??null};}
 function cache(){if(!projectId||!batchId)return;const value={context:scopeContext(),step:visibleStep,mode:effectiveAnalysis().mode,instructions:effectiveAnalysis().instructions??'',budget:sharedBudget.value,stop:sharedStop.value,itemIds:Array.from(items.querySelectorAll('input')).filter(n=>n.checked).map(n=>n.dataset.itemId)};drafts.set(key(),value);try{localStorage.setItem(draftKey(),JSON.stringify(value));}catch{}}
 function selection(){return Array.from(items.querySelectorAll('input')).filter(n=>n.checked).map(n=>n.dataset.itemId);}
 function reviewPrerequisites(){
  prerequisites.hidden=feature!=='production';if(feature!=='production')return;
  const selected=selection(),members=(analysis()?.members??[]).filter(m=>selected.includes(m.source.itemId)),ready=members.filter(m=>m.scopeCurrent&&m.state?.draft?.rows.length),missing=selected.length-ready.length,batch=getProject()?.imageImport?.batches.find(b=>b.id===batchId),label=batchId===COMPONENT_PAGE_SCOPE?`当前界面 · ${scopeItems().length} 个`:`${batch?.items.find(i=>i.status==='imported')?.relativePath??'当前批次'} · ${scopeItems().length} 张`;
  makeReview.disabled=sharedBudget.disabled=sharedStop.disabled=!ready.length;
  prerequisites.textContent=!selected.length?'请先勾选本次制作图项；清单就绪后可审阅制作总览。':!ready.length?`${batchId===COMPONENT_PAGE_SCOPE?'当前工程':'本批次'}（${label}）所选图项尚无适用当前来源的组件清单。请从“组件分析”唯一导航，在“处理范围”选择${batchId===COMPONENT_PAGE_SCOPE?'“批量处理”并勾选相同界面':'同一批次'}，再明确开始分析；清单就绪后返回“组件制作”。`:missing?`所选图项中 ${ready.length} 张清单就绪，${missing} 张尚无适用清单；总览仅暂停未就绪项，其余图项独立审阅，原请求继续保留。`:`所选 ${ready.length} 张清单就绪；请审阅实际成员、复用与预算后生成制作总览。`;
 }
 const refresh=button('刷新各图状态','refresh',async t=>{cache();await request(null,null,t);});
 const analyze=button('批量分析所选图项 · 0次图片调用','analyze',async t=>{cache();await request('analyze',{mode:effectiveAnalysis().mode,itemIds:selection()},t);if(own(t)){visibleStep='components';showStep();status.textContent='各图已独立分析或核对原请求。清单就绪后确认制作范围与预算。';}});
 const sourceOverview=el('p',null,'source-summary'),editShared=button('设置统一分析规则','edit-shared',()=>editAnalysis());
 async function editAnalysis(itemId){
  cache();const p=getProject(),available=scopeItems(),item=available.find(i=>i.id===itemId)??available.find(i=>selection().includes(i.id));if(!item)throw new Error('请先选择本次分析图项');
  const scope={projectId,batchId,itemIds:selection()},effective=effectiveAnalysis(itemId),settings={mode:effective.mode,intent:effective.intent,instructions:effective.instructions??'',...(effective.listDigest?{listDigest:effective.listDigest}:{})},selectionRecord=batchId===COMPONENT_PAGE_SCOPE?visualPageState(p,item.pageId).selection:p.batchVisualCreation?.batches.find(b=>b.batchId===batchId)?.reviews.flatMap(r=>r.members).filter(m=>m.itemId===item.id&&m.selection).at(-1)?.selection;
  const sources=Object.fromEntries([['original',batchId===COMPONENT_PAGE_SCOPE?pageSourceImage(p,item.pageId)?.id:item.referenceId],['selected',selectionRecord?.referenceId]].map(([kind,referenceId])=>[kind,{referenceId,kind:kind==='original'&&batchId===COMPONENT_PAGE_SCOPE?pageSourceImage(p,item.pageId)?.kind:'reference',name:p.referencePlanning.references.find(r=>r.id===referenceId)?.name??(kind==='original'?pageSourceImage(p,item.pageId)?.name:'尚未明确选用视觉结果')??'尚未选择界面图片'}]));
  return onReview?.(item.pageId,{batchId,analysisSettings:{...settings,scopeKey:batchId+':'+(itemId??'shared'),shared:!itemId,pageScope:batchId===COMPONENT_PAGE_SCOPE,sources},onSaveAnalysis:async(value,stillCurrent)=>{
   if(getProject()?.id!==scope.projectId)throw new Error('已切换工程，请在原工程保存分析设置');
   const result=await api(`/api/projects/${scope.projectId}/batch-components/analysis-settings`,{batchId:scope.batchId,itemIds:scope.itemIds,...(itemId?{itemId}:{}),settings:value});
   if(getProject()?.id===scope.projectId){acceptProject(result.project);const k=scope.projectId+':'+scope.batchId+':analysis',local=drafts.get(k);if(local)drafts.set(k,{...local,mode:result.batch.analysisSettings.mode,instructions:result.batch.analysisSettings.instructions});if(stillCurrent())await reopen(scope);}
  }});
 }
 const makeReview=button('保存逐图设置并生成制作总览','review',async t=>{
  if(makeReview.disabled)throw new Error(prerequisites.textContent);
  cache();const selected=selection(),overrides=activeOverrides(current()?.overrides);
  await request('settings',{settings:{maxCallsPerComponent:Number(sharedBudget.value),stopCondition:sharedStop.value},overrides},t);if(!own(t))return;
  await request('review',{analysisId:analysis()?.id,itemIds:selected},t);if(own(t)){visibleStep='production';showStep();status.textContent='请核对冻结总览中的实际成员、路线、逐件及总调用上限，再一次确认。';}
 });
 const approve=button('一次确认本总览成员、路线与预算','approve',async t=>{const r=review();if(!r)throw new Error('请先生成制作总览');await request('approve',{reviewId:r.id,reviewDigest:r.digest,confirmed:true},t);if(own(t))status.textContent='本总览已确认；变化或待核对项独立保留，其余可继续。';});
 const advance=button('执行已确认制作','advance',async t=>{const r=review();if(!r)throw new Error('请先生成并确认制作总览');await request('advance',{reviewId:r.id},t);if(own(t))status.textContent='已沿各界面原批次继续。未知结果在任务中心核对，已合格成员保留。';});
 for(const node of [status,prerequisites]){node.setAttribute('role','status');node.setAttribute('aria-live','polite');}
 const steps=el('nav'),analysisStage=el('section',null,'analysis-stage'),componentStage=el('section',null,'components-stage'),productionStage=el('section',null,'production-stage'),stepButtons={};steps.className='visual-steps';steps.setAttribute('aria-label','批量组件步骤');
 for(const [id,text]of [['analysis','1 · 来源与分析'],['components','2 · 清单与设置'],['production','3 · 总览与进度']]){const n=button(text,'step-'+id,()=>{cache();visibleStep=id;showStep();});steps.append(n);stepButtons[id]=n;}
 function showStep(){for(const n of items.querySelectorAll('button'))n.hidden=feature!=='analysis'||visibleStep!=='analysis';if(feature==='analysis'&&visibleStep==='production')visibleStep='components';if(feature==='production'&&visibleStep==='analysis')visibleStep='components';items.hidden=visibleStep==='production';analysisStage.hidden=visibleStep!=='analysis';componentStage.hidden=visibleStep!=='components';productionStage.hidden=visibleStep!=='production';for(const [id,n]of Object.entries(stepButtons))n.setAttribute('aria-current',String(id===visibleStep));stepButtons.analysis.hidden=feature!=='analysis';stepButtons.components.textContent=feature==='analysis'?'2 · 逐图清单':'1 · 逐图制作设置';stepButtons.production.hidden=feature!=='production';stepButtons.components.disabled=!analysis();stepButtons.production.disabled=!review();}
 analysisStage.append(sourceOverview,editShared,analyze);const sharedSettings=el('div');sharedSettings.append(label('新增成员统一调用上限',sharedBudget),label('新增范围统一停止条件',sharedStop));componentStage.append(sharedSettings,results,makeReview);productionStage.append(summary,frozen,approve,advance);root.append(heading,back,label('图项排序',sort),steps,status,prerequisites,refresh,items,analysisStage,componentStage,productionStage);back.onclick=onBack;
 const labels={awaiting_observation:'待实际观察组件边界',awaiting_clarification:'组件内容待澄清',partial:'部分成果，逐件查看进度',complete:'组件与布局审核完成',placed:'已装配',pending_placement:'合格素材待登记布局',missing:'尚待合格素材',not_dispatched:'尚未派发',submitting:'原请求已保存，等待聊天',dispatched:'等待原返回',blocked:'本项待核对',not_started:'尚未开始',new:'新增制作',existing:'沿用原批准',completed:'已完成',reuse:'复用具体合格版本',ready:'待确认',queued:'已排队',running:'正在制作',unknown:'结果未知，先核对原请求',failed:'本项失败，先核对原请求',qualified:'合格素材已保留',awaiting_layout_review:'待整屏布局审核',completed_reviewed:'已完成'};
 function paint(){
  renderItems();for(const item of scopeItems()){const summary=items.querySelector('#batch-component-effective-'+item.id);if(summary)summary.textContent=effectiveSummary(item.id);}
  sourceOverview.textContent=`统一来源：${effectiveAnalysis().mode==='selected'?'明确选用的视觉结果':batchId===COMPONENT_PAGE_SCOPE?'当前界面图片':'导入原图'}；分析方式：${current()?.analysisSettings?.intent==='recheck'?'对照已保存清单与标注补充核验':'分析图片'}。统一规则与逐图覆盖使用同一完整分析设置。`;
  results.replaceChildren();
  for(const m of ordered((analysis()?.members??[]).filter(m=>getProject().pages.some(p=>p.id===m.source.pageId)))){const card=el('article');card.className='card';const s=m.state,id=m.source.itemId;
   card.append(el('h3',m.name),el('p','来源：'+(importedItem(id)?.relativePath??m.name)),el('p',`${m.source.mode==='original'?(batchId===COMPONENT_PAGE_SCOPE?'当前界面图片':'导入原图'):'已明确选用转换结果'} · ${labels[m.status]??m.status}${m.error?'：'+m.error:''}`));const image=el('img');image.src=`/api/projects/${projectId}/references/${m.source.referenceId}`;image.alt=m.name;image.style.maxWidth='320px';image.style.maxHeight='240px';if(m.source.referenceId)card.append(image);
   if(s?.draft){for(const c of s.cards)card.append(el('p',`${c.componentId} ${c.row.name} · ${c.row.outputType} · ${labels[c.status]??c.status}`));card.append(el('p','独立可编辑文字：'+s.ordinaryTexts.map(t=>t.content).join('、')));}
   if(feature==='analysis')card.append(button('审阅本图清单与源图标注','review-'+id,()=>editAnalysis(id)));
   else card.append(button('审阅本图成员、复用与制作设置','production-'+id,()=>{
    cache();const scope={projectId,batchId,pageId:m.source.pageId},defaults={maxCallsPerComponent:Number(sharedBudget.value),stopCondition:sharedStop.value},settings={...defaults,...current()?.overrides?.[id]};
    return onProduction?.(m.source.pageId,{productionSettings:settings,onReturn:()=>reopen(scope),onSaveProduction:async (value,stillCurrent)=>{
     if(getProject()?.id!==scope.projectId)throw new Error('已切换工程，请返回原工程保存设置');
     const latest=await api(`/api/projects/${scope.projectId}/batch-components`),batch=latest.batches.find(b=>b.batchId===scope.batchId);
     if(getProject()?.id!==scope.projectId)throw new Error('已切换工程，原图设置保留');
     const result=await api(`/api/projects/${scope.projectId}/batch-components/settings`,{batchId:scope.batchId,settings:batch?.settings??defaults,overrides:activeOverrides({...batch?.overrides,[id]:value})});
     if(getProject()?.id===scope.projectId){acceptProject(result.project);if(stillCurrent())await reopen(scope);}
    }});
   }));
   results.append(card);
  }
  frozen.replaceChildren();const r=review();summary.textContent=r?`${r.confirmedAt?'已确认':'待确认'} · ${r.members.length} 张图；新增调用上限：${r.totalMaxCalls}；原范围已分配上限：${r.originalAllocatedMaxCalls}。各图额度独立，复用与已完成成员不新增调用。`:'清单就绪后生成制作总览。';
  for(const m of ordered(r?.members??[])){const card=el('article');card.className='card';card.append(el('h4',m.name),el('p','来源：'+(importedItem(m.source.itemId)?.relativePath??m.name)),el('p',`清单版本 ${m.frozen?.listVersion??'待形成'} · ${m.source.mode==='original'?'原图':'明确选用结果'} · ${labels[m.assembly?.status??(m.error?'blocked':m.current?.status??m.status)]??'保留原进度'}${m.error?'：'+m.error:''}${m.advanceError?'；'+m.advanceError:''}`));
   for(const v of m.productionMembers??[]){const row=m.frozen.rows.find(r=>r.id===v.componentId);card.append(el('p',`${v.componentId} ${row?.name??''} · ${row?.outputType??''} · ${row?.description??''} · ${labels[v.kind]} · ${v.route==='qualified-version'?'具体合格原版本':'透明优先，真实审核及额度内修正'} · 本件上限 ${v.maxCalls} 次；停止条件：${v.stopCondition}`));if(v.versionId){const image=el('img'),version=getProject().versions.find(item=>item.id===v.versionId),versions=getProject().versions.filter(item=>item.componentId===version?.componentId);image.src=`/api/projects/${projectId}/assets/${v.versionId}`;image.alt=`${row?.name??v.componentId} · 已冻结具体合格版本`;image.style.maxWidth='180px';image.style.maxHeight='120px';card.append(el('p',`具体合格版本 ${versions.findIndex(item=>item.id===v.versionId)+1} · ${v.assessment??''}`),image);}}
   if(m.frozen?.blockedComponentIds.length)card.append(el('p','待实际观察或澄清，仅这些成员暂停：'+m.frozen.blockedComponentIds.join('、')));
   if(m.frozen?.ordinaryTexts?.length)card.append(el('p','独立可编辑文字：'+m.frozen.ordinaryTexts.map(text=>text.content).join('、')));
   card.append(el('p',`本图新增上限 ${m.input?.maxCalls??0} 次；${m.input?.stopCondition??'等待范围就绪'}`));for(const v of m.assembly?.members??[])card.append(el('p',`${v.componentId} · ${labels[['unknown','failed'].includes(v.requestStatus)?v.requestStatus:v.production==='qualified'?v.status:v.production]??'等待原请求核对'}${v.dispatchError?'：'+v.dispatchError:''}`));card.append(el('p','原请求核对与恢复在任务中心处理。'));const detail=el('details');detail.append(el('summary','来源版本与冻结契约详情'),el('p',JSON.stringify(m.source)),el('p',JSON.stringify(m.input)));card.append(detail);frozen.append(card);
  }
  const stale=r?.members.some(m=>!getProject().pages.some(p=>p.id===m.source.pageId));approve.disabled=!r||!!r.confirmedAt||stale;advance.disabled=!r?.confirmedAt||stale;if(stale)status.textContent='原总览包含已删除界面，请按当前界面重新勾选并生成总览；历史任务仍保留。';reviewPrerequisites();showStep();
 }
 sort.onchange=()=>{localStorage.setItem(sortKey(),sort.value);for(const row of [...items.children].sort((a,b)=>sort.value==='name'?a.dataset.name.localeCompare(b.dataset.name,'zh-CN',{numeric:true}):Number(a.dataset.index)-Number(b.dataset.index))){row.remove();items.append(row);}paint();};
 sharedBudget.oninput=cache;sharedStop.oninput=cache;
 function schedule(){clearTimeout(timer);if(visible)timer=setTimeout(async()=>{const t=target();if(busy){schedule();return;}cache();try{await request(null,null,t);}catch(e){if(own(t))status.textContent=e.message;}if(own(t))schedule();},1500);}
 let rowsKey=null;
 function renderItems(draft){const b=current(),available=scopeItems(),next=JSON.stringify(available.map(i=>[i.id,i.name]));if(!draft&&rowsKey===next)return;const previous=rowsKey===null?null:selection();
 const ranked=available.map((item,index)=>({item,index}));if(sort.value==='name')ranked.sort((a,b)=>a.item.name.localeCompare(b.item.name,'zh-CN',{numeric:true}));
 items.replaceChildren();for(const {index,item} of ranked){const n=el('input',null,'item-'+item.id);n.type='checkbox';n.checked=(draft?.itemIds??previous??(feature==='production'&&review()?review().members.map(m=>m.source.itemId):b?.analysisSettings?.itemIds))?.includes(item.id)??true;n.dataset.itemId=item.id;n.onchange=()=>{cache();reviewPrerequisites();};const row=el('div');row.dataset.name=item.name;row.dataset.index=String(index);row.append(label(item.name,n),el('p','来源：'+item.relativePath));if(feature==='analysis')row.append(el('p',effectiveSummary(item.id),'effective-'+item.id),button('设置本图分析与清单','edit-'+item.id,()=>editAnalysis(item.id)));items.append(row);}
 rowsKey=next;
 }
 let reopen=async()=>{};const panel={async open(options={}){
  projectId=getProject().id;batchId=options.batchId??batchId;feature=options.feature??'analysis';rowsKey=null;reopen=options.onReturnToScope??reopen;heading.textContent=feature==='analysis'?'组件分析 · 批量范围':'组件制作 · 批量范围';sharedSettings.hidden=makeReview.hidden=feature!=='production';epoch++;visible=true;busy=false;status.textContent='正在读取本批次来源与任务状态…';items.replaceChildren();results.replaceChildren();frozen.replaceChildren();const t=target();await request(null,null,t);if(!own(t))return;
  sort.value=localStorage.getItem(sortKey())??localStorage.getItem('layerscene-component-sort-'+projectId+'-'+batchId)??'created';const b=current();let draft=drafts.get(key());if(!draft)try{draft=JSON.parse(localStorage.getItem(draftKey())||'null');}catch{}if(draft&&JSON.stringify(draft.context)!==JSON.stringify(scopeContext()))draft=null;analysisView.mode=options.mode??b?.analysisSettings?.mode??draft?.mode??analysis()?.mode??'original';analysisView.instructions=b?.analysisSettings?.instructions??draft?.instructions??'';sharedBudget.value=draft?.budget??String(b?.settings?.maxCallsPerComponent??1);sharedStop.value=draft?.stop??b?.settings?.stopCondition??'合格即停；失败、未知或额度耗尽时核对原请求';
  renderItems(draft??{});visibleStep=feature==='analysis'?(draft?.step==='components'?'components':analysis()?'components':'analysis'):(draft?.step==='production'||review()?.confirmedAt?'production':'components');sort.onchange();status.textContent=feature==='production'?'已读取本批次制作清单与任务状态。':analysis()?'已读取本批次原分析与任务状态；未知项先核对原请求。':'请选择本次分析的来源与图项。';let focusedInside=false;for(let node=document.activeElement;node;node=node.parentElement)if(node===root){focusedInside=true;break;}if(!focusedInside)back.focus();schedule();
 },close(){if(visible)cache();visible=false;epoch++;clearTimeout(timer);}};
 return panel;
}
