import {ProjectError} from './project-service.js';
import {pngRowSample,visitPngRows} from './png-alpha-bounds.js';

export function rgbaReader({depth,color,channels,transparency,palette},max){
 const scale=max/((1<<depth)-1);
 const transparent=color===0||color===2?transparency:null;
 return (row,x,rgba)=>{
  const i=x*channels;
  const first=pngRowSample(depth,row,i);
  if(color===3){
   const p=first*3;
   if(p>=palette.length)throw new ProjectError('PNG 图片使用了无效的调色板索引。');
   rgba[0]=palette[p]*max/255;
   rgba[1]=palette[p+1]*max/255;
   rgba[2]=palette[p+2]*max/255;
   rgba[3]=(transparency?.[first]??255)*max/255;
   return;
  }
  if(color===0||color===4){
   rgba[0]=rgba[1]=rgba[2]=first*scale;
   rgba[3]=color===4?pngRowSample(depth,row,i+1)*scale:transparent?.readUInt16BE(0)===first?0:max;
   return;
  }
  const green=pngRowSample(depth,row,i+1),blue=pngRowSample(depth,row,i+2);
  rgba[0]=first*scale;
  rgba[1]=green*scale;
  rgba[2]=blue*scale;
  rgba[3]=color===6?pngRowSample(depth,row,i+3)*scale:
   transparent?.readUInt16BE(0)===first&&transparent.readUInt16BE(2)===green&&transparent.readUInt16BE(4)===blue?0:max;
 };
}

export function composePngRows(base,edit,regions){
 const depth=base.depth===16?16:8,bytes=depth/8,max=(1<<depth)-1,stride=base.width*4*bytes+1;
 const pixels=Buffer.alloc(stride*base.height);
 const rgba=[0,0,0,0];
 const offset=(x,y)=>y*stride+1+x*4*bytes;
 const write=(at)=>{
  for(let channel=0;channel<4;channel++)pixels.writeUIntBE(Math.round(rgba[channel]),at+channel*bytes,bytes);
 };
 const readBase=rgbaReader(base,max);
 visitPngRows(base,(row,count,left,y,step)=>{
  if(base.color===6&&base.depth===depth&&step===1){
   row.copy(pixels,offset(left,y));
   return;
  }
  for(let i=0;i<count;i++){
   readBase(row,i,rgba);
   write(offset(left+i*step,y));
  }
 });
 const readEdit=rgbaReader(edit,max);
 const ordered=regions.toSorted((a,b)=>a.x-b.x);
 visitPngRows(edit,(row,count,left,rowY,step)=>{
  let next=0;
  for(const {x,y,width,height} of ordered){
   if(rowY<y||rowY>=y+height)continue;
   const start=Math.max(next,Math.ceil((x-left)/step)),end=Math.min(count,Math.ceil((x+width-left)/step));
   // Rectangles are sorted left to right. Blend shared pixels once.
   next=Math.max(next,end);
   for(let i=start;i<end;i++){
    readEdit(row,i,rgba);
    if(rgba[3]===0)continue;
    const at=offset(left+i*step,rowY);
    if(rgba[3]<max){
     const remaining=pixels.readUIntBE(at+3*bytes,bytes)*(1-rgba[3]/max);
     const alpha=rgba[3]+remaining;
     for(let channel=0;channel<3;channel++)
      rgba[channel]=(rgba[channel]*rgba[3]+pixels.readUIntBE(at+channel*bytes,bytes)*remaining)/alpha;
     rgba[3]=alpha;
    }
    write(at);
   }
  }
 });
 return {depth,pixels};
}
