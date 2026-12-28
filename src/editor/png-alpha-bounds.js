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
 const faint=cleanNoise===true?[new Uint32Array(width),new Uint32Array(height)]:null;
 const threshold=depth===16?257:1;
 visitPngRows(format,(row,w,x,y,dx)=>{
  let peak=axes[1][y];
  for(let i=0;i<w;i++,x+=dx){
   const a=color===6&&depth===8?row[i*4+3]:alpha(row,i);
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
