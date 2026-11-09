import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { pngSize } from './png.js';
import { pageDraft } from './page-state.js';
import { checkedQualifiedVersion } from './version-reuse.js';
import { backupProject } from './portable-project.js';
import { executionStopped } from './unstarted-batch-retirement.js';

const hash=value=>createHash('sha256').update(Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex');
const clone=value=>structuredClone(value);
function fingerprint(project,pageId){
 const page=project.pages.find(p=>p.id===pageId),ids=new Set(page?.instances.filter(l=>l.type==='image').map(l=>l.versionId));
 return hash({revision:project.revision,page,versions:project.versions.filter(v=>ids.has(v.id)),components:project.components.filter(c=>page?.instances.some(l=>l.componentId===c.id)),
  lists:(project.referencePlanning?.versions??[]).filter(v=>v.basis?.pageId===pageId),draft:project.referencePlanning?.draft?.basis?.pageId===pageId?project.referencePlanning.draft:null,listDigest:pageDraft(project,pageId)?.digest??null,
  batches:(project.sceneAssembly?.batches??[]).filter(b=>b.pageId===pageId),tasks:(project.componentGeneration?.tasks??[]).filter(t=>t.pageId===pageId)});
}
const states=new WeakMap();
function records(service){if(!states.has(service))states.set(service,new Map());return states.get(service);}
const table=rows=>['| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |','| --- | --- | --- | --- | --- |',...rows.map(r=>`| ${r.id} | ${r.name} | ${r.description} | ${r.outputType} | ${r.englishName} |`)].join('\n')+'\n';
function assertCurrent(service,id,record){
 const current=service.current(id);
 if(current.revision!==record.revision||fingerprint(current,record.pageId)!==record.projectDigest)throw service.editError('工程已变化，请重新导出当前页面；当前编辑已保留。',409);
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
export async function preparePageExport(service,id,input){
 const project=clone(service.current(id)),page=service.pageFor(project,input.pageId);
 if(input.revision!==project.revision)throw service.editError('工程版本已变化，请刷新当前页面后重新导出。',409);
 const projectDigest=fingerprint(project,page.id),exportId=randomUUID(),issues=[],files=new Map(),assets=[],qualifications=new Map();
 const plan=project.referencePlanning,listing=pageDraft(project,page.id);
 const layout={schemaVersion:1,projectId:id,projectName:project.name,revision:project.revision,pageId:page.id,pageName:page.name,pageDigest:hash(page),width:page.width,height:page.height,
  coordinates:{origin:'top-left',unit:'px',rotation:'clockwise-degrees',rotationOrigin:'object-center',order:'back-to-front'},groups:clone(page.groups??[]),layers:[]};
 for(const [z,layer] of page.instances.entries()){
  const group=page.groups?.find(g=>g.id===layer.groupId),item={...clone(layer),z,visible:layer.visible!==false,locked:layer.locked===true,effectiveVisible:layer.visible!==false&&group?.visible!==false,effectiveLocked:layer.locked===true||group?.locked===true};
  if(layer.type==='image'){
   const version=project.versions.find(v=>v.id===layer.versionId&&v.componentId===layer.componentId),component=project.components.find(c=>c.id===layer.componentId);
   const sourceList=(plan?.versions??[]).find(v=>v.digest===version?.generation?.listDigest)??project.componentGeneration?.revisionApprovals?.find(a=>a.digest===version?.generation?.listDigest)?.draft;
   item.outputType=sourceList?.rows?.find(r=>r.id===version?.generation?.componentId)?.outputType??null;
   item.artworkText=component?.textTreatment?.kind==='artwork'?component.textTreatment.content:sourceList?.artworkTexts?.filter(t=>t.componentId===version?.generation?.componentId).map(t=>t.content).join('\n')||null;
   item.asset=`assets/${layer.versionId}.png`;item.assetStatus='available';item.quality='unreviewed';item.version=clone(version??null);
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
  layout.layers.push(item);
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
 const result={id:exportId,projectId:id,pageId:page.id,revision:project.revision,layout,quality,assets,listDigest:listing?.digest??null};
 const record={...clone({...result,assets:assets.map(({png,...asset})=>asset)}),projectDigest,projectBackupDigest:hash(service.current(id)),files};assertCurrent(service,id,record);
 const pending=records(service);while(pending.size>=16)pending.delete(pending.keys().next().value);pending.set(exportId,record);
 return result;
}
export async function finishPageExport(service,id,input){
 const record=records(service).get(input.exportId);
 if(!record||record.projectId!==id)throw service.editError('导出快照已失效，请重新导出。',404);
 if(input.includeProjectBackup!==undefined&&typeof input.includeProjectBackup!=='boolean')throw service.editError('请选择是否附上完整工程备份');
 if(record.result){
  if(record.result.files.includes('project.layerscene.json')!==(input.includeProjectBackup===true))throw service.editError('本次交付已按原选项完成，请重新导出以调整工程备份范围。',409);
  return clone(record.result);
 }
 assertCurrent(service,id,record);
 const png=Buffer.from(input.png??'','base64'),size=pngSize(png);
 if(size.width!==record.layout.width||size.height!==record.layout.height)throw service.editError('预览尺寸与冻结页面不一致');
 const textLayers=record.layout.layers.filter(l=>l.type==='text');
 if(!Array.isArray(input.fonts)||input.fonts.length!==textLayers.length||textLayers.some(l=>!input.fonts.some(f=>f.instanceId===l.id&&f.fontFamily===l.style.fontFamily&&typeof f.available==='boolean')))throw service.editError('字体依赖核对不完整，请重新导出');
 const quality=clone(record.quality);quality.fonts=clone(input.fonts);
 for(const font of input.fonts)if(!font.available)quality.issues.push({kind:'font',instanceId:font.instanceId,fontFamily:font.fontFamily,message:`缺失字体：${font.fontFamily}；预览使用浏览器替代字体`});
 if(quality.issues.length)quality.status='partial';
 const files=new Map(record.files);files.set('preview.png',png);
 files.set('layout.json',Buffer.from(JSON.stringify({...record.layout,quality,listDigest:record.listDigest},null,2)));
 let projectBackup;
 if(input.includeProjectBackup===true){
  if(hash(service.current(id))!==record.projectBackupDigest)throw service.editError('工程记录已变化，请重新导出当前界面与完整工程备份；当前编辑已保留。',409);
  // finishPageExport 已持有工程操作锁，直接复用打包边界，避免再次取得同一把锁。
  const archive=await backupProject(service,id);
  assertCurrent(service,id,record);
  if(hash(service.current(id))!==record.projectBackupDigest)throw service.editError('工程记录已变化，请重新导出当前界面与完整工程备份；当前编辑已保留。',409);
  files.set('project.layerscene.json',Buffer.from(JSON.stringify(archive)));
  projectBackup={path:'project.layerscene.json',archiveId:archive.id,digest:archive.digest,revision:record.revision,scope:'whole-project'};
 }
 const manifest={schemaVersion:1,exportId:record.id,projectId:id,pageId:record.pageId,revision:record.revision,pageDigest:record.layout.pageDigest,listDigest:record.listDigest,quality,
  ...(projectBackup?{projectBackup}:{}),
  preview:{path:'preview.png',kind:'browser-composite',background:'transparent',missingAssets:'omitted-and-reported'},assets:record.assets.map(({png,...asset})=>asset),files:[...files].map(([path,bytes])=>({path,sha256:hash(bytes),bytes:bytes.length}))};
 files.set('manifest.json',Buffer.from(JSON.stringify(manifest,null,2)));
 const root=join(service.directory(id),'exports'),temp=join(root,`.pending-${record.id}`),destination=join(root,record.id);
 try{
  await mkdir(join(temp,'assets'),{recursive:true});
  for(const [path,bytes] of files)await writeFile(join(temp,path),bytes,{flag:'wx'});
  assertCurrent(service,id,record);
  await rename(temp,destination);
 }catch(error){if(error.status)throw error;throw service.editError(`导出失败：${error.code??error.message}。已有交付与当前编辑保留，请重新导出。`,500);}
 record.result={id:record.id,pageId:record.pageId,revision:record.revision,pageDigest:record.layout.pageDigest,quality,directory:destination,files:[...files.keys()]};
 record.files.clear();
 return clone(record.result);
}
export async function exportFile(service,id,exportId,path){
 service.directory(id);
 if(!/^[0-9a-f-]{36}$/.test(exportId)||!(/^(layout|manifest)\.json$|^project\.layerscene\.json$|^preview\.png$|^components\.md$|^assets\/[0-9a-f-]{36}\.png$/.test(path)))throw service.editError('导出文件标识无效',404);
 const root=join(service.directory(id),'exports',exportId);
 try{
  await readFile(join(root,'manifest.json'));
  return {bytes:await readFile(join(root,path)),type:path.endsWith('.png')?'image/png':path.endsWith('.json')?'application/json':'text/markdown; charset=utf-8'};
 }catch{throw service.editError('导出文件不可用，请重新导出。',404);}
}
