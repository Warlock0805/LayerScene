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
   for(let column=0;column<stride;column++){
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

export function pngAlphaBounds(format,minAlpha=1){
 const {width,height,depth,color,channels,transparency}=format;
 if(!transparency&&color!==4&&color!==6)return [0,0,width,height];
 const sample=(row,index)=>pngRowSample(depth,row,index);
 const transparent=color===0?[transparency.readUInt16BE(0)]:
  color===2?[transparency.readUInt16BE(0),transparency.readUInt16BE(2),transparency.readUInt16BE(4)]:null;
 const pixelVisible=(row,x)=>{
  const index=x*channels;
  if(color===4||color===6)return sample(row,index+channels-1)>=(minAlpha===1?1:minAlpha*(depth===16?257:1));
  if(color===3)return (transparency[sample(row,index)]??255)>=minAlpha;
  return transparent.some((value,channel)=>sample(row,index+channel)!==value);
 };
 let left=width,top=height,right=0,bottom=0;
 visitPngRows(format,(current,w,x,y,dx)=>{
   let first=0,last=w-1;
   while(first<w&&!pixelVisible(current,first))first++;
   if(first<w){
    while(last>first&&!pixelVisible(current,last))last--;
    left=Math.min(left,x+first*dx);
    right=Math.max(right,x+last*dx+1);
    top=Math.min(top,y);
    bottom=Math.max(bottom,y+1);
   }
 });
 return right?[left,top,right,bottom]:null;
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
