import {initScopedReferences} from './scoped-references.js';
import {preserveDetails} from './disclosure-state.js';

export function initAssetsManagement({root,api,getProject,getPage,updateProject,onBack,onPurge,onBatchDelete,canEdit,notice}){
 const $=selector=>root.querySelector(selector),el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const input=(id,value='',type='text')=>{const n=el('input',null,id);n.type=type;n.value=value;return n;};
 const area=(id,value='')=>{const n=el('textarea',null,id);n.value=value;return n;};
 const field=(label,node)=>{const n=el('label',label);n.append(node);return n;};
 const options=(id,values)=>{const n=el('select',null,id);for(const [value,label]of values){const o=el('option',label);o.value=value;n.append(o);}n.value=values[0]?.[0]??'';return n;};
 const button=(id,label,action)=>{const n=el('button',label,id);n.type='button';if(id.startsWith('purge-'))n.className='danger';n.onclick=action;return n;};
 const status=el('p','选择材料，或导入独立 PNG 与参考图。','assets-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const references=el('section',null,'assets-references'),list=el('div'),usageRoot=el('section');list.className='reference-grid';
 const role=options('assets-reference-role',[['structure','结构或布局参考'],['style','风格或局部组件参考']]),upload=input('assets-reference-upload','','file');upload.accept='image/png,.png';
 const save=button('assets-reference-save','保存当前页面的参考用途',()=>guard(async target=>{
  const p=await api(target.base+'/reference-usage',{pageId:target.pageId,revision:getProject().revision,...usage.value()});if(!current(target))return;
  updateProject(p,false);usageKey=null;render();message('参考用途、范围与主要关系已保存；创作和分析可选用同一材料。');
 }));
 references.append(el('h2','参考图'),el('p','当前界面原图在主工作区选择。参考图仅作为结构、风格或局部组件的依据；组件审核状态独立记录。'),field('导入参考类别',role),field('参考 PNG（25 MB 以内）',upload),list,usageRoot,save,status);
 const library=root.querySelector('.component-library');library.before(references);
 let epoch=0,projectId,pageId,busy=false,usageKey=null,deletion=null;
 const drafts=new Map(),reuseDrafts=new Map(),base=()=>`/api/projects/${getProject().id}`,currentPage=()=>getPage();
 const target=()=>({epoch,projectId:getProject().id,pageId:getPage().id,base:base()});
 const current=t=>t.epoch===epoch&&t.projectId===getProject()?.id&&t.pageId===getPage()?.id;
 function message(text,error=false){status.textContent=text;status.setAttribute('role',error?'alert':'status');}
 async function guard(action){if(busy)return;const own=target();busy=true;try{canEdit?.();await action(own);}catch(error){if(current(own))message(error.message,true);}finally{busy=false;}}
 const usage=initScopedReferences({root:usageRoot,el,input,area,options,field,button,getProject,base,onChange(){if(projectId)drafts.set(`${projectId}:${pageId}`,usage.value());},idPrefix:'assets',selectionOnly:true});
 const confirmation=el('section',null,'assets-reference-confirm'),summary=el('p');confirmation.hidden=true;
 confirmation.append(summary,button('assets-reference-confirm-delete','确认删除参考图',()=>guard(async own=>{
  if(!deletion||deletion.projectId!==own.projectId||deletion.pageId!==own.pageId)throw new Error('目标已变化，请重新选择参考图');
  const p=await api(own.base+'/reference-presence',{referenceId:deletion.id,deleted:true,revision:deletion.revision,operationId:deletion.operationId});if(!current(own))return;
  updateProject(p,false);deletion=null;confirmation.hidden=true;render();message('参考图已移入已删除列表，原图及历史任务保留。');
 })),button('assets-reference-cancel-delete','取消',()=>{deletion=null;confirmation.hidden=true;}));references.append(confirmation);
 async function readPng(file){
  if(!/\.png$/i.test(file.name)||file.size>25*1024*1024)throw new Error('请选择 25 MB 以内的完整 PNG 图片');
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(new Error('图片读取失败，请重新选择'));reader.readAsDataURL(file);});
 }
 upload.onchange=()=>{const file=upload.files?.[0],selectedRole=role.value;upload.value='';if(!file)return;return guard(async own=>{
  const png=await readPng(file);if(!current(own))return;const p=await api(own.base+'/references',{name:file.name,role:selectedRole,png});if(!current(own))return;
  updateProject(p,false);render();message('参考图已保存；选择用途后保存当前页面的参考关系。');
 });};
 $('#import-file').onchange=event=>{const control=event?.target??$('#import-file'),file=control.files?.[0];control.value='';if(!file)return;return guard(async own=>{
  const artwork=$('#image-kind').value==='artwork',artworkText=$('#artwork-text').value;
  if(artwork&&!artworkText.trim())throw new Error('请先填写艺术字图片承载的文字，再选择图片。');
  const png=await readPng(file);if(!current(own))return;
  const p=await api(own.base+'/import',{pageId:own.pageId,name:file.name.replace(/\.png$/i,''),png,...(artwork?{artworkText}:{})});if(!current(own))return;
  updateProject(p,true,p.pages.find(p=>p.id===own.pageId).instances.at(-1)?.id);render();message(`已导入 ${file.name}，保留原始像素和文字归属。请保存工程。`);notice?.(`已导入 ${file.name}，原图保持不变。请保存工程。`,'success');
 });};
 $('#image-kind').onchange=()=>{$('#artwork-label').hidden=$('#image-kind').value!=='artwork';};
 function renderReferences(){
  list.replaceChildren();const p=getProject(),refs=p.referencePlanning?.references??[],trash=el('details'),deleted=refs.filter(r=>r.deletedAt);trash.append(el('summary','已删除参考图 · '+deleted.length));
  if(!refs.length)list.append(el('p','尚未导入参考图。'));
  for(const ref of refs){const card=el('article'),link=el('a'),image=el('img'),caption=el('p');link.href=base()+'/references/'+ref.id;link.target='_blank';link.rel='noopener';link.title='查看原图';image.src=link.href;image.alt=ref.name;link.append(image);caption.textContent=`${ref.name} · ${ref.width} × ${ref.height} · ${ref.source?.kind==='page-source'?'界面原图 · 页面 '+ref.source.pageId:ref.role==='structure'?'结构参考':'风格参考'} · SHA-256 ${ref.sha256}`;image.onerror=()=>{caption.textContent=`${ref.name} · 原始参考图不可用，请核对工程原文件或重新导入。`;};card.append(link,caption);
   if(ref.deletedAt){card.append(button('restore-reference-'+ref.id,'恢复参考图',()=>guard(async own=>{const next=await api(own.base+'/reference-presence',{referenceId:ref.id,deleted:false,revision:getProject().revision,operationId:crypto.randomUUID()});if(current(own)){updateProject(next,false);render();message('参考图已恢复。');}})),button('purge-reference-'+ref.id,'永久删除',()=>onPurge('reference',ref.id,()=>render())));trash.append(card);}
   else{card.append(button('delete-reference-'+ref.id,'删除参考图',()=>{const own=target();deletion={...own,id:ref.id,revision:getProject().revision,operationId:crypto.randomUUID()};summary.textContent='删除参考图“'+ref.name+'”？仅移出材料列表，原始文件和历史任务保留，可恢复。';confirmation.hidden=false;}));list.append(card);}
  }
  if(deleted.length)list.append(trash);
  const key=`${p.id}:${getPage().id}`;if(usageKey!==key){projectId=p.id;pageId=getPage().id;usageKey=key;usage.load(drafts.get(key)??p.referencePlanning?.pageReferenceUsages?.[pageId]??{});}else usage.render();
 }
function renderLibrary(){return preserveDetails($('#component-library'),getProject().id,renderLibraryContent);}
function renderLibraryContent(){
  let project=getProject();
  const list=$('#component-library');list.replaceChildren();
  $('#batch-delete-components').disabled=!project.versions.some(v=>!project.libraryTrash?.includes(v.id));
  if(!project.versions.length){list.textContent='还没有图片组件。导入 PNG 或完成组件制作后，素材版本会显示在这里。';return;}
  const deletedIds=new Set(project.libraryTrash??[]),trash=document.createElement('details'),trashTitle=document.createElement('summary');
  trash.id='library-trash';trashTitle.textContent=`已删除组件 · ${project.versions.filter(v=>deletedIds.has(v.id)).length}`;trash.append(trashTitle);
  const batchPurge=document.createElement('button');batchPurge.id='batch-purge-components';batchPurge.textContent='批量永久删除组件';batchPurge.className='danger';batchPurge.onclick=()=>guard(async()=>{await onBatchDelete('version','purge');});trash.append(batchPurge);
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
      let operation=null;place.onclick=()=>guard(async own=>{const body={operationId:operation??=crypto.randomUUID(),pageId:own.pageId,componentId:version.componentId,versionId:version.id,usage:usage.value,assessment:assessment.value};reuseDrafts.set(key,assessment.value);const before=new Set(currentPage().instances.map(n=>n.id));project=await api(`${own.base}/place-version`,body);if(!current(own))return;const instance=project.pages.find(p=>p.id===body.pageId).instances.find(n=>!before.has(n.id));updateProject(project,false,instance?.id);render();notice('已复用所选原版，创建独立实例并保存；可直接调整布局，普通文案独立编辑。','success');});item.append(place);details.append(usageField,field);
    }
    if(!version.generation&&!deleted){let operation;const place=button('place-imported-version-'+version.id,'放置导入素材',()=>guard(async own=>{
     const before=new Set(getPage().instances.map(i=>i.id)),p=await api(own.base+'/place-imported-version',{pageId:own.pageId,componentId:version.componentId,versionId:version.id,operationId:operation??=crypto.randomUUID()});if(!current(own))return;
     const instance=p.pages.find(p=>p.id===own.pageId).instances.find(i=>!before.has(i.id));updateProject(p,false,instance?.id);render();message('已放置导入素材并保存，创建独立实例；素材保持原有审核状态。');
    }));item.append(place);}
    const remove=document.createElement('button');remove.id=`${deleted?'restore':'delete'}-library-${version.id}`;remove.textContent=deleted?'恢复到组件库':'从组件库删除';
    remove.onclick=()=>guard(async own=>{project=await api(`${own.base}/library`,{versionId:version.id,deleted:!deleted});if(!current(own))return;updateProject(project,true);render();notice(deleted?'已恢复到组件库，可撤销或保存工程。':`已移入“已删除组件”；${uses.length}处页面使用保持，原素材与历史保留，可撤销或保存。`,'success');});
    if(deleted){const purge=document.createElement('button');purge.id='purge-library-'+version.id;purge.textContent='永久删除';purge.className='danger';purge.onclick=()=>guard(()=>onPurge('version',version.id));item.append(purge);}
    item.append(remove,details);(deleted?trash:list).append(item);
  }
  if(project.versions.some(v=>deletedIds.has(v.id)))list.append(trash);
}
 function render(){renderReferences();renderLibrary();}
 $('#assets-back').onclick=()=>onBack();
 return {open(){epoch++;usageKey=null;render();},close(){epoch++;deletion=null;confirmation.hidden=true;},render,referenceList:list,versionList:$('#component-library')};
}
