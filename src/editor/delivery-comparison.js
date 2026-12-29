import {createHash} from 'node:crypto';
import {realpath,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {imageLimit,readSource,validId} from './canvas-sources.js';
import {pngSize} from './png.js';
import {pagePreviewSvg} from '../../public/editor/export-panel.js';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const exists=path=>stat(path).then(info=>info.isFile(),e=>{if(e.code!=='ENOENT')throw e;return false;});
const frame=l=>[l.x,l.y,l.width,l.height,l.rotation??0].every(Number.isFinite)&&l.width>=0&&l.height>=0;

async function readOriginal(service,{projectId,pageId,nodeId,versionId,sha256,kind,sourceSha256}){
 const invalid=reason=>{throw service.editError('修正前分层稿'+reason+'，请核对原保存版。',409);};
 if(![projectId,pageId,nodeId,versionId].every(validId))invalid('版次无效');
 const root=await realpath(service.directory(projectId));
 const base=join(root,'image-version-canvas'),directory=join(base,pageId,nodeId,versionId);
 const preview=join(directory,'preview.png'),layoutFile=join(directory,'layout.json');
 const selected=await exists(preview)?'preview':await exists(layoutFile)?'layout':'missing';
 if(kind&&kind!==selected)invalid('来源已变化');
 if(selected==='missing')return {kind:selected};
 const png=selected==='preview';
 const bytes=await readSource(service,png?preview:layoutFile,png?imageLimit:32*1024*1024,root);
 const hash=digest(bytes);
 if(sourceSha256&&sourceSha256!==hash||png&&sha256&&sha256!==hash)invalid('摘要不符');
 if(png)pngSize(bytes);
 return {kind:selected,sourceSha256:hash,bytes,root,base,invalid};
}

export async function comparisonEvidence(service,ref){
 const {kind,sourceSha256}=await readOriginal(service,ref);
 return {nodeId:ref.nodeId,versionId:ref.versionId,kind,sourceSha256};
}

// 优先保留原合成图。只有布局的保存版使用同一预览器和本版原件生成可离线查看的对照。
export async function readLayeredComparison(service,ref){
 const {pageId,projectId}=ref;
 const {kind,sourceSha256,bytes:original,root,base,invalid}=await readOriginal(service,ref);
 if(kind==='missing')return null;
 if(kind==='preview')return {path:'before.png',bytes:original,sha256:sourceSha256};
 const {layout,assets}=JSON.parse(original);
 if(!layout||layout.pageId&&layout.pageId!==pageId||layout.projectId&&layout.projectId!==projectId||
   ![layout.width,layout.height].every(n=>Number.isSafeInteger(n)&&n>0)||!Array.isArray(layout.layers)||!Array.isArray(assets))invalid('布局不符');
 const images=new Map();
 for(const layer of layout.layers){
  if(layer.visible===false||layer.effectiveVisible===false)continue;
  layer.effectiveVisible=true;
  if(!frame(layer)||layer.clip&&!frame(layer.clip))invalid('显示范围无效');
  if(layer.type==='text')continue;
  const asset=assets.find(a=>a.versionId===layer.versionId);
  if(!asset||asset.componentId!==layer.componentId||!/^[a-f0-9]{64}$/.test(asset.sha256))invalid('素材关联不符');
  if(images.has(asset.versionId))continue;
  const data=await readSource(service,join(base,'assets',asset.sha256+'.png'),imageLimit,root);
  if(digest(data)!==asset.sha256)invalid('素材摘要不符');
  const {width,height}=pngSize(data);
  if(width!==asset.width||height!==asset.height)invalid('素材尺寸不符');
  images.set(asset.versionId,{...asset,png:data.toString('base64')});
 }
 const bytes=Buffer.from(pagePreviewSvg({layout,assets:[...images.values()]}).svg);
 return {path:'before.svg',bytes,sha256:digest(bytes)};
}
