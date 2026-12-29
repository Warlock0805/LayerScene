import {croppedFrame,anchorLayer} from './layer-frame.js';
import {variableText} from './text-binding.js';
import {popupPartition,frozenPopupMask} from './popup-layers.js';
import {createHash} from 'node:crypto';
import {stableId} from './batch-workbench-layout.js';
import {sourceToCanvas} from './page-state.js';
import {pngSize,samplePng,trimLayerPng,edgeDefinition,edgePolicy} from './png.js';
import {trimMode} from './png-alpha-bounds.js';
import {applyProgress,radialDirection,linearDirections} from './progress-fill.js';
import {appearance,bodyBounds,difference,glyphMatch,nativeFill,raster,shapeMask} from './layer-quality-pixels.js';

const sha=buf=>createHash('sha256').update(buf).digest('hex');
const role=l=>l.name.replace(/^未解锁\s*·\s*/,'').replace(/\s*·\s*\d+$/,'');
const visible=l=>l.visible!==false&&l.effectiveVisible!==false;
const dist=(a,b)=>Math.hypot(a.x+a.width/2-b.x-b.width/2,a.y+a.height/2-b.y-b.height/2);
const within=(l,b,t=2)=>l.x>=b.x-t&&l.y>=b.y-t&&l.x+l.width<=b.x+b.width+t&&l.y+l.height<=b.y+b.height+t;
const rect=({x,y,width,height})=>({x,y,width,height});
const matches=(a,b,t=1)=>['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<=t);
function overlap(a,b){
 const pad=l=>(l.style?.stroke?.width??0)+(l.style?.shadow?.blur??0);
 return ['x','y'].every(k=>Math.min(...[a,b].map(l=>l[k]+l[k==='x'?'width':'height']+pad(l)))-Math.max(a[k]-pad(a),b[k]-pad(b))>3);
}
function coordinates(layout,source,box){
 const {scale,offsetX,offsetY}=sourceToCanvas(layout,source);
 return {x:box[0]*scale+offsetX,y:box[1]*scale+offsetY,width:(box[2]-box[0])*scale,height:(box[3]-box[1])*scale};
}
function geometry(layout,source,list,layer,track){
 const items=list?.observations?.filter(o=>o.fill&&((layer.restorationMember?.id&&o.componentId===layer.restorationMember.id)||o.row?.name===role(layer)))??[];
 const options=items.flatMap(o=>[o.referenceBBox,...o.repeatBoxes??[]].map(b=>({target:coordinates(layout,source,b),fill:o.fill})));
 const local=options.filter(o=>within(o.target,track,2));
 if(local.length===1)return local[0];
}
function trackFor(layer,images){
 const nearby=images.filter(t=>/底槽|空槽|进度槽|条槽|血槽/.test(t.name)&&!t.progress&&!t.rotation&&
  (visible(t)||!visible(layer))&&t.width<=layer.width*2&&t.width>=layer.width*.78&&
  (within(layer,t,5)||dist(layer,t)<=Math.max(3,Math.min(t.height,layer.height)*.25)));
 return nearby.length===1?nearby[0]:null;
}
const signature=(track,layer)=>[track.versionId,layer.versionId,role(layer),...[track.width,track.height,layer.width,layer.height,layer.x-track.x,layer.y-track.y].map(Math.round)].join(':');
// 只传播确切同版、同槽、同局部几何的内沿。多个不同依据时保持待核对。
export function indexTracks(pages){
 const result=new Map();
 for(const {snapshot:{layout},source,list} of pages){
  for(const l of layout.layers.filter(l=>l.progress)){
   const track=trackFor(l,layout.layers);
   if(!track)continue;
   const item=geometry(layout,source,list,l,track);
   if(!item)continue;
   const key=signature(track,l);
   item.target.x-=track.x;item.target.y-=track.y;
   if(!result.has(key))result.set(key,item);
   else if(!result.get(key)||!matches(result.get(key).target,item.target))result.set(key,null);
  }
 }
 return result;
}
function protectedLayer(snapshot,l,asset,allowQuarterTurns=false){
 if(l.locked||l.effectiveLocked||l.rotation&&(!allowQuarterTurns||l.rotation%90!==0)||l.manual||l.protected||asset?.protected||asset?.origin==='manual-revision')return true;
 const original=snapshot.automaticLayout?.layers??snapshot.automaticLayout?.instances;
 if(!original)return false;
 const prior=original.find(x=>x.id===l.id);
 return !prior||['x','y','width','height','rotation','visible','name','content','versionId','groupId','z','clip','progress','presentation','style'].some(k=>JSON.stringify(prior[k])!==JSON.stringify(l[k]));
}

// 按清单格位一对一归属。仅提示漏件，不补回用户删除或条件隐藏的实例。
function repeatedGroups(list,layout,source,images,issue){
 const groups=[];
 for(const o of list?.observations??[]){
  const name=o.row?.name;
  if(!o.repeatBoxes?.length||!name||!o.referenceBBox||o.question)continue;
  const slots=[o.referenceBBox,...o.repeatBoxes].map(b=>({...coordinates(layout,source,b),instances:[]}));
  const members=images.filter(l=>role(l)===name||o.componentId&&l.restorationMember?.id===o.componentId);
  const exact=members.length||/角标|红点|图标|卡牌|物品格|物品方框/.test(name);
  if(!exact)continue;
  for(const l of members){
   const nearest=slots.reduce((a,b)=>dist(l,a)<dist(l,b)?a:b);
   if(dist(l,nearest)<Math.max(6,Math.min(nearest.width,nearest.height)*.48))nearest.instances.push(l.id);
  }
  const lines=[];
  for(const slot of slots.slice().sort((a,b)=>a.y-b.y||a.x-b.x)){
   let line=lines.find(a=>Math.abs(a[0].y-slot.y)<Math.max(4,slot.height*.35));
   if(!line){line=[];lines.push(line);}
   line.push(slot);
  }
  lines.forEach((line,y)=>line.sort((a,b)=>a.x-b.x).forEach((slot,x)=>{
   slot.row=y+1;slot.column=x+1;
   if(slot.instances.length===1)return;
   const label=slot.instances.length?'同一格有多个实例':'此格未匹配实例';
   issue({...slot,name,id:o.componentId},'instance','第 '+slot.row+' 行第 '+slot.column+' 格 · '+label+'，核对状态与人工调整');
  }));
  groups.push({name,id:o.componentId,slots,count:members.length});
 }
 return groups;
}
function verifyCrop(original,{png,width,height,edgeCrop:{left,top,sourceWidth,sourceHeight,noise}}){
 const source=samplePng(original,sourceWidth,sourceHeight),actual=samplePng(png,width,height);
 let removed=0,maxDelta=0;
 for(let y=0;y<sourceHeight;y++){
  const inside=y>=top&&y<top+height;
  const start=(y*sourceWidth+left)*4;
  if(inside&&!source.subarray(start,start+width*4).equals(actual.subarray((y-top)*width*4,(y-top+1)*width*4)))
   throw Error('裁边后主体像素已变化');
  for(let x=0;x<sourceWidth;x++){
   if(inside&&x>=left&&x<left+width)continue;
   const i=(y*sourceWidth+x)*4,a=source[i+3];
   if(!a)continue;
   if(a>(noise?3:0))throw Error('裁边超出透明区域');
   removed++;
   // 被裁去的点用透明像素替代。黑、白两种底色下的通道误差覆盖所有实色底图。
   for(let c=i;c<i+3;c++){
    const premultiplied=Math.round(source[c]*a/255);
    maxDelta=Math.max(maxDelta,premultiplied,a-premultiplied);
   }
  }
 }
 return {retained:width*height,removed,maxDelta};
}

function canvasPoint(l,x,y){
 const a=(l.rotation??0)*Math.PI/180,dx=x-l.width/2,dy=y-l.height/2;
 return [l.x+l.width/2+dx*Math.cos(a)-dy*Math.sin(a),l.y+l.height/2+dx*Math.sin(a)+dy*Math.cos(a)];
}

// 以保存版的实际尺寸量取四档进度。原满幅可能延伸到已裁掉的透明区域。
function progressSamples(layer,progress){
 const {value,direction,fullFrame}=progress;
 const values=[0,value,.5,1];
 if(radialDirection(direction)){
  const f=fullFrame??{x:0,y:0,width:layer.width,height:layer.height};
  const [cx,cy]=canvasPoint(layer,f.x+f.width/2,f.y+f.height/2);
  return values.map(v=>({cx,cy,sweep:(direction==='clockwise'?360:-360)*v}));
 }
 return values.map(v=>{
  const sample={width:layer.width,height:layer.height};
  applyProgress(sample,{progress:{direction,value:v,fullFrame}});
  return sample.clip;
 });
}

// 分别将裁前和裁后可见范围投影到画布，核对实际旋转中心、独立裁切和满条，不依赖补偿公式的逆运算。
function verifyPlacement(before,after,crop){
 const {width,height,edgeCrop:{left,top,sourceWidth,sourceHeight}}=crop;
 const sx=before.width/sourceWidth,sy=before.height/sourceHeight;
 const removedX=left*sx,removedY=top*sy;
 function check(x,y,u,v){
  const prior=canvasPoint(before,x,y),next=canvasPoint(after,u,v);
  if(!prior.every((p,i)=>Math.abs(p-next[i])<1e-6))throw Error('裁边后可见位置或缩放不一致 · '+after.name);
 }
 const clip=before.clip??{x:0,y:0,width:before.width,height:before.height};
 const result=after.clip??{x:0,y:0,width:after.width,height:after.height};
 for(const i of [0,1])for(const j of [0,1]){
  check(removedX+i*width*sx,removedY+j*height*sy,i*after.width,j*after.height);
  const x=removedX+Math.min(width*sx,Math.max(0,clip.x+clip.width*i-removedX));
  const y=removedY+Math.min(height*sy,Math.max(0,clip.y+clip.height*j-removedY));
  check(x,y,result.x+i*result.width,result.y+j*result.height);
  if(before.progress){
   const frame=before.progress.fullFrame??{x:0,y:0,width:before.width,height:before.height},next=after.progress.fullFrame;
   check(frame.x+i*frame.width,frame.y+j*frame.height,next.x+i*next.width,next.y+j*next.height);
  }
 }
}

export async function auditLayers({snapshot:input,source,list,bytes,readSource,tracks=new Map(),protectedPage=false,corrections=[],trimEdges=false,trimClipped=true,
 trimming=trimClipped?trimMode.connected:trimMode.projection,verifyPopup=true,edgeOnly=false,edgeCache=new Map()}){
 const snapshot=structuredClone(input),{layout,assets}=snapshot,{layers,width,height}=layout;
 const images=layers.filter(l=>l.type==='image'),texts=layers.filter(l=>l.type==='text');
 const generated=new Map(),changes=[],issues=[],probes=[],refs=[];
 const popup=verifyPopup&&popupPartition(layout);
 const mask=verifyPopup?(popup?.verified?popup.mask:null):frozenPopupMask(layout);
 const byId=new Map(assets.map(a=>[a.versionId,a]));
 const immutable=l=>protectedPage||protectedLayer(input,l,byId.get(l.versionId));
 const issue=(l,kind,reason)=>issues.push({id:l.id,name:l.name,kind,reason,box:rect(l)});
 for(const message of popup?.issues??[])issue(popup.mask??layers[0],'mask',message);
 const change=(l,kind,reason)=>changes.push({id:l.id,name:l.name,kind,reason,box:rect(l)});
 const get=l=>generated.get(byId.get(l.versionId)?.sha256)??bytes(byId.get(l.versionId));
 let pixels;
 async function reference(){
  if(!readSource||width*height>8000000)return;
  if(!pixels)pixels=samplePng(await readSource(),width,height);
  return pixels;
 }
 function replace(l,data,rule,metadata){
  const original=byId.get(l.versionId),hash=sha(data);
  if(hash===original.sha256)return false;
  const versionId=stableId('quality',l.versionId,hash);
  if(!byId.has(versionId)){
   const next={componentId:l.componentId,versionId,sha256:hash,mime:'image/png',...pngSize(data),derivedFrom:l.versionId,qualityRule:rule,...metadata};
   assets.push(next);byId.set(versionId,next);generated.set(hash,data);
  }
  l.versionId=versionId;
  return true;
 }
 for(const l of images){
  const asset=byId.get(l.versionId);
  if(!asset)throw Error('图层缺少素材版本 · '+l.name);
  refs.push({id:l.id,sha256:asset.sha256,name:role(l),box:rect(l)});
  if(!l.progress)continue;
  const {value,direction}=l.progress;
  const state={id:l.id,value,direction,hidden:!visible(l),underMask:!!mask&&mask.z>l.z};
  if(trimClipped&&radialDirection(direction)&&Number.isFinite(value)&&value>=0&&value<=1){
   probes.push({...state,basis:'环形满幅中心与扫角',startAngle:l.progress.startAngle??0,samples:progressSamples(l,l.progress)});
   if(value<1&&(!l.progress.sector||!l.progress.fullFrame)){
    const declared=l.componentDefinition;
    if(!immutable(l)&&/完整环形|满环/.test(declared?.name)&&/100%|满条/.test(declared?.description)){
     applyProgress(l,{progress:l.progress});
     change(l,'sector','按完整环形及实际进度补齐扇形范围，保留独立裁切');
    }else issue(l,'fill','原稿未记录扇形裁切，请核对环形满幅与实际进度');
   }
   continue;
  }
  if(!linearDirections.includes(direction)||/连线|连接线|环形|里程碑节点/.test(l.name)||!Number.isFinite(value)||value<0||value>1){
   probes.push({...state,basis:'独立连线、节点或环形状态'});continue;
  }
  const track=trackFor(l,images);
  let basis=track&&geometry(layout,source,list,l,track);
  if(!basis&&track){
   const inherited=tracks.get(signature(track,l));
   if(inherited)basis={...inherited,inherited:true,target:{...inherited.target,x:track.x+inherited.target.x,y:track.y+inherited.target.y}};
  }
  const probe={...state,basis:basis?.inherited?'同版同槽':basis?'清单内沿':track?'原稿槽内范围 · 仅实测':'待定位',target:basis?.target,track:track&&rect(track)};
  probes.push(probe);
  const target=basis?.target??rect(l);
  probe.samples=progressSamples(target,l.progress);
  if(l.progress.fullFrame||l.rotation||target.width<=0||target.height<=0)continue;
  const image=raster(await get(l)),body=bodyBounds(image);
  if(!body){issue(l,'fill','未检测到有效填充主体');continue;}
  const actual={x:l.x+l.width*body.x/image.width,y:l.y+l.height*body.y/image.height,width:l.width*body.width/image.width,height:l.height*body.height/image.height};
  probe.body=actual;
  if(!basis){
   if(!track||!within(actual,track,2))issue(l,'fill','缺少唯一槽内依据或主体越界，保留原稿核对');
   continue;
  }
  const vertical=direction.includes('top');
  const clip=l.clip&&{...l.clip,x:l.x+l.clip.x-target.x,y:l.y+l.clip.y-target.y};
  const accurate=!clip?value===1:matches(clip,probe.samples[1],1.5);
  if(matches(actual,target,1.6)&&accurate)continue;
  const info='主体 '+actual.width.toFixed(1)+' × '+actual.height.toFixed(1)+' → 槽内 '+target.width.toFixed(1)+' × '+target.height.toFixed(1);
  if(immutable(l)||vertical||!(/圆|弧/.test(basis.fill.ends)&&!/图案|纹章|尖|钻石|徽|装饰|火焰|箭/.test(basis.fill.ends+basis.fill.texture))){
   issue(l,'fill',info+'，保留原样核对');continue;
  }
  const data=nativeFill(image,body,target);
  if(!data){issue(l,'material',info+'，需核对高清满条是否可用');continue;}
  replace(l,data,'native-crop');
  Object.assign(l,target);applyProgress(l,{progress:l.progress});
  change(l,'fill',info+'，原像素裁切 · '+probe.basis);
 }

 for(const l of images.filter(x=>/遮罩|蒙层/.test(x.name)&&visible(x)&&!x.clip)){
  if(l.width>=width*.9||immutable(l)||byId.get(l.versionId)?.qualityRule)continue;
  const frames=images.filter(t=>visible(t)&&/框/.test(t.name)&&dist(t,l)<3&&within(l,t)&&t.width<l.width*1.35&&t.height<l.height*1.35);
  if(frames.length!==1)continue;
  const frame=frames[0],shape=/圆角/.test(frame.name)?'rounded':/圆框|圆形/.test(frame.name)?'ellipse':/异形/.test(frame.name)?'contour':null;
  if(!shape)continue;
  const content=images.find(t=>t.z<l.z&&visible(t)&&dist(t,l)<4&&t.width>l.width*.85&&t.width<l.width*1.5&&!/框|遮罩/.test(t.name));
  if(!content||frame.z<l.z){issue(l,'mask','核对遮罩、主体及边框顺序');continue;}
  const image=raster(await get(l));
  const contour=shape==='contour'&&matches(content,l,.5)?samplePng(await get(content),image.width,image.height):undefined;
  if(shape==='contour'&&!contour){issue(l,'mask','异形轮廓与实例范围需对齐');continue;}
  if(replace(l,shapeMask(image,shape,contour),'mask-'+shape))change(l,'mask','按「'+frame.name+'」独立裁切，保留边框与锁头');
 }

 if(mask){
  const front=texts.filter(l=>visible(l)&&l.z>mask.z);
  for(const l of texts.filter(l=>visible(l)&&l.z<mask.z)){
   const top=front.find(t=>overlap(l,t));
   if(!top)continue;
   const owner=images.some(t=>t.z>mask.z&&t.z<top.z&&visible(t)&&within(top,t)&&within(l,t)&&t.width>width*.25);
   if(owner||/^\d/.test(l.content))continue;
   if(immutable(l)||!l.groupId||!variableText(l)||!/^第.+关$/.test(l.content)&&!/(关卡|关名|关数|关号)/.test(l.purpose??'')){issue(l,'overlap','核对底字与「'+top.content+'」的遮挡');continue;}
   l.visible=l.effectiveVisible=false;
   change(l,'overlap','仅在弹窗副本隐藏与「'+top.content+'」重叠的背景文字');
  }
 }
 await inspectLabels({layout,texts,images,reference,change,issue,immutable,input,protectedPage});
 const groups=repeatedGroups(list,layout,source,images,issue);
 // 同名头像在清单没有相应重复实例时，按确切素材和格位提示，避免按外观自动换人。
 for(const o of list?.observations??[]){
  const name=o.row?.name;
  if(!name||!/头像|肖像|武器|长枪/.test(name)||/底|框|兵力头像/.test(name)||!o.referenceBBox)continue;
  const slots=[o.referenceBBox,...o.repeatBoxes??[]].map(b=>coordinates(layout,source,b));
  const bound=images.filter(l=>role(l)===name&&visible(l));
  for(const l of bound)if(!slots.some(b=>dist(l,b)<Math.max(5,Math.min(l.width,l.height)*.45))&&bound.length>slots.length)
   issue(l,'identity',o.componentId+' · 该格超出清单记录的复用位置，核对人物或道具变体');
  for(const b of slots)if(!images.some(l=>dist(l,b)<Math.max(4,b.width*.25)&&!/框|底|光|遮罩/.test(l.name)))
   issue({...b,name,id:o.componentId},'instance','此位置未找到清单实例，核对是否人工删除');
 }
 const semantic=images.filter(l=>visible(l)&&/头像|肖像|长枪|武器|宝箱|宝库图标|手势|未解锁/.test(l.name)&&!/(兵力头像|框|底|光|槽|遮罩|锁头|挂锁)/.test(l.name)&&(!mask||l.z>mask.z));
 const whole=semantic.length&&await reference();
 if(whole)for(const l of semantic){
  const sample=appearance(whole,width,height,l);
  if(!sample)continue;
  const icon=samplePng(await get(l),16,16);
  const expected=appearance(icon,16,16,{x:0,y:0,width:16,height:16});
  if(difference(sample,expected)>60&&!/手势|碎片|星芒|将$/.test(l.name)&&l.width>45)issue(l,'identity','采用图局部与素材特征有差异，核对身份、变体及遮挡');
 }
 for(const l of images.filter(l=>/禁用|置灰|未解锁|选中|手势/.test(l.name)&&visible(l))){
  if(/选中.*(光圈|光效|外框)/.test(l.name)&&!images.some(t=>t!==l&&visible(t)&&dist(t,l)<Math.max(5,l.width*.20)&&t.width<l.width*1.6&&t.width>l.width*.42))
   issue(l,'state','选中效果未匹配邻近主体，请核对目标和中心位置');
  if(l.opacity===0||l.presentation?.opacity===0)issue(l,'state','可见状态的透明度为零，请核对状态绑定');
  if(l.interactable===true&&/禁用|置灰|未解锁/.test(l.name))issue(l,'state','禁用外观仍可交互');
  else if(whole&&/手势|未解锁/.test(l.name)&&!l.presentation){
   const local=appearance(whole,width,height,l);
   if(!local||/遮罩|挂锁/.test(l.name))continue;
   const icon=samplePng(await get(l),16,16),values=appearance(icon,16,16,{x:0,y:0,width:16,height:16});
   if(Math.abs(values.reduce((s,v,i)=>s+v-local[i],0)/values.length)>38)issue(l,'state','核对亮度、禁用状态与遮罩');
  }
 }
 // 只校正已核实到唯一文字层的原值。推断、动态样例和用户改写均保持原样。
 for(const c of corrections){
  if(c.basis!=='source'||c.route!=='layers'||c.resolution||!['number','config','time'].includes(c.kind)||
     !c.actual||typeof c.expected!=='string'||!c.expected||c.expected.length>120||/[\r\n]/.test(c.expected))continue;
  const matches=texts.filter(t=>t.content===c.actual||t.content.includes(c.target)&&t.content.endsWith(c.actual));
  if(matches.length!==1||immutable(matches[0]))continue;
  const t=matches[0],prefix=t.content.slice(0,-c.actual.length);
  if(/[\d.,:]$/.test(prefix)&&c.kind!=='config'||t.content===prefix+c.expected)continue;
  t.content=prefix+c.expected;
  change(t,'config','依据已确认的修正项更新独立文字 · '+c.target);
 }
 const config=corrections.filter(c=>['config','number','progress'].includes(c.kind)).map(c=>{
  const found=c.kind==='progress'?probes.filter(p=>Number.isFinite(p.value)&&Math.abs(p.value-c.progress)<.001):
   texts.filter(l=>String(c.expected??'')&&l.content.includes(String(c.expected)));
  return {id:c.id,target:c.target,expected:c.expected,matches:found.map(x=>x.id),status:c.resolution?'已记录':found.length===1?'值匹配 · 待核实位置':'保留配置依据'};
 });
 for(const change of changes){
  const layer=layers.find(l=>l.id===change.id);
  const check=probes.find(p=>p.id===change.id);
  const verified=change.kind==='fill'?check?.target&&matches(layer,check.target,.01)&&matches(layer.clip,check.samples[1],.01)
   :change.kind==='sector'?layer.progress?.sector&&check?.value===layer.progress.value&&check.direction===layer.progress.direction&&
    Math.abs(check.samples[1].sweep)===360*layer.progress.value&&layer.progress.fullFrame.width>0&&layer.progress.fullFrame.height>0
   :change.kind==='mask'?byId.get(layer.versionId)?.qualityRule?.startsWith('mask-')
   :change.kind==='overlap'?!visible(layer):layer.type==='text'&&!!layer.content;
  if(!verified)throw Error('修正结果未通过本地复核 · '+change.name);
  change.verified=true;
 }
 // 组合检查完成后再派生图层。各实例独立补偿，不改变其他实例与原图坐标系。
 if(trimEdges&&(!protectedPage||edgeOnly)){
  for(const l of images){
   const asset=byId.get(l.versionId);
   const refined=asset.edgeCrop?.refined&&(trimming!==trimMode.connected||asset.edgeCrop.mode===trimming);
   if(protectedLayer(input,l,asset,trimClipped)||asset.qualityRule&&(!trimClipped||asset.qualityRule!=='edge-trim'||refined)||l.qualityBinding||!trimClipped&&(l.clip||l.progress)||
      l.imageFit==='cover'||l.sourceImage||/遮罩|蒙层|九宫格/.test(l.name)||l.width<=0||l.height<=0)continue;
   const row=list?.rows?.find(r=>l.restorationMember?.id&&r.id===l.restorationMember.id)??list?.rows?.find(r=>r.name===role(l));
   const member=l.restorationMember?.id??row?.id;
   const observation=member&&(list?.observations?.find(o=>o.componentId===member)??list?.seriesReview?.find(o=>o.componentId===member));
   const definition=trimming===trimMode.connected?edgeDefinition({...l.componentDefinition,...observation?.definition,...row,
    ...(l.edgeIncludes?{includes:l.edgeIncludes}:{}),
    name:[...new Set([role(l),row?.name,l.componentDefinition?.name].filter(Boolean))].join(' ')},observation):
    {...row,name:l.name+' '+(row?.name??'')};
   const mode=edgePolicy(definition,trimming);
   const key=asset.sha256+':'+mode;
   if(!edgeCache.has(key)){
    const original=await get(l),crop=trimLayerPng(original,mode);
    if(crop?.png&&trimClipped)crop.pixelCheck=verifyCrop(original,crop);
    edgeCache.set(key,crop);
   }
   const crop=edgeCache.get(key);
   if(!crop)continue;
   if(crop.empty){issue(l,'trim','整张素材完全透明，保留原件核对');continue;}
   const {edgeCrop, png,width:w,height:h}=crop;
   const {left,top,sourceWidth,sourceHeight,noise}=edgeCrop;
   const placement={...l},before=rect(l),sx=l.width/sourceWidth,sy=l.height/sourceHeight;
   if(w*sx<1||h*sy<1){issue(l,'trim','裁边后小于一个设计像素，保留原件核对');continue;}
   const dx=left*sx,dy=top*sy;
   const clip=l.clip;
   if(clip&&![clip.x,clip.y,clip.width,clip.height].every(Number.isFinite))continue;
   const prior=asset.qualityRule==='edge-trim'&&asset.edgeCrop;
   const footprint=prior?{...prior,left:prior.left+left,top:prior.top+top,noise:prior.noise||noise}:edgeCrop;
   if(!replace(l,png,'edge-trim',{edgeCrop:trimClipped?{...footprint,refined:true,...(trimming===trimMode.connected?{mode:trimming}:{})}:footprint}))continue;
   if(l.progress){
    const frame=l.progress.fullFrame??{x:0,y:0,width:before.width,height:before.height};
    l.progress={...l.progress,fullFrame:{...frame,x:frame.x-dx,y:frame.y-dy}};
   }
   if(clip){
    const x=Math.max(0,Math.min(w*sx,clip.x-dx)),y=Math.max(0,Math.min(h*sy,clip.y-dy));
    l.clip={...clip,x,y,width:Math.max(0,Math.min(w*sx,clip.x+clip.width-dx)-x),
     height:Math.max(0,Math.min(h*sy,clip.y+clip.height-dy)-y)};
   }
   const angle=(l.rotation??0)*Math.PI/180,cs=Math.round(Math.cos(angle)),sn=Math.round(Math.sin(angle));
   const cx=(before.width-w*sx)/2,cy=(before.height-h*sy)/2;
   const ox=cx+cs*(dx-cx)-sn*(dy-cy),oy=cy+sn*(dx-cx)+cs*(dy-cy);
   Object.assign(l,{x:l.x+ox,y:l.y+oy,width:w*sx,height:h*sy});
   if(trimming===trimMode.connected){
    l.trimFrame=croppedFrame(placement,l.width,l.height,dx,dy);
    if(!matches(anchorLayer(placement),anchorLayer(l),1e-6))throw Error('裁边前后锚点范围不一致 · '+l.name);
   }
   verifyPlacement(placement,l,crop);
   changes.push({id:l.id,name:l.name,kind:'trim',...(crop.pixelCheck?{pixelCheck:crop.pixelCheck}:{}),reason:(noise?'清理远端噪点并裁边':'裁去全透明外边')+
    ' · '+sourceWidth+' × '+sourceHeight+' → '+w+' × '+h+' · 保持主体位置和大小',before,box:rect(l),verified:true});
  }
 }
 // 装饰底板只裁去设计画面外的出血，原始像素、锚点和画内区域保持不变。
 if(trimEdges&&trimClipped&&(!protectedPage||edgeOnly))for(const l of images){
  if(protectedLayer(input,l,byId.get(l.versionId))||l.clip||l.progress||l.controlId||l.interactable||l.rotation||
     !/底板|装饰条|横栏|花边|装饰框/.test(l.name)||/按钮|返回|导航栏/.test(l.name))continue;
  const x=Math.max(0,-l.x),y=Math.max(0,-l.y);
  const w=Math.min(width-l.x,l.width)-x,h=Math.min(height-l.y,l.height)-y;
  if(!(w>=1&&h>=1)||w===l.width&&h===l.height)continue;
  l.clip={x,y,width:w,height:h};
  changes.push({id:l.id,name:l.name,kind:'bounds',box:rect(l),verified:true,reason:'按设计边界裁切装饰出血，画内区域不变'});
 }
 for(const i of issues.filter(x=>x.kind==='identity')){
  const target=images.find(l=>l.id===i.id);
  if(!target||immutable(target)||target.progress||target.clip)continue;
  const kind=family(target);
  if(!kind)continue;
  i.choices=images.filter(l=>eligibleVariant(target,l,kind)&&!byId.get(l.versionId)?.protected)
   .map(l=>({id:l.id,name:l.name,versionId:l.versionId,sha256:byId.get(l.versionId).sha256}));
 }
 if(trimClipped)for(const probe of probes){
  if(!probe.samples)continue;
  const layer=images.find(l=>l.id===probe.id);
  probe.samples=progressSamples(layer,layer.progress);
  if(!layer.progress.fullFrame)continue;
  probe.fullFrame={...layer.progress.fullFrame};
  if(radialDirection(probe.direction))continue;
  const actual=layer.clip??{x:0,y:0,width:layer.width,height:layer.height};
  if(!matches(actual,probe.samples[1],.01)){
   probe.actual=rect(actual);
   issue(layer,'fill','实际裁切范围与原满幅的进度不符，保留当前效果核对');
  }
 }
 const used=new Set(images.map(l=>l.versionId));
 snapshot.assets=assets.filter(a=>used.has(a.versionId));
 return {snapshot,generated,changes,issues,refs,probes,summary:{groups,config,instances:images.length,labels:texts.length,configuration:texts.filter(variableText).length,corrections:corrections.length}};
}

function family(l){
 return /头像|肖像/.test(l.name)?'portrait':/长枪|武器/.test(l.name)?'weapon':/宝箱|宝库图标/.test(l.name)?'chest':null;
}
function eligibleVariant(target,l,kind){
 return visible(l)&&family(l)===kind&&l.versionId!==target.versionId&&!l.progress&&!l.clip&&!/底|框|角标|光|遮罩|星芒/.test(l.name)&&
  Math.abs((target.width/target.height)/(l.width/l.height)-1)<.22;
}
// 仅接受用户在已核对的同页变体候选中明确指定的确切素材版本。
export function bindVariant(snapshot,issue,choice){
 const {layers}=snapshot.layout;
 const target=layers.find(l=>l.id===issue.id);
 const source=layers.find(l=>l.id===choice.id&&l.versionId===choice.versionId);
 const asset=snapshot.assets.find(a=>a.versionId===source?.versionId&&a.sha256===choice.sha256);
 if(!target||!source||!asset||!issue.choices?.some(c=>c.id===choice.id&&c.sha256===choice.sha256&&c.versionId===choice.versionId)||
  !eligibleVariant(target,source,family(target))||protectedLayer(snapshot,target,snapshot.assets.find(a=>a.versionId===target.versionId)))return;
 const original=target.versionId;
 target.versionId=source.versionId;
 target.componentId=source.componentId;
 target.qualityBinding={original,versionId:source.versionId,sha256:asset.sha256};
 return {id:target.id,name:target.name,kind:'identity',reason:'本实例改用「'+source.name+'」 · '+source.versionId.slice(0,8),verified:true,box:rect(target)};
}

export function inspectReuse(rows){
 const shared=new Map();
 for(const row of rows)for(const ref of row.refs??[]){
  if(!shared.has(ref.sha256))shared.set(ref.sha256,[]);
  shared.get(ref.sha256).push({row,ref});
 }
 for(const group of shared.values()){
  const identities=new Set(group.map(x=>x.ref.name).filter(n=>/头像|武器|长枪|肖像/.test(n)&&!/[框底]/.test(n)));
  if(identities.size<2||group.every(({ref})=>/长枪$/.test(ref.name)))continue;
  for(const {row,ref} of group)if(identities.has(ref.name))
   row.issues.push({...ref,kind:'identity',reason:'同件多种身份 · '+[...identities].slice(0,4).join('、')});
 }
 return shared;
}

// 从同列/同行格子的已见标签推断位置，再在采用图上核对，保留空格和条件状态。
async function inspectLabels({layout,texts,images,reference,change,issue,immutable,input,protectedPage}){
 const {width,height}=layout;
 const frames=images.filter(l=>visible(l)&&/物品框|物品方框|装备框|格子|物品格|卡槽/.test(l.name)&&l.width>36&&l.width<width*.4);
 const repeated=texts.filter(l=>visible(l)&&l.content&&l.content.length<=8&&!/^\d+$/.test(l.content)&&l.width<width*.15);
 const groups=new Map();
 for(const t of repeated){
  const frame=frames.find(f=>within(t,f,6));
  if(!frame)continue;
  const key=t.content+'|'+role(frame).replace(/^.+色/,'');
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push({t,frame});
 }
 for(const group of groups.values()){
  if(group.length<2)continue;
  const [{t,frame}]=group;
  const offsets=({t,frame:f})=>[t.x-f.x-f.width/2,t.y-f.y-f.height/2];
  const [dx,dy]=offsets(group[0]);
  if(group.some(p=>Math.abs(offsets(p)[0]-dx)>5||Math.abs(offsets(p)[1]-dy)>5))continue;
  for(const f of frames.filter(f=>role(f).replace(/^.+色/,'')===role(frame).replace(/^.+色/,'')&&!group.some(p=>p.frame===f))){
   if(!images.some(l=>l.z>f.z&&visible(l)&&dist(l,f)<f.width*.15&&!/框|蒙层|遮罩|底/.test(l.name)))continue;
   const label={...t,x:f.x+f.width/2+dx,y:f.y+f.height/2+dy,id:stableId('label',f.id,t.content),z:layout.layers.length};
   if(texts.some(o=>overlap(label,o)))continue;
   const pixels=await reference();
   if(!pixels){issue(f,'label','缺少整图字形依据，请核对「'+t.content+'」');continue;}
   const scores=group.slice(0,5).map(p=>glyphMatch(pixels,width,height,p.t,label)).sort((a,b)=>b-a);
   if(scores[0]<.37)continue;
   if(protectedPage||input.automaticLayout||immutable(f)||t.groupId||scores[1]<.60||scores[0]<.65){
    issue(f,'label','疑似缺少「'+t.content+'」，核对条件显示及删除记录');continue;
   }
   layout.layers.push(label);texts.push(label);
   change(label,'label','采用图与两处重复字形匹配，补齐独立文字「'+t.content+'」');
  }
 }
}
