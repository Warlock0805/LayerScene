import {continueInCurrentChat,executionLabel,nativeWorkbenchAvailable} from './batch-workbench-host.js';
import {createComponentProgress,projectedBatchProgress} from './component-production-progress.js';

const memberStates={authorized:'已确认制作范围',queued:'待原聊天处理','out-of-scope':'本次范围外',
 missing:'缺件',unverified:'待核对','in-flight':'在途或原返回待核对','pending-review':'待审核',failed:'需处理',adopted:'已通过'};
const artifactNames={qualified:'原审核通过的 PNG',candidate:'待审候选','reviewed-candidate':'原审核候选',
 rejected:'失败候选',intermediate:'中间图'};

export async function continueBatchComponentAssets(request,batchId,entry){
 const base=`/${batchId}/production`,approval=entry.review.approval;
 const reference={listEntryId:entry.id,approvalId:approval.id};
 const {dispatch}=await request(`${base}/dispatch`,reference);
 if(approval.intent==='reuse'){
  if(continueInCurrentChat(dispatch))return '已确认零额度复用，等待原聊天回执。';
  const result=await request(`${base}/claim`,reference);
  return `已复用 ${result.reused.length} 件审核通过的 PNG，新增生图 0 次。`;
 }
 return continueInCurrentChat(dispatch)?'已保存组件制作确认，等待原生宿主回执。':'已保存组件制作确认，可在 Codex 接续原请求。';
}

export function renderBatchComponentAssets({entry,section,batchId,element,request,onChange,onAvailability}){
 const showAssets=entry.evidence||['reuse','production'].includes(entry.review.approval?.intent);
 if(!showAssets&&entry.status!=='confirmed'){onAvailability?.([]);return;}
 const root=element('section',undefined,'batch-component-review'),base=`/${batchId}/production`;
 root.id='batch-component-review';
 section.append(root);
 const message=element('p','','muted'),view=element('div');
 message.setAttribute('role','status');
 const progress=element('div');
 progress.id='batch-component-progress';
 root.append(element('h4','组件 PNG 验收'),progress,message,view);
 const params=new URLSearchParams({listEntryId:entry.id,approvalId:entry.review.approval?.id??''});
 const showProgress=createComponentProgress(progress,()=>request(`${base}/usage?${params}`));
 let selectedComponent=null,selectedArtifact=null,tone='light',page=null,busy=false;
 let version,delayedPage,sequence=0,retryAt=Infinity;
 const group=new Map();
 function control(label,id,action){
  const button=element('button',label);
  button.type='button';
  if(id)button.id=id;
  button.onclick=action;
  return button;
 }
 async function update(action){
  if(busy)return;
  ++sequence;
  busy=true;
  try{await action();}
  catch(error){message.textContent=error.message;message.setAttribute('role','alert');}
  finally{busy=false;}
 }
 const watch=entry.review.approval?.intent==='production';
 const readVersion=async()=>(await request(`${base}/version?listEntryId=${entry.id}`)).version;
 const editing=()=>group.size||view.contains(document.activeElement)||
  [...view.querySelectorAll('textarea')].some(field=>field.value)||[...view.querySelectorAll('details')].some(detail=>detail.open);
 function applyPage(next){
  if(!root.isConnected||!next)return;
  page=next;delayedPage=null;
  onAvailability?.(page.members.filter(member=>member.reusable).map(member=>member.id));
  root.hidden=!showAssets&&!page.members.some(member=>member.artifacts.length);
  render();
 }
 async function load(automatic=false){
  const turn=++sequence;
  const snapshot=watch?await readVersion().catch(()=>null):null;
  if(turn!==sequence||!root.isConnected)return;
  if(automatic&&snapshot!=null&&snapshot===version&&Date.now()<retryAt){
   if(delayedPage&&!editing())applyPage(delayedPage);
   return;
  }
  const data=await request(`${base}?listEntryId=${entry.id}`);
  const next=data.pages[0];
  if(turn===sequence&&root.isConnected&&next){
   version=snapshot;
   retryAt=next.issues?.length?Date.now()+30000:Infinity;
   const current=projectedBatchProgress(next);
   showProgress(current?[current]:[]);
   if(automatic&&editing())delayedPage=next;
   else applyPage(next);
  }
 }
 async function poll(){
  if(!root.isConnected)return;
  if(!busy&&!document.hidden){
   try{await load(true);}catch{/* 保留最近一次已核验的结果，下一轮重连。 */}
  }
  if(root.isConnected)setTimeout(poll,3000);
 }
 function photo(url,label,native=false){
  const figure=element('figure');
  const area=element('div',undefined,native?`batch-component-preview batch-component-preview-${tone}`:'batch-component-source');
  const image=element('img');
  if(native)area.id='batch-component-png-surface';
  image.alt=label;
  image.src=url;
  image.onload=()=>{if(native)figure.firstElementChild.textContent=`${label} · ${image.naturalWidth} × ${image.naturalHeight}`;};
  image.onerror=()=>{image.hidden=true;area.append(element('p','原 PNG 暂不可读，请核对原文件。','batch-warning'));};
  figure.append(element('figcaption',label),area);
  area.append(image);
  return figure;
 }
 async function save(decisions){
  await update(async()=>{
   message.setAttribute('role','status');
   if(decisions.some(decision=>!decision.note.trim()))throw new Error('请填写实际对照的审核意见。');
   await request(`${base}/review`,{listEntryId:page.listEntryId,decisions});
   group.clear();
   await load();
   message.textContent='审核意见已保存。';
   await onChange?.();
  });
 }
 function render(){
  view.replaceChildren();
  const header=element('div',undefined,'batch-component-summary');
  const members=page.members;
  const counts=Object.entries(memberStates).map(([key,label])=>[members.filter(member=>member.status===key).length,label])
   .filter(([count])=>count).map(([count,label])=>`${label} ${count}`);
  header.append(element('p',counts.join(' · ')));
  if(page.requiredReady)header.append(element('p','该页必要组件齐备。'));
  if(page.componentDeliveryComplete&&page.endAt==='components')header.append(element('p','已完成本次组件 PNG 交付范围。'));
  if(page.originalCalls){
   const {reserved,limit,stopReason}=page.originalCalls;
   header.append(element('p',`原账本已预留 ${reserved} / ${limit}`));
   if(stopReason==='timeout_circuit'&&page.originalCalls.consecutiveInfrastructureFailures>=5)
    header.append(element('p','连续 5 次基础设施异常，已暂停本批新增派发。','batch-warning'));
   if(stopReason==='first-failure')header.append(element('p','本次制作已在首次实际失败处停止。','batch-warning'));
   if(stopReason==='approved_call_limit')header.append(element('p','原批准调用额度已用完。','batch-warning'));
  }
  for(const issue of page.issues)header.append(element('p',issue,'batch-warning'));
  if(page.execution){
   header.append(element('p',executionLabel(page.execution)));
   if(page.execution.reason)header.append(element('p',page.execution.reason,'batch-warning'));
  }else if(page.approval?.intent==='reuse'){
   if(page.request?.reused)header.append(element('p',`已复用 ${page.request.reused.length} 件审核通过的 PNG，新增生图 0 次。`));
   else header.append(control('接续已确认的复用','batch-component-continue',()=>update(async()=>{
    message.textContent=await continueBatchComponentAssets(request,batchId,entry);
    await load();
    await onChange?.();
   })));
  }else if(page.approval?.intent==='production'){
   if(!page.request?.claimedAt)header.append(element('p','发送制作指令即授权每张源图由一名独立子代理持续处理全部所选组件，每次 alpha 调用另派全新执行者。沿用本次确认的额度和停止条件。','muted'));
   if(nativeWorkbenchAvailable()&&!page.request?.claimedAt)header.append(control('接续此项制作','batch-component-continue',()=>update(async()=>{
    message.textContent=await continueBatchComponentAssets(request,batchId,entry);
    await load();
   })));
  }
  if(page.approval?.intent==='production'&&!page.componentDeliveryComplete&&(!nativeWorkbenchAvailable()||page.request?.claimedAt)){
   const args={action:'handoff',batchId,listEntryId:entry.id,approvalId:page.approval.id,compact:true};
   const command=`@叠境 请调用 layerscene_batch_component_assets，参数 ${JSON.stringify(args)}。我授权每张源图交给一名全新上下文的图片级子代理持续处理全部已授权成员，只传任务包路径、SHA-256、taskId 和必要操作。每次 alpha 调用另派全新上下文执行者。沿用原预算、确认和停止条件，先核对已有执行者与原账本，不重复派发。`;
   const copy=control('复制制作指令，发送到聊天','batch-component-copy',async()=>{
    try{
     await navigator.clipboard.writeText(command);
     message.textContent='已复制。发送到原聊天后才授权独立子代理处理已确认的制作范围。';
    }catch{
     const field=element('textarea');
     field.readOnly=true;field.value=command;field.setAttribute('aria-label','手动复制制作指令');
     header.append(field);field.select();
    }
   });
   header.append(copy);
  }
  header.append(control('核对原制作记录','batch-component-refresh',()=>update(load)));
  view.append(header);
  for(const member of members){
   const row=element('div',undefined,'batch-component-member');
   const choose=control(`${member.id} ${member.name} · ${memberStates[member.status]}`,`batch-component-${member.id}`,()=>{
    selectedComponent=member.id;selectedArtifact=null;render();
    document.getElementById('batch-component-artifact')?.focus();
   });
   choose.setAttribute('aria-pressed',String(selectedComponent===member.id));
   row.append(choose);
   if(member.reason)row.append(element('p',member.reason,'muted'));
   const qualified=member.artifacts.find(asset=>asset.kind==='qualified'&&asset.id!==member.adopted?.id);
   if(qualified){
    const label=element('label','加入成组采用'),check=element('input');
    check.type='checkbox';
    check.checked=group.has(member.id);
    check.onchange=()=>{if(check.checked)group.set(member.id,qualified.id);else group.delete(member.id);};
    label.append(check);
    row.append(label);
   }
   view.append(row);
  }
  if(members.some(member=>member.artifacts.some(asset=>asset.kind==='qualified'&&asset.id!==member.adopted?.id))){
   const label=element('label','成组采用意见'),note=element('textarea');
   note.maxLength=2000;
   label.append(note);
   view.append(label,control('采用所选合格 PNG','batch-component-adopt-group',()=>{
    if(!group.size){message.textContent='请勾选实际核对过的 PNG。';return;}
    return save([...group].map(([componentId,artifactId])=>({componentId,artifactId,verdict:'adopt',note:note.value})));
   }));
  }
  const current=members.find(member=>member.id===selectedComponent);
  if(!current?.artifacts.length)return;
  const choice=element('select'),choiceLabel=element('label','核对 PNG');
  choice.id='batch-component-artifact';
  for(const asset of current.artifacts){
   const option=element('option',`${artifactNames[asset.kind]} · ${asset.attemptId??asset.sha256.slice(0,12)}`);
   option.value=asset.id;choice.append(option);
  }
  const asset=current.artifacts.find(asset=>asset.id===selectedArtifact)??current.adopted??current.artifacts[0];
  choice.value=asset.id;
  choice.onchange=()=>{selectedArtifact=choice.value;render();};
  choiceLabel.append(choice);
  view.append(choiceLabel);
  const previews=element('div',undefined,'batch-component-pair');
  previews.append(photo(page.sourceImageUrl,'原依据图'),photo(asset.imageUrl,'原尺寸 PNG',true));
  const controls=element('div');
  for(const [key,label] of [['light','浅底'],['dark','深底']]){
   const button=control(label,`batch-component-${key}`,()=>{
    tone=key;
    document.getElementById('batch-component-png-surface').className=`batch-component-preview batch-component-preview-${tone}`;
    for(const child of controls.querySelectorAll('button'))child.setAttribute('aria-pressed',String(child.id===button.id));
   });
   button.setAttribute('aria-pressed',String(tone===key));
   controls.append(button);
  }
  const details=element('details');
  details.append(element('summary','原 PNG 与审核记录'),element('p',asset.reason??current.reason??'已定位选中候选'),
   element('code',asset.sha256),element('p',asset.path),element('p',asset.recordPath));
  const previous=current.decisions.find(decision=>decision.artifactId===asset.id);
  if(previous)details.append(element('p',previous.note));
  const review=element('label','审核意见'),note=element('textarea');
  note.id='batch-component-review-note';
  note.maxLength=2000;
  review.append(note);
  const decide=verdict=>save([{componentId:current.id,artifactId:asset.id,verdict,note:note.value}]);
  view.append(controls,previews,details,review);
  if(asset.kind==='qualified')view.append(control('采用此 PNG','batch-component-adopt',()=>decide('adopt')));
  view.append(control('记录缺陷并退回','batch-component-reject',()=>decide('reject')));
 }
 if(watch)setTimeout(poll,3000);
 return update(load);
}
