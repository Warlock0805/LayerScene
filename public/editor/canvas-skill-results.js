export function initCanvasSkillResults({address,api,onPreview,onPage,canOpenPage,readText}){
 const base='/api/canvas/skill-results';
 const states={available:'原文件',qualified:'正式有效',candidate:'候选',intermediate:'备用中间图',pending:'待生成','needs-review':'待核对'};
 const kinds={reference:'风格参考',prompt:'提示词',snapshot:'调用快照',review:'候选审核',promotion:'晋级报告',source:'源图',list:'组件清单',record:'原记录',formal:'正式件',candidate:'候选图',intermediate:'中间图'};
 const $=selector=>document.querySelector(selector);
 const root=$('#canvas-skill-results'),items=$('#canvas-skill-results-items'),scope=$('#canvas-skill-results-scope');
 const status=$('#canvas-skill-results-status'),closeButton=$('#canvas-skill-results-close'),refresh=$('#canvas-skill-results-refresh');
 const behind=[document.querySelector('header'),$('#home'),$('#editor'),$('#workflow-panel')];
 let active=null,returnFocus=null;
 function show(value){root.hidden=!value;for(const node of behind)node.inert=value;}
 function setLocation(id){
  if(id)address.searchParams.set('canvasSkillResults',id);
  else address.searchParams.delete('canvasSkillResults');
  history.replaceState(null,'',address.href);
 }
 function close(focus=true){
  show(false);active=null;setLocation(null);
  if(focus)(returnFocus?.isConnected?returnFocus:$('#fit-button')).focus();
  returnFocus=null;
 }
 closeButton.onclick=()=>close();
 root.onkeydown=event=>{
  if(event.key==='Escape'){event.stopPropagation();event.preventDefault();close();}
  if(event.key==='Tab'){
   const controls=[closeButton,...items.querySelectorAll('button,select'),...(refresh.hidden?[]:[refresh])].filter(control=>!control.disabled);
   if(event.shiftKey&&document.activeElement===controls[0]||!event.shiftKey&&document.activeElement===controls.at(-1)){
    event.preventDefault();(event.shiftKey?controls.at(-1):controls[0])?.focus();
   }
  }
 };
 function add(parent,tag,value){const node=document.createElement(tag);node.textContent=value;parent.append(node);return node;}
 function button(parent,label,action){const node=add(parent,'button',label);node.type='button';node.onclick=action;return node;}
 function addFile(parent,file,unavailable){
  if(!file)return;
  const line=add(parent,'p',`${kinds[file.kind]} · ${states[unavailable?'needs-review':file.status]} · ${file.path}`);
  if(file.callId)add(line,'span',` · 调用 ${file.callId}`);
  if(file.reason)add(line,'span',` ${file.reason}`);
  if(file.available&&!unavailable)button(line,`查看${kinds[file.kind]}`,()=>{
   root.hidden=true;
   onPreview(async()=>{
    const details={name:kinds[file.kind],filePath:file.path};
    if(file.mime.startsWith('image/'))return {...details,imageUrl:file.url};
    return {...details,text:await readText(file.url)};
   },()=>{if(active){show(true);closeButton.focus();}});
  });
 }
 function render(result){
  items.replaceChildren();scope.textContent=result.directory??'';refresh.hidden=!active.registrationId;status.textContent=result.reason??'';
  if(result.registrations){
   for(const item of result.registrations)button(add(items,'p',''),item.directory,()=>open(active.projectId,item.id));
   return;
  }
  if(!result.entries.length&&!status.textContent)status.textContent='未找到可查看的原文件。';
  for(const entry of result.entries){
   const card=add(items,'article','');
   add(card,'h3',entry.title);add(card,'p',entry.skill);
   if(entry.schemaVersion)add(card,'p',`清单版本 ${entry.schemaVersion} · ${entry.direction||'风格方向待核对'}`);
   if(entry.workflow&&!result.unavailable)add(card,'p',`${entry.workflow.original?'原请求工作流':'原制作版本未登记，兼容核对使用'} ${entry.workflow.version} · 指纹 ${entry.workflow.fingerprint}`);
   if(entry.reason)add(card,'p',entry.reason);
   for(const file of [entry.source,entry.list,...(entry.originalList?.id!==entry.list?.id?[entry.originalList]:[]),entry.record,...entry.files,...(entry.evidence??[])])addFile(card,file,result.unavailable);
   for(const member of entry.members){
    const row=add(card,'details','');
    add(row,'summary',`${member.id} · ${member.name} · ${member.englishName} · ${states[result.unavailable?'needs-review':member.status]}`);
    if(member.reason)add(row,'p',member.reason);
    for(const file of member.files)addFile(row,file,result.unavailable);
   }
   if(entry.canLink&&!result.unavailable){
    const isStyle=entry.skill==='change-ui-style';
    const targets=entry.targets;
    let choice;
    if(targets.length){
     choice=add(add(card,'label','对应界面与图版'),'select','');
     if(targets.length>1)add(choice,'option','原图摘要相同，请核对界面和版次').value='';
     for(const [index,target] of targets.entries()){
      const label=[target.pageName,target.businessState,target.sourceName,'版次 '+target.sourceVersionId.slice(0,8)].filter(Boolean).join(' · ');
      add(choice,'option',label).value=String(index);
     }
     choice.value=targets.length===1?'0':'';
    }else add(card,'p','工程中未找到对应图版，接回时将导入源图。');
    const openPage=button(card,isStyle?'打开对应界面的换风格候选':'打开对应界面的组件观察',async()=>{
     if(openPage.disabled||!canOpenPage())return;
     openPage.disabled=true;if(choice)choice.disabled=true;const request=active;
     status.textContent='正在打开原图与清单…';
     try{
      const target=choice&&targets[choice.value];
      const result=await api(base+'/link',{...request,pageId:target?.pageId,sourceVersionId:target?.sourceVersionId,entryId:entry.id,previewDigest:entry.previewDigest});
      if(active===request){await onPage(result);close(false);(isStyle?$('#canvas-restyle-select-'+result.candidateId):$('#canvas-component-observations'))?.focus();}
     }catch(error){if(active===request)status.textContent=error.message;}
     finally{openPage.disabled=false;if(choice)choice.disabled=false;}
    });
    if(choice){
     choice.onchange=()=>{openPage.disabled=!choice.value;};
     choice.onchange();
    }
   }
  }
 }
 async function open(projectId,registrationId){
  if(root.hidden)returnFocus=document.activeElement;
  active={projectId,registrationId};const request=active;
  show(true);setLocation(registrationId);closeButton.focus();items.replaceChildren();scope.textContent='';status.textContent='正在核对原文件…';refresh.hidden=true;
  try{
   const query=new URLSearchParams({projectId,preview:'1'});if(registrationId)query.set('registrationId',registrationId);
   const result=await api(`${base}?${query}`);if(active===request)render(result);
  }catch(error){if(active===request)status.textContent=error.message;}
 }
 refresh.onclick=()=>active&&open(active.projectId,active.registrationId);
 return {open};
}
