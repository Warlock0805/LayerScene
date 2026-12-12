import {imageDecodeIssue,pngHeaderSize} from './page-state.js';
import {createImagePicker,referenceImageOption} from './image-picker.js';

export async function readEditorPng(file){
 if(!/\.png$/i.test(file.name)||file.size>25*1024*1024)throw new Error('请选择 25 MB 以内的完整 PNG 图片');
 const png=await readPngBase64(file);
 const size=pngHeaderSize(Uint8Array.from(atob(png.slice(0,32)),character=>character.charCodeAt(0)));
 const issue=size&&imageDecodeIssue(size);if(issue)throw new Error(issue);
 return png;
}
export function readPngBase64(file){
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(new Error('图片读取失败，请重新选择'));reader.readAsDataURL(file);});
}

export function initScopedReferences({root,el,input,area,options,field,button,getProject,base,onChange,onUpload,onDelete,idPrefix="visual",explicitSelection=false}){
 const section=el('section',null,idPrefix+'-reference-bindings'),cards=el('div'),conflicts=el('div');cards.className='reference-grid';
 const upload=onUpload?input(idPrefix+'-reference-upload','','file'):null,uploadStatus=el('p','',idPrefix+'-reference-upload-status');
 if(upload){upload.accept='image/png,.png';uploadStatus.setAttribute('role','status');uploadStatus.hidden=true;}
 const usage=explicitSelection?'指定图片的布局、整体风格或局部组件用途，以及本次适用范围。相同用途和范围有多张图片时请选择主要参考。':
  '分别指定布局、整体风格或局部组件参考。范围可填写“整个界面”“底部领取按钮”等。局部参考仅影响指定目标；有整体风格参考时可省略重复的外观文字要求；相同用途和范围的多张图片需要选择主要参考。';
 section.append(el('h2','参考图片与用途'),el('p',usage),...(upload?[field('上传参考图（PNG，25 MB 以内）',upload),uploadStatus]:[el('p','在这里为已导入的参考图设置用途和范围。')]),button(idPrefix+'-reference-add',explicitSelection?'选择已有参考图':'添加参考用途',()=>{bindings.push({referenceId:explicitSelection?'':references()[0]?.id??'',purpose:'style',scope:'整个界面',notes:''});renderCards();onChange();}),cards,conflicts);root.append(section);
 let bindings=[],resolutions=[],referencesKey=null,uploadSequence=0,pickers=[],primaryPickers=[];
 const references=()=>getProject().referencePlanning?.references.filter(r=>!r.deletedAt)??[];
 const groupKey=b=>`${b.purpose}:${b.scope.replace(/\s/g,'').toLowerCase()}`;
 const labels={layout:'布局',style:'整体风格',component:'局部组件',...(explicitSelection?{content:'功能与状态'}:{})};
 const close=()=>{for(const picker of [...pickers,...primaryPickers])picker.close();};
 function renderConflicts(){
  for(const picker of primaryPickers)picker.close();
  primaryPickers=[];conflicts.replaceChildren();
  const refs=new Map(references().map(r=>[r.id,r])),groups=new Map();
  for(const b of bindings){if(!refs.has(b.referenceId))continue;const k=groupKey(b);if(!groups.has(k))groups.set(k,new Set());groups.get(k).add(b.referenceId);}
  let index=0;for(const [key,group] of groups){
   if(group.size<2)continue;
   const b=bindings.find(item=>groupKey(item)===key),items=[...group].map(id=>referenceImageOption(refs.get(id),base()));
   const choice=createImagePicker({id:idPrefix+'-reference-conflict-'+index++,label:`${labels[b.purpose]} · ${b.scope}：采用哪张图片为主？`,placeholder:'请选择主要参考',onDelete,onChange(referenceId){
    resolutions=resolutions.filter(r=>groupKey(r)!==key);
    resolutions.push({purpose:b.purpose,scope:b.scope,referenceId});
    choice.render(items,referenceId);onChange();
   }});
   const selected=resolutions.find(r=>groupKey(r)===key)?.referenceId??'';
   choice.render(items,group.has(selected)?selected:'');
   primaryPickers.push(choice);conflicts.append(choice.root);
  }
 }
 function renderCards(){
  close();pickers=[];cards.replaceChildren();
  const refs=references(),items=[{value:'',name:'请选择图片'},...refs.map(r=>referenceImageOption(r,base()))];
  referencesKey=JSON.stringify(refs);
  for(const [index,b] of bindings.entries()){
   const id=index+1,card=el('article'),image=el('img'),purpose=options(idPrefix+'-reference-purpose-'+id,Object.entries(labels)),scope=input(idPrefix+'-reference-scope-'+id,b.scope),notes=area(idPrefix+'-reference-notes-'+id,b.notes);
   const ref=createImagePicker({id:idPrefix+'-reference-image-'+id,label:'参考图片',onDelete,onChange(value){b.referenceId=value;paintImage();renderConflicts();onChange();}});
   purpose.value=b.purpose;scope.maxLength=500;notes.maxLength=2000;scope.placeholder='整个界面、底部领取按钮或具体区域';
   function paintImage(){
    const selected=refs.find(r=>r.id===b.referenceId);
    image.hidden=!selected;if(selected){image.src=base()+'/references/'+selected.id;image.alt=selected.name;}
    ref.render(items,b.referenceId,'参考图不可用，请重新选择');
   }
   paintImage();pickers.push(ref);
   purpose.onchange=()=>{b.purpose=purpose.value;renderConflicts();onChange();};scope.oninput=()=>{b.scope=scope.value;renderConflicts();onChange();};notes.oninput=()=>{b.notes=notes.value;onChange();};
   card.append(image,ref.root,field('用途',purpose),field('适用范围',scope),field('参考要求（可选）',notes),button(idPrefix+'-reference-remove-'+id,'移除此参考用途',()=>{bindings.splice(index,1);renderCards();onChange();}));cards.append(card);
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
 return {get uploading(){return !!upload?.disabled;},value,close,load(value={}){bindings=(value.referenceBindings??[]).map(b=>({referenceId:b.referenceId,purpose:b.purpose,scope:b.scope,notes:b.notes??''}));resolutions=(value.referenceResolutions??[]).map(r=>({...r}));if(upload){uploadSequence++;upload.disabled=false;showUploadStatus('');}referencesKey=null;render();},render};
 function render(){if(JSON.stringify(references())!==referencesKey)renderCards();}
}
