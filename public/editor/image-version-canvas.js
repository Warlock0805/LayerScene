import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {renderPagePreview} from './export-panel.js';

const svgNamespace='http://www.w3.org/2000/svg';
const imageVersionCardWidth=188,imageVersionColumnStep=246,imageVersionRowStep=204;

function placeImageVersionNodes(nodes){
 const positions=new Map(),children=new Map(),roots=[],ids=new Set(nodes.map(node=>node.id));
 for(const node of nodes){
  const parent=node.parent?.nodeId;
  if(!ids.has(parent)){roots.push(node);continue;}
  if(!children.has(parent))children.set(parent,[]);
  children.get(parent).push(node);
 }
 let row=0,columns=0;
 for(const root of [...roots,...nodes]){
  if(positions.has(root.id))continue;
  const pending=[{node:root,depth:0}];
  while(pending.length){
   const {node,depth}=pending.pop();
   if(positions.has(node.id))continue;
   positions.set(node.id,{x:24+depth*imageVersionColumnStep,y:24+row*imageVersionRowStep});
   columns=Math.max(columns,depth+1);
   const next=(children.get(node.id)??[]).filter(child=>!positions.has(child.id));
   for(const child of next.toReversed())pending.push({node:child,depth:depth+1});
   if(!next.length)row++;
  }
 }
 return {positions,width:columns*imageVersionColumnStep+24,height:row*imageVersionRowStep+24};
}

function imageVersionElement(tag,className,text){
 const element=document.createElement(tag);
 if(className)element.className=className;
 if(text)element.textContent=text;
 return element;
}

export function initImageVersionCanvas({root,api,scope}){
 const viewport=root.querySelector('#image-version-viewport');
 const surface=root.querySelector('#image-version-nodes');
 const details=root.querySelector('#image-version-detail');
 const empty=root.querySelector('#image-version-empty');
 const status=root.querySelector('#image-version-status');
 const actions=[];
 let owner=null,graph=null,selectedId=null,detailOpen=false,request=0,position=null;
 let cards=new Map(),updateTimer;
 const previewCache=new Map();
 const visiblePreviews=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const entry of entries){
   if(!entry.isIntersecting)continue;
   visiblePreviews.unobserve(entry.target);
   entry.target.loadImageVersion();
  }
 },{root:viewport}):null;

 function assignPreview(image,node,{thumbnail=false,missing}={}){
  const {url,thumbnailUrl,layoutUrl}=node.preview;
  if(url){image.src=(thumbnail&&thumbnailUrl)||url;return;}
  if(!layoutUrl){image.onerror?.();return;}
  if(!previewCache.has(layoutUrl)){
   const preview=api(layoutUrl).then(async snapshot=>{
    const assets=await Promise.all(snapshot.assets.map(asset=>loadBatchLayoutAsset(asset)));
    return 'data:image/png;base64,'+await renderPagePreview({layout:snapshot.layout,assets});
   });
   if(previewCache.size>=24)previewCache.delete(previewCache.keys().next().value);
   previewCache.set(layoutUrl,preview);
   preview.catch(()=>{if(previewCache.get(layoutUrl)===preview)previewCache.delete(layoutUrl);});
  }
  previewCache.get(layoutUrl).then(src=>{image.src=src;},()=>missing?.());
 }

 function remember(){
  if(!owner||!graph)return;
  try{
   localStorage.setItem(owner.key,JSON.stringify({selectedId,detailOpen,left:viewport.scrollLeft,top:viewport.scrollTop}));
  }catch{}
 }

 function showDetail(){
  const node=graph?.nodes.find(item=>item.id===selectedId);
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
  available.hidden=true;
  image.alt=node.name;image.draggable=false;
  image.onerror=()=>{image.hidden=true;available.hidden=false;};
  const size=imageVersionElement('p','image-version-dimensions');
  const showSize=()=>{
   const width=node.preview.width??image.naturalWidth,height=node.preview.height??image.naturalHeight;
   size.textContent=width&&height?width+' × '+height+' 像素':'尺寸待核对';
  };
  image.onload=showSize;
  showSize();
  assignPreview(image,node,{missing:image.onerror});
  details.append(heading,image,available,size);
  const parent=graph.nodes.find(item=>item.id===node.parent?.nodeId);
  if(node.kind!=='original'){
   const source=imageVersionElement('p','image-version-direct-source',parent?'直接来源 · '+parent.name:'来源待核对');
   if(parent){
    const locate=imageVersionElement('button',null,'定位来源');
    locate.type='button';
    locate.onclick=()=>{select(parent.id);cards.get(parent.id)?.focus();};
    source.append(locate);
   }
   details.append(source);
  }
  const actionContainer=imageVersionElement('div','image-version-node-actions');
  details.append(actionContainer);
  const context={node,graph,projectId:owner.projectId,pageId:owner.pageId,container:actionContainer,refresh,select};
  for(const action of actions)action(context);
 }

 function select(nodeId,{openDetail=true}={}){
  if(!cards.has(nodeId))return false;
  cards.get(selectedId)?.setAttribute('aria-pressed','false');
  selectedId=nodeId;
  cards.get(nodeId).setAttribute('aria-pressed','true');
  detailOpen=openDetail;showDetail();remember();
  return true;
 }

 function draw(){
  const previouslyFocused=cards.get(selectedId)===document.activeElement;
  cards=new Map();
  visiblePreviews?.disconnect();
  surface.replaceChildren();
  empty.hidden=!!graph.nodes.length;
  const {positions,width,height}=placeImageVersionNodes(graph.nodes);
  surface.style.width=width+'px';surface.style.height=height+'px';
  const links=document.createElementNS(svgNamespace,'svg');
  links.setAttribute('class','image-version-links');
  links.setAttribute('aria-hidden','true');
  links.setAttribute('width',String(width));links.setAttribute('height',String(height));
  surface.append(links);
  for(const node of graph.nodes){
   const {x,y}=positions.get(node.id),parent=positions.get(node.parent?.nodeId);
   if(parent){
    const fromX=parent.x+imageVersionCardWidth,fromY=parent.y+86,toY=y+86;
    const middle=(fromX+x)/2,path=document.createElementNS(svgNamespace,'path');
    path.setAttribute('class','image-version-edge');
    path.setAttribute('d','M '+fromX+' '+fromY+' C '+middle+' '+fromY+' '+middle+' '+toY+' '+x+' '+toY);
    path.dataset.parentId=node.parent.nodeId;path.dataset.childId=node.id;
    links.append(path);
   }
   const card=imageVersionElement('button','image-version-node');
   card.type='button';card.id='image-version-node-'+node.id;
   card.dataset.nodeId=node.id;
   card.style.left=x+'px';card.style.top=y+'px';
   card.setAttribute('aria-pressed',String(node.id===selectedId));
   const image=imageVersionElement('img');
   image.loading='lazy';image.alt=node.name;image.draggable=false;
   image.onerror=()=>{image.hidden=true;};
   image.loadImageVersion=()=>assignPreview(image,node,{thumbnail:true,missing:image.onerror});
   const name=imageVersionElement('strong','image-version-node-name',node.name);
   const label=imageVersionElement('span','image-version-node-status',node.status);
   card.append(image,name,label);
   card.onclick=()=>select(node.id);
   cards.set(node.id,card);surface.append(card);
   if(visiblePreviews&&node.preview.layoutUrl&&!node.preview.thumbnailUrl)visiblePreviews.observe(image);
   else image.loadImageVersion();
  }
  if(previouslyFocused)cards.get(selectedId)?.focus();
  showDetail();
 }

 function restore(data){
  const old=position;
  position=null;
  if(old&&data.nodes.some(node=>node.id===old.selectedId)){
   selectedId=old.selectedId;detailOpen=old.detailOpen;
  }
  return old;
 }

 function scheduleUpdates(){
  clearTimeout(updateTimer);
  if(!root.hidden&&graph?.requests?.some(item=>item.status==='queued'||item.status==='running'||
   item.status==='failed'&&item.attemptCount<item.callLimit))
   updateTimer=setTimeout(()=>refresh({background:true}),2500);
 }

 async function refresh({background=false}={}){
  if(!owner||root.hidden)return;
  const {projectId,pageId,nodeId}=owner;
  const current=++request;
  if(!graph){status.hidden=false;status.textContent='正在读取这个界面的图版…';}
  try{
   const value=await api('/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas');
   if(current!==request)return;
   if(background&&JSON.stringify(value)===JSON.stringify(graph))return;
   graph=value;
   const old=restore(value);
   if(nodeId&&graph.nodes.some(node=>node.id===nodeId)){
    if(selectedId!==nodeId){selectedId=nodeId;detailOpen=true;}
    owner.nodeId=null;
   }
   if(!graph.nodes.some(node=>node.id===selectedId)){selectedId=null;detailOpen=false;}
   draw();
   status.hidden=true;
   if(old)viewport.scrollTo(old.left??0,old.top??0);
  }catch(error){
   if(current!==request||background)return;
   owner.revision=null;
   status.hidden=false;status.textContent='无法读取图版。'+error.message;
  }finally{
   if(current===request)scheduleUpdates();
  }
 }

 function render(project,page,{visible,nodeId}){
  if(!visible){root.hidden=true;clearTimeout(updateTimer);return;}
  const key=['layerscene-image-version-view',scope,project.id,page.id].join(':');
  if(owner?.key!==key){
   remember();
   owner={key,projectId:project.id,pageId:page.id,nodeId,revision:null};
   try{position=JSON.parse(localStorage.getItem(key));}catch{position=null;}
   graph=null;selectedId=null;detailOpen=false;
   cards=new Map();
   surface.replaceChildren();details.hidden=true;empty.hidden=true;
   viewport.scrollTo(0,0);
  }
  root.hidden=false;
  if(owner.revision!==project.revision){
   owner.revision=project.revision;
   void refresh();
  }else scheduleUpdates();
 }

 viewport.onscroll=remember;
 return {render,refresh,select,registerNodeAction(action){actions.push(action);}};
}
