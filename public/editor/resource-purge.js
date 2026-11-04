export function createResourcePurger({api,getProject,acceptProject,onSaved}){
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const overlay=el('div',null,'resource-purge-dialog'),dialog=el('section'),title=el('h2','永久删除'),summary=el('p'),dependencies=el('div'),error=el('p',null,'resource-purge-error'),cancel=el('button','取消','resource-purge-cancel'),apply=el('button','永久删除','resource-purge-apply');
 overlay.className='resource-purge-overlay';dialog.className='card';overlay.hidden=true;overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');title.id='resource-purge-title';overlay.setAttribute('aria-labelledby',title.id);error.setAttribute('role','alert');apply.className='danger';dialog.append(title,summary,dependencies,error,cancel,apply);overlay.append(dialog);document.body.append(overlay);
 let active=null,working=false,returnFocus=null;
 function close(){if(working)return;overlay.hidden=true;active=null;for(const node of document.body.children)if(node!==overlay)node.inert=false;if(returnFocus?.isConnected)returnFocus.focus();}
 cancel.onclick=close;
 overlay.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}else if(event.key==='Tab'){const first=cancel,last=apply.disabled?cancel:apply;if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}};
 apply.onclick=async()=>{
  if(working||!active)return;const own=active;working=true;cancel.disabled=true;apply.disabled=true;error.textContent='正在清理…';
  try{
   if(getProject()?.id!==own.projectId)throw new Error('工程已切换，请返回原工程重新确认');
   const p=await api('/api/projects/'+own.projectId+'/purge-resource',own.input);acceptProject(p);onSaved?.();working=false;close();await own.refresh?.(p);
  }catch(e){error.textContent=e.message+' 可取消后重新核对范围。';}
  finally{working=false;cancel.disabled=false;apply.disabled=!!active?.blocked;}
 };
 return {async open(kind,resourceId,refresh){
  if(working)return;const projectId=getProject().id,preview=await api('/api/projects/'+projectId+'/preview-resource-purge',{kind,resourceId});if(getProject()?.id!==projectId)return;
  active={projectId,refresh,blocked:!!preview.blockers.length,input:preview.retryInput??{kind,resourceId,revision:preview.revision,previewDigest:preview.digest,operationId:crypto.randomUUID(),confirmed:true}};
  returnFocus=document.activeElement;summary.textContent='永久删除“'+preview.name+'”？将从已删除列表移除'+(kind==='page'?'该页面及其中的图层数据；组件库素材保留。':'该条目，并清除 '+preview.files.length+' 个本工程原PNG文件。')+'无法恢复或撤销；此资源相关撤销记录将清除。独立备份、制作证据和聊天记录保留。';
  dependencies.replaceChildren();for(const message of [...preview.blockers,...preview.warnings])dependencies.append(el('p',message));error.textContent=preview.blockers.length?'请先处理上面列出的引用，再重新核对。':'';apply.disabled=active.blocked;cancel.disabled=false;overlay.hidden=false;for(const node of document.body.children)if(node!==overlay)node.inert=true;cancel.focus();
 }};
}
