export {assertEditable,editLayers,layerTarget} from '../../public/editor/layer-organization.js';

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
