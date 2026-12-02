import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdtemp,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {sourceDirectory,validId} from './canvas-sources.js';
import {writePageExportFiles} from './page-export.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const extensions={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
const fileInfo=(path,bytes)=>({path,sha256:sha(bytes),bytes:bytes.length});
const scopeOf=({itemId,versionId,reviewDigest,confirmationId})=>({itemId,versionId,reviewDigest,confirmationId});
const guide=`# 程序还原说明

从 \`manifest.json\` 查看纳入、未纳入及各页的确认版本。按页打开 \`layout.json\` 和 \`adaptation.json\`。总清单路径相对于包根目录，页内的资源路径相对于该页目录。总清单记录交付文件的原始字节摘要，核对用 SHA-256。

布局以设计画幅的左上角为原点，X 向右、Y 向下，单位为设计像素。图版坐标乘以 \`conversion.scale\` 再加 \`offsetX\` 与 \`offsetY\`，得到设计坐标。\`x\`、\`y\` 为旋转前显示框的左上角，\`width\`、\`height\` 为显示大小，旋转围绕显示框中心按顺时针度数定义。沿 \`z\` 从小到大合成，按 \`groupId\` 恢复分组，按 \`effectiveVisible\` 控制可见性。\`clip\` 是相对显示框左上角的裁切矩形。贴图按 \`imageFit\` 处理，默认填满显示框，\`cover\` 表示等比居中铺满并裁切。图版仅用于对照，预览由实际图层合成。

独立文字保留当前文案、用途和样式。按 \`fonts\` 配置目标引擎中的字体或经核对的替代字体。按文字图层记录的用途恢复运行数值，动态绑定与控件行为需在目标工程核对。字体文件由接收方提供。

适配资料记录有效分区规则、图层归属、安全区、设计画幅及典型尺寸。用各画幅的 \`layers\` 核对变换后的显示框。文字字号、描边和阴影的像素量以及裁切矩形均按该层的 \`scale\` 换算。对照同一版本的 PNG 检查层序、贴边控件、文字和裁切。预览页列出待处理事项，适用于程序联调。
`;

function provenance(version){
 if(version.artRevision){
  const {source:{path:localPath,...source},...revision}=version.artRevision;
  return {kind:'art-revision',...revision,source};
 }
 if(version.canvasDelivery){
  const {recordPath,...delivery}=version.canvasDelivery;
  return {kind:'component-production',...delivery};
 }
 return {kind:'saved-project'};
}

export function createBatchWorkbenchProgramDelivery(service,workbench,restorations,adaptation){
 const error=(message,status=409)=>service.editError(message,status);

 async function review(id){
  const restoration=await restorations.read(id),batch=await workbench.read(id);
  const pages=batch.items.map(({id:itemId,name,businessState})=>{
   const page=restoration.pages.find(page=>page.itemId===itemId);
   if(!page)return {itemId,name,businessState,status:'unavailable',versionId:null,reviewDigest:null,confirmationId:null,
    issues:[restoration.issues.find(issue=>issue.itemId===itemId)?.reason??'尚未生成可编辑还原稿。']};
   const {currentVersionId:versionId,confirmedVersionId}=page;
   const issues=[...page.missing,...(page.impacts??[])].map(issue=>`${issue.name} · ${issue.reason}`);
   const {reviewDigest,confirmationId}=page.adaptation;
   if(confirmedVersionId!==versionId)issues.push('当前保存的还原版本待确认。');
   if(!confirmationId)issues.push('当前保存版本的分区适配待确认。');
   return {itemId,name:page.name,businessState,versionId,reviewDigest,confirmationId:issues.length?null:confirmationId,
    status:issues.length?'preview':'confirmed',issues};
  });
  const pending=batch.pending.map(({name,relativePath})=>({name,relativePath,issues:['尚未纳入素材批次。']}));
  return {batchId:id,batchName:batch.name,pages,pending};
 }

 async function writePage(id,staging,selected,index,proofs){
  const {itemId,versionId,confirmationId,reviewDigest,status}=selected;
  const {version,layout,assets,source}=await restorations.snapshot(id,itemId,versionId);
  const {review:adapted,readPreview}=status==='preview'?await adaptation.staged(id,itemId,versionId,reviewDigest,proofs):{
   review:await adaptation.approved(id,itemId,versionId,confirmationId),
   readPreview:async ({viewportId})=>(await adaptation.preview(id,itemId,versionId,confirmationId,viewportId)).bytes
  };
  if(adapted.reviewDigest!==reviewDigest||adapted.source.sha256!==source.sha256||adapted.source.versionId!==source.versionId)
   throw error('适配资料与此页的还原版本不符。');
  const directory=`pages/${String(index+1).padStart(3,'0')}`,files=new Map();
  const comparison={versionId:source.versionId,path:`source.${extensions[source.mime]}`,mime:source.mime,
   sha256:source.sha256,width:source.width,height:source.height};
  files.set(comparison.path,(await restorations.image(id,itemId,versionId)).bytes);
  const originals=[];
  for(const {url,...asset} of assets){
   const path=`assets/${asset.versionId}.png`;
   const {bytes}=await restorations.image(id,itemId,versionId,asset.versionId);
   files.set(path,bytes);
   originals.push({...asset,path,provenance:provenance(layout.layers.find(layer=>layer.versionId===asset.versionId).version)});
  }
  const layers=layout.layers.map(({version,sourceImage,...layer})=>layer.type==='image'?
   {...layer,asset:originals.find(asset=>asset.versionId===layer.versionId).path}:layer);
  const fonts=layers.filter(layer=>layer.type==='text').map(({id,name,style})=>({
   instanceId:id,name,fontFamily:style.fontFamily,fontWeight:style.fontWeight,
  }));
  const {schemaVersion,rules,assignments,viewports,designSize,conversion,actor=null,confirmedAt=null}=adapted;
  const verification={versionId,fingerprint:version.fingerprint,createdAt:version.createdAt,confirmationId,
   confirmedAt,reviewDigest,status};
  const issues=[...selected.issues,...viewports.flatMap(viewport=>viewport.issues.map(issue=>
   `${viewport.width} × ${viewport.height} · ${[issue.name,issue.message].filter(Boolean).join(' · ')}`))];
  const pending=[];
  for(const layer of layers.filter(layer=>layer.type==='text')){
   if(layer.role==='value')pending.push({instanceId:layer.id,kind:'data-binding',message:`核对「${layer.name}」的运行数据绑定。`});
   const evidence=layer.restorationText;
   if(evidence?.classification==='uncertain'||evidence?.missingStyle?.length)
    pending.push({instanceId:layer.id,kind:'text-appearance',message:`核对「${layer.name}」的文字内容或样式。`});
  }
  pending.push({kind:'interaction',message:'核对目标工程的点击动作、触发条件与页面跳转。'});
  const description={...layout,layers,designSize:version.designSize,source:comparison,conversion:version.conversion,assets:originals,
   fonts,verification,issues,pending};
  files.set('layout.json',json(description));
  const previews=[];
  for(const {url,...image} of adapted.previews){
   const path=`preview-${image.viewportId}.png`;
   files.set(path,await readPreview(image));
   previews.push({...image,path});
  }
  files.set('adaptation.json',json({schemaVersion,id:confirmationId,versionId,reviewDigest,confirmedAt,actor,status,
   designSize,conversion,source:comparison,rules,assignments,viewports,previews}));
  await writePageExportFiles(join(staging,directory),files);
  return {page:{...selected,issues,directory,layout:fileInfo(`${directory}/layout.json`,files.get('layout.json')),
   adaptation:fileInfo(`${directory}/adaptation.json`,files.get('adaptation.json'))},
   files:[...files].map(([path,bytes])=>fileInfo(`${directory}/${path}`,bytes))};
 }

 async function deliver(id,input){
  const {mode='all',selected}=input;
  if(!['all','partial'].includes(mode))throw error('请选择整批或部分交付。',400);
  const plan=await review(id);
  const blocked=plan.pages.filter(page=>page.status!=='confirmed');
  if(mode==='all'&&blocked.length)
   throw error('整批交付等待以下页面完成确认：'+blocked.map(page=>`「${page.name}」${page.issues.join('；')}`).join('；'));
  if(!Array.isArray(selected)||!selected.length||selected.length>plan.pages.length||
   selected.some(page=>!validId(page?.itemId))||new Set(selected.map(page=>page.itemId)).size!==selected.length)
   throw error('请核对本次交付的页面和确认版本。',400);
  const selectedByItem=new Map(selected.map(value=>[value.itemId,value]));
  const included=plan.pages.filter(page=>selectedByItem.has(page.itemId));
  if(included.length!==selected.length||mode==='all'&&included.length!==plan.pages.length||
   included.some(page=>page.status==='unavailable'||!isDeepStrictEqual(scopeOf(page),scopeOf(selectedByItem.get(page.itemId)))))
   throw error('页面或确认版本已变化，请重新核对交付范围。');
  const excluded=plan.pages.filter(page=>!selectedByItem.has(page.itemId)).map(page=>
   ({...page,issues:page.issues.length?page.issues:['本次未选入。']}));
  excluded.push(...plan.pending);
  const parent=await sourceDirectory(service,input.directory),deliveryId=randomUUID();
  const directory=join(parent,`叠境程序交付-${deliveryId}`);
  let staging;
  try{
   staging=await mkdtemp(join(parent,`.pending-program-${deliveryId}-`));
   const pages=[],files=[];
   for(const [index,page] of included.entries()){
    const written=await writePage(id,staging,page,index,selectedByItem.get(page.itemId).previews);
    pages.push(written.page);
    files.push(...written.files);
   }
   const instructions=Buffer.from(guide),instructionsPath='还原说明.md';
   const manifest={schemaVersion:1,kind:'layerscene-program-delivery',deliveryId,batchId:id,batchName:plan.batchName,mode,
    createdAt:new Date().toISOString(),pages,excluded,guide:instructionsPath,files:[fileInfo(instructionsPath,instructions),...files]};
   await writeFile(join(staging,instructionsPath),instructions,{flag:'wx'});
   await writeFile(join(staging,'manifest.json'),json(manifest),{flag:'wx'});
   if(!isDeepStrictEqual(plan,await review(id)))throw error('交付期间的页面、确认版本或批次范围已变化，请重新核对。');
   const occupied=await lstat(directory).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return null;});
   if(occupied)throw error('交付目录已被占用，请重新导出。');
   await rename(staging,directory);
   staging=null;
   return {...manifest,directory};
  }catch(cause){
   if(cause.status)throw cause;
   throw error(`写入程序还原包失败（${cause.code??'文件操作异常'}），请核对目录与磁盘空间。`,500);
  }finally{
   if(staging)await rm(staging,{recursive:true,force:true}).catch(()=>{});
  }
 }

 return {review,deliver};
}
