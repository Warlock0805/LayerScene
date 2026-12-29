import {correctionsFor} from './creative-corrections.js';
import {deliveryLayout,guidePath,programGuide} from './program-guide.js';
import {deliveryPageData} from './delivery-integration.js';
import {zipFiles} from './zip.js';
import {componentLibraryVersions,currentImageAdoption} from './page-state.js';
import {layerReviewState} from './layer-layout-state.js';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, writeFile, readFile, readdir, rename, rm, stat, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { designComponentPng, pngSize } from './png.js';
import { componentPixelSize, pageDraft } from './page-state.js';
import { assertExistingAssetsScope, matchesExistingAssetsLayout } from './existing-assets-scope.js';
import { checkedQualifiedVersion } from './version-reuse.js';
import { backupProject } from './portable-project.js';
import { executionStopped } from './unstarted-batch-retirement.js';

const hash=value=>createHash('sha256').update(Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex');
const clone=value=>structuredClone(value);
const exportIdPattern=/^[0-9a-f-]{36}$/;
const exportPathPattern=/^(?:(?:layout|manifest)\.json|project\.layerscene\.json|preview\.png|components\.md|程序实现说明\.md|(?:assets|originals)\/[a-z0-9]+(?:-[a-z0-9]+)*\.png)$/;
const exportDirectory=(service,id,exportId)=>join(service.directory(id),'exports',exportId);
const matchesDeliveryScope=(stored,expected)=>stored?.operationId===expected.operationId&&stored?.scopeDigest===expected.scopeDigest;
function assertDeliveryScope(service,{operationId,scopeDigest}){
 if(typeof operationId!=='string'||!/^[-\w]{1,100}$/.test(operationId)||typeof scopeDigest!=='string'||!/^[0-9a-f]{64}$/.test(scopeDigest))throw service.editError('需要原交付的冻结操作和摘要');
}
const deliveryIndex=(service,id,operationId)=>join(service.directory(id),'exports','.existing-assets-'+hash(operationId)+'.json');
async function readDeliveryIndex(service,id,expected){
 let bytes;
 try{bytes=await readFile(deliveryIndex(service,id,expected.operationId),'utf8');}
 catch(error){if(error.code==='ENOENT')return null;throw error;}
 let entry;
 try{entry=JSON.parse(bytes);}catch{throw service.editError('原交付标识待核对',409);}
 if(!matchesDeliveryScope(entry,expected)||!exportIdPattern.test(entry?.exportId))throw service.editError('原交付标识与冻结范围不符',409);
 return entry;
}
async function writeDeliveryIndex(service,id,existingAssets,exportId,finished=false){
 const root=join(service.directory(id),'exports');
 await mkdir(root,{recursive:true});
 const temp=await mkdtemp(join(root,'.delivery-index-'));
 try{
  const pending=join(temp,'index.json');
  await writeFile(pending,JSON.stringify({...existingAssets,exportId,finished}),{flag:'wx'});
  await rename(pending,deliveryIndex(service,id,existingAssets.operationId));
 }finally{await rm(temp,{recursive:true,force:true}).catch(()=>{});}
}
export function pageExportFingerprint(project,pageId){
 const page=project.pages.find(p=>p.id===pageId),ids=new Set(page?.instances.filter(l=>l.type==='image').map(l=>l.versionId));
 const batches=(project.sceneAssembly?.batches??[]).filter(b=>b.pageId===pageId);
 return hash({projectName:project.name,page,versions:project.versions.filter(v=>ids.has(v.id)),components:project.components.filter(c=>page?.instances.some(l=>l.componentId===c.id)).map(({displayName,...component})=>component),
  lists:(project.referencePlanning?.versions??[]).filter(v=>v.basis?.pageId===pageId),draft:project.referencePlanning?.draft?.basis?.pageId===pageId?project.referencePlanning.draft:null,listDigest:pageDraft(project,pageId)?.digest??null,
  batches,stoppedBatchIds:batches.filter(batch=>executionStopped(project,'batch',batch.id)).map(batch=>batch.id),
  tasks:(project.componentGeneration?.tasks??[]).filter(t=>t.pageId===pageId)});
}
const states=new WeakMap();
function records(service){if(!states.has(service))states.set(service,new Map());return states.get(service);}
const table=rows=>['| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |','| --- | --- | --- | --- | --- |',...rows.map(r=>`| ${r.id} | ${r.name} | ${r.description} | ${r.outputType} | ${r.englishName} |`)].join('\n')+'\n';
function assertCurrent(service,id,record){
 const current=service.current(id);
 if(current.revision!==record.revision||pageExportFingerprint(current,record.pageId)!==record.projectDigest)throw service.editError('工程已变化，请重新导出当前页面；当前编辑已保留。',409);
}
function assertBackupCurrent(service,id,record){
 if(hash(service.current(id))!==record.projectBackupDigest)throw service.editError('工程记录已变化，请重新导出当前界面与完整工程备份；当前编辑已保留。',409);
}
function coversReviewedPage(project,state,page){
 if(state.status!=='complete'||state.layout.status!=='pass'||state.pageDigest!==hash(page))return false;
 const batch=project.sceneAssembly.batches.find(b=>b.id===state.batchId),plan=batch.plans.find(p=>p.digest===batch.appliedPlanDigest);
 if(!plan)return false;
 return page.instances.every(layer=>layer.type==='image'?plan.images.some(item=>{
  const member=state.members.find(m=>m.componentId===item.componentId);
  return member?.status==='placed'&&member.instanceId===layer.id&&member.versionId===layer.versionId&&(item.instanceId??batch.imageBindings?.[item.componentId])===layer.id&&(item.versionId??batch.imageVersions?.[item.componentId])===layer.versionId;
 }):layer.type==='text'&&plan.texts.some(item=>state.texts.some(text=>text.textRef===item.textRef&&text.status==='placed'&&text.instanceId===layer.id)&&(item.instanceId??batch.textBindings?.[item.textRef])===layer.id));
}
function assetPaths(page,project,rows=[]){
 const ids=new Set(page.instances.filter(layer=>layer.type==='image').map(layer=>layer.versionId));
 const names=new Set(ids),paths=new Map([...ids].map(id=>[id,`assets/${id}.png`])),repeated=[];
 const labels=new Map(project.versions.map(v=>[v.id,v.canvasDelivery?.row?.englishName]));
 const frozen=new Map(rows.map(r=>[r.id,r.englishName]));
 for(const {versionId,restorationMember:ref} of page.instances){
  if(ref?.key&&frozen.get(ref.id)===ref.key)labels.set(versionId,ref.key);
 }
 for(const [id,slug] of labels){
  if(!ids.has(id)||typeof slug!=='string'||slug.length>251||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))continue;
  if(names.has(slug)||/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(slug)){repeated.push({id,slug});continue;}
  names.add(slug);paths.set(id,`assets/${slug}.png`);
 }
 for(const {id,slug} of repeated){
  let suffix=2,name;
  do{
   const tail=`-${suffix++}`;
   name=slug.slice(0,251-tail.length).replace(/-$/,'')+tail;
  }while(names.has(name));
  names.add(name);paths.set(id,`assets/${name}.png`);
 }
 return paths;
}
export async function preparePageExport(service,id,input){
 let prior;
 if(input.existingAssets!==undefined){
  prior=await existingAssetsExportState(service,id,undefined,{...input.existingAssets,includeSnapshot:'true'});
  const scope=prior.existingAssets??prior.snapshot?.existingAssets;
  if(scope&&(prior.pageId!==input.pageId||scope.batchId!==input.existingAssets.batchId))throw service.editError('原交付与本页冻结批次不符',409);
  if(prior.status==='finished')return {delivery:prior};
  if(prior.status==='prepared')return prior.snapshot;
 }
 const project=clone(service.current(id)),page=service.pageFor(project,input.pageId);
 if(input.revision!==project.revision)throw service.editError('工程版本已变化，请重新核对页面后导出。',409);
 let existingAssets;
 if(input.existingAssets!==undefined){
  const {operationId,batchId,scopeDigest}=input.existingAssets??{};
  const batch=project.sceneAssembly?.batches?.find(b=>b.id===batchId&&b.operationId===operationId&&b.pageId===page.id);
  if(!batch?.confirmation?.existingAssets||hash(batch.input)!==scopeDigest)throw service.editError('导出须沿用已有素材的原冻结批次',409);
  assertExistingAssetsScope(service,project,page,batch.confirmation.existingAssets);
  const assembly=service.assemblyState(id,batch.id);
  if(assembly.status!=='complete'||assembly.layout.status!=='pass'||assembly.closeout.status!=='complete'||!matchesExistingAssetsLayout(page,batch,assembly))throw service.editError('原批次的七层装配或整屏审核待核对',409);
  existingAssets={operationId,batchId,scopeDigest};
 }
 const {snapshot,record}=await capturePageExport(service,id,project,page,{existingAssets});
 record.projectBackupDigest=hash(service.current(id));assertCurrent(service,id,record);
 const pending=records(service);
 if(existingAssets){
  await writeDeliveryIndex(service,id,existingAssets,record.id);
  if(prior.id)pending.delete(prior.id);
 }
 while(pending.size>=16)pending.delete(pending.keys().next().value);pending.set(record.id,record);
 return snapshot;
}
export function describePageLayout(project,page,revision=project.revision){
 const layers=page.instances.map((layer,z)=>{
  const group=page.groups?.find(g=>g.id===layer.groupId);
  return {...clone(layer),z,visible:layer.visible!==false,locked:layer.locked===true,effectiveVisible:layer.visible!==false&&group?.visible!==false,effectiveLocked:layer.locked===true||group?.locked===true};
 });
 return {schemaVersion:1,projectId:project.id,projectName:project.name,revision,pageId:page.id,pageName:page.name,pageDigest:hash(page),width:page.width,height:page.height,
  coordinates:{origin:'top-left',unit:'px',rotation:'clockwise-degrees',rotationOrigin:'object-center',order:'back-to-front'},groups:clone(page.groups??[]),layers};
}
export async function capturePageExport(service,id,project,page,{existingAssets,revision=project.revision}={}){
 const projectDigest=pageExportFingerprint(project,page.id),exportId=randomUUID(),issues=[],files=new Map(),assets=[],qualifications=new Map();
 const adopted=!existingAssets&&currentImageAdoption(page,true);
 if(adopted){
  const {nodeId,versionId}=adopted;
  const frozen=await service.layeredImageVersions.layers({projectId:id,pageId:page.id,nodeId,versionId},{design:true});
  const layout={...frozen.layout,revision,adoptedVersionId:versionId};
  const paths=assetPaths({instances:layout.layers},project,frozen.restoration?.list?.rows);
  for(const layer of layout.layers.filter(l=>l.type==='image')){
   const asset=frozen.assets.find(a=>a.versionId===layer.versionId);
   if(!asset||!paths.has(asset.versionId))throw service.editError('采用版素材缺失，请先核对 '+layer.name,409);
   layer.asset=paths.get(asset.versionId);layer.assetStatus='available';
   if(files.has(layer.asset))continue;
   const bytes=await service.layeredImageVersions.asset(id,asset.sha256);
   files.set(layer.asset,bytes);
   assets.push({versionId:asset.versionId,path:layer.asset,outputType:layer.outputType,...(asset.edgeCrop?{edgeCrop:asset.edgeCrop,qualityRule:asset.qualityRule}:{}),sha256:asset.sha256,...pngSize(bytes),png:bytes.toString('base64'),source:'original'});
  }
  const pending=await correctionsFor(service,project,page.id,adopted.componentSource?.versionId);
  for(const fix of pending.filter(x=>!x.resolution))issues.push({kind:'review',message:'修正项待核对 · '+fix.target+' → '+fix.expected});
  const list=frozen.restoration?.list;
  if(list?.rows)files.set('components.md',Buffer.from(table(list.rows)));
  const quality={status:'unreviewed',issues,unreviewed:[],assembly:[],currentBatchIds:[],fonts:'pending-browser-check'};
  const snapshot={id:exportId,projectId:id,pageId:page.id,revision,layout,quality,assets,layerLayoutReview:null,listDigest:list?.sha256??null};
  return {snapshot,record:{...clone({...snapshot,assets:assets.map(({png,...asset})=>asset)}),projectDigest,files}};
 }
 const plan=project.referencePlanning,listing=pageDraft(project,page.id),paths=assetPaths(page,project);
 const layout=describePageLayout(project,page,revision);
 for(const item of layout.layers){
  if(item.type==='image'){
   const layer=item;
   const version=project.versions.find(v=>v.id===layer.versionId&&v.componentId===layer.componentId),component=project.components.find(c=>c.id===layer.componentId);
   const sourceList=(plan?.versions??[]).find(v=>v.digest===version?.generation?.listDigest)??project.componentGeneration?.revisionApprovals?.find(a=>a.digest===version?.generation?.listDigest)?.draft;
   item.outputType=version?.canvasDelivery?.row?.outputType??sourceList?.rows?.find(r=>r.id===version?.generation?.componentId)?.outputType??null;
   item.artworkText=component?.textTreatment?.kind==='artwork'?component.textTreatment.content:sourceList?.artworkTexts?.filter(t=>t.componentId===version?.generation?.componentId).map(t=>t.content).join('\n')||null;
   item.asset=paths.get(layer.versionId);item.assetStatus='available';item.quality=version?.canvasDelivery?'qualified':'unreviewed';item.version=clone(version??null);
   if(version?.generation){
    if(!qualifications.has(version.id))qualifications.set(version.id,checkedQualifiedVersion(service,id,layer.componentId,version.id).then(()=>null,error=>error.message));
    const error=await qualifications.get(version.id);
    if(error)issues.push({kind:'qualification',instanceId:layer.id,versionId:version.id,message:`${layer.name}：${error}`});else item.quality='qualified';
   }
   if(!assets.some(a=>a.versionId===layer.versionId)){
    try{
     if(!version)throw service.editError('组件版本引用缺失');
     const bytes=await service.asset(id,version.id),size=pngSize(bytes),sha256=hash(bytes);
     if(size.width!==version.width||size.height!==version.height||(version.sha256&&sha256!==version.sha256))throw service.editError('原始素材尺寸或摘要不符');
     files.set(item.asset,bytes);assets.push({versionId:version.id,path:item.asset,outputType:item.outputType,sha256,...size,png:bytes.toString('base64'),source:version.derivedFrom?'authorized-derivative':'original',derivedFrom:version.derivedFrom??null});
    }catch(error){issues.push({kind:'asset',instanceId:layer.id,versionId:layer.versionId,message:`${layer.name}：${error.message}`});}
   }
   if(!files.has(item.asset))item.assetStatus='missing-or-invalid';
  }
 }
 const assembly=(project.sceneAssembly?.batches??[]).filter(b=>b.pageId===page.id).map(b=>service.assemblyState(id,b.id));
 const applicable=assembly.filter(s=>project.sceneAssembly.batches.find(b=>b.id===s.batchId)?.listDigest===listing?.digest);
 const plannedMissing=(listing?.rows??[]).filter(row=>!layout.layers.some(l=>l.type==='image'&&((l.version?.generation?.listDigest===listing.digest&&l.version.generation.componentId===row.id)||applicable.some(s=>s.members.some(m=>m.componentId===row.id&&m.instanceId===l.id&&m.status==='placed')))));
 layout.ordinaryTexts=(listing?.ordinaryTexts??[]).map((text,i)=>{
  const textRef=`${listing.digest}:T${String(i+1).padStart(3,'0')}`,association=applicable.flatMap(s=>s.texts).find(t=>t.textRef===textRef&&t.status==='placed');
  if(!association)issues.push({kind:'text-association',textRef,message:`普通文字待明确关联：${text.content}`});
  return {...clone(text),textRef,instanceId:association?.instanceId??null};
 });
 layout.artworkTexts=clone(listing?.artworkTexts??[]);
 for(const row of plannedMissing)issues.push({kind:'component',componentId:row.id,message:`清单成员待交付：${row.name}`});
 const candidates=(listing?applicable:assembly).filter(batch=>!executionStopped(project,'batch',batch.batchId)),reviewed=[...candidates].reverse().find(batch=>coversReviewedPage(project,batch,page)),currentAssembly=reviewed?[reviewed]:candidates;
 for(const batch of currentAssembly)if(batch.status==='partial')issues.push({kind:'assembly',batchId:batch.batchId,message:'该批次尚有缺件、待关联文字或待装配成员'});
 const unreviewed=layout.layers.filter(l=>l.type==='image'&&l.quality==='unreviewed').map(l=>({kind:'review',instanceId:l.id,versionId:l.versionId,message:`组件待审核：${l.name}`}));
 const quality={status:issues.length?'partial':reviewed&&!unreviewed.length?'qualified':'unreviewed',issues,unreviewed,assembly,currentBatchIds:currentAssembly.map(b=>b.batchId),fonts:'pending-browser-check'};
 if(listing)files.set('components.md',Buffer.from(table(listing.rows)));
 const layerLayoutReview=layerReviewState(project,page);
 if(layerLayoutReview&&issues.some(issue=>issue.kind==='asset'))layerLayoutReview.status='missing';
 const snapshot={id:exportId,projectId:id,pageId:page.id,revision,layout,quality,assets,layerLayoutReview,listDigest:listing?.digest??null,...(existingAssets?{existingAssets}:{})};
 const record={...clone({...snapshot,assets:assets.map(({png,...asset})=>asset)}),projectDigest,files};
 return {snapshot,record};
}
export async function finishPageExport(service,id,input){
 const record=records(service).get(input.exportId);
 if(!record||record.projectId!==id)throw service.editError('导出快照已失效，请重新导出。',404);
 if(input.includeProjectBackup!==undefined&&typeof input.includeProjectBackup!=='boolean')throw service.editError('请选择是否附上完整工程备份');
 if(record.result){
  if(record.result.includeOriginals!==(input.includeOriginals===true))throw service.editError('本次交付已按原选项完成，请重新导出以调整高清素材范围。',409);
  if(record.result.files.includes('project.layerscene.json')!==(input.includeProjectBackup===true))throw service.editError('本次交付已按原选项完成，请重新导出以调整工程备份范围。',409);
  return clone(record.result);
 }
 assertCurrent(service,id,record);
 const {files,quality,assets}=await buildPageExportFiles(service,id,record,input);
 const root=join(service.directory(id),'exports'),destination=join(root,record.id);
 let temp;
 try{
  await mkdir(root,{recursive:true});
  temp=await mkdtemp(join(root,`.pending-${record.id}-`));
  await writePageExportFiles(temp,files);
  assertCurrent(service,id,record);
  const occupied=await lstat(destination).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
  if(occupied)throw service.editError('导出失败：目标目录已被占用。已有文件保留，请核对后重试本次导出。',500);
  await rename(temp,destination);
 }catch(error){
  if(temp)await rm(temp,{recursive:true,force:true}).catch(()=>{});
  if(error.status)throw error;
  throw service.editError(`导出失败：${error.code??error.message}。已有交付与当前编辑保留，请核对后重试原导出。`,500);
 }
 record.result={id:record.id,pageId:record.pageId,revision:record.revision,pageDigest:record.layout.pageDigest,quality,directory:destination,
  includeOriginals:input.includeOriginals===true,assets:assets.map(({path,versionId,width,height})=>({path,versionId,width,height})),files:[...files.keys()]};
 record.files.clear();
 if(record.existingAssets)await writeDeliveryIndex(service,id,record.existingAssets,record.id,true);
 return clone(record.result);
}
export function checkedPageFonts(service,layout,fonts){
 const textLayers=layout.layers.filter(layer=>layer.type==='text');
 if(!Array.isArray(fonts)||fonts.length!==textLayers.length)throw service.editError('字体依赖核对不完整，请重新导出');
 return textLayers.map(({id,style:{fontFamily}})=>{
  const font=fonts.find(value=>value?.instanceId===id&&value.fontFamily===fontFamily&&typeof value.available==='boolean');
  if(!font)throw service.editError('字体依赖核对不完整，请重新导出');
  return {instanceId:id,fontFamily,available:font.available};
 });
}

export function checkedPagePreview(service,layout,input){
 const png=Buffer.from(typeof input.png==='string'?input.png:'','base64'),size=pngSize(png);
 if(size.width!==layout.width||size.height!==layout.height)throw service.editError('预览尺寸与冻结页面不一致');
 checkedPageFonts(service,layout,input.fonts);
 return png;
}

// 素材版本可复用在不同大小的图层上。按输出路径关联 PNG，保留版本标识供溯源。
export function exportDesignComponents(layers,originals,files,includeOriginals=false,textureSize){
 const names=new Set(files.keys()),assets=[],variants=new Map();
 const sources=new Map(originals.map(asset=>[asset.versionId,{asset,bytes:files.get(asset.path)}]));
 for(const {asset,bytes} of sources.values()){
  files.delete(asset.path);
  if(includeOriginals)files.set(asset.path.replace(/^assets\//,'originals/'),bytes);
 }
 const output=layers.map(layer=>{
  const source=layer.type==='image'&&sources.get(layer.versionId);
  if(!source)return layer;
  const {asset,bytes}=source,size=componentPixelSize(layer.width,layer.height);
  const {width,height}=textureSize?textureSize(asset,layer,size):size;
  const cover=layer.imageFit==='cover',key=JSON.stringify([layer.versionId,width,height,cover]);
  let path=variants.get(key);
  if(!path){
   path=asset.path;
   if(files.has(path)){
    const stem=path.slice(0,-4);
    for(let i=1;names.has(path);i++){
     const suffix='-'+width+'x'+height+(i===1?'':'-'+i);
     path=stem.slice(0,258-suffix.length).replace(/-$/,'')+suffix+'.png';
    }
   }
   const png=designComponentPng(bytes,width,height,cover);
   names.add(path);variants.set(key,path);files.set(path,png);
   const original={width:asset.width,height:asset.height,sha256:asset.sha256,
    ...(includeOriginals?{path:asset.path.replace(/^assets\//,'originals/')}:{})};
   assets.push({...asset,path,width,height,sha256:hash(png),original});
  }
  // 共用贴图只决定取样分辨率。设计布局和裁边补偿继续使用每个实例自身的显示框。
  return textureSize||asset.edgeCrop?{...layer,asset:path}:{...layer,width,height,asset:path};
 });
 return {layers:output,assets};
}

export async function buildPageExportFiles(service,id,record,input){
 if(input.includeOriginals!==undefined&&typeof input.includeOriginals!=='boolean')throw service.editError('请选择是否附带高清原始素材。');
 const png=checkedPagePreview(service,record.layout,input);
 if(record.existingAssets){
  if(input.includeProjectBackup!==true)throw service.editError('已有素材交付需要本次确认的完整工程备份',409);
  const attempt=hash({png:hash(png),fonts:input.fonts});
  if(record.finishInput&&record.finishInput!==attempt)throw service.editError('原交付已核对其他预览或字体，请继续原确认',409);
  record.finishInput=attempt;
 }
 const quality=clone(record.quality);quality.fonts=clone(input.fonts);
 for(const font of input.fonts)if(!font.available)quality.issues.push({kind:'font',instanceId:font.instanceId,fontFamily:font.fontFamily,message:`缺失字体：${font.fontFamily}；预览使用浏览器替代字体`});
 if(quality.issues.length)quality.status='partial';
 const files=new Map(record.files);
 const {layers,assets}=exportDesignComponents(record.layout.layers,record.assets,files,input.includeOriginals);
 files.set('preview.png',png);
 const layout=deliveryLayout({...record.layout,layers,assets,quality,listDigest:record.listDigest});
 files.set('layout.json',Buffer.from(JSON.stringify(layout,null,2)));
 files.set(guidePath,Buffer.from(programGuide(layout)));
 let projectBackup;
 if(input.includeProjectBackup===true){
  assertBackupCurrent(service,id,record);
  // finishPageExport 已持有工程操作锁，直接复用打包边界，避免再次取得同一把锁。
  const archive=await backupProject(service,id);
  assertCurrent(service,id,record);
  assertBackupCurrent(service,id,record);
  files.set('project.layerscene.json',Buffer.from(JSON.stringify(archive)));
  projectBackup={path:'project.layerscene.json',archiveId:archive.id,digest:archive.digest,revision:record.revision,scope:'whole-project'};
 }
 const manifest={schemaVersion:1,guide:guidePath,exportId:record.id,projectId:id,pageId:record.pageId,revision:record.revision,pageDigest:record.layout.pageDigest,listDigest:record.listDigest,quality,
  requiredFeatures:layout.requiredFeatures,...(projectBackup?{projectBackup}:{}),...(record.existingAssets?{existingAssets:record.existingAssets}:{}),
  preview:{path:'preview.png',kind:'browser-composite',background:'transparent',missingAssets:'omitted-and-reported'},assets,files:fileEntries(files)};
 files.set('manifest.json',Buffer.from(JSON.stringify(manifest,null,2)));
 return {files,quality,assets};
}
const fileEntries=files=>[...files].map(([path,bytes])=>({path,sha256:hash(bytes),bytes:bytes.length}));

export function selectionPackage(project,page,sources,{includeOriginals=false,source,fullLayout,controls=fullLayout?.controls}={}){
 const files=new Map(),originals=[],paths=assetPaths(page,project);
 const layout=describePageLayout(project,page);
 for(const {versionId,bytes,edgeCrop} of sources){
  const path=paths.get(versionId);
  files.set(path,bytes);
  originals.push({versionId,path,...pngSize(bytes),sha256:hash(bytes),...(edgeCrop?{edgeCrop}:{})});
 }
 const output=exportDesignComponents(layout.layers,originals,files,includeOriginals);
 const selected=deliveryLayout({...layout,...output,source},controls);
 const view=fullLayout&&deliveryPageData({description:fullLayout}).view;
 files.set('layout.json',Buffer.from(JSON.stringify(selected,null,2)));
 files.set(guidePath,Buffer.from(programGuide(selected,undefined,view)));
 const manifest={schemaVersion:1,guide:guidePath,projectId:project.id,pageId:page.id,revision:project.revision,
  pageDigest:layout.pageDigest,source,requiredFeatures:selected.requiredFeatures,assets:output.assets,files:fileEntries(files)};
 files.set('manifest.json',Buffer.from(JSON.stringify(manifest,null,2)));
 return zipFiles(files);
}

export async function exportLibrarySelection(service,id,{pageId,revision,versionIds,includeOriginals}){
 const project=clone(service.current(id)),page=service.pageFor(project,pageId);
 const selected=new Set(Array.isArray(versionIds)?versionIds:[]);
 if(!selected.size||selected.size!==versionIds.length)throw service.editError('请勾选组件版本。');
 const versions=componentLibraryVersions(project).filter(v=>selected.has(v.id)&&!project.libraryTrash?.includes(v.id));
 if(versions.length!==selected.size)throw service.editError('组件版本已变化，请重新选择。',409);
 const record={revision,pageId,projectDigest:pageExportFingerprint(project,pageId)};
 assertCurrent(service,id,record);
 const instances=page.instances.filter(l=>l.type==='image'&&selected.has(l.versionId));
 const controls=new Set(instances.map(l=>l.controlId).filter(Boolean));
 const layers=page.instances.filter(l=>l.type==='image'?selected.has(l.versionId):controls.has(l.controlId));
 const groups=page.groups?.filter(g=>layers.some(l=>l.groupId===g.id))??[];
 const sources=[];
 for(const version of versions){
  const bytes=await service.asset(id,version.id),size=pngSize(bytes);
  if(size.width!==version.width||size.height!==version.height||version.sha256&&version.sha256!==hash(bytes))
   throw service.editError('所选原始素材尺寸或摘要不符，请恢复原件后重试。',409);
  sources.push({versionId:version.id,bytes});
  if(!instances.some(l=>l.versionId===version.id)){
   const component=project.components.find(c=>c.id===version.componentId);
   layers.push({type:'image',id:'unplaced-'+version.id,componentId:version.componentId,name:component?.displayName??component?.name,
    versionId:version.id,...size,x:null,y:null,rotation:0,unplaced:true});
  }
 }
 assertCurrent(service,id,record);
 const fullLayout=deliveryLayout(describePageLayout(project,page));
 return selectionPackage(project,{id:page.id,name:page.name,width:page.width,height:page.height,instances:layers,groups},sources,{includeOriginals:includeOriginals===true,fullLayout});
}
export async function writePageExportFiles(directory,files){
 await mkdir([...files.keys()].some(path=>path.startsWith('assets/'))?join(directory,'assets'):directory,{recursive:true});
 if([...files.keys()].some(path=>path.startsWith('originals/')))await mkdir(join(directory,'originals'),{recursive:true});
 for(const [path,bytes] of files){
  const spec=path.match(/^(assets|originals)\/(\d+x\d+(?:_\d+)?)\//);
  if(spec)await mkdir(join(directory,spec[1],spec[2]),{recursive:true});
  await writeFile(join(directory,path),bytes,{flag:'wx'});
 }
}
async function deliveryManifest(service,id,exportId){
 if(!exportIdPattern.test(exportId))throw service.editError('导出标识无效',404);
 const directory=exportDirectory(service,id,exportId);
 let text;
 try{text=await readFile(join(directory,'manifest.json'),'utf8');}
 catch(error){
  if(error.code!=='ENOENT')throw error;
  try{await stat(directory);}
  catch(missing){if(missing.code==='ENOENT')return null;throw missing;}
  throw service.editError('原交付目录存在，清单待核对',409);
 }
 let manifest;
 try{manifest=JSON.parse(text);}catch{throw service.editError('原交付清单无法读取，请核对原目录',409);}
 if(manifest.exportId!==exportId||manifest.projectId!==id||!Array.isArray(manifest.files)||!manifest.files.every(f=>f&&exportPathPattern.test(f.path)&&Number.isSafeInteger(f.bytes)&&f.bytes>0))throw service.editError('原交付清单待核对',409);
 return {directory,manifest};
}

async function previousDeliveryId(service,id,expected){
 const root=join(service.directory(id),'exports');
 const entries=await readdir(root,{withFileTypes:true}).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
 const matching=[];
 for(const entry of entries){
  if(!entry.isDirectory()||!exportIdPattern.test(entry.name))continue;
  let manifest;
  try{manifest=JSON.parse(await readFile(join(root,entry.name,'manifest.json'),'utf8'));}
  catch(error){if(error.code==='ENOENT'||error instanceof SyntaxError)continue;throw error;}
  if(manifest?.existingAssets?.operationId!==expected.operationId)continue;
  if(!matchesDeliveryScope(manifest.existingAssets,expected))throw service.editError('原交付回执与冻结范围不符',409);
  matching.push(entry.name);
 }
 if(matching.length>1)throw service.editError('存在多个原交付回执，请核对原目录',409);
 return matching[0];
}
export async function existingAssetsExportState(service,id,exportId,expected){
 assertDeliveryScope(service,expected);
 const index=await readDeliveryIndex(service,id,expected);
 exportId??=index?.exportId??await previousDeliveryId(service,id,expected);
 if(!exportId)return {status:'not_started'};
 const saved=await deliveryManifest(service,id,exportId);
 if(saved){
  const {directory,manifest}=saved;
  if(!matchesDeliveryScope(manifest.existingAssets,expected)||!manifest.projectBackup)throw service.editError('交付回执与原已有素材批次不符',409);
  await Promise.all(manifest.files.map(async file=>{
   const entry=await stat(join(directory,file.path)).catch(()=>null);
   if(!entry?.isFile()||entry.size!==file.bytes)throw service.editError('原交付文件待恢复：'+file.path,409);
   if(manifest.guide===guidePath&&hash(await readFile(join(directory,file.path)))!==file.sha256)
    throw service.editError('原交付文件摘要不符：'+file.path,409);
  }));
  const {pageId,revision,pageDigest,listDigest,quality,existingAssets}=manifest;
  return {status:'finished',id:exportId,pageId,revision,pageDigest,listDigest,quality:quality.status,existingAssets,directory,guide:manifest.guide,files:[...manifest.files.map(f=>f.path),'manifest.json']};
 }
 if(index?.exportId===exportId&&index.finished)throw service.editError('已完成的原交付目录待恢复',409);
 const record=records(service).get(exportId);
 if(!record)return {status:'expired',id:exportId};
 if(record.projectId!==id||!matchesDeliveryScope(record.existingAssets,expected)||record.result)throw service.editError('原快照的交付或冻结归属待核对',409);
 try{assertCurrent(service,id,record);assertBackupCurrent(service,id,record);}
 catch(error){if(error.status!==409)throw error;return {status:'expired',id:exportId};}
  const snapshot=expected.includeSnapshot==='true'?{
  id:record.id,projectId:record.projectId,pageId:record.pageId,revision:record.revision,layout:record.layout,quality:record.quality,listDigest:record.listDigest,existingAssets:record.existingAssets,
  assets:record.assets.map(asset=>({...asset,png:record.files.get(asset.path)?.toString('base64')}))
 }:undefined;
 return {status:'prepared',id:record.id,pageId:record.pageId,revision:record.revision,...(snapshot?{snapshot}:{})};
}

export async function verifyExistingAssetsExportFile(service,id,exportId,path){
 if(!exportPathPattern.test(path))throw service.editError('导出文件标识无效',404);
 const result=await deliveryManifest(service,id,exportId),manifest=result?.manifest;
 if(!manifest?.existingAssets||!manifest.projectBackup||path!=='manifest.json'&&!manifest.files.some(f=>f.path===path))throw service.editError('本次交付文件不可用',404);
}

export async function exportFile(service,id,exportId,path){
 if(!exportIdPattern.test(exportId)||!exportPathPattern.test(path))throw service.editError('导出文件标识无效',404);
 const root=exportDirectory(service,id,exportId);
 try{
  await readFile(join(root,'manifest.json'));
  return {bytes:await readFile(join(root,path)),type:path.endsWith('.png')?'image/png':path.endsWith('.json')?'application/json':'text/markdown; charset=utf-8'};
 }catch{throw service.editError('导出文件不可用，请重新导出。',404);}
}
