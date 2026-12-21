export const creativeStages={restyle:'批量换风格',observe:'批量识别组件',assemble:'一键制作并还原',produce:'批量制作组件',restore:'批量生成分层还原稿',adapt:'批量检查屏幕适配',full:'完整流程连续制作'};
export function creativeSkip(page,stage,explicit=false){
 if(!page.source&&stage!=='adapt')return '缺少可用原图';
 if(page.active)return '已有任务在处理，请先接续';
 if(!explicit){
  if(page.baseline)return '风格基准界面';
  if(page.confirmed)return '屏幕适配已确认';
  if(stage!=='adapt'&&(page.layered||page.manual))return '保护已有分层与手调';
  if(['restyle','full'].includes(stage)&&page.styled)return '保护已有图版';
  if(stage==='observe'&&page.list)return '已有组件清单';
  if(stage==='produce'&&page.complete)return '组件已完成';
 }
 if(['restyle','full'].includes(stage)&&!page.style)return '请先应用工程风格';
 if(['assemble','produce','restore'].includes(stage)&&!page.list)return '请先识别组件';
 if(stage==='restore'&&!page.complete)return '组件尚未齐备';
 if(stage==='adapt'&&!page.layered)return '缺少分层稿';
 return '';
}
export function reviewedWhole(row){
 const {candidate,review}=row;
 return !!(candidate&&row.adopted&&!row.dependency&&!row.transfer&&!row.rework&&!row.unknown&&!row.needsReview&&
  !candidate.frame&&(row.editedFrom&&row.currentWholeId===candidate.id&&row.editedFrom.id===row.candidateId||
   review?.verified&&review.decision==='pass'&&review.candidateId===candidate.id&&
  (candidate.skillStatus==='accepted'||candidate.skillStatus==='needs_repair'&&(review.stageAccepted||review.foregroundOnly))));
}
export function creativeBudget(page,stage,limit){
 if(stage==='restyle')return limit??5;
 if(stage==='full')return 1+limit;
 if(stage==='assemble')return page.list.maximum;
 if(stage==='produce')return Math.min(limit,page.list.maximum);
 return 0;
}

// 返工范围按当前确认的依赖计算。外部底图只提供已验收的依据。
export function revisionRangeFor(pageId,mode,links,anchors={}){
 const ids=new Set([pageId]);
 if(mode==='single')return ids;
 let size;
 do{
  size=ids.size;
  for(const [key,{baseId}] of Object.entries(links)){
   if(ids.has(baseId)&&!anchors[key])ids.add(key);
   if(mode==='family'&&ids.has(key)&&!anchors[baseId])ids.add(baseId);
  }
 }while(size!==ids.size);
 return ids;
}

// 系列差异清单的原始行和文件摘要保持不变，仅在核对实例和装配时展开共用项。
export function assemblyList(list){
 const shared=list?.seriesReview?.filter(v=>v.kind==='shared'&&v.definition&&v.source?.sourceSha256);
 if(!shared?.length)return list;
 return {...list,rows:[...list.rows,...shared.map(v=>v.definition)],observations:[...list.observations,...shared],
  seriesLinks:shared.map(({source,componentId})=>({...source,observationRequestId:source.requestId,sourceId:source.componentId,componentId,sha256:source.listSha256}))};
}

// 只使用逐框声明和明确绑定。固有银灰材质、命名和交互均不能代替置灰依据。
export function productionMembers(list){
 if(!list.seriesLinks)list=assemblyList(list);
 const version=list.observationVersion??0,plan=list.componentPlan;
 const links=plan?.version===version&&plan.listSha256===list.listSha256?plan.links:[];
 const members=list.rows.map(row=>{
  const id=row.id,observed=list.observations.find(o=>o.componentId===id);
  const details=observed?.instanceDetails??[];
  const instances=1+(observed?.repeatBoxes?.length??0);
  const gray=details.filter(d=>d.presentation?.grayscale>0).length;
  const inherited=list.inheritance?.items.find(i=>i.key===row.englishName);
  const reuse=list.seriesLinks?.some(l=>l.componentId===id)||links.some(l=>l.componentId===id)||list.sharedAssets?.some(a=>
   a.targetRevision===list.id&&a.observationVersion===version&&a.componentId===id)||
   (['reuse','layout'].includes(inherited?.action)&&!!inherited.asset);
  const reason=reuse?'已关联共用组件，请同步原件。外观有变化时请先修订对应组件。':
   gray===instances?'仅见程序置灰，请回到组件观察合并同款位置，用正常参考作首框或绑定已审核的正常版本。':
   details.some(d=>d.presentationReview)?'原实例位置待核对，请回到组件观察确认状态。':null;
  const palette=observed?.palette;
  const bound=list.localPalette?.items.find(item=>item.id===id);
  if(bound&&!reuse){
   const current=list.localPalette.observationVersion===version&&
    JSON.stringify(bound.protect??[])===JSON.stringify(palette?.protect??[])&&
    list.localPalette.listSha256===list.listSha256&&bound.group===palette?.group&&bound.target===palette.target&&
    !palette.structureChanged&&!palette.materialChanged&&!observed.question;
   const ready=current&&bound.status==='ready';
   return {...bound,instances,gray,action:ready?bound.action:'review',
    reason:id+' '+(ready?(bound.action==='reuse'?'复用合格母版':'本机改色 '+bound.target)+'，新增调用 0 次。':bound.reason??'请重新核对配色来源。')};
  }
  if(palette&&!palette.structureChanged&&!palette.materialChanged){
   const candidate=normalReference(observed,id);
   const issue=observed.question||(!candidate?'没有可核对的正常配色。':reason);
   return {id,instances,gray,...palette,outputType:row.outputType,reference:candidate,
    action:reuse?'reuse':issue?'review':'generate',reason:issue?id+' '+issue:null};
  }
  return {id,instances,gray,action:reuse?'reuse':reason?'review':'generate',reason:reason?id+' '+reason:null};
 });
 const groups=new Map();
 for(const member of members){
  if(!member.group||member.action!=='generate')continue;
  const key=JSON.stringify([member.group,member.outputType]);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(member);
 }
 for(const group of groups.values()){
  if(group.length<2)continue;
  const [base,...rest]=group.sort((a,b)=>compareReference(a.reference,b.reference));
  base.baseId=base.id;
  for(const member of rest){
   member.baseId=base.id;
   member.action='recolor';
   member.reason=member.id+' 依赖 '+base.id+' 本机改色 '+member.target+'，新增调用 0 次。';
  }
 }
 return members;
}

export function normalReference(observed,id){
 const boxes=[observed.referenceBBox,...(observed.repeatBoxes??[])];
 return boxes.flatMap(([x,y,r,b],index)=>{
  const d=observed.instanceDetails?.[index]??{};
  if(d.presentation?.grayscale||d.presentationReview||d.occlusion===1||d.completeness===0)return [];
  return [{index,occlusion:d.occlusion??0,completeness:d.completeness??1,area:(r-x)*(b-y),
   key:d.placementId??id+'/'+index}];
 }).sort(compareReference)[0];
}
function compareReference(a,b){
 return a.occlusion-b.occlusion||b.completeness-a.completeness||b.area-a.area||(a.key<b.key?-1:a.key>b.key?1:0);
}
