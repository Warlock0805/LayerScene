import {createHash,randomUUID} from 'node:crypto';
import {ProjectError} from './project-service.js';

const sides=['left','right'];
const lifetime=4*60*60*1000;
const imageLimit=64*1024*1024;
const totalLimit=256*1024*1024;
const groupLimit=12;
const imageTypes=new Set(['image/png','image/jpeg','image/webp']);
const availability=node=>node&&(node.preview?.url||node.preview?.layoutUrl);

export function createImageVersionComparisons({readNodes,openBrowser}){
 const groups=new Map();
 let totalBytes=0;

 function remove(id){
  for(const side of sides)totalBytes-=groups.get(id).images[side]?.bytes.length??0;
  groups.delete(id);
 }

 function prune(){
  const now=Date.now();
  for(const [id,group] of groups)if(now-group.touched>=lifetime)remove(id);
  while(groups.size>groupLimit||totalBytes>totalLimit)remove(groups.keys().next().value);
 }

 function current(id){
  prune();
  const group=groups.get(id);
  if(!group)throw new ProjectError('这组对比已过期，请返回画布重新选图。',404);
  group.touched=Date.now();
  groups.delete(id);
  groups.set(id,group);
  return group;
 }

 function details(group,{capture=false}={}){
  const {id,projectId,pageId,nodes,images}=group;
  const entries=sides.map((side,index)=>{
   const {id:nodeId,versionId,name,preview}=nodes[index];
   const {width,height}=preview;
   return [side,{nodeId,versionId,name,width,height,
    ...(capture?{preview}:{}),
    ...(images[side]?{url:'/api/image-version-comparisons/'+id+'/'+side}:{}),
   }];
  });
  return {id,projectId,pageId,...Object.fromEntries(entries)};
 }

 function create(projectId,pageId,input){
  const {left,right}=input??{};
  if(typeof left!=='string'||typeof right!=='string'||left===right)throw new ProjectError('请选择同一界面的两个图版节点。');
  return readNodes(projectId,pageId,[left,right]).then(nodes=>{
   if(!nodes.every(availability))throw new ProjectError('选中的图版已更新，请返回画布重新选图。',409);
   const id=randomUUID();
   const group={id,projectId,pageId,nodes,images:{},touched:Date.now()};
   groups.set(id,group);
   prune();
   return details(group,{capture:true});
  });
 }

 async function capture(id,side,request){
  const initial=current(id);
  if(initial.images[side])return details(initial)[side];
  const mime=request.headers['content-type'];
  if(!imageTypes.has(mime))throw new ProjectError('无法读取所选图版的图片格式。',415);
  const chunks=[];
  let size=0;
  for await(const chunk of request){
   size+=chunk.length;
   if(size>imageLimit)throw new ProjectError('这张图版超过对比图片大小上限。',413);
   chunks.push(chunk);
  }
  if(!size)throw new ProjectError('这张图版缺少图片内容。');
  const group=current(id);
  if(group.images[side])return details(group)[side];
  const bytes=Buffer.concat(chunks);
  const {preview}=group.nodes[sides.indexOf(side)];
  if(preview.url&&preview.sha256&&createHash('sha256').update(bytes).digest('hex')!==preview.sha256)
   throw new ProjectError('图版图片已变化，请重新选图。',409);
  group.images[side]={bytes,mime};
  totalBytes+=size;
  prune();
  return details(group)[side];
 }

 return {
  create,capture,
  read:id=>details(current(id)),
  image(id,side){
   const image=current(id).images[side];
   if(!image)throw new ProjectError('这侧图版图片暂不可读。',404);
   return image;
  },
  async open(id,origin){
   const group=current(id);
   const url=new URL('/',origin);
   url.search=new URLSearchParams({projectId:group.projectId,pageId:group.pageId,view:'versions',
    nodeId:group.nodes[0].id,comparison:id});
   try{await openBrowser(url.href);}
   catch{throw new ProjectError('独立浏览器未能打开，请复制对比地址并在本机浏览器打开。',503);}
   return {url:url.href};
  },
 };
}
