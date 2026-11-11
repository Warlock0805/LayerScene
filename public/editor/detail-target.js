export function visualDetailSourceConflict(input){
 return input?.detailTarget?.source?.kind==='candidate'&&(input.structureReference||input.structureReferenceId)?
  '这份细节需求同时冻结了视觉稿版本与旧截图，请回到「页面需求」核对所选视觉稿及圈选，保存后重新审阅并确认范围与预算':null;
}

export function createDetailTarget({root,onChange=()=>{},onLayer}) {
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=id;return n;};
 const field=(text,node)=>{const label=el('label',text);label.append(node);return label;};
 const mode=el('select',null,'visual-detail-mode');for(const [value,text]of [['','整体创作'],['description','文字描述细节'],['region','图片圈选细节']]){const option=el('option',text);option.value=value;mode.append(option);}mode.value='';
 const body=el('div'),source=el('select',null,'visual-detail-source'),description=el('textarea',null,'visual-detail-description');description.rows=3;description.maxLength=4000;description.placeholder='明确指出目标和修改意见，例如：只加厚底部领取按钮的边框，保留文字';
 const map=el('div',null,'visual-detail-map'),image=el('img',null,'visual-detail-image'),box=el('div',null,'visual-detail-region'),summary=el('p',null,'visual-detail-summary');
 Object.assign(map.style,{position:'relative',lineHeight:'0',touchAction:'none',maxWidth:'100%'});Object.assign(image.style,{display:'block',width:'100%',height:'auto',pointerEvents:'none'});image.draggable=false;image.alt='细节修改的原始图片，在图片上拖动框选修改区域';
 Object.assign(box.style,{position:'absolute',border:'2px solid #a8bcff',background:'#4058a04d',pointerEvents:'none'});map.append(image,box);
 const reset=el('button','重新圈选','visual-detail-reset');reset.type='button';reset.onclick=()=>{region=null;paint();onChange();};
 body.append(field('细节修改原图',source),field('目标与修改意见',description),map,summary,reset,el('p','仅修改指定目标，外围功能内容、文案、布局和风格保持。原图和所有新结果按版本保存，比较与返回不调用图片。'));
 root.append(el('h3','修改细节'),field('本次创作方式',mode),body);
 if(onLayer){const layer=el('button','返回画布选择已装配图层','visual-detail-layer');layer.type='button';layer.onclick=onLayer;root.append(layer);}
 let sources=[],region=null,start=null,sourceKey='',pendingSource='';
 const basis=()=>sources.find(s=>s.key===source.value);
 function paint(){
  body.hidden=!mode.value;map.hidden=mode.value!=='region'||!basis();reset.hidden=mode.value!=='region';
  const current=basis();if(current)image.src=current.url;box.hidden=!region;
  if(region&&current)Object.assign(box.style,{left:`${region.x/current.width*100}%`,top:`${region.y/current.height*100}%`,width:`${region.width/current.width*100}%`,height:`${region.height/current.height*100}%`});
  summary.textContent=!current?'请上传原界面图片或选择本界面的视觉稿版本。':mode.value==='region'?(region?`原图 ${current.width} × ${current.height}；圈选 x=${region.x}，y=${region.y}，width=${region.width}，height=${region.height}。`:'在原图上按住并拖动，框选需要修改的区域。'):`原图 ${current.label}；按文字描述定位细节，外围内容、布局与风格保留。`;
 }
 mode.onchange=()=>{paint();onChange();};description.oninput=onChange;source.onchange=()=>{region=null;pendingSource=source.value;paint();onChange();};
 function point(event){const current=basis(),rect=image.getBoundingClientRect();if(!current||!rect.width||!rect.height)return null;return {x:Math.max(0,Math.min(current.width,Math.round((event.clientX-rect.left)/rect.width*current.width))),y:Math.max(0,Math.min(current.height,Math.round((event.clientY-rect.top)/rect.height*current.height)))};}
 function drag(event){if(!start||start.pointerId!==event.pointerId)return;const end=point(event);if(!end)return;event.preventDefault();const x=Math.min(start.x,end.x),y=Math.min(start.y,end.y);region=end.x===start.x||end.y===start.y?null:{x,y,width:Math.abs(end.x-start.x),height:Math.abs(end.y-start.y)};paint();}
 map.onpointerdown=event=>{if(mode.value!=='region'||event.button!==0||!basis())return;const p=point(event);if(!p)return;event.preventDefault();start={...p,pointerId:event.pointerId};region=null;map.setPointerCapture?.(event.pointerId);paint();};
 map.onpointermove=drag;map.onpointerup=event=>{drag(event);start=null;onChange();};map.onpointercancel=()=>{start=null;};
 return {
  value(){if(!mode.value)return null;const current=basis();if(!current)throw new Error('请先上传原界面图片或选择本界面的视觉稿版本');return {kind:mode.value,description:description.value.trim(),...(mode.value==='region'?{region}:{}),...(current.kind==='candidate'?{sourceCandidateId:current.id}:{})};},
  draft(){return {kind:mode.value,description:description.value,region,sourceKey:source.value};},
  restore(value){mode.value=value?.kind??'';description.value=value?.description??'';region=value?.region??null;pendingSource=value?.sourceKey??(value?.source?`${value.source.kind}:${value.source.id}`:value?.sourceCandidateId?`candidate:${value.sourceCandidateId}`:'');source.value=pendingSource;sourceKey='';paint();},
  render(list){const next=JSON.stringify(list);sources=list;if(next!==sourceKey){sourceKey=next;const previous=pendingSource||source.value;source.replaceChildren();for(const item of sources){const option=el('option',item.label);option.value=item.key;source.append(option);}source.value=sources.some(s=>s.key===previous)?previous:previous?'':sources.at(-1)?.key??'';if(previous&&source.value!==previous)region=null;pendingSource='';}paint();},
  get enabled(){return !!mode.value;}
 };
}
