import { initProductionExperience } from './production-experience.js';
import { analysisFeedback, analysisResultIssue } from './analysis-feedback.js';
import { initBatchImageImport } from './batch-image-import.js';
import { initBatchComponentProduction } from './batch-component-production.js';
import { initBatchVisualCreation } from './batch-visual-creation.js';
import { preserveDetails } from './disclosure-state.js';
import { visualPageState, pageDraft, belongsToCurrentVersion, currentPageAssemblies, pageSourceImage, orderedPages } from './page-state.js';
import { createResourcePurger } from './resource-purge.js';
import { createBatchResourceDeletion } from './batch-resource-deletion.js';
import { createConversationWorkbench } from './conversation-workbench.js';
import { initPortableProject } from './portable-project.js';
import { initSuitePlan } from './suite-plan.js';
import { initVersionSync } from './version-sync.js';
import { initRestylePages } from './restyle-pages.js';
import { initSceneVisuals } from './scene-visuals.js';
import { initExportPanel } from './export-panel.js';
import { initSceneRedesign } from './scene-redesign.js';
import { initSceneAssembly } from './scene-assembly.js';
import { initStyleVersions } from './style-versions.js';
import { initStylePages } from './style-pages.js';
import { createLayerControls, targetFor, isLocked, isVisible } from './layer-controls.js';
import { initCodexPanel } from './codex-panel.js';
import { initReferencePlanning } from './reference-planning.js';
import { initTaskRecovery } from './task-recovery.js';
import { initComponentGeneration } from './component-generation.js';
import { initVisualDrafts } from './visual-drafts.js';
import { renderTextContent } from './text-renderer.js';
import { createWorkspaceNavigation } from './workspace-navigation.js';
const $=selector=>document.querySelector(selector);
const token=$('meta[name="editor-token"]').content;
let project=null, selectedId=null, activePageId=null, dirty=false, zoom=1, pending=false, dragging=false, deferredProject=null, inlineEditor=null;
let candidatePreview=null,conversations=null;
const drafts=new Map(), pageViews=new Map();
const assemblyProgress=new Map();
const reuseDrafts=new Map();let pageCreation=null,pageDeletion=null;
let workspaceNavigation=null;
let imageEntry=null;
const entryNames={screenshot:'当前原图创作',text:'文字创作',analysis:'组件分析'};
const currentPage=()=>project?.pages.find(p=>p.id===activePageId)??project?.pages[0];
const draftKey=()=>`${project.id}:${currentPage().id}:${selectedId}`;
for(const id of ['properties-form','text-form'])$('#'+id).oninput=event=>{
  if(!project||!selectedId||!event.target.name)return;
  const key=draftKey(),draft=drafts.get(key)??{};
  (draft[id]??={})[event.target.name]=event.target.value;drafts.set(key,draft);
};
function clearDraft(id,key=draftKey()){const draft=drafts.get(key);if(draft)delete draft[id];}
const missing=new Set(), selectedIds=new Set();
const layerControls=createLayerControls({getProject:()=>project,getPage:currentPage,getSelection:()=>[...selectedIds],select,mutate:layerCommand,history:historyCommand});
function notice(message,kind=''){ $('#notice').textContent=message;$('#notice').className=kind; }
async function rawApi(path,body){const response=await fetch(path,{method:body===undefined?'GET':'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw Object.assign(new Error(data.error),{status:response.status,conversationWait:data.conversationWait,blockingTasks:data.blockingTasks});return data;}
async function api(path,body){return conversations?conversations.request(path,body):rawApi(path,body);}
for(const button of $('#history-actions').querySelectorAll('button')){button.disabled=true;button.title='打开工程后可撤销或恢复编辑';}
const resourcePurger=createResourcePurger({api,getProject:()=>project,acceptProject,onSaved:()=>{markDirty(false);notice('已永久删除所选资源并保存，相关原PNG已按确认范围清理。','success');}});
const batchDeleter=createBatchResourceDeletion({api,getProject:()=>project,onSaved:(result,scope)=>{
  project=result;closePanel(false);cancelPageDeletion();selectedIds.clear();selectedId=null;markDirty(false);render();fit();
  notice(`已${scope.mode==='purge'?'永久删除':'删除'} ${scope.selected.size} 项并保存。${scope.mode==='delete'?'可在已删除列表恢复，或撤销本批操作。':''}`,'success');
}});
for(const [id,kind,mode] of [['batch-delete-pages','page','delete'],['batch-purge-pages','page','purge'],['batch-delete-components','version','delete']])$('#'+id).onclick=()=>run(async()=>{if(inlineEditor)throw new Error('请先完成或取消当前文字编辑');await batchDeleter.open(kind,mode);});
function base(){return `/api/projects/${project.id}`;}
function markDirty(value){dirty=value;$('#save-state').textContent=value?'有未保存的修改':'已保存';}
async function run(action){if(pending||dragging)return;pending=true;$('#project-archive-file').disabled=$('#page-source-choose').disabled=$('#page-source-file').disabled=true;try{await action();}catch(error){notice(error.message,'error');}finally{pending=false;$('#project-archive-file').disabled=$('#page-source-choose').disabled=$('#page-source-file').disabled=false;flushProject();}}
for(const [id,kind,label] of [['open-projects-folder','projects','工程'],['open-backups-folder','backups','备份']])$('#'+id).onclick=()=>run(async()=>{notice('正在打开'+label+'文件夹…');await api('/api/local-folders/open',{kind});notice('已打开'+label+'文件夹。','success');});
let projectDeletion=null,deleteReturnFocus=null;
function askProjectDeletion(item,permanent=false){
 projectDeletion={id:item.id,revision:item.revision,operationId:crypto.randomUUID(),permanent,deleteBackups:item.deleteBackups===true,scopeLocked:!!item.purgePending};deleteReturnFocus=document.activeElement;
 $('#project-delete-title').textContent=permanent?'永久删除工程':'删除工程';
 $('#project-delete-backups-label').hidden=!permanent;$('#project-delete-backups-note').hidden=!permanent;$('#project-delete-backups').checked=projectDeletion.deleteBackups;$('#project-delete-backups').disabled=projectDeletion.scopeLocked||!permanent;
 $('#project-delete-summary').textContent=permanent?'永久删除“'+item.name+'”？工程内的全部页面、原始素材和历史文件将从本机清除，无法恢复。未勾选下方选项时保留备份，Codex聊天保留。':'删除“'+item.name+'”？工程将移入已删除工程，可恢复全部页面、素材和聊天绑定。';
 $('#project-delete-apply').textContent=permanent?'永久删除':'确认删除工程';$('#project-delete-apply').classList.toggle('danger',permanent);
 $('#project-delete-error').hidden=true;$('#project-delete-tasks').hidden=true;$('#project-delete-close-analysis').hidden=true;$('#project-delete-confirm').hidden=false;
 $('#home').inert=true;document.querySelector('header').inert=true;$('#project-delete-cancel').focus();
}
function closeProjectDeletion(){
 projectDeletion=null;$('#project-delete-confirm').hidden=true;$('#home').inert=false;document.querySelector('header').inert=false;
 if(deleteReturnFocus?.isConnected)deleteReturnFocus.focus();else $('#refresh-list').focus();
}
async function list(){
 const entries=await api('/api/projects?includeDeleted=1');$('#projects').replaceChildren();$('#deleted-project-list').replaceChildren();$('#deleted-projects').hidden=!entries.some(p=>p.deleted);
 if(!entries.some(p=>!p.deleted))$('#projects').textContent='还没有本地工程。';
 for(const item of entries){const row=document.createElement('div');row.className='project-row';const label=document.createElement('span');label.textContent=item.name;const file=document.createElement('small');file.className='project-file';file.textContent=item.projectFileMissing?'工程文件已清除，待完成剩余清理':'工程文件：'+(item.projectFile??item.id+'/project.json');label.append(file);const button=document.createElement('button');
 if(item.deleted){button.textContent='恢复工程';button.id='restore-project-'+item.id;button.disabled=!!item.purgePending;button.onclick=()=>run(async()=>{await api('/api/projects/'+item.id+'/restore-project',{operationId:crypto.randomUUID()});await list();notice('工程已恢复，原页面、素材和聊天绑定保留。','success');});const remove=document.createElement('button');remove.textContent=item.purgePending?'重试删除':'删除';remove.id='purge-project-'+item.id;remove.className='danger';remove.onclick=()=>askProjectDeletion(item,true);row.append(label,button,remove);$('#deleted-project-list').append(row);}
 else{button.textContent='打开';button.onclick=()=>run(async()=>{if(!leave())return;await open(item.id);});const remove=document.createElement('button');remove.textContent='删除工程';remove.id='delete-project-'+item.id;remove.onclick=()=>askProjectDeletion(item);row.append(label,button,remove);$('#projects').append(row);}}
}
$('#project-delete-cancel').onclick=()=>{if(!$('#project-delete-apply').disabled)closeProjectDeletion();};
$('#project-delete-confirm').onkeydown=event=>{
 if(event.key==='Escape'){event.preventDefault();if(!$('#project-delete-apply').disabled)closeProjectDeletion();}
 if(event.key==='Tab'){const buttons=[...Array.from($('#project-delete-confirm').querySelectorAll('input')),...Array.from($('#project-delete-confirm').querySelectorAll('button'))].filter(b=>!b.hidden&&!b.disabled),first=buttons[0],last=buttons.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}
};
$('#project-delete-apply').onclick=()=>run(async()=>{
 const frozen=projectDeletion;if(!frozen)return;if(!frozen.scopeLocked)frozen.deleteBackups=$('#project-delete-backups').checked;$('#project-delete-backups').disabled=true;$('#project-delete-apply').disabled=true;$('#project-delete-error').hidden=true;
 try{
  const result=await api('/api/projects/'+frozen.id+(frozen.permanent?'/purge-project':'/delete-project'),{revision:frozen.revision,operationId:frozen.operationId,...(frozen.permanent?{confirmed:true,deleteBackups:frozen.deleteBackups}:{})});
  if(project?.id===frozen.id){project=null;deferredProject=null;localStorage.removeItem('layerscene-last-project');codexPanel.selectionChanged();}
  await list();closeProjectDeletion();notice(frozen.permanent?(frozen.deleteBackups?'工程已永久删除，已清理 '+result.backupsDeleted+' 份关联备份。'+(result.unidentifiedBackups?'另有 '+result.unidentifiedBackups+' 个文件无法确认归属，已保留。':'')+'外部另存副本与Codex聊天保留。':'工程已永久删除。备份和Codex聊天保留。'):'工程已移入已删除工程，可恢复；原素材与聊天保留。','success');
 }catch(error){if(error.status>=500)frozen.scopeLocked=true;$('#project-delete-error').textContent=error.message;$('#project-delete-error').hidden=false;$('#project-delete-tasks').hidden=!error.blockingTasks?.length;$('#project-delete-close-analysis').hidden=!error.blockingTasks?.some(t=>t.canCloseAnalysis);if(projectDeletion)projectDeletion.blockingTasks=error.blockingTasks;notice(error.message,'error');}
 finally{$('#project-delete-apply').disabled=false;$('#project-delete-backups').disabled=!!projectDeletion?.scopeLocked;}
});
let analysisClose=null;
function askAnalysisClose(projectId,request,onClosed){
 analysisClose={projectId,requestId:request.requestId,operationId:crypto.randomUUID(),onClosed,returnFocus:document.activeElement};
 $('#analysis-close-summary').textContent=analysisFeedback(request);
 $('#analysis-close-error').hidden=true;$('#analysis-close-confirm').hidden=false;
 $('#project-delete-confirm').inert=true;$('#home').inert=true;$('#editor').inert=true;$('#workflow-panel').inert=true;document.querySelector('header').inert=true;$('#analysis-close-cancel').focus();
}
function hideAnalysisClose(){
 const focus=analysisClose?.returnFocus;analysisClose=null;$('#analysis-close-confirm').hidden=true;
 $('#project-delete-confirm').inert=false;$('#home').inert=!$('#project-delete-confirm').hidden;$('#editor').inert=false;$('#workflow-panel').inert=false;document.querySelector('header').inert=!$('#project-delete-confirm').hidden;
 if(focus?.isConnected)focus.focus();
}
$('#analysis-close-cancel').onclick=()=>{if(!$('#analysis-close-apply').disabled)hideAnalysisClose();};
$('#analysis-close-confirm').onkeydown=event=>{
 if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!$('#analysis-close-apply').disabled)hideAnalysisClose();}
 if(event.key==='Tab'){const first=$('#analysis-close-cancel'),last=$('#analysis-close-apply');if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}
};
$('#analysis-close-apply').onclick=async()=>{
 if(!analysisClose||$('#analysis-close-apply').disabled)return;const frozen=analysisClose;$('#analysis-close-apply').disabled=true;$('#analysis-close-cancel').disabled=true;
 try{const p=await rawApi('/api/projects/'+frozen.projectId+'/close-analysis',{requestId:frozen.requestId,operationId:frozen.operationId,confirmed:true});hideAnalysisClose();await frozen.onClosed?.(p);notice('已结束此次分析等待并保存。原记录保留，未重新派发；可继续整理或删除工程。','success');}
 catch(error){$('#analysis-close-error').textContent=error.message;$('#analysis-close-error').hidden=false;}
 finally{$('#analysis-close-apply').disabled=false;$('#analysis-close-cancel').disabled=false;}
};
$('#project-delete-close-analysis').onclick=()=>{
 const frozen=projectDeletion,task=frozen?.blockingTasks?.find(t=>t.canCloseAnalysis);if(!task)return;
 askAnalysisClose(frozen.id,task,async p=>{if(projectDeletion!==frozen)return;frozen.revision=p.revision;frozen.operationId=crypto.randomUUID();frozen.blockingTasks=frozen.blockingTasks.filter(t=>t.requestId!==task.requestId);$('#project-delete-close-analysis').hidden=!frozen.blockingTasks.some(t=>t.canCloseAnalysis);$('#project-delete-error').textContent='已结束旧分析等待。请再次确认删除工程；其他未结束任务仍受保护。';$('#project-delete-error').hidden=false;if(project?.id===p.id)acceptProject(p);await list();});
};
$('#project-delete-tasks').onclick=()=>run(async()=>{
 const frozen=projectDeletion;if(!frozen)return;const first=frozen.blockingTasks?.[0];closeProjectDeletion();await open(frozen.id);
 if(first?.pageId&&project.pages.some(p=>p.id===first.pageId)){activePageId=first.pageId;render();}
 if(first?.kind==='组件分析')openPanel('reference-planning',planningPanel,$('#reference-button'));
 else if(first?.kind==='整体视觉稿')openPanel('visual-drafts',visualPanel,$('#visual-button'));
 else if(first?.kind==='组件制作')openPanel('component-generation',singleGenerationPanel,$('#generation-button'));
 else if(first?.kind?.includes('聊天'))openPanel('conversation-workbench',conversations,$('#conversation-button'));
 notice('请核对'+(first?.kind??'原任务')+'的原请求状态。核对不会重新派发或追加图片调用。');
});
function leave(){return !dirty||confirm('当前修改尚未保存。服务运行期间可返回继续编辑；是否离开？');}
async function open(id){let p;try{p=await api(`/api/projects/${id}`);}catch{p=await api(`/api/projects/${id}/open`,{});}showProject(p);notice('工程已打开。可在画布或左侧选择图层。','success');}
function rememberPageView(){if(project&&!$('#editor').hidden)pageViews.set(`${project.id}:${currentPage().id}`,{zoom,left:$('#viewport').scrollLeft,top:$('#viewport').scrollTop,ids:[...selectedIds],candidatePreview});}
function restorePageSelection(){const view=pageViews.get(`${project.id}:${currentPage().id}`);selectedIds.clear();for(const id of view?.ids??[])selectedIds.add(id);selectedId=[...selectedIds].at(-1)??null;candidatePreview=view?.candidatePreview??null;return view;}
function restorePageView(){const view=pageViews.get(`${project.id}:${currentPage().id}`);if(view){zoom=view.zoom;applyZoom();$('#viewport').scrollTo(view.left,view.top);}else fit();}
function showProject(p){rememberPageView();cancelPageDeletion();$('#page-create-form').hidden=true;pageCreation=null;inlineEditor?.preserve();closePanel(false);project=p;activePageId=localStorage.getItem(`layerscene-page-${p.id}`)??p.pages[0].id;deferredProject=null;inlineEditor=null;selectedId=null;selectedIds.clear();missing.clear();$('#home').hidden=true;$('#reference-planning').hidden=true;$('#component-generation').hidden=true;$('#visual-drafts').hidden=true;$('#editor').hidden=false;$('#save-button').disabled=false;$('#backup-button').disabled=false;$('#assets-button').disabled=false;$('#restyle-button').disabled=false;$('#style-page-button').disabled=false;$('#version-sync-button').disabled=false;$('#style-button').disabled=false;$('#reference-button').disabled=false;$('#generation-button').disabled=false;$('#experience-button').disabled=false;$('#task-recovery-button').disabled=false;$('#visual-button').disabled=false;$('#redesign-button').disabled=false;$('#export-button').disabled=false;$('#scene-visuals-button').disabled=false;$('#conversation-button').disabled=false;for(const button of $('#history-actions').querySelectorAll('button'))button.disabled=false;$('#project-title').textContent=p.name;localStorage.setItem('layerscene-last-project',p.id);markDirty(!!p.editorDirty);restorePageSelection();render();requestAnimationFrame(restorePageView);void conversations?.resume(p.id);}
function fit(){if(!project)return;const p=currentPage(),viewport=$('#viewport');zoom=Math.max(.001,Math.min((viewport.clientWidth-64)/p.width,(viewport.clientHeight-64)/p.height,1));$('#stage').style.transform=`scale(${zoom})`;$('#stage').style.marginRight=`${p.width*(zoom-1)}px`;$('#stage').style.marginBottom=`${p.height*(zoom-1)}px`;viewport.scrollTo(0,0);$('#zoom-label').textContent=`${Math.round(zoom*100)}%`;}
function select(id,additive=false){
  if(inlineEditor&&id!==selectedId)inlineEditor.preserve();
  if(id&&!targetFor(currentPage(),id))id=null;
  if(!additive)selectedIds.clear();
  if(id){if(additive&&selectedIds.has(id))selectedIds.delete(id);else selectedIds.add(id);}
  selectedId=[...selectedIds].at(-1)||null;
  const page=currentPage();
  document.querySelectorAll('.instance').forEach(n=>{const layer=page.instances.find(l=>l.id===n.dataset.id);n.classList.toggle('selected',selectedIds.has(n.dataset.id)||selectedIds.has(layer?.groupId));});
  layerControls.sync();properties();codexPanel.selectionChanged();conversations?.render();flushProject();
}
async function layerCommand(command,message){return run(async()=>{
  if(!command)throw new Error(message);
  if(command.action==='delete'&&inlineEditor)throw new Error('请先完成或取消当前文字编辑');
  project=await api(`${base()}/layers`,{...command,pageId:currentPage().id});
  if(command.action==='group')select(currentPage().groups.at(-1).id);
  if(command.action==='ungroup')select(null);
  if(command.action==='delete')select(null);
  markDirty(true);render();notice(command.action==='delete'?'已删除当前页面选中图层；原素材及其他页面保留，可撤销或保存。':'图层已更新，请保存工程。','success');
});}
async function historyCommand(action){if(!project||$('#editor').hidden)return;return run(async()=>{project=await api(`${base()}/${action}`,{});markDirty(true);render();notice(action==='undo'?'已撤销上一步操作。':'已恢复操作。','success');});}
function properties(){
  const page=currentPage(),layer=targetFor(page,selectedId);
  $('#selection-empty').hidden=!!layer;$('#properties-form').hidden=!layer;$('#text-form').hidden=layer?.type!=='text';
  if(!layer)return;
  for(const form of [$('#properties-form'),$('#text-form')])for(const field of form.elements)field.disabled=isLocked(page,layer);
  for(const key of ['width','height','rotation'])$('#properties-form').elements[key].disabled=isLocked(page,layer)||layer.type==='group';
  $('#selected-name').textContent=layer.name;
  for(const key of ['x','y','width','height','rotation'])$('#properties-form').elements[key].value=layer[key];
  if(layer.type==='group'){
    $('#original-size').textContent='图层组 · 只调整 X、Y 移动所有成员';
    $('#version-info').textContent='在左侧选择成员，或双击画布成员可返回独立编辑。';
  }else if(layer.type==='text'){
    $('#original-size').textContent='独立文字层';
    $('#version-info').textContent='内容与样式保存在当前文字层；底板图片单独保存。';
    for(const key of ['name','content','role'])$('#text-form').elements[key].value=layer[key];
    const fields=$('#text-form').elements,s=layer.style;
    for(const key of ['fontFamily','fontSize','color','textAlign','fontWeight','lineHeight'])fields[key].value=s[key];
    for(const [key,value] of Object.entries({gradientEnabled:s.gradient?'on':'off',gradientStart:s.gradient?.startColor??s.color,gradientEnd:s.gradient?.endColor??s.color,gradientAngle:s.gradient?.angle??180,strokeEnabled:s.stroke?'on':'off',strokeWidth:s.stroke?.width??2,strokeColor:s.stroke?.color??'#482512',shadowEnabled:s.shadow?'on':'off',shadowX:s.shadow?.offsetX??0,shadowY:s.shadow?.offsetY??3,shadowBlur:s.shadow?.blur??0,shadowColor:s.shadow?.color??'#482512'}))fields[key].value=value;
  }else{
    const version=project.versions.find(v=>v.id===layer.versionId), component=project.components.find(c=>c.id===layer.componentId);
    $('#original-size').textContent=version?`原始图片 ${version.width} × ${version.height} 像素`:'素材版本缺失；布局仍可编辑';
    const text=component?.textTreatment;
    $('#version-info').textContent=`${text?.kind==='artwork'?`艺术字由图片承载：${text.content}。`:'底板或图案；普通文案由独立文字层承载。'}组件 ${layer.componentId}；版本 ${layer.versionId}；原图 ${version?.originalFile??'待恢复'}${layer.reuse?`；复用依据：${layer.reuse.assessment}`:''}`;
  }
  const draft=drafts.get(draftKey());if(draft)for(const [id,values]of Object.entries(draft))for(const [name,value]of Object.entries(values))$('#'+id).elements[name].value=value;
}
const genericFonts=new Set(['serif','sans-serif','monospace','cursive','fantasy','system-ui','ui-serif','ui-sans-serif','ui-monospace','ui-rounded']);
function fontName(name){return genericFonts.has(name)?name:JSON.stringify(name);}
function fontAvailable(name){
  if(genericFonts.has(name))return true;
  const context=document.createElement('canvas').getContext('2d');
  const sample='mmmmmmmmlliWW0123456789 游戏界面';
  return ['monospace','serif','sans-serif'].some(fallback=>{
    context.font=`72px ${fallback}`;const baseline=context.measureText(sample).width;
    context.font=`72px ${fontName(name)},${fallback}`;return context.measureText(sample).width!==baseline;
  });
}
function fontWarnings(){
  const region=$('#dependency-warning');region.replaceChildren();
  for(const layer of currentPage().instances.filter(n=>n.type==='text')){
    if(fontAvailable(layer.style.fontFamily))continue;
    const warning=document.createElement('button');warning.className='font-warning';
    warning.textContent=`缺失字体：${layer.style.fontFamily}；图层：${layer.name}。点击定位。`;
    warning.onclick=()=>{select(layer.id);$(`.instance[data-id="${layer.id}"]`)?.scrollIntoView({block:'nearest',inline:'nearest'});};region.append(warning);
  }
  region.hidden=!region.childElementCount;
  if(!region.hidden){const help=document.createElement('p');help.textContent='当前使用替代字体显示，原字体配置保留。安装该字体后重开工程。';region.append(help);}
}
function place(node,layer){node.style.left=`${layer.x}px`;node.style.top=`${layer.y}px`;node.style.width=`${layer.width}px`;node.style.height=`${layer.height}px`;node.style.transform=`rotate(${layer.rotation}deg)`;}
function confirmedAssemblyProgress(page){
 const candidates=currentPageAssemblies(project,page.id);if(!candidates.length)return false;
 const fingerprint=p=>JSON.stringify([project.id,project.revision,p,pageDraft(project,p.id)?.digest,visualPageState(project,p.id).selection?.candidateId,currentPageAssemblies(project,p.id).map(b=>[b.id,b.interfaceVersionId,b.listDigest,b.source?.id,b.source?.sha256,b.appliedPlanDigest,b.review])]),key=fingerprint(page),cached=assemblyProgress.get(page.id);
 if(cached?.key===key)return cached.complete===true;
 const entry={key,complete:false};assemblyProgress.set(page.id,entry);
 Promise.all(candidates.map(batch=>api(`${base()}/assembly-state/${batch.id}`))).then(states=>{
  const current=project?.pages.find(p=>p.id===page.id);if(!current||assemblyProgress.get(page.id)!==entry||fingerprint(current)!==key)return;
  entry.complete=states.some((state,i)=>state.status==='complete'&&state.layout?.status==='pass'&&state.pageDigest===candidates[i].review.pageDigest);refreshPageProgress();
 }).catch(()=>{if(assemblyProgress.get(page.id)===entry)assemblyProgress.delete(page.id);});
 return false;
}
function pageProgress(page){
 const labels={submitting:'正在提交',queued:'排队中',running:'制作中',dispatched:'等待原返回',unknown:'结果待核实',failed:'需要处理',closed:'分析已结束'};
 const requests=[...(project.visualDrafts?.requests??[]),...(project.referencePlanning?.requests??[]),...(project.componentGeneration?.requests??[])].filter(r=>(r.pageId??r.context?.pageId)===page.id).sort((a,b)=>String(a.createdAt??'').localeCompare(String(b.createdAt??'')));
 const active=requests.filter(r=>!['completed','failed','closed'].includes(r.status)).at(-1);
 if(active)return active.status==='queued'&&active.execution?.queueReason?'排队中 · '+active.execution.queueReason:labels[active.status]??'处理中';
 if(requests.at(-1)?.status==='failed')return '需要处理';
 const analysis=project.referencePlanning?.requests.filter(r=>r.context?.pageId===page.id&&belongsToCurrentVersion(project,page.id,r.context)).at(-1),issue=analysisResultIssue(analysis);
 if(issue)return issue;
 const draft=pageDraft(project,page.id),visual=visualPageState(project,page.id);
 if(draft&&!project.referencePlanning.approvals.some(a=>a.digest===draft.digest&&a.pageId===page.id&&belongsToCurrentVersion(project,page.id,a)))return confirmedAssemblyProgress(page)?'画布可编辑':'清单待确认';
 if(page.instances.length)return '画布可编辑';
 if(draft)return '组件制作';
 if(visual.selection)return '可分析组件';
 if(visual.candidates.length)return '视觉稿待选择';
 if(visual.input)return '视觉稿待提交';
 if(pageSourceImage(project,page.id))return '原图就绪';
 return '选择创作起点';
}
function refreshPageProgress(){
 const buttons=$('#page-list').children;
 for(let i=0;i<project.pages.length;i++)if(buttons[i])buttons[i].textContent=project.pages[i].name+' · '+pageProgress(project.pages[i]);
}
async function pollPlanningProgress(){
 const id=project?.id;
 const active=[...(project?.visualDrafts?.requests??[]),...(project?.referencePlanning?.requests??[])].some(r=>r.executionContract&&!['completed','failed','closed'].includes(r.status));
 try{if(id&&active&&!$('#editor').hidden){const p=await rawApi('/api/projects/'+id);if(project?.id===id)acceptProject(p);}}catch{}
 setTimeout(pollPlanningProgress,1500);
}
setTimeout(pollPlanningProgress,1500);
$('#page-sort').onchange=()=>{
  if(!project)return;
  const mode=$('#page-sort').value==='name'?'name':'created';localStorage.setItem(`layerscene-page-sort-${project.id}`,mode);renderNavigation();
  notice(mode==='name'?'页面列表已按名称自然排序。':'页面列表已按创建时间从早到晚排序。','success');
};
function renderNavigation(){
  const sortMode=localStorage.getItem(`layerscene-page-sort-${project.id}`)==='name'?'name':'created';$('#page-sort').value=sortMode;
  if(!project.pages.some(p=>p.id===activePageId)){activePageId=project.pages[0].id;localStorage.setItem(`layerscene-page-${project.id}`,activePageId);selectedIds.clear();selectedId=null;}
  if(pageDeletion&&(pageDeletion.projectId!==project.id||pageDeletion.pageId!==activePageId))cancelPageDeletion();
  const trash=project.deletedPages??[];$('#deleted-pages').hidden=!trash.length;$('#deleted-pages-title').textContent=`已删除页面 · ${trash.length}`;
  $('#deleted-page-list').replaceChildren();
  for(const record of trash){
    const request={operationId:crypto.randomUUID(),pageId:record.page.id,revision:project.revision},button=document.createElement('button');
    button.id=`restore-page-${record.page.id}`;button.textContent=`恢复“${record.page.name}”`;
    button.onclick=()=>run(async()=>{
      if(inlineEditor)throw new Error('请先完成文字编辑');
      project=await api(`${base()}/restore-page`,request);closePanel(false);cancelPageDeletion();activePageId=record.page.id;
      localStorage.setItem(`layerscene-page-${project.id}`,activePageId);selectedIds.clear();selectedId=null;markDirty(false);render();fit();
      notice('页面已恢复并保存，原图层、布局与素材版本保持。','success');
    });const purge=document.createElement('button');purge.id='purge-page-'+record.page.id;purge.textContent='永久删除';purge.className='danger';purge.onclick=()=>run(()=>resourcePurger.open('page',record.page.id));$('#deleted-page-list').append(button,purge);
  }
  const list=$('#page-list');list.replaceChildren();
  for(const page of orderedPages(project,sortMode)){
    const button=document.createElement('button');button.textContent=page.name+' · '+pageProgress(page);button.title=`${page.width} × ${page.height} 像素 · ${page.instances.length} 个对象`;button.setAttribute('aria-current',String(page.id===currentPage().id));
    button.onclick=()=>{if(pending||dragging||inlineEditor||page.id===currentPage().id)return;
      cancelPageDeletion();closePanel(false);rememberPageView();
      activePageId=page.id;localStorage.setItem(`layerscene-page-${project.id}`,page.id);selectedIds.clear();selectedId=null;
      const view=restorePageSelection();render();
      if(view){zoom=view.zoom;applyZoom();$('#viewport').scrollTo(view.left,view.top);}else fit();
    };list.append(button);
  }
}
function renderLibrary(){return preserveDetails($('#component-library'),project.id,renderLibraryContent);}
function renderLibraryContent(){
  const list=$('#component-library');list.replaceChildren();
  $('#batch-delete-components').disabled=!project.versions.some(v=>!project.libraryTrash?.includes(v.id));
  if(!project.versions.length){list.textContent='还没有图片组件。导入 PNG 或完成组件制作后，素材版本会显示在这里。';return;}
  const deletedIds=new Set(project.libraryTrash??[]),trash=document.createElement('details'),trashTitle=document.createElement('summary');
  trash.id='library-trash';trashTitle.textContent=`已删除组件 · ${project.versions.filter(v=>deletedIds.has(v.id)).length}`;trash.append(trashTitle);
  const batchPurge=document.createElement('button');batchPurge.id='batch-purge-components';batchPurge.textContent='批量永久删除组件';batchPurge.className='danger';batchPurge.onclick=()=>run(async()=>{if(inlineEditor)throw new Error('请先完成或取消当前文字编辑');await batchDeleter.open('version','purge');});trash.append(batchPurge);
  const help=document.createElement('p');help.textContent='移入已删除组件后可恢复；也可点红色“永久删除”清理具体版本与原PNG，仍在使用的素材会列出引用。';trash.append(help);
  if(project.versions.every(v=>deletedIds.has(v.id))){const empty=document.createElement('p');empty.textContent='组件库暂无图片，可展开“已删除组件”恢复。';list.append(empty);}
  for(const version of project.versions){
    const deleted=deletedIds.has(version.id);
    const item=document.createElement('article'),card=document.createElement('a'),img=document.createElement('img'),label=document.createElement('span');
    card.className='library-version';card.href=`${base()}/assets/${version.id}`;card.target='_blank';card.rel='noopener';
    img.src=card.href;img.alt=project.components.find(c=>c.id===version.componentId)?.name??'图片组件';
    img.onerror=()=>{label.textContent=`${img.alt} · 原始素材暂不可用`;};
    const number=project.versions.filter(v=>v.componentId===version.componentId).findIndex(v=>v.id===version.id)+1;
    label.textContent=`${img.alt} · 版本 ${number} · ${version.width} × ${version.height}`;card.title='查看原图';card.append(img,label);item.append(card);
    const task=project.componentGeneration?.tasks.find(t=>t.id===version.generation?.taskId),source=document.createElement('p'),uses=project.pages.flatMap(p=>p.instances).filter(i=>i.versionId===version.id),reused=uses.filter(i=>['reuse','state-variant'].includes(i.reuse?.usage)||i.reuse?.kind==='qualified-version'&&i.reuse.usage===undefined).length,variants=uses.filter(i=>i.reuse?.usage==='state-variant').length;
    source.className='library-usage';source.textContent=(task?.row?version.generation.productionMethod==='raw_reuse'?'已有合格版本':task.instance?'修订合格版本':'新增制作合格版本':'导入原图 · 待审核')+` · 使用 ${uses.length} 处 · 复用 ${reused} 处${variants?` · 已有状态变体 ${variants} 处`:''}`;item.append(source);
    const details=document.createElement('details'),summary=document.createElement('summary'),identity=document.createElement('p'),specification=document.createElement('p');summary.textContent='版本来源与高级复用';identity.textContent=`组件 ${version.componentId}；具体版本 ${version.id}；状态与固定内容以来源规格为准。`;specification.className='library-source';specification.textContent=task?.row?`来源：${task.row.name}；页面 ${task.pageId}；${task.row.description}`:'原始导入图片，尚无组件制作合格审核';details.dataset.disclosureKey='library-version:'+version.id;details.append(summary,identity,specification);
    if(task?.row&&!deleted){
      const usageField=document.createElement('label'),usage=document.createElement('select');usageField.textContent='版本用途';usage.id=`reuse-usage-${version.id}`;for(const [value,text]of [['reuse','复用现有组件'],['state-variant','复用已有状态变体']]){const option=document.createElement('option');option.value=value;option.textContent=text;usage.append(option);}usage.value='reuse';usageField.append(usage);const field=document.createElement('label'),assessment=document.createElement('textarea'),place=document.createElement('button');field.textContent='补充复用说明（可选）：造型、功能、固定内容、颜色、材质和状态';assessment.id=`reuse-assessment-${version.id}`;assessment.maxLength=4000;assessment.rows=3;const key=`${project.id}:${currentPage().id}:${version.id}`;assessment.value=reuseDrafts.get(key)??'';assessment.oninput=()=>reuseDrafts.set(key,assessment.value);field.append(assessment);place.id=`place-version-${version.id}`;place.textContent='放入当前页面';
      let operation=null;place.onclick=()=>run(async()=>{if(inlineEditor)throw new Error('请先完成当前文字编辑');const body={operationId:operation??=crypto.randomUUID(),pageId:currentPage().id,componentId:version.componentId,versionId:version.id,usage:usage.value,assessment:assessment.value};reuseDrafts.set(key,assessment.value);const before=new Set(currentPage().instances.map(n=>n.id));project=await api(`${base()}/place-version`,body);const instance=currentPage().instances.find(n=>!before.has(n.id));if(instance)select(instance.id);markDirty(false);render();notice('已复用所选原版，创建独立实例并保存；可直接调整布局，普通文案独立编辑。','success');});item.append(place);details.append(usageField,field);
    }
    const remove=document.createElement('button');remove.id=`${deleted?'restore':'delete'}-library-${version.id}`;remove.textContent=deleted?'恢复到组件库':'从组件库删除';
    remove.onclick=()=>run(async()=>{if(inlineEditor)throw new Error('请先完成或取消当前文字编辑');project=await api(`${base()}/library`,{versionId:version.id,deleted:!deleted});markDirty(true);render();notice(deleted?'已恢复到组件库，可撤销或保存工程。':`已移入“已删除组件”；${uses.length}处页面使用保持，原素材与历史保留，可撤销或保存。`,'success');});
    if(deleted){const purge=document.createElement('button');purge.id='purge-library-'+version.id;purge.textContent='永久删除';purge.className='danger';purge.onclick=()=>run(()=>resourcePurger.open('version',version.id));item.append(purge);}
    item.append(remove,details);(deleted?trash:list).append(item);
  }
  if(project.versions.some(v=>deletedIds.has(v.id)))list.append(trash);
}
function applyZoom(){const p=currentPage();$('#stage').style.transform=`scale(${zoom})`;$('#stage').style.marginRight=`${p.width*(zoom-1)}px`;$('#stage').style.marginBottom=`${p.height*(zoom-1)}px`;$('#zoom-label').textContent=`${Math.round(zoom*100)}%`;}
function editInline(layer,node){
  if(pending||inlineEditor||isLocked(currentPage(),layer)){if(isLocked(currentPage(),layer))notice('图层已锁定，请在图层面板解锁后编辑。');return;}
  const pageId=currentPage().id,key=draftKey(),box=document.createElement('div'),input=document.createElement('textarea'),apply=document.createElement('button'),cancel=document.createElement('button');
  box.className='inline-text-editor';input.id='inline-text-content';input.setAttribute('aria-label','编辑普通文字');input.maxLength=10000;input.value=drafts.get(key)?.['text-form']?.content??layer.content;
  apply.id='inline-text-apply';apply.textContent='应用文字';cancel.textContent='取消';
  const close=()=>{inlineEditor=null;box.remove();node.focus();};
  inlineEditor={preserve(){const draft=drafts.get(key)??{};(draft['text-form']??={}).content=input.value;drafts.set(key,draft);close();}};
  box.onpointerdown=event=>event.stopPropagation();box.onclick=event=>event.stopPropagation();box.ondblclick=event=>event.stopPropagation();
  cancel.onclick=()=>{close();flushProject();};
  apply.onclick=()=>run(async()=>{project=await api(`${base()}/text/${layer.id}`,{pageId,content:input.value});close();const draft=drafts.get(key);if(draft?.['text-form'])delete draft['text-form'].content;markDirty(true);render();notice('文字已更新，可撤销或保存工程。','success');});
  input.onkeydown=event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();cancel.onclick();}else if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();apply.onclick();}};
  const rect=node.getBoundingClientRect(),viewport=$('#viewport').getBoundingClientRect();box.style.left=`${Math.max(viewport.left,Math.min(rect.left,viewport.right-340))}px`;box.style.top=`${Math.max(viewport.top,Math.min(rect.top,viewport.bottom-190))}px`;
  box.append(input,apply,cancel);$('#viewport').append(box);input.focus();input.select();
}
function render(){
  inlineEditor?.preserve();
  renderNavigation();renderLibrary();
  const page=currentPage(),stage=$('#stage');stage.style.width=`${page.width}px`;stage.style.height=`${page.height}px`;$('#page-size').textContent=`${page.name} · ${page.width} × ${page.height} 像素`;stage.replaceChildren();$('#layer-list').replaceChildren();
  const source=pageSourceImage(project,page.id),choosing=imageEntry?.projectId===project.id&&imageEntry.pageId===page.id;
  $('#page-source-tools').hidden=false;
  $('#page-source-summary').textContent=source?`${page.instances.length?'当前原图':'原图预览'} · ${source.name}${page.instances.length?'':' · 可继续修改或分析组件'}`:`${choosing?entryNames[imageEntry.mode]+' · ':''}选择一张 PNG 图片，在主工作区预览后继续。`;
  $('#page-source-choose').textContent=source?'更换原图':'选择图片';

  if(!page.instances.length){
    if(source){const image=document.createElement('img');image.id='page-source-preview';image.alt='当前界面原图：'+source.name;image.src=`${base()}/${source.kind==='reference'?'references':'assets'}/${source.id}`;image.draggable=false;const owner=project.id;image.onerror=()=>{if(project?.id===owner&&currentPage().id===page.id)notice('当前原图无法显示，请核对工程原文件，或使用“更换原图”重新选择。','error');};stage.append(image);}
    else{const empty=document.createElement('div');empty.id='empty-stage';empty.textContent=choosing?'点击上方“选择图片”开始':'添加文字或导入 PNG 图片';stage.append(empty);}
  }
  for(const layer of page.instances){
    const node=document.createElement('div');node.className='instance';node.dataset.id=layer.id;node.setAttribute('role','button');node.setAttribute('aria-label',layer.name);node.tabIndex=0;place(node,layer);node.hidden=!isVisible(page,layer);node.classList.toggle('locked',isLocked(page,layer));
    if(layer.type==='text'){
      const text=document.createElement('span');text.className='text-content';renderTextContent(text,layer);node.append(text);
    }else{
      const img=document.createElement('img');img.alt=layer.name;img.draggable=false;img.src=`${base()}/assets/${layer.versionId}`;
      img.onerror=()=>{node.classList.add('missing');node.textContent=`素材缺失：${layer.name}`;missing.add(layer.versionId);notice(`素材缺失或无法显示：${layer.name}（${layer.versionId}.png）。请恢复工程 assets 目录原图；其他布局仍可编辑。`,'error');};node.append(img);
    }
    node.onpointerdown=event=>beginDrag(event,layer,node);node.onclick=event=>{event.stopPropagation();select(layer.groupId&&!event.altKey?layer.groupId:layer.id,event.shiftKey);};node.ondblclick=event=>{event.stopPropagation();select(layer.id);if(layer.type==='text')editInline(layer,node);};node.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();select(layer.groupId||layer.id,event.shiftKey);}};stage.append(node);
  }
  for(const id of selectedIds)if(!targetFor(page,id))selectedIds.delete(id);
  if(selectedId&&!selectedIds.size&&targetFor(page,selectedId))selectedIds.add(selectedId);
  layerControls.render();layerControls.sync();
  document.querySelectorAll('.instance').forEach(n=>{const layer=page.instances.find(l=>l.id===n.dataset.id);n.classList.toggle('selected',selectedIds.has(n.dataset.id)||selectedIds.has(layer?.groupId));});
  workspaceNavigation?.refresh();selectedId=[...selectedIds].at(-1)||null;properties();fontWarnings();codexPanel.selectionChanged();conversations?.render();if(candidatePreview)showCandidate(candidatePreview);
}
function showCandidate(candidate){
  const wasPreviewing=!!candidatePreview;candidatePreview=candidate;
  if(!project||$('#editor').hidden)return;
  const page=currentPage();
  for(const original of page.instances){
    const layer=candidate&&candidate.projectId===project.id&&candidate.pageId===page.id&&candidate.instanceId===original.id?candidate.preview:original;
    const node=$(`.instance[data-id="${original.id}"]`);if(!node)continue;place(node,layer);node.classList.toggle('candidate-preview',layer!==original);
    if(layer.type==='image'){const img=node.querySelector('img');if(img)img.src=`${base()}/assets/${layer.versionId}`;}
    else{const text=node.querySelector('.text-content');if(text)renderTextContent(text,layer);}
  }
  if(candidate)notice('正在原位置比较候选；当前工程绑定保持。点击“返回当前显示”继续编辑。');
  else if(wasPreviewing&&candidate===null)notice('已返回当前显示，可继续编辑。');
}
function beginDrag(event,layer,node){
  if(candidatePreview){notice('正在比较候选，请先点击“返回当前显示”再移动对象。');return;}
  if(pending||inlineEditor||event.button!==0||event.shiftKey)return;
  const page=currentPage(),target=targetFor(page,layer.groupId&&selectedId!==layer.id&&!event.altKey?layer.groupId:layer.id);
  if(isLocked(page,target)){notice('图层已锁定，请在图层面板解锁后编辑。');return;}
  event.preventDefault();select(target.id);dragging=true;
  const members=target.type==='group'?page.instances.filter(n=>n.groupId===target.id):[layer];
  const startX=event.clientX,startY=event.clientY,x=target.x,y=target.y;let nextX=x,nextY=y;
  const preview=()=>{for(const member of members)place($(`.instance[data-id="${member.id}"]`),{...member,x:member.x+nextX-x,y:member.y+nextY-y});};
  node.setPointerCapture(event.pointerId);node.onpointermove=move=>{nextX=Math.round((x+(move.clientX-startX)/zoom)*100)/100;nextY=Math.round((y+(move.clientY-startY)/zoom)*100)/100;preview();$('#properties-form').elements.x.value=nextX;$('#properties-form').elements.y.value=nextY;};
  const end=cancel=>{dragging=false;node.onpointermove=null;node.onpointerup=null;node.onpointercancel=null;
    if(cancel){nextX=x;nextY=y;preview();properties();flushProject();return;}
    if(nextX===x&&nextY===y){flushProject();return;}
    run(async()=>{try{project=await api(`${base()}/transform`,{pageId:page.id,instanceId:target.id,changes:{x:nextX,y:nextY}});markDirty(true);render();notice('位置已更新，请保存工程。');}catch(error){nextX=x;nextY=y;preview();properties();throw error;}});
  };node.onpointerup=()=>end(false);node.onpointercancel=()=>end(true);
}
function changeZoom(factor){if(!project||dragging||inlineEditor)return;const viewport=$('#viewport'),old=zoom;zoom=Math.min(4,Math.max(.05,zoom*factor));applyZoom();viewport.scrollTo(viewport.scrollLeft*zoom/old,viewport.scrollTop*zoom/old);}
$('#zoom-in').onclick=()=>changeZoom(1.25);$('#zoom-out').onclick=()=>changeZoom(.8);
$('#stage').onclick=event=>{if(event.target===$('#stage')||event.target.id==='empty-stage')select(null);};
$('#create-form').onsubmit=event=>{event.preventDefault();run(async()=>{const f=event.target;showProject(await api('/api/projects',{name:f.elements.name.value,width:Number(f.elements.width.value),height:Number(f.elements.height.value)}));notice('工程已创建并保存。选择当前步骤继续制作。','success');});};
function cancelPageDeletion(){pageDeletion=null;$('#page-delete-confirm').hidden=true;}
$('#delete-page-button').onclick=()=>{
  if(pending||dragging)return;
  if(inlineEditor){notice('请先完成文字编辑，再删除页面。');return;}
  if(project.pages.length<=1){notice('工程至少保留一个页面，请先新建页面。');return;}
  const page=currentPage();closePanel(false);$('#page-create-form').hidden=true;pageCreation=null;
  pageDeletion={projectId:project.id,pageId:page.id,revision:project.revision,operationId:crypto.randomUUID(),index:project.pages.indexOf(page)};
  $('#page-delete-summary').textContent=`删除“${page.name}”及其中 ${page.instances.length} 个对象？可撤销或从已删除页面恢复；组件库和原素材保留。`;
  $('#page-delete-confirm').hidden=false;$('#page-delete-cancel').focus();
};
$('#page-delete-cancel').onclick=()=>{cancelPageDeletion();$('#delete-page-button').focus();};
$('#page-delete-apply').onclick=()=>run(async()=>{
  const frozen=pageDeletion;if(!frozen||frozen.projectId!==project.id||frozen.pageId!==currentPage().id)throw new Error('请重新选择待删除页面');
  project=await api(`${base()}/delete-page`,{operationId:frozen.operationId,pageId:frozen.pageId,revision:frozen.revision});
  activePageId=project.pages[Math.min(frozen.index,project.pages.length-1)].id;localStorage.setItem(`layerscene-page-${project.id}`,activePageId);selectedIds.clear();selectedId=null;cancelPageDeletion();markDirty(false);render();fit();notice('页面已删除并保存，可撤销或从“已删除页面”恢复；组件库和原素材保留。','success');
});
$('#new-page-button').onclick=()=>{if(pending||dragging||inlineEditor)return;cancelPageDeletion();closePanel(false);const form=$('#page-create-form');form.hidden=false;form.elements.name.value=`页面 ${project.pages.length+1}`;form.elements.width.value=currentPage().width;form.elements.height.value=currentPage().height;pageCreation={projectId:project.id,operationId:crypto.randomUUID()};form.elements.name.focus();};
$('#page-create-cancel').onclick=()=>{$('#page-create-form').hidden=true;pageCreation=null;$('#new-page-button').focus();};
$('#page-create-form').oninput=()=>{if(pageCreation)pageCreation.operationId=crypto.randomUUID();};
$('#page-create-form').onsubmit=event=>{event.preventDefault();return run(async()=>{if(!pageCreation||pageCreation.projectId!==project.id)throw new Error('请重新打开新建页面');const f=event.target.elements,before=new Set(project.pages.map(p=>p.id));project=await api(`${base()}/pages`,{operationId:pageCreation.operationId,name:f.name.value,width:Number(f.width.value),height:Number(f.height.value)});const page=project.pages.find(p=>!before.has(p.id));if(page){rememberPageView();activePageId=page.id;localStorage.setItem(`layerscene-page-${project.id}`,page.id);selectedId=null;selectedIds.clear();}$('#page-create-form').hidden=true;pageCreation=null;markDirty(false);render();fit();notice('页面已创建并保存。选择当前步骤继续制作。','success');});};
$('#add-text').onclick=()=>run(async()=>{project=await api(`${base()}/text`,{name:'普通文字',content:'文字',pageId:currentPage().id});select(currentPage().instances.at(-1).id);markDirty(true);render();notice('文字层已添加。在右侧编辑文案、数值和样式，然后保存工程。','success');$('#text-form').elements.content.focus();});
$('#text-form').onsubmit=event=>{event.preventDefault();return run(async()=>{
  const f=event.target.elements,key=draftKey();
  const changes={name:f.name.value,content:f.content.value,role:f.role.value,style:{fontFamily:f.fontFamily.value.trim(),fontSize:Number(f.fontSize.value),color:f.color.value,textAlign:f.textAlign.value,fontWeight:Number(f.fontWeight.value),lineHeight:Number(f.lineHeight.value),
    gradient:f.gradientEnabled.value==='on'?{startColor:f.gradientStart.value,endColor:f.gradientEnd.value,angle:Number(f.gradientAngle.value)}:null,
    stroke:f.strokeEnabled.value==='on'?{width:Number(f.strokeWidth.value),color:f.strokeColor.value}:null,
    shadow:f.shadowEnabled.value==='on'?{offsetX:Number(f.shadowX.value),offsetY:Number(f.shadowY.value),blur:Number(f.shadowBlur.value),color:f.shadowColor.value}:null}};
  project=await api(`${base()}/text/${selectedId}`,{...changes,pageId:currentPage().id});clearDraft('text-form',key);markDirty(true);render();notice('文字已更新，请保存工程。','success');
});};
$('#image-kind').onchange=()=>{$('#artwork-label').hidden=$('#image-kind').value!=='artwork';};
$('#properties-form').onsubmit=event=>{event.preventDefault();run(async()=>{const draft=draftKey(),changes={};for(const key of ['x','y','width','height','rotation'])if(!event.target.elements[key].disabled)changes[key]=Number(event.target.elements[key].value);project=await api(`${base()}/transform`,{pageId:currentPage().id,instanceId:selectedId,changes});clearDraft('properties-form',draft);markDirty(true);render();notice('布局已更新，请保存工程。');});};
$('#import-file').onchange=event=>{const file=event.target.files[0];event.target.value='';if(!file)return;run(async()=>{const artwork=$('#image-kind').value==='artwork';const artworkText=$('#artwork-text').value;if(artwork&&!artworkText.trim())throw new Error('请先填写艺术字图片承载的文字，再选择图片。');if(file.size>25*1024*1024)throw new Error('请选择 25 MB 以内的 PNG 图片');const bytes=new Uint8Array(await file.arrayBuffer());const blob=new Blob([bytes],{type:'image/png'});try{const image=await createImageBitmap(blob);image.close();}catch{throw new Error('素材无效：请选择完整、可显示的 PNG 图片');}const png=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(new Error('无法读取素材，请重试'));reader.readAsDataURL(blob);});project=await api(`${base()}/import`,{pageId:currentPage().id,name:file.name.replace(/\.png$/i,''),png,...(artwork?{artworkText}:{})});select(currentPage().instances.at(-1).id);markDirty(true);render();notice(`已导入 ${file.name}，原图保持不变。请保存工程。`,'success');});};
$('#save-button').onclick=()=>run(async()=>{await api(`${base()}/save`,{});markDirty(false);notice('工程已保存，刷新或重开可继续编辑。','success');});
$('#home-button').onclick=()=>run(async()=>{if(!leave())return;inlineEditor?.preserve();rememberPageView();closePanel(false);$('#editor').hidden=true;$('#reference-planning').hidden=true;$('#component-generation').hidden=true;$('#visual-drafts').hidden=true;$('#home').hidden=false;$('#save-button').disabled=true;$('#backup-button').disabled=false;$('#assets-button').disabled=true;$('#restyle-button').disabled=true;$('#style-page-button').disabled=true;$('#version-sync-button').disabled=true;$('#style-button').disabled=true;$('#reference-button').disabled=true;$('#generation-button').disabled=true;$('#experience-button').disabled=true;$('#task-recovery-button').disabled=true;$('#visual-button').disabled=true;$('#redesign-button').disabled=true;$('#export-button').disabled=true;$('#scene-visuals-button').disabled=true;$('#conversation-button').disabled=true;codexPanel.selectionChanged();$('#project-title').textContent='本地界面工程';$('#save-state').textContent='尚未打开工程';for(const button of $('#history-actions').querySelectorAll('button'))button.disabled=true;notice('正在读取工程列表，完成后可从顶部导入备份。');await list();notice('从列表打开工程，或创建新的固定尺寸页面。');});
$('#refresh-list').onclick=()=>run(list);$('#fit-button').onclick=fit;window.addEventListener('resize',()=>{if(project)applyZoom();});window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
function acceptProject(p){
  if(!project||p.id!==project.id||p.revision<project.revision)return;
  const content=value=>JSON.stringify({...Object.fromEntries(Object.entries(value).filter(([key])=>!['conversationBindings','revision','editorDirty','instanceEditing'].includes(key))),instanceEditing:value.instanceEditing??{candidates:[],operations:[],requests:[]}});
  if(p.revision>project.revision&&content(p)===content(project)){
    project.conversationBindings=p.conversationBindings;project.revision=p.revision;
    if(typeof p.editorDirty==='boolean'){project.editorDirty=p.editorDirty;markDirty(p.editorDirty);}
    conversations?.render();refreshPageProgress();return;
  }
  if(p.revision===project.revision){
    // 请求状态可独立于画布修订变化；更新制作信息而保留节点与输入。
    for(const key of ['batchComponentProduction','batchVisualCreation','imageImport','referencePlanning','visualDrafts','componentGeneration','productionExperience','sceneAssembly','sceneRedesign','sceneVisuals','continuousCreation','stylePages','suitePlanning','conversationBindings'])if(p[key]!==undefined)project[key]=p[key];
    if(typeof p.editorDirty==='boolean'){project.editorDirty=p.editorDirty;markDirty(p.editorDirty);}
    conversations?.render();refreshPageProgress();return;
  }
  if(pending||dragging||inlineEditor){if(!deferredProject||p.revision>deferredProject.revision)deferredProject=p;return;}
  project=p;if(typeof p.editorDirty==='boolean')markDirty(p.editorDirty);render();
}
function flushProject(){if(!pending&&!dragging&&!inlineEditor&&deferredProject){const p=deferredProject;deferredProject=null;acceptProject(p);}}
let panelTrigger=null,activePanelId=null;const panelControllers=[],panelWidths=new Map(),panelViews=new Map();
const panelViewKey=id=>`${project?.id}:${currentPage()?.id}:${id}`;
const within=(node,root)=>{for(let n=node;n;n=n.parentElement)if(n===root)return true;return false;};
const shown=node=>{for(let n=node;n;n=n.parentElement)if(n.hidden)return false;return true;};
function rememberPanelFocus(event){
 if(!activePanelId||!within(event.target,$('#'+activePanelId)))return;
 const key=panelViewKey(activePanelId),view=panelViews.get(key)??{};
 view.focusId=event.target.id;view.selectionStart=event.target.selectionStart;view.selectionEnd=event.target.selectionEnd;panelViews.set(key,view);
}
document.addEventListener('focusin',rememberPanelFocus);document.addEventListener('focusout',rememberPanelFocus);
const panelIds=['assets-management','batch-component-production','task-recovery','batch-visual-creation','batch-image-import','conversation-workbench','version-sync','portable-project','scene-visuals','reference-planning','visual-drafts','component-generation','production-experience','scene-redesign','page-export','style-versions','suite-plan','style-pages','restyle-pages'];
function sizePanel(expanded){$('#workflow-panel').classList.toggle('expanded',expanded);$('#workflow-size').setAttribute('aria-expanded',String(expanded));$('#workflow-size').textContent=expanded?'收回侧栏':'展开宽视图';}
function savedPanelWidth(id){
  if(!panelWidths.has(id)){
    let expanded=false;try{expanded=localStorage.getItem(`layerscene-panel-expanded-${id}`)==='true';}catch{}
    panelWidths.set(id,expanded);
  }
  return panelWidths.get(id);
}
$('#workflow-size').onclick=()=>{
  if(!activePanelId)return;
  const expanded=$('#workflow-size').getAttribute('aria-expanded')!=='true';
  sizePanel(expanded);panelWidths.set(activePanelId,expanded);
  try{localStorage.setItem(`layerscene-panel-expanded-${activePanelId}`,String(expanded));}catch{}
};
function closePanel(restore=true){
  const portableHome=!$('#portable-home').hidden;
  const returnFocus=workspaceNavigation?.buttonFor(activePanelId);
  if(activePanelId){const key=panelViewKey(activePanelId),view=panelViews.get(key)??{};view.scrollTop=$('#workflow-panel').scrollTop;panelViews.set(key,view);}
  for(const panel of panelControllers)panel.close?.();
  for(const id of panelIds)$('#'+id).hidden=true;
  $('#workflow-panel').hidden=true;sizePanel(false);activePanelId=null;
  if(portableHome){const root=$('#portable-project');root.remove();$('#workflow-panel').append(root);$('#portable-home').hidden=true;$('#home').hidden=false;}
  for(const id of ['task-recovery-button','batch-import-button','start-screenshot','start-text','conversation-button','version-sync-button','backup-button','scene-visuals-button','reference-button','visual-button','generation-button','experience-button','redesign-button','export-button','style-button','style-page-button','restyle-button'])$('#'+id).setAttribute('aria-expanded','false');
  workspaceNavigation?.close();
  if(restore){if(panelTrigger?.isConnected&&shown(panelTrigger))panelTrigger.focus();else returnFocus?.focus();}
}
function openPanel(id,panel,trigger,options){
  if(!project&&id!=='portable-project')return;
  const portableHome=id==='portable-project'&&$('#editor').hidden;
  closePanel(false);activePanelId=id;sizePanel(savedPanelWidth(id));panelTrigger=trigger??panelTrigger;$('#workflow-panel').hidden=false;$('#'+id).hidden=false;
  panelTrigger?.setAttribute('aria-expanded','true');workspaceNavigation?.show(id);
  if(portableHome){const root=$('#portable-project');root.remove();$('#portable-home').append(root);$('#portable-home').hidden=false;$('#home').hidden=true;$('#workflow-panel').hidden=true;}
  const view=panelViews.get(panelViewKey(id)),opening=panel.open(id==='portable-project'?{...options,project:portableHome?null:project}:options),saved=view?.focusId?$('#'+view.focusId):null;
  const entry=id==='reference-planning'?'analysis':id==='visual-drafts'?(options?.entry??(visualPageState(project,currentPage().id).input?.structureReferenceId?'screenshot':'text')):null;
  for(const mode of ['screenshot','text'])$('#start-'+mode).setAttribute('aria-expanded',String(mode===entry));
  if(saved&&within(saved,$('#'+id))&&shown(saved)&&!saved.disabled){saved.focus();if(Number.isInteger(view.selectionStart))saved.setSelectionRange?.(view.selectionStart,view.selectionEnd);}
  else $('#'+id).querySelector('button')?.focus();
  $('#workflow-panel').scrollTop=view?.scrollTop??0;return opening;
}
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!$('#portable-home').hidden){event.preventDefault();closePanel();return;}
  if(event.key==='Escape'&&!$('#page-delete-confirm').hidden){event.preventDefault();cancelPageDeletion();$('#delete-page-button').focus();return;}
  if(event.key==='Escape'&&!$('#workflow-panel').hidden){event.preventDefault();closePanel();return;}
  const target=event.target??document.activeElement;
  const canvasFocused=!target||target===document.body||['stage','viewport','layer-list'].includes(target.id)||/\b(instance|layer-row)\b/.test(target.className??'');
  if(['Delete','Backspace'].includes(event.key)&&canvasFocused&&!$('#editor').hidden&&$('#workflow-panel').hidden&&$('#page-delete-confirm').hidden&&selectedIds.size&&!inlineEditor&&!target?.isContentEditable&&!['INPUT','TEXTAREA','SELECT'].includes(target?.tagName)){
    event.preventDefault();return layerCommand({action:'delete',ids:[...selectedIds]});
  }
});
conversations=createConversationWorkbench({root:$('#conversation-workbench'),summary:$('#conversation-summary'),api:rawApi,getProject:()=>project,getPage:currentPage,onBack:closePanel,onMetadata:(id,value)=>{if(project?.id===id&&value.project)acceptProject(value.project);}});
$('#conversation-button').onclick=()=>openPanel('conversation-workbench',conversations,$('#conversation-button'));
const codexPanel=initCodexPanel({root:$('#codex-panel'),api,conversations,getContext:()=>project&&!$('#editor').hidden?{project,page:currentPage()}:null,previewCandidate:showCandidate,getSelection:()=>{if(!project||$('#editor').hidden)return null;const page=currentPage(),instance=page.instances.find(value=>value.id===selectedId);return instance?{project,page,instance}:null;},acceptProject});
const planningPanel=initReferencePlanning({onCloseAnalysis:askAnalysisClose,onPurge:(kind,id,refresh)=>resourcePurger.open(kind,id,refresh),root:$('#reference-planning'),api,conversations,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel,onText:()=>openPanel('visual-drafts',visualPanel,$('#reference-button')),onRegenerate:()=>openPanel('scene-visuals',sceneVisualsPanel,$('#reference-button')),onRedesign:()=>openPanel('scene-redesign',redesignPanel,$('#reference-button')),onStylePage:()=>openPanel('style-pages',stylePagePanel,$('#reference-button')),onRestyle:()=>openPanel('restyle-pages',restylePanel,$('#reference-button'))});
const visualPanel=initVisualDrafts({onLayer:()=>{closePanel();notice('在画布或图层列表中选择对象，在右侧填写修改意见；图片可选择重新制作，候选仅用于当前实例。');$('#codex-instruction').focus();},root:$('#visual-drafts'),previewRoot:$('#workflow-preview'),api,conversations,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel,onRedesign:()=>openPanel('scene-redesign',redesignPanel,$('#redesign-button')),onPlan:selection=>{const styled=project.stylePages?.creations.find(c=>c.pageId===selection.pageId||!selection.pageId&&c.pageId===currentPage().id);if(styled)return styled.mode==='restyle'?openPanel('restyle-pages',restylePanel,$('#restyle-button'),{creationId:styled.id}):openPanel('style-pages',stylePagePanel,$('#style-page-button'),{creationId:styled.id});if(selection.projectId&&selection.projectId!==project.id||selection.pageId&&selection.pageId!==currentPage().id)return;return openPanel('reference-planning',planningPanel,$('#reference-button'),{autoAnalyze:true,referenceIds:[selection.referenceId],visualBasis:{mode:'uploaded',referenceId:selection.referenceId}});}});
const experiencePanel=initProductionExperience({root:$('#production-experience'),api,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel});
$('#experience-button').onclick=()=>openPanel('production-experience',experiencePanel,$('#experience-button'));
const recoveryPanel=initTaskRecovery({root:$('#task-recovery'),api,getProject:()=>project,onBack:closePanel,onTask:task=>{if(task.pageId&&project.pages.some(p=>p.id===task.pageId)){activePageId=task.pageId;localStorage.setItem(`layerscene-page-${project.id}`,activePageId);selectedId=null;selectedIds.clear();render();}return task.stage==='visual'?openPanel('visual-drafts',visualPanel,$('#task-recovery-button'),task):task.stage==='analysis'?openPanel('reference-planning',planningPanel,$('#task-recovery-button'),task):openPanel('component-generation',generationPanel,$('#task-recovery-button'),task);}});
$('#task-recovery-button').onclick=()=>openPanel('task-recovery',recoveryPanel,$('#task-recovery-button'));
const singleGenerationPanel=initComponentGeneration({root:$('#component-generation'),api,conversations,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel});
const assemblyPanel=initSceneAssembly({root:$('#component-generation'),api,getProject:()=>project,getPage:currentPage,acceptProject});
const generationPanel={async open(options={}){await singleGenerationPanel.open(options);await assemblyPanel.open({...options,readOnly:!!(options.taskId||options.requestId)});},close(){singleGenerationPanel.close();assemblyPanel.close();}};
const sceneVisualsPanel=initSceneVisuals({root:$('#scene-visuals'),api,getProject:()=>project,getPage:currentPage,acceptProject,previewCandidate:showCandidate,onBack:closePanel});
const portablePanel=initPortableProject({root:$('#portable-project'),api,getProject:()=>project,onBack:closePanel,fontAvailable,save:async id=>{const saved=await api(`/api/projects/${id}/save`,{});if(project?.id===id&&project.revision===saved.revision)markDirty(false);},openOriginal:id=>run(async()=>{if(!id||!leave())return;await open(id);})});
const exportPanel=initExportPanel({root:$('#page-export'),api,getProject:()=>project,getPage:currentPage,onBack:closePanel,fontAvailable,select});
const suitePanel=initSuitePlan({root:$('#suite-plan'),api,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel});
const stylePanel=initStyleVersions({onUseSavedStyle:options=>openPanel('visual-drafts',visualPanel,$('#style-button'),options),root:$('#style-versions'),api,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel,onLocate:select,onSuite:options=>openPanel('suite-plan',suitePanel,$('#style-button'),options),onNew:styleVersionId=>openPanel('style-pages',stylePagePanel,$('#style-button'),{styleVersionId}),onRestyle:styleVersionId=>openPanel('restyle-pages',restylePanel,$('#style-button'),{styleVersionId})});
const redesignPanel=initSceneRedesign({root:$('#scene-redesign'),api,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel,onPage:pageId=>{activePageId=pageId;localStorage.setItem(`layerscene-page-${project.id}`,pageId);selectedId=null;selectedIds.clear();render();},onVisual:()=>openPanel('visual-drafts',visualPanel,$('#redesign-button')),onPlan:selection=>openPanel('reference-planning',planningPanel,$('#redesign-button'),{referenceIds:[selection.referenceId],visualBasis:{mode:'uploaded',referenceId:selection.referenceId},instructions:'实际查看重新设计视觉稿，保留冻结内容清单。每件功能图片的原名称须出现在对应组件名称或描述；普通文字与数值保持原文及分类并独立归属，图片排除对应文案。'}),onGenerate:()=>openPanel('component-generation',generationPanel,$('#redesign-button'))});
function showStylePage(pageId){
  if(!project.pages.some(page=>page.id===pageId))throw new Error('目标页面已被撤销；原需求与合格素材保留，请返回现有页面继续核对');
  if(pageId===currentPage().id)return;
  rememberPageView();
  activePageId=pageId;localStorage.setItem(`layerscene-page-${project.id}`,pageId);selectedIds.clear();selectedId=null;
  const view=restorePageSelection();render();
  if(view){zoom=view.zoom;applyZoom();$('#viewport').scrollTo(view.left,view.top);}else fit();
}
const stylePagePanel=initStylePages({root:$('#style-pages'),api,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel,onPage:showStylePage,onVisual:()=>openPanel('visual-drafts',visualPanel,$('#style-page-button')),onGenerate:()=>openPanel('component-generation',generationPanel,$('#style-page-button'))});
const restylePanel=initRestylePages({onPurge:(kind,id,refresh)=>resourcePurger.open(kind,id,refresh),root:$('#restyle-pages'),api,getProject:()=>project,getPage:currentPage,acceptProject,onBack:closePanel,onPage:showStylePage,onVisual:()=>openPanel('visual-drafts',visualPanel,$('#restyle-button')),onGenerate:()=>openPanel('component-generation',generationPanel,$('#restyle-button'))});
const batchComponentPanel=initBatchComponentProduction({root:$('#batch-component-production'),api,getProject:()=>project,acceptProject,onBack:closePanel,onPage:showStylePage,onReview:(pageId,scope)=>{showStylePage(pageId);return openPanel('reference-planning',planningPanel,$('#batch-import-button'),{onReturn:()=>openPanel('batch-component-production',batchComponentPanel,$('#batch-import-button'),scope)});},onRecovery:pageId=>{showStylePage(pageId);return openPanel('task-recovery',recoveryPanel,$('#batch-import-button'));},onDelivery:(pageId,scope)=>{showStylePage(pageId);return openPanel('page-export',exportPanel,$('#batch-import-button'),{onReturn:()=>openPanel('batch-component-production',batchComponentPanel,$('#batch-import-button'),scope)});}});
const batchVisualPanel=initBatchVisualCreation({onAnalyze:batchId=>openPanel('batch-component-production',batchComponentPanel,$('#batch-import-button'),{batchId,mode:'selected'}),root:$('#batch-visual-creation'),api,getProject:()=>project,acceptProject,onBack:closePanel,onPage:showStylePage});
const batchImportPanel=initBatchImageImport({onAnalyze:batchId=>openPanel('batch-component-production',batchComponentPanel,$('#batch-import-button'),{batchId,mode:'original'}),onCreate:batchId=>openPanel('batch-visual-creation',batchVisualPanel,$('#batch-import-button'),{batchId}),root:$('#batch-image-import'),api,getProject:()=>project,acceptProject,onBack:closePanel,onPage:showStylePage,save:async id=>{if(inlineEditor)throw new Error('请先完成或取消当前文字编辑');await api(`/api/projects/${id}/save`,{});if(project?.id===id)markDirty(false);}});
$('#batch-import-button').onclick=()=>openPanel('batch-image-import',batchImportPanel,$('#batch-import-button'));
$('#restyle-button').onclick=()=>openPanel('restyle-pages',restylePanel,$('#restyle-button'));
$('#style-page-button').onclick=()=>openPanel('style-pages',stylePagePanel,$('#style-page-button'));
const versionSyncPanel=initVersionSync({root:$('#version-sync'),api,getProject:()=>project,getSelection:()=>currentPage()?.instances.find(i=>i.id===selectedId),acceptProject,onBack:closePanel,onLocate:(pageId,instanceId)=>{const page=project.pages.find(p=>p.id===pageId);if(!page||!page.instances.some(i=>i.id===instanceId)){notice('原对象已移除，请重新预览范围。','error');return;}closePanel();activePageId=pageId;localStorage.setItem(`layerscene-page-${project.id}`,pageId);selectedIds.clear();selectedId=null;render();select(instanceId);fit();}});
$('#version-sync-button').onclick=()=>openPanel('version-sync',versionSyncPanel,$('#version-sync-button'));
panelControllers.push(batchComponentPanel,recoveryPanel,experiencePanel,batchVisualPanel,batchImportPanel,conversations,restylePanel,stylePagePanel,versionSyncPanel,portablePanel,planningPanel,visualPanel,generationPanel,redesignPanel,exportPanel,stylePanel,sceneVisualsPanel,suitePanel);
$('#backup-button').onclick=()=>openPanel('portable-project',portablePanel,$('#backup-button'));
$('#project-archive-file').onchange=event=>{const input=event?.target??$('#project-archive-file');if(pending||dragging){input.value='';notice('请等待当前操作完成后重新选择同一备份文件。');return;}return run(async()=>{const file=input.files?.[0];if(!file)return;if(file.size>384*1024*1024)throw new Error('工程备份过大，请选择 256 MB 内容以内的备份');if(!leave())return;let archive;try{archive=JSON.parse(await file.text());}catch{throw new Error('工程备份 JSON 无法读取，请选择完整备份文件');}const result=await api('/api/project-import',{archive});showProject(result.project);input.value='';notice(`工程已恢复为独立副本。${result.recovery.issues.length?'部分依赖待恢复，请打开备份与恢复查看具体内容。':'页面、素材与历史已恢复。'}${result.recovery.tasks.some(t=>t.archived)?'历史任务保持原状态，原执行项请回原工程核对。':''}`,'success');});};
$('#export-button').onclick=()=>openPanel('page-export',exportPanel,$('#export-button'));
$('#redesign-button').onclick=()=>openPanel('scene-redesign',redesignPanel,$('#redesign-button'));
$('#style-button').onclick=()=>openPanel('style-versions',stylePanel,$('#style-button'));
$('#scene-visuals-button').onclick=()=>openPanel('scene-visuals',sceneVisualsPanel,$('#scene-visuals-button'));
function creationEntryMode(){let mode;try{mode=JSON.parse(localStorage.getItem(`layerscene-visual-input-${project.id}-${currentPage().id}`)||'null')?.workspace?.entryMode;}catch{}return ['text','screenshot'].includes(mode)?mode:pageSourceImage(project,currentPage().id)?'screenshot':'text';}
$('#visual-button').onclick=()=>startEntry(creationEntryMode(),$('#visual-button'));
$('#generation-button').onclick=()=>openPanel('component-generation',generationPanel,$('#generation-button'));
$('#reference-button').onclick=()=>startEntry('analysis',$('#reference-button'));
run(async()=>{await list();const id=localStorage.getItem('layerscene-last-project');if(id){try{await open(id);}catch(error){notice(`上次工程未能打开：${error.message}。可从工程列表重新选择。`,'error');}}});

async function startEntry(mode,trigger){
 if(mode==='text'){imageEntry=null;return openPanel('visual-drafts',visualPanel,trigger??$('#start-text'),{entry:'text'});}
 if(mode==='screenshot'||mode==='analysis'){
  imageEntry={projectId:project.id,pageId:currentPage().id,mode};const source=pageSourceImage(project,currentPage().id);
  if(!source){const opening=mode==='analysis'?openPanel('reference-planning',planningPanel,trigger??$('#reference-button'),{entry:'analysis'}):openPanel('visual-drafts',visualPanel,trigger??$('#visual-button'),{entry:'screenshot',sourceInWorkspace:true});notice('请在主工作区选择图片，选好后继续'+entryNames[mode]+'。');return opening;}
  if(source.kind==='asset')return run(async()=>{const own={...imageEntry},p=await api(`${base()}/references`,{pageId:own.pageId,name:'当前界面原图.png',role:'structure',versionId:source.id});if(project?.id!==own.projectId||currentPage().id!==own.pageId)return;project=p;render();return openImageEntry(mode,p.referencePlanning.references.at(-1).id,trigger);});
  return openImageEntry(mode,source.id,trigger);
 }
 closePanel();
}
function openImageEntry(mode,referenceId,trigger){return mode==='screenshot'?openPanel('visual-drafts',visualPanel,trigger??$('#start-screenshot'),{entry:'screenshot',sourceInWorkspace:true,sourceReferenceId:referenceId}):openPanel('reference-planning',planningPanel,trigger??$('#reference-button'),{entry:'analysis',referenceIds:[referenceId],visualBasis:{mode:'uploaded',referenceId}});}
$('#page-source-choose').onclick=()=>$('#page-source-file').click?.();

$('#page-source-file').onchange=()=>{const file=$('#page-source-file').files?.[0];$('#page-source-file').value='';if(!file)return;const own={projectId:project.id,pageId:currentPage().id,mode:imageEntry?.projectId===project.id&&imageEntry.pageId===currentPage().id?imageEntry.mode:null};return run(async()=>{
 if(!/\.png$/i.test(file.name)||file.size>25*1024*1024)throw new Error('请选择25 MB以内的 PNG 图片');
 const png=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(new Error('图片读取失败，请重新选择'));reader.readAsDataURL(file);});
 if(project?.id!==own.projectId||currentPage().id!==own.pageId)return;
 const p=await api(`/api/projects/${own.projectId}/references`,{pageId:own.pageId,name:file.name,role:'structure',png});
 if(project?.id!==own.projectId||currentPage().id!==own.pageId)return;
 project=p;render();fit();notice('原图已保存并显示，可继续修改或分析。','success');if(own.mode)await openImageEntry(own.mode,p.referencePlanning.references.at(-1).id);
 });};
for(const mode of ['screenshot','text'])$('#start-'+mode).onclick=()=>startEntry(mode,$('#start-'+mode));
workspaceNavigation=createWorkspaceNavigation({getContext:()=>project?{project,page:currentPage(),source:pageSourceImage(project,currentPage().id),selectedIds:[...selectedIds]}:null});
const assetsPanel={open(){renderLibrary();},close(){}};
$('#assets-button').onclick=()=>openPanel('assets-management',assetsPanel,$('#assets-button'));
$('#assets-back').onclick=()=>closePanel();
$('#assets-reference-button').onclick=()=>openPanel('reference-planning',planningPanel,$('#assets-reference-button'));
