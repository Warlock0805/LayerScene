import {editLayers,layerIsLocked,layerStackUnits,removeDegenerateGroups} from './layer-organization.js';
import {isLocked,layerFontFields,readLayerTextStyle,renderLayerList,targetFor,writeLayerTextFields} from './layer-controls.js';
import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {downloadLayerPng,renderPagePreview} from './export-panel.js';
import {readEditorPng} from './scoped-references.js';
import {defaultImageVersionTextStyle,renderTextContent} from './text-renderer.js';

function layerVersionRoute({projectId,pageId,nodeId,versionId}){
 return '/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas/nodes/'+nodeId+'/versions/'+versionId;
}

function loadLayerImage(asset){
 const headers=asset.url?.startsWith('/api/')?{'X-LayerScene-Token':document.querySelector('meta[name="editor-token"]').content}:undefined;
 return loadBatchLayoutAsset(asset,{headers});
}

export async function renderLayeredImageVersion(api,layoutUrl,thumbnail=false){
 const snapshot=await api(layoutUrl);
 const assets=await Promise.all(snapshot.assets.filter(asset=>snapshot.layout.layers.some(layer=>
  layer.type==='image'&&layer.effectiveVisible&&layer.versionId===asset.versionId)).map(loadLayerImage));
 return renderPagePreview({...snapshot,assets},{maxEdge:thumbnail?320:undefined});
}

export async function loadImageVersionPreview(api,identity,node){
 if(node?.preview.url&&!node.preview.layoutUrl)return node.preview;
 const route=layerVersionRoute(identity);
 try{return await api(route+'/preview-info');}
 catch(error){if(error.status!==404)throw error;}
 const png=await renderLayeredImageVersion(api,route+'/layers');
 return api(route+'/preview',{png});
}

export async function updateLayeredImageThumbnail(api,layoutUrl){
 const png=await renderLayeredImageVersion(api,layoutUrl,true);
 return api(layoutUrl.replace(/\/layers$/,'/thumbnail'),{png});
}

const layerEditorAutosaveDelay=2400;
const layerEditorHistoryLimit=50;
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

export function initLayeredImageEditor({api,getProject,onSaved,onClose}){
 const make=(tag,id,text)=>{
  const item=document.createElement(tag);
  if(id)item.id=id;
  if(text)item.textContent=text;
  return item;
 };
 const root=make('dialog','node-layer-editor');
 root.className='layer-editor-dialog';
 root.setAttribute('aria-labelledby','node-layer-title');
 const title=make('h2','node-layer-title');
 title.className='layer-editor-title';
 const status=make('p','node-layer-status');
 status.setAttribute('role','status');
 const viewport=make('div','node-layer-viewport'),stage=make('div','node-layer-stage'),design=make('div','node-layer-design');
 viewport.setAttribute('aria-label','分层设计画幅');
 viewport.tabIndex=0;
 stage.append(design);
 viewport.append(stage);
 const toolbar=make('div','node-layer-toolbar');
 const fields=make('fieldset','node-layer-fields'),list=make('div','node-layer-list');
 list.setAttribute('aria-label','图层列表');
 const buttons=make('div','node-layer-actions');
 let ref,snapshot,selectedId,selection=[],changed=false,repairPending=false,busy=false,uploading=false,timer,operationId,focus,turn=0;
 let savedState,savedLocks,savedAssets,editingField,drag,multiSelect=false,replacementLayerId,assetChoice;
 let view={x:0,y:0,scale:1,fitted:true};
 const uploads=new Map(),pictures=new Map(),historySources=new Map(),past=[],future=[];
 const button=(id,label,action)=>{
  const item=make('button',id,label);
  item.type='button';
  item.onclick=action;
  return item;
 };
 const close=button('node-layer-return','×',leave);
 close.className='layer-editor-close';
 close.setAttribute('aria-label','关闭分层编辑');
 close.title='关闭分层编辑';
 const saveButton=button('node-layer-save','保存',()=>save(false));
 const branchButton=button('node-layer-branch','保存为新节点',()=>save(true));
 const undo=button('node-layer-undo','撤销',()=>restoreHistory(past,future));
 const redo=button('node-layer-redo','重做',()=>restoreHistory(future,past));
 undo.title='撤销（Ctrl / ⌘ + Z）';
 redo.title='重做（Ctrl + Y 或 Ctrl / ⌘ + Shift + Z）';
 const zoomLabel=make('output','node-layer-zoom');
 zoomLabel.setAttribute('aria-label','画布缩放比例');
 const fitButton=button('node-layer-fit','适合窗口',fitDesign);
 const addText=button('node-layer-add-text','添加普通文字',()=>{
  const {width,height}=snapshot.layout;
  const textWidth=Math.max(1,Math.round(width*0.75)),textHeight=Math.max(1,Math.round(height/4));
  const style={...defaultImageVersionTextStyle};
  style.fontSize=Math.max(1,Math.min(style.fontSize,Math.floor(textWidth/2),Math.floor(textHeight/style.lineHeight)));
  const layer={id:crypto.randomUUID(),type:'text',name:'普通文字',role:'ordinary',content:'文字',style,
   x:Math.round(width/8),y:Math.round(height/8),width:textWidth,height:textHeight,
   rotation:0,visible:true,locked:false};
  checkpoint();
  snapshot.layout.layers.push(layer);select(layer.id);markChanged();viewport.focus();
 });
 const file=make('input','node-layer-file');
 file.type='file';file.accept='image/png,.png';file.hidden=true;
 const addPicture=button('node-layer-add-image','添加图片图层',()=>chooseImage());
 const replacePicture=button('node-layer-replace-image','更换图片',openAssetChoice);
 replacePicture.setAttribute('aria-haspopup','dialog');
 const remove=button('node-layer-remove','删除选中图层',()=>command('delete'));
 const up=button('node-layer-up','上移',()=>command('raise'));
 const down=button('node-layer-down','下移',()=>command('lower'));
 const visibility=button('node-layer-visibility','显示 / 隐藏',()=>command('visibility'));
 const lock=button('node-layer-lock-selection','锁定 / 解锁',()=>command('lock'));
 const group=button('node-layer-group','编组',()=>command('group'));
 const ungroup=button('node-layer-ungroup','解组',()=>command('ungroup'));
 const multi=button('node-layer-multi','多选图层',()=>{
  multiSelect=!multiSelect;
  multi.setAttribute('aria-pressed',String(multiSelect));
  if(!multiSelect&&selection.length>1)select(selection.at(-1));
 });
 const clear=button('node-layer-clear','取消选择',()=>select(null));
 const exportLayer=button('node-layer-export','导出此图层为 PNG',async()=>{
  if(exportLayer.disabled||exportLayer.hidden)return;
  const current=turn,layer=structuredClone(targetFor(organization(),selectedId));
  exportLayer.disabled=true;
  try{
   const assets=layer.type==='image'?[
    await loadLayerImage({versionId:layer.versionId,url:pictures.get(layer.versionId)})
   ]:[];
   await downloadLayerPng(layer,assets);
   if(current===turn)status.textContent='已开始下载此图层 PNG。';
  }catch(error){if(current===turn)status.textContent='导出图层失败：'+error.message;}
  finally{if(current===turn)exportLayer.disabled=false;}
 });
 toolbar.append(undo,redo,fitButton,zoomLabel);
 buttons.append(saveButton,branchButton);
 const name=property('名称','node-layer-name','text');
 name.maxLength=120;
 const x=property('X','node-layer-x','number');
 const y=property('Y','node-layer-y','number');
 const width=property('显示宽度','node-layer-width','number');
 const height=property('显示高度','node-layer-height','number');
 const rotation=property('旋转角度','node-layer-rotation','number');
 const visible=property('显示图层','node-layer-visible','checkbox');
 const locked=property('锁定图层','node-layer-locked','checkbox');
 const props=[['name',name],['x',x],['y',y],['width',width],['height',height],['rotation',rotation],['visible',visible],['locked',locked]];
 const textForm=document.getElementById('text-form').cloneNode(true);
 textForm.id='node-layer-text-form';
 textForm.elements.name.parentElement.remove();
 textForm.querySelector('button').remove();
 const textFields=textForm.elements;
 textFields.content.id='node-layer-text';
 textFields.fontSize.id='node-layer-font-size';
 textFields.color.id='node-layer-color';
 textFields.fontFamily.setAttribute('list','node-layer-font-options');
 textForm.querySelector('datalist').id='node-layer-font-options';
 textForm.onsubmit=event=>event.preventDefault();
 const body=make('div','node-layer-body'),sidebar=make('aside','node-layer-sidebar');
 sidebar.className='layer-edit-sidebar';
 const heading=make('h2','node-layer-sidebar-title','图层');
 heading.className='layer-edit-heading';
 sidebar.setAttribute('aria-labelledby',heading.id);
 const addActions=make('div'),layerTools=make('div'),help=make('p','node-layer-group-help');
 addActions.className='layer-add-actions';addActions.append(addPicture,addText,file);
 layerTools.className='layer-tools';layerTools.setAttribute('aria-label','图层操作');
 layerTools.append(up,down,visibility,lock,multi,clear,group,ungroup,remove);
 help.className='muted';help.setAttribute('aria-live','polite');
 multi.setAttribute('aria-pressed','false');
 list.className='layer-edit-list';
 const propertiesTitle=make('h3',null,'图层属性'),selectionMessage=make('p','node-layer-selection-message');
 propertiesTitle.className='layer-edit-properties-title';selectionMessage.className='muted';
 const imageActions=make('div');imageActions.className='layer-add-actions layer-image-actions';
 imageActions.append(replacePicture,exportLayer);
 sidebar.append(heading,addActions,layerTools,help,list,propertiesTitle,selectionMessage,textForm,fields,imageActions);
 body.append(viewport,sidebar);
 const header=make('div','node-layer-header');
 header.className='layer-editor-header';
 buttons.className='layer-editor-actions';
 header.append(title,buttons,close);
 const closePrompt=make('dialog','node-layer-close-confirm');
 const promptTitle=make('h3','node-layer-close-title','有未保存的修改');
 closePrompt.setAttribute('aria-labelledby',promptTitle.id);
 const promptActions=make('div','node-layer-close-actions');
 const keepEditing=button('node-layer-close-keep-editing','继续编辑',()=>{
  closePrompt.close();close.focus();scheduleAutosave();
 });
 const saveAndClose=button('node-layer-close-save','保存并关闭',async()=>{
  closePrompt.close();
  if(await save(false))root.close();
  else close.focus();
 });
 const discard=button('node-layer-close-discard','放弃修改并关闭',()=>{
  closePrompt.close();root.close();
 });
 promptActions.append(keepEditing,discard,saveAndClose);
 closePrompt.append(promptTitle,make('p',null,'关闭前要保存本次修改吗？'),promptActions);
 const replaceDialog=make('dialog','node-layer-replace-dialog');
 replaceDialog.className='card modal-card';
 replaceDialog.setAttribute('aria-labelledby','node-layer-replace-title');
 const assetSelect=make('select','node-layer-replace-asset'),versionSelect=make('select','node-layer-replace-version');
 const assetLabel=make('label',null,'工程素材'),versionLabel=make('label',null,'素材版本');
 assetLabel.append(assetSelect);versionLabel.append(versionSelect);
 const assetPreview=make('img','node-layer-replace-preview'),assetStatus=make('p','node-layer-replace-status');
 assetPreview.alt='所选素材版本预览';
 assetPreview.onerror=()=>{
  if(!replaceDialog.open||uploading)return;
  assetPreview.hidden=true;
  assetStatus.textContent='所选版本的预览暂不可读，可改选其他版本。';
 };
 assetStatus.setAttribute('role','status');
 const applyAsset=button('node-layer-replace-confirm','使用所选版本',replaceFromProject);
 const cancelAsset=button('node-layer-replace-cancel','取消',closeAssetChoice);
 const localAsset=button('node-layer-replace-local','选择本地 PNG',()=>{
  const {layerId}=assetChoice;
  closeAssetChoice();
  chooseImage(layerId);
 });
 const assetActions=make('div');assetActions.className='modal-actions';
 assetActions.append(cancelAsset,localAsset,applyAsset);
 replaceDialog.append(make('h3','node-layer-replace-title','更换图片'),assetLabel,versionLabel,assetPreview,assetStatus,assetActions);
 replaceDialog.oncancel=event=>{event.preventDefault();event.stopPropagation();if(!uploading)closeAssetChoice();};
 assetSelect.onchange=()=>renderAssetVersions();
 versionSelect.onchange=renderAssetPreview;
 root.append(header,toolbar,status,body,closePrompt,replaceDialog);
 document.body.append(root);

 function property(label,id,type){
  const field=make('label'),input=make(type==='textarea'?'textarea':'input',id),caption=make('span',null,label);
  if(type!=='textarea')input.type=type;
  if(type==='number')input.step='any';
  if(type==='checkbox')field.append(input,caption);
  else field.append(caption,input);
  input.onblur=()=>{if(editingField===input)editingField=null;};
  fields.append(field);
  return input;
 }

 function changeControls(){
  const blocked=busy||uploading||!!drag||!snapshot;
  saveButton.disabled=blocked;
  branchButton.disabled=blocked;
  fields.disabled=blocked;
  layerTools.inert=blocked;
  textForm.inert=blocked;
  close.disabled=busy||uploading||!!drag;
  addText.disabled=blocked;
  addPicture.disabled=blocked;
  replacePicture.disabled=blocked||replacePicture.dataset.locked==='true';
  fitButton.disabled=blocked;
  undo.disabled=blocked||!past.length;
  redo.disabled=blocked||!future.length;
  // 删除或保存会禁用当前按钮，浏览器可能把焦点移回页面。
  if(root.open&&!blocked&&document.activeElement===document.body)viewport.focus({preventScroll:true});
 }

 function fitDesign(){
  if(!snapshot||drag)return;
  const {width,height}=snapshot.layout;
  const scale=clamp(Math.min((viewport.clientWidth-40)/width,(viewport.clientHeight-40)/height),.02,16);
  view={x:(viewport.clientWidth-width*scale)/2,y:(viewport.clientHeight-height*scale)/2,scale,fitted:true};
  stage.style.aspectRatio=width+' / '+height;
  stage.style.width=width+'px';
  stage.style.height=height+'px';
  renderView();
 }
 function renderView(){
  stage.style.transform='translate('+view.x+'px, '+view.y+'px) scale('+view.scale+')';
  // Keep selection outlines the same visual width at every zoom level.
  design.style.setProperty('--node-layer-outline',2/view.scale+'px');
  zoomLabel.textContent=Math.round(view.scale*100)+'%';
 }
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>{if(view.fitted)fitDesign();}):null;

 viewport.onwheel=event=>{
  if(!snapshot||drag||!event.deltaY)return;
  event.preventDefault();
  const bounds=viewport.getBoundingClientRect();
  const x=event.clientX-bounds.left,y=event.clientY-bounds.top;
  const unit=event.deltaMode===1?16:event.deltaMode===2?viewport.clientHeight:1;
  const factor=1.25**clamp(-event.deltaY*unit/100,-3,3);
  const scale=clamp(view.scale*factor,.02,16),ratio=scale/view.scale;
  view={x:x-(x-view.x)*ratio,y:y-(y-view.y)*ratio,scale,fitted:false};
  renderView();
 };

 function renderStage(){
  design.replaceChildren();
  if(!snapshot)return;
  for(const layer of snapshot.layout.layers){
   if(layer.visible===false||snapshot.layout.groups.some(group=>group.id===layer.groupId&&group.visible===false))continue;
   const item=button(null,layer.name,()=>{select(layer.id);viewport.focus();});
   item.dataset.layerId=layer.id;
   item.setAttribute('aria-pressed',String(selection.includes(layer.id)||selection.includes(layer.groupId)));
   item.setAttribute('aria-label',layer.name);
   if(layerIsLocked(snapshot.layout,layer)){
    item.className='node-layer-locked';
    item.title='图层已锁定，请在图层面板解锁后移动。';
   }
   item.onpointerdown=event=>startDrag(event,layer);
   item.textContent='';
   Object.assign(item.style,{left:layer.x+'px',top:layer.y+'px',width:layer.width+'px',height:layer.height+'px',transform:'rotate('+layer.rotation+'deg)'});
   if(layer.clip)item.style.clipPath='inset('+layer.clip.y+'px '+(layer.width-layer.clip.x-layer.clip.width)+'px '+(layer.height-layer.clip.y-layer.clip.height)+'px '+layer.clip.x+'px)';
   if(layer.type==='image'){
    const picture=make('img');
    picture.src=pictures.get(layer.versionId);
    picture.alt='';
    picture.draggable=false;
    if(layer.imageFit==='cover')picture.style.objectFit='cover';
    item.append(picture);
   }else{
    const text=make('span');
    renderTextContent(text,layer);
    item.append(text);
   }
   design.append(item);
  }
 }

 function startDrag(event,layer){
  if(busy||uploading||drag||event.button!==0)return;
  event.preventDefault();
  if(event.shiftKey||event.ctrlKey||event.metaKey||multiSelect){select(layer.id,true);viewport.focus();return;}
  const page=organization(),id=layer.groupId&&selectedId!==layer.id&&!event.altKey?layer.groupId:layer.id;
  select(id);
  const target=targetFor(page,id);
  const members=target.type==='group'?page.instances.filter(member=>member.groupId===id):[layer];
  viewport.focus();
  if(members.some(member=>layerIsLocked(snapshot.layout,member))){
   status.textContent='图层已锁定，请在图层面板解锁后移动。';
   return;
  }
  drag={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,members,layer:target,dx:0,dy:0};
  clearTimeout(timer);changeControls();
  viewport.setPointerCapture(event.pointerId);
 }

 viewport.onpointerdown=event=>{
  if(!snapshot||drag||busy||uploading||event.button!==1)return;
  event.preventDefault();
  viewport.focus();
  drag={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,view};
  clearTimeout(timer);changeControls();
  viewport.setPointerCapture(event.pointerId);
 };
 function updateDrag(event){
  if(drag?.pointerId!==event.pointerId)return;
  const dx=event.clientX-drag.startX,dy=event.clientY-drag.startY;
  if(drag.view){
   view={...view,x:drag.view.x+dx,y:drag.view.y+dy,fitted:false};
   renderView();
   return;
  }
  const deltaX=dx/view.scale,deltaY=dy/view.scale;
  // Apply a common delta to grouped layers, with the same bounds used by saves.
  drag.dx=drag.members.reduce((delta,member)=>clamp(delta,-100000-member.x,100000-member.x),Math.round(deltaX*100)/100);
  drag.dy=drag.members.reduce((delta,member)=>clamp(delta,-100000-member.y,100000-member.y),Math.round(deltaY*100)/100);
  for(const item of design.children){
   const member=drag.members.find(layer=>layer.id===item.dataset.layerId);
   if(member){item.style.left=member.x+drag.dx+'px';item.style.top=member.y+drag.dy+'px';}
  }
  x.value=drag.layer.x+drag.dx;
  y.value=drag.layer.y+drag.dy;
 }
 viewport.onpointermove=updateDrag;
 function finishDrag(event,canceled){
  if(drag?.pointerId!==event.pointerId)return;
  const {members,dx,dy,view:originalView}=drag;
  drag=null;
  if(members&&(!canceled&&(dx||dy))){
   checkpoint();
   for(const member of members){member.x+=dx;member.y+=dy;}
   select(selectedId);markChanged();
  }else{
   if(members)select(selectedId);
   if(canceled&&originalView){view=originalView;renderView();}
   changeControls();scheduleAutosave();
  }
 }
 viewport.onpointerup=event=>{updateDrag(event);finishDrag(event,false);};
 viewport.onpointercancel=viewport.onlostpointercapture=event=>finishDrag(event,true);

 function renderList(){
  if(!snapshot)return;
  const rowId=id=>'node-layer-select-'+id;
  renderLayerList(list,organization(),{name:layer=>layer.name,selection,rowId,choose:(id,additive)=>{
   if(busy||uploading||drag)return;
   select(id,additive||multiSelect);document.getElementById(rowId(id))?.focus();
  }});
 }

 function select(id,additive=false){
  selection=!additive?(id?[id]:[]):selection.includes(id)?selection.filter(item=>item!==id):[...selection,id];
  renderSelection();
 }

 function organization(){
  return {instances:snapshot.layout.layers,groups:snapshot.layout.groups};
 }

 function renderSelection(){
  editingField=null;
  selectedId=selection.at(-1);
  const page=organization();
  const targets=selection.map(id=>targetFor(page,id));
  const layer=targets.length===1?targets[0]:null;
  const groupSelected=layer?.type==='group';
  const groupId=groupSelected?layer.id:layer?.groupId;
  const members=page.instances.filter(item=>selection.includes(item.id)||selection.includes(item.groupId));
  const units=layerStackUnits(page.instances);
  const index=layer?units.findIndex(unit=>unit.id===(layer.groupId??layer.id)):-1;
  const stackLocked=index<0||units[index].layers.some(item=>layerIsLocked(page,item));
  const hasLock=members.some(item=>layerIsLocked(page,item));
  const savedLock=members.some(item=>savedLocks.has(item.id));
  const groupMembers=groupId?page.instances.filter(item=>item.groupId===groupId):[];
  const groupLocked=groupMembers.some(item=>layerIsLocked(page,item));
  const groupSavedLock=groupMembers.some(item=>savedLocks.has(item.id));
  up.disabled=stackLocked||index===units.length-1;
  down.disabled=stackLocked||index===0;
  lock.disabled=visibility.disabled=clear.disabled=!targets.length;
  group.disabled=targets.length<2||hasLock||targets.some(item=>item.type==='group'||item.groupId);
  ungroup.disabled=!groupId||groupLocked||groupSavedLock;
  remove.disabled=!targets.length||hasLock||savedLock;
  remove.title=savedLock&&!hasLock?'保存解锁后可以删除图层。':'';
  help.textContent=groupId
   ?groupLocked?'解锁组及组内图层后可以解组。':groupSavedLock?'保存解锁后可以解组。':'解组作用于当前组及其所有组员。'
   :hasLock?'编组前请解锁选中的图层。':'开启「多选图层」或按住 Shift、Ctrl 点选至少两个未编组图层。';
  replacePicture.hidden=layer?.type!=='image';
  replacePicture.dataset.locked=String(!!layer&&isLocked(page,layer));
  replacePicture.disabled=replacePicture.dataset.locked==='true';
  replacePicture.title=replacePicture.disabled?'解锁图片图层后可以更换图片。':'';
  exportLayer.hidden=!layer||groupSelected;
  fields.hidden=!layer;
  textForm.hidden=layer?.type!=='text';
  selectionMessage.hidden=!!layer;
  selectionMessage.textContent=targets.length?'已选择 '+targets.length+' 项':'在画布或图层列表中选择图层';
  if(layer){
   for(const [key,input] of props){
    input.parentElement.hidden=groupSelected&&['width','height','rotation'].includes(key);
    if(input.type==='checkbox')input.checked=key==='locked'?layer.locked===true:layer.visible!==false;
    else input.value=String(layer[key]);
    input.disabled=input.parentElement.hidden||groupSelected&&key==='name'||isLocked(page,layer)&&input.type!=='checkbox';
    input.oninput=()=>{
     if(busy||uploading||drag||input.disabled)return;
     const value=input.type==='checkbox'?input.checked:input.type==='number'?Number(input.value):input.value;
     if(input.type==='number'&&(!input.value||!Number.isFinite(value)))return;
     if(key==='name'&&!value.trim())return;
     const previous=input.type==='checkbox'?(key==='locked'?layer.locked===true:layer.visible!==false):layer[key];
     if(previous===value)return;
     if(input.type==='checkbox'||editingField!==input){checkpoint();editingField=input;}
     if(input.type==='checkbox'){
      const action=key==='locked'?'lock':'visibility';
      editLayers(page,{ids:[layer.id],action,[key]:value},Error);
      renderSelection();
     }else if(groupSelected){
      const delta=value-previous;
      for(const member of members)member[key]+=delta;
      layer[key]=value;
     }else layer[key]=value;
     markChanged();renderStage();
     if(key==='name')renderList();
    };
   }
   if(layer.type==='text')editTextFields(layer);
  }
  renderList();renderStage();
 }

 function editTextFields(layer){
  writeLayerTextFields(textFields,layer);
  for(const input of textFields){
   input.disabled=layerIsLocked(snapshot.layout,layer);
   input.onblur=()=>{if(editingField===input)editingField=null;};
   input.oninput=()=>{
    if(busy||uploading||drag||input.disabled||input.checkValidity?.()===false)return;
    const name=input.name;
    const property=name==='content'||name==='role'?name:null;
    const key=property??(layerFontFields.includes(name)?name:name.match(/^(gradient|stroke|shadow)/)?.[0]);
    if(!key)return;
    const item=property?layer:layer.style;
    const value=property?input.value:readLayerTextStyle(textFields)[key];
    if(key==='fontFamily'&&!value||JSON.stringify(item[key]??null)===JSON.stringify(value))return;
    if(editingField!==input){checkpoint();editingField=input;}
    item[key]=value;
    markChanged();renderStage();
   };
  }
 }

 function setOrganization(organization){
  removeDegenerateGroups(organization,{preserveState:true});
  snapshot.layout.layers=organization.instances;
  snapshot.layout.groups=organization.groups;
 }

 function command(action){
  if(!selection.length||busy||uploading||drag)return;
  const controls={raise:up,lower:down,visibility,lock,group,ungroup,delete:remove};
  if(controls[action].disabled)return;
  const page=structuredClone(organization()),primary=targetFor(page,selection[0]);
  const ids=action==='ungroup'?[primary.groupId??primary.id]:selection;
  const command={action,ids,visible:primary.visible===false,locked:primary.locked!==true};
  try{editLayers(page,command,Error,()=>crypto.randomUUID(),{preserveState:true});}
  catch(error){status.textContent=error.message;return;}
  checkpoint();
  setOrganization(page);
  if(action==='group')select(page.groups.at(-1).id);
  else if(action==='delete')select(page.instances.at(-1)?.id);
  else if(action==='ungroup')select(null);
  else renderSelection();
  markChanged();
 }

 function draft(){
  const {layers,groups}=snapshot.layout;
  return JSON.stringify({layers,groups});
 }
 function checkpoint(){
  past.push({state:draft(),selection});
  if(past.length>layerEditorHistoryLimit)past.shift();
  future.length=0;
  editingField=null;
 }
 function restoreHistory(from,to){
  if(busy||uploading||drag||!from.length)return;
  to.push({state:draft(),selection});
  const entry=from.pop();
  Object.assign(snapshot.layout,JSON.parse(entry.state));
  selection=entry.selection;renderSelection();viewport.focus();markChanged();
 }
 function scheduleAutosave(){
  clearTimeout(timer);
  if(changed&&!drag&&!closePrompt.open&&!replaceDialog.open)timer=setTimeout(()=>{if(changed)void save(false);},layerEditorAutosaveDelay);
 }
 function markChanged(){
  changed=draft()!==savedState;operationId=null;
  status.textContent=changed?'有未保存的修改。':repairPending?'保存可应用旧分层稿的分组调整。':'图层已保存。';
  changeControls();scheduleAutosave();
 }

 function projectAssets(){
  const project=getProject();
  if(!project||project.id!==ref.projectId)return [];
  const removed=new Set(project.libraryTrash??[]),names=new Map(project.components.map(item=>[item.id,item.displayName??item.name]));
  const used=new Set(project.pages.find(page=>page.id===ref.pageId)?.instances.map(layer=>layer.versionId));
  const components=new Map();
  for(const version of project.versions){
   if(!names.has(version.componentId))continue;
   let component=components.get(version.componentId);
   if(!component){
    component={id:version.componentId,name:names.get(version.componentId),versions:[]};
    components.set(component.id,component);
   }
   const {id,width,height,sha256}=version;
   component.versions.push({id,width,height,sha256,used:used.has(id),number:component.versions.length+1});
  }
  return [...components.values()].map(component=>({...component,versions:component.versions.filter(version=>!removed.has(version.id)).reverse()}))
   .filter(component=>component.versions.length);
 }

 function openAssetChoice(){
  if(replacePicture.disabled||replacePicture.hidden)return;
  const layer=snapshot.layout.layers.find(layer=>layer.id===selectedId);
  const assets=projectAssets();
  const current=snapshot.assets.find(asset=>asset.versionId===layer.versionId);
  const matched=assets.find(component=>component.id===layer.componentId||
   component.versions.some(version=>version.sha256&&version.sha256===current?.sha256));
  assetChoice={layerId:layer.id,assets};
  const option=(value,name)=>Object.assign(make('option',null,name),{value});
  assetSelect.replaceChildren(...assets.map(component=>option(component.id,component.name)));
  assetSelect.value=matched?.id??assets[0]?.id??'';
  assetLabel.hidden=versionLabel.hidden=!assets.length;
  assetStatus.textContent=assets.length?'':'工程里暂无可选素材，可选择本地 PNG。';
  renderAssetVersions(current?.sha256);
  clearTimeout(timer);
  replaceDialog.showModal();
  (assets.length?assetSelect:localAsset).focus();
 }

 function renderAssetVersions(currentDigest){
  const versions=assetChoice.assets.find(component=>component.id===assetSelect.value)?.versions??[];
  versionSelect.replaceChildren(...versions.map(version=>Object.assign(make('option',null,
   `版本 ${version.number} · ${version.width} × ${version.height}${version.used?' · 本界面使用':''}`),{value:version.id})));
  versionSelect.value=versions.find(version=>currentDigest&&currentDigest===version.sha256)?.id??versions[0]?.id??'';
  renderAssetPreview();
 }

 function assetUrl(versionId){
  return '/api/projects/'+ref.projectId+'/assets/'+versionId;
 }

 function renderAssetPreview(){
  applyAsset.disabled=!versionSelect.value;
  assetPreview.hidden=!versionSelect.value;
  if(versionSelect.value){
   assetStatus.textContent='';
   assetPreview.src=assetUrl(versionSelect.value);
  }
 }

 function closeAssetChoice(){
  replaceDialog.close();assetChoice=undefined;
  replacePicture.focus();scheduleAutosave();
 }

 async function replaceFromProject(){
  if(uploading||busy||!assetChoice||!versionSelect.value)return;
  const target=snapshot.layout.layers.find(layer=>layer.id===assetChoice.layerId);
  if(target?.type!=='image'||layerIsLocked(snapshot.layout,target))return;
  const versionId=versionSelect.value,project=getProject();
  if(project?.id!==ref.projectId||!project.versions.some(item=>item.id===versionId)||project.libraryTrash?.includes(versionId)){
   assetStatus.textContent='所选版本已移除，请返回重新选择。';return;
  }
  const current=turn;
  uploading=true;changeControls();
  for(const control of [assetSelect,versionSelect,applyAsset,cancelAsset,localAsset])control.disabled=true;
  assetStatus.textContent='正在读取所选素材…';
  try{
   const {png}=await loadLayerImage({versionId,url:assetUrl(versionId)});
   if(current!==turn)return;
   updatePicture(png,target);
   closeAssetChoice();viewport.focus();
  }catch(error){if(current===turn)assetStatus.textContent='更换失败：'+error.message;}
  finally{
   if(current===turn){
    uploading=false;
    for(const control of [assetSelect,versionSelect,applyAsset,cancelAsset,localAsset])control.disabled=false;
    changeControls();scheduleAutosave();
   }
  }
 }

 function chooseImage(layerId){
  replacementLayerId=layerId;clearTimeout(timer);file.click();
 }

 function updatePicture(png,target,fileName){
  const header=atob(png.slice(0,32));
  if(header.length<24||header.slice(12,16)!=='IHDR')throw new Error('请选择完整的 PNG 图片。');
  const dimension=offset=>[0,1,2,3].reduce((value,index)=>value*256+header.charCodeAt(offset+index),0);
  const width=dimension(16),height=dimension(20),id=crypto.randomUUID();
  if(Math.min(width,height)<1||Math.max(width,height)>8192)throw new Error('请选择长边不大于 8192 像素的 PNG。');
  checkpoint();
  uploads.set(id,{id,png,componentId:target?.componentId??id});
  pictures.set(id,'data:image/png;base64,'+png);
  if(target)target.versionId=id;
  else{
   const scale=Math.min(1,snapshot.layout.width/width,snapshot.layout.height/height);
   snapshot.layout.layers.push({id,type:'image',name:fileName.slice(0,120),componentId:id,versionId:id,
    x:0,y:0,width:Math.max(1,width*scale),height:Math.max(1,height*scale),rotation:0,visible:true,locked:false});
  }
  select(target?.id??id);markChanged();
 }

 file.oncancel=()=>{replacementLayerId=undefined;scheduleAutosave();};
 file.onchange=async()=>{
  const selected=file.files?.[0];
  file.value='';
  const targetId=replacementLayerId;replacementLayerId=undefined;
  if(!selected||busy||uploading){scheduleAutosave();return;}
  const target=snapshot.layout.layers.find(layer=>layer.id===targetId);
  if(targetId&&(target?.type!=='image'||layerIsLocked(snapshot.layout,target)))return;
  const current=turn;
  uploading=true;changeControls();
  try{
   const png=await readEditorPng(selected);
   if(current!==turn)return;
   updatePicture(png,target,selected.name);viewport.focus();
  }catch(error){if(current===turn)status.textContent=error.message;}
  finally{if(current===turn){uploading=false;changeControls();scheduleAutosave();}}
 };

 async function save(branch){
  if(!snapshot||busy||uploading||drag||replaceDialog.open||!root.open)return false;
  clearTimeout(timer);
  if(!branch&&!changed&&!repairPending)return true;
  const operation=branch?'/branch':'/save';
  if(operationId?.action!==operation)operationId={action:operation,id:crypto.randomUUID()};
  busy=true;changeControls();status.textContent='正在保存图层…';
  try{
   const layers=snapshot.layout.layers;
   const savedIds=new Set(JSON.parse(savedState).layers.map(layer=>layer.id));
   const restore=layers.filter(layer=>!savedIds.has(layer.id)&&historySources.has(layer.id)).map(layer=>historySources.get(layer.id));
   const available=new Set([...savedAssets,...restore.map(item=>item.asset?.versionId)]);
   const assets=new Map(layers.filter(layer=>layer.type==='image'&&!available.has(layer.versionId)).map(layer=>[layer.versionId,layer]));
   const images=await Promise.all([...assets].map(async ([id,layer])=>{
    if(uploads.has(id))return uploads.get(id);
    const {png}=await loadLayerImage({versionId:id,url:pictures.get(id)});
    return {id,png,componentId:layer.componentId};
   }));
   const result=await api(layerVersionRoute(ref)+operation,{operationId:operationId.id,layers,groups:snapshot.layout.groups,
    images,restore});
   ref={...ref,nodeId:result.node.id,versionId:result.node.versionId};
   changed=false;repairPending=false;operationId=null;
   savedState=draft();
   savedAssets=new Set(layers.filter(layer=>layer.type==='image').map(layer=>layer.versionId));
   savedLocks=new Set(layers.filter(layer=>layerIsLocked(snapshot.layout,layer)).map(layer=>layer.id));
   if(!branch)renderSelection();
   status.textContent='图层已保存。';
   if(branch)root.close();
   await onSaved(result,branch,ref);
   return true;
  }catch(error){status.textContent='保存失败。'+error.message;return false;}
  finally{busy=false;changeControls();}
 }

 function leave(){
  if(close.disabled||closePrompt.open)return;
  if(!changed&&!repairPending){root.close();return;}
  clearTimeout(timer);
  closePrompt.showModal();keepEditing.focus();
 }
 closePrompt.oncancel=event=>{event.preventDefault();event.stopPropagation();keepEditing.onclick();};
 root.onclose=()=>{
  turn++;clearTimeout(timer);observer?.disconnect();
  snapshot=null;past.length=0;future.length=0;uploads.clear();pictures.clear();historySources.clear();
  if(focus?.isConnected)focus.focus();
  else if(focus?.id)document.getElementById(focus.id)?.focus();
  onClose?.();
 };
 root.oncancel=event=>{event.preventDefault();return leave();};
 root.onkeydown=event=>{
  event.stopPropagation();
  if(closePrompt.open||replaceDialog.open||event.altKey||event.isComposing||!(event.ctrlKey||event.metaKey))return;
  const key=event.key.toLowerCase();
  if(key==='s'){event.preventDefault();return save(false);}
  if(key!=='z'&&(key!=='y'||!event.ctrlKey||event.shiftKey))return;
  event.preventDefault();
  if(event.repeat)return;
  if(key==='y'||event.shiftKey)restoreHistory(future,past);
  else restoreHistory(past,future);
 };
 window.addEventListener('beforeunload',event=>{
  if(root.open&&(changed||busy||drag?.members)){event.preventDefault();event.returnValue='';}
 });
 return {async open(target){
  if(root.open)return;
  const current=++turn;
  ref={projectId:target.projectId,pageId:target.pageId,nodeId:target.node.id,versionId:target.node.versionId};
  snapshot=null;focus=document.activeElement;changed=false;repairPending=false;busy=false;uploading=false;operationId=null;drag=null;selection=[];
  multiSelect=false;multi.setAttribute('aria-pressed','false');replacementLayerId=undefined;
  view={x:0,y:0,scale:1,fitted:true};
  zoomLabel.textContent='';
  pictures.clear();uploads.clear();design.replaceChildren();list.replaceChildren();fields.hidden=true;textForm.hidden=true;exportLayer.hidden=true;replacePicture.hidden=true;
  help.textContent='';
  selectionMessage.hidden=true;
  title.textContent=target.node.name+' · 编辑此节点分层';
  status.textContent='正在读取保存的图层…';
  changeControls();root.showModal();observer?.observe(viewport);close.focus();
  try{
   const value=await api(layerVersionRoute(ref)+'/layers?history=1');
   if(current!==turn)return;
   snapshot=value;
   const {layers,groups=[]}=snapshot.layout;
   const assets=new Map(value.assets.map(({url,...asset})=>[asset.versionId,asset]));
   for(const layer of layers){
    const asset=assets.get(layer.versionId),signature=value.history[layer.id];
    historySources.set(layer.id,{layer:structuredClone(layer),asset,signature});
   }
   savedLocks=new Set(layers.filter(layer=>layerIsLocked(snapshot.layout,layer)).map(layer=>layer.id));
   // Draft repair for older saves whose groups lost a member or were split by layer moves.
   const organization={instances:layerStackUnits(layers).flatMap(unit=>unit.layers),groups};
   setOrganization(organization);
   repairPending=groups.length!==organization.groups.length||layers.some((layer,index)=>layer!==organization.instances[index]);
   savedState=draft();
   savedAssets=new Set(value.assets.map(asset=>asset.versionId));
   for(const asset of value.assets)pictures.set(asset.versionId,asset.url);
   fitDesign();
   select(value.layout.layers.at(-1)?.id);
   status.textContent=repairPending?'已整理旧分层稿的分组，保存可应用调整。':value.layout.width+' × '+value.layout.height+' 像素';
  }catch(error){if(current===turn)status.textContent='无法打开此分层稿。'+error.message;}
  finally{if(current===turn)changeControls();}
 }};
}
