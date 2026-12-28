import {creativeDefectLabels} from '../../public/editor/creative-scope.js';
import {readFile} from 'node:fs/promises';
import {installationRoot} from './installation.js';
import {digest} from './reference-planning.js';
import {stableId} from './batch-workbench-layout.js';
import {imageVersionCanvas} from './image-version-canvas.js';
import {readLayeredImageVersionPng} from './image-version-layered.js';
import {editOrigin} from './creative-adopted-edit.js';
import {exactCandidate,followUp} from './creative-stage.js';
import {auditLayers,indexTracks,inspectReuse,bindVariant} from './layer-quality.js';
import {buildAdaptationReview} from './adaptation-layout.js';

export async function assemblyGuide(){
 const version='component-assembly-v3';
 const text=await readFile(new URL('resources/creative-workflow/'+version+'/SKILL.md',installationRoot),'utf8');
 return {version,sha256:digest(text),text};
}
const profile='layer-quality-v2';
function brief(report){
 const {changes,issues,summary,probes,viewports}=report;
 return {profile:report.profile??profile,changes,issues,summary,probes,viewports};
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
  node=nodes.find(n=>n.id===ref.nodeId&&n.versionId===ref.versionId);
  if(!ref.sha256)return null;
  parents.push(ref);
 }
 return null;
}

// 列表与审核窗口使用同一版次选择规则，制作记录仍绑定当时生成的原版。
export function reviewLayerNode(candidates,draft,adopted,batchId){
 const pinned=draft&&candidates.find(n=>n.id===draft.nodeId&&n.versionId===draft.versionId);
 let node=adopted?candidates.find(n=>n.id===adopted.nodeId&&n.versionId===adopted.versionId):draft?pinned:candidates.at(-1);
 if(node&&(adopted||pinned)){
  for(const n of candidates){
   const origin=n.qualityOrigin;
   if(adopted&&(!origin?.edgeOnly||origin.profile!==profile||origin.result!==n.versionId))continue;
   if(origin?.batchId===batchId&&origin.nodeId===node.id&&origin.versionId===node.versionId)node=n;
  }
 }
 return node;
}
export function layerDecision(history,step,versionId){
 return history.findLast(h=>h.versionId===versionId)??(step.layerReview?.versionId===versionId?step.layerReview:null);
}

export function createLayerQuality({service,components,layeredImageVersions:versions,load,save,bad}){
 async function pageInput(project,record,item,created){
  const {pageId,name}=item,projectId=project.id,page=service.pageFor(project,pageId);
  const graph=imageVersionCanvas(project,pageId),step=record.progress[pageId];
  const draft=created??(step.layeredNodeId?{nodeId:step.layeredNodeId,versionId:step.layered}:null);
  let sourceId=record.scope.stage==='full'&&step.sourceVersionId||item.source.versionId;
  if(record.scope.stage==='restyle'){
   const original=exactCandidate(project,pageId,step);
   const adopted=project.visualDrafts?.candidates?.find(c=>c.pageId===pageId&&c.id===graph.adoptedWhole?.versionId);
   if(!original||!adopted||original!==adopted&&editOrigin(project,pageId,adopted)!==original)bad('当前采用整图与批次不匹配');
   sourceId=adopted.id;
  }else if(graph.adoptedWhole&&graph.adoptedWhole.versionId!==sourceId)bad('当前采用整图已变化');
  const source=graph.nodes.find(n=>n.versionId===sourceId&&n.kind!=='layered');
  if(!source||!source.preview?.sha256)bad('缺少来源图版');
  const candidates=graph.nodes.filter(n=>layerAncestry(graph.nodes,n,sourceId,source.preview.sha256));
  const node=created?candidates.find(n=>n.id===draft.nodeId&&n.versionId===draft.versionId):
   reviewLayerNode(candidates,draft,graph.adoptedLayered,record.scope.batchId);
  if(!node)bad('未找到匹配此整图的分层保存版');
  const parents=layerAncestry(graph.nodes,node,sourceId,source.preview.sha256);
  for(const parent of parents){
   const png=await readLayeredImageVersionPng(service,{projectId,pageId,nodeId:parent.nodeId,versionId:parent.versionId});
   if(png?.sha256!==parent.sha256)bad('分层父版原件或摘要不匹配，保留现有保存版。');
  }
  const ref={projectId,pageId,nodeId:node.id,versionId:node.versionId};
  const snapshot=await versions.qualitySnapshot(ref);
  if(snapshot.layout.width!==page.width||snapshot.layout.height!==page.height)bad('设计尺寸已变化，请先确认布局');
  const list=project.canvasComponentLists?.findLast(x=>x.pageId===pageId&&x.sourceVersionId===sourceId&&x.sourceSha256===source.preview.sha256);
  if(snapshot.restoration?.list&&snapshot.restoration.list.id!==list?.id)bad('原清单已更新，保留历史分层稿');
  const history=page.imageVersionCanvas.qualityReviews??[];
  const protectedPage=parents.length>0||!!graph.adoptedLayered||step.layerReview?.decision==='pass'||history.some(h=>h.versionId===node.versionId&&h.decision==='pass')||
   !!node.componentLayoutHistory?.length||!!node.qualityOrigin&&node.qualityOrigin.result!==node.versionId;
  const canTrimProtected=!created&&protectedPage&&!node.componentLayoutHistory?.length&&(!node.qualityOrigin||node.qualityOrigin.result===node.versionId);
  const corrections=item.corrections??followUp(record,pageId)?.items??[];
  return {pageId,name,page,node,step,ref,snapshot,adopted:graph.adoptedLayered?.versionId??null,list,source:source.preview,sourceId,protectedPage,canTrimProtected,corrections,history,
   readSource:async()=>{
    const {bytes}=await components.image({projectId,pageId,sourceVersionId:sourceId});
    if(digest(bytes)!==source.preview.sha256)bad('整图摘要已变化');
    return bytes;
   },bytes:a=>versions.asset(projectId,a.sha256)};
 }

 async function evaluate(context,tracks,edgeCache,trimEdges=true){
  const profile=trimEdges?'layer-quality-v2':'layer-quality-v1';
  const result=await auditLayers({...context,tracks,edgeCache,trimEdges,edgeOnly:context.canTrimProtected});
  result.profile=profile;
  const {node,ref,source,sourceId,corrections,history,snapshot,protectedPage,name,pageId}=context;
  const key=digest([profile,ref,digest(snapshot),sourceId,source.sha256,corrections,result.changes,result.issues,result.snapshot.layout]);
  const versionId=stableId('修正分层稿',key),nodeId=stableId('修正图版',key);
  result.viewports=review(result.snapshot.layout,source,versionId);
  const saved=context.page.imageVersionCanvas.nodes.find(n=>n.id===nodeId);
  const duplicate=saved||node.qualityOrigin?.profile===profile&&!result.changes.length;
  if(saved&&saved.versionId!==versionId)result.issues.push({kind:'protected',name:'修正版',reason:'修正候选已有新保存版，请到图版核对。'});
  const row={pageId,name,nodeId:node.id,versionId:node.versionId,key,source,corrections,protectedPage,
   adopted:context.adopted,edgeOnly:!!(context.canTrimProtected&&result.changes.length&&result.changes.every(c=>c.kind==='trim')),
   decision:layerDecision(history,context.step,node.versionId),history:history.slice(-5),saved:!!duplicate,
   ...brief(result),refs:result.refs,design:{width:snapshot.layout.width,height:snapshot.layout.height}};
  if(saved&&saved.versionId===versionId&&!context.page.deletedImageVersionNodes?.includes(nodeId)){
   row.candidate={nodeId,versionId};
   row.decision=history.findLast(h=>h.versionId===versionId);
  }
  const original=node.qualityOrigin;
  if(original?.result===node.versionId){
   if(context.page.imageVersionCanvas.nodes.some(n=>n.id===original.nodeId&&n.versionId===original.versionId)&&
      !context.page.deletedImageVersionNodes?.includes(original.nodeId))row.before={nodeId:original.nodeId,versionId:original.versionId};
   row.applied=snapshot.quality?.changes??[];
  }
  return {context,result,row,nodeId,versionId};
 }

 async function persist(project,batchId,entries){
  const qualityGraphs=[],checked=new Set();
  for(const {context,result,row,nodeId,versionId} of entries){
   const {node,ref,page,sourceId}=context;
   if(row.saved||(row.protectedPage&&!row.edgeOnly)||!result.changes.length)continue;
   const graph=structuredClone(page.imageVersionCanvas);
   if(graph.nodes.some(n=>n.id===nodeId))bad('该候选已存在，请刷新图版。');
   const next={id:nodeId,versionId,kind:'layered',layeredSnapshot:true,name:page.name+' · 分层自动修正',
    parent:node.parent,status:'分层还原稿',preview:node.preview&&{width:page.width,height:page.height},
    qualityOrigin:{profile:row.profile??profile,...(row.edgeOnly?{edgeOnly:true}:{}),batchId,nodeId:node.id,versionId:node.versionId,key:row.key,result:versionId}};
   const snapshot=result.snapshot;
   for(const asset of snapshot.assets){
    if(checked.has(asset.sha256)||result.generated.has(asset.sha256))continue;
    await context.bytes(asset);
    checked.add(asset.sha256);
   }
   snapshot.quality={...brief(result),origin:next.qualityOrigin};
   snapshot.layout.pageDigest=digest(snapshot.layout.layers);
   await versions.saveQualitySnapshot({...ref,nodeId,versionId},snapshot,result.generated);
   graph.nodes.push(next);
   (graph.qualityReviews??=[]).push({batchId,sourceId,versionId,from:node.versionId,at:new Date().toISOString(),
    decision:'corrected',key:row.key,changes:result.changes,remaining:result.issues.length});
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
   if(record.hash!==hash||record.cancelled||!['preview','apply','review','variant','auto','list'].includes(action))bad('请刷新批次后重试。');
   await service.open(id,{onlyIfClosed:true});
   const project=service.current(id),revision=project.revision;
   const write=action!=='preview'&&action!=='list';
   if(write&&(input.revision!==revision||Object.values(record.progress).some(p=>p.state==='running'||p.unknown)))bad('工程已变化或仍有在途任务，请刷新检查。');
   const contexts=[],rows=[],entries=[];
   for(const item of record.scope.items){
    if(['review','variant'].includes(action)&&item.pageId!==input.pageId)continue;
    if(action==='auto'&&Array.isArray(input.pageIds)&&!input.pageIds.includes(item.pageId))continue;
    try{contexts.push(await pageInput(project,record,item));}
    catch(e){rows.push({name:item.name,pageId:item.pageId,skip:e.message});}
   }
   if(action==='list'){
    // 常规集中审核只读已保存的结果，打开弹窗不会运行修正。
    for(const c of contexts){
     const {pageId,name,node,source,adopted,snapshot,history,corrections,protectedPage}=c;
     const {layout,quality}=snapshot,step=record.progress[pageId],origin=node.qualityOrigin;
     const previous=origin?.result===node.versionId&&c.page.imageVersionCanvas.nodes.some(n=>n.id===origin.nodeId&&n.versionId===origin.versionId)&&
      !c.page.deletedImageVersionNodes?.includes(origin.nodeId);
     const report=quality??(step.layered===node.versionId?step.layerQuality:null);
     rows.push({pageId,name,nodeId:node.id,versionId:node.versionId,source,adopted,corrections,protectedPage,
      refs:layout.layers.filter(l=>l.type==='image').map(l=>({id:l.id,sha256:snapshot.assets.find(a=>a.versionId===l.versionId)?.sha256})),
      design:{width:layout.width,height:layout.height},history:history.slice(-5),
      decision:layerDecision(history,step,node.versionId),
      before:previous?{nodeId:origin.nodeId,versionId:origin.versionId}:undefined,
      saved:!!previous,changes:[],applied:report?.changes??[],issues:report?.issues??[],probes:report?.probes??[],
      summary:report?.summary??{},viewports:report?.viewports??review(layout,source,node.versionId)});
    }
    const repairs=localRepairs(rows);
    for(const row of rows)delete row.refs;
    return {revision,rows,count:0,calls:0,profile,repairs};
   }
   if(action==='variant'){
    const c=contexts[0];
    if(!c||c.protectedPage||input.versionId!==c.ref.versionId||input.nodeId!==c.ref.nodeId)bad('图版已变化或已保护，请重新核对。');
    const report=await evaluate(c,indexTracks([c]),undefined,false);
    const issue=report.result.issues.find(i=>i.id===input.instanceId&&i.choices?.length);
    const choice=issue?.choices.find(x=>x.id===input.sourceId&&x.sha256===input.sha256&&x.versionId===input.assetVersion);
    if(!choice)bad('请选择此实例已核对的可用版本。');
    const snapshot=structuredClone(c.snapshot);
    const change=bindVariant(snapshot,issue,choice);
    if(!change)bad('无法核对此实例的素材绑定。');
    await c.bytes(snapshot.assets.find(a=>a.versionId===choice.versionId));
    const key=digest([profile,hash,c.ref,digest(c.snapshot),change.id,choice]);
    const versionId=stableId('分层换件',key),nodeId=stableId('换件图版',key);
    const result={snapshot,changes:[change],issues:[],generated:new Map(),viewports:review(snapshot.layout,c.source,versionId)};
    const row={key};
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
    const prior=c.history.findLast(h=>h.versionId===versionId),switching=adopting&&c.adopted!==versionId;
    const at=new Date().toISOString();
    if(switching||prior?.decision!==decision||prior.note!==note){
     const findings=await evaluate(c,indexTracks([c]));
     (graph.qualityReviews??=[]).push({batchId,versionId,decision,note,comment,defects,at,profile,adopted:adopting||c.adopted===versionId,
      sourceId:c.sourceId,issues:findings.row.issues,checks:findings.row.probes.length});
     if(switching)await versions.adoptLocked({projectId:id,pageId:c.pageId,nodeId:input.nodeId,versionId,expectedWholeId:c.adopted},graph.qualityReviews);
     else await service.save(id,{qualityGraphs:[{pageId:c.pageId,graph}]},revision);
    }
    const step=record.progress[c.pageId];
    if(record.scope.assembly&&step.layered===versionId&&step.layeredNodeId===input.nodeId){
     const previous=step.layerReview,adopted=adopting||c.adopted===versionId;
     if(previous?.decision!==decision||previous.note!==note||previous.adopted!==adopted){
      step.layerReview={decision,note,versionId,at,adopted};
      (step.layerReviews??=[]).push(step.layerReview);
      await save(record);
     }
    }
    return {revision:service.current(id).revision,decision,adopted:adopting?versionId:c.adopted,history:graph.qualityReviews.slice(-5)};
   }
   const tracks=indexTracks(contexts),edgeCache=new Map();
   for(const c of contexts){
    try{const entry=await evaluate(c,tracks,edgeCache);entries.push(entry);rows.push(entry.row);}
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
    const eligible=entries.filter(e=>!e.row.saved&&(!e.row.protectedPage||e.row.edgeOnly)&&e.row.changes.length);
    const selected=action==='auto'&&input.pageIds===undefined?eligible:eligible.filter(e=>Array.isArray(input.pageIds)&&input.pageIds.includes(e.row.pageId));
    if(action==='auto'&&input.pageIds!==undefined&&(!Array.isArray(input.pageIds)||input.pageIds.length!==1||!contexts.some(c=>c.pageId===input.pageIds[0])))bad('请核对要修正的页面。');
    if(action==='apply'&&(!Array.isArray(input.pageIds)||!selected.length||selected.length!==input.pageIds.length||input.planHash!==planHash))bad('修正范围或依据已变化，请重新检查。');
    count=await persist(project,batchId,selected);
   }
   return {revision:service.current(id).revision,planHash,rows,count,repairs,profile,calls:0};
  }));
 }

 async function afterRestore(id,record,item,step){
  const version=record.scope.workflows.assembly?.version;
  if(!['component-assembly-v2','component-assembly-v3'].includes(version))return;
  await service.candidateOperation(id,async()=>{
   const project=service.current(id);
   let entry;
   try{
    entry=await inspectRestored(project,record,item,step);
   }catch(e){
    // 保留已生成的原稿，缺少核验依据时不派生版本，交集中审核。
    step.layerQuality={profile:version==='component-assembly-v3'?profile:'layer-quality-v1',changes:[],issues:[{kind:'source',name:item.name,reason:e.message}],probes:[]};
    return;
   }
   await persist(project,record.scope.batchId,[entry]);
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
   const entry=await evaluate(context,indexTracks([context,...donors]),undefined,record.scope.workflows.assembly.version==='component-assembly-v3');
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
