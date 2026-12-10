import {layerIsLocked,layerStackUnits,removeDegenerateGroups} from './layer-organization.js';
import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {renderPagePreview} from './export-panel.js';
import {readEditorPng} from './scoped-references.js';
import {renderTextContent} from './text-renderer.js';

function layerVersionRoute({projectId,pageId,nodeId,versionId}){
 return '/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas/nodes/'+nodeId+'/versions/'+versionId;
}

export async function renderLayeredImageVersion(api,layoutUrl,thumbnail=false){
 const snapshot=await api(layoutUrl);
 const headers={'X-LayerScene-Token':document.querySelector('meta[name="editor-token"]').content};
 const assets=await Promise.all(snapshot.assets.filter(asset=>snapshot.layout.layers.some(layer=>
  layer.type==='image'&&layer.effectiveVisible&&layer.versionId===asset.versionId)).map(asset=>loadBatchLayoutAsset(asset,{headers})));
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

const layerEditorTextStyle={fontFamily:'sans-serif',fontSize:24,color:'#ffffff',textAlign:'left',fontWeight:400,lineHeight:1.2};
const layerEditorAutosaveDelay=2400;

export function initLayeredImageEditor({api,onSaved,onClose}){
 const make=(tag,id,text)=>{
  const item=document.createElement(tag);
  if(id)item.id=id;
  if(text)item.textContent=text;
  return item;
 };
 const root=make('dialog','node-layer-editor');
 root.setAttribute('aria-labelledby','node-layer-title');
 const title=make('h2','node-layer-title');
 const status=make('p','node-layer-status');
 status.setAttribute('role','status');
 const stage=make('div','node-layer-stage'),design=make('div','node-layer-design');
 stage.setAttribute('aria-label','分层设计画幅');
 stage.append(design);
 const toolbar=make('div','node-layer-toolbar');
 const fields=make('fieldset','node-layer-fields'),list=make('div','node-layer-list');
 list.setAttribute('aria-label','图层列表');
 const buttons=make('div','node-layer-actions');
 let ref,snapshot,selectedId,changed=false,repairPending=false,busy=false,uploading=false,timer,operationId,focus,turn=0;
 const uploads=new Map(),pictures=new Map();
 let savedLocks=new Set();
 const button=(id,label,action)=>{
  const item=make('button',id,label);
  item.type='button';
  item.onclick=action;
  return item;
 };
 const close=button('node-layer-return','返回图版画布',()=>leave());
 const saveButton=button('node-layer-save','保存',()=>save(false));
 const branchButton=button('node-layer-branch','保存为新节点',()=>save(true));
 const addText=button('node-layer-add-text','添加普通文字',()=>{
  const {width,height}=snapshot.layout;
  const layer={id:crypto.randomUUID(),type:'text',name:'普通文字',role:'ordinary',content:'文字',style:{...layerEditorTextStyle},
   x:Math.round(width/8),y:Math.round(height/8),width:Math.max(1,Math.round(width*0.75)),height:Math.max(1,Math.round(height/4)),
   rotation:0,visible:true,locked:false};
  snapshot.layout.layers.push(layer);select(layer.id);markChanged();textInput.focus();
 });
 const file=make('input','node-layer-file');
 file.type='file';file.accept='image/png,.png';file.hidden=true;
 const addPicture=button('node-layer-add-image','添加图片图层',()=>file.click());
 const remove=button('node-layer-remove','移除图层',()=>{
  if(remove.disabled)return;
  setOrganization({instances:snapshot.layout.layers.filter(layer=>layer.id!==selectedId),groups:snapshot.layout.groups});
  select(snapshot.layout.layers.at(-1)?.id);markChanged();
 });
 const up=button('node-layer-up','上移',()=>move(1)),down=button('node-layer-down','下移',()=>move(-1));
 toolbar.append(addText,addPicture,file);
 buttons.append(saveButton,branchButton,close);
 const name=property('名称','node-layer-name','text');
 const textInput=property('文案','node-layer-text','textarea');
 const x=property('横坐标','node-layer-x','number');
 const y=property('纵坐标','node-layer-y','number');
 const width=property('宽度','node-layer-width','number');
 const height=property('高度','node-layer-height','number');
 const rotation=property('旋转角度','node-layer-rotation','number');
 const fontSize=property('字号','node-layer-font-size','number');
 const color=property('颜色','node-layer-color','color');
 const visible=property('显示图层','node-layer-visible','checkbox');
 const locked=property('锁定图层','node-layer-locked','checkbox');
 const props=[['name',name],['content',textInput],['x',x],['y',y],['width',width],['height',height],['rotation',rotation],
  ['fontSize',fontSize],['color',color],['visible',visible],['locked',locked]];
 fields.append(up,down,remove);
 const body=make('div','node-layer-body'),sidebar=make('div','node-layer-sidebar');
 sidebar.append(list,fields);
 body.append(stage,sidebar);
 root.append(title,buttons,status,toolbar,body);
 document.body.append(root);

 function property(label,id,type){
  const field=make('label',null,label),input=make(type==='textarea'?'textarea':'input',id);
  if(type!=='textarea')input.type=type;
  if(type==='number')input.step='any';
  field.append(input);fields.append(field);
  return input;
 }

 function changeControls(){
  saveButton.disabled=busy||uploading||!snapshot;
  branchButton.disabled=saveButton.disabled;
  fields.disabled=saveButton.disabled;
  close.disabled=busy;
  addText.disabled=saveButton.disabled;
  addPicture.disabled=saveButton.disabled;
 }

 function fitDesign(){
  if(!snapshot)return;
  const {width,height}=snapshot.layout;
  const scale=Math.min(1,stage.clientWidth/width);
  if(scale>0)design.style.transform='scale('+scale+')';
  stage.style.aspectRatio=width+' / '+height;
  stage.style.maxWidth=width+'px';
  design.style.width=width+'px';
  design.style.height=height+'px';
 }
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(fitDesign):null;

 function renderStage(){
  design.replaceChildren();
  if(!snapshot)return;
  fitDesign();
  for(const layer of snapshot.layout.layers){
   if(layer.visible===false||snapshot.layout.groups.some(group=>group.id===layer.groupId&&group.visible===false))continue;
   const item=button(null,layer.name,()=>select(layer.id));
   item.setAttribute('aria-pressed',String(layer.id===selectedId));
   item.setAttribute('aria-label',layer.name);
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

 function renderList(){
  list.replaceChildren();
  if(!snapshot)return;
  for(const layer of snapshot.layout.layers.toReversed()){
   const row=button('node-layer-select-'+layer.id,layer.name,()=>select(layer.id));
   row.setAttribute('aria-pressed',String(layer.id===selectedId));
   list.append(row);
  }
 }

 function select(id){
  selectedId=id;
  const layers=snapshot.layout.layers,layer=layers.find(layer=>layer.id===id);
  const {units,index}=currentStack();
  fields.hidden=!layer;
  if(layer){
   for(const [key,input] of props){
    const textOnly=['content','fontSize','color'].includes(key);
    input.parentElement.hidden=textOnly&&layer.type!=='text';
    if(input.type==='checkbox')input.checked=key==='locked'?layer.locked===true:layer.visible!==false;
    else input.value=(layer[key]??layer.style?.[key]??'').toString();
    input.disabled=layerIsLocked(snapshot.layout,layer)&&key!=='locked'&&key!=='visible';
    input.oninput=()=>{
     if(busy||input.disabled)return;
     const value=input.type==='checkbox'?input.checked:input.type==='number'?Number(input.value):input.value;
     if(input.type==='number'&&input.value==='')return;
     if(key==='fontSize'||key==='color')layer.style[key]=value;
     else layer[key]=value;
     markChanged();renderStage();
     if(key==='name')renderList();
     if(key==='locked')select(layer.id);
    };
   }
   remove.disabled=!!layerIsLocked(snapshot.layout,layer)||savedLocks.has(id);
   remove.title=savedLocks.has(id)&&!layerIsLocked(snapshot.layout,layer)?'保存解锁后可以移除图层。':'';
   const stackLocked=units[index].layers.some(member=>layerIsLocked(snapshot.layout,member));
   up.disabled=stackLocked||index===units.length-1;
   down.disabled=stackLocked||index===0;
  }
  renderList();renderStage();
 }

 function currentStack(){
  const units=layerStackUnits(snapshot.layout.layers);
  return {units,index:units.findIndex(unit=>unit.layers.some(layer=>layer.id===selectedId))};
 }

 function setOrganization(organization){
  removeDegenerateGroups(organization,{preserveState:true});
  snapshot.layout.layers=organization.instances;
  snapshot.layout.groups=organization.groups;
 }

 function move(offset){
  if((offset===1?up:down).disabled)return;
  const {units,index}=currentStack(),next=index+offset;
  [units[index],units[next]]=[units[next],units[index]];
  snapshot.layout.layers=units.flatMap(unit=>unit.layers);
  select(selectedId);markChanged();
 }

 function markChanged(){
  changed=true;operationId=null;
  status.textContent='有未保存的修改。';
  clearTimeout(timer);
  timer=setTimeout(()=>{if(changed)void save(false);},layerEditorAutosaveDelay);
 }

 file.onchange=async()=>{
  const selected=file.files?.[0];
  file.value='';
  if(!selected||busy||uploading)return;
  const current=turn;
  uploading=true;changeControls();
  try{
   const png=await readEditorPng(selected);
   if(current!==turn)return;
   const header=atob(png.slice(0,32));
   if(header.length<24||header.slice(12,16)!=='IHDR')throw new Error('请选择完整的 PNG 图片。');
   const dimension=offset=>[0,1,2,3].reduce((value,index)=>value*256+header.charCodeAt(offset+index),0);
   const width=dimension(16),height=dimension(20),id=crypto.randomUUID();
   if(Math.min(width,height)<1||Math.max(width,height)>8192)throw new Error('请选择长边不大于 8192 像素的 PNG。');
   uploads.set(id,{id,png});
   pictures.set(id,'data:image/png;base64,'+png);
   const scale=Math.min(1,snapshot.layout.width/width,snapshot.layout.height/height);
   snapshot.layout.layers.push({id,type:'image',name:selected.name.slice(0,120),componentId:id,versionId:id,
    x:0,y:0,width:Math.max(1,width*scale),height:Math.max(1,height*scale),rotation:0,visible:true,locked:false});
   select(id);markChanged();
  }catch(error){if(current===turn)status.textContent=error.message;}
  finally{if(current===turn){uploading=false;changeControls();}}
 };

 async function save(branch){
  if(!snapshot||busy||uploading||!root.open)return false;
  clearTimeout(timer);
  if(!branch&&!changed&&!repairPending)return true;
  const operation=branch?'/branch':'/save';
  if(operationId?.action!==operation)operationId={action:operation,id:crypto.randomUUID()};
  busy=true;changeControls();status.textContent='正在保存图层…';
  try{
   const layers=snapshot.layout.layers;
   const result=await api(layerVersionRoute(ref)+operation,{operationId:operationId.id,layers,
    images:[...uploads.values()].filter(image=>layers.some(layer=>layer.versionId===image.id))});
   ref={...ref,nodeId:result.node.id,versionId:result.node.versionId};
   uploads.clear();changed=false;repairPending=false;operationId=null;
   savedLocks=new Set(layers.filter(layer=>layerIsLocked(snapshot.layout,layer)).map(layer=>layer.id));
   if(!branch)select(selectedId);
   status.textContent='图层已保存。';
   if(branch)root.close();
   await onSaved(result,branch);
   return true;
  }catch(error){status.textContent='保存失败。'+error.message;return false;}
  finally{busy=false;changeControls();}
 }

 async function leave(){
  if(busy)return;
  if(changed&&!await save(false))return;
  root.close();
 }
 root.onclose=()=>{turn++;clearTimeout(timer);observer?.disconnect();focus?.focus();onClose?.();};
 root.oncancel=event=>{event.preventDefault();return leave();};
 root.onkeydown=event=>{
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){
   event.preventDefault();event.stopPropagation();return save(false);
  }
 };
 window.addEventListener('beforeunload',event=>{
  if(root.open&&(changed||busy)){event.preventDefault();event.returnValue='';}
 });
 return {async open(target){
  if(root.open)return;
  const current=++turn;
  ref={projectId:target.projectId,pageId:target.pageId,nodeId:target.node.id,versionId:target.node.versionId};
  snapshot=null;focus=document.activeElement;changed=false;repairPending=false;busy=false;uploading=false;operationId=null;
  pictures.clear();uploads.clear();design.replaceChildren();list.replaceChildren();fields.hidden=true;
  title.textContent=target.node.name+' · 编辑分层';
  status.textContent='正在读取保存的图层…';
  changeControls();root.showModal();observer?.observe(stage);close.focus();
  try{
   const value=await api(layerVersionRoute(ref)+'/layers');
   if(current!==turn)return;
   snapshot=value;
   const {layers,groups=[]}=snapshot.layout;
   savedLocks=new Set(layers.filter(layer=>layerIsLocked(snapshot.layout,layer)).map(layer=>layer.id));
   // Draft repair for older saves whose groups lost a member or were split by layer moves.
   const organization={instances:layerStackUnits(layers).flatMap(unit=>unit.layers),groups};
   setOrganization(organization);
   repairPending=groups.length!==organization.groups.length||layers.some((layer,index)=>layer!==organization.instances[index]);
   for(const asset of value.assets)pictures.set(asset.versionId,asset.url);
   select(value.layout.layers.at(-1)?.id);
   status.textContent=repairPending?'已整理旧分层稿的分组，保存可应用调整。':value.layout.width+' × '+value.layout.height+' 像素';
  }catch(error){if(current===turn)status.textContent='无法打开此分层稿。'+error.message;}
  finally{if(current===turn)changeControls();}
 }};
}
