import {createHash} from 'node:crypto';
import {validId} from './canvas-sources.js';
import {adaptationConfiguration,buildAdaptationReview,changeAdaptationConfiguration} from './adaptation-layout.js';
import {pngSize} from './png.js';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const baseFor=(batchId,itemId,versionId)=>`/api/batch-workbench/${batchId}/layout/${itemId}/versions/${versionId}/adaptation`;

export function createBatchWorkbenchAdaptation(service,workbench,layout){
 const error=(message,status=409)=>service.editError(message,status);

 function lookup(record,itemId,versionId){
  if(!validId(itemId)||!validId(versionId))throw error('请选择已保存的还原版本。',400);
  const entry=record.pageRestorations?.find(page=>page.itemId===itemId);
  const version=entry?.versions.find(version=>version.id===versionId);
  if(!version)throw error('未找到此页的保存版本。',404);
  return {entry,version};
 }

 function draft(record,entry,version){
  const review=buildAdaptationReview(record,entry,version);
  const confirmations=(entry.adaptationConfirmations??[]).filter(item=>item.versionId===version.id);
  const latest=entry.adaptationConfirmations?.at(-1);
  const confirmationId=latest?.reviewDigest===review.reviewDigest?latest.id:null;
  return {...review,confirmationId,confirmations:confirmations.map(({id,confirmedAt,reviewDigest})=>({id,confirmedAt,reviewDigest}))};
 }

 async function read(id,itemId,versionId,confirmationId){
  if(confirmationId!==undefined)return approved(id,itemId,versionId,confirmationId);
  const record=await workbench.read(id);
  const {entry,version}=lookup(record,itemId,versionId);
  return draft(record,entry,version);
 }

 async function rules(id,{itemId,versionId,configurationDigest,scope,patch}){
  const record=await workbench.updateWorkflow(id,record=>{
   const {entry,version}=lookup(record,itemId,versionId);
   if(entry.currentVersionId!==versionId||adaptationConfiguration(record,entry).configurationDigest!==configurationDigest)
    throw error('此页的还原版本或适配规则已变化，请重新预览。');
   return changeAdaptationConfiguration(record,entry,version,scope,patch,error);
  });
  const {entry,version}=lookup(record,itemId,versionId);
  return draft(record,entry,version);
 }

 function acceptedPreviews(entry,review,values,viewports=review.viewports){
  if(!Array.isArray(values)||values.length!==viewports.length||new Set(values.map(value=>value?.viewportId)).size!==values.length)
   throw error('请重新合成所选页面的全部画幅。',400);
  const draft=entry.adaptationDraftPreviews;
  return viewports.map(({id})=>{
   const accepted=draft?.images.find(image=>image.viewportId===id);
   if(draft?.reviewDigest!==review.reviewDigest||!accepted||accepted.sha256!==values.find(value=>value?.viewportId===id)?.sha256)
    throw error('实际合成图已变化，请重新核对所选页面。');
   return accepted;
  });
 }

 async function prepare(id,{itemId,versionId,reviewDigest,viewportId,png}){
  let result;
  await workbench.updateWorkflow(id,async record=>{
   const {entry,version}=lookup(record,itemId,versionId),review=buildAdaptationReview(record,entry,version);
   if(entry.currentVersionId!==versionId||review.reviewDigest!==reviewDigest)
    throw error('此页的还原版本或适配规则已变化，请重新预览。');
   const viewport=review.viewports.find(view=>view.id===viewportId);
   if(!viewport||typeof png!=='string')throw error('请提交所选画幅的实际图层合成 PNG。',400);
   const bytes=Buffer.from(png,'base64'),{width,height}=pngSize(bytes);
   if(width!==viewport.width||height!==viewport.height)throw error('合成 PNG 尺寸与已核对的画幅不符。',400);
   const sha256=digest(bytes);
   if(sha256===review.source.sha256)throw error('请提交实际图层合成 PNG。',400);
   await layout.storedBytes(record,{mime:'image/png',sha256},bytes);
   result={viewportId,width,height,sha256};
   const prior=entry.adaptationDraftPreviews;
   const images=prior?.reviewDigest===reviewDigest?prior.images:[];
   if(images.some(image=>image.viewportId===viewportId&&image.sha256===sha256))return false;
   entry.adaptationDraftPreviews={reviewDigest,images:[...images.filter(image=>image.viewportId!==viewportId),result]};
   return true;
  });
  return result;
 }

 async function confirm(id,{selected}){
  return layout.confirm(id,{selected},async(record,entries,confirmation)=>{
   const changes=[];
   for(const [index,entry] of entries.entries()){
    const {versionId,reviewDigest,previews}=selected[index];
    const version=entry.versions.find(version=>version.id===versionId);
    const review=buildAdaptationReview(record,entry,version);
    if(review.reviewDigest!==reviewDigest)throw error(`「${version.layout.pageName}」的分区规则已变化，请重新预览。`);
    if(review.viewports.some(viewport=>viewport.issues.length))
     throw error(`「${version.layout.pageName}」仍有适配问题，请在画幅上定位并调整。`);
    if(entry.adaptationConfirmations?.at(-1)?.reviewDigest===reviewDigest)continue;
    changes.push({entry,review,previews:acceptedPreviews(entry,review,previews)});
   }
   for(const {entry,review,previews} of changes){
    for(const {sha256} of previews)await layout.storedBytes(record,{mime:'image/png',sha256});
    (entry.adaptationConfirmations??=[]).push({...review,...confirmation,previews});
    delete entry.adaptationDraftPreviews;
   }
   return new Set(changes.map(({entry})=>entry.itemId));
  });
 }

 function findApproval(record,itemId,versionId,confirmationId){
  if(!validId(confirmationId))throw error('请选择已确认的适配版本。',400);
  const {entry}=lookup(record,itemId,versionId);
  const approval=entry.adaptationConfirmations?.find(value=>value.id===confirmationId&&value.versionId===versionId);
  if(!approval)throw error('此还原版本没有指定的适配确认。',404);
  return approval;
 }

 async function approved(id,itemId,versionId,confirmationId){
  const approval=findApproval(await workbench.read(id),itemId,versionId,confirmationId);
  const url=baseFor(id,itemId,versionId)+'/'+confirmationId;
  return {...approval,previews:approval.previews.map(image=>({...image,url:`${url}/${image.viewportId}.png`}))};
 }

 async function preview(id,itemId,versionId,confirmationId,viewportId){
  const record=await workbench.read(id);
  const approval=findApproval(record,itemId,versionId,confirmationId),image=approval.previews.find(value=>value.viewportId===viewportId);
  if(!image)throw error('未找到此确认画幅的合成图。',404);
  const mime='image/png';
  return {bytes:await layout.storedBytes(record,{mime,sha256:image.sha256}),mime};
 }

 async function staged(id,itemId,versionId,reviewDigest,proofs){
  const record=await workbench.read(id),{entry,version}=lookup(record,itemId,versionId);
  const review=buildAdaptationReview(record,entry,version);
  if(entry.currentVersionId!==versionId||review.reviewDigest!==reviewDigest)
   throw error('此次预览的还原版本或适配规则已变化，请重新核对。');
  const renderable=review.viewports.filter(viewport=>viewport.safeBounds.width>0&&viewport.safeBounds.height>0);
  const previews=acceptedPreviews(entry,review,proofs,renderable);
  return {review:{...review,previews},readPreview:({sha256})=>layout.storedBytes(record,{mime:'image/png',sha256})};
 }

 return {read,rules,prepare,confirm,approved,preview,staged};
}
