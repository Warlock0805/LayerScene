export function createLayoutStyleDialogue({input,editAdvice,editQuestions,onChange}) {
 const make=(tag,text='',name='')=>Object.assign(document.createElement(tag),{textContent:text,...(name?{id:'project-dialogue-layout-'+name}:{})});
 const control=(tag,label,name,parent)=>{
  const node=make(tag,'',name),caption=make('label',label);
  caption.setAttribute('for',node.id);
  parent.append(caption,node);
  return node;
 };
 const fields=make('fieldset','','controls');
 fields.append(make('legend','布局与风格依据'));
 const structure=control('select','结构参考','structure',fields);
 const styleImage=control('select','风格参考图（可选）','style-image',fields);
 const direction=control('textarea','风格方向（也可勾选已有风格版本）','direction',fields);
 const preserve=control('textarea','保留内容，每行一项','preserve',fields);
 const target=make('p','','target'),targetLayers=make('details','','target-layers'),layerList=make('ul');
 targetLayers.append(make('summary','查看当前界面图层'),layerList);
 target.setAttribute('role','status');
 fields.append(target,targetLayers);
 direction.rows=preserve.rows=2;
 direction.maxLength=2000;
 input.after(fields);

 const edit=make('div','','edit-fields');
 const layout=control('textarea','布局建议，每行一项','edit-layout',edit);
 const styles={palette:'配色',shape:'造型',material:'材质',effects:'效果'};
 const editStyles=Object.fromEntries(Object.entries(styles).map(([key,label])=>[key,control('textarea',label,'edit-'+key,edit)]));
 const production=control('textarea','制作要求，每行一项','edit-production',edit);
 for(const field of [layout,production,...Object.values(editStyles)])field.rows=2;
 editQuestions.after(edit);

 const kind='layout-style-planning';
 const keys=({kind,id,digest})=>[kind,id,digest].join('/');
 const selection=item=>item?{kind:item.kind,id:item.id,digest:item.digest}:null;
 const dimensions=item=>item.width+' × '+item.height;
 const toLines=text=>text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const inputControls=[structure,styleImage,direction,preserve], editControls=[layout,production,...Object.values(editStyles)];
 const adviceLabel=Array.from(editAdvice.parentElement.children).find(node=>node.getAttribute('for')===editAdvice.id);
 function draft() {
  return {structureKey:structure.value,styleImageKey:styleImage.value,direction:direction.value,preserve:preserve.value};
 }
 structure.onchange=styleImage.onchange=direction.oninput=preserve.oninput=onChange;
 function fillOptions(node,options,selected,placeholder,initial) {
  const stale=selected&&!options.some(item=>keys(item)===selected);
  const option=(label,value)=>Object.assign(make('option',label),{value});
  node.replaceChildren(option(placeholder,''),...options.map(item=>option(item.name+' · '+dimensions(item),keys(item))));
  if(stale)node.append(option('已变化或缺失，请重新选择',selected));
  node.value=selected??initial??'';
 }
 function sync(current,options,source) {
  current.layoutOptions=options;
  if(current.kind!==kind)return;
  const saved=source??current.layoutDraft??{};
  fillOptions(structure,options.structure,saved.structureKey,'请选择结构参考',options.structure[0]&&keys(options.structure[0]));
  fillOptions(styleImage,options.styleImages,saved.styleImageKey,'选择风格参考图');
  direction.value=saved.direction??'';
  preserve.value=saved.preserve??'';
  target.textContent=options.structure.length?'图层与所选参考用于规划当前界面。':'请先为当前界面添加图层，或在素材管理中上传结构参考。';
  const page=options.structure.find(item=>item.kind==='page');
  targetLayers.hidden=!page;
  layerList.replaceChildren(...(page?.layers??[]).map(layer=>make('li',[layer.name,layer.text,layer.versionId].filter(Boolean).join(' · '))));
  if(page?.omittedLayerCount)layerList.append(make('li','另有 '+page.omittedLayerCount+' 个图层'));
 }
 function ready(current) {
  const options=current?.layoutOptions;
  return !!options?.structure.some(item=>keys(item)===structure.value)&&
   (!styleImage.value||options.styleImages.some(item=>keys(item)===styleImage.value));
 }
 function inputValue(current) {
  const options=current.layoutOptions;
  return {structure:selection(options.structure.find(item=>keys(item)===structure.value)),styleImage:selection(options.styleImages.find(item=>keys(item)===styleImage.value)),
   styleDirection:direction.value.trim(),preserve:toLines(preserve.value)};
 }
 function editValue() {
  return {layout:toLines(layout.value),style:Object.fromEntries(Object.entries(editStyles).map(([key,node])=>[key,node.value.trim()])),
   productionRequirements:toLines(production.value),questions:toLines(editQuestions.value)};
 }
 function showEdit(active,result) {
  edit.hidden=!active;
  editAdvice.hidden=!!active;
  editAdvice.required=!active;
  adviceLabel.hidden=!!active;
  if(!active)return;
  layout.value=result.layout.join('\n');
  production.value=result.productionRequirements.join('\n');
  for(const [key,node] of Object.entries(editStyles))node.value=result.style[key];
  layout.focus();
 }
 function resultSections(result,resultList) {
  return [...resultList('布局建议',result.layout),...resultList('视觉规范',Object.entries(styles).filter(([key])=>result.style[key])
   .map(([key,label])=>label+' · '+result.style[key])),...resultList('制作要求',result.productionRequirements)];
 }
 function scopeDetails(planning,resultList) {
  const details=make('details'),source=planning.structure;
  const layers=planning.targetLayers;
  details.append(make('summary','结构参考、风格依据与保留内容'),
   make('p','结构参考 · '+source.name+' · '+dimensions(source)),
   make('p','当前图层 · '+layers.layers.length+' 项'+(layers.omittedLayerCount?' · 另有 '+layers.omittedLayerCount+' 项':'')));
  if(layers.layers.length)details.append(...resultList('使用的图层',layers.layers.map(layer=>[layer.name,layer.text,layer.versionId].filter(Boolean).join(' · '))));
  if(planning.images.length)details.append(...resultList('本轮图片范围',planning.images.map(item=>
   (item.role==='structure'?'结构':'风格')+' · '+item.name+' · '+dimensions(item)+' · '+item.id+' · '+item.sha256)));
  if(planning.styleDirection)details.append(make('p','风格方向 · '+planning.styleDirection));
  if(planning.preserve.length)details.append(...resultList('保留内容',planning.preserve));
  return details;
 }
 return {kind,draft,sync,ready,inputValue,editValue,showEdit,resultSections,scopeDetails,
  show(active,disabled){fields.hidden=!active;fields.disabled=disabled;for(const node of inputControls)node.disabled=disabled;},
  disableEdit(disabled){for(const node of editControls)node.disabled=disabled;},
  fromTask(task){
   const {structure,styleImage,preserve,styleDirection}=task.planning;
   return {structureKey:keys(structure),styleImageKey:styleImage?keys(styleImage):'',direction:styleDirection,preserve:preserve.join('\n')};
  }
 };
}
