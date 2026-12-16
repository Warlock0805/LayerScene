import {continueInCurrentChat,executionLabel,nativeWorkbenchAvailable} from './batch-workbench-host.js';

const styleElement=(tag,value,className)=>{
 const node=document.createElement(tag);
 if(value!==undefined)node.textContent=value;
 if(className)node.className=className;
 return node;
};

function styleButton(label,id,action){
 const button=styleElement('button',label);
 button.type='button';
 if(id)button.id=id;
 button.onclick=action;
 return button;
}

function styleInput(container,label,{id,type='text',value='',min,max}={}){
 const field=styleElement('label',label),input=styleElement(type==='textarea'?'textarea':type==='select'?'select':'input');
 if(id)input.id=id;
 if(!['textarea','select'].includes(type))input.type=type;
 input.value=value;
 if(min!==undefined)input.min=min;
 if(max!==undefined)input.max=max;
 field.append(input);container.append(field);
 return input;
}

function styleOption(input,value,label){const option=styleElement('option',label);option.value=value;input.append(option);}
function styleStops(container,conditions){
 const list=styleElement('ul');
 for(const condition of conditions)list.append(styleElement('li',condition));
 container.append(list);
}

function stylePhoto(url,label){
 const node=styleElement('div',undefined,'batch-style-photo'),image=styleElement('img');
 image.src=url;image.alt=label;image.loading='lazy';
 image.onerror=()=>{image.hidden=true;image.after(styleElement('p','这个文件版本暂无法预览。','batch-warning'));};
 node.append(styleElement('p',label,'muted'),image);
 return node;
}

function reviewDetails(candidate,call){
 const details=styleElement('details');
 details.append(styleElement('summary','文件与原制作记录'),styleElement('p',`候选 SHA-256 · ${candidate.image.sha256}`),styleElement('code',candidate.image.path));
 if(call?.plan){
  details.append(styleElement('p',call.plan.scope),styleElement('code',call.plan.prompt.path),styleElement('pre',call.plan.promptText));
 }
 if(call?.snapshot)details.append(styleElement('p','原调用快照'),styleElement('code',call.snapshot.path));
 if(candidate.files)for(const [key,label] of [['formal','正式 PNG'],['components','同名组件记录'],['review','候选审查'],['promotion','正式晋级']]){
  details.append(styleElement('p',label),styleElement('code',candidate.files[key].path));
 }
 return details;
}

export async function loadBatchStyle(batch,{request,feedback,onLock,container=document.getElementById('batch-style'),representativeItemId}){
 const base=`/${batch.id}/style`,styleURL=`/api/batch-workbench${base}`;
 const sourceURL=sourceId=>`/api/batch-workbench/${batch.id}/sources/${sourceId}/image`;
 const matchesPage=exploration=>!representativeItemId||exploration?.proposal.source.itemId===representativeItemId;
 const representativeSources=()=>batch.items.filter(item=>!representativeItemId||item.id===representativeItemId)
  .flatMap(item=>item.sources.filter(source=>source.availability==='available').map(source=>({item,source})));
 let state,busy=false;
 async function send(action,body,message){
  if(busy)return;
  busy=true;
  const buttons=container.querySelectorAll('button');
  for(const button of buttons)button.disabled=true;
  try{
   state=await request(`${base}/${action}`,body);
   if(action==='approve')continueInCurrentChat({batchId:batch.id,kind:'sample',approvalId:body.explorationId});
   render();feedback(message);
   if(action==='lock'){
    const reference=state.reference;
    if(reference?.id===body.decisionId&&reference.remaining.items.length&&reference.remaining.limit>0)
     continueInCurrentChat({batchId:batch.id,kind:'visuals',approvalId:reference.id});
    await onLock?.();
   }
  }
  catch(error){for(const button of buttons)button.disabled=false;feedback(error.message,true);}
  finally{busy=false;}
 }

 function proposalForm(parent){
  const available=representativeSources();
  if(!available.length){parent.append(styleElement('p','请先核对一张与登记版本一致的素材。','batch-warning'));return;}
  const form=styleElement('div'),choice=styleInput(form,'代表界面',{type:'select',id:'batch-style-page'});
  const proposed=matchesPage(state.current)?state.current?.proposal:null,recommended=representativeItemId?null:state.recommendation;
  if(recommended){
   const page=batch.items.find(item=>item.id===recommended.itemId);
   styleOption(choice,'recommended',`推荐 · ${page.name}`);
  }
  for(const {item,source} of available)styleOption(choice,source.id,`${item.name}${item.businessState?` · ${item.businessState}`:''}${item.sources.length>1?` · ${source.path}`:''}`);
  choice.value=proposed?.selection==='manual'&&available.some(({source})=>source.id===proposed.source.sourceId)?proposed.source.sourceId:
   recommended?'recommended':available[0].source.id;
  const explanation=styleElement('p',recommended?.reason??'','muted');
  choice.onchange=()=>{explanation.hidden=choice.value!=='recommended';};choice.onchange();
  form.append(explanation);
  const instructions=styleInput(form,'风格方向',{type:'textarea',id:'batch-style-instructions',value:proposed?.instructions});
  const reference=styleInput(form,'参考图绝对路径（可选）',{id:'batch-style-input-reference',value:proposed?.reference?.path});
  reference.spellcheck=false;
  const limit=styleInput(form,'样图探索调用次数',{type:'number',id:'batch-style-limit',value:String(proposed?.limit||1),min:1,max:3});
  form.append(styleButton('核对样图探索范围','batch-style-propose',()=>{
   const picked=choice.value==='recommended'?recommended:available.find(entry=>entry.source.id===choice.value);
   if(!picked)return;
   const {itemId,sourceId}=choice.value==='recommended'?picked:{itemId:picked.item.id,sourceId:picked.source.id};
   const path=reference.value.trim().replace(/^"(.*)"$/,'$1');
   return send('propose',{operationId:crypto.randomUUID(),selection:choice.value==='recommended'?'recommended':'manual',itemId,sourceId,
    instructions:instructions.value,limit:Number(limit.value),...(path?{referencePath:path}:{})},'已保存待确认的样图范围。');
  }));
  if(!proposed){parent.append(form);return;}
  const details=styleElement('details');
  details.append(styleElement('summary',representativeItemId?'开始新的样图探索':'重新选择样图或调整探索授权'),form);
  parent.append(details);
 }

 function reuseForm(parent){
  const [selected]=representativeSources();
  if(!selected)return;
  const {item,source}=selected,details=styleElement('details');
  details.append(styleElement('summary','从已有换风格成果开始 · 新增生图 0 次'));
  const manifest=styleInput(details,'原 ui-style-job.json 绝对路径',{id:'batch-style-reuse-manifest'});
  const stem=styleInput(details,'原清单页面 stem',{id:'batch-style-reuse-stem'});
  details.append(styleButton('接回已有样图','batch-style-reuse',()=>send('reuse',{
   operationId:crypto.randomUUID(),itemId:item.id,sourceId:source.id,
   manifestPath:manifest.value.trim().replace(/^"(.*)"$/,'$1'),stem:stem.value.trim()
  },'已核对原清单、候选及审核状态。')));
  parent.append(details);
 }

 function exploration(parent,current){
  const {source,reference,instructions,limit,stop}=current.proposal,box=styleElement('div');box.id='batch-style-scope';
  const reused=current.original?.mode==='reuse';
  box.append(styleElement('h3',reused?'已有样图成果':current.approval?'已确认的样图探索':'待确认的样图探索'),
   styleElement('p',`${source.name} · ${source.width} × ${source.height} · ${reused?'新增生图 0 次':`最多 ${limit} 次`}`),
   styleElement('code',source.path),styleElement('p',instructions));
  if(reference)box.append(styleElement('p',`参考图 · ${reference.path}`));
  const photos=styleElement('div',undefined,'batch-style-compare');
  photos.append(stylePhoto(sourceURL(source.sourceId),'选定原图'));
  if(reference)photos.append(stylePhoto(`${styleURL}/explorations/${current.id}/reference`,'选定参考图'));
  box.append(photos);styleStops(box,stop);
  if(!current.approval)box.append(styleButton(nativeWorkbenchAvailable()?'确认并继续':'确认样图探索','batch-style-approve',
   ()=>send('approve',{explorationId:current.id},'已确认本轮样图探索。')));
  else{
   const currentCall=current.calls.at(-1);
   const status=currentCall?.status==='awaiting-result'?'已有原调用，等待核对返回':currentCall?.status==='failed'?'原调用失败，等待处理':
    current.candidates.length?'已有样图候选可对照':'等待本轮原 skill 记录';
   box.append(styleElement('p',`${status} · 本轮已登记 ${current.used} / ${current.original?.limit??limit} 次`));
   if(currentCall?.reason)box.append(styleElement('p',currentCall.reason,'batch-warning'));
   if(!state.references.some(reference=>reference.explorationId===current.id)){
    if(current.execution){
     box.append(styleElement('p',executionLabel(current.execution)));
     if(current.execution.reason)box.append(styleElement('p',current.execution.reason,'batch-warning'));
    }else if(nativeWorkbenchAvailable()&&!current.calls.length)box.append(styleButton('接续已确认任务','batch-style-continue',
     ()=>continueInCurrentChat({batchId:batch.id,kind:'sample',approvalId:current.id})));
    else if(!nativeWorkbenchAvailable())box.append(styleElement('p','在当前聊天按已确认范围接续样图探索。','muted'));
   }
   const key=styleElement('p','批次及探索标识','muted');
   key.append(styleElement('code',` ${batch.id} / ${current.id}`));box.append(key);
   originalForm(box,current);
  }
  parent.append(box);
 }

 function originalForm(parent,current){
  if(current.calls.length&&!current.original)return;
  const original=current.original,details=styleElement('details');
  details.append(styleElement('summary',original?'核对原换风格记录':'接入原换风格记录'));
  if(original){
   details.append(styleElement('p',`${original.direction} · 需求版本 ${original.version}`),styleElement('code',original.reference.path));
  }else if(current.approval.reference){
   details.append(styleElement('p','本轮试做在首个调用前绑定原清单。','muted'));
  }
  const manifest=styleInput(details,'原 ui-style-job.json 绝对路径',{value:original?.manifestPath}),stem=styleInput(details,'原清单页面 stem',{value:original?.stem});
  const mode=styleInput(details,'制作来源',{type:'select'});
  if(current.approval.reference)styleOption(mode,'current','本轮探索');
  styleOption(mode,'reuse','已有结果');
  mode.value=original?.mode??(current.approval.reference?'current':'reuse');
  for(const input of [manifest,stem,mode])input.disabled=!!original;
  details.append(styleButton(original?'刷新原清单与候选':'核对原清单',undefined,()=>send('sync',{explorationId:current.id,mode:mode.value,
   manifestPath:manifest.value.trim().replace(/^"(.*)"$/,'$1'),stem:stem.value.trim()},'已核对原换风格记录。')));
  parent.append(details);
 }

 function candidates(parent){
  const all=state.explorations.filter(matchesPage).flatMap(exploration=>exploration.candidates.map(candidate=>({candidate,exploration}))).reverse();
  if(!all.length)return;
  const body=styleElement('div');body.id='batch-style-candidates';
  body.append(styleElement('h3','样图版本对照'));
  const statuses={qualified:'原 skill 已验收','awaiting-review':'待人工采用',needs_repair:'需返修',returned:'待原 skill 审查',
   components_pending:'待原 skill 晋级','needs-review':'原证据待核对',accepted:'历史晋级版',blocked:'处理受阻'};
  for(const {candidate,exploration} of all){
   const {source,instructions}=exploration.proposal,call=exploration.calls.find(call=>call.id===candidate.callId);
   const card=styleElement('section',undefined,'batch-style-candidate');
   const selection=state.reference?.candidateId===candidate.id?' · 当前参考':'';
   card.append(styleElement('h4',`${source.name} · 第 ${call?.sequence??exploration.calls.indexOf(call)+1} 版 · ${statuses[candidate.status]??candidate.status}${selection}`));
   if(representativeItemId)card.append(styleElement('p',`${instructions} · ${candidate.image.sha256.slice(0,12)}`));
   const compare=styleElement('div',undefined,'batch-style-compare');
   compare.append(stylePhoto(sourceURL(source.sourceId),'原图'),stylePhoto(`${styleURL}/images/${candidate.id}`,'候选图'));
   card.append(compare,reviewDetails(candidate,call));
   if(call?.reason||candidate.issue)card.append(styleElement('p',call?.reason??candidate.issue,'batch-warning'));
   const changes=exploration.revisions.filter(row=>row.candidateId===candidate.id);
   for(const change of changes)card.append(styleElement('p',`调整意见 · ${change.note}`));
   if(candidate.origin==='text-exploration'&&state.current?.id===exploration.id&&exploration.calls.at(-1)?.id===candidate.callId&&
    exploration.used<exploration.approval.limit&&!state.references.some(reference=>reference.explorationId===exploration.id)){
    const revision=styleElement('details');revision.append(styleElement('summary','对这版提出调整'));
    const note=styleInput(revision,'调整意见',{type:'textarea'});
    revision.append(styleButton('确认调整意见',undefined,()=>send('revise',{explorationId:exploration.id,candidateId:candidate.id,note:note.value},'已记录这版的调整意见。')));
    card.append(revision);
   }
   body.append(card);
  }
  parent.append(body);
  const eligible=all.filter(({candidate})=>['qualified','awaiting-review'].includes(candidate.status));
  if(!eligible.length)return;
  const options=styleElement('div'),pick=styleInput(options,'拟采用的样图',{type:'select',id:'batch-style-pick'});
  for(const {candidate,exploration} of eligible){
   const call=exploration.calls.find(call=>call.id===candidate.callId);
   const label=representativeItemId?exploration.proposal.instructions:exploration.proposal.source.name;
   styleOption(pick,candidate.id,`${label} · 第 ${call?.sequence??exploration.calls.indexOf(call)+1} 版 · ${candidate.image.sha256.slice(0,12)}`);
  }
  pick.value=state.pendingReference?.candidateId??state.reference?.candidateId??eligible[0].candidate.id;
  if(!eligible.some(({candidate})=>candidate.id===pick.value))pick.value=eligible[0].candidate.id;
  const pages=styleElement('fieldset');pages.id='batch-style-remaining';
  const limit=styleInput(options,'余图调用总额度',{type:'number',value:'0',min:0});
  const selected=()=>Array.from(pages.querySelectorAll('input')).filter(input=>input.checked).map(input=>input.value);
  pick.onchange=()=>{
   pages.replaceChildren(styleElement('legend','剩余页面范围'));
   const {exploration}=eligible.find(({candidate})=>candidate.id===pick.value);
   const prior=state.pendingReference?.candidateId===pick.value?state.pendingReference:state.reference?.candidateId===pick.value?state.reference:null;
   for(const item of batch.items.filter(item=>item.id!==exploration.approval.source.itemId)){
    const label=styleElement('label',undefined,'batch-check'),input=styleElement('input');
    input.type='checkbox';input.value=item.id;input.disabled=!item.sources.some(source=>source.availability==='available');
    input.checked=!!prior?.remaining.items.some(page=>page.itemId===item.id);
    input.onchange=()=>{const count=selected().length;if(!representativeItemId||!count)limit.value=String(count);};
    label.append(input,styleElement('span',`${item.name}${item.businessState?` · ${item.businessState}`:''}`));pages.append(label);
   }
   limit.value=String(prior?.remaining.limit??0);
  };
  pick.onchange();options.append(pages,styleButton('核对采用版本及余图','batch-style-review',()=>send('review',{
   operationId:crypto.randomUUID(),candidateId:pick.value,remainingItemIds:selected(),limit:Number(limit.value)},'请核对待锁定的参考版本和余图授权。')));
  parent.append(options);
 }

 function locked(parent,value,pending){
  if(!value)return;
  const box=styleElement('div',undefined,'batch-style-decision');box.id=pending?'batch-style-decision':'batch-style-reference';
  const {remaining,source,candidateId,image}=value;
  const budget=remaining.limit?`新增生图最多 ${remaining.limit} 次`:'新增生图 0 次';
  const adoption=representativeItemId?(remaining.items.length?`${remaining.items.length} 个余图界面 · ${budget}`:'仅交付样图 · 新增生图 0 次'):
   remaining.items.length?`${remaining.items.length} 张余图 · 最多 ${remaining.limit} 次`:'仅交付样图';
  box.append(styleElement('h3',pending?'待确认的参考与授权':'当前风格参考'),
   styleElement('p',`${pending?adoption:`已锁定 · ${adoption}`} · ${source.name}`),styleElement('code',image.sha256),
   stylePhoto(pending?`${styleURL}/images/${candidateId}`:`${styleURL}/references/${value.id}/image`,'拟采用或已锁定图版'));
  for(const page of remaining.items)box.append(styleElement('p',`${page.name} · ${page.path}`));
  if(remaining.items.length)styleStops(box,remaining.stop);
  if(pending){
   if(state.reference){
    const changed=state.reference.candidateId!==candidateId?'替换参考版本':'变更余图授权';
    box.append(styleElement('p',`待确认 · ${changed}`,'batch-warning'));
   }
   box.append(styleButton(nativeWorkbenchAvailable()&&remaining.items.length&&remaining.limit>0?'确认并继续':'确认采用并锁定','batch-style-lock',
    ()=>send('lock',{decisionId:value.id},'已锁定所选样图版本及余图授权。')));
  }
  parent.append(box);
 }

 function render(){
  const content=styleElement('div',undefined,'batch-style-content');
  locked(content,state.reference,false);proposalForm(content);
  if(representativeItemId)reuseForm(content);
  if(state.current&&matchesPage(state.current)){
   if(state.workflowIssue)content.append(styleElement('p',state.workflowIssue,'batch-warning'));
   else if(state.workflow)content.append(styleElement('p',`样图工作流 ${state.workflow.version} · ${state.workflow.fingerprint.slice(0,12)}`));
   exploration(content,state.current);
  }
  const previous=state.explorations.slice(0,-1).filter(matchesPage).reverse();
  if(previous.length){
   const history=styleElement('details');history.append(styleElement('summary','旧样图授权'));
   for(const old of previous)history.append(styleElement('p',
    `${old.proposal.source.name} · ${old.proposal.instructions} · ${old.approval?`已确认 ${old.used} / ${old.approval.limit} 次`:'待确认'}`));
   content.append(history);
  }
  candidates(content);
  if(!representativeItemId||state.pendingReference?.source.itemId===representativeItemId)locked(content,state.pendingReference,true);
  container.replaceChildren(...(representativeItemId?[content]:[styleElement('h2','样图与批次风格'),content]));
 }

 try{state=await request(base);render();}
 catch(error){container.replaceChildren(styleElement('h2','样图与批次风格'),styleElement('p',error.message,'batch-warning'));}
}
