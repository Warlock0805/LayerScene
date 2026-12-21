import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdtemp,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {sourceDirectory,validId} from './canvas-sources.js';
import {exportDesignComponents,writePageExportFiles} from './page-export.js';
import {deliveryLayout,programGuide} from './program-guide.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const extensions={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
const fileInfo=(path,bytes)=>({path,sha256:sha(bytes),bytes:bytes.length});
const scopeOf=({itemId,versionId,reviewDigest,confirmationId})=>({itemId,versionId,reviewDigest,confirmationId});
export const programGuideVersion=1;
const guide=`# 程序还原说明

从 \`manifest.json\` 查看纳入、未纳入及各页的确认版本。按页打开 \`layout.json\` 和 \`adaptation.json\`。总清单路径相对于包根目录，页内的资源路径相对于该页目录。总清单记录交付文件的原始字节摘要，核对用 SHA-256。

布局以设计画幅的左上角为原点，X 向右、Y 向下，单位为设计像素。图版坐标乘以 \`conversion.scale\` 再加 \`offsetX\` 与 \`offsetY\`，得到设计坐标。\`x\`、\`y\` 为旋转前显示框的左上角，\`width\`、\`height\` 为显示大小，旋转围绕显示框中心按顺时针度数定义。沿 \`z\` 从小到大合成，按 \`groupId\` 恢复分组，按 \`effectiveVisible\` 控制可见性。\`clip\` 是相对显示框左上角的裁切矩形。贴图按 \`imageFit\` 处理，默认填满显示框，\`cover\` 表示等比居中铺满并裁切。图版仅用于对照，预览由实际图层合成。

独立文字保留当前文案、用途和样式。按 \`fonts\` 配置目标引擎中的字体或经核对的替代字体。按文字图层记录的用途恢复运行数值，动态绑定与控件行为需在目标工程核对。字体文件由接收方提供。

适配资料记录有效分区规则、图层归属、安全区、设计画幅及典型尺寸。用各画幅的 \`layers\` 核对变换后的显示框。文字字号、描边和阴影的像素量以及裁切矩形均按该层的 \`scale\` 换算。对照同一版本的 PNG 检查层序、贴边控件、文字和裁切。预览页列出待处理事项，适用于程序联调。

适配到其余同朝向画幅时，按 \`safeArea\` 选择全屏或由四边边距得到的可用区域。用目标区域宽高分别除以设计画幅的宽高，\`contain\` 取较小比例，\`cover\` 取较大比例，\`fixed\` 取 1。每个轴的起点、中央、末端锚点系数分别为 0、0.5、1。\`nearest\` 看图层中心位于设计画幅的前、中、后三分之一，恰在分界上时用 0.5。每轴输出位置等于「目标区域原点 + 锚点系数 × 区域长度 + (原位置 − 锚点系数 × 设计长度) × 缩放比例」，显示大小乘缩放比例。\`keep-visible\` 表示须核对是否完整可见，按预览中标记的问题复核边界。

在总清单的 \`stateFamilies\` 中定位同一界面的各业务状态。以 \`baseItemId\` 指定的完整布局为共同基准，\`shared\` 与 \`replaced\` 映射两边图层标识，\`added\` 使用目标状态图层，\`removed\` 使用基准图层，\`order\` 给出目标状态的完整层序。分组、适配及预览以各状态的文件为准。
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

const stateLayerKey=layer=>layer.placementId?`${layer.type}:placement:${layer.placementId}`:
 `${layer.type}:layer:${layer.restorationMember?.key??layer.name}`;

function stateLayer({layers,groups,assets,controls},layer){
 const {type,name,x,y,width,height,rotation,clip,visible,effectiveVisible,locked,effectiveLocked,groupId}=layer;
 const group=groups.find(group=>group.id===groupId);
 const control=controls?.find(item=>item.id===layer.controlId)??layer;
 const placement={type,name,x,y,width,height,rotation,clip,visible,effectiveVisible,locked,effectiveLocked,
  grayscale:layer.presentation?.grayscale??0,controlId:layer.controlId,interactable:control.interactable??null,
  condition:control.condition,actionHint:control.actionHint,restoreWhen:control.restoreWhen,progress:layer.progress,
  group:group&&{name:group.name,visible:group.visible!==false,locked:group.locked===true,
   members:layers.filter(member=>member.groupId===groupId).map(stateLayerKey)}};
 return type==='image'?{...placement,imageFit:layer.imageFit??'stretch',outputType:layer.outputType,
  sha256:assets.find(asset=>asset.path===layer.asset)?.sha256}:
  {...placement,content:layer.content,role:layer.role,purpose:layer.purpose,style:layer.style};
}

function compareStates(base,variant){
 const shared=[],replaced=[],removed=[],added=[];
 const matches=new Map(variant.layers.map(layer=>[layer.id,layer])),available=new Set(matches.keys());
 for(const layer of base.layers)if(matches.has(layer.id))available.delete(layer.id);
 for(const previous of base.layers){
  const stable=matches.get(previous.id),identity=stateLayerKey(previous);
  const candidates=stable?[]:variant.layers.filter(layer=>available.has(layer.id)&&stateLayerKey(layer)===identity);
  const next=stable??(candidates.length===1&&base.layers.filter(layer=>stateLayerKey(layer)===identity).length===1?candidates[0]:null);
  if(!next){removed.push(previous.id);continue;}
  available.delete(next.id);
  const pair={baseLayerId:previous.id,layerId:next.id};
  (isDeepStrictEqual(stateLayer(base,previous),stateLayer(variant,next))?shared:replaced).push(pair);
 }
 for(const layer of variant.layers)if(available.has(layer.id))added.push(layer.id);
 return {shared,replaced,removed,added,order:variant.layers.map(layer=>layer.id)};
}

function stateFamilies(shares,pages){
 const shipped=new Map(pages.map(written=>[written.page.itemId,written]));
 const latest=new Map(shares.map(share=>[share.interfaceId,share]));
 return [...latest.values()].filter(share=>share.states.some(state=>shipped.has(state.itemId))).map(share=>{
  const states=share.states.map(expected=>{
   const written=shipped.get(expected.itemId),page=written?.page,source=written?.description.source;
   const applies=expected.adoptionId===source?.versionId&&expected.sha256===source?.sha256;
   return {...expected,status:page?.status??'excluded',versionId:page?.versionId??null,confirmationId:page?.confirmationId??null,
    layout:page?.layout.path??null,adaptation:page?.adaptation.path??null,delta:null,
    issues:page&&!applies?['当前图版与共享关系的确认图版不一致。']:[]};
  });
  const base=states.find(state=>state.status==='confirmed'&&!state.issues.length);
  const baseLayout=base&&shipped.get(base.itemId).description;
  for(const state of states){
   if(!base||state===base||state.status!=='confirmed'||state.issues.length)continue;
   const other=shipped.get(state.itemId).description;
   if(!isDeepStrictEqual(baseLayout.designSize,other.designSize)){
    state.issues.push('设计画幅不同，请使用此状态的完整布局。');
    continue;
   }
   state.delta=compareStates(baseLayout,other);
  }
  return {interfaceId:share.interfaceId,confirmationId:share.id,confirmedAt:share.confirmedAt,actor:share.actor,
   name:share.identity.name,parts:share.identity.parts,baseItemId:base?.itemId??null,states};
 });
}

export async function writeProgramDeliveryPage(service,staging,selected,index,{
 snapshot:{version,layout,assets,source},review:adapted,readPreview,sourceBytes,assetBytes,includeOriginals=false}){
  const {versionId,confirmationId,reviewDigest,status}=selected;
  if(adapted.reviewDigest!==reviewDigest||adapted.source.sha256!==source.sha256||adapted.source.versionId!==source.versionId)
   throw service.editError('适配资料与此页的还原版本不符。',409);
  const directory=`pages/${String(index+1).padStart(3,'0')}`,files=new Map();
  const originalSource=await sourceBytes();
  const comparison=originalSource?{versionId:source.versionId,path:`source.${extensions[source.mime]}`,mime:source.mime,
   sha256:source.sha256,width:source.width,height:source.height}:null;
  if(originalSource)files.set(comparison.path,originalSource);
  const originals=[];
  for(const asset of assets){
   const {url,...metadata}=asset;
   const path=`assets/${asset.versionId}.png`;
   const layer=layout.layers.find(layer=>layer.versionId===asset.versionId);
   let bytes;
   try{bytes=await assetBytes(asset);}
   catch(cause){
    if(!cause.status||cause.status>=500)throw cause;
    throw service.editError(`「${selected.name}」的「${layer.name}」基础贴图不可用。${cause.message}`,409);
   }
   files.set(path,bytes);
   originals.push({...metadata,path,provenance:provenance(layer.version)});
  }
  const {layers,assets:components}=exportDesignComponents(layout.layers.map(({version,sourceImage,...layer})=>layer),
   originals,files,includeOriginals);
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
  const description=deliveryLayout({...layout,layers,designSize:version.designSize,source:comparison,conversion:version.conversion,assets:components,
   fonts,verification,issues,pending});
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
  return {description,page:{...selected,issues,directory,layout:fileInfo(`${directory}/layout.json`,files.get('layout.json')),
   adaptation:fileInfo(`${directory}/adaptation.json`,files.get('adaptation.json'))},
   files:[...files].map(([path,bytes])=>fileInfo(`${directory}/${path}`,bytes))};
 }

export async function writeProgramDeliveryManifest(staging,{deliveryId,batchId,batchName,mode,writtenPages,excluded,shares,...metadata}){
   const sections=writtenPages.map(({description,page})=>programGuide(description,page));
   const instructions=Buffer.from([guide,'## 组件状态与资源复用','',...sections].join('\n')),instructionsPath='还原说明.md';
   const families=stateFamilies(shares,writtenPages),familiesPath='state-families.json';
   const familiesBytes=json({schemaVersion:1,families}),familyFile=fileInfo(familiesPath,familiesBytes);
   const pages=writtenPages.map(written=>written.page);
   const manifest={schemaVersion:1,kind:'layerscene-program-delivery',programGuideVersion,deliveryId,batchId,batchName,mode,
    createdAt:new Date().toISOString(),pages,excluded,...metadata,guide:instructionsPath,stateFamilies:familyFile,
    files:[fileInfo(instructionsPath,instructions),familyFile,...writtenPages.flatMap(page=>page.files)]};
   await writeFile(join(staging,instructionsPath),instructions,{flag:'wx'});
   await writeFile(join(staging,familiesPath),familiesBytes,{flag:'wx'});
   await writeFile(join(staging,'manifest.json'),json(manifest),{flag:'wx'});
 return manifest;
}

export function createBatchWorkbenchProgramDelivery(service,workbench,restorations,adaptation,restyle){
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
   const current={itemId,name,businessState,versionId,reviewDigest,confirmationId:issues.length?null:confirmationId,
    status:issues.length?'preview':'confirmed',issues};
   const entry=batch.pageRestorations?.find(value=>value.itemId===itemId);
   const last=entry?.adaptationConfirmations?.at(-1);
   if(last&&last.versionId===confirmedVersionId&&versionId!==confirmedVersionId&&!page.impacts?.length&&
    last.source.versionId===page.source.versionId&&last.source.sha256===page.source.sha256)
    current.lastConfirmed={itemId,name,businessState,versionId:confirmedVersionId,reviewDigest:last.reviewDigest,
     confirmationId:last.id,status:'confirmed',issues:[]};
   return current;
  });
  const pending=batch.pending.map(({name,relativePath})=>({name,relativePath,issues:['尚未纳入素材批次。']}));
  const {shares}=await restyle.read(id);
  return {batchId:id,batchName:batch.name,pages,pending,shares};
 }

 async function writePage(id,staging,selected,index,proofs,includeOriginals){
  const {itemId,versionId,confirmationId,reviewDigest,status}=selected;
  const {version,layout,assets,source}=await restorations.snapshot(id,itemId,versionId);
  const {review:adapted,readPreview}=status==='preview'?await adaptation.staged(id,itemId,versionId,reviewDigest,proofs):{
   review:await adaptation.approved(id,itemId,versionId,confirmationId),
   readPreview:async ({viewportId})=>(await adaptation.preview(id,itemId,versionId,confirmationId,viewportId)).bytes
  };
  return writeProgramDeliveryPage(service,staging,selected,index,{snapshot:{version,layout,assets,source},review:adapted,readPreview,includeOriginals,
   sourceBytes:async ()=>(await restorations.image(id,itemId,versionId)).bytes,
   assetBytes:async asset=>(await restorations.image(id,itemId,versionId,asset.versionId)).bytes});
 }

 async function deliver(id,input){
  const {mode='all',selected}=input;
  if(!['all','partial'].includes(mode))throw error('请选择整批或部分交付。',400);
  const plan=await review(id);
  const selectedByItem=new Map(Array.isArray(selected)?selected.map(value=>[value?.itemId,value]):[]);
  const pages=plan.pages.map(({lastConfirmed,...page})=>
   lastConfirmed&&selectedByItem.get(page.itemId)?.versionId===lastConfirmed.versionId?lastConfirmed:page);
  const blocked=pages.filter(page=>page.status!=='confirmed');
  if(mode==='all'&&blocked.length)
   throw error('整批交付等待以下页面完成确认：'+blocked.map(page=>`「${page.name}」${page.issues.join('；')}`).join('；'));
  if(!Array.isArray(selected)||!selected.length||selected.length>plan.pages.length||
   selected.some(page=>!validId(page?.itemId))||new Set(selected.map(page=>page.itemId)).size!==selected.length)
   throw error('请核对本次交付的页面和确认版本。',400);
  const included=pages.filter(page=>selectedByItem.has(page.itemId));
  if(included.length!==selected.length||mode==='all'&&included.length!==plan.pages.length||
   included.some(page=>page.status==='unavailable'||!isDeepStrictEqual(scopeOf(page),scopeOf(selectedByItem.get(page.itemId)))))
   throw error('页面或确认版本已变化，请重新核对交付范围。');
  const excluded=pages.filter(page=>!selectedByItem.has(page.itemId)).map(page=>
   ({...page,issues:page.issues.length?page.issues:['本次未选入。']}));
  excluded.push(...plan.pending);
  const parent=await sourceDirectory(service,input.directory),deliveryId=randomUUID();
  const directory=join(parent,`叠境程序交付-${deliveryId}`);
  let staging;
  try{
   staging=await mkdtemp(join(parent,`.pending-program-${deliveryId}-`));
   const writtenPages=[];
   for(const [index,page] of included.entries())
    writtenPages.push(await writePage(id,staging,page,index,selectedByItem.get(page.itemId).previews,input.includeOriginals===true));
   const manifest=await writeProgramDeliveryManifest(staging,{deliveryId,batchId:id,batchName:plan.batchName,mode,
    writtenPages,excluded,shares:plan.shares});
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
