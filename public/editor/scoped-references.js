export function initScopedReferences({root,el,input,area,options,field,button,getProject,base,onChange,onUpload,selectionOnly=true,idPrefix="visual"}){
 const section=el('section',null,'visual-reference-bindings'),cards=el('div'),conflicts=el('div');cards.className='reference-grid';
 const upload=input(idPrefix+'-reference-upload','','file');upload.accept='image/png,.png';
 section.append(el('h2','参考图片与用途'),el('p','分别指定布局、整体风格或局部组件参考。范围可填写“整个界面”“底部领取按钮”等。局部参考仅影响指定目标；有整体风格参考时可省略重复的外观文字要求；相同用途和范围的多张图片需要选择主要参考。'),...(selectionOnly?[el('p','已有参考从素材管理导入；这里选择本次任务使用的用途与范围。')]:[field('补充参考 PNG（25 MB 以内）',upload)]),button(idPrefix+'-reference-add','添加参考用途',()=>{bindings.push({referenceId:references()[0]?.id??'',purpose:'style',scope:'整个界面',notes:''});renderCards();onChange();}),cards,conflicts);root.append(section);
 let bindings=[],resolutions=[],referencesKey=null;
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
   const preview=()=>{image.src=b.referenceId?base()+'/references/'+b.referenceId:'';image.alt=references().find(r=>r.id===b.referenceId)?.name??'待选择参考';};preview();
   ref.onchange=()=>{b.referenceId=ref.value;preview();renderConflicts();onChange();};purpose.onchange=()=>{b.purpose=purpose.value;renderConflicts();onChange();};scope.oninput=()=>{b.scope=scope.value;renderConflicts();onChange();};notes.oninput=()=>{b.notes=notes.value;onChange();};
   card.append(image,field('参考图片',ref),field('用途',purpose),field('适用范围',scope),field('参考要求（可选）',notes),button(idPrefix+'-reference-remove-'+id,'移除此参考用途',()=>{bindings.splice(index,1);renderCards();onChange();}));cards.append(card);
  }renderConflicts();
 }
 upload.onchange=async()=>{const file=upload.files?.[0];if(file)await onUpload(file);};
 return {value(){const value=bindings.map(b=>({...b,scope:b.scope.trim(),notes:b.notes.trim()}));return {referenceBindings:value,referenceResolutions:resolutions.filter(r=>value.filter(b=>groupKey(b)===groupKey(r)).length>1).map(r=>({...r,scope:r.scope.trim()}))};},load(value={}){bindings=(value.referenceBindings??[]).map(b=>({referenceId:b.referenceId,purpose:b.purpose,scope:b.scope,notes:b.notes??''}));resolutions=(value.referenceResolutions??[]).map(r=>({...r}));renderCards();},render(){const next=JSON.stringify(references());if(next!==referencesKey){referencesKey=next;renderCards();}}};
}
