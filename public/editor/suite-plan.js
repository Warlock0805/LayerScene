export function initSuitePlan({ root, getProject, getPage, acceptProject, api, onBack, onDialogue }) {
  const el = (tag, content, id) => { const n = document.createElement(tag); if (content) n.textContent = content; if (id) n.id = id; return n; };
  const field = (label, input) => { const n = el('label', label); n.append(input); return n; };
  const button = (label, id, action) => { const n = el('button', label, id); n.type = 'button'; n.onclick = () => guard(action); return n; };
  const back = el('button', '返回画布', 'suite-back'); back.type = 'button'; back.onclick = onBack;
  const styleLabel = el('p', '', 'suite-style'), sourceCards = el('div', '', 'suite-source-cards'); sourceCards.className = 'suite-cards';
  const mode = el('select', '', 'suite-mode');
  for (const [value, label] of [['page-list', '我已整理页面列表'], ['game-description', '根据游戏说明建议页面']]) { const o = el('option', label); o.value = value; mode.append(o); }
  const description = el('textarea', '', 'suite-description'); description.rows = 4; description.maxLength = 10000;
  const pageNames = el('textarea', '', 'suite-pages'); pageNames.rows = 6;
  const width = el('input', '', 'suite-width'), height = el('input', '', 'suite-height');
  for (const n of [width, height]) { n.type = 'number'; n.min = 1; n.max = 8192; }
  const requirements = el('textarea', '', 'suite-instructions'); requirements.rows = 4; requirements.maxLength = 10000;
  const status = el('p', '', 'suite-status'), notice = el('p', '', 'suite-notice'); notice.setAttribute('role', 'status');
  const save = button('保存页面草案', 'suite-save-scope', saveScope), propose = button('根据说明提出页面草案', 'suite-propose-pages', () => submit('pages'));
  const confirm = button('确认本次页面范围', 'suite-confirm-scope', confirmScope), plan = button('规划逐页组件 · 0次图片调用', 'suite-plan-components', () => submit('components'));
  const dialoguePages = button('在工程对话提出页面草案', 'suite-dialogue-pages', () => startDialogue('pages'));
  const dialogueComponents = button('在工程对话规划逐页组件', 'suite-dialogue-components', () => startDialogue('components'));
  const replan = button('按当前要求提出规划修订 · 0次图片调用', 'suite-replan', () => submit('components', true));
  const cards = el('div', '', 'suite-cards'), results = el('div', '', 'suite-results'), downloads = el('div', '', 'suite-downloads'), stateSuggestions = el('div', '', 'suite-state-suggestions');
  const dependencies = el('section', '', 'suite-dependencies');
  const advanced = el('details'), revision = el('textarea', '', 'suite-revision'); revision.rows = 18;
  const saveRevision = button('保存清单修订', 'suite-save-revision', revise), evidence = el('pre', '', 'suite-evidence'), technical = el('details');
  advanced.append(el('summary', '高级：五列清单与共用映射修订'), el('p', '逐页图片清单保持五列；普通文字、复用依据、待明确问题和状态建议分别保存。'), results, field('修订当前清单、映射与建议', revision), saveRevision);
  technical.append(el('summary', '查看冻结版本与请求证据'), evidence);
  root.append(el('h2', '规划整套 UI'), back, styleLabel, el('p', '先明确页面范围，再规划组件和跨页共用关系。图片制作需另行确认清单、路线与预算。'), sourceCards,
    field('页面范围来源', mode), field('游戏说明', description), field('页面列表（每行一个名称；可写「名称 | 宽×高 | 内容说明」）', pageNames), field('默认宽度', width), field('默认高度', height),
    save, dialoguePages, propose, button('载入已保存页面草案', 'suite-load-scope', () => { hydrateScope(); saveLocal(); }), confirm, field('组件规划要求（可选）', requirements), dialogueComponents, plan,
    replan, button('查看原请求状态', 'suite-refresh', refresh), status, notice, cards, dependencies, el('h3', '额外状态建议'), stateSuggestions, downloads, advanced, technical);
  let session = 0, busy = null, projectId, anchorPageId, styleId, formal, state, timer, editingBaseDigest = null, scopeDirty = false, revisionDirty = false, revisionDigest = null, operation, requestRevision, revisionOperation;
  const base = () => `/api/projects/${projectId}`, localKey = () => `layerscene-suite-draft:${projectId}:${styleId}`;
  const own = key => key === session && !root.hidden && getProject()?.id === projectId && getPage()?.id === anchorPageId;
  const values = () => ({ mode: mode.value, description: description.value, pages: pageNames.value, width: width.value, height: height.value });
  function saveLocal() {
    if (!projectId || !styleId) return;
    localStorage.setItem(localKey(), JSON.stringify({ ...values(), requirements: requirements.value, scopeDirty, editingBaseDigest, revision: revision.value, revisionDirty, revisionDigest, operation, requestRevision, revisionOperation }));
  }
  for (const n of [mode, description, pageNames, width, height]) { n.oninput = n.onchange = () => { scopeDirty = true; saveLocal(); renderStatus(); }; }
  requirements.oninput = () => saveLocal(); revision.oninput = () => { revisionDirty = true; saveLocal(); };
  async function guard(action) {
    if (busy === session) return;
    const key = session; busy = key; updateButtons();
    try { await action(); } catch (error) { if (own(key)) notice.textContent = `${error.message}。已保存的有效规划和当前输入保留。`; }
    finally { if (busy === key) busy = null; if (own(key)) { updateButtons(); saveLocal(); } }
  }
  function parsePages() {
    return pageNames.value.split(/\r?\n/).map(v => v.trim()).filter(Boolean).map((line, index) => {
      const [name, size, content] = line.split('|').map(v => v.trim()), dimensions = size?.match(/^(\d+)\s*[x×]\s*(\d+)$/i), old = state?.scope?.pages.find(p => p.name === name) ?? state?.scope?.pages[index];
      if (size && !dimensions) throw new Error(`页面“${name}”的尺寸请写为宽×高`);
      return { ...(old ? { id: old.id } : {}), name, width: dimensions ? Number(dimensions[1]) : Number(width.value), height: dimensions ? Number(dimensions[2]) : Number(height.value), ...(content ? { description: content } : {}) };
    });
  }
  function hydrateScope() {
    const s = state?.scope;
    if (s && s.styleVersionId !== styleId) { notice.textContent = '工程已有另一正式版本的规划；保存此版本的页面草案将建立新范围，原规划保留在历史。'; }
    mode.value = s?.sourceMode ?? 'page-list'; description.value = s?.description ?? '';
    pageNames.value = (s?.pages ?? []).map(p => `${p.name} | ${p.width}×${p.height}${p.description ? ' | ' + p.description : ''}`).join('\n');
    width.value = String(formal?.page.width ?? getPage().width); height.value = String(formal?.page.height ?? getPage().height);
    editingBaseDigest = s?.digest ?? null; scopeDirty = false;
  }
  function updateButtons() {
    const pending = state?.requests.some(r => !['completed', 'failed'].includes(r.status));
    for (const n of [save, propose, confirm, plan, replan, saveRevision]) n.disabled = busy === session;
    propose.disabled ||= mode.value !== 'game-description' || scopeDirty || !state?.scope || pending;
    confirm.disabled ||= scopeDirty || !state?.scope?.pages.length || state.scope.styleVersionId !== styleId;
    plan.disabled ||= scopeDirty || !state?.scope?.confirmation?.confirmed || state.scope.styleVersionId !== styleId || pending;
    replan.disabled = plan.disabled || !state?.requests.some(r => r.context?.phase === 'components');
    dialoguePages.disabled = propose.disabled || state?.scope?.styleVersionId !== styleId;
    dialogueComponents.disabled = plan.disabled;
    saveRevision.disabled ||= !state?.draft;
  }
  function renderStatus() {
    const scope = state?.scope, draft = state?.draft, pending = [...(state?.requests ?? [])].reverse().find(r => !['completed', 'failed'].includes(r.status)), latest = state?.requests.at(-1);
    status.textContent = `${scope?.confirmation?.confirmed ? '页面范围已确认' : '页面范围待确认'} · ${scope?.pages.length ?? 0} 页 · ${draft ? `已规划 ${draft.pages.length} 页${draft.status === 'partial' ? '，局部待明确' : ''}` : '等待组件规划'} · 图片调用 0${scopeDirty ? ' · 页面草案有未保存修改' : ''}`;
    if (pending) status.textContent += ` · ${{ unknown: '原请求结果待核实，请核对原聊天', queued: '已排队，等待同聊天处理', running: '同聊天正在规划', submitting: '正在提交原请求', preparing: '原请求等待保存与提交' }[pending.status] ?? '原请求状态待核对'}`;
    if (latest?.error) notice.textContent = latest.error;
    else if (latest?.application?.status === 'rejected' || latest?.application?.status === 'conflict') notice.textContent = latest.application.message;
    updateButtons();
  }
  const preview = (versionId, name) => { const image = el('img'); image.src = `${base()}/assets/${versionId}`; image.alt = name; return image; };
  function render() {
    renderStatus(); cards.replaceChildren(); results.replaceChildren(); downloads.replaceChildren(); stateSuggestions.replaceChildren(); dependencies.replaceChildren();
    const draft = state?.draft;
    if (draft) {
      for (const page of draft.pages) {
        const section = el('section'), group = el('div'); group.className = 'suite-cards'; section.append(el('h3', page.name), group);
        for (const row of page.rows) {
          const m = draft.mapping.find(m => m.pageId === page.pageId && m.componentId === row.id), card = el('article'); card.className = 'suite-card';
          if (m.source) card.append(preview(m.source.versionId, row.name)); else card.append(el('p', m.kind === 'new' ? '新增组件 · 待制作' : '组件内容待明确'));
          card.append(el('strong', row.name), el('p', ({ reuse: '复用合格原版', new: '新增', uncertain: '待明确', 'state-variant': '复用已有状态版本' })[m.kind]), el('p', row.description)); group.append(card);
        }
        section.append(el('p', `独立普通文字：${page.ordinaryTexts.map(t => `${t.content}${t.classification === 'variable' ? '（可变数值）' : ''}`).join('、') || '无'}`));
        for (const a of page.ambiguities) section.append(el('p', `待明确 ${a.componentIds.join('、')}：${a.question}`)); cards.append(section);
        const table = el('table'), head = el('tr'); for (const label of ['组件编号', '组件名称', '组件描述', '输出类型', '组件英文名']) head.append(el('th', label)); table.append(head);
        for (const row of page.rows) { const tr = el('tr'); for (const k of ['id', 'name', 'description', 'outputType', 'englishName']) tr.append(el('td', row[k])); table.append(tr); } results.append(el('h4', page.name), table);
      }
      for (const issue of draft.issues) cards.append(el('p', `${issue.name}：${issue.message}；其余有效规划已保存。`));
      const names = new Map(draft.sharedResources.map(resource => [resource.key, resource.row.name]));
      for (const item of draft.dependencies ?? []) dependencies.append(el('p', `${names.get(item.resourceKey)} · 依赖 ${item.requires.map(key => names.get(key)).join('、')}：${item.reason}`));
      if (draft.productionOrder?.length) dependencies.append(el('p', `新增资源顺序：${draft.productionOrder.map(key => names.get(key)).join(' → ')}`));
      for (const suggestion of draft.stateSuggestions) { const page = draft.pages.find(p => p.pageId === suggestion.pageId), row = page?.rows.find(r => r.id === suggestion.componentId); stateSuggestions.append(el('p', `${page?.name} · ${row?.name} · ${suggestion.state}：${suggestion.reason}（待确认范围与预算）`)); }
      if (!draft.stateSuggestions.length) stateSuggestions.append(el('p', '当前没有额外状态建议。'));
      const files = draft.pages.map((p, i) => [`pages/${String(i + 1).padStart(2, '0')}-components.md`, `${p.name} · 五列清单`]); files.push(['suite-plan.json', '整套规划与共用映射 JSON']);
      for (const [file, label] of files) { const a = el('a', label); a.href = `${base()}/suite-export?file=${encodeURIComponent(file)}`; a.download = file.split('/').at(-1); downloads.append(a); }
      if (!revisionDirty && revisionDigest !== draft.digest) { revision.value = JSON.stringify({ pages: draft.pages, mapping: draft.mapping, stateSuggestions: draft.stateSuggestions,
        ...(draft.dependencies ? {dependencies: draft.dependencies} : {}) }, null, 2); revisionDigest = draft.digest; }
    } else if (!revisionDirty) { revision.value = ''; revisionDigest = null; }
    evidence.textContent = JSON.stringify({ scope: state?.scope, requests: state?.requests, sharedResources: draft?.sharedResources, styleVersionId: styleId, styleDigest: formal?.digest, planDigest: draft?.digest, versions: state?.versions.map(v => ({ version: v.version, digest: v.digest, scopeDigest: v.scopeDigest })) }, null, 2);
  }
  async function refresh() {
    const key = session, observed = await api(`${base()}/suite-state`);
    if (!own(key)) return;
    const changed = state?.scope?.digest !== observed.scope?.digest; state = observed;
    if (!scopeDirty && changed) hydrateScope(); render();
    clearTimeout(timer);
    if (state.requests.some(r => !['completed', 'failed'].includes(r.status))) timer = setTimeout(() => { if (own(key)) guard(refresh); }, 1800);
  }
  async function saveScope() {
    const key = session, submittedForm = JSON.stringify(values()), value = { styleVersionId: styleId, sourceMode: mode.value, description: description.value, pages: parsePages(), ...(editingBaseDigest ? { baseDigest: editingBaseDigest } : {}) }, signature = JSON.stringify(value);
    if (operation?.signature !== signature) operation = { signature, id: crypto.randomUUID() };
    const result = await api(`${base()}/suite-scope`, { ...value, operationId: operation.id });
    if (!own(key)) return; acceptProject(result.project); scopeDirty = JSON.stringify(values()) !== submittedForm; editingBaseDigest = result.scope.digest; await refresh(); notice.textContent = scopeDirty ? '提交的页面草案已保存；较新的输入保留，请保存后确认。' : '页面草案已保存，请确认本次范围。';
  }
  async function confirmScope() {
    if (scopeDirty) throw new Error('请先保存页面草案');
    const key = session, result = await api(`${base()}/suite-confirm-scope`, { scopeDigest: state.scope.digest, confirmed: true });
    if (!own(key)) return; acceptProject(result.project); await refresh(); notice.textContent = '本次页面范围已确认，可以规划逐页组件。';
  }
  async function submit(phase, newRevision = false) {
    if (scopeDirty) throw new Error('请先保存页面草案');
    if (newRevision) { requestRevision ??= crypto.randomUUID(); saveLocal(); }
    const key = session, result = await api(`${base()}/suite-request`, { phase, scopeDigest: state.scope.digest, ...(requirements.value.trim() ? { instructions: requirements.value.trim() } : {}), ...(newRevision ? { requestRevision } : {}) });
    if (!own(key)) return; requestRevision = null; acceptProject(result.project); await refresh(); notice.textContent = result.reused ? '已续接原规划请求与结果。' : '已提交到当前绑定聊天，等待规划返回。';
  }
  function startDialogue(phase) {
    const {scope, draft} = state;
    return onDialogue({suite: {phase, scopeDigest: scope.digest, basePlanDigest: draft?.digest ?? null},
      ...(phase === 'components' && draft?.dialogueRevisionId ? {sourceRevisionId: draft.dialogueRevisionId} : {}),
      suitePreview: {pages: scope.pages, description: scope.description, styleName: formal.name + ' · v' + formal.number,
        components: formal.components.map(({row,version})=>row.name+' · '+row.outputType+' · '+version.width+' × '+version.height+' · 版本 '+version.id+' · '+row.description)},
      text: requirements.value.trim() || (phase === 'pages' ? '根据游戏说明提出页面草案。' : '规划已确认页面的逐页组件、复用和制作依赖。')});
  }
  async function revise() {
    let value; try { value = JSON.parse(revision.value); } catch { throw new Error('清单修订 JSON 格式无效'); }
    const key = session, submittedForm = revision.value, sourceRevisionId = state.draft.dialogueRevisionId;
    let result;
    if (sourceRevisionId) {
      const signature = JSON.stringify([revisionDigest, submittedForm]);
      if (revisionOperation?.signature !== signature) revisionOperation = {signature, id: crypto.randomUUID(), sourceRevisionId};
      saveLocal();
      result = await api(`${base()}/project-dialogue/revise`, {operationId: revisionOperation.id, sourceRevisionId: revisionOperation.sourceRevisionId, baseDigest: revisionDigest, result: value});
    } else result = await api(`${base()}/suite-revise`, { ...value, baseDigest: revisionDigest });
    if (!own(key)) return; revisionOperation = null; acceptProject(result.project); revisionDirty = result.draft.issues.length > 0 || revision.value !== submittedForm; revisionDigest = revisionDirty ? result.draft.digest : null; await refresh(); notice.textContent = result.draft.issues.length ? '有效规划已保存，局部修订待核对；输入已保留。' : revisionDirty ? '提交的清单已保存为新版本；较新的输入保留待保存。' : '清单和共用映射已保存为新版本。';
  }
  return {
    async open({ versionId } = {}) {
      session++; projectId = getProject().id; anchorPageId = getPage().id; styleId = versionId ?? getProject().styleLibrary?.selectedVersionId;
      formal = getProject().styleLibrary?.versions.find(v => v.id === styleId); state = null; notice.textContent = ''; sourceCards.replaceChildren();
      if (!formal) { notice.textContent = '请选择具体正式风格版本。'; return; }
      styleLabel.textContent = `正式风格：${formal.name} · v${formal.number}`;
      for (const item of formal.components) { const card = el('article'); card.className = 'suite-card'; card.append(preview(item.version.id, item.component?.name ?? item.row.name), el('strong', item.component?.name ?? item.row.name), el('p', '正式风格合格原版')); sourceCards.append(card); }
      hydrateScope(); requirements.value = ''; revision.value = ''; revisionDirty = false; revisionDigest = null; operation = null; requestRevision = null; revisionOperation = null;
      try { const saved = JSON.parse(localStorage.getItem(localKey())); if (saved) { mode.value = saved.mode; description.value = saved.description; pageNames.value = saved.pages; width.value = saved.width; height.value = saved.height; requirements.value = saved.requirements; scopeDirty = saved.scopeDirty; editingBaseDigest = saved.editingBaseDigest; revision.value = saved.revision; revisionDirty = saved.revisionDirty; revisionDigest = saved.revisionDigest; operation = saved.operation; requestRevision = saved.requestRevision; revisionOperation = saved.revisionOperation; } } catch {}
      await guard(refresh);
    },
    close() { saveLocal(); session++; clearTimeout(timer); },
  };
}
