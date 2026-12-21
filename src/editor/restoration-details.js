import {applyProgress} from './progress-fill.js';
import {instanceState} from './instance-presentation.js';
const width=b=>b[2]-b[0],height=b=>b[3]-b[1];
const center=b=>(b[0]+b[2])/2;
const mid=b=>(b[1]+b[3])/2;
const inside=(b,s)=>b[0]>=0&&b[1]>=0&&b[2]<=s.width&&b[3]<=s.height;
const near=(a,b)=>Math.abs(center(a)-center(b))<Math.max(width(a),width(b))*.45&&
 Math.abs(mid(a)-mid(b))<Math.max(height(a),height(b))*.45;
const at=(x,y,w,h)=>[x,y,x+w,y+h].map(Math.round);

// 小标记只复用原图能匹配的实例，不能根据按钮数推断提醒状态。
function matchMarks(box,{width:W,height:H},rgba){
 const w=width(box),h=height(box);
 if(!rgba||Math.min(w,h)<10||w*h>W*H*.04)return [];
 const samples=[];
 for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++){
  if(i*i+j*j>17)continue;
  const offset=(Math.round(w*(.5+i*.1))+Math.round(h*(.5+j*.1))*W)*4;
  const p=(box[1]*W+box[0])*4+offset;
  samples.push([offset,rgba[p],rgba[p+1],rgba[p+2]]);
 }
 const mean=samples.reduce((s,p)=>s+p[1]+p[2]+p[3],0)/(3*samples.length);
 if(samples.reduce((s,[,r,g,b])=>s+Math.abs((r+g+b)/3-mean),0)<samples.length*20)return [];
 const limit=3*samples.length*29;
 const hits=[];
 const step=Math.max(1,Math.floor(Math.min(w,h)/14),Math.ceil(Math.sqrt(W*H/600000)));
 for(let y=0;y<=H-h;y+=step)for(let x=0;x<=W-w;x+=step){
  let delta=0;
  const start=(y*W+x)*4;
  for(let k=0;k<samples.length;k++){
   const a=samples[k],p=start+a[0];
   delta+=Math.abs(rgba[p]-a[1])+Math.abs(rgba[p+1]-a[2])+Math.abs(rgba[p+2]-a[3]);
   if(delta>=limit)break;
  }
  if(delta<limit&&hits.length<5000)hits.push({box:at(x,y,w,h),delta:delta/(samples.length*3)});
 }
 const found=[];
 for(const hit of hits.sort((a,b)=>a.delta-b.delta)){
  if(near(hit.box,box)||found.some(other=>near(other,hit.box)))continue;
  // 在粗略命中附近逐像素对齐，消除采样步长造成的偏移。
  const [left,top]=hit.box,stepSize=Math.max(1,Math.floor(Math.max(w,h)/40));
  let aligned=hit.box,best=Infinity;
  const radius=Math.min(4,step);
  for(let y=Math.max(0,top-radius);y<=Math.min(top+radius,H-h);y++)
   for(let x=Math.max(0,left-radius);x<=Math.min(left+radius,W-w);x++){
    let distance=0;
    for(let j=0;j<h&&distance<best;j+=stepSize)for(let i=0;i<w;i+=stepSize){
     const a=((box[1]+j)*W+box[0]+i)*4,b=((y+j)*W+x+i)*4;
     for(let k=0;k<3;k++)distance+=Math.abs(rgba[a+k]-rgba[b+k]);
    }
    if(distance<best){aligned=at(x,y,w,h);best=distance;}
   }
  found.push(aligned);
  if(found.length===100)break;
 }
 return found;
}

const shared=/通用|共用|共享|复用|shared/i;
export const sharedBase=row=>shared.test(row.name+row.description)&&/底|衬|base|track/.test(row.name+row.englishName);
const mark=/角标|红点|加号|badge|plus/i;
const within=(x,y,b)=>x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3];

function bases(item,items,source,marks){
 const b=item.referenceBBox,w=width(b),h=height(b),x=center(b),y=mid(b);
 const bases=[];
 if(w>h*2){
  // 资源栏的右端由对应加号定位，左端跟随同一行的资源图标。
  for(const end of marks){
   if(Math.abs(mid(end)-y)>h*.5||Math.abs(end[2]-b[2])<w*.6)continue;
   const icons=items.filter(i=>!mark.test(i.row.name)&&!shared.test(i.row.description)&&
    Math.abs(mid(i.referenceBBox)-y)<h*.5&&width(i.referenceBBox)<h*1.8&&
    end[2]-center(i.referenceBBox)>w*.55&&end[2]-center(i.referenceBBox)<w*1.25);
   if(icons.length===1){
    const start=icons[0].referenceBBox[0]+Math.round(h*.1);
    if(start<end[0])bases.push([start,b[1],end[2],b[3]]);
   }
  }
 }else{
  const anchors=items.filter(i=>i!==item&&width(i.referenceBBox)>=w*.62&&width(i.referenceBBox)<=w*1.55&&
    height(i.referenceBBox)>=h*.75&&height(i.referenceBBox)<h*1.8&&!/角标|底板|底座|圆底/.test(i.row.name));
  const anchor=anchors.find(i=>within(x,y,i.referenceBBox));
  if(!anchor)return [];
  const a=anchor.referenceBBox;
  const suffix=anchor.row.name.match(/入口$|导航$|按钮$|图标$/)?.[0];
  const vertical=/侧栏|侧边|竖排|左右两列/.test(item.row.name+item.row.description);
  for(const other of anchors){
   const target=other.referenceBBox;
   if(other===anchor||suffix&&!other.row.name.endsWith(suffix))continue;
   const column=Math.min(Math.abs(center(target)-x),Math.abs(source.width-center(target)-x))<w*.65;
   const row=Math.abs(mid(target)-mid(a))<h*.55;
   if(vertical?!column:!row)continue;
   const scale=Math.min(1.45,Math.max(.85,height(target)/height(a)));
   bases.push(at(center(target)+(x-center(a))-w*scale/2,target[1]+(b[1]-a[1])*scale,w*scale,h*scale));
  }
 }
 return bases.filter(other=>inside(other,source));
}

const legacyFillName=row=>/进度填充|血量|血条填充|经验填充|(?:^|-)fill$/.test(row.name+' '+row.englishName);
// 早期内沿记录只适用于按满条规格制作、已审核的素材。
export const reviewedLocal=(local,id,listSha256)=>local?.review?.verdict==='adopt'&&local.review.pngSha256===local.sha256&&
 local.review.artifactId===local.artifactId&&local.review.componentId===id&&local.review.listSha256===listSha256;
export const legacyFull=item=>item.fillBounds&&!item.fill&&!item.question&&item.qualified&&/100%|满条/.test(item.row.description);
export function legacySegment(item){
 return !item.fill&&!legacyFull(item)&&(!!item.fillBounds||legacyFillName(item.row));
}

// 仅解释历史裁切稿的人工偏移，生成新稿时使用实际观察。
export function fullBar(item,items){
 if(!legacyFillName(item.row))return;
 const b=item.referenceBBox;
 const track=items.filter(i=>/槽|track|进度底/.test(i.row.name+' '+i.row.englishName))
  .map(i=>i.referenceBBox).filter(a=>a[0]<=b[0]&&a[1]<=b[1]&&a[2]>=b[2]&&a[3]>=b[3]&&height(a)<=height(b)*2.5)
  .sort((a,b)=>width(a)-width(b))[0];
 if(!track)return;
 const inset=Math.min(b[0]-track[0],track[2]-b[2]);
 return [track[0]+inset,b[1],track[2]-inset,b[3]];
}

export function componentPlacements(selected,source,rgba){
 const items=selected.filter(i=>i.referenceBBox),result=new Map(),plus=[];
 for(const item of items){
  const {row,repeatBoxes,fillBounds}=item;
  const boxes=repeatBoxes??(mark.test(row.name+' '+row.englishName)?matchMarks(item.referenceBBox,source,rgba):[]);
  if(/加号|plus/i.test(row.name+' '+row.englishName))plus.push(item.referenceBBox,...boxes);
  result.set(row.id,{boxes,full:legacyFull(item)?fillBounds:undefined});
 }
 for(const item of items){
  const {row}=item;
  if(item.repeatBoxes===undefined&&sharedBase(row))
   result.get(row.id).boxes=bases(item,items,source,plus);
 }
 // 已单列为独立组件的实例沿用它自己的素材。
 for(const item of items){
  if(item.repeatBoxes!==undefined)continue;
  const entry=result.get(item.row.id);
  entry.boxes=entry.boxes.filter(b=>!items.some(other=>other!==item&&
    (other.row.name===item.row.name||mark.test(item.row.name)&&mark.test(other.row.name))&&near(other.referenceBBox,b)));
 }
 return result;
}

// 原图框按观察顺序编号。层序只影响显示顺序，实例身份和共用的素材版本保持稳定。
export function appendInstances(ordered,base,item,{boxes,full},place,makeId){
 for(let index=0;index<=boxes.length;index++){
  const detail=item.instanceDetails?.[index],z=detail?.z??item.z;
  const referenceBBox=index?boxes[index-1]:base.canvasPlacement.referenceBBox;
  const layer={...base,...(index?{...place(referenceBBox),id:makeId(index),name:base.name+' · '+(index+1)}:{}),
   ...instanceState(detail),canvasPlacement:{...base.canvasPlacement,referenceBBox},
   restorationMember:{...base.restorationMember,...(index?{instance:index}:{}),
    ...(detail?.placementId?{placementId:detail.placementId}:{}),
    ...(detail?.owner?{owner:detail.owner,ownerInstance:detail.ownerInstance??0}:{})}};
  if(!index&&full){
   const visible=base;
   Object.assign(layer,place(full));
   const x=Math.max(0,Math.min(layer.width-1,visible.x-layer.x)),y=Math.max(0,Math.min(layer.height-1,visible.y-layer.y));
   layer.clip={x,y,width:Math.min(layer.width-x,visible.width),height:Math.min(layer.height-y,visible.height)};
  }
  applyProgress(layer,item,index);
  ordered.push({z,layer});
 }
}

const hex=rgb=>'#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
const light=([r,g,b])=>.3*r+.6*g+.1*b;

export const goldTitle=text=>/标题|牌匾|横匾/.test(text.purpose??'')&&/金色|金字/.test(text.style?.appearance??'')&&/^[\p{Script=Han}]+$/u.test(text.content);

// 历史清单的文字只有位置或外观描述。对比字面和底色取样，显式样式（含关闭的效果）优先。
export function sourceTextStyle(text,source,rgba){
 const {style,referenceBBox:b}=text;
 if(!rgba||!b||!text.content)return text;
 const title=goldTitle(text);
 const bands=[[],[]],values=[],step=Math.max(1,Math.ceil(Math.sqrt(width(b)*height(b)/16000)));
 for(let y=b[1];y<b[3];y+=step)for(let x=b[0];x<b[2];x+=step){
  const p=4*(y*source.width+x);
  if(rgba[p+3]<128)continue;
  const rgb=[rgba[p],rgba[p+1],rgba[p+2]];
  values.push(rgb);
  if(title){
   // 在字面上、下端取样，避开匾额边沿和中部高光过渡。
   const fraction=(y-b[1])/height(b);
   if(fraction>=.1&&fraction<.35)bands[0].push(rgb);
   if(fraction>=.72&&fraction<.91)bands[1].push(rgb);
  }
 }
 if(values.length<12)return text;
 values.sort((a,b)=>light(a)-light(b));
 const q=f=>values[Math.floor(f*values.length)];
 if(light(q(.95))-light(q(.05))<50)return text;
 const dark=light(q(.5))>170&&light(q(.05))<100;
 const fill=q(dark ? .05 : .935),edge=q(dark ? .94 : .08);
 const appearance=style?.appearance??'';
 const strong=/描边|粗体|投影/.test(appearance)||!dark&&light(edge)<62&&light(q(.6))>85;
 const shade=hex(edge.map(v=>Math.min(v,65)));
 const size=Math.min(height(b)*.8,width(b)/Math.max(1,[...text.content].reduce((s,c)=>s+(/[\x00-\x7f]/.test(c) ? .56 : 1),0)));
 const inferred={color:hex(fill),fontWeight:strong?700:400,textAlign:'center',fontSize:Math.max(1,Math.round(size))};
 if(title&&!dark&&bands.every(band=>band.length>=6)){
  const [top,bottom]=bands.map(band=>band.sort((a,b)=>light(a)-light(b))[Math.floor(band.length*.93)]);
  if(light(top)-light(bottom)>20&&bottom[0]>bottom[2]+50&&bottom[1]>100){
   inferred.fontFamily='KaiTi';
   inferred.fontSize=Math.max(1,Math.floor(Math.min(height(b)*.94,width(b)/[...text.content].length)));
   inferred.lineHeight=1.08;
   if(style.color===undefined)inferred.gradient={angle:180,startColor:hex(top),endColor:hex(bottom)};
  }
 }
 if(strong||!dark&&light(edge)<40){
  inferred.stroke={width:Math.min(20,Math.max(1,Math.round(size*(strong&&!inferred.fontFamily ? .18 : .10)))),color:shade};
  inferred.shadow={offsetX:0,offsetY:Math.min(100,Math.max(1,Math.round(size*.08))),blur:Math.min(100,Math.max(1,Math.round(size*.1))),color:shade};
 }
 const estimatedStyle=Object.keys(inferred).filter(key=>style?.[key]===undefined);
 return {...text,estimatedStyle,style:{...inferred,...style}};
}
