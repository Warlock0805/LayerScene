import {observationEvidence,restorationBasis} from './component-list-evidence.js';
import {layerCapabilities} from './project-features.js';
import {deliveryControls} from './program-guide.js';
import {paletteIsCurrent} from './production-palette.js';
import {assemblyList,productionMembers} from '../../public/editor/creative-scope.js';
import {componentStyleId,effectiveProjectStyle} from './project-creative.js';
import {isDeepStrictEqual} from 'node:util';
import {instanceState,stateFields} from './instance-presentation.js';
import {createHash} from 'node:crypto';
import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {imageLimit,readSource,textLimit,validId} from './canvas-sources.js';
import {selectedProjectLayout,storeVerifiedProjectFile} from './project-batch-attachments.js';
import {restorationTextLayer,stableId} from './batch-workbench-layout.js';
import {removeDegenerateGroups} from '../../public/editor/layer-organization.js';
import {layersOnCanvas,observedPlacement,sourceToCanvas} from './canvas-assembly.js';
import {componentPng,edgeDefinition,edgePolicy,pngSize,samplePng} from './png.js';
import {trimMode} from './png-alpha-bounds.js';
import {popupComposition,isPopupForeground} from './restoration-popup.js';
import {decodeImportImage} from './import-image-decode.js';
import {restoreValues,applyFrozenPopup} from './creative-corrections.js';
import {applyProgress} from './progress-fill.js';
import {artworkMetrics,fitArtwork,needsArtworkFit} from './restoration-fit.js';
import {preserveRestorationEdits} from './restoration-edits.js';
import {protectedBindings,applyProtectedBindings,resolveProtectedRestoration} from './protected-restoration.js';
import {preferredBytes,preferredVersion} from './preferred-version.js';
import {appendInstances,componentPlacements,goldTitle,legacySegment,reviewedLocal,sourceTextStyle} from './restoration-details.js';
import {imageVersionCanvas} from './image-version-canvas.js';
import {isImageVersionNodeDeleted} from './page-state.js';
import {writeLayeredImageVersionSnapshot} from './image-version-layered.js';
import {describePageLayout,selectionPackage} from './page-export.js';
import {overlaps,suggestOrder} from './restoration-order.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const pngDigest=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const base='/api/canvas/component-restoration';

function applyObservedState(layer,detail){
 const state=instanceState(detail);
 if(!Object.keys(state).length)return;
 for(const k of stateFields)delete layer[k];
 Object.assign(layer,state);
 if(layer.restorationMember&&state.placementId)layer.restorationMember={...layer.restorationMember,placementId:state.placementId};
}

function applyObservedText(layer,texts){
 const matches=texts.filter(t=>t.placementId&&t.placementId===layer.placementId||
  t.referenceBBox&&isDeepStrictEqual(t.referenceBBox,layer.restorationText?.referenceBBox));
 if(matches.length===1)applyObservedState(layer,matches[0]);
}

function stackingIssues(selected,texts,popup){
 const foreground=layer=>isPopupForeground(popup,layer.componentId,layer.textIndex);
 const layers=[...selected.map(({row,referenceBBox,z})=>({name:row.name,componentId:row.id,referenceBBox,z})),
  ...texts.flatMap(({content,referenceBBox,z},textIndex)=>content?[{name:content,textIndex,referenceBBox,z}]:[])]
  .filter(layer=>layer.referenceBBox);
 const issues=new Map();
 for(const [index,first] of layers.entries())for(const second of layers.slice(index+1)){
  if(popup&&foreground(first)!==foreground(second))continue;
  if(!overlaps(first.referenceBBox,second.referenceBBox))continue;
  for(const [layer,other] of [[first,second],[second,first]]){
   if(layer.z!==undefined&&layer.z!==other.z)continue;
   const {name,componentId,textIndex}=layer;
   if(!issues.has(layer))issues.set(layer,{name,componentId,textIndex,layerOrder:true,
    reason:'与「'+other.name+'」重叠，层序待核对。请按原图填写从底层到顶层的顺序。'});
  }
 }
 return [...issues.values()];
}

export function createProjectComponentRestoration(service,observations,reuse,components,{production,attachments,layeredImageVersions}){
 const error=(message,status=409)=>service.editError(message,status);
 function scope({projectId,pageId,sourceVersionId,componentRevision}){
  if(![projectId,pageId,sourceVersionId,componentRevision].every(validId))throw error('请选择当前界面、图版和清单修订。',400);
  return {projectId,pageId,sourceVersionId,componentRevision};
 }
 const directory=({projectId,pageId,sourceVersionId,componentRevision})=>
  join(service.directory(projectId),'reviewed-components',pageId,sourceVersionId,componentRevision);
 const query=input=>new URLSearchParams(input);
 async function assetBytes(target,digest){
  const path=directory(target);
  const bytes=await readSource(service,join(path,digest+'.png'),imageLimit,path);
  if(sha(bytes)!==digest)throw error('工程内已采用的 PNG 摘要已变化，请核对原复用回执。');
  return bytes;
 }
 async function recorded(target){
  const path=directory(target);
  const names=await readdir(path).catch(cause=>{if(cause.code!=='ENOENT')throw cause;return [];});
  const records=await Promise.all(names.filter(name=>name.endsWith('.json')&&validId(name.slice(0,-5))).map(async name=>
   JSON.parse(await readSource(service,join(path,name),textLimit,path))));
  return records.sort((a,b)=>a.claimedAt.localeCompare(b.claimedAt)||a.requestId.localeCompare(b.requestId));
 }

 async function reconnect(batchId,requestId,{request,reused}){
  if(!reused||!request.projectTarget?.revisionId)return;
  const {projectTarget,listEntryId,claimedAt}=request;
  const target=scope({...projectTarget,componentRevision:projectTarget.revisionId});
  const path=directory(target);
  return service.candidateOperation(target.projectId,async()=>{
   await reuse.projectSource(projectTarget);
   const previous=(await recorded(target)).find(record=>record.requestId===requestId);
   if(previous){
    for(const asset of previous.assets)await assetBytes(target,asset.sha256);
    return previous;
   }
   const {pages:[page]}=await components.read(batchId,{listEntryId});
   const assets=[];
   for(const {componentId,artifactId,sha256} of reused){
    const {asset,bytes}=await components.delivery(batchId,{listEntryId,componentId,artifactId},{verifiedPage:page});
    if(sha(bytes)!==sha256)throw error(`${componentId} 原审核 PNG 的摘要已变化。`);
    pngSize(bytes);
    await storeVerifiedProjectFile(service,path,sha256+'.png',bytes);
    assets.push({componentId,artifactId,sha256,path:asset.path,recordPath:asset.recordPath,review:asset.review,
     originalRequestId:asset.requestId,attemptId:asset.attemptId});
   }
   const record={batchId,itemId:request.itemId,listEntryId,requestId,approvalId:request.approvalId,claimedAt,
    sourceSha256:projectTarget.sourceSha256,listSha256:projectTarget.listSha256,assets};
   await storeVerifiedProjectFile(service,path,requestId+'.json',Buffer.from(JSON.stringify(record)));
   return record;
  });
 }

 async function image(input){
  const target=scope(input),{sha256}=input;
  if(!pngDigest(sha256))throw error('请选择原界面已采用的 PNG。',400);
  const {source,list}=await observations.inspect(target);
  if(!(await recorded(target)).some(record=>record.sourceSha256===source.sha256&&record.listSha256===list.listSha256&&
   record.assets.some(asset=>asset.sha256===sha256&&list.rows.some(row=>row.id===asset.componentId))))
   throw error('此 PNG 暂未回接到所选界面和清单。',404);
  return assetBytes(target,sha256);
 }

 async function inspect(input,{history=false,frozen,trimming=trimMode.connected}={}){
  const target=scope(input),prepared=history?await observations.inspect(target):await observations.prepare(target);
  applyFrozenPopup(prepared,frozen);
  const {source,list,listFileStatus}=prepared;
  const originals=listFileStatus==='verified'&&!list.archived?await reuse.sourcePages(prepared):[];
  const saved=(await recorded(target)).filter(record=>record.sourceSha256===source.sha256&&record.listSha256===list.listSha256);
  const executions=new Map(originals.flatMap(({record})=>(record.chatExecution??[]).filter(entry=>{
   const frozen=entry.scope?.projectTarget;
   return frozen?.projectId===target.projectId&&frozen.pageId===target.pageId&&frozen.sourceVersionId===source.id&&
    frozen.revisionId===list.id;
  }).map(entry=>[entry.requestId,entry])));
  const verified=new Map();
  const expanded=assemblyList(list);
  const members=await Promise.all(expanded.rows.map(async row=>{
   const origin=originals.flatMap(({record,page})=>{
    const found=page.members.find(member=>member.id===row.id);
    if(!found)return [];
    return [{batchId:record.id,itemId:page.itemId,listEntryId:page.listEntryId,name:record.name,
     status:found.status,reason:found.reason,artifacts:found.artifacts.map(asset=>{
      const decision=found.decisions.find(value=>value.artifactId===asset.id);
      return {id:asset.id,kind:asset.kind,path:asset.path,recordPath:asset.recordPath,reason:asset.reason,
       sha256:asset.sha256,imageUrl:asset.imageUrl,decision};
     })}];
   });
   const history=saved.flatMap(({assets,...record})=>assets.filter(asset=>asset.componentId===row.id).map(asset=>{
    const receipt=executions.get(record.requestId);
    return {...record,...asset,...(list.archived?{archived:true}:{}),receiptStatus:receipt?.status,imageUrl:`${base}/image?${query({...target,sha256:asset.sha256})}` };
   }));
   const adopted=history.at(-1);
   const failed=[...executions.values()].findLast(entry=>entry.scope.componentIds.includes(row.id)&&['failed','rejected'].includes(entry.status));
   let reason=failed?.reason??(failed?.status==='rejected'?'宿主拒绝发送原复用请求。':null)??origin.find(value=>value.reason)?.reason??null;
   const reviewed=origin.some(value=>['pending-review','adopted'].includes(value.status)&&
    value.artifacts.some(asset=>asset.kind==='qualified'&&asset.decision?.verdict!=='reject'));
   let status=reviewed?'reviewed':
    origin.some(value=>value.status==='pending-review')?'candidate':
    origin.some(value=>value.status==='unverified')?'invalid':
    origin.some(value=>value.status==='failed')?'needs-attention':'pending';
   if(failed)status='needs-attention';
   if(listFileStatus!=='verified'){status='invalid';reason='当前清单原字节待核对。';}
   if(adopted){
    if(!verified.has(adopted.sha256))verified.set(adopted.sha256,assetBytes(target,adopted.sha256).then(()=>null,cause=>cause.message));
    const failure=await verified.get(adopted.sha256);
    status=failure?'invalid':'adopted';
    reason=failure??reason;
    if(list.inheritance?.barReview?.keys.includes(row.englishName)){
     const link=list.inheritance.items.find(item=>item.key===row.englishName);
     const matches=a=>a.sha256===adopted.sha256&&a.artifactId===adopted.artifactId&&a.componentId===row.id;
     const approved=list.approvals.some(a=>a.intent==='reuse'&&a.batchId===adopted.batchId&&a.assets?.some(matches));
     const reviewedSource=origin.some(o=>o.batchId===adopted.batchId&&o.listEntryId===adopted.listEntryId&&
      o.artifacts.some(a=>a.kind==='qualified'&&a.id===adopted.artifactId&&a.sha256===adopted.sha256&&a.decision?.verdict!=='reject'));
     if(!approved||!reviewedSource||link.referenceAsset?.sha256===adopted.sha256){
      status='invalid';reason='满条需核对新规格的审核和复用范围，旧短条仅供参考。';
     }
    }
   }
   const imported=list.importedAssets?.find(a=>a.rowId===row.id);
   if(imported&&!adopted&&!origin.length){
    status='saved';
    reason='已导入分层稿的组件，可继续还原。';
   }
   return {id:row.id,name:row.name,status,reason,adopted,history,origin,
    ...(imported?{imported:{...imported,imageUrl:'/api/projects/'+target.projectId+'/assets/'+imported.versionId}}:{})};
  }));
  return {target,trimming,prepared:{...prepared,list:expanded},originals,members};
 }

 function savedLayout({originals,target,prepared:{list,source}},selected){
  for(const {record,itemId} of originals){
   const page=record.pageRestorations?.find(item=>item.itemId===itemId);
   const version=page?.versions.find(value=>value.id===page.confirmedVersionId);
   if(version?.source.sha256!==source.sha256||version.list?.sha256!==list.listSha256||version.missing?.length||
    !selected.every(item=>version.members?.some(member=>member.id===item.row.id&&member.assetSha256===item.sha256)))continue;
   return {version,batchId:record.id,itemId,pageId:target.pageId};
  }
  return null;
 }

 // 跨页只读取已核对的具体修订。预览时不写入来源或目标工程文件。
 async function resolveLink(project,target,row,link,trail,frozen,trimming){
  const {pageId,sourceVersionId,revisionId:componentRevision,sourceId}=link;
  const donor={projectId:project.id,pageId,sourceVersionId,componentRevision};
  const key=[pageId,sourceVersionId,componentRevision,sourceId].join('/');
  if(trail.has(key))throw error('共用组件引用成环，请重新核对来源。');
  if(effectiveProjectStyle(project,pageId)?.digest!==effectiveProjectStyle(project,target.pageId)?.digest)
   throw error('共用组件的工程风格已变化。');
  const prior=await inspect(donor,{history:true,trimming});
  const {list,source,listStatus,listFileStatus}=prior.prepared;
  const original=list.rows.find(r=>r.id===sourceId);
  const observed=list.observations.find(o=>o.componentId===sourceId);
  if(source.removed||source.sha256!==link.sourceSha256||listFileStatus!=='verified'||listStatus!=='current'||
    list.listSha256!==link.sha256||(list.observationVersion??0)!==link.observationVersion||
    link.observationRequestId&&link.observationRequestId!==list.chatRequestId||!original||!isDeepStrictEqual({...original,id:row.id},row))
   throw error('共用组件来源图版、清单修订或观察已变化，请重新核对。');
  if(!observed?.referenceBBox||observed.question||observed.instanceDetails?.some(d=>d.presentationReview))
   throw error('共用组件的正常版本待核对。');
  if(observed.instanceDetails?.every(d=>d.presentation?.grayscale>0)&&!list.seriesLinks?.some(l=>l.componentId===sourceId)&&
    !list.componentPlan?.links.some(l=>l.componentId===sourceId)&&!list.inheritance?.items.some(i=>i.key===original.englishName&&i.asset))
   throw error('共用组件缺少已核对的正常版本。');
  const plan=await proposal(prior,undefined,new Set([...trail,key]),sourceId);
  const item=plan.selected.find(s=>s.row.id===sourceId);
  if(!item?.qualified)throw error('请先同步来源素材。'+(plan.restoration.issues.find(i=>i.componentId===sourceId)?.reason??''));
  const {artifactId,requestId,sha256}=item;
  let asset;
  if(plan.saved){
   const result=await makeLayout(donor,plan,plan.restoration.versionId,{detached:true});
   const layer=result.layout.instances.find(l=>l.restorationMember?.key===original.englishName);
   asset=result.assets.find(a=>a.versionId===layer?.versionId);
   if(!asset)throw error('共用组件在来源保存稿中已删除。');
  }else asset=await material(donor,project,item,new Map());
  const preferred=frozen?project.versions.find(v=>v.id===frozen.versionId&&v.componentId===asset.componentId&&
   v.sha256===frozen.assetSha256&&v.preferredVersion?.projectId===project.id&&!project.libraryTrash?.includes(v.id)):
   preferredVersion(project,target.pageId,{componentId:asset.componentId,purpose:original.englishName,
    color:observed.palette?.target?.toUpperCase()});
  if(preferred){
   asset={versionId:preferred.id,componentId:preferred.componentId,sha256:preferred.sha256,
    bytes:await preferredBytes(service,project,preferred)};
  }
  const {versionId,componentId}=asset;
  return {bytes:asset.bytes,source:{pageId,sourceVersionId,sourceSha256:source.sha256,revisionId:componentRevision,
   listSha256:list.listSha256,observationVersion:link.observationVersion,sourceComponentId:sourceId,
   requestId,artifactId,sha256,versionId,componentId,assetSha256:asset.sha256}};
 }

 async function proposal(inspected,mode,trail=new Set(),only,retained=new Map()){
  const {target,members,originals,prepared:{source,list,listStatus,listFileStatus}}=inspected;
  const project=await service.readCanvasProject(target.projectId),page=service.pageFor(project,target.pageId);
  const choices=structuredClone(page.canvasLayoutVersions??{current:'manual',parked:{}});
  const {width,height}=choices.parked.manual??page,design={width,height};
  const template=mode==='rebuild'?null:list.inheritance?.layout;
  const {runs}=await production.state(target),missing=[],selected=[];
  const sourceReviews=new Map();
  for(const [index,row] of list.rows.entries()){
   const member=members[index],local=member.status==='adopted'?member.adopted:null;
   const direct=runs.flatMap(run=>run.authorityError?[]:run.members.filter(value=>value.componentId===row.id&&value.status==='qualified')
    .flatMap(value=>value.artifacts.filter(asset=>asset.kind==='qualified').map(asset=>({...asset,requestId:run.requestId})))).at(-1);
   const inherited=list.inheritance?.items.find(item=>item.key===row.englishName);
   const shared=list.sharedAssets?.findLast(a=>a.componentId===row.id&&a.targetRevision===list.id&&a.observationVersion===(list.observationVersion??0));
   const imported=list.importedAssets?.find(a=>a.rowId===row.id);
   const carried=local||direct?null:(['reuse','layout'].includes(inherited?.action)?inherited.asset:null)??shared??retained.get(row.englishName)??imported;
   if(inherited?.action==='review'){
    missing.push({componentId:row.id,name:row.name,reason:'继承差异待确认。'});continue;
   }
   const projected=list.seriesLinks?.find(l=>l.componentId===row.id);
   const planned=list.componentPlan?.links.find(l=>l.componentId===row.id);
   const link=projected??(shared?.source?(planned??{...shared.source,sourceId:shared.source.sourceComponentId,sha256:shared.source.listSha256}):null);
   let binding;
   if(link){
    if(only&&only!==row.id)continue;
    try{
     if(list.observations.find(o=>o.componentId===row.id)?.question)throw error('本页共用位置待核对。');
     binding=await resolveLink(project,target,row,link,trail,shared?.source,inspected.trimming);
     if(shared?.source&&(!isDeepStrictEqual(shared.source,binding.source)||shared.targetSha256!==source.sha256||
        shared.targetVersionId!==source.id||shared.targetListSha256!==list.listSha256))
      throw error('共用组件绑定已变化，请核对来源和当前修订。');
    }catch(e){
     missing.push({componentId:row.id,name:row.name,reason:e.message});continue;
    }
   }
   const variantRun=runs.findLast(run=>run.variants?.some(v=>v.id===row.id));
   const variant=variantRun?.variants.find(v=>v.id===row.id);
   let palette;
   const existing=list.localPalette?.items.find(item=>item.id===row.id);
   if(existing&&!binding&&!local&&!carried){
    const version=project.versions.find(v=>v.id===existing.versionId);
    const base=project.versions.find(v=>v.id===existing.baseVersionId);
    const planned=productionMembers(list).find(m=>m.id===row.id);
    if(!version||!base||version.sha256!==existing.sha256||base.sha256!==existing.baseSha256||
       version.componentId!==existing.componentId||base.componentId!==version.componentId||
       [base,version].some(v=>project.libraryTrash?.includes(v.id))||planned.action==='review'||
       list.localPalette.sourceSha256!==source.sha256||list.localPalette.styleVersionId!==componentStyleId(project,page.id)){
     missing.push({componentId:row.id,name:row.name,reason:existing.reason??'请核对已选母版、配色与风格。'});continue;
    }
    const delivery=base.canvasDelivery;
    if(delivery&&!sourceReviews.has(base.id)){
     const source=await production.state({projectId:project.id,pageId:delivery.pageId,
      sourceVersionId:delivery.sourceVersionId,componentRevision:delivery.revisionId});
     const run=source.runs.find(r=>r.requestId===delivery.requestId);
     sourceReviews.set(base.id,run?.colorReviews?.[delivery.row.id]);
    }
    const review=sourceReviews.get(base.id);
    if(review?.baseVersionId===base.id&&review.verdict==='reject'){
     missing.push({componentId:row.id,name:row.name,reason:'来源配色组已退回，请重新审核。'});continue;
    }
    palette={...existing,artifactId:version.id,requestId:delivery?.requestId??base.id,
     adopted:review?.verdict==='adopt'&&(base===version||review.versionIds.includes(version.id))};
   }
   if(!palette&&!binding&&!local&&!direct&&!carried&&variant){
    const decision=variantRun.colorReviews?.[variant.baseId];
    const version=project.versions.find(v=>v.id===variant.versionId);
    const origin=list.observations.find(o=>o.componentId===row.id)?.palette;
    if(variantRun.authorityError||variant.status!=='ready'||decision?.verdict==='reject'||
       !version||version.sha256!==variant.sha256||project.libraryTrash?.includes(version.id)||
       origin?.target!==variant.target||origin.group!==variant.group||origin.structureChanged||origin.materialChanged||
       !paletteIsCurrent(list,variantRun.colorPlan)){
     missing.push({componentId:row.id,name:row.name,reason:variantRun.authorityError??variant.reason??
      (decision?.verdict==='reject'?'配色组已退回，请重新审核。':'配色依据或派生版本已变化，请核对。')});continue;
    }
    palette={...variant,artifactId:version.id,adopted:decision?.verdict==='adopt'};
   }
   const asset=binding?.source??local??palette??direct??carried;
   const observation=list.observations.find(item=>item.componentId===row.id);
   const {referenceBBox,z,repeatBoxes,instanceDetails,fillBounds,fill,progress,question}=observation??{};
   if(fill&&question){
    missing.push({componentId:row.id,name:row.name,reason:'满条待核对，'+question});continue;
   }
   if(!asset){
    missing.push({componentId:row.id,name:row.name,reason:member.reason??(member.status==='reviewed'?
     '原审核 PNG 可用，请先在此界面确认复用范围。':'等待必要组件通过原审核。')});
    continue;
   }
   const qualified=binding?true:local?reviewedLocal(local,row.id,list.listSha256):
    !!direct||palette?.adopted||['qualified','adopted'].includes(carried?.kind);
   const definition=inspected.trimming===trimMode.connected?edgeDefinition(row,observation):row;
   selected.push({row,definition,trimming:inspected.trimming,referenceBBox,z,repeatBoxes,instanceDetails,fillBounds,fill,progress,question,qualified,sha256:asset.sha256,binding,palette,artifactId:binding?.source.artifactId??local?.artifactId??palette?.artifactId??direct?.id??carried.artifactId??inherited.uid,requestId:asset.requestId??inherited?.uid,local,carried,inherited,index,imageUrl:direct?.imageUrl??palette?.imageUrl});
  }
  const saved=missing.length||list.inheritance||selected.some(s=>s.binding)?null:savedLayout(inspected,selected);
  if(!saved){
   for(const {row,referenceBBox} of selected){
    if(!referenceBBox&&!template?.layers.some(layer=>layer.inheritedKey===row.englishName))missing.push({componentId:row.id,name:row.name,reason:'请在原图上核对并保存摆放位置。'});
   }
  }
  if(listFileStatus!=='verified'||!list.rows.length)
   missing.push({name:'组件清单',reason:listFileStatus==='verified'?'此清单没有需要装配的独立组件。':'当前清单原字节待核对。'});
  if(listStatus!=='current')missing.push({name:'组件清单',reason:'此处显示历史修订，请打开当前修订生成还原稿。'});
  const sourceTexts=originals.find(({page})=>page.ordinaryTexts.length)?.page.ordinaryTexts??[];
  const texts=structuredClone(list.ordinaryTexts.length?list.ordinaryTexts.map((item,index)=>{
   const old=sourceTexts[index],matches=old?.content===item.content&&old.classification===item.classification;
   return matches?{...old,...item}:item;
  }):sourceTexts);
  const corrections=inspected.prepared.corrections??[];
  const partition=!saved&&!template&&corrections.find(x=>x.kind==='popup'&&x.binding?.status==='bound'&&x.binding.popup);
  const popup=partition?.binding?.popup;
  let applied=[];
  let orderChanges=[];
  if(!saved&&!template){
   missing.push(...stackingIssues(selected,texts,popup));
   orderChanges=suggestOrder(selected,texts,source);
   applied=restoreValues(corrections,texts,selected);
   if(popup)applied.push(partition.id);
  }
  if(template){
   const unplaced=selected.filter(s=>!s.inherited?.layerId);
   missing.push(...stackingIssues(unplaced,[]));
   orderChanges=suggestOrder(unplaced,[],source);
  }
  const issues=[...missing,...corrections.filter(x=>!x.resolution).map(x=>({name:x.target,reason:(applied.includes(x.id)?'自动修正待核对':'待修正')+' · '+x.expected}))];
  if(!saved){
   for(const [index,item] of texts.entries()){
    const name=item.content||'待识别文字';
    if(!item.referenceBBox||!item.content)issues.push({textIndex:index,name,reason:'文字内容或位置待核对。'});
    else{
     const {missingStyle,scaleWarning}=restorationTextLayer(target.projectId,item,index,sourceToCanvas(design,source)).restorationText;
     if(item.classification==='uncertain'||!item.purpose||!item.evidence||missingStyle.length)
      issues.push({textIndex:index,name,reason:scaleWarning??'请在可编辑文字层核对用途及样式。'});
    }
   }
  }else{
   for(const layer of saved.version.layout.layers){
    if(layer.restorationText&&(layer.restorationText.classification==='uncertain'||layer.restorationText.missingStyle?.length))
     issues.push({name:layer.name,reason:layer.restorationText.scaleWarning??'请在可编辑文字层核对用途及样式。'});
   }
  }
  const sameBytes=new Set(selected.map(item=>item.sha256)).size<selected.length;
  const fit=!template&&(selected.some(needsArtworkFit)||texts.some(goldTitle));
  const inputs=missing.length?null:[target,source.sha256,list.listSha256,design,
   selected.map(({row,referenceBBox,artifactId,sha256,z,binding})=>[row.id,referenceBBox,artifactId,sha256,...(binding?[binding.source]:[]),...(z===undefined||saved?[]:[z])]),
   texts,saved?.version.fingerprint,...(saved&&selected.some(s=>s.instanceDetails)?[selected.map(s=>s.instanceDetails)]:[]),...(saved?[]:[fit?'instance-layout-v3':'instance-layout-v2',selected.map(item=>[item.repeatBoxes,item.fillBounds,
    ...(legacySegment(item)?['visible-segment']:[]),...(item.progress?[item.progress]:[]),...(item.instanceDetails?[item.instanceDetails]:[])])]),...(template?[list.inheritance.key]:[]),...(sameBytes?['separate-members']:[]),...(popup?[popup]:[])];
  const legacyId=inputs&&stableId('component-restoration',...inputs);
  // 历史稿仍按原编号读取。重新装配时以实际裁边算法及保护策略区分版次。
  const {trimming}=inspected;
  // 撤销重做会增加观察修订号。稿件按实际观察内容复用，冻结记录仍保留当时的修订号。
  const versionId=inputs&&stableId('component-restoration',restorationBasis(list,inputs,trimming===trimMode.connected),trimming,
   selected.map(item=>edgePolicy(item.definition,trimming)));
  const versions=Object.values(choices.restorations??{}).filter(version=>version.sourceVersionId===target.sourceVersionId&&
   version.revisionId===target.componentRevision).map(version=>({...version,current:choices.current===layoutKey(version.id)}));
  const eligible=listStatus==='current'&&listFileStatus==='verified'?selected:[];
  const selectionDigest=sha(JSON.stringify([project.revision,target,design,source.sha256,list.listSha256,list.observationVersion,
   eligible.map(({row,artifactId,sha256,instanceDetails})=>[row.id,artifactId,sha256,instanceDetails])]));
  return {project,page,choices,design,selected,source,list,saved,template,texts,popup,trimming,legacyId,restoration:{versionId,corrections,applied,
   selectionDigest,exportable:eligible.map(({row})=>({id:row.id,name:row.name})),
   available:selected.length,total:list.rows.length,blockingCount:missing.length,orderChanges,
   status:versionId?(versions.some(version=>version.id===versionId)?'generated':'ready'):'missing',issues,versions,
   canReturnToOriginal:choices.current!=='manual'&&!!choices.parked.manual}};
 }

 function nodeScope(input,target){
  const {nodeId,imageVersionId}=input;
  if(!validId(nodeId)||!validId(imageVersionId)||imageVersionId!==target.sourceVersionId)
   throw error('请选择组件分析对应的整图图版。',400);
  return {nodeId,versionId:imageVersionId};
 }

 function nodeVersions(canvas,parent,target){
  return canvas.nodes.filter(node=>node.parent?.nodeId===parent.nodeId&&node.parent.versionId===parent.versionId&&
   node.componentRestoration?.revisionId===target.componentRevision).map(node=>({...node.componentRestoration,nodeId:node.id}));
 }

 async function restorationPlan(inspected,input){
  const {target}=inspected;
  const project=await service.readCanvasProject(target.projectId),page=service.pageFor(project,target.pageId);
  const parent=input.nodeId===undefined&&input.imageVersionId===undefined?null:nodeScope(input,target);
  // 仅沿当前清单的前置修订查找同一整图的手调稿。独立试验分支和其他图版互不影响。
  const revisions=new Map(project.canvasComponentLists.filter(list=>list.pageId===target.pageId&&
   list.sourceVersionId===target.sourceVersionId).map(list=>[list.id,list]));
  const seen=new Set();
  let edited;
  for(let id=target.componentRevision;id&&!seen.has(id);id=revisions.get(id)?.baseRevisionId){
   seen.add(id);
   const candidates=page.imageVersionCanvas?.nodes?.filter(node=>
    node.parent?.versionId===target.sourceVersionId&&(!parent||node.parent.nodeId===parent.nodeId)&&
    node.componentRestoration?.revisionId===id&&node.componentRestoration.id!==node.versionId&&
    !isImageVersionNodeDeleted(page,node.id))??[];
   edited=candidates.length>1?await layeredImageVersions.latestEdit(project,page,candidates):candidates[0];
   if(edited||revisions.get(id)?.inheritance?.layout)break;
  }
  const edits=edited&&await layeredImageVersions.restorationEdits(project,page,edited);
  const {guards,retained}=protectedBindings(project,page,target,inspected.prepared.list,edits);
  const plan=await proposal(inspected,input.layoutMode,new Set(),undefined,retained);
  if(!plan.restoration.versionId)return plan;
  if(edited)Object.assign(plan,{edited,edits});
  if(guards.length)plan.guards=guards;
  if(edited||guards.length)resolveProtectedRestoration(plan,input,
   parent?nodeVersions(imageVersionCanvas(project,page.id),parent,target):plan.restoration.versions,error);
  return plan;
 }

 async function nodeLayout(target,plan,versionId){
  const result=await makeLayout(target,plan,versionId,{detached:true});
  if(!plan.edited)return plan.guards?applyProtectedBindings(service,{...plan,readAsset:hash=>layeredImageVersions.asset(target.projectId,hash)},result,error):result;
  const {baseline,saved}=plan.edits;
  // 再次编辑此稿时仍与纯自动布局比较，防止上一次保留的手动调整被视为自动值。
  result.automaticLayout=describePageLayout(plan.project,{id:plan.page.id,name:plan.page.name,...result.layout},0);
  return preserveRestorationEdits(result,baseline,saved,hash=>layeredImageVersions.asset(target.projectId,hash),error,plan.useIncoming);
 }

 // 工程分层与图版预览使用同一份合并结果。手动换图只登记实际绑定的 PNG，不继承制作审核。
 async function projectLayout(target,plan,versionId){
  if(!plan.edited&&!plan.guards)return makeLayout(target,plan,versionId);
  const {project}=plan,{layout,assets,versions,components}=await nodeLayout(target,plan,versionId);
  const directory=join(service.directory(project.id),'assets');
  const bindings=new Map(layout.instances.filter(layer=>layer.type==='image').map(layer=>[layer.versionId,layer]));
  const usedVersions=[],usedComponents=new Map();
  for(const {versionId:id,componentId,bytes,sha256,...metadata} of assets){
   if(!validId(id)||!validId(componentId)||sha(bytes)!==sha256)throw error('手动保存版的素材标识或摘要待核对。');
   const existing=project.versions.find(v=>v.id===id);
   if(existing&&(existing.componentId!==componentId||existing.sha256!==sha256||project.libraryTrash?.includes(id)))
    throw error('手动保存版与工程素材版本不一致，请核对后再还原。');
   if(existing)continue;
   await storeVerifiedProjectFile(service,directory,id+'.png',bytes);
   if(!project.components.some(c=>c.id===componentId))
    usedComponents.set(componentId,components.find(c=>c.id===componentId)??{id:componentId,name:bindings.get(id).name});
   usedVersions.push(versions.find(v=>v.id===id)??{...(metadata.protected?metadata:{}),id,componentId,sha256,mime:'image/png',...pngSize(bytes),
    originalFile:'assets/'+id+'.png',createdAt:new Date().toISOString()});
  }
  return {layout,components:[...usedComponents.values()],versions:usedVersions};
 }

 function requireSource(canvas,page,parent,source){
  if(isImageVersionNodeDeleted(page,parent.nodeId))throw error('源图版已删除，请先恢复节点。');
  const frozen=page.imageVersionCanvas?.adoptions?.some(item=>item.kind!=='layered'&&item.nodeId===parent.nodeId&&
   item.versionId===parent.versionId&&item.componentSource?.sha256===source.sha256);
  const current=canvas.nodes.some(node=>node.id===parent.nodeId&&node.versionId===parent.versionId&&
   node.kind!=='layered'&&node.preview.sha256===source.sha256);
  if(!current&&!frozen)throw error('整图图版已变化，请重新打开要还原的版本。');
 }

 async function state(input,frozen,trimming){
  const inspected=await inspect(input,{history:true,frozen,trimming});
  if(inspected.prepared.source.removed)return {members:inspected.members,restoration:null};
  const plan=await restorationPlan(inspected,input),{restoration}=plan;
  if(input.nodeId!==undefined||input.imageVersionId!==undefined){
   const parent=nodeScope(input,inspected.target),canvas=imageVersionCanvas(plan.project,plan.page.id);
   const versions=nodeVersions(canvas,parent,inspected.target);
   if(!versions.length)requireSource(canvas,plan.page,parent,plan.source);
   return {members:inspected.members,restoration:{...restoration,versions,canReturnToOriginal:false,
    status:restoration.versionId?(versions.some(version=>version.id===restoration.versionId)?'generated':'ready'):'missing'}};
  }
  return {members:inspected.members,restoration};
 }

 const layoutKey=versionId=>`component-restoration:${versionId}`;
 async function material(target,project,item,checked){
  const {row,sha256,artifactId,requestId,local,carried,binding}=item;
  if(binding){
   const {versionId,componentId,assetSha256}=binding.source;
   return {bytes:binding.bytes,versionId,componentId,sha256:assetSha256,...pngSize(binding.bytes)};
  }
  if(item.palette){
   const {versionId,componentId}=item.palette;
   const bytes=await service.asset(target.projectId,versionId);
   if(sha(bytes)!==sha256)throw error(row.id+' 派生文件摘要已变化。');
   return {bytes,versionId,componentId,sha256,...pngSize(bytes)};
  }
  const delivery=local||carried?null:await production.delivery({...target,revisionId:target.componentRevision,requestId,artifactId},checked);
  const original=carried?.projectAsset?await service.asset(project.id,carried.versionId):
   carried?await layeredImageVersions.asset(target.projectId,sha256):local?await assetBytes(target,sha256):await delivery.readBytes();
  if(sha(original)!==sha256)throw error(row.id+' 原审核 PNG 的摘要已变化。');
  const png=carried&&['manual','saved'].includes(carried.kind)?{bytes:original,sha256,...pngSize(original)}:componentPng(original,sha256,item.definition??row,item.trimming);
  if(carried?.versionId&&carried.componentId&&png.sha256===(carried.assetSha256??carried.sha256))
   return {...png,componentId:carried.componentId,versionId:carried.versionId};
  const componentId=stableId(project.id,'canvas-component',target.pageId,target.sourceVersionId,row.englishName);
  const versionId=stableId(componentId,target.componentRevision,artifactId,sha256,...(png.sha256===sha256?[]:[png.sha256]));
  return {...png,componentId,versionId,delivery};
 }

 async function makeLayout(target,plan,versionId,{detached=false}={}){
  const {project,source,design,selected,saved,texts}=plan;
  if(saved){
   const {version,...basis}=saved;
   const result=await attachments.copyLayout(project,{...basis,versionId:version.id,fingerprint:version.fingerprint,versionKey:versionId,detached});
   const conversion=sourceToCanvas(result.layout,source);
   for(const layer of result.layout.instances){
    if(layer.type==='text'){applyObservedText(layer,texts);continue;}
    const member=selected.find(s=>s.row.englishName===layer.restorationMember?.key);
    applyObservedState(layer,member?.instanceDetails?.[layer.restorationMember?.instance??0]);
   }
   for(const {row,referenceBBox} of selected){
    const recorded=version.members.find(member=>member.id===row.id);
    if(!referenceBBox||JSON.stringify(referenceBBox)===JSON.stringify(recorded.box))continue;
    const layer=result.layout.instances.find(layer=>layer.restorationMember?.key===row.englishName);
    if(layer)Object.assign(layer,observedPlacement(referenceBBox,conversion,{integerSize:true,source,canvas:result.layout}),
     {canvasPlacement:{referenceBBox,sourceVersionId:source.id}});
   }
   return result;
  }
  const components=[],versions=[],assets=[],ordered=[],checked=new Map();
  let rgba;
  if(!plan.template&&(texts.length||selected.some(item=>/加号|红点|角标|badge|plus/i.test(item.row.name+' '+item.row.englishName)))){
   const {bytes,mime}=await observations.image(target);
   const png=mime==='image/png'?bytes:(await decodeImportImage(service,bytes,mime.split('/').at(-1))).png;
   rgba=samplePng(png,source.width,source.height);
  }
  const placements=componentPlacements(selected,source,rgba),artwork=new Map();
  if(selected.length+texts.length+[...placements.values()].reduce((n,item)=>n+item.boxes.length,0)>2000)
   throw error('共用实例超出分层上限，请核对重复位置。');
  const conversion=sourceToCanvas(design,source),directory=join(service.directory(project.id),'assets');
  for(const item of selected){
   const {row,referenceBBox,sha256,artifactId,requestId,local,carried,inherited,index}=item;
   const {bytes,width,height,sha256:assetSha256,componentId,versionId:id,delivery,edgeCrop}=await material(target,project,item,checked);
   const existing=project.versions.find(value=>value.id===id);
   if(existing&&(existing.sha256!==assetSha256||existing.componentId!==componentId||project.libraryTrash?.includes(id)))
    throw error(`「${row.name}」的工程素材版本待核对。`);
   if(detached){
    const manual=existing?.protected?existing:plan.guards?.find(g=>g.layer.versionId===id)?.version;
    const {originalFile,id:projectVersionId,createdAt,...metadata}=manual??{};
    assets.push({...metadata,bytes,versionId:id,componentId,sha256:assetSha256,...(edgeCrop?{edgeCrop}:{})});
   }
   else await storeVerifiedProjectFile(service,directory,id+'.png',bytes);
   if(!plan.template)artwork.set(id,artworkMetrics(row,{width,height,bytes}));
   if(!existing){
    if(!project.components.some(component=>component.id===componentId))components.push({id:componentId,name:row.name});
    versions.push({id,componentId,styleVersionId:componentStyleId(project,target.pageId),mime:'image/png',sha256:assetSha256,width,height,createdAt:local?.claimedAt??new Date().toISOString(),
     originalFile:`assets/${id}.png`,...(item.binding?{inheritedAsset:item.binding.source}:carried?{inheritedAsset:carried}:{canvasDelivery:{...(local??delivery.source),row,sha256,pageId:target.pageId,
      sourceVersionId:source.id,revisionId:target.componentRevision}})});
   }
   const {boxes=[],full}=placements.get(row.id)??{};
   const place=box=>observedPlacement(box,conversion,{integerSize:true,source,canvas:design});
   const layer={id:stableId(versionId,'image',row.id),type:'image',name:row.name,versionId:id,componentId,
    ...(referenceBBox?place(referenceBBox):{}),
    ...(inherited?{inheritedComponent:{uid:inherited.uid,asset:carried??null}}:{}),canvasPlacement:{sourceVersionId:source.id,referenceBBox},
    restorationMember:{id:row.id,key:row.englishName},restorationRank:index};
   appendInstances(ordered,layer,item,{boxes:plan.template&&item.repeatBoxes===undefined?[]:boxes,full},place,i=>stableId(versionId,'instance',row.id,i-1));
  }
  if(plan.template)return inheritedLayout(plan,ordered,components,versions,assets,detached,versionId);
  fitArtwork(ordered,selected,source,design,artwork);
  for(const [index,text] of texts.entries()){
   if(!text.content||!text.referenceBBox)continue;
   ordered.push({z:text.z,textIndex:index,layer:restorationTextLayer(versionId,sourceTextStyle(text,source,rgba),index,conversion)});
  }
  ordered.sort((a,b)=>(a.z??Infinity)-(b.z??Infinity));
  const {groups,instances,mask}=plan.popup?popupComposition(ordered,plan.popup,design,target.pageId,versionId):
   {groups:[],instances:ordered.map(item=>item.layer)};
  if(mask){
   const {versionId:id,componentId,bytes,sha256}=mask;
   const existing=project.versions.find(v=>v.id===id);
   if(existing&&(existing.sha256!==sha256||existing.componentId!==componentId||project.libraryTrash?.includes(id)))
    throw error('请核对已有遮罩素材版本。');
   if(detached)assets.push(mask);
   else await storeVerifiedProjectFile(service,directory,id+'.png',bytes);
   if(!project.components.some(c=>c.id===componentId))components.push({id:componentId,name:'全屏遮罩'});
   if(!existing)versions.push({id,componentId,styleVersionId:componentStyleId(project,target.pageId),mime:'image/png',sha256,width:design.width,height:design.height,createdAt:new Date().toISOString(),originalFile:'assets/'+id+'.png'});
  }
  return {layout:{...design,instances,groups,canvasSizeOverride:design},components,versions,assets};
 }

 async function inheritedLayout(plan,ordered,components,versions,assets,detached,versionId){
  const {template,design,project,source}=plan;
  const layers=layersOnCanvas(design,template,structuredClone(template.layers)),instances=[];
  const key=(name,index=0)=>name+'#'+index;
  const members=new Map(ordered.map(entry=>{
   const {key:name,instance}=entry.layer.restorationMember;
   return [key(name,instance),entry];
  }));
  const fresh=new Map(members),rank=new Map();
  const copied=new Set();
  for(const saved of layers){
   const {z,effectiveVisible,effectiveLocked,inheritedKey,...layer}=saved;
   rank.set(layer.id,z);
   if(layer.type==='text'){applyObservedText(layer,plan.texts);instances.push(layer);continue;}
   if(!inheritedKey){
    const {assets:includeAssets,manual}=plan.list.inheritance.options;
    const member=layer.restorationMember?.instance&&members.get(key(layer.restorationMember.key))?.layer;
    if(!includeAssets||(!manual||!member)&&(layer.restorationMember||layer.componentDefinition))continue;
    const asset=template.assets.find(a=>a.versionId===layer.versionId);
    if(!asset)throw error('附加图层素材待核对。');
    // 单独替换的实例与原主框版本不同，沿用保存稿的绑定，避免改到同页其他实例。
    const id=member?stableId(versionId,member.componentId,asset.versionId):stableId(versionId,layer.id);
    const componentId=member?.componentId??stableId(id,'extra');
    if(!copied.has(id)){
     const bytes=await layeredImageVersions.asset(project.id,asset.sha256);
     if(detached)assets.push({bytes,versionId:id,componentId,sha256:asset.sha256});
     else{
      await storeVerifiedProjectFile(service,join(service.directory(project.id),'assets'),id+'.png',bytes);
      if(!member)components.push({id:componentId,name:layer.name});
      versions.push({id,componentId,mime:'image/png',...pngSize(bytes),originalFile:'assets/'+id+'.png',sha256:asset.sha256,createdAt:new Date().toISOString()});
     }
     copied.add(id);
    }
    if(member){
     fresh.delete(key(layer.restorationMember.key,layer.restorationMember.instance));
     layer.restorationMember={...layer.restorationMember,id:member.restorationMember.id};
    }
    instances.push({...layer,versionId:id,componentId});continue;
   }
   const index=layer.restorationMember?.instance??0,identity=key(inheritedKey,index);
   const member=members.get(identity),metadata=plan.list.inheritance.items.find(item=>item.key===inheritedKey);
   if(!member){
    // 历史布局中单独增加的位置没有对应观察，重新识别前沿用原布局。
    const primary=members.get(key(inheritedKey))?.layer;
    if(index&&primary&&!metadata?.recognitionId)instances.push({...layer,versionId:primary.versionId,componentId:primary.componentId});
    continue;
   }
   fresh.delete(identity);
   const updated=member.layer;
   const review=plan.list.inheritance.barReview;
   // 旧条复核只更新填充范围和显示状态，原图观察的层序与手动排序使用不同的坐标。
   if(!review&&metadata?.recognitionId&&member.z!==undefined)rank.set(layer.id,member.z);
   const delta=review||index||!metadata?.adjustment?[0,0,0,0]:[...metadata.adjustment];
   const original=index?metadata?.repeatBoxes?.[index-1]??layer.canvasPlacement?.referenceBBox:
    review?metadata?.previousBarBox:metadata?.referenceBBox;
   if(original&&updated.canvasPlacement.referenceBBox){
    const placed=box=>observedPlacement(box,sourceToCanvas(design,source),{integerSize:true,source,canvas:design});
    const before=placed(original);
    for(const [index,key] of ['x','y','width','height'].entries())delta[index]+=updated[key]-before[key];
   }
   const merged={...layer,versionId:updated.versionId,componentId:updated.componentId,canvasPlacement:updated.canvasPlacement,
    restorationMember:updated.restorationMember,inheritedComponent:updated.inheritedComponent,restorationRank:updated.restorationRank,
    x:layer.x+delta[0],y:layer.y+delta[1],width:Math.max(1,layer.width+delta[2]),height:Math.max(1,layer.height+delta[3])};
   if(metadata?.recognitionId&&!updated.progress){
    delete merged.progress;
    delete merged.clip;
   }
   applyObservedState(merged,updated);
   applyProgress(merged,updated);
   instances.push(merged);
  }
  const placed=new Set([...(template.removedMembers??[]),...layers.map(layer=>layer.inheritedKey??layer.restorationMember?.key)]);
  for(const {z,layer} of fresh.values()){
   const {key:name,instance=0}=layer.restorationMember;
   const original=plan.list.inheritance.items.find(item=>item.key===name);
   // 已摆放的组件以分层稿为准，只补重新识别后超出原位置数的实例。
   if(placed.has(name)&&(plan.list.inheritance.barReview||!original?.recognitionId||instance<=(original.repeatBoxes?.length??0)))continue;
   instances.push(layer);
   rank.set(layer.id,z);
  }
  instances.sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity));
  const layout={...design,instances,groups:structuredClone(template.groups??[]),canvasSizeOverride:design};
  removeDegenerateGroups(layout,{preserveState:true});
  return {layout,components,versions,assets};
 }
 function describeRestoration(target,plan,versionId,layerCount){
  return {id:versionId,sourceVersionId:target.sourceVersionId,revisionId:target.componentRevision,observationVersion:plan.list.observationVersion??0,trimming:plan.trimming,
   sourceSha256:plan.source.sha256,layerCount,
   ...(plan.saved?{originalLayout:{batchId:plan.saved.batchId,itemId:plan.saved.itemId,id:plan.saved.version.id}}:{}),
   assets:plan.selected.map(({row,local,artifactId,requestId,sha256,binding,palette})=>({componentId:row.id,artifactId,requestId,sha256,
    ...(palette?{source:palette}:{}),
    ...(binding?{source:binding.source}:{}),
    ...(local?{batchId:local.batchId,listEntryId:local.listEntryId}:{})})),issues:plan.restoration.issues};
 }

 async function exportSelection(input){
  const target=scope(input),{componentIds,selectionDigest,includeOriginals}=input;
  const check=async()=>{
   const plan=await proposal(await inspect(target),input.layoutMode);
   if(plan.restoration.selectionDigest!==selectionDigest)throw error('原图、组件或观察修订已变化，请刷新后重新选择。');
   return plan;
  };
  const plan=await check(),{project,page,list,source}=plan;
  const ids=new Set(Array.isArray(componentIds)?componentIds:[]);
  if(!ids.size||ids.size!==componentIds.length||!componentIds.every(id=>plan.restoration.exportable.some(c=>c.id===id)))
   throw error('请从当前修订的可用组件中选择。');
  const selected=plan.selected.filter(s=>ids.has(s.row.id));
  const controls=new Set(selected.flatMap(s=>s.instanceDetails?.map(d=>d.controlId).filter(Boolean)??[]));
  const texts=plan.texts.filter(t=>controls.has(t.controlId));
  const declarations=deliveryControls([...plan.selected.flatMap(s=>s.instanceDetails??[]),...texts].filter(d=>controls.has(d?.controlId)));
  // 只按所选观察实例制作内存布局，不生成或替换工程中的分层稿。
  const {layout,assets,versions}=await makeLayout(target,{...plan,selected,texts,popup:null,saved:null,template:null},
   stableId('selected-observations',target,list.observationVersion),{detached:true});
  for(const layer of layout.instances)if(layer.type==='image'&&!layer.canvasPlacement.referenceBBox){
   const bytes=assets.find(a=>a.versionId===layer.versionId).bytes;
   Object.assign(layer,pngSize(bytes),{x:null,y:null,rotation:0,unplaced:true});
  }
  await check();
  return selectionPackage({...project,versions:[...project.versions,...versions]},
   {id:page.id,name:page.name,...layout},assets,{includeOriginals:includeOriginals===true,controls:declarations,
    source:{...target,sourceSha256:source.sha256,listSha256:list.listSha256,observationVersion:list.observationVersion??0}});
 }
 async function preview(input){
  const target=scope(input),{versionId}=input;
  const plan=await restorationPlan(await inspect(target),input);
  if(!validId(versionId)||plan.restoration.versionId!==versionId)
   throw error(plan.restoration.issues.slice(0,plan.restoration.blockingCount)[0]?.reason??'还原依据已变化，请刷新后重新预览。');
  if(input.nodeId!==undefined||input.imageVersionId!==undefined)
   requireSource(imageVersionCanvas(plan.project,target.pageId),plan.page,nodeScope(input,target),plan.source);
  const {layout,assets}=await nodeLayout(target,plan,versionId);
  return {versionId,layout:describePageLayout(plan.project,{id:target.pageId,name:plan.page.name,...layout},0),
   assets:assets.map(({versionId,bytes})=>({versionId,png:bytes.toString('base64')}))};
 }

 async function generateNode(input,frozen,trimming){
  const target=scope(input),parent=nodeScope(input,target),{projectId,pageId}=target,{revision,versionId}=input;
  if(!Number.isSafeInteger(revision)||!validId(versionId))throw error('请先核对当前还原范围。',400);
  return service.candidateOperation(projectId,async()=>{
   await service.open(projectId,{onlyIfClosed:true});
   const project=service.current(projectId),page=service.pageFor(project,pageId),canvas=imageVersionCanvas(project,pageId);
   const prior=nodeVersions(canvas,parent,target).find(node=>node.id===versionId);
   if(prior&&(!trimming||prior.trimming===trimming))return {nodeId:prior.nodeId,revision:project.revision};
   if(project.revision!==revision)throw error('工程已有新编辑，请刷新并重新核对还原范围。');
   const inspected=await inspect(target,{frozen,trimming}),plan=await restorationPlan(inspected,input);
   requireSource(canvas,page,parent,plan.source);
   if(plan.restoration.versionId!==versionId)throw error(plan.restoration.issues[0]?.reason??'原审核 PNG 或观察已变化，请重新核对。');
   const {list,source}=plan,nodeId=stableId('分层还原稿',parent.nodeId,parent.versionId,versionId);
   const graph=page.imageVersionCanvas??{};
   if(input.protectDeleted&&graph.nodes?.some(node=>node.componentRestoration?.id===plan.legacyId&&
    node.parent?.nodeId===parent.nodeId&&isImageVersionNodeDeleted(page,node.id)))throw error('该还原稿已手动删除，请到图版核对。');
   const deleted=graph.nodes?.findLast(node=>node.id===nodeId&&isImageVersionNodeDeleted(page,node.id));
   if(deleted&&input.protectDeleted)throw error('该还原稿已手动删除，请到图版核对。');
   if(deleted){
    await layeredImageVersions.layers({projectId,pageId,nodeId,versionId:deleted.versionId});
    const updated=await service.save(projectId,{imageVersionNodePresence:{pageId,nodeId,deleted:false}},revision);
    return {nodeId,revision:updated.revision};
   }
   const {layout,assets,automaticLayout,revisionHistory}=await nodeLayout(target,plan,versionId);
   const {width,height}=layout;
   const generated=describeRestoration(target,plan,versionId,layout.instances.length);
   const [sourceImage,listFile]=await Promise.all([observations.image(target),
    readSource(service,list.filePath,textLimit)]);
   const frozenSource={...parent,sha256:source.sha256,width:source.width,height:source.height,mime:sourceImage.mime};
   const frozenList={id:list.id,version:list.version,sha256:list.listSha256,...observationEvidence(list),rows:list.rows.filter(row=>!list.seriesLinks?.some(l=>l.componentId===row.id)),
    ...(list.seriesLinks?{seriesReview:list.seriesReview}:{}),
    ordinaryTexts:list.ordinaryTexts,artworkTexts:list.artworkTexts};
   const layoutSnapshot=describePageLayout(project,{id:pageId,name:page.name,...layout},0);
   const definitions=new Map(plan.selected.map(item=>[item.row.id,item]));
   for(const layer of layoutSnapshot.layers.filter(item=>item.type==='image')){
    const item=definitions.get(layer.restorationMember?.id);
    if(!item)continue;
    // 手修复用按五列定义核对。观察中的光效和阴影范围独立留作裁边依据。
    const {row,definition}=item;
    Object.assign(layer,{componentDefinition:row,outputType:row.outputType});
    if(definition!==row&&definition?.includes)layer.edgeIncludes=definition.includes;
   }
   await writeLayeredImageVersionSnapshot(service,{projectId,pageId,nodeId,versionId},{
    layout:layoutSnapshot,assets,automaticLayout,revisionHistory,restoration:{source:frozenSource,list:frozenList,generated},
    evidence:[{...frozenSource,bytes:sourceImage.bytes},{...frozenList,mime:'text/markdown',bytes:listFile}]
   });
   const title=plan.manualDecision==='branch'?'手修对比分支':plan.manualDecision==='replace'?'替换后还原稿':'分层还原稿';
   const node={id:nodeId,versionId,kind:'layered',...layerCapabilities(layoutSnapshot.layers),layeredSnapshot:true,name:source.name+' · '+title,status:'分层还原稿',
    parent:{...parent,sha256:source.sha256},preview:{width,height},
    componentRestoration:{id:versionId,revisionId:list.id,layerCount:generated.layerCount,trimming:plan.trimming}};
   const updated=await service.save(projectId,{imageVersionCanvas:{pageId,graph:{...graph,nodes:[...(graph.nodes??[]),node]}}},revision);
   return {nodeId,revision:updated.revision};
  });
 }

 async function generate(input){
  const target=scope(input),{projectId,pageId}=target,{revision,versionId}=input;
  if(!Number.isSafeInteger(revision)||!validId(versionId))throw error('请先核对当前还原范围。',400);
  return service.candidateOperation(projectId,async()=>{
   await service.open(projectId,{onlyIfClosed:true});
   const project=service.current(projectId),page=service.pageFor(project,pageId),key=layoutKey(versionId);
   const prior=page.canvasLayoutVersions?.restorations?.[key];
   if(prior?.sourceVersionId===target.sourceVersionId&&prior.revisionId===target.componentRevision)
    return {project:structuredClone(project),version:prior};
   if(project.revision!==revision)throw error('工程已有新编辑，请刷新并重新核对还原范围。');
   const plan=await restorationPlan(await inspect(target),input);
   if(plan.restoration.versionId!==versionId)throw error(plan.restoration.issues[0]?.reason??'原审核 PNG 或观察已变化，请重新核对。');
   const {choices}=plan,{layout,components,versions}=await projectLayout(target,plan,versionId);
   const version={...describeRestoration(target,plan,versionId,layout.instances.length),createdAt:new Date().toISOString()};
   (choices.restorations??={})[key]=version;
   const updated=await service.save(projectId,selectedProjectLayout(page,key,layout,choices,components,versions),revision);
   return {project:updated,version};
  });
 }

 async function select(input){
  const target=scope(input),{projectId,pageId}=target,{revision,versionId}=input;
  if(!Number.isSafeInteger(revision)||versionId!=='manual'&&!validId(versionId))throw error('请选择要打开的分层版本。',400);
  return service.candidateOperation(projectId,async()=>{
   await service.open(projectId,{onlyIfClosed:true});
   const project=service.current(projectId),page=service.pageFor(project,pageId),choices=structuredClone(page.canvasLayoutVersions);
   const key=versionId==='manual'?'manual':layoutKey(versionId),version=choices?.restorations?.[key];
   if(!choices||key!=='manual'&&(version?.sourceVersionId!==target.sourceVersionId||version.revisionId!==target.componentRevision))
    throw error('该分层版本不属于当前界面和清单。');
   if(choices.current===key)return {project:structuredClone(project)};
   if(!choices.parked[key])throw error('此界面的保存分层版本待恢复。');
   if(project.revision!==revision)throw error('工程已有新编辑，请刷新后再打开分层版本。');
   return {project:await service.save(projectId,selectedProjectLayout(page,key,choices.parked[key],choices),revision)};
  });
 }

 // 显式继承锁定原修订和审核素材。无关联时仅按相同定义、边界和像素匹配。
 async function share(target,donors,batchId){
  const {projectId,pageId,componentRevision}=target;
  const inspected=await inspect(target),plan=await proposal(inspected);
  const {list,project}=plan;
  const available=new Set(plan.selected.map(item=>item.row.id)),links=[];
  const keys=list.rows.filter(r=>!available.has(r.id));
  if(!keys.length)return [];
  const required=new Map((list.componentPlan?.links??[]).filter(l=>!available.has(l.componentId)).map(l=>[l.componentId,l]));
  const protectedIds=new Set([...(list.componentPlan?.changes??[]),...(list.componentPlan?.fixes??[]).map(f=>f.componentId)]);
  const candidates=keys.filter(r=>!required.has(r.id)&&!protectedIds.has(r.id)&&!list.seriesLinks?.some(l=>l.componentId===r.id)&&
   !list.sharedAssets?.some(a=>a.componentId===r.id&&a.targetRevision===list.id)&&!list.componentPlan?.decisions?.some(d=>d.action==='omit'&&d.sourceId===r.id));
  function register(source,componentId,hash){
   const {pageId,revisionId,sourceComponentId,requestId,artifactId,sha256}=source;
   links.push({batchId,pageId,revisionId,sourceComponentId,componentId,hash,targetRevision:list.id,targetVersionId:target.sourceVersionId,
    targetSha256:plan.source.sha256,targetListSha256:list.listSha256,observationVersion:list.observationVersion??0,
    kind:'qualified',source,requestId,artifactId,sha256});
  }
  const independent=productionMembers(list).some(m=>m.action==='generate'&&!available.has(m.id));
  for(const [componentId,link] of required){
   if(!link.sourceSha256)continue;
   const donor=donors.find(d=>d.pageId===link.pageId&&d.sourceVersionId===link.sourceVersionId&&d.componentRevision===link.revisionId&&
    d.sha256===link.sha256&&d.observationVersion===link.observationVersion&&d.sourceSha256===link.sourceSha256);
   required.delete(componentId);
   try{
    if(!donor)throw error(componentId+' 共用组件来源已变化，请核对原修订。');
    const old=list.sharedAssets?.findLast(a=>a.targetRevision===list.id&&a.observationVersion===(list.observationVersion??0)&&a.componentId===componentId);
    if(old)throw error(componentId+' 原共用组件绑定待核对，请重新核对来源。');
    const {source}=await resolveLink(project,target,keys.find(r=>r.id===componentId),link,new Set());
    register(source,componentId,list.componentPlan.digest);
   }catch(cause){
    if(!independent||cause.status!==409)throw cause;
   }
  }
  async function fingerprints(input,rows){
   const {list,source}=input.prepared;
   const {bytes,mime}=await observations.image(input.target);
   const png=mime==='image/png'?bytes:(await decodeImportImage(service,bytes,mime.split('/').at(-1))).png;
   const pixels=samplePng(png,source.width,source.height),matches=new Map();
   for(const row of rows){
    const position=list.observations.find(o=>o.componentId===row.id);
    if(!position?.referenceBBox||position.question||position.fill||position.progress||
     position.instanceDetails?.some(d=>d.presentationReview||d.presentation?.grayscale>0)||
     list.inheritance?.items.some(item=>item.key===row.englishName&&!['reuse','layout'].includes(item.action)))continue;
    const [x,y,r,b]=position.referenceBBox;
    if(![x,y,r,b].every(Number.isInteger)||x<0||y<0||x>=r||y>=b||r>source.width||b>source.height)continue;
    const {id,...definition}=row;
    const hash=createHash('sha256').update(JSON.stringify([definition,position.includes,position.excludes,r-x,b-y]));
    for(let line=y;line<b;line++)hash.update(pixels.subarray((line*source.width+x)*4,(line*source.width+r)*4));
    matches.set(hash.digest('hex'),id);
   }
   return matches;
  }
  const needed=candidates.length&&donors.length?await fingerprints(inspected,candidates):new Map();
  for(const donor of donors){
   if(!needed.size&&!required.size)break;
   const bound=[...required.values()].filter(l=>l.pageId===donor.pageId&&l.revisionId===donor.componentRevision&&
    l.sourceVersionId===donor.sourceVersionId&&l.sha256===donor.sha256&&l.observationVersion===donor.observationVersion);
   if(!needed.size&&!bound.length)continue;
   const prior=await inspect(donor,{history:true}),original=prior.prepared.list;
   if(prior.prepared.listFileStatus!=='verified'||prior.prepared.listStatus!=='current'||original.listSha256!==donor.sha256||
    (original.observationVersion??0)!==donor.observationVersion)continue;
   const {selected}=await proposal(prior);
   if(!selected.length&&!donor.reserved)continue;
   const images=needed.size&&prior.prepared.source.sha256===plan.source.sha256?await fingerprints(prior,original.rows):new Map();
   const pairs=bound.map(l=>[list.componentPlan.digest,l.sourceId,l.componentId]);
   for(const [hash,id] of images)pairs.push([hash,id,needed.get(hash)]);
   for(const [hash,id,componentId] of pairs){
    if(!componentId)continue;
    const member=selected.find(m=>m.row.id===id&&m.qualified);
    if(!member){
     if(donor.reserved?.includes(id))throw error('共用组件已在同批另一页制作，请先同步该页回执。');
     continue;
    }
    const {source}=await resolveLink(project,target,keys.find(r=>r.id===componentId),{...donor,revisionId:donor.componentRevision,
     sourceSha256:prior.prepared.source.sha256,sourceId:id},new Set());
    register(source,componentId,hash);
    needed.delete(hash);required.delete(componentId);
   }
  }
  if(required.size)throw error('共用组件 '+[...required.keys()].join('、')+' 等待来源页的原修订通过审核，请先同步来源素材。');
  if(links.length){
   const canvasComponentLists=project.canvasComponentLists.map(entry=>entry.id!==componentRevision||entry.pageId!==pageId?entry:
    {...entry,sharedAssets:[...(entry.sharedAssets??[]),...links]});
   await service.protectHistoryDuring(projectId,()=>service.save(projectId,{canvasComponentLists},project.revision));
  }
  return links;
 }
 // 整图和分层稿可以分别采用。按整图自己的清单读取当前可用素材，不生成图版或任务。
 async function sharedSelection(target){
  const inspected=await inspect(target,{history:true});
  const {project,list,source,selected}=await proposal(inspected);
  const digest=sha(JSON.stringify([source.sha256,list.id,list.listSha256,list.observationVersion,
   selected.map(item=>[item.row.id,item.artifactId,item.sha256,item.binding?.source.assetSha256])]));
  async function* assets(){
   const checked=new Map();
   for(const item of selected){
    const {bytes,sha256}=await material(target,project,item,checked);
    yield {rowId:item.row.id,bytes,sha256};
   }
  }
  // 同一份清单也可单独采用新 PNG。原审核文件和已裁边的画布素材分别按自身摘要核对。
  function changedSince(version){
   return selected.some(({row,sha256,binding})=>{
    const frozen=version.generated?.assets?.find(item=>item.componentId===row.id);
    if(frozen)return binding?binding.source.assetSha256!==frozen.source?.assetSha256:sha256!==frozen.sha256;
    const stored=version.assets.find(asset=>asset.englishName===row.englishName);
    return stored?.sha256!==(binding?.source.assetSha256??sha256);
   });
  }
  return {digest,list,assets,changedSince,listBytes:async()=>(await observations.download(target)).bytes};
 }
 async function inventory(target){
  const inspected=await inspect(target,{history:true});
  const {selected,restoration}=await proposal(inspected);
  const {listFileStatus,listStatus}=inspected.prepared;
  return {available:selected.map(member=>member.row.id),issues:restoration.issues,listFileStatus,listStatus};
 }
 return {reconnect,image,state,preview,exportSelection,generate,generateNode,select,inspect,inventory,share,sharedSelection};
}
