export const overlaps=([al,at,ar,ab],[bl,bt,br,bb])=>al<br&&bl<ar&&at<bb&&bt<ab;

// 优先使用背景、容器和前景的语义，同类按面积从大到小排，明确层序始终作为锚点。
function depth({name,area,textIndex},frame){
 if(textIndex!==undefined)return 7;
 if(area>=frame*.94||/背景|天幕|background|backdrop/i.test(name))return 0;
 if(/角标|红点|提示标|badge/i.test(name))return 6;
 if(/底板|底牌|底座|栏$|底槽|血槽|进度槽|连线|panel|track/i.test(name))return 2;
 if(/光效|发光|圆底|光晕|glow/i.test(name))return 3;
 if(/按钮|入口|图标|导航|填充|加号|血量|节点|icon|button/i.test(name))return 5;
 return area>=frame*.12?1:4;
}

export function suggestOrder(selected,texts,source){
 const layers=[...selected.map(({row,z,referenceBBox})=>({name:row.name,componentId:row.id,z,referenceBBox})),
  ...texts.flatMap(({content,z,referenceBBox},textIndex)=>content?[{name:content,z,referenceBBox,textIndex}]:[])]
  .filter(item=>item.referenceBBox);
 for(const layer of layers){
  const [l,t,r,b]=layer.referenceBBox;
  layer.area=(r-l)*(b-t);
  layer.depth=depth(layer,source.width*source.height);
 }
 layers.sort((a,b)=>a.depth-b.depth||b.area-a.area);
 const changes=[];
 // 从前景往后为手动层序预留空间，再从背景往前排列，仅约束实际相交的观察框。
 for(let i=layers.length-1;i>=0;i--){
  const layer=layers[i];
  layer.neighbors=layers.filter(other=>other!==layer&&overlaps(layer.referenceBBox,other.referenceBBox));
  layer.ceiling=layer.z??Math.min(10000,...layer.neighbors.filter(n=>n.ceiling!==undefined).map(n=>n.ceiling-1));
 }
 for(const layer of layers){
  layer.assigned=true;
  if(layer.z!==undefined||!layer.neighbors.length)continue;
  const taken=new Set(layer.neighbors.map(n=>n.z).filter(Number.isInteger));
  const lower=Math.max(-10000,...layer.neighbors.filter(n=>n.assigned).map(n=>n.z+1));
  let z=Math.max(lower,Math.min(layer.depth,layer.ceiling));
  // 手动设置之间可能没有空整数。先保留这些设置，避开重叠层占用的值。
  while(taken.has(z)&&z<=10000)z++;
  if(z>10000){z=10000;while(taken.has(z))z--;}
  layer.z=z;
  changes.push({...(layer.componentId?{componentId:layer.componentId}:{textIndex:layer.textIndex}),from:null,to:z});
 }
 return changes;
}
