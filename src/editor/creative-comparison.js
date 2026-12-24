import {popupFor,popupCorrection,edgeMatch,perimeter} from './creative-popup.js';
import {adoptedEdit} from './creative-adopted-edit.js';
import {readSource} from './canvas-sources.js';
import {digest} from './reference-planning.js';
import {samplePng} from './png.js';
import {readStyleImage} from './saved-styles.js';
import {sourceVersions} from './canvas-component-observation.js';
import {currentImageAdoption} from './page-state.js';
import {frameIssue} from './creative-frame.js';

const family=name=>name.replace(/^\d+-/,'').replace(/\d+$/,'').split('-')[0].replace(/战斗(胜利|失败|开始)/,'战斗');
const kind=name=>/引导/.test(name)?'guide_overlay':/获得|胜利|失败|成功|提升/.test(name)?'floating_reward_overlay':
 /弹窗|预览|不足|设置|介绍|tips|-详情|解锁|已领取/i.test(name)?'modal_panel':'same_family_variant';

// 只用本地缩略采样提出建议。将半透明遮罩下的明暗变化与结构差异分开。
function similarity(a,b){
 let sum=0,offset=0;
 for(let i=0;i<a.length;i+=4)offset+=a[i]+a[i+1]+a[i+2]-b[i]-b[i+1]-b[i+2];
 offset/=a.length*0.75;
 for(let i=0;i<a.length;i+=4)for(let j=i;j<i+3;j++)sum+=Math.abs(a[j]-b[j]-offset);
 return 1-sum/(a.length*0.75*255);
}
function structured(pixels){
 const bins=new Set();
 for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>127)bins.add(Math.floor((pixels[i]+pixels[i+1]+pixels[i+2])/48));
 return bins.size>=5;
}
// 浮层会按相同比例压暗底图。估计透光率后，用仍然匹配的像素占比选择下层状态。
function veilMatch(pixels,base){
 const ratios=[];
 for(let i=0;i<base.length;i+=4){
  const sum=base[i]+base[i+1]+base[i+2];
  if(sum>=195&&base[i+3]>127&&pixels[i+3]>127)ratios.push((pixels[i]+pixels[i+1]+pixels[i+2])/sum);
 }
 if(ratios.length<base.length/16)return 0;
 const scale=ratios.sort((a,b)=>a-b)[Math.floor(ratios.length*0.4)];
 if(scale<0.08||scale>0.78)return 0;
 let matches=0;
 for(let i=0;i<base.length;i+=4){
  if(base[i+3]<128||pixels[i+3]<128)continue;
  const error=Math.abs(pixels[i]-base[i]*scale)+Math.abs(pixels[i+1]-base[i+1]*scale)+Math.abs(pixels[i+2]-base[i+2]*scale);
  if(error<=9)matches++;
 }
 const fraction=matches*4/base.length;
 return fraction>=0.54?fraction:0;
}
export async function suggestions(service,project,pages,cache){
 const result={},seen=[];
 for(const p of pages.filter(i=>i.style&&i.source).sort((a,b)=>a.name.length-b.name.length||a.name.localeCompare(b.name,'zh',{numeric:true}))){
  const source=sourceVersions(project,p.pageId).sources.find(s=>s.id===p.source.versionId&&s.sha256===p.source.sha256);
  if(!source)continue;
  let pixels=cache.get(source.sha256);
  if(!pixels){
   try{pixels=samplePng(await readStyleImage(service,project.id,source),48,48);}catch{continue;}
   if(cache.size>=500)cache.delete(cache.keys().next().value);
   cache.set(source.sha256,pixels);
  }
  let best;
  for(const {page,thumb} of seen){
   if(page.style.digest!==p.style.digest||page.design.width!==p.design.width||page.design.height!==p.design.height)continue;
   const related=family(page.name)===family(p.name);
   // 不同业务的浮层常只有遮罩色相近，不能据此将结果页当作另一业务的底图。
   if(!related&&result[page.pageId]?.masked)continue;
   const score=similarity(pixels,thumb);
   // 跨名称只提示高相似且有明显结构的画面，纯底色不能证明共用界面。
   const overlay=related&&structured(thumb)?veilMatch(pixels,thumb):0;
   if(related?!overlay&&score<0.76:score<0.92||!structured(pixels)||!structured(thumb))continue;
   const direct=p.name.startsWith(page.name+'-');
   if(related&&!direct&&/战斗(胜利|失败)/.test(page.name))continue;
   if(related&&!direct&&kind(page.name)!=='same_family_variant'&&kind(page.name)!==kind(p.name))continue;
   // 图像和题材已匹配时，连续编号的状态优先沿用最近一张，而非反复回到初始状态。
   const suffix=p.name.match(/^(.*?)(\d+)$/);
   const previous=related&&suffix&&page.name===suffix[1]+(Number(suffix[2])-1);
   const rank=overlay?1.3+overlay:score+(direct?0.2:0)+(previous?0.03:result[page.pageId]?-0.09:0);
   if(!best||rank>best.rank)best={rank,score:overlay||score,page,overlay};
  }
  if(best)result[p.pageId]={baseId:best.page.pageId,kind:kind(p.name)!=='same_family_variant'?kind(p.name):best.overlay?'floating_reward_overlay':
   family(best.page.name)!==family(p.name)?'shared_frame_page':'same_family_variant',score:Math.round(best.score*100),
   masked:!!best.overlay,
   delta:best.overlay?'对照「'+best.page.name+'」核对浮层类型、遮罩下的数字与状态，沿用已验收底图，仅修改差异区、遮罩和前景。':'对照「'+best.page.name+'」与「'+p.name+'」，仅重绘变化的内容、状态和遮罩。'};
  seen.push({page:p,thumb:pixels,edges:perimeter(pixels)});
 }
 // 名称长度不代表层级。保留已有同族关系，只为独立页补充高置信的跨名称暗罩建议。
 for(const {page,edges,thumb} of seen){
  if(result[page.pageId])continue;
  const matches=[];
  for(const other of seen){
   const base=other.page;
   if(page===base||base.style.digest!==page.style.digest||base.design.width!==page.design.width||
     base.design.height!==page.design.height||family(page.name)===family(base.name)||result[base.pageId]?.masked)continue;
   const fit=edgeMatch(edges,other.edges);
   if(!fit||fit.opacity<22||fit.score<85||!structured(other.thumb)||veilMatch(thumb,other.thumb)<.55)continue;
   let id=base.pageId;
   while(result[id]&&id!==page.pageId)id=result[id].baseId;
   if(id!==page.pageId)matches.push({base,score:fit.score});
  }
  matches.sort((a,b)=>b.score-a.score);
  if(matches.length&&(!matches[1]||matches[0].score-matches[1].score>=4)){
   const {base,score}=matches[0];
   result[page.pageId]={baseId:base.pageId,score,kind:'modal_panel',masked:true,
    delta:'跨名称遮罩匹配，核对「'+base.name+'」的状态，保留底图，新增遮罩与前景。'};
  }
 }
 return result;
}

function candidate(project,item){
 if(!item.requestId)return;
 return project.visualDrafts?.candidates?.findLast(c=>c.pageId===item.pageId&&c.skill?.requestId===item.requestId&&
  (!item.candidateId||c.id===item.candidateId)&&(!item.callId||c.skill.callId===item.callId));
}
export function compare(project,task){
 for(const item of task.items){
  const c=candidate(project,item);
  if(!c)continue;
  const {id,width,height,sha256,skillStatus,reason}=c;
  item.candidateId=id;
  item.candidate={id,width,height,sha256,skillStatus,reason,frame:frameIssue(item.design,c)};
  item.defect??=item.candidate.frame?'frame':skillStatus==='needs_repair'?'other':undefined;
  item.currentWholeId=currentImageAdoption(project.pages.find(p=>p.id===item.pageId)??{},false)?.versionId??null;
  item.adopted=item.currentWholeId===id;
 }
 return task;
}
export async function reviewView(service,project,task,onlyPage){
 compare(project,task);
 if(task.stage!=='restyle'||task.cancelled)return task;
 for(const row of task.items){
  if(onlyPage&&onlyPage!==row.pageId||!row.candidate||row.adopted||!row.currentWholeId||row.transfer||row.rework||
    row.unknown||row.state==='running'||row.needsReview||row.dependency||row.baseIssue||row.candidate.frame||
    ['repair','hold'].includes(row.review?.decision))continue;
  const eligible=row.candidate.skillStatus==='accepted'||row.candidate.skillStatus==='needs_repair'&&
   ['layers','component'].includes(row.followUp?.route)&&!row.assessment?.severe;
  if(!eligible)continue;
  let edit;
  try{edit=await adoptedEdit(service,project,row,candidate(project,row));}
  catch{row.editIssue='修改版原件、画幅或采用证据无法核实，请检查图版。';continue;}
  if(!edit)continue;
  row.editedFrom=row.candidate;
  row.candidate={id:edit.id,sha256:edit.sha256,width:edit.width,height:edit.height};
  row.adopted=true;
  row.displayState='approved';
  delete row.drift;
 }
 for(const row of task.items){
  const popup=popupFor(task.popupReviews,row.pageId,row.candidate,row);
  if(!popup)continue;
  row.popupPlan=popup;
  const correction=popupCorrection(popup,row);
  const items=row.followUp?.route==='whole'?[]:row.followUp?.items??[];
  row.followUp={...row.followUp,route:correction.route,items:[...items,correction]};
 }
 return task;
}

// 对比两张已重排的完整成图。源图坐标只交给原工作流，不能套到横屏上排除差异。
export function driftReport(base,image,referenceSha256){
 const w=72,h=48,a=samplePng(base,w,h),b=samplePng(image,w,h);
 const zones=[];
 for(let row=0;row<3;row++)for(let col=0;col<3;col++){
  let count=0;
  for(let y=row*16;y<(row+1)*16;y++)for(let x=col*24;x<(col+1)*24;x++){
   const k=(y*w+x)*4;
   if(Math.abs(a[k]-b[k])+Math.abs(a[k+1]-b[k+1])+Math.abs(a[k+2]-b[k+2])>120)count++;
  }
  zones.push({zone:['上','中','下'][row]+['左','中','右'][col],percent:Math.round(count*100/384)});
 }
 const warnings=zones.filter(z=>z.percent>=35).map(z=>z.zone+' '+z.percent+'%');
 return {referenceSha256,zones,warnings,message:warnings.length?'差异较大，核对共享区与允许变化 · '+warnings.join('、'):'九区抽样未发现大范围变化，仍需目视核对共享区。'};
}

export async function comparisonImage(service,project,task,{pageId,type}){
 const item=task.items.find(p=>p.pageId===pageId);
 if(type==='raw'&&item?.correction){
  const ref=candidate(project,item);
  if(ref?.skill?.correction?.original.sha256!==item.correction.original.sha256)throw service.editError('原回执摘要不符。',409);
  const bytes=await readSource(service,item.correction.originalPath,25*1024*1024,service.directory(project.id));
  if(digest(bytes)!==item.correction.original.sha256)throw service.editError('原回执字节已变化。',409);
  return bytes;
 }
 if(type==='base'&&item){
  const base=task.items.find(i=>i.pageId===(item.link?.baseId??item.suggestedBase?.baseId));
  const anchor=task.anchors?.[item.link?.baseId];
  const exact=item.base??base?.adoptedBase;
  const ref=exact?project.visualDrafts?.candidates?.find(c=>c.id===exact.versionId&&c.sha256===exact.sha256&&c.pageId===item.link?.baseId):
   anchor?project.visualDrafts?.candidates?.find(c=>c.id===anchor.resultVersionId&&c.sha256===anchor.sourceSha256&&c.pageId===anchor.pageId):base&&candidate(project,base);
  if(!ref||item.base&&(item.base.sha256!==ref.sha256||item.base.versionId!==ref.id))throw service.editError('对照底图版本不可用。',409);
  return readStyleImage(service,project.id,ref);
 }
 const ref=type==='style'?item?.style?.references.find(r=>r.id===item.style.previewReferenceId):
  type==='candidate'&&item?(item.editedFrom?project.visualDrafts.candidates.find(c=>c.pageId===item.pageId&&
   c.id===item.candidate.id&&c.sha256===item.candidate.sha256):candidate(project,item)):null;
 if(!ref)throw service.editError('此批次没有对应的对照图。',404);
 return readStyleImage(service,project.id,ref);
}
