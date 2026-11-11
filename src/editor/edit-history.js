export class EditHistory {
  constructor() { this.entries = new Map(); }
  reset(id) { this.entries.set(id, { past: [], future: [] }); }
  record(project) {
    if (!this.entries.has(project.id)) this.reset(project.id);
    const entry = this.entries.get(project.id);
    const snapshot = structuredClone(project), previousFuture = entry.future;
    entry.past.push(snapshot);
    const oldest = entry.past.length > 100 ? entry.past.shift() : null;
    entry.future = [];
    return () => {
      const index = entry.past.indexOf(snapshot);
      if (index < 0) return;
      const last = index === entry.past.length - 1;
      entry.past.splice(index, 1);
      if (last) {
        if (oldest) entry.past.unshift(oldest);
        entry.future = previousFuture;
      }
    };
  }
  restore(project, direction, ErrorType) {
    const entry = this.entries.get(project.id), from = direction === 'undo' ? 'past' : 'future', to = direction === 'undo' ? 'future' : 'past';
    if (!entry?.[from].length) throw new ErrorType(direction === 'undo' ? '没有可撤销的操作' : '没有可恢复的操作');
    entry[to].push(structuredClone(project));
    return { ...entry[from].pop(), revision: project.revision + 1 };
  }
}
