const statusLabels={
 queued:'已排队',running:'正在执行文字分析',saving:'正在保存分析结果',completed:'分析已保存',limited:'用量或速率受限',
 failed:'分析未完成',blocked:'等待订阅条件','save-failed':'分析结果保存失败',unknown:'原分析结果未知',interrupted:'派发前已中断'
};
const isActive=task=>task.status==='queued'||task.status==='running'||task.status==='saving';
const element=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const isTarget=(a,b)=>a.projectId===b.projectId&&a.pageId===b.pageId&&a.interfaceId===b.interfaceId&&
 (a.interfaceVersionId??null)===(b.interfaceVersionId??null);
const revisionLines=value=>value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
const referenceKey=({projectId,kind,id})=>[projectId,kind,id].join('/');
const referenceKinds={page:'界面',style:'风格版本',component:'组件版本'};
const contextLabel=context=>context.pageName+' · '+context.width+' × '+context.height+(context.interfaceVersionId?' · 版本 '+context.interfaceVersionId:'');
const ruleNames={palette:'配色',shape:'造型',material:'材质',effects:'效果'};
const imageAnalysisKind='image-component-analysis';
const imageLabel=image=>image.name+' · '+(image.role==='structure'?'结构参考':'风格参考')+' · '+image.width+' × '+image.height+
 (image.interfaceVersionId?' · 界面版本 '+image.interfaceVersionId:'');
const sameImage=(a,b)=>!!a&&!!b&&a.id===b.id&&a.sha256===b.sha256&&a.interfaceVersionId===b.interfaceVersionId;
function referenceDescription(option) {
 const {content}=option;
 if(option.kind==='style')return ['第 '+content.number+' 版',...Object.entries(content.rules).map(([key,value])=>ruleNames[key]+'：'+value)].join('\n');
 if(option.kind==='component')return [content.width+' × '+content.height,'版本 '+option.id,content.artworkText].filter(Boolean).join('\n');
 return [content.width+' × '+content.height,...(content.interfaceVersionId?['版本 '+content.interfaceVersionId]:[]),...content.layers.map(layer=>[layer.name,layer.text,layer.x+' / '+layer.y,layer.width+' × '+layer.height].filter(Boolean).join(' · ')),
  ...(content.omittedLayerCount?['另有 '+content.omittedLayerCount+' 个图层']:[])].join('\n');
}

function resultList(title,items) {
 const heading=element('h3',title),list=element('ul','');
 for(const item of items)list.append(element('li',item));
 return [heading,list];
}

export function initProjectDialogue({root,api,getProject,getPage,onBack,onComponentList}) {
 const find=id=>root.querySelector('#project-dialogue-'+id);
 const input=find('input'),submit=find('submit'),feedback=find('feedback'),history=find('history');
 const drafts=new Map(),sources=find('source-project'),readSource=find('read-source');
 const revisionForm=find('revision-form'),editAdvice=find('edit-advice'),editQuestions=find('edit-questions'),saveRevision=find('save-revision');
 let scope=null,timer=null;
 function render(current,state) {
  const {tasks,revisions,heads}=state;
  const counts=new Map(),byTask=new Map();
  current.revisions=new Map();
  for(const revision of revisions){
   const number=(counts.get(revision.lineageId)??0)+1;
   counts.set(revision.lineageId,number);
   const entry={revision,label:'版本 '+number,current:heads[revision.lineageId]===revision.id};
   current.revisions.set(revision.id,entry);
   const items=byTask.get(revision.taskId)??[];
   items.push(entry);
   byTask.set(revision.taskId,items);
  }
  showSource(current);
  const entries=tasks.map(task=>{
   const card=element('article','');
   card.className='project-dialogue-task';
   const image=task.kind===imageAnalysisKind;
   card.append(element('p',task.input.text),element('p',image&&task.status==='running'?'正在分析原图':image&&task.status==='blocked'?'看图分析暂未派发':statusLabels[task.status]??task.status));
   if(task.message)card.append(element('p',task.message));
   if(image)card.append(element('p',imageLabel(task.imageSource)));
   if(!isTarget(task.context,current.context)||task.context.pageDigest!==current.context.pageDigest){
    const source=element('p','分析目标：'+contextLabel(task.context));
    source.className='muted';
    card.append(source);
   }
   if(task.saveStatus!=='saved'&&task.response.status==='completed'&&task.validation.status==='valid'){
    card.append(element('p','模型已完成，结果已通过校验。'));
   }
   if(task.status==='unknown'&&task.usageStatus==='unknown')card.append(element('p','此请求的订阅用量待核对。'));
   if(task.input.sourceRevisionId){
    const source=current.revisions.get(task.input.sourceRevisionId);
    card.append(element('p','后续要求 · 来源'+(source?' '+source.label:' '+task.input.sourceRevisionId)));
   }
   if(task.references){
    const details=element('details',''),list=element('ul','');
    for(const item of task.references){
     const row=element('li',item.projectName+' · '+referenceKinds[item.kind]+' · '+item.name);
     row.append(element('pre',referenceDescription(item)));
     list.append(row);
    }
    details.append(element('summary','本轮使用的资料（'+task.references.length+' 项）'),list);
    card.append(details);
   }
   const versions=byTask.get(task.id)??[];
   if(versions.length){
    for(const entry of versions)card.append(renderRevision(current,entry,task));
   }else if(task.response?.rawText){
    const details=element('details','');
    details.append(element('summary','查看已收到的原文'),element('pre',task.response.rawText));
    card.append(details);
   }
   if(task.canRecover){
    const recover=element('button','补存原返回');
    recover.id='project-dialogue-recover-'+task.id;
    recover.type='button';
    recover.onclick=async()=>{
     recover.disabled=true;
     try{await api(current.path+'/recover',{taskId:task.id});if(scope===current){feedback.textContent='';await refresh(current);}}
     catch(error){if(scope===current)feedback.textContent=error.message;}
     finally{recover.disabled=false;}
    };
    card.append(recover);
   }
   return card;
  });
  history.replaceChildren(...entries);
 }
 function renderRevision(current,entry,task) {
  const {revision,label}=entry,result=revision.result;
  const section=element('section','');
  section.id='project-dialogue-revision-'+revision.id;
  const kind=revision.kind==='manual'?'人工修订':'分析草稿';
  if(task.kind===imageAnalysisKind){
   section.append(element('h3',label+' · '+kind+' · '+(entry.current?'当前':'历史')),
    ...resultList('图片组件',result.rows.map(item=>item.id+' '+item.name+' · '+item.description)),
    ...resultList('普通文字',result.ordinaryTexts.map(item=>item.content+' · 独立文字层')),
    ...resultList('艺术字',result.artworkTexts.map(item=>item.content+' · '+item.componentId)),
    ...resultList('不确定项',result.ambiguities.map(item=>item.question+' · '+item.componentIds.join('、'))));
   if(result.visualNotes)section.append(element('p',result.visualNotes));
   if(entry.current&&isTarget(revision.context,current.context)&&revision.context.pageDigest===current.context.pageDigest&&
    sameImage(task.imageSource,current.latestImageSource)){
    const list=element('button','在组件清单中编辑');
    list.id='project-dialogue-list-'+revision.id;
    list.type='button';
    list.onclick=async()=>{
     list.disabled=true;
     try{
      const {project}=await api(current.path+'/component-list',{revisionId:revision.id,pageId:current.pageId});
      if(scope===current)await onComponentList?.(project);
     }catch(error){if(scope===current)feedback.textContent=error.message;}
     finally{list.disabled=false;}
    };
    section.append(list,followButton(current,revision,task.imageSource));
   }
   return section;
  }
  section.append(element('h3',label+' · '+kind+' · '+(entry.current?'当前':'历史')),
   ...resultList('设计建议',result.advice));
  if(result.questions.length)section.append(...resultList('待澄清项',result.questions));
  if(entry.current&&revision.context.projectId===current.context.projectId){
   const edit=element('button','编辑这版');
   edit.id='project-dialogue-edit-'+revision.id;
   edit.type='button';
   edit.onclick=()=>{
    if(current.editing?.saving)return;
    current.editing={revisionId:revision.id};
    find('edit-source').textContent=revision.context.pageName+' · '+label;
    editAdvice.value=result.advice.join('\n');
    editQuestions.value=result.questions.join('\n');
    revisionForm.hidden=false;
    editAdvice.focus();
   };
   section.append(edit);
   if(isTarget(revision.context,current.context)){
    section.append(followButton(current,revision));
   }
  }
  return section;
 }
 function followButton(current,revision,imageSource=null) {
  const follow=element('button','基于这版继续');
  follow.id='project-dialogue-follow-'+revision.id;
  follow.type='button';
  follow.onclick=()=>{
   if(current.submitting)return;
   current.sourceRevisionId=revision.id;
   current.imageReferenceId=imageSource?.id??null;
   current.imageSource=imageSource;
   showSource(current);
   showImage(current);
   saveDraft(current);
   input.focus();
  };
  return follow;
 }
 function showImage(current) {
  const source=find('image-source'),preview=find('image-preview'),image=current.imageSource;
  source.hidden=!current.imageReferenceId;
  preview.hidden=!image;
  const stale=current.imageReferenceId&&current.context&&!sameImage(image,current.latestImageSource);
  source.textContent=(image?imageLabel(image):'')+(stale?' · 原图已变化，请返回组件分析核对图片。':'');
  if(image)preview.src='/api/projects/'+current.context.projectId+'/references/'+image.id;
  else preview.removeAttribute?.('src');
  find('input-label').textContent=current.imageReferenceId?'本轮图片分析要求':'本轮文字分析要求';
  submit.textContent=current.imageReferenceId?'提交看图分析':'提交文字分析';
  updateButtons(current);
 }
 function showSource(current) {
  const source=find('source-revision'),entry=current.revisions?.get(current.sourceRevisionId);
  source.hidden=!current.sourceRevisionId;
  find('clear-source-revision').hidden=source.hidden;
  source.textContent=entry?'基于 '+entry.revision.context.pageName+' · '+entry.label+' 继续'+(entry.current?'':' · 请核对当前版本'):
   '请选择本轮后续要求的来源版本。';
 }
 find('clear-source-revision').onclick=()=>{
  if(!scope||scope.submitting)return;
  scope.sourceRevisionId=null;
  scope.imageReferenceId=scope.openImageReferenceId;
  scope.imageSource=scope.imageReferenceId===scope.latestImageSource?.id?scope.latestImageSource:null;
  showSource(scope);
  showImage(scope);
  saveDraft(scope);
  input.focus();
 };
 find('cancel-revision').onclick=()=>{
  if(!scope||scope.editing?.saving)return;
  const id=scope.editing?.revisionId;
  scope.editing=null;
  revisionForm.hidden=true;
  if(id)find('edit-'+id)?.focus();
 };
 async function submitRevision(event) {
  event.preventDefault();
  const current=scope,editing=current?.editing;
  if(!editing||editing.saving)return;
  const result={advice:revisionLines(editAdvice.value),questions:revisionLines(editQuestions.value)};
  if(!result.advice.length){editAdvice.focus();return;}
  const signature=JSON.stringify(result);
  if(editing.signature!==signature){
   editing.operationId=crypto.randomUUID();
   editing.signature=signature;
  }
  editing.saving=true;
  saveRevision.disabled=editAdvice.disabled=editQuestions.disabled=true;
  try{
   await api(current.path+'/revise',{operationId:editing.operationId,sourceRevisionId:editing.revisionId,result});
   if(scope!==current)return;
   revisionForm.hidden=true;
   current.editing=null;
   feedback.textContent='方案修订已保存。';
   await refresh(current);
  }catch(error){
   if(scope!==current)return;
   feedback.textContent=error.message;
   if(error.status===409)await refresh(current);
  }finally{
   if(scope===current)saveRevision.disabled=editAdvice.disabled=editQuestions.disabled=false;
  }
 }
 saveRevision.onclick=revisionForm.onsubmit=submitRevision;
 function updateButtons(current) {
  submit.disabled=!current?.context||current.submitting||current.invalidReferences||
   !!current.imageReferenceId&&!sameImage(current.imageSource,current.latestImageSource);
  input.disabled=find('references').disabled=!!current?.submitting;
  readSource.disabled=!current?.context||current.submitting||current.readingSource||!sources.value;
 }
 function updateReferenceCount(current) {
  const count=current.choices.size;
  find('reference-count').textContent='已选 '+count+' 项文字资料，最多 20 项。'+
   (current.invalidReferences?' 请重新选择或取消勾选已变化的资料。':'');
 }
 function renderReferences(current) {
  const all=[...(current.localOptions??[]),...[...current.externalOptions.values()].flat()];
  const available=new Map(all.map(option=>[referenceKey(option),option]));
  const missing=[...current.choices.values()].filter(choice=>!available.has(referenceKey(choice)));
  current.invalidReferences=[...current.choices].some(([key,choice])=>available.get(key)?.digest!==choice.digest);
  const rows=[...all,...missing].map(option=>{
   const key=referenceKey(option),choice=current.choices.get(key);
   const stale=!!choice&&available.get(key)?.digest!==choice.digest;
   const row=element('div',''),label=element('label','');
   const box=element('input','');
   box.type='checkbox';
   box.id='project-dialogue-reference-'+option.kind+'-'+option.id;
   box.checked=!!choice;
   if(stale)box.setAttribute('aria-invalid','true');
   box.onchange=()=>{
    if(box.checked&&available.has(key))current.choices.set(key,option);
    else current.choices.delete(key);
    saveDraft(current);
    if(stale)renderReferences(current);
    else updateReferenceCount(current);
   };
   label.append(box,element('span',option.projectName+' · '+referenceKinds[option.kind]+' · '+option.name+
    (stale?' · 资料已变化，请重新选择':'')));
   row.append(label);
   if(available.has(key)){
    const details=element('details','');
    details.append(element('summary','查看资料内容'),element('pre',referenceDescription(option)));
    row.append(details);
   }
   return row;
  });
  find('reference-options').replaceChildren(...rows);
  updateReferenceCount(current);
  updateButtons(current);
 }
 function syncReferences(current,options,projectId) {
  const previous=projectId?current.externalOptions.get(projectId):current.localOptions;
  if(JSON.stringify(previous)===JSON.stringify(options))return;
  if(projectId)current.externalOptions.set(projectId,options);
  else{
   if(!current.localOptions&&!current.restoredChoices)for(const option of options.filter(item=>item.selectedByDefault)){
    current.choices.set(referenceKey(option),option);
   }
   current.localOptions=options;
  }
  renderReferences(current);
 }
 sources.onchange=()=>updateButtons(scope);
 readSource.onclick=async()=>{
  const current=scope,sourceId=sources.value;
  if(!current||!sourceId||current.readingSource)return;
  current.readingSource=true;
  updateButtons(current);
  try{
   const data=await api(current.path+'/references?sourceProjectId='+encodeURIComponent(sourceId));
   if(scope===current){syncReferences(current,data.referenceOptions,sourceId);feedback.textContent='';}
  }catch(error){
   if(scope===current){syncReferences(current,[],sourceId);feedback.textContent=error.message;}
  }finally{
   current.readingSource=false;
   if(scope===current)updateButtons(current);
  }
 };
 async function loadSources(current,projectId) {
  try{
   const projects=await api('/api/projects');
   if(scope!==current)return;
   sources.replaceChildren(Object.assign(element('option','选择来源工程'),{value:''}),...projects.filter(project=>project.id!==projectId)
    .map(project=>Object.assign(element('option',project.name),{value:project.id})));
   sources.value='';
  }catch(error){if(scope===current)feedback.textContent=error.message;}
 }
 function poll(current) {
  clearTimeout(timer);
  timer=setTimeout(()=>refresh(current),800);
 }
 async function refresh(current) {
  const read=current.refreshId=(current.refreshId??0)+1;
  try{
   const state=await api(current.path+'?pageId='+encodeURIComponent(current.pageId));
   if(scope!==current||current.refreshId!==read)return;
   current.context=state.context;
   current.latestImageSource=state.imageSource;
   if(!current.imageSource&&current.imageReferenceId&&current.imageReferenceId===state.imageSource?.id)current.imageSource=state.imageSource;
   showImage(current);
   syncReferences(current,state.referenceOptions);
   find('context').textContent=state.context.projectName+' · '+contextLabel(state.context);
   render(current,state);
   if(state.tasks.some(isActive))poll(current);
  }catch(error){if(scope===current&&current.refreshId===read)feedback.textContent=error.message;}
  finally{if(scope===current&&current.refreshId===read)updateButtons(current);}
 }
 function saveDraft(current) {
  if(current&&!current.submitting)drafts.set(current.key,{...drafts.get(current.key),text:input.value,sourceRevisionId:current.sourceRevisionId,
   imageReferenceId:current.imageReferenceId,imageSource:current.imageSource,choices:new Map(current.choices),externalOptions:new Map(current.externalOptions)});
 }
 async function send(event) {
  event.preventDefault();
  const current=scope,text=input.value.trim();
  if(!current?.context||submit.disabled)return;
  if(!text){input.focus();return;}
  const payload={pageId:current.pageId,expectedPageDigest:current.context.pageDigest,expectedInterfaceVersionId:current.context.interfaceVersionId,text,
   referenceSelections:[...current.choices.values()].map(({projectId,kind,id,digest})=>({projectId,kind,id,digest})),...(current.sourceRevisionId?{sourceRevisionId:current.sourceRevisionId}:{}),
   ...(current.imageSource?{kind:imageAnalysisKind,imageReferenceId:current.imageSource.id,expectedImageSha256:current.imageSource.sha256}:{})};
  const signature=JSON.stringify(payload),previous=drafts.get(current.key);
  const operationId=previous?.signature===signature?previous.operationId:crypto.randomUUID();
  const submission={text,signature,operationId,sourceRevisionId:current.sourceRevisionId,imageReferenceId:current.imageReferenceId,imageSource:current.imageSource,
   choices:new Map(current.choices),externalOptions:new Map(current.externalOptions)};
  drafts.set(current.key,submission);
  current.submitting=true;
  updateButtons(current);
  feedback.textContent='正在保存本轮要求…';
  clearTimeout(timer);
  try{
   await api(current.path,{operationId,...payload});
   if(drafts.get(current.key)===submission)drafts.delete(current.key);
   if(scope!==current)return;
   current.sourceRevisionId=null;
   input.value='';
   feedback.textContent='';
   await refresh(current);
  }catch(error){
   if(scope!==current)return;
   feedback.textContent=error.message;
   if(error.status===409)await refresh(current);
  }finally{current.submitting=false;if(scope===current)updateButtons(current);}
 }
 input.oninput=()=>saveDraft(scope);
 submit.onclick=send;
 find('form').onsubmit=send;
 find('back').onclick=()=>scope?.onReturn?scope.onReturn():onBack();
 return {
  open(options={}){
   const project=getProject(),page=getPage();
   if(!project||!page)return;
   scope={path:'/api/projects/'+project.id+'/project-dialogue',pageId:page.id,key:project.id+':'+page.id+(options.imageReferenceId?':'+options.imageReferenceId:''),
    openImageReferenceId:options.imageReferenceId??null,onReturn:options.onReturn,choices:new Map(),externalOptions:new Map()};
   find('back').textContent=scope.onReturn?'返回组件分析':'返回画布';
   const draft=drafts.get(scope.key);
   scope.sourceRevisionId=draft?.sourceRevisionId??null;
   scope.imageReferenceId=draft?.imageReferenceId??scope.openImageReferenceId;
   scope.imageSource=null;
   scope.choices=new Map(draft?.choices);
   scope.restoredChoices=!!draft?.choices;
   scope.externalOptions=new Map(draft?.externalOptions);
   showSource(scope);
   revisionForm.hidden=true;
   saveRevision.disabled=editAdvice.disabled=editQuestions.disabled=false;
   input.value=draft?.text??'';
   showImage(scope);
   find('context').textContent=project.name+' · '+page.name;
   history.replaceChildren();
   sources.replaceChildren();
   sources.value='';
   find('reference-options').replaceChildren();
   find('reference-count').textContent='';
   feedback.textContent='';
   updateButtons(scope);
   return Promise.all([refresh(scope),loadSources(scope,project.id)]);
  },
  close(){
   clearTimeout(timer);
   scope=null;
  }
 };
}
