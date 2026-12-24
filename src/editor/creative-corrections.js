import {readFile,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {popupFor,popupCorrection} from './creative-popup.js';
import {editOrigin} from './creative-adopted-edit.js';
import {followUp,exactCandidate} from './creative-stage.js';
import {checkHistory,popupPage} from './creative-schedule.js';
import {digest} from './reference-planning.js';

// 清单中的绝对路径可能来自迁移前的电脑。只用批次标识在本工程内定位。
export async function correctionsFor(service,project,pageId,sourceId){
 const source=project.visualDrafts?.candidates?.find(c=>c.pageId===pageId&&c.id===sourceId);
 const candidate=source?.imageVersionEdit?editOrigin(project,pageId,source):source;
 const id=candidate?.skill?.manifestPath?.replaceAll('\\','/').match(/\/\.creative-batches\/([a-f0-9-]{36})\//i)?.[1];
 if(!id)return [];
 const dir=join(service.directory(project.id),'.creative-batches'),file=join(dir,id+'.json');
 let r;
 try{
  if((await lstat(dir)).isSymbolicLink()||(await lstat(file)).isSymbolicLink())return [];
  r=JSON.parse(await readFile(file,'utf8'));
 }catch(e){if(e.code==='ENOENT')return [];throw e;}
 if(r.scope.projectId!==project.id||r.scope.batchId!==id||digest(r.scope)!==r.hash)return [];
 checkHistory(service,r);
 const s=r.progress[pageId];
 if(exactCandidate(project,pageId,s)!==candidate||r.cancelled||s.review?.decision==='hold')return [];
 const list=followUp(r,pageId);
 const items=list&&list.route!=='whole'&&(!list.candidateSha256||list.candidateSha256===candidate.sha256)?[...list.items]:[];
 const popup=popupFor(r.popupReviews,pageId,source,{...s,popup:popupPage(r,pageId)});
 if(popup)items.push(popupCorrection(popup,s));
 return items.map(x=>({...x,batchId:id,candidateId:sourceId,...(source!==candidate?{originalCandidateId:candidate.id}:{})}));
}

// 在重新读取图版、观察和绑定后保留已冻结的意见。旧批次不追加从审核记录推导的要求。
export function applyFrozenPopup(prepared,frozen){
 if(!prepared?.corrections||!frozen)return;
 const original=frozen.find(c=>c.kind==='popup');
 prepared.corrections=prepared.corrections.flatMap(c=>{
  if(c.kind!=='popup')return [c];
  if(!original&&c.popup.implicit)return [];
  return [original?.id===c.id?{...c,expected:original.expected}:c];
 });
}

// 仅在有明确依据且目标实例唯一时修改自动布局输入，保留原观察、历史版与后续人工覆盖。
export function restoreValues(items,texts,selected){
 const applied=[];
 for(const item of items){
  const link=item.binding;
  if(link){
   if(link.status!=='bound')continue;
   const member=selected.find(m=>m.row.id===link.componentId);
   if(link.textIndex!==undefined){
    const text=texts[link.textIndex];
    if(!text||text.content!==link.content||!item.expected||item.expected.length>250||/[\r\n]/.test(item.expected))continue;
    text.content=item.expected;
   }else if(!member?.qualified||member.question)continue;
   else if(item.kind==='progress'){
    if(!member.fill||!member.progress||member.repeatBoxes?.length||member.instanceDetails?.length||
     !Number.isFinite(item.progress)||item.progress<0||item.progress>1)continue;
    member.progress={...member.progress,value:item.progress};
   }else if(item.kind==='layer'){
    const behind=selected.find(m=>m.row.id===link.behindId);
    if(!behind?.qualified||!(member.z>behind.z))continue;
   }else if(item.route!=='component')continue;
   applied.push(item.id);
   continue;
  }
  if(item.basis==='inferred'||item.route!=='layers')continue;
  const {target,expected,actual}=item;
  if(item.kind==='progress'&&Number.isFinite(item.progress)){
   const matches=selected.filter(x=>x.fill&&(target==='显示进度'||x.row.id===target||x.row.name===target||x.row.englishName===target));
   if(matches.length!==1)continue;
   const m=matches[0];
   if(!m.progress||m.repeatBoxes?.length||m.instanceDetails?.length||m.question)continue;
   m.progress={...m.progress,value:item.progress};
   applied.push(item.id);
  }else if(['number','time','config','quality'].includes(item.kind)){
   const targets=texts.filter(t=>t.content?.includes(actual)&&
    (t.content===actual||t.content.includes(target)||t.purpose?.includes(target)));
   if(targets.length!==1)continue;
   const text=targets[0],parts=text.content.split(actual);
   if(parts.length!==2||expected.length>250||/[\r\n]/.test(expected))continue;
   if(['number','time'].includes(item.kind)&&(/[\d.,:]$/.test(parts[0])||/^[\d.,:]/.test(parts[1])))continue;
   text.content=parts.join(expected);
   applied.push(item.id);
  }
 }
 return applied;
}
