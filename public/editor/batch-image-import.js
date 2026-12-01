export function initBatchImageImport({root,api,getProject,getPage,acceptProject,onBack,onPage,onGenerate,save,onDependencies,onCanvasBatch}) {
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id='batch-import-'+id;return n;};
 const drafts=new Map();let projectId;
 const draft=()=>{
  if(!drafts.has(projectId)){
   const {width,height}=getPage();
   drafts.set(projectId,{files:[],selected:new Set(),operationId:crypto.randomUUID(),sourceKind:'files',batchInput:null,busy:false,message:'',
    sizing:{canvasMode:'original',layerMode:'original',canvas:{width,height},layer:{width,height}}});
  }
  return drafts.get(projectId);
 };
 const own=id=>id===projectId&&getProject()?.id===id&&!root.hidden;
 const back=el('button','返回画布','back'),files=el('input',null,'files'),folder=el('input',null,'folder'),selection=el('p',null,'selection'),choices=el('div',null,'choices'),submit=el('button','导入所选图片 · 一图一界面','submit'),status=el('p',null,'status'),overview=el('div',null,'overview'),decoder=el('button','准备图片解码依赖','decoder');
 const sort=el('select',null,'sort');for(const [value,text]of [['created','创建顺序'],['name','名称自然排序']]){const option=el('option',text);option.value=value;sort.append(option);}sort.value='created';
 const ordered=list=>sort.value==='name'?[...list].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true})):list;
 sort.onchange=()=>{localStorage.setItem('layerscene-batch-import-sort-'+projectId,sort.value);renderSelection();renderOverview();};
 files.type=folder.type='file';files.multiple=folder.multiple=true;files.accept=folder.accept='.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';folder.setAttribute('webkitdirectory','');folder.setAttribute('directory','');
 const label=(text,input)=>{const n=el('label',text);n.append(input);return n;};
 const modeSelect=(id,options)=>{
  const select=el('select',null,id);
  for(const [value,text] of options){const option=el('option',text);option.value=value;select.append(option);}
  return select;
 };
 const canvasMode=modeSelect('canvas-mode',[['original','沿用每张原图尺寸'],['custom','统一画布尺寸']]);
 const layerMode=modeSelect('layer-mode',[['original','原始大小'],['fit','等比适合画布'],['custom','统一图层宽高']]);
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
 function cacheSizing(){
  const read=kind=>({width:Number(dimensions[kind].width.value),height:Number(dimensions[kind].height.value)});
  draft().sizing={canvasMode:canvasMode.value,layerMode:layerMode.value,canvas:read('canvas'),layer:read('layer')};
 }
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 root.append(el('h2','批量导入界面图片'),back,el('p','多选文件或选择文件夹。每张新图建立独立界面，遇到内容完全相同的文件或现有界面的原图时会跳过。支持 PNG、JPG/JPEG、WebP，每张不超过 25 MB。'),label('多选图片文件',files),label('选择图片文件夹（包含所选目录的子目录）',folder),label('图项排序',sort),selection,sizeFields,choices,submit,status,decoder,el('h3','导入批次'),overview);
 back.onclick=onBack;
 function selectFiles(input,kind) {
  const d=draft();if(d.busy)return;const list=Array.from(input.files??[]);
  d.files=list.map(file=>({file,id:crypto.randomUUID(),name:file.name,relativePath:file.webkitRelativePath||file.name,size:file.size}));d.selected=new Set(d.files.map(f=>f.id));d.operationId=crypto.randomUUID();d.batchInput=null;d.sourceKind=kind;d.message='';renderSelection();
 }
 files.onchange=()=>selectFiles(files,'files');folder.onchange=()=>selectFiles(folder,'folder');
 function renderSelection() {
  const d=draft();files.disabled=folder.disabled=submit.disabled=d.busy;
  sizeFields.hidden=!d.files.length;
  canvasMode.value=d.sizing.canvasMode;layerMode.value=d.sizing.layerMode;
  canvasMode.disabled=layerMode.disabled=d.busy||!!d.batchInput;
  for(const [kind,mode] of [['canvas',canvasMode],['layer',layerMode]]){
   const {fields,width,height}=dimensions[kind];fields.hidden=mode.value!=='custom';
   width.value=String(d.sizing[kind].width);height.value=String(d.sizing[kind].height);
   width.disabled=height.disabled=mode.disabled;
  }
  selection.textContent=`已选择 ${d.selected.size} / ${d.files.length} 个文件`;
  choices.replaceChildren();
  for(const entry of ordered(d.files)){const checkbox=el('input');checkbox.type='checkbox';checkbox.checked=d.selected.has(entry.id);checkbox.disabled=d.busy||!!d.batchInput;checkbox.onchange=()=>{if(checkbox.checked)d.selected.add(entry.id);else d.selected.delete(entry.id);renderSelection();};choices.append(label(entry.relativePath,checkbox));}
  status.textContent=d.message;
 }
 async function toBase64(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(new Error('无法读取文件，请重新选择后重试'));reader.readAsDataURL(file);});}
 function accept(id,p){if(getProject()?.id===id)acceptProject(p);}
 const state=()=>getProject()?.imageImport?.batches??[];
 async function importItem(id,batch,item,file) {
  let payload;
  try{if(file.size>25*1024*1024)throw new Error('文件超过 25 MB，请缩小后重试');payload={base64:await toBase64(file)};}catch(error){payload={readError:error.message};}
  const result=await api(`/api/projects/${id}/image-import-items`,{batchId:batch.id,itemId:item.id,...payload});accept(id,result.project);return result;
 }
 async function guard(action) {
  const id=projectId,d=draft();if(d.busy)return;d.busy=true;renderSelection();
  try{await action(id,d);}catch(error){d.message=error.message;}
  finally{d.busy=false;if(own(id)){renderSelection();renderOverview();}}
 }
 function importPlacement({canvasMode,canvas,layerMode,layer}){
  const valid=({width,height})=>[width,height].every(n=>Number.isInteger(n)&&n>=1&&n<=8192);
  if(canvasMode==='custom'&&!valid(canvas))throw new Error('画布宽高须为 1 至 8192 的整数。');
  if(layerMode==='custom'&&!valid(layer))throw new Error('图层宽高须为 1 至 8192 的整数。');
  if(canvasMode==='original'&&layerMode==='original')return undefined;
  return {mode:layerMode,...(canvasMode==='custom'?{canvasSize:canvas}:{}),...(layerMode==='custom'?layer:{})};
 }
 submit.onclick=()=>{cacheSizing();return guard(async(id,d)=>{
  const selected=d.files.filter(f=>d.selected.has(f.id));if(!selected.length)throw new Error('请先选择要导入的图片');
  const placement=importPlacement(d.sizing);
  await save(id);
  d.batchInput??={operationId:d.operationId,sourceKind:d.sourceKind,entries:selected.map(({file,...entry})=>entry),...(placement?{placement}:{})};
  const started=await api(`/api/projects/${id}/image-import-batches`,d.batchInput);accept(id,started.project);
  let success=0,skipped=0,failed=0,lastError='';
  for(const entry of selected){
   try{
    const {item}=await importItem(id,started.batch,entry,entry.file);
    if(item.status==='imported')success++;
    else if(item.status==='skipped-duplicate')skipped++;
    else failed++;
   }catch(error){failed++;lastError=` ${entry.name}：${error.message}。请在下方重新选择文件重试。`;}
   if(own(id))renderOverview();
  }
  d.message=`${success} 项成功，已跳过重复 ${skipped} 项，${failed} 项失败。${lastError}`;
 });};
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
  for(const batch of [...state()].reverse()){
   const card=el('section');card.className='card';card.append(el('h4',`${batch.sourceKind==='folder'?'文件夹':'多选文件'} · ${batch.items.length} 项 · ${new Date(batch.createdAt).toLocaleString()}`),el('p',`${batch.items.filter(i=>i.status==='imported').length} 项成功，${batch.items.filter(i=>i.status==='failed').length} 项失败，${batch.items.filter(i=>i.status==='pending').length} 项等待上传`));
   if(batch.input?.canvasIntake&&onCanvasBatch){
    const open=el('button','打开聊天导入总览','canvas-'+batch.id);
    open.onclick=()=>{if(own(projectId))return onCanvasBatch(batch.operationId);};
    card.append(open);
   }
   if(batch.items.some(i=>i.status==='imported')){
    const generate=el('button','批量生图','generate-'+batch.id);
    generate.disabled=draft().busy;
    generate.onclick=()=>{if(!generate.disabled&&own(projectId))return onGenerate(batch.id,generate);};
    card.append(generate);
   }
   const duplicates=el('section',null,'duplicates-'+batch.id);
   const skipped=batch.items.filter(item=>item.status==='skipped-duplicate').length;
   if(skipped)duplicates.append(el('h5',`已跳过重复 · ${skipped} 项`));
   for(const item of ordered(batch.items)){
    const row=el('article');row.className='batch-import-item';row.append(el('strong',item.name),el('p',`来源：${item.relativePath}`));
    if(item.status==='skipped-duplicate'){
     row.id='batch-import-duplicate-'+item.id;
     row.append(el('p',duplicateReason(batch,item,getProject().pages)));duplicates.append(row);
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
     replacement.onchange=()=>{const file=replacement.files?.[0];if(!file)return;return guard(async(id,d)=>{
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
 return {async open(){projectId=getProject().id;sort.value=localStorage.getItem('layerscene-batch-import-sort-'+projectId)??'created';renderSelection();renderOverview();const id=projectId;try{const result=await api(`/api/projects/${id}/image-import-batches`);if(own(id)){acceptProject({...getProject(),imageImport:result});renderOverview();}}catch(error){if(own(id)){draft().message=error.message;renderSelection();}}},close(){}};
}
