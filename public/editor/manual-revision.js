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
 const file=make('input','file'),status=make('p','status','选择外部修改的 PNG 副本。新版本仅用于当前实例，保留原件和其他引用。');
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
 dialog.append(title,info,version,file,comparison,standard,mode,status,cancel,confirm);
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
  selection=null;status.textContent='正在校验原件与修订版…';
  try{
   const png=await readEditorPng(selected);
   const input={instanceId:layer.id,parentVersionId:layer.versionId,parentSha256:parent.sha256,fileName:selected.name,png};
   const preview=await inspect(input);
   const images=await Promise.all([load().then(decode),decode(png)]);
   if(!dialog.open)return;
   selection={input,preview,images,operationId:crypto.randomUUID()};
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
  confirm.disabled=file.disabled=cancel.disabled=mode.disabled=true;
  try{
   await apply({...selection.input,mode:mode.value,operationId:selection.operationId,preferred:preferred.checked},selection.preview);
   close();
  }catch(error){
   status.textContent='修订未应用。'+error.message;
   confirm.disabled=file.disabled=cancel.disabled=mode.disabled=false;
  }
 };
 dialog.showModal();file.focus();
}
