import {effectiveBase} from './creative-continuation.js';
import {makeQuick} from './creative-quick.js';
import {digest} from './reference-planning.js';
import {designBinding,legacyBinding,projectRules,designGuide,styleProfile,rulesFor} from './creative-policy.js';
import {effectiveProjectStyle} from './project-creative.js';
import {budgetOf,priorUsed,restyleOf,designOf,latest,version,checkLinks,blocked,awaitingFirst} from './creative-schedule.js';
import {restyleWorkflow} from './batch-restyle-skill.js';

import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {revisionRangeFor} from '../../public/editor/creative-scope.js';
import {readFile,writeFile} from 'node:fs/promises';
import {suggestions,compare} from './creative-comparison.js';
import {validId} from './canvas-sources.js';
import {frozenStyleArtifacts} from './saved-styles.js';
import {frameIssue} from './creative-frame.js';

const workflowInfo=w=>w&&{version:w.version,sha256:w.fingerprint};
const size=d=>d.width+'×'+d.height;
export async function differences(service,project,r,hints){
 const s=r.scope,prior=latest(r),rules=prior.rules??{},active=projectRules(service,project);
 const original=designOf(r)??legacyBinding;
 const current=await restyleWorkflow(service).then(x=>workflowInfo(x.workflow)).catch(()=>null);
 const changed=[],missing=[],pages=s.items.map(i=>{
  const p=project.pages.find(p=>p.id===i.pageId),style=effectiveProjectStyle(project,i.pageId);
  const before=prior.links?.[i.pageId],after=hints[i.pageId];
  if(after&&!before&&!prior.independent?.[i.pageId])missing.push(i.pageId);
  return {pageId:i.pageId,name:i.name,original:size(i.design),current:p?size(p):'已移除',oldStyle:i.style?.digest,newStyle:style?.digest,
   originalName:i.style?.name+' v'+i.style?.number,currentName:style?style.name+' v'+style.number:'未设置',
   oldBase:before?.baseId,newBase:after?.baseId,oldKind:before?.kind,newKind:after?.kind};
 });
 const pair=(key,a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))changed.push(key);return {original:a,current:b};};
 const skill=pair('内置 Skill',original,designBinding);
 const workflow=pair('换风格工作流',workflowInfo(restyleOf(r)),current);
 const layout=pair('布局策略',rules.layout??'未记录',active.layout);
 const direction=pair('题材替换',[rules.art,rules.direction],[active.art,active.direction]);
 const audit=pair('审核规则',[rules.firstReview??'auto',rules.qualityLimit,rules.repeatLimit,original.version],
  [active.firstReview,active.qualityLimit,active.repeatLimit,designBinding.version]);
 const language=pair('语言与词表',[rules.language,rules.glossary],[active.language,active.glossary]);
 if(pages.some(i=>i.oldStyle!==i.newStyle))changed.push('工程风格');
 if(pages.some(i=>i.original!==i.current))changed.push('设计尺寸');
 if(pages.some(i=>i.oldBase!==i.newBase||i.oldKind!==i.newKind))changed.push('底图关系');
 return {requirement:version(r),skill,compatibility:!designOf(r),workflow,layout,direction,audit,language,pages,missing,changed};
}

export const reasons=['画幅尺寸','布局','风格','题材残留','共用区域不一致','底图错误','控件位置尺寸','文字内容样式','业务状态','其他'];
export function transferState(r){
 const s=r.scope;
 // 取消只释放未通过的范围。已验收记录仍然参与父任务去重。
 const review=Object.create(r);review.cancelled=false;
 const states=s.items.map(i=>{
  const p=r.progress[i.pageId],nested=r.transfers?.[i.pageId];
  if(nested)return {pageId:i.pageId,accepted:nested.accepted,result:nested.result,used:p.used+priorUsed(r,i.pageId)};
  const accepted=p.resultVersionId&&!p.needsReview&&!['repair','hold'].includes(p.review?.decision)&&!awaitingFirst(review,i.pageId)&&!blocked(review,i.pageId);
  return {pageId:i.pageId,accepted:!!accepted,result:accepted?p.resultVersionId:undefined,used:p.used+priorUsed(r,i.pageId)};
 });
 return {batchId:s.batchId,parentId:s.revisionOf?.batchId,states,cancelled:r.cancelled,used:states.reduce((n,p)=>n+p.used,0),budget:budgetOf(r)};
}
export function attachTransfers(record,children){
 // 反向索引从独立冻结文件派生。父任务和预算原样保留，创建无需跨文件提交。
 const transfers={};
 for(const child of children)for(const row of child.states){
  if(!child.cancelled||row.accepted)transfers[row.pageId]??={batchId:child.batchId,...row};
 }
 Object.defineProperties(record,{children:{value:children},transfers:{value:transfers}});
}
export function makeRevisions({service,load,inspectRecord,save,view,index,thumbnails,directory,bad,components}){
 async function approved(id,r,p,item){
  const key=item.pageId;
  let owner=r;
  const seen=new Set();
  while(owner.scope.anchors?.[key]||owner.transfers?.[key]){
   const target=owner.scope.anchors?.[key]?.basisBatch??owner.transfers[key].batchId;
   if(!target||seen.has(target))return;
   seen.add(target);owner=await inspectRecord(id,target);
  }
  const step=owner.progress[key],origin=owner.scope.items.find(i=>i.pageId===key);
  if(!step?.resultVersionId||!step.jobFolder||!step.stem||!origin||origin.style?.digest!==item.style?.digest||
     origin.design.width!==item.design.width||origin.design.height!==item.design.height||
     !transferState(owner).states.find(x=>x.pageId===key)?.accepted)return;
  const row=compare(p,{items:[{...origin,...step}]}).items[0],c=row.candidate;
  if(!c||c.skillStatus!=='accepted'||c.id!==step.resultVersionId||c.sha256!==step.sourceSha256||frameIssue(item.design,c))return;
  if(step.baseIssue)return;
  const selected=effectiveBase(owner,key);
  const folder=join(directory(id),owner.scope.batchId,step.jobFolder),path=selected.path??join(folder,'output',step.stem+'.png');
  if(digest(await readFile(path).catch(()=>Buffer.alloc(0)))!==selected.sourceSha256)return;
  return {width:c.width,height:c.height,pageId:key,name:item.name,path,folder,oldStem:step.stem,requestId:step.requestId,theme:step.theme,
   basisBatch:owner.scope.batchId,source:item.source,style:item.style,design:item.design,
   candidate:{...c,id:selected.resultVersionId,sha256:selected.sourceSha256},
   originalSha256:step.correction?.original.sha256??step.sourceSha256,
   resultVersionId:selected.resultVersionId,sourceSha256:selected.sourceSha256,external:true,stem:'screen',state:'completed',used:0};
 }
 async function preview(id,{batchId,pageId,mode='latest'},all=false){
  const r=await inspectRecord(id,batchId),s=r.scope;
  if(!s.workflows.restyle||!s.items.some(i=>i.pageId===pageId)||!['original','latest'].includes(mode))bad('请选择原换风格任务中的界面。');
  const p=await service.readCanvasProject(id),old=latest(r);
  const items=[...s.items,...Object.values(s.anchors??{})].map(i=>{
   const page=p.pages.find(x=>x.id===i.pageId);
   return {...i,design:mode==='latest'&&page?{width:page.width,height:page.height}:i.design,
    style:mode==='latest'?effectiveProjectStyle(p,i.pageId):i.style};
  });
  const hints=await suggestions(service,p,items,thumbnails);
  const group=new Set([pageId]);
  let count;
  do{
   count=group.size;
   for(const [key,e] of [...Object.entries(hints),...Object.entries(old.links??{})])
    if(group.has(key)||group.has(e.baseId)){group.add(key);group.add(e.baseId);}
  }while(count!==group.size);
  if(all)for(const i of items)group.add(i.pageId);
  const rows=items.filter(i=>group.has(i.pageId));
  const select=links=>Object.fromEntries(Object.entries(links??{}).filter(([key])=>group.has(key)));
  const originalLinks=select(old.links);
  const links=select(hints);
  for(const [key,h] of Object.entries(links))if(h.masked&&h.kind==='same_family_variant')h.kind='floating_reward_overlay';
  const rules=mode==='latest'?projectRules(service,p):rulesFor(service,old.rules);
  const workflows=mode==='latest'?{design:designBinding,restyle:(await restyleWorkflow(service)).workflow}:
   {design:designOf(r)??legacyBinding,restyle:restyleOf(r)};
  const prior=compare(p,view(r));
  const bases={};
  const pages=await Promise.all(rows.map(async i=>{
   const x=prior.items.find(x=>x.pageId===i.pageId)??i;
   if(x.resultVersionId||x.transfer?.accepted)bases[i.pageId]=await approved(id,r,p,i);
   const anchor=bases[i.pageId];
   return {pageId:i.pageId,name:i.name,source:i.source,design:i.design,style:i.style?.digest,
    eligible:!!anchor,basisBatch:anchor?.basisBatch,external:!!i.external,
    defect:x.defect,note:x.review?.note??x.assessment?.note??x.reason,candidate:anchor?.candidate??x.candidate,adopted:x.adopted,
    ...(x.review?.decision==='repair'&&x.review.defects&&x.review.candidateId===(anchor?.candidate??x.candidate)?.id?
     {criteria:x.review.criteria,comment:x.review.comment}:{})};
  }));
  const data={mode,batchId,pageId,hash:r.hash,requirement:version(r),pages,originalLinks,links,rules,workflows,used:prior.used,reasons};
  return {r,p,rows,bases,data:{...data,digest:digest(data)}};
 }
 async function revision(id,query){return (await preview(id,query)).data;}
 async function createRevision(id,input){
  return service.candidateOperation('creative:'+id,()=>commitRevision(id,input));
 }
 async function commitRevision(id,input,auto){
   const {operationId:batchId,pageId,mode,range}=input;
   if(!validId(batchId)||!(auto||['single','family','downstream'].includes(range))||!['latest','original'].includes(mode)||
    input.confirmed!==true||!Array.isArray(input.reasons)||!input.reasons.length||input.reasons.some(x=>!reasons.includes(x))||
    typeof input.note!=='string'||input.note.length>800||input.reasons.includes('其他')&&!input.note.trim())bad('请选择范围、原因并确认新增预算。');
   const prior=await load(id,batchId).catch(e=>{if(e.code!=='ENOENT')throw e;});
   if(prior){
    if(prior.request!==digest(input))bad('操作编号已冻结，请重开原返工任务。');
    return view(prior);
   }
   const {r,p,rows,bases,data}=auto?.pack??await preview(id,input);
   if(r.cancelled||!auto&&!r.paused||input.hash!==r.hash||input.digest!==data.digest)bad('请先暂停原任务并刷新规则与返工范围。');
   const graph=checkLinks(service,rows,input.links);
   for(const [key,hint] of Object.entries(data.links)){
    const note=input.corrections?.[key];
    if(graph[key]?.baseId!==hint.baseId&&(typeof note!=='string'||note.trim().length<4||note.length>500))bad('底图关系缺漏或与建议不符，请查看原图并说明纠正依据。');
   }
   const ids=auto?new Set(input.pageIds):revisionRangeFor(pageId,range,graph,r.scope.anchors);
   for(const [key,h] of Object.entries(r.scope.links??{})){
    if(ids.has(key)&&!graph[key]&&!data.links[key]&&!(typeof input.corrections?.[key]==='string'&&input.corrections[key].trim().length>=4))
     bad('与历史底图关系不同，请确认改为独立页的依据。');
   }
   if(input.pageIds&&(ids.size!==input.pageIds.length||[...ids].some(key=>!input.pageIds.includes(key))))bad('预计范围与所选页面不符。');
   const items=rows.filter(i=>ids.has(i.pageId)).map(i=>({...i,limit:data.rules.firstReview==='batch'?5:1,analysisBatchId:randomUUID()}));
   const links=Object.fromEntries(Object.entries(graph).filter(([key])=>ids.has(key)));
   const history=await index(id);
   for(const b of history){
    if(b.batchId===r.scope.batchId||b.cancelled)continue;
    const other=await inspectRecord(id,b.batchId);
    for(const key of ids)if(other.progress[key]&&!other.transfers[key]&&!other.progress[key].rework&&
      (other.progress[key].state!=='completed'||other.scope.revisionOf?.batchId===r.scope.batchId))bad('已有批次占用此页，请打开关联任务。');
   }
   const profiles={},progress={},anchors={},oldRequests={};
   const {workflows,rules}=data;
   await designGuide(service,workflows.design);await restyleWorkflow(service,workflows.restyle);
   for(const item of items){
    const key=item.pageId,step=r.progress[key],page=p.pages.find(x=>x.id===key);
    if(step.unknown||step.used&&step.state==='running'||step.phase!=='restyle'||step.rework||r.transfers[key])bad(item.name+' 请先核对原调用、后续阶段或关联返工任务。');
    if(!page||!item.style||page.width!==item.design.width||page.height!==item.design.height)bad(item.name+' 原设计尺寸、界面或风格不可用。');
    const original=await components.prepare({projectId:id,pageId:key,sourceVersionId:item.source.versionId});
    if(digest(await readFile(original.filePath))!==item.source.sha256)bad('原图已变化，请先核对原版。');
    if(mode==='latest')await service.globalStyles.checkNewUse(id,{savedStyleId:item.style.id,savedStyle:item.style});
    await frozenStyleArtifacts(service,id,item.style);
    profiles[item.style.digest]??=mode==='original'?(r.scope.profiles??r.amendments?.[0]?.profiles)?.[item.style.digest]??{}:await styleProfile(service,p,item.style);
    progress[key]={state:'waiting',phase:'restyle',used:0};
    if(!step.used&&step.requestId)oldRequests[key]=step.requestId;
    const baseId=links[key]?.baseId;
    if(!baseId||ids.has(baseId))continue;
    if(!bases[baseId])bad('当前范围缺少同风格、已验收的完整底图，请先确认底图或重做整个同族。');
    anchors[baseId]=bases[baseId];
   }
   const revisionOf={batchId:r.scope.batchId,hash:r.hash,requirement:version(r),mode,range,oldRequests,origin:pageId,used:data.used,
    reasons:[...new Set(input.reasons)],note:input.note.trim(),originalLinks:data.originalLinks,corrections:input.corrections,perPage:auto?.perPage,quick:auto?true:undefined,
    evidence:data.pages.filter(i=>ids.has(i.pageId)).map(({pageId,candidate,defect,note,criteria,comment})=>({pageId,candidateId:candidate?.id,sha256:candidate?.sha256,defect,note,criteria,comment}))};
   const scope=JSON.parse(JSON.stringify({projectId:id,batchId,name:p.name,style:mode==='latest'?p.projectStyles?.default:r.scope.style,stage:'restyle',
    items,workflows,rules,profiles,links,anchors,revisionOf,supplements:auto?.supplements?.length?auto.supplements:undefined,familyHints:data.links,total:items.length,skipped:0,budget:items.length,createdAt:new Date().toISOString()}));
   const record={scope,hash:digest(scope),request:digest(input),progress,paused:false};
   if(auto){
    record.quickRequest=auto.key;
    if(!r.paused){
     r.paused=true;r.stopReason='已确认关联返工，原任务暂停。';r.pauseSource='编辑器用户';
     await save(r);
    }
   }
   await save(record);return view(record);
 }
 const quick=makeQuick({service,index,load,inspectRecord,save,view,preview,commitRevision,differences,bad});
 return {revision,createRevision,approved,quick};
}


const json=async path=>JSON.parse(await readFile(path,'utf8'));
// 复制原件沿用工作流的零调用来源证明，组件仍按原始源图坐标绑定。
export async function seedSource(anchor,sourceDir,bad){
 const job=await json(join(anchor.folder,'ui-style-job.json'));
 const item=job.items.find(i=>i.stem===anchor.oldStem);
 if(anchor.temporary){
  const call=job.calls.find(c=>c.id===anchor.callId&&c.item_id===anchor.oldStem);
  const sha=anchor.correction?.original.sha256??anchor.sourceSha256;
  if(!item||call?.status!=='needs_repair'||call.result?.sha256!==sha||digest(await readFile(call.result.path))!==sha)bad('临时参考与原回执不符。');
 }else if(item?.status!=='accepted'||item.output?.sha256!==(anchor.originalSha256??anchor.sourceSha256)||!item.components)bad('原底图与组件核验记录不完整。');
 const bytes=await readFile(item.source.path),parts=anchor.temporary?null:await readFile(item.components.path);
 if(digest(bytes)!==item.source.sha256||parts&&digest(parts)!==item.components.sha256)bad('原底图素材记录有变化。');
 const path=join(sourceDir,'screen.png');
 await writeFile(path,bytes,{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});
 if(digest(await readFile(path))!==item.source.sha256)bad('返工底图原图有变化。');
 return parts?JSON.parse(parts).components:[{id:'reference',role:'background',name:'临时整屏参考'}];
}
export async function seedAccepted(anchor,parts,path,invoke,bad){
 const member=async()=> (await json(path)).items.find(i=>i.stem==='screen');
 let item=await member();
 if(item.status==='pending'){
  await invoke('copy-final',path,'--stem','screen','--source',anchor.path,'--authorization',(anchor.temporary?'连续生成，仅复制参考图，不晋级原件 ':'已确认返工范围，复用验收原件 ')+anchor.resultVersionId,
   '--review-note',anchor.temporary?'仅核实参考副本字节，原候选仍待修':'同工程、同风格与同设计尺寸，继承已通过的原始完整底图');
  item=await member();
 }
 if(item.status==='components_pending'){
  const job=await json(path),call=job.calls.find(c=>c.id===item.active_call);
  const proof=await json(call.verification.path);
  if(call.result.sha256!==anchor.sourceSha256)bad('底图复制摘要不符。');
  if(!item.components){
   const file=join(job.candidate_dir,'inherited-parts.json');
   await writeFile(file,JSON.stringify({schema_version:1,item_id:'screen',image_sha256:anchor.sourceSha256,source_sha256:item.source.sha256,
    spec_sha256:proof.review_inputs.spec_sha256,coordinate_space:'source',canvas_size:item.source_size,components:parts,review_note:'继承原清单的源图坐标，实际视觉以绑定底图为准，版本 '+anchor.resultVersionId}));
   await invoke('sync-components',path,'--stem','screen','--file',file);
  }
  await invoke('mark',path,'--stem','screen','--status','accepted','--promote-from',call.result.path,'--verification',call.verification.path);
 }
 if((await member()).output?.sha256!==anchor.sourceSha256||(await member()).status!=='accepted')bad('请核对底图继承凭据。');
}
