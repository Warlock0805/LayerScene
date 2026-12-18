import {readEditorPng} from './scoped-references.js';
import {createImagePicker} from './image-picker.js';

export const globalStyleImage=(style,ref)=>`/api/global-styles/${style.id}/image?referenceId=${encodeURIComponent(ref.id)}&version=${style.number}`;
export function createStyleReferencePicker(id,onChange){
 const picker=createImagePicker({id,label:'直接使用风格参考图',placeholder:'按所选风格生图',onChange});
 return {...picker,show(style,choice,disabled=false){
  const references=style?.available?style.references:[];
  picker.root.hidden=!references.length&&!choice;
  picker.render(references.length?[{value:'',name:'按所选风格生图'},...references.map(ref=>({
   value:ref.id,name:ref.name,width:ref.width,height:ref.height,url:globalStyleImage(style,ref),
  }))]:[],choice?.referenceId??'',choice?'请重新选择参考图':'按所选风格生图');
  picker.disable(disabled);
 }};
}
const styleOrigin=style=>[style.source?.projectName,style.source?.pageName].filter(Boolean).join(' / ');

export function createGlobalStyleCatalog(api){
 const listeners=new Set();
 let current={styles:[],warnings:[]},reading;
 return {
  get styles(){return current.styles;},
  optionLabel(style){
   const sameName=current.styles.filter(entry=>entry.name===style.name);
   if(sameName.length===1)return style.name;
   const origin=styleOrigin(style),sameOrigin=sameName.filter(entry=>styleOrigin(entry)===origin);
   const label=origin?`${style.name}（${origin}）`:style.name;
   return sameOrigin.length>1?`${label} · 同名 ${sameOrigin.findIndex(entry=>entry.id===style.id)+1}`:label;
  },
  find:id=>current.styles.find(style=>style.id===id),
  choice:(id,projectId)=>current.styles.find(style=>style.id===id)??current.styles.find(style=>
   style.legacy?.projectId===projectId&&style.legacy.styleId===id),
  onChange:listener=>listeners.add(listener),
  async refresh({afterWrite=false}={}){
   if(afterWrite&&reading)await reading.catch(()=>{});
   reading??=api('/api/global-styles').then(result=>{
    const changed=JSON.stringify(result)!==JSON.stringify(current);
    current=result;
    if(changed)for(const listener of listeners)listener(current);
    return current;
   }).finally(()=>{reading=undefined;});
   return reading;
  }
 };
}

export function initGlobalStyleLibrary({root,api,catalog,trigger,canApply,apply}){
 const el=(tag,text,id)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(id)node.id='global-style-'+id;return node;};
 const field=(label,control)=>{const node=el('label',label);node.append(control);return node;};
 const button=(label,id,onClick)=>{const node=el('button',label,id);node.type='button';node.onclick=onClick;return node;};
 const heading=el('h2','全局风格库','title'),select=el('select',null,'select'),source=el('p',null,'source');
 const status=el('p',null,'status'),warnings=el('p',null,'warnings'),form=el('section'),referenceList=el('div',null,'references');
 status.setAttribute('role','status');referenceList.className='style-reference-images';
 const name=el('input',null,'name');name.maxLength=120;
 const fields=Object.fromEntries(Object.entries({palette:'配色',shape:'造型',material:'材质',effects:'效果（可选）'}).map(([key,label])=>{
  const control=el('textarea',null,key);control.maxLength=10000;control.rows=2;return [key,{label,control}];
 }));
 const upload=el('input',null,'upload');upload.type='file';upload.accept='image/png,.png';upload.multiple=true;
 const save=button('保存修改','save',saveChanges),remove=button('删除风格','delete',()=>{
  if(busy||!style)return;
  confirmation.hidden=false;confirmDelete.focus();
 });
 const confirmDelete=button('确认删除','confirm-delete',deleteStyle),confirmation=el('section',null,'confirmation');
 const keep=button('取消删除','keep',()=>{confirmation.hidden=true;remove.focus();});
 confirmation.className='card';confirmation.hidden=true;
 confirmation.append(el('p','删除后，所有工程的后续创作都无法再选择此风格。已提交任务继续使用提交时的风格版本，已有结果仍可查看。'),confirmDelete,keep);
 const closeButton=button('关闭','close',close),actions=el('div');actions.className='modal-actions';const use=button('应用到当前工程','apply-project',()=>beforeLeaving(()=>apply(style.id)));
 actions.append(use,remove,save,closeButton);
 form.append(source,field('风格名称',name),...Object.values(fields).map(({label,control})=>field(label,control)),
  el('h3','风格参考图'),referenceList,field('添加 PNG 参考图',upload),confirmation);
 const recheck=button('重新核对最新版','recheck',reviewLatest);
 recheck.hidden=true;
 const card=el('section');card.className='card modal-card';card.append(heading,field('已保存风格',select),warnings,form,status,recheck,actions);
 const unsaved=el('dialog',null,'unsaved'),resume=button('继续编辑','continue',resumeEditing);
 const discard=button('放弃修改','discard',()=>{const leave=pending;resumeEditing();leave?.();});
 unsaved.className='card modal-card';
 unsaved.setAttribute('aria-label','未保存的风格修改');
 unsaved.append(el('p','风格修改尚未保存。继续编辑可以保留当前输入，放弃修改将恢复库中版本。'),resume,discard);
 let pending;
 function resumeEditing(){
  pending=null;
  unsaved.close();
 }
 function beforeLeaving(leave){
  const changed=style&&!loading&&(name.value!==style.name||
   Object.entries(fields).some(([key,{control}])=>control.value!==(style.rules?.[key]??''))||
   cover?.id!==style.previewReferenceId||items.length!==style.references.length||
   items.some((item,index)=>item.id!==style.references[index].id));
  if(!changed)return leave();
  pending=leave;unsaved.showModal();resume.focus();
 }
 root.append(card,unsaved);root.setAttribute('aria-labelledby',heading.id);
 let style,items=[],cover,busy=false,loading=false,session=0;
 function updateButtons(){
  use.hidden=!canApply?.()||!style;use.disabled=busy||loading||!style?.available;
  save.hidden=remove.hidden=!style;
  save.disabled=remove.disabled=confirmDelete.disabled=busy||loading||!recheck.hidden;
  recheck.disabled=select.disabled=upload.disabled=busy||loading;
  keep.disabled=name.disabled=busy;
  for(const {control} of Object.values(fields))control.disabled=busy;
 }
 function chooseStyle(){
  style=catalog.find(select.value);form.hidden=!style;confirmation.hidden=recheck.hidden=true;
  if(style){
   name.value=style.name;
   for(const [key,{control}] of Object.entries(fields))control.value=style.rules?.[key]??'';
   const origin=styleOrigin(style);
   source.hidden=!origin;source.textContent=origin?'来源 · '+origin:'';
   items=(style.references??[]).map(ref=>({id:ref.id,name:ref.name,url:globalStyleImage(style,ref)}));
   cover=items.find(item=>item.id===style.previewReferenceId)??items[0];
  }else items=[];
  renderImages();updateButtons();
 }
 function renderImages(){
  referenceList.replaceChildren();
  for(const [index,item] of items.entries()){
   const row=el('article');row.className='saved-style-reference-card';
   const image=el('img');image.src=item.url;image.alt=item.name;image.loading='lazy';
   const original=el('a');original.href=item.url;original.target='_blank';original.rel='noopener';original.setAttribute('aria-label','预览 '+item.name);original.append(image);
   row.append(original,el('p',item.name),button(cover===item?'当前预览图':'设为预览图','cover-'+index,()=>{if(!busy){cover=item;renderImages();}}),
    button('移除','remove-ref-'+index,()=>{if(busy)return;items=items.filter(entry=>entry!==item);if(cover===item)cover=items[0];renderImages();}));
   referenceList.append(row);
  }
 }
 function renderList(warningList,preferred=select.value){
  select.replaceChildren();
  const blank=el('option','暂无已保存风格');blank.value='';
  if(!catalog.styles.length)select.append(blank);
  for(const entry of catalog.styles){
   const option=el('option',catalog.optionLabel(entry)+(entry.available?'':' · 参考图待恢复'));option.value=entry.id;select.append(option);
  }
  warnings.textContent=warningList.join('；');warnings.hidden=!warningList.length;
  select.value=catalog.find(preferred)?preferred:catalog.styles[0]?.id??'';
  chooseStyle();
 }
 const active=token=>!root.hidden&&token===session;
 async function action(fn){
  if(busy||loading)return;const token=session;
  busy=true;updateButtons();
  try{await fn(token);}catch(error){
   if(!active(token))return;
   status.textContent=error.message;
   if(error.errorCode==='GLOBAL_STYLE_UPLOAD_EXPIRED')for(const item of items)delete item.upload;
   if(error.errorCode==='GLOBAL_STYLE_VERSION_CHANGED'){
    confirmation.hidden=true;recheck.hidden=false;
    status.textContent+='当前草稿已保留。';
   }
  }
  finally{busy=false;if(active(token))updateButtons();}
 }
 function reviewLatest(){
  return action(async token=>{
   const list=await catalog.refresh({afterWrite:true});
   if(!active(token))return;
   const latest=catalog.find(style.id);
   if(!latest)throw new Error('此风格已被移除。当前草稿已保留，请核对后再选择其他条目。');
   const edits=[],conflicts=[];
   function retain(control,label,previous,current){
    if(control.value===previous)return;
    edits.push([control,control.value]);
    if(previous!==current&&control.value!==current)conflicts.push(label+'的库中内容为「'+current+'」');
   }
   retain(name,'名称',style.name,latest.name);
   for(const [key,{control,label}] of Object.entries(fields))retain(control,label,style.rules?.[key]??'',latest.rules?.[key]??'');
   const removed=style.references.filter(ref=>!items.some(item=>item.id===ref.id));
   const uploads=items.filter(item=>!item.id),chosen=cover?.id!==style.previewReferenceId?cover:null;
   renderList(list.warnings,latest.id);
   for(const [control,value] of edits)control.value=value;
   items=items.filter(item=>!removed.some(ref=>item.id===ref.id)).concat(uploads);
   if(chosen)cover=chosen.id?items.find(item=>item.id===chosen.id):chosen;
   if(!items.includes(cover))cover=items[0];
   renderImages();
   status.textContent=[...conflicts,'已将本次修改带入全局风格 v'+latest.number+'，请核对规则和参考图后保存。'].join('。');
  });
 }
 function saveChanges(){
  return action(async token=>{
   if(!style)return;
   const additions=items.filter(item=>!item.id);
   if(additions.length>1)for(const [index,item] of additions.entries()){
    if(item.upload?.digest===style.digest)continue;
    status.textContent=`正在上传参考图 ${index+1}/${additions.length} · ${item.name}`;
    try{
     const {uploadId}=await api('/api/global-styles/reference-upload',{styleId:style.id,expectedDigest:style.digest,name:item.name,png:item.png});
     item.upload={uploadId,digest:style.digest};
    }catch(error){
     error.message=`${item.name} 上传失败，${error.message} 已保留选择，可重新保存。`;
     throw error;
    }
   }
   const input={styleId:style.id,expectedDigest:style.digest,name:name.value.trim(),
    rules:Object.fromEntries(Object.entries(fields).filter(([,field])=>field.control.value.trim()).map(([key,field])=>[key,field.control.value.trim()])),
    references:items.map(item=>item.id?{id:item.id}:item.upload?.digest===style.digest?{uploadId:item.upload.uploadId}:{name:item.name,png:item.png}),previewIndex:items.indexOf(cover)};
   const result=await api('/api/global-styles/update',input),list=await catalog.refresh({afterWrite:true});
   if(active(token)){renderList(list.warnings,result.style.id);status.textContent='风格已更新。';}
  });
 }
 function deleteStyle(){
  return action(async token=>{
   if(confirmation.hidden||!style)return;
   await api('/api/global-styles/delete',{styleId:style.id,expectedDigest:style.digest,confirmed:true});
   const list=await catalog.refresh({afterWrite:true});
   if(active(token)){renderList(list.warnings);status.textContent='风格已删除。';}
  });
 }
 let opener=trigger;
 function close(){
  if(busy||root.hidden)return;
  if(unsaved.open)return resumeEditing();
  beforeLeaving(()=>{session++;loading=false;root.close();root.hidden=true;opener.focus();});
 }
 select.onchange=()=>{
  const id=select.value;
  select.value=style?.id??'';
  beforeLeaving(()=>{select.value=id;chooseStyle();status.textContent='';});
 };
 upload.onchange=()=>{
  const files=Array.from(upload.files??[]);upload.value='';
  return action(async token=>{
   const additions=await Promise.all(files.map(async file=>{
    const png=await readEditorPng(file);return {name:file.name,png,url:'data:image/png;base64,'+png};
   }));
   if(active(token)){items.push(...additions);cover??=items[0];renderImages();}
  });
 };
 async function open(from=trigger,preferred=select.value){
  if(busy)return;
  opener=from;
  const token=++session;
  style=null;loading=true;root.hidden=false;recheck.hidden=true;status.textContent='正在读取风格…';form.hidden=true;
  updateButtons();
  root.showModal();closeButton.focus();
  try{
   const list=await catalog.refresh();
   if(active(token)){renderList(list.warnings,preferred);status.textContent='';}
  }catch(error){
   if(active(token))status.textContent=error.message;
  }finally{
   if(active(token)){loading=false;updateButtons();}
  }
 }
 root.oncancel=event=>{event.preventDefault();close();};
 trigger.onclick=()=>open();
 return {open,close};
}
