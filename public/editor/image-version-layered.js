import {openRevisionDialog,rememberLayerOriginal,revisionNotice} from './manual-revision.js';
import {editLayers,layerIsLocked,layerStackUnits,removeDegenerateGroups,resizedLayerGeometry} from './layer-organization.js';
import {createLayerImagePicker,isLocked,layerFontFields,readLayerTextStyle,createLayerControls,targetFor,renderLayerProperties,createLayerCanvas,offerLayerMove,renderLayer,placeLayer,handleLayerShortcut} from './layer-controls.js';
import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {downloadLayerPng,edgeImageStyle,renderPagePreview,setupLayerExportMode} from './export-panel.js';
import {readEditorPng} from './scoped-references.js';
import {defaultImageVersionTextStyle} from './text-renderer.js';

function layerVersionRoute({projectId,pageId,nodeId,versionId}){
 return '/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas/nodes/'+nodeId+'/versions/'+versionId;
}

function loadLayerImage(asset){
 const headers=asset.url?.startsWith('/api/')?{'X-LayerScene-Token':document.querySelector('meta[name="editor-token"]').content}:undefined;
 return loadBatchLayoutAsset(asset,{headers});
}

export async function loadLayeredPreviewInput(api,layoutUrl){
 const snapshot=await api(layoutUrl);
 const assets=await Promise.all(snapshot.assets.filter(asset=>snapshot.layout.layers.some(layer=>
  layer.type==='image'&&layer.effectiveVisible&&layer.versionId===asset.versionId)).map(loadLayerImage));
 return {...snapshot,assets};
}

export async function renderLayeredImageVersion(api,layoutUrl,designSize){
 const snapshot=await loadLayeredPreviewInput(api,layoutUrl);
 if(designSize&&(designSize.width!==snapshot.layout.width||designSize.height!==snapshot.layout.height))
  throw new Error('设计尺寸已变化，请刷新画布再导出。');
 return renderPagePreview(snapshot);
}

export async function loadImageVersionPreview(api,identity,node){
 if(node?.preview.url&&!node.preview.layoutUrl)return node.preview;
 const route=layerVersionRoute(identity);
 try{return await api(route+'/preview-info');}
 catch(error){if(error.status!==404)throw error;}
 const png=await renderLayeredImageVersion(api,route+'/layers');
 return api(route+'/preview',{png});
}

export async function updateLayeredImageThumbnail(api,layoutUrl,snapshot){
 const png=await renderPagePreview(snapshot,{maxEdge:320});
 return api(layoutUrl.replace(/\/layers$/,'/thumbnail'),{png});
}

const layerEditorAutosaveDelay=2400;
const layerEditorHistoryLimit=50;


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
 const feedback=make('div','node-layer-feedback'),destination=make('span','node-layer-destination');
 const status=make('span','node-layer-status');
 feedback.append(destination,status);
 status.setAttribute('role','status');
 const viewport=make('div','node-layer-viewport'),stage=make('div','node-layer-stage'),design=make('div','node-layer-design');
 const area=make('div','node-layer-area');
 stage.append(design);
 area.append(stage);
 viewport.append(area);
 const toolbar=make('div','node-layer-toolbar');
 const fields=make('fieldset','node-layer-fields'),list=make('div','node-layer-list');
 list.setAttribute('aria-label','图层列表');
 const buttons=make('div','node-layer-actions');
 let ref,snapshot,selectedId,selection=[],changed=false,repairPending=false,busy=false,uploading=false,timer,operationId,focus,turn=0;
 let savedState,savedLocks,savedAssets,editingField,drag,replacementLayerId;
 let pendingMove;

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
 const zoomLabel=make('output','node-layer-zoom');
 zoomLabel.setAttribute('aria-label','画布缩放比例');
 const fitButton=button('node-layer-fit','适合窗口');
 const zoomIn=button('node-layer-zoom-in','＋'),zoomOut=button('node-layer-zoom-out','−');
 zoomIn.setAttribute('aria-label','放大画布');
 zoomOut.setAttribute('aria-label','缩小画布');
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
 const revisePicture=button('node-layer-revision','导入修订版',openRevision);
 revisePicture.setAttribute('aria-haspopup','dialog');
 const restorePicture=button('node-layer-parent','恢复上一版',restoreParent);
 const replacePicture=button('node-layer-replace-image','更换图片',openAssetChoice);
 replacePicture.setAttribute('aria-haspopup','dialog');
 const exportMode=setupLayerExportMode(make('select','node-layer-export-mode'));
 exportMode.setAttribute('aria-label','图片图层导出方式');
 const exportLayer=button('node-layer-export','导出此图层为 PNG',async()=>{
  if(exportLayer.disabled||exportLayer.hidden)return;
  const current=turn,layer=structuredClone(targetFor(organization(),selectedId)),mode=exportMode.value;
  exportLayer.disabled=true;
  try{
   const assets=layer.type==='image'?[
    await loadLayerImage({versionId:layer.versionId,url:pictures.get(layer.versionId)})
   ]:[];
   if(current!==turn)return;
   if(layer.type==='image'&&mode==='original')await rememberLayerOriginal(ref,layer,assetFor(layer.versionId),assets[0].png);
   await downloadLayerPng(layer,assets,layer.name,mode);
   if(current===turn)status.textContent='已开始下载此图层 PNG。';
  }catch(error){if(current===turn)status.textContent='导出图层失败：'+error.message;}
  finally{if(current===turn)exportLayer.disabled=false;}
 });

 buttons.append(saveButton,branchButton);
 const name=property('名称','node-layer-name','text');
 name.maxLength=120;
 const grid=document.getElementById('properties-form').querySelector('.property-grid').cloneNode(true);
 fields.append(grid);
 const {x,y,width,height,rotation}=fields.elements;
 const visible=property('显示图层','node-layer-visible','checkbox');
 const locked=property('锁定图层','node-layer-locked','checkbox');
 const gray=property('程序置灰','node-layer-gray','checkbox');
 const interactionLabel=make('label',null,'点击行为');
 const interaction=make('select','node-layer-interactable');
 for(const [value,title] of [['','待核对'],['true','可点击'],['false','不可点击']]){
  const option=make('option',null,title);option.value=value;interaction.append(option);
 }
 interactionLabel.append(interaction);fields.append(interactionLabel);
 const props=[['name',name],['x',x],['y',y],['width',width],['height',height],['rotation',rotation],['visible',visible],['locked',locked]];
 for(const [key,input] of props){
  input.id='node-layer-'+key;
  input.onblur=()=>{if(editingField===input)editingField=null;};
 }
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
 const addActions=make('div');
 addActions.className='layer-add-actions';addActions.append(addPicture,addText,file);
 list.className='layer-edit-list';
 const propertiesTitle=make('h3',null,'图层属性'),selectionMessage=make('p','node-layer-selection-message');
 propertiesTitle.className='layer-edit-properties-title';selectionMessage.className='muted';
 const imageActions=make('div');imageActions.className='layer-add-actions layer-image-actions';
 imageActions.append(revisePicture,restorePicture,replacePicture,exportMode,exportLayer);
 sidebar.append(heading,addActions,list,propertiesTitle,selectionMessage,textForm,fields,imageActions);
 const controls=createLayerControls({list,historyBar:toolbar,prefix:'node-layer-',getPage:organization,
  getSelection:()=>selection,select,mutate:applyCommand,savedLock:layer=>savedLocks.has(layer.id),
  blocked:()=>busy||uploading||!!drag||!snapshot,
  history:action=>action==='undo'?restoreHistory(past,future):restoreHistory(future,past)});
 const {toolbar:layerTools,undo,redo,help}=controls;
 toolbar.append(zoomOut,zoomLabel,zoomIn,fitButton);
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
  if(await save(false))dismiss();
  else close.focus();
 });
 const discard=button('node-layer-close-discard','放弃修改并关闭',()=>{
  closePrompt.close();dismiss();
 });
 promptActions.append(keepEditing,discard,saveAndClose);
 closePrompt.append(promptTitle,make('p',null,'关闭前要保存本次修改吗？'),promptActions);
 const picker=createLayerImagePicker({prefix:'node-layer',trigger:replacePicture,onClose:scheduleAutosave,
  onLocal:({instanceId})=>chooseImage(instanceId),onVersion:replaceFromProject});
 const replaceDialog=picker.dialog;
 root.append(header,toolbar,feedback,body,closePrompt,replaceDialog);
 document.body.append(root);

 function property(label,id,type){
  const field=make('label'),input=make('input',id),caption=make('span',null,label);
  input.type=type;
  if(type==='checkbox')field.append(input,caption);
  else field.append(caption,input);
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
  revisePicture.disabled=restorePicture.disabled=blocked||replacePicture.dataset.locked==='true';
  replacePicture.disabled=blocked||replacePicture.dataset.locked==='true';
  zoomIn.disabled=zoomOut.disabled=fitButton.disabled=blocked;
  undo.disabled=blocked||!past.length&&!syncEntry('undo');
  redo.disabled=blocked||!future.length&&!syncEntry('redo');
  // 删除或保存会禁用当前按钮，浏览器可能把焦点移回页面。
  if(root.open&&!blocked&&document.activeElement===document.body)viewport.focus({preventScroll:true});
 }

 const canvas=createLayerCanvas({
  viewport,area,stage,items:design,capture:viewport,zoomLabel,zoomIn,zoomOut,fitButton,fields:{x,y},
  getPage:()=>snapshot&&({...organization(),width:snapshot.layout.width,height:snapshot.layout.height}),
  controls,select:(id,additive)=>select(id,additive,true),getSelection:()=>selection,report:message=>{status.textContent=message;},
  doubleClick(layer){
   select(layer.id);
   if(layer.type!=='text')return;
   if(isLocked(organization(),layer)){status.textContent='图层已锁定，请先解锁后编辑。';return;}
   textFields.content.focus();textFields.content.select();
  },
  blocked:()=>!snapshot||drag||busy||uploading,
  dragState(active){
   drag=active;changeControls();
   if(active)clearTimeout(timer);else scheduleAutosave();
  },
  commit({ids,members,dx,dy}){
   // 自动保存前对同一批图层的连续微调可以一起重放。混合编辑保留完整本地草稿。
   const previous=pendingMove;
   const same=previous&&ids.length===previous.ids.length&&ids.every(id=>previous.ids.includes(id));
   checkpoint();
   for(const member of members){member.x+=dx;member.y+=dy;}
   const independent=!changed;
   markChanged();
   if(changed&&(independent||same))pendingMove={ids,members,dx:dx+(previous?.dx??0),dy:dy+(previous?.dy??0)};
  }
 });
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>{if(snapshot&&canvas.fitted&&!drag)canvas.restore();}):null;

 function alignImage(item,layer){
  const image=item.querySelector('img');
  const asset=snapshot.assets.find(a=>a.versionId===layer.versionId);
  if(!image||asset?.qualityRule!=='edge-trim')return;
  Object.assign(image.style,edgeImageStyle(layer,asset)??{width:'',height:'',transformOrigin:'',transform:''});
 }

 function renderStage(){
  design.replaceChildren();
  if(!snapshot)return;
  for(const layer of snapshot.layout.layers){
   if(layer.visible===false||snapshot.layout.groups.some(group=>group.id===layer.groupId&&group.visible===false))continue;
   const item=button(null);
   item.dataset.layerId=layer.id;
   item.setAttribute('aria-pressed',String(selection.includes(layer.id)||selection.includes(layer.groupId)));
   if(layerIsLocked(snapshot.layout,layer)){
    item.className='node-layer-locked';
    item.title='图层已锁定，请在图层面板解锁后移动。';
   }
   renderLayer(item,layer,{name:layer.name,url:pictures.get(layer.versionId),onError:()=>{
    if(item.isConnected)status.textContent='素材缺失或无法显示：'+layer.name;
   }});
   if(layer.type==='image')alignImage(item,layer);
   canvas.bind(item,layer);
   design.append(item);
  }
 }

 // 输入属性时只刷新有关图层，避免反复装载其他图层的 PNG。
 function updateStageLayers(layers){
  const changed=new Map(layers.map(layer=>[layer.id,layer]));
  for(const item of design.children){
   const layer=changed.get(item.dataset.layerId);
   if(!layer)continue;
   if(layer.type==='text'){
    item.replaceChildren();
    renderLayer(item,layer,{name:layer.name});
   }else{
    placeLayer(item,layer);
    alignImage(item,layer);
    item.setAttribute('aria-label',layer.name);
    item.querySelector('img').alt=layer.name;
   }
  }
 }

 function select(id,additive=false,keepStage=false){
  selection=!additive?(id?[id]:[]):selection.includes(id)?selection.filter(item=>item!==id):[...selection,id];
  renderSelection(keepStage);
 }

 function organization(){
  return {instances:snapshot.layout.layers,groups:snapshot.layout.groups};
 }

 function renderSelection(keepStage=false){
  editingField=null;
  selectedId=selection.at(-1);
  const page=organization();
  const layer=renderLayerProperties({page,selection,message:selectionMessage,fields,textForm});
  const groupSelected=layer?.type==='group';
  const members=groupSelected?page.instances.filter(item=>item.groupId===layer.id):[];
  replacePicture.hidden=layer?.type!=='image';
  replacePicture.dataset.locked=String(!!layer&&isLocked(page,layer));
  replacePicture.disabled=replacePicture.dataset.locked==='true';
  revisePicture.hidden=replacePicture.hidden;
  revisePicture.disabled=restorePicture.disabled=replacePicture.disabled;
  restorePicture.hidden=replacePicture.hidden||!assetFor(layer.versionId)?.parentVersionId;
  replacePicture.title=replacePicture.disabled?'解锁图片图层后可以更换图片。':'';
  exportLayer.hidden=!layer||groupSelected;
  exportMode.hidden=exportLayer.hidden||layer.type!=='image';
  gray.parentElement.hidden=interactionLabel.hidden=!layer?.placementId;
  if(layer?.placementId){
   const related=layer.controlId?page.instances.filter(item=>item.controlId===layer.controlId):[layer];
   gray.disabled=isLocked(page,layer);
   interaction.disabled=related.some(item=>isLocked(page,item));
   gray.checked=!!layer.presentation?.grayscale;
   interaction.value=String(layer.interactable??'');
   gray.onchange=()=>{
    if(gray.disabled||busy||uploading||drag)return;
    checkpoint();layer.presentation={...layer.presentation,grayscale:gray.checked?1:0};
    renderStage();markChanged();
   };
   interaction.onchange=()=>{
    if(interaction.disabled||busy||uploading||drag)return;
    checkpoint();
    for(const target of related)target.interactable=interaction.value===''?null:interaction.value==='true';
    markChanged();
   };
  }
  if(layer){
   for(const [key,input] of props){
    if(input.type==='checkbox')input.checked=key==='locked'?layer.locked===true:layer.visible!==false;
    else if(key==='name'){input.value=layer.name;input.disabled=groupSelected||isLocked(page,layer);}
    input.oninput=()=>{
     if(busy||uploading||drag||input.disabled)return;
     const value=input.type==='checkbox'?input.checked:input.type==='number'?Number(input.value):input.value;
     if(input.type==='number'&&(!input.value||!Number.isFinite(value)))return;
     if(key==='name'&&!value.trim())return;
     const previous=input.type==='checkbox'?(key==='locked'?layer.locked===true:layer.visible!==false):
      groupSelected?targetFor(page,layer.id)[key]:layer[key];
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
     }else{
      if(key==='width'||key==='height'){
       if(!(value>0))return;
       Object.assign(layer,resizedLayerGeometry(layer,key==='width'?value:layer.width,key==='height'?value:layer.height));
      }
      layer[key]=value;
     }
     markChanged();
     if(input.type!=='checkbox')updateStageLayers(groupSelected?members:[layer]);
     if(key==='name')controls.render();
    };
   }
   if(layer.type==='text')editTextFields(layer);
  }
  controls.render();
  if(!keepStage)return renderStage();
  for(const item of design.children){
   const member=targetFor(page,item.dataset.layerId);
   item.setAttribute('aria-pressed',String(selection.includes(member.id)||selection.includes(member.groupId)));
  }
 }

 function editTextFields(layer){
  for(const input of textFields){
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
    markChanged();updateStageLayers([layer]);
   };
  }
 }

 function setOrganization(organization){
  removeDegenerateGroups(organization,{preserveState:true});
  snapshot.layout.layers=organization.instances;
  snapshot.layout.groups=organization.groups;
 }

 function applyCommand(command){
  const {action}=command,page=structuredClone(organization());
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
 function historyEntry(){
  return {state:draft(),selection,images:snapshot.layout.layers.filter(layer=>layer.type==='image').map(layer=>layer.versionId)};
 }
 function checkpoint(){
  past.push(historyEntry());
  const trim=past.length>layerEditorHistoryLimit;
  if(trim)past.shift();
  if(trim||future.length){
   // 此刻最近一项是当前布局，新编辑会舍弃重做分支。已签名的恢复记录只引用服务端素材。
   const retained=new Set(past.flatMap(entry=>entry.images));
   for(const id of pictures.keys())if(!retained.has(id)){pictures.delete(id);uploads.delete(id);}
  }
  future.length=0;
  editingField=null;
 }
 function syncEntry(direction){
  if(changed||!ref||!snapshot)return;
  const project=getProject();
  return project?.revisionSync?.find(entry=>entry.applied===(direction==='undo')&&entry.revision===project.revision&&
   entry.changes.some(item=>item.pageId===ref.pageId&&item.nodeId===ref.nodeId));
 }
 async function loadSyncedProject(project,syncId){
  const node=project.pages.find(item=>item.id===ref.pageId).imageVersionCanvas?.nodes.find(item=>item.id===ref.nodeId);
  const graph=node?null:await api('/api/projects/'+ref.projectId+'/pages/'+ref.pageId+'/image-version-canvas');
  const next=node??graph.nodes.find(item=>item.id===ref.nodeId);
  const updated={...ref,versionId:next.versionId};
  const value=await api(layerVersionRoute(updated)+'/layers?history=1');
  ref=updated;
  past.length=0;future.length=0;uploads.clear();pictures.clear();historySources.clear();
  loadSnapshot(value);
  select(selectedId);
  await onSaved({syncedProject:project},false,ref);
  status.textContent=project.revisionSync.find(entry=>entry.operationId===syncId).applied?
   revisionNotice(project,syncId):'已撤销整次同步，原引用已恢复。';
 }
 async function restoreHistory(from,to){
  if(busy||uploading||drag)return;
  if(!from.length){
   const action=from===past?'undo':'redo',entry=syncEntry(action);
   if(!entry)return;
   busy=true;changeControls();
   try{
    const project=await api('/api/projects/'+ref.projectId+'/'+action,{syncId:entry.operationId,expectedRevision:entry.revision});
    await loadSyncedProject(project,entry.operationId);
   }catch(error){status.textContent=error.message;}
   finally{busy=false;changeControls();}
   return;
  }
  to.push(historyEntry());
  const entry=from.pop();
  Object.assign(snapshot.layout,JSON.parse(entry.state));
  selection=entry.selection;renderSelection();viewport.focus();markChanged();
 }
 function scheduleAutosave(){
  clearTimeout(timer);
  if(changed&&!drag&&!closePrompt.open&&!replaceDialog.open)timer=setTimeout(()=>{if(changed)void save(false);},layerEditorAutosaveDelay);
 }
 function markChanged(){
  pendingMove=null;
  changed=draft()!==savedState;operationId=null;
  status.textContent=changed?'有未保存的修改。':repairPending?'保存可应用旧分层稿的分组调整。':'图层已保存。';
  changeControls();scheduleAutosave();
 }

 function assetFor(id){
  return snapshot.assets.find(item=>item.versionId===id)??snapshot.revisionHistory?.find(item=>item.versionId===id);
 }

 function restoreParent(){
  if(restorePicture.disabled||restorePicture.hidden)return;
  const layer=targetFor(organization(),selectedId),parent=assetFor(assetFor(layer.versionId)?.parentVersionId);
  if(!parent)return;
  checkpoint();
  pictures.set(parent.versionId,'/api/projects/'+ref.projectId+'/image-version-canvas/assets/'+parent.sha256+'.png');
  layer.versionId=parent.versionId;
  select(layer.id);markChanged();
 }

 async function openRevision(){
  if(revisePicture.disabled||revisePicture.hidden)return;
  if(changed&&!await save(false))return;
  const layer=targetFor(organization(),selectedId),parent=assetFor(layer.versionId);
  clearTimeout(timer);
  openRevisionDialog({target:ref,layer,parent,onClose:scheduleAutosave,
   load:async()=>(await loadLayerImage({versionId:layer.versionId,url:pictures.get(layer.versionId)})).png,
   inspect:input=>api(layerVersionRoute(ref)+'/inspect-revision',input),
   apply:async({png,operationId:id,...revision},preview)=>{
    if(revision.sync){
     busy=true;changeControls();
     try{
      const project=await api(layerVersionRoute(ref)+'/sync-revision',{...revision,png,operationId:id});
      await loadSyncedProject(project,id);
     }finally{busy=false;changeControls();}
     return;
    }
    checkpoint();
    uploads.set(id,{id,componentId:layer.componentId,png,revision});
    pictures.set(id,'data:image/png;base64,'+png);
    Object.assign(layer,preview.frames[revision.mode],{versionId:id});
    select(layer.id);markChanged();
   }});
 }

 function openAssetChoice(){
  if(replacePicture.disabled||replacePicture.hidden)return;
  const layer=snapshot.layout.layers.find(layer=>layer.id===selectedId);
  const current=snapshot.assets.find(asset=>asset.versionId===layer.versionId);
  clearTimeout(timer);
  picker.open(getProject(),ref.pageId,layer,current?.sha256);
 }

 async function replaceFromProject({instanceId},versionId){
  const target=snapshot.layout.layers.find(layer=>layer.id===instanceId);
  if(target?.type!=='image'||layerIsLocked(snapshot.layout,target))throw new Error('请先解锁图片图层。');
  const project=getProject();
  if(project?.id!==ref.projectId||!project.versions.some(item=>item.id===versionId)||project.libraryTrash?.includes(versionId))
   throw new Error('所选版本已移除，请返回重新选择。');
  const current=turn;
  uploading=true;changeControls();
  try{
   const image=await api('/api/projects/'+ref.projectId+'/layers',{action:'read-image',versionId});
   if(current===turn)updatePicture(image,target);
  }finally{
   if(current===turn){uploading=false;changeControls();}
  }
 }

 function chooseImage(layerId){
  replacementLayerId=layerId;clearTimeout(timer);file.click();
 }

 function updatePicture({png,width,height},target,fileName){
  const id=crypto.randomUUID();
  checkpoint();
  // 已落盘或可恢复的实例沿用组件归属。尚未保存的新图层以首次提交的图片建立组件。
  const linked=target&&(historySources.get(target.id)?.asset?.componentId===target.componentId||
   JSON.parse(savedState).layers.some(layer=>layer.componentId===target.componentId));
  const componentId=linked?target.componentId:id;
  uploads.set(id,{id,png,componentId});
  pictures.set(id,'data:image/png;base64,'+png);
  if(target)Object.assign(target,{versionId:id,componentId});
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
   const size=await api('/api/projects/'+ref.projectId+'/layers',{action:'read-image',png});
   if(current!==turn)return;
   updatePicture({...size,png},target,selected.name);viewport.focus();
  }catch(error){if(current===turn)status.textContent=error.message;}
  finally{if(current===turn){uploading=false;changeControls();scheduleAutosave();}}
 };

 function rememberHistory(value){
  const assets=new Map(value.assets.map(({url,...asset})=>[asset.versionId,asset]));
  for(const layer of value.layout.layers){
   const asset=assets.get(layer.versionId),signature=value.history[layer.id];
   historySources.set(layer.id,{layer:structuredClone(layer),asset,signature});
  }
 }

 function loadSnapshot(value){
  snapshot=value;
  const {layers,groups=[]}=snapshot.layout;
  rememberHistory(value);
  savedLocks=new Set(layers.filter(layer=>layerIsLocked(snapshot.layout,layer)).map(layer=>layer.id));
  const organization={instances:layerStackUnits(layers).flatMap(unit=>unit.layers),groups};
  setOrganization(organization);
  repairPending=groups.length!==organization.groups.length||layers.some((layer,index)=>layer!==organization.instances[index]);
  savedState=draft();
  savedAssets=new Set([...value.assets,...(value.revisionHistory??[])].map(asset=>asset.versionId));
  for(const asset of value.assets)pictures.set(asset.versionId,asset.url);
  changed=false;pendingMove=null;operationId=null;
 }

 async function reviewMove(move,current){
  const graph=await api('/api/projects/'+ref.projectId+'/pages/'+ref.pageId+'/image-version-canvas');
  const latest=graph.nodes.find(node=>node.id===ref.nodeId);
  if(!latest||latest.versionId===ref.versionId||current!==turn)return false;
  const next={...ref,versionId:latest.versionId};
  const value=await api(layerVersionRoute(next)+'/layers?history=1');
  if(current!==turn||value.layout.width!==snapshot.layout.width||value.layout.height!==snapshot.layout.height)return false;
  ref=next;
  past.length=0;future.length=0;uploads.clear();pictures.clear();historySources.clear();
  loadSnapshot(value);
  selection=move.ids.filter(id=>targetFor(organization(),id));
  renderSelection();
  offerLayerMove(status,'node-layer-',organization(),move,()=>{
   if(busy||uploading||drag||changed)return;
   selection=move.ids;
   applyCommand({action:'move',ids:move.ids,dx:move.dx,dy:move.dy});
   if(changed)pendingMove=move;
  });
  return true;
 }

 async function save(branch){
  if(!snapshot||busy||uploading||drag||replaceDialog.open||!root.open)return false;
  clearTimeout(timer);
  if(!branch&&!changed&&!repairPending)return true;
  const current=turn,operation=branch?'/branch':'/save';
  if(operationId?.action!==operation)operationId={action:operation,id:crypto.randomUUID()};
  busy=true;changeControls();status.textContent='正在保存图层，画布暂时只读。';
  try{
   const layers=snapshot.layout.layers;
   const savedIds=new Set(JSON.parse(savedState).layers.map(layer=>layer.id));
   const retained=new Set(layers.map(layer=>layer.id));
   // 新增的图层在首次打开时没有签名。移除前从当前已保存版核对归属。
   if(!branch&&[...savedIds].some(id=>!retained.has(id)&&!historySources.has(id)))
    rememberHistory(await api(layerVersionRoute(ref)+'/layers?history=1'));
   const restore=layers.filter(layer=>!savedIds.has(layer.id)&&historySources.has(layer.id)).map(layer=>historySources.get(layer.id));
   const available=new Set([...savedAssets,...restore.map(item=>item.asset?.versionId)]);
   const assets=new Map(layers.filter(layer=>layer.type==='image'&&!available.has(layer.versionId)).map(layer=>[layer.versionId,layer]));
   const images=await Promise.all([...assets].map(async ([id,layer])=>{
    if(uploads.has(id))return uploads.get(id);
    const {png}=await loadLayerImage({versionId:id,url:pictures.get(id)});
    return {id,png,componentId:layer.componentId};
   }));
   // 为布局与恢复记录预留请求空间。各图单独核对，最后一次性提交版次。
   const split=images.reduce((size,image)=>size+image.png.length,0)>24*1024*1024;
   if(split){
    const receipts=operationId.receipts??=new Map();
    for(const [index,image] of images.entries()){
     if(!receipts.has(image.id))receipts.set(image.id,
      await api(layerVersionRoute(ref)+'/upload-image',{operationId:operationId.id,...image}));
     images[index]={...receipts.get(image.id),revision:image.revision};
    }
   }
   const {width,height}=snapshot.layout;
   const result=await api(layerVersionRoute(ref)+operation,{operationId:operationId.id,designSize:{width,height},layers,groups:snapshot.layout.groups,
    images,restore}).catch(error=>{delete operationId.receipts;throw error;});
   ref={...ref,nodeId:result.node.id,versionId:result.node.versionId};
   changed=false;repairPending=false;operationId=null;pendingMove=null;
   savedState=draft();
   snapshot.assets=result.assets;
   snapshot.revisionHistory=result.revisionHistory;
   savedAssets=new Set([...result.assets,...(result.revisionHistory??[])].map(asset=>asset.versionId));
   restorePicture.hidden=replacePicture.hidden||!assetFor(targetFor(organization(),selectedId)?.versionId)?.parentVersionId;
   savedLocks=new Set(layers.filter(layer=>layerIsLocked(snapshot.layout,layer)).map(layer=>layer.id));
   // 保存会更新锁定状态和下一次输入的撤销边界，画布仍显示刚提交的草稿。
   if(!branch){editingField=null;controls.sync();}
   status.textContent='图层已保存。';
   if(branch)dismiss();
   await onSaved(result,branch,ref);
   return true;
  }catch(error){
   if(current===turn&&!branch&&pendingMove&&error.status===409){
    try{if(await reviewMove(pendingMove,current))return false;}
    catch(reviewError){error=reviewError;}
   }
   if(current===turn)status.textContent='保存失败。'+error.message;
   return false;
  }
  finally{if(current===turn){busy=false;changeControls();}}
 }

 function leave(){
  if(close.disabled||closePrompt.open)return;
  if(!changed&&!repairPending){dismiss();return;}
  clearTimeout(timer);
  closePrompt.showModal();keepEditing.focus();
 }
 closePrompt.oncancel=event=>{event.preventDefault();event.stopPropagation();keepEditing.onclick();};
 function dismiss(){
  // 原生 close 事件异步派发，快速重开时必须先结束本次编辑。
  root.close();
  turn++;clearTimeout(timer);observer?.disconnect();
  snapshot=null;past.length=0;future.length=0;uploads.clear();pictures.clear();historySources.clear();
  if(focus?.isConnected)focus.focus();
  else if(focus?.id)document.getElementById(focus.id)?.focus();
  onClose?.();
 }
 root.oncancel=event=>{event.preventDefault();return leave();};
 root.onkeydown=event=>{
  event.stopPropagation();
  if(closePrompt.open||replaceDialog.open)return;
  return handleLayerShortcut(event,{save:()=>save(false),remove:()=>controls.dispatch('delete'),
   history:action=>controls[action].onclick()});
 };
 window.addEventListener('beforeunload',event=>{
  if(root.open&&(changed||busy||drag)){event.preventDefault();event.returnValue='';}
 });
 return {async open(target){
  if(root.open)return;
  const current=++turn;
  ref={projectId:target.projectId,pageId:target.pageId,nodeId:target.node.id,versionId:target.node.versionId};
  snapshot=null;focus=document.activeElement;changed=false;repairPending=false;busy=false;uploading=false;operationId=null;drag=null;selection=[];
  controls.reset();replacementLayerId=undefined;
  zoomLabel.textContent='';
  pictures.clear();uploads.clear();design.replaceChildren();list.replaceChildren();fields.hidden=true;textForm.hidden=true;exportLayer.hidden=true;exportMode.hidden=true;replacePicture.hidden=revisePicture.hidden=restorePicture.hidden=true;
  help.textContent='';
  selectionMessage.hidden=true;
  title.textContent=target.node.name+' · 编辑此节点分层';
  destination.textContent='节点「'+target.node.name+'」 · ';
  status.textContent='正在读取保存的图层…';
  changeControls();root.showModal();observer?.observe(viewport);close.focus();
  try{
   const value=await api(layerVersionRoute(ref)+'/layers?history=1');
   if(current!==turn)return;
   loadSnapshot(value);
   canvas.restore();
   select(value.layout.layers.at(-1)?.id);
   status.textContent=repairPending?'已整理旧分层稿的分组，保存可应用调整。':value.layout.width+' × '+value.layout.height+' 像素';
  }catch(error){if(current===turn)status.textContent='无法打开此分层稿。'+error.message;}
  finally{if(current===turn)changeControls();}
 }};
}
