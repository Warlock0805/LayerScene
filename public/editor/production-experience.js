export function initProductionExperience({root,api,getProject,getPage=()=>getProject().pages[0],acceptProject,onBack}){
 const drafts=new Map(),operations=new Map();let state=null,visible=false,busy=false,currentKey=null,session=0;
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const button=(text,id,action)=>{const n=el('button',text,id);n.type='button';n.onclick=action;return n;};
 const draft=key=>{if(!drafts.has(key)){let value;try{value=JSON.parse(localStorage.getItem('layerscene-experience-draft-'+key));}catch{}drafts.set(key,value&&typeof value==='object'&&!Array.isArray(value)?value:{});}return drafts.get(key);};
 const persist=key=>{try{localStorage.setItem('layerscene-experience-draft-'+key,JSON.stringify(draft(key)));}catch{}};
 const contextKey=()=>`${getProject()?.id}:${getPage()?.id}`;
 const field=(label,id,key,name,{select,placeholder}={})=>{
  const wrapper=el('label',label),input=el(select?'select':'textarea','',id),values=draft(key);
  if(select)for(const [value,text]of select){const option=el('option',text);option.value=value;input.append(option);}
  else{input.rows=3;input.maxLength=10000;input.placeholder=placeholder??'';}
  input.value=values[name]??select?.[0]?.[0]??'';input.oninput=input.onchange=()=>{values[name]=input.value;persist(key);};wrapper.append(input);return {wrapper,input};
 };
 function saveDraft(){for(const [key,form]of forms){const values=draft(key);for(const [name,input]of Object.entries(form))values[name]=input.value;persist(key);}}
 let forms=new Map(),statusNode;
 function status(text,error=false){if(statusNode){statusNode.textContent=text;statusNode.className=error?'error':'muted';}}
 async function run(path,input,key,success){
  if(busy)return;saveDraft();busy=true;
  const ownSession=session,ownKey=currentKey,current=()=>visible&&session===ownSession&&currentKey===ownKey&&contextKey()===ownKey;
  const projectId=getProject().id,signature=JSON.stringify(input),prior=operations.get(key),operation=prior?.signature===signature?prior:{signature,operationId:crypto.randomUUID()};operations.set(key,operation);
  try{const result=await api(`/api/projects/${projectId}/production-experience/${path}`,{...input,operationId:operation.operationId});if(['control','acquire'].includes(path)&&operations.get(key)===operation)operations.delete(key);if(!current())return;acceptProject(result.project);const refreshed=await api(`/api/projects/${projectId}/production-experience`);if(current()){state=refreshed;render();status(success);}}
  catch(error){if(current())status(error.message,true);}
  finally{if(session===ownSession)busy=false;}
 }
 const scopeNames={style:'对应风格',component:'组件类型与制作规格',general:'通用适用条件'};
 function sourceDetails(source,id,experienceId=source.evidenceImages?.experienceId){
  const details=el('details','',id),summary=el('summary','来源、产物与审核记录');details.append(summary);
  const page=getProject().pages.find(p=>p.id===source.pageId);
  details.append(el('p',`${page?.name??'原界面'} · ${source.componentName} · 清单版本 ${source.listVersion}`),el('p',`任务 ${source.taskId}；界面版本 ${source.interfaceVersionId}；素材版本 ${source.versionId??'尚未交付'}`));
  const projectId=source.projectId??getProject().id,local=experienceId?`/api/projects/${getProject().id}/production-experience/${experienceId}/evidence/${source.taskId}`:null;
  const image=el('a','查看来源图片',id?.replace('source','image'));image.href=local&&(source.versionId||source.evidenceImages?.result)?local+'/result':`/api/projects/${local?getProject().id:projectId}/${source.versionId?'assets/'+source.versionId:'generation-candidate/'+source.taskId}`;image.target='_blank';image.rel='noopener';details.append(image);
  const original=el('a','查看源界面图片',id?.replace('source','original'));original.href=local?local+'/source':`/api/projects/${projectId}/references/${source.sourceReferenceId}`;original.target='_blank';original.rel='noopener';details.append(original);
  details.append(el('p',`来源图摘要：${source.sourceSha256}`),el('p',`风格依据：${source.styleKey}；组件：${source.componentType}；输出：${source.specification.outputType}；路线：${source.specification.route}`));
  const checkNames={subject:'主体',geometry:'结构',appearance:'外观',details:'细节',exclusions:'排除内容',completion:'补全',effects:'效果',light_background:'浅底',dark_background:'深底',holes_edges:'边缘与孔洞'};
  for(const review of source.reviews){const args=review.arguments;details.append(el('p',`${review.operation==='reject-reviewed'?'问题审核':'通过审核'} · ${args.phase} · ${review.at??''}：${args.reason??args.review_note?.output?.details??''} ${args.review?.details??''}`));const identity=args.review_note?.identity_review;for(const [key,check]of Object.entries({...identity?.checks,...identity?.transparency}))details.append(el('p',`${checkNames[key]??key}：${check.observed??check.status}`));}
  if(source.designFacts){details.append(el('p',`冻结排除内容：${source.designFacts.visualSpec?.exclusions??'未记录'}`));for(const layer of source.designFacts.textLayers)details.append(el('p',`独立可编辑文字：${layer.content}；图层 ${layer.id}`));}
  return details;
 }
 function feedbackForm(key,prefix,{experienceId}={}){
  const section=el('section'),targets=state.tasks.filter(t=>t.pageId===getPage().id),form={};
  const add=(label,name,options)=>{const item=field(label,`${prefix}-${name}`,key,name,options);form[name]=item.input;section.append(item.wrapper);};
  add('反馈对应结果','taskId',{select:targets.map(t=>[t.taskId,`${t.componentName} · ${t.versionId?'已交付':'待核对结果'}`])});
  add('实际结果反馈','feedback',{placeholder:'描述实际看到的结果或问题'});
  add('来源问题或复用目标（可补充）','problem',{placeholder:'例如：源图文案与底板合在一起，需要分开编辑和复用'});
  add('反馈判断','outcome',{select:[['observation','记录观察'],['problem','存在问题'],['resolved','原问题已解决']]});
  add('实际改法（如已采用）','improvement',{placeholder:'说明实际采用的改法；尚无修正时可留空'});
  add('适用边界（可补充）','boundary',{placeholder:'例如：该风格的透明底板；工具自动保留组件与制作规格'});
  if(!experienceId)add('经验适用范围','scope',{select:[['style','对应风格'],['component','组件类型与制作规格']]});
  forms.set(key,form);
  const submit=button(experienceId?'补充结果反馈':'保存反馈并记录候选',experienceId?`${prefix}-submit`:'experience-submit',()=>{
   const input={...(experienceId?{experienceId}:{}),...Object.fromEntries(Object.entries(form).map(([name,node])=>[name,node.value]))};
   if(!input.feedback.trim()){status('请填写实际结果反馈。',true);return;}
   for(const name of ['improvement','boundary','problem'])if(input[name]!==undefined&&!input[name].trim())delete input[name];
   return run('feedback',input,key,experienceId?'反馈已保存；经验版本与判断依据可在下方查看。':'反馈已保存；新候选保持待验证，验证依据可在下方查看。');
  });submit.disabled=!targets.length;section.append(submit);return section;
 }
 function render(){
  forms=new Map();root.replaceChildren();root.append(button('返回组件制作','experience-back',()=>{saveDraft();visible=false;root.hidden=true;return onBack?.();}),el('h2','制作经验'),el('p','从正常制作结果、审核与反馈积累经验。记录来源与适用条件，待证据支持后再验证。'));
  statusNode=el('p','查看结果后填写实际反馈。首轮合格记录保持待验证。','experience-status');statusNode.setAttribute('role','status');statusNode.setAttribute('aria-live','polite');root.append(statusNode);
  if(!state.tasks.some(t=>t.pageId===getPage().id))root.append(el('p','当前界面尚无已保存的组件结果。可先返回组件制作与审核，已有经验仍可在下方查看。'));
  root.append(feedbackForm(currentKey,'experience'));
  const imported=getProject().savedStyles?.styles.filter(s=>s.importedFrom)??[];
  if(imported.length){const box=el('details');box.append(el('summary','所选跨工程风格的经验'));for(const style of imported)box.append(button(`更新取得“${style.name}”的经验`,`experience-acquire-${style.id}`,()=>run('acquire',{styleId:style.id},currentKey+':acquire:'+style.id,'风格经验及来源图片已取得，后续新任务按适用条件采用。')));root.append(box);}
  const usages=el('details','', 'experience-applications');usages.append(el('summary','当前界面的实际任务采用记录'));
  for(const task of getProject().componentGeneration?.tasks.filter(t=>t.pageId===getPage().id)??[]){
   const frozen=task.productionExperience,confirmed=frozen?.state==='frozen',items=(confirmed?frozen.applications:frozen?.candidates)??[];
   usages.append(el('p',`${task.row.name}：${!frozen?'原任务未记录经验快照':confirmed?`已冻结采用 ${items.length} 条经验`:`已冻结匹配候选 ${items.length} 条，尚待实际单件规格确认`}；任务 ${task.id}`));
   for(const item of items)usages.append(el('p',`${confirmed?'已采用经验':'冻结候选'} ${item.experienceId} · 版本 ${item.version}：${item.improvement}；${item.reason}`),sourceDetails(item.source,undefined,item.experienceId));
  }root.append(usages);
  const targets=(state.targets??[]).filter(target=>target.pageId===getPage().id),matching=el('section','', 'experience-matching');matching.append(el('h3','当前清单的经验匹配'));
  if(!targets.length)matching.append(el('p','当前界面尚无组件清单。已有任务的冻结采用与来源记录仍可查看。'));
  for(const target of targets){matching.append(el('p',target.matching?.state==='unavailable'?`${target.name}：原图依据待核对，暂不判断经验匹配。`:`${target.name}：匹配 ${target.matching?.candidates?.length??0} 条已验证经验；实际采用待单件规格确认。`));}
  matching.append(el('p','匹配依据为当前已保存清单、风格、组件类型和制作路线；效果条件在实际单件规格中确认。查看不创建制作任务，原任务继续使用原冻结版本。'));root.append(matching);
  const list=el('section','', 'experience-list');root.append(list);
  if(!state.experiences.length)list.append(el('p','还没有制作经验候选。'));
  for(const experience of state.experiences){
   const version=experience.versions.at(-1),id=experience.id,card=el('article');card.className='card';
   const active=experience.activeVersion??version.number;
   const selectedVersion=experience.versions.find(v=>v.number===active);
   const source=sourceDetails(version.source,'experience-source-'+id,id);source.append(el('p',`适用边界：${version.boundary}`),el('p',`已取证风格：${version.scope.styleKeys.join('、')}`));
   card.append(el('h3',`${version.source.componentName} · ${version.status==='verified'?'已验证':'待验证'} · 版本 ${version.number}`),el('p',`来源问题或复用目标：${version.problem??'可结合源图、实际制作结果和复用需求补充'}`),el('p',`改法：${version.improvement??'待正常制作反馈补充'}`),el('p',`适用范围：${scopeNames[version.scope.kind]}；${version.source.componentName}；${version.source.specification.outputType}`),source);
   card.append(el('p',experience.enabled?`已启用 · 后续新任务选用版本 ${active}；实际采用仍须匹配风格、组件类型和制作规格。`:`已禁用 · 保留选用版本 ${active}，后续新任务不采用。`),button(experience.enabled?'禁用经验':'启用经验',`experience-toggle-${id}`,()=>run('control',{experienceId:id,version:version.number,enabled:!experience.enabled},currentKey+':toggle:'+id,experience.enabled?'经验已禁用；在途任务保持原冻结依据。':'经验已启用；后续新任务自动核对适用条件。')));
   const matches=targets.filter(target=>target.matching?.candidates?.some(candidate=>candidate.experienceId===id));
   card.append(el('p',!experience.enabled?'当前清单：已禁用，后续新任务不采用。':selectedVersion?.status!=='verified'?'当前清单：待验证，后续新任务不作为可靠经验采用。':matches.length?`当前清单：匹配 ${matches.map(target=>target.name).join('、')} · 版本 ${active}；实际采用待单件规格确认。`:targets.length?'当前清单：尚未匹配风格、组件类型或制作规格，后续任务不自动采用。':'当前清单：尚无可核对成员。',`experience-match-${id}`));
   if(experience.importedFrom)card.append(el('p',`跨工程取得，来源工程 ${experience.importedFrom.projectId}；此处控制当前工程的经验副本。`));
   if(active!==version.number&&selectedVersion)card.append(el('p',`实际选用版本 ${active} 的改法：${selectedVersion.improvement}；适用边界：${selectedVersion.boundary}；验证依据：${selectedVersion.validation?.evidence??'待验证'}`));
   if(version.corrections){const details=el('details');details.append(el('summary','实际修正输入'));for(const correction of version.corrections)details.append(el('p',`${correction.phase} · ${correction.attemptId}`),el('pre',correction.prompt));card.append(details);}
   for(const feedback of state.feedback.filter(f=>f.experienceId===id))card.append(el('p',`结果反馈 · ${feedback.at}：${feedback.content}`),sourceDetails(feedback.source,undefined,id));
   if(version.validation)card.append(el('p',`验证依据：${version.validation.evidence}`));
   const history=el('details');history.append(el('summary','经验版本与验证记录'));for(const item of experience.versions){history.append(el('p',`版本 ${item.number} · ${item.status==='verified'?'已验证':'待验证'} · ${item.createdAt}：${item.validation?.evidence??'证据待补充'}`));if(item.status==='verified'&&item.validation&&item.number!==active)history.append(button(`回退到已验证版本 ${item.number}`,`experience-rollback-${id}-${item.number}`,()=>run('control',{experienceId:id,version:version.number,targetVersion:item.number},currentKey+':rollback:'+id+':'+item.number,`后续新任务已选用版本 ${item.number}；在途任务保持原冻结依据。`)));}card.append(history);
   const extra=el('details');extra.append(el('summary','补充正常结果反馈'),feedbackForm(currentKey+':'+id,'experience-feedback-'+id,{experienceId:id}));card.append(extra);
   const verifyKey=currentKey+':verify:'+id,verification=field('验证依据',`experience-verification-${id}`,verifyKey,'evidence',{placeholder:'核对原问题、实际改法、后续结果及其审核，说明适用边界'});forms.set(verifyKey,{evidence:verification.input});card.append(verification.wrapper,button('核对证据并验证',`experience-verify-${id}`,()=>run('verify',{experienceId:id,version:version.number,evidence:verification.input.value},verifyKey,'经验已验证并保留历史版本。')));list.append(card);
  }
 }
 return {async open(){saveDraft();currentKey=contextKey();const openingKey=currentKey,ownSession=++session,current=()=>visible&&session===ownSession&&currentKey===openingKey&&contextKey()===openingKey;visible=true;busy=false;state=null;forms=new Map();root.hidden=false;
  const back=()=>{saveDraft();visible=false;++session;root.hidden=true;return onBack?.();};
  root.replaceChildren(button('返回组件制作','experience-back',back),el('p','正在读取当前界面的制作经验。'));
  try{const result=await api(`/api/projects/${getProject().id}/production-experience`);if(current()){const focusBack=document.activeElement?.id==='experience-back';state=result;render();if(focusBack)root.querySelector?.('#experience-back')?.focus();}}
  catch(error){if(current())root.replaceChildren(button('返回组件制作','experience-back',back),el('p',error.message));}
 },close(){saveDraft();visible=false;busy=false;++session;}};
}
