import {createImagePicker} from './image-picker.js';

export function visualDetailSourceConflict(input){
 return input?.detailTarget?.source?.kind==='candidate'&&(input.structureReference||input.structureReferenceId)?
  '这份细节需求同时冻结了视觉稿版本与旧截图，请回到「页面需求」核对所选视觉稿及圈选，保存后重新审阅并确认范围与预算':null;
}

export function createDetailTarget({root,onChange=()=>{},onLayer,onDelete,revision=false}) {
 const prefix=revision?'visual-revision-region':'visual-detail';
 const el=(tag,text,id)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(id)n.id=prefix+'-'+id;return n;};
 const field=(text,node)=>{const label=el('label',text);label.append(node);return label;};
 const modes=revision?[['','按修改要求定位'],['region','圈选区域']]:[['','整体创作'],['description','文字描述细节'],['region','图片圈选细节']];
 const mode=el('select',null,'mode');for(const [value,text]of modes){const option=el('option',text);option.value=value;mode.append(option);}mode.value='';
 const body=el('div'),description=el('textarea',null,'description');description.rows=3;description.maxLength=4000;description.placeholder='明确指出目标和修改意见，例如：只加厚底部领取按钮的边框，保留文字';
 const source=revision?null:createImagePicker({id:prefix+'-source',label:'细节修改原图',onDelete,onChange(value){region=null;start=null;sourceKey=value;paint();onChange();}});
 const map=el('div',null,'map'),image=el('img',null,'image'),box=el('div',null,'region'),summary=el('p',null,'summary');
 Object.assign(map.style,{position:'relative',lineHeight:'0',touchAction:'none',maxWidth:'100%'});Object.assign(image.style,{display:'block',width:'100%',height:'auto',pointerEvents:'none'});image.draggable=false;image.alt='细节修改的原始图片，在图片上拖动框选修改区域';
 Object.assign(box.style,{position:'absolute',border:'2px solid #a8bcff',background:'#4058a04d',pointerEvents:'none'});map.append(image,box);
 const reset=el('button','重新圈选','reset');reset.type='button';reset.onclick=()=>{region=null;paint();onChange();};
 if(source)body.append(source.root,field('目标与修改意见',description));
 body.append(map,summary,reset,el('p','仅修改指定目标，外围功能内容、文案、布局和风格保持。'));
 if(!revision)root.append(el('h3','修改细节'));
 root.append(field(revision?'修改范围':'本次创作方式',mode),body);
 if(onLayer){const layer=el('button','返回画布选择已装配图层','layer');layer.type='button';layer.onclick=onLayer;root.append(layer);}
 let sources=[],region=null,start=null,sourceKey='';
 const basis=()=>sources.find(s=>s.key===sourceKey);
 function paint(){
  body.hidden=!mode.value;if(body.hidden)source?.close();
  const current=basis();
  map.hidden=mode.value!=='region'||!current;reset.hidden=map.hidden;
  if(current)image.src=current.url;box.hidden=!region;
  source?.render(sources.map(item=>({...item,name:item.label,value:item.key,kind:item.kind==='candidate'?'visual':item.kind})),sourceKey,sourceKey?'原图不可用，请重新选择':'请选择图片');
  if(region&&current)Object.assign(box.style,{left:`${region.x/current.width*100}%`,top:`${region.y/current.height*100}%`,width:`${region.width/current.width*100}%`,height:`${region.height/current.height*100}%`});
  summary.textContent=!current?(sourceKey?'原图不可用，已有修改意见保留。请选择其他图片，或在已删除素材中恢复原图。':'请上传原界面图片或选择本界面的视觉稿版本。'):mode.value==='region'?(region?`原图 ${current.width} × ${current.height}；圈选 x=${region.x}，y=${region.y}，width=${region.width}，height=${region.height}。`:'在原图上按住并拖动，框选需要修改的区域。'):`原图 ${current.label}；按文字描述定位细节，外围内容、布局与风格保留。`;
 }
 mode.onchange=()=>{paint();onChange();};description.oninput=onChange;
 function point(event){const current=basis(),rect=image.getBoundingClientRect();if(!current||!rect.width||!rect.height)return null;return {x:Math.max(0,Math.min(current.width,Math.round((event.clientX-rect.left)/rect.width*current.width))),y:Math.max(0,Math.min(current.height,Math.round((event.clientY-rect.top)/rect.height*current.height)))};}
 function drag(event){if(!start||start.pointerId!==event.pointerId)return;const end=point(event);if(!end)return;event.preventDefault();const x=Math.min(start.x,end.x),y=Math.min(start.y,end.y);region=end.x===start.x||end.y===start.y?null:{x,y,width:Math.abs(end.x-start.x),height:Math.abs(end.y-start.y)};paint();}
 map.onpointerdown=event=>{if(mode.value!=='region'||event.button!==0||!basis())return;const p=point(event);if(!p)return;event.preventDefault();start={...p,pointerId:event.pointerId};region=null;map.setPointerCapture?.(event.pointerId);paint();};
 map.onpointermove=drag;map.onpointerup=event=>{drag(event);start=null;onChange();};map.onpointercancel=()=>{start=null;};
 return {
  value(){if(!mode.value)return null;const current=basis();if(!current)throw new Error('请先上传原界面图片或选择本界面的视觉稿版本');return {kind:mode.value,description:description.value.trim(),...(mode.value==='region'?{region}:{}),...(current.kind==='candidate'?{sourceCandidateId:current.id}:{})};},
  draft(){return {kind:mode.value,description:description.value,region,sourceKey};},
  restore(value){mode.value=value?.kind??'';description.value=value?.description??'';region=value?.region??null;sourceKey=value?.sourceKey??(value?.source?`${value.source.kind}:${value.source.id}`:value?.sourceCandidateId?`candidate:${value.sourceCandidateId}`:'');paint();},
  render(list){sources=list;if(revision)sourceKey=list[0]?.key??'';else sourceKey||=sources.at(-1)?.key??'';paint();},
  close(){source?.close();},
  get enabled(){return !!mode.value;}
 };
}
