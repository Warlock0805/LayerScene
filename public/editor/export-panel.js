// 用独立裁切框的四条边逐一裁剪扇形多边形。两者都在图层局部坐标中计算。
function clipSector(vertices,{x,y,width,height}){
 if(width<=0||height<=0)return [];
 for(const [axis,edge,sign] of [[0,x,1],[1,y,1],[0,x+width,-1],[1,y+height,-1]]){
  if(!vertices.length)break;
  const next=[];
  let previous=vertices.at(-1);
  for(const point of vertices){
   const inside=(point[axis]-edge)*sign>=0;
   if(inside!==((previous[axis]-edge)*sign>=0)){
    const t=(edge-previous[axis])/(point[axis]-previous[axis]);
    const meet=point.map((v,i)=>previous[i]+t*(v-previous[i]));
    meet[axis]=edge;
    next.push(meet);
   }
   if(inside)next.push(point);
   previous=point;
  }
  vertices=next;
 }
 return vertices;
}

// 十二点为零度，圆心使用裁边前完整画框。保留原有独立裁切框和满格状态。
export function layerClip(layer){
 const {progress:p,clip}=layer;
 if(p?.sector&&p.fullFrame&&p.value<1){
  if(!p.value)return 'inset(100%)';
  const {x,y,width,height}=p.fullFrame,cx=x+width/2,cy=y+height/2;
  const radius=2*Math.hypot(width,height),turn=p.direction==='counterclockwise'?-1:1;
  const points=[[cx,cy]],start=(p.startAngle??0)*Math.PI/180;
  const segments=Math.ceil(4*p.value);
  for(let i=0;i<=segments;i++){
   const angle=start+turn*2*Math.PI*Math.min(i/4,p.value);
   points.push([cx+radius*Math.sin(angle),cy-radius*Math.cos(angle)]);
  }
  const clipped=clipSector(points,clip??{x:0,y:0,width:layer.width,height:layer.height});
  if(clipped.length<3)return 'inset(100%)';
  return 'polygon('+clipped.map(([x,y])=>Number(x.toFixed(6))+'px '+Number(y.toFixed(6))+'px').join(',')+')';
 }
 return clip?'inset('+clip.y+'px '+(layer.width-clip.x-clip.width)+'px '+(layer.height-clip.y-clip.height)+'px '+clip.x+'px)':'';
}

import { renderTextMarkup } from './text-renderer.js';

// 浏览器将图层两端分别对齐到像素。使用裁前两端计算缩放，避免紧缩后再次取整使细边偏移。
export function edgeImageStyle(layer,asset){
 const crop=asset?.edgeCrop;
 if(!crop||asset.qualityRule!=='edge-trim'||layer.rotation||layer.imageFit==='cover')return null;
 const {width,height}=asset;
 const axis=(start,size,offset,pixels,full)=>{
  const origin=start-offset*size/pixels;
  const scale=(Math.round(origin+full*size/pixels)-Math.round(origin))/full;
  return [scale,Math.round(origin)+offset*scale-Math.round(start)];
 };
 const [sx,x]=axis(layer.x,layer.width,crop.left,width,crop.sourceWidth);
 const [sy,y]=axis(layer.y,layer.height,crop.top,height,crop.sourceHeight);
 if(![width,height,sx,sy].every(v=>Number.isFinite(v)&&v>0)||!Number.isFinite(x+y))return null;
 return {width:width+'px',height:height+'px',transformOrigin:'0 0',transform:'matrix('+[sx,0,0,sy,x,y].join(',')+')'};
}

// SVG foreignObject delegates text shaping, wrapping and image transforms to the browser.
// Embedded source PNGs belong to the frozen snapshot, not the live canvas or comparison view.
export function pagePreviewSvg(snapshot,{maxEdge,isolated=false}={}){
 const {layout,assets}=snapshot;
 const scale=maxEdge?Math.min(1,maxEdge/Math.max(layout.width,layout.height)):1;
 const width=Math.max(1,Math.round(layout.width*scale)),height=Math.max(1,Math.round(layout.height*scale));
 const layers=layout.layers.filter(l=>l.effectiveVisible).map(layer=>{
  const shape=layerClip(layer),clip=shape?'clip-path:'+shape+';':'';
  const gray=layer.presentation?.grayscale;
  const effect=Number.isFinite(gray)&&gray>0&&gray<=1?`filter:grayscale(${gray});`:'';
  const position=`position:absolute;left:${layer.x}px;top:${layer.y}px;width:${layer.width}px;height:${layer.height}px;transform:rotate(${layer.rotation??0}deg);transform-origin:center center;${clip}${effect}`;
  if(layer.type==='image'){
   const asset=assets.find(a=>a.versionId===layer.versionId);if(!asset)return '';
   const fit=layer.imageFit==='cover'?'object-fit:cover;object-position:center;':'';
   const align=!isolated&&edgeImageStyle(layer,asset);
   const size=align?`width:${align.width};height:${align.height};transform-origin:0 0;transform:${align.transform};`:'width:100%;height:100%;';
   return `<div style="${position}"><img alt="" style="display:block;${size}${fit}" src="data:image/png;base64,${asset.png}" /></div>`;
  }
  return `<div style="${position}">${renderTextMarkup(layer)}</div>`;
 }).join('');
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${layout.width} ${layout.height}" preserveAspectRatio="none"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:${layout.width}px;height:${layout.height}px;overflow:hidden;color-scheme:normal">${layers}</div></foreignObject></svg>`;
 return {svg,width,height};
}

export async function pagePreviewSource(snapshot,options){
 await document.fonts?.ready;
 const {svg,width,height}=pagePreviewSvg(snapshot,options);
 return {src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg),width,height};
}

async function drawExportCanvas(snapshot,options){
 const {src,width,height}=await pagePreviewSource(snapshot,options);
 const image=new Image();image.src=src;await image.decode();
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 const context=canvas.getContext('2d');if(!context)throw new Error('浏览器无法绘制导出图片，请重新打开编辑器后重试。');
 context.drawImage(image,0,0);return canvas;
}

export async function renderPagePreview(snapshot,options){
 const canvas=await drawExportCanvas(snapshot,options);
 return canvas.toDataURL('image/png').split(',')[1];
}

export async function renderLayerPng(layer,assets){
 const angle=(layer.rotation??0)%360*Math.PI/180;
 const cos=Math.abs(Math.cos(angle)),sin=Math.abs(Math.sin(angle));
 const width=Math.max(1,Math.ceil(layer.width*cos+layer.height*sin-1e-7));
 const height=Math.max(1,Math.ceil(layer.width*sin+layer.height*cos-1e-7));
 if(width>8192||height>8192||width*height>32_000_000)
  throw new Error('图层的导出尺寸过大，请缩小显示尺寸后重试。');
 const isolated={...layer,x:(width-layer.width)/2,y:(height-layer.height)/2,effectiveVisible:true};
 const canvas=await drawExportCanvas({layout:{width,height,layers:[isolated]},assets},{isolated:true});
 return new Promise((resolve,reject)=>canvas.toBlob(png=>{
  if(png)resolve(png);else reject(new Error('无法生成图层 PNG，请重试。'));
 },'image/png'));
}

export function setupLayerExportMode(select){
 for(const [value,title] of [['design','设计尺寸'],['original','高清原始素材'],['appearance','当前效果（含旋转和裁切）']]){
  const option=document.createElement('option');option.value=value;option.textContent=title;select.append(option);
 }
 select.value='design';
 return select;
}

export async function downloadLayerPng(layer,assets,name=layer.name,mode='design'){
 let blob;
 if(layer.type==='image'&&mode==='original'){
  const source=assets.find(asset=>asset.versionId===layer.versionId);
  blob=new Blob([Uint8Array.from(atob(source.png),ch=>ch.charCodeAt(0))],{type:'image/png'});
 }else{
  const design=layer.type==='image'&&mode==='design';
  const target=design?{...layer,width:Math.max(1,Math.round(layer.width)),height:Math.max(1,Math.round(layer.height)),rotation:0,clip:undefined,progress:undefined,presentation:undefined}:layer;
  blob=await renderLayerPng(target,assets);
 }
 const url=URL.createObjectURL(blob);
 const link=document.createElement('a');link.href=url;
 const filename=name.replace(/[\\/:*?"<>|]/g,'_').trim().replace(/\.png$/i,'');
 const suffix=layer.type==='image'?({original:'-原始',appearance:'-效果'}[mode]??''):'';
 link.download=(filename||'图层')+suffix+'.png';link.click();
 setTimeout(()=>URL.revokeObjectURL(url),5000);
}

export function initExportPanel({root,api,getProject,getPage,onBack,fontAvailable,select,acceptProject}){
 let epoch=0,attemptSequence=0,snapshot=null,failedExport=null,busy=false,returnAction=null,focusEpoch=0;
 document.addEventListener?.('focusin',event=>{if(event.target!==document.body)focusEpoch++;},true);
 const element=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const title=element('h2','导出当前页面'),scope=element('p','','export-scope'),quality=element('p','','export-quality'),layerReview=element('p','','export-layer-review'),issues=element('div'),status=element('p','','export-status'),files=element('div','','export-files');
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const generate=element('button','导出设计尺寸组件、整屏预览与布局','export-generate'),back=element('button','返回画布','export-back');generate.className='primary';back.onclick=()=>{(returnAction??onBack)();};
 const originalLabel=element('label'),originals=element('input',null,'export-originals');
 originalLabel.className='export-backup-option';originals.type='checkbox';
 originalLabel.append(originals,element('span','同时导出高清原始素材（保留工程素材原始像素）'));
 const backupLabel=element('label'),includeBackup=element('input',null,'export-project-backup');backupLabel.className='export-backup-option';includeBackup.type='checkbox';includeBackup.checked=false;backupLabel.append(includeBackup,element('span','附上完整可编辑工程备份（所有界面、原始素材与历史版本）'));
 function restoreActionFocus(turn,focused){if(focused===null||turn!==epoch||focused!==focusEpoch||generate.disabled)return;const active=document.activeElement;if(active&&active!==document.body&&active!==generate&&active.isConnected)return;for(let node=root;node;node=node.parentElement)if(node.hidden)return;generate.focus();}
 const detail=element('details'),summary=element('summary','高级：五列组件清单与交付说明'),help=element('p','交付记录当前已应用的页面状态。整屏预览独立合成，组件 PNG 尺寸与布局宽高一致，旋转和裁切由布局记录；文字字体随布局记录，字体文件需接收方安装。隐藏图层保留在布局与素材中。');
 const advanced=element('div','','export-advanced');detail.append(summary,help,advanced);root.append(title,scope,quality,layerReview,issues,originalLabel,backupLabel,generate,status,files,detail,back);
 const label=status=>({qualified:'组件与布局已合格',unreviewed:'待审核',partial:'部分交付'}[status]??status);
 function showIssues(items){
  issues.replaceChildren();
  const pending=items.filter(i=>i.kind==='review');
  const list=element('details');
  if(pending.length)list.append(element('summary','待审核组件（'+pending.length+'）'));
  for(const issue of items){const n=element(issue.instanceId?'button':'p',issue.message);if(issue.instanceId)n.onclick=()=>{select(issue.instanceId);onBack();};(issue.kind==='review'?list:issues).append(n);}
  if(pending.length)issues.append(list);
 }
 async function open(options={}){
  returnAction=options.onReturn??null;back.textContent=returnAction?'返回批量总览':'返回画布';
  const turn=++epoch,projectId=getProject().id,pageId=getPage().id,focused=document.activeElement===generate?focusEpoch:null;snapshot=null;busy=false;generate.disabled=true;includeBackup.disabled=originals.disabled=false;generate.textContent='导出设计尺寸组件、整屏预览与布局';files.replaceChildren();advanced.replaceChildren();issues.replaceChildren();status.textContent='正在核对当前页面与原始素材…';
  layerReview.hidden=true;layerReview.textContent='';
  quality.textContent='正在核对质量状态';
  try{
   if(options.recheck&&acceptProject){
    const latest=await api('/api/projects/'+projectId);
    if(turn!==epoch||getProject()?.id!==projectId||getPage()?.id!==pageId)return;
    acceptProject(latest);
   }
   const p=getProject(),page=getPage();
   if(p?.id!==projectId||page?.id!==pageId)throw new Error('原界面已移除，请返回画布选择其他界面。');
   scope.textContent=`${page.name} · ${page.width} × ${page.height} 像素 · 工程分层 · 修订 ${p.revision} · 当前页面全部图层（含隐藏层）`;
   const previous=failedExport?.snapshot;
   const retry=previous?.projectId===p.id&&previous.pageId===page.id&&previous.revision===p.revision?failedExport:null;
   const next=retry?.snapshot??await api(`/api/projects/${p.id}/prepare-export`,{pageId:page.id,revision:p.revision});
   if(turn!==epoch||getProject()?.id!==p.id||getPage()?.id!==page.id)return;
   if(getProject().revision!==next.revision)throw Object.assign(new Error('页面已更新，请重新核对后导出。'),{status:409});
   if(next.layout.adoptedVersionId)scope.textContent=page.name+' · '+next.layout.width+' × '+next.layout.height+' 像素 · 已采用分层稿 '+next.layout.adoptedVersionId;
   next.fonts=next.layout.layers.filter(l=>l.type==='text').map(l=>({instanceId:l.id,fontFamily:l.style.fontFamily,available:fontAvailable(l.style.fontFamily)}));
   const missingFonts=next.fonts.filter(f=>!f.available).map(f=>({kind:'font',instanceId:f.instanceId,message:`缺失字体：${f.fontFamily}；预览将使用浏览器替代字体。点击定位。`}));
   layerReview.hidden=!next.layerLayoutReview;layerReview.textContent=layerReviewLabel(next.layerLayoutReview);
   snapshot=next;quality.textContent=`当前质量：${label(missingFonts.length?'partial':next.quality.status)} · ${next.assets.length} 件可用图片 · ${next.fonts.length} 个普通文字层`;
   showIssues([...next.quality.issues,...next.quality.unreviewed,...missingFonts]);
   if(retry){
    status.textContent=retry.message;
    generate.textContent='重试本次导出';
    includeBackup.checked=retry.includeProjectBackup;originals.checked=retry.includeOriginals;
   }else status.textContent='可以导出。未提交字段须先应用到页面后才会进入本次交付。';
   generate.disabled=false;
  }catch(error){
   if(turn!==epoch)return;
   status.textContent=error.message;
   quality.textContent='当前页面尚未形成导出快照';
   if(error.status===409||options.recheck){
    generate.textContent='重新核对页面';
    generate.disabled=false;
   }
  }finally{restoreActionFocus(turn,focused);}
 }
 originals.onchange=includeBackup.onchange=()=>{
  if(!busy&&files.children.length)return open({onReturn:returnAction});
 };
 generate.onclick=async()=>{
  if(busy)return;if(!snapshot)return open({recheck:true,onReturn:returnAction});const focused=document.activeElement===generate?focusEpoch:null;busy=true;generate.disabled=true;includeBackup.disabled=originals.disabled=true;const turn=epoch,attempt=++attemptSequence,frozen=snapshot,includeProjectBackup=includeBackup.checked,includeOriginals=originals.checked;
  const earlier=failedExport?.snapshot;
  if(earlier&&earlier.id!==frozen.id&&earlier.projectId===frozen.projectId&&earlier.pageId===frozen.pageId)failedExport=null;
  status.textContent='正在绘制整屏预览并保存独立交付…';
  try{
   if(getProject()?.id!==frozen.projectId||getPage()?.id!==frozen.pageId||getProject().revision!==frozen.revision)
    throw Object.assign(new Error('页面已变化，当前编辑已保留。'),{status:409});
   const png=await renderPagePreview(frozen);
   const result=await api(`/api/projects/${frozen.projectId}/finish-export`,{exportId:frozen.id,png,fonts:frozen.fonts,includeProjectBackup,includeOriginals});
   if(failedExport?.snapshot.id===frozen.id)failedExport=null;
   if(turn!==epoch)return;
   files.replaceChildren();advanced.replaceChildren();
   const copy=element('button','复制交付目录');files.append(copy);
   const components=element('details'),originalFiles=element('details');
   components.append(element('summary','设计尺寸组件 · '+result.assets.length+' 张'));
   originalFiles.append(element('summary','高清原始素材'));
   for(const path of result.files){
    const original=path.startsWith('originals/');
    const info=result.assets?.find(asset=>asset.path===path.replace(/^originals\//,'assets/'));
    const image=frozen.layout.layers.find(l=>info?l.versionId===info.versionId:l.asset===path);
    const size=original?frozen.assets.find(asset=>asset.versionId===info?.versionId):info;
    const link=element('a',path==='preview.png'?'整屏预览 PNG':path==='layout.json'?'通用布局 JSON':path==='project.layerscene.json'?'完整可编辑工程备份 · 所有界面与历史素材':path==='manifest.json'?'质量状态与文件摘要':path==='程序实现说明.md'?'程序实现说明 · 实例状态与资源复用':path==='components.md'?'五列权威组件清单':`${original?'高清原始素材':'设计尺寸 PNG'} · ${image?.name??'图片组件'}${size?' · '+size.width+' × '+size.height:''}`);link.href=`/api/projects/${frozen.projectId}/exports/${result.id}/${path}`;link.download=(original?'原始-':'')+path.split('/').at(-1);link.target='_blank';link.rel='noopener';const row=element('p');row.append(link);(path==='components.md'?advanced:original?originalFiles:path.startsWith('assets/')?components:files).append(row);}
   if(components.children.length>1)files.append(components);
   if(originalFiles.children.length>1)files.append(originalFiles);
   const preview=element('img');preview.src=`/api/projects/${frozen.projectId}/exports/${result.id}/preview.png`;preview.alt=`${frozen.layout.pageName} · 本次整屏预览`;preview.style.maxWidth='100%';files.append(preview);
   quality.textContent=`本次交付：${label(result.quality.status)} · 页面版本 ${result.revision}`;showIssues([...result.quality.issues,...result.quality.unreviewed]);
   status.textContent='导出已完成。\n'+result.directory+'\n组件 PNG 在 assets/ 目录。'+(includeOriginals?'高清原件在 originals/ 目录。':'');
   generate.textContent='导出设计尺寸组件、整屏预览与布局';
   copy.onclick=async()=>{
    try{await navigator.clipboard.writeText(result.directory);copy.textContent='已复制交付目录';}
    catch{const field=element('textarea');field.readOnly=true;field.value=result.directory;files.append(field);field.select();copy.textContent='目录已选中，请按 Ctrl+C';}
   };

  }catch(error){
   const backupTooLarge=includeProjectBackup&&/工程备份超过/.test(error.message);
   if(backupTooLarge)includeBackup.checked=false;
   const recheck=!backupTooLarge&&error.status>=400&&error.status<500;
   const action=recheck?'重新核对页面':'重试本次导出';
   const message=backupTooLarge?'完整工程备份超限，已取消附带备份。点击重试可单独导出当前页。':`导出失败：${error.message} 可点击“${action}”。`;
   if(attempt===attemptSequence){
    if(!recheck)failedExport={snapshot:frozen,includeProjectBackup:includeBackup.checked,includeOriginals,message};
    else if(failedExport?.snapshot.id===frozen.id)failedExport=null;
   }
   if(turn===epoch){
    if(recheck)snapshot=null;
    generate.textContent=action;
    status.textContent=message;
   }
  }
  finally{if(turn===epoch){busy=false;generate.disabled=false;includeBackup.disabled=originals.disabled=false;restoreActionFocus(turn,focused);}}
 };
 return {open,close(){epoch++;snapshot=null;}};
}

export function layerReviewLabel(review){
 if(!review)return '';
 const status=review.status==='missing'?'分层复验依据缺失，请恢复原素材':review.status==='confirmed'?'分层复验已确认 · '+review.count+' 层':'分层复验已失效，请重新核对';
 return status+' · 工程修订 '+review.savedRevision+' · '+new Date(review.confirmedAt).toLocaleString()+
  '。原生图审核未通过，分层纠偏新增生图 0 次。正式交付仍需独立审核。来源图版 '+review.candidateId+'，原请求 '+review.requestId+'。';
}

export async function downloadSelection(path,body,current){
 const token=document.querySelector('meta[name="editor-token"]').content;
 const response=await fetch(path,{method:'POST',headers:{'X-LayerScene-Token':token,'Content-Type':'application/json'},body:JSON.stringify(body)});
 if(!response.ok)throw new Error((await response.json()).error);
 const zip=await response.blob();
 if(!current())return;
 const link=document.createElement('a');
 link.href=URL.createObjectURL(zip);link.download='组件选件-'+crypto.randomUUID().slice(0,8)+'.zip';link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
