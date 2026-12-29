import {listIdentity,observationConflict} from './component-list-evidence.js';
import {latest} from './creative-schedule.js';
import {editOrigin} from './creative-adopted-edit.js';
import {creativeRecords} from './creative-records.js';
import {isPopupRelation} from './popup-layers.js';

// 仅收录实际生成了本页候选或其确切修改来源的那一版要求。
function candidateStep(record,id,currentId,origin){
 const matches=s=>s?.candidateId&&(s.candidateId===currentId||s.candidateId===origin);
 const step=record.progress[id];
 if(matches(step))return {step,link:latest(record).links?.[id]};
 const revision=record.amendments?.find(a=>matches(record.archivedSteps?.[a.version]?.[id]));
 if(!revision)return;
 const rules=[record.scope,...record.amendments.filter(a=>a.version<revision.version)].at(-1);
 return {step:record.archivedSteps[revision.version][id],link:rules.links?.[id]};
}

function candidateSources(project,page){
 const current=project.visualDrafts?.candidates?.find(c=>c.pageId===page.itemId&&c.id===page.source?.versionId&&c.sha256===page.source?.sha256);
 if(current)return [current.id,editOrigin(project,page.itemId,current)?.id];
}

export function popupEvidence(project,page,records){
 const ids=candidateSources(project,page);
 if(!ids)return;
 for(let i=records.length-1;i>=0;i--){
  const record=records[i],entry=candidateStep(record,page.itemId,...ids);
  if(entry?.step.popupLayers?.maskMode)return {batchId:record.scope.batchId,maskMode:entry.step.popupLayers.maskMode};
 }
}

function componentRecord(page,list,layered){
 const identity=listIdentity(list),{listId,listSha256}=identity;
 const current=page.componentSource;
 const comparable=current?.listId&&listId||current?.listSha256&&listSha256;
 const mismatch=current?.listId&&listId&&current.listId!==listId||
  current?.listSha256&&listSha256&&current.listSha256!==listSha256||
  comparable&&observationConflict(current,identity);
 const inactive=!!mismatch||!comparable&&!!layered&&!!page.versionId&&layered!==page.versionId;
 return {...identity,layered,inactive};
}

// 完整流程在换风格后切换识别原件，冻结范围中的导入图仍用于追溯。
function componentSource(scope,item,step){
 if(scope.stage==='full'&&(step?.sourceVersionId||step?.sourceSha256))
  return {versionId:step.sourceVersionId,sha256:step.sourceSha256};
 return item?.source;
}

// 同族制作与组件继承可由不同批次提供，证据各自留存。底图不唯一时只交付完整布局。
export async function creativeFamilies(service,project,pages,records){
 const selected=new Map(pages.map(page=>[page.itemId,page]));
 const proofs=new Map(),edges=new Map();
 function append(id,origin,entry){
  if(!proofs.has(id))proofs.set(id,[]);
  proofs.get(id).push({origin,...entry});
 }
 for(const record of records??await creativeRecords(service).all(project.id)){
  const {scope,progress}=record;
  for(const item of scope.items){
   const id=item.pageId,page=selected.get(id),base=item.componentBase;
   const step=progress[id];
   if(!base||!step||item.componentIssue||step.componentIssue||!(step.list?.id||step.layered||step.componentStats?.inherited))continue;
   const child=componentSource(scope,item,step);
   if(!page?.source||page.source.versionId!==child?.versionId||page.source.sha256!==child?.sha256)continue;
   const parent=selected.get(base?.pageId);
   if(!parent?.source)continue;
   const used=step.componentSources?.find(s=>s.pageId===base.pageId);
   const external=scope.componentSources?.find(s=>s.pageId===base.pageId);
   const parentItem=scope.items.find(i=>i.pageId===base.pageId);
   const source=used??(!parentItem&&external);
   const from=source?{versionId:source.sourceVersionId,sha256:source.sourceSha256}:componentSource(scope,parentItem,progress[base.pageId]);
   const childList=componentRecord(page,step.list??item.list,step.layered);
   const parentList=componentRecord(parent,used??progress[base.pageId]?.list??parentItem?.list??external);
   const inactive=childList.inactive||parentList.inactive;
   const exact=from?.versionId===parent.source.versionId&&from?.sha256===parent.source.sha256&&
    (!base.versionId||base.versionId===from.versionId)&&(!base.sha256||base.sha256===from.sha256);
   append(id,'component',{parentId:base.pageId,basis:exact&&!base.changed&&!inactive?'current':'historical',relation:base.kind,deltaHint:base.delta,
    childList,parentList,...(inactive?{inactive:true}:{}),
    batchId:scope.batchId,reference:{versionId:base.versionId??from?.versionId,sha256:base.sha256??(!base.versionId||base.versionId===from?.versionId?from?.sha256:undefined)}});
  }
  for(const id of Object.keys(progress)){
   const page=selected.get(id);
   if(!page?.source)continue;
   const ids=candidateSources(project,page);
   const matched=ids&&candidateStep(record,id,...ids);
   if(!matched)continue;
   const {link,step:{base,popupLayers}}=matched,parent=selected.get(link?.baseId);
   if(!parent?.source)continue;
   const basis=base?.temporary?'temporary':base?.versionId===parent.source.versionId&&base?.sha256===parent.source.sha256?'current':base?'historical':'unknown';
   append(id,'restyle',{parentId:link.baseId,basis,relation:link.kind,maskMode:popupLayers?.maskMode,deltaHint:link.delta,batchId:scope.batchId,
    reference:base&&{versionId:base.versionId,sha256:base.sha256}});
  }
 }
 for(const [id,evidence] of proofs){
  const preferred=evidence.findLast(e=>e.origin==='restyle')??evidence.findLast(e=>!e.inactive)??evidence.at(-1);
  const current=evidence.filter(e=>e.basis==='current');
  const popup=current.find(e=>isPopupRelation(e.relation));
  const ambiguous=popup&&current.some(e=>e.relation&&!isPopupRelation(e.relation));
  const conflict=ambiguous||current.some(e=>e.parentId!==preferred.parentId);
  // 底图相同仍可能存在两种业务解释。保留全部依据，采用弹窗的交互拦截并交付完整布局。
  edges.set(id,{...preferred,...(ambiguous?{relation:popup.relation}:{}),evidence,basis:conflict?'conflict':preferred.basis});
 }
 const roots=new Map();
 for(const id of edges.keys()){
  let cursor=id;
  const chain=new Set();
  while(edges.has(cursor)&&!chain.has(cursor)){chain.add(cursor);cursor=edges.get(cursor).parentId;}
  if(chain.has(cursor)){
   // 环上的节点保留来源，但不能指定任何一个为可复用的根。
   const cycle=[...chain].slice([...chain].indexOf(cursor));
   cursor=cycle.sort()[0];
   for(const member of cycle)edges.get(member).basis='conflict';
  }
  if(!roots.has(cursor))roots.set(cursor,[cursor]);
  if(id!==cursor)roots.get(cursor).push(id);
 }
 return [...roots].map(([root,ids])=>({
  interfaceId:root,id:edges.get(ids[1]??root).batchId,identity:{name:selected.get(root).name,parts:[]},
  states:ids.map(id=>{
   const {source,businessState}=selected.get(id);
   return {itemId:id,adoptionId:source.versionId,sha256:source.sha256,businessState,...edges.get(id)};
  })
 }));
}
