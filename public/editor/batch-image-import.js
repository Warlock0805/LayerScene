import {imageUploadLimit,imageUploadIssue,duplicateImport,designSizeNotice,imageDecodeIssue,pngHeaderSize} from './page-state.js';

export function initBatchImageImport({root,api,getProject,getPage,acceptProject,onBack,onPage,onGenerate,onRestyle,save,onDependencies,onCanvasBatch,onPaths}) {
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id='batch-import-'+id;return n;};
 const drafts=new Map();let projectId,targetBatchId,guided=false,purpose;
 const retryFiles=new Map();
 const draft=()=>{
  const key=guided?`${projectId}:materials`:projectId;
  if(!drafts.has(key)){
   const {width,height}=getPage();
   drafts.set(key,{files:[],selected:new Set(),operationId:crypto.randomUUID(),sourceKind:guided?'folder':'files',batchInput:null,busy:false,message:'',
    sizing:{canvasMode:'original',layerMode:'original',canvas:{width,height},layer:{width,height}}});
  }
  return drafts.get(key);
 };
 const own=id=>id===projectId&&getProject()?.id===id&&!root.hidden;
 const back=el('button','返回画布','back'),files=el('input',null,'files'),folder=el('input',null,'folder'),selection=el('p',null,'selection'),choices=el('div',null,'choices'),submit=el('button','导入所选图片 · 一图一界面','submit'),status=el('p',null,'status'),overview=el('div',null,'overview'),decoder=el('button','准备图片解码依赖','decoder');
 const sort=el('select',null,'sort');for(const [value,text]of [['created','创建顺序'],['name','名称自然排序']]){const option=el('option',text);option.value=value;sort.append(option);}sort.value='created';
 const ordered=list=>sort.value==='name'?[...list].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true})):list;
 sort.onchange=()=>{localStorage.setItem('layerscene-batch-import-sort-'+projectId,sort.value);renderSelection();renderOverview();};
 files.type=folder.type='file';files.multiple=folder.multiple=true;files.accept=folder.accept='.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';folder.setAttribute('webkitdirectory','');folder.setAttribute('directory','');
 const label=(text,input)=>{const n=el('label',text);n.append(input);return n;};
 const checkboxLabel=(text,input,id)=>{
  const row=el('label',null,id),caption=el('span',text);
  row.className='batch-import-checkbox';caption.title=text;
  row.append(input,caption);return row;
 };
 const modeSelect=(id,options)=>{
  const select=el('select',null,id);
  for(const [value,text] of options){const option=el('option',text);option.value=value;select.append(option);}
  return select;
 };
 const canvasMode=modeSelect('canvas-mode',[['original','沿用每张原图尺寸'],['custom','统一画布尺寸']]);
 const layerMode=modeSelect('layer-mode',[['original','原始大小'],['fit','等比适合画布'],['custom','统一图层宽高']]);
 const sizeNotice=el('p');
 const sizeFields=el('fieldset',null,'size'),dimensions={};sizeFields.className='card';sizeFields.append(el('legend','导入尺寸'));
 for(const [kind,title,mode] of [['canvas','画布',canvasMode],['layer','图层',layerMode]]){
  const fields=el('div',null,kind+'-custom');fields.className='property-grid';
  dimensions[kind]=Object.fromEntries([['width','宽度'],['height','高度']].map(([key,text])=>{
   const input=el('input',null,kind+'-'+key);input.type='number';input.min='1';input.max='8192';input.step='1';input.oninput=cacheSizing;
   fields.append(label(title+text+'（像素）',input));return [key,input];
  }));
  mode.onchange=()=>{cacheSizing();fields.hidden=mode.value!=='custom';};
  dimensions[kind].fields=fields;sizeFields.append(label(title+'大小',mode),fields);
 }
 sizeFields.append(sizeNotice);
 function cacheSizing(){
  const read=kind=>({width:Number(dimensions[kind].width.value),height:Number(dimensions[kind].height.value)});
  draft().sizing={canvasMode:canvasMode.value,layerMode:layerMode.value,canvas:read('canvas'),layer:read('layer')};
  sizeNotice.textContent=canvasMode.value==='custom'?designSizeNotice(draft().sizing.canvas):'';
 }
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const heading=el('h2','导入批次','title'),intro=el('p'),fileField=label('多选图片文件',files),folderField=label('选择图片文件夹',folder);
 fileField.hidden=folderField.hidden=true;
 const progressBox=el('div',null,'progress-box'),progress=el('progress',null,'progress'),progressLabel=el('p',null,'progress-label');
 progressBox.hidden=true;progress.setAttribute('aria-label','图片导入进度');progressLabel.setAttribute('role','status');progressBox.append(progress,progressLabel);
 const chooseFolder=el('button','选择文件夹','choose-folder'),chooseSingle=el('button','选择单张图片','choose-single');
 const chooseFiles=el('button','选择多张图片','choose-files'),choosePaths=el('button','从本机路径导入','choose-paths');
 const only=el('button','仅导入','only');
 for(const button of [chooseFolder,chooseSingle,chooseFiles,choosePaths,only])button.type='button';
 chooseFolder.className='primary';submit.className='primary';
 chooseFolder.onclick=()=>folder.click();
 function chooseImages(multiple){files.multiple=multiple;files.click();}
 chooseSingle.onclick=()=>chooseImages(false);chooseFiles.onclick=()=>chooseImages(true);
 choosePaths.onclick=()=>onPaths?.(purpose);
 const dialog=el('dialog',null,'folder-dialog'),panelParent=root.parentElement;
 dialog.className='card batch-import-folder-dialog';dialog.setAttribute('aria-labelledby',heading.id);document.body.append(dialog);
 dialog.oncancel=event=>{event.preventDefault();back.onclick();};
 const recursive=el('input',null,'recursive');recursive.type='checkbox';
 const recursiveField=checkboxLabel('同时导入子目录',recursive,'recursive-field');
 const sortField=label('图项排序',sort),historyHeading=el('h3','导入结果');
 const settings=el('details',null,'settings');
 settings.append(el('summary','导入设置'),sortField,sizeFields,decoder);
 root.append(heading,chooseFolder,chooseSingle,chooseFiles,choosePaths,back,intro,fileField,folderField,recursiveField,selection,choices,settings,progressBox,submit,only,status,historyHeading,overview);
 back.onclick=()=>{if(!dialog.open||!draft().busy)return onBack();};
 async function inspectFiles(d,source) {
  // 逐张读取，避免多选时同时保留多份大图。
  for(const entry of source){
   if(d.files!==source)return;
   if(entry.sha256||entry.issue)continue;
   if(!/\.(png|jpe?g|webp)$/i.test(entry.name)){entry.issue='支持 PNG、JPG/JPEG、WebP 图片';continue;}
   if(entry.size>imageUploadLimit){entry.issue=imageUploadIssue;continue;}
   if(!entry.file.arrayBuffer)continue;
   try{
    const bytes=new Uint8Array(await entry.file.arrayBuffer());
    let size=pngHeaderSize(bytes);
    if(!size&&typeof Image==='function'){
     const image=new Image(),url=URL.createObjectURL(entry.file);
     try{image.src=url;await image.decode();size={width:image.naturalWidth,height:image.naturalHeight};}
     finally{URL.revokeObjectURL(url);}
    }
    if(size){
     entry.dimensions=`${size.width} × ${size.height}`;
     entry.issue=imageDecodeIssue(size);
     if(entry.issue)continue;
    }
    if(!crypto.subtle)continue;
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    entry.sha256=Array.from(new Uint8Array(hash),value=>value.toString(16).padStart(2,'0')).join('');
   }catch{entry.issue='无法读取图片，请重新选择';}
  }
  if(d.files!==source)return;
  d.scanning=false;
  if(own(projectId)&&d===draft())refreshChoices(d);
 }
 const proposals=new Map();
 function refreshChoices(d){
  submit.disabled=only.disabled=d.busy||d.scanning||!d.selected.size||d.selected.size>500||guided&&!!d.batchInput;
  selection.textContent=`已选择 ${d.selected.size} / ${d.files.length} 个文件${d.scanning?' · 正在核对原图…':d.selected.size>500?' · 每批最多 500 项':''}`;
  const planned=new Map();
  for(const entry of d.files){
   const hint=proposals.get(entry.id);
   if(!hint)continue;
   hint.textContent=entry.dimensions??'';
   if(entry.issue){hint.textContent=entry.issue;continue;}
   if(d.batchInput||!d.selected.has(entry.id)||!entry.sha256)continue;
   const state=entry.businessState??null,key=JSON.stringify([entry.sha256,state]);
   const existing=duplicateImport(getProject(),null,entry.sha256,state);
   if(existing)hint.textContent='拟复用界面 · '+existing.pageName;
   else if(planned.has(key))hint.textContent='拟与同批来源共用界面 · '+planned.get(key);
   else{hint.textContent='拟新建界面';planned.set(key,entry.relativePath);}
   if(entry.dimensions)hint.textContent=entry.dimensions+' · '+hint.textContent;
  }
 }
 function selectFiles(input,kind) {
  const d=draft();if(d.busy)return;
  if(input){
   d.sourceFiles=Array.from(input.files??[],file=>({file,id:crypto.randomUUID(),name:file.name,relativePath:file.webkitRelativePath||file.name,size:file.size}));
   input.value='';
   d.unchecked=new Set();
  }
  const source=d.sourceFiles??[];
  d.files=kind==='folder'&&!d.recursive?source.filter(entry=>entry.relativePath.split('/').length<=2):source;
  d.selected=new Set(d.files.filter(entry=>!d.unchecked?.has(entry.id)).map(entry=>entry.id));
  d.scanning=true;d.operationId=crypto.randomUUID();d.batchInput=null;d.sourceKind=kind;d.message='';d.progress=null;renderSelection();
  return inspectFiles(d,d.files);
 }
 recursive.onchange=()=>{draft().recursive=recursive.checked;return selectFiles(null,'folder');};
 files.onchange=()=>selectFiles(files,'files');folder.onchange=()=>selectFiles(folder,'folder');
 function renderSelection() {
  const d=draft();
  files.disabled=folder.disabled=chooseFolder.disabled=chooseSingle.disabled=chooseFiles.disabled=choosePaths.disabled=d.busy;
  back.disabled=guided&&d.busy;
  recursiveField.hidden=!guided||d.sourceKind!=='folder'||!d.sourceFiles?.length;
  recursive.checked=!!d.recursive;recursive.disabled=d.busy;
  submit.hidden=!guided||!d.files.length||!!d.batchInput||purpose==='import';
  only.hidden=!guided||!d.files.length||!!d.batchInput||purpose==='restyle';
  selection.hidden=!guided||!d.sourceFiles?.length;
  settings.hidden=guided&&!d.sourceFiles?.length;
  sizeFields.hidden=!guided||!d.files.length||!!d.batchInput;
  decoder.hidden=!guided;
  canvasMode.value=d.sizing.canvasMode;layerMode.value=d.sizing.layerMode;
  canvasMode.disabled=layerMode.disabled=d.busy||!!d.batchInput;
  for(const [kind,mode] of [['canvas',canvasMode],['layer',layerMode]]){
   const {fields,width,height}=dimensions[kind];fields.hidden=mode.value!=='custom';
   width.value=String(d.sizing[kind].width);height.value=String(d.sizing[kind].height);
   width.disabled=height.disabled=mode.disabled;
  }
  choices.replaceChildren();proposals.clear();
  for(const entry of ordered(d.files)){
   const checkbox=el('input'),field=el('input'),hint=el('small');
   checkbox.type='checkbox';checkbox.checked=d.selected.has(entry.id);checkbox.disabled=d.busy||!!d.batchInput;
   checkbox.onchange=()=>{if(checkbox.checked){d.selected.add(entry.id);d.unchecked.delete(entry.id);}else{d.selected.delete(entry.id);d.unchecked.add(entry.id);}renderSelection();};
   field.type='text';field.placeholder='业务状态（可选）';field.maxLength=120;field.value=entry.businessState??'';
   field.setAttribute('aria-label',entry.relativePath+' 的业务状态');field.disabled=checkbox.disabled||!checkbox.checked;
   field.oninput=()=>{entry.businessState=field.value.trim()||undefined;refreshChoices(d);};
   proposals.set(entry.id,hint);
   choices.append(checkboxLabel(entry.relativePath,checkbox),field,hint);
  }
  sizeNotice.textContent=canvasMode.value==='custom'?designSizeNotice(d.sizing.canvas):'';
  refreshChoices(d);
  status.textContent=d.message;renderProgress(d);
 }
 function renderProgress(d){
  progressBox.hidden=!d.progress;
  if(!d.progress)return;
  const {total,done,file,phase}=d.progress;
  progress.max=total;progress.value=done;
  const count=`已处理 ${done} / ${total} 张`;
  progressLabel.textContent=done===total?count:`正在${phase}${file?' '+file:''}（${count}）`;
 }
 async function toBase64(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(new Error('无法读取文件，请重新选择后重试'));reader.readAsDataURL(file);});}
 function accept(id,p){if(getProject()?.id===id)acceptProject(p);}
 const state=()=>getProject()?.imageImport?.batches??[];
 async function importItem(id,batch,item,file,progress=()=>{}) {
  let payload;
  progress('读取');
  try{if(file.size>imageUploadLimit)throw new Error(imageUploadIssue);payload={base64:await toBase64(file)};}catch(error){payload={readError:error.message};}
  progress(payload.readError?'记录读取失败':'写入');
  const result=await api(`/api/projects/${id}/image-import-items`,{batchId:batch.id,itemId:item.id,...(file.name!==item.name?{replacementName:file.name}:{}),...payload});accept(id,result.project);return result;
 }
 async function guard(action) {
  const id=projectId,d=draft();if(d.busy)return;d.busy=true;renderSelection();
  const stillOpen=()=>own(id)&&draft()===d;
  try{await action(id,d,stillOpen);}catch(error){if(d.progress?.done<d.progress?.total)d.progress=null;d.message=error.message;}
  finally{d.busy=false;if(stillOpen()){renderSelection();renderOverview();}}
 }
 function importPlacement({canvasMode,canvas,layerMode,layer}){
  const valid=({width,height})=>[width,height].every(n=>Number.isInteger(n)&&n>=1&&n<=8192);
  if(canvasMode==='custom'&&!valid(canvas))throw new Error('画布宽高须为 1 至 8192 的整数。');
  if(layerMode==='custom'&&!valid(layer))throw new Error('图层宽高须为 1 至 8192 的整数。');
  if(canvasMode==='original'&&layerMode==='original')return undefined;
  return {mode:layerMode,...(canvasMode==='custom'?{canvasSize:canvas}:{}),...(layerMode==='custom'?layer:{})};
 }
 function batchSummary(batch){
  return {
   success:batch.items.filter(item=>item.status==='imported').length,
   skipped:batch.items.filter(item=>item.status==='skipped-duplicate').length,
   failed:batch.items.filter(item=>['failed','pending'].includes(item.status)).length
  };
 }
 function usablePages(batch){
  const existing=new Set(getProject().pages.map(page=>page.id));
  return [...new Set(batch.items.flatMap(item=>item.status==='imported'?[item.pageId]:item.status==='skipped-duplicate'?[item.duplicateOf?.pageId]:[]))].filter(id=>existing.has(id));
 }
 function readyForStyle(batch){
  return batch.items.every(item=>item.status==='imported'||item.status==='skipped-duplicate')&&
   batch.items.every(item=>getProject().pages.some(page=>page.id===(item.pageId??item.duplicateOf?.pageId)));
 }
 async function uploadItems(id,d,stillOpen,batch,entries){
  const progress=d.progress={total:entries.length,done:0};
  let lastError='';
  for(const {item,file} of entries){
   progress.file=item.relativePath===item.name?item.name:item.relativePath;
   try{await importItem(id,batch,item,file,phase=>{progress.phase=phase;if(stillOpen())renderProgress(d);});}
   catch(error){lastError=` ${item.name}：${error.message}。`;}
   progress.done++;
   if(stillOpen())renderProgress(d);
  }
  const result=state().find(value=>value.id===batch.id);
  const {success,skipped,failed}=batchSummary(result??batch);
  d.message=`${success} 项成功，已跳过重复 ${skipped} 项，${failed} 项失败。${lastError}`;
  if(stillOpen()&&result?.input?.purpose==='restyle'&&readyForStyle(result))await onRestyle(result,batchSummary(result),usablePages(result));
 }
 function submitSelection(intent){
  cacheSizing();
  return guard(async(id,d,stillOpen)=>{
   const selected=d.files.filter(f=>d.selected.has(f.id));if(!selected.length)throw new Error('请先选择要导入的图片');
   const placement=importPlacement(d.sizing);
   d.message='';status.textContent='';
   d.progress={total:selected.length,done:0,phase:'扫描'};renderProgress(d);
   progressBox.scrollIntoView({block:'nearest'});
   await save(id);
   const input={operationId:d.operationId,sourceKind:d.sourceKind,entries:selected.map(({id,name,relativePath,size,businessState})=>({id,name,relativePath,size,businessState})),...(placement?{placement}:{}),...(intent?{purpose:intent}:{})};
   const started=await api(`/api/projects/${id}/image-import-batches`,input);
   d.batchInput=input;accept(id,started.project);
   const byItem=new Map(selected.map(entry=>[entry.id,entry.file]));
   retryFiles.set(started.batch.id,byItem);
   await uploadItems(id,d,stillOpen,started.batch,started.batch.items.map(item=>({item,file:byItem.get(item.id)})));
  });
 }
 submit.onclick=()=>submitSelection('restyle');
 only.onclick=()=>submitSelection('import');
 function duplicateReason(batch,item,pages) {
  const original=item.duplicateOf;
  if(original.batchId===batch.id){
   const number=batch.items.findIndex(value=>value.id===original.itemId)+1;
   return `与本批第 ${number} 项「${original.relativePath}」重复。`;
  }
  const page=pages.find(value=>value.id===original.pageId);
  if(!page)return `相同图片曾导入到界面「${original.pageName}」。该界面已删除，可开启新批次重新导入。`;
  return original.referenceId?`相同图片已作为原图导入到界面「${page.name}」（${original.relativePath}）。`:
   `相同图片已导入到界面「${page.name}」。`;
 }
 function renderOverview() {
  overview.replaceChildren();
  const operationId=draft().batchInput?.operationId;
  const batches=state().filter(batch=>targetBatchId?batch.id===targetBatchId:batch.operationId===operationId);
  overview.hidden=historyHeading.hidden=!batches.length;
  for(const batch of [...batches].reverse()){
   const materialBatch=!!batch.input?.purpose;
   const {success,skipped,failed}=batchSummary(batch),pageIds=materialBatch?usablePages(batch):[];
   const card=targetBatchId?el('details',null,batch.id):el('section');
   card.className='card';
   if(targetBatchId)card.open=true;
   card.append(el(targetBatchId?'summary':'h4',`${batch.sourceKind==='folder'?'文件夹':'多选文件'} · ${batch.items.length} 项 · ${new Date(batch.createdAt).toLocaleString()}`),el('p',`${success} 项成功，${skipped} 项重复，${failed} 项需处理`));
   if(materialBatch&&failed&&!batch.input?.canvasIntake){
    const retry=el('button','重试失败项','retry-all-'+batch.id);
    const byItem=retryFiles.get(batch.id);
    const missing=batch.items.filter(item=>['failed','pending'].includes(item.status));
    const cached=missing.filter(item=>byItem?.has(item.id)).map(item=>({item,file:byItem.get(item.id)}));
    const picker=el('input');picker.type='file';picker.accept=files.accept;picker.multiple=true;picker.hidden=true;
    picker.onchange=()=>{
     const chosen=Array.from(picker.files??[]);picker.value='';
     const entries=missing.flatMap(item=>{
      const matches=chosen.filter(file=>file.name===item.name);
      return matches.length===1&&missing.filter(value=>value.name===item.name).length===1?[{item,file:matches[0]}]:[];
     });
     if(!entries.length){draft().message='请重新选择原文件名对应的失败项，或逐项选择替换文件。';renderSelection();return;}
     return guard((id,d,stillOpen)=>uploadItems(id,d,stillOpen,batch,entries));
    };
    retry.className='primary';retry.disabled=draft().busy;
    retry.onclick=()=>cached.length?guard((id,d,stillOpen)=>uploadItems(id,d,stillOpen,batch,cached)):picker.click();
    card.append(retry,picker);
   }
   if(batch.input?.canvasIntake&&onCanvasBatch){
    const open=el('button','打开聊天导入总览','canvas-'+batch.id);
    open.onclick=()=>{if(own(projectId))return onCanvasBatch(batch.operationId);};
    card.append(open);
   }
   if(materialBatch?pageIds.length&&batch.input?.purpose!=='import'&&!batch.input?.canvasIntake:success){
    const generate=el('button',materialBatch?`用这 ${pageIds.length} 页选风格`:'批量生图','generate-'+batch.id);
    generate.disabled=draft().busy;
    generate.onclick=()=>{if(!generate.disabled&&own(projectId))return materialBatch?onRestyle(batch,batchSummary(batch),usablePages(batch)):onGenerate(batch.id,generate);};
    card.append(generate);
   }
   const duplicates=el('section',null,'duplicates-'+batch.id);
   if(skipped)duplicates.append(el('h5',`已跳过重复 · ${skipped} 项`));
   for(const item of ordered(batch.items)){
    const row=el('article');row.className='batch-import-item';row.append(el('strong',item.name),el('p',`来源：${item.source?.localPath??item.filePath??item.source?.relativePath??item.relativePath}${item.businessState?" · 业务状态 · "+item.businessState:""}`));
    if(item.status==='skipped-duplicate'){
     row.id='batch-import-duplicate-'+item.id;
     row.append(el('p',duplicateReason(batch,item,getProject().pages)));
     if(materialBatch&&getProject().pages.some(page=>page.id===item.duplicateOf.pageId)){
      const open=el('button','打开复用界面','page-'+item.id);
      open.onclick=()=>{onPage(item.duplicateOf.pageId);onBack();};row.append(open);
     }
     duplicates.append(row);
     continue;
    }
    row.append(el('p',item.status==='imported'?`已导入并保存 · ${item.source.width} × ${item.source.height}`:item.status==='failed'?`导入失败：${item.error}`:'等待上传，可重新选择该文件继续'));
    if(item.status==='imported'){
     const page=getProject().pages.find(page=>page.id===item.pageId);
     const layer=page?.instances.find(layer=>layer.sourceImage?.referenceId===item.referenceId);
     if(batch.input?.placement&&page)row.append(el('p',`画布 ${page.width} × ${page.height}${layer?` · 图层 ${layer.width} × ${layer.height}`:''}`));
     const url=`/api/projects/${projectId}/image-import-source/${batch.id}?itemId=${encodeURIComponent(item.id)}`,preview=el('img',null,'preview-'+item.id),source=el('a','打开源图'),open=el('button','打开对应界面','page-'+item.id);
     preview.src=url;preview.alt=`源图：${item.name}`;preview.style.maxWidth='100%';source.href=url;source.target='_blank';source.rel='noopener';
     const id=projectId;open.onclick=()=>{if(getProject()?.id!==id)return;try{onPage(item.pageId);onBack();}catch(error){draft().message=error.message;renderSelection();}};
     const detail=el('details');detail.append(el('summary','查看原文件与工作副本来源'),el('p',`原文件 SHA-256：${item.source.sha256}`),el('p',`PNG 工作副本 SHA-256：${item.working.sha256}；来源 SHA-256：${item.working.sourceSha256}`));row.append(preview,source,open,detail);
    }else if(!batch.input?.canvasIntake){
     const replacement=el('input',null,'retry-'+item.id);replacement.type='file';replacement.accept=files.accept;replacement.disabled=draft().busy;
     replacement.onchange=()=>{const file=replacement.files?.[0];if(!file)return;return guard(async(id,d,stillOpen)=>{
      if(materialBatch){retryFiles.get(batch.id)?.set(item.id,file);return uploadItems(id,d,stillOpen,batch,[{item,file}]);}
      const result=await importItem(id,batch,item,file);
      if(result.item.status==='skipped-duplicate')d.message=`${item.name} 已跳过重复。${duplicateReason(result.batch,result.item,result.project.pages)}`;
      else d.message=result.item.status==='imported'?`${item.name} 已导入并保存`:`${item.name} 导入失败：${result.item.error}`;
     });};
     row.append(label('重新选择此项文件并重试',replacement));
    }
    card.append(row);
   }
   if(skipped)card.append(duplicates);
   overview.append(card);
  }
 }
 if(onDependencies){decoder.textContent='图片与组件依赖设置';decoder.onclick=onDependencies;}else decoder.onclick=()=>guard(async(id,d)=>{d.message='正在准备图片解码依赖…';status.textContent=d.message;const result=await api(`/api/projects/${id}/image-import-decoder`,{});d.message=result.ready?'图片解码依赖已就绪，可以重试 JPEG/WebP 导入':result.error;});
 return {async open(options={}){
  projectId=getProject().id;targetBatchId=options.batchId;guided=options.materials===true;purpose=options.purpose;
  heading.textContent=guided?'导入界面图片':'导入批次';
  intro.textContent='PNG、JPG/JPEG、WebP，每张最多 25 MB，宽高各 1 至 8192 像素，解码上限 3200 万像素。逐张上传。';intro.hidden=!guided;
  chooseFolder.hidden=chooseSingle.hidden=chooseFiles.hidden=!guided;
  choosePaths.hidden=!guided||!onPaths;
  files.multiple=true;
  submit.textContent='导入并选风格';
  sort.value=localStorage.getItem('layerscene-batch-import-sort-'+projectId)??'created';
  renderSelection();renderOverview();const id=projectId;
  if(guided){root.remove();dialog.append(root);dialog.showModal();chooseFolder.focus();}
  try{const result=await api(`/api/projects/${id}/image-import-batches`);if(own(id)){acceptProject({...getProject(),imageImport:result});renderOverview();}}
  catch(error){if(own(id)){draft().message=error.message;renderSelection();}}
 },close(){if(root.parentElement===dialog){dialog.close();root.remove();panelParent.append(root);}}};
}
