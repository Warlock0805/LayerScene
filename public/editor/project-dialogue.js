import {initDialogueHandoff} from './project-dialogue-handoff.js';
import {batchRepairCommand, dialogueProductionChoices, productionIntentKind, renderDialogueProduction} from './dialogue-production.js';
import {createLayoutStyleDialogue} from './dialogue-layout-style.js';
import {renderTaskControls,workflowControlLabels} from './task-recovery.js';
import {analysisEffortLabels,bindSubscriptionAnalysisChoices} from './subscription-settings.js';

const statusLabels={
 queued:'已排队',running:'正在执行文字分析',saving:'正在保存分析结果',completed:'分析已保存',limited:'用量或速率受限',
 failed:'分析未完成',blocked:'等待订阅条件','save-failed':'分析结果保存失败',unknown:'原分析结果未知',interrupted:'派发前已中断'
};
const isActive=task=>['queued','running','saving','stopping'].includes(task.status);
const element=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const isTarget=(a,b)=>a.projectId===b.projectId&&a.pageId===b.pageId&&a.interfaceId===b.interfaceId&&
 (a.interfaceVersionId??null)===(b.interfaceVersionId??null);
const revisionLines=value=>value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
const referenceKey=({projectId,kind,id})=>[projectId,kind,id].join('/');
const referenceKinds={page:'界面',style:'风格版本',component:'组件版本',history:'补充历史'};
const contextLabel=context=>context.pageName+' · '+context.width+' × '+context.height+(context.interfaceVersionId?' · 版本 '+context.interfaceVersionId:'');
const ruleNames={palette:'配色',shape:'造型',material:'材质',effects:'效果'};
const imageAnalysisKind='image-component-analysis';
const imageLabel=image=>image.name+' · '+(image.role==='structure'?'结构参考':'风格参考')+' · '+image.width+' × '+image.height+
 (image.interfaceVersionId?' · 界面版本 '+image.interfaceVersionId:'');
const sameImage=(a,b)=>!!a&&!!b&&a.id===b.id&&a.sha256===b.sha256&&a.interfaceVersionId===b.interfaceVersionId;

function referenceDescription(option,layout) {
 const {content}=option;
 if(option.kind==='history')return content.text+'\n来源工程 '+content.sourceProjectId+' · '+content.createdAt;
 if(option.kind==='style')return ['第 '+content.number+' 版',...Object.entries(content.rules).map(([key,value])=>ruleNames[key]+'：'+value),
  ...(layout?(content.visualReferences??[]).map(image=>'风格图 · '+image.name+' · '+image.width+' × '+image.height):[])].join('\n');
 if(option.kind==='component')return [content.width+' × '+content.height,'版本 '+option.id,content.artworkText].filter(Boolean).join('\n');
 return [content.width+' × '+content.height,...(content.interfaceVersionId?['版本 '+content.interfaceVersionId]:[]),...content.layers.map(layer=>[layer.name,layer.text,layer.x+' / '+layer.y,layer.width+' × '+layer.height].filter(Boolean).join(' · ')),
  ...(content.omittedLayerCount?['另有 '+content.omittedLayerCount+' 个图层']:[])].join('\n');
}

function resultList(title,items) {
 const heading=element('h3',title),list=element('ul','');
 for(const item of items)list.append(element('li',item));
 return [heading,list];
}

export function initProjectDialogue({root,api,getProject,getPage,onBack,onSuite,onProduction,onProductionDraft,onProductionTask,onProductionBatch,onProductionChat,onComponentList,onDeleteSource,onRepairBatch}) {
 const find=id=>root.querySelector('#project-dialogue-'+id);
 const input=find('input'),submit=find('submit'),feedback=find('feedback'),history=find('history');
 const repairStatus=find('repair-status'),repairBatch=find('repair-batch');
 const analysisControls=find('analysis-options');
 const analysisChoices=bindSubscriptionAnalysisChoices({modelSelect:find('analysis-model'),effortSelect:find('reasoning-effort'),
  onChange:()=>{if(scope)updateButtons(scope);}});
 const usageLink=element('a','核对 ChatGPT 用量');
 usageLink.target='_blank';
 usageLink.rel='noopener noreferrer';
 usageLink.hidden=true;
 feedback.after(usageLink);
 const drafts=new Map(),sources=find('source-project'),readSource=find('read-source');
 const revisionForm=find('revision-form'),editAdvice=find('edit-advice'),editQuestions=find('edit-questions'),saveRevision=find('save-revision');
 const suiteButton=element('button','设置整套 UI 页面范围');
 suiteButton.id='project-dialogue-suite';
 suiteButton.type='button';
 suiteButton.onclick=onSuite;
 const suiteBasis=element('details','');
 suiteBasis.id='project-dialogue-suite-basis';
 find('context').after(suiteButton,suiteBasis);
 const layoutStyle=createLayoutStyleDialogue({input,editAdvice,editQuestions,onDelete:onDeleteSource&&((kind,id)=>{
  const current=scope;
  return onDeleteSource(kind,id,()=>scope===current&&refresh(current));
 }),onChange(){
  if(!scope)return;
  saveDraft(scope);
  updateButtons(scope);
 }});
 const isLayout=current=>current?.kind===layoutStyle.kind;
 let scope=null,timer=null;
 const handoff=initDialogueHandoff({find,api,refresh,isCurrent:current=>scope===current});
 function render(current,state) {
  const {tasks,revisions,heads,production=[]}=state;
  const focused=document.activeElement?.id;
  const counts=new Map(),byTask=new Map(),taskById=new Map(tasks.map(task=>[task.id,task]));
  current.revisions=new Map();
  current.suiteProduction=state.suiteProduction;
  for(const revision of revisions){
   const number=(counts.get(revision.lineageId)??0)+1;
   counts.set(revision.lineageId,number);
   const entry={revision,label:'版本 '+number,current:heads[revision.lineageId]===revision.id,task:taskById.get(revision.taskId)};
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
   const layout=isLayout(task);
   const runningLabel=layout?'正在分析布局与风格':image?'正在分析原图':task.kind==='ui-suite-planning'?'正在执行整套规划':statusLabels.running;
   const status=task.status==='running'?runningLabel:image&&task.status==='blocked'?'看图分析暂未派发':workflowControlLabels[task.status]??statusLabels[task.status]??task.status;
   card.append(element('p',task.input.text),element('p',status));
   if(task.input.model)card.append(element('p','分析模型 '+(task.model??task.input.model)+' · 推理强度 '+(analysisEffortLabels[task.input.reasoningEffort??'']??task.input.reasoningEffort)));
   if(task.message)card.append(element('p',task.message));
   if(task.executionMessage)card.append(element('p',task.executionMessage));
   if(task.control&&task.control.state!==task.status&&workflowControlLabels[task.control.state])card.append(element('p',workflowControlLabels[task.control.state]));
   card.append(...renderTaskControls(task,'project-dialogue',input=>controlTask(current,input),current.replacementDrafts));
   if(image)card.append(element('p',imageLabel(task.imageSource)));
   if(!isTarget(task.context,current.context)||task.context.pageDigest!==current.context.pageDigest){
    const source=element('p','分析目标：'+(task.historical?task.context.projectName+' · ':'')+contextLabel(task.context));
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
   if(task.planning)card.append(layoutStyle.scopeDetails(task.planning,resultList));
   if(task.references){
    const details=element('details',''),list=element('ul','');
    for(const item of task.references){
     const row=element('li',item.projectName+' · '+referenceKind(item,layout)+' · '+item.name);
     row.append(element('pre',referenceDescription(item,layout)));
     list.append(row);
    }
    details.append(element('summary','本轮使用的资料（'+task.references.length+' 项）'),list);
    card.append(details);
   }
   const versions=byTask.get(task.id)??[];
   if(versions.length){
    for(const entry of versions)card.append(renderRevision(current,entry));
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
  const base=current.path.replace(/\/project-dialogue$/,'');
  history.replaceChildren(...entries,...production.map(entry=>renderDialogueProduction(entry,{
   base,sourceLabel:current.revisions.get(entry.intent.revisionId)?.label??entry.intent.revisionId,
   onConfigure:intent=>act(current,()=>onProduction(intent)),
   onDraft:draft=>act(current,()=>onProductionDraft(draft)),
   onTask:task=>act(current,()=>onProductionTask(task)),
   onBatch:batch=>act(current,()=>onProductionBatch(batch)),
   onChat:(role,pageId,threadId)=>act(current,async()=>{const value=await onProductionChat(role,pageId,threadId);if(scope===current)feedback.textContent=value.operation?.message??'原聊天的打开请求已保存。';}),
   onControl:input=>controlTask(current,input),replacementDrafts:current.replacementDrafts,
   onRecovery:(task,action)=>act(current,async()=>{
    const result=await api(base+'/'+action,{stage:task.stage,requestId:task.requestId});
    if(scope!==current)return;
    feedback.textContent=result.continuation?.message??'原返回已补存。';
    await refresh(current);
   }),
   onReview:production=>beginProductionReview(current,production)
  })));
  if(focused?.startsWith('project-dialogue-replacement-'))root.querySelector('#'+focused)?.focus();
 }
 function renderRevision(current,entry) {
  const {revision,label,task}=entry,result=revision.result,layout=isLayout(task);
  const section=element('section','');
  section.id='project-dialogue-revision-'+revision.id;
  const kind=revision.kind==='manual'?'人工修订':'分析草稿';
  section.append(element('h3',label+' · '+kind+' · '+(entry.current?'当前':'历史')));
  if(result.phase==='pages'){
   section.append(...resultList('待确认页面草案',result.pages.map(page=>page.name+' · '+page.width+' × '+page.height+(page.description?' · '+page.description:''))));
   return section;
  }
  if(result.phase==='components'){
   section.append(...resultList('逐页组件规划',result.pages.map(page=>page.name+' · '+page.rows.length+' 件')),
    element('p','共用资源 '+result.sharedResources.length+' 项 · 制作依赖 '+result.dependencies.length+' 项 · 图片调用 0'));
   if(result.issues.length)section.append(...resultList('待核对',result.issues.map(issue=>issue.name+' · '+issue.message)));
   if(entry.current&&current.suiteProduction?.revisionId===revision.id)section.append(suiteProductionChoices(current,revision));
   return section;
  }
  if(task.kind===imageAnalysisKind){
   section.append(...resultList('图片组件',result.rows.map(item=>item.id+' '+item.name+' · '+item.description)),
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
    section.append(list);
    if(!current.suite)section.append(followButton(current,revision,task),
     dialogueProductionChoices(revision.id,kind=>recordProduction(current,{kind,revisionId:revision.id,source:'result-button'})));
   }
   return section;
  }
  section.append(...(layout?layoutStyle.resultSections(result,resultList):resultList('设计建议',result.advice)));
  if(result.questions.length)section.append(...resultList('待澄清项',result.questions));
  if(entry.current&&getProject()?.pages.some(page=>page.id===revision.context.pageId)){
   const edit=element('button','编辑这版');
   edit.id='project-dialogue-edit-'+revision.id;
   edit.type='button';
   edit.onclick=()=>{
    if(current.editing?.saving)return;
    current.editing={revisionId:revision.id,layout};
    find('edit-source').textContent=revision.context.pageName+' · '+label;
    editAdvice.value=layout?'':result.advice.join('\n');
    editQuestions.value=result.questions.join('\n');
    revisionForm.hidden=false;
    layoutStyle.showEdit(layout,result);
    if(!layout)editAdvice.focus();
   };
   section.append(edit);
   if(!current.suite&&isTarget(revision.context,current.context)){
    section.append(followButton(current,revision,task),dialogueProductionChoices(revision.id,kind=>recordProduction(current,{kind,revisionId:revision.id,source:'result-button'})));
   }
  }
  return section;
 }
 function suiteProductionChoices(current,revision){
  const {targets}=current.suiteProduction;
  const section=element('details',''),selected=current.suiteSelections.get(revision.id)??{};
  section.open=!!selected.open;
  section.ontoggle=()=>{selected.open=section.open;current.suiteSelections.set(revision.id,selected);};
  section.append(element('summary','按整套方案制作'));
  function select(label,suffix,values){
   const field=element('label',label+' '),input=element('select','');
   input.id='project-dialogue-suite-'+suffix+'-'+revision.id;
   input.append(Object.assign(element('option','请选择'),{value:''}),...values.map(item=>
    Object.assign(element('option',item.name+' · '+item.width+' × '+item.height),{value:item.id})));
   input.value=selected[suffix]??'';
   input.onchange=()=>{
    selected[suffix]=input.value;
    selected.open=true;
    current.suiteSelections.set(revision.id,selected);
   };
   field.append(input);
   section.append(field);
   return input;
  }
  const planned=select('规划页','planned',revision.result.pages.map(item=>({...item,id:item.pageId})));
  const target=select('实际界面','target',targets.map(item=>({...item,id:item.pageId,name:item.pageName})));
  for(const [kind,label] of [['visual','制作整体视觉稿'],['components','制作组件']]){
   const button=element('button',label);
   button.type='button';
   button.id='project-dialogue-suite-make-'+kind+'-'+revision.id;
   button.onclick=()=>recordSuiteProduction(current,revision.id,{planned:planned.value,target:target.value},{kind,source:'result-button'});
   section.append(button);
  }
  return section;
 }
 function recordSuiteProduction(current,revisionId,selected,fields){
  const suitePlan=current.suiteProduction,page=suitePlan?.targets.find(item=>item.pageId===selected?.target);
  if(!selected?.planned||!page||revisionId!==suitePlan.revisionId){feedback.textContent='请选择当前整套方案的规划页和实际界面。';return;}
  const suite={suitePageId:selected.planned,planDigest:suitePlan.planDigest,
   expectedPageDigest:page.pageDigest,expectedInterfaceVersionId:page.interfaceVersionId};
  return recordProduction(current,{...fields,revisionId,pageId:page.pageId,suite});
 }
 async function act(current,fn) {
  if(scope!==current)return;
  try{return await fn();}catch(error){if(scope===current)feedback.textContent=error.message;}
 }
 async function controlTask(current,input) {
  return act(current,async()=>{
   const result=await api(current.path.replace(/\/project-dialogue$/,'/task-control'),input);
   if(scope!==current)return;
   feedback.textContent=result.continuation?.message??'任务控制已保存。';
   await refresh(current);
  });
 }
 async function recordProduction(current,fields) {
  if(scope!==current||current.submitting)return;
  const payload={pageId:current.pageId,...fields};
  const signature=JSON.stringify(payload);
  if(current.productionSubmission?.signature!==signature)current.productionSubmission={signature,operationId:crypto.randomUUID()};
  current.submitting=true;
  updateButtons(current);
  try{
   await api(current.path+'/production',{...payload,operationId:current.productionSubmission.operationId});
   if(scope!==current)return;
   if(fields.source==='message'){
    input.value='';
    current.sourceRevisionId=null;
    saveDraft(current,true);
   }
   feedback.textContent='制作要求已保存。请核对素材、范围与批准。';
   await refresh(current);
  }catch(error){if(scope===current)feedback.textContent=error.message;}
  finally{current.submitting=false;if(scope===current)updateButtons(current);}
 }
 function beginProductionReview(current,entry) {
  if(scope!==current||current.submitting)return;
  if(entry.intent.context.pageId!==current.pageId){feedback.textContent='请先切换到原制作目标页面，再继续评审。';return;}
  current.sourceRevisionId=null;
  current.productionReviewId=entry.intent.id;
  current.kind='text-analysis';
  current.imageReferenceId=null;
  current.imageSource=null;
  input.value='请评审这次制作成果，给出需要核对的事项与修改建议。';
  renderReferences(current);
  showImage(current);
  showSource(current);
  saveDraft(current);
  input.focus();
 }
 function followButton(current,revision,task) {
  const imageSource=task?.imageSource??null;
  const follow=element('button','基于这版继续');
  follow.id='project-dialogue-follow-'+revision.id;
  follow.type='button';
  follow.onclick=()=>{
   if(current.submitting)return;
   current.sourceRevisionId=revision.id;
   current.productionReviewId=null;
   current.imageReferenceId=imageSource?.id??null;
   current.imageSource=imageSource;
   current.kind=task?.kind??'text-analysis';
   if(isLayout(current)&&current.layoutOptions){
    current.layoutDraft=layoutStyle.fromTask(task);
    layoutStyle.sync(current,current.layoutOptions);
    current.choices=new Map((task.references??[]).map(item=>[referenceKey(item),item]));
   }
   renderReferences(current);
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
  if(image&&current.context)preview.src='/api/projects/'+current.context.projectId+'/references/'+image.id;
  else preview.removeAttribute?.('src');
  find('input-label').textContent=isLayout(current)?'本轮布局与风格分析要求':current.imageReferenceId?'本轮图片分析要求':current.suite?'本轮整套规划要求':'本轮要求';
  updateButtons(current);
 }
 function showSource(current) {
  const source=find('source-revision'),entry=current.revisions?.get(current.sourceRevisionId);
  source.hidden=!current.sourceRevisionId&&!current.productionReviewId;
  find('clear-source-revision').hidden=source.hidden;
  source.textContent=current.productionReviewId?'基于原制作成果继续分析':entry?'基于 '+entry.revision.context.pageName+' · '+entry.label+' 继续'+(entry.current?'':' · 请核对当前版本'):
   '请选择本轮后续要求的来源版本。';
 }
 find('clear-source-revision').onclick=()=>{
  if(!scope||scope.submitting)return;
  scope.sourceRevisionId=null;
  scope.productionReviewId=null;
  scope.imageReferenceId=scope.openImageReferenceId;
  scope.imageSource=scope.imageReferenceId===scope.latestImageSource?.id?scope.latestImageSource:null;
  scope.kind=scope.initialKind;
  if(isLayout(scope)&&scope.layoutOptions)layoutStyle.sync(scope,scope.layoutOptions);
  renderReferences(scope);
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
  const result=editing.layout?layoutStyle.editValue():{advice:revisionLines(editAdvice.value),questions:revisionLines(editQuestions.value)};
  if(!editing.layout&&!result.advice.length){editAdvice.focus();return;}
  const signature=JSON.stringify(result);
  if(editing.signature!==signature){
   editing.operationId=crypto.randomUUID();
   editing.signature=signature;
  }
  editing.saving=true;
  saveRevision.disabled=editAdvice.disabled=editQuestions.disabled=true;
  layoutStyle.disableEdit(true);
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
   if(scope===current){
    saveRevision.disabled=editAdvice.disabled=editQuestions.disabled=false;
    layoutStyle.disableEdit(false);
   }
  }
 }
 saveRevision.onclick=revisionForm.onsubmit=submitRevision;
 function updateButtons(current) {
  const layout=isLayout(current),image=!!current?.imageReferenceId;
  const pending=current&&pendingSubmission(current);
  const repair=!!(current?.initialKind==='text-analysis'&&batchRepairCommand(pending?.payload.text??input.value));
  const production=!!productionIntentKind(input.value);
  submit.disabled=!current?.context||current.submitting||!pending&&!production&&!repair&&(current.invalidReferences||layout&&!layoutStyle.ready(current)||
   image&&!sameImage(current.imageSource,current.latestImageSource));
  find('repair-help').hidden=current?.initialKind!=='text-analysis';
  find('references').hidden=repair;
  analysisControls.hidden=!!pending||production||repair;
  analysisChoices.setDisabled(!!current?.submitting);
  usageLink.hidden=!current?.usage||repair;
  if(current?.usage)usageLink.href=current.usage.link;
  submit.textContent=repair?(pending&&current.checkedSubmission!==pending.operationId?'核对原修图':'提交修图'):pending?(current.checkedSubmission===pending.operationId?'再次提交原分析':'核对原分析提交'):production?'保存制作要求':analysisChoices.selection().model===''?'核对订阅设置':current?.usage?'核对用量后提交一次新分析':layout?'提交布局与风格分析':image?'提交看图分析':current?.suite?'提交整套 UI 分析':'提交文字分析';
  layoutStyle.show(layout,!!current?.submitting);
  input.disabled=find('references').disabled=!!current?.submitting;
  readSource.disabled=!current?.context||current.submitting||current.readingSource||!sources.value;
 }
 function updateReferenceCount(current) {
  const count=current.choices.size;
  find('reference-count').textContent='已选 '+count+(isLayout(current)?' 项补充资料':' 项文字资料')+'，最多 20 项。'+
   (current.invalidReferences?' 请重新选择或取消勾选已变化的资料。':'');
 }
 function referenceKind(option,layout) {
  if(layout&&option.kind==='style')return '风格依据 · 风格版本';
  if(layout&&option.kind==='page')return '布局补充 · 界面图层';
  return referenceKinds[option.kind];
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
   label.append(box,element('span',option.projectName+' · '+referenceKind(option,isLayout(current))+' · '+option.name+
    (stale?' · 资料已变化，请重新选择':'')));
   row.append(label);
   if(available.has(key)){
    const details=element('details','');
    details.append(element('summary','查看资料内容'),element('pre',referenceDescription(option,isLayout(current))));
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
   current.usage=state.usage;
   analysisChoices.setOptions(state.analysisOptions);
   current.latestImageSource=state.imageSource;
   if(!current.imageSource&&current.imageReferenceId&&current.imageReferenceId===state.imageSource?.id)current.imageSource=state.imageSource;
   showImage(current);
   if(state.layoutPlanningOptions&&JSON.stringify(current.layoutOptions)!==JSON.stringify(state.layoutPlanningOptions)){
    if(isLayout(current)&&current.layoutOptions)current.layoutDraft=layoutStyle.draft();
    layoutStyle.sync(current,state.layoutPlanningOptions);
   }
   syncReferences(current,state.referenceOptions);
   handoff.set(state.handoff,current);
   find('context').textContent=state.context.projectName+' · '+(current.suite?
    (current.suite.phase==='pages'?'整套 UI 页面草案':'整套 UI 逐页组件规划')+' · '+current.suitePreview.styleName+' · '+
    (current.suite.phase==='pages'?current.suitePreview.description:current.suitePreview.pages.map(page=>page.name+' '+page.width+' × '+page.height).join('、')):
    contextLabel(state.context));
   render(current,state);
   const watching=await refreshRepair(current);
   if(scope===current&&current.refreshId===read&&(watching||state.tasks.some(isActive)||state.production?.some(entry=>entry.draft?.stage==='preparing'||entry.tasks.some(task=>['queued','running','reserved','stopping'].includes(task.state)))))poll(current);
  }catch(error){if(scope===current&&current.refreshId===read)feedback.textContent=error.message;}
  finally{if(scope===current&&current.refreshId===read)updateButtons(current);}
 }
 function saveDraft(current,submitting=false) {
  if(current&&(!current.submitting||submitting)){
   if(isLayout(current))current.layoutDraft=layoutStyle.draft();
   drafts.set(current.key,{...drafts.get(current.key),text:input.value,sourceRevisionId:current.sourceRevisionId,productionReviewId:current.productionReviewId,kind:current.kind,layoutDraft:current.layoutDraft,
    imageReferenceId:current.imageReferenceId,imageSource:current.imageSource,choices:new Map(current.choices),externalOptions:new Map(current.externalOptions)});
  }
 }
 function submissionKey(current) {
  return 'layerscene-analysis-submission:'+current.submissionScope;
 }
 function pendingSubmission(current) {
  try{return JSON.parse(localStorage.getItem(submissionKey(current)));}
  catch{return null;}
 }
 function withSubmissionLock(current,action) {
  const locks=globalThis.navigator?.locks;
  return locks?locks.request(submissionKey(current),action):action();
 }
 function clearSubmission(current,pending) {
  return withSubmissionLock(current,()=>{
   if(pendingSubmission(current)?.operationId===pending.operationId)localStorage.removeItem(submissionKey(current));
  });
 }
 const repairKey=current=>'layerscene-dialogue-repair:'+current.projectId;
 const repairPath=current=>current.path+'/batch-repair';
 function showRepair(current,result){
  if(scope!==current)return;
  repairStatus.hidden=false;
  repairStatus.textContent=`${result.pageName} · ${result.message}`;
  repairBatch.hidden=!result.reviewId;
  repairBatch.onclick=()=>onRepairBatch?.(result.batchId,result.reviewId);
 }
 async function refreshRepair(current){
  if(current.initialKind!=='text-analysis')return false;
  const id=localStorage.getItem(repairKey(current));
  if(!id)return false;
  try{
   const result=await api(repairPath(current)+'?id='+encodeURIComponent(id));
   if(localStorage.getItem(repairKey(current))!==id)return false;
   showRepair(current,result);
   return result.waiting;
  }catch(error){
   if(localStorage.getItem(repairKey(current))!==id)return false;
   if(error.status===404)localStorage.removeItem(repairKey(current));
   else if(scope===current){repairStatus.hidden=false;repairStatus.textContent='暂时无法读取原修图进度。重新打开工程对话可以核对。';}
   return false;
  }
 }
 async function sendRepair(current,text,observed){
  saveDraft(current);
  current.submitting=true;
  updateButtons(current);
  let pending,posting=false;
  try{
   const attempt=await withSubmissionLock(current,()=>{
    const original=pendingSubmission(current)??observed;
    if(original)return {pending:original,check:current.checkedSubmission!==original.operationId};
    const created={operationId:crypto.randomUUID(),payload:{text}};
    localStorage.setItem(submissionKey(current),JSON.stringify(created));
    return {pending:created};
   });
   pending=attempt.pending;
   const path=repairPath(current);
   let result;
   if(attempt.check){
    try{result=await api(path+'?id='+encodeURIComponent('chat-repair-'+pending.operationId));}
    catch(error){
     if(error.status!==404)throw error;
     current.checkedSubmission=pending.operationId;
     if(scope===current)feedback.textContent='未找到原修图登记。再次点击可用同一编号提交。';
     return;
    }
   }else{
    current.checkedSubmission=null;
    if(scope===current)feedback.textContent='正在核对原批次并提交修图…';
    posting=true;
    result=await api(path,{operationId:pending.operationId,text:pending.payload.text});
   }
   localStorage.setItem(repairKey(current),result.id);
   showRepair(current,result);
   await finishSubmission(current,pending);
  }catch(error){
   if(posting&&error.status>=400&&error.status<500)await clearSubmission(current,pending);
   if(scope===current)feedback.textContent=error.status?error.message:'修图提交未收到确认，请先核对原修图。';
  }finally{current.submitting=false;if(scope===current)updateButtons(current);}
 }
 async function finishSubmission(current,pending,feedbackText='') {
  await clearSubmission(current,pending);
  if(drafts.get(current.key)?.text.trim()===pending.payload.text)drafts.delete(current.key);
  if(scope!==current)return;
  if(input.value.trim()===pending.payload.text){
   current.sourceRevisionId=null;
   current.productionReviewId=null;
   const historyChoices=[...current.choices].filter(([,option])=>option.kind==='history');
   for(const [key] of historyChoices)current.choices.delete(key);
   if(historyChoices.length)renderReferences(current);
   input.value='';
  }
  feedback.textContent=feedbackText;
  await refresh(current);
 }
 async function send(event) {
  event.preventDefault();
  const current=scope,text=input.value.trim();
  if(!current?.context||current.submitting)return;
  const observed=pendingSubmission(current);
  if(!observed&&!text){input.focus();return;}
  if(current.initialKind==='text-analysis'&&batchRepairCommand(observed?.payload.text??text))return sendRepair(current,text,observed);
  const kind=productionIntentKind(text);
  if(!observed&&kind){
   if(current.suite){
    const revisionId=current.suiteProduction?.revisionId;
    return recordSuiteProduction(current,revisionId,current.suiteSelections.get(revisionId),{kind,source:'message',text});
   }
   if(!current.sourceRevisionId){feedback.textContent='请先在要制作的方案上选择“基于这版继续”。';return;}
   return recordProduction(current,{kind,revisionId:current.sourceRevisionId,source:'message',text});
  }
  if(!observed&&(current.invalidReferences||isLayout(current)&&!layoutStyle.ready(current)||
   current.imageReferenceId&&!sameImage(current.imageSource,current.latestImageSource)))return;
  const payload=observed?.payload??{pageId:current.pageId,expectedPageDigest:current.context.pageDigest,expectedInterfaceVersionId:current.context.interfaceVersionId,text,
   ...(current.suite?{kind:'ui-suite-planning',suite:current.suite}:{}),
   referenceSelections:[...current.choices.values()].map(({projectId,kind,id,digest})=>({projectId,kind,id,digest})),...(current.sourceRevisionId?{sourceRevisionId:current.sourceRevisionId}:{}),
   ...(current.productionReviewId?{productionReviewId:current.productionReviewId}:{}),
   ...(isLayout(current)?{kind:current.kind,planning:layoutStyle.inputValue(current)}:{}),
   ...(current.imageSource?{kind:imageAnalysisKind,imageReferenceId:current.imageSource.id,expectedImageSha256:current.imageSource.sha256}:{})};
  saveDraft(current);
  current.submitting=true;
  updateButtons(current);
  let pending,sent=false;
  try{
   if(!observed){
    const shownAccount=analysisChoices.selection().accountId;
    const subscription=await api('/api/subscription');
    if(scope!==current)return;
    analysisChoices.setOptions(subscription.analysisOptions);
    const {model,reasoningEffort,accountId}=analysisChoices.selection();
    current.usage=subscription.usage?.canTryOnce?subscription.usage:null;
    if(shownAccount&&accountId&&shownAccount!==accountId){
     feedback.textContent='订阅账号已切换。请核对当前模型和推理强度后提交。';
     return;
    }
    if(!accountId||!model){
     feedback.textContent=model===''?'所选模型已不可用，请重新选择。':'请连接当前 ChatGPT 订阅并检查模型目录。';
     return;
    }
    if(current.usage&&!confirm('已在 ChatGPT 用量设置核对，并提交这项新分析进行一次订阅用量尝试？'))return;
    Object.assign(payload,{model,analysisAccountId:accountId,...(reasoningEffort?{reasoningEffort}:{}),...(current.usage?{usageRetry:true}:{})});
   }
   clearTimeout(timer);
   current.refreshId++;
   const attempt=await withSubmissionLock(current,()=>{
    const original=pendingSubmission(current)??observed;
    if(original)return {pending:original,check:current.checkedSubmission!==original.operationId};
    const pending={payload,operationId:crypto.randomUUID()};
    localStorage.setItem(submissionKey(current),JSON.stringify(pending));
    return {pending,check:false};
   });
   pending=attempt.pending;
   if(attempt.check){
    feedback.textContent='正在核对原分析提交…';
    const state=await api(current.path+'?pageId='+encodeURIComponent(current.pageId));
    if(state.tasks.some(task=>task.id===pending.operationId))
     return await finishSubmission(current,pending,'原分析已保存，可在对话记录中查看。');
    current.checkedSubmission=pending.operationId;
    if(scope===current)feedback.textContent='工程暂未找到原分析。可再次提交同一要求并沿用原标识。';
    return;
   }
   current.checkedSubmission=null;
   feedback.textContent='正在保存本轮要求…';
   sent=true;
   await api(current.path,{operationId:pending.operationId,...pending.payload});
   await finishSubmission(current,pending);
  }catch(error){
   if(sent&&error.status>=400&&error.status<500)await clearSubmission(current,pending);
   if(scope!==current)return;
   feedback.textContent=sent&&!error.status?'原提交未收到确认，请先核对原分析提交。':error.message;
   if(error.status===409)await refresh(current);
  }finally{current.submitting=false;if(scope===current)updateButtons(current);}
 }
 window.addEventListener('storage',event=>{
  if(scope&&event.key===submissionKey(scope))updateButtons(scope);
 });
 input.oninput=()=>{saveDraft(scope);updateButtons(scope);};
 submit.onclick=send;
 find('form').onsubmit=send;
 find('back').onclick=()=>scope?.onReturn?scope.onReturn():onBack();
 return {
  open(options={}){
   const project=getProject(),page=getPage();
   if(!project||!page)return;
   const initialKind=options.suite?'ui-suite-planning':options.kind??(options.imageReferenceId?imageAnalysisKind:'text-analysis');
   const key=[project.id,page.id,initialKind,...(options.suite?[JSON.stringify(options.suite)]:options.imageReferenceId?[options.imageReferenceId]:[])].join(':');
   const submissionScope=[project.id,page.id,initialKind,options.suite?.phase??options.imageReferenceId??''].join(':');
   scope={path:'/api/projects/'+project.id+'/project-dialogue',projectId:project.id,pageId:page.id,key,submissionScope,initialKind,
    openImageReferenceId:options.imageReferenceId??null,onReturn:options.onReturn,suite:options.suite,suitePreview:options.suitePreview,choices:new Map(),externalOptions:new Map(),replacementDrafts:new Map(),suiteSelections:new Map()};
   find('back').textContent=options.returnLabel??(scope.onReturn?'返回组件分析':'返回画布');
   suiteButton.hidden=initialKind!=='text-analysis';
   suiteBasis.hidden=!scope.suite;
   if(scope.suite){
    const preview=scope.suitePreview;
    suiteBasis.replaceChildren(element('summary','查看本轮页面与正式风格规格'),
     ...resultList('页面范围',preview.pages.map(page=>page.name+' · '+page.width+' × '+page.height+(page.description?' · '+page.description:''))),
     ...resultList('正式风格组件版本',preview.components));
   }
   const draft=drafts.get(scope.key);
   scope.sourceRevisionId=draft?draft.sourceRevisionId:options.sourceRevisionId??null;
   scope.productionReviewId=draft?.productionReviewId??null;
   scope.kind=draft?.kind??initialKind;
   scope.layoutDraft=draft?.layoutDraft;
   scope.imageReferenceId=scope.kind===imageAnalysisKind?draft?.imageReferenceId??scope.openImageReferenceId:null;
   scope.imageSource=scope.imageReferenceId?draft?.imageSource??null:null;
   scope.choices=new Map(draft?.choices);
   scope.restoredChoices=!!draft?.choices;
   scope.externalOptions=new Map(draft?.externalOptions);
   showSource(scope);
   revisionForm.hidden=true;
   layoutStyle.showEdit(false);
   layoutStyle.disableEdit(false);
   saveRevision.disabled=editAdvice.disabled=editQuestions.disabled=false;
   input.value=draft?.text??pendingSubmission(scope)?.payload.text??options.text??'';
   showImage(scope);
   find('context').textContent=project.name+' · '+page.name;
   history.replaceChildren();
   handoff.clear();
   sources.replaceChildren();
   sources.value='';
   find('reference-options').replaceChildren();
   find('reference-count').textContent='';
   feedback.textContent='';
   repairStatus.hidden=repairBatch.hidden=true;
   analysisChoices.setOptions();
   updateButtons(scope);
   return Promise.all([refresh(scope),loadSources(scope,project.id)]);
  },
  refresh(analysisOptions){
   if(!scope)return;
   if(analysisOptions){
    analysisChoices.setOptions(analysisOptions);
    updateButtons(scope);
   }
   return refresh(scope);
  },
  close(){
   clearTimeout(timer);
   layoutStyle.close();
   scope=null;
  }
 };
}
