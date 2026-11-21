export function readEditorPng(file){
 if(!/\.png$/i.test(file.name)||file.size>25*1024*1024)throw new Error('请选择 25 MB 以内的完整 PNG 图片');
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(new Error('图片读取失败，请重新选择'));reader.readAsDataURL(file);});
}

export function initScopedReferences({root,el,input,area,options,field,button,getProject,base,onChange,onUpload,idPrefix="visual"}){
 const section=el('section',null,'visual-reference-bindings'),cards=el('div'),conflicts=el('div');cards.className='reference-grid';
 const upload=onUpload?input(idPrefix+'-reference-upload','','file'):null,uploadStatus=el('p','',idPrefix+'-reference-upload-status');
 if(upload){upload.accept='image/png,.png';uploadStatus.setAttribute('role','status');uploadStatus.hidden=true;}
 section.append(el('h2','参考图片与用途'),el('p','分别指定布局、整体风格或局部组件参考。范围可填写“整个界面”“底部领取按钮”等。局部参考仅影响指定目标；有整体风格参考时可省略重复的外观文字要求；相同用途和范围的多张图片需要选择主要参考。'),...(upload?[field('上传参考图（PNG，25 MB 以内）',upload),uploadStatus]:[el('p','在这里为已导入的参考图设置用途和范围。')]),button(idPrefix+'-reference-add','添加参考用途',()=>{bindings.push({referenceId:references()[0]?.id??'',purpose:'style',scope:'整个界面',notes:''});renderCards();onChange();}),cards,conflicts);root.append(section);
 let bindings=[],resolutions=[],referencesKey=null,uploadSequence=0;
 const references=()=>getProject().referencePlanning?.references.filter(r=>!r.deletedAt)??[];
 const groupKey=b=>`${b.purpose}:${b.scope.replace(/\s/g,'').toLowerCase()}`;
 const labels={layout:'布局',style:'整体风格',component:'局部组件'};
 function renderConflicts(){
  conflicts.replaceChildren();const groups=new Map();for(const b of bindings){const k=groupKey(b);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(b);}
  let index=0;for(const group of groups.values()){
   if(new Set(group.map(b=>b.referenceId)).size<2)continue;
   const b=group[0],choice=options(idPrefix+'-reference-conflict-'+index++,[['','请选择主要参考'],...group.map(item=>[item.referenceId,references().find(r=>r.id===item.referenceId)?.name??'参考待恢复'])]);
   choice.value=resolutions.find(r=>groupKey(r)===groupKey(b))?.referenceId??'';
   choice.onchange=()=>{resolutions=resolutions.filter(r=>groupKey(r)!==groupKey(b));if(choice.value)resolutions.push({purpose:b.purpose,scope:b.scope,referenceId:choice.value});onChange();};
   conflicts.append(field(`${labels[b.purpose]} · ${b.scope}：采用哪张图片为主？`,choice));
  }
 }
 function renderCards(){
  cards.replaceChildren();for(const [index,b] of bindings.entries()){
   const id=index+1,card=el('article'),image=el('img'),ref=options(idPrefix+'-reference-image-'+id,[['','请选择图片'],...references().map(r=>[r.id,r.name])]),purpose=options(idPrefix+'-reference-purpose-'+id,Object.entries(labels)),scope=input(idPrefix+'-reference-scope-'+id,b.scope),notes=area(idPrefix+'-reference-notes-'+id,b.notes);
   ref.value=b.referenceId;purpose.value=b.purpose;scope.maxLength=500;notes.maxLength=2000;scope.placeholder='整个界面、底部领取按钮或具体区域';
   const preview=()=>{const selected=references().find(r=>r.id===b.referenceId);image.hidden=!selected;if(selected){image.src=base()+'/references/'+selected.id;image.alt=selected.name;}};preview();
   ref.onchange=()=>{b.referenceId=ref.value;preview();renderConflicts();onChange();};purpose.onchange=()=>{b.purpose=purpose.value;renderConflicts();onChange();};scope.oninput=()=>{b.scope=scope.value;renderConflicts();onChange();};notes.oninput=()=>{b.notes=notes.value;onChange();};
   card.append(image,field('参考图片',ref),field('用途',purpose),field('适用范围',scope),field('参考要求（可选）',notes),button(idPrefix+'-reference-remove-'+id,'移除此参考用途',()=>{bindings.splice(index,1);renderCards();onChange();}));cards.append(card);
  }renderConflicts();
 }
 function showUploadStatus(text,error=false){uploadStatus.hidden=!text;uploadStatus.setAttribute('role',error?'alert':'status');uploadStatus.textContent=text;}
 if(upload)upload.onchange=async()=>{
  const file=upload.files?.[0];upload.value='';if(!file||upload.disabled)return;
  const sequence=++uploadSequence,slot=bindings.find(b=>!b.referenceId);
  upload.disabled=true;showUploadStatus('正在上传参考图…');
  try{
   const referenceId=await onUpload(file,slot?.purpose);
   if(sequence!==uploadSequence)return;
   if(!referenceId){showUploadStatus('');return;}
   if(bindings.includes(slot)&&!slot.referenceId)slot.referenceId=referenceId;
   else bindings.push({referenceId,purpose:'style',scope:'整个界面',notes:''});
   renderCards();onChange();showUploadStatus('参考图已保存并选中，可继续设置用途和范围。');
  }catch(error){if(sequence===uploadSequence)showUploadStatus(error.message,true);}
  finally{if(sequence===uploadSequence)upload.disabled=false;}
 };
 function value(){const value=bindings.map(b=>({...b,scope:b.scope.trim(),notes:b.notes.trim()}));return {referenceBindings:value,referenceResolutions:resolutions.filter(r=>value.filter(b=>groupKey(b)===groupKey(r)).length>1).map(r=>({...r,scope:r.scope.trim()}))};}
 function adviceContext(){
  const {referenceBindings,referenceResolutions}=value();
  const byId=new Map(references().map(reference=>[reference.id,reference]));
  return referenceBindings.filter(binding=>byId.has(binding.referenceId)).map(binding=>{
   const reference=byId.get(binding.referenceId);
   const primary=referenceResolutions.some(choice=>groupKey(choice)===groupKey(binding)&&choice.referenceId===binding.referenceId);
   return `- 「${reference.name}」｜用途：${labels[binding.purpose]}｜适用范围：${binding.scope||'待指定'}${primary?'｜本范围主要参考':''}${binding.notes?`｜参考要求：${binding.notes}`:''}`;
  });
 }
 return {get uploading(){return !!upload?.disabled;},value,adviceContext,load(value={}){bindings=(value.referenceBindings??[]).map(b=>({referenceId:b.referenceId,purpose:b.purpose,scope:b.scope,notes:b.notes??''}));resolutions=(value.referenceResolutions??[]).map(r=>({...r}));if(upload){uploadSequence++;upload.disabled=false;showUploadStatus('');}renderCards();},render(){const next=JSON.stringify(references());if(next!==referencesKey){referencesKey=next;renderCards();}}};
}
