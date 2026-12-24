import {effectiveReview} from '../../public/editor/creative-scope.js';
import {digest} from './reference-planning.js';
import {comparisonImage} from './creative-comparison.js';
import {currentImageAdoption} from './page-state.js';
import {effectiveProjectStyle} from './project-creative.js';
import {sourceVersions} from './canvas-component-observation.js';
import {readStyleImage} from './saved-styles.js';
import {samplePng} from './png.js';

const names={layers:'分层还原',component:'补全前景组件',check:'待核对',whole:'需整图复核'};
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
const same=(a,b)=>a.design.width===b.design.width&&a.design.height===b.design.height&&a.style?.digest===b.style?.digest;
const side=48;
const edgeCache=new Map();
function sample(bytes){
 const key=digest(bytes);
 if(!edgeCache.has(key)){
  if(edgeCache.size>=256)edgeCache.delete(edgeCache.keys().next().value);
  edgeCache.set(key,perimeter(samplePng(bytes,side,side)));
 }
 return edgeCache.get(key);
}
export function perimeter(pixels){
 const edges=[];
 for(let y=0;y<side;y++)for(let x=0;x<side;x++){
  if(Math.min(x,y,side-x-1,side-y-1)>=8)continue;
  const i=4*(y*side+x);
  edges.push((pixels[i]*3+pixels[i+1]*6+pixels[i+2])/10);
 }
 return edges;
}
// 在同一画幅的周边拟合统一压暗，中心留给前景。纯色、强偏色和弱匹配只交人工复核。
export function edgeMatch(a,b){
 if(!a||!b)return;
 const ratios=[];
 for(let i=0;i<a.length;i++)if(b[i]>35)ratios.push(a[i]/b[i]);
 if(ratios.length<a.length/3||Math.max(...b)-Math.min(...b)<70)return;
 const ratio=median(ratios);
 if(ratio<0.025||ratio>1.2)return;
 let matched=0,bright=0;
 for(let i=0;i<a.length;i++){
  if(Math.abs(a[i]-b[i]*ratio)<Math.max(4,14*ratio))matched++;
  if(b[i]>80&&a[i]>b[i]*0.88)bright++;
 }
 return {score:Math.round(100*matched/a.length),opacity:Math.max(0,Math.round((1-ratio)*100)),bright:Math.round(100*bright/a.length)};
}

// 通过并采用会更新当前结论。只取同一候选最近一次人工返修的正文，保留后续通过记录。
function repairNote(step,candidateId){
 const matches=r=>r?.candidateId===candidateId&&r.decision==='repair'&&r.note?.trim();
 const review=matches(step.review)?step.review:step.reviews?.findLast(matches);
 return effectiveReview(review,step.popup??true)?.note.trim()??'';
}

// 只有明确要求明显压暗、底图原件可核实、纹理和亮度都高度一致时才判断漏罩。
export function inspectMask(base,candidate,mode){
 const fit=edgeMatch(sample(candidate),sample(base));
 if(!fit)return {matched:false};
 return {...fit,matched:true,missing:mode==='dark'&&fit.score>=96&&fit.bright>=70&&fit.opacity<=3};
}

const labels={maskCoverage:'遮罩覆盖',occlusion:'底图与前景层序',foregroundIntegrity:'前景完整性'};
export const popupFields=Object.keys(labels);
export function assessPopup(step,input,bad){
 if(!['pass','repair'].includes(input.decision))bad('请核对实际审核结论。',400);
 if(popupFields.some(k=>typeof input.popupChecks?.[k]!=='boolean'))bad('执行工作流需逐项返回弹窗检查结论。',400);
 const issues=popupFields.filter(k=>!input.popupChecks[k]).map(k=>[labels[k],input.evidence[k].trim()]);
 if(step.popupScan?.missing)issues.push(['全屏暗罩','底图周边未按要求压暗，补齐全屏遮罩并保持前景明亮']);
 if(input.findings!==undefined&&!Array.isArray(input.findings))bad('请提供逐项审核记录。',400);
 for(const f of input.findings??[])if(f?.kind==='layer')issues.push([f.target,f.actual+'，应为 '+f.expected]);
 if(!issues.length)return;
 const details=issues.map(([target,actual])=>target+' · '+actual).join('；');
 const mixed=input.severe||input.findings?.some(f=>f?.kind==='whole');
 input.decision='repair';
 if(!mixed||!input.defect)input.defect='mask';
 const original=mixed&&typeof input.note==='string'?input.note.trim():'';
 input.note=(original?original.slice(0,1100)+'。':'')+'弹窗层级返修 · '+details.slice(0,original?380:1480);
 input.findings=[...(input.findings??[]),{kind:'whole',target:[...new Set(issues.map(([key])=>key))].sort().join('、').slice(0,600),
  actual:details.slice(0,600),expected:'底图在下，按设计覆盖遮罩，前景图文与操作完整清晰',basis:'source',
  impact:'弹窗遮挡关系或主体完整性错误',reason:'在本页已授权范围内纠正合成图层级，保留其他内容'}];
}

export async function popupPreview(service,project,task,bad){
 if(task.stage!=='restyle'||task.cancelled||task.execution?.pending||task.items.some(i=>i.state==='running'||i.unknown))
  bad('请先核清在途任务和未知回执，专项复审不会暂停制作。');
 const all=task.items.filter(i=>i.candidate&&!i.transfer&&!i.rework&&!i.candidate.frame);
 const raw=new Map(),images=new Map(),pages=[],references=[];
 // 风格基准常被排除在制作范围之外。只把已采用的确切整图作为可选底图。
 for(const page of project.pages){
  if(task.items.some(i=>i.pageId===page.id))continue;
  const adopted=currentImageAdoption(page,false);
  if(!adopted?.componentSource)continue;
  const {sources,originalSourceId}=sourceVersions(project,page.id);
  const ref=sources.find(s=>s.id===adopted.versionId&&s.sha256===adopted.componentSource.sha256);
  if(!ref)continue;
  const original=sources.find(s=>s.id===originalSourceId);
  try{
   images.set(page.id,sample(await readStyleImage(service,project.id,ref)));
   if(original)raw.set(page.id,sample(await readStyleImage(service,project.id,original)));
  }catch{continue;}
  references.push({pageId:page.id,name:page.name,design:{width:page.width,height:page.height},
   style:{digest:effectiveProjectStyle(project,page.id)?.digest},candidate:{id:ref.id,sha256:ref.sha256},
   candidateId:ref.id,sha256:ref.sha256,external:true,url:'/api/canvas/component-observation/image?'+
    new URLSearchParams({projectId:project.id,pageId:page.id,sourceVersionId:ref.id})});
 }
 for(const i of all){
  const ref=sourceVersions(project,i.pageId).sources.find(x=>x.id===i.source.versionId&&x.sha256===i.source.sha256);
  if(ref)try{raw.set(i.pageId,sample(await readStyleImage(service,project.id,ref)));}catch{}
  try{images.set(i.pageId,sample(await comparisonImage(service,project,task,{pageId:i.pageId,type:'candidate'})));}catch{}
 }
 for(const i of all){
  const id=i.pageId,eligible=[...all,...references].filter(x=>x!==i&&same(i,x)&&images.has(x.pageId)&&!x.editIssue&&
    !['repair','hold'].includes(x.review?.decision)&&(!x.currentWholeId||x.adopted));
  const bound=eligible.find(x=>x.pageId===i.link?.baseId&&x.candidate.id===i.base?.versionId&&x.candidate.sha256===i.base?.sha256);
  const matches=eligible.filter(x=>!x.popup&&!x.link?.kind?.includes('overlay')).map(x=>({x,...edgeMatch(raw.get(id),raw.get(x.pageId))}))
   .filter(m=>m.score>=(m.x.external?58:68)&&m.opacity>=15).sort((a,b)=>b.score-a.score);
  const auto=matches.length>1&&matches[0].score-matches[1].score<4?null:matches[0],base=bound??auto?.x;
  const prior=i.popupPlan;
  const selected=prior?eligible.find(x=>x.pageId===prior.baseId):base;
  const stale=!!prior?.base&&(selected?.candidate.id!==prior.base.versionId||selected?.candidate.sha256!==prior.base.sha256);
  const source=edgeMatch(raw.get(id),raw.get(selected?.pageId)),result=edgeMatch(images.get(id),images.get(selected?.pageId));
  const opacity=source?.score>=55&&source.opacity>=10?source.opacity:null;
  const reviewNote=repairNote(i,i.candidate.id);
  const notes=[reviewNote,i.review?.note,i.assessment?.note,i.assessment?.continuity].filter(Boolean).join(' · ');
  const overlap=/遮挡|压住|穿透|层级不对|盖住|马蹄前方/.test(notes);
  const suggested=!!(prior||i.popup||auto||/层级不对|底图遮挡/.test(reviewNote||i.review?.note)||['modal_panel','floating_reward_overlay'].includes(i.link?.kind)||/弹窗|浮层|遮罩/.test(notes));
  const warnings=[];
  if(!images.has(id)||!raw.has(id)||i.editIssue)warnings.push('原件或候选待核实');
  if(stale)
   warnings.push('原专项底图版本已变化，重新选择或按本页识别。');
  else if(!prior&&!bound)warnings.push(auto?'原图周边匹配 '+auto.score+'%，建议核对底图':'未核实对应底图');
  if(i.base?.temporary)warnings.push('制作时使用临时参考');
  if(opacity!==null&&result&&(result.opacity+15<opacity||result.bright>9))warnings.push('疑似遮罩缺失或局部穿透');
  if(overlap)warnings.push('审核记录涉及遮挡或层级，核对主体轮廓');
  const disabled=!images.has(id)||!raw.has(id)||!!i.editIssue;
  pages.push({pageId:id,name:i.name,candidateId:i.candidate.id,sha256:i.candidate.sha256,source:i.source.url,
   registered:!!prior,recommended:suggested,disabled,reviewNote,warnings,baseIds:eligible.map(x=>x.pageId),
   stale,baseId:stale?null:selected?.pageId??null,opacity:prior?.opacity??null,suggestedOpacity:opacity,
   route:prior?.route??(suggested?'layers':'skip'),note:prior?.note??'',sample:result,reviewAt:i.review?.at});
 }
 const stamp=digest([task.hash,task.ruleVersion,task.popupReviews?.length??0,pages,references]);
 return {pages,references,stamp,calls:0};
}

export async function savePopupReview(service,project,task,record,input,bad,save){
 const prior=record.popupReviews?.at(-1);
 if(input.confirmed===true&&prior&&prior.request===digest([input.stamp,input.changes]))return {saved:prior.pages.filter(p=>p.route!=='skip').length,calls:0};
 const preview=await popupPreview(service,project,task,bad);
 if(input.confirmed!==true)return preview;
 if(input.stamp!==preview.stamp||!Array.isArray(input.changes)||!input.changes.length||input.changes.length>preview.pages.length)
  bad('图版、审核或范围已变化，请重新复审。');
 const pages=[],index=new Map([...preview.pages,...preview.references].map(p=>[p.pageId,p]));
 for(const change of input.changes){
  const {pageId,route,opacity,baseId,note=''}=change??{},row=index.get(pageId);
  if(!row||row.external||row.disabled||row.stale&&change.reselected!==true||pages.some(x=>x.pageId===pageId)||!Object.hasOwn(names,route)&&route!=='skip'||
     opacity!==null&&(!Number.isInteger(opacity)||opacity<0||opacity>100)||baseId!==null&&!row.baseIds.includes(baseId)||
     typeof note!=='string'||note.length>1600||route==='whole'&&!note.trim()&&!row.reviewNote)bad('请核对页面、遮罩、底图和整图复核原因。');
  const base=index.get(baseId);
  pages.push({pageId,route,opacity,baseId,note:note.trim(),candidateId:row.candidateId,sha256:row.sha256,
   base:base&&{pageId:baseId,versionId:base.candidateId,sha256:base.sha256},warnings:row.warnings});
 }
 for(const page of pages){
  const seen=new Set();
  for(let id=page.pageId;id;){
   if(seen.has(id))bad('弹窗底图依赖成环，请调整。');
   seen.add(id);
   const current=pages.find(x=>x.pageId===id)??task.items.find(x=>x.pageId===id)?.popupPlan;
   id=current?.route==='skip'?null:current?.baseId;
  }
 }
 (record.popupReviews??=[]).push({request:digest([input.stamp,input.changes]),at:new Date().toISOString(),pages});
 await save(record);
 return {saved:pages.filter(p=>p.route!=='skip').length,calls:0};
}

export function latestPopupReview(history,pageId,candidateId){
 const matches=p=>p.pageId===pageId&&p.candidateId===candidateId;
 return history?.findLast(h=>h.pages.some(matches))?.pages.find(matches);
}
export function popupFor(history,pageId,candidate,step){
 // 新任务把制作时确认的分层意图随确切候选交给识别。人工复审优先。

 const plan=latestPopupReview(history,pageId,candidate?.id);
 if(plan)return plan.route==='skip'||plan.sha256!==candidate?.sha256?undefined:plan;
 if(!candidate||!step||candidate.id!==step.candidateId)return;
 // 已人工采用的旧图可能早于专项复审。仅随原候选交接意见，不推断底图版次或遮罩浓度。
 if(!step.popupLayers||step.popupEvidence?.candidateId!==candidate.id||step.assessment?.decision==='repair'){
  const note=repairNote(step,candidate.id);
  if(note&&step.review?.decision==='pass'&&step.review.candidateId===candidate.id&&
     (step.popup||/弹窗|遮罩|层级|穿透|浮层/.test(note)))
   return {pageId,candidateId:candidate.id,sha256:candidate.sha256,opacity:null,route:'layers',
    note:'',warnings:[],baseId:null,implicit:true};
  return;
 }
 const {background,mask,foreground}=step.popupLayers;
 const {versionId,sha256,pageId:parent}=step.base??{};
 return {pageId,candidateId:candidate.id,sha256:candidate.sha256,opacity:null,route:'layers',
  note:[background,mask,foreground].join(' · '),warnings:[],baseId:parent??null,
  base:parent?{pageId:parent,versionId,sha256}:undefined};
}
export const popupRoute=popup=>popup.route==='whole'?'check':popup.route;
export function popupCorrection(popup,step){
 const {warnings,...binding}=popup;
 const reviewNote=repairNote(step,popup.candidateId);
 const extra=popup.note.trim();
 const expected=names[popup.route]+' · 底图、独立遮罩、前景从后向前，核对遮挡与完整性。'+
  (reviewNote?'集中审核返修意见（识别、制作与还原时逐项核对）\n'+reviewNote:'')+
  (extra&&extra!==reviewNote?(reviewNote?'\n补充要求 · ':'')+extra:'');
 return {id:digest(['popup',binding]),kind:'popup',stage:'restore',target:'弹窗层级',basis:'inferred',popup,
  route:popupRoute(popup),actual:warnings.join(' · ')||'待目视核实',
  expected};
}
