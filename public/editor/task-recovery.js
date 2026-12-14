import {layerReviewLabel} from './export-panel.js';
export const reuseReceiptLabels={
 sending:'等待宿主确认',accepted:'等待原聊天回执',running:'原聊天正在处理',completed:'已复用',
 failed:'原聊天登记失败',rejected:'宿主拒绝发送',unknown:'请核对原发送结果'
};

export const taskProgressLabels={registered:'已登记',scheduled:'本地排队',dispatched:'已派发',running:'执行中',
 received:'收到回执',unknown:'待核对',failed:'失败',completed:'已完成'};

export const workflowControlLabels={paused:'已暂停',stopping:'正在停止，等待原调用收尾',stopped:'已停止',replaced:'原方向已替换',reserved:'原调用许可已领取，等待实际开始'};

export function originalTaskActions({api,base,stage,requestId,pageId,prefix,isCurrent,refresh,onCloseAnalysis}){
 const root=document.createElement('div'),feedback=document.createElement('p');
 let latestTask,actionPending=false;
 feedback.setAttribute('role','status');
 const control=(label,suffix,action)=>{
  const button=document.createElement('button');button.type='button';button.id=prefix+'-'+suffix;button.textContent=label;
  button.onclick=async()=>{
   if(!isCurrent()||!button.isConnected||actionPending)return;
   actionPending=button.disabled=true;
   try{await action();}catch(error){if(isCurrent())feedback.textContent=error.message;}
   finally{actionPending=button.disabled=false;}
  };
  return button;
 };
 const input={stage,requestId};
 async function check(){
  if(stage==='visual'){
   const query=new URLSearchParams({pageId,requestId});
   const {original}=await api(base+'/visual-request-status?'+query);
   if(!isCurrent())return;
   feedback.textContent=original?.message??'已核对原请求状态。';
   save.hidden=original?.state!=='save_failed';
   endVisual.hidden=!original?.closeUnstarted;
   return;
  }
  const result=stage==='component'?await api(base+'/check-generation',{requestId}):await api(base+'/task-recovery');
  if(!isCurrent())return;
  const task=result.tasks.find(task=>task.stage===stage&&task.requestId===requestId);
  latestTask=task;
  feedback.textContent=task?.reason??task?.result??(task?.state==='unknown'||!task?'暂时无法确认原请求结果。':'已核对原请求状态。');
  save.hidden=!task?.actions?.restoreReturn;
  if(close){close.hidden=!task?.actions?.closeAnalysis;close.textContent=task?.closurePending?'补存结束等待记录':'结束此次分析等待';}
  if(componentActions){
   componentActions.hidden=!task?.actions?.coordinate;
   continueProduction.hidden=!task?.actions?.continueOriginal;
   continueProduction.textContent=`使用原剩余 ${task?.remainingCalls??0} 次额度继续制作`;
  }
 }
 const recheck=control('核对原请求','check',check);
 const save=control('恢复保存原返回','save',async()=>{
  await api(base+'/recover-task-return',input);
  if(isCurrent())await refresh();
 });
 save.hidden=true;
 const endVisual=stage==='visual'&&control('结束等待，保留原记录','end-visual',async()=>{
  await api(base+'/visual-end-unstarted',{confirmed:true,pageId,requestId});
  if(isCurrent()){endVisual.hidden=true;feedback.textContent='原请求已结束，未使用生图许可。';await refresh();}
 });
 if(endVisual)endVisual.hidden=true;
 const close=onCloseAnalysis&&control('结束此次分析等待','close',()=>onCloseAnalysis());
 if(close)close.hidden=true;
 root.append(recheck,save,...(endVisual?[endVisual]:[]),...(close?[close]:[]),feedback);
 const componentActions=stage==='component'?document.createElement('div'):null;
 let continueProduction;
 if(componentActions){
  const label=document.createElement('label'),evidence=document.createElement('textarea');
  label.textContent='原聊天、原请求与账本的核对依据';evidence.maxLength=4000;label.append(evidence);
  async function continueWith(path,allowed){
   if(!latestTask?.actions?.[allowed])return;
   if(!evidence.value.trim())throw new Error('请先填写原聊天、原请求与账本的核对依据。');
   await api(base+'/'+path,{requestId,targetThreadId:latestTask.targetThreadId,evidence:evidence.value.trim()});
   if(isCurrent())await refresh();
  }
  const coordinate=control('恢复原任务协调','coordinate',()=>continueWith('recover-generation','coordinate'));
  continueProduction=control('使用原预算继续制作','continue',()=>continueWith('continue-generation','continueOriginal'));
  componentActions.hidden=true;componentActions.append(label,coordinate,continueProduction);root.append(componentActions);
 }
 return root;
}

export function renderTaskControls(task,prefix,submit,drafts){
 const choices=task.controlActions??[],elements=[];
 const label={pause:'暂停',stop:'停止',resume:'继续',replace:'提交方向替换'};
 let requirements;
 if(choices.includes('replace')){
  requirements=document.createElement('textarea');
  requirements.id=prefix+'-replacement-'+task.requestId;
  requirements.setAttribute('aria-label','替换原方向的新要求');
  requirements.maxLength=4000;
  requirements.placeholder='填写替换原方向的新要求';
  const key=task.stage+':'+task.requestId;
  requirements.value=drafts?.get(key)??'';
  requirements.oninput=()=>drafts?.set(key,requirements.value);
 }
 for(const action of choices){
  if(action==='replace')elements.push(requirements);
  const button=document.createElement('button');
  button.id=prefix+'-'+action+'-'+task.requestId;
  button.type='button';
  button.textContent=label[action];
  const operationId=globalThis.crypto?.randomUUID?.()??'control-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  button.onclick=()=>submit({stage:task.stage,requestId:task.requestId,action,operationId,...(action==='replace'?{requirements:requirements.value}:{})});
  elements.push(button);
 }
 return elements;
}

export function initTaskRecovery({root,editUrl,getProject,getPage,api,onBack,onTask,onDraft,onCloseAnalysis,acceptProject,onImport,onReuse}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const button=(text,id,action)=>{const n=el('button',text,id);n.type='button';n.onclick=action;return n;};
 const status=el('p','核对各阶段的原请求、已有成果与调用额度。','task-recovery-status');status.setAttribute('role','status');
 const list=el('div',null,'task-recovery-list'),summaries=el('div',null,'task-recovery-summaries'),evidenceDrafts=new Map(),replacementDrafts=new Map();
 const scope=el('select',null,'task-recovery-scope'),batchSelect=el('select',null,'task-recovery-batch'),imports=el('section',null,'task-recovery-imports');
 let session=0,busy=false,records=null,recordsProjectId=null;
 const option=(value,label)=>{const node=el('option',label);node.value=value;return node;};
 let nodeId,initialBatch;
 const nodeScope=option('node','当前节点');
 scope.append(option('page','当前界面'),option('project','整个工程'),nodeScope,option('batch','指定批次'));
 scope.value='page';
 scope.onchange=batchSelect.onchange=()=>{if(records&&active(session,recordsProjectId))render(records,recordsProjectId);};
 // 共享名额覆盖所有工程，只有打开详情时才核对执行者。
 const occupancy=el('section',null,'task-occupancy');
 const occupancyToggle=button('共享生图名额','task-occupancy-toggle',toggleOccupancy);
 const occupancyStatus=el('p',null,'task-occupancy-status'),occupancyList=el('div');
 const reload=button('刷新名额','task-occupancy-reload',()=>Promise.all([loadOccupancy(),refresh()]));
 occupancyStatus.setAttribute('role','status');
 occupancyToggle.setAttribute('aria-controls',occupancy.id);
 occupancy.append(occupancyStatus,reload,occupancyList);
 let occupancyVersion=0,releasePending,cancelReview;
 function closeOccupancy(){
  occupancyVersion++;cancelReview=null;
  occupancy.hidden=true;occupancyList.replaceChildren();
  occupancyToggle.setAttribute('aria-expanded','false');
 }
 closeOccupancy();
 function toggleOccupancy(){
  if(!occupancy.hidden)return closeOccupancy();
  occupancy.hidden=false;occupancyToggle.setAttribute('aria-expanded','true');
  return loadOccupancy();
 }
 const occupancyStates={unknown:'待核对',running:'执行中',reserved_or_unknown:'已预留，等待核对'};
 function occupancyTime(value){
  return value&&Number.isFinite(new Date(value).getTime())?new Date(value).toLocaleString('zh-CN'):'时间待核对';
 }
 function occupancyDates(item){
  const times=['开始于 '+occupancyTime(item.startedAt)];
  if(item.expiresAt)times.push('超时于 '+occupancyTime(item.expiresAt));
  if(item.releasedAt)times.push('解除于 '+occupancyTime(item.releasedAt));
  return el('small',times.join(' · '));
 }
 function occupiedFor(durationMs){
  const minutes=Math.floor(durationMs/60000);
  if(!Number.isFinite(minutes)||minutes<0)return '开始时间待核对';
  if(minutes<1)return '占用不足 1 分钟';
  if(minutes<60)return `已占用 ${minutes} 分钟`;
  const hours=Math.floor(minutes/60);
  return hours<24?`已占用 ${hours} 小时 ${minutes%60} 分钟`:`已占用 ${Math.floor(hours/24)} 天 ${hours%24} 小时`;
 }
 function occupancyTitle(item){
  return `${item.projectName||'工程待核对'} · ${item.pageName||'界面待核对'}`;
 }
 function releaseReview(row,item,path,current){
  const form=el('div');
  const review=button('核对并解除占用',null,()=>{
   if(!current()||releasePending||!review.isConnected)return;
   cancelReview?.();
   const reason=el('textarea',null,'task-occupancy-reason'),ack=el('input',null,'task-occupancy-ack');
   reason.maxLength=200;reason.rows=2;ack.type='checkbox';
   const feedback=el('p');feedback.setAttribute('role','alert');
   const cancel=button('取消','task-occupancy-cancel',()=>{
    if(!current()||releasePending||!cancel.isConnected)return;
    cancelReview=null;form.replaceChildren();review.hidden=false;review.focus();
   });
   cancelReview=cancel.onclick;
   const approve=button('确认解除此项','task-occupancy-confirm',async()=>{
    if(!current()||releasePending||!approve.isConnected)return;
    if(!reason.value.trim()){feedback.textContent='请填写核对依据。';reason.focus();return;}
    if(!ack.checked){feedback.textContent='请确认解除占用的风险。';ack.focus();return;}
    const {id,projectId,releaseKey}=item;
    cancel.disabled=approve.disabled=reason.disabled=ack.disabled=reload.disabled=true;
    feedback.textContent='正在复核原请求…';
    let message;
    try{
     releasePending=api(path,{id,projectId,releaseKey,confirmed:true,reason:reason.value.trim()});
     const result=await releasePending;
     message=result.released?'已解除「'+occupancyTitle(item)+'」的占用。':'请核对解除记录。';
    }catch(error){
     message=(error.status===409?'占用状态已变化。':'解除结果待核对。')+error.message+' ';
    }finally{releasePending=null;}
    if(!current())return;
    await Promise.all([loadOccupancy(message),refresh()]);
   });
   approve.className='danger';
   form.append(el('p','原执行仍可能返回。解除后，等待项可能自动派发，短时超出并发上限。原用量保留，迟到结果仍归原请求。'),
    field('核对依据（最多 200 字）',reason),field('我已核对该请求，确认承担上述风险',ack),feedback,cancel,approve);
   review.hidden=true;reason.focus();
  });
  review.className='occupancy-review';
  row.append(review,form);
 }
 async function loadOccupancy(message=''){
  const id=getProject().id,version=++occupancyVersion;
  const current=()=>version===occupancyVersion&&!occupancy.hidden&&!root.hidden&&getProject()?.id===id;
  const path=`/api/projects/${id}/image-coordination/occupancy`;
  cancelReview=null;occupancyList.replaceChildren();reload.disabled=true;
  occupancyStatus.textContent=message+'正在核对所有工程的共享名额…';
  try{
   if(releasePending)await releasePending.catch(()=>{});
   if(!current())return;
   const value=await api(path);
   if(!current())return;
   occupancyStatus.textContent=message+`可用 ${value.available} 个，共 ${value.limit} 个 · 占用 ${value.occupied.length} 个（所有工程共享）`;
   for(const item of value.occupied){
    const row=el('article');row.className='card';
    const duration=item.startedAt?Date.now()-new Date(item.startedAt).getTime():NaN;
    row.append(el('strong',occupancyTitle(item)),el('p',(occupancyStates[item.state]??'待核对')+' · '+occupiedFor(duration)),
     occupancyDates(item),el('p',item.reason||'占用状态待核对'),el('small',item.requestId?'原请求 '+item.requestId:'占用编号 '+item.id));
    if(item.releaseKey)releaseReview(row,item,path,current);
    occupancyList.append(row);
   }
   if(value.releases.length)occupancyList.append(el('h2','解除记录'));
   for(const record of value.releases){
    const row=el('article');row.className='card';
    row.append(el('strong',occupancyTitle(record)),el('p',record.result+' · '+occupiedFor(record.durationMs)),
     occupancyDates(record),el('p',record.evidence),el('p','核对依据 · '+record.reason),
     el('p',record.lateReturn),el('small','原请求 '+record.id));
    occupancyList.append(row);
   }
  }catch(error){if(current())occupancyStatus.textContent=message+'读取名额失败，请刷新。'+error.message;}
  finally{if(current()){reload.disabled=false;if(message)reload.focus();}}
 }
 const batchTools=root.querySelector('#task-record-tools');
 root.replaceChildren(el('h1','任务记录'),button('返回画布','task-recovery-back',onBack),status,button('刷新任务状态','task-recovery-refresh',refresh),occupancyToggle,occupancy,batchTools);
 const direction=el('section',null,'direction-replacement'),directionDrafts=new Map();let directionKey=null;
 const intent=el('select',null,'direction-intent'),target=el('select',null,'direction-target'),requirements=el('textarea',null,'direction-requirements'),confirm=el('input',null,'direction-confirm'),directionStatus=el('p',null,'direction-status');
 for(const [value,name]of [['draft','未提交草稿'],['alternative','独立备选'],['replace','替换旧方向']]){const option=el('option',name);option.value=value;intent.append(option);}intent.value='draft';requirements.maxLength=4000;confirm.type='checkbox';
 const field=(name,control)=>{const label=el('label',name);label.append(control);return label;};
 const batchField=field('批次',batchSelect);
 root.append(field('记录范围',scope),batchField,imports,summaries,list);
 direction.append(el('h2','创作方向'),field('本次要求',requirements),field('处理方式',intent),field('目标原任务',target),field('确认替换所选原任务及其实际依赖，保留在途返回',confirm),button('保存草稿或备选','direction-save',saveDirectionDraft),button('提交方向替换','direction-submit',submitDirection),directionStatus);root.append(direction);
 const storage=typeof localStorage==='undefined'?null:localStorage;
 function rememberDirection(){if(directionKey)directionDrafts.set(directionKey,{intent:intent.value,target:target.value,requirements:requirements.value,confirmed:confirm.checked===true});}
 function saveDirectionDraft(){rememberDirection();if(!directionKey)return;const value=directionDrafts.get(directionKey);try{storage?.setItem(directionKey,JSON.stringify(value));}catch{}directionStatus.textContent=intent.value==='replace'?'替换草稿已保存，明确提交后才停止旧范围。':intent.value==='alternative'?'独立备选已保存，原方向继续；制作时另行核对本方案范围与预算。':'未提交草稿已保存，原方向继续。';}
 function showDirection(value,id,pageId){rememberDirection();directionKey=`layerscene-direction-${id}-${pageId}`;let saved=directionDrafts.get(directionKey);if(!saved)try{saved=JSON.parse(storage?.getItem(directionKey)??'null');}catch{}saved??={intent:'draft',requirements:'',confirmed:false};intent.value=saved.intent;requirements.value=saved.requirements;confirm.checked=saved.confirmed;
  target.replaceChildren();for(const task of value.tasks.filter(t=>t.pageId===pageId&&['visual','component'].includes(t.stage)&&!t.historical)){const option=el('option',`${stages[task.stage]} · ${task.requestId}${task.directionReplacement?' · 已替换':''}`);option.value=task.requestId;target.append(option);}target.value=saved.target??target.children[0]?.value??'';
  const selected=value.tasks.find(t=>t.requestId===target.value);directionStatus.textContent=selected?.directionReplacement?`原方向已替换：${selected.directionReplacement.requirements}。新方向待核对变化范围与预算，原已用和剩余额度保留。`:'';
 }
 async function submitDirection(){
  rememberDirection();if(busy)return;if(intent.value!=='replace'||!confirm.checked||!target.value||!requirements.value.trim()){directionStatus.textContent='请选择替换方式、具体原任务，填写新要求并勾选确认。';return;}
  const id=getProject().id,own=session;busy=true;
  try{const result=await api(`/api/projects/${id}/direction-replacements`,{operationId:'replace-'+(globalThis.crypto?.randomUUID?.()??Date.now().toString(36)),intent:'replace',confirmed:true,requirements:requirements.value,targets:[{requestId:target.value}]});if(!active(own,id))return;acceptProject?.(result.project);const affected=result.replacement.affected;directionStatus.textContent=`方向替换已提交，受影响 ${affected.length} 项停止新生成与重试；在途返回继续归原版本。新方向请回到对应工作区核对变化范围与预算。`;status.textContent=directionStatus.textContent;
   const value=await api(`/api/projects/${id}/task-recovery`);if(active(own,id))render(value,id);
  }catch(error){if(active(own,id))directionStatus.textContent='替换未提交：'+error.message;}finally{if(own===session)busy=false;}
 }
 const stages={visual:'整体视觉稿',analysis:'组件分析',component:'组件制作'};
 const labels={...workflowControlLabels,registered:'已登记',scheduled:'本地排队',saved_pending_placement:'合格素材已保存，恢复本批后装配',candidate_ready:'候选已保存，待比较采用',result_unverified:'成果归属待核对，请查看原请求与返回',revision_required:'返回结果待核对与修订',queued:'已排队，尚未开始',interrupted:'服务重开，等待继续',running:'实际执行已开始',unknown:'结果未知，先核对原调用',save_failed:'原返回保存失败，恢复保存同一返回',awaiting_review:'原候选已保存，等待实际单件审核',quality_failed:'质量未通过，保留原候选与审核记录',stopped:'已停止，保留原记录和成果',failed:'原请求明确失败，保留原因与原记录',closed:'已结束此次分析等待，原记录保留；这不代表远端执行已取消，迟到结果不会自动应用。',completed:'原成果已保存'};
 const nextActions={resume_original_batch:'查看原批次并恢复装配',view_historical_record:'查看历史成果与原工程依据',view_candidate:'查看原候选并比较采用',view_result:'查看已保存的原成果',review_original_result:'核对原返回及成果归属',reconcile_original_project:'回原工程核对历史执行记录',check_draft_result:'核对原请求与结果',review_draft:'审阅原草稿与准备结果',review_page:'查看原批次并调整整屏布局',resolve_gaps:'查看原批次并处理图片、文字与装配缺口',continue_page_closeout:'继续原批次页级收尾',verify_original_request:'核对原页级收尾请求',reconcile_evidence:'核对原记录与受阻证据',verify_original_call:'核对原调用，不重复派发',return_to_canvas:'返回画布查看已保存成果',complete_delivery:'恢复原任务协调，完成交付收尾',review_candidate:'在组件制作中审核原候选',review_failed_candidate:'查看原审核与历史候选',stop_at_approved_limit:'原批准额度已用完，保留已有成果',review_repeated_failures:'核对失败历史与针对性修正依据',continue_original_task:'核对后使用原预算继续制作',check_original_request:'核对原请求',restore_return:'恢复保存同一原返回',revise_analysis:'在组件分析中修订原清单',view_original_record:'查看原记录',save_closed_record:'补存同一结束等待记录',review_failure:'查看原失败原因；新任务须回到对应功能明确提交'};
 const active=(own,id)=>own===session&&!root.hidden&&getProject()?.id===id;
 const historicalLabel=(task,label)=>task.historical?'历史记录 · 原工程：'+label:label;
 function deliveryText(delivery,production=false){
  const states={queued:'已向既有聊天排队',submitted:'已向既有聊天发送',unknown:'投递结果待核实，请核对原聊天',failed:'投递已被明确拒绝，请核对原记录',submitting:'正在向既有聊天投递，等待核对结果'};
  return (production?'原预算续作：':'原任务协调：')+(states[delivery?.status]??'状态待核对')+'。'+(production?'只有原账本新许可才会调用图片工具。':'新增生图调用须另经原账本授权。')+(delivery?.error??'');
 }
 async function action(id,path,body,message){
  if(busy)return;const own=session;busy=true;status.textContent='正在处理同一原请求…';
  try{const result=await api(`/api/projects/${id}/${path}`,body);if(!active(own,id))return;
   const value=result.tasks?result:await api(`/api/projects/${id}/task-recovery`);if(!active(own,id))return;
   const p=await api(`/api/projects/${id}`);if(!active(own,id))return;acceptProject?.(p);render(value,id);
   status.textContent=result.continuation?.message??(result.coordination?deliveryText(result.coordination,path==='continue-generation'):message);
  }catch(error){if(active(own,id))status.textContent='原任务仍保留：'+error.message;}
  finally{if(own===session)busy=false;}
 }
 async function refresh(){
  if(busy)return;const own=++session,id=getProject().id;busy=true;status.textContent='正在核对原任务…';
  try{
   const value=await api(`/api/projects/${id}/task-recovery`);
   if(!active(own,id))return;
   render(value,id);
   status.textContent=value.tasks.length||value.analysisTasks?.length||value.summaries?.length||value.imageImports?.length||value.imageEdits?.length||value.reuseRecords?.length?'已读取原任务记录。':'当前工程暂无任务记录。';
  }
  catch(error){if(own===session)status.textContent='核对失败：'+error.message;}
  finally{if(own===session)busy=false;}
 }
 function render(value,id){
  records=value;recordsProjectId=id;
  const project=getProject(),currentPage=getPage?.()??project.pages[0],pageId=currentPage?.id;
  showDirection(value,id,pageId);
  direction.hidden=false;
  const importBatches=value.imageImports??[];
  const reuseRecords=value.reuseRecords??[];
  const batchChoices=new Map(importBatches.map(batch=>[batch.id,`导入 · ${batch.items[0]?.name??batch.id} · ${new Date(batch.createdAt).toLocaleString()}`]));
  for(const summary of value.summaries??[])if(!batchChoices.has(summary.batchId))batchChoices.set(summary.batchId,`${summary.pageName} · ${summary.batchId}`);
  for(const {target} of reuseRecords)if(!batchChoices.has(target.batchId))batchChoices.set(target.batchId,`复用确认 · ${target.sourceName}`);
  const priorBatch=initialBatch??batchSelect.value;
  initialBatch=null;
  batchSelect.replaceChildren(...[...batchChoices].map(([id,label])=>option(id,label)));
  batchSelect.value=batchChoices.has(priorBatch)?priorBatch:(batchChoices.keys().next().value??'');
  batchField.hidden=scope.value!=='batch';
  batchSelect.disabled=!batchChoices.size;
  const includes=(recordPageId,batchId)=>scope.value==='project'||(scope.value==='page'?recordPageId===pageId:scope.value==='batch'&&batchId===batchSelect.value);
  const edits=(value.imageEdits??[]).filter(edit=>includes(edit.source.pageId)||scope.value==='node'&&
   edit.source.pageId===pageId&&(edit.source.nodeId===nodeId||edit.resultNodeId===nodeId));
  const includedBatches=importBatches.filter(batch=>includes(null,batch.id)||batch.items.some(item=>includes(item.pageId??item.duplicateOf?.pageId,batch.id)));
  const includedReuses=reuseRecords.filter(({target})=>includes(target.pageId,target.batchId));
  const selectedSummaries=(value.summaries??[]).filter(summary=>includes(summary.pageId,summary.batchId));
  const requestKey=task=>task.stage+':'+task.requestId;
  const requestKeys=new Set(selectedSummaries.flatMap(summary=>summary.tasks.map(requestKey)));
  const tasks=value.tasks.filter(task=>includes(task.pageId,undefined)||scope.value==='batch'&&requestKeys.has(requestKey(task)));
  const analysisTasks=(value.analysisTasks??[]).filter(task=>includes(task.context.pageId,undefined));
  const currentSummaries=el('section',null,'task-recovery-current-summaries'),otherSummaries=el('details',null,'task-recovery-other-summaries');
  const otherCount=selectedSummaries.filter(summary=>summary.pageId!==pageId).length,otherSummariesOpen=summaries.querySelector('#task-recovery-other-summaries')?.open;
  const otherRecordsOpen=list.querySelector('#task-recovery-other-records')?.open;
  renderImports(id,includedBatches,scope.value==='page'?pageId:null);
  summaries.replaceChildren(currentSummaries);
  if(scope.value==='batch'){
   const visuals=tasks.filter(task=>task.stage==='visual'&&task.approvalId);
   const count=items=>new Set(items.map(task=>task.approvalId)).size;
   if(visuals.length)currentSummaries.append(el('p',
    `整图任务 · 本地排队 ${count(visuals.filter(task=>task.progress==='scheduled'))} 项 · 实际提交 ${count(visuals.filter(task=>task.submitted))} 项`,
    'task-recovery-batch-progress'));
  }
  if(scope.value==='node'&&!edits.length)currentSummaries.append(el('p','本节点暂无改图任务。'));
  const count=analysisTasks.filter(task=>task.context.pageId===pageId).length;
  if(count||scope.value==='page'&&!edits.length&&!selectedSummaries.length&&!tasks.length&&!includedBatches.length&&!includedReuses.length){
   currentSummaries.append(el('p',`当前界面：${currentPage?.name??'当前页面'} · ${count?`订阅分析 ${count} 项`:'本页暂无任务'}。`));
  }
  if(scope.value==='batch'&&!selectedSummaries.length&&!includedBatches.length&&!includedReuses.length)currentSummaries.append(el('p','暂无已登记的批次。'));
  if(otherCount){otherSummaries.open=scope.value==='batch'||otherSummariesOpen===true;otherSummaries.append(el('summary',`其他界面的任务 · ${otherCount} 个批次`));summaries.append(otherSummaries);}
  for(const summary of selectedSummaries){const card=el('section'),isCurrent=summary.pageId===pageId;card.className='card';card.append(el('h2',`${isCurrent?'当前界面':'其他界面'}：${summary.pageName} · 原批次`),el('p',`已保存原成果 ${summary.tasks.filter(t=>['completed','saved_pending_placement'].includes(t.state)).length} 项；原请求 ${summary.tasks.length} 项；草稿 ${summary.drafts.length} 份。`));
   const budget=summary.budget,count=n=>n===null?'待核对':`${n} 次`;card.append(el('p',(summary.historical||summary.executionRetired)?`原批准历史账本：已用 ${count(budget.usedCalls)}；预留 ${count(budget.reservedCalls)}；待核对 ${count(budget.unknownCalls)}；历史余额 ${count(budget.remainingCalls)}；原批准上限 ${count(budget.maxCalls)}。`:`图片额度：已用 ${count(budget.usedCalls)}；预留 ${count(budget.reservedCalls)}；待核对 ${count(budget.unknownCalls)}；${budget.remainingCalls===null?'剩余待原账本核对':`剩余 ${budget.remainingCalls} 次`}；批准上限 ${count(budget.maxCalls)}。`));if(summary.executionRetired)card.append(el('p','原未开始批次已永久停止；账本数值仅供追溯，原批准不能再用于派发。'));if(summary.historical)card.append(el('p','历史任务：原图片额度仅属于原工程，不能在本副本续用。请回原工程核对原执行记录。'));
   const next=summary.nextAction,task=summary.tasks.find(t=>t.requestId===next?.requestId&&t.stage===next.stage);card.append(el('p',`下一安全动作：${nextActions[next?.kind]??'核对原记录并确认下一步'}。`));
   for(const original of summary.tasks){const member=summary.assembly?.members.find(m=>m.requestId===original.requestId);card.append(el('p',`${member?.name??member?.componentId??stages[original.stage]}：${historicalLabel(original,original.stage==='visual'&&['revision_required','awaiting_review'].includes(original.state)?original.result:labels[original.state]??original.state)}。${original.reason??''}`));}
   if(summary.progress){const p=summary.progress;card.append(el('p',`图片：合格 ${p.images.qualified}/${p.images.total}，已装配 ${p.images.placed}/${p.images.total}；普通文字：已关联 ${p.texts.placed}/${p.texts.total}；${p.layout==='pass'?'整屏布局已通过':p.layout==='revise'?'布局需调整':'整屏布局待审核'}。`));}for(const gap of summary.gaps??[])card.append(el('p',gap.message));
   for(const draft of summary.drafts){const preparing=draft.preparation,state=preparing&&['blocked','failed','unknown'].includes(preparing.status)?'准备受阻':draft.stage==='submitted'?'原任务已登记':draft.stage==='rejected'?'准备失败，业务尚未派发':draft.stage==='unknown'?'原提交结果待核对':preparing?'原聊天准备待核对':'原草稿待审阅';card.append(el('p',`${state}。${preparing?.message??draft.message??''}`));if(draft.requestRefsError)card.append(el('p',draft.requestRefsError));}
   if(task)card.append(button(nextActions[next.kind]??'查看原任务与结果',`task-summary-next-${summary.id}`,()=>next.kind==='restore_return'&&task.actions?.restoreReturn?action(id,'recover-task-return',{stage:task.stage,requestId:task.requestId},'原返回已恢复保存，可查看已有成果。'):['verify_original_call','reconcile_evidence'].includes(next.kind)&&task.actions?.check?task.stage==='component'?action(id,'check-generation',{requestId:task.requestId},'已核对原调用与账本。'):refresh():onTask({...task,...(summary.assembly?{batchId:summary.batchId}:{})})));
   else if(next?.draftId&&onDraft)card.append(button(nextActions[next.kind]??'审阅原草稿与准备结果',`task-summary-next-${summary.id}`,()=>onDraft(summary.drafts.find(d=>d.id===next.draftId))));
   else if(next?.batchId)card.append(button(nextActions[next.kind]??'查看原批次',`task-summary-next-${summary.id}`,()=>onTask({stage:'component',pageId:summary.pageId,batchId:summary.batchId})));
   const detail=el('details');detail.append(el('summary','批次与原记录详情'),el('p',`原批次 ${summary.batchId}`));if(summary.assembly?.closeout)detail.append(el('p',`原页级收尾 ${summary.assembly.closeout.requestId??'尚未登记'}；${summary.assembly.closeout.status}。${summary.assembly.closeout.error??''}`));for(const draft of summary.drafts)detail.append(el('p',`原草稿 ${draft.id}；${draft.preparation?.message??draft.message??draft.stage}`));card.append(detail);(isCurrent?currentSummaries:otherSummaries).append(card);
  }
  const currentRecords=el('section',null,'task-recovery-current-records'),otherRecords=el('details',null,'task-recovery-other-records');
  list.replaceChildren(currentRecords);
  if(edits.some(edit=>edit.source.pageId!==pageId)||tasks.some(t=>t.pageId!==pageId)||analysisTasks.some(t=>t.context.pageId!==pageId)||includedReuses.some(record=>record.target.pageId!==pageId)){
   otherRecords.open=scope.value==='batch'||otherRecordsOpen===true;
   otherRecords.append(el('summary','其他界面的原请求详情'));list.append(otherRecords);
  }
  for(const edit of edits){
   const {source,requestId,status,attemptCount,callLimit,archived}=edit;
   const page=project.pages.find(item=>item.id===source.pageId),card=el('section');
   const progress={queued:archived?'已登记':'已登记，等待 Codex 接续',running:'执行中',completed:'已完成',failed:'失败'};
   const remaining=callLimit-attemptCount;
   card.className='card';
   card.append(el('h2',(edit.mode==='region'?'局部重绘':'整图改图')+' · '+(page?.name??'原界面')),
    el('p',(archived?'历史记录 · ':'')+progress[status]+' · '+edit.instructions),
    el('p',`原请求 ${requestId} · 原图版 ${source.versionId}`),
    el('p',`已用 ${attemptCount} 次 · 剩余 ${remaining} 次 · 批准上限 ${callLimit} 次`));
   if(edit.reason)card.append(el('p',edit.reason));
   if(archived)card.append(el('p','制作范围与调用额度归原工程。'));
   if(page){
    const link=el('a',!archived&&status==='failed'&&remaining>0?'打开原请求继续制作':'查看原请求与回执','task-recovery-open-'+requestId);
    link.href=editUrl(edit);link.target='_blank';link.rel='noopener';card.append(link);
   }
   (source.pageId===pageId?currentRecords:otherRecords).append(card);
  }
  for(const record of includedReuses){
   const {target,receipt,busy}=record, card=el('section'),page=project.pages.find(page=>page.id===target.pageId);
   const title=`复用确认 · ${page?.name??target.sourceName} · 清单第 ${target.listVersion} 版`;
   const progress=receipt?`${reuseReceiptLabels[receipt.status]??receipt.status} · 原请求 ${receipt.requestId}`:
    busy?`批次正在处理原请求 ${busy.requestId}`:'待确认';
   card.append(el('h2',title),el('p',progress),el('p',`原批次 ${target.batchId} · 新增生图 ${record.callLimit} 次`));
   if(receipt?.reason)card.append(el('p',receipt.reason));
   card.append(button('查看原复用确认与回执','task-recovery-reuse-'+(receipt?.requestId??record.reuseId??target.batchId),()=>onReuse(record)));
   (target.pageId===pageId?currentRecords:otherRecords).append(card);
  }
  for(const task of analysisTasks){
   const card=el('section'),state=task.status;
   const analysisLabels={saving:'正在保存原分析','save-failed':'原分析返回待补存',limited:'订阅用量受限',blocked:'等待订阅条件',interrupted:'派发前已中断'};
   card.append(el('h2',`订阅分析 · ${task.context.pageName}`),el('p',task.input.text),
    el('p',workflowControlLabels[state]??analysisLabels[state]??labels[state]??state),
    el('p',`原请求 ${task.requestId} · 提交 ${task.createdAt} · 开始 ${task.startedAt??'尚无记录'} · 结束 ${task.endedAt??'尚无记录'}`));
   if(task.message)card.append(el('p',task.message));
   if(task.executionMessage)card.append(el('p',task.executionMessage));
   if(task.control&&task.control.state!==state&&workflowControlLabels[task.control.state])card.append(el('p',workflowControlLabels[task.control.state]));
   card.append(...renderTaskControls(task,'task-recovery',input=>action(id,'task-control',input,'任务控制已保存。'),replacementDrafts));
   if(task.canRecover)card.append(button('补存原返回','task-recovery-save-'+task.requestId,()=>action(id,'project-dialogue/recover',{taskId:task.requestId},'原分析已恢复保存。')));
   (task.context.pageId===pageId?currentRecords:otherRecords).append(card);
  }
  for(const task of tasks){const card=el('section'),page=getProject().pages.find(p=>p.id===task.pageId),ended=['completed','closed','failed','stopped'].includes(task.state);
   card.append(el('h2',`${stages[task.stage]} · ${page?.name??'原界面'}`),el('p',historicalLabel(task,task.closurePending?'结束等待记录待补存':task.stage==='visual'&&['revision_required','awaiting_review'].includes(task.state)?task.result:task.state==='revision_required'&&task.stage==='analysis'?'分析结果待修订':labels[task.state]??task.state)),el('p',task.executionRetired?`原批准上限 ${task.maxCalls} 次；本批已永久停止，账本仅供追溯。`:task.historical?`历史调用额度：原工程余额 ${task.remainingCalls===null?'待核对':task.remainingCalls+' 次'}；原批准上限 ${task.maxCalls} 次。不能在本副本续用。`:`调用额度：${task.remainingCalls===null?'待原账本核对':`剩余 ${task.remainingCalls} 次`}；批准上限 ${task.maxCalls} 次。`));
   if(task.state==='quality_failed'&&task.result)card.append(el('p',historicalLabel(task,task.result)));
   const detail=el('details');detail.append(el('summary','原请求与恢复依据'),el('p',`原请求 ${task.requestId}；原版本 ${task.interfaceVersionId??'初始版本'}；原聊天 ${task.targetThreadId??'待核对'}；原批准 ${task.approvalId??'分析不消费图片额度'}`));
   detail.append(el('p',`工程 ${getProject().name??id}；界面 ${page?.name??task.pageId??'原界面'}；提交于 ${task.createdAt??'原记录未提供'}；状态更新于 ${task.updatedAt??'原记录未提供'}。`));
   const visualTiming=task.stage==='visual'&&(task.startedAt||task.endedAt);
   if(task.execution)detail.append(el('p',`${task.historical?'原工程执行记录':'任务执行'}：${({queued:'等待职责聊天派发',reserved:'原执行者已领取，尚无实际开始证据',running:'实际执行者已开始',waiting:'等待图片执行名额',ready:'容量已释放，等待原聊天领取',result_saved:'原返回已保存'})[task.execution.state]??task.execution.state??'待核对'}${visualTiming?'。':`；实际开始 ${task.execution.startedAt??'尚未记录'}。`}`));
   if(visualTiming)detail.append(el('p',`开始 ${task.startedAt??'尚无记录'} · 结束 ${task.endedAt??'尚无记录'}`));
   if(task.imageExecution)detail.append(el('p',`图片调用：${({waiting:'等待原图片容量或依赖',ready:'容量可用，等待原执行者领取',reserved:'原许可已领取，尚无图片工具开始证据',running:'图片工具实际已开始',result_saved:task.state==='completed'?'原图片已审核，合格素材已保存':task.state==='quality_failed'?'原图片返回已保存，单件审核未通过':'原图片返回已保存，继续审核交付',blocked:'原输入或预算待核对',stopped:'原任务已停止'})[task.imageExecution.state]??task.imageExecution.state}；实际开始 ${task.imageExecution.startedAt??'尚未记录'}。${task.imageExecution.queueReason??''}`));
   const {usedCalls,reservedCalls,unknownCalls}=task.budget;
   const count=n=>Number.isInteger(n)?n+' 次':'待核对';
   card.append(el('p',[taskProgressLabels[task.progress],task.reason??task.imageExecution?.queueReason??task.execution?.queueReason]
    .filter(Boolean).join(' · '),'task-progress-'+task.requestId),
    el('p',`已用 ${count(usedCalls)} · 预留 ${count(reservedCalls)} · 待核对 ${count(unknownCalls)}`));
   if(task.layerLayoutReview)card.append(el('p',layerReviewLabel(task.layerLayoutReview),'task-layer-review-'+task.requestId));
   if(task.execution?.queueReason)detail.append(el('p',(task.historical?'原工程排队依据：':'')+task.execution.queueReason));if(task.workflow)detail.append(el('p',`原工作流 ${task.workflow.version}；指纹 ${task.workflow.fingerprint}`));card.append(detail);
   if(task.directionReplacement)card.append(el('p',`原方向已替换：${task.directionReplacement.requirements}。${task.state==='completed'?'原合格成果保存在原版本，新生成与重试保持暂停。':'新派发保持暂停，原在途返回继续保存与审核。'}`));
   if(task.control&&task.control.state!=='active')card.append(el('p',workflowControlLabels[task.control.state]));
   card.append(...renderTaskControls(task,'task-recovery',input=>action(id,'task-control',input,'任务控制已保存。'),replacementDrafts));
   if(task.continuation)(ended?detail:card).append(el('p',(ended?'历史恢复核对：':'')+task.continuation.message,`task-recovery-resume-state-${task.requestId}`));
   if(task.actions?.check&&task.control?.state!=='stopped'&&!(task.controlActions??[]).includes('resume')&&!['completed','closed','failed','stopped','stopping','paused'].includes(task.state))card.append(button('继续（先核对原执行）',`task-recovery-resume-${task.requestId}`,()=>action(id,'continue-task',{stage:task.stage,requestId:task.requestId},'已核对原请求。')));
   if(task.recovery){const r=task.recovery,target=ended?detail:card;target.append(el('p',`原账本核对：${r.checkedAt??'已保留'}；${ended?'历史核对动作':'下一安全动作'}：${nextActions[r.nextAction]??'核对原记录并确认下一步'}。`));for(const issue of r.issues??[])target.append(el('p',typeof issue==='string'?issue:issue.message??issue.code));}
   if(task.coordination)(ended?detail:card).append(el('p',(ended?'历史':'')+deliveryText(task.coordination),`task-recovery-coordination-state-${task.requestId}`));
   if(task.production)(ended?detail:card).append(el('p',(ended?'历史':'')+deliveryText(task.production,true),`task-recovery-production-state-${task.requestId}`));
   if(task.actions?.check)card.append(button('核对原请求与调用状态',`task-recovery-check-${task.requestId}`,()=>task.stage==='component'?action(id,'check-generation',{requestId:task.requestId},'已核对原调用与账本，未投递协调或新增制作。'):refresh()));
   card.append(button(task.state==='revision_required'&&task.stage==='analysis'?'查看原分析与修订原因':'查看原任务与结果',`task-recovery-open-${task.requestId}`,()=>onTask(task)));
   if(task.actions?.closeAnalysis&&onCloseAnalysis)card.append(button(task.closurePending?'补存结束等待记录':'结束此次分析等待',`task-recovery-close-${task.requestId}`,()=>{const own=session;onCloseAnalysis(id,task,async p=>{if(own!==session||root.hidden||getProject()?.id!==id)return;acceptProject?.(p);await refresh();status.textContent='已结束此次分析等待。原记录保留，迟到结果不会自动应用。';});}));
   if(task.actions?.restoreReturn??task.state==='save_failed')card.append(button('恢复保存原返回',`task-recovery-save-${task.requestId}`,()=>action(id,'recover-task-return',{stage:task.stage,requestId:task.requestId},'原返回已恢复保存，可查看已有成果。')));
   if(task.actions?.coordinate){
    const evidence=el('textarea',null,`task-recovery-evidence-${task.requestId}`),key=id+':'+task.requestId,label=el('label','原聊天、原请求与账本的实际核对依据');evidence.maxLength=4000;evidence.value=evidenceDrafts.get(key)??'';evidence.oninput=()=>evidenceDrafts.set(key,evidence.value);label.append(evidence);card.append(label);
    const payload=()=>{evidenceDrafts.set(key,evidence.value);return {requestId:task.requestId,targetThreadId:task.targetThreadId,evidence:evidence.value};};
    card.append(button('恢复原任务协调（审核与收尾）',`task-recovery-coordinate-${task.requestId}`,()=>action(id,'recover-generation',payload(),'原任务协调已保存。')));
    if(task.actions.continueOriginal)card.append(button(`使用原剩余 ${task.remainingCalls} 次额度继续制作`,`task-recovery-continue-${task.requestId}`,()=>action(id,'continue-generation',payload(),'原预算续作记录已保存。')));
   }else if(task.stage==='component'&&task.actions?.check&&!task.recovery&&task.state!=='completed')card.append(el('p','原预算续作前，请先核对原调用、冻结输入与原账本。'));
   (task.pageId===pageId?currentRecords:otherRecords).append(card);
  }
 }
 function renderImports(id,batches,pageId){
  imports.replaceChildren();
  for(const batch of batches){
   const card=el('section',null,'task-recovery-import-'+batch.id);
   const items=batch.items.filter(item=>!pageId||(item.pageId??item.duplicateOf?.pageId)===pageId);
   const names={imported:'已导入',failed:'失败','skipped-duplicate':'已复用',pending:'等待原文件'};
   card.className='card';
   card.append(el('h2',`图片导入 · ${batch.items[0]?.name??batch.id}`),el('p',`已处理 ${batch.items.filter(item=>item.status!=='pending').length}/${batch.items.length} 项 · 原批次 ${batch.operationId}`));
   const members=el('ul');
   for(const item of items){
    const row=el('li',`${item.relativePath} · ${names[item.status]??item.status}${item.error?' · '+item.error:''}`);
    if(item.status==='imported'){
     const source=el('a','打开原文件');
     source.href=`/api/projects/${id}/image-import-source/${batch.id}?itemId=${encodeURIComponent(item.id)}`;
     source.target='_blank';source.rel='noopener';
     row.append(source);
    }
    members.append(row);
   }
   card.append(members,button(batch.items.some(item=>item.status==='failed')?'查看回执与失败项':'查看原导入批次','task-recovery-open-import-'+batch.id,()=>onImport(batch)));
   imports.append(card);
  }
 }
 return {cancelOccupancyReview(){
  if(root.hidden||!cancelReview)return false;
  cancelReview();return true;
 },async open(options={}){
  if(recordsProjectId!==getProject().id){
   rememberDirection();directionKey=null;direction.hidden=true;
   records=null;recordsProjectId=null;
   list.replaceChildren();summaries.replaceChildren();imports.replaceChildren();
   batchSelect.replaceChildren();batchSelect.value='';
  }
  closeOccupancy();root.hidden=false;busy=false;
  initialBatch=options.batchId;
  root.querySelector('#task-recovery-back').textContent=options.returnTo?'返回批量任务':'返回画布';
  nodeId=options.nodeId;
  nodeScope.disabled=nodeScope.hidden=!nodeId;
  scope.value=options.scope??'project';
  await refresh();
 },close(){closeOccupancy();rememberDirection();session++;busy=false;}};

}
