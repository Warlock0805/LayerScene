const $=id=>document.getElementById(id);
const stage=$('node-layer-stage'),design=$('node-layer-design'),viewport=$('viewport');
const properties=$('properties'),list=$('layers');
function el(tag,text,cls){
 const node=document.createElement(tag);
 if(text!=null)node.textContent=text;
 if(cls)node.className=cls;
 return node;
}
const pressed=(node,value)=>node.setAttribute('aria-pressed',String(value));
let timer;
function message(text,error=false,persist=false){
 clearTimeout(timer);
 const box=$('message');
 box.textContent=text;box.hidden=!text;box.classList.toggle('error',error);
 if(!persist)timer=setTimeout(()=>box.hidden=true,4500);
}
let project,page,selected,original=false,revision=0;
const urls=new Map(),versions=new Map(),rows=new Map(),temporary=new Map();
function url(key,mime='image/png'){
 const ref=mime+key;
 if(!urls.has(ref))urls.set(ref,URL.createObjectURL(project.data.get(key).slice(0,undefined,mime)));
 return urls.get(ref);
}
function release(){
 for(const address of urls.values())URL.revokeObjectURL(address);
 urls.clear();
}
function pictureError(){if(this.isConnected)message('图片无法显示，请核对工程文件。',true);}
async function openProject(file){
 if(!file)return;
 $('preview').close();
 const run=++revision;
 message('正在读取工程…',false,true);
 try{
  const next=await readProject(file,(n,total)=>{
   if(run!==revision)throw Error();
   message('正在核对素材 '+n+' / '+total,false,true);
  });
  if(run!==revision)return;
  release();temporary.clear();
  project=next;original=false;
  $('name').textContent=project.name;
  document.title=project.name+' · 叠境查看器';
  $('home').hidden=true;
  for(const id of ['name','workspace','open','help'])$(id).hidden=false;
  $('count').textContent=project.pages.length;
  $('pages').replaceChildren();
  project.pages.forEach((item,i)=>{
   const button=el('button'),label=el('span',item.name,'cut'),thumb=el('img');
   const source=item.whole||item.source;
   thumb.alt='';thumb.loading='lazy';thumb.src=url(source.sha256,source.mime);thumb.onerror=pictureError;
   label.append(el('small',item.width+' × '+item.height));
   button.title=item.name+' · '+(item.whole?'已采用整图':'分层还原依据');
   button.append(thumb,label);button.onclick=()=>showPage(i);
   $('pages').append(button);
  });
  message('');showPage(0);
 }catch(error){
  if(run===revision)message(error.message?.startsWith('请在新版')?error.message:'无法打开工程，请检查 .layerscene 文件是否完整。',true);
 }
}
$('choose').onclick=$('open').onclick=()=>$('file').click();
$('file').onchange=event=>{const file=event.target.files[0];event.target.value='';openProject(file);};
window.ondragover=event=>{event.preventDefault();document.body.classList.add('drop');};
window.ondragleave=event=>{if(!event.relatedTarget)document.body.classList.remove('drop');};
window.ondrop=event=>{
 event.preventDefault();document.body.classList.remove('drop');
 if(event.dataTransfer.files.length!==1)return message('请一次拖入一个 .layerscene 工程。',true);
 openProject(event.dataTransfer.files[0]);
};

let scale=1,panX=0,panY=0,fitted=true,drag;
function transform(){
 const x=(viewport.clientWidth-page.width*scale)/2+panX,y=(viewport.clientHeight-page.height*scale)/2+panY;
 stage.style.left=Math.round(x)+'px';stage.style.top=Math.round(y)+'px';
 stage.style.transform='scale('+scale+')';
 stage.style.setProperty('--node-layer-outline',2/scale+'px');
 $('zoom').textContent=Number((scale*100).toFixed(1))+'%';
}
function fit(){
 if(!page)return;
 scale=Math.max(.001,Math.min((viewport.clientWidth-64)/page.width,(viewport.clientHeight-64)/page.height,1));
 fitted=true;panX=panY=0;transform();
}
function zoom(next,event){
 const rect=viewport.getBoundingClientRect(),ratio=Math.max(.001,Math.min(16,next))/scale;
 const x=event?event.clientX-rect.left-rect.width/2:0,y=event?event.clientY-rect.top-rect.height/2:0;
 panX=x+(panX-x)*ratio;panY=y+(panY-y)*ratio;
 fitted=false;scale*=ratio;transform();
}
$('fit').onclick=fit;$('zoom').onclick=()=>zoom(1);
$('plus').onclick=()=>zoom(scale*1.25);$('minus').onclick=()=>zoom(scale*.8);
new ResizeObserver(()=>{if(page)fitted?fit():transform();}).observe(viewport);
viewport.onwheel=event=>{
 event.preventDefault();
 zoom(scale*1.25**Math.max(-3,Math.min(3,-event.deltaY*(event.deltaMode?16:1)/100)),event);
};
viewport.onpointerdown=event=>{
 if(event.button>1||drag)return;
 drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:panX,top:panY,target:event.target.closest('[data-layer-id]')?.dataset.layerId};
 viewport.setPointerCapture(event.pointerId);
};
viewport.onpointermove=event=>{
 if(drag?.id!==event.pointerId)return;
 const x=event.clientX-drag.x,y=event.clientY-drag.y;
 if(!drag.moved&&Math.hypot(x,y)<3)return;
 drag.moved=true;fitted=false;viewport.classList.add('dragging');
 panX=drag.left+x;panY=drag.top+y;transform();
};
viewport.onpointerup=event=>{
 if(drag?.id!==event.pointerId)return;
 if(!original&&!drag.moved&&event.button===0)select(drag.target);
 drag=null;viewport.classList.remove('dragging');
};
viewport.onlostpointercapture=()=>{drag=null;viewport.classList.remove('dragging');};

function showPage(index){
 page=project.pages[index];selected=null;
 [...$('pages').children].forEach((button,i)=>pressed(button,i===index));
 stage.style.width=page.width+'px';stage.style.height=page.height+'px';
 const ref=page.whole||page.source;
 $('whole').alt=page.whole?'已采用整图':'分层还原依据';
 $('whole').src=url(ref.sha256,ref.mime);$('whole').onerror=pictureError;
 $('original').textContent=page.whole?'已采用整图':'分层还原依据';
 $('info').textContent=page.name+' · '+page.width+' × '+page.height+' px · '+page.instances.length+' 个图层';
 versions.clear();
 for(const asset of page.assets)versions.set(asset.versionId,asset);
 const fonts=new Set(page.instances.filter(l=>l.type==='text').map(l=>l.style.fontFamily));
 const missing=[...fonts].filter(name=>!fontAvailable(name));
 $('notice').textContent=missing.length?'本机缺少字体 '+missing.join('、')+'，分层文字可能使用替代字体。':'';
 draw();setMode(original);fit();
}
function setMode(whole){
 original=whole;
 design.hidden=whole;$('whole').hidden=!whole;
 pressed($('original'),whole);pressed($('layered'),!whole);
 $('notice').hidden=whole||!$('notice').textContent;
 select(whole?null:selected);
}
$('original').onclick=()=>setMode(true);$('layered').onclick=()=>setMode(false);
$('reset').onclick=()=>{temporary.delete(page);draw();setMode(false);};
function draw(){
 const overrides=temporary.get(page)??new Map();
 temporary.set(page,overrides);
 const effective=item=>overrides.has(item.id)?{...item,visible:overrides.get(item.id)}:item;
 const view={groups:page.groups.map(effective),instances:page.instances.map(effective)};
 const scroll=list.scrollTop;
 list.replaceChildren();design.replaceChildren();rows.clear();
 function row(item,child){
  const line=el('div',null,'row'+(child?' child':'')),toggle=el('button',null,'eye');
  const type=item.type==='group'?'组':item.type==='text'?'文字':'图片';
  const button=el('button',type+' · '+item.name);
  button.title=button.textContent+(isLocked(view,item)?' · 已锁定':'');
  button.onclick=()=>{if(original)setMode(false);select(item.id);};
  line.classList.toggle('dim',!isVisible(view,item));
  const visible=item.visible!==false;
  toggle.title=(visible?'临时隐藏':'临时显示')+'「'+item.name+'」';
  toggle.setAttribute('aria-label',toggle.title);
  const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
  icon.setAttribute('width',16);icon.setAttribute('height',16);icon.setAttribute('viewBox','0 0 16 16');
  const path=document.createElementNS(icon.namespaceURI,'path');
  path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.4');
  path.setAttribute('d','M1 8Q8 -2 15 8Q8 18 1 8ZM6 8a2 2 0 1 0 4 0a2 2 0 1 0-4 0'+(visible?'':'M1 1L15 15'));
  icon.append(path);toggle.append(icon);
  toggle.onclick=()=>{
   overrides.set(item.id,!visible);
   if(!visible&&item.groupId)overrides.set(item.groupId,true);
   draw();setMode(false);
  };
  rows.set(item.id,button);line.append(button,toggle);list.append(line);
 }
 for(const unit of layerStackUnits(view.instances).reverse()){
  const group=view.groups.find(g=>g.id===unit.id);
  if(group)row({...group,type:'group'});
  for(const layer of unit.layers.reverse())row(layer,!!group);
 }
 list.scrollTop=scroll;
 for(const layer of view.instances){
  if(!isVisible(view,layer))continue;
  const button=el('button'),asset=versions.get(layer.versionId);
  button.dataset.layerId=layer.id;
  renderLayer(button,layer,{name:layer.name,url:asset&&url(asset.sha256),onError:pictureError});
  if(asset)Object.assign(button.querySelector('img').style,edgeImageStyle(layer,asset)??{});
  button.onclick=event=>{if(!event.detail)select(layer.id);};
  design.append(button);
 }
}
function fields(values){
 const dl=el('dl');
 for(const [key,value] of Object.entries(values)){
  if(value==null)continue;
  dl.append(el('dt',key),el('dd',String(value)));
 }
 properties.append(dl);
}
function select(id){
 selected=id;
 const layer=targetFor(page,id);
 for(const [key,row] of rows)pressed(row,key===id);
 if(id)rows.get(id)?.scrollIntoView({block:'nearest'});
 const marked=new Set(layer?.type==='group'?page.instances.filter(l=>l.groupId===id).map(l=>l.id):[id]);
 for(const button of design.children)pressed(button,marked.has(button.dataset.layerId));
 properties.replaceChildren();properties.scrollTop=0;
 if(!layer){
  properties.append(el('h3',page.name));
  fields({'设计画幅':page.width+' × '+page.height+' px','图层数量':page.instances.length,'界面状态':page.businessState});
  properties.append(el('p',original?'选择左侧图层即可切回分层稿。':'在画布或左侧列表选择图层，查看并复制参数。'));
  return;
 }
 const yes=value=>value?'是':'否';
 const group=layer.type==='group',asset=versions.get(layer.versionId);
 properties.append(el('h3',layer.name));
 const copy=el('button','复制参数');copy.id='copy';properties.append(copy);
 fields({'X':layer.x,'Y':layer.y,'宽度':layer.width,'高度':layer.height,'旋转':layer.rotation+'°',
  '层级 Z':group?null:page.instances.indexOf(layer),'所属组':page.groups.find(g=>g.id===layer.groupId)?.name,
  '原始可见':yes(isVisible(page,layer)),'锁定':yes(isLocked(page,layer)),
  '灰度':layer.presentation?.grayscale??(group?null:0),'可点击':layer.interactable==null?null:yes(layer.interactable)});
 properties.append(el('hr'));
 if(layer.type==='text'){
  const s=layer.style;
  fields({'文字':layer.content,'字体':s.fontFamily,'字号':s.fontSize+' px','字重':s.fontWeight,'行高':s.lineHeight,
   '对齐':s.textAlign,'颜色':s.color,'渐变':s.gradient?s.gradient.startColor+' → '+s.gradient.endColor+' · '+s.gradient.angle+'°':'关闭',
   '描边':s.stroke?s.stroke.width+' px · '+s.stroke.color:'关闭',
   '阴影':s.shadow?'X '+s.shadow.offsetX+' · Y '+s.shadow.offsetY+' · 模糊 '+s.shadow.blur+' · '+s.shadow.color:'关闭'});
 }else if(asset){
  const img=el('img',null,'asset');img.alt=layer.name;img.title='查看原始素材';img.tabIndex=0;
  img.onload=()=>{img.nextSibling.textContent='原图 '+img.naturalWidth+' × '+img.naturalHeight+' px · 点击放大';};
  img.onclick=()=>{const preview=$('preview');preview.querySelector('img').src=img.src;preview.showModal();};
  img.onkeydown=e=>{if(e.key==='Enter')img.click();};
  properties.append(img,el('p'));img.src=url(asset.sha256);
  fields({'组件英文名':layer.componentDefinition?.englishName??layer.restorationMember?.key,'组件 ID':layer.componentId,'版本 ID':layer.versionId,
   '图片适配':layer.imageFit==='cover'?'居中铺满':'拉伸',
   '显示进度':layer.progress?.value,'方向':layer.progress?.direction,
   '裁切框':layer.clip?JSON.stringify(layer.clip):null});
 }
 const raw=JSON.stringify({...layer,...(!group?{z:page.instances.indexOf(layer)}:{}),
  effectiveVisible:isVisible(page,layer),effectiveLocked:isLocked(page,layer),asset},null,2);
 const details=el('details'),pre=el('pre',raw);
 details.append(el('summary','完整参数 · JSON'),pre);properties.append(details);
 copy.onclick=async()=>{
  try{await navigator.clipboard.writeText(raw);message('已复制图层参数');}
  catch{
   details.open=true;
   const range=document.createRange();range.selectNodeContents(pre);
   const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
   message('已选中参数，请按 Ctrl+C 或 ⌘C 复制。');
  }
 };
}
$('preview').querySelector('button').onclick=()=>$('preview').close();
document.onkeydown=event=>{if(event.key==='Escape'&&page&&!$('preview').open)select(null);};
