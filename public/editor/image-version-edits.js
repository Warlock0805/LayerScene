import {readEditorPng} from './scoped-references.js';
import {imagePixelPoint,paintPixelRectangle} from './detail-target.js';
import {bindImageVersionDisclosure} from './image-version-canvas.js';

const editStates={queued:'等待 Codex 接续',running:'制作中',failed:'制作失败',completed:'已返回图版'};
const editPath=({projectId,pageId})=>`/api/projects/${projectId}/pages/${pageId}/image-edits`;

function editElement(tag,id,text){
 const node=document.createElement(tag);
 if(id)node.id=id;
 if(text)node.textContent=text;
 return node;
}

function editButton(id,text,onclick){
 const node=editElement('button',id,text);
 node.type='button';
 node.onclick=onclick;
 return node;
}

function editField(label,control){
 const row=editElement('label',null,label);
 row.append(control);
 return row;
}

function editLink(text,href){
 const link=editElement('a',null,text);
 Object.assign(link,{href,target:'_blank',rel:'noopener'});
 return link;
}

const regionCoordinates=({x,y,width,height})=>'x='+x+'，y='+y+'，宽='+width+'，高='+height;
const editRegionText=region=>'选区 · '+regionCoordinates(region);
const numberedRegionText=region=>'选区 '+region.number+' · '+regionCoordinates(region)+' · '+region.instructions;

export function selectImageVersionRegions({source,scope,preview,requirements,root}){
 const map=editElement('div','image-version-edit-region-map');
 const boxes=editElement('div'),box=editElement('div','image-version-edit-region-box');
 box.className='image-version-edit-region-box';
 const controls=editElement('div','image-version-edit-region-history');
 const rows=editElement('div','image-version-edit-region-rows');
 const regions=[],deleted=[],restored=[],views=new Map();
 let nextNumber=1,disabled=false,selected=null,gesture=null;
 const limit=100,base=' · 底图 '+preview.width+' × '+preview.height+' 像素';
 const guide='在底图上拖动，添加重绘选区'+base;
 const undo=editButton('image-version-edit-region-undo','撤销删除',undoRemoval);
 const redo=editButton('image-version-edit-region-redo','重做删除',redoRemoval);
 controls.append(undo,redo);
 map.style.maxWidth='calc(34vh * '+preview.width/preview.height+')';
 map.tabIndex=0;
 map.setAttribute('aria-label','拖动新增选区，单击选中选区后可拖动位置');
 map.setAttribute('aria-describedby',scope.id);
 source.before(map);
 source.remove();
 map.append(source,boxes,box);
 requirements.append(controls,editElement('h4',null,'修改要求'),rows);

 function paintSummary(){
  scope.textContent=regions.length?'已框选 '+regions.length+' 处'+base+
   (regions.length===limit?' · 已达选区上限':''):guide;
 }
 function updateControls(){
  undo.disabled=disabled||!deleted.length||regions.length>=limit;
  redo.disabled=disabled||!restored.length;
  requirements.disabled=disabled;
  for(const button of boxes.querySelectorAll('button'))button.disabled=disabled;
 }
 function render(){
  boxes.replaceChildren();rows.replaceChildren();views.clear();
  for(const area of regions){
   const {number}=area;
   const overlay=editElement('div','image-version-edit-region-'+number);
   overlay.className='image-version-edit-region-box';
   const numberLabel=editElement('span',null,String(number));
   const close=editButton('image-version-edit-region-box-remove-'+number,'×',()=>remove(area));
   close.setAttribute('aria-label','删除选区 '+number);
   close.title='删除选区 '+number;
   close.onpointerdown=event=>event.stopPropagation();
   overlay.append(numberLabel,close);boxes.append(overlay);

   const row=editElement('div','image-version-edit-region-row-'+number);
   row.className='image-version-edit-region-row';
   const field=editElement('textarea','image-version-edit-region-instructions-'+number);
   const label=editElement('label',null,'选区 '+number);
   label.htmlFor=field.id;
   const coordinates=editElement('span','image-version-edit-region-coordinates-'+number);
   coordinates.className='image-version-edit-region-coordinates';
   label.append(coordinates);
   field.maxLength=10000;field.required=true;field.value=area.instructions;
   field.oninput=()=>{area.instructions=field.value;restored.length=0;updateControls();};
   const removeButton=editButton('image-version-edit-region-row-remove-'+number,'删除',()=>remove(area));
   removeButton.setAttribute('aria-label','删除选区 '+number);
   row.append(label,field,removeButton);
   rows.append(row);
   views.set(area,{overlay,row,coordinates});
   paintArea(area,area);
  }
  paintSelection();paintSummary();updateControls();
 }
 function paintArea(area,bounds){
  const {overlay,coordinates}=views.get(area);
  paintPixelRectangle(overlay,bounds,preview);
  coordinates.textContent=regionCoordinates(bounds)+' 像素';
 }
 function paintSelection(){
  for(const [area,{overlay,row}] of views){
   overlay.dataset.selected=row.dataset.selected=String(area===selected);
  }
 }
 function remove(area){
  if(disabled)return;
  cancelGesture();
  deleted.push(area);restored.length=0;
  regions.splice(regions.indexOf(area),1);
  if(selected===area)selected=null;
  render();undo.focus({preventScroll:true});
 }
 function undoRemoval(){
  if(undo.disabled)return;
  cancelGesture();
  const area=deleted.pop();
  restored.push(area);
  regions.push(area);regions.sort((a,b)=>a.number-b.number);
  render();map.focus({preventScroll:true});
 }
 function redoRemoval(){
  if(redo.disabled)return;
  cancelGesture();
  const area=restored.pop();
  deleted.push(area);
  regions.splice(regions.indexOf(area),1);
  if(selected===area)selected=null;
  render();map.focus({preventScroll:true});
 }
 function pixelPoint(event){return imagePixelPoint(event,source,preview);}
 function hitArea(point){
  const contains=area=>area&&point.x>=area.x&&point.x<=area.x+area.width&&point.y>=area.y&&point.y<=area.y+area.height;
  return contains(selected)?selected:regions.findLast(contains)??null;
 }
 map.onpointerdown=event=>{
  if(disabled||gesture||event.button!==0)return;
  const origin=pixelPoint(event);
  if(!origin)return;
  event.preventDefault();
  const hit=hitArea(origin);
  gesture={pointerId:event.pointerId,origin,hit,moving:hit===selected?selected:null,
   clientX:event.clientX,clientY:event.clientY,dragged:false,bounds:null};
  map.focus({preventScroll:true});
  trackOutsideGesture(true);
  map.setPointerCapture?.(event.pointerId);
 };
 function previewGesture(event){
  if(!gesture||gesture.pointerId!==event.pointerId)return;
  const {origin,moving,clientX,clientY}=gesture;
  if(!gesture.dragged&&Math.hypot(event.clientX-clientX,event.clientY-clientY)<4)return;
  const point=pixelPoint(event);
  if(!point)return;
  gesture.dragged=true;event.preventDefault();
  if(moving){
   const x=Math.max(0,Math.min(preview.width-moving.width,moving.x+point.x-origin.x));
   const y=Math.max(0,Math.min(preview.height-moving.height,moving.y+point.y-origin.y));
   gesture.bounds={x,y,width:moving.width,height:moving.height};
   paintArea(moving,gesture.bounds);
  }else if(regions.length<limit){
   const width=Math.abs(point.x-origin.x),height=Math.abs(point.y-origin.y);
   gesture.bounds=width&&height?{x:Math.min(point.x,origin.x),y:Math.min(point.y,origin.y),width,height}:null;
   paintPixelRectangle(box,gesture.bounds,preview);
  }
 }
 function cancelGesture(){
  if(gesture?.moving)paintArea(gesture.moving,gesture.moving);
  clearGesture();
 }
 function clearGesture(){
  if(gesture)trackOutsideGesture(false);
  gesture=null;
  paintPixelRectangle(box,null,preview);
 }
 function finishGesture(event){
  if(!gesture||gesture.pointerId!==event.pointerId)return;
  previewGesture(event);
  const {dragged,hit,moving,bounds}=gesture;
  clearGesture();
  if(!dragged){
   selected=hit;paintSelection();
  }else if(moving){
   if(moving.x!==bounds.x||moving.y!==bounds.y)restored.length=0;
   Object.assign(moving,bounds);
   updateControls();
  }else if(bounds){
   regions.push({number:nextNumber++,...bounds,instructions:''});
   restored.length=0;
   render();
  }
 }
 // The browser can release pointer capture while a pressed pointer exits the image.
 function handleOutsideGesture(event){
  if(gesture?.pointerId!==event.pointerId||map.contains(event.target))return;
  if(!map.isConnected||event.type==='pointercancel')cancelGesture();
  else if(event.type==='pointerup')finishGesture(event);
  else previewGesture(event);
 }
 function trackOutsideGesture(active){
  for(const type of ['pointermove','pointerup','pointercancel']){
   if(active)document.addEventListener(type,handleOutsideGesture,true);
   else document.removeEventListener(type,handleOutsideGesture,true);
  }
 }
 map.onpointermove=previewGesture;
 map.onpointerup=finishGesture;
 map.onpointercancel=event=>{if(gesture?.pointerId===event.pointerId)cancelGesture();};
 map.onlostpointercapture=event=>{
  if(!gesture||gesture.pointerId!==event.pointerId)return;
  if(map.isConnected&&(event.buttons&1)){map.setPointerCapture?.(event.pointerId);return;}
  cancelGesture();
 };
 root.onkeydown=event=>{
  if(!(event.ctrlKey||event.metaKey)||event.altKey||event.isComposing||
     ['INPUT','TEXTAREA'].includes(event.target?.tagName))return;
  const key=event.key.toLowerCase();
  if(key!=='z'&&(key!=='y'||!event.ctrlKey||event.shiftKey))return;
  event.preventDefault();event.stopPropagation();
  if(event.repeat)return;
  if(key==='y'||event.shiftKey)redoRemoval();
  else undoRemoval();
 };
 cancelGesture();paintSummary();updateControls();
 return {
  focus:()=>map.focus({preventScroll:true}),
  setDisabled(value){disabled=value;if(value)cancelGesture();updateControls();},
  read(){
   if(!regions.length)throw new Error('请在实际底图上拖动框选需要重绘的区域。');
   const missing=regions.find(area=>!area.instructions.trim());
   if(missing)throw new Error('请填写选区 '+missing.number+' 的修改要求。');
   return regions.map(area=>({...area,instructions:area.instructions.trim()}));
  }
 };
}

export function imageEditTaskUrl(address,source,requestId){
  const url=new URL(address.href);
  for(const name of [...url.searchParams.keys()])if(name!=='canvas')url.searchParams.delete(name);
  for(const [name,value] of Object.entries({projectId:source.projectId,pageId:source.pageId,nodeId:source.nodeId,view:'versions',imageEdit:requestId}))
   url.searchParams.set(name,value);
  return url.href;
 }

export function registerImageVersionEdits(canvas,{api,address,loadLayered,regionalEdit}){
 let form=null;
 const taskUrl=(source,requestId)=>imageEditTaskUrl(address,source,requestId);
 function showTask(task,select){
  const {requestId,source,status,instructions,reason,callLimit,attemptCount,archived}=task;
  const taskId='image-version-edit-task-'+requestId;
  const taskRow=editElement('details',taskId);
  const progress=archived&&status==='queued'?'已登记':editStates[status];
  const summary=editElement('summary',null,(archived?'历史记录 · ':'')+progress+' · '+(task.regions?task.regions.length+' 处局部重绘':instructions));
  const basis=editElement('p',null,`原请求 ${requestId} · 已登记 ${attemptCount} / ${callLimit} 次`);
  taskRow.append(summary,basis);
  if(archived)taskRow.append(editElement('p',null,'制作范围和额度仍归原工程。'));
  if(reason)taskRow.append(editElement('p',null,reason));
  const report=editElement('div');
  const read=editButton('image-version-edit-read-'+requestId,'查看原任务',async()=>{
   report.textContent='正在读取原请求…';
   try{
    const record=await api(editPath(source)+'/'+requestId);
    report.textContent='';
    const inputs=[editElement('p',null,`底图 ${record.sourceName} · ${source.versionId} · ${source.sha256}`),
     editLink('查看冻结底图',record.input.url)];
    if(record.archived)inputs.push(editElement('p',null,'原工程 '+record.sourceProjectId));
    if(record.region)inputs.push(editElement('p',null,editRegionText(record.region)));
    for(const area of record.regions??[])inputs.push(editElement('p',null,numberedRegionText(area)));
    if(record.reference)inputs.push(editLink('查看参考图 · '+record.reference.name,record.reference.url));
    report.replaceChildren(...inputs);
    for(const attempt of record.attempts){
     const receipt=editElement('p',null,editStates[attempt.status]+(attempt.reason?' · '+attempt.reason:''));
     report.append(receipt);
     if(attempt.result){
      const {nodeId,raw,review,recovery}=attempt.result;
      if(nodeId&&record.mode==='region'){
       const {width,height}=record.input,used=review??raw;
       if(recovery)receipt.append(editElement('span',null,' · 已从保存的审核图恢复，未新增生图调用。'));
       if(used.width!==width||used.height!==height)
        receipt.append(editElement('span',null,` · 已将${review?'审核图':'返回图'}从 ${used.width} × ${used.height} 校正至 ${width} × ${height}。`));
      }
      if(nodeId)receipt.append(editButton(null,'定位结果',()=>select(nodeId)));
      for(const [label,image] of [['原返回 PNG',raw],['审核 PNG',review]]){
       if(!image)continue;
       receipt.append(image.decodeError?editElement('span',null,` · ${label} · ${image.originalPath} · SHA-256 ${image.sha256}`):editLink(label,image.url));
      }
      receipt.setAttribute('title',review?`${raw.sha256} → ${review.sha256}`:raw.sha256);
     }
    }
   }catch(error){report.textContent='无法读取原请求。'+error.message;}
  });
  taskRow.append(read,report);
  if(!archived&&status!=='completed'&&(status!=='failed'||attemptCount<callLimit)){
   const text=`@叠境 从已冻结的图版继续${task.mode==='region'?'局部重绘':'整图改图'}。画布 ${taskUrl(source,requestId)}，原请求 ${requestId}。用 layerscene_image_version_edit 的 read 读取实际底图、已选参考图、修改要求和原额度，沿原请求登记执行及回写。`;
   const ranges=task.regions?.map(numberedRegionText)??(task.region?[editRegionText(task.region)]:[]);
   const design=task.designSize;
   const sizeInstruction=ranges.length?'\n按冻结底图的原像素坐标和各选区要求修改，保留所有选区以外的内容。\n'+
    ranges.join('\n')+'\n请返回与底图同尺寸的整张 PNG。':
    design?'\n请按设计尺寸 '+design.width+' × '+design.height+' 的画幅比例绘制完整界面，保留高清原图。':'';
   const args=JSON.stringify({name:'layerscene_image_version_edit',arguments:{action:'read',canvasUrl:taskUrl(source,requestId),requestId}});
   const fallback=`如果当前插件未注册该工具，在 LayerScene 仓库根目录执行 node plugins/layerscene/server.mjs --canvas-config plugins/layerscene/canvas.json --call '${args}'。执行登记和回写继续使用同一 --call 入口，action 分别为 begin 和 sync。`;
   const copy=editButton('image-version-edit-continue-'+requestId,'复制 Codex 接续指令',async()=>{
    try{await navigator.clipboard.writeText(text+sizeInstruction+"\n"+fallback);copy.textContent='已复制接续指令';}
    catch{
     if(taskRow.querySelector('textarea'))return;
     const field=editElement('textarea');field.value=text+sizeInstruction+"\n"+fallback;field.readOnly=true;field.setAttribute('aria-label','Codex 接续指令');
     taskRow.append(field);field.select();
    }
   });
   taskRow.append(copy);
  }
  return taskRow;
 }

 async function openForm(context,mode){
  const {node,projectId,pageId,editor,refresh}=context;
  form?.root.remove();
  const target={projectId,pageId,nodeId:node.id,versionId:node.versionId};
  const path=editPath(target),root=editElement('section','image-version-edit-form'),requestId=crypto.randomUUID();
  const state={root,...target};
  form=state;
  root.className='image-version-edit-form';
  const title=editElement('h3',null,mode==='region'?'局部重绘':'整图改图');
  const basis=editElement('details'),summary=editElement('summary'),identity=editElement('p','image-version-edit-basis');
  basis.append(summary,identity);basis.hidden=true;
  const source=editElement('img','image-version-edit-source');source.alt=node.name;source.draggable=false;
  const scope=editElement('p','image-version-edit-scope',mode==='region'?'在实际底图中选择局部范围。':'制作范围 · 整张界面');
  const instructions=editElement('textarea','image-version-edit-instructions');instructions.maxLength=10000;instructions.required=true;
  const requirements=mode==='region'?editElement('fieldset','image-version-edit-region-requirements'):editField('修改要求',instructions);
  const reference=editElement('input','image-version-edit-reference');reference.type='file';reference.accept='image/png,.png';
  const referencePreview=editElement('img','image-version-edit-reference-preview');referencePreview.hidden=true;
  const removeReference=editButton('image-version-edit-remove-reference','移除参考图');removeReference.hidden=true;
  const limit=editElement('input','image-version-edit-limit');Object.assign(limit,{type:'number',min:1,max:20,step:1,value:'1'});
  const status=editElement('p','image-version-edit-status','正在核对实际底图…');status.setAttribute('role','status');
  const plugin=editElement('p','image-version-edit-plugin','正在核对叠境插件…');
  const submit=editButton('image-version-edit-submit','确认范围和额度，登记原请求');
  const cancel=editButton('image-version-edit-cancel','取消',()=>{
   root.remove();form=null;
   document.getElementById('image-version-edit-'+mode)?.focus();
  });
  submit.disabled=true;
  root.append(title,basis,source,scope,requirements,editField('参考 PNG（可选）',reference),referencePreview,removeReference,
   editField('新增图片调用上限',limit),plugin,status,submit,cancel);
  editor.append(root);
  let selectedReference=null,referenceRead=0,readingReference=false,referenceError=null;
  let sourceReady=false,submitting=false,message=status.textContent;
  function updateReadiness(){
   submit.disabled=!sourceReady||readingReference||!!referenceError||submitting;
   reference.disabled=removeReference.disabled=cancel.disabled=submitting;
   instructions.disabled=limit.disabled=submitting;
   state.selection?.setDisabled(submitting);
   status.textContent=referenceError??(readingReference?'正在读取参考图…':message);
  }
  async function selectReference(file){
   const current=++referenceRead;
   selectedReference=null;
   referenceError=null;
   referencePreview.hidden=true;
   removeReference.hidden=!file;
   readingReference=!!file;
   updateReadiness();
   if(!file)return;
   try{
    const png=await readEditorPng(file);
    if(current!==referenceRead||form!==state)return;
    selectedReference={name:file.name,png};
    referencePreview.alt=file.name;referencePreview.src='data:image/png;base64,'+png;referencePreview.hidden=false;
   }catch(error){
    if(current!==referenceRead||form!==state)return;
    reference.value='';referenceError=error.message;
   }
   readingReference=false;
   updateReadiness();
  }
  reference.onchange=()=>selectReference(reference.files?.[0]);
  removeReference.onclick=()=>{reference.value='';return selectReference(null);};
  try{
   if(node.kind==='layered')await loadLayered?.(api,target,node);
   const [preview,compatibility]=await Promise.all([
    api(path+'/preview?'+new URLSearchParams(target)),api('/api/canvas/plugin-compatibility').catch(()=>null)
   ]);
   plugin.textContent=compatibility?.imageEdit.message??'改图工具待核对，请从「更多」重查叠境插件。';
   if(compatibility?.imageEdit.status!=='ready')plugin.textContent+=' 登记只保存原请求，可用接续指令中的随附命令继续。';
   if(form!==state)return;
   source.src=preview.url;
   await source.decode().catch(()=>{throw new Error('请重新打开改图以读取实际底图。');});
   if(form!==state)return;
   state.preview=preview;
   summary.textContent=`${preview.projectName} › ${preview.pageName} › ${node.name} · 核对版次和摘要`;
   identity.textContent=`工程 ${projectId} · 界面 ${pageId} · 来源 ${node.name}（${node.id}）· 版次 ${node.versionId} · SHA-256 ${preview.sha256}`;
   basis.hidden=false;
   sourceReady=true;
   message='合格图片返回后创建后继图版。';
   scope.textContent+=` · 底图 ${preview.width} × ${preview.height} 像素`;
   if(mode==='whole'&&preview.designSize)scope.textContent+=` · 设计尺寸 ${preview.designSize.width} × ${preview.designSize.height}`;
   if(mode==='region')state.selection=regionalEdit.select({source,scope,preview,requirements,root});
   updateReadiness();
   root.scrollIntoView?.({block:'start'});
   if(state.selection)state.selection.focus();
   else instructions.focus();
  }catch(error){
   if(form===state){
    sourceReady=false;
    message='无法核对底图。'+error.message;
    updateReadiness();
   }
   return;
  }
  submit.onclick=async()=>{
   if(form!==state||submit.disabled)return;
   const text=instructions.value.trim(),callLimit=Number(limit.value);
   if(!Number.isInteger(callLimit)||callLimit<1||callLimit>20){status.textContent='请填写 1 至 20 次图片调用上限。';return;}
   if(!state.selection&&!text){status.textContent='请填写修改要求。';return;}
   try{
    const ranges=state.selection?{regions:state.selection.read()}:{instructions:text};
    submitting=true;updateReadiness();
    await api(path,{...target,requestId,mode,designSize:state.preview.designSize,sha256:state.preview.sha256,callLimit,reference:selectedReference,...ranges});
    if(form===state){form=null;root.remove();}
    await refresh();
    const task=document.getElementById('image-version-edit-task-'+requestId);
    if(task)task.open=true;
   }catch(error){
    if(form!==state)return;
    message='未登记制作请求。'+error.message;
    submitting=false;
    updateReadiness();
   }
  };
 }

 function legacyRequestDisclosure({projectId,pageId,node}){
  const path='/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas/nodes/'+node.id+'/versions/'+node.versionId;
  const report=editElement('div','image-version-legacy-request');
  const read=editButton('image-version-read-legacy-request');
  bindImageVersionDisclosure(read,report,'换风格记录',async()=>{
   report.textContent='正在读取换风格记录…';
   try{
    const value=await api(path+'/legacy-request');
    report.textContent='';
    report.append(editElement('p',null,'原请求 '+value.requestId+' · '+value.stem+(value.version?' · 需求版 '+value.version:'')));
    if(value.workflow)report.append(editElement('p',null,'工作流 '+value.workflow.version+' · '+value.workflow.fingerprint));
    if(value.budget)report.append(editElement('p',null,'本页已用 '+value.budget.used+' / '+value.budget.limit+' 次 · 剩余 '+value.budget.remaining+' 次'));
    if(value.callId)report.append(editElement('p',null,'原调用 '+value.callId));
    if(value.reason)report.append(editElement('p',null,value.reason));
    if(value.instructions)report.append(editElement('p',null,'修改要求 · '+value.instructions));
    if(value.prompt){
     const prompt=editElement('pre',null,value.prompt);
     prompt.style.whiteSpace='pre-wrap';
     report.append(prompt);
    }
    if(value.reference){
     const href=path+'/legacy-reference';
     const preview=editElement('img',null);
     preview.className='image-version-large';preview.alt=value.reference.name;preview.src=href;
     preview.onerror=()=>{preview.hidden=true;report.append(editElement('p',null,'原调用参考图暂不可读。'));};
     report.append(editLink('原参考图 · '+value.reference.name,href),preview);
    }
    if(value.batchId){
     const original=new URL(address.href);
     original.searchParams.set('canvasRestyleBatch',value.batchId);
     report.append(editLink('打开原换风格批次',original.href));
    }
    if(value.issue)report.append(editElement('p',null,value.issue));
   }catch(error){report.textContent='无法读取换风格记录。'+error.message;}
  });
  const section=editElement('div');
  section.append(read,report);
  return section;
 }

 canvas.registerNodeAction(context=>{
  const {node,projectId,pageId,pictureActions,editor,records,graph,disclosure}=context;
  if(node.preview.url||node.preview.layoutUrl){
   pictureActions.append(editButton('image-version-edit-whole','修改整图',()=>openForm(context,'whole')));
   if(regionalEdit)pictureActions.append(editButton('image-version-edit-region','局部重绘',()=>openForm(context,'region')));
  }
  if(node.imageVersionEdit){
   const {requestId,source,instructions,region,regions}=node.imageVersionEdit;
   const origin=editElement('p','image-version-edit-origin',(regions?regions.length+' 处局部重绘':instructions)+' ');
   origin.append(editLink('查看原请求',taskUrl(source,requestId)));
   records.append(origin);
   if(region)records.append(editElement('p','image-version-edit-origin-region',editRegionText(region)));
   for(const area of regions??[])records.append(editElement('p',null,numberedRegionText(area)));
  }
  if(node.legacyRestyle&&node.kind==='candidate')records.append(disclosure('restyle',()=>legacyRequestDisclosure(context)));
  if(form?.projectId===projectId&&form.pageId===pageId&&form.nodeId===node.id&&form.versionId===node.versionId)
   editor.append(form.root);
  for(const task of (graph.requests??[]).filter(task=>task.source.nodeId===node.id).toReversed()){
   const row=disclosure('task:'+task.requestId,()=>showTask(task,context.select),
    JSON.stringify([task.status,task.attemptCount,task.callLimit,task.reason,task.archived]));
   if(new URL(address.href).searchParams.get('imageEdit')===task.requestId)row.open=true;
   records.append(row);
  }
 });
}
