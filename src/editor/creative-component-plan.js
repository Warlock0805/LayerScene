import {installationRoot} from './installation.js';
import {readFile} from 'node:fs/promises';
import {digest} from './reference-planning.js';
import {isDeepStrictEqual} from 'node:util';

export async function componentGuide(){
 const text=await readFile(new URL('resources/creative-workflow/component-reuse-v5/SKILL.md',installationRoot),'utf8');
 return {version:'component-reuse-v5',sha256:digest(text),text};
}

function sourceOf({pageId,name,source,list,style}){
 return {pageId,name,sourceVersionId:source.versionId,sourceSha256:source.sha256,style:style?.digest,
  revisionId:list.id,sha256:list.sha256,observationVersion:list.observationVersion};
}

export function componentScope(items,pages,reviewed,bad,stage){
 const sources=pages.filter(p=>p.list&&!p.issue).map(sourceOf);
 for(const item of items){
  const row=reviewed?.find(r=>r.pageId===item.pageId)??(stage==='observe'?item.componentOrigin:null);
  const popup=stage==='observe'&&item.corrections?.find(c=>c.kind==='popup'&&!c.popup?.implicit)?.popup;
  const edge=popup?(popup.base&&{baseId:popup.base.pageId,kind:'modal_panel',delta:'复用可见底图组件，独立识别弹窗与遮罩'}) :row?.link;
  if(edge){
   const parent=pages.find(p=>p.pageId===edge.baseId);
   const inBatch=items.some(p=>p.pageId===edge.baseId);
   if(popup&&(parent?.source?.versionId!==popup.base.versionId||parent.source.sha256!==popup.base.sha256)){
    item.componentIssue='专项底图版本已变化，请核对最新采用版后重新复审。';
   }else if(parent?.source&&(inBatch||sources.some(x=>x.pageId===edge.baseId))&&parent.style?.digest===item.style?.digest){
    item.componentBase={pageId:parent.pageId,name:parent.name,versionId:parent.source.versionId,inBatch,kind:edge.kind,delta:edge.delta,
     historicalVersion:row?.base?.versionId,changed:!!row?.base?.versionId&&row.base.versionId!==parent.source.versionId};
   }else item.componentNotice='父页未纳入或没有同风格可核对清单，按本页整图完整识别';
  }
  const refs=item.list?.reuseSources??[];
  item.waitFor=[...new Set(refs.filter(ref=>items.some(i=>i.pageId===ref.pageId&&i.list?.pending.includes(ref.sourceId))).map(ref=>ref.pageId))];
 }
 const seen=new Set(),active=new Set(),ordered=[];
 function visit(i){
  if(active.has(i)){
   const path=[...active];
   for(const member of path.slice(path.indexOf(i)))member.componentIssue='组件继承关系成环，请修正来源后重新核对清单。';
   return;
  }
  if(seen.has(i))return;
  active.add(i);
  for(const id of [...i.waitFor,i.componentBase?.pageId]){
   const parent=items.find(p=>p.pageId===id);
   if(parent){
    visit(parent);
    if(parent.componentIssue)i.componentIssue??='来源页待核对，'+parent.componentIssue;
   }
  }
  active.delete(i);seen.add(i);ordered.push(i);
 }
 items.forEach(visit);
 items.splice(0,items.length,...ordered);
 return sources;
}

export function componentSources(record,item){
 const {scope:s,progress}=record;
 const same=x=>x.pageId!==item.pageId&&x.style===item.style?.digest;
 const sources=new Map((s.componentSources??[]).filter(same).map(x=>[x.pageId,x]));
 for(const other of s.items){
  const peer=progress[other.pageId];
  const list=peer.list??(s.stage==='full'?null:other.list);
  if(!list)continue;
  const entry=sourceOf({...other,list,source:{versionId:peer.sourceVersionId??other.source.versionId,sha256:peer.sourceSha256??other.source.sha256}});
  if(same(entry))sources.set(entry.pageId,entry);
 }
 return [...sources.values()];
}

export async function incrementalPlan({record,item,step,prepared,components,project,bad}){
 const {scope:s}=record,base=item.componentBase;
 const corrections=prepared.corrections??[];
 const sources=step.componentSources??componentSources(record,item);
 const catalog=[];
 for(const entry of sources){
  const list=project.canvasComponentLists?.findLast(l=>l.pageId===entry.pageId&&l.sourceVersionId===entry.sourceVersionId);
  if(!list||list.id!==entry.revisionId||list.sourceSha256!==entry.sourceSha256||list.listSha256!==entry.sha256||
    (list.observationVersion??0)!==entry.observationVersion){
   if(entry.pageId===base?.pageId)bad('同族父清单已变化，请重新核对。');
   continue;
  }
  catalog.push({...entry,rows:list.rows,observations:list.observations});
 }
 const parent=base&&catalog.find(x=>x.pageId===base.pageId);
 if(base){
  const versionId=base.versionId??record.progress[base.pageId]?.sourceVersionId;
  if(!parent||parent.sourceVersionId!==versionId)bad('等待父页的确切组件清单。');
  const current=await components.prepare({projectId:project.id,pageId:base.pageId,sourceVersionId:versionId});
  if(current.listFileStatus!=='verified'||current.list?.id!==parent.revisionId)bad('同族父清单文件未核实。');
  parent.filePath=current.filePath;
  parent.ordinaryTexts=current.list.ordinaryTexts;
 }
 const hash=digest([s.batchId,item.pageId,prepared.source.sha256,s.workflows.incremental.sha256,base,sources,corrections]);
 return {sources,catalog,corrections,output:{base,parent,digest:hash,skill:s.workflows.incremental,
  project:catalog.filter(x=>x!==parent).map(({observations,...source})=>source)}};
}

const evidence=s=>typeof s==='string'&&s.trim().length>0&&s.length<=500;
const definition=({id,...fields})=>fields;
export function incrementalReceipt(plan,input,bad){
 const {output,catalog,corrections}=plan;
 const {decisions=[],correctionReview=[],planDigest,observations=[]}=input;
 const pending=corrections.filter(c=>!c.resolution);
 if(![decisions,correctionReview,observations].every(Array.isArray))bad('请提交逐项观察、继承判断及修正记录。');
 if((output.base||decisions.length||pending.length||planDigest)&&planDigest!==output.digest)bad('请按 prepare 的最新组件依据提交回执。');
 const used=new Set(),targets=new Set(),links=[],expanded=[...observations],changes=[];
 for(const d of decisions){
  const source=catalog.find(x=>x.pageId===d?.pageId);
  const row=source?.rows.find(r=>r.id===d.sourceId);
  if(!row||used.has(d.pageId+':'+d.sourceId)||!evidence(d.evidence)||!['reuse','layout','change','omit'].includes(d.action))
   bad('请逐件核对来源、变化类型及依据。');
  used.add(d.pageId+':'+d.sourceId);
  if(d.action==='omit')continue;
  if(!d.componentId||targets.has(d.componentId))bad('目标组件缺失或重复。');
  targets.add(d.componentId);
  if(d.action==='change'){changes.push(d.componentId);continue;}
  const o=source.observations?.find(o=>o.componentId===d.sourceId);
  if(!o||o.status!=='observed'||!o.referenceBBox||!Array.isArray(d.referenceBBox)||!Number.isInteger(d.z)||o.question||o.fill||o.progress||observations.some(x=>x.componentId===d.componentId))
   bad('请独立观察进度、存疑或变化组件。');
  const {componentId,referenceBBox,z,repeatBoxes,instanceDetails,evidence:proof}=d;
  expanded.push({componentId,referenceBBox,z,repeatBoxes,instanceDetails,evidence:proof,
   ...(o.palette&&['component-reuse-v3','component-reuse-v4','component-reuse-v5'].includes(output.skill.version)?{palette:o.palette}:{}),includes:o.includes,excludes:o.excludes,
   status:'observed',observationMethod:'actual-image-review'});
  links.push({pageId:d.pageId,sourceId:d.sourceId,componentId,revisionId:source.revisionId,sha256:source.sha256,
   observationVersion:source.observationVersion,sourceVersionId:source.sourceVersionId,sourceSha256:source.sourceSha256});
 }
 if(output.parent?.rows.some(r=>!used.has(output.parent.pageId+':'+r.id)))bad('同族父清单有未核对的组件。');
 return {observation:{...input,observations:expanded},bind(result){
  for(const link of links){
   const old=catalog.find(s=>s.pageId===link.pageId).rows.find(r=>r.id===link.sourceId);
   const row=result.rows.find(r=>r.id===link.componentId);
   if(!row||!isDeepStrictEqual(definition(old),definition(row)))bad('复用件定义变化，请改为独立观察。');
  }
  if(changes.some(id=>!observations.some(o=>o.componentId===id)))bad('变化件需要本页实际观察。');
  if(correctionReview.length!==pending.length)bad('请逐项核对修正清单，依据不足时保留待核对。');
  const fixes=pending.map(c=>bindCorrection(c,correctionReview.find(x=>x?.id===c.id),result,links,bad));
  const unique=fixes.filter(x=>x.status==='bound'&&!x.popup).map(x=>x.componentId??'text:'+x.textIndex);
  if(new Set(unique).size!==unique.length)bad('多条修正指向相同实例，请拆分或保留待核对。');
  return {digest:output.digest,base:output.base,links,changes,fixes,decisions:decisions.map(({pageId,sourceId,action,componentId,evidence})=>({pageId,sourceId,action,componentId,evidence}))};
 }};
}

function bindCorrection(c,r,result,links,bad){
 if(!r||!evidence(r.evidence)||!['bound','pending'].includes(r.status))bad('请记录修正项的定位依据或待确认原因。');
 const fix={id:c.id,status:r.status,evidence:r.evidence};
 if(r.status==='pending')return fix;
 if(c.expected!==r.expected)bad('修正目标值与复审不一致。');
 if(c.kind==='popup'){
  const {foreground,foregroundTexts,opacity}=r;
  if(!['layers','component'].includes(c.popup.route))bad('专项仍待核对，请先完成复审。');
  if(!Number.isInteger(opacity)||opacity<0||opacity>100||c.popup.opacity!==null&&opacity!==c.popup.opacity)
   bad('请核对遮罩浓度与专项清单。');
  if(!Array.isArray(foreground)||!foreground.length||!Array.isArray(foregroundTexts)||
   new Set(foreground).size!==foreground.length||new Set(foregroundTexts).size!==foregroundTexts.length||
   foreground.some(id=>!result.observations.some(o=>o.componentId===id&&!o.question))||
   foregroundTexts.some(i=>!Number.isInteger(i)||!result.ordinaryTexts[i]))
   bad('请按清单逐件核对弹窗前景和独立文字。');
  if(c.popup.route==='component'&&foreground.every(id=>links.some(l=>l.componentId===id)))
   bad('请单独观察需补全的前景组件。');
  return {...fix,popup:{foreground,foregroundTexts,opacity,base:c.popup.base}};
 }
 if(['config','number','time','quality'].includes(c.kind)){
  const t=result.ordinaryTexts[r.textIndex];
  if(!Number.isInteger(r.textIndex)||!t||!t.content||![c.actual,c.expected].includes(t.content))bad('请定位需修正的独立普通文字。');
  return {...fix,textIndex:r.textIndex,content:t.content};
 }
 const o=result.observations.find(o=>o.componentId===r.componentId);
 if(!o||o.question)bad('修正项缺少准确的目标组件。');
 if(c.kind==='progress'&&(!o.fill||!o.progress||o.repeatBoxes?.length||o.instanceDetails?.length||!Number.isFinite(c.progress)))bad('请单独识别修正槽的完整范围和显示进度。');
 if(c.kind==='layer'){
  const behind=result.observations.find(x=>x.componentId===r.behindId);
  if(!behind||!(o.z>behind.z))bad('请核对遮挡关系及前后组件的层序。');
  fix.behindId=r.behindId;
 }
 if(c.route==='component'&&links.some(l=>l.componentId===r.componentId))bad('待替换组件需要单独核对。');
 return {...fix,componentId:r.componentId};
}
