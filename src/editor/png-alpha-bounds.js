function paeth(left,up,corner){
 const estimate=left+up-corner;
 const a=Math.abs(estimate-left),b=Math.abs(estimate-up),c=Math.abs(estimate-corner);
 return a<=b&&a<=c?left:b<=c?up:corner;
}

export function pngAlphaBounds({width,height,depth,color,channels,transparency,raw,passes}){
 if(!transparency&&color!==4&&color!==6)return [0,0,width,height];
 const sample=(row,index)=>{
  if(depth===16)return row.readUInt16BE(index*2);
  if(depth===8)return row[index];
  const bit=index*depth;
  return (row[bit>>3]>>(8-depth-(bit&7)))&((1<<depth)-1);
 };
 const transparent=color===0?[transparency.readUInt16BE(0)]:
  color===2?[transparency.readUInt16BE(0),transparency.readUInt16BE(2),transparency.readUInt16BE(4)]:null;
 const pixelVisible=(row,x)=>{
  const index=x*channels;
  if(color===4||color===6)return sample(row,index+channels-1)>0;
  if(color===3)return (transparency[sample(row,index)]??255)>0;
  return transparent.some((value,channel)=>sample(row,index+channel)!==value);
 };
 let offset=0,left=width,top=height,right=0,bottom=0;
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
   let first=0,last=w-1;
   while(first<w&&!pixelVisible(current,first))first++;
   if(first<w){
    while(last>first&&!pixelVisible(current,last))last--;
    left=Math.min(left,x+first*dx);
    right=Math.max(right,x+last*dx+1);
    top=Math.min(top,y+row*dy);
    bottom=Math.max(bottom,y+row*dy+1);
   }
   [previous,current]=[current,previous];
  }
 }
 return right?[left,top,right,bottom]:null;
}
