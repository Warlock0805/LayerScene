import {isDeepStrictEqual} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {adaptationConfiguration,buildAdaptationReview,changeAdaptationConfiguration} from './adaptation-layout.js';
import {validId} from './canvas-sources.js';
import {pngSize} from './png.js';
import {checkedPageFonts} from './page-export.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const png='image/png';
const latest=frozen=>frozen.confirmations.at(-1);
const summarize=({id,confirmedAt,reviewDigest})=>({id,confirmedAt,reviewDigest});
const route=(base,versionId)=>base+'/versions/'+versionId+'/adaptation';

export function assignmentBasis(review,remap=id=>id){
 return review.assignments?.map(({name,instanceId,anchorInstanceId,...placement})=>({
  ...placement,instanceId:remap(instanceId),...(anchorInstanceId?{anchorInstanceId:remap(anchorInstanceId)}:{})
 }));
}
function sameAdaptation(record,review){
 return ['schemaVersion','rules','designSize','source','conversion','viewports'].every(key=>isDeepStrictEqual(record[key],review[key]))&&
  isDeepStrictEqual(assignmentBasis(record),assignmentBasis(review));
}
function samePreviews(images,accepted){
 return images?.length===accepted.length&&accepted.every(view=>images.some(image=>
  ['viewportId','width','height','sha256'].every(key=>image[key]===view[key])));
}

export function createProjectRestorationAdaptation(service,{directory,routeFor,json,lookup,saved,storedBytes,freezeAssets,legacyReview,dependencyIssues}){
 const error=(message,status=409)=>service.editError(message,status);
 async function load(id,pageId){
  return await json(join(directory(id,pageId),'adaptation.json'))??{entries:{},confirmations:[]};
 }
 async function save(id,pageId,value){
  const dir=directory(id,pageId),temporary=join(dir,randomUUID()+'.tmp');
  await mkdir(dir,{recursive:true});
  try{
   await writeFile(temporary,JSON.stringify(value),{flag:'wx'});
   await rename(temporary,join(dir,'adaptation.json'));
  }finally{await rm(temporary,{force:true});}
 }
 async function basis(id,pageId,version,file){
  const legacy=await legacyReview(id,pageId,version);
  const record={adaptationRules:legacy?.configuration.batch};
  const initial={adaptationRules:legacy?.configuration.page};
  const entry=file.entries[version.layoutKey]??initial,review=buildAdaptationReview(record,entry,version);
  return {record,entry,review,legacy};
 }
 async function scoped(id,pageId,versionId){
  const value=await lookup(id,pageId,versionId),document=await load(id,pageId);
  return {...value,document,...await basis(id,pageId,value.version,document)};
 }
 function visibleConfirmation(base,value){
  return {...value,previews:value.previews.map(image=>({...image,url:route(base,value.versionId)+'/'+value.id+'/'+image.viewportId+'.png'}))};
 }
 function approval(document,versionId,confirmationId){
  const value=document.confirmations.find(item=>item.id===confirmationId&&item.versionId===versionId);
  if(!value)throw error('此还原保存版没有指定的适配确认。',404);
  return value;
 }
 function liveVersion(checked){
  if(checked.needsSave||checked.version.id!==checked.current.id)
   throw error('当前还原稿已有变化，请保存后核对新版。');
 }
 function assertDependencies(pageId,checked){
  const issue=dependencyIssues(checked.live,pageId,checked.version)[0];
  if(issue)throw error(issue);
 }
 function stagedPreviews(document,review,previews){
  if(!Array.isArray(previews)||previews.length!==review.viewports.length||
   new Set(previews.map(value=>value?.viewportId)).size!==previews.length)
   throw error('请提交全部画幅的实际图层合成。',400);
  return review.viewports.map(({id})=>{
   const image=document.draft?.images.find(value=>value.viewportId===id);
   if(document.draft?.reviewDigest!==review.reviewDigest||!image||image.sha256!==previews.find(value=>value?.viewportId===id)?.sha256)
    throw error('合成图凭据已变化，请重新核对当前画幅。');
   return image;
  });
 }
 async function read(id,pageId,versionId,confirmationId){
  if(confirmationId){
   await lookup(id,pageId,versionId);
   return visibleConfirmation(routeFor(id,pageId),approval(await load(id,pageId),versionId,confirmationId));
  }
  const {document,current,needsSave,review,legacy,live}=await scoped(id,pageId,versionId);
  const confirmations=document.confirmations.filter(value=>value.versionId===versionId);
  const previous=confirmations.at(-1);
  const applicable=current.id===versionId&&!dependencyIssues(live,pageId,current).length;
  const confirmed=!needsSave&&applicable&&previous?.id===latest(document)?.id&&previous?.reviewDigest===review.reviewDigest;
  return {...review,confirmationId:confirmed?previous.id:null,confirmations:confirmations.map(summarize),
   legacyConfirmation:legacy?.receipt??null,canClaimLegacy:applicable&&!!legacy?.eligible&&legacy.matches(review),needsSave};
 }
 async function rules(id,pageId,{versionId,configurationDigest,scope,patch}){
  if(scope!=='page')throw error('请选择当前界面的适配规则。',400);
  return service.candidateOperation(id,async()=>{
   const checked=await scoped(id,pageId,versionId);
   liveVersion(checked);
   const {document,record,entry,version}=checked;
   if(adaptationConfiguration(record,entry).configurationDigest!==configurationDigest)
    throw error('当前界面的适配规则已变化，请重新预览。');
   if(changeAdaptationConfiguration(record,entry,version,scope,patch,error)){
    document.entries[version.layoutKey]=entry;
    delete document.draft;
    await save(id,pageId,document);
   }
   return read(id,pageId,versionId);
  });
 }
 async function prepare(id,pageId,{versionId,reviewDigest,viewportId,png:encoded}){
  return service.candidateOperation(id,async()=>{
   const checked=await scoped(id,pageId,versionId);
   liveVersion(checked);
   const {review,document}=checked;
   if(review.reviewDigest!==reviewDigest)throw error('当前界面的适配规则已变化，请重新合成。');
   const viewport=review.viewports.find(value=>value.id===viewportId);
   if(!viewport||typeof encoded!=='string')throw error('请提交当前画幅的实际图层合成 PNG。',400);
   const bytes=Buffer.from(encoded,'base64'),{width,height}=pngSize(bytes),sha256=sha(bytes);
   if(width!==viewport.width||height!==viewport.height||review.source.sha256===sha256)
    throw error('请提交对应尺寸的实际图层合成 PNG。',400);
   const image={viewportId,width,height,sha256};
   await storedBytes(id,{mime:png,sha256},bytes);
   const images=document.draft?.reviewDigest===reviewDigest?document.draft.images:[];
   if(!images.some(value=>value.viewportId===viewportId&&value.sha256===sha256)){
    document.draft={reviewDigest,images:[...images.filter(item=>item.viewportId!==viewportId),image]};
    await save(id,pageId,document);
   }
   return image;
  });
 }
 async function confirm(id,pageId,{versionId,reviewDigest,previews,legacyConfirmationId,fonts,reuseOnly=false}){
  return service.candidateOperation(id,async()=>{
   const checked=await scoped(id,pageId,versionId);
   liveVersion(checked);
   assertDependencies(pageId,checked);
   const {review,document,version,legacy}=checked,base=routeFor(id,pageId),previous=latest(document);
   if(review.reviewDigest!==reviewDigest)throw error('当前界面的适配规则已变化，请重新预览。');
   if(version.missing.length||review.viewports.some(viewport=>viewport.issues.length))
    throw error('仍有还原或适配项待处理，请定位图层完成复核。');
   const observations=fonts===undefined?null:checkedPageFonts(service,version.layout,fonts);
   const noText=!version.layout.layers.some(l=>l.type==='text');
   const sameFonts=record=>isDeepStrictEqual(record.fonts??null,observations)||noText&&
    !record.fonts?.length&&!observations?.length;
   const currentProof=previous?.versionId===versionId&&previous.reviewDigest===reviewDigest;
   if(currentProof&&(!reuseOnly||sameFonts(previous)&&
    Array.isArray(previews)&&previews.length===previous.previews.length&&previous.previews.every(image=>
     previews.some(p=>p?.viewportId===image.viewportId&&p.sha256===image.sha256)))){
    if(observations?.length&&!previous.fonts){
     previous.fonts=observations;
     await save(id,pageId,document);
    }
    return visibleConfirmation(base,previous);
   }
   let accepted;
   if(legacyConfirmationId!==undefined){
    if(legacy?.receipt.id!==legacyConfirmationId||!legacy.eligible||!legacy.matches(review))
     throw error('原批次确认与当前保存版或分区规则已有差异，请生成当前版的三种画幅。');
    accepted=legacy.previews.map(({url,...image})=>image);
    for(const image of accepted)await storedBytes(id,{mime:png,...image},await legacy.readPreview(image.viewportId));
   }else{
    accepted=stagedPreviews(document,review,previews);
    for(const image of accepted)await storedBytes(id,{mime:png,...image});
   }
   const inherited=reuseOnly&&document.confirmations.findLast(record=>sameAdaptation(record,review)&&
    sameFonts(record)&&samePreviews(record.previews,accepted));
   // 旧工作台没有逐层字体观察，仅在没有文字依赖且本次三张合成都精确一致时自动接续。
   const carryLegacy=reuseOnly&&!inherited&&legacyConfirmationId===undefined&&legacy?.eligible&&legacy.matches(review)&&
    noText&&samePreviews(legacy.previews,accepted);
   if(reuseOnly&&!inherited&&!carryLegacy)return {requiresReview:true};
   await freezeAssets(id,version);
   const current=await saved(id,pageId);
   if(current.needsSave||current.version.id!==versionId)throw error('确认期间还原稿已变化，请重新核对。');
   assertDependencies(pageId,current);
   const approved={...review,id:randomUUID(),confirmedAt:new Date().toISOString(),actor:reuseOnly?'inherited':'user',previews:accepted,
    ...(reuseOnly?{inheritedConfirmationId:inherited?.id??legacy.receipt.id}:{}),
    ...(legacyConfirmationId||carryLegacy?{legacyConfirmation:legacy.receipt}:{}),...(observations?{fonts:observations}:{})};
   document.confirmations.push(approved);
   delete document.draft;
   await save(id,pageId,document);
   return visibleConfirmation(base,approved);
  });
 }
 async function preview(id,pageId,versionId,confirmationId,viewportId){
  await lookup(id,pageId,versionId);
  const approved=approval(await load(id,pageId),versionId,confirmationId);
  const image=approved.previews.find(value=>value.viewportId===viewportId);
  if(!image)throw error('没有指定确认画幅的合成图。',404);
  return storedBytes(id,{mime:png,...image});
 }
 async function status(id,pageId,version,needsSave){
  const document=await load(id,pageId),previous=latest(document),{review,legacy}=await basis(id,pageId,version,document);
  const confirmed=!needsSave&&previous?.versionId===version.id&&previous.reviewDigest===review.reviewDigest;
  return {status:confirmed?'confirmed':previous||legacy?'needs-review':'pending',confirmationId:confirmed?previous.id:null,
   previous:previous?summarize(previous):null,previousVersionId:previous?.versionId??null,legacyConfirmation:legacy?.receipt??null,
   reviewDigest:review.reviewDigest};
 }
 async function delivery(id,pageId,{versionId,confirmationId,previews}){
  const checked=await scoped(id,pageId,versionId),{document,review}=checked;
  if(previews!==undefined||confirmationId)liveVersion(checked);
  if(confirmationId){
   assertDependencies(pageId,checked);
   const value=approval(document,versionId,confirmationId);
   if(value.reviewDigest!==review.reviewDigest||latest(document)?.id!==confirmationId)
    throw error('交付范围中的适配确认已变化，请重新核对。');
   return value;
  }
  return previews===undefined?review:{...review,previews:stagedPreviews(document,review,previews)};
 }
 return {read,rules,prepare,confirm,preview,status,delivery};
}
