import {componentLibraryVersions,orderedPages,visualSourceName} from './page-state.js';

function deletionElement(tag,text,id){
 const node=document.createElement(tag);
 if(text)node.textContent=text;
 if(id)node.id=id;
 return node;
}

export function createBatchResourceDeletion({api,getProject,onSaved,onTask}){
 const el=deletionElement;
 const overlay=el('div',null,'batch-delete-dialog'),dialog=el('section'),title=el('h2',null,'batch-delete-title'),summary=el('p',null,'batch-delete-summary'),tools=el('div'),all=el('button','全选','batch-delete-all'),clear=el('button','清空选择','batch-delete-clear'),count=el('p',null,'batch-delete-count'),list=el('div',null,'batch-delete-items'),impact=el('div',null,'batch-delete-impact'),error=el('p',null,'batch-delete-error'),cancel=el('button','取消','batch-delete-cancel'),back=el('button','重新选择','batch-delete-back'),preview=el('button','核对删除范围','batch-delete-preview'),apply=el('button',null,'batch-delete-apply');
 overlay.className='resource-purge-overlay';dialog.className='card';overlay.hidden=true;overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby',title.id);error.setAttribute('role','alert');count.setAttribute('aria-live','polite');tools.className='batch-delete-actions';tools.append(all,clear);dialog.append(title,summary,tools,count,list,impact,error,cancel,back,preview,apply);overlay.append(dialog);document.body.append(overlay);
 let active=null,working=false,returnFocus=null;
 const sortLabel=el('label','排序方式'),sort=el('select',null,'batch-delete-sort');sortLabel.append(sort);summary.after(sortLabel);
 const sortKey=own=>`layerscene-batch-delete-sort-${own.projectId}-${own.kind}-${own.mode}`;
 const controls=()=>[sort,...list.querySelectorAll('input'),all,clear,...impact.querySelectorAll('a'),...impact.querySelectorAll('button'),cancel,back,preview,apply];
 function renderItems(){
  list.replaceChildren();for(const item of orderedPages({pages:active.items},active.sortMode)){
   const label=el('label'),input=el('input');input.type='checkbox';input.id='batch-delete-item-'+item.id;input.value=item.id;
   input.onchange=()=>{if(working||active?.input||active?.retry)return;input.checked?active.selected.add(item.id):active.selected.delete(item.id);update();};
   label.append(input);if(item.image){const image=el('img');image.src=item.image;image.alt='';image.onerror=()=>{image.hidden=true;};label.append(image);}label.append(el('span',item.label));list.append(label);
  }
  list.scrollTop=0;
 }
 sort.onchange=()=>{if(working||!active)return;active.sortMode=sort.value==='name'?'name':'created';localStorage.setItem(sortKey(active),active.sortMode);renderItems();update();};
 function update(){
  if(!active)return;const reviewed=!!active.input;
  count.textContent='已选择 '+active.selected.size+' / '+active.items.length+' 项';
  for(const input of list.querySelectorAll('input')){input.checked=active.selected.has(input.value);input.disabled=working||reviewed||active.retry;}
  all.disabled=clear.disabled=working||reviewed||active.retry;cancel.disabled=working;back.hidden=!reviewed||active.retry;back.disabled=working;
  preview.hidden=reviewed;preview.disabled=working||!active.selected.size;apply.hidden=!reviewed;apply.disabled=working||active.blocked;
  sort.value=active.sortMode;sort.disabled=working;
 }
 function availableFocus(node){
  if(!node?.isConnected||node.disabled)return false;
  for(let current=node;current;current=current.parentElement)if(current.hidden||current.inert||current.tagName==='DETAILS'&&!current.open&&node!==current.querySelector('summary'))return false;
  return !node.getClientRects||node.getClientRects().length>0;
 }
 function close(){
  if(working)return;const own=active;active=null;overlay.hidden=true;for(const node of document.body.children)if(node!==overlay)node.inert=false;
  const fallback=own?.kind==='page'?['#batch-delete-pages','#page-sort','#canvas-page-list-toggle']:own?.kind==='reference'?['#batch-delete-references','#assets-back','#assets-button']:['#batch-delete-components','#assets-back','#assets-button'];
  [returnFocus,returnFocus?.id&&document.getElementById(returnFocus.id),...fallback.map(selector=>document.querySelector(selector))].find(availableFocus)?.focus();
 }
 cancel.onclick=close;
 overlay.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}else if(event.key==='Tab'){const enabled=controls().filter(n=>!n.hidden&&!n.disabled),first=enabled[0],last=enabled.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}};
 all.onclick=()=>{if(working||active?.input||active?.retry)return;active.selected=new Set(active.items.map(item=>item.id));update();};
 clear.onclick=()=>{if(working||active?.input||active?.retry)return;active.selected.clear();update();};
 back.onclick=()=>{if(working||!active||active.retry)return;active.input=null;active.blocked=false;impact.replaceChildren();error.textContent='';update();cancel.focus();};
 async function review(){
  if(working||!active||!active.selected.size)return;const own=active;working=true;error.textContent='正在核对所选条目…';update();
  try{
   if(getProject()?.id!==own.projectId)throw new Error('工程已切换，请返回原工程重新选择');
   const result=own.legacy?await api('/api/projects/'+own.projectId+'/preview-resource-purge',{kind:own.kind,resourceId:[...own.selected][0]}):await api('/api/projects/'+own.projectId+'/preview-resource-batch',{kind:own.kind,mode:own.mode,resourceIds:[...own.selected],revision:own.revision});
   if(active!==own||getProject()?.id!==own.projectId)throw new Error('工程已切换，请重新选择');
   own.input=result.retryInput??{kind:own.kind,mode:own.mode,resourceIds:[...own.selected],revision:result.revision,previewDigest:result.digest,operationId:crypto.randomUUID(),confirmed:true};
   own.retry=!!result.retryInput;own.blocked=!!result.blockers.length;
   impact.replaceChildren(el('p','本次范围：'+(result.members??[{name:result.name}]).map(m=>m.name).join('、')));
   if(own.mode==='purge')impact.append(el('p','将清理 '+result.files.length+' 个本工程原 PNG 文件。'+(own.kind==='page'?'页面内图层数据将移除，组件库素材保留。':own.kind==='reference'?'所选参考记录与原 PNG 将移除。':'具体组件版本与原 PNG 将移除。')+'无法恢复或撤销；相关撤销记录清除，独立备份、制作证据和聊天保留。'));
   else impact.append(el('p',own.mode==='restore'?'所选条目恢复至原列表并保存；原布局、实例绑定与文件保持。':own.kind==='page'?'页面及图层移入已删除页面，可恢复或整批撤销；组件库和原素材保留。':own.kind==='reference'?'参考图移入已删除素材，可恢复；原任务、冻结来源及原文件保留。':own.kind==='visual'?'生成版本从创作来源移入已删除素材，可恢复或撤销；原任务、画布图层及原文件保留。':'具体版本移入已删除素材，可恢复或整批撤销；页面中的实例和原素材保留。'));
   for(const message of [...result.blockers,...result.warnings])impact.append(el('p',message));
   for(const {name,resourceId,taskTarget} of result.members??[]){
    if(!taskTarget)continue;
    if(taskTarget.requestId){
     const view=el('button',name+' · 查看原任务','batch-delete-task-'+resourceId);
     view.onclick=()=>{close();return onTask(taskTarget.requestId);};
     impact.append(view);continue;
    }
    const url=new URL('/',location.href);
    url.search=new URLSearchParams({canvas:crypto.randomUUID(),projectId:own.projectId,pageId:resourceId,view:'versions',...taskTarget});
    const label=taskTarget.imageEdit?'查看原任务':taskTarget.componentSource?'查看组件制作':'定位关联图版';
    const link=el('a',name+' · '+label);
    Object.assign(link,{href:url.href,target:'_blank',rel:'noopener'});
    impact.append(link);
   }
   error.textContent=own.blocked?'请先处理以上原因，整批尚未执行。':own.retry?'将继续同一原范围的清理，不会追加条目。':'请确认以上操作范围。';
  }catch(e){error.textContent=e.message;}
  finally{working=false;update();if(active===own)cancel.focus();}
 }
 preview.onclick=review;
 apply.onclick=async()=>{
  if(working||!active?.input||active.blocked)return;const own=active;working=true;error.textContent='正在处理所选条目…';update();
  try{
   if(getProject()?.id!==own.projectId)throw new Error('工程已切换，请返回原工程核对');
   const result=await api('/api/projects/'+own.projectId+(own.legacy?'/purge-resource':'/delete-resource-batch'),own.input);
   if(getProject()?.id!==own.projectId)throw new Error('原工程处理已返回，请返回原工程核对结果');
   onSaved(result,own);working=false;close();await own.refresh?.(result);
  }catch(e){own.retry=true;error.textContent=e.message+' 请先核对原范围；可用同一确认重试，不会追加条目。';apply.textContent='按原范围重试';}
  finally{working=false;update();if(active===own)cancel.focus();}
 };
 return {async open(kind,mode,resourceIds,refresh){
  if(working)return;const p=getProject();if(!p)return;
  const type={page:'页面',reference:'参考图',version:'组件',visual:'生成版本'}[kind];
  const trash=new Set(p.libraryTrash??[]),items=kind==='reference'?(p.referencePlanning?.references??[]).filter(ref=>!!ref.deletedAt===(mode!=='delete')).map(ref=>({id:ref.id,name:ref.name,createdAt:ref.createdAt,image:'/api/projects/'+p.id+'/references/'+ref.id,label:ref.name+' · '+ref.width+' × '+ref.height})):kind==='page'?(mode!=='delete'?(p.deletedPages??[]).map(r=>r.page):p.pages).map(page=>({id:page.id,name:page.name,createdAt:page.createdAt,label:page.name+' · '+page.width+' × '+page.height})):
   kind==='visual'?(p.visualDrafts?.candidates??[]).filter(c=>!!p.visualSourceTrash?.includes(c.id)===(mode==='restore')&&(mode==='restore'||resourceIds?.includes(c.id))).map(c=>{const image=c.effective??c,name=visualSourceName(p,c);return {id:c.id,name,createdAt:c.createdAt,image:'/api/projects/'+p.id+'/visual-images/'+c.id+'?v='+image.sha256,label:name+' · '+image.width+' × '+image.height};}):
   (mode==='delete'?componentLibraryVersions(p):p.versions).filter(v=>trash.has(v.id)===(mode!=='delete')).map(v=>{const name=(p.components.find(c=>c.id===v.componentId)?.name??'图片组件')+' · 版本 '+(p.versions.filter(n=>n.componentId===v.componentId).findIndex(n=>n.id===v.id)+1);return {id:v.id,createdAt:v.createdAt,image:'/api/projects/'+p.id+'/assets/'+v.id,name,label:name+' · '+v.width+' × '+v.height};});
  const retry=(p.resourceBatchOperations??[]).find(r=>r.state==='removing'&&r.input.kind===kind&&r.input.mode===mode);
  const legacy=!retry&&mode==='purge'&&(p.resourcePurges??[]).find(r=>r.state==='removing'&&r.kind===kind&&(!resourceIds||resourceIds.includes(r.resourceId)));
  active={kind,mode,projectId:p.id,revision:p.revision,items,selected:new Set(retry?.input.resourceIds??(legacy?[legacy.resourceId]:resourceIds??[])),retry:!!(retry||legacy),legacy:!!legacy,refresh};returnFocus=document.activeElement;
  const stored=localStorage.getItem(sortKey(active))??(kind==='page'?localStorage.getItem(`layerscene-page-sort-${p.id}`):null);active.sortMode=stored==='name'?'name':'created';
  sort.replaceChildren();for(const [value,text] of [['created','按'+type+'创建时间'],['name','按'+type+'名称']]){const option=el('option',text);option.value=value;sort.append(option);}
  const action=mode==='purge'?'永久删除':mode==='restore'?'恢复':'删除';title.textContent=action+'范围核对 · '+type;preview.textContent='核对'+action+'范围';apply.textContent='确认'+action+'所选项';apply.className=mode==='purge'?'danger':'';
  summary.textContent=retry||legacy?'有待完成的清理，已锁定原成员范围。请核对后继续。':'勾选本次要处理的'+(kind==='version'?'具体组件版本':type)+'，然后统一核对。每批最多 1000 项。';
  renderItems();
  impact.replaceChildren();error.textContent=items.length?'':'当前没有可处理的条目。';overlay.hidden=false;for(const node of document.body.children)if(node!==overlay)node.inert=true;update();cancel.focus();
  if(retry||legacy)await review();
 }};
}
const purgeStorageKey=id=>'layerscene-confirmed-project-purge-'+id;
const purgeFallback=new Map();
export function confirmedProjectPurge(item){
 if(item.purgeInput)return {id:item.id,...item.purgeInput};
 let input=purgeFallback.get(item.id);
 try{input=JSON.parse(localStorage.getItem(purgeStorageKey(item.id)))??input;}catch{}
 if(input?.id===item.id&&input.revision===item.revision&&input.archiveId===item.archiveId)return input;
}
export function rememberProjectPurge(input){
 purgeFallback.set(input.id,input);
 try{localStorage.setItem(purgeStorageKey(input.id),JSON.stringify(input));}catch{}
}
export function forgetProjectPurge(input){
 if(purgeFallback.get(input.id)?.operationId===input.operationId)purgeFallback.delete(input.id);
 try{
  const key=purgeStorageKey(input.id);
  if(JSON.parse(localStorage.getItem(key))?.operationId===input.operationId)localStorage.removeItem(key);
 }catch{}
}
export const canRetryProjectDeletion=error=>!error.status||error.status>=500||error.status===408;

export function createBatchProjectDeletion({previewBackups,remove,refresh,run}){
 const el=(tag,text,id)=>deletionElement(tag,text,id?'batch-project-'+id:null);
 const button=(id,label,handler)=>{
  const node=el('button',label,id);
  node.type='button';node.onclick=handler;return node;
 };
 const dialog=el('dialog',null,'delete-dialog'),title=el('h2',null,'delete-title'),summary=el('p',null,'delete-summary');
 dialog.className='card modal-card';
 dialog.setAttribute('aria-labelledby',title.id);
 const all=button('select-all','全选',()=>setSelected(true)),clear=button('clear','清空选择',()=>setSelected(false));
 const tools=el('div');tools.className='batch-delete-actions';tools.append(all,clear);
 const count=el('p',null,'delete-count'),list=el('div',null,'delete-items'),feedback=el('p',null,'delete-feedback');
 count.setAttribute('aria-live','polite');feedback.setAttribute('role','status');
 const backups=el('input',null,'delete-backups'),backupChoice=el('label');
 backups.type='checkbox';backupChoice.className='backup-delete-choice';
 backupChoice.append(backups,el('span','同时删除所选工程在备份文件夹中的关联备份'));
 const actions=el('div'),cancel=button('delete-cancel','取消',close),back=button('delete-back','重新选择',clearReview),submit=button('delete-apply',null,apply);
 actions.className='modal-actions';actions.append(cancel,back,submit);
 dialog.append(title,summary,tools,count,list,backupChoice,feedback,actions);
 document.body.append(dialog);
 dialog.oncancel=event=>{event.preventDefault();close();};
 let state,working=false;

 function close(){
  if(!state||working)return;
  const trigger=state.trigger;
  state=null;dialog.close();
  if(trigger.isConnected&&!trigger.disabled&&(!trigger.getClientRects||trigger.getClientRects().length))trigger.focus();
  else document.getElementById('refresh-list')?.focus();
 }

 function setSelected(checked){
  for(const {check} of state.rows)check.checked=checked;
  update();
 }

 function renderRows(){
  list.replaceChildren();
  state.rows=state.items.map(item=>{
   const row=el('div'),label=el('label'),check=el('input',null,'delete-item-'+item.id);
   check.type='checkbox';check.onchange=update;
   const metadata=el('small',item.projectFileMissing?'原工程目录已清理，仍有清理待完成':item.projectFile);
   const text=el('span',item.name),result=el('span');
   const pending=state.permanent&&confirmedProjectPurge(item);
   if(pending||item.purgePending)text.textContent+=' · 待重试（原范围'+((pending?.deleteBackups??item.deleteBackups)?'同时清理备份':'保留备份')+'）';
   if(metadata.textContent){metadata.className='project-file';text.append(metadata);}
   label.append(check,text);row.append(label,result);list.append(row);
   return {item,check,result,pending};
  });
 }

 function selectedRows(){return state.rows.filter(row=>row.check.checked);}

 function needsReview(){
  return state.permanent&&backups.checked&&selectedRows().some(row=>!row.pending&&!row.item.purgePending);
 }

 function update(){
  const rows=state.rows,selected=selectedRows().length;
  const frozen=!!state.entries;
  const retry=state.entries?.some(entry=>entry.retryable);
  const locked=frozen||working;
  count.textContent='已选 '+selected+' 项工程';
  for(const {check} of rows)check.disabled=locked;
  all.disabled=locked||!rows.length;clear.disabled=locked||!selected;
  backups.disabled=locked;
  back.hidden=!frozen||state.started;back.disabled=working;
  cancel.textContent=state.started?'关闭':'取消';cancel.disabled=working;
  submit.textContent=state.started?'重试未完成项':frozen?'确认批量永久删除':
   needsReview()?'核对备份范围':state.permanent?'确认批量永久删除':'确认批量删除';
  submit.hidden=state.started&&!retry;submit.disabled=working||(state.started?!retry:!selected);
 }

 backups.onchange=update;

 function clearReview(){
  state.entries=null;
  for(const {result} of state.rows)result.textContent='';
  feedback.textContent='';update();cancel.focus();
 }

 function selectedEntries(){
  return selectedRows().map(({item,result,pending})=>({
   input:pending||{id:item.id,revision:item.revision,operationId:crypto.randomUUID(),
    archiveId:item.archiveId,deleteBackups:item.purgePending?item.deleteBackups===true:backups.checked},
   pending:!!(pending||item.purgePending),result,retryable:true,completed:false
  }));
 }

 async function review(){
  working=true;feedback.textContent='正在核对所选工程的关联备份…';update();
  try{
   const entries=selectedEntries();
   for(const entry of entries){
    if(entry.pending)continue;
    const {files,unidentified}=await previewBackups(entry.input);
    entry.input.backupFiles=files;
    entry.input.backupUnidentified=unidentified;
   }
   state.entries=entries;
   for(const entry of entries){
    const files=entry.input.backupFiles;
    entry.result.textContent=!files?'按原确认范围继续':files.length?'本次清理 '+files.length+' 份关联备份':'没有需要清理的关联备份';
    for(const {file} of files??[]){
     const filename=el('small',file);filename.className='project-file';entry.result.append(filename);
    }
   }
   feedback.textContent='请确认以上范围。确认后加入的备份将保留。';
  }catch(error){
   feedback.textContent='无法核对备份范围。'+error.message;
  }finally{working=false;update();cancel.focus();}
 }

 function apply(){
  if(!state||working||submit.disabled)return;
  return run(async()=>{
   const operation=state;
   if(!operation.entries&&needsReview())return review();
   operation.entries??=selectedEntries();
   operation.started=true;
   working=true;feedback.textContent='正在处理所选工程…';update();
   const attempts=operation.entries.filter(item=>item.retryable);
   if(operation.permanent)for(const {input} of attempts)rememberProjectPurge(input);
   for(const entry of attempts){
    entry.retryable=false;
    entry.result.textContent='处理中…';
    try{
     const outcome=await remove(entry.input,operation.permanent);
     if(operation.permanent)forgetProjectPurge(entry.input);
     entry.completed=true;
     entry.result.textContent=operation.permanent?'已永久删除':'已移入已删除工程';
     if(entry.input.deleteBackups)entry.result.textContent+='，已清理 '+outcome.backupsDeleted+' 份关联备份';
     const unidentified=outcome.unidentifiedBackups;
     if(unidentified)entry.result.textContent+='，保留 '+unidentified+' 个归属待核对的文件';
    }catch(error){
     entry.retryable=canRetryProjectDeletion(error);
     if(operation.permanent&&!entry.retryable)forgetProjectPurge(entry.input);
     entry.result.textContent=(entry.retryable?'待重试：':'未处理：')+error.message;
    }
   }
   const succeeded=operation.entries.filter(entry=>entry.completed).length;
   feedback.textContent='已完成 '+succeeded+' 项，未完成 '+(operation.entries.length-succeeded)+' 项。';
   try{await refresh();}
   catch(error){feedback.textContent+='工程列表刷新失败：'+error.message;}
   finally{working=false;update();cancel.focus();}
  });
 }

 return {open(items,permanent,trigger){
  if(!items.length||dialog.open)return;
  state={items,permanent,trigger,started:false};
  title.textContent=permanent?'批量永久删除工程':'批量删除工程';
  summary.textContent=permanent?'勾选后确认清除所选工程的页面、素材和历史。工程无法恢复，关联备份默认保留。待重试项沿用原范围，Codex 聊天保留。已发出的任务不会取消，永久删除后原请求不能回写工程。':
   '勾选要移入「已删除工程」的项目。页面、素材、历史和聊天绑定可随工程恢复。已发出的任务不会取消，恢复工程后可核对原任务。';
  backupChoice.hidden=!permanent;backups.checked=false;
  submit.className=permanent?'danger':'';
  feedback.textContent='';renderRows();update();dialog.showModal();cancel.focus();
 }};
}
