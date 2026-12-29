import {listIdentity} from './component-list-evidence.js';
import {layerCapabilities} from './project-features.js';
import {creativeRecords} from './creative-records.js';
import {layerDecision,comparisonOrigin,layerReviewHistory} from './layer-review.js';
import {assemblyProfile,assemblyVersion,knownQualityProfile,qualityRules} from './creative-assembly.js';
import {creativeDefectLabels} from '../../public/editor/creative-scope.js';
import {readFile} from 'node:fs/promises';
import {installationRoot} from './installation.js';
import {digest} from './reference-planning.js';
import {stableId} from './batch-workbench-layout.js';
import {imageVersionCanvas} from './image-version-canvas.js';
import {reviewList} from './image-version-layered.js';
import {editOrigin} from './creative-adopted-edit.js';
import {exactCandidate,followUp} from './creative-stage.js';
import {auditLayers,indexTracks,inspectReuse,bindVariant} from './layer-quality.js';
import {buildAdaptationReview} from './adaptation-layout.js';

export {layerDecision};

export async function assemblyGuide(){
 const version=assemblyVersion;
 const text=await readFile(new URL('resources/creative-workflow/'+version+'/SKILL.md',installationRoot),'utf8');
 return {version,sha256:digest(text),text};
}
const {profile}=assemblyProfile(assemblyVersion);
function inspectionBasis({profile:rule=profile,inspectionVersion,productionVersion}){
 return {profile:rule,inspectionVersion,productionVersion};
}
function brief(report){
 const {changes,issues,summary,probes,viewports}=report;
 return {...inspectionBasis(report),changes,issues,summary,probes,viewports};
}
function localRepairs(rows){
 const queue=new Map();
 for(const row of rows)for(const issue of row.issues??[]){
  if(issue.kind!=='material')continue;
  const ref=row.refs?.find(r=>r.id===issue.id);
  const target=row.probes.find(p=>p.id===issue.id)?.target;
  if(!ref||!target)continue;
  const key=[ref.sha256,target.width.toFixed(1),target.height.toFixed(1)].join(':');
  if(!queue.has(key))queue.set(key,{name:issue.name,source:ref.sha256,width:target.width,height:target.height,pages:[],maximum:6});
  const entry=queue.get(key);
  if(!entry.pages.includes(row.name))entry.pages.push(row.name);
 }
 return [...queue.values()];
}
function review(layout,source,versionId){
 const {width,height}=layout;
 return buildAdaptationReview({},{},{layout,source,designSize:{width,height},fingerprint:versionId})
  .viewports.map(({width,height,issues})=>({width,height,issues}));
}

// 另存的分层稿可能引用上一个分层保存版。逐级校验同页父版，不能跨分支猜测来源。
export function layerAncestry(nodes,node,sourceId,sourceHash){
 const seen=new Set(),parents=[];
 while(node?.kind==='layered'&&node.layeredSnapshot&&node.parent&&!seen.has(node.id)){
  seen.add(node.id);
  const ref=node.parent;
  if(ref.versionId===sourceId)return ref.nodeId===sourceId&&(!sourceHash||ref.sha256===sourceHash)?parents:null;
  node=nodes.find(n=>n.id===ref.nodeId&&(n.versionId===ref.versionId||ref.layoutSha256||n.componentLayoutHistory?.includes(ref.versionId)));
  parents.push(ref);
 }
 return null;
}

// 列表与审核窗口使用同一版次选择规则，制作记录仍绑定当时生成的原版。
function savedLayerLine(nodes,ref){
 return ref&&nodes.find(n=>n.id===ref.nodeId&&(n.versionId===ref.versionId||
  Array.isArray(n.componentLayoutHistory)&&n.componentLayoutHistory.includes(ref.versionId)));
}
export function reviewLayerNode(candidates,draft,adopted,batchId,links=[]){
 const ref=adopted??draft;
 let node=ref?savedLayerLine(candidates,ref):candidates.at(-1);
 if(node&&ref){
  for(const n of candidates){
   const origin=n.qualityOrigin;
   if(adopted&&(!origin?.edgeOnly||!knownQualityProfile(origin.profile)||origin.result!==n.versionId))continue;
   if(!origin||origin.nodeId!==node.id||origin.versionId!==node.versionId)continue;
   if(origin.batchId===batchId||origin.result===n.versionId&&links.some(link=>
    link.nodeId===n.id&&link.versionId===n.versionId&&link.key===origin.key))node=n;
  }
 }
 return node;
}

export function reviewLayerSelection(graph,sourceId,step,batchId,created){
 const source=graph.nodes.find(n=>n.versionId===sourceId&&n.kind!=='layered');
 if(!source?.preview?.sha256)return {};
 const draft=step.layeredNodeId&&{nodeId:step.layeredNodeId,versionId:step.layered};
 const candidates=graph.nodes.filter(n=>layerAncestry(graph.nodes,n,sourceId,source.preview.sha256));
 const adopted=graph.adoptedLayered;
 const previous=savedLayerLine(graph.nodes,adopted);
 // 只有能证明采用版来自另一张整图时才回到本批确切保存版，采用仍需核对替换对象。
 const otherSource=draft&&previous&&!candidates.includes(previous)&&graph.nodes.some(n=>
  n.kind!=='layered'&&n.versionId!==sourceId&&n.preview?.sha256&&layerAncestry(graph.nodes,previous,n.versionId,n.preview.sha256));
 const node=created?candidates.find(n=>n.id===created.nodeId&&n.versionId===created.versionId):
  reviewLayerNode(candidates,draft,otherSource?null:adopted,batchId,step.layerCorrectionLinks);
 return {source,node};
}

// 检查结果只适用于当时的保存版、整图、清单和修正项。原制作报告继续留在 layerQuality。
function inspectionKey({ref,snapshot,source,sourceId,list,corrections}){
 return digest([ref,digest(snapshot),sourceId,source.sha256,list?.id,list?.listSha256,list?.observationVersion,corrections]);
}
function recentInspection(context){
 const check=context.step.layerInspection;
 if(check&&check.key===inspectionKey(context)&&knownQualityProfile(check.report?.profile))return check.report;
}
const canPersist=({row,result})=>!row.saved&&(!row.protectedPage||row.edgeOnly)&&result.changes.length>0;

export function createLayerQuality({service,components,layeredImageVersions:versions,load,save,bad}){
 async function pageInput(project,record,item,created,records){
  const {pageId,name}=item,projectId=project.id,page=service.pageFor(project,pageId);
  const graph=imageVersionCanvas(project,pageId),step=record.progress[pageId];
  let sourceId=record.scope.stage==='full'&&step.sourceVersionId||item.source.versionId;
  if(record.scope.stage==='restyle'){
   const original=exactCandidate(project,pageId,step);
   const adopted=project.visualDrafts?.candidates?.find(c=>c.pageId===pageId&&c.id===graph.adoptedWhole?.versionId);
   if(!original||!adopted||original!==adopted&&editOrigin(project,pageId,adopted)!==original)bad('当前采用整图与批次不匹配');
   sourceId=adopted.id;
  }else if(graph.adoptedWhole&&graph.adoptedWhole.versionId!==sourceId)bad('当前采用整图已变化');
  const {source,node}=reviewLayerSelection(graph,sourceId,step,record.scope.batchId,created);
  if(!source)bad('缺少来源图版');
  if(!node)bad('未找到匹配此整图的分层保存版');
  const parents=layerAncestry(graph.nodes,node,sourceId,source.preview.sha256);
  const ref={projectId,pageId,nodeId:node.id,versionId:node.versionId};
  const snapshot=await versions.qualitySnapshot(ref);
  const frozen=snapshot.restoration?.list;
  const parentBinding={versionId:sourceId,sha256:source.preview.sha256,...listIdentity(frozen)};
  for(const parent of parents){
   if(!await versions.qualityParent(ref,parent,parentBinding))bad('分层父版原件或摘要不匹配，保留现有保存版。');
  }
  if(snapshot.layout.width!==page.width||snapshot.layout.height!==page.height)bad('设计尺寸已变化，请先确认布局');
  const binding=page.imageVersionCanvas.adoptions?.findLast(a=>a.nodeId===ref.nodeId&&a.versionId===ref.versionId)?.componentSource;
  if([binding,snapshot.restoration?.source].some(s=>s&&(s.versionId!==sourceId||s.sha256!==source.preview.sha256)))
   bad('原整图依据不符，保留历史分层稿');
  const candidatesForSource=project.canvasComponentLists?.filter(x=>x.pageId===pageId&&x.sourceVersionId===sourceId&&x.sourceSha256===source.preview.sha256)??[];
  const originalList=step.list??item.list;
  const originalStep=step.layered===node.versionId&&originalList?.id===frozen?.id&&originalList?.sha256===frozen?.sha256;
  const evidence=originalStep&&frozen&&frozen.observationVersion==null&&originalList?.observationVersion!=null?
   {...frozen,observationVersion:originalList.observationVersion}:frozen;
  const list=reviewList(candidatesForSource,evidence,binding);
  if(!list&&(snapshot.restoration?.list||binding?.listId||candidatesForSource.length))bad('无法核对原清单修订，保留历史分层稿');
  const history=layerReviewHistory(page,records);
  const protectedPage=parents.length>0||!!graph.adoptedLayered||step.layerReview?.decision==='pass'||history.some(h=>h.versionId===node.versionId&&h.decision==='pass')||
   !!node.componentLayoutHistory?.length||!!node.qualityOrigin&&node.qualityOrigin.result!==node.versionId;
  const canTrimProtected=!created&&protectedPage&&!node.componentLayoutHistory?.length&&(!node.qualityOrigin||node.qualityOrigin.result===node.versionId);
  const corrections=item.corrections??followUp(record,pageId)?.items??[];
  const shared=records?.some(r=>r.progress?.[pageId]?.layerCorrectionLinks?.some(link=>link.nodeId===node.id&&link.versionId===node.versionId));
  return {recordId:record.scope.batchId,pageId,name,page,node,step,ref,snapshot,adopted:graph.adoptedLayered?.versionId??null,list,source:source.preview,sourceId,protectedPage,canTrimProtected,corrections,history,shared,
   readSource:async()=>{
    const {bytes}=await components.image({projectId,pageId,sourceVersionId:sourceId});
    if(digest(bytes)!==source.preview.sha256)bad('整图摘要已变化');
    return bytes;
   },bytes:a=>versions.asset(projectId,a.sha256)};
 }

 async function evaluate(context,tracks,edgeCache,rules){
  const {profile}=rules;
  const result=await auditLayers({...context,tracks,edgeCache,...rules,edgeOnly:context.canTrimProtected});
  Object.assign(result,{profile,inspectionVersion:rules.inspectionVersion,productionVersion:rules.productionVersion});
  const {node,ref,source,sourceId,corrections,history,snapshot,protectedPage,name,pageId}=context;
  const key=digest([profile,ref,digest(snapshot),sourceId,source.sha256,corrections,result.changes,result.issues,result.snapshot.layout]);
  const advance=!context.shared&&node.qualityOrigin?.batchId===context.recordId&&node.qualityOrigin.result===node.versionId&&
   context.step.layered!==node.versionId&&!context.page.imageVersionCanvas.nodes.some(n=>n.parent?.nodeId===node.id||n.qualityOrigin?.nodeId===node.id)&&
   !node.componentLayoutHistory?.length&&!history.some(h=>h.versionId===node.versionId&&h.decision!=='corrected')&&
   !context.page.imageVersionCanvas.adoptions?.some(a=>a.nodeId===node.id);
  const versionId=stableId('修正分层稿',key),nodeId=advance?node.id:stableId('修正图版',key);
  result.viewports=review(result.snapshot.layout,source,versionId);
  const saved=!advance&&context.page.imageVersionCanvas.nodes.find(n=>n.id===nodeId);
  const duplicate=saved||node.qualityOrigin?.result===node.versionId&&node.qualityOrigin.profile===profile&&!result.changes.length;
  if(saved&&saved.versionId!==versionId)result.issues.push({kind:'protected',name:'修正版',reason:'修正候选已有新保存版，请到图版核对。'});
  const row={pageId,name,nodeId:node.id,versionId:node.versionId,key,source,corrections,protectedPage,
   adopted:context.adopted,edgeOnly:!!(context.canTrimProtected&&result.changes.length&&result.changes.every(c=>c.kind==='trim'||c.kind==='bounds')),
   decision:layerDecision(history,context.step,node.versionId),history:history.slice(-5),saved:!!duplicate,
   ...brief(result),refs:result.refs,design:{width:snapshot.layout.width,height:snapshot.layout.height}};
  let link;
  if(saved&&saved.versionId===versionId&&!context.page.deletedImageVersionNodes?.includes(nodeId)){
   const origin=saved.qualityOrigin;
   if(origin?.key!==key||origin.result!==versionId||origin.nodeId!==node.id||origin.versionId!==node.versionId)
    bad('修正候选的来源已变化，请到图版核对。');
   const exact=await versions.qualitySnapshot({...ref,nodeId,versionId});
   if(digest(exact.quality?.origin??null)!==digest(origin)||digest(exact.layout)!==digest({...result.snapshot.layout,pageDigest:digest(result.snapshot.layout.layers)})||
    digest(exact.assets)!==digest(result.snapshot.assets))bad('修正候选与本次检查结果不一致，请核对保存版。');
   if(origin.batchId!==context.recordId)link={nodeId,versionId,key};
   else row.candidate={nodeId,versionId};
   row.decision=layerDecision(history,context.step,versionId);
  }
  const original=node.qualityOrigin;
  if(original?.result===node.versionId){
   row.before=comparisonOrigin(context.page,node);
   row.applied=snapshot.quality?.changes??[];
  }
  return {context,result,row,nodeId,versionId,link};
 }

 function linkCorrection({context:{step},row,link}){
  if(!link)return false;
  row.candidate={nodeId:link.nodeId,versionId:link.versionId};
  const links=step.layerCorrectionLinks??=[];
  if(links.some(l=>l.key===link.key&&l.versionId===link.versionId&&l.nodeId===link.nodeId))return false;
  links.push(link);
  return true;
 }

 async function rememberInspections(record,entries){
  let changed=false;
  for(const entry of entries){
   const {context,row}=entry;
   const {step}=context;
   if(linkCorrection(entry))changed=true;
   if(row.candidate)continue;
   const check={key:inspectionKey(context),report:brief(row)};
   if(digest(step.layerInspection??null)===digest(check))continue;
   step.layerInspection=check;
   changed=true;
  }
  if(changed)await save(record);
 }

 async function persist(project,batchId,entries){
  const qualityGraphs=[],checked=new Set();
  for(const entry of entries){
   if(!canPersist(entry))continue;
   const {context,result,row,nodeId,versionId}=entry;
   const {node,ref,page,sourceId}=context;
   const graph=structuredClone(page.imageVersionCanvas);
   if(nodeId!==node.id&&graph.nodes.some(n=>n.id===nodeId))bad('该候选已存在，请刷新图版。');
   const next={id:nodeId,versionId,kind:'layered',...layerCapabilities(result.snapshot.layout.layers),layeredSnapshot:true,name:page.name+' · 分层自动修正',
    parent:node.parent,status:'分层还原稿',preview:node.preview&&{width:page.width,height:page.height},
    qualityOrigin:{...inspectionBasis(row),...(row.edgeOnly?{edgeOnly:true}:{}),batchId,nodeId:node.id,versionId:node.versionId,key:row.key,result:versionId}};
   if(nodeId===node.id){
    Object.assign(next.qualityOrigin,{nodeId:node.qualityOrigin.nodeId,versionId:node.qualityOrigin.versionId,previousVersionId:node.versionId});
   }
   const snapshot=result.snapshot;
   for(const asset of snapshot.assets){
    if(checked.has(asset.sha256)||result.generated.has(asset.sha256))continue;
    await context.bytes(asset);
    checked.add(asset.sha256);
   }
   snapshot.quality={...brief(result),origin:next.qualityOrigin};
   snapshot.layout.pageDigest=digest(snapshot.layout.layers);
   await versions.saveQualitySnapshot({...ref,nodeId,versionId},snapshot,result.generated);
   if(nodeId===node.id)graph.nodes[graph.nodes.findIndex(n=>n.id===nodeId)]=next;
   else graph.nodes.push(next);
   (graph.qualityReviews??=[]).push({batchId,sourceId,versionId,from:node.versionId,at:new Date().toISOString(),
    decision:'corrected',...inspectionBasis(row),key:row.key,changes:result.changes,remaining:result.issues.length});
   qualityGraphs.push({pageId:page.id,graph});
   row.candidate={nodeId,versionId};row.saved=true;row.decision=undefined;
  }
  if(qualityGraphs.length)await service.save(project.id,{qualityGraphs},project.revision);
  return qualityGraphs.length;
 }

 async function layerQuality(id,input){
  const {batchId,hash,action='preview'}=input;
  return service.candidateOperation('creative:'+id,()=>service.candidateOperation(id,async()=>{
   const record=await load(id,batchId);
   if(record.hash!==hash||record.cancelled||!['preview','apply','review','variant','auto','list','adoptPassed'].includes(action))bad('请刷新批次后重试。');
   await service.open(id,{onlyIfClosed:true});
   const project=service.current(id),revision=project.revision;
   const write=action!=='preview'&&action!=='list';
   if(write&&(input.revision!==revision||Object.values(record.progress).some(p=>p.state==='running'||p.unknown)))bad('工程已变化或仍有在途任务，请刷新检查。');
   const binding=record.scope.workflows?.assembly;
   if(input.inspection!==undefined&&action!=='auto')bad('仅重新检查时可以切换检查标准。');
   const rules=record.scope.assembly&&!binding?undefined:qualityRules(binding,input.inspection);
   if(!rules&&action!=='list')bad('无法核对原装配工作流，请保留已有分层稿和审核记录。');
   if(rules?.manual&&!['list','review','adoptPassed'].includes(action))bad('原工作流仅支持人工审核。如需自动修正，请按最新标准检查。');
   const records=await creativeRecords(service).all(id);
   const contexts=[],rows=[],entries=[];
   for(const item of record.scope.items){
    if(['review','variant'].includes(action)&&item.pageId!==input.pageId)continue;
    if(action==='auto'&&Array.isArray(input.pageIds)&&!input.pageIds.includes(item.pageId))continue;
    try{contexts.push(await pageInput(project,record,item,undefined,records));}
    catch(e){rows.push({name:item.name,pageId:item.pageId,skip:e.message});}
   }
   if(action==='adoptPassed'){
    if(!Array.isArray(input.pages)||!input.pages.length||new Set(input.pages.map(p=>p?.pageId)).size!==input.pages.length)bad('请核对本次采用范围。');
    const qualityGraphs=[];
    for(const choice of input.pages){
     const c=contexts.find(v=>v.pageId===choice?.pageId);
     if(!c||choice.nodeId!==c.node.id||choice.versionId!==c.node.versionId||
        layerDecision(c.history,c.step,choice.versionId)?.decision!=='pass')bad('审核通过范围已变化，请刷新集中审核。');
     if(c.adopted===choice.versionId){
      // 读取时已还原的清单可能仅在内存中。按磁盘采用记录决定是否需要补证。
      const graph=await versions.adoptLocked({...c.ref,expectedAdoptedVersionId:c.adopted},null,true);
      if(graph)qualityGraphs.push({pageId:c.pageId,graph});
      continue;
     }
     if(choice.expectedAdopted!==c.adopted||c.adopted&&input.replace!==true)bad('替换采用版前请核对影响范围。');
     const graph=await versions.adoptLocked({...c.ref,expectedAdoptedVersionId:c.adopted},null,true);
     qualityGraphs.push({pageId:c.pageId,graph});
    }
    if(qualityGraphs.length)await service.save(id,{qualityGraphs},revision);
    return {count:qualityGraphs.length,revision:service.current(id).revision,calls:0};
   }
   if(action==='list'){
    // 常规集中审核只读已保存的结果，打开弹窗不会运行修正。
    for(const c of contexts){
     const {pageId,name,node,source,adopted,snapshot,history,corrections,protectedPage}=c;
     const {layout,quality}=snapshot,step=record.progress[pageId],origin=node.qualityOrigin;
     const previous=origin?.result===node.versionId&&comparisonOrigin(c.page,node);
     const original=quality?.origin?.result===node.versionId?quality:step.layered===node.versionId?step.layerQuality:null;
     const report=recentInspection(c)??original;
     rows.push({pageId,name,nodeId:node.id,versionId:node.versionId,source,adopted,corrections,protectedPage,
      inspectionVersion:report?.inspectionVersion,productionVersion:binding?.version??report?.productionVersion,
      refs:layout.layers.filter(l=>l.type==='image').map(l=>({id:l.id,sha256:snapshot.assets.find(a=>a.versionId===l.versionId)?.sha256})),
      design:{width:layout.width,height:layout.height},history:history.slice(-5),
      decision:layerDecision(history,step,node.versionId),
      before:previous||undefined,
      saved:!!previous,changes:[],applied:original?.changes??[],issues:report?.issues??[],probes:report?.probes??[],
      summary:report?.summary??{},viewports:report?.viewports??review(layout,source,node.versionId)});
    }
    const repairs=localRepairs(rows);
    for(const row of rows)delete row.refs;
    return {revision,rows,count:0,calls:0,profile:rules?.profile,repairs};
   }
   if(action==='variant'){
    const c=contexts[0];
    if(!c||c.protectedPage||input.versionId!==c.ref.versionId||input.nodeId!==c.ref.nodeId)bad('图版已变化或已保护，请重新核对。');
    const report=await evaluate(c,indexTracks([c]),undefined,{...rules,trimEdges:false});
    const issue=report.result.issues.find(i=>i.id===input.instanceId&&i.choices?.length);
    const choice=issue?.choices.find(x=>x.id===input.sourceId&&x.sha256===input.sha256&&x.versionId===input.assetVersion);
    if(!choice)bad('请选择此实例已核对的可用版本。');
    const snapshot=structuredClone(c.snapshot);
    const change=bindVariant(snapshot,issue,choice);
    if(!change)bad('无法核对此实例的素材绑定。');
    await c.bytes(snapshot.assets.find(a=>a.versionId===choice.versionId));
    const key=digest([rules.profile,hash,c.ref,digest(c.snapshot),change.id,choice]);
    const versionId=stableId('分层换件',key),nodeId=stableId('换件图版',key);
    const result={snapshot,changes:[change],issues:[],generated:new Map(),viewports:review(snapshot.layout,c.source,versionId)};
    const row={key,...rules};Object.assign(result,rules);
    await persist(project,batchId,[{context:c,result,row,nodeId,versionId}]);
    return {revision:service.current(id).revision,candidate:row.candidate,change};
   }
   if(action==='review'){
    const c=contexts.find(c=>c.pageId===input.pageId);
    const {versionId,decision}=input;
    if(!c||!imageVersionCanvas(project,c.pageId).nodes.some(n=>n.versionId===versionId&&n.id===input.nodeId&&n.kind==='layered')||!['pass','repair','hold'].includes(decision)||versionId!==c.node.versionId&&
      !c.page.imageVersionCanvas.nodes.some(n=>n.id===input.nodeId&&n.versionId===versionId&&n.qualityOrigin?.result===versionId&&n.qualityOrigin.versionId===c.node.versionId&&n.qualityOrigin.batchId===batchId))
     bad('复核对象已变化，请刷新后再操作。');
    const graph=structuredClone(c.page.imageVersionCanvas),note=String(input.note??'').trim().slice(0,1000);
    const adopting=input.adopt===true;
    if(adopting&&(decision!=='pass'||input.expectedAdopted!==c.adopted||
      c.adopted&&c.adopted!==versionId&&input.replace!==true))bad('请重新核对当前采用版，替换前需明确确认。');
    const defects=input.defects??[];
    if(!Array.isArray(defects)||defects.some(d=>typeof d!=='string'||!Object.hasOwn(creativeDefectLabels,d)))bad('请核对返修缺陷类型。');
    const comment=String(input.comment??note).trim().slice(0,800);
    if(decision==='repair'&&(!note||!comment&&!defects.some(k=>k!=='other')))bad('请勾选缺陷或说明问题。');
    const prior=layerDecision(c.history,c.step,versionId),switching=adopting&&c.adopted!==versionId;
    const at=new Date().toISOString();
    const revised=prior?.decision!==decision||prior.note!==note||
     decision==='repair'&&(prior.comment!==comment||digest(prior.defects??[])!==digest(defects));
    if(switching||revised){
     const reviewed=c.ref.versionId===versionId?c:await pageInput(project,record,record.scope.items.find(item=>item.pageId===c.pageId),{nodeId:input.nodeId,versionId});
     const saved=reviewed.snapshot.quality;
     const findings=recentInspection(reviewed)??(saved?.origin?.result===versionId&&knownQualityProfile(saved.profile)?saved:
      rules.manual?{...rules,issues:[]}:(await evaluate(reviewed,indexTracks([reviewed]),undefined,rules)).row);
     (graph.qualityReviews??=[]).push({batchId,versionId,decision,note,comment,defects,at,profile:findings.profile,inspectionVersion:findings.inspectionVersion,productionVersion:binding?.version,adopted:adopting||c.adopted===versionId,
      sourceId:c.sourceId,issues:findings.issues,checks:findings.probes?.length??0});
     if(switching)await versions.adoptLocked({projectId:id,pageId:c.pageId,nodeId:input.nodeId,versionId,expectedAdoptedVersionId:c.adopted},graph.qualityReviews);
     else await service.save(id,{qualityGraphs:[{pageId:c.pageId,graph}]},revision);
    }
    const step=record.progress[c.pageId];
    if(record.scope.assembly&&step.layered===versionId&&step.layeredNodeId===input.nodeId){
     const previous=layerDecision(c.history,step,versionId),adopted=adopting||c.adopted===versionId;
     if(revised||previous?.adopted!==adopted){
      step.layerReview={decision,note,comment,defects,versionId,at,adopted};
      (step.layerReviews??=[]).push(step.layerReview);
      await save(record);
     }
    }
    const history=layerReviewHistory({id:c.pageId,imageVersionCanvas:graph},records);
    return {revision:service.current(id).revision,decision,adopted:adopting?versionId:c.adopted,history:history.slice(-5)};
   }
   const tracks=indexTracks(contexts),edgeCache=new Map();
   for(const c of contexts){
    try{const entry=await evaluate(c,tracks,edgeCache,rules);entries.push(entry);rows.push(entry.row);}
    catch(e){rows.push({pageId:c.pageId,name:c.name,skip:e.message});}
   }
   const groups=inspectReuse(rows),repairs=localRepairs(rows);
   for(const row of rows)if(row.refs){
    for(const change of row.changes){
     const ref=row.refs.find(x=>x.id===change.id);
     if(ref)change.shared=[...new Set(groups.get(ref.sha256).map(x=>x.row.name))];
    }
    delete row.refs;
   }
   const planHash=digest([id,batchId,hash,revision,rows]);
   let count=0;
   if(write){
    const eligible=entries.filter(canPersist);
    const selected=action==='auto'&&input.pageIds===undefined?eligible:eligible.filter(e=>Array.isArray(input.pageIds)&&input.pageIds.includes(e.row.pageId));
    if(action==='auto'&&input.pageIds!==undefined&&(!Array.isArray(input.pageIds)||input.pageIds.length!==1||!contexts.some(c=>c.pageId===input.pageIds[0])))bad('请核对要修正的页面。');
    if(action==='apply'&&(!Array.isArray(input.pageIds)||!selected.length||selected.length!==input.pageIds.length||input.planHash!==planHash))bad('修正范围或依据已变化，请重新检查。');
    count=await persist(project,batchId,selected);
    if(action==='auto')await rememberInspections(record,entries);
   }
   return {revision:service.current(id).revision,planHash,rows,count,repairs,profile:rules.profile,inspectionVersion:rules.inspectionVersion,productionVersion:binding?.version,calls:0};
  }));
 }

 async function afterRestore(id,record,item,step){
  const version=record.scope.workflows.assembly?.version;
  if(!assemblyProfile(version))return;
  await service.candidateOperation(id,async()=>{
   const project=service.current(id);
   let entry;
   try{
    entry=await inspectRestored(project,record,item,step);
   }catch(e){
    // 保留已生成的原稿，缺少核验依据时不派生版本，交集中审核。
    step.layerQuality={profile:assemblyProfile(version).profile,changes:[],issues:[{kind:'source',name:item.name,reason:e.message}],probes:[]};
    return;
   }
   await persist(project,record.scope.batchId,[entry]);
   linkCorrection(entry);
   const {row}=entry;
   if(row.candidate){
    step.qualityBase={nodeId:step.layeredNodeId,versionId:step.layered};
    step.layered=row.candidate.versionId;step.layeredNodeId=row.candidate.nodeId;
   }
   step.layerQuality=brief(row);
  });
 }

 async function inspectRestored(project,record,item,step){
   const context=await pageInput(project,record,item,{nodeId:step.layeredNodeId,versionId:step.layered});
   const donors=[],seen=new Set([item.componentBase?.pageId,...(item.list?.reuseSources??[]).map(r=>r.pageId)]);
   for(const parent of record.scope.items.filter(r=>seen.has(r.pageId)&&record.progress[r.pageId].state==='completed')){
    const previous=record.progress[parent.pageId];
    const origin=previous.qualityBase??{nodeId:previous.layeredNodeId,versionId:previous.layered};
    if(!origin.nodeId)continue;
    try{donors.push(await pageInput(project,record,parent,origin));}
    catch(error){if(!error.status)throw error;}
   }
   const rules=qualityRules(record.scope.workflows.assembly);
   if(!rules)bad('装配工作流版本与冻结正文不符，请核对原任务。');
   const entry=await evaluate(context,indexTracks([context,...donors]),undefined,rules);
   inspectReuse([entry.row,...donors.map(({snapshot,name})=>{
    const refs=snapshot.layout.layers.filter(l=>l.type==='image').map(l=>({
     id:l.id,name:l.name.replace(/^未解锁\s*·\s*/,'').replace(/\s*·\s*\d+$/,''),
     sha256:snapshot.assets.find(a=>a.versionId===l.versionId)?.sha256}));
    return {name,issues:[],refs};
   })]);
   return entry;
 }
 return {layerQuality,afterRestore};
}
