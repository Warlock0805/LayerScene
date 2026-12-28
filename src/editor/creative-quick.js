import {digest} from './reference-planning.js';
import {validId} from './canvas-sources.js';
import {deferred,protection} from './creative-stage.js';
import {generationApproval,continuous,pageLimit,repairRound,remainingOf,priorUsed,idleClaim,restyleOf,designOf,budgetOf,upgradeOf,latest,version,blocked,awaitingFirst} from './creative-schedule.js';
import {canContinue,continuationInfo} from './creative-continuation.js';
import {executionAccess,resumeBatch,canRetryFailed,retryFailed} from './creative-execution.js';
import {sourceVersions} from './canvas-component-observation.js';
import {frozenStyleArtifacts,readStyleImage} from './saved-styles.js';
import {designGuide,designBinding} from './creative-policy.js';
import {boundRestyleWorkflow} from './batch-restyle-skill.js';
import {compare} from './creative-comparison.js';
import {revisionRangeFor,creativeStages} from '../../public/editor/creative-scope.js';

// 本地只给出可纠正的建议，原话与原图一并交给冻结的设计规则复核。
const patterns=[
 ['画幅尺寸',/画幅|横屏|竖屏|横版|竖版|分辨率|设计尺寸|宽高比|\d{3,4}\s*[x×*]\s*\d{3,4}/i],
 ['布局',/布局|排版|构图|位置关系/],['风格',/风格|美术|色调|配色|材质/],
 ['题材残留',/题材|角色|人物|造型|世界观|原作|服饰|道具|场景没|还是原|残留|没[有]?改成/],
 ['共用区域不一致',/共[用享]|公[共用]|不一致|不统一|漂移|没有复用|保持一致/],
 ['底图错误',/底图|依赖|遮罩下|母版/],['控件位置尺寸',/控件|按钮|位置|大小|偏移|错位|缩放/],
 ['文字内容样式',/文字|字体|文案|错字|字号|字效|标题/],['业务状态',/状态|选中|禁用|功能|数字|数量|数值|奖励/]
];
function recommend(note){
 const reasons=patterns.filter(([,pattern])=>pattern.test(note)).map(([reason])=>reason);
 const limited=/只(?:改|修|重做|处理|要.*这页)|仅(?:此|本|当前|改|修|重做|处理)|不要改其他/.test(note);
 const range=limited?'single':
  /后续|下游|之后的|后面的/.test(note)?'downstream':
  /整组|同族|全套|系列|几个界面|所有界面/.test(note)||reasons.some(x=>['题材残留','共用区域不一致'].includes(x))?'family':
  reasons.includes('底图错误')?'downstream':'single';
 return {limited,range,reasons:reasons.length?reasons:['其他']};
}
// 每行只从明确的名称、系列或整批范围推导对象。制作语义和视觉结论由执行者核对。
function matchRequirements(note,items,links,anchors,targets,blockers){
 const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
 const aliases=new Map();
 for(const item of items){
  const name=normalize(item.name),short=name.replace(/^\d+[-_.、]/,'');
  for(const key of new Set([name,short])){
   if(!key)continue;
   if(!aliases.has(key))aliases.set(key,[]);
   aliases.get(key).push(item.pageId);
  }
 }
 const names=[...aliases.keys()].sort((a,b)=>b.length-a.length);
 const rows=[],selected=new Set(targets.map(x=>x.pageId));
 for(const text of new Set(note.split(/\r?\n/).map(s=>s.trim()).filter(Boolean))){
  const value=normalize(text),ids=new Set();
  let error='';
  if(/^(?:除了?|排除|跳过|不要改|不含)|(?:以外|之外|除外)/.test(value)){
   error='请直接写出需要处理的界面或系列，避免误选排除项';
  }else if(/^(?:整批|全部界面|所有界面|全工程|全局)(?:[:，、]|都|统一|需要|的)/.test(value)){
   for(const id of selected)ids.add(id);
  }else{
   const head=value.split(':',1)[0];
   if(value.includes(':')&&/[、,\/]/.test(head)&&head.split(/[、,\/]/).some(name=>!aliases.has(name.replace(/系列$/,'')))){
    error='界面列表中有未匹配的名称，请核对或分行填写';
   }
   for(let at=0;at<value.length;at++){
    const key=names.find(name=>value.startsWith(name,at)&&!/^\d/.test(value.slice(at+name.length)));
    if(!key)continue;
    const family=/^(?:系列|同族|全套|整组)/.test(value.slice(at+key.length))||/^(?:整个|整组|全套)/.test(value);
    if(at>0&&!/[,。;:、/和与及「【“(]/.test(value[at-1])&&!family&&!/^(?:请|仅|只|修改|调整|针对|关于|请将|把|将|只改|只修|仅改|界面|请把|请修改)$/.test(value.slice(0,at)))continue;
    const matches=aliases.get(key);
    if(matches.length!==1){error='名称有重名，请写完整界面名';break;}
    for(const id of revisionRangeFor(matches[0],family?'family':'single',links,anchors))ids.add(id);
    at+=key.length-1;
    if(family&&value.startsWith('系列',at+1))at+=2;
    if(!/^(?:、|,|和|与|及|\/)/.test(value.slice(at+1)))break;
   }
  }
  const pageIds=items.filter(x=>ids.has(x.pageId)&&selected.has(x.pageId)).map(x=>x.pageId);
  if(!ids.size)error||='未识别界面，请在行首写明界面名、系列名或“整批：”';
  else if(pageIds.length!==ids.size)error='含已保留或待核对页，请缩小范围或单独重新制作';
  if(error)blockers.push('第 '+(rows.length+1)+' 条 · '+error);
  rows.push({text,pageIds,reasons:recommend(text).reasons});
 }
 return rows;
}
function mergeRequirements(prior,added){
 const groups=[...prior];
 for(const row of added)if(!groups.some(old=>old.text===row.text&&old.pageIds.length===row.pageIds.length&&row.pageIds.every(id=>old.pageIds.includes(id))))groups.push(row);
 return groups;
}
function addRequirements(r,supplements,upgrade){
 const old=latest(r);
 const entry={version:version(r)+1,at:new Date().toISOString(),parent:old.digest??r.hash,
  rules:upgrade?.rules??old.rules,links:old.links,independent:old.independent,supplements,...(upgrade?{upgrade}:{})};
 (r.amendments??=[]).push({...entry,digest:digest(entry)});
}
const done=s=>s.review?.foregroundOnly&&s.review.decision==='pass'||s.state==='completed'&&!s.needsReview&&!['hold','repair'].includes(s.review?.decision);
const flight=s=>s.unknown||s.state==='running'&&(s.used||s.callId)&&!s.returned;
function defect(x,oldLink,newLink){
 if(x.review?.foregroundOnly&&x.review.decision==='pass')return;
 if(x.candidate?.frame)return ['画幅尺寸',x.candidate.frame];
 const reviewed=x.review?.decision==='pass'&&x.review.verified&&x.review.candidateId===x.resultVersionId;
 if(x.review?.decision==='repair'||x.defect&&!reviewed||x.state==='failed'){
  const reason=({frame:'画幅尺寸',layout:'布局',style:'风格',state:'业务状态',text:'文字内容样式',mask:'底图错误'})[x.defect]??'其他';
  return [reason,x.review?.note||x.reason||'上次制作或审核未通过'];
 }
 if(!x.resultVersionId)return;
 if(newLink&&(!x.base||oldLink?.baseId!==newLink.baseId))return ['底图错误','缺少对应底图的版本或继承依据'];
 if(x.needsReview)return ['其他','原审核依据已失效'];
}
// 合并返修先绑定原候选，首轮仍可继承该底图。真正领取时才归档调用。
export function queuedRepair(r,id){
 const step=r.progress[id];
 if(deferred(r,id)||!step.candidateId||step.state!=='failed'||step.review||step.needsReview||step.protectedResult||step.rework||r.transfers?.[id])return;
 const bound=r.amendments?.findLast(a=>a.upgrade?.queuedRepairs?.[id])?.upgrade.queuedRepairs[id];
 if(bound&&bound.candidateId===step.candidateId&&bound.sha256===digest(step))return bound;
}
function repairable(x){
 const a=x.assessment;
 return a?.decision==='repair'&&!x.followUp?.noImprovement&&!a.severe&&!x.review&&!x.needsReview&&x.state==='failed'&&
  x.used&&x.candidateId&&x.returned&&!x.unknown&&!x.protectedResult&&(x.repair?.defect!==a.defect||a.defect==='mask'&&!!x.popupChecks);
}
export function autoTarget(r){
 if(!continuous(r)||r.paused||r.cancelled||r.retryOnly||!remainingOf(r))return;
 const steps=Object.values(r.progress);
 if(steps.some(x=>x.unknown||x.state==='running'))return;
 const approval=generationApproval(r);
 const ready=r.scope.items.filter(({pageId:id})=>{
  if(deferred(r,id)||approval&&!approval.pageIds.includes(id))return false;
  const x=r.progress[id];
  return repairable(x)&&!blocked(r,id)&&x.used+priorUsed(r,id)<pageLimit(r,id);
 });
 return ready.find(i=>queuedRepair(r,i.pageId))??ready.find(i=>r.progress[i.pageId].assessment.autoRepair);
}
export function protectResults(r,project){
 if(!continuous(r))return;
 for(const item of r.scope.items){
  const step=r.progress[item.pageId];
  const pending=step.repair?.preservedWholeId&&!step.used;
  if(!pending&&!step.assessment?.autoRepair&&!queuedRepair(r,item.pageId))continue;
  const locked=protection(project,{...item,...step},step.repair?.preservedWholeId);
  if(locked)Object.defineProperty(step,'protectedResult',{value:locked,configurable:true});
 }
}
function repairStep(step,repair){
 return {phase:'restyle',state:'waiting',used:0,repair,popup:step.popup,...(step.popupChecks?{popupLayers:step.popupLayers}:{})};
}
export async function queueAutomatic(service,r,id,bad){
 const project=await service.readCanvasProject(r.scope.projectId),step=r.progress[id],old=latest(r);
 const c=project.visualDrafts.candidates.find(c=>c.pageId===id&&c.id===step.candidateId&&c.skill?.callId===step.callId&&c.skill.requestId===step.requestId);
 const queued=queuedRepair(r,id);
 if(!c||queued&&queued.candidateSha256!==c.sha256||c.skillStatus!=='needs_repair'||protection(project,{...step,pageId:id},step.repair?.preservedWholeId))bad('返修前请核对原候选和人工成果。');
 await readStyleImage(service,project.id,c);
 const repair={automatic:true,priorCorrections:step.repair?.priorCorrections,preservedWholeId:step.repair?.preservedWholeId,reviewNote:step.repair?.reviewNote,criteria:step.repair?.criteria,comment:step.repair?.comment,used:step.used,requestId:step.requestId,callId:step.callId,candidateId:c.id,candidateSha256:c.sha256,
  category:queued?.category??(step.popupChecks&&step.assessment.defect==='mask'?'弹窗层级':'主体缺陷'),defect:step.assessment.defect??step.defect,reason:step.assessment.note,sha256:digest(step)};
 const upgrade={design:designOf(r),rules:old.rules,budget:budgetOf(r),pageLimit:upgradeOf(r)?.pageLimit,approvalId:generationApproval(r)?.id,extra:0,repairs:{[id]:repair}};
 (r.archivedSteps??={})[version(r)+1]={[id]:step};
 r.progress[id]=repairStep(step,repair);
 addRequirements(r,old.supplements,upgrade);
}
// 只为本轮可调用页留额度。旧请求即使已经归档，也占用该页的累计上限。
const plannedLimit=(r,id)=>continuous(r)?pageLimit(r,id):5;
function prepayPlan(r,targets,remaining,repairs){
 const limits=new Set(),rounds=[];
 const costs=targets.filter(x=>x.category!=='待审核').map(({pageId:id})=>{
  const round=repairs[id]?.round??repairRound(r,id);
  if(round){
   const used=r.progress[id].used+priorUsed(r,id)-round.previousUsed;
   rounds.push({pageId:id,...round,...(used?{used}:{})});
  }
  const limit=round?round.previousUsed+round.limit:plannedLimit(r,id);
  limits.add(limit);
  return Math.max(0,limit-r.progress[id].used-priorUsed(r,id));
 });
 const ceiling=costs.reduce((n,cost)=>n+cost,0);
 // 人工续轮共用余额，不预扣，不因续轮自动扩大整批预算。
 const maximum=rounds.length&&remaining>0?Math.min(ceiling,remaining):ceiling;
 const first=costs.filter(Boolean).length;
 const extra=n=>Math.max(0,Math.min(maximum,n)-remaining);
 // 均衡方案按每页约两次、整批向上取整到二十次，始终受实际可用次数限制。
 return {first,maximum,...(rounds.length?{rounds,ceiling}:{}),pageLimit:!rounds.length&&limits.size===1?[...limits][0]:undefined,minimum:extra(first),balanced:extra(Math.min(maximum,Math.ceil(first/10)*20)),full:extra(maximum)};
}
// 仅允许说明更新。脚本、引用、输出契约及文件集合必须一致。
function compatibleRestyle(old,next){
 if(!old?.files||!next?.files||old.name!==next.name||!old.files['SKILL.md']||!next.files['SKILL.md'])return false;
 const paths=new Set([...Object.keys(old.files),...Object.keys(next.files)]);
 return [...paths].every(path=>path==='SKILL.md'||old.files[path]===next.files[path]);
}
export function makeQuick({service,index,load,inspectRecord,save,view,preview,commitRevision,differences,bad}){
 async function locate(id,{batchId,intent,pageId}){
  const tasks=await index(id);
  // 优先最近未完成的工作；整批更新从原始批次计算，已关联的页由各子任务接续。
  for(const t of tasks){
   if(t.cancelled||batchId&&t.batchId!==batchId||!batchId&&intent==='latest'&&t.parentId)continue;
   const r=await inspectRecord(id,t.batchId);
   if(intent!=='continue'&&!r.scope.workflows.restyle)continue;
   const pending=r.scope.items.some(i=>{
    const key=i.pageId,x=r.progress[key];
    if(x.rework||r.transfers[key])return false;
    if(intent==='redo')return key===pageId&&x.phase==='restyle';
    return !done(x)||awaitingFirst(r,key);
   });
   if(intent==='latest'){
    // 整批已转入同一个关联任务时，直接接续那份清单，不重新占用整批预算。
    let current=r;
    while(current.scope.items.length){
     const child=current.transfers[current.scope.items[0].pageId]?.batchId;
     if(!child||!current.scope.items.every(i=>current.transfers[i.pageId]?.batchId===child))break;
     const next=await inspectRecord(id,child);
     if(next.cancelled||next.scope.revisionOf?.range!=='all')break;
     current=next;
    }
    return current;
   }
   if(pending||batchId&&intent==='continue')return r;
  }
  bad(intent==='redo'?'当前页没有可关联的换风格任务，请先在批量处理中选择制作范围。':'没有可接续的任务，请在批量处理中查看已完成结果。');
 }
 async function propose(id,input){
  const {intent,pageId,range:choice='auto'}=input,note=String(input.note??'').trim();
  const retry=intent==='continue'&&choice==='failed';
  if(!['redo','continue','latest'].includes(intent)||!retry&&!['auto','single','downstream','family'].includes(choice)||note.length>800)bad('请核对操作与问题描述。',400);
  const r=await locate(id,input),s=r.scope,old=latest(r);
  let rootId=s.batchId;
  if(s.revisionOf){
   const parents=new Map((await index(id)).map(i=>[i.batchId,i.parentId]));
   while(parents.get(rootId)){
    const parent=parents.get(rootId);parents.delete(rootId);rootId=parent;
   }
  }
  const focus=intent==='redo'?pageId:s.items[0].pageId;
  const collect=input.collect===true;
  if(collect&&(intent!=='latest'||!continuous(r)||note))bad('请先将原批次升级为连续模式，再汇总审核意见。');
  const request={intent,pageId:focus,batchId:s.batchId,note,range:choice,...(collect?{collect}: {})};
  const pack=s.workflows.restyle?await preview(id,{batchId:s.batchId,pageId:focus,mode:intent==='continue'||collect?'original':'latest'},intent!=='redo'):null;
  const p=pack?.p??await service.readCanvasProject(id),data=pack?.data;
  const current=compare(p,view(r)),links=collect?old.links:data?.links??{};
  const diff=data?await differences(service,p,r,links):null;
  const suggestion=recommend(note),targets=[],checks=[],skipped=[],blockers=[];
  const reasons=intent==='redo'?suggestion.reasons:[];
  const upgrade=collect||intent==='latest'&&s.stage==='restyle'&&
   (designOf(r)?.version==='project-restyle-v4'||!!upgradeOf(r)||
     designOf(r)?.version==='project-restyle-v5'||continuous(r)&&(s.budget<s.items.reduce((n,i)=>n+i.limit,0)||current.remaining===0||current.items.some(i=>i.used&&i.candidate)))&&
   diff.changed.every(key=>['内置 Skill','审核规则'].includes(key)||
    key==='换风格工作流'&&compatibleRestyle(restyleOf(r),data.workflows.restyle));
  const batchMode=upgrade&&(collect||data?.rules.firstReview==='batch');
  const includeRepairs=input.includeRepairs===true;
  if(includeRepairs){
   if(!batchMode||collect)blockers.push('请在原批次的连续制作预览中合并待返修页。');
   request.includeRepairs=true;
  }
  let repairCount=0;
  const impacts=new Map();
  if(collect)for(const row of current.items){
   if(!row.review||row.review.candidateId!==row.candidate?.id)continue;
   for(const affected of row.review.affected??[]){
    const target=current.items.find(p=>p.pageId===affected.pageId);
    if(target?.candidate?.id===affected.candidateId&&target.base?.versionId===affected.baseVersionId&&!target.popup)
     impacts.set(target.pageId,row.name+' · '+row.review.note);
   }
  }
  const continuity=(intent==='continue'||upgrade)&&canContinue(r)?continuationInfo(r):undefined;
  const automatic=retry?undefined:autoTarget(r);
  const hasFailures=Object.values(r.progress).some(canRetryFailed);
  const active=Object.values(r.progress).filter(x=>x.state==='running');
  if(Object.values(r.progress).some(flight))blockers.push('在途调用或结果未知，先在原对话核对原始回执。');
  if(r.execution?.pending)blockers.push('正在移交，请先由指定的新对话接管原任务。');
  if(r.execution?.owner&&active.length&&!r.paused)blockers.push('执行对话仍在处理，请先核实执行进度并暂停。');
  const add=(rows,i,reason,category,preservedWholeId)=>rows.push({pageId:i.pageId,name:i.name,reason,category,...(preservedWholeId?{preservedWholeId}:{})});
  let range=retry?'failed':intent==='latest'?'all':intent==='continue'?'remaining':choice==='auto'?suggestion.range:choice;
  let ids=intent==='redo'?revisionRangeFor(focus,range,links,s.anchors):new Set(s.items.map(i=>i.pageId));
  const missingBase=()=>[...ids].some(key=>links[key]&&!ids.has(links[key].baseId)&&!pack.bases[links[key].baseId]);
  let expanded=false;
  if(intent==='redo'&&choice==='auto'&&range!=='family'&&missingBase()&&!suggestion.limited){
   range='family';ids=revisionRangeFor(focus,range,links,s.anchors);expanded=true;
  }
  const perPage={},repairs={};
  for(const x of current.items){
   const key=x.pageId,edge=links[key],prior=old.links?.[key];
   if(!ids.has(key))continue;
   if(retry&&!canRetryFailed(r.progress[key])){add(skipped,x,'本轮仅重试失败页');continue;}
   if(x.transfer||x.rework){add(skipped,x,'已转入关联返工');continue;}
   const impact=impacts.get(key);
   if(!impact&&intent!=='redo'&&deferred(r,key)){add(skipped,x,'保留整图，按修正清单处理');continue;}
   const issue=impact?['底图错误',impact]:defect(x,prior,edge)??(upgrade&&x.repair&&!x.used?[x.repair.category,x.repair.reason]:undefined);
   const held=awaitingFirst(r,key)&&x.review?.decision!=='repair'||x.review?.decision==='hold';
   if(intent==='continue'){
    if(automatic?.pageId===key){add(targets,x,'首轮后自动返修，沿用原预算','返工');continue;}
    if(continuity&&x.recoverFrame){add(targets,x,'同步原回执并审核画幅校正版，不新增调用','待审核');continue;}
    if(held){add(checks,x,'请先核对底图或暂缓项');continue;}
    if(done(x)){add(skipped,x,'已完成');continue;}
    const page=p.pages.find(i=>i.id===key);
    if(!page||page.width!==x.design.width||page.height!==x.design.height){
     if(continuity)blockers.push(x.name+' 的设计尺寸或页面已变更，请核对原范围。');
     add(checks,x,page?'设计尺寸已变，请按最新规则继续':'界面已移除');continue;
    }
    if(continuity&&x.dependency){
     if(x.dependencyCode==='base'&&x.state==='waiting')continuity.waiting=(continuity.waiting??0)+1;
     add(checks,x,x.dependency);continue;
    }
    if(x.needsReview||!retry&&x.state==='failed'||x.review?.decision==='repair'||x.dependencyCode==='relation'){
     add(checks,x,x.dependency||issue?.[1]||'需复核原候选');continue;
    }
    if(x.state==='running'&&x.returned){add(checks,x,'等待原候选审核');continue;}
    add(targets,x,x.dependency||'使用原冻结规则','未完成');continue;
   }
   if(collect&&!impact&&!(x.candidate&&(x.review?.decision==='repair'||!x.review&&x.assessment?.decision==='repair'))){
    add(skipped,x,!x.candidate?'无候选，保留原排程':x.popup?'保留弹窗主体':'未标记返修');continue;
   }
   // 仅对明确退回的本页候选另存新版。后续重试继续核对原采用版。
   const manual=batchMode&&x.review?.decision==='repair'&&x.review.candidateId===x.candidate?.id;
   const preservedWholeId=manual&&x.adopted?x.currentWholeId:batchMode&&x.repair?.preservedWholeId;
   const locked=protection(p,x,preservedWholeId);
   if(locked){add(skipped,x,locked);continue;}
   if(x.phase!=='restyle'){add(skipped,x,'已进入后续阶段，沿原任务接续');continue;}
   if(x.review?.foregroundOnly&&x.review.decision==='pass'&&intent==='latest'&&!impact){add(skipped,x,'弹窗主体已通过');continue;}
   if(held||x.state==='running'&&x.used||x.candidate&&!x.resultVersionId&&!issue){
    add(checks,x,held?'等待人工核对':'已有候选或原始回执，先完成审核');continue;
   }
   if(upgrade&&x.recoverFrame){
    add(targets,x,'优先同步原回执并审核画幅校正版，不新增调用','待审核');continue;
   }
   // 人工退回绑定确切候选，允许工作流已通过的原件进入本轮，机器判退仍由原队列控制。
   const alreadyUsed=x.used+priorUsed(r,key);
   const exhausted=batchMode&&alreadyUsed>=plannedLimit(r,key);
   if(collect&&exhausted&&!manual){add(checks,x,'已达本页上限，请在集中审核中明确标记需要返修');continue;}
   const historical=batchMode&&!collect&&!manual&&x.used&&x.candidate&&issue;
   if(historical){
    const step=r.progress[key],limit=plannedLimit(r,key);
    if(step.used+priorUsed(r,key)>=limit){add(checks,x,'已达本页累计上限');continue;}
    if(!repairable(step)||continuous(r)&&step.assessment.autoRepair===false&&!queuedRepair(r,key)){
     add(checks,x,'保留候选，集中审核后统一返修');continue;
    }
   }
   const row=data.pages.find(i=>i.pageId===key);
   const page=p.pages.find(i=>i.id===key);
   const source=page&&row?.source&&sourceVersions(p,key).sources.find(i=>i.id===row.source.versionId&&i.sha256===row.source.sha256);
   if(!row?.style||!source||prior&&!edge){
    add(checks,x,!row?.style?'缺少工程风格':!source?'原图不可用':'原依赖与新建议冲突，需核对底图');continue;
   }
   if(intent==='latest'&&done(x)&&!issue){
    if(row.eligible)add(skipped,x,'已通过，保留原成果');
    else add(checks,x,'已完成，需核对版次、风格或原件证据');
    continue;
   }
   if(upgrade&&issue){
    const step=r.progress[key];
    if(step.used){
     if(!step.returned||!x.candidate||step.needsReview||!step.requestId||!step.callId||
        !(impact||step.assessment?.decision==='repair'||step.review?.decision==='repair'||step.defect==='frame'&&x.candidate.frame)){
      add(checks,x,'请核对原候选和返修依据');continue;
     }
     const candidate=p.visualDrafts.candidates.find(c=>c.id===x.candidate.id);
     if((historical||manual)&&(!candidate||candidate.skill?.requestId!==step.requestId||candidate.skill?.callId!==step.callId||
        candidate.pageId!==key||historical&&candidate.skillStatus!=='needs_repair')){
      add(checks,x,'候选与原调用不符，请核对');continue;
     }
     try{await readStyleImage(service,id,candidate);}
     catch{add(checks,x,'原候选缺失或已变化，请先核实回执');continue;}
     if(historical&&!queuedRepair(r,key)&&!step.assessment.autoRepair){
      repairCount++;
      if(!includeRepairs){add(checks,x,'保留候选，集中审核后统一返修');continue;}
     }
     const pending=manual?x.followUp?.items.filter(c=>!c.resolution&&['component','layers'].includes(c.route)):undefined;
     repairs[key]={used:step.used,
      ...(pending?.length?{priorCorrections:{candidateId:x.candidate.id,items:pending}}:{}),requestId:step.requestId,callId:step.callId,candidateId:x.candidate.id,
      ...(preservedWholeId?{preservedWholeId}:{}),
      ...(manual&&x.review.note?{reviewNote:x.review.note,criteria:x.review.criteria,comment:x.review.comment}:{}),
      ...(manual&&exhausted?{round:{previousUsed:alreadyUsed,limit:5}}:{}),
      candidateSha256:candidate.sha256,reason:impact||x.review?.note||step.assessment?.note||issue[1],category:issue[0],sha256:digest(step)};
    }
   }
   if(intent==='latest'&&issue)perPage[key]=[issue[0]];
   add(targets,x,intent==='redo'?note:issue?.[1]||'尚未完成，按最新规则准备',intent==='redo'||issue?'返工':'未完成',preservedWholeId);
  }
  if(intent!=='continue'){
   // 只允许计划内的底图或已验证的精确外部原件，逐层剔除不可执行的分支。
   let count;
   do{
    count=targets.length;
    for(const x of [...targets]){
     const base=links[x.pageId]?.baseId;
     if(!base||batchMode&&(r.progress[base]?.temporaryBase||r.progress[base]?.assessment?.decision==='repair'&&r.progress[base].returned||r.progress[base]?.resultVersionId)||targets.some(i=>i.pageId===base)||pack.bases[base]&&!checks.some(i=>i.pageId===base))continue;
     targets.splice(targets.indexOf(x),1);add(checks,x,'缺少已验收底图，请核对同族关系或选择整个同族');
    }
   }while(targets.length!==count);
   if(intent==='redo'&&!targets.some(x=>x.pageId===focus))blockers.push('当前页受保护或缺少底图，请查看下方核对项。');
   if(intent==='redo'&&!note)blockers.push('请简述要修正的问题。');
  }
  for(const key of Object.keys(repairs))if(!targets.some(x=>x.pageId===key))delete repairs[key];
  if(!targets.length&&batchMode&&!collect&&checks.some(i=>i.reason.includes('统一返修')))blockers.push('首轮已完成，请打开集中审核，确认后统一返修。');
  else if(!targets.length)blockers.push(checks.length?'请先处理待核对项。':'没有需要重复制作的页面。');
  const unchanged=intent==='latest'&&!diff.changed.length&&!checks.length&&!targets.some(x=>x.category==='返工')&&
   targets.every(x=>!blocked(r,x.pageId)||r.progress[x.pageId].state==='waiting')&&!skipped.some(x=>!done(r.progress[x.pageId])&&!r.transfers[x.pageId]);
  const duplicate=intent==='redo'&&s.revisionOf?.note===note&&s.revisionOf.mode==='latest'&&
   targets.length===s.items.length&&targets.every(x=>!r.progress[x.pageId].used&&r.progress[x.pageId].state==='waiting')&&
   designOf(r)?.sha256===data.workflows.design.sha256&&restyleOf(r).fingerprint===data.workflows.restyle.fingerprint&&
   !diff.changed.some(x=>x!=='底图关系')&&targets.every(x=>old.links?.[x.pageId]?.baseId===links[x.pageId]?.baseId);
  const reuse=intent==='continue'||upgrade||unchanged||duplicate;
  if(reuse&&s.workflows.restyle&&targets.some(x=>r.progress[x.pageId].phase==='restyle')){
   try{
    await designGuide(service,designOf(r));
    if(upgrade&&!collect)await designGuide(service,data.workflows.design);
    await boundRestyleWorkflow(service,restyleOf(r));
    if(upgrade&&!collect&&diff.changed.includes('换风格工作流')){
     await boundRestyleWorkflow(service,data.workflows.restyle);
     if(Object.values(r.progress).some(step=>step.phase==='restyle'&&
       (step.requestId&&!step.used||step.state==='running'&&!idleClaim(step))))
      blockers.push('存在已准备的原请求，请先在原制作对话中核对回执或完成审核。');
    }
    const verified=new Set();
    for(const x of targets){
     const item=s.items.find(i=>i.pageId===x.pageId),step=r.progress[x.pageId];
     if(step.phase!=='restyle')continue;
     if(!verified.has(item.style.digest)){
      await frozenStyleArtifacts(service,id,item.style);
      verified.add(item.style.digest);
     }
     const ref=sourceVersions(p,x.pageId).sources.find(i=>i.id===item.source.versionId&&i.sha256===item.source.sha256);
     if(!ref)throw Error(x.name+' 的原图版本已变化');
     await readStyleImage(service,id,ref);
    }
   }catch(e){blockers.push('原冻结依据无法核实，请先恢复原件或按最新规则继续。'+e.message);}
  }
  if(reuse&&checks.length&&!continuity)blockers.push('原任务有阻断，请先核对或选择按最新规则继续。');
  if(reuse&&r.qualityStopped&&!(continuity?.frames&&r.quality?.length===1&&r.quality[0].defect==='frame'))blockers.push('已触发质量停止，请在批量处理中先复核候选。');
  // 目标对话纳入预览摘要，确认时不能临时切换执行权。
  const canTransfer=!!(reuse&&!r.execution?.pending&&(r.execution?.owner||active.length));
  const transfer=input.transfer===true;
  if(intent==='continue'&&!transfer&&current.approvalState==='pending')
   blockers.push('预算已保存，尚未授权生图。请通过「全部按最新规则继续」补充授权。');
  if(transfer&&!canTransfer)blockers.push('原执行状态已变化，请重新核对接续对话。');
  if(canTransfer&&!r.execution?.owner&&!transfer)blockers.push('旧任务已领取，但没有原制作对话记录。请核对后选择移交给新对话。');
  request.transfer=transfer;
  const selected=new Set(targets.map(x=>x.pageId)),rows=(pack?.rows??s.items).filter(i=>selected.has(i.pageId));
  const styles=[...new Set(rows.map(i=>reuse?s.items.find(x=>x.pageId===i.pageId).style:i.style).filter(Boolean).map(t=>t.name+' v'+t.number))];
  const sizes=[...new Set((reuse?s.items.filter(i=>selected.has(i.pageId)):rows).map(i=>i.design.width+'×'+i.design.height))];
  const focusNotes=targets.flatMap(x=>repairs[x.pageId]?.criteria?.length?repairs[x.pageId].criteria.map(c=>c.label):perPage[x.pageId]??[]);
  if(intent==='latest')reasons.push(...new Set(focusNotes));
  const prior=(old.supplements??[]).map(group=>({...group,pageIds:group.pageIds.filter(key=>selected.has(key))})).filter(group=>group.pageIds.length);
  const additions=intent==='latest'&&note?matchRequirements(note,s.items,links,s.anchors,targets,blockers):[];
  const supplements=mergeRequirements(prior,additions);
  const amend=reuse&&supplements.length>prior.length;
  if(amend&&supplements.slice(prior.length).some(g=>g.pageIds.some(key=>{
   const step=r.progress[key];
   if(upgrade&&(repairs[key]||idleClaim(step)))return false;
   return step.state!=='waiting'||step.used||step.requestId||step.designPrepared;
  })))blockers.push('关联页已领取或准备，请先核对原请求。');
  const billable=targets.filter(x=>x.category!=='待审核').length;
  const extraNeeded=upgrade&&!current.remaining&&!targets.some(x=>x.category==='待审核')&&!blockers.length?billable:0;
  const renew=Object.values(repairs).some(x=>x.round);
  const prepay=batchMode&&(!collect||renew)?{...prepayPlan(r,targets,current.remaining,repairs),repairCount}:undefined;
  const extra=input.fullBudget===true&&prepay?prepay.full:input.extra??0;
  if(extraNeeded||extra!==0){
   request.extra=extra;
   if(!Number.isSafeInteger(extra)||extra<=0||extra>(prepay?.full??extraNeeded))blockers.push('请先核对剩余预算，确认要追加的次数。');
  }
  if(transfer&&extra&&extra===prepay?.full)blockers.push('请先完成移交，再由新对话核对完整自动制作预算和授权。');
  if(renew&&transfer)blockers.push('请在原制作对话中确认本轮返修，移交后再重新核对范围。');
  const canAuthorize=!!prepay?.first&&extra===prepay.full&&!transfer&&!blockers.length;
  if(input.authorizeGeneration===true){
   request.authorizeGeneration=true;
   if(!canAuthorize)blockers.push('请使用完整自动制作预算，核对范围并保留当前执行对话。');
  }
  // 完整预算必须明确区分执行与只保存，旧标签页漏传选择时拒绝确认。
  const requiresChoice=canAuthorize&&(renew||extra>0||current.approvalState==='pending');
  if(input.budgetOnly===true){
   request.budgetOnly=true;
   if(!requiresChoice||!extra||request.authorizeGeneration)blockers.push('请分别选择授权生图或仅保存预算。');
  }
  const skill=(reuse&&(!upgrade||collect)?diff?.skill.original:data?.workflows.design)?.version;
  const plan={existingApprovalId:current.generationApproval?.id,upgrade,collect,prepay,canAuthorize,requiresChoice,approvalState:current.approvalState,batchMode:batchMode||intent==='continue'&&continuous(r),extraNeeded,continuity,request,rootId,supplements,amend,duplicate,hasFailures,allWaiting:!retry&&!!r.retryOnly,batchId:s.batchId,name:p.name,stage:creativeStages[s.stage],range,targets,checks,skipped,blockers,reasons,expanded,
   changed:diff?.changed??[],requirement:version(r),skill,
   automaticPopup:skill===designBinding.version,
   style:styles.join('、'),size:sizes.join('、'),manual:(reuse&&!upgrade?old.rules:data?.rules)?.firstReview==='manual',
   paused:r.paused,owner:r.execution?.owner,canTransfer,transfer,used:current.used,remaining:current.remaining,budget:reuse?extra:targets.length,
   resume:reuse&&r.paused,pause:!reuse&&!r.paused,reuse,canConfirm:!blockers.length,canUpdate:!!data,
   links:Object.fromEntries(Object.entries(links).filter(([key])=>selected.has(key)))};
  return {r,pack,perPage,repairs,additions:supplements.slice(prior.length),plan:{...plan,digest:digest([plan,r,p.revision,data?.digest])}};
 }
 return async function quick(id,input){
  if(!input?.confirmed)return (await propose(id,input??{})).plan;
  return service.candidateOperation('creative:'+id,async()=>{
   const {operationId,batchId}=input;
   if(input.confirmed!==true||!validId(operationId)||!validId(batchId))bad('确认操作无效。');
   const key=digest(input);
   const previous=await load(id,operationId).catch(e=>{if(e.code!=='ENOENT')throw e;});
   if(previous){
    if(previous.quickRequest!==key||previous.cancelled)bad('请重新读取已有任务。');
    return view(await inspectRecord(id,operationId));
   }
   const original=await inspectRecord(id,batchId);
   if(original.lastQuick?.id===operationId){
    if(original.lastQuick.key!==key||original.cancelled)bad('任务状态已变更。');
    return view(original);
   }
   if(original.amendments?.some(a=>a.upgrade?.generationApproval?.id===operationId))bad('该授权编号已经使用，请重新读取任务。');
   const {r,pack,plan,perPage,repairs,additions}=await propose(id,input);
   if(!plan.canConfirm||plan.digest!==input.digest)bad('任务、范围或规则已变化，请重新分析后确认。');
   if(plan.requiresChoice&&!plan.request.authorizeGeneration&&!plan.request.budgetOnly)
    bad('未收到生图授权选择。请刷新编辑器，明确选择授权生图或仅保存预算。');
   if(plan.reuse){
    if(plan.transfer){
     r.paused=true;
     executionAccess(r,{action:'handover',editor:true,confirmed:true,expectedOwner:plan.owner??null},bad);
    }
    const selected=new Set(plan.targets.map(i=>i.pageId));
    const queuedRepairs={};
    if(plan.batchMode&&!plan.collect)for(const [id,repair] of Object.entries(repairs)){
     if(r.progress[id].review?.decision==='repair')continue;
     if(!queuedRepair(r,id)&&!r.progress[id].assessment?.autoRepair)queuedRepairs[id]=repair;
     delete repairs[id];
    }
    const authorize=plan.request.authorizeGeneration;
    const revise=plan.upgrade&&(authorize||!upgradeOf(r)||plan.changed.length||plan.budget||Object.keys(queuedRepairs).length||Object.keys(repairs).length||
     Object.entries(r.progress).some(([id,step])=>!step.used&&!done(step)&&selected.has(id)===!!step.retained));
    if(plan.amend||revise){
     const upgrade=revise?{design:plan.collect?designOf(r):pack.data.workflows.design,rules:plan.collect?latest(r).rules:pack.data.rules,
      ...(!plan.collect&&plan.changed.includes('换风格工作流')?{restyle:pack.data.workflows.restyle}:{}),
      pageLimit:upgradeOf(r)?.pageLimit??(plan.batchMode&&!continuous(r)?5:undefined),
      budget:budgetOf(r)+plan.budget,extra:plan.budget,repairs,...(Object.keys(queuedRepairs).length?{queuedRepairs}:{})}:undefined;
     if(upgrade&&plan.prepay&&plan.budget)upgrade.fullBudget=plan.budget===plan.prepay.full;
     if(plan.request.budgetOnly&&upgrade)upgrade.budgetOnly=true;
     if(authorize){
      const pages=plan.targets.filter(x=>x.category!=='待审核');
      upgrade.approvalId=operationId;
      upgrade.generationApproval={id:operationId,at:new Date().toISOString(),hash:r.hash,owner:plan.owner,
       handoffs:r.executionHistory?.length??0,version:version(r)+1,budget:upgrade.budget,used:plan.used,
       pageIds:pages.map(x=>x.pageId),repairs:pages.filter(x=>x.category==='返工').length,
       pageLimit:plan.prepay.pageLimit,rounds:plan.prepay.rounds,maximum:plan.prepay.maximum};
     }
     if(upgrade){
      for(const [id,step] of Object.entries(r.progress)){
       if(!selected.has(id)){
        if(!plan.collect&&(!step.used&&!done(step)||step.recoverFrame))step.retained='保留已有成果或等待核对';
        continue;
       }
       const repair=repairs[id];
       if(repair){
        ((r.archivedSteps??={})[version(r)+1]??={})[id]=step;
        r.progress[id]=repairStep(step,repair);
       }else{
        delete step.retained;
        if(step.deferred&&/底图|绑定|背景/.test(step.deferred.reason)&&plan.batchMode&&!step.used&&!step.requestId&&!step.callId&&!continuous(r)){
         (step.deferralHistory??=[]).push({...step.deferred,recheckedAt:new Date().toISOString(),source:'连续模式升级'});
         delete step.deferred;
        }
        if(idleClaim(step)||!step.used&&step.state==='failed'&&!step.requestId){
         step.state='waiting';delete step.ticket;delete step.defect;delete step.reason;
        }
       }
      }
     }
     addRequirements(r,mergeRequirements(latest(r).supplements??[],additions),upgrade);
    }
    if(revise||plan.amend||plan.resume||plan.transfer||r.retryOnly||plan.range==='failed'){
     if(plan.range==='failed')retryFailed(r,plan.targets.map(x=>x.pageId));
     else if(!plan.request.budgetOnly)resumeBatch(r);
     r.lastQuick={id:operationId,key};
     await save(r);
     const saved=await inspectRecord(id,r.scope.batchId);
     if(authorize){
      const grant=generationApproval(saved);
      if(grant?.id!==operationId||digest(grant)!==digest(generationApproval(r)))
       bad('未能核实已保存的授权。请重新读取批次，核对原预算和授权记录。');
     }
     return view(saved);
    }
    return view(r);
   }
   const {data}=pack;
   return commitRevision(id,{operationId,batchId,hash:r.hash,pageId:plan.request.pageId,range:plan.range,mode:'latest',
    reasons:plan.reasons.length?plan.reasons:['其他'],note:input.intent==='redo'?plan.request.note:'按最新规则继续未完成项，依据原候选证据逐项核对。',
    digest:data.digest,links:data.links,confirmed:true,pageIds:plan.targets.map(x=>x.pageId)},
    {pack,key,supplements:plan.supplements,perPage:input.intent==='latest'?perPage:undefined});
  });
 };
}
