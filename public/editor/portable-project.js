export function initPortableProject({root,api,getProject,onBack,save,fontAvailable,openOriginal}) {
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const status=el('p',null,'portable-status'),summary=el('p'),issues=el('div',null,'portable-issues'),tasks=el('div',null,'portable-tasks');
 const download=el('a','下载完整工程备份','portable-download');download.className='button';download.hidden=true;
 const create=el('button','保存并准备完整备份','portable-create'),back=el('button','返回画布','portable-back'),source=el('button','打开原工程核对历史任务','portable-original');
 const details=el('details'),evidence=el('pre');details.append(el('summary','查看迁移来源与依赖'),evidence);
 root.append(el('h2','工程备份与恢复'),back,summary,create,download,status,issues,tasks,source,details);
 let session=0,id,url,busy=false;
 const own=key=>key===session&&getProject()?.id===id&&!root.hidden;
 const dispose=()=>{if(url)URL.revokeObjectURL(url);url=null;download.hidden=true;download.removeAttribute?.('href');};
 back.onclick=onBack;
 source.onclick=()=>openOriginal(getProject()?.portableRecovery?.sourceProjectId);
 async function refresh(key) {
  const state=await api(`/api/projects/${id}/recovery-status`);if(!own(key))return;
  const p=getProject();summary.textContent=`${p.pages.length} 个页面 · ${p.versions.length} 个素材版本。备份保存页面、文字、原图、历史版本、正式风格和任务审核，可在工程列表导入为独立副本。`;
  source.hidden=!state.sourceProjectId;issues.replaceChildren();tasks.replaceChildren();
  for(const issue of state.issues)issues.append(el('p',issue.message));
  for(const font of state.fonts??[])if(!fontAvailable(font.fontFamily))issues.append(el('p',`页面“${font.pageName}”文字“${font.name}”缺失字体：${font.fontFamily}。请在本机安装原字体或在文字属性中选择可用字体。`));
  for(const value of state.tasks){const t=value.task;tasks.append(el('p',t?`${t.row?.name??t.id} · 原记录：${t.requestStatus??'未知'} / ${t.status??'未知'}${value.archived?'；历史可查看，原执行项请回原工程核对。':''}`:value.issues.join('；')));}
  evidence.textContent=JSON.stringify({sourceProjectId:state.sourceProjectId,sourceDirectory:state.sourceDirectory,issues:state.issues},null,2);
 }
 create.onclick=async()=>{
  if(busy)return;const key=session;busy=true;create.disabled=true;dispose();status.textContent='正在保存并保全工程…';
  try {
   await save(id);if(!own(key))return;
   const archive=await api(`/api/projects/${id}/backup`,{});if(!own(key))return;
   url=URL.createObjectURL(new Blob([JSON.stringify(archive)],{type:'application/json'}));download.href=url;download.download=`LayerScene-${archive.id}.layerscene.json`;download.hidden=false;
   const incomplete=archive.qualifications.filter(q=>q.error);
   status.textContent=`备份已保存到本机备份文件夹，也可点击下载另存。${incomplete.length?`${incomplete.length} 个版本的合格来源待核对，已保留可恢复素材和原记录。`:''}`;
   await refresh(key);
  }catch(error){if(own(key))status.textContent=`备份失败：${error.message}。原工程与当前编辑保留，可重试或返回画布。`;}
  finally{if(own(key)){busy=false;create.disabled=false;}}
 };
 return {async open(){id=getProject().id;const key=++session;busy=false;create.disabled=false;dispose();status.textContent='正在核对恢复依赖…';try{await refresh(key);if(own(key))status.textContent='可保存完整工程备份。导入后可分别打开原工程和副本。';}catch(error){if(own(key))status.textContent=error.message;}},close(){session++;busy=false;dispose();}};
}
