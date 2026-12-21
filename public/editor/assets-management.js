import {initScopedReferences,readEditorPng} from './scoped-references.js';
import {preserveDetails} from './disclosure-state.js';
import {componentLibraryVersions} from './page-state.js';
import {downloadSelection} from './export-panel.js';

export function initAssetsManagement({root,api,getProject,getPage,updateProject,onBack,onImportSource,onBatchDelete,canEdit,notice}){
 const $=selector=>root.querySelector(selector),el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const input=(id,value='',type='text')=>{const n=el('input',null,id);n.type=type;n.value=value;return n;};
 const area=(id,value='')=>{const n=el('textarea',null,id);n.value=value;return n;};
 const field=(label,node)=>{const n=el('label',label);n.append(node);return n;};
 const options=(id,values)=>{const n=el('select',null,id);for(const [value,label]of values){const o=el('option',label);o.value=value;n.append(o);}n.value=values[0]?.[0]??'';return n;};
 const button=(id,label,action)=>{const n=el('button',label,id);n.type='button';if(id.startsWith('batch-purge-'))n.className='danger';n.onclick=action;return n;};
 const status=el('p','选择材料，或导入独立 PNG 与参考图。','assets-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const references=el('section',null,'assets-references'),list=el('div'),usageRoot=el('section');list.className='reference-grid';
 const role=options('assets-reference-role',[['structure','结构或布局参考'],['style','风格或局部组件参考']]),upload=input('assets-reference-upload','','file');upload.accept='image/png,.png';
 const save=button('assets-reference-save','保存当前页面的参考用途',()=>guard(async target=>{
  const p=await api(target.base+'/reference-usage',{pageId:target.pageId,revision:getProject().revision,...usage.value()});if(!current(target))return;
  updateProject(p,false);usageKey=null;render();message('参考用途、范围与主要关系已保存；创作和分析可选用同一材料。');
 }));
 references.append(el('h2','参考图'),el('p','当前界面原图在主工作区选择。参考图仅作为结构、风格或局部组件的依据；组件审核状态独立记录。'),field('导入参考类别',role),field('参考 PNG（25 MB 以内）',upload),button('batch-delete-references','删除参考图',()=>guard(()=>onBatchDelete('reference','delete'))),list,usageRoot,save,status);
 const library=root.querySelector('.component-library');library.before(references);
 const trashRoot=el('details',null,'assets-trash');root.append(trashRoot);
 let epoch=0,projectId,pageId,busy=false,usageKey=null;
 const drafts=new Map(),reuseDrafts=new Map(),base=()=>`/api/projects/${getProject().id}`,currentPage=()=>getPage();
 const target=()=>({epoch,projectId:getProject().id,pageId:getPage().id,base:base()});
 const current=t=>t.epoch===epoch&&t.projectId===getProject()?.id&&t.pageId===getPage()?.id;
 function message(text,error=false){status.textContent=text;status.setAttribute('role',error?'alert':'status');}
 async function guard(action){if(busy)return;const own=target();busy=true;try{canEdit?.();await action(own);}catch(error){if(current(own))message(error.message,true);}finally{busy=false;}}
 const usage=initScopedReferences({root:usageRoot,el,input,area,options,field,button,getProject,base,onChange(){if(projectId)drafts.set(`${projectId}:${pageId}`,usage.value());},onDelete:(kind,id)=>guard(()=>onBatchDelete(kind,'delete',[id])),idPrefix:'assets'});
 upload.onchange=()=>{const file=upload.files?.[0],selectedRole=role.value;upload.value='';if(!file)return;return guard(async own=>{
  const png=await readEditorPng(file);if(!current(own))return;const p=await api(own.base+'/references',{name:file.name,role:selectedRole,png});if(!current(own))return;
  updateProject(p,false);render();message('参考图已保存；选择用途后保存当前页面的参考关系。');
 });};
 $('#import-file').onchange=event=>{const control=event?.target??$('#import-file'),file=control.files?.[0];control.value='';if(!file)return;return guard(async own=>{
  const artwork=$('#image-kind').value==='artwork',artworkText=$('#artwork-text').value;
  if(artwork&&!artworkText.trim())throw new Error('请先填写艺术字图片承载的文字，再选择图片。');
  const png=await readEditorPng(file);if(!current(own))return;
  const p=await api(own.base+'/import',{pageId:own.pageId,name:file.name.replace(/\.png$/i,''),png,...(artwork?{artworkText}:{})});if(!current(own))return;
  updateProject(p,true,p.pages.find(p=>p.id===own.pageId).instances.at(-1)?.id);render();message(`已导入 ${file.name}，保留原始像素和文字归属。请保存工程。`);notice?.(`已导入 ${file.name}，原图保持不变。请保存工程。`,'success');
 });};
 $('#image-kind').onchange=()=>{$('#artwork-label').hidden=$('#image-kind').value!=='artwork';};
 function renderReferences(){
  list.replaceChildren();const p=getProject(),refs=p.referencePlanning?.references??[],trash=el('div',null,'deleted-reference-list'),deleted=refs.filter(r=>r.deletedAt);trash.className='reference-grid';
  if(!refs.length)list.append(el('p','尚未导入参考图。'));
  for(const ref of refs){const card=el('article',null,'reference-'+ref.id),link=el('a'),image=el('img'),caption=el('p');link.href=base()+'/references/'+ref.id;link.target='_blank';link.rel='noopener';link.title='查看原图';image.src=link.href;image.alt=ref.name;link.append(image);caption.textContent=`${ref.name} · ${ref.width} × ${ref.height} · ${ref.source?.kind==='page-source'?'界面原图 · '+(p.pages.find(page=>page.id===ref.source.pageId)?.name??'来源页面'):ref.role==='structure'?'结构参考':'风格参考'} · ${ref.deletedAt?'已删除':'可用'}`;image.onerror=()=>{caption.textContent=`${ref.name} · 原始参考图不可用，请核对工程原文件或重新导入。`;};const origin=el('details');origin.dataset.disclosureKey='reference:'+ref.id;origin.append(el('summary','高级：原始材料来源'),el('p',`${ref.source?.pageId?'页面 '+ref.source.pageId+' · ':''}参考图 ${ref.id} · SHA-256 ${ref.sha256}`));card.append(link,caption,origin);
   const batch=ref.source?.batchId&&p.imageImport?.batches.find(entry=>entry.id===ref.source.batchId);
   const imported=batch?.items.find(item=>item.referenceId===ref.id);
   if(imported){
    const page=p.pages.find(page=>page.id===imported.pageId);
    caption.textContent+=` · 界面原图 · ${page?.name??'原界面已移除'}${imported.businessState?' · '+imported.businessState:''}`;
    origin.append(el('p',imported.source.localPath??imported.source.relativePath));
    const source=el('a','打开原始文件');
    source.href=base()+'/image-import-source/'+batch.id+'?itemId='+encodeURIComponent(imported.id);source.target='_blank';source.rel='noopener';
    card.append(source);
    if(batch.input?.canvasIntake&&onImportSource)card.append(button('assets-source-'+ref.id,batch.input.canvasIntake.source.kind==='folder'?'核对素材目录':'查看导入记录',()=>onImportSource(batch.operationId)));
   }
   (ref.deletedAt?trash:list).append(card);
  }
  if(deleted.length){trashRoot.append(el('h3','参考图'),button('batch-restore-references','恢复参考图',()=>guard(()=>onBatchDelete('reference','restore'))),button('batch-purge-references','永久删除参考图',()=>guard(()=>onBatchDelete('reference','purge'))),trash);}
  const key=`${p.id}:${getPage().id}`;if(usageKey!==key){projectId=p.id;pageId=getPage().id;usageKey=key;usage.load(drafts.get(key)??p.referencePlanning?.pageReferenceUsages?.[pageId]??{});}else usage.render();
 }
 function colorVariants(componentId,versions){
  const key='color-variants-'+componentId,section=el('details',null,key);
  const targets=input(key+'-targets'),source=input(key+'-source');
  targets.placeholder='#D44952 #37A565 #9753C6';source.placeholder='自动识别';
  const status=el('p','将自动选择本工程同风格的合格母版。仅调整配色，保留结构与材质。',key+'-status');
  status.setAttribute('role','status');
  const create=button(key+'-create','本机派生并保存',()=>guard(async own=>{
   const colors=targets.value.trim().split(/[，,\s]+/).filter(Boolean);
   if(!colors.length){status.textContent='请先输入目标颜色。';return;}
   const items=colors.map(target=>({componentId,target,difference:'color',sourceColor:source.value.trim()||undefined}));
   const expectedRevision=getProject().revision;
   create.disabled=true;status.textContent='正在提取蒙版并生成预览…';
   try{
    const result=await api(own.base+'/color-variants',{pageId:own.pageId,items,expectedRevision});
    if(!current(own))return;
    if(result.project.revision!==expectedRevision){updateProject(result.project,false);render();}
    const feedback=$('#'+key+'-status'),issues=[];
    const ready=result.results.filter(({status})=>status==='ready');
    result.results.forEach(({reason},i)=>{if(reason)issues.push(colors[i]+' · '+reason);});
    feedback.textContent=['配色就绪 '+ready.length+' 项，新增生图 0 次。',...issues].join(' ');
    $('#'+key+'-targets').value=targets.value;
    $('#'+key+'-source').value=source.value;
    feedback.scrollIntoView({block:'nearest'});
   }catch(error){status.textContent=error.message;}
   finally{create.disabled=false;}
  }));
  section.append(el('summary','颜色变体',key+'-toggle'),field('目标色（#RRGGBB，多个用空格隔开）',targets),
   field('参与改色的原色（可选）',source),create,status);
  const project=getProject(),tracks=Object.entries(project.colorVariantTracks??{}),groups=new Map();
  const ids=new Set(tracks.flatMap(([,track])=>track.versionIds));
  const version=id=>versions.find(v=>v.id===id);
  const number=id=>project.versions.filter(v=>v.componentId===componentId).findIndex(v=>v.id===id)+1;
  function open(v,trackId){
   return guard(async own=>{
    const {openColorEditor}=await import('./color-editor.js');
    if(!current(own))return;
    openColorEditor({version:v,trackId,versions,componentId,base:own.base,api,el,field,input,button,options,
     pageId:own.pageId,expectedRevision:project.revision,canEdit,
     onSave(saved){
      if(!current(own))return;
      updateProject(saved,false);render();
      $('#'+key+'-status').textContent='已保存配色，原有实例保持原版本。新增生图 0 次。';
     }});
   });
  }
  section.append(button(key+'-manual','手动选源与修正',()=>open()));
  for(const v of versions){
   if(v.origin==='recolor'&&!ids.has(v.id))tracks.push([v.id,{versionIds:[v.id],currentVersionId:v.id}]);
  }
  for(const [trackId,track] of tracks){
   const v=version(track.currentVersionId)??track.versionIds.map(version).find(Boolean);
   if(!v)continue;
   const parent=track.detached?trackId:v.parentVersionId;
   if(!groups.has(parent))groups.set(parent,[]);
   groups.get(parent).push({v,track,trackId});
  }
  function thumbnail(v,caption){
   if(!v)return el('span','母版待恢复');
   const link=el('a'),image=el('img');
   link.href=base()+'/assets/'+v.id;link.target='_blank';link.rel='noopener';
   image.src=link.href;image.alt=caption;link.append(image,el('span',caption));return link;
  }
  for(const [parent,entries] of groups){
   const gallery=el('div');gallery.className='color-variant-previews';
   if(entries[0].track.detached)gallery.append(el('span','已拆组 · 独立配色'));
   else gallery.append(thumbnail(version(parent),'母版 · 版本 '+number(parent)));
   for(const {v,track,trackId} of entries){
    const change=(action,versionId)=>guard(async own=>{
     try{
      const result=await api(own.base+'/color-variants',{action,componentId,trackId,versionId,pageId:own.pageId,expectedRevision:project.revision});
      if(!current(own))return;
      updateProject(result.project,false);render();
      $('#'+key+'-status').textContent=(action==='restore'?'已恢复配色版本 '+number(versionId):action==='detach'?'已拆组独立处理':'已并回母版组')+'，已绑定实例保持不变。';
     }catch(error){status.textContent=error.message;}
    });
    const card=el('div'),action=track.detached?'attach':'detach';
    card.append(thumbnail(v,'版本 '+number(v.id)+' · '+v.recipe.regions.map(r=>r.target).join(' / ')),
     button('color-edit-'+trackId,'修正配色',()=>open(v,trackId)),
     button('color-'+action+'-'+trackId,track.detached?'并回母版组':'拆组',()=>change(action,v.id)));
    for(const id of track.versionIds){
     if(id!==v.id&&version(id))card.append(button('color-restore-'+id,'恢复版本 '+number(id),()=>change('restore',id)));
    }
    gallery.append(card);
   }
   section.append(gallery);
  }
  return section;
 }
function renderLibrary(){return preserveDetails($('#component-library'),getProject().id,renderLibraryContent);}
function renderLibraryContent(){
  let project=getProject();
  const list=$('#component-library');list.replaceChildren();
  const deletedIds=new Set(project.libraryTrash??[]),trash=document.createElement('div');
  const components=componentLibraryVersions(project),activeVersions=components.filter(v=>!deletedIds.has(v.id));
  const deletedVersions=project.versions.filter(v=>deletedIds.has(v.id));
  $('#batch-delete-components').disabled=!activeVersions.length;
  if(!activeVersions.length&&!deletedVersions.length){list.textContent='还没有图片组件。导入 PNG 或完成组件制作后，素材版本会显示在这里。';return;}
  trash.id='library-trash';trash.append(el('h3','组件版本'),button('batch-restore-components','恢复组件',()=>guard(()=>onBatchDelete('version','restore'))));
  const batchPurge=document.createElement('button');batchPurge.id='batch-purge-components';batchPurge.textContent='永久删除组件';batchPurge.className='danger';batchPurge.onclick=()=>guard(async()=>{await onBatchDelete('version','purge');});trash.append(batchPurge);
  const help=document.createElement('p');help.textContent='移入已删除素材后可恢复；也可点红色“永久删除”清理具体版本与原PNG，仍在使用的素材会列出引用。';trash.append(help);
  if(!activeVersions.length){const empty=document.createElement('p');empty.textContent='组件库暂无图片，可展开“已删除素材”恢复。';list.append(empty);}
  const editableComponents=new Set();
  const selected=new Set(),originals=input('library-export-originals','','checkbox');
  const feedback=el('p','导出勾选版本和当前页对应实例。未装配版本按原尺寸交付。','library-export-status');
  feedback.setAttribute('role','status');
  const download=button('library-export','下载选件包 ZIP',()=>guard(async own=>{
   const active=()=>current(own)&&project.id===getProject().id&&project.revision===getProject().revision;
   download.disabled=true;
   try{
    await downloadSelection(own.base+'/export-selection',{pageId:own.pageId,revision:project.revision,versionIds:[...selected],includeOriginals:originals.checked},active);
    if(active())feedback.textContent='已下载选件包，内含图片、布局、程序实现说明和文件清单。';
   }catch(error){if(current(own))feedback.textContent=error.message;}
   finally{download.disabled=!selected.size;}
  }));
  download.disabled=true;
  if(activeVersions.length)list.append(field('附带高清原件',originals),download,feedback);
  for(const version of [...activeVersions,...deletedVersions]){
    const deleted=deletedIds.has(version.id);
    const item=document.createElement('article'),card=document.createElement('a'),img=document.createElement('img'),label=document.createElement('span');
    item.id='library-version-'+version.id;card.className='library-version';card.href=`${base()}/assets/${version.id}`;card.target='_blank';card.rel='noopener';
    const component=project.components.find(c=>c.id===version.componentId);
    img.src=card.href;img.alt=component?.displayName??component?.name??'图片组件';
    img.onerror=()=>{label.textContent=`${img.alt} · 原始素材暂不可用`;};
    const number=project.versions.filter(v=>v.componentId===version.componentId).findIndex(v=>v.id===version.id)+1;
    label.textContent=`${img.alt} · 版本 ${number} · ${version.width} × ${version.height} · ${deleted?'已删除':'组件库'}`;card.title='查看原图';card.append(img,label);item.append(card);
    if(!deleted){
     const check=input('library-select-'+version.id,'','checkbox');
     check.onchange=()=>{
      if(check.checked)selected.add(version.id);else selected.delete(version.id);
      download.disabled=!selected.size;
      download.textContent='下载选件包 ZIP（'+selected.size+'）';
     };
     item.append(field('选取 '+img.alt+' · 版本 '+number,check));
    }
    if(!deleted&&component&&!editableComponents.has(component.id)){
     editableComponents.add(component.id);
     const name=input('library-display-name-'+component.id,img.alt);
     name.maxLength=120;
     const saveName=button('library-save-name-'+component.id,'保存显示名',()=>guard(async own=>{
      const p=await api(own.base+'/library',{action:'rename',componentId:component.id,displayName:name.value});
      if(!current(own))return;
      updateProject(p,false);render();message('已保存组件显示名。');
      $('#library-save-name-'+component.id)?.focus();
     }));
     item.append(field('组件显示名',name),saveName);
     const versions=activeVersions.filter(v=>v.componentId===component.id);
     if(versions.some(v=>v.generation||v.canvasDelivery||v.preferredVersion||v.origin==='recolor'))
      item.append(colorVariants(component.id,versions));
    }
    const task=project.componentGeneration?.tasks.find(t=>t.id===version.generation?.taskId),source=document.createElement('p'),uses=project.pages.flatMap(p=>p.instances).filter(i=>i.versionId===version.id),reused=uses.filter(i=>['reuse','state-variant'].includes(i.reuse?.usage)||i.reuse?.kind==='qualified-version'&&i.reuse.usage===undefined).length,variants=uses.filter(i=>i.reuse?.usage==='state-variant').length;
    const delivery=version.canvasDelivery,variant=version.origin==='recolor';
    source.className='library-usage';source.textContent=(variant?'本机配色 · 待审核':delivery?'已采用合格 PNG':task?.row?version.generation.productionMethod==='raw_reuse'?'已有合格版本':task.instance?'修订合格版本':'新增制作合格版本':'导入原图 · 待审核')+` · 使用 ${uses.length} 处 · 复用 ${reused} 处${variants?` · 已有状态变体 ${variants} 处`:''}`;
    for(const page of project.pages){
     const count=page.instances.filter(layer=>layer.versionId===version.id).length;
     if(count)source.textContent+=` · ${page.name}${page.businessState?'（'+page.businessState+'）':''} ${count} 处`;
    }
    item.append(source);
    const details=document.createElement('details'),summary=document.createElement('summary'),identity=document.createElement('p'),specification=document.createElement('p');summary.textContent='版本来源与高级复用';identity.textContent=`组件 ${version.componentId}；具体版本 ${version.id}；状态与固定内容以来源规格为准。`;specification.className='library-source';
    const basis=delivery??task;
    specification.textContent=variant?'母版 '+version.parentVersionId+' · '+version.recipe.regions.map(r=>r.target).join(' / ')+' · '+version.recipe.algorithmVersion+' · '+version.recipe.colorSpace+' / '+version.recipe.gamut:basis?.row?`来源：${basis.row.name}；页面 ${basis.pageId}；${basis.row.description}`:'原始导入图片，尚无组件制作合格审核';details.dataset.disclosureKey='library-version:'+version.id;details.append(summary,identity,specification);
    if(task?.row&&!deleted){
      const usageField=document.createElement('label'),usage=document.createElement('select');usageField.textContent='版本用途';usage.id=`reuse-usage-${version.id}`;for(const [value,text]of [['reuse','复用现有组件'],['state-variant','复用已有状态变体']]){const option=document.createElement('option');option.value=value;option.textContent=text;usage.append(option);}usageField.append(usage);const field=document.createElement('label'),assessment=document.createElement('textarea'),place=document.createElement('button');field.textContent='补充复用说明（可选）：造型、功能、固定内容、颜色、材质和状态';assessment.id=`reuse-assessment-${version.id}`;assessment.maxLength=4000;assessment.rows=3;const key=`${project.id}:${currentPage().id}:${version.id}`,draft=reuseDrafts.get(key);usage.value=draft?.usage??'reuse';assessment.value=draft?.assessment??'';const cacheReuse=()=>reuseDrafts.set(key,{usage:usage.value,assessment:assessment.value});usage.onchange=assessment.oninput=cacheReuse;field.append(assessment);place.id=`place-version-${version.id}`;place.textContent='放入当前页面';
      let operation=null;place.onclick=()=>guard(async own=>{const body={operationId:operation??=crypto.randomUUID(),pageId:own.pageId,componentId:version.componentId,versionId:version.id,usage:usage.value,assessment:assessment.value};cacheReuse();const before=new Set(currentPage().instances.map(n=>n.id));project=await api(`${own.base}/place-version`,body);if(!current(own))return;const instance=project.pages.find(p=>p.id===body.pageId).instances.find(n=>!before.has(n.id));updateProject(project,false,instance?.id);render();notice('已复用所选原版，创建独立实例并保存；可直接调整布局，普通文案独立编辑。','success');});item.append(place);details.append(usageField,field);
    }
    if(!version.generation&&!deleted){let operation;const place=button('place-imported-version-'+version.id,variant?'放入当前页 · '+version.recipe.regions.map(r=>r.target).join(' / '):'放置导入素材',()=>guard(async own=>{
     const before=new Set(getPage().instances.map(i=>i.id)),p=await api(own.base+'/place-imported-version',{pageId:own.pageId,componentId:version.componentId,versionId:version.id,operationId:operation??=crypto.randomUUID()});if(!current(own))return;
     const instance=p.pages.find(p=>p.id===own.pageId).instances.find(i=>!before.has(i.id));updateProject(p,false,instance?.id);render();message(variant?'已将配色版本放入当前页并保存。':'已放置导入素材并保存，创建独立实例；素材保持原有审核状态。');
    }));item.append(place);}
    item.append(details);(deleted?trash:list).append(item);
  }
  if(deletedVersions.length)trashRoot.append(trash);
}
 function render(){return preserveDetails(root,getProject().id,()=>{
  const p=getProject(),visualCount=p.visualSourceTrash?.length??0,count=(p.libraryTrash??[]).length+(p.referencePlanning?.references??[]).filter(r=>r.deletedAt).length+visualCount;
  trashRoot.replaceChildren(el('summary','已删除素材 · '+count),el('p','恢复将保留原图与使用关系；永久删除须先核对全部引用及原文件，完成后无法撤销。'));trashRoot.hidden=!count;renderReferences();renderLibrary();
  if(visualCount)trashRoot.append(el('h3','生成版本 · '+visualCount),button('batch-restore-visual-sources','恢复生成版本',()=>guard(()=>onBatchDelete('visual','restore'))));
 });}
 $('#assets-back').onclick=()=>onBack();
 return {open(){epoch++;usageKey=null;render();},close(){usage.close();epoch++;},render,referenceList:list,versionList:$('#component-library')};
}
