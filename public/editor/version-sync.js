import { preserveDetails } from './disclosure-state.js';
export function initVersionSync({root,getProject,getPage,getSelection,api,acceptProject,onLocate,onScope}) {
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const field=(text,input)=>{const n=el('label',text);n.append(input);return n;};
 const button=(text,id,action)=>{const n=el('button',text,id);n.type='button';n.onclick=()=>guard(action);return n;};
 const component=el('select',null,'sync-component'),source=el('select',null,'sync-source'),target=el('select',null,'sync-target');
 const pictures=el('div'),summary=el('p',null,'sync-scope-summary'),targets=el('div',null,'sync-targets'),results=el('div',null,'sync-results'),notice=el('p',null,'sync-notice');notice.setAttribute('role','status');pictures.className='sync-version-images';
 const previewButton=button('预览受影响实例','sync-preview',previewScope),applyButton=button('同步勾选的实例','sync-apply',applyScope),returnOrigin=button('返回同步原页面','sync-return-origin',()=>onLocate(origin.pageId,origin.instanceId));
 root.append(el('h3','指定范围同步组件版本'),returnOrigin,el('p','选择源版本和目标版本，预览后逐项勾选本次范围。实例保留各自布局。'),field('组件',component),field('当前使用的源版本',source),field('同步到目标版本',target),pictures,previewButton,summary,targets,applyButton,notice,results);
 let projectId,session=0,busy=null,preview=null,selection=new Set(),operation=null,origin=null,focusAfter=null;
 const storageKey=()=>`layerscene-version-sync-${projectId}`;
 function persist(){if(projectId)try{localStorage.setItem(storageKey(),JSON.stringify({componentId:component.value,sourceVersionId:source.value,targetVersionId:target.value,preview,selection:[...selection],operation,origin}));}catch{}}
 const own=key=>key===session&&getProject()?.id===projectId&&!root.hidden;
 const base=()=>`/api/projects/${projectId}`;
 function updateDisabled(){const working=busy===session;for(const n of [component,source,target,previewButton])n.disabled=working;applyButton.disabled=working||!preview||!selection.size;for(const n of targets.querySelectorAll('input'))n.disabled=working;}
 function within(node){for(let n=node;n;n=n.parentElement)if(n===root)return true;return false;}
 function focusable(node){if(!node?.isConnected||node.disabled)return false;for(let n=node;n;n=n.parentElement)if(n.hidden)return false;return true;}
 async function guard(action){
  if(busy===session)return;const key=session,focused=document.activeElement,restoreFocus=within(focused);busy=key;updateDisabled();
  try{await action(key);}catch(error){if(own(key))notice.textContent=`${humanMessage(error.message)}。可重试本次操作，或重新预览范围。`;}
  finally{if(busy===key)busy=null;if(own(key)){updateDisabled();const current=document.activeElement;if(restoreFocus&&(!current||current===document.body||current===focused||!current.isConnected)){const preferred=focusAfter??(focused.id?root.querySelector('#'+focused.id):focused);(focusable(preferred)?preferred:focusable(previewButton)?previewButton:null)?.focus();}focusAfter=null;}}
 }
 function humanMessage(message){let text=message;for(const v of getProject().versions){const number=getProject().versions.filter(n=>n.componentId===v.componentId).findIndex(n=>n.id===v.id)+1;text=text.replaceAll(v.id,`版本 ${number}`);}return text;}
 function invalidate(){preview=null;operation=null;selection.clear();targets.replaceChildren();summary.textContent='请预览并勾选本次需要同步的实例。';notice.textContent='';results.replaceChildren();updateDisabled();renderPictures();persist();}
 function options(select,versions,selected){select.replaceChildren();const p=getProject();for(const version of versions){const number=p.versions.filter(v=>v.componentId===component.value).findIndex(v=>v.id===version.id)+1,used=p.pages.reduce((n,page)=>n+page.instances.filter(i=>i.versionId===version.id).length,0),option=el('option',`版本 ${number} · 使用 ${used} 处`);option.value=version.id;select.append(option);}select.value=versions.some(v=>v.id===selected)?selected:versions[0]?.id??'';}
 function renderVersions(){const versions=getProject().versions.filter(v=>v.componentId===component.value&&v.generation);options(source,versions,getSelection()?.componentId===component.value?getSelection().versionId:null);options(target,versions,[...versions].reverse().find(v=>v.id!==source.value)?.id);invalidate();}
 function renderPictures(){return preserveDetails(pictures,projectId+':'+component.value+':'+source.value+':'+target.value,renderPictureContent);}
 function renderPictureContent(){
  pictures.replaceChildren();const p=getProject(),details=el('details'),label=el('summary','版本来源详情');details.dataset.disclosureKey='sync-pictures';details.append(label);
  for(const [text,value]of [['源版本',source.value],['目标版本',target.value]]){const version=p.versions.find(v=>v.id===value);if(!version)continue;const task=p.componentGeneration?.tasks.find(t=>t.id===version.generation?.taskId),page=p.pages.find(p=>p.id===task?.pageId),figure=el('figure'),img=el('img'),number=p.versions.filter(v=>v.componentId===version.componentId).findIndex(v=>v.id===value)+1;img.src=`${base()}/assets/${value}`;img.alt=`${text}预览`;img.style.maxWidth='140px';img.style.maxHeight='100px';figure.append(img,el('figcaption',`${text} · 版本 ${number}`),el('p',`原图 ${version.width} × ${version.height} · 制作来源：${page?.name??'组件制作记录'}`));pictures.append(figure);details.append(el('p',`${text}：${value}；原图摘要 ${version.sha256??'待核对'}；来源任务 ${version.generation?.taskId??'待核对'}`));}
  pictures.append(details);
 }
 component.onchange=renderVersions;source.onchange=target.onchange=invalidate;
 async function previewScope(key){
  const url=base(),body={componentId:component.value,sourceVersionId:source.value,targetVersionId:target.value};
  const observed=await api(`${url}/preview-version-sync`,body);if(!own(key))return;
  const restoreDetails=preserveDetails(targets,projectId+':'+component.value+':'+source.value+':'+target.value);
  preview=observed;selection.clear();operation=null;origin={pageId:getPage().id,instanceId:getSelection()?.id};renderTargets();results.replaceChildren();
  restoreDetails();persist();onScope?.();returnOrigin.hidden=true;
  notice.textContent=preview.targets.length?'已核对源版本与目标版本，请勾选本次范围。':'没有使用源版本的实例，请重新选择源版本。';
 }
 function renderTargets(){
  targets.replaceChildren();
  summary.textContent=`${new Set(preview.targets.map(t=>t.pageId)).size} 个页面 · ${preview.targets.length} 个实例；本次只同步明确勾选项。`;
  for(const item of preview.targets){const check=el('input',null,`sync-select-${item.instanceId}`);check.type='checkbox';check.checked=selection.has(item.instanceId);check.onchange=()=>{if(check.checked)selection.add(item.instanceId);else selection.delete(item.instanceId);operation=null;persist();updateDisabled();};const label=field(`${item.pageName} · ${item.instanceName} · 第 ${item.layerNumber} 层`,check),details=el('details'),caption=el('summary','实例详情');details.dataset.disclosureKey='sync-target:'+item.instanceId;details.append(caption,el('p',`页面 ${item.pageId}；实例 ${item.instanceId}；冻结版本前提 ${item.targetVersion}`));targets.append(label,details);}
 }
 async function applyScope(key){
  if(!preview||!selection.size)throw new Error('请先预览并勾选实例');
  if(!operation){
   const current=await api(base());if(!own(key))return;acceptProject(current);
   const changed=preview.targets.filter(t=>selection.has(t.instanceId)).filter(t=>{
    const instance=current.pages.find(p=>p.id===t.pageId)?.instances.find(i=>i.id===t.instanceId);
    return !instance||instance.versionId!==preview.source.id||String(current.targetVersions?.[t.instanceId]??0)!==t.targetVersion.split(':')[0];
   });
   if(changed.length){invalidate();notice.textContent=`所选对象已变化：${changed.map(t=>`${t.pageName} · ${t.instanceName} · 第 ${t.layerNumber} 层`).join('；')}。请重新预览并核对范围。`;focusAfter=previewButton;return;}
  }
  const url=base();operation??={operationId:crypto.randomUUID(),previewId:preview.id,targets:preview.targets.filter(t=>selection.has(t.instanceId)).map(({pageId,instanceId})=>({pageId,instanceId}))};persist();
  const applied=await api(`${url}/apply-version-sync`,operation);if(!own(key))return;
  acceptProject(applied.project);renderResult(applied.result);notice.textContent=counts(applied.result);applyButton.disabled=true;selection.clear();for(const n of targets.querySelectorAll('input'))n.checked=false;persist();focusAfter=previewButton;
 }
 function counts(result){const count=status=>result.items.filter(i=>i.status===status).length;return `同步结果：成功 ${count('success')} · 冲突 ${count('conflict')} · 失败 ${count('failed')}`;}
 function locate(pageId,instanceId,versionId){if(!origin){origin={pageId:getPage().id,instanceId:getSelection()?.id};onScope?.();persist();}return onLocate(pageId,instanceId,versionId);}
 function renderResult(result){return preserveDetails(results,projectId+':'+result.operationId,()=>renderResultContent(result));}
 function renderResultContent(result){
  results.replaceChildren();results.append(el('p',counts(result)));
  for(const item of result.items){const row=el('article'),status={success:'成功',conflict:'冲突',failed:'失败'}[item.status];row.append(el('p',`${item.pageName} · ${item.instanceName} · 第 ${item.layerNumber} 层：${status}；${humanMessage(item.message)}`));
   const details=el('details'),caption=el('summary','结果详情');details.dataset.disclosureKey='sync-result:'+item.instanceId;details.append(caption,el('p',`页面 ${item.pageId}；实例 ${item.instanceId}；源版本 ${result.sourceVersionId}；目标版本 ${result.targetVersionId}；${item.message}`));row.append(details);
   row.append(button('查看对象',`sync-locate-${item.instanceId}`,()=>locate(item.pageId,item.instanceId)));
   if(item.status==='success')row.append(button('查看同步前版本',`sync-version-${item.instanceId}`,()=>locate(item.pageId,item.instanceId,result.sourceVersionId)));
   results.append(row);
  }
 }
 function open(){
  session++;projectId=getProject().id;busy=null;focusAfter=null;root.hidden=false;
  let saved;try{saved=JSON.parse(localStorage.getItem(storageKey()));}catch{}
  component.replaceChildren();
  for(const c of getProject().components.filter(c=>getProject().versions.filter(v=>v.componentId===c.id&&v.generation).length>1)){
   const option=el('option',c.name);option.value=c.id;component.append(option);
  }
  const hasComponent=id=>[...component.children].some(n=>n.value===id);
  component.value=hasComponent(saved?.componentId)?saved.componentId:hasComponent(getSelection()?.componentId)?getSelection().componentId:component.children[0]?.value??'';
  renderVersions();origin=saved?.origin??null;
  if(saved?.componentId===component.value&&[source,target].every((select,index)=>[...select.children].some(n=>n.value===saved[index?'targetVersionId':'sourceVersionId']))){
   source.value=saved.sourceVersionId;target.value=saved.targetVersionId;
   preview=getProject().versionSync?.previews.find(p=>p.id===saved.preview?.id)??saved.preview??null;
   selection=new Set(preview?(saved.selection??[]).filter(id=>preview.targets.some(t=>t.instanceId===id)):[]);
   operation=preview&&saved.operation?.previewId===preview.id?saved.operation:null;
   renderPictures();if(preview)renderTargets();
  }
  returnOrigin.hidden=!origin||origin.pageId===getPage().id;
  const last=getProject().versionSync?.operations.findLast(o=>o.result.componentId===component.value&&o.result.sourceVersionId===source.value&&o.result.targetVersionId===target.value)?.result;
  if(last)renderResult(last);
  if(!component.value){notice.textContent='当前尚无同一组件的两个合格版本。完成局部制作后可在此同步。';previewButton.disabled=true;}
  else updateDisabled();
  persist();
 }
 return {open,close(){persist();session++;busy=null;focusAfter=null;}};
}
