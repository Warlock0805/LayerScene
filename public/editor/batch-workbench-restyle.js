import {continueInCurrentChat,executionLabel,nativeWorkbenchAvailable} from './batch-workbench-host.js';

export function createBatchRestylePanel({request,element,onAdopt}){
 const labels={
 pending:'待写原提示词',prompt_ready:'已有原提示词',generating:'调用待回接',returned:'候选待审',
 needs_repair:'需要返修',components_pending:'待原 skill 晋级',accepted:'原 skill 已晋级',blocked:'处理受阻',
 historical:'已有版本',reviewed:'原审查通过',submitted:'原请求待回接'
};
 const tasks={generate:'可沿原批准继续制作',recover_call:'先核对原调用',review_output:'先审查原候选',
 sync_components:'待同步同名组件记录',promote:'待正式晋级',budget_exhausted:'原调用额度已用完',
 diagnose:'已到原 skill 止损条件',write_prompt:'待写原提示词'};
 const issueLabels={specific:'明确问题',taste:'待审美判断',authorization:'待追加或变更授权'};
 const panel=document.getElementById('batch-restyle');
 let batch,state,prefix,status,busy=false;
 const fullPath=value=>value.trim().replace(/^"(.*)"$/,'$1');
 const button=(label,action)=>{
  const node=element('button',label);
  node.type='button';node.onclick=action;
  return node;
 };
 const labelInput=(parent,label,{tag='input',type,value}={})=>{
  const field=element('label',label),input=element(tag);
  if(type)input.type=type;
  if(value!==undefined)input.value=value;
  field.append(input);parent.append(field);
  return input;
 };
 const photo=(label,url)=>{
  const figure=element('figure',undefined,'batch-style-photo'),image=element('img');
  image.src=url;image.alt=label;image.loading='lazy';
  image.onerror=()=>{image.hidden=true;image.after(element('p','该图版暂不可读。','batch-warning'));};
  figure.append(image,element('figcaption',label));return figure;
 };
 const list=(parent,items)=>{
  const group=element('ul');
  for(const item of items)group.append(element('li',item));
  parent.append(group);
 };
 const inputNote=(parent,label)=>labelInput(parent,label,{tag:'textarea'});
 const sourceImage=id=>`/api/batch-workbench/${batch.id}/sources/${id}/image`;
 const adoptedImage=id=>`/api/batch-workbench/${batch.id}/resume/${id}/image`;
 const itemName=id=>batch.items.find(item=>item.id===id)?.name??id;
 const itemAnchor=(id,callId)=>`batch-restyle-${id}${callId?`-${callId}`:''}`;
 const continueAfter=afterAdoptionId=>continueInCurrentChat({batchId:batch.id,kind:'visuals',approvalId:state.reference.id,afterAdoptionId});
 const focusTarget=()=>{
  const hash=location.hash.slice(1);
  if(!hash.startsWith('batch-restyle-'))return;
  const node=document.getElementById(hash);
  if(!node)return;
  for(let parent=node;parent&&parent!==panel;parent=parent.parentElement){if(parent.tagName==='DETAILS')parent.open=true;}
  node.scrollIntoView?.({block:'nearest'});
 };
 async function submit(action,input){
  if(busy)return;
  busy=true;
  const buttons=Array.from(panel.querySelectorAll('button')).filter(button=>!button.disabled);
  for(const button of buttons)button.disabled=true;
  try{
   state=await request(`${prefix}/${action}`,input);
   render();
   if(action==='adopt'){
    if(state.nextAfterAdoptionId&&state.adoption?.id===state.nextAfterAdoptionId)continueAfter(state.nextAfterAdoptionId);
    await onAdopt(batch);
   }
  }catch(error){status.textContent=error.message;status.className='batch-warning';}
  finally{for(const button of buttons)button.disabled=false;busy=false;}
 }
 function bindForm(parent,reference,mode){
  const box=element('details');box.append(element('summary',mode==='reuse'?'接入已有换风格记录':'绑定本轮原换风格记录'));
  const path=labelInput(box,'原 ui-style-job.json 绝对路径');
  path.spellcheck=false;
  box.append(button('核对并绑定原清单',()=>submit('bind',{
   manifestPath:fullPath(path.value),mode,...(reference?{referenceId:reference.id}:{})
  })));
  parent.append(box);
 }
 function renderSharing(parent){
  const current=Array.from(new Map(state.shares.map(share=>[share.interfaceId,share])).values());
  for(const share of current){
   const card=element('details');card.append(element('summary',`${share.identity.name} · 已确认共享关系`));
   list(card,share.states.map(state=>`${itemName(state.itemId)} · ${state.businessState} · ${state.sha256.slice(0,12)}`));
   list(card,share.identity.parts);parent.append(card);
  }
  const states=batch.items.filter(item=>item.businessState);
  if(states.length<2)return;
  const form=element('details');form.append(element('summary','确认不同业务状态的共享关系'));
  const name=labelInput(form,'界面名称');
  const picks=states.map(item=>[item.id,labelInput(form,`${item.name} · ${item.businessState}`,{type:'checkbox'})]);
  const parts=inputNote(form,'已对照的共享部分，每行一项');
  form.append(button('确认状态和共享部分',()=>submit('share',{operationId:crypto.randomUUID(),name:name.value,
   itemIds:picks.filter(([,input])=>input.checked).map(([itemId])=>itemId),parts:parts.value.split(/\r?\n/).map(part=>part.trim()).filter(Boolean)})));
  parent.append(form);
 }
 function renderFileEvidence(parent,candidate){
  const details=element('details');
  details.append(element('summary','原文件与核对记录'),element('p',candidate.image.path),element('code',candidate.sha256));
  for(const [key,label] of [['raw','原始返回'],['formal','正式 PNG'],['components','同名组件清单'],['review','候选审核'],['promotion','晋级记录']]){
   const file=candidate.files?.[key];if(!file)continue;
   details.append(element('p',label),element('code',file.path),element('p',file.sha256,'muted'));
  }
  parent.append(details);
 }
 function renderCandidate(parent,run,row,candidate){
  const title=element('h5',`第 ${candidate.sequence??'—'} 版 · ${labels[candidate.status]??candidate.status}`);
  const compare=element('div',undefined,'batch-style-compare');
  compare.append(photo('原图',sourceImage(row.source.sourceId)),photo('候选',candidate.imageUrl));
  if(row.adopted)compare.append(photo('采用版',adoptedImage(row.adopted.id)));
  const card=element('div',undefined,'batch-style-candidate');
  card.id=itemAnchor(row.source.itemId,candidate.callId);
  card.append(title,compare);
  if(candidate.warning||candidate.reason)card.append(element('p',candidate.warning??candidate.reason,'batch-warning'));
  if(issueLabels[candidate.issue?.kind])card.append(element('p',`${issueLabels[candidate.issue.kind]} · ${candidate.issue.note}`,'batch-warning'));
  if(candidate.impact?.previousAdoptionId){
   const {pages,lists,shares}=candidate.impact;
   if(pages.length||lists.length||shares.length){
    card.append(element('p','采用后需复核的成果'));
    list(card,[...pages.map(page=>`${itemName(page.itemId)} · ${page.sha256.slice(0,12)}`),
     ...lists.map(entry=>`${itemName(entry.itemId)}的组件清单 · ${entry.id}`),
     ...shares.map(share=>`已确认的共享关系 · ${share.id}`)]);
   }
  }
  if(candidate.issue?.kind==='taste'){
   const review=element('details');review.append(element('summary','处理审美待决事项'));
   const note=inputNote(review,'本次实际判断');
   const resolve=decision=>submit('resolveIssue',{runId:run.id,callId:candidate.callId,decision,note:note.value});
   if(candidate.files)review.append(button('确认当前外观',()=>resolve('keep')));
   if(candidate.status==='needs_repair')review.append(button('确认定向返修',()=>resolve('repair')));
   card.append(review);
  }
  renderFileEvidence(card,candidate);
  parent.append(card);
  return card;
 }
 function selectRun(run,itemIds,finishAtVisuals){
  return submit('select',{referenceId:run.id,operationId:crypto.randomUUID(),itemIds,finishAtVisuals});
 }
 function renderRun(parent,run,isCurrent){
  const box=element('section',undefined,'batch-style-candidate');
  box.append(element('h3',isCurrent?'本轮余图':'已有整图记录'),element('code',run.manifestPath));
  if(run.originalStyle)box.append(element('p','原清单风格参考'),element('code',run.originalStyle.path),
   element('p',run.originalStyle.sha256,'muted'));
  if(run.error){box.append(element('p',run.error,'batch-warning'));parent.append(box);return;}
  const scope=run.selection?.itemIds??[];
  let finish;
  if(isCurrent){
   box.append(element('p',`原清单已登记 ${run.used} / ${run.contract.budget.batch_limit} 次`));
   finish=labelInput(box,'在整图采用后交付',{type:'checkbox'});
   finish.checked=run.selection.finishAtVisuals;
   box.append(button('安排已确认的整批余图',()=>selectRun(run,undefined,finish.checked)));
   if(run.schedulingIssue&&run.schedulingIssue!==state.workflowIssue)box.append(element('p',run.schedulingIssue,'batch-warning'));
  }
  const alerts=element('ul');
  alerts.hidden=true;
  box.append(alerts);
  const choices=[];
  for(const row of run.rows){
   const itemId=row.source.itemId,label=`${row.source.name}${row.source.businessState?` · ${row.source.businessState}`:''}`;
   const page=element('details');page.id=itemAnchor(itemId);
   page.append(element('summary',`${label} · ${labels[row.status]??row.status}${scope.includes(itemId)?' · 本轮安排':''}`));
   if(row.ready)page.append(element('p',tasks[row.ready]??row.ready));
   if(row.reason)page.append(element('p',row.reason,'batch-warning'));
   if(row.adopted){
    const adopted=element('a','查看已采用图和原确认');adopted.href=`?batchId=${batch.id}&resumeEntryId=${row.adopted.id}#batch-resume`;
    page.append(adopted);
   }
   if(row.waitingFor.length)page.append(element('p',`等待采用底图 · ${row.waitingFor.map(entry=>itemName(entry.itemId)).join('、')}`));
   if(isCurrent&&row.sampleBase&&!row.calls.length){
    const note=inputNote(page,'与目标状态及未变化区域的对照结果');
    page.append(button('确认原样复用锁定样图作为底图',()=>submit('reuseBase',{referenceId:run.id,confirmed:true,note:note.value})));
   }else if(isCurrent&&!row.sampleBase){
    const repair=run.repairs?.findLast(repair=>repair.completed&&repair.itemId===itemId&&
     (row.version==='repair-'+repair.id||row.activeCall===repair.callId&&row.status==='needs_repair'));
    if(repair){
     page.append(element('p',`已确认返修 · 生图上限 ${repair.callLimit} 次`));
     if(repair.dependents?.length)page.append(element('p','等待新底图的界面 · '+repair.dependents.map(dependent=>itemName(dependent.itemId)).join('、')));
     if(run.selection.id!==repair.id)page.append(button('恢复已确认返修',()=>submit('select',{
      referenceId:run.id,operationId:repair.id,itemIds:[itemId],finishAtVisuals:false,projectId:repair.projectId
     })));
    }else page.append(button('仅安排此页',()=>selectRun(run,[itemId],finish.checked)));
   }
   for(const call of row.calls.filter(call=>call.status==='submitted')){
    page.append(element('p',`等待核对原调用 · ${call.id}`,'batch-warning'));
    if(isCurrent)page.append(button('核对原调用',()=>submit('recover',{runId:run.id,callId:call.id})));
   }
   for(const candidate of row.candidates){
    const card=renderCandidate(page,run,row,candidate);
    if(candidate.warning||candidate.reason||issueLabels[candidate.issue?.kind]){
     const link=element('a',`${label} · 第 ${candidate.sequence??'—'} 版 · ${issueLabels[candidate.issue?.kind]??'核对候选'}`);
     link.href=`#${card.id}`;
     link.onclick=()=>{page.open=true;};
     const li=element('li');li.append(link);alerts.append(li);alerts.hidden=false;
    }
    if(candidate.canAdopt&&row.adopted?.adoption?.callId!==candidate.callId){
     const input=labelInput(card,'选中此版正式稿',{type:'checkbox'});
     choices.push({input,choice:{itemId,callId:candidate.callId,sha256:candidate.sha256,expectedAdoptionId:row.adopted?.id??null}});
    }
   }
   box.append(page);
  }
  if(choices.length)box.append(button('采用选中的正式稿',()=>submit('adopt',{runId:run.id,operationId:crypto.randomUUID(),
   choices:choices.filter(entry=>entry.input.checked).map(entry=>entry.choice)})));
  parent.append(box);
 }
 function render(){
  status=element('p','');
  status.setAttribute('role','status');
  panel.replaceChildren(element('h2','整图制作与采用'),status);
  const {reference,production,history,execution,nextAfterAdoptionId}=state;
  if(reference?.remaining.items.length){
   if(state.workflowIssue)panel.append(element('p',state.workflowIssue,'batch-warning'));
   else if(state.workflow)panel.append(element('p',`换风格工作流 ${state.workflow.version} · ${state.workflow.fingerprint.slice(0,12)}`));
   panel.append(element('p',`锁定样图 · ${reference.source.name} · ${reference.image.sha256.slice(0,12)}`));
   if(execution){
    panel.append(element('p',executionLabel(execution)));
    if(execution.reason)panel.append(element('p',execution.reason,'batch-warning'));
   }
   const scheduled=state.selection?.projectId;
   const alreadyIssued=execution&&(!scheduled||execution.selectionId===state.selection.id);
   if(!state.workflowIssue&&nativeWorkbenchAvailable()&&!alreadyIssued&&(!production||scheduled)&&reference.remaining.limit>0)panel.append(button('接续已确认余图',
    ()=>continueInCurrentChat({batchId:batch.id,kind:'visuals',approvalId:reference.id})));
   if(!state.workflowIssue&&nativeWorkbenchAvailable()&&nextAfterAdoptionId&&execution?.afterAdoptionId!==nextAfterAdoptionId)
    panel.append(button('继续已确认范围内的变体',()=>continueAfter(nextAfterAdoptionId)));
   if(production)renderRun(panel,production,true);
   else bindForm(panel,reference,'current');
  }
  if(state.stage==='sample-complete')panel.append(element('p','本次在样图阶段交付。'));
  if(state.stage==='visuals-complete')panel.append(element('p','所选整图已采用，可以交付。'));
  for(const run of history)renderRun(panel,run,false);
  bindForm(panel,null,'reuse');
  renderSharing(panel);
  focusTarget();
 }
 return {async show(currentBatch){
  batch=currentBatch;prefix=`/${batch.id}/restyle`;
  try{state=await request(prefix);render();}
  catch(error){panel.replaceChildren(element('p',error.message,'batch-warning'));}
 }};
}
