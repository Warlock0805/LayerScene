import {createHash} from 'node:crypto';
import {samplePng} from './png.js';
import {stableId} from './batch-workbench-layout.js';
import {checkedColorMask} from './color-mask.js';
import {recolorPng} from './recolor.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

// 预览只核对蒙版权重、保护区和分区编号。像素着色留到勾选后。
async function colorIssue(service,project,version,parent,result){
 const {id,recipe}=version;
 if(version.protected||version.artRevision)return '独立手修';
 if(project.libraryTrash?.includes(id))return '已移入已删除组件';
 const tracks=Object.values(project.colorVariantTracks??{}).filter(track=>track.versionIds.includes(id));
 if(tracks.some(track=>track.detached))return '已拆组，保留独立配色';
 if(tracks.length&&!tracks.some(track=>track.currentVersionId===id))return '历史配色';
 if(recipe.baseSha256!==parent.sha256)return '母版摘要不符，请重连原件并核对配方。';
 const mask=await checkedColorMask(service,project.id,version);
 const area='色区 '+recipe.regions.map((_,i)=>i+1).join('、');
 const {width,height}=result.source;
 if(recipe.width!==width||recipe.height!==height)return area+' 的蒙版尺寸与修订版不符，请重建蒙版。';
 const bytes=await service.asset(project.id,id).catch(()=>null);
 if(!bytes||sha(bytes)!==version.sha256)return '派生 PNG 缺失或摘要异常，请重连原件。';
 const prior=samplePng(mask,width,height);
 let next;
 try{next=recolorPng(result.bytes,recipe,{maskOnly:true});}
 catch(error){return error.message.startsWith('色区 ')?error.message:area+' · '+error.message;}
 const changed=new Set();
 for(let i=0;i<prior.length;i+=4){
  if(prior[i]===next[i]&&prior[i+1]===next[i+1]&&prior[i+2]===next[i+2])continue;
  for(const weights of [prior,next])if(weights[i])changed.add(weights[i+2]||1);
 }
 if(changed.size)return '色区 '+[...changed].sort((a,b)=>a-b).join('、')+' 结构与原蒙版不符，请核对并重建蒙版。';
 return null;
}

export async function planColorUpdates(service,project,parent,to,result){
 const colors=new Map();
 for(const version of project.versions){
  const {id,componentId,origin,recipe,sha256}=version;
  if(componentId!==parent.componentId||origin!=='recolor'||recipe?.baseVersionId!==parent.id)continue;
  const target=stableId(to,'recolor',id);
  const color=Array.isArray(recipe.regions)&&recipe.regions.map(r=>r?.target).join(' / ')||'颜色待核对';
  const reason=await colorIssue(service,project,version,parent,result).catch(error=>error.message);
  colors.set(id,{from:id,to:target,color,sha256,recipeDigest:recipe.recipeDigest,reason});
 }
 return colors;
}

export function stageColorUpdates(project,rows,base,result){
 const updates=new Map();
 for(const row of rows){
  if(!row.color||updates.has(row.to))continue;
  const original=project.versions.find(v=>v.id===row.from);
  const {png,mask,recipe}=recolorPng(result.bytes,original.recipe);
  Object.assign(recipe,{baseVersionId:base.id,baseSha256:base.sha256,maskSha256:sha(mask)});
  recipe.recipeDigest=sha(JSON.stringify(recipe));
  recipe.maskFile='assets/'+row.to+'.mask.png';
  const variant={id:row.to,componentId:base.componentId,createdAt:base.createdAt,mime:'image/png',
   origin:'recolor',recipe,styleVersionId:original.styleVersionId,reviewStatus:'pending',parentVersionId:base.id,
   width:base.width,height:base.height,sha256:sha(png),originalFile:'assets/'+row.to+'.png'};
  const trackIds=Object.keys(project.colorVariantTracks??{}).filter(id=>project.colorVariantTracks[id].currentVersionId===row.from);
  const colors=(trackIds.length?trackIds:[row.from]).map(trackId=>({trackId,from:row.from,to:row.to}));
  updates.set(row.to,{variant,png,mask,colors});
 }
 return updates;
}
