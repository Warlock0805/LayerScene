export function layerIsLocked(page,layer){
 return layer.locked===true||page.groups?.some(group=>group.id===layer.groupId&&group.locked===true)===true;
}

export function layerStackUnits(instances){
 const units=new Map();
 for(const layer of instances){
  const id=layer.groupId??layer.id;
  if(!units.has(id))units.set(id,{id,layers:[]});
  units.get(id).layers.push(layer);
 }
 return [...units.values()];
}

export function removeDegenerateGroups(page,{preserveState=false}={}){
 const members=new Map();
 for(const layer of page.instances){
  if(layer.groupId===undefined)continue;
  if(!members.has(layer.groupId))members.set(layer.groupId,[]);
  members.get(layer.groupId).push(layer);
 }
 if(page.groups)page.groups=page.groups.filter(group=>{
  const remaining=members.get(group.id)??[];
  if(remaining.length>=2)return true;
  for(const layer of remaining){
   delete layer.groupId;
   if(preserveState&&group.locked===true)layer.locked=true;
   if(preserveState&&group.visible===false)layer.visible=false;
  }
  return false;
 });
}
