import {samplePng} from './png.js';
import {visualCanvasFit} from './page-state.js';
import {sharedBase} from './restoration-details.js';

const cx=a=>a.x+a.width/2,cy=a=>a.y+a.height/2;
const round=n=>Math.round(n*100)/100;
const bar=/底部导航栏|底栏/;
const ring=/选中.*(?:光圈|光环|发光)/;
const roundBase=row=>/圆底|圆形底座/.test(row.name)&&sharedBase(row);
export const needsArtworkFit=({row})=>roundBase(row)||bar.test(row.name);

// 普通素材只需宽高。实体栏与光圈需要额外读取透明度。
export function artworkMetrics(row,{width,height,bytes}){
 return {ratio:width/height,bytes:bar.test(row.name)||ring.test(row.name)?bytes:undefined};
}

function center(layer,x,y,w,h){
 const width=Math.round(w),height=Math.round(h);
 Object.assign(layer,{x:round(x-width/2),y:round(y-height/2),width,height});
}

// 画布边缘对齐实体底栏。保留浮雕顶部、透明留边和原 PNG，超出部分由画布裁切。
function fitBar(layer,bytes,canvas){
 const w=1024,h=192,pixels=samplePng(bytes,w,h);
 let top=h,left=w,right=0;
 const counts=[];
 for(let y=0;y<h;y++){
  let count=0;
  for(let x=0;x<w;x++)if(pixels[4*(y*w+x)+3]>=160){
   count++;
   if(y>h*.4&&y<h*.8){left=Math.min(left,x);right=Math.max(right,x+1);}
  }
  if(count>w*.05)top=Math.min(top,y);
  counts.push(count);
 }
 const bottom=counts.findLastIndex(count=>count>=(right-left)*.99)+1;
 if(bottom-top<h*.8||right-left<w*.9)return;
 const width=Math.ceil(canvas.width*w/(right-left)),height=Math.ceil(layer.height*h/(bottom-top));
 Object.assign(layer,{width,height,x:Math.round(-width*left/w),y:canvas.height-Math.floor(height*bottom/h)});
}

// 光圈 PNG 的拖尾和外晕不对称，按高不透明度的环带定位，不按整个文件居中。
function fitRing(layer,bytes,base){
 const size=160,pixels=samplePng(bytes,size,size);
 let l=size,t=size,r=0,b=0;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(pixels[4*(y*size+x)+3]>=235){
  l=Math.min(l,x);r=Math.max(r,x+1);t=Math.min(t,y);b=Math.max(b,y+1);
 }
 if(r-l<size*.3||b-t<size*.3||pixels[4*(Math.floor((t+b)/2)*size+Math.floor((l+r)/2))+3]>90)return;
 const width=Math.round(base.width*1.06*size/(r-l)),height=Math.round(base.height*1.06*size/(b-t));
 Object.assign(layer,{width,height,x:round(cx(base)-(l+r)*width/(2*size)),y:round(cy(base)-(t+b)*height/(2*size))});
}

// 早期观察把入口整块记作一个框。仅在描述明确拆出共用圆底且位置唯一时，
// 用圆底限定图标尺寸，并让图标下方的文字跨在圆底下沿。
export function fitArtwork(ordered,selected,source,canvas,assets){
 const items=new Map(selected.map(item=>[item.row.id,item]));
 const layers=ordered.map(o=>o.layer).filter(layer=>{
  const item=items.get(layer.restorationMember?.id);
  return item&&!item.instanceDetails&&item.repeatBoxes===undefined&&!layer.clip&&!layer.rotation;
 });
 const icons=[],rings=[],bases=[];
 for(const layer of layers){
  const {row}=items.get(layer.restorationMember.id),{bytes,ratio}=assets.get(layer.versionId)??{};
  if(roundBase(row))bases.push(layer);
  if(ratio&&/入口$|导航$|按钮$/.test(row.name))icons.push({layer,row,ratio});
  if(!bytes)continue;
  if(ring.test(row.name))rings.push({layer,bytes});
  const box=layer.canvasPlacement?.referenceBBox;
  if(bar.test(row.name)&&box&&box[0]===0&&box[2]===source.width&&box[3]===source.height&&
   visualCanvasFit(canvas,source).mode!=='contain')fitBar(layer,bytes,canvas);
 }
 const originals=new Map(bases.filter(base=>!base.restorationMember.instance)
  .map(base=>[base.restorationMember.id,{...base}]));
 for(const base of bases){
  const {row}=items.get(base.restorationMember.id);
  const original=originals.get(row.id);
  if(!original)continue;
  const near=layer=>Math.abs(cx(layer)-cx(base))<base.width*.35&&Math.abs(cy(layer)-cy(base))<base.height*.4;
  const matches=icons.filter(icon=>icon.row.description?.split(/不包含|排除|不含/).slice(1).some(part=>part.includes(row.name))&&near(icon.layer)&&
   icon.layer.height>=base.height&&icon.layer.height<base.height*1.7);
  if(matches.length!==1)continue;
  const {layer,ratio}=matches[0],nav=/底部|横排/.test(row.name);
  const glows=rings.filter(ring=>near(ring.layer));
  const selectedNav=nav&&glows.length===1;
  const diameter=selectedNav?Math.max(base.width,base.height):Math.min(original.width,original.height);
  const x=cx(base),y=selectedNav?layer.y+layer.height*.47:nav?cy(original):cy(base);
  center(base,x,y,diameter,diameter);
  const height=diameter*(selectedNav?1.16:nav?1.12:1.1);
  const wideLabel=/[“「][\p{Script=Han}]{3,}[”」]/u.test(matches[0].row.description);
  const maxWidth=nav ? .86 : wideLabel ? 1.06 : .78;
  const width=Math.min(maxWidth*diameter,Math.max(diameter*.72,ratio*height));
  center(layer,x,y+(selectedNav ? .03 : .16)*diameter,width,height);
  if(glows.length===1)fitRing(glows[0].layer,glows[0].bytes,base);
 }
}
