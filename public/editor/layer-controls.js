import {renderTextContent} from './text-renderer.js';
import { layerStackUnits } from './layer-organization.js';

export function targetFor(page, id) {
  const layer=page.instances.find(n=>n.id===id);
  if(layer)return layer;
  const group=page.groups?.find(n=>n.id===id);
  if(!group)return null;
  const members=page.instances.filter(n=>n.groupId===id), x=Math.min(...members.map(n=>n.x)), y=Math.min(...members.map(n=>n.y));
  return {...group,type:'group',x,y,width:Math.max(...members.map(n=>n.x+n.width))-x,height:Math.max(...members.map(n=>n.y+n.height))-y,rotation:0};
}

export function isLocked(page, layer) {
  return !!(layer.locked || page.groups?.some(g=>g.id===layer.groupId&&g.locked) || (layer.type==='group'&&page.instances.some(n=>n.groupId===layer.id&&n.locked)));
}

export function isVisible(page, layer) {
  return layer.visible!==false&&!page.groups?.some(g=>g.id===layer.groupId&&g.visible===false);
}

export const layerFontFields=['fontFamily','fontSize','color','textAlign','fontWeight','lineHeight'];

export function writeLayerTextFields(fields,layer) {
  const s=layer.style;
  for(const key of ['content','role'])fields[key].value=layer[key];
  for(const key of layerFontFields)fields[key].value=s[key];
  for(const [key,value] of Object.entries({
    gradientEnabled:s.gradient?'on':'off',gradientStart:s.gradient?.startColor??s.color,
    gradientEnd:s.gradient?.endColor??s.color,gradientAngle:s.gradient?.angle??180,
    strokeEnabled:s.stroke?'on':'off',strokeWidth:s.stroke?.width??2,strokeColor:s.stroke?.color??'#482512',
    shadowEnabled:s.shadow?'on':'off',shadowX:s.shadow?.offsetX??0,shadowY:s.shadow?.offsetY??3,
    shadowBlur:s.shadow?.blur??0,shadowColor:s.shadow?.color??'#482512'
  }))fields[key].value=value;
}

export function readLayerTextStyle(fields) {
  return {fontFamily:fields.fontFamily.value.trim(),fontSize:Number(fields.fontSize.value),color:fields.color.value,
    textAlign:fields.textAlign.value,fontWeight:Number(fields.fontWeight.value),lineHeight:Number(fields.lineHeight.value),
    gradient:fields.gradientEnabled.value==='on'?{startColor:fields.gradientStart.value,endColor:fields.gradientEnd.value,angle:Number(fields.gradientAngle.value)}:null,
    stroke:fields.strokeEnabled.value==='on'?{width:Number(fields.strokeWidth.value),color:fields.strokeColor.value}:null,
    shadow:fields.shadowEnabled.value==='on'?{offsetX:Number(fields.shadowX.value),offsetY:Number(fields.shadowY.value),blur:Number(fields.shadowBlur.value),color:fields.shadowColor.value}:null};
}

export function renderLayerList(list,page,{name,selection,choose,rowId}) {
  list.replaceChildren();
  const add=(layer,child=false)=>{
    const button=document.createElement('button');
    button.type='button';button.className=`layer-row${child?' group-member':''}`;button.dataset.id=layer.id;
    if(rowId)button.id=rowId(layer.id);
    button.textContent=`${layer.type==='group'?'组 · ':layer.type==='text'?'文字 · ':''}${name(layer)}${!isVisible(page,layer)?' · 隐藏':''}${isLocked(page,layer)?' · 锁定':''}`;
    button.onclick=event=>choose(layer.id,event.shiftKey||event.ctrlKey||event.metaKey);
    const active=selection.includes(layer.id);
    button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
    list.append(button);
  };
  for(const unit of layerStackUnits(page.instances).reverse()){
    const group=page.groups?.find(item=>item.id===unit.id);
    if(group)add({...group,type:'group'});
    for(const member of unit.layers.toReversed())add(member,!!group);
  }
}

export function createLayerControls({
  list,historyBar,prefix,removeId,getPage,getSelection,select,mutate,history,
  name=layer=>layer.name,blocked=()=>false,savedLock=()=>false
}) {
  const toolbar=document.createElement('div'),help=document.createElement('p');
  toolbar.className='layer-tools';toolbar.setAttribute('aria-label','图层操作');
  help.className='muted';help.id=prefix+'group-help';help.setAttribute('aria-live','polite');
  list.before(toolbar);toolbar.after(help);
  const button=(parent,id,label,action)=>{
    const element=document.createElement('button');
    element.type='button';element.id=prefix+id;element.textContent=label;element.onclick=action;
    parent.append(element);return element;
  };
  const controls={};
  let multi=false;
  function setMulti(enabled){
    multi=enabled;
    controls.multi.setAttribute('aria-pressed',String(enabled));
    if(!enabled&&getSelection().length>1)select(getSelection().at(-1));
  }
  function dispatch(action){
    if(blocked())return;
    const ids=getSelection();
    if(action==='multi')return setMulti(!multi);
    if(action==='clear')return select(null);
    if(!ids.length||controls[action].disabled)return;
    const layer=targetFor(getPage(),ids[0]);
    const command={action,ids};
    if(action==='ungroup')command.ids=[layer.groupId??layer.id];
    if(action==='visibility')command.visible=layer.visible===false;
    if(action==='lock')command.locked=!layer.locked;
    return mutate(command);
  }
  for(const [id,label,action=id] of [
    ['up','上移','raise'],['down','下移','lower'],['visibility','显示 / 隐藏'],
    ['lock-selection','锁定 / 解锁','lock'],['multi','多选图层'],['clear','取消选择'],
    ['group','编组'],['ungroup','解组'],['remove','删除选中图层','delete']
  ])controls[action]=button(toolbar,id,label,()=>dispatch(action));
  if(removeId)controls.delete.id=removeId;
  controls.multi.setAttribute('aria-pressed','false');
  for(const [action,label,title,keys] of [
    ['undo','撤销','Ctrl+Z（Mac：⌘Z）','Control+Z Meta+Z'],
    ['redo','重做','Ctrl+Y 或 Ctrl+Shift+Z（Mac：⌘Shift+Z）','Control+Y Control+Shift+Z Meta+Shift+Z'],
  ]){
    const item=button(historyBar,action,label,()=>history(action));
    item.title=label+'（'+title+'）';item.setAttribute('aria-keyshortcuts',keys);
    controls[action]=item;
  }
  function sync(){
    const page=getPage(),ids=getSelection(),selected=new Set(ids);
    const targets=ids.map(id=>targetFor(page,id)).filter(Boolean);
    const layer=targets.length===1?targets[0]:null;
    const groupId=layer?.type==='group'?layer.id:layer?.groupId;
    const members=page.instances.filter(item=>selected.has(item.id)||selected.has(item.groupId));
    const units=layerStackUnits(page.instances);
    const index=layer?units.findIndex(unit=>unit.id===(layer.groupId??layer.id)):-1;
    const locked=item=>isLocked(page,item);
    const stackLocked=index<0||units[index].layers.some(locked);
    const hasLock=members.some(locked),saved=members.some(savedLock);
    const groupMembers=groupId?page.instances.filter(item=>item.groupId===groupId):[];
    const groupLocked=groupMembers.some(locked),groupSaved=groupMembers.some(savedLock);
    controls.raise.disabled=stackLocked||index===units.length-1;
    controls.lower.disabled=stackLocked||index===0;
    controls.lock.disabled=controls.visibility.disabled=controls.clear.disabled=!targets.length;
    controls.group.disabled=targets.length<2||hasLock||targets.some(item=>item.type==='group'||item.groupId);
    controls.ungroup.disabled=!groupId||groupLocked||groupSaved;
    controls.delete.disabled=!targets.length||hasLock||saved;
    controls.delete.title=saved&&!hasLock?'保存解锁后可以删除图层。':hasLock?'请先解锁图层。':'';
    help.textContent=groupLocked||hasLock?'请先解锁图层及所在组，再移动、编组、解组或删除。':
      groupSaved||saved?'保存解锁后可以解组或删除图层。':groupId?'解组作用于当前组及其所有组员。':
      '开启「多选图层」或按住 Shift、Ctrl 点选至少两个未编组图层。';
    for(const row of list.querySelectorAll('.layer-row')){
      const active=selected.has(row.dataset.id);
      row.classList.toggle('active',active);row.setAttribute('aria-pressed',String(active));
    }
  }
  function render(){
    const rowId=id=>prefix+'select-'+id;
    renderLayerList(list,getPage(),{name,selection:getSelection(),rowId,choose:(id,additive)=>{
      if(blocked())return;
      select(id,additive||multi);
      document.getElementById(rowId(id))?.focus({preventScroll:true});
    }});
    sync();
  }
  return {render,sync,dispatch,toolbar,help,undo:controls.undo,redo:controls.redo,
    get multi(){return multi;},reset:()=>setMulti(false)};
}

export function renderLayerProperties({page,selection,message,fields,textForm}){
  const layer=selection.length===1?targetFor(page,selection[0]):null;
  message.hidden=!!layer;
  message.textContent=selection.length?'已选择 '+selection.length+' 项':'在画布或图层列表中选择图层';
  fields.hidden=!layer;
  textForm.hidden=layer?.type!=='text';
  if(!layer)return null;
  const locked=isLocked(page,layer),group=layer.type==='group';
  for(const input of textForm.elements)input.disabled=locked;
  if(layer.type==='text')writeLayerTextFields(textForm.elements,layer);
  for(const key of ['x','y','width','height','rotation']){
    const input=fields.elements[key];
    input.value=String(layer[key]);
    input.parentElement.hidden=group&&!['x','y'].includes(key);
    input.disabled=locked||input.parentElement.hidden;
  }
  return layer;
}

export function handleLayerShortcut(event,{history,remove,save}){
  if(event.altKey||event.isComposing||event.defaultPrevented)return;
  const target=event.target??document.activeElement;
  const editable=target?.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(target?.tagName);
  const key=event.key.toLowerCase(),modified=event.ctrlKey||event.metaKey;
  let execute;
  if(modified&&key==='s')execute=save;
  else if(editable)return;
  else if(!modified&&(key==='delete'||key==='backspace'))execute=remove;
  else if(modified&&key==='z')execute=()=>history(event.shiftKey?'redo':'undo');
  else if(event.ctrlKey&&key==='y'&&!event.shiftKey)execute=()=>history('redo');
  if(!execute)return;
  event.preventDefault();
  if(!event.repeat)return execute();
}

export function placeLayer(node,layer){
  Object.assign(node.style,{left:layer.x+'px',top:layer.y+'px',width:layer.width+'px',height:layer.height+'px',transform:'rotate('+layer.rotation+'deg)'});
  node.classList.toggle('image-cover',layer.type==='image'&&layer.imageFit==='cover');
  if(layer.clip)node.style.clipPath='inset('+layer.clip.y+'px '+(layer.width-layer.clip.x-layer.clip.width)+'px '+(layer.height-layer.clip.y-layer.clip.height)+'px '+layer.clip.x+'px)';
}

export function renderLayer(node,layer,{name,url,onError}){
  node.setAttribute('aria-label',name);
  placeLayer(node,layer);
  const gray=layer.presentation?.grayscale;
  const filter=Number.isFinite(gray)&&gray>0&&gray<=1?'grayscale('+gray+')':'';
  if(layer.type==='text'){
    const text=document.createElement('span');text.className='text-content';
    renderTextContent(text,layer);text.style.filter=filter;node.append(text);
  }else{
    const image=document.createElement('img');
    image.alt=name;image.draggable=false;image.onerror=onError;image.style.filter=filter;
    if(layer.imageFit==='cover')image.style.objectFit='cover';
    image.src=url;node.append(image);
  }
}

export function offerLayerMove(status,prefix,page,{ids,members,dx,dy},apply){
  const selected=new Set(ids);
  const latest=page.instances.filter(item=>selected.has(item.id)||selected.has(item.groupId));
  const original=new Set(members.map(item=>item.id));
  status.textContent='已显示最新修订。';
  if(latest.length!==original.size||latest.some(item=>!original.has(item.id))){
    status.textContent+='图层成员已变化，请重新选择。';return;
  }
  if(latest.some(item=>isLocked(page,item))){
    status.textContent+='图层已锁定，请先核对并解锁。';return;
  }
  status.textContent+='请核对 '+latest.length+' 个图层的移动量（X '+dx+'，Y '+dy+'）。';
  const button=document.createElement('button');
  button.type='button';button.id=prefix+'reapply-move';
  button.textContent='重新应用移动';button.onclick=apply;
  status.append(button);
}

export function createLayerCanvas({viewport,area,stage,zoomLabel,zoomIn,zoomOut,fitButton,getPage,blocked,onView,
  controls,select,getSelection,fields,report,dragState,commit,items=stage,capture,canMove=()=>true,doubleClick}){
  const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
  let zoom=1,panX=0,panY=0,fitted=true;
  viewport.tabIndex=0;
  viewport.setAttribute('aria-label','分层设计画幅');
  zoomLabel.title='单击选中图层，拖动已有选择。滚轮缩放，按住鼠标中键平移。';
  function apply(){
    const {width,height}=getPage();
    area.style.width=width*zoom+'px';area.style.height=height*zoom+'px';
    area.style.translate=panX+'px '+panY+'px';
    stage.style.aspectRatio=width+' / '+height;
    stage.style.width=width+'px';stage.style.height=height+'px';
    stage.style.transform='scale('+zoom+')';
    stage.style.setProperty('--node-layer-outline',2/zoom+'px');
    zoomLabel.textContent=Math.round(zoom*100)+'%';
  }
  function restore(view){
    fitted=!view;
    const page=getPage();
    if(!view&&(!page||viewport.clientWidth<=64||viewport.clientHeight<=64))return;
    zoom=view?.zoom??Math.max(.001,Math.min((viewport.clientWidth-64)/page.width,(viewport.clientHeight-64)/page.height,1));
    panX=view?.panX??0;panY=view?.panY??0;
    apply();viewport.scrollTo(view?.left??0,view?.top??0);
  }
  function changeZoom(factor,anchor){
    if(blocked())return;
    const old=zoom;
    zoom=clamp(old*factor,Math.min(old,.02),16);
    if(zoom===old)return;
    fitted=false;
    const before=anchor&&stage.getBoundingClientRect();
    apply();
    const ratio=zoom/old;
    if(anchor){
      const after=stage.getBoundingClientRect();
      viewport.scrollTo(viewport.scrollLeft+after.left+(anchor.clientX-before.left)*ratio-anchor.clientX,
        viewport.scrollTop+after.top+(anchor.clientY-before.top)*ratio-anchor.clientY);
    }else viewport.scrollTo(viewport.scrollLeft*ratio,viewport.scrollTop*ratio);
    onView?.();
  }
  zoomIn.onclick=()=>changeZoom(1.25);
  zoomOut.onclick=()=>changeZoom(.8);
  fitButton.onclick=()=>{if(!blocked()){restore();onView?.();}};
  viewport.onwheel=event=>{
    if(blocked()||!event.deltaY)return;
    event.preventDefault();
    const unit=event.deltaMode===1?16:event.deltaMode===2?viewport.clientHeight:1;
    changeZoom(1.25**clamp(-event.deltaY*unit/100,-3,3),event);
  };
  let gesture,lastClick;
  function cancelGesture(){
    if(!gesture)return;
    const {element,pointerId,end}=gesture;
    gesture=null;
    if(element.hasPointerCapture?.(pointerId))element.releasePointerCapture(pointerId);
    end(true);
  }
  window.addEventListener('blur',cancelGesture);
  window.addEventListener('keydown',event=>{
    if(!gesture||event.key!=='Escape')return;
    event.preventDefault();event.stopPropagation?.();
    cancelGesture();
  },true);
  function listen(element){
    const active=event=>gesture?.element===element&&(event?.pointerId===undefined||event.pointerId===gesture.pointerId);
    const move=event=>{
      if(active(event)&&event?.clientX!==undefined)gesture.move(event.clientX-gesture.x,event.clientY-gesture.y);
    };
    const finish=(event,cancel)=>{
      if(!active(event))return;
      if(!cancel)move(event);
      const {end}=gesture;
      gesture=null;
      end(cancel);
    };
    element.onpointermove=move;
    element.onpointerup=event=>finish(event,false);
    element.onpointercancel=element.onlostpointercapture=event=>finish(event,true);
  }
  function track(element,event,move,end){
    lastClick=null;
    gesture={element,pointerId:event.pointerId,x:event.clientX,y:event.clientY,move,end};
    element.setPointerCapture(event.pointerId);
  }
  listen(viewport);
  viewport.onpointerdown=event=>{
    if(event.button!==1||blocked())return;
    event.preventDefault();viewport.focus({preventScroll:true});
    const x=panX,y=panY,wasFitted=fitted;
    dragState(true);
    track(viewport,event,(dx,dy)=>{
      panX=x+dx;panY=y+dy;fitted=false;apply();
    },cancel=>{
      if(cancel){panX=x;panY=y;fitted=wasFitted;apply();}
      dragState(false);onView?.();
    });
  };
  const additive=e=>e.shiftKey||e.ctrlKey||e.metaKey||controls.multi;
  const background=event=>event.target===items||event.target.id==='empty-stage';
  items.onclick=event=>{if(!event.detail&&background(event)&&!blocked())select(null);};
  items.onpointerdown=event=>{
    if(event.button!==0||!background(event)||blocked()||!canMove())return;
    event.preventDefault();viewport.focus({preventScroll:true});
    let dragged=false;
    dragState(true);
    track(viewport,event,(x,y)=>{dragged||=Math.hypot(x,y)>=3;},cancel=>{
      dragState(false);
      if(!cancel&&!dragged)select(null);
    });
  };
  function edit(event,layer,node){
    event.stopPropagation();
    if(blocked()||(event.detail&&lastClick!==layer)||additive(event)||!canMove())return;
    doubleClick(layer,node);
  }
  if(capture)capture.ondblclick=event=>{if(lastClick)edit(event,lastClick);};
  function bind(node,layer,expectedRevision){
    if(!capture){
      listen(node);
      node.ondblclick=event=>edit(event,layer,node);
    }
    node.onclick=event=>{
      event.stopPropagation?.();
      if(event.detail||blocked())return;
      select(layer.groupId&&!event.altKey&&!additive(event)?layer.groupId:layer.id,additive(event));
    };
    node.onpointerdown=event=>{
      if(blocked()||event.button!==0||!canMove())return;
      event.preventDefault();
      const page=getPage(),ids=[...getSelection()],extend=additive(event);
      const hit=layer.groupId&&ids.at(-1)!==layer.id&&!event.altKey&&!extend?layer.groupId:layer.id;
      const target=ids.length===1?targetFor(page,ids[0]):null;
      const updateX=target&&String(fields.x.value)===String(target.x);
      const updateY=target&&String(fields.y.value)===String(target.y);
      const element=capture??node;
      element.focus({preventScroll:true});
      const selected=new Set(ids);
      const members=page.instances.filter(item=>selected.has(item.id)||selected.has(item.groupId));
      const locked=members.some(item=>isLocked(page,item));
      const byId=new Map(members.map(item=>[item.id,item]));
      const preview=[...items.children].map(item=>[item,byId.get(item.dataset.layerId??item.dataset.id)]).filter(([,member])=>member);
      let dx=0,dy=0,dragged=false;
      const delta=(distance,key)=>members.reduce((d,member)=>clamp(d,-100000-member[key],100000-member[key]),Math.round(distance/zoom*100)/100);
      const move=(x,y)=>{
        if(!dragged){
          if(Math.hypot(x,y)<3)return;
          dragged=true;
          if(locked)report('图层已锁定，请在图层面板解锁后移动。');
        }
        if(!members.length||locked)return;
        dx=delta(x,'x');dy=delta(y,'y');
        for(const [item,member] of preview){
          item.style.left=member.x+dx+'px';item.style.top=member.y+dy+'px';
        }
        if(updateX)fields.x.value=target.x+dx;
        if(updateY)fields.y.value=target.y+dy;
      };
      dragState(true);
      track(element,event,move,cancel=>{
        if(cancel&&dragged)move(0,0);
        dragState(false);
        if(!dragged&&!cancel){lastClick=layer;return select(hit,extend);}
        if(dx||dy)commit({target,ids,members,expectedRevision,dx,dy,reset:()=>move(0,0)});
      });
    };
  }
  return {bind,apply,restore,get fitted(){return fitted;},get zoom(){return zoom;},get pan(){return {panX,panY};}};
}

export function createLayerImagePicker({prefix,trigger,onLocal,onVersion,onClose,allowSync=false}){
 const make=(tag,id,text)=>{
  const item=document.createElement(tag);
  if(id)item.id=prefix+'-replace-'+id;
  if(text)item.textContent=text;
  return item;
 };
 const button=(id,title,action)=>Object.assign(make('button',id,title),{type:'button',onclick:action});
 const dialog=make('dialog','dialog'),title=make('h3','title','更换图片');
 dialog.className='card modal-card layer-image-picker';
 dialog.setAttribute('aria-labelledby',title.id);
 const assetSelect=make('select','asset'),versionSelect=make('select','version');
 const assetLabel=make('label',null,'工程素材'),versionLabel=make('label',null,'素材版本');
 assetLabel.append(assetSelect);versionLabel.append(versionSelect);
 const preview=make('img','preview'),status=make('p','status');
 preview.alt='所选素材版本预览';
 preview.onerror=()=>{
  if(!dialog.open||busy)return;
  preview.hidden=true;
  status.textContent='所选版本的预览暂不可读，可改选其他版本。';
 };
 status.setAttribute('role','status');
 const scope=make('fieldset','scope');
 const gray=make('input','gray'),merge=make('label',null,'将独立灰图合并到所选正常版，保留交互并应用程序置灰');
 const impact=make('p','impact');
 gray.type='checkbox';gray.onchange=showImpact;
 merge.append(gray);
 const apply=button('confirm','使用所选版本',confirmChoice);
 const cancel=button('cancel','取消',close);
 const local=button('local','选择本地 PNG',()=>{
  const chosen=chosenTarget();close();onLocal(chosen);
 });
 const actions=make('div');actions.className='modal-actions';
 actions.append(cancel,local,apply);
 dialog.append(title,assetLabel,versionLabel,preview,scope,merge,impact,status,actions);
 dialog.oncancel=event=>{event.preventDefault();event.stopPropagation();if(!busy)close();};
 dialog.onkeydown=event=>event.stopPropagation();
 assetSelect.onchange=()=>renderVersions();
 versionSelect.onchange=renderPreview;
 let selection,assets,retryPng,busy=false,targets=[];

 function showScope(project,layer){
  targets=[];
  scope.replaceChildren(make('legend',null,'同步到其他实例（可选）'));
  scope.hidden=true;
  if(!allowSync)return;
  for(const page of project.pages){
   page.instances.forEach((item,index)=>{
    if(item.id===layer.id||item.type!=='image'||item.componentId!==layer.componentId||item.versionId!==layer.versionId)return;
    const input=make('input');input.type='checkbox';input.disabled=isLocked(page,item);
    const label=make('label',null,page.name+' · '+item.name+' · 第 '+(index+1)+' 层'+(input.disabled?'（已锁定）':''));
    label.append(input);scope.append(label);
    input.onchange=showImpact;
    targets.push({input,pageId:page.id,instanceId:item.id,name:label.textContent});
   });
  }
  scope.hidden=!targets.length;
 }

 function showImpact(){
  if(!selection)return;
  const checked=targets.filter(t=>t.input.checked&&!t.input.disabled);
  const asset=assets.find(a=>a.id===assetSelect.value);
  merge.hidden=!allowSync||!!retryPng||!asset||versionSelect.value===selection.originalVersionId;
  if(merge.hidden)gray.checked=false;
  impact.hidden=!gray.checked;
  local.disabled=gray.checked;
  preview.style.filter=gray.checked?'grayscale(1)':'';
  if(gray.checked)impact.textContent=selection.name+' → '+asset.name+' · '+(checked.length+1)+' 个实例，'+
   [selection.pageName,...checked.map(t=>t.name)].join('、')+'。请核对同款轮廓和材质，原文件仍保留。';
 }
 function chosenTarget(){
  const sync=targets.filter(({input})=>input.checked&&!input.disabled).map(({pageId,instanceId})=>({pageId,instanceId}));
  return {...selection,sync,...(gray.checked?{mergeGray:true}:{})};
 }

 function projectAssets(project,pageId){
  const removed=new Set(project.libraryTrash??[]),names=new Map(project.components.map(item=>[item.id,item.displayName??item.name]));
  const used=new Set(project.pages.find(page=>page.id===pageId)?.instances.map(layer=>layer.versionId));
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

 function open(project,pageId,layer,digest,retry){
  assets=projectAssets(project,pageId);
  showScope(project,layer);
  selection={projectId:project.id,expectedRevision:project.revision,pageId,instanceId:layer.id,
   originalVersionId:layer.versionId,name:layer.name,pageName:project.pages.find(p=>p.id===pageId)?.name};
  gray.checked=false;
  retryPng=retry?.png;
  const matched=retry?.versionId?assets.find(component=>component.versions.some(v=>v.id===retry.versionId)):assets.find(component=>component.id===layer.componentId)??
   assets.find(component=>component.versions.some(version=>version.sha256&&version.sha256===digest));
  assetSelect.replaceChildren(...assets.map(component=>Object.assign(make('option',null,component.name),{value:component.id})));
  assetSelect.value=matched?.id??(retry?.versionId?'':assets[0]?.id??'');
  assetLabel.hidden=versionLabel.hidden=!!retryPng||!assets.length;
  status.textContent=assets.length?'':'工程里暂无可选素材，可选择本地 PNG。';
  apply.textContent=retryPng?'使用所选 PNG':'使用所选版本';
  if(retryPng){
   apply.disabled=preview.hidden=false;
   preview.src='data:image/png;base64,'+retryPng;
  }else renderVersions(digest,retry?.versionId??layer.versionId);
  showImpact();
  if(retry)status.textContent=retry.versionId&&!matched?'所选版本已移除，请重新选择。':'请核对最新图层和替换图片，重新选择需要同步的实例。';
  dialog.showModal();
  (retryPng?cancel:assets.length?assetSelect:local).focus();
 }

 function renderVersions(digest,versionId){
  const versions=assets.find(component=>component.id===assetSelect.value)?.versions??[];
  versionSelect.replaceChildren(...versions.map(version=>Object.assign(make('option',null,
   `版本 ${version.number} · ${version.width} × ${version.height}${version.used?' · 本界面使用':''}`),{value:version.id})));
  versionSelect.value=versions.find(version=>version.id===versionId)?.id??
   versions.find(version=>digest&&digest===version.sha256)?.id??versions[0]?.id??'';
  renderPreview();
 }

 function renderPreview(){
  showImpact();
  apply.disabled=preview.hidden=!versionSelect.value;
  if(versionSelect.value){
   status.textContent='';
   preview.src='/api/projects/'+selection.projectId+'/assets/'+versionSelect.value;
  }
 }

 function close(){
  dialog.close();selection=assets=retryPng=undefined;targets=[];preview.removeAttribute?.('src');trigger.focus();onClose?.();
 }

 async function confirmChoice(){
  if(busy||!selection||!retryPng&&!versionSelect.value)return;
  const target=chosenTarget();
  const controls=[assetSelect,versionSelect,apply,cancel,local,gray,...targets.map(item=>item.input).filter(input=>!input.disabled)];
  busy=true;
  for(const control of controls)control.disabled=true;
  status.textContent='正在读取所选素材…';
  try{
   await onVersion(target,versionSelect.value,retryPng);
   close();
  }catch(error){status.textContent='更换失败：'+error.message;}
  finally{
   busy=false;
   for(const control of controls)control.disabled=false;
   showImpact();
  }
 }
 return {dialog,open};
}
