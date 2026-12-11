const canvasAssemblyDragType='application/x-layerscene-component';

export function initCanvasAssembly({api,stage,getRevision,getZoom,fit,withEdit,onApplied,onAvailable}){
 const get=id=>document.getElementById(id),tools=get('canvas-assembly-tools'),message=get('canvas-assembly-status');
 const previewButton=get('canvas-assembly-preview'),applyButton=get('canvas-assembly-apply'),cancelButton=get('canvas-assembly-cancel');
 let scope,available=new Map(),selected=new Map(),preview,manual,retry,busy=false;
 const key=value=>value.requestId+value.artifactId;
 function sync(){
  tools.hidden=!scope||!available.size;
  onAvailable?.(!tools.hidden);
  previewButton.disabled=busy||!!retry||!selected.size;
  applyButton.hidden=!preview?.value.entries.length&&!retry;applyButton.disabled=busy||(!retry&&!!preview?.missingImage);
  applyButton.textContent=retry?'重试本次采用':'采用预览布局';
  cancelButton.hidden=!preview&&!manual&&!retry;cancelButton.disabled=busy;
 }
 function paint(){
  stage.querySelector('#canvas-assembly-overlay')?.remove();
  if(!preview&&!manual)return;
  const overlay=document.createElement('div');overlay.id='canvas-assembly-overlay';
  if(manual){
   overlay.className='canvas-assembly-manual';
   overlay.onclick=event=>{event.stopPropagation();return place(manual,event);};
  }else{
   overlay.setAttribute('aria-label','组件初排预览');
   for(const entry of preview.value.entries){
    const image=document.createElement('img');image.src=entry.imageUrl;image.alt=entry.name;image.draggable=false;
    Object.assign(image.style,{left:`${entry.x}px`,top:`${entry.y}px`,width:`${entry.width}px`,height:`${entry.height}px`});
    image.onerror=()=>{if(image.isConnected){preview.missingImage=true;sync();message.textContent='预览图片不可用，请核对原制作目录后重新预览。';}};
    overlay.append(image);
   }
  }
  stage.append(overlay);
 }
 function clear(messageText=''){
  preview=null;manual=null;retry=null;message.textContent=messageText;sync();paint();
 }
 function setScope(next){
  if(JSON.stringify(next)===JSON.stringify(scope))return;
  scope=next;selected.clear();available.clear();clear();
 }
 function updateAvailable(values){
  available=new Map(values.map(value=>[key(value),value]));
  for(const id of selected.keys())if(!available.has(id)){
   selected.delete(id);clear('部分所选组件的交付状态已变化，请重新核对。');
  }
  if(manual&&!available.has(key(manual)))clear('所选组件的交付状态已变化，请重新核对。');
  sync();
 }
 function card(value,row){
  const controls=document.createElement('div');controls.className='canvas-assembly-card-actions';
  const label=document.createElement('label'),checkbox=document.createElement('input'),caption=document.createElement('span');
  checkbox.type='checkbox';checkbox.id='canvas-assembly-select-'+value.artifactId;checkbox.checked=selected.has(key(value));
  checkbox.setAttribute('aria-label',`勾选 ${row.name} 初排`);
  checkbox.onchange=()=>{
   if(checkbox.checked)selected.set(key(value),value);else selected.delete(key(value));
   clear();
  };
  caption.textContent='勾选初排';label.append(checkbox,caption);
  const button=document.createElement('button');button.type='button';button.id='canvas-assembly-place-'+value.artifactId;
  button.textContent='拖到画布';button.title='也可点击此按钮，再在画布点选放置位置';button.draggable=true;
  button.ondragstart=event=>{
   if(busy||retry){event.preventDefault();return;}
   event.dataTransfer.effectAllowed='copy';
   event.dataTransfer.setData(canvasAssemblyDragType,JSON.stringify({scope,value}));
  };
  button.onclick=()=>{
   if(busy||retry)return;
   clear();manual=value;message.textContent='在画布上点击放置位置。';sync();paint();fit();
  };
  controls.append(label,button);return controls;
 }
 function input(values){return {...scope,revision:getRevision(),selected:values};}
 previewButton.onclick=async()=>{
  if(busy||retry||!scope||!selected.size)return;
  clear();const owner=scope,body=input([...selected.values()]);
  message.textContent='正在核对合格 PNG 与观察位置…';busy=true;sync();
  try{
   const value=await api('/api/canvas/assembly/preview',body);
   if(owner!==scope||JSON.stringify(body.selected)!==JSON.stringify([...selected.values()]))return;
   preview={body,value,operationId:crypto.randomUUID()};
   const pending=value.pending.map(item=>item.name).join('、');
   message.textContent=[value.entries.length?`在画布上核对 ${value.entries.length} 件的初排位置。`:'',pending?`位置待确认，请手动放置 ${pending}。`:''].filter(Boolean).join(' ');
   paint();fit();
  }catch(error){if(owner===scope)message.textContent=error.message;}
  finally{busy=false;sync();}
 };
 async function apply(body){
  if(busy||!scope)return;
  const owner=scope;busy=true;sync();message.textContent='正在保存所选组件与布局…';
  try{
   await withEdit(async()=>{
    const result=await api('/api/canvas/assembly/apply',body);
    if(owner!==scope)return;
    clear(`已采用并保存 ${result.instanceIds.length} 件组件。`);onApplied(result);
   });
  }catch(error){
   if(owner===scope){
    const detail=`采用失败：${error.message}`;
    if(error.status>=400&&error.status<500)clear(detail);
    else{retry=body;message.textContent=detail;}
   }
  }finally{busy=false;sync();}
 }
 applyButton.onclick=()=>retry?apply(retry):preview&&!preview.missingImage&&apply({...preview.body,operationId:preview.operationId,previewDigest:preview.value.digest});
 cancelButton.onclick=()=>clear('已返回当前编辑布局。');
 function place(value,event){
  if(retry)return;
  const {left,top}=stage.getBoundingClientRect(),zoom=getZoom();
  const position={x:(event.clientX-left)/zoom,y:(event.clientY-top)/zoom};
  return apply({...input([value]),position,operationId:crypto.randomUUID()});
 }
 stage.ondragover=event=>{
  if(!scope||!event.dataTransfer.types.includes(canvasAssemblyDragType))return;
  event.preventDefault();event.dataTransfer.dropEffect='copy';
 };
 stage.ondrop=event=>{
  if(!scope||!event.dataTransfer.types.includes(canvasAssemblyDragType))return;
  event.preventDefault();
  let transfer;try{transfer=JSON.parse(event.dataTransfer.getData(canvasAssemblyDragType));}catch{return;}
  if(JSON.stringify(transfer?.scope)!==JSON.stringify(scope))return;
  const value=transfer.value&&available.get(key(transfer.value));
  if(value)return place(value,event);
 };
 return {setScope,updateAvailable,card,paint};
}
