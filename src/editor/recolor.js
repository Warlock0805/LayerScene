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
function tint(light,mid,target){
 const L=light<mid?target.L*light/mid:target.L+(light-mid)*(1-target.L)/(1-mid);
 let lo=0,hi=1,scale=1,channels;
 // 色域边界只压缩色度，保留明暗关系。
 for(let n=0;n<10;n++){
  const candidate=rgb(L,target.a*scale,target.b*scale);
  if(candidate.every(c=>c>=-1e-6&&c<=1.000001)){
   channels=candidate;lo=scale;if(scale===1)break;
  }else hi=scale;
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
export function recolorPng(bytes,item){
 const {width,height}=pngSize(bytes),target=color(item.target);
 if(target.L<.02||target.L>.98)throw new Error('目标明度接近色域边界，渐变会有偏差，请调整中间色。');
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
 const source=item.sourceColor?color(item.sourceColor):null;
 if(source&&source.C<.035)throw new Error('原色缺少可辨识的色相，请重新取色。');
 const hue=source?.h??bins.indexOf(Math.max(...bins))*10+5;
 const share=bins.reduce((sum,n,index)=>sum+(distance(index*10+5,hue)<=25?n:0),0)/bins.reduce((s,n)=>s+n);
 if(!item.sourceColor&&share<.53)throw new Error('主色分区不明确，请指定参与改色的原色。');
 const lights=new Uint32Array(4096);
 let count=0;
 for(let i=0;i<pixels.length;i+=4){
  const {L,C,h}=lab(pixels[i],pixels[i+1],pixels[i+2]);
  if(!weights[i+1]&&pixels[i+3]===255&&C>=.035&&distance(h,hue)<=25){
   weights[i]=255;lights[Math.round(L*4095)]++;count++;
  }
  weights[i+3]=255;
 }
 if(!count)throw new Error('原色与分区不符，请核对母版。');
 let sum=0;
 const mid=lights.findIndex(n=>(sum+=n)*2>=count)/4095;
 for(let i=0;i<pixels.length;i+=4){
  if(!weights[i])continue;
  const {L}=lab(pixels[i],pixels[i+1],pixels[i+2]);
  pixels.set(tint(L,mid,target),i);
 }
 return {png:encodeRgbaPng(width,height,pixels),mask:encodeRgbaPng(width,height,weights),
  recipe:{algorithmVersion:'recolor-v1',colorSpace:'OKLCH',gamut:'sRGB',width,height,protect:rectangles,
   sourceColor:item.sourceColor?.toUpperCase()??null,regions:[{maskId:'body',target:item.target.toUpperCase(),hue,mid}]}};
}
