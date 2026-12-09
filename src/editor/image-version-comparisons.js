import {createHash,randomUUID} from 'node:crypto';
import {ProjectError} from './project-service.js';
import {validId} from './canvas-sources.js';

const sides=['left','right'];
const lifetime=4*60*60*1000;
const imageLimit=64*1024*1024;
const totalLimit=256*1024*1024;
const groupLimit=12;
const imageTypes=new Set(['image/png','image/jpeg','image/webp']);
const availability=node=>node&&(node.preview?.url||node.preview?.layoutUrl);

export function createImageVersionComparisons({service,layeredImageVersions,openBrowser}){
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

 async function create(projectId,pageId,input){
  const {left,right}=input??{};
  const chosen=[left,right];
  if(!chosen.every(side=>validId(side?.nodeId)&&validId(side.versionId))||left.nodeId===right.nodeId)
   throw new ProjectError('请选择同一界面的两个确切图版。');
  return service.candidateOperation(projectId,async()=>{
   const project=await service.readCanvasProject(projectId),page=service.pageFor(project,pageId);
   const graph=await layeredImageVersions.decorateCanvas(project,page);
   const nodes=await Promise.all(chosen.map(async ({nodeId,versionId},index)=>{
    const node=graph.nodes.find(candidate=>candidate.id===nodeId);
    const stale=()=>new ProjectError((index===0?'左侧':'右侧')+'所选保存版暂不可核对，请返回画布重新选图。',409);
    if(!availability(node))throw stale();
    const latest=node.versionId===versionId,{preview}=node;
    if(latest&&preview.url)return node;
    if(!latest&&node.kind!=='layered')throw stale();
    try{
     const snapshot=await layeredImageVersions.layers({projectId,pageId,nodeId,versionId});
     const {width,height}=snapshot.layout;
     return {...node,versionId,preview:{width,height,snapshot}};
    }catch(error){
     if(!latest)throw stale();
     const message=error instanceof ProjectError?error.message:'图版分层内容暂不可读。';
     return {...node,preview:{...preview,error:message}};
    }
   }));
   const id=randomUUID();
   const group={id,projectId,pageId,nodes,images:{},touched:Date.now()};
   const response=details(group,{capture:true});
   group.nodes=nodes.map(({id,versionId,name,preview})=>{
    const {url,sha256,width,height}=preview;
    return {id,versionId,name,preview:{url,sha256,width,height}};
   });
   groups.set(id,group);
   prune();
   return response;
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
