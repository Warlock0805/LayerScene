import {integrationFiles,deliveryBinding,deliveryDetails} from './delivery-integration.js';
import {textClassification} from './text-binding.js';
import {nameProgramAssets,shareTextures,bindProgramTextures} from './delivery-resources.js';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdtemp,rename,rm,writeFile} from 'node:fs/promises';
import {join,posix} from 'node:path';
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

在 \`layout.json\` 和弹窗页的 \`popup.json\` 中，图片层的 \`fileName\` 是实际 PNG 文件名，\`asset\` 是相对于该页的加载路径。以 \`asset\` 定位文件，\`name\` 仅供识别图层。用图层 \`id\` 对应 \`adaptation.json\` 中的 \`instanceId\`，分区及各画幅直接附上相同的文件名和路径。文字层由程序绘制。

同一贴图可以对应多个显示尺寸，按图层或适配画幅中的宽高绘制。同一界面的多个状态共用界面目录下的 \`assets/\`，每个状态单独保存布局与适配。只有跨界面复用的贴图放入 \`shared/\`。同名且需要独立贴图时用规格子目录区分，各实例的实际路径以 \`asset\` 为准。

布局以设计画幅的左上角为原点，X 向右、Y 向下，单位为设计像素。图版坐标乘以 \`conversion.scale\` 再加 \`offsetX\` 与 \`offsetY\`，得到设计坐标。\`x\`、\`y\` 为旋转前显示框的左上角，\`width\`、\`height\` 为显示大小，旋转围绕显示框中心按顺时针度数定义。沿 \`z\` 从小到大合成，按 \`groupId\` 恢复分组，按 \`effectiveVisible\` 控制可见性。\`clip\` 是相对显示框左上角的裁切矩形。贴图按 \`imageFit\` 处理，默认填满显示框，\`cover\` 表示等比居中铺满并裁切。图版仅用于对照，预览由实际图层合成。

独立文字保留当前文案、用途和样式。按 \`fonts\` 配置目标引擎中的字体或经核对的替代字体。按文字图层记录的用途恢复运行数值，动态绑定与控件行为需在目标工程核对。字体文件由接收方提供。

适配资料记录有效分区规则、图层归属、安全区、设计画幅及典型尺寸。用各画幅的 \`layers\` 核对变换后的显示框。文字字号、描边和阴影的像素量以及裁切矩形均按该层的 \`scale\` 换算。对照同一版本的 PNG 检查层序、贴边控件、文字和裁切。预览页列出待处理事项，适用于程序联调。

适配到其余同朝向画幅时，按 \`safeArea\` 选择全屏或由四边边距得到的可用区域。用目标区域宽高分别除以设计画幅的宽高，\`contain\` 取较小比例，\`cover\` 取较大比例，\`fixed\` 取 1。每个轴的起点、中央、末端锚点系数分别为 0、0.5、1。\`nearest\` 看锚框中心位于设计画幅的前、中、后三分之一，恰在分界上时用 0.5。每轴输出位置等于「目标区域原点 + 锚点系数 × 区域长度 + (原位置 − 锚点系数 × 设计长度) × 缩放比例」，显示大小乘缩放比例。\`keep-visible\` 表示须核对是否完整可见，按预览中标记的问题复核边界。

优先使用交付画幅的实测位置。图层归属记录中的 \`anchorInstanceId\` 指向关联控件，选锚点时取该控件的锚框及横向设置，未指定时取本层。\`trimFrame\` 用当前图层尺寸为单位记录裁前锚框。横向坐标与宽度乘图层宽，纵向坐标与高度乘图层高，再绕当前层中心旋转锚框中心，得到选锚点与还原点击范围的依据。未裁边时使用本层显示框。位置公式仍作用于显示框，最后加上该画幅的 \`offsets\` 补偿量。\`fitWidth\` 底栏的 X 和宽度按画幅宽比换算，保留高度及相对画幅底边的距离。全屏弹窗遮罩覆盖实际画幅。

进度贴图保留完整母版。用 \`progress.fullFrame\` 的局部像素范围定位满条或圆心，未指定时取本层范围。\`sector\` 环形的 \`startAngle\` 从十二点起顺时针计度数，沿指定方向显示 \`value\` 乘 360 度，0 为空，1 为满。与独立裁切框取交集。缩放时沿各轴同步换算满框和裁切框，保持原图测量依据。

在总清单的 \`stateFamilies\` 中定位同一界面的各业务状态。优先按 \`parentId\` 指定的直接底页解释差异，未指定时用 \`baseItemId\` 指定的共同基准。差异表为空时使用目标完整布局，\`shared\` 与 \`replaced\` 映射两边图层标识，\`added\` 使用目标状态图层，\`removed\` 使用基准图层，\`order\` 给出目标状态的完整层序。\`verify\` 列出身份有冲突的底页实例，按增删项对照目标完整布局逐个核实。分组、适配及预览以各状态的文件为准。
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

function memberKey(layer){
 const member=layer.restorationMember;
 if(member?.key)return JSON.stringify([layer.type,member.key,member.instance??0]);
}
const placementId=layer=>layer.placementId??layer.restorationMember?.placementId;

function indexUnique(layers,key){
 const index=new Map();
 for(const layer of layers){
  const id=key(layer);
  if(id)index.set(id,index.has(id)?null:layer);
 }
 return index;
}

// 局部编号可能来自不同识别批次。先按确切实例匹配，再用双方唯一的来源成员和序号核对。
function matchStateLayers(base,variant){
 const pairs=new Map(),matched=new Map();
 const local=l=>l.id;
 const plain=l=>!memberKey(l)&&!placementId(l)&&l.name&&JSON.stringify([l.type,l.name]);
 for(const key of [placementId,memberKey,local,plain]){
  const before=indexUnique(base,key),after=indexUnique(variant,key);
  for(const [value,a] of before){
   const b=after.get(value);
   if(!a||!b||pairs.has(a)||matched.has(b)||a.type!==b.type)continue;
   if(a.restorationMember?.key&&b.restorationMember?.key&&a.restorationMember.key!==b.restorationMember.key)continue;
   // 实例标识可随观察框重排保留，序号只用于没有共同标识的两版。
   if(key===local&&(placementId(a)&&placementId(b)&&placementId(a)!==placementId(b)||
     memberKey(a)&&memberKey(b)&&memberKey(a)!==memberKey(b)))continue;
   pairs.set(a,b);
   matched.set(b,a);
  }
 }
 return {pairs,matched};
}

function stateLayer({layers,groups,assets,controls},layer,projectScoped,matched){
 const {type,name,x,y,width,height,rotation,clip,visible,effectiveVisible,locked,effectiveLocked,groupId}=layer;
 const ordinal=layer.restorationMember?.instance;
 const suffix=ordinal&&placementId(layer)?' · '+(ordinal+1):null;
 const group=groups.find(group=>group.id===groupId);
 const control=controls?.find(item=>item.id===layer.controlId)??layer;
 const placement={type,name:suffix&&name?.endsWith(suffix)?name.slice(0,-suffix.length):name,x,y,width,height,rotation,clip,trimFrame:layer.trimFrame,visible,effectiveVisible,locked,effectiveLocked,
  controlState:control.state,
  presentation:layer.presentation,opacity:layer.opacity??1,controlId:layer.controlId,interactable:control.interactable??null,
  condition:control.condition,actionHint:control.actionHint,restoreWhen:control.restoreWhen,progress:layer.progress,
  group:group&&{name:group.name,visible:group.visible!==false,locked:group.locked===true,
   members:layers.filter(member=>member.groupId===groupId).map(member=>matched?matched.get(member)?.id??null:member.id)}};
 // 独立工作台各页使用局部编号，工程交付才有可跨页核对的组件身份。
 return type==='image'?{...placement,componentId:projectScoped?layer.componentId:undefined,imageFit:layer.imageFit??'stretch',outputType:layer.outputType,
  sha256:assets.find(asset=>asset.path===layer.asset)?.sha256}:
  {...placement,content:layer.content,classification:textClassification(layer),role:layer.role,purpose:layer.purpose,style:layer.style};
}

function compareStates(base,variant,projectScoped){
 const shared=[],replaced=[],removed=[],verify=[];
 const {pairs,matched}=matchStateLayers(base.layers,variant.layers);
 for(const previous of base.layers){
  const next=pairs.get(previous);
  if(!next){
   removed.push(previous.id);
   if(variant.layers.some(l=>l.id===previous.id||memberKey(previous)&&memberKey(l)===memberKey(previous)||
      placementId(previous)&&placementId(previous)===placementId(l)))verify.push(previous.id);
   continue;
  }
  const pair={baseLayerId:previous.id,layerId:next.id};
  (isDeepStrictEqual(stateLayer(base,previous,projectScoped),stateLayer(variant,next,projectScoped,matched))?shared:replaced).push(pair);
 }
 const added=variant.layers.filter(layer=>!matched.has(layer)).map(l=>l.id);
 const hidden=variant.layers.filter(l=>l.visible===false||l.effectiveVisible===false).map(l=>l.id);
 return {shared,replaced,removed,added,hidden,...(verify.length?{verify}:{}),order:variant.layers.map(layer=>layer.id)};
}

function stateFamilies(shares,pages,projectId){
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
  const base=states.find(state=>!state.parentId&&state.status==='confirmed'&&!state.issues.length);

  const index=new Map(states.map(s=>[s.itemId,s])),visiting=new Set();
  function compare(state){
   if(!state||state.status!=='confirmed'||state.issues.length||visiting.has(state))return false;
   if(state===base||state.delta)return true;
   const parent=state.parentId?index.get(state.parentId):base;
   visiting.add(state);
   const reuse=(!state.basis||state.basis==='current')&&compare(parent);
   visiting.delete(state);
   if(!reuse){
    state.issues.push('制作参考或底图版次不可直接复用，请使用当前完整布局。');return false;
   }
   const baseLayout=shipped.get(parent.itemId).description;
   const other=shipped.get(state.itemId).description;
   if(!isDeepStrictEqual(baseLayout.designSize,other.designSize)){
    state.issues.push('设计画幅不同，请使用此状态的完整布局。');
    return false;
   }
   const projectScoped=!!projectId&&!(state.originalItemId&&parent.originalItemId);
   state.delta=compareStates(baseLayout,other,projectScoped);
   return true;
  }
  for(const state of states)compare(state);
  return {interfaceId:share.interfaceId,confirmationId:share.id,confirmedAt:share.confirmedAt,actor:share.actor,
   name:share.identity.name,parts:share.identity.parts,baseItemId:base?.itemId??null,states};
 });
}

export async function writeProgramDeliveryPage(service,staging,selected,index,{
 names,artPaths,pageDirectory,interfaceFolder,groupedOriginals,textureSize,snapshot:{version,layout,assets,source},review:adapted,readPreview,sourceBytes,assetBytes,includeOriginals=false}){
  const {versionId,confirmationId,reviewDigest,status}=selected;
  if(adapted.reviewDigest!==reviewDigest||adapted.source.sha256!==source.sha256||adapted.source.versionId!==source.versionId)
   throw service.editError('适配资料与此页的还原版本不符。',409);
  const directory=`pages/${pageDirectory??String(index+1).padStart(3,'0')}`,files=new Map();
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
   originals,files,includeOriginals,textureSize);
  if(names)nameProgramAssets(names,components,layers,files);
  if(interfaceFolder&&includeOriginals){
   const paths=new Map();
   for(const asset of components){
    const {original}=asset,from=original.path;
    if(!paths.has(from)){
     paths.set(from,await groupedOriginals.store(interfaceFolder,{...asset,...original},files.get(from)));
     files.delete(from);
    }
    original.path=paths.get(from);
   }
  }
  if(artPaths)for(const l of layers)if(l.type==='image')l.artPath=posix.join(pageDirectory,artPaths.get(l.versionId));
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
   if(deliveryBinding(layer).kind==='value')pending.push({instanceId:layer.id,kind:'data-binding',message:`核对「${layer.name}」的运行数据绑定。`});
   const evidence=layer.restorationText;
   if(evidence?.classification==='uncertain'||evidence?.missingStyle?.length)
    pending.push({instanceId:layer.id,kind:'text-appearance',message:`核对「${layer.name}」的文字内容或样式。`});
  }
  pending.push({kind:'interaction',message:'核对目标工程的点击动作、触发条件与页面跳转。'});
  const description=deliveryLayout({...layout,layers,designSize:version.designSize,source:comparison,conversion:version.conversion,assets:components,
   fonts,verification,issues,pending});
  const previews=[];
  for(const {url,...image} of adapted.previews){
   const path=`preview-${image.viewportId}.png`;
   files.set(path,await readPreview(image));
   previews.push({...image,path});
  }
  const adaptation={schemaVersion,id:confirmationId,versionId,reviewDigest,confirmedAt,actor,status,
   designSize,conversion,source:comparison,rules,assignments,viewports,previews};
  await writePageExportFiles(join(staging,directory),files);
  return {description,adaptation,page:{...selected,issues,directory},
   files:[...files].map(([path,bytes])=>fileInfo(`${directory}/${path}`,bytes))};
 }

export async function writeProgramDeliveryManifest(staging,{deliveryId,batchId,batchName,mode,writtenPages,excluded,shares,groupFiles=[],...metadata}){
   const extra=metadata.projectId?await shareTextures(staging,writtenPages):[];
   extra.push(...groupFiles);
   // 共享路径确定后再写入清单，适配、弹窗和布局始终指向同一张贴图。
   for(const {page,description,adaptation,files} of writtenPages){
    const linked=bindProgramTextures(description,adaptation);
    for(const [key,data] of [['layout',description],['adaptation',linked]]){
     const path=page.directory+'/'+key+'.json',bytes=json(data);
     await writeFile(join(staging,path),bytes,{flag:'wx'});
     page[key]=fileInfo(path,bytes);
     files.push(page[key]);
    }
   }
   const families=stateFamilies(shares,writtenPages,metadata.projectId),familiesPath='state-families.json';
   const details=metadata.projectId?deliveryDetails(writtenPages,families):null;
   const sections=writtenPages.map(({description,page},i)=>programGuide(description,page,details?.[i].view));
   const instructions=Buffer.from([guide,'## 组件状态与资源复用','',...sections].join('\n')),instructionsPath='还原说明.md';
   const familiesBytes=json({schemaVersion:1,families}),familyFile=fileInfo(familiesPath,familiesBytes);
   const pages=writtenPages.map(written=>written.page);
   if(metadata.projectId){
    const files=extra.concat(writtenPages.flatMap(w=>w.files));
    for(const [path,bytes] of integrationFiles(writtenPages,families,files,deliveryId,details)){
     await writeFile(join(staging,path),bytes,{flag:'wx'});
     extra.push(fileInfo(path,bytes));
    }
   }
   const manifest={schemaVersion:1,kind:'layerscene-program-delivery',programGuideVersion,deliveryId,batchId,batchName,mode,
    createdAt:new Date().toISOString(),pages,excluded,...metadata,guide:instructionsPath,stateFamilies:familyFile,
    files:[fileInfo(instructionsPath,instructions),familyFile,...extra,...writtenPages.flatMap(page=>page.files)]};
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
