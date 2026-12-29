export const trimMode=Object.freeze({initial:'initial',projection:'projection',connected:'connected'});

function paeth(left,up,corner){
 const estimate=left+up-corner;
 const a=Math.abs(estimate-left),b=Math.abs(estimate-up),c=Math.abs(estimate-corner);
 return a<=b&&a<=c?left:b<=c?up:corner;
}

export function visitPngRows({width,height,depth,channels,raw,passes},visit){
 let offset=0;
 const pixelBytes=Math.ceil(channels*depth/8);
 for(const [x,y,dx,dy] of passes){
  const w=Math.max(0,Math.ceil((width-x)/dx)),h=Math.max(0,Math.ceil((height-y)/dy));
  if(!w||!h)continue;
  const stride=Math.ceil(w*channels*depth/8);
  let previous=Buffer.alloc(stride),current=Buffer.alloc(stride);
  for(let row=0;row<h;row++){
   const filter=raw[offset++];
   if(filter===0){
    raw.copy(current,0,offset,offset+stride);offset+=stride;
   }else for(let column=0;column<stride;column++){
    const a=column>=pixelBytes?current[column-pixelBytes]:0,b=previous[column],
     c=column>=pixelBytes?previous[column-pixelBytes]:0;
    const addition=filter===1?a:filter===2?b:filter===3?((a+b)>>1):filter===4?paeth(a,b,c):0;
    current[column]=raw[offset++]+addition;
   }
   visit(current,w,x,y+row*dy,dx);
   [previous,current]=[current,previous];
  }
 }
}

export function pngRowSample(depth,row,index){
 if(depth===16)return row.readUInt16BE(index*2);
 if(depth===8)return row[index];
 const bit=index*depth;
 return (row[bit>>3]>>(8-depth-(bit&7)))&((1<<depth)-1);
}

// 一次解码同时记录原轮廓和可靠主体。按行列投影，避免对高清原件反复解滤波。
export function pngAlphaBounds(format,cleanNoise=false){
 const {width,height,depth,color,channels,transparency}=format;
 if(!transparency&&color!==4&&color!==6)return {alphaBounds:[0,0,width,height]};
 const sample=(row,index)=>pngRowSample(depth,row,index);
 const transparent=color===0?[transparency.readUInt16BE(0)]:
  color===2?[transparency.readUInt16BE(0),transparency.readUInt16BE(2),transparency.readUInt16BE(4)]:null;
 const alpha=(row,i)=>{
  const index=i*channels;
  if(color===4||color===6)return sample(row,index+channels-1);
  if(color===3)return transparency[sample(row,index)]??255;
  return transparent.some((value,channel)=>sample(row,index+channel)!==value)?255:0;
 };
 const axes=[new Uint16Array(width),new Uint16Array(height)];
 const refine=cleanNoise==='refine'||cleanNoise==='soft';
 const alphaMap=refine?new Uint8Array(width*height):null;
 let quantized=color===6&&depth===8;
 const faint=cleanNoise===true?[new Uint32Array(width),new Uint32Array(height)]:null;
 const threshold=depth===16?257:1;
 visitPngRows(format,(row,w,x,y,dx)=>{
  let peak=axes[1][y];
  for(let i=0;i<w;i++,x+=dx){
   const a=color===6&&depth===8?row[i*4+3]:alpha(row,i);
   if(alphaMap){
    alphaMap[y*width+x]=Math.min(4,Math.ceil(a/threshold));
    if(quantized&&a===1)for(let k=i*4;k<i*4+3;k++)if(row[k]!==0&&row[k]!==255)quantized=false;
   }
   if(faint&&a>threshold&&a<4*threshold){faint[0][x]++;faint[1][y]++;}
   if(a>axes[0][x])axes[0][x]=a;
   if(a>peak)peak=a;
  }
  axes[1][y]=peak;
 });
 const bounds=min=>{
  const visible=v=>v>=min;
  return [axes[0].findIndex(visible),axes[1].findIndex(visible),
   axes[0].findLastIndex(visible)+1,axes[1].findLastIndex(visible)+1];
 };
 const outer=bounds(1);
 if(!outer[2])return {alphaBounds:null};
 if(!cleanNoise||Math.max(width,height)<128||transparent)return {alphaBounds:outer};
 const core=bounds(depth===16?4*257:4);
 if(!core[2])return {alphaBounds:outer};
 if(cleanNoise==='legacy'){
  const alphaBounds=outer.map((v,i)=>Math.abs(core[i]-v)>Math.max(8,(outer[2+i%2]-outer[i%2])*.04)
   ?core[i]+(i<2?-3:3):v);
  return {alphaBounds};
 }
 if(refine){
  const scattered=depth===8&&Math.max(width,height)>=512&&hasScatteredNoise(alphaMap,width,height);
  if(!scattered&&cleanNoise==='soft')return {alphaBounds:outer};
  const contour=scattered?bounds(2):core;
  const kept=connectedEdges(alphaMap,width,height,outer,contour,scattered&&quantized);
  const margin=scattered?4:3;
  const alphaBounds=outer.map((v,i)=>{
   const edge=contour[i],pad=Math.max(margin,Math.abs(edge-kept[i]));
   return i<2?Math.max(v,edge-pad):Math.min(v,edge+pad);
  });
  return {alphaBounds,noise:alphaBounds.some((v,i)=>v!==outer[i])};
 }
 let noise=false;
 const alphaBounds=outer.map((v,i)=>{
  const axis=i%2,limit=Math.max(8,(outer[2+axis]-outer[axis])*.04);
  const dir=i<2?-1:1;
  let edge=core[i];
  // 与主体分离但成片的微弱阴影也要保留。跳过全图散布的最低一级量化噪声。
  for(let j=v;j!==edge;j-=dir){
   const k=j+(i<2?0:-1),counts=faint[axis];
   if(counts[k]>1||counts[k]&&counts[k-dir]){edge=j;break;}
  }
  // 只跨过完全透明的间隔清理远端散点，连续的低透明度尾迹完整保留。
  while(edge!==v&&axes[axis][edge+(i<2?-1:0)])edge+=dir;
  if(Math.abs(edge-v)<=limit)return v;
  noise=true;
  return core[i]+dir*Math.max(3,Math.abs(edge-core[i]));
 });
 return {alphaBounds,noise};
}

function hasScatteredNoise(map,width,height){
 let isolated=0;
 for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
  const i=y*width+x;
  if(map[i]===1&&!map[i-1]&&!map[i+1]&&!map[i-width]&&!map[i+width]&&++isolated>=24)return true;
 }
 return false;
}

// 仅对大面积散布、黑白反解后只剩 0/255 通道的最低一档透明度生效。
// 单独的斜线、连续薄阴影和有色线条仍是内容。贴着纹理边沿的短噪声按对应边长衡量。
function quantizedSpeckle(map,width,height,queue,left,top,right,bottom){
 const n=queue.length,dx=right-left,dy=bottom-top;
 if(!dx||!dy){
  const vertical=!dx;
  const boundary=vertical?left===0||left===width-1:top===0||top===height-1;
  if(n<12||boundary&&n<=(vertical?height:width)*.02)return true;
  if(n>=24)return false;
  const step=vertical?1:width,position=vertical?left:top,limit=vertical?width:height;
  const parallel=(i,offset)=>{
   if(position+offset<0||position+offset>=limit)return false;
   const a=map[i+offset*step];
   return a===1||a===255; // 255 标记已遍历的最低档量化像素。
  };
  if([-5,-4,-3,-2,2,3,4,5].some(offset=>queue.every(i=>parallel(i,offset))))return true;
  // 断续短栅格须在两侧连续两个间距重复，合起来覆盖整条线。
  return [2,4].every(gap=>{
   let minus=0,plus=0;
   for(const i of queue){
    const a=parallel(i,-gap),b=parallel(i,gap);
    if(!a&&!b)return false;
    if(a)minus++;
    if(b)plus++;
   }
   return Math.min(minus,plus)*2>=n;
  });
 }
 if(dx===dy&&n===dx+1&&n>=12){
  const start=map[top*width+left]?top:bottom;
  if(queue.every(i=>i%width-left===Math.abs(Math.floor(i/width)-start)))return false;
 }
 return n<24||n/((dx+1)*(dy+1))<.8&&Math.min(dx,dy)>1;
}

// 八邻域保留斜向尾迹和薄阴影。每个连通块只遍历一次，超出核验上限时保留全部弱透明区域。
function connectedEdges(map,width,height,outer,core,quantized){
 const kept=[...core],queue=[];
 for(let y=outer[1];y<outer[3];y++)for(let x=outer[0];x<outer[2];x++){
  if(y>=core[1]&&y<core[3]&&x===core[0]){x=core[2]-1;continue;}
  const i=y*width+x;
  if(!map[i]||map[i]===255)continue;
  queue.length=0;queue.push(i);
  let left=x,top=y,right=x,bottom=y,peak=map[i],connected=false;
  map[i]=255;
  for(let n=0;n<queue.length;n++){
   if(n>=524288)return outer;
   const k=queue[n],px=k%width,py=Math.floor(k/width);
   left=Math.min(left,px);top=Math.min(top,py);right=Math.max(right,px);bottom=Math.max(bottom,py);
   for(let v=Math.max(0,py-1);v<=Math.min(height-1,py+1);v++)
    for(let u=Math.max(0,px-1);u<=Math.min(width-1,px+1);u++){
     const j=v*width+u,a=map[j];
     if(!a||a===255)continue;
     if(quantized?a>1:v>=core[1]&&v<core[3]&&u>=core[0]&&u<core[2]){connected=true;continue;}
     peak=Math.max(peak,a);map[j]=255;queue.push(j);
    }
  }
  if(!connected){
   if(queue.length===1)continue;
   if(quantized&&peak===1&&quantizedSpeckle(map,width,height,queue,left,top,right,bottom))continue;
  }
  kept[0]=Math.min(kept[0],left);kept[1]=Math.min(kept[1],top);
  kept[2]=Math.max(kept[2],right+1);kept[3]=Math.max(kept[3],bottom+1);
 }
 return kept;
}

export function cropPngRows(format,[left,top,right,bottom]){
 const {channels,depth}=format,bits=channels*depth,pixelBytes=bits/8;
 const stride=Math.ceil((right-left)*bits/8)+1;
 const pixels=Buffer.alloc((bottom-top)*stride);
 visitPngRows(format,(row,count,x,y,step)=>{
  if(y<top||y>=bottom)return;
  const first=Math.max(0,Math.ceil((left-x)/step)),last=Math.min(count,Math.ceil((right-x)/step));
  if(first>=last)return;
  const offset=(y-top)*stride+1;
  if(step===1&&depth>=8){
   row.copy(pixels,offset+(x+first-left)*pixelBytes,first*pixelBytes,last*pixelBytes);
   return;
  }
  for(let pixel=first;pixel<last;pixel++){
   const destination=x+pixel*step-left;
   if(depth>=8){
    row.copy(pixels,offset+destination*pixelBytes,pixel*pixelBytes,(pixel+1)*pixelBytes);
   }else{
    const from=pixel*bits,to=destination*bits,mask=(1<<bits)-1;
    const sample=(row[from>>3]>>(8-bits-(from&7)))&mask;
    pixels[offset+(to>>3)]|=sample<<(8-bits-(to&7));
   }
  }
 });
 return pixels;
}
