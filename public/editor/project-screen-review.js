const screenStages={
 'visual-review':'整图待确认','needs-repair':'整图需返修','component-analysis':'整图已采用',
 'awaiting-base':'等待底图','visual-production':'整图制作','blocked':'整图需处理'
};

export function initProjectScreenReview({api,address,getProject,getPage,isVisible,onChange,onProgress,onPage,onAnalysis,canLeave}){
 const byId=name=>document.getElementById('project-screen-review'+(name?'-'+name:''));
 const dialog=byId(),filter=byId('filter'),status=byId('status'),cards=byId('cards'),choices=byId('choices');
 const batchSelect=byId('batch'),confirmation=byId('confirmation');
 let cache,owner,sequence=0;

 function node(parent,tag,text){
  const item=document.createElement(tag);
  if(text!==undefined)item.textContent=text;
  parent.append(item);return item;
 }
 function button(parent,title,action,id){
  const item=node(parent,'button',title);
  item.type='button';item.onclick=action;if(id)item.id=id;
  return item;
 }
 const pageNamed=page=>[page.name,page.businessState].filter(Boolean).join(' · ');
 const path=id=>'/api/projects/'+id+'/screen-review';
 const current=scope=>owner===scope&&dialog.open&&getProject()?.id===scope.projectId&&isVisible();
 const say=(message,failed=false)=>{status.textContent=message;status.className=failed?'batch-warning':'';};
 const batch=()=>batchSelect.value||undefined;
 const pageId=()=>getPage()?.id;

 function returnLink(parent,relative,title,originPageId){
  const link=node(parent,'a',title),url=new URL(relative,location.href);
  const canvas=address?.searchParams.get('canvas');
  if(canvas)url.searchParams.set('canvas',canvas);
  url.searchParams.set('projectId',owner.projectId);
  url.searchParams.set('pageId',originPageId??pageId());
  url.searchParams.set('screenReview','1');
  link.href=url.href;
  link.onclick=event=>{if(!canLeave())event.preventDefault();};
  return link;
 }

 function photo(parent,item,title){
  if(!item?.imageUrl)return;
  const figure=node(parent,'figure'),picture=node(figure,'img');
  picture.src=item.imageUrl;picture.alt=title;picture.loading='lazy';
  picture.onerror=()=>{picture.hidden=true;node(figure,'p','图版暂不可读取，请核对原文件。');};
  node(figure,'figcaption',title+' · '+item.sha256.slice(0,12));
  const link=node(figure,'a','查看完整图片');
  link.href=item.imageUrl;link.target='_blank';link.rel='noopener';
  return figure;
 }

 function renderPage(scope,page){
  const card=node(cards,'article'),heading=node(card,'h3',pageNamed(page));
  heading.id='project-screen-review-heading-'+page.pageId;
  if(page.pageId!==pageId())button(card,'在画布打开此页',()=>{
   if(!onPage(page.pageId))return;
   dialog.close();
   return open('page',batch());
  },'project-screen-review-open-'+page.pageId);
  if(screenStages[page.stage])node(card,'p',screenStages[page.stage]);
  for(const issue of page.issues)node(card,'p',issue).className='batch-warning';
  for(const run of page.runs){
   if(run.reason)node(card,'p',run.reason).className='batch-warning';
   if(run.waitingFor.length)node(card,'p','等待底图 · '+run.waitingFor.map(base=>base.stem).join('、'));
   for(const call of run.calls)node(card,'p','原调用 '+call.id+' · '+call.reason).className='batch-warning';
   for(const request of run.executions)node(card,'p','原请求 '+request.requestId+(request.reason?' · '+request.reason:''));
  }
  for(const request of page.requests){
   if(request.reason)node(card,'p',request.reason).className='batch-warning';
   node(card,'code',request.id);
  }
  if(page.workbenchHref)returnLink(card,page.workbenchHref,'打开原工作台与回执',page.pageId);
  if(page.selection&&!page.selection.needsRepair&&!page.selection.needsRebuild&&page.stage!=='awaiting-base')button(card,'用已采用图版分析组件',()=>{
   if(!onPage(page.pageId))return;
   dialog.close();
   return onAnalysis(page.selection.id);
  },'project-screen-review-analysis-'+page.pageId);
  const images=node(card,'div');images.className='screen-review-images';
  photo(images,page.source,'原图');
  photo(images,page.selection,'当前采用版');
  const candidates=page.candidates.filter(candidate=>!batch()||candidate.batchId===batch()||candidate.local);
  for(const [index,candidate] of candidates.entries()){
   const title=(candidate.status==='formal'?'正式稿':candidate.status==='needs_repair'?'需返修':'候选')+' '+(index+1);
   const figure=photo(images,candidate,title);
   if(!figure)continue;
   if(candidate.sourceVersionId&&candidate.sourceSha256&&candidate.sourceSha256!==page.source?.sha256){
    const source=node(figure,'a','本版原图 · '+candidate.sourceSha256.slice(0,12));
    source.href='/api/canvas/component-observation/image?'+new URLSearchParams({projectId:scope.projectId,pageId:page.pageId,sourceVersionId:candidate.sourceVersionId});
    source.target='_blank';source.rel='noopener';
   }
   if(candidate.reason)node(figure,'p',candidate.reason).className='batch-warning';
   if(candidate.repair)node(figure,'p','返修意见 · '+candidate.repair.note).className='batch-warning';
   if(candidate.repairSchedule)returnLink(figure,candidate.repairSchedule.workbenchHref,'在原工作台接续本页返修',page.pageId);
   else if(candidate.repair&&candidate.active&&candidate.callId){
    const label=node(figure,'label','本页返修生图上限'),limit=node(label,'input');
    limit.type='number';limit.min='1';limit.max='3';limit.step='1';limit.value='1';
    button(figure,'核对本页返修',()=>run(scope,async()=>{
     const input={batchId:candidate.batchId,pageId:page.pageId,candidateId:candidate.id,callLimit:Number(limit.value)};
     const review=await api(path(scope.projectId),{...input,action:'repair-preview'});
     if(!current(scope))return;
     confirmation.replaceChildren();say('');
     node(confirmation,'h3','核对 1 页返修');
     node(confirmation,'p',pageNamed(page)+' · 原候选 '+review.candidate.sha256.slice(0,12));
     node(confirmation,'p','样图版本 · '+review.reference.name+' · '+review.reference.sha256.slice(0,12));
     node(confirmation,'p',review.note);
     node(confirmation,'p','新增生图上限 '+review.newImageCalls+' 次');
     if(review.dependents.length){
      node(confirmation,'h4','依赖界面将在新底图采用后继续');
      const list=node(confirmation,'ul');
      for(const dependent of review.dependents){
       const name=dependent.businessState?dependent.name+' · '+dependent.businessState:dependent.name;
       node(list,'li',name+(dependent.outputSha256?' · 保留原正式稿 '+dependent.outputSha256.slice(0,12):' · 等待新底图'));
      }
     }
     if(review.impact){
      const {pages,lists,shares,restorations}=review.impact;
      node(confirmation,'p',`保留历史凭据 · 已采用依赖稿 ${pages.length} 份 · 组件清单 ${lists.length} 份 · 还原稿 ${restorations.length} 份 · 共享关系 ${shares.length} 项`);
     }
     const operationId=crypto.randomUUID();
     button(confirmation,'确认本页返修',()=>run(scope,async()=>{
      const receipt=await api(path(scope.projectId),{...input,action:'repair-schedule',digest:review.digest,operationId});
      if(!current(scope))return;
      await onChange(scope.projectId);
      await load(scope,batch());
      if(!current(scope))return;
      returnLink(confirmation,receipt.workbenchHref,'在原工作台接续本页返修',page.pageId);
      say('本页返修范围已确认');
     }),'project-screen-review-confirm-repair');
    }),'project-screen-review-preview-repair-'+candidate.id);
   }
   if(candidate.callId||candidate.requestId)node(figure,'code',candidate.callId??candidate.requestId);
   if(candidate.status==='formal'&&!candidate.repair&&candidate.id!==page.selection?.id){
    const label=node(figure,'label','采用此版'),choice=node(label,'input');
    choice.type='radio';choice.name='review-'+page.pageId;choice.checked=scope.picks.get(page.pageId)===candidate.id;
    choice.id='project-screen-review-pick-'+candidate.id;
    choice.onchange=()=>{scope.picks.set(page.pageId,candidate.id);confirmation.replaceChildren();};
   }
   if(!candidate.repair){
    const detail=node(figure,'details');node(detail,'summary','提出返修');
    const label=node(detail,'label','具体返修意见'),note=node(label,'textarea');
    note.maxLength=4000;note.id='project-screen-review-note-'+candidate.id;
    button(detail,'保存返修意见',()=>run(scope,async()=>{
     const text=note.value.trim();
     if(!text)throw new Error('请填写这版候选的具体返修意见。');
     scope.repairId??=crypto.randomUUID();
     await api(path(scope.projectId),{action:'repair',operationId:scope.repairId,batchId:candidate.batchId,
      pageId:page.pageId,candidateId:candidate.id,note:text});
     scope.repairId=null;
     await onChange(scope.projectId);
     await load(scope,batch());
     say('返修意见已保存到原候选 · 新增生图 0 次');
    }),'project-screen-review-repair-'+candidate.id);
   }
  }
 }

 function render(scope){
  confirmation.replaceChildren();cards.replaceChildren();choices.replaceChildren();
  node(choices,'legend',scope.kind==='page'?'当前界面':'勾选实际参与审核的界面');
  const available=batch()?scope.state.scopes.find(item=>item.batchId===batch())?.pageIds??[]:scope.state.pages.map(page=>page.pageId);
  const pages=scope.state.pages.filter(page=>scope.kind==='page'?page.pageId===scope.pageId:available.includes(page.pageId));
  for(const page of pages){
   const label=node(choices,'label'),check=node(label,'input');
   check.type='checkbox';check.checked=scope.kind==='page'||scope.selected.has(page.pageId);
   check.disabled=scope.kind==='page';check.id='project-screen-review-check-'+page.pageId;
   node(label,'span',pageNamed(page));
   check.onchange=()=>{
    if(check.checked)scope.selected.add(page.pageId);else scope.selected.delete(page.pageId);
    confirmation.replaceChildren();
   };
   renderPage(scope,page);
  }
  byId('entire').hidden=scope.kind==='page'||!batch();
  byId('plan').hidden=!scope.state.scopes.some(item=>item.batchId===batch()&&item.reference);
  if(!pages.length)say('此批次没有当前界面的对应记录。');
 }

 async function load(scope,preferred){
  const data=await api(path(scope.projectId));
  if(!current(scope))return;
  scope.state=data;cache={id:scope.projectId,revision:getProject()?.revision,data};
  onProgress();
  batchSelect.replaceChildren();
  const options=data.scopes.filter(batch=>scope.kind!=='page'||batch.pageIds.includes(scope.pageId));
  const all=node(batchSelect,'option',scope.kind==='page'?'此页所有来源':'所有工程界面');all.value='';
  for(const batch of options)node(batchSelect,'option',batch.name).value=batch.batchId;
  batchSelect.value=options.some(item=>item.batchId===preferred)?preferred??'':'';
  byId('batches').hidden=!options.length;
  say('');render(scope);
 }

 async function run(scope,action){
  if(!current(scope)||scope.busy)return;
  scope.busy=true;
  try{await action();}
  catch(error){if(current(scope))say(error.message,true);}
  finally{scope.busy=false;}
 }

 function selection(scope,entire=false){
  if(entire)return {kind:'batch'};
  if(scope.kind==='page')return {kind:'page',pageId:scope.pageId};
  const available=scope.state.scopes.find(item=>item.batchId===batch())?.pageIds;
  return {kind:'selected',pageIds:[...scope.selected].filter(id=>!available||available.includes(id))};
 }

 async function preview(entire=false,schedule=false){
  const scope=owner;
  return run(scope,async()=>{
   const pick=selection(scope,entire);
   const included=pick.kind==='batch'?scope.state.scopes.find(item=>item.batchId===batch())?.pageIds??[]:pick.pageIds??[pick.pageId];
   const input={batchId:batch(),scope:pick,choices:[...scope.picks].filter(([id])=>included.includes(id))
    .map(([pageId,candidateId])=>({pageId,candidateId}))};
   const result=await api(path(scope.projectId),{action:schedule?'schedule-preview':'preview',...input});
   if(!current(scope))return;
   confirmation.replaceChildren();say('');
   node(confirmation,'h3','核对 '+result.pageCount+' 页');
   const reference=result.reference;
   if(reference)node(confirmation,'p','样图版本 · '+reference.name+' · '+reference.sha256);
   for(const reference of result.references??[])node(confirmation,'p',reference.name+' · '+reference.sha256);
   node(confirmation,'p',result.next+' · 新增生图'+(result.newImageCalls?'上限':'')+' '+result.newImageCalls+' 次');
   const list=node(confirmation,'ul');
   for(const page of result.pages)node(list,'li',page.name+' · '+(page.reason??(page.candidate?.sha256?.slice(0,12)??'就绪'))+
    (page.candidate?.sha256&&page.source?.sha256?' · 原图 '+page.source.sha256.slice(0,12):''));
   if(result.pages.some(page=>!page.reason)){
    const operationId=crypto.randomUUID();
    button(confirmation,schedule?'确认所选换风格范围':'采用就绪正式稿',()=>run(scope,async()=>{
     const receipt=await api(path(scope.projectId),{action:schedule?'schedule':'adopt',...input,digest:result.digest,operationId});
     if(!current(scope))return;
     await onChange(scope.projectId);
     await load(scope,batch());
     say(schedule?'已保存原制作范围 · '+receipt.pages.length+' 页':'已采用 '+receipt.pages.length+' 页 · 新增生图 0 次');
     if(receipt.workbenchHref)returnLink(confirmation,receipt.workbenchHref,'到原工作台继续',scope.pageId);
    }),'project-screen-review-apply');
   }
  });
 }

 async function open(kind,preferred){
  const project=getProject(),page=getPage();
  if(!project||!page)return;
  const scope=owner={kind,pageId:page.id,projectId:project.id,picks:new Map(),selected:new Set()};
  byId('title').textContent=kind==='page'?'整图审核 · '+page.name:'审核多页整图';
  cards.replaceChildren();choices.replaceChildren();confirmation.replaceChildren();
  dialog.showModal();say('正在读取原图和批次回执…');
  return run(scope,()=>load(scope,preferred));
 }

 function onChangeFilter(){
  const empty=byId('filter-status'),project=getProject();
  if(!project||!isVisible())return;
  const statuses=cache?.id===project.id?cache.data.pages:[];
  let count=0;
  for(const button of document.getElementById('page-list').children){
   const page=statuses.find(item=>item.pageId===button.dataset.pageId);
   const needsReview=page?.needsReview||/待确认|待选择|需处理|需调整|需要处理|未通过/.test(button.dataset.stage);
   button.hidden=filter.checked&&!needsReview;
   if(needsReview)count++;
  }
  empty.hidden=!filter.checked||!!count;
  empty.textContent='当前工程没有待确认或需处理的界面。';
 }

 byId('page').onclick=()=>open('page');
 byId('selected').onclick=()=>open('selected');
 byId('close').onclick=()=>dialog.close();
 byId('preview').onclick=()=>preview();
 byId('entire').onclick=()=>preview(true);
 byId('plan').onclick=()=>preview(false,true);
 byId('refresh').onclick=()=>run(owner,()=>load(owner,batch()));
 filter.onchange=onChangeFilter;
 batchSelect.onchange=()=>{if(owner)render(owner);};
 dialog.onclose=()=>{owner=null;};
 return {
  label(pageId){
   const row=cache?.id===getProject()?.id&&cache.data.pages.find(page=>page.pageId===pageId);
   return row&&screenStages[row.stage];
  },
  render(){
   if(dialog.open&&(!owner||!current(owner)||owner.kind==='page'&&owner.pageId!==pageId()))dialog.close();
   onChangeFilter();
   const project=getProject();
   if(!project||!isVisible()||cache?.id===project.id&&cache.revision===project.revision)return;
   const generation=++sequence;
   cache={id:project.id,revision:project.revision,data:cache?.id===project.id?cache.data:{pages:[]}};
   void api(path(project.id)).then(data=>{
    if(sequence!==generation||getProject()?.id!==project.id||!isVisible())return;
    cache.data=data;
    onProgress();
   }).catch(()=>{if(sequence===generation)cache=null;});
  },
  refreshFilter:onChangeFilter,
  restore(){if(address?.searchParams.get('screenReview')==='1')return open('page',address.searchParams.get('screenReviewBatch'));}
 };
}
