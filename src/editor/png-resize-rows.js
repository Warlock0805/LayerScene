import {visitPngRows} from './png-alpha-bounds.js';
import {rgbaReader} from './png-region-rows.js';

// 缩小按源像素覆盖面积加权，放大在相邻像素中心之间插值。
function weights(length,count,step){
 const start=(length-step*count)/2;
 return Array.from({length:count},(_,i)=>{
  const left=start+i*step;
  if(step<=1){
   const center=Math.max(0,Math.min(length-1,left+step/2-.5)),index=Math.floor(center);
   return center===index?[[index,1]]:[[index,1-(center-index)],[index+1,center-index]];
  }
  const result=[],right=left+step;
  for(let j=Math.max(0,Math.floor(left));j<Math.min(length,right);j++)
   result.push([j,(Math.min(right,j+1)-Math.max(left,j))/step]);
  return result;
 });
}

export function resizePngRows(format,width,height,cover){
 const read=rgbaReader(format,255),rgba=[0,0,0,0],pixels=Buffer.alloc(format.width*format.height*4);
 visitPngRows(format,(row,count,left,y,step)=>{
  for(let i=0;i<count;i++){
   read(row,i,rgba);
   const offset=4*(y*format.width+left+i*step);
   for(let j=0;j<4;j++)pixels[offset+j]=Math.round(rgba[j]);
  }
 });
 const sx=format.width/width,sy=format.height/height,uniform=Math.min(sx,sy);
 const xs=weights(format.width,width,cover?uniform:sx),ys=weights(format.height,height,cover?uniform:sy);
 const stride=width*4+1,output=Buffer.alloc(height*stride);
 const row=new Float64Array(width*4),sum=new Float64Array(width*4);
 let cached=-1;
 for(let y=0;y<height;y++){
  sum.fill(0);
  for(const [sourceY,wy] of ys[y]){
   if(cached!==sourceY){
    row.fill(0);
    for(let x=0;x<width;x++){
     const dest=x*4;
     for(const [sourceX,wx] of xs[x]){
      const pos=(sourceY*format.width+sourceX)*4;
      // 先预乘透明度，防止透明边缘的隐藏颜色混入主体。
      const alpha=pixels[pos+3]*wx;
      for(let c=0;c<3;c++)row[dest+c]+=pixels[pos+c]*alpha;
      row[dest+3]+=alpha;
     }
    }
    cached=sourceY;
   }
   for(let i=0;i<sum.length;i++)sum[i]+=row[i]*wy;
  }
  for(let i=0;i<sum.length;i+=4){
   const pos=y*stride+1+i,alpha=sum[i+3];
   output[pos+3]=Math.round(alpha);
   if(output[pos+3])for(let c=0;c<3;c++)output[pos+c]=Math.round(sum[i+c]/alpha);
  }
 }
 return output;
}
