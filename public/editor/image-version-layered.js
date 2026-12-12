import {editLayers,layerIsLocked,layerStackUnits,removeDegenerateGroups} from './layer-organization.js';
import {isLocked,layerFontFields,readLayerTextStyle,createLayerControls,targetFor,renderLayerProperties,createLayerCanvas,renderLayer,placeLayer,handleLayerShortcut} from './layer-controls.js';
import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {downloadLayerPng,renderPagePreview} from './export-panel.js';
import {readEditorPng} from './scoped-references.js';
import {defaultImageVersionTextStyle} from './text-renderer.js';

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
 let savedState,savedLocks,savedAssets,editingField,drag,replacementLayerId,assetChoice;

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
 const replacePicture=button('node-layer-replace-image','更换图片',openAssetChoice);
 replacePicture.setAttribute('aria-haspopup','dialog');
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

 buttons.append(saveButton,branchButton);
 const name=property('名称','node-layer-name','text');
 name.maxLength=120;
 const grid=document.getElementById('properties-form').querySelector('.property-grid').cloneNode(true);
 fields.append(grid);
 const {x,y,width,height,rotation}=fields.elements;
 const visible=property('显示图层','node-layer-visible','checkbox');
 const locked=property('锁定图层','node-layer-locked','checkbox');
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
 imageActions.append(replacePicture,exportLayer);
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
  replacePicture.disabled=blocked||replacePicture.dataset.locked==='true';
  zoomIn.disabled=zoomOut.disabled=fitButton.disabled=blocked;
  undo.disabled=blocked||!past.length;
  redo.disabled=blocked||!future.length;
  // 删除或保存会禁用当前按钮，浏览器可能把焦点移回页面。
  if(root.open&&!blocked&&document.activeElement===document.body)viewport.focus({preventScroll:true});
 }

 const canvas=createLayerCanvas({
  viewport,area,stage,items:design,capture:viewport,zoomLabel,zoomIn,zoomOut,fitButton,fields:{x,y},
  getPage:()=>snapshot&&({...organization(),width:snapshot.layout.width,height:snapshot.layout.height}),
  controls,select,getSelected:()=>selectedId,report:message=>{status.textContent=message;},
  blocked:()=>!snapshot||drag||busy||uploading,
  dragState(active){
   drag=active;changeControls();
   if(active)clearTimeout(timer);else scheduleAutosave();
  },
  commit({members,dx,dy}){
   checkpoint();
   for(const member of members){member.x+=dx;member.y+=dy;}
   select(selectedId);markChanged();
  }
 });
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>{if(snapshot&&canvas.fitted&&!drag)canvas.restore();}):null;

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
    item.setAttribute('aria-label',layer.name);
    item.querySelector('img').alt=layer.name;
   }
  }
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
  const layer=renderLayerProperties({page,selection,message:selectionMessage,fields,textForm});
  const groupSelected=layer?.type==='group';
  const members=groupSelected?page.instances.filter(item=>item.groupId===layer.id):[];
  replacePicture.hidden=layer?.type!=='image';
  replacePicture.dataset.locked=String(!!layer&&isLocked(page,layer));
  replacePicture.disabled=replacePicture.dataset.locked==='true';
  replacePicture.title=replacePicture.disabled?'解锁图片图层后可以更换图片。':'';
  exportLayer.hidden=!layer||groupSelected;
  if(layer){
   for(const [key,input] of props){
    if(input.type==='checkbox')input.checked=key==='locked'?layer.locked===true:layer.visible!==false;
    else if(key==='name'){input.value=layer.name;input.disabled=groupSelected||isLocked(page,layer);}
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
     markChanged();
     if(input.type!=='checkbox')updateStageLayers(groupSelected?members:[layer]);
     if(key==='name')controls.render();
    };
   }
   if(layer.type==='text')editTextFields(layer);
  }
  controls.render();renderStage();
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
  const current=turn,operation=branch?'/branch':'/save';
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
   if(branch)dismiss();
   await onSaved(result,branch,ref);
   return true;
  }catch(error){if(current===turn)status.textContent='保存失败。'+error.message;return false;}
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
  pictures.clear();uploads.clear();design.replaceChildren();list.replaceChildren();fields.hidden=true;textForm.hidden=true;exportLayer.hidden=true;replacePicture.hidden=true;
  help.textContent='';
  selectionMessage.hidden=true;
  title.textContent=target.node.name+' · 编辑此节点分层';
  destination.textContent='节点「'+target.node.name+'」 · ';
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
   canvas.restore();
   select(value.layout.layers.at(-1)?.id);
   status.textContent=repairPending?'已整理旧分层稿的分组，保存可应用调整。':value.layout.width+' × '+value.layout.height+' 像素';
  }catch(error){if(current===turn)status.textContent='无法打开此分层稿。'+error.message;}
  finally{if(current===turn)changeControls();}
 }};
}
