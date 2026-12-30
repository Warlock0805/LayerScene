import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join,posix,win32} from 'node:path';
import {validId} from './canvas-sources.js';

export const deliveryReceiptRoot='.project-deliveries';
export const deliveryReceiptPath=/^\.project-deliveries\/([a-f0-9]{32})\.json$/;
export const archivedDeliveryReceiptPath=/^\.portable\/history\/[0-9a-f-]{36}\/\.project-deliveries\/([a-f0-9]{32})\.json$/;
export const deliveryDigestPattern=/^[a-f0-9]{64}$/;
export const deliveryIdPattern=/^[a-f0-9]{32}$/;
export const deliveryFolders={art:'美术交付',program:'程序交付'};

export const projectFolder='叠境工程';
export function projectDeliveryId(projectId,mode,planDigest,pageIds,{includeOriginals=false,includeProject=false}={}){
 const scope=[projectId,mode,planDigest,[...pageIds].sort()];
 if(includeOriginals)scope.push('originals');
 if(includeProject)scope.push('shared-project-v1');
 return createHash('sha256').update(JSON.stringify(scope)).digest('hex').slice(0,32);
}

export function receiptDeliveryId({projectId,mode,planDigest,includeOriginals,shared},pageIds){
 return projectDeliveryId(projectId,mode,planDigest,pageIds,{includeOriginals,includeProject:!!shared});
}

const absolute=path=>typeof path==='string'&&(win32.isAbsolute(path)||posix.isAbsolute(path));
const validDigest=value=>typeof value==='string'&&deliveryDigestPattern.test(value);
export function validProjectDeliveryRecord(record,deliveryId,projectId=record?.projectId){
 if(record?.schemaVersion!==1||record.kind!=='layerscene-project-delivery'||!validId(projectId)||record.projectId!==projectId||
  record.deliveryId!==deliveryId||!['all','partial','preview'].includes(record.mode)||record.mode==='preview'&&record.formal||!validDigest(record.planDigest)||
  !absolute(record.directory)||typeof record.formal!=='boolean'||typeof record.createdAt!=='string'||!Number.isFinite(Date.parse(record.createdAt))||
  !record.pageNames||typeof record.pageNames!=='object'||!Array.isArray(record.excluded)||
  !record.excluded.every(page=>typeof page?.name==='string'&&Array.isArray(page.issues)&&page.issues.every(issue=>typeof issue==='string'))||
  !Array.isArray(record.pages)||!record.pages.length||!record.pages.every(page=>validId(page?.itemId)&&validId(page.versionId)&&
   validDigest(page.reviewDigest)&&(page.confirmationId===null&&!record.formal||validId(page.confirmationId))))return false;
 const pageIds=record.pages.map(page=>page.itemId);
 return new Set(pageIds).size===pageIds.length&&receiptDeliveryId(record,pageIds)===deliveryId&&
  (!record.shared||record.formal&&absolute(record.shared.directory)&&validDigest(record.shared.sha256)&&
   record.shared.path===projectFolder+'/manifest.json')&&
  Object.entries(deliveryFolders).every(([key,folder])=>record[key]?.path===folder+'/manifest.json'&&
   validDigest(record[key].sha256)&&absolute(record[key].directory));
}

export async function readProjectDeliveryRecord(service,projectId,deliveryId){
 try{
  const path=join(service.directory(projectId),deliveryReceiptRoot,deliveryId+'.json');
  const record=JSON.parse(await readFile(path,'utf8'));
  if(!validProjectDeliveryRecord(record,deliveryId,projectId))
   throw service.editError('交付回执的原工程、版次或清单摘要无效。',409);
  return record;
 }catch(error){
  if(error.code!=='ENOENT')throw error;
  return null;
 }
}
