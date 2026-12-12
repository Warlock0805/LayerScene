export class EditHistory {
  constructor() { this.entries = new Map(); }
  reset(id) { this.entries.set(id, { past: [], future: [] }); }
  record(project) {
    if (!this.entries.has(project.id)) this.reset(project.id);
    const entry = this.entries.get(project.id);
    entry.past.push(structuredClone(project));
    if (entry.past.length > 100) entry.past.shift();
    entry.future = [];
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
    entry[to].push(structuredClone(project));
    entry[from].pop();
    return { ...target, revision: project.revision + 1 };
  }
}
