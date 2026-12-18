import {pagePreviewSource} from './export-panel.js';
import {loadImageVersionPreview,loadLayeredPreviewInput,updateLayeredImageThumbnail} from './image-version-layered.js';

export function bindImageVersionDisclosure(button,content,label,load){
 const show=expanded=>{
  content.hidden=!expanded;
  button.textContent=(expanded?'收起':'查看')+label;
  button.setAttribute('aria-expanded',String(expanded));
 };
 button.setAttribute('aria-controls',content.id);
 show(false);
 button.onclick=async()=>{
  const expanded=content.hidden;
  show(expanded);
  if(!expanded)return;
  button.disabled=true;
  try{await load();}
  finally{button.disabled=false;}
 };
}

const svgNamespace='http://www.w3.org/2000/svg';

const imageVersionCardWidth=188,imageVersionCardHeight=172,imageVersionColumnStep=246,imageVersionRowStep=204;
const imageVersionMinimumScale=.0001,imageVersionMaximumScale=3,imageVersionCoordinateLimit=1000000;
const imageVersionBoundScale=value=>Math.min(imageVersionMaximumScale,Math.max(imageVersionMinimumScale,value));
const imageVersionDefaultView={x:0,y:0,scale:1};

function placeImageVersionNodes(nodes,layout){
 const positions=new Map(),children=new Map(),bins=new Map();
 const ids=new Set(nodes.map(node=>node.id));
 for(const node of nodes){
  const parent=node.parent?.nodeId;
  if(parent!==node.id&&ids.has(parent)){
   if(!children.has(parent))children.set(parent,[]);
   children.get(parent).push(node);
  }
 }
 function reserve(id,position){
  positions.set(id,position);
  const col=Math.floor(position.x/imageVersionColumnStep),row=Math.floor(position.y/imageVersionRowStep);
  const key=col+','+row;
  if(!bins.has(key))bins.set(key,[]);
  bins.get(key).push(position);
 }
 for(const node of nodes){
  const position=layout[node.id]?.position;
  if(position&&[position.x,position.y].every(Number.isFinite))reserve(node.id,position);
 }

 function freeRow(x,y){
  const col=Math.floor(x/imageVersionColumnStep),row=Math.floor(y/imageVersionRowStep);
  let next=y;
  for(let nearCol=col-1;nearCol<=col+1;nearCol++){
   for(let nearRow=row-1;nearRow<=row+1;nearRow++){
    for(const position of bins.get(nearCol+','+nearRow)??[]){
     if(Math.abs(position.x-x)<imageVersionColumnStep&&Math.abs(position.y-y)<imageVersionRowStep){
      next=Math.max(next,position.y+imageVersionRowStep);
     }
    }
   }
  }
  return next;
 }

 const placed=new Set(),waiting=new Map(),siblingRows=new Map();
 function place(first){
  const pending=[first];
  while(pending.length){
   const node=pending.pop();
   if(placed.has(node.id))continue;
   const parent=placed.has(node.parent?.nodeId)?node.parent.nodeId:null;
   const base=positions.get(parent);
   const x=base?base.x+imageVersionColumnStep:24;
   if(!positions.has(node.id)){
    let y=siblingRows.get(parent)??base?.y??24;
    for(let next=freeRow(x,y);next!==y;next=freeRow(x,y))y=next;
    reserve(node.id,{x,y});
    siblingRows.set(parent,y+imageVersionRowStep);
   }
   placed.add(node.id);
   const blocked=waiting.get(node.id);
   if(blocked)for(const child of blocked.toReversed())pending.push(child);
  }
 }
 for(const node of nodes){
  const parent=node.parent?.nodeId;
  if(parent!==node.id&&ids.has(parent)&&!placed.has(parent)){
   if(!waiting.has(parent))waiting.set(parent,[]);
   waiting.get(parent).push(node);
  }else place(node);
 }
 // 旧记录可能包含环，仍为剩余的图版保留可浏览位置。
 for(const node of nodes)if(!placed.has(node.id))place(node);
 return {positions,children};
}

function collapsedDescendants(children,layout,revealed){
 const hidden=new Set();
 for(const [id,entry] of Object.entries(layout)){
  if(!entry.collapsed||revealed.has(id)||hidden.has(id))continue;
  const pending=[...(children.get(id)??[])];
  while(pending.length){
   const node=pending.pop();
   if(node.id===id||hidden.has(node.id))continue;
   hidden.add(node.id);
   for(const child of children.get(node.id)??[])pending.push(child);
  }
 }
 return hidden;
}

function imageVersionElement(tag,className,text){
 const element=document.createElement(tag);
 if(className)element.className=className;
 if(text)element.textContent=text;
 return element;
}

export function initImageVersionCanvas({root,viewTools,api,scope,positionStorage=localStorage,onEdit,onAdoption,onPreview}){
 const viewport=root.querySelector('#image-version-viewport');
 const surface=root.querySelector('#image-version-nodes');
 const details=root.querySelector('#image-version-detail');
 const empty=root.querySelector('#image-version-empty');
 const status=root.querySelector('#image-version-status');
 const actions=[],selectionHandlers=[];
 const zoomIn=viewTools.querySelector('#image-version-zoom-in');
 const zoomOut=viewTools.querySelector('#image-version-zoom-out');
 const zoomValue=viewTools.querySelector('#image-version-zoom-value');
 const fitButton=viewTools.querySelector('#image-version-fit');
 const locateOriginal=viewTools.querySelector('#image-version-locate-original');
 const locateLayered=viewTools.querySelector('#image-version-locate-layered');
 const adoptedFor=node=>node.kind==='layered'?graph?.adoptedLayered:graph?.adoptedWhole;
 const locateAdopted=viewTools.querySelector('#image-version-locate-adopted');
 let owner=null,graph=null,selectedId=null,detailOpen=false,request=0,position=null;
 let view={...imageVersionDefaultView},revealed=new Set();
 let cards=new Map(),branches=new Map(),previewButtons=new Map(),positions=new Map(),edges=new Map(),drag=null;
 const links=document.createElementNS(svgNamespace,'svg');
 links.setAttribute('class','image-version-links');
 links.setAttribute('aria-hidden','true');
 links.setAttribute('width','1');links.setAttribute('height','1');
 const paths=new Map();
 const detailDisclosures=new Map(),sourceTrail=[];
 let detailScope=null,resumeDetailImage;
 const suppressClick=new Set();
 const queuedLayouts=[];
 let layoutWrite=Promise.resolve(),layoutChange=0;
 let updateTimer;
 const previewCache=new Map();
 const previewInputs=new Map(),thumbnailDelay=120;
 function previewInput(layoutUrl,readLayout){
  if(!previewInputs.has(layoutUrl)){
   const input=loadLayeredPreviewInput(readLayout,layoutUrl);
   previewInputs.set(layoutUrl,input);
   // 详情与卡片只在同一版的合成期间共用素材，覆盖卡片等待连续保存的时间。
   input.then(()=>setTimeout(()=>previewInputs.delete(layoutUrl),thumbnailDelay),()=>previewInputs.delete(layoutUrl));
  }
  return previewInputs.get(layoutUrl);
 }
 const readablePreviews=new Map();
 const visiblePreviews=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const entry of entries){
   if(!entry.isIntersecting)continue;
   visiblePreviews.unobserve(entry.target);
   entry.target.loadImageVersion();
  }
 },{root:viewport}):null;

 function assignPreview(image,node,{thumbnail=false,missing,onReady,readLayout=api}={}){
  const {url,thumbnailUrl,layoutUrl}=node.preview;
  const known=thumbnail?thumbnailUrl??(!layoutUrl?url:null):url;
  if(known){image.src=known;onReady?.();return;}
  if(!layoutUrl){missing?.();return;}
  const key=(thumbnail?'thumbnail:':'detail:')+layoutUrl;
  if(!previewCache.has(key)){
   const preview=thumbnail?
    new Promise(resolve=>setTimeout(resolve,document.getElementById('node-layer-editor')?.open?thumbnailDelay:0)).then(async()=>{
     if(!image.isConnected)throw new Error('图版已刷新。');
     const snapshot=await previewInput(layoutUrl,readLayout);
     return (await updateLayeredImageThumbnail(api,layoutUrl,snapshot)).url;
    }):
    previewInput(layoutUrl,readLayout).then(pagePreviewSource).then(value=>value.src);
   if(previewCache.size>=32)previewCache.delete(previewCache.keys().next().value);
   previewCache.set(key,preview);
   preview.catch(()=>{if(previewCache.get(key)===preview)previewCache.delete(key);});
  }
  previewCache.get(key).then(src=>{image.src=src;onReady?.();},()=>missing?.());
 }

 function previewKey(node){
  return node.preview.url??node.preview.layoutUrl;
 }

 function checkReadablePreview(node){
  const key=previewKey(node);
  if(!key)return Promise.resolve(false);
  if(!readablePreviews.has(key)){
   const image=imageVersionElement('img');
   const check=new Promise(resolve=>{
    assignPreview(image,node,{missing:()=>resolve(false),onReady:()=>image.decode().then(()=>resolve(true),()=>resolve(false))});
   });
   if(readablePreviews.size>=32)readablePreviews.delete(readablePreviews.keys().next().value);
   readablePreviews.set(key,check);
   check.then(ready=>{if(!ready&&readablePreviews.get(key)===check)readablePreviews.delete(key);});
  }
  return readablePreviews.get(key);
 }

 async function hasReadablePeer(node,isCurrent){
  const peers=graph.nodes.filter(peer=>peer.id!==node.id&&previewKey(peer));
  // Prefer previously decoded images and stored PNGs.
  peers.sort((a,b)=>Number(readablePreviews.has(previewKey(b)))-Number(readablePreviews.has(previewKey(a)))||
   Number(!!b.preview.url)-Number(!!a.preview.url));
  for(const peer of peers){
   if(!isCurrent())break;
   if(await checkReadablePreview(peer))return true;
  }
  return false;
 }

 function captureViewport(){
  return {key:owner?.key,selectedId,detailOpen,view:{...view},revealed:[...revealed]};
 }

 function remember(){
  if(!owner||!graph)return;
  try{positionStorage.setItem(owner.key,JSON.stringify(captureViewport()));}catch{}
 }

 function applyView(){
  surface.style.transform='translate('+view.x+'px, '+view.y+'px) scale('+view.scale+')';
  const spacing=Math.max(12,Math.min(32,20*view.scale));
  viewport.style.backgroundSize=spacing+'px '+spacing+'px';
  viewport.style.backgroundPosition=(view.x%spacing)+'px '+(view.y%spacing)+'px';
  const label=Math.max(.01,Math.round(view.scale*1000)/10)+'%';
  if(zoomValue.textContent!==label)zoomValue.textContent=label;
  zoomIn.disabled=!cards.size||view.scale>=imageVersionMaximumScale;
  zoomOut.disabled=!cards.size||view.scale<=imageVersionMinimumScale;
  fitButton.disabled=!cards.size;
  const emptyReason='当前界面还没有可浏览的图版';
  fitButton.title=fitButton.disabled?emptyReason:'';
  zoomIn.title=!cards.size?emptyReason:zoomIn.disabled?'已放大到上限':'';
  zoomOut.title=!cards.size?emptyReason:zoomOut.disabled?'已缩小到下限':'';
  locateOriginal.title=locateOriginal.disabled?'当前界面尚未设置原图':'';
  locateAdopted.title=locateAdopted.disabled?'当前界面尚未采用图版':'';
 }

 function setView(next){
  view=next;applyView();remember();
 }

 function viewportSize(){
  const bounds=viewport.getBoundingClientRect();
  const detailBounds=details.getBoundingClientRect();
  const overlap=!details.hidden&&detailBounds.left<bounds.right&&detailBounds.top>bounds.top&&detailBounds.top<bounds.bottom
   ?bounds.bottom-detailBounds.top:0;
  return {width:Math.max(1,viewport.clientWidth),height:Math.max(1,viewport.clientHeight-overlap)};
 }

 function zoomBy(factor,anchor){
  if(!cards.size)return;
  const {width,height}=viewportSize();
  const {x,y}=anchor??{x:width/2,y:height/2};
  const scale=imageVersionBoundScale(view.scale*factor);
  const ratio=scale/view.scale;
  setView({x:x+(view.x-x)*ratio,y:y+(view.y-y)*ratio,scale});
 }

 function fit(){
  if(!cards.size)return;
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  for(const id of cards.keys()){
   const {x,y}=positions.get(id);
   left=Math.min(left,x);right=Math.max(right,x+imageVersionCardWidth);
   top=Math.min(top,y);bottom=Math.max(bottom,y+imageVersionCardHeight);
  }
  const {width,height}=viewportSize(),margin=24;
  const scale=Math.max(imageVersionMinimumScale,Math.min(1,
   (width-margin*2)/(right-left),(height-margin*2)/(bottom-top)));
  setView({x:(width-(left+right)*scale)/2,y:(height-(top+bottom)*scale)/2,scale});
 }

 function centerOn(nodeId){
  const {x,y}=positions.get(nodeId),{width,height}=viewportSize();
  setView({x:width/2-(x+imageVersionCardWidth/2)*view.scale,
   y:height/2-(y+imageVersionCardHeight/2)*view.scale,scale:view.scale});
 }

 function locateVersion(nodeId,{openDetail=false,focus=true}={}){
  if(!select(nodeId,{openDetail}))return false;
  centerOn(nodeId);
  if(focus)cards.get(nodeId).focus({preventScroll:true});
  return true;
 }

 zoomIn.onclick=()=>zoomBy(1.25);
 zoomOut.onclick=()=>zoomBy(.8);
 fitButton.onclick=fit;
 locateOriginal.onclick=()=>locateVersion(graph?.currentOriginalId);
 locateAdopted.onclick=()=>locateVersion(graph?.adoptedWhole?.nodeId);
 locateLayered.onclick=()=>locateVersion(graph?.adoptedLayered?.nodeId);
 viewport.onwheel=event=>{
  if(!cards.size||!event.deltaY||drag||event.target&&empty.contains(event.target))return;
  event.preventDefault();
  const rect=viewport.getBoundingClientRect();
  const unit=event.deltaMode===1?16:event.deltaMode===2?viewport.clientHeight:1;
  const steps=Math.max(-3,Math.min(3,-event.deltaY*unit/100));
  zoomBy(1.25**steps,{x:event.clientX-rect.left,y:event.clientY-rect.top});
 };
 viewport.onkeydown=event=>{
  if(event.target!==viewport||!cards.size)return;
  const shift=event.shiftKey?120:48;
  const offset={ArrowLeft:[shift,0],ArrowRight:[-shift,0],ArrowUp:[0,shift],ArrowDown:[0,-shift]}[event.key];
  if(!offset)return;
  event.preventDefault();
  setView({...view,x:view.x+offset[0],y:view.y+offset[1]});
 };

 function showDetail(focusActionId){
  resumeDetailImage=null;
  const node=graph?.nodes.find(item=>item.id===selectedId);
  const nextScope=node&&node.id+':'+node.versionId;
  const sameScope=!!nextScope&&nextScope===detailScope;
  const focus=focusActionId?cards.get(selectedId):sameScope&&details.contains(document.activeElement)?document.activeElement:null;
  const scrollTop=sameScope?details.scrollTop:0;
  detailScope=nextScope;
  function restoreFocus(target){
   if(!focus||detailScope!==nextScope||!target||!details.contains(target)||(target!==focus&&target.id!==(focusActionId??focus.id)))return;
   const active=document.activeElement;
   if(active&&active!==focus&&active!==document.body)return;
   if(target.hidden||target.getClientRects?.().length===0)return;
   target.focus({preventScroll:!focusActionId});
  }
  function currentFocusTarget(){
   if(focusActionId)return document.getElementById(focusActionId);
   return focus?.isConnected?focus:focus?.id?document.getElementById(focus.id):null;
  }
  function disclosure(key,create,revision){
   const identity=nextScope+':'+key;
   const previous=detailDisclosures.get(identity);
   if(previous&&previous.revision===revision)return previous.element;
   const element=create();
   if(previous?.element.open)element.open=true;
   detailDisclosures.set(identity,{element,revision});
   return element;
  }
  details.hidden=!node||!detailOpen;
  details.replaceChildren();
  if(details.hidden)return;
  const heading=imageVersionElement('div','image-version-detail-heading');
  const title=imageVersionElement('h2',null,node.name);
  const close=imageVersionElement('button',null,'收起详情');
  close.id='image-version-detail-close';
  close.type='button';
  close.onclick=()=>{
   detailOpen=false;showDetail();remember();
   cards.get(selectedId)?.focus();
  };
  heading.append(title,close);
  const image=imageVersionElement('img','image-version-large');
  const available=imageVersionElement('p','image-version-image-error','图版图片无法读取，请核对原文件。');
  available.id='image-version-image-error';
  available.setAttribute('role','status');
  const pictureActions=imageVersionElement('div','image-version-picture-actions');
  pictureActions.hidden=true;
  available.hidden=true;
  image.alt=node.name;image.draggable=false;
  image.onerror=()=>{
   image.hidden=true;available.hidden=false;pictureActions.hidden=true;
   readablePreviews.delete(previewKey(node));
  };
  const size=imageVersionElement('p','image-version-dimensions');
  const showSize=()=>{
   const width=node.preview.width??image.naturalWidth,height=node.preview.height??image.naturalHeight;
   const design=graph.designSize,label=node.kind==='layered'?'保存尺寸':'原图尺寸';
   const source=width&&height?label+' '+width+' × '+height+' 像素':'尺寸待核对';
   size.textContent=design?'设计尺寸 '+design.width+' × '+design.height+' 像素\n'+source:source;
  };
  function showPicture(){
   showSize();image.hidden=false;available.hidden=true;pictureActions.hidden=false;
   restoreFocus(currentFocusTarget());
   const key=previewKey(node);
   if(!key)return;
   if(readablePreviews.size>=32&&!readablePreviews.has(key))readablePreviews.delete(readablePreviews.keys().next().value);
   readablePreviews.set(key,Promise.resolve(true));
  }
  showSize();
  details.append(heading);
  const previous=sourceTrail.at(-1);
  if(previous?.sourceId===node.id&&graph.nodes.some(item=>item.id===previous.viewport.selectedId)){
   const back=imageVersionElement('button',null,'返回原分支');
   back.type='button';back.id='image-version-return-branch';
   back.onclick=()=>{
    sourceTrail.pop();
    restoreViewport(previous.viewport);
    if(!selectedId)locateVersion(previous.viewport.selectedId,{openDetail:true});
    details.scrollTop=previous.scrollTop;
    details.querySelector('#image-version-locate-source')?.focus({preventScroll:true});
   };
   details.append(back);
  }
  details.append(image,available,size);
  const layoutUrl=node.kind==='layered'?node.preview.layoutUrl:null;
  let layoutRequest;
  const readLayout=()=>layoutRequest??=api(layoutUrl);
  const layout=layoutUrl?readLayout().catch(()=>null):Promise.resolve(null);
  const pictureReady=new Promise(resolve=>{
   const missing=()=>{image.onerror();resolve(false);};
   const onReady=()=>image.decode().then(()=>{showPicture();resolve(true);},missing);
   const load=()=>assignPreview(image,node,{missing,onReady,...(layoutUrl?{readLayout}:{})});
   // 分层编辑遮住详情期间，保留最新一次全尺寸合成，缩略图仍按可见区域更新。
   if(layoutUrl&&document.getElementById('node-layer-editor')?.open)resumeDetailImage=load;
   else load();
  });
  const actionContainer=imageVersionElement('div','image-version-node-actions');
  const editor=imageVersionElement('div','image-version-detail-editor');
  const recordPanel=imageVersionElement('section','image-version-detail-record-panel');
  const records=imageVersionElement('div','image-version-node-records');
  recordPanel.append(imageVersionElement('h3',null,'来源与任务'),records);
  // 节点操作会异步增减，保持改图底图在操作区上方以稳定选区坐标。
  details.append(editor,actionContainer,recordPanel);
  const parent=graph.nodes.find(item=>item.id===node.parent?.nodeId);
  if(node.kind!=='original'){
   const source=imageVersionElement('p','image-version-direct-source',parent?'直接来源 · '+parent.name:node.parent?'直接来源':'来源待核对');
   if(parent){
    const locate=imageVersionElement('button',null,'定位来源');
    locate.id='image-version-locate-source';
    locate.type='button';
    locate.onclick=()=>{
     sourceTrail.push({sourceId:parent.id,viewport:captureViewport(),scrollTop:details.scrollTop});
     locateVersion(parent.id,{openDetail:true});
    };
    source.append(locate);
   }
   records.append(source);
   if(node.parent)records.append(disclosure('source:'+node.parent.versionId,()=>sourceVersionDisclosure(node,parent)));
  }
  const adoptedVersion=adoptedFor(node)?.nodeId===node.id?adoptedFor(node).versionId:null;
  records.append(disclosure('version',()=>versionDisclosure(node,adoptedVersion),adoptedVersion));
  const isCurrent=()=>actionContainer.isConnected&&!details.hidden&&selectedId===node.id;
  const context={node,graph,projectId:owner.projectId,pageId:owner.pageId,container:actionContainer,
   pictureActions,editor,records,layout,refresh,select,isCurrent,disclosure,restoreFocus,
   hasReadablePeer:()=>pictureReady.then(ready=>ready&&isCurrent()&&hasReadablePeer(node,isCurrent))};
  actionContainer.append(pictureActions);
  for(const action of actions)action(context);
  recordPanel.hidden=!records.childElementCount;
  restoreFocus(currentFocusTarget());
  details.scrollTop=scrollTop;
 }

 function versionDisclosure(node,adoptedVersion){
  const section=imageVersionElement('div','image-version-metadata');
  const toggle=imageVersionElement('button');
  toggle.id='image-version-version-toggle';toggle.type='button';
  const content=imageVersionElement('div');
  content.id='image-version-version-info';
  function field(key,label,value){
   if(!value)return;
   const row=imageVersionElement('p',null,label+' · '+value+' ');
   const copy=imageVersionElement('button',null,'复制'+label);
   copy.type='button';copy.id='image-version-copy-'+key;
   copy.onclick=async()=>{
    try{await navigator.clipboard.writeText(value);copy.textContent='已复制';}
    catch{
     const input=row.querySelector('input')??imageVersionElement('input');
     input.readOnly=true;input.value=value;input.setAttribute('aria-label',label);
     row.append(input);input.select();copy.textContent='请手动复制';
    }
   };
   row.append(copy);content.append(row);
  }
  field('node','节点标识',node.id);
  field('version','当前版次',node.versionId);
  if(adoptedVersion!==node.versionId)field('adopted','采用版次',adoptedVersion);
  field('source','来源版次',node.parent?.versionId);
  field('source-hash','来源 SHA-256',node.parent?.sha256);
  field('request','原请求',node.imageVersionEdit?.requestId);
  field('hash','图片 SHA-256',node.preview.sha256);
  const feedback=imageVersionElement('p');
  feedback.setAttribute('role','status');
  const target={projectId:owner.projectId,pageId:owner.pageId,nodeId:node.id,versionId:node.versionId};
  bindImageVersionDisclosure(toggle,content,'版次与摘要',async()=>{
   if(node.preview.sha256||content.querySelector('#image-version-copy-hash'))return;
   feedback.textContent='正在核对图片摘要…';
   try{
    const preview=await loadImageVersionPreview(api,target,node);
    if(!preview.sha256)throw new Error('缺少图片摘要。');
    field('hash','图片 SHA-256',preview.sha256);
    feedback.textContent='';
   }catch(error){feedback.textContent='图片摘要待核对。'+error.message;}
  });
  content.append(feedback);
  section.append(toggle,content);
  return section;
 }

 function sourceVersionDisclosure(node,parent){
  const {nodeId,versionId}=node.parent,{projectId,pageId}=owner;
  const section=imageVersionElement('div','image-version-source-version');
  const label=imageVersionElement('p',null,'来源版次 · '+versionId);
  label.id='image-version-source-version';
  const open=imageVersionElement('button');
  open.id='image-version-open-source-version';open.type='button';
  const content=imageVersionElement('div');
  content.id='image-version-source-input';
  const preview=imageVersionElement('img','image-version-large');
  preview.id='image-version-source-preview';preview.alt='此分支使用的输入图版';
  preview.hidden=true;preview.draggable=false;
  const feedback=imageVersionElement('p');feedback.setAttribute('role','status');
  preview.onerror=()=>{preview.hidden=true;feedback.textContent='来源版次的图片暂不可读。';};
  bindImageVersionDisclosure(open,content,'输入图版',async()=>{
   preview.hidden=true;feedback.textContent='正在读取来源版次…';
   try{
    const edit=node.imageVersionEdit;
    const input=edit?.source.nodeId===nodeId&&edit.source.versionId===versionId?
     {url:'/api/projects/'+projectId+'/pages/'+pageId+'/image-edits/'+edit.requestId+'/source'}:
     await loadImageVersionPreview(api,{projectId,pageId,nodeId,versionId},parent?.versionId===versionId?parent:null);
    preview.hidden=false;preview.src=input.url;
    feedback.textContent='';
   }catch(error){feedback.textContent='无法读取来源版次。'+error.message;}
  });
  content.append(label,feedback,preview);
  section.append(open,content);
  return section;
 }

 function select(nodeId,{openDetail=true,focusActionId}={}){
  if(!cards.has(nodeId)){
   const byId=new Map((graph?.nodes??[]).map(node=>[node.id,node]));
   if(!byId.has(nodeId))return false;
   const seen=new Set([nodeId]);
   for(let parent=byId.get(nodeId).parent?.nodeId;byId.has(parent)&&!seen.has(parent);parent=byId.get(parent).parent?.nodeId){
    seen.add(parent);
    revealed.add(parent);
   }
   draw();
   if(!cards.has(nodeId))return false;
  }
  cards.get(selectedId)?.setAttribute('aria-pressed','false');
  if(sourceTrail.at(-1)?.sourceId!==nodeId)sourceTrail.length=0;
  selectedId=nodeId;
  status.hidden=true;
  cards.get(nodeId).setAttribute('aria-pressed','true');
  if(focusActionId)cards.get(nodeId).focus({preventScroll:true});
  detailOpen=openDetail;showDetail(focusActionId);remember();
  return true;
 }

 function outgoingAnchor(position){
  return {x:position.x+imageVersionCardWidth,y:position.y+imageVersionCardHeight/2};
 }

 function placeBranchButton(button,position){
  const {x,y}=outgoingAnchor(position);
  button.style.left=x+'px';button.style.top=y+'px';
 }
 function placePreviewButton(button,{x,y}){
  button.style.left=x+imageVersionCardWidth-30+'px';button.style.top=y+7+'px';
 }

 function updateEdge(edge){
  const parent=positions.get(edge.dataset.parentId),child=positions.get(edge.dataset.childId);
  const {x:fromX,y:fromY}=outgoingAnchor(parent),toY=child.y+imageVersionCardHeight/2;
  const middle=(fromX+child.x)/2;
  edge.setAttribute('d','M '+fromX+' '+fromY+' C '+middle+' '+fromY+' '+middle+' '+toY+' '+child.x+' '+toY);
 }

 function moveCard(nodeId,next){
  positions.set(nodeId,next);
  const card=cards.get(nodeId);
  card.style.left=next.x+'px';card.style.top=next.y+'px';
  const branch=branches.get(nodeId);
  if(branch)placeBranchButton(branch,next);
  const preview=previewButtons.get(nodeId);
  if(preview)placePreviewButton(preview,next);
  for(const edge of edges.get(nodeId)??[])updateEdge(edge);
 }

 function pinchGeometry(points){
  const [first,second]=points.values(),bounds=viewport.getBoundingClientRect();
  return {x:(first.x+second.x)/2-bounds.left,y:(first.y+second.y)/2-bounds.top,
   distance:Math.hypot(first.x-second.x,first.y-second.y)};
 }

 function startDrag(event,nodeId,element){
  if(event.button!==0||!cards.size)return;
  const {pointerId,pointerType,clientX:x,clientY:y}=event,point={x,y};
  if(drag){
   if(drag.pinch||drag.pointerId===pointerId||drag.pointerType!=='touch'||pointerType!=='touch')return;
   const points=new Map([[drag.pointerId,drag.point],[pointerId,point]]);
   if(drag.nodeId){
    if(drag.moved)moveCard(drag.nodeId,drag.start);
    suppressClick.add(drag.nodeId);
   }
   drag={...drag,nodeId:null,start:view,pinch:{points,origin:pinchGeometry(points)},moved:true};
   if(nodeId)suppressClick.add(nodeId);
  }else{
   suppressClick.clear();
   drag={pointerId,pointerType,nodeId,owner,start:nodeId?positions.get(nodeId):view,point,x,y,moved:false};
  }
  element.setPointerCapture(pointerId);
 }

 viewport.onpointerdown=event=>{
  if(event.target!==viewport&&event.target!==surface)return;
  startDrag(event,null,viewport);
 };

 viewport.onpointermove=event=>{
  if(!drag||drag.owner!==owner)return;
  const {pointerId,clientX:x,clientY:y}=event,point={x,y};
  if(drag.pinch){
   const {points,origin}=drag.pinch;
   if(!points.has(pointerId))return;
   points.set(pointerId,point);
   const current=pinchGeometry(points);
   const scale=imageVersionBoundScale(drag.start.scale*current.distance/Math.max(1,origin.distance));
   const ratio=scale/drag.start.scale;
   view={x:current.x+(drag.start.x-origin.x)*ratio,y:current.y+(drag.start.y-origin.y)*ratio,scale};
   viewport.dataset.dragging='true';event.preventDefault();applyView();
   return;
  }
  if(pointerId!==drag.pointerId)return;
  drag.point=point;
  const dx=x-drag.x,dy=y-drag.y;
  if(!drag.moved&&Math.hypot(dx,dy)<4)return;
  drag.moved=true;viewport.dataset.dragging='true';
  event.preventDefault();
  if(drag.nodeId){
   const bounded=value=>Math.max(-imageVersionCoordinateLimit,Math.min(imageVersionCoordinateLimit,value));
   moveCard(drag.nodeId,{x:bounded(drag.start.x+dx/view.scale),y:bounded(drag.start.y+dy/view.scale)});
  }else{
   view={...drag.start,x:drag.start.x+dx,y:drag.start.y+dy};applyView();
  }
 };

 function finishDrag(event,save){
  if(!drag||!(drag.pinch?drag.pinch.points.has(event.pointerId):drag.pointerId===event.pointerId))return;
  const current=drag;drag=null;delete viewport.dataset.dragging;
  if(current.owner!==owner)return;
  if(owner.refreshAfterDrag){owner.refreshAfterDrag=false;void refresh();}
  if(!current.moved)return;
  if(!current.nodeId){
   if(!save){view=current.start;applyView();}
   else remember();
   return;
  }
  if(!save){moveCard(current.nodeId,current.start);return;}
  suppressClick.add(current.nodeId);
  const position=positions.get(current.nodeId);
  if(position.x===current.start.x&&position.y===current.start.y)return;
  const saved=saveLayout(current.nodeId,{position});
  draw(true);
  return saved;
 }

 viewport.onpointerup=event=>finishDrag(event,true);
 viewport.onpointercancel=event=>finishDrag(event,false);
 viewport.onlostpointercapture=viewport.onpointercancel;

 function visibleLayout(){
  const layout={...graph.layout};
  for(const write of queuedLayouts){
   if(write.key===owner.key)layout[write.nodeId]={...layout[write.nodeId],...write.changes};
  }
  return layout;
 }

 function saveLayout(nodeId,changes){
  const {key,projectId,pageId}=owner;
  const write={key,nodeId,changes};
  queuedLayouts.push(write);
  const path='/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas/layout';
  layoutWrite=layoutWrite.then(async()=>{
   let failure;
   try{
    const {node}=await api(path,{nodeId,...changes});
    if(key===owner.key&&graph){
     graph.layout={...graph.layout,[nodeId]:node};
     layoutChange++;
    }
   }catch(error){failure=error;}
   finally{queuedLayouts.splice(queuedLayouts.indexOf(write),1);}
   if(failure&&key===owner.key&&graph){
    draw(true);
    status.hidden=false;status.textContent='无法保存图版排列。'+failure.message;
   }
  });
  return layoutWrite;
 }

 function draw(layoutOnly=false){
  const focusedCard=document.activeElement?.dataset?.nodeId;
  const focusedBranch=document.activeElement?.dataset?.versionBranchId;
  const focusedPreview=document.activeElement?.dataset?.versionPreviewId;
  const oldPositions=positions;
  edges=new Map();
  empty.hidden=!!graph.nodes.length;
  const layout=visibleLayout(),placement=placeImageVersionNodes(graph.nodes,layout);
  positions=placement.positions;
  const hidden=collapsedDescendants(placement.children,layout,revealed);
  if(hidden.has(selectedId)){selectedId=null;detailOpen=false;remember();layoutOnly=false;}
  const visible=new Set(graph.nodes.filter(node=>!hidden.has(node.id)).map(node=>node.id));
  function removeCard(id){
   const card=cards.get(id);
   if(!card)return;
   visiblePreviews?.unobserve(card.querySelector('img'));
   for(const items of [cards,branches,previewButtons]){
    items.get(id)?.remove();
    items.delete(id);
   }
  }
  for(const id of cards.keys())if(!visible.has(id))removeCard(id);
  for(const [id,path] of paths)if(!visible.has(id)){path.remove();paths.delete(id);}
  function moved(id){
   const old=oldPositions.get(id),next=positions.get(id);
   return !old||old.x!==next.x||old.y!==next.y;
  }
  for(const node of graph.nodes){
   if(hidden.has(node.id))continue;
   const {x,y}=positions.get(node.id),parent=positions.get(node.parent?.nodeId);
   // 每条连线由唯一的直接后继标识。
   let path=paths.get(node.id);
   if(parent&&visible.has(node.parent.nodeId)){
    if(!path){
     path=document.createElementNS(svgNamespace,'path');
     path.setAttribute('class','image-version-edge');
     path.dataset.childId=node.id;
     paths.set(node.id,path);links.append(path);
    }
    if(path.dataset.parentId!==node.parent.nodeId||moved(node.id)||moved(node.parent.nodeId)){
     path.dataset.parentId=node.parent.nodeId;
     updateEdge(path);
    }
    for(const id of [path.dataset.parentId,path.dataset.childId]){
     if(!edges.has(id))edges.set(id,[]);
     edges.get(id).push(path);
    }
   }else if(path){path.remove();paths.delete(node.id);}
   const collapsed=placement.children.has(node.id)?!!layout[node.id]?.collapsed&&!revealed.has(node.id):null;
   const current=graph.currentOriginalId===node.id,adopted=adoptedFor(node)?.nodeId;
   const version=adoptedFor(node)?.versionId;
   const adoptionLabel=adopted!==node.id?'':version&&version!==node.versionId?' · 已采用较早保存版':node.kind==='layered'?' · 已采用分层稿':' · 已采用整图';
   const previous=cards.get(node.id);
   const signature=JSON.stringify([node,current,adoptionLabel,collapsed]);
   if(previous?.signature===signature){
    if(moved(node.id))moveCard(node.id,{x,y});
    if(previous.getAttribute('aria-pressed')!==String(node.id===selectedId))
     previous.setAttribute('aria-pressed',String(node.id===selectedId));
    continue;
   }
   removeCard(node.id);
   const card=imageVersionElement('button','image-version-node');
   card.signature=signature;
   card.type='button';card.id='image-version-node-'+node.id;
   card.dataset.nodeId=node.id;card.title=node.name;
   card.dataset.nodeKind=node.kind;
   card.style.left=x+'px';card.style.top=y+'px';
   card.setAttribute('aria-pressed',String(node.id===selectedId));
   const image=imageVersionElement('img');
   image.loading='lazy';image.alt=node.name;image.draggable=false;
   image.onerror=()=>{image.hidden=true;};
   const name=imageVersionElement('strong','image-version-node-name',node.name);
   const type=node.kind==='original'?(graph.currentOriginalId===node.id?'当前原图':'历史原图'):
    node.kind==='layered'?'分层稿':'整图候选';
   const status=type+adoptionLabel;
   const label=imageVersionElement('span','image-version-node-status',status);
   const pending=node.preview.status==='pending'?imageVersionElement('span','image-version-preview-note','预览更新中'):null;
   if(pending)card.append(pending);
   image.loadImageVersion=()=>assignPreview(image,node,{thumbnail:true,onReady:()=>{if(pending)pending.hidden=true;},missing:()=>{
    if(pending)pending.textContent='预览待重试';
    else image.onerror();
   }});
   card.append(image,name,label);
   card.onpointerdown=event=>{
    event.stopPropagation();
    startDrag(event,node.id,card);
   };
   card.onclick=event=>{
    if(event.detail&&suppressClick.delete(node.id))return;
    const selection={node,graph,projectId:owner.projectId,pageId:owner.pageId,event};
    if(!selectionHandlers.some(handler=>handler(selection)))select(node.id);
   };
   cards.set(node.id,card);surface.append(card);
   if(onPreview&&(node.preview.url||node.preview.layoutUrl)){
    const preview=imageVersionElement('button','image-version-node-preview');
    preview.type='button';preview.id='image-version-node-preview-'+node.id;
    preview.dataset.versionPreviewId=node.id;
    preview.title='放大查看';
    preview.setAttribute('aria-label','放大查看 · '+node.name);
    placePreviewButton(preview,{x,y});
    preview.onpointerdown=event=>event.stopPropagation();
    preview.onclick=()=>onPreview({node,projectId:owner.projectId,pageId:owner.pageId,trigger:preview});
    previewButtons.set(node.id,preview);surface.append(preview);
   }
   if(collapsed!==null){
    const branch=imageVersionElement('button','image-version-branch-toggle',collapsed?'+':'−');
    branch.type='button';branch.id='image-version-branch-'+node.id;
    branch.dataset.versionBranchId=node.id;
    placeBranchButton(branch,{x,y});
    branch.setAttribute('aria-expanded',String(!collapsed));
    branch.setAttribute('aria-label',(collapsed?'展开分支':'折叠分支')+' · '+node.name);
    branch.onpointerdown=event=>event.stopPropagation();
    branch.onclick=()=>{
     revealed.delete(node.id);
     const saved=saveLayout(node.id,{collapsed:!collapsed});
     draw(true);
     return saved;
    };
    branches.set(node.id,branch);surface.append(branch);
   }
   if(visiblePreviews&&node.preview.layoutUrl&&!node.preview.thumbnailUrl)visiblePreviews.observe(image);
   else image.loadImageVersion();
  }
  if(focusedCard)cards.get(focusedCard)?.focus({preventScroll:true});
  else if(focusedBranch)branches.get(focusedBranch)?.focus({preventScroll:true});
  else if(focusedPreview)previewButtons.get(focusedPreview)?.focus({preventScroll:true});
  locateOriginal.disabled=!positions.has(graph.currentOriginalId);
  locateAdopted.disabled=!positions.has(graph.adoptedWhole?.nodeId);
  locateLayered.disabled=!positions.has(graph.adoptedLayered?.nodeId);
  if(!layoutOnly)showDetail();
  applyView();
 }

 function restoreView(snapshot){
  view=snapshot.view??{x:-(snapshot.left??0),y:-(snapshot.top??0),scale:1};
  if(![view.x,view.y,view.scale].every(Number.isFinite)||view.scale<=0)view={...imageVersionDefaultView};
  revealed=new Set(Array.isArray(snapshot.revealed)?snapshot.revealed:[]);
  selectedId=snapshot.selectedId??null;
  detailOpen=snapshot.detailOpen===true;
 }

 function restoreViewport(snapshot){
  if(!graph||snapshot?.key!==owner?.key)return false;
  restoreView(snapshot);draw();remember();
  return true;
 }

 function scheduleUpdates(){
  clearTimeout(updateTimer);
  if(!root.hidden&&graph?.requests?.some(item=>!item.archived&&(item.status==='queued'||item.status==='running'||
   item.status==='failed'&&item.attemptCount<item.callLimit)))
   updateTimer=setTimeout(()=>refresh({background:true}),2500);
 }

 async function refresh({background=false}={}){
  if(!owner||root.hidden)return;
  const {projectId,pageId,nodeId}=owner;
  const current=++request;
  if(!graph){status.hidden=false;status.textContent='正在读取这个界面的图版…';}
  try{
   await layoutWrite;
   if(current!==request)return;
   const change=layoutChange;
   const value=await api('/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas');
   if(current!==request||root.hidden)return;
   if(drag?.nodeId){owner.refreshAfterDrag=true;return;}
   if(change!==layoutChange&&graph)value.layout=graph.layout;
   if(background&&JSON.stringify(value)===JSON.stringify(graph))return;
   graph=value;
   onAdoption?.({projectId,pageId,adoption:graph.adoption});
   if(position){restoreView(position);position=null;}
   const intended=owner.nodeId===nodeId?nodeId:null;
   if(intended){
    owner.nodeId=null;
    const missingNode=!graph.nodes.some(node=>node.id===intended);
    const missingTask=owner.taskId&&!graph.requests?.some(task=>task.requestId===owner.taskId&&task.source.nodeId===intended);
    if(missingNode||missingTask){
     selectedId=null;detailOpen=false;owner.editNode=false;
     draw();
     status.hidden=false;
     status.textContent=(missingNode?'此界面中找不到指定图版。':'此图版中找不到指定的原任务。')+'请重新选择图版，或返回工程列表。';
     return;
    }
   }
   if(!graph.nodes.some(node=>node.id===selectedId)){selectedId=null;detailOpen=false;}
   draw();
   status.hidden=true;
   if(intended&&(selectedId!==intended||owner.taskId&&!detailOpen))locateVersion(intended,{openDetail:true,focus:false});
   if(owner.editNode&&nodeId){
    owner.editNode=false;
    const target=nodeTarget(nodeId);
    if(target)void onEdit?.(target);
   }
  }catch(error){
   if(current!==request||background)return;
   owner.revision=null;
   status.hidden=false;status.textContent='无法读取图版。'+error.message;
  }finally{
   if(current===request)scheduleUpdates();
  }
 }

 function render(project,page,{visible,nodeId,editNode,taskId}){
  if(!visible){
   if(!root.hidden&&owner){
    drag=null;delete viewport.dataset.dragging;
    owner.revision=null;request++;
   }
   root.hidden=true;clearTimeout(updateTimer);return;
  }
  const key=['layerscene-image-version-view',scope,project.id,page.id].join(':');
  if(owner?.key!==key){
   remember();
   owner={key,projectId:project.id,pageId:page.id,nodeId,routeNodeId:nodeId,editNode,taskId,revision:null};
   try{position=JSON.parse(positionStorage.getItem(key));}catch{position=null;}
   graph=null;selectedId=null;detailOpen=false;drag=null;
   readablePreviews.clear();detailDisclosures.clear();detailScope=null;sourceTrail.length=0;
   view={...imageVersionDefaultView};revealed=new Set();
   visiblePreviews?.disconnect();
   cards.clear();branches.clear();previewButtons.clear();paths.clear();edges.clear();positions.clear();
   links.replaceChildren();surface.replaceChildren(links);details.hidden=true;empty.hidden=true;
   locateOriginal.disabled=true;locateAdopted.disabled=true;locateLayered.disabled=true;
   delete viewport.dataset.dragging;
   applyView();
  }else if(owner.routeNodeId!==nodeId){
   owner.routeNodeId=nodeId;owner.nodeId=nodeId;
   if(nodeId&&graph&&root.hidden===false&&locateVersion(nodeId,{openDetail:true,focus:false}))owner.nodeId=null;
  }
  root.hidden=false;
  if(owner.revision!==project.revision){
   owner.revision=project.revision;
   void refresh();
  }else scheduleUpdates();
 }

 function nodeTarget(id=selectedId??graph?.currentOriginalId){
  const node=graph?.nodes.find(item=>item.id===id);
  return node?{node,projectId:owner.projectId,pageId:owner.pageId}:null;
 }

 return {render,refresh,select,locateVersion,captureViewport,restoreViewport,
  whenLayoutSaved:()=>layoutWrite,
  resumeDetail(){
   const load=resumeDetailImage;
   resumeDetailImage=null;
   if(!root.hidden&&!details.hidden)load?.();
  },
  registerNodeAction(action){actions.push(action);},
  registerNodeSelection(handler){selectionHandlers.push(handler);},
 };
}
