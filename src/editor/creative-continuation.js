import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {currentImageAdoption,isVisualCandidateRemoved} from './page-state.js';
import {readStyleImage} from './saved-styles.js';
import {correctionSize,frameIssue} from './creative-frame.js';
import {digest} from './reference-planning.js';
import {pngSize} from './png.js';
import {continuous,graded,idleClaim,latest} from './creative-schedule.js';

// 运行时核对的建议不写入冻结清单。准备页按确切原件另建继承清单。
const hint=(s,key,value)=>Object.defineProperty(s,key,{value,configurable:true});
export const canContinue=r=>graded(r)||r.paused&&r.scope.workflows.design?.version==='project-restyle-v4';
export function continuationInfo(r){
 if(!canContinue(r))return;
 const rows=Object.values(r.progress);
 return {idle:rows.filter(idleClaim).length,frames:rows.filter(x=>x.recoverFrame).length,
  bases:rows.filter(x=>x.adoptedBase).length};
}

function descendant(page,versions,current,original){
 const seen=new Set();
 while(current&&current.id!==original.id){
  if(seen.has(current.id)||page.deletedImageVersionNodes?.includes(current.id))return false;
  seen.add(current.id);
  const parent=current.imageVersionEdit?.parent;
  if(!parent||parent.nodeId!==parent.versionId)return false;
  current=versions.find(c=>c.id===parent.versionId&&c.sha256===parent.sha256);
 }
 return current===original;
}

async function checkBase(service,project,item,step,versions,page){
 const adopted=currentImageAdoption(page,false);
 if(!adopted||adopted.kind!=='candidate'||step.needsReview||['hold','repair'].includes(step.review?.decision))return;
 const original=versions.find(c=>c.id===step.resultVersionId&&c.sha256===step.sourceSha256&&c.skillStatus==='accepted'&&c.skill?.callId===step.callId);
 const current=versions.find(c=>c.id===adopted.versionId);
 if(!original||!current||!descendant(page,versions,current,original)){
  // 旧工程可能仍采用本次换风格前的源图。无关版次不能替代本次审核结果。
  if(current?.imageVersionEdit?.parent?.versionId===step.resultVersionId)throw Error();
  return;
 }
 const proof=adopted.componentSource;
 if(!proof||proof.versionId!==current.id||proof.sha256!==current.sha256||isVisualCandidateRemoved(project,page,current.id)||
    current.width!==original.width||current.height!==original.height||frameIssue(item.design,current)||
    page.width!==item.design.width||page.height!==item.design.height||
    adopted.designSize?.width!==page.width||adopted.designSize?.height!==page.height)throw Error();
 await readStyleImage(service,project.id,current);
 await readStyleImage(service,project.id,proof);
 hint(step,'adoptedBase',{versionId:current.id,sha256:current.sha256,path:join(service.directory(project.id),current.file),
  originalVersionId:original.id,adoptedAt:adopted.adoptedAt});
}

export async function inspectContinuation(service,r){
 if(!canContinue(r)||r.cancelled)return;
 const {projectId:id,batchId,items}=r.scope,project=await service.readCanvasProject(id);
 const parents=new Set(Object.values(latest(r).links??{}).map(e=>e.baseId));
 for(const item of items){
  const key=item.pageId,x=r.progress[key];
  if(x.rework||r.transfers[key])continue;
  const versions=project.visualDrafts?.candidates?.filter(c=>c.pageId===key)??[];
  if(parents.has(key)&&continuous(r)&&x.returned&&!x.unknown&&!x.resultVersionId&&x.assessment?.decision==='repair'&&!x.assessment.severe){
   const c=versions.find(c=>c.id===x.candidateId&&c.skill?.callId===x.callId&&c.skill.requestId===x.requestId&&c.skillStatus==='needs_repair');
   const page=project.pages.find(p=>p.id===key);
   if(c&&page&&!isVisualCandidateRemoved(project,page,c.id)&&!frameIssue(item.design,c)&&page.width===item.design.width&&page.height===item.design.height){
    try{
     await readStyleImage(service,id,c);
     hint(x,'temporaryBase',{resultVersionId:c.id,sourceSha256:c.sha256,path:join(service.directory(id),c.file),temporary:true});
    }catch{hint(x,'baseIssue','临时底图文件与原回执不符。');}
   }
  }
  if(parents.has(key)&&x.resultVersionId){
   try{await checkBase(service,project,item,x,versions,project.pages.find(p=>p.id===key));}
   catch{hint(x,'baseIssue','已采用底图原件或尺寸不符，请复核该分支。');}
  }
  if(!r.paused||x.frameRecovery||x.phase!=='restyle'||x.state!=='failed'||x.defect!=='frame'||!x.returned||x.unknown||
    x.used!==1||!x.requestId||!x.callId||x.review||x.assessment||x.needsReview||x.resultVersionId)continue;
  const c=versions.find(v=>v.id===x.candidateId&&v.skill?.callId===x.callId&&v.skill.requestId===x.requestId);
  if(!c||c.skillStatus!=='needs_repair')continue;
  try{
   const folder=join(service.directory(id),'.creative-batches',batchId,x.jobFolder);
   const job=JSON.parse(await readFile(join(folder,'ui-style-job.json'),'utf8'));
   const call=job.calls.find(v=>v.id===x.callId&&v.item_id===x.stem);
   if(call?.status!=='returned'||call.result?.sha256!==c.sha256||digest(await readFile(call.result.path))!==c.sha256)continue;
   await readStyleImage(service,id,c);
   const base=x.base&&await readFile(x.base.path);
   if(base&&digest(base)!==x.base.sha256)continue;
   const target=correctionSize(item.design,c,base&&pngSize(base));
   if(target)hint(x,'recoverFrame',target);
  }catch{ /* 原证据缺失时保留待修状态。 */ }
 }
}

export function effectiveBase(r,key){
 const step=r.progress[key]??r.scope.anchors?.[key];
 if(!step||step.external)return step;
 if(step.temporaryBase)return {...step,...step.temporaryBase,derived:true};
 const adopted=step.adoptedBase;
 if(adopted&&step.resultVersionId!==adopted.versionId)
  return {...step,resultVersionId:adopted.versionId,sourceSha256:adopted.sha256,path:adopted.path,derived:true};
 if(step.correction&&step.resultVersionId)return {...step,path:step.correction.path,derived:true};
 return step;
}
