// 五列文件不变时，观察框和实例信息仍可能单独修订。
export function listIdentity(list){
 const listId=list?.listId??list?.revisionId??list?.id;
 const listSha256=list?.listSha256??list?.sha256;
 return {listId,listSha256,...(list?.observationVersion!=null?{observationVersion:list.observationVersion}:{})};
}

export function observationEvidence(list){
 return {observationVersion:list.observationVersion??0,observations:list.observations??[]};
}

export function observationConflict(a,b){
 return (a?.observationVersion??0)!==(b?.observationVersion??0);
}

// 观察按组件身份取值。稳定对象键序，保留实例、重复框和文字等有序内容。
export function restorationBasis(list,inputs,useEdgeNotes=true){
 // 旧算法不读取观察里的阴影范围。只在计算编号时略去，冻结的观察原文始终保留。
 const effective=item=>useEdgeNotes?item:{...item,includes:undefined};
 const observations=new Map(list.observations?.map(item=>[item.componentId,effective(item)]));
 const ordered=list.rows.map(row=>observations.get(row.id));
 return JSON.stringify([inputs,ordered,list.ordinaryTexts??[],list.artworkTexts??[],list.seriesReview?.map(effective)??[]],
  (_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
}
