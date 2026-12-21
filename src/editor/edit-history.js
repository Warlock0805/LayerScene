// 工程是可变的 JSON 数据。只在历史快照之间共享未变化的分支，恢复前再隔离成可编辑副本。
function snapshotOf(value, previous) {
  if (value === null || typeof value !== 'object') return value;
  if (!previous || typeof previous !== 'object' || Array.isArray(value) !== Array.isArray(previous))
    return structuredClone(value);
  if (Array.isArray(value) && value.length !== previous.length)
    return value.map((item, index) => snapshotOf(item, previous[index]));
  const keys = Object.keys(value);
  if (keys.length !== Object.keys(previous).length) return structuredClone(value);
  let result = previous;
  for (const key of keys) {
    if (!Object.hasOwn(previous, key)) return structuredClone(value);
    const child = snapshotOf(value[key], previous[key]);
    if (Object.is(child, previous[key])) continue;
    if (result === previous) result = Array.isArray(previous) ? previous.slice() : { ...previous };
    result[key] = child;
  }
  return result;
}

export class EditHistory {
  constructor() { this.entries = new Map(); }
  reset(id) { this.entries.set(id, { past: [], future: [] }); }
  record(project, positionEdit) {
    if (!this.entries.has(project.id)) this.reset(project.id);
    const entry = this.entries.get(project.id);
    entry.past.push(positionEdit ? {positionEdit} : snapshotOf(project, entry.past.findLast(item => !item.positionEdit && !item.syncId)));
    if (entry.past.length > 100) entry.past.shift();
    entry.future = [];
  }
  revisionTarget(id,direction){
    return this.entries.get(id)?.[direction==='undo'?'past':'future'].at(-1)?.syncId;
  }
  recordRevision(id,syncId,direction){
    if(!this.entries.has(id))this.reset(id);
    const {past,future}=this.entries.get(id);
    if(direction==='undo')past.pop();
    else if(direction==='redo')future.pop();
    else future.length=0;
    const stack=direction==='undo'?future:past;
    stack.push({syncId});
    if(stack.length>100)stack.shift();
  }
  positionTarget(id, direction) {
    return this.entries.get(id)?.[direction === 'undo' ? 'past' : 'future'].at(-1)?.positionEdit;
  }
  // 拖动只记录该节点的手动坐标。首次拖动前的空值表示恢复自动排列。
  recordPosition(project, {pageId, nodeId, direction}) {
    const position = project.imageVersionLayouts?.[pageId]?.[nodeId]?.position;
    const edit = {pageId, nodeId, position};
    if (!direction) return this.record(project, edit);
    const {past, future} = this.entries.get(project.id);
    (direction === 'undo' ? past : future).pop();
    (direction === 'undo' ? future : past).push({positionEdit: edit});
  }
  forgetPurged(id, kind, resourceIds) {
    const entry = this.entries.get(id);
    if (!entry) return;
    const removed = new Set(resourceIds);
    for (const key of ['past','future']) entry[key] = entry[key].filter(snapshot => {
      if (snapshot.syncId) return true;
      if (snapshot.positionEdit) return kind !== 'page' || !removed.has(snapshot.positionEdit.pageId);
      if (kind === 'reference') return !snapshot.referencePlanning?.references.some(ref => removed.has(ref.id));
      if (kind === 'version') return !snapshot.versions.some(version => removed.has(version.id));
      return !snapshot.pages.some(page => removed.has(page.id)) &&
        !snapshot.deletedPages?.some(record => removed.has(record.page.id));
    });
  }
  target(project, direction) {
    const snapshot = this.entries.get(project.id)?.[direction === 'undo' ? 'past' : 'future'].at(-1);
    if (!snapshot || !project.imageImport?.batches?.length) return snapshot;

    // 批次成功写入独立于编辑。只补入快照尚未登记的界面，已有编辑和软删除仍按历史恢复。
    const imported = new Set();
    for (const batch of project.imageImport.batches) {
      for (const item of batch.items) if (item.status === 'imported') imported.add(item.pageId);
    }
    for (const page of snapshot.pages) imported.delete(page.id);
    for (const {page} of snapshot.deletedPages ?? []) imported.delete(page.id);
    const pages = project.pages.filter(page => imported.has(page.id));
    if (!pages.length) return snapshot;

    const layers = pages.flatMap(page => page.instances);
    const withAssets = (key, id) => {
      const missing = new Set(layers.map(layer => layer[id]));
      for (const asset of snapshot[key]) missing.delete(asset.id);
      return snapshot[key].concat(structuredClone(project[key].filter(asset => missing.has(asset.id))));
    };
    return {
      ...snapshot,
      pages: snapshot.pages.concat(structuredClone(pages)),
      versions: withAssets('versions', 'versionId'),
      components: withAssets('components', 'componentId'),
    };
  }
  restore(project, direction, ErrorType, target = this.target(project, direction)) {
    const entry = this.entries.get(project.id), from = direction === 'undo' ? 'past' : 'future', to = direction === 'undo' ? 'future' : 'past';
    if (!entry?.[from].length) throw new ErrorType(direction === 'undo' ? '没有可撤销的操作' : '没有可恢复的操作');
    entry[to].push(snapshotOf(project, entry[from].at(-1)));
    entry[from].pop();
    return { ...structuredClone(target), revision: project.revision + 1 };
  }
}
