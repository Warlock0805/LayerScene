export function initPortableProject({root,api,getProject,onBack,save,fontAvailable,openOriginal}) {
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const status=el('p',null,'portable-status'),summary=el('p'),issues=el('div',null,'portable-issues'),tasks=el('div',null,'portable-tasks');
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const download=el('a','下载完整工程备份','portable-download');download.className='button';download.hidden=true;
 const create=el('button','保存并准备完整备份','portable-create'),back=el('button','返回画布','portable-back'),source=el('button','打开原工程核对历史任务','portable-original');
 const details=el('details'),evidence=el('pre');details.append(el('summary','查看迁移来源与依赖'),evidence);
 const importLabel=el('label','选择工程备份或美术交付稿'),input=el('input',null,'project-archive-file');input.type='file';input.accept='.json,.layerscene.json,application/json';importLabel.append(input);
 root.append(el('h2','工程备份与恢复'),back,summary,create,download,status,importLabel,el('p','导入为独立副本，恢复页面、原始素材、文字、布局、版本、风格和任务来源。原工程及聊天归属保持独立。页面资源交付请使用顶部“导出”。'),issues,tasks,source,details);
 let session=0,id,url,busy=false,focusEpoch=0;
 document.addEventListener?.('focusin',event=>{if(event.target!==document.body)focusEpoch++;},true);
 const own=key=>key===session&&(!id||getProject()?.id===id)&&!root.hidden;
 const dispose=()=>{if(url)URL.revokeObjectURL(url);url=null;download.hidden=true;download.removeAttribute?.('href');};
 back.onclick=onBack;
 source.onclick=()=>openOriginal(getProject()?.portableRecovery?.sourceProjectId);
 async function refresh(key) {
  const state=await api(`/api/projects/${id}/recovery-status`);if(!own(key))return;
  const p=getProject();summary.textContent=`${p.name} · ${p.pages.length} 个页面 · ${p.versions.length} 个素材版本。完整备份用于恢复可继续编辑的工程；导入会建立独立副本。`;
  source.hidden=!state.sourceProjectId;issues.replaceChildren();tasks.replaceChildren();
  for(const issue of state.issues)issues.append(el('p',issue.message));
  for(const font of state.fonts??[])if(!fontAvailable(font.fontFamily))issues.append(el('p',`页面“${font.pageName}”文字“${font.name}”缺失字体：${font.fontFamily}。请在本机安装原字体或在文字属性中选择可用字体。`));
  for(const value of state.tasks){const t=value.task;tasks.append(el('p',t?`${t.row?.name??t.id} · 原记录：${t.requestStatus??'未知'} / ${t.status??'未知'}${value.archived?'；历史可查看，原执行项请回原工程核对。':''}`:value.issues.join('；')));}
  evidence.textContent=JSON.stringify({sourceProjectId:state.sourceProjectId,sourceDirectory:state.sourceDirectory,issues:state.issues},null,2);
 }
 create.onclick=async()=>{
  if(busy||!id)return;const key=session,focused=document.activeElement===create?focusEpoch:null;busy=true;create.disabled=true;dispose();status.textContent='正在保存并保全工程…';
  try {
   await save(id);if(!own(key))return;
   const archive=await api(`/api/projects/${id}/backup`,{});if(!own(key))return;
   url=URL.createObjectURL(new Blob([JSON.stringify(archive)],{type:'application/json'}));download.href=url;download.download=`LayerScene-${archive.id}.layerscene.json`;download.hidden=false;
   const incomplete=archive.qualifications.filter(q=>q.error);
   const attachments=archive.omitted?.filter(item=>item.kind==='image-version-attachment')??[];
   const attachedIssues=attachments.length;
   const attachedStatus=attachedIssues?`${attachedIssues} 项回接图版证据待核对，可在原工程查看对应批次。`:'';
   status.textContent=`备份已保存到本机备份文件夹，也可点击下载另存。${incomplete.length?`${incomplete.length} 个版本的合格来源待核对，已保留可恢复素材和原记录。`:''}${attachedStatus}`;
   await refresh(key);
   if(own(key))for(const item of attachments)issues.append(el('p',item.path+' · '+item.reason));
  }catch(error){if(own(key))status.textContent=`备份失败：${error.message}。原工程与当前编辑保留，可重试或返回画布。`;}
  finally{if(own(key)){busy=false;create.disabled=false;const active=document.activeElement;if(focused!==null&&focused===focusEpoch&&(!active||active===document.body||active===create||!active.isConnected)){let visible=true;for(let node=root;node;node=node.parentElement)if(node.hidden)visible=false;if(visible)create.focus();}}}
 };
 return {async open(options={}){id=(options.project===undefined?getProject():options.project)?.id;const key=++session;busy=false;create.disabled=!id;dispose();issues.replaceChildren();tasks.replaceChildren();source.hidden=true;details.hidden=!id;evidence.textContent='';back.textContent=id?'返回画布':'返回工程列表';summary.textContent='尚未打开工程。可选择完整备份文件，恢复为可独立编辑的新工程。';status.textContent='可导入完整工程副本；打开工程后可保存完整备份。';if(!id)return;status.textContent='正在核对恢复依赖…';try{await refresh(key);if(own(key))status.textContent='可保存完整工程备份，也可导入独立副本。';}catch(error){if(own(key))status.textContent=error.message;}},close(){session++;busy=false;dispose();}};
}
