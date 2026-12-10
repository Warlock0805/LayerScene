import {readEditorPng} from './scoped-references.js';
import {bindPixelRectangle} from './detail-target.js';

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

const editRegionText=({x,y,width,height})=>'选区 · x='+x+'，y='+y+'，宽='+width+'，高='+height;

export function selectImageVersionRegion({source,scope,preview}){
 const map=editElement('div','image-version-edit-region-map');
 const box=editElement('div','image-version-edit-region-box');
 const reset=editButton('image-version-edit-region-reset','重新圈选',()=>selection.set(null));
 const guide='在实际底图上拖动框选 · '+preview.width+' × '+preview.height+' 像素';
 Object.assign(map.style,{position:'relative',touchAction:'none',cursor:'crosshair',
  maxWidth:'calc(34vh * '+preview.width/preview.height+')',margin:'0 auto'});
 Object.assign(source.style,{height:'auto',maxHeight:'none',pointerEvents:'none'});
 Object.assign(box.style,{position:'absolute',boxSizing:'border-box',border:'2px solid #a8bcff',
  background:'#4058a04d',pointerEvents:'none'});
 source.before(map);
 source.remove();
 map.append(source,box);
 scope.after(reset);
 source.setAttribute('aria-describedby',scope.id);
 const selection=bindPixelRectangle({map,image:source,box,basis:()=>preview,onPreview(region){
  scope.textContent=region?editRegionText(region)+' 像素 · 底图 '+preview.width+' × '+preview.height:guide;
  reset.disabled=!region;
 }});
 selection.set(null);
 return {read(){
  const region=selection.read();
  if(!region)throw new Error('请在实际底图上拖动框选需要重绘的区域。');
  return region;
 }};
}

export function registerImageVersionEdits(canvas,{api,address,loadLayered,regionalEdit}){
 let form=null;
 function taskUrl(source,requestId){
  const url=new URL(address.href);
  for(const name of [...url.searchParams.keys()])if(name!=='canvas')url.searchParams.delete(name);
  for(const [name,value] of Object.entries({projectId:source.projectId,pageId:source.pageId,nodeId:source.nodeId,view:'versions',imageEdit:requestId}))
   url.searchParams.set(name,value);
  return url.href;
 }
 function showTask(task,context){
  const {requestId,source,status,instructions,reason,callLimit,attemptCount,archived}=task;
  const taskId='image-version-edit-task-'+requestId;
  const taskRow=editElement('details',taskId);
  const progress=archived&&status==='queued'?'已登记':editStates[status];
  const summary=editElement('summary',null,(archived?'历史记录 · ':'')+progress+' · '+instructions);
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
    if(record.reference)inputs.push(editLink('查看参考图 · '+record.reference.name,record.reference.url));
    report.replaceChildren(...inputs);
    for(const attempt of record.attempts){
     const receipt=editElement('p',null,editStates[attempt.status]+(attempt.reason?' · '+attempt.reason:''));
     report.append(receipt);
     if(attempt.result){
      const {nodeId,raw,review}=attempt.result;
      if(nodeId)receipt.append(editButton(null,'定位结果',()=>context.select(nodeId)));
      receipt.append(editLink('原返回 PNG',raw.url));
      if(review)receipt.append(editLink('审核 PNG',review.url));
      receipt.setAttribute('title',review?`${raw.sha256} → ${review.sha256}`:raw.sha256);
     }
    }
   }catch(error){report.textContent='无法读取原请求。'+error.message;}
  });
  taskRow.append(read,report);
  if(!archived&&status!=='completed'&&(status!=='failed'||attemptCount<callLimit)){
   const text=`@叠境 从已冻结的图版继续${task.mode==='region'?'局部重绘':'整图改图'}。画布 ${taskUrl(source,requestId)}，原请求 ${requestId}。用 layerscene_image_version_edit 的 read 读取实际底图、已选参考图、修改要求和原额度，沿原请求登记执行及回写。`;
   const regionalInstruction=task.region?'\n以冻结底图原像素坐标限定修改范围。'+editRegionText(task.region)+'。请返回与底图同尺寸的整张 PNG。':'';
   const args=JSON.stringify({name:'layerscene_image_version_edit',arguments:{action:'read',canvasUrl:taskUrl(source,requestId),requestId}});
   const fallback=`如果当前插件未注册该工具，在 LayerScene 仓库根目录执行 node plugins/layerscene/server.mjs --canvas-config plugins/layerscene/canvas.json --call '${args}'。执行登记和回写继续使用同一 --call 入口，action 分别为 begin 和 sync。`;
   const copy=editButton('image-version-edit-continue-'+requestId,'复制 Codex 接续指令',async()=>{
    try{await navigator.clipboard.writeText(text+regionalInstruction+"\n"+fallback);copy.textContent='已复制接续指令';}
    catch{
     if(taskRow.querySelector('textarea'))return;
     const field=editElement('textarea');field.value=text+regionalInstruction+"\n"+fallback;field.readOnly=true;field.setAttribute('aria-label','Codex 接续指令');
     taskRow.append(field);field.select();
    }
   });
   taskRow.append(copy);
  }
  return taskRow;
 }

 async function openForm(context,mode){
  const {node,projectId,pageId,container,refresh}=context;
  form?.root.remove();
  const target={projectId,pageId,nodeId:node.id,versionId:node.versionId};
  const path=editPath(target),root=editElement('section','image-version-edit-form'),requestId=crypto.randomUUID();
  const state={root,...target};
  form=state;
  root.className='image-version-edit-form';
  const title=editElement('h3',null,mode==='region'?'局部重绘':'整图改图');
  const source=editElement('img','image-version-edit-source');source.alt=node.name;source.draggable=false;
  const scope=editElement('p','image-version-edit-scope',mode==='region'?'在实际底图中选择局部范围。':'制作范围 · 整张界面');
  const instructions=editElement('textarea','image-version-edit-instructions');instructions.maxLength=10000;instructions.required=true;
  const reference=editElement('input','image-version-edit-reference');reference.type='file';reference.accept='image/png,.png';
  const referencePreview=editElement('img','image-version-edit-reference-preview');referencePreview.hidden=true;
  const removeReference=editButton('image-version-edit-remove-reference','移除参考图');removeReference.hidden=true;
  const limit=editElement('input','image-version-edit-limit');Object.assign(limit,{type:'number',min:1,max:20,step:1,value:'1'});
  const status=editElement('p','image-version-edit-status','正在核对实际底图…');status.setAttribute('role','status');
  const submit=editButton('image-version-edit-submit','确认范围和额度，登记原请求');
  const cancel=editButton('image-version-edit-cancel','取消',()=>{root.remove();form=null;});
  submit.disabled=true;
  root.append(title,source,scope,editField('修改要求',instructions),editField('参考 PNG（可选）',reference),referencePreview,removeReference,
   editField('新增图片调用上限',limit),status,submit,cancel);
  container.append(root);
  let selectedReference=null,referenceRead=0,readingReference=false,referenceError=null;
  let sourceReady=false,submitting=false,message=status.textContent;
  function updateReadiness(){
   submit.disabled=!sourceReady||readingReference||!!referenceError||submitting;
   reference.disabled=removeReference.disabled=cancel.disabled=submitting;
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
   const preview=await api(path+'/preview?'+new URLSearchParams(target));
   if(form!==state)return;
   source.src=preview.url;
   await source.decode().catch(()=>{throw new Error('请重新打开改图以读取实际底图。');});
   if(form!==state)return;
   state.preview=preview;
   sourceReady=true;
   message='合格图片返回后创建后继图版。';
   scope.textContent+=` · ${preview.width} × ${preview.height} 像素`;
   if(mode==='region')state.selection=regionalEdit.select({source,scope,preview,root});
   updateReadiness();
   instructions.focus();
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
   if(!text||!Number.isInteger(callLimit)||callLimit<1||callLimit>20){status.textContent='请填写修改要求和 1 至 20 次图片调用上限。';return;}
   submitting=true;
   updateReadiness();
   try{
    const region=state.selection?.read();
    await api(path,{...target,requestId,mode,region,sha256:state.preview.sha256,instructions:text,callLimit,reference:selectedReference});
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

 function showLegacyRequest({projectId,pageId,node,container}){
  const path='/api/projects/'+projectId+'/pages/'+pageId+'/image-version-canvas/nodes/'+node.id+'/versions/'+node.versionId;
  const report=editElement('div','image-version-legacy-request');
  const read=editButton('image-version-read-legacy-request','查看原换风格任务',async()=>{
   read.disabled=true;report.textContent='正在核对原任务…';
   try{
    const value=await api(path+'/legacy-request');
    report.textContent='';
    report.append(editElement('p',null,'原请求 '+value.requestId+' · '+value.stem+(value.version?' · 需求版 '+value.version:'')));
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
   }catch(error){report.textContent='无法读取原任务。'+error.message;}
   finally{read.disabled=false;}
  });
  container.append(read,report);
 }

 canvas.registerNodeAction(context=>{
  const {node,projectId,pageId,container,graph}=context;
  if(node.preview.url||node.preview.layoutUrl){
   container.append(editButton('image-version-edit-whole','修改整图',()=>openForm(context,'whole')));
   if(regionalEdit)container.append(editButton('image-version-edit-region','局部重绘',()=>openForm(context,'region')));
  }
  if(node.imageVersionEdit){
   const {requestId,source,instructions,region}=node.imageVersionEdit;
   const origin=editElement('p','image-version-edit-origin',instructions+' ');
   origin.append(editLink('原请求',taskUrl(source,requestId)));
   container.append(origin);
   if(region)container.append(editElement('p','image-version-edit-origin-region',editRegionText(region)));
  }
  if(node.legacyRestyle&&node.kind==='candidate')showLegacyRequest(context);
  if(form?.projectId===projectId&&form.pageId===pageId&&form.nodeId===node.id&&form.versionId===node.versionId)
   container.append(form.root);
  for(const task of (graph.requests??[]).filter(task=>task.source.nodeId===node.id).toReversed()){
   const row=showTask(task,context);
   if(new URL(address.href).searchParams.get('imageEdit')===task.requestId)row.open=true;
   container.append(row);
  }
 });
}
