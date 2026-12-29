// 裁切与满框是实例局部坐标。缩放只换算这两项，原图实测框和归一化锚框保持不变。
export function resizedLayerGeometry(layer,width,height){
 if(!layer||width===layer.width&&height===layer.height||!(layer.width>0&&layer.height>0&&width>0&&height>0))return {};
 const sx=width/layer.width,sy=height/layer.height;
 const scale=box=>({...box,x:box.x*sx,y:box.y*sy,width:box.width*sx,height:box.height*sy});
 const changes={};
 if(layer.clip)changes.clip=scale(layer.clip);
 if(layer.progress?.fullFrame)changes.progress={...layer.progress,fullFrame:scale(layer.progress.fullFrame)};
 return changes;
}

export function layerIsLocked(page,layer){
 return layer.locked===true||page.groups?.some(group=>group.id===layer.groupId&&group.locked===true)===true;
}

export function layerTarget(page, id, ErrorType) {
  const layer = page.instances.find(n => n.id === id);
  const group = page.groups?.find(n => n.id === id);
  if (!layer && !group) throw new ErrorType('未找到选中的图层或组', 404);
  const members = group ? page.instances.filter(n => n.groupId === id) : [layer];
  return { layer, group, members };
}

export function assertEditable(page, members, ErrorType) {
  if (members.some(n => layerIsLocked(page,n))) throw new ErrorType('图层已锁定，请先解锁');
}

export function editLayers(page, command, ErrorType, newId, {preserveState=false}={}) {
  if (!command || !Array.isArray(command.ids) || !command.ids.length || new Set(command.ids).size !== command.ids.length) throw new ErrorType('请选择有效图层');
  const targets = command.ids.map(id => layerTarget(page, id, ErrorType));
  const members = [...new Set(targets.flatMap(t => t.members))];
  if (command.action === 'visibility' || command.action === 'lock') {
    const key = command.action === 'visibility' ? 'visible' : 'locked';
    if (typeof command[key] !== 'boolean') throw new ErrorType('图层状态无效');
    for (const t of targets) (t.group || t.layer)[key] = command[key];
    return;
  }
  assertEditable(page, members, ErrorType);
  if (command.action === 'move') {
    const {dx,dy}=command;
    if (!Number.isFinite(dx)||!Number.isFinite(dy)||(!dx&&!dy)
      ||members.some(layer=>Math.abs(layer.x+dx)>100000||Math.abs(layer.y+dy)>100000))
      throw new ErrorType('图层位移无效或超出有效范围');
    for (const layer of members) { layer.x+=dx; layer.y+=dy; }
    return;
  }
  if (command.action === 'delete') {
    const removed = new Set(members.map(layer=>layer.id));
    page.instances = page.instances.filter(layer=>!removed.has(layer.id));
    removeDegenerateGroups(page,{preserveState});
    return;
  }
  if (command.action === 'group') {
    if (targets.length < 2 || targets.some(t => t.group || t.layer.groupId)) throw new ErrorType('请选择至少两个未编组图层');
    const group = { id: newId(), name: '图层组' };
    page.groups ??= [];
    page.groups.push(group);
    // Members form one stacking unit at the highest selected position.
    const top = Math.max(...members.map(n => page.instances.indexOf(n)));
    const before = page.instances.slice(0, top + 1).filter(n => !members.includes(n));
    const after = page.instances.slice(top + 1).filter(n => !members.includes(n));
    const ordered = page.instances.filter(n => members.includes(n));
    for (const layer of ordered) layer.groupId = group.id;
    page.instances = [...before, ...ordered, ...after];
    return;
  }
  if (command.action === 'ungroup') {
    if (targets.length !== 1 || !targets[0].group) throw new ErrorType('请选择一个图层组');
    for (const layer of members) delete layer.groupId;
    page.groups = page.groups.filter(g => g.id !== targets[0].group.id);
    return;
  }
  if (!['raise', 'lower'].includes(command.action) || targets.length !== 1) throw new ErrorType('图层操作无效');
  const target = targets[0], unitId = target.group?.id || target.layer.groupId || target.layer.id;
  const units = layerStackUnits(page.instances);
  const index = units.findIndex(n => n.id === unitId), next = index + (command.action === 'raise' ? 1 : -1);
  if (next < 0 || next >= units.length) throw new ErrorType(command.action === 'raise' ? '图层已在最上方' : '图层已在最下方');
  assertEditable(page, units[index].layers, ErrorType);
  [units[index], units[next]] = [units[next], units[index]];
  page.instances = units.flatMap(n => n.layers);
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
