// 图版和制作任务都有审核入口。按保存版合并，时间无法区分时保留阻止采用的意见。
export function layerDecision(history,step,versionId){
 const records=[...history,...(step?.layerReviews??[]),step?.layerReview].filter(h=>h&&h.versionId===versionId);
 const manual=records.filter(h=>['pass','repair','hold'].includes(h.decision));
 return (manual.length?manual:records).reduce((chosen,item)=>{
  if(!chosen)return item;
  const delta=Date.parse(item.at)-Date.parse(chosen.at);
  if(delta)return delta>0?item:chosen;
  if(chosen.decision==='pass'&&item.decision!=='pass')return item;
  return chosen;
 },null);
}

export function layerReviewHistory(page,records=[]){
 const history=[...(page.imageVersionCanvas?.qualityReviews??[])];
 for(const record of records){
  if(!record.scope.items.some(i=>i.pageId===page.id))continue;
  const step=record.progress?.[page.id];
  if(!step)continue;
  history.push(...(step.layerReviews??[]),step.layerReview);
 }
 const unique=new Map();
 for(const item of history.filter(Boolean)){
  const key=JSON.stringify([item.versionId,item.at,item.decision,item.note]);
  // 图版保存完整的意见和实测证据，批次通常只有同一审核的摘要。
  unique.set(key,{...item,...unique.get(key)});
 }
 return [...unique.values()].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
}

export function deliveryLayerDecision(page,versionId,records){
 const decision=layerDecision(layerReviewHistory(page,records),null,versionId);
 if(decision)return {decision:decision.decision,at:decision.at};
}

// 即使原节点已另存，也只认修正记录指向的保存版。
export function comparisonOrigin(page,node){
 const origin=node?.qualityOrigin;
 if(!origin||page.deletedImageVersionNodes?.includes(origin.nodeId))return;
 const before=page.imageVersionCanvas.nodes.find(n=>n.id===origin.nodeId);
 if(!before)return;
 return {nodeId:origin.nodeId,versionId:origin.versionId,
  ...(before.versionId===origin.versionId&&before.preview?.sha256?{sha256:before.preview.sha256}:{})};
}
