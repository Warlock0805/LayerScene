import {readEditorPng} from './scoped-references.js';

const pixels=value=>Number(value.toFixed(2));
const size=frame=>pixels(frame.width)+' × '+pixels(frame.height);
function margins({width,height,alphaBounds}){
 if(!alphaBounds)return '完全透明';
 const [left,top,right,bottom]=alphaBounds;
 return '留白（左上右下）'+[left,top,width-right,height-bottom].join(' / ')+' px';
}

async function decode(png){
 const image=new Image();
 image.src='data:image/png;base64,'+png;
 await image.decode();
 return image;
}

// 用同一显示比例映射到当前实例坐标，仅对预览采样。保存时沿用所选文件的完整字节。
function drawComparison(canvases,images,frames){
 const width=Math.max(...frames.map(frame=>frame.width)),height=Math.max(...frames.map(frame=>frame.height));
 const scale=Math.min(512/width,320/height,16);
 const contexts=canvases.map(canvas=>{
  canvas.width=Math.max(1,Math.ceil(width*scale));
  canvas.height=Math.max(1,Math.ceil(height*scale));
  return canvas.getContext('2d');
 });
 const [old,next,difference]=contexts;
 images.forEach((image,i)=>contexts[i].drawImage(image,0,0,frames[i].width*scale,frames[i].height*scale));
 const {width:w,height:h}=canvases[0];
 const a=old.getImageData(0,0,w,h).data,b=next.getImageData(0,0,w,h).data;
 const mask=difference.createImageData(w,h);
 for(let i=0;i<a.length;i+=4){
  if(a[i]===b[i]&&a[i+1]===b[i+1]&&a[i+2]===b[i+2]&&a[i+3]===b[i+3])continue;
  mask.data[i]=255;mask.data[i+1]=153;mask.data[i+2]=50;mask.data[i+3]=255;
 }
 difference.putImageData(mask,0,0);
}

function originalKey({projectId,pageId,nodeId},layer){
 return ['layer-original',projectId,pageId,nodeId??'project',layer.id].join('/');
}

export async function rememberLayerOriginal(target,layer,parent,png){
 if(!parent?.sha256)return;
 const bytes=Uint8Array.from(atob(png),ch=>ch.charCodeAt(0));
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 const sha256=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 if(sha256!==parent.sha256)throw new Error('原 PNG 摘要异常，请重连原件或重新导入。');
 try{sessionStorage.setItem(originalKey(target,layer),JSON.stringify({versionId:layer.versionId,sha256}));}
 catch{/* 无会话存储时，导回仍核对所选图层的当前版本。 */}
}

export function revisionNotice(project,operationId){
 const saved=project.revisionSync?.find(entry=>entry.operationId===operationId);
 const names=saved?.pageIds.map(id=>project.pages.find(page=>page.id===id)?.name).filter(Boolean);
 return names?.length?'已同步。请重新复验并采用修订版（'+names.join('、')+'）。':'当前实例的修订版已保存，待审核。';
}

function scopePanel(make,confirm){
 const panel=make('fieldset','scope-panel'),scope=make('select','scope'),count=make('p','count');
 scope.setAttribute('aria-label','同步范围');
 for(const [value,label] of [['current','当前实例'],['page','本页同款'],['custom','勾选界面和实例'],['all','全工程符合条件的引用']]){
  const option=make('option',null,label);option.value=value;scope.append(option);
 }
 const references=make('div','references');
 panel.append(make('legend',null,'同步范围'),scope,count,references);
 panel.hidden=true;
 let rows=[],token;
 function selected(){return rows.filter(item=>item.box.checked).map(item=>item.row);}
 function update(){
  const items=selected(),placed=items.filter(row=>!row.library),pages=new Set(placed.map(row=>row.pageId));
  const colors=new Set(items.filter(row=>row.color).map(row=>row.to));
  const summary=rows.some(item=>item.row.color)?' · 重算 '+colors.size+' 个配色（逐项勾选）':'';
  count.textContent='已选 '+pages.size+' 页 · '+placed.length+' 处'+summary+' · 跳过 '+rows.filter(item=>item.row.reason).length+' 项。其他实例保留各自显示框。';
  confirm.textContent=colors.size?'同步并重算配色':items.length>1?'同步所选实例':'应用到当前实例';
  for(const group of references.querySelectorAll('input[data-page]')){
   const choices=rows.filter(({row})=>row.pageId===group.dataset.page&&!row.color&&!row.reason&&!row.current);
   group.disabled=scope.value!=='custom'||!choices.length;
   group.checked=choices.length>0&&choices.every(item=>item.box.checked);
   group.indeterminate=!group.checked&&choices.some(item=>item.box.checked);
  }
 }
 scope.onchange=()=>{
  const currentPage=rows.find(item=>item.row.current)?.row.pageId;
  for(const {row,box} of rows){
   box.disabled=!!row.reason||!!row.current||!row.color&&scope.value!=='custom';
   box.checked=!row.color&&!row.reason&&(row.current||scope.value==='all'||scope.value==='page'&&row.pageId===currentPage);
  }
  update();
 };
 function show(plan){
  panel.hidden=!plan||!plan.rows.some(row=>row.current);
  if(panel.hidden)return;
  token=plan.token;scope.value='current';references.replaceChildren();rows=[];
  const pages=new Map();
  for(const row of plan.rows){
   let section=pages.get(row.pageId);
   if(!section){
    section=make('section');pages.set(row.pageId,section);
    const group=make('input'),title=make('label');
    group.type='checkbox';group.dataset.page=row.pageId;
    group.onchange=()=>{
     for(const item of rows)if(item.row.pageId===row.pageId&&!item.row.color&&!item.box.disabled)item.box.checked=group.checked;
     update();
    };
    if(!row.library)title.append(group);
    title.append(make('strong',null,row.pageName));section.append(title);references.append(section);
   }
   const box=make('input'),label=make('label');
   box.type='checkbox';box.onchange=update;
   if(row.color)box.dataset.color=row.color;
   const color=row.color?(row.reason?'配色 ':'重算 ')+row.color+' · ':'';
   label.append(box,make('span',null,color+row.boardName+' · '+row.name+(row.current?'（当前实例）':'')+(row.reason?' · 跳过（'+row.reason+'）':'')),
    make('small',null,(row.boardVersionId?'图版 '+row.boardVersionId+' · ':'')+(row.instanceId?'实例 '+row.instanceId:'')));
   if(row.from)label.append(make('small',null,'原版 '+row.from+(row.reason?'':' → '+row.to)));
   section.append(label);rows.push({row,box});
  }
  scope.onchange();
 }
 return {panel,show,value:()=>panel.hidden||scope.value==='current'&&selected().length===1?{}:{sync:{token,keys:selected().map(row=>row.key)}}};
}

export function openRevisionDialog({target,layer,parent,load,inspect,apply,onClose}){
 const make=(tag,id,text)=>{
  const element=document.createElement(tag);
  if(id)element.id='revision-'+id;
  if(text)element.textContent=text;
  return element;
 };
 const dialog=make('dialog','dialog'),title=make('h3','title','导入修订版 · '+layer.name);
 dialog.setAttribute('aria-labelledby',title.id);
 const info=make('p','layer-source','当前实例 · '+layer.id+' · 位置 ('+pixels(layer.x)+', '+pixels(layer.y)+') · 旋转 '+layer.rotation+'°');
 try{
  const prior=JSON.parse(sessionStorage.getItem(originalKey(target,layer)));
  if(prior)info.textContent+=prior.versionId===layer.versionId&&prior.sha256===parent.sha256?
   ' · 与最近导出的原件一致':' · 图层版本已变化，最近导出版本为 '+prior.versionId+'，请先核对来源。';
 }catch{/* 此会话未记录取图来源。 */}
 const version=make('p',null,'来源版本 '+layer.versionId+' · SHA-256 '+parent.sha256);
 const file=make('input','file'),status=make('p','status','选择外部修改的 PNG 副本。默认只修改当前实例，保留原件。');
 status.setAttribute('role','status');
 file.type='file';file.accept='image/png,.png';file.setAttribute('aria-label','选择修订版 PNG');
 const comparison=make('div','comparison'),canvases=[],captions=[];
 for(const [id,label] of [['before','原件'],['after','修订版'],['difference','变化区域（橙色）']]){
  const figure=make('figure'),canvas=make('canvas',id),caption=make('figcaption');
  figure.append(make('strong',null,label),canvas,caption);comparison.append(figure);
  canvases.push(canvas);captions.push(caption);
 }
 const mode=make('select','mode'),cancel=make('button','cancel','取消'),confirm=make('button','apply','应用到当前实例');
 mode.setAttribute('aria-label','修订版显示方式');
 cancel.type=confirm.type='button';confirm.className='primary';
 confirm.disabled=true;comparison.hidden=mode.hidden=true;
 const standard=make('label'),preferred=make('input','preferred');
 preferred.type='checkbox';
 const color=parent.artRevision?.color??parent.recipe?.regions.map(r=>r.target).join(',');
 standard.append(preferred,'设为后续制作标准（本工程同风格、同款用途'+(color?'，仅 '+color:'')+'）');
 const scope=scopePanel(make,confirm);
 dialog.append(title,info,version,file,comparison,standard,mode,scope.panel,status,cancel,confirm);
 document.body.append(dialog);
 let selection;
 function close(){
  dialog.close();dialog.remove();onClose?.();
 }
 cancel.onclick=close;
 dialog.oncancel=event=>{event.preventDefault();if(!cancel.disabled)close();};
 mode.onchange=()=>{
  const {preview,images}=selection,frame=preview.frames[mode.value];
  drawComparison(canvases,images,[preview.frames.keep,frame]);
  captions[2].textContent='显示框 '+size(frame);
  const warnings=preview.warnings.map(item=>item.message);
  if(mode.value==='keep'&&frame.width*preview.after.height!==frame.height*preview.after.width)
   warnings.push('保留显示框可能拉伸图片。');
  status.textContent=preview.same?'内容相同，沿用原版本。':warnings.join(' ')||'请核对变化区域与图层位置。';
 };
 file.onchange=async()=>{
  const selected=file.files?.[0];
  if(!selected)return;
  file.value='';file.disabled=confirm.disabled=comparison.hidden=mode.hidden=true;
  scope.show(null);selection=null;status.textContent='正在校验原件与修订版…';
  try{
   const png=await readEditorPng(selected);
   const input={instanceId:layer.id,parentVersionId:layer.versionId,parentSha256:parent.sha256,fileName:selected.name,png};
   const operationId=crypto.randomUUID();
   const preview=await inspect({...input,operationId});
   const images=await Promise.all([load().then(decode),decode(png)]);
   if(!dialog.open)return;
   selection={input,preview,images,operationId};
   scope.show(preview.sync);
   [preview.before,preview.after].forEach((frame,i)=>captions[i].textContent=size(frame)+' px · '+margins(frame));
   mode.replaceChildren();
   for(const [key,label] of [['keep','保留显示框'],['fit','等比适配'],['native','采用新尺寸']]){
    const option=make('option',null,label+' · '+size(preview.frames[key]));
    option.value=key;mode.append(option);
   }
   mode.value='keep';mode.onchange();comparison.hidden=mode.hidden=false;confirm.disabled=preview.same;
  }catch(error){status.textContent=error.message+' 可重新选择文件。';}
  finally{file.disabled=false;}
 };
 confirm.onclick=async()=>{
  if(!selection||confirm.disabled)return;
  confirm.disabled=file.disabled=cancel.disabled=mode.disabled=scope.panel.disabled=true;
  try{
   await apply({...selection.input,...scope.value(),preferred:preferred.checked,mode:mode.value,operationId:selection.operationId},selection.preview);
   close();
  }catch(error){
   status.textContent='修订未应用。'+error.message;
   confirm.disabled=file.disabled=cancel.disabled=mode.disabled=scope.panel.disabled=false;
  }
 };
 dialog.showModal();file.focus();
}
