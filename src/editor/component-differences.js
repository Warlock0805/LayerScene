import {samplePng} from './png.js';
import {mappingForReview as mapping} from './page-state.js';
export {mapping};
export function mapBox(box,canvas,source,target){
 if(!box)return;
 if(source.width===target.width&&source.height===target.height)return [...box];
 const a=mapping(canvas,source),b=mapping(canvas,target);
 return b.toSource(box.map((v,i)=>i%2?a.y+v*a.height/source.height:a.x+v*a.width/source.width));
}
const area=([l,t,r,b])=>(r-l)*(b-t);
const touches=(a,b)=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];
function raster(bytes,canvas,map){
 const {x,y,width,height}=map,pixels=samplePng(bytes,width,height);
 if(width===canvas.width&&height===canvas.height)return pixels;
 const out=Buffer.alloc(canvas.width*canvas.height*4);
 for(let i=0;i<height;i++)pixels.copy(out,((i+y)*canvas.width+x)*4,i*width*4,(i+1)*width*4);
 return out;
}
function distance(a,i,b,j){
 const aa=a[i+3],ba=b[j+3];
 return Math.max(Math.abs(aa-ba),Math.abs(a[i]*aa-b[j]*ba)/255,
  Math.abs(a[i+1]*aa-b[j+1]*ba)/255,Math.abs(a[i+2]*aa-b[j+2]*ba)/255);
}
// 只接受有纹理、匹配唯一且误差足够小的变换。位移直接叠加到人工框。
function findTransform(a,b,box,{width,height},isChanged){
 const [l,t,r,d]=box,w=r-l,h=d-t;
 if(w<5||h<5||w*h>width*height*.38)return;
 const samples=[];
 for(let y=0;y<Math.min(h,13);y++)for(let x=0;x<Math.min(w,13);x++){
  const dx=Math.floor((x+.5)*w/Math.min(w,13)),dy=Math.floor((y+.5)*h/Math.min(h,13));
  samples.push([dx,dy,4*((t+dy)*width+l+dx)]);
 }
 const keys=new Set(samples.map(([, ,i])=>a.readUInt32LE(i)));
 const edge=(im,x,y,w,h)=>[[x-1,y],[x+w,y],[x,y-1],[x,y+h]].every(([u,v])=>
  u<0||u>=width||v<0||v>=height||distance(im,4*(y*width+x),im,4*(v*width+u))>25);
 if(keys.size<4&&!edge(a,l,t,w,h))return;
 const moves=[];
 function consider(x,y,rw,rh){
  if(x<0||y<0||x+rw>width||y+rh>height||rw<3||rh<3)return;
  if(x===l&&y===t&&rw===w&&rh===h)return;
  if(keys.size<4&&!edge(b,x,y,rw,rh))return;
  let sum=0;
  for(const [dx,dy,i] of samples){
   const j=4*((y+Math.floor((dy+.5)*rh/h))*width+x+Math.floor((dx+.5)*rw/w));
   sum+=distance(a,i,b,j);
   if(sum>samples.length*10)return;
  }
  moves.push({score:sum/samples.length,box:[x,y,x+rw,y+rh]});
 }
 const radius=Math.min(64,Math.max(24,Math.round(Math.max(w,h)*.65)));
 for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
  const x=l+dx,y=t+dy;
  if(x<0||y<0||x+w>width||y+h>height||!isChanged(x,y,w,h))continue;
  consider(x,y,w,h);
 }
 for(let pct=50;pct<=180;pct+=2){
  const rw=Math.round(w*pct/100),rh=Math.round(h*pct/100);
  consider(l,t,rw,rh);consider(Math.round(l+(w-rw)/2),Math.round(t+(h-rh)/2),rw,rh);
 }
 moves.sort((u,v)=>u.score-v.score);
 const best=moves[0];
 if(!best)return;
 if(moves.some(m=>m.score<best.score+3&&m.box.some((v,i)=>Math.abs(v-best.box[i])>2)))return null;
 return best.box;
}

export function compareComponents({canvas,source,target,from,to,items,regions=[]}){
 const src=mapping(canvas,source),dst=mapping(canvas,target);
 const areas=regions.map(({x,y,width,height})=>src.toDesign([x,y,x+width,y+height]));
 return compareRasters(canvas,raster(from,canvas,src),raster(to,canvas,dst),items,areas);
}

export function compareRasters(canvas,a,b,items,areas=[]){
 const {width,height}=canvas,N=width*height,changed=new Uint8Array(N);
 const bounds=items.filter(it=>it.box).sort((u,v)=>area(u.box)-area(v.box));
 const mask=new Uint8Array(N);
 for(let i=0;i<N;i++)if(distance(a,i*4,b,i*4)>18)mask[i]=1;
 const stride=width+1,counts=new Uint32Array(stride*(height+1));
 const count=(l,t,w,h)=>counts[(t+h)*stride+l+w]-counts[t*stride+l+w]-counts[(t+h)*stride+l]+counts[t*stride+l];
 let total=0;
 for(let y=0;y<height;y++){
  let row=0;
  for(let x=0;x<width;x++){
   const i=y*width+x;
   if(mask[i]&&(mask[i-width]||mask[i+width]||x&&mask[i-1]||x<width-1&&mask[i+1])){changed[i]=1;total++;row++;}
   counts[(y+1)*stride+x+1]=counts[y*stride+x+1]+row;
  }
 }
 const occupied=new Uint8Array(N);
 const mark=([l,t,r,d])=>{for(let y=t;y<d;y++)occupied.fill(1,y*width+l,y*width+r);};
 for(const it of bounds){
  const box=it.box,[l,t,r,d]=box,w=r-l,h=d-t,all=count(l,t,w,h);
  it.inRegion=areas.some(rect=>touches(rect,box));
  if(!all){
   it.kind='same';
   // 纯色组件向外放大时，原框内部可能完全不变。
   if(r<width&&d<height&&count(r,t,1,h)>.8*h&&count(l,d,w,1)>.8*w){
    const expanded=findTransform(a,b,box,canvas,count);
    if(expanded&&expanded[2]-expanded[0]>w&&expanded[3]-expanded[1]>h){
     it.kind='resize';it.nextBox=expanded;mark(expanded);
    }
   }
   continue;
  }
  // 局部重绘选区外的实质差异与任务记录冲突，不能自动覆盖。
  if(areas.length&&!it.inRegion&&all>Math.max(1,area(box)*.002)){
   it.kind='review';if(area(box)<N*.55)mark(box);continue;
  }
  let unique=0;
  for(let y=t;y<d;y++)for(let i=y*width+l;i<y*width+r;i++)if(changed[i]&&!occupied[i])unique++;
  if(unique<=Math.max(1,area(box)*.002,all*.015)){it.kind='same';continue;}
  const next=findTransform(a,b,box,canvas,count);
  if(next){
   it.nextBox=next;
   it.kind=next[2]-next[0]===w&&next[3]-next[1]===h?'move':'resize';
   mark(next);
  }else{
   const ambiguous=next===null||bounds.some(other=>other!==it&&touches(other.box,box)&&area(other.box)<=area(box)*1.5&&
    area(other.box)>=area(box)*.65&&count(Math.max(l,other.box[0]),Math.max(t,other.box[1]),
     Math.min(r,other.box[2])-Math.max(l,other.box[0]),Math.min(d,other.box[3])-Math.max(t,other.box[1]))>all*.45);
   const colors=new Set();
   for(let y=t;y<d;y+=Math.max(1,Math.floor(h/10)))for(let x=l;x<r;x+=Math.max(1,Math.floor(w/10)))colors.add(b.readUInt32LE((y*width+x)*4));
   const cleared=colors.size===1&&all>area(box)*.7&&l>0&&t>0&&r<width&&d<height&&
    [[l-1,t],[r,t],[l,t-1],[l,d]].every(([x,y])=>colors.has(b.readUInt32LE(4*(y*width+x))));
   if(ambiguous){
    for(const other of bounds)if(other!==it&&area(other.box)>=area(box)*.65&&area(other.box)<=area(box)*1.5&&touches(other.box,box))
     other.uncertain=true;
   }
   it.kind=ambiguous?'review':cleared?'removed':unique/area(box)>.07&&area(box)<N*.55?'appearance':'review';
  }
  if(area(box)<N*.55)mark(box);
 }
 // 未被小组件解释的差异连通域交给用户核对，背景不能吞掉新增组件。
 for(const it of bounds)if(it.uncertain){it.kind='review';delete it.nextBox;}
 const clusters=[],queue=new Uint32Array(total);
 for(let i=0;i<N;i++){
  if(!changed[i]||occupied[i])continue;
  const x=i%width,y=Math.floor(i/width);
  let l=x,r=x,t=y,d=y;
  let length=1;queue[0]=i;occupied[i]=1;
  for(let j=0;j<length;j++){
   const k=queue[j],u=k%width,v=Math.floor(k/width);
   l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);d=Math.max(d,v);
   for(const n of [k-width,k+width,u?k-1:-1,u<width-1?k+1:-1])if(changed[n]&&!occupied[n]){occupied[n]=1;queue[length++]=n;}
  }
  if(length>=12&&r-l>=2&&d-t>=2)clusters.push([l,t,r+1,d+1]);
 }
 return {changed:total,areas,clusters:clusters.sort((a,b)=>area(b)-area(a)).slice(0,20)};
}
