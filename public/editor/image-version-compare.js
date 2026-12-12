import {loadBatchLayoutAsset} from './batch-workbench-layout.js';
import {renderPagePreview} from './export-panel.js';
import {loadImageVersionPreview} from './image-version-layered.js';

const compareBase='/api/image-version-comparisons/';
const comparisonSideNames={left:'左侧',right:'右侧'};
const comparisonSideKeys=Object.keys(comparisonSideNames);
const fittedComparisonView=()=>({x:0,y:0,scale:1});
const canCompare=node=>node.preview?.url||node.preview?.layoutUrl;

function comparisonElement(tag,id,text){
 const element=document.createElement(tag);
 if(id)element.id=id;
 if(text)element.textContent=text;
 if(tag==='button')element.type='button';
 return element;
}

function createComparisonPane(side,{update,fail,measure}){
 const base='image-version-compare-'+side;
 const label=comparisonSideNames[side]??'当前';
 const panel=comparisonElement('section',base);
 panel.className='image-version-compare-pane';
 panel.setAttribute('aria-labelledby',base+'-title');
 const heading=comparisonElement('div');
 heading.className='image-version-compare-heading';
 const title=comparisonElement('h3',base+'-title',label);
 const version=comparisonElement('p',base+'-version');
 heading.append(title,version);
 const viewport=comparisonElement('div',base+'-viewport');
 viewport.className='image-version-compare-view';
 viewport.tabIndex=0;
 viewport.setAttribute('aria-label',label+'图版。滚轮缩放，拖动平移。也可用加减键和方向键。');
 const image=comparisonElement('img',base+'-image');
 image.draggable=false;
 const message=comparisonElement('p',base+'-status','正在读取'+label+'图版…');
 message.setAttribute('role','status');
 viewport.append(image,message);
 panel.append(heading,viewport);
 let view=fittedComparisonView(),drag=null;
 let ready=false;

 function setView(next){
  view=next;
  image.style.transform='translate('+view.x*100+'%, '+view.y*100+'%) scale('+view.scale+')';
 }
 function resize(factor,anchorX=0,anchorY=0){
  const scale=Math.min(12,Math.max(0.3,view.scale*factor));
  const ratio=scale/view.scale;
  update(side,{scale,x:anchorX+(view.x-anchorX)*ratio,y:anchorY+(view.y-anchorY)*ratio});
 }
 function pan(x,y){update(side,{...view,x:view.x+x,y:view.y+y});}

 viewport.onwheel=event=>{
  if(!ready||!event.deltaY)return;
  event.preventDefault();
  const rect=viewport.getBoundingClientRect();
  resize(Math.exp(Math.max(-150,Math.min(150,-event.deltaY))*0.004),
   (event.clientX-rect.left)/viewport.clientWidth-0.5,(event.clientY-rect.top)/viewport.clientHeight-0.5);
 };
 viewport.onpointerdown=event=>{
  if(!ready||drag||event.button!==0)return;
  drag={id:event.pointerId,x:event.clientX,y:event.clientY};
  viewport.focus({preventScroll:true});
  viewport.setPointerCapture(event.pointerId);
 };
 viewport.onpointermove=event=>{
  if(drag?.id!==event.pointerId)return;
  pan((event.clientX-drag.x)/viewport.clientWidth,(event.clientY-drag.y)/viewport.clientHeight);
  drag.x=event.clientX;drag.y=event.clientY;
 };
 viewport.onlostpointercapture=()=>{drag=null;};
 viewport.onkeydown=event=>{
  if(!ready||event.altKey||event.ctrlKey||event.metaKey)return;
  const axes={ArrowLeft:[-0.04,0],ArrowRight:[0.04,0],ArrowUp:[0,-0.04],ArrowDown:[0,0.04]};
  if(event.key==='+'||event.key==='=')resize(1.25);
  else if(event.key==='-')resize(1/1.25);
  else if(axes[event.key])pan(...axes[event.key]);
  else return;
  event.preventDefault();
 };

 function showError(error){
  ready=false;
  image.hidden=true;
  message.hidden=false;
  message.textContent=label+'图片无法读取。'+(error??'请重新选图。');
  fail();
 }
 image.onerror=()=>showError();
 image.onload=()=>measure(side,{width:image.naturalWidth,height:image.naturalHeight});
 function setSource(info){
  title.title=title.textContent=side==='single'?info.name:label+' · '+info.name;
  version.title=version.textContent='图版 '+info.versionId;
  image.alt=info.name;
  if(info.url){
   ready=true;
   image.hidden=false;
   message.hidden=true;
   image.src=info.url;
  }
 }
 image.hidden=true;
 return {panel,setSource,setView,showError,get view(){return view;}};
}

export function initImageVersionCompare({canvas,root,api,token,onCloseLink}){
 let origin=null,comparison=null,returnFocus=null;
 const choosing=comparisonElement('div','image-version-compare-choose');
 choosing.hidden=true;
 const status=comparisonElement('span','image-version-compare-instruction');
 status.setAttribute('role','status');
 const cancel=comparisonElement('button','image-version-compare-cancel','取消选图');
 choosing.append(status,cancel);
 root.append(choosing);

 const dialog=comparisonElement('dialog','image-version-compare-dialog');
 dialog.setAttribute('aria-labelledby','image-version-compare-title');
 const toolbar=comparisonElement('div','image-version-compare-toolbar');
 const title=comparisonElement('h2','image-version-compare-title','图版对比');
 const linked=comparisonElement('button','image-version-compare-linked','联动');
 linked.setAttribute('aria-pressed','false');
 const fit=comparisonElement('button','image-version-compare-fit','适合窗口');
 const browser=comparisonElement('a','image-version-compare-browser','在独立浏览器打开');
 browser.className='button';browser.target='_blank';browser.rel='noopener';
 const closeButton=comparisonElement('button','image-version-compare-close','×');
 closeButton.setAttribute('aria-label','关闭对比');
 closeButton.title='关闭对比';
 const result=comparisonElement('p','image-version-compare-result');
 result.setAttribute('role','status');
 const chooseAgain=comparisonElement('button','image-version-compare-reselect','返回画布重新选图');
 const images=comparisonElement('div','image-version-compare-images');
 toolbar.append(title,linked,fit,browser,closeButton);
 dialog.append(toolbar,result,chooseAgain,images);
 document.body.append(dialog);

 function focusStart(start){
  start.focus({preventScroll:true});
  start.scrollIntoView?.({block:'nearest',inline:'nearest'});
 }
 function close(){
  const previous=origin,closed=comparison;
  returnFocus=null;
  comparison=null;
  if(!closed?.single)origin=null;
  choosing.hidden=!origin;
  if(dialog.open)dialog.close();
  if(closed?.single){
   const trigger=closed.single.trigger;
   const target=trigger?.isConnected?trigger:root.querySelector('#image-version-node-preview-'+closed.single.node.id);
   (target??root.querySelector('#image-version-viewport'))?.focus({preventScroll:true});
   return;
  }
  if(closed?.resumed)onCloseLink();
  if((previous&&canvas.restoreViewport(previous.viewport))||closed?.resumed){
   const start=root.querySelector('#image-version-compare-start');
   const selected=previous&&root.querySelector('#image-version-node-'+previous.nodeId);
   const target=start?.getClientRects?.().length?start:selected??root.querySelector('#image-version-viewport');
   if(start&&target===start)focusStart(start);
   else target?.focus({preventScroll:true});
   if(previous&&start&&target!==start)returnFocus={nodeId:previous.nodeId,fallback:target};
  }
 }
 function updateSide(side,view){
  if(!comparison)return;
  comparison.lastSide=side;
  comparison.panes[side].setView(view);
  if(comparison.linked)comparison.panes[side==='left'?'right':'left'].setView(view);
 }
 function setLinked(value){
  if(!comparison)return;
  comparison.linked=value;
  linked.setAttribute('aria-pressed',String(value));
  if(value)updateSide(comparison.lastSide,comparison.panes[comparison.lastSide].view);
 }
 function showError(message){
  result.textContent=message;
  result.hidden=false;
  images.hidden=true;
  chooseAgain.hidden=false;
 }
 function show({resumed=false,single=null}={}){
  const own={resumed,single,linked:false,linkChanged:false,lastSide:'left',panes:{},dimensions:{},group:null};
  comparison=own;
  choosing.hidden=true;
  linked.disabled=true;
  linked.hidden=!!single;
  fit.disabled=true;
  browser.hidden=true;
  title.textContent=single?'图版预览':'图版对比';
  const closeLabel=single?'关闭预览':'关闭对比';
  closeButton.title=closeLabel;closeButton.setAttribute('aria-label',closeLabel);
  result.hidden=true;
  chooseAgain.hidden=true;
  images.hidden=false;
  images.dataset.single=String(!!single);
  images.replaceChildren();
  for(const side of single?['single']:comparisonSideKeys){
   const pane=createComparisonPane(side,{update:updateSide,
    fail:()=>{if(comparison===own&&!single)chooseAgain.hidden=false;},
    measure:(side,dimensions)=>{if(comparison===own&&!single)measure(own,side,dimensions);},
   });
   own.panes[side]=pane;
   images.append(pane.panel);
  }
  setLinked(false);
  dialog.showModal();
  closeButton.focus();
  return own;
 }
 async function preview(target){
  const {node,projectId,pageId}=target;
  const own=show({single:target});
  const pane=own.panes.single;
  pane.setSource({name:node.name,versionId:node.versionId});
  try{
   const image=await loadImageVersionPreview(api,{projectId,pageId,nodeId:node.id,versionId:node.versionId},node);
   if(comparison!==own)return;
   if(!image.url)throw new Error('请核对图版原文件。');
   pane.setSource({name:node.name,versionId:node.versionId,url:image.url});
   fit.disabled=false;
  }catch(error){if(comparison===own)pane.showError(error.message);}
 }
 function measure(own,side,dimensions){
  if(dimensions.width&&dimensions.height)own.dimensions[side]=dimensions;
  const {left,right}=own.dimensions;
  if(!own.linkChanged&&left&&right)setLinked(left.width===right.width&&left.height===right.height);
 }
 function groupDisplay(own,group){
  if(comparison!==own)return;
  own.group=group;
  for(const side of comparisonSideKeys){
   own.panes[side].setSource(group[side]);
   measure(own,side,group[side]);
  }
  linked.disabled=false;
  fit.disabled=false;
 }
 function enableHandoff(group){
  const address=new URL('/',location.href);
  address.search=new URLSearchParams({projectId:group.projectId,pageId:group.pageId,view:'versions',
   nodeId:group.left.nodeId,comparison:group.id});
  browser.href=address.href;
  browser.hidden=false;
 }
 async function capture(own,group,side){
  const {preview}=group[side];
  const {url}=preview;
  let blob;
  if(url){
   if(!url.startsWith('/api/'))throw new Error('图版图片地址待核对。');
   const response=await fetch(url,{headers:{'X-LayerScene-Token':token}});
   if(!response.ok)throw new Error('请核对原图版的文件。');
   blob=await response.blob();
  }else{
   if(preview.error)throw new Error(preview.error);
   const snapshot=preview.snapshot;
   const assets=await Promise.all(snapshot.assets.map(asset=>loadBatchLayoutAsset(asset,{headers:{'X-LayerScene-Token':token}})));
   const png=atob(await renderPagePreview({layout:snapshot.layout,assets}));
   blob=new Blob([Uint8Array.from(png,character=>character.charCodeAt(0))],{type:'image/png'});
  }
  if(comparison!==own)return false;
  const response=await fetch(compareBase+group.id+'/'+side,{method:'PUT',headers:{'X-LayerScene-Token':token},
   body:blob});
  const image=await response.json();
  if(!response.ok)throw new Error(image.error);
  if(comparison!==own)return false;
  own.panes[side].setSource(image);
  return true;
 }
 async function openSelection(own,selection,right){
  const {projectId,pageId,nodeId,versionId}=selection;
  const path='/api/projects/'+projectId+'/pages/'+pageId+'/image-version-comparisons';
  try{
   const group=await api(path,{left:{nodeId,versionId},right});
   if(comparison!==own)return;
   groupDisplay(own,group);
   const outcomes=await Promise.all(comparisonSideKeys.map(async side=>{
    try{return await capture(own,group,side);}
    catch(error){
     if(comparison===own)own.panes[side].showError(error.message);
     return false;
    }
   }));
   if(comparison===own&&outcomes.every(Boolean))enableHandoff(group);
  }catch(error){
   if(comparison===own)showError(error.message);
  }
 }
 async function resume(id,{projectId,pageId}){
  const own=show({resumed:true});
  try{
   const group=await api(compareBase+id);
   if(comparison!==own)return;
   if(group.projectId!==projectId||group.pageId!==pageId)throw new Error('这组对比属于另一个界面，请从原地址打开。');
   groupDisplay(own,group);
   for(const side of comparisonSideKeys)if(!group[side].url)own.panes[side].showError();
  }catch(error){
   if(comparison===own)showError(error.message);
  }
 }

 cancel.onclick=closeButton.onclick=close;
 chooseAgain.onclick=async()=>{
  const own=comparison;
  await canvas.refresh({background:true});
  if(comparison===own)close();
 };
 dialog.oncancel=event=>{event.preventDefault();close();};
 linked.onclick=()=>{comparison.linkChanged=true;setLinked(!comparison.linked);};
 fit.onclick=()=>{
  for(const pane of Object.values(comparison.panes))pane.setView(fittedComparisonView());
 };
 browser.onclick=async event=>{
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  const own=comparison;
  try{await api(compareBase+own.group.id+'/open',{});}
  catch(error){
   if(comparison===own){result.hidden=false;result.textContent=error.message;}
  }
 };

 canvas.registerNodeAction(({node,graph,projectId,pageId,pictureActions,hasReadablePeer,restoreFocus})=>{
  if(!canCompare(node))return;
  const unavailable=()=>pictureActions.append(comparisonElement('p','image-version-compare-reason','对比需要同一界面下另一张可读取的图版。'));
  if(!graph.nodes.some(peer=>peer.id!==node.id&&canCompare(peer)))return unavailable();
  const start=comparisonElement('button','image-version-compare-start','对比');
  start.hidden=true;
  start.onclick=()=>{
   returnFocus=null;
   origin={projectId,pageId,nodeId:node.id,versionId:node.versionId,viewport:canvas.captureViewport()};
   status.textContent='请选择另一张图版与「'+node.name+'」对比。';
   choosing.hidden=false;
   canvas.select(node.id,{openDetail:false});
   cancel.focus({preventScroll:true});
  };
  pictureActions.append(start);
  void hasReadablePeer().then(ready=>{
   start.hidden=!ready;
   if(!ready)unavailable();
   if(ready&&start.isConnected)restoreFocus?.(start);
   if(returnFocus?.nodeId!==node.id||!start.isConnected)return;
   if(ready&&document.activeElement===returnFocus.fallback)focusStart(start);
   returnFocus=null;
  });
 });
 canvas.registerNodeSelection(({node,projectId,pageId})=>{
  if(!origin||comparison||projectId!==origin.projectId||pageId!==origin.pageId)return false;
  if(node.id===origin.nodeId||!canCompare(node)){
   status.textContent='请选择另一张可用图版。';
   return true;
  }
  void openSelection(show(),origin,{nodeId:node.id,versionId:node.versionId});
  return true;
 });
 return {
  resume,preview,
  scope(projectId,pageId){
   if(origin&&(projectId!==origin.projectId||pageId!==origin.pageId)){
    origin=null;
    close();
   }
   const single=comparison?.single;
   if(single&&(projectId!==single.projectId||pageId!==single.pageId))close();
  },
  escape(event){
   if((!origin&&!comparison)||event.key!=='Escape'||event.defaultPrevented)return false;
   if(!dialog.open&&[...document.querySelectorAll('dialog')].some(item=>item.open))return false;
   event.preventDefault();
   close();
   return true;
  },
 };
}
