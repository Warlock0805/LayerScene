export function layerTarget(page, id, ErrorType) {
  const layer = page.instances.find(n => n.id === id);
  const group = page.groups?.find(n => n.id === id);
  if (!layer && !group) throw new ErrorType('未找到选中的图层或组', 404);
  const members = group ? page.instances.filter(n => n.groupId === id) : [layer];
  return { layer, group, members };
}

export function assertEditable(page, members, ErrorType) {
  if (members.some(n => n.locked || page.groups?.some(g => g.id === n.groupId && g.locked))) throw new ErrorType('图层已锁定，请先解锁');
}

export function validateLayerOrganization(page, ErrorType) {
  if (page.groups !== undefined && !Array.isArray(page.groups)) throw new ErrorType('分组数据无效');
  const groups=page.groups || [], ids=new Set(page.instances.map(n=>n.id));
  for(const group of groups) {
    if(!group || typeof group.id!=='string' || ids.has(group.id) || typeof group.name!=='string' || !group.name.trim()) throw new ErrorType('分组标识或名称无效');
    ids.add(group.id);
    const indices=page.instances.map((n,i)=>n.groupId===group.id?i:-1).filter(i=>i>=0);
    if(indices.length<2 || indices.at(-1)-indices[0]+1!==indices.length) throw new ErrorType('分组成员缺失或层级不连续');
  }
  for(const item of [...page.instances,...groups]) {
    for(const key of ['visible','locked'])if(key in item && typeof item[key]!=='boolean')throw new ErrorType('图层显隐或锁定状态无效');
    if(item.groupId!==undefined&&!groups.some(g=>g.id===item.groupId))throw new ErrorType('图层分组引用无效');
  }
}

export function changedLayerIds(before, after) {
  const describe=page=>new Map(page.instances.map((layer,index)=>[layer.id,JSON.stringify([layer,index,page.groups?.find(g=>g.id===layer.groupId)])]));
  const oldState=describe(before),newState=describe(after);
  return [...new Set([...oldState.keys(),...newState.keys()])].filter(id=>oldState.get(id)!==newState.get(id));
}

export function editLayers(page, command, ErrorType, newId) {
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
  if (command.action === 'delete') {
    const removed = new Set(members.map(layer=>layer.id));
    page.instances = page.instances.filter(layer=>!removed.has(layer.id));
    if(page.groups)page.groups=page.groups.filter(group=>{
      const remaining=page.instances.filter(layer=>layer.groupId===group.id);
      if(remaining.length>=2)return true;
      for(const layer of remaining)delete layer.groupId;
      return false;
    });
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
  const units = [];
  for (const layer of page.instances) {
    const id = layer.groupId || layer.id;
    let unit = units.find(n => n.id === id);
    if (!unit) { unit = { id, layers: [] }; units.push(unit); }
    unit.layers.push(layer);
  }
  const index = units.findIndex(n => n.id === unitId), next = index + (command.action === 'raise' ? 1 : -1);
  if (next < 0 || next >= units.length) throw new ErrorType(command.action === 'raise' ? '图层已在最上方' : '图层已在最下方');
  assertEditable(page, units[index].layers, ErrorType);
  [units[index], units[next]] = [units[next], units[index]];
  page.instances = units.flatMap(n => n.layers);
}
