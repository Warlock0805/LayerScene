import {encodeRgbaPng,pngSize,samplePng} from './png.js';

// sRGB 与 OKLab 之间的变换。用 OKLCH 的色相分区，按明度映射渐变。
const linear=Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4);
function lab(r,g,b){
 r=linear[r];g=linear[g];b=linear[b];
 const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b);
 const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b);
 const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
 const L=.2104542553*l+.793617785*m-.0040720468*s;
 const a=1.9779984951*l-2.428592205*m+.4505937099*s;
 const c=.0259040371*l+.7827717662*m-.808675766*s;
 return {L,a,b:c,C:Math.hypot(a,c),h:(Math.atan2(c,a)*180/Math.PI+360)%360};
}
function rgb(L,a,b){
 const l=(L+.3963377774*a+.2158037573*b)**3;
 const m=(L-.1055613458*a-.0638541728*b)**3;
 const s=(L-.0894841775*a-1.291485548*b)**3;
 return [4.0767416621*l-3.3077115913*m+.2309699292*s,
  -1.2684380046*l+2.6097574011*m-.3413193965*s,
  -.0041960863*l-.7034186147*m+1.707614701*s];
}
function tint(light,map){
 const {mid,tintColor:target}=map;
 const L=light<mid?target.L*light/mid:target.L+(light-mid)*(1-target.L)/(1-mid);
 let lo=0,hi=1,scale=1,channels;
 // 色域边界只压缩色度，保留明暗关系。
 for(let n=0;n<10;n++){
  const candidate=rgb(L,target.a*scale,target.b*scale);
  if(candidate.every(c=>c>=-1e-6&&c<=1.000001)){
   channels=candidate;lo=scale;if(scale===1)break;
  }else{hi=scale;map.compressed=true;}
  scale=(lo+hi)/2;
 }
 return (channels??rgb(L,0,0)).map(c=>Math.round(255*(c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055)));
}
function distance(a,b){
 const angle=Math.abs(a-b);return Math.min(angle,360-angle);
}
function color(value){
 if(typeof value!=='string'||!/^#[\da-f]{6}$/i.test(value))throw new Error('请提供 sRGB 色域内的 #RRGGBB 颜色。');
 return lab(...Buffer.from(value.slice(1),'hex'));
}
export function recolorPng(bytes,item,{maskOnly=false}={}){
 const {width,height}=pngSize(bytes);
 const editing=item.regions!==undefined&&item.algorithmVersion!=='recolor-v1';
 if(item.algorithmVersion&&!['recolor-v1','recolor-v2'].includes(item.algorithmVersion))throw new Error('配方版本不兼容。');
 if(item.width!==undefined&&(item.width!==width||item.height!==height))throw new Error('色区蒙版尺寸与母版不符，请重建蒙版。');
 const regions=editing?item.regions:[{target:item.target??item.regions?.[0]?.target,sourceColor:item.sourceColor}];
 if(!Array.isArray(regions)||!regions.length||regions.length>16)throw new Error('请选择 1 至 16 个色区。');
 const maps=regions.map(({sourceColor,target},index)=>{
  try{
   const tintColor=color(target);
   if(tintColor.L<.02||tintColor.L>.98)throw new Error('目标明度接近色域边界，渐变会有偏差，请调整中间色。');
   const source=sourceColor?color(sourceColor):null;
   if(source&&source.C<.035)throw new Error('原色缺少可辨识的色相，请重新取色。');
   return {sourceColor:sourceColor?.toUpperCase()??null,target:target.toUpperCase(),tintColor,
    hue:source?.h,lights:new Uint32Array(4096),count:0};
  }catch(error){throw new Error('色区 '+(index+1)+' · '+error.message);}
 });
 if(bytes[24]===16)throw new Error('16 位通道无法无损保留，请核对母版位深。');
 for(let offset=8;offset<bytes.length;offset+=bytes.readUInt32BE(offset)+12){
  const type=bytes.toString('ascii',offset+4,offset+8);
  if(type==='iCCP'||type==='cICP')throw new Error('母版使用附加色域配置，请先核对 sRGB 版本。');
 }
 const pixels=samplePng(bytes,width,height),weights=Buffer.alloc(pixels.length);
 const protect=item.protect??[];
 if(!Array.isArray(protect)||protect.length>100)throw new Error('请核对保护区。');
 const rectangles=protect.map(({x,y,width:w,height:h})=>{
  if(![x,y,w,h].every(Number.isInteger)||Math.min(x,y)<0||Math.min(w,h)<1||x+w>width||y+h>height)
   throw new Error('保护区超出母版原尺寸。');
  for(let row=y;row<y+h;row++)for(let col=x;col<x+w;col++)weights[(row*width+col)*4+1]=255;
  return {x,y,width:w,height:h};
 });
 const bins=new Float64Array(36);
 for(let i=0;i<pixels.length;i+=4){
  if(weights[i+1]||pixels[i+3]!==255)continue;
  const {C,h}=lab(pixels[i],pixels[i+1],pixels[i+2]);
  if(C<.035)continue;
  const x=(i/4%width+.5)/width,y=(Math.floor(i/4/width)+.5)/height;
  bins[Math.floor(h/10)%36]+=x*(1-x)*y*(1-y);
 }
 if(!bins.some(n=>n>0))throw new Error('缺少正常配色依据，请核对母版。');
 for(const [index,map] of maps.entries()){
  if(map.hue===undefined){
   map.hue=bins.indexOf(Math.max(...bins))*10+5;
   const share=bins.reduce((sum,n,i)=>sum+(distance(i*10+5,map.hue)<=25?n:0),0)/bins.reduce((s,n)=>s+n);
   if(share<.53)throw new Error('色区 '+(index+1)+' 主色分区不明确，请指定参与改色的原色。');
  }
 }
 // R 为混合权重，G 为保护标记，B 为从 1 开始的色区序号。旧版单区蒙版的 B 保持 0。
 for(let i=0;i<pixels.length;i+=4){
  weights[i+3]=255;
  if(weights[i+1]||pixels[i+3]!==255)continue;
  const {C,h}=lab(pixels[i],pixels[i+1],pixels[i+2]);
  if(C<.035)continue;
  let best=Infinity;
  for(let j=0;j<maps.length;j++){
   const d=distance(h,maps[j].hue);
   if(d<=25&&d<best){weights[i]=255;weights[i+2]=editing?j+1:0;best=d;}
  }
 }
 const strokes=editing?applyStrokes(weights,pixels,width,height,maps.length,item.strokes??[]):[];
 for(let i=0;i<pixels.length;i+=4){
  if(weights[i+1])weights[i]=weights[i+2]=0;
  if(!weights[i])continue;
  const map=maps[editing?weights[i+2]-1:0];
  map.lights[Math.round(lab(pixels[i],pixels[i+1],pixels[i+2]).L*4095)]++;map.count++;
 }
 if(maskOnly)return weights;
 const definitions=maps.map((map,i)=>{
  if(!map.count)throw new Error('色区 '+(i+1)+' · 原色与分区不符或区域已清空，请重新取色或用画笔补选。');
  let sum=0;
  map.mid=map.lights.findIndex(n=>(sum+=n)*2>=map.count)/4095;
  return {maskId:editing?'region-'+(i+1):'body',target:map.target,hue:map.hue,mid:map.mid,
   ...(editing?{sourceColor:map.sourceColor}:{})};
 });
 for(let i=0;i<pixels.length;i+=4){
  if(!weights[i])continue;
  const map=maps[editing?weights[i+2]-1:0],{L}=lab(pixels[i],pixels[i+1],pixels[i+2]);
  const rgb=tint(L,map);
  for(let k=0;k<3;k++)pixels[i+k]=Math.round(pixels[i+k]+(rgb[k]-pixels[i+k])*weights[i]/255);
 }
 const warnings=maps.flatMap((map,i)=>map.compressed?['色区 '+(i+1)+' 的部分明暗超出 sRGB 色域，已压缩色度。可降低饱和度重试。']:[]);
 return {warnings,png:encodeRgbaPng(width,height,pixels),mask:encodeRgbaPng(width,height,weights),
  recipe:{algorithmVersion:editing?'recolor-v2':'recolor-v1',colorSpace:'OKLCH',gamut:'sRGB',width,height,protect:rectangles,
   ...(editing?{strokes}:{sourceColor:maps[0].sourceColor}),regions:definitions}};
}

function applyStrokes(mask,pixels,width,height,count,strokes){
 if(!Array.isArray(strokes)||strokes.length>2000)throw new Error('画笔记录过多，请精简笔触。');
 let work=0;
 return strokes.map(({mode,radius,softness,region,points})=>{
  if(!['paint','erase','protect','unlock'].includes(mode)||!Number.isInteger(radius)||radius<1||radius>256||
   !Number.isFinite(softness)||softness<0||softness>1||!Number.isInteger(region)||region<0||region>=count||
   !Array.isArray(points)||!points.length)throw new Error('请核对画笔和色区参数。');
  work+=points.length*(2*radius+1)**2;
  if(work>50000000)throw new Error('画笔覆盖范围过大，请减少笔触或缩小半径。');
  for(const point of points){
   if(!Array.isArray(point)||point.length!==2||!point.every(Number.isInteger))throw new Error('画笔坐标无效。');
   const [x,y]=point;
   if(x<0||y<0||x>=width||y>=height)throw new Error('色区 '+(region+1)+' 画笔超出母版原尺寸。');
   for(let row=Math.max(0,y-radius);row<=Math.min(height-1,y+radius);row++)
    for(let col=Math.max(0,x-radius);col<=Math.min(width-1,x+radius);col++){
     const i=(row*width+col)*4,d=Math.hypot(row-y,col-x);
     if(d>=radius||pixels[i+3]!==255)continue;
     if(mode==='protect'||mode==='unlock'){mask[i+1]=mode==='protect'?255:0;continue;}
     const weight=softness?Math.round(255*Math.min(1,(1-d/radius)/softness)):255;
     if(mode==='erase'){
      if(mask[i+2]===region+1){mask[i]=Math.min(mask[i],255-weight);if(!mask[i])mask[i+2]=0;}
     }else if(weight){
      mask[i]=mask[i+2]===region+1?Math.max(mask[i],weight):weight;
      mask[i+2]=region+1;
     }
    }
  }
  return {mode,radius,softness,region,points};
 });
}
