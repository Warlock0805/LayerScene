import {latestPopupReview,popupRoute} from './creative-popup.js';
import {readStyleImage} from './saved-styles.js';
import {isVisualCandidateRemoved} from './page-state.js';
import {imageVersionCanvas} from './image-version-canvas.js';
import {isStyleBaseline} from './project-creative.js';
import {frameIssue} from './creative-frame.js';
import {digest} from './reference-planning.js';

export const policy='按设计尺寸核对功能、美术与状态。配置文字、动态数字、显示进度和可替换头像交分层或组件修正。仅无法分解的主体问题整图返修。';
export const routes={number:'layers',time:'layers',config:'layers',quality:'layers',progress:'layers',layer:'layers',
 avatar:'component',component:'component',check:'check',whole:'whole'};
export const stageForm={policy,findings:[],roles:[],dynamicRegions:[],findingFormat:'kind='+Object.keys(routes).join('/')+'，target、actual、expected、basis=source/config/inferred，rect 可选候选像素 [x,y,w,h]。whole 另填 impact 和 reason。角色 roles 填 identity、slot、asset，可填 form。dynamicRegions 填已确认动态区 kind、target、basis、rect。'};
const text=v=>typeof v==='string'&&v.trim()&&v.length<=600;
function progressOf(value){
 if(/^\d+(\.\d+)?%$/.test(value))return Number(value.slice(0,-1))/100;
 if(/^\d+\/\d+$/.test(value)){const [a,b]=value.split('/');return a/b;}
}
const routeFor=items=>['whole','check','component','layers'].find(k=>items.some(x=>x.route===k))??'pass';
export function classify(raw,bad){
 if(!Array.isArray(raw)||raw.length>128)bad('请逐项记录修正内容。',400);
 const items=raw.map(entry=>{
  const {kind,target,actual,expected,basis,rect,impact,reason}=entry??{};
  if(!Object.hasOwn(routes,kind)||![target,actual,expected].every(text)||!['source','config','inferred'].includes(basis))
   bad('请核对修正对象、候选值、目标值及来源。',400);
  if(rect&&(!Array.isArray(rect)||rect.length!==4||!rect.every(Number.isSafeInteger)||rect.some((n,i)=>n<(i<2?0:1))))bad('修正范围无效。',400);
  if(kind==='whole'&&(!text(impact)||!text(reason)))bad('请说明业务影响及必须整图重绘的原因。',400);
  const progress=kind==='progress'?progressOf(expected):undefined;
  if(kind==='progress'&&basis!=='inferred'&&!(progress>=0&&progress<=1))bad('请提供有效的目标进度百分数或分数。',400);
  const route=routes[kind];
  return {kind,target,actual,expected,basis,rect,impact,reason,route,progress,
   stage:route==='component'?'produce':route==='layers'?'restore':'review'};
 });
 return {items,route:routeFor(items)};
}
export function evaluate(input,bad,record,pageId,size){
 const regions=input.dynamicRegions??[];
 if(!Array.isArray(regions)||regions.length>128)bad('请核对动态区。',400);
 const dynamicRegions=regions.map(entry=>{
  const {kind,rect,basis,target}=entry??{};
  if(!['number','time','config','progress'].includes(kind)||!['config','source'].includes(basis)||!text(target)||
    !Array.isArray(rect)||rect.length!==4||!rect.every(Number.isSafeInteger)||rect.some((v,i)=>v<(i<2?0:1))||
    !(rect[0]+rect[2]<=size?.width&&rect[1]+rect[3]<=size?.height))bad('请核对动态区的类型、依据和候选坐标。',400);
  return {kind,rect,basis,target};
 });
 const roles=input.roles??[];
 if(!Array.isArray(roles)||roles.length>120||roles.some(x=>![x?.identity,x?.slot,x?.asset].every(text)||x.form!==undefined&&!text(x.form)))bad('请核对角色身份、位置和造型。',400);
 const findings=input.findings??[];
 if(!Array.isArray(findings))bad('请提供逐项审核记录。',400);
 const mismatches=conflicts(roleCatalog(record),roles,pageId);
 const result=classify([...findings,...mismatches],bad);
 const requested=input.decision;
 if(requested!=='pass'&&requested!=='repair')bad('请核对实际审核结论。',400);
 if(requested==='repair'&&!findings.length&&!input.severe&&input.autoRepair!==false)
  bad('请先填写 findings。可配置或分层解决的差异请按 pass 留齐证据。整图返修必须说明影响和重绘原因。',400);
 if(result.route==='whole'&&requested!=='repair')bad('存在整图问题，请按实际审核结论记录。',400);
 if(input.severe&&result.items.length&&result.route!=='whole')bad('严重缺陷请写明整图影响。',400);
 if(requested==='repair'&&findings.length&&result.route!=='whole')input.decision='pass';
 if(requested==='repair'&&!findings.length)result.route='whole';
 if(result.items.some(i=>i.rect&&!(i.rect[0]+i.rect[2]<=size?.width&&i.rect[1]+i.rect[3]<=size?.height)))bad('修正项超出候选画幅。',400);
 // 新版先采纳本次实测。旧版未核销项只作复核提示，不沿用旧图坐标或自动改值。
 const prior=record.progress[pageId]?.repair?.priorCorrections;
 if(prior&&input.decision==='pass'&&result.route!=='whole'){
  for(const {kind,target,actual,expected,stage,route} of prior.items){
   if(!result.items.some(x=>x.kind===kind&&x.target===target))
    result.items.push({kind,target,actual,expected,stage,route,basis:'inferred',priorCandidateId:prior.candidateId});
  }
  result.route=routeFor(result.items);
 }
 const previous=Object.values(record.archivedSteps??{}).map(snapshot=>snapshot[pageId]).filter(Boolean).at(-1);
 const noImprovement=result.items.some(i=>i.kind==='whole'&&previous?.followUp?.items.some(old=>
  old.kind==='whole'&&old.target.trim()===i.target.trim()&&old.expected.trim()===i.expected.trim()&&
  (!record.progress[pageId].popupChecks||input.defect!=='mask'||old.actual.trim()===i.actual.trim())));
 return {...result,noImprovement,requested,dynamicRegions,roles:roles.map(({identity,slot,asset,form})=>({identity,slot,asset,form}))};
}


// 旧记录只提取可定位的差异。缺少依据时留给集中复核，原记录始终不动。
export function suggest(note='',popup=false){
 const items=[];
 const add=(kind,target,actual,expected,basis='inferred')=>items.push({kind,target,actual,expected,basis});
 if(/多腿|多肢|多臂|结构异常|按钮缺失|不能操作|操作区缺失|操作被遮挡|关键按钮|主功能|主体缺失|状态反转|严重乱码|无法辨认|引导目标错误|锁定状态反转|已领取误|死亡状态|用户锁定/.test(note))return [];
 const value=note.match(/(战力|金币|兵力|钻石|经验|等级|倒计时)[^\d]{0,15}([\d.:]+)[^\d]{0,30}(?:应为|原图为|改为|正确值)[^\d]{0,6}([\d.:]+)/);
 const battle=note.match(/(?:战力[：:]?\s*)(\d{4,})/);
 if(value&&(!battle||value[3].length===battle[1].length))add(value[1]==='倒计时'?'time':'number',value[1],value[2],value[3],'source');
 else if(battle&&/首位|改为|错误|误写/.test(note)){
  const expected=note.match(/(?:完整显示|应为|原图为)[^\d]{0,10}(\d{4,})/);
  add('number','战力',battle[1],expected?.[1]??'核对原始战力',expected?'source':'inferred');
 }
 if(/(?:碎片|奖励名|道具名|角色名|配置文)[^。]{0,45}(?:笔画|错|粘连|误|巛|空心方框)|仅修.*碎片/.test(note)){
  const label=note.match(/[「“]([^」”]{1,30}碎片)[」”]/)?.[1];
  add('config','配置文字','字形或笔画偏差',label??'对照原图文字层');
 }
 if(/品质(?:标签|文字|名称|字样).{0,15}(?:笔画|错字|粘连|模糊)/.test(note))add('quality','品质标签','字形偏差','核对品质等级、配色和文字层');
 if(/头像.{0,24}(?:重复|误用|混用)|重复.{0,12}头像/.test(note)){
  const detail=note.match(/([^，。]{1,18}头像)误用([^，。]{1,32})，[^，。]{0,8}改为([^，。]{1,32})/);
  add('avatar',detail?.[1]??'头像对应',detail?.[2]??'角色形象混用',detail?.[3]??'核对源图身份，替换对应头像');
 }
 if(/空槽|空进度|填充|填至|色段|红条|蓝条|兵力条|槽内宽/.test(note)){
  const empty=/原图为?空|应为?空|恢复空|原图.*为空槽/.test(note);
  const specified=[...note.matchAll(/(?:应为|白字|标示|标注|按|目标)[^\d]{0,4}(\d+(?:\.\d+)?%|\d+\/\d+)/g)]
   .filter(m=>progressOf(m[1])>=0&&progressOf(m[1])<=1);
  if(empty)add('progress','显示进度',note.match(/[\d.]+%/)?.[0]??'填充偏差','0%','source');
  else if(specified.length)for(const m of specified){
   const slot=note.slice(0,m.index).match(/(红槽|蓝槽|经验槽|血槽|兵力槽)[^。]*$/)?.[1];
   add('progress',slot??'显示进度','填充偏差',m[1],specified.length===1?'source':'inferred');
  }
  else add('progress','显示进度','填充偏差','核对业务原图与目标进度');
 }
 if(popup&&/(压住|遮挡|盖住).{0,12}(?:蹄|尾|衣角)|(?:蹄|衣角).{0,12}遮挡/.test(note))
  add('layer','前景与背景遮挡','局部重叠','核对素材完整性并调整图层前后关系');
 if(/资源数字错误|战力数值错误/.test(note)&&!value)add('number','动态数字','示例值有误','核对源图或配置值');
 return items;
}

function priorReview(r,id,candidateId){
 const matches=x=>x.pageId===id&&x.candidateId===candidateId;
 return r.reviewHistory?.findLast(h=>h.pages.some(matches))?.pages.find(matches);
}
export function followUp(r,id){
 const step=r.progress[id];
 if(!step?.candidateId)return;
 const page=priorReview(r,id,step.candidateId);
 const result=page??step.followUp;
 if(!result)return;
 const items=result.items.map(item=>{
  const key=digest([id,step.candidateId,item]);
  return {...item,id:key,resolution:r.resolutions?.findLast(x=>x.itemId===key)};
 });
 return {...result,items};
}
export function deferredRoute(r,id){
 const popup=latestPopupReview(r.popupReviews,id,r.progress[id]?.candidateId);
 if(popup&&popup.route!=='skip')return popupRoute(popup);
 return followUp(r,id)?.route;
}
export function deferred(r,id){
 const s=r.progress[id];
 return s?.phase==='restyle'&&(!s.review||s.review.stageAccepted)&&!s.rework&&['layers','component','check'].includes(deferredRoute(r,id));
}
// 跨页仅复用已核实的配置映射，时刻、数值和角色实例均需逐页复核。
export function configurationHints(r,id){
 const byKey=new Map();
 for(const [pageId,step] of Object.entries(r.progress)){
  if(pageId===id||step.review&&step.review.decision!=='pass'||step.rework||r.transfers?.[pageId])continue;
  for(const x of followUp(r,pageId)?.items??[]){
   const {kind,basis,target,actual,expected}=x;
   if(!['config','quality'].includes(kind)||basis!=='config')continue;
   const key=JSON.stringify([kind,target,actual]);
   if(byKey.has(key)&&byKey.get(key)?.expected!==expected)byKey.set(key,null);
   else byKey.set(key,{kind,target,actual,expected,pageId,candidateId:step.candidateId});
  }
 }
 return [...byKey.values()].filter(Boolean).slice(-80);
}
export function roleCatalog(r){
 const list=[];
 for(const [pageId,step] of Object.entries(r.progress)){
  if(step.rework||r.transfers?.[pageId]||step.review&&step.review.decision!=='pass')continue;
  const follow=followUp(r,pageId);
  for(const role of follow?.roles??[])list.push({...role,pageId,candidateId:step.candidateId,
   approved:step.review?.decision==='pass'&&step.review.verified,source:step.sourceVersionId});
 }
 return list;
}
export function conflicts(catalog,roles,pageId){
 const entries=[...catalog.filter(x=>x.pageId!==pageId),...roles];
 return roles.flatMap(role=>{
  const mismatch=entries.find(x=>x!==role&&x.form===role.form&&(x.identity===role.identity)!==(x.asset===role.asset));
  return mismatch?[{kind:'avatar',target:role.slot,actual:role.asset,expected:'核对 '+role.identity+' 与 '+mismatch.identity+' 的对应，优先使用已确认素材',basis:'inferred'}]:[];
 });
}
function assessVersion(step,popup,bad,previous){
 const note=previous?.note??step.assessment?.note??step.reason??'无审核意见';
 const rejected=step.assessment?.decision==='repair';
 const found=previous??(step.followUp?.items?.length?step.followUp:classify(rejected?suggest(note,popup):[],bad));
 const locked=step.assessment?.severe||step.needsReview;
 let route=locked?'check':rejected&&found.route==='pass'?'check':found.route;
 if(!step.assessment)route='check';
 return {note,route,items:found.items,roles:step.followUp?.roles??[],dynamicRegions:step.followUp?.dynamicRegions??[],rank:({pass:0,layers:1,component:2,check:3,whole:4})[route]};
}
export function versions(r,id){
 return [...Object.values(r.archivedSteps??{}).map(group=>group[id]),r.progress[id]].filter(s=>s?.candidateId);
}
export function protection(project,item,preservedWholeId){
 const p=project.pages.find(x=>x.id===item.pageId);
 if(!p)return '界面已移除';
 if(item.candidateId&&isVisualCandidateRemoved(project,p,item.candidateId))return '保留人工删除记录';
 const g=imageVersionCanvas(project,p.id);
 if(preservedWholeId&&g.adoptedWhole?.versionId!==preservedWholeId)return '已采用整图发生变化，请重新核对返修范围';
 if(g.adoptedLayered||g.adoptedWhole&&!preservedWholeId)return '保护人工采用版本';
 if(p.canvasLayoutVersions||p.instances.some(i=>!i.sourceImage)||g.nodes.some(n=>n.kind==='layered'))return '保护分层和手动调整';
 if(item.baseline||isStyleBaseline(project,p.id))return '保护风格基准';
}
export function exactCandidate(project,id,step){
 const p=project.pages.find(x=>x.id===id);
 if(!p||!step||isVisualCandidateRemoved(project,p,step.candidateId))return;
 return project.visualDrafts.candidates.find(c=>c.pageId===id&&c.id===step.candidateId&&
  c.skill?.callId===step.callId&&c.skill.requestId===step.requestId);
}
export async function previewReview(service,project,r,bad){
 if(r.cancelled||r.execution?.pending||Object.values(r.progress).some(s=>s.state==='running'||s.unknown))
  bad('请先核对执行中的页面或未知回执，复审不会暂停任务。');
 const pages=[];
 for(const {pageId,name,design} of r.scope.items){
  const step=r.progress[pageId],page=project.pages.find(p=>p.id===pageId);
  const protectedPage=!!(step.review||step.retained||step.protectedResult||step.rework||r.transfers?.[pageId]||!page||
   protection(project,{pageId,candidateId:step.candidateId})||step.phase!=='restyle');
  const candidates=[];
  for(const version of versions(r,pageId)){
   const ref=exactCandidate(project,pageId,version);
   if(!ref||frameIssue(design,ref)||!['accepted','needs_repair'].includes(ref.skillStatus))continue;
   await readStyleImage(service,project.id,ref);
   const result=assessVersion(version,!!version.popup,bad,priorReview(r,pageId,ref.id));
   candidates.push({...result,candidateId:ref.id,sha256:ref.sha256,version:version.ruleVersion});
  }
  const current=candidates.find(v=>v.candidateId===step.candidateId);
  const best=candidates.reduce((a,v)=>!a||v.rank<a.rank||v.rank===a.rank&&v.items.length<=a.items.length?v:a,null);
  const previous=candidates.at(-2);
  const delta=(a,b)=>[...new Set((a?.items??[]).filter(i=>!b?.items.some(j=>i.kind===j.kind&&i.target===j.target)).map(i=>i.kind))];
  const route=protectedPage?'protected':current?.route??'check';
  pages.push({pageId,name,candidateId:step.candidateId,candidateSha256:current?.sha256,route,items:current?.items??[],roles:current?.roles??[],dynamicRegions:current?.dynamicRegions??[],
   note:step.review?.note??current?.note??'缺少有效候选或回执，请人工核对',before:step.review?.decision??step.assessment?.decision,
   candidates,recommended:protectedPage?undefined:best?.candidateId,
   added:previous?delta(current,previous):[],resolved:current?delta(previous,current):[]});
 }
 return {pages,calls:0,digest:digest([r.hash,r.amendments?.at(-1)?.digest,project.revision,pages,r.reviewHistory?.length,r.resolutions?.length])};
}
export async function reviewAction(service,r,input,bad,save){
 const {action,pageId,candidateId,confirmed,operationId}=input;
 const project=await service.readCanvasProject(r.scope.projectId);
 if(action==='resolve'){
  const follow=followUp(r,pageId),step=r.progress[pageId];
  const item=follow?.items.find(i=>i.id===input.itemId&&i.kind!=='whole');
  const ref=exactCandidate(project,pageId,step);
  if(!item||confirmed!==true||!text(input.evidence)||step.candidateId!==candidateId||!ref||follow.candidateSha256&&follow.candidateSha256!==ref.sha256)
   bad('请核对当前候选、修正项和实际完成依据。');
  await readStyleImage(service,project.id,ref);
  if(!item.resolution){
   (r.resolutions??=[]).push({pageId,candidateId,itemId:item.id,at:new Date().toISOString(),evidence:input.evidence});
   await save(r);
  }
  return;
 }
 if(input.automatic===true&&(action!=='reassess'||!/^[-a-f0-9]{36}$/i.test(operationId)||input.changes||confirmed))bad('请重新核对自动检查请求。',400);
 const prior=r.reviewHistory?.find(h=>h.operationId===operationId);
 if(prior){
  if(prior.key!==digest(input))bad('本次复审已保存，请刷新。');
  if(prior.automatic)return {automatic:true,calls:0,count:0};
  return;
 }
 const preview=await previewReview(service,project,r,bad);
 if(input.automatic===true){
  if(input.revision!==project.revision||r.cancelled||Object.values(r.progress).some(x=>x.state==='running'||x.unknown))bad('工程已变化或有待核对的调用，请刷新批次。');
  const pages=preview.pages.filter(x=>x.route!=='protected'&&x.candidates.some(c=>c.candidateId===x.candidateId))
   .map(({candidates,...row})=>row).filter(row=>{
    const old=priorReview(r,row.pageId,row.candidateId);
    return !old?.edited&&(!old||digest(old)!==digest(row));
   });
  if(pages.length){
   (r.reviewHistory??=[]).push({key:digest(input),operationId,digest:preview.digest,at:new Date().toISOString(),automatic:true,pages});
   await save(r);
  }
  return {automatic:true,calls:0,count:pages.length};
 }
 if(!confirmed)return preview;
 if(confirmed!==true||!/^[-a-f0-9]{36}$/i.test(operationId)||input.digest!==preview.digest)bad('复审依据已变化，请刷新。');
 const pages=preview.pages.filter(x=>x.route!=='protected'&&x.candidateId&&x.candidates.some(c=>c.candidateId===x.candidateId))
  .map(({candidates,...row})=>row);
 if(input.changes!==undefined&&(!Array.isArray(input.changes)||input.changes.some(x=>!x)||new Set(input.changes.map(x=>x.pageId)).size!==input.changes.length))bad('请核对页面修正项。',400);
 for(const edit of input.changes??[]){
  const row=pages.find(x=>x.pageId===edit.pageId&&x.candidateId===edit.candidateId);
  if(!row||!text(edit.note))bad('请核对修正意见和候选版次。');
  const revised=classify(edit.items,bad);
  if((r.progress[row.pageId].assessment?.severe||r.progress[row.pageId].needsReview)&&revised.route!=='whole')bad('请先核对严重缺陷或底图变更。');
  if(!revised.items.length)bad('请说明需核对或修正的问题。');
  Object.assign(row,revised,{note:edit.note,edited:true});
 }
 const changed=pages.filter(row=>{
  const old=priorReview(r,row.pageId,row.candidateId);
  return !old||(!old.edited||row.edited)&&digest(old)!==digest(row);
 });
 if(!changed.length)return;
 (r.reviewHistory??=[]).push({key:digest(input),operationId,digest:preview.digest,at:new Date().toISOString(),pages:changed});
 await save(r);
}
