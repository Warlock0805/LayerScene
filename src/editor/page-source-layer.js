import {mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {pageSourceImage} from './page-state.js';
import {pngSize} from './png.js';
import {assertVisualCandidateReviewed} from './visual-preservation.js';

export function placePageSource(service,planning,id,input){return service.candidateOperation(id,async()=>{
 const p=service.current(id),page=service.pageFor(p,input.pageId),source=pageSourceImage(p,page.id),revision=p.revision;
 const reference=p.referencePlanning?.references.find(r=>r.id===input.referenceId),candidate=p.visualDrafts?.candidates.find(c=>c.id===reference?.source?.candidateId);if(candidate)assertVisualCandidateReviewed(service,id,candidate);
 if(!input.pageId||!input.referenceId||!input.sourceSha256)throw service.editError('请选择当前界面的完整原图',400);
 const prior=page.instances.find(n=>n.sourceImage?.referenceId===input.referenceId&&n.sourceImage.sha256===input.sourceSha256);
 if(prior)return {project:structuredClone(p),instanceId:prior.id,reused:true};
 const current=()=>service.current(id)===p&&p.revision===revision&&!page.instances.length&&source?.kind==='reference'&&source.id===input.referenceId&&source.sha256===input.sourceSha256;
 if(!current())throw service.editError('当前界面或原图已变化，请重新选择；已有图层保留',409);
 const bytes=await planning.image(id,source.id),size=pngSize(bytes),sha256=createHash('sha256').update(bytes).digest('hex');
 if(sha256!==source.sha256||!current())throw service.editError('读取期间界面或原图已变化，请重新选择',409);
 const componentId=randomUUID(),versionId=randomUUID(),instanceId=randomUUID(),directory=join(service.directory(id),'assets'),file=join(directory,versionId+'.png');
 await mkdir(directory,{recursive:true});await writeFile(file,bytes,{flag:'wx'});
 if(!current()){await rm(file);throw service.editError('准备图层期间界面已变化，请重新选择；已有编辑保留',409);}
 service.history.record(p);
 p.components.push({id:componentId,name:source.name});
 p.versions.push({id:versionId,componentId,createdAt:new Date().toISOString(),mime:'image/png',sha256,...size,originalFile:'assets/'+versionId+'.png'});
 page.instances.push({id:instanceId,type:'image',name:source.name,componentId,versionId,x:0,y:0,...size,rotation:0,sourceImage:{referenceId:source.id,sha256:source.sha256}});
 p.revision++;
 return {project:structuredClone(p),instanceId,reused:false};
});}
