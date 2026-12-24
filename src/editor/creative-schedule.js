import {effectiveReview} from '../../public/editor/creative-scope.js';
import {deferred,deferredRoute} from './creative-stage.js';
import {rulesFor,designBinding} from './creative-policy.js';
import {digest} from './reference-planning.js';
const kinds=['shared_frame_page','same_family_variant','modal_panel','floating_reward_overlay','guide_overlay'];
export const defects=['style','layout','text','state','mask','frame','content','other'];
export function checkLinks(service,items,input={}){
 const byId=new Map(items.map(i=>[i.pageId,i])),links={};
 const fail=message=>{throw service.editError(message,409);};
 if(!input||typeof input!=='object'||Array.isArray(input))fail('请核对底图依赖列表。');
 for(const [id,edge] of Object.entries(input)){
  const page=byId.get(id),base=byId.get(edge?.baseId);
  if(!page||!base||!kinds.includes(edge.kind)||page.style?.digest!==base.style?.digest||
    page.design.width!==base.design.width||page.design.height!==base.design.height)fail('请勾选同风格、同设计尺寸的底图与关联页。');
  if(typeof edge.delta!=='string'||!edge.delta.trim()||edge.delta.length>1500)fail('请核对本页的变化内容。');
  links[id]={baseId:edge.baseId,kind:edge.kind,delta:edge.delta.trim()};
 }
 for(const id of Object.keys(links)){
  const seen=new Set();
  for(let at=id;at;at=links[at]?.baseId){
   if(seen.has(at))fail('底图依赖形成循环，请核对。');
   seen.add(at);
  }
 }
 return links;
}
export const version=r=>1+(r.amendments?.length??0);
export const latest=r=>r.amendments?.at(-1)??r.scope;
export const linkOf=(r,id)=>latest(r).links?.[id];
export function familyRoot(r,id){
 while(linkOf(r,id))id=linkOf(r,id).baseId;
 return id;
}
export function familyOf(r,id){
 const root=familyRoot(r,id);
 return r.scope.items.filter(i=>familyRoot(r,i.pageId)===root);
}
// 建议只用于要求明确分类。已确认的依赖可以改变方向或通过中间状态继承。
export function classification(service,items,links,hints={},independent={}){
 const decisions={},tree={scope:{links}};
 for(const item of items){
  const id=item.pageId,hint=hints[id];
  if(!hint||links[id]||familyRoot(tree,hint.baseId)===id)continue;
  const reason=independent?.[id];
  if(typeof reason!=='string'||reason.trim().length<4||reason.length>500)
   throw service.editError(item.name+' 疑似同族状态，请选择底图，或核对画面后说明独立页依据。',409);
  decisions[id]=reason.trim();
 }
 return decisions;
}

export function invalidateDependents(record,id){
 for(const item of record.scope.items){
  for(let edge=linkOf(record,item.pageId);edge;edge=linkOf(record,edge.baseId)){
   if(edge.baseId!==id)continue;
   const child=record.progress[item.pageId];
   if(child.used||child.candidateId||child.resultVersionId){
    child.needsReview=true;
    child.invalidatedBy=id;
   }
   break;
  }
 }
}
// 历史批次未冻结分类结论。运行时只提示，绝不把新建议写回原范围。
export function relatedPages(record,id){
 const ids=new Set([id]);
 const edges=Object.entries({...record.legacyHints,...latest(record).links});
 let size;
 do{
  size=ids.size;
  for(const [key,{baseId}] of edges)if(ids.has(key)||ids.has(baseId)){ids.add(key);ids.add(baseId);}
 }while(ids.size!==size);
 return [...ids];
}

export const upgradeOf=r=>r.amendments?.findLast(a=>a.upgrade)?.upgrade;
// 批次原始范围保持不变，旧请求按准备时的修订解析工作流。
export const restyleOf=(r,at=Infinity)=>r.amendments?.findLast(a=>a.version<=at&&a.upgrade?.restyle)?.upgrade.restyle??r.scope.workflows.restyle;
export const designOf=r=>upgradeOf(r)?.design??r.scope.workflows.design;
// 修订保留原范围摘要。历史调用与当前请求分开计数，每次新请求仍受单页上限约束。
export const budgetOf=r=>upgradeOf(r)?.budget??r.scope.budget;
export const priorUsed=(r,id)=>r.amendments?.reduce((n,a)=>n+(a.upgrade?.repairs?.[id]?.used??0),0)??0;
export const remainingOf=r=>Math.max(0,budgetOf(r)-Object.entries(r.progress).reduce((n,[id,s])=>n+s.used+priorUsed(r,id),0));
export const continuous=r=>r.scope.stage==='restyle'&&['project-restyle-v6','project-restyle-v7','project-restyle-v8',designBinding.version].includes(designOf(r)?.version)&&latest(r).rules.firstReview==='batch';
export const graded=r=>['project-restyle-v5','project-restyle-v6','project-restyle-v7','project-restyle-v8',designBinding.version].includes(designOf(r)?.version)||!!r.continuation;
// 人工退回已达上限的候选后，仅对该页记录一次新起点。自动重试沿用同一轮。
export const repairRound=(r,id)=>r.amendments?.findLast(a=>a.upgrade?.repairs?.[id]?.round)?.upgrade.repairs[id].round;
export function pageLimit(r,id){
 const round=repairRound(r,id);
 return round?round.previousUsed+round.limit:upgradeOf(r)?.pageLimit??r.scope.items.find(i=>i.pageId===id)?.limit??1;
}
// 用户授权只随同一批次的自动返修延续。新要求、独立返工或执行权移交都要重新核对。
export function generationApproval(r){
 const {assembly,items,budget}=r.scope;
 if(assembly&&budget>0&&!r.cancelled&&!r.execution?.pending)
  return {id:assembly.id,budget,hash:r.hash,owner:r.execution?.owner,pageIds:items.filter(i=>i.limit>0).map(i=>i.pageId),approvedAt:assembly.approvedAt};
 const entry=latest(r),id=entry.upgrade?.approvalId;
 if(!id||r.cancelled||r.execution?.pending)return;
 const approval=r.amendments.find(a=>a.upgrade?.generationApproval?.id===id)?.upgrade.generationApproval;
 if(!approval||approval.hash!==r.hash||approval.budget!==budgetOf(r)||
    approval.handoffs!==(r.executionHistory?.length??0)||approval.owner&&approval.owner!==r.execution?.owner)return;
 return approval;
}
export function popupPage(r,id){
 const step=r.progress[id],edge=linkOf(r,id);
 if(typeof step.popup==='boolean')return step.popup;
 if(edge)return ['modal_panel','floating_reward_overlay'].includes(edge.kind);
 const name=r.scope.items.find(i=>i.pageId===id)?.name??'';
 return !/引导/.test(name)&&/弹窗|弹框|弹层|浮窗|浮层|遮罩|面板|叠加|下方|下层|领取|获得|奖励|设置|不足|tips|特权|提升|解锁/i.test(name+(step.deferralHistory?.at(-1)?.reason??''));
}
export const idleClaim=s=>s.phase==='restyle'&&s.state==='running'&&!s.used&&!s.callId&&!s.requestId&&!s.returned&&!s.unknown&&!s.candidateId&&!s.designPrepared;
export const resumableClaim=s=>idleClaim(s)||s.phase==='restyle'&&s.state==='running'&&s.requestId&&s.designPrepared&&s.ticket&&
 !s.used&&!s.callId&&!s.returned&&!s.unknown&&!s.candidateId;
export function awaitingFirst(r,id){
 const s=r.progress[id];
 return !s.adoptedBase&&latest(r).rules?.firstReview==='manual'&&!linkOf(r,id)&&s.resultVersionId&&
  Object.values(latest(r).links??{}).some(link=>link.baseId===id)&&
  !(s.review?.decision==='pass'&&s.review.candidateId===s.resultVersionId);
}
// 仅在原底图已明确暂挂或失败，且没有可绑定候选时，允许弹窗用本页原图与工程风格制作。
export function popupSource(r,id){
 const step=r.progress[id],baseId=linkOf(r,id)?.baseId,base=r.progress[baseId];
 if(!continuous(r)||!base||!popupPage(r,id)||step.base||base.unknown||base.rework||r.transfers?.[baseId]||base.review?.decision==='hold'||base.baseIssue)return;
 if(step.popupSource?.baseId===baseId)return step.popupSource;
 if((base.deferred||base.state==='failed')&&!base.temporaryBase&&!base.resultVersionId&&!step.requestId)
  return {baseId,reason:base.deferred?.reason??base.reason??'无可用底图'};
}
export function blocked(r,id){
 return dependencyStatus(r,id)?.reason;
}
function dependencyStatus(r,id){
 const block=(reason,code='base')=>({reason,code});
 const item=r.scope.items.find(i=>i.pageId===id);
 const step=r.progress[id];
 if(!step.used&&step.repair?.preservedWholeId&&step.protectedResult)return block(step.protectedResult,'protected');
 if(item?.componentIssue&&['observe','produce'].includes(r.progress[id].phase))return block(item.componentIssue);
 if(r.progress[id].phase==='observe'&&item?.componentBase?.inBatch&&!r.progress[item.componentBase.pageId]?.list)
  return block('等待父页识别 · '+item.componentBase.name);
 if(r.progress[id].phase==='produce'&&item?.waitFor?.some(key=>r.progress[key]?.state!=='completed'))
  return block('等待共用组件来源页完成制作。');
 if(continuous(r)&&!r.progress[id].used&&priorUsed(r,id)>=pageLimit(r,id))return block('本页次数已用完，请核对原候选。');
 if(r.progress[id].retained)return block(r.progress[id].retained,'protected');
 if(r.cancelled)return block('已取消返工');
 if(r.transfers?.[id])return block(r.transfers[id].accepted?'返工已验收，原任务跳过':'已转入返工批次');
 if(r.progress[id].rework)return block('此页已转入返工范围，原请求仅供查阅。');
 // 结束的候选沿用制作时绑定的底图，返修或切换新版后按实际影响复核。
 if(continuous(r)&&r.progress[id].base&&r.progress[id].returned&&['failed','completed'].includes(r.progress[id].state))return;
 if(r.progress[id].deferred)return block(r.progress[id].deferred.reason,'relation');
 if(r.legacyHints?.[id]&&!linkOf(r,id)&&!latest(r).independent?.[id])return block('疑似同族状态，先核对底图关系或选择同族返工。','relation');
 for(let edge=linkOf(r,id);edge;edge=linkOf(r,edge.baseId)){
  const base=r.progress[edge.baseId]??r.scope.anchors?.[edge.baseId];
  if(base?.external)continue;
  if(base.baseIssue)return block(base.baseIssue,'relation');
  if(continuous(r)){
   if(popupSource(r,id))break;
   if(r.transfers?.[edge.baseId]||base.rework||base.unknown||base.deferred||base.review?.decision==='hold')return block('底图暂不可用，请核实原请求。');
   const versionId=base.adoptedBase?.versionId??base.temporaryBase?.resultVersionId??base.resultVersionId;
   if(!versionId||!base.temporaryBase&&(!base.sourceSha256||base.needsReview))return block('等待底图候选 · '+r.scope.items.find(i=>i.pageId===edge.baseId).name);
   const child=r.progress[id];
   if(child.base&&!child.used&&child.base.versionId!==versionId&&!resumableClaim(child))return block('已准备的请求绑定旧底图，请核对新版本。','relation');
   break;
  }
  if(base.base&&linkOf(r,edge.baseId)&&!base.adoptedBase){
   const ancestor=r.progress[linkOf(r,edge.baseId).baseId];
   if(ancestor?.adoptedBase&&ancestor.adoptedBase.versionId!==base.base.versionId)
    return block('中间状态仍基于旧底图，先复核该分支。','relation');
  }
  const child=r.progress[id];
  if(edge===linkOf(r,id)&&child.base&&!child.used&&child.base.versionId!==(base.adoptedBase?.versionId??base.resultVersionId)&&!(graded(r)&&resumableClaim(child)))
   return block('已准备的请求绑定旧底图，请核对新版本后重新准备。','relation');
  if(r.transfers?.[edge.baseId])return block('底图已转入返工，请重新核对下游','relation');
  if(r.legacyHints?.[edge.baseId]&&!linkOf(r,edge.baseId)&&!latest(r).independent?.[edge.baseId])return block('历史底图缺少同族核对，请先复核或返工。','relation');
  if(awaitingFirst(r,edge.baseId)&&!base.review)return block('等待底图确认 · '+r.scope.items.find(i=>i.pageId===edge.baseId).name,'confirmation');
  if(base.deferred||base.rework||!base.resultVersionId||!base.sourceSha256||base.review?.decision==='repair'||base.review?.decision==='hold'||base.needsReview)
   return block('等待合格底图 · '+r.scope.items.find(i=>i.pageId===edge.baseId).name);
 }
}
export function available(r,id){
 const s=r.progress[id];
 const approval=generationApproval(r);
 return (r.scope.assembly||!approval||approval.pageIds.includes(id))&&!r.paused&&(!(upgradeOf(r)||continuous(r))||remainingOf(r)>0)&&(s.state==='waiting'||s.reclaim&&resumableClaim(s))&&(!r.retryOnly||r.retryOnly.includes(id))&&!blocked(r,id)&&!s.needsReview&&!['repair','hold'].includes(s.review?.decision);
}
// 只沿实际使用的版次向下追溯。弹窗背景和已切换底图的分支不自动联动。
export function consumers(r,id){
 const rows=[],seen=new Set([id]);
 function visit(parent){
  const s=r.progress[parent];
  for(const {pageId:key,name} of r.scope.items){
   if(seen.has(key)||linkOf(r,key)?.baseId!==parent)continue;
   const child=r.progress[key];
   if(!child.base||!child.candidateId||child.unknown||child.rework||r.transfers?.[key])continue;
   const baseVersionId=child.base.versionId;
   const latestVersion=s.adoptedBase?.versionId??s.candidateId;
   const changed=baseVersionId!==latestVersion;
   if(changed&&baseVersionId!==s.candidateId&&!Object.values(r.archivedSteps??{}).some(snapshot=>snapshot[parent]?.candidateId===baseVersionId))continue;
   const popup=popupPage(r,key);
   seen.add(key);
   rows.push({pageId:key,name,candidateId:child.candidateId,baseVersionId,popup,changed});
   if(!popup)visit(key);
  }
 }
 visit(id);
 return rows;
}
export function annotate(record,item){
 const s=record.progress[item.pageId],gate=dependencyStatus(record,item.pageId),dependency=gate?.reason;
 const transfer=record.transfers?.[item.pageId];
 const layerState=record.scope.assembly&&s.layerReview?.decision;
 const displayState=layerState?(layerState==='pass'?'approved':layerState):record.cancelled?'cancelled':transfer?(transfer.accepted?'replaced':'transferred'):s.rework?'repair':s.unknown||s.colorHold?'unknown':s.review?.stageAccepted?'approved':
  s.repair?.preservedWholeId&&!s.review&&s.state==='completed'?'review':deferred(record,item.pageId)?deferredRoute(record,item.pageId):s.review?.foregroundOnly&&s.review.decision==='pass'?'approved':gate?.code==='confirmation'?'waiting_confirmation':
  dependency&&s.phase==='observe'?'waiting_list':dependency&&s.phase==='produce'?'waiting_asset':dependency?'waiting_base':awaitingFirst(record,item.pageId)&&!s.review?'review':s.review?.decision==='hold'?'hold':s.needsReview?'review':
  s.review?.decision==='pass'?'approved':s.review?.decision==='repair'||s.defect?'repair':s.state==='failed'&&s.phase==='restyle'&&s.used?'repair':
  s.waitingReview?'review':s.returned&&s.phase==='restyle'&&!s.resultVersionId?'candidate':s.reclaim?'waiting':s.state==='running'&&!s.used?'claimed':s.state==='completed'?'passed':s.state;
 const popup=popupPage(record,item.pageId);
 return {...item,...s,review:effectiveReview(s.review,popup),...(continuous(record)?{popup,limit:pageLimit(record,item.pageId),repairRound:repairRound(record,item.pageId),usableReference:!!s.temporaryBase}:{}),adoptedBase:s.adoptedBase,baseIssue:s.baseIssue,recoverFrame:s.recoverFrame,transfer,displayState,dependency,dependencyCode:gate?.code,relatedIds:relatedPages(record,item.pageId),suggestedBase:record.legacyHints?.[item.pageId],link:linkOf(record,item.pageId),
  exhausted:s.phase==='restyle'&&(continuous(record)?s.used+priorUsed(record,item.pageId)>=pageLimit(record,item.pageId):s.used>=1),dependents:record.scope.items.filter(i=>linkOf(record,i.pageId)?.baseId===item.pageId).map(i=>i.name)};
}
export function amend(service,r,input,profiles){
 if(!['restyle','full'].includes(r.scope.stage)||input.expectedVersion!==version(r))throw service.editError('要求版本已变化，请刷新后重新核对。',409);
 if(r.scope.revisionOf||Object.keys(r.transfers??{}).length)throw service.editError('关联返工已冻结，修改范围需从原任务重新选择。',409);
 const old=latest(r),rules=rulesFor(service,{...old.rules,...input.rules});
 const links=checkLinks(service,r.scope.items,input.links??old.links);
 const independent=classification(service,r.scope.items,links,r.scope.familyHints??r.legacyHints,input.independent??old.independent);
 for(const i of r.scope.items){
  const id=i.pageId,base=r.progress[id];
  // 失败且已结束的底图只作等待条件，不向原清单写入新成员。
  if(!base.used||base.state==='failed'&&!base.resultVersionId)continue;
  const members=familyOf(r,id);
  if(members.length===1&&!Object.values(links).some(e=>e.baseId===id))continue;
  if(members.some(m=>!r.progress[m.pageId].used)&&
     (rules.layout!==old.rules?.layout||rules.language!==old.rules?.language))
   throw service.editError('已执行的同族清单需沿用原布局和语言。',409);
  for(const j of r.scope.items){
   if((links[j.pageId]?.baseId===id||old.links?.[j.pageId]?.baseId===id)&&links[j.pageId]?.baseId!==old.links?.[j.pageId]?.baseId)
    throw service.editError('已调用的底图清单不能增减成员。',409);
  }
 }
 for(const i of r.scope.items){
  const s=r.progress[i.pageId];
  if(s.used||s.phase!=='restyle'){
   if(digest(links[i.pageId]??null)!==digest(old.links?.[i.pageId]??null))throw service.editError('已调用页面的依赖不能更改。',409);
   continue;
  }
  if(s.rework)continue;
  if(s.deferred&&(links[i.pageId]?.baseId!==old.links?.[i.pageId]?.baseId||independent[i.pageId]!==old.independent?.[i.pageId]))delete s.deferred;
  if(s.designPrepared){
   if(linkOf(r,i.pageId)&&r.progress[familyRoot(r,i.pageId)].used)s.reviseStem=true;
   s.supersededFolder=s.jobFolder;
   for(const key of ['designPrepared','jobFolder','designNote','theme','preserve','delta','regions','base','stem','ruleVersion'])delete s[key];
  }
  if(s.ticket){delete s.ticket;if(s.state==='running')s.state='waiting';}
 }
 const entry={...(Object.keys(profiles).length?{profiles:JSON.parse(JSON.stringify(profiles))}:{}),version:version(r)+1,at:new Date().toISOString(),rules,links,independent,supplements:old.supplements,parent:old.digest??r.hash};
 for(const [pageId,s] of Object.entries(r.progress)){
  if(s.rework)continue;
  if(s.used||s.phase!=='restyle'){
   if(s.candidateId||s.resultVersionId||s.phase==='restyle')s.needsReview=true;
   continue;
  }
  if(s.state==='waiting')s.reason='待按新要求准备';
 }
 (r.amendments??=[]).push({...entry,digest:digest(entry)});
 r.paused=true;r.pauseSource='要求修订';r.stopReason='制作要求已更新，请核对已生成候选和待处理范围。';
}
export function checkHistory(service,r){
 let parent=r.hash;
 for(const {digest:sha,...entry} of r.amendments??[]){
  if(entry.parent!==parent||digest(entry)!==sha)throw service.editError('制作要求修订记录不完整。',409);
  for(const [id,repair] of Object.entries(entry.upgrade?.repairs??{})){
   const snapshot=r.archivedSteps?.[entry.version]?.[id];
   if(!snapshot||digest(snapshot)!==repair.sha256)throw service.editError('返修前的调用记录不完整，请核对原请求。',409);
  }
  parent=sha;
 }
}
export function quality(service,r,id,defect,severe=false){
 const step=r.progress[id],rules=rulesFor(service,latest(r).rules);
 if(!defect){r.quality=[];return;}
 if(!defects.includes(defect))throw service.editError('缺陷分类无效。',400);
 step.defect=defect;
 const recent=r.quality??=[];
 if(graded(r)&&defect!=='frame'&&!severe){
  r.quality=[];return;
 }
 if(!recent.some(x=>x.id===id))recent.push({id,defect});
 let reason;
 if((!graded(r)&&defect==='frame')||(defect==='style'&&severe))reason='画幅错误或严重风格偏差';
 else if(recent.length>=rules.qualityLimit)reason='连续 '+recent.length+' 页出现严重偏差';
 else if(recent.filter(x=>x.defect===defect).length>=rules.repeatLimit)reason='重复出现同类缺陷';
 if(reason){r.paused=true;r.qualityStopped=true;r.stopReason=reason+'，请核对候选与制作规则。';}
}
