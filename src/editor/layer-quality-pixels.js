import {encodeRgbaPng,pngSize,samplePng} from './png.js';

// 保留原始像素和端点的横向位置，只在高清满条上裁取可用区域。
export function raster(bytes){
 const {width,height}=pngSize(bytes);
 if(width*height>16000000)throw Error('素材过大，请单独复核');
 return {width,height,data:samplePng(bytes,width,height)};
}
function rounded(data,w,h,r){
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const dx=Math.max(0,r-x-.5,x+.5-w+r),dy=Math.max(0,r-y-.5,y+.5-h+r);
  const i=(y*w+x)*4+3;
  data[i]=Math.round(data[i]*Math.min(1,Math.max(0,r+.5-Math.hypot(dx,dy))));
 }
 return encodeRgbaPng(w,h,data);
}
export function shapeMask({width:w,height:h,data},shape,contour){
 const result=Buffer.from(data);
 if(shape==='rounded')return rounded(result,w,h,Math.round(Math.min(w,h)*.16));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4+3;
  const coverage=contour?contour[i]/255:Math.max(0,Math.min(1,.5+(1-Math.hypot((2*x+1)/w-1,(2*y+1)/h-1))*Math.min(w,h)/2));
  result[i]=Math.round(data[i]*coverage);
 }
 return encodeRgbaPng(w,h,result);
}
export function bodyBounds({data,width,height}){
 let x=width,y=height,right=0,bottom=0;
 for(let j=0;j<height;j++)for(let i=0;i<width;i++)if(data[(j*width+i)*4+3]>=128){
  x=Math.min(i,x);y=Math.min(j,y);right=Math.max(i+1,right);bottom=Math.max(j+1,bottom);
 }
 return right>x&&bottom>y?{x,y,width:right-x,height:bottom-y}:null;
}
export function nativeFill(image,body,target){
 const {data,width}=image;
 const scale=Math.min(body.width/target.width,body.height/target.height);
 const w=Math.round(target.width*scale),h=Math.round(target.height*scale);
 if(scale<1||w<8||h<4||w<body.width*.70||h<body.height*.70)return;
 const startX=body.x+Math.floor((body.width-w)/2),startY=body.y+Math.floor((body.height-h)/2);
 const result=Buffer.alloc(w*h*4);
 for(let y=0;y<h;y++){
  const start=((startY+y)*width+startX)*4;
  data.copy(result,y*w*4,start,start+w*4);
 }
 // 有孔洞或断开的亮段不属于可用的完整母版。
 for(let x=0;x<w;x++)if(result[(Math.floor(h/2)*w+x)*4+3]<100)return;
 return rounded(result,w,h,Math.min(w,h)/2);
}

// 只有参考整图中相同位置、相同字形的像素证据才能支持补齐重复标签。
export function glyphMatch(pixels,width,height,anchor,target){
 const rgb=parseInt(anchor.style?.color?.slice(1),16);
 if(!Number.isFinite(rgb))return 0;
 const ink=(x,y)=>{
  if(x<0||x>=width||y<0||y>=height)return false;
  const i=4*(y*width+x);
  return Math.abs(pixels[i]-(rgb>>16))+Math.abs(pixels[i+1]-((rgb>>8)&255))+Math.abs(pixels[i+2]-(rgb&255))<108;
 };
 const w=Math.round(anchor.width),h=Math.round(anchor.height);
 if(w*h>12000)return 0;
 const mask=[];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)mask.push(ink(Math.round(anchor.x)+x,Math.round(anchor.y)+y));
 const count=mask.filter(Boolean).length;
 if(count<18||count>w*h*.55)return 0;
 let best=0;
 for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){
  let same=0,total=count;
  for(let j=0;j<mask.length;j++)if(ink(Math.round(target.x)+j%w+dx,Math.round(target.y)+Math.floor(j/w)+dy)){
   total++;if(mask[j])same++;
  }
  best=Math.max(best,2*same/total);
 }
 return best;
}

export function appearance(pixels,width,height,layer){
 const result=[];
 for(let j=0;j<8;j++)for(let i=0;i<8;i++){
  const x=Math.floor(layer.x+layer.width*(.15+i*.1)),y=Math.floor(layer.y+layer.height*(.15+j*.1));
  if(x<0||x>=width||y<0||y>=height)return;
  const k=(y*width+x)*4;
  result.push(pixels[k],pixels[k+1],pixels[k+2]);
 }
 return result;
}
export function difference(a,b){
 if(!a||!b)return 0;
 const mean=v=>v.reduce((s,x)=>s+x,0)/v.length;
 const shift=mean(a)-mean(b);
 return a.reduce((s,x,i)=>s+Math.abs(x-b[i]-shift),0)/a.length;
}
