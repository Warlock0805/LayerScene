import {samplePng} from './png.js';

// 以设计画幅像素中心取样。只检测边缘背景近似一致、与背景明显分离的轮廓。
function regions(reference,width,height){
 const rgba=samplePng(reference,width,height),colors=new Map();
 const border=[];
 for(let x=0;x<width;x++)border.push(x,(height-1)*width+x);
 for(let y=1;y<height-1;y++)border.push(y*width,y*width+width-1);
 for(const i of border){
  const color=rgba.readUInt32BE(i*4);
  colors.set(color,(colors.get(color)??0)+1);
 }
 const [color,count]=[...colors].sort((a,b)=>b[1]-a[1])[0];
 if(count<border.length*0.6)return [];
 const background=Buffer.alloc(4);background.writeUInt32BE(color);
 const mask=new Uint8Array(width*height);
 for(let i=0;i<mask.length;i++){
  for(let k=0;k<4;k++)if(Math.abs(rgba[i*4+k]-background[k])>32){mask[i]=1;break;}
 }
 const result=[],queue=new Uint32Array(mask.length);
 for(let i=0;i<mask.length;i++){
  if(mask[i]!==1)continue;
  let left=width,right=0,top=height,bottom=0,end=0;
  const add=j=>{if(mask[j]===1){mask[j]=2;queue[end++]=j;}};
  add(i);
  for(let at=0;at<end;at++){
   const j=queue[at],x=j%width,y=Math.floor(j/width);
   left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
   if(x)add(j-1);
   if(x<width-1)add(j+1);
   add(j-width);add(j+width);
  }
  if(end<12||left===0||top===0||right===width-1||bottom===height-1)continue;
  if(result.length>=512)return [];
  result.push({x:left,y:top,width:right-left+1,height:bottom-top+1,indices:queue.slice(0,end)});
 }
 return result;
}

export function matchLayerPositions(reference,layout,assets){
 const {width,height}=layout;
 if(width*height>8_000_000)return [];
 const targets=regions(reference,width,height);
 if(!targets.length)return [];
 const nearest=new Map();
 function offer(key,proposal){
  const prior=nearest.get(key);
  if(!prior||proposal.distance<prior.distance)nearest.set(key,proposal);
  else if(proposal.distance===prior.distance)nearest.set(key,{distance:prior.distance});
 }
 for(const layer of layout.layers){
  if(layer.type!=='image'||!layer.effectiveVisible||layer.effectiveLocked||layer.rotation||layer.clip||
    layer.sourceImage||layer.imageFit==='cover'||!Number.isInteger(layer.width)||!Number.isInteger(layer.height)||
    layer.width>width||layer.height>height||layer.width===width&&layer.height===height)continue;
  const asset=assets.find(a=>a.versionId===layer.versionId);
  const pixels=samplePng(Buffer.from(asset.png,'base64'),layer.width,layer.height);
  let left=layer.width,right=0,top=layer.height,bottom=0,area=0;
  for(let i=0;i<pixels.length/4;i++)if(pixels[4*i+3]>=128){
   const x=i%layer.width,y=Math.floor(i/layer.width);
   left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);area++;
  }
  if(!area||area===layer.width*layer.height)continue;
  for(const target of targets){
   if(target.width!==right-left+1||target.height!==bottom-top+1)continue;
   const x=target.x-left,y=target.y-top;
   let common=0;
   for(const i of target.indices){
    const local=(Math.floor(i/width)-y)*layer.width+i%width-x;
    if(pixels[4*local+3]>=128)common++;
   }
   const overlap=common/(area+target.indices.length-common);
   if(overlap<0.95)continue;
   const proposal={layer,target,x,y,overlap,distance:Math.hypot(x-layer.x,y-layer.y)};
   offer(layer,proposal);offer(target,proposal);
  }
 }
 // 重复轮廓只接受双方互为唯一最近项，避免把两层移到同一目标。
 return layout.layers.map(layer=>nearest.get(layer)).filter(match=>match?.target&&nearest.get(match.target)===match)
  .map(({layer,target,x,y,overlap})=>({instanceId:layer.id,versionId:layer.versionId,name:layer.name,
   before:{x:layer.x,y:layer.y},after:{x,y},overlap,
   referenceBounds:{x:target.x,y:target.y,width:target.width,height:target.height}}));
}
