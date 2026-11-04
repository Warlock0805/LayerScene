import { visualPageState } from './page-state.js';

export function initSavedStyleManagement({ root, getProject, getPage, acceptProject, api, onUse }) {
  const el = (tag, text, id) => { const n = document.createElement(tag); if (text) n.textContent = text; if (id) n.id = id; return n; };
  const field = (label, input) => { const n = el('label', label); n.append(input); return n; };
  const button = (text, id, action) => { const n = el('button', text, id); n.type = 'button'; n.onclick = () => guard(action); return n; };
  const source = el('p', '', 'saved-style-source'), sourcePreview = el('div', '', 'saved-style-source-preview'), references = el('div', '', 'saved-style-references');
  const name = el('input', '', 'saved-style-name'); name.maxLength = 120;
  const rules = {};
  for (const key of ['palette', 'shape', 'material', 'effects']) { rules[key] = el('textarea', '', 'saved-style-' + key); rules[key].rows = 2; rules[key].maxLength = 10000; }
  const save = button('保存当前视觉方向', 'saved-style-save', saveStyle), notice = el('p', '', 'saved-style-notice'); notice.setAttribute('role', 'status');
  const selection = el('select', '', 'saved-style-select'), summary = el('p', '', 'saved-style-summary'), preview = el('div', '', 'saved-style-preview');
  const use = button('在界面创作中选用此风格', 'saved-style-use', () => onUse?.({ savedStyleId: selection.value }));
  const external = el('select', '', 'saved-style-source-select'), externalSummary = el('p', '', 'saved-style-source-summary'), externalPreview = el('div', '', 'saved-style-source-images');
  const browse = button('浏览其他工程风格', 'saved-style-browse', browseSources), importButton = button('明确导入到当前工程', 'saved-style-import', importSource);
  for (const n of [sourcePreview, preview, externalPreview]) n.className = 'style-reference-images';
  const crossProject = el('details'); crossProject.append(el('summary', '跨工程选用风格'), el('p', '先查看来源，明确导入后将视觉依据独立保存在当前工程，再选择用于创作。'), browse, field('来源工程与风格', external), externalSummary, externalPreview, importButton);
  root.append(el('h3', '已保存风格'), el('p', '保存具名视觉方向可用于后续创作；正式风格版本须另行完成组件质量、布局审核和明确定稿。'), source, sourcePreview,
    field('风格名称', name), field('配色', rules.palette), field('造型', rules.shape), field('材质', rules.material), field('效果（可选）', rules.effects), el('p', '附加风格参考'), references, save, notice,
    field('查看已保存风格', selection), summary, preview, use, crossProject);
  let session = 0, projectId, pageId, busy = null, styles = [], sources = [], candidateId = null, operation = null, importOperation = null;
  const base = () => `/api/projects/${projectId}`, key = () => `layerscene-saved-style-management:${projectId}:${pageId}`;
  const own = token => token === session && getProject()?.id === projectId && getPage()?.id === pageId && !root.hidden;
  const referenceIds = () => Array.from(references.querySelectorAll('input')).filter(n => n.checked).map(n => n.value);
  function cache() {
    if (!projectId || !pageId) return;
    localStorage.setItem(key(), JSON.stringify({ name: name.value, rules: Object.fromEntries(Object.entries(rules).map(([k, n]) => [k, n.value])), referenceIds: referenceIds(), selectedStyleId: selection.value, operation, importOperation }));
  }
  function readDraft() { try { return JSON.parse(localStorage.getItem(key()) ?? 'null') ?? {}; } catch { return {}; } }
  function renderSource(ids = referenceIds()) {
    const p = getProject(), state = visualPageState(p, pageId), candidate = state.candidates.find(c => c.id === state.selection?.candidateId);
    candidateId = candidate?.id ?? null; sourcePreview.replaceChildren(); references.replaceChildren();
    source.textContent = candidate ? `当前已选视觉稿 · 版本 ${state.candidates.indexOf(candidate) + 1} · ${candidate.width} × ${candidate.height}` : '请先在界面创作中明确选用当前页面的视觉稿，再保存视觉方向。';
    if (candidate) { const image = el('img'); image.src = `${base()}/visual-images/${candidate.id}`; image.alt = '当前已选视觉稿'; sourcePreview.append(image); }
    for (const ref of p.referencePlanning?.references ?? []) if (!ref.deletedAt && ref.role === 'style') {
      const input = el('input', '', 'saved-style-ref-' + ref.id); input.type = 'checkbox'; input.value = ref.id; input.checked = ids.includes(ref.id); input.onchange = cache;
      references.append(field(ref.name, input));
    }
    updateButtons();
  }
  const ruleText = style => `配色：${style.rules?.palette ?? '待恢复'}；造型：${style.rules?.shape ?? '待恢复'}；材质：${style.rules?.material ?? '待恢复'}${style.rules?.effects ? '；效果：' + style.rules.effects : ''}`;
  function images(target, style, sourceProjectId) {
    target.replaceChildren();
    for (const ref of style?.references ?? []) { const image = el('img'); image.src = sourceProjectId ? `${base()}/saved-style-source-image/${style.id}?sourceProjectId=${sourceProjectId}&referenceId=${ref.id}` : `${base()}/saved-style-image/${style.id}?referenceId=${ref.id}`; image.alt = ref.name ?? '风格视觉依据'; target.append(image); }
  }
  function renderStyle() {
    const style = styles.find(s => s.id === selection.value);
    const page = getProject().pages.find(p => p.id === style?.source?.pageId), index = page ? visualPageState(getProject(), page.id).candidates.findIndex(c => c.id === style?.source?.candidateId) : -1;
    summary.textContent = style ? `${style.name} · 已保存 v${style.number} · ${ruleText(style)}；视觉依据：${page?.name ?? '来源界面'}${index >= 0 ? ' · 视觉稿版本 ' + (index + 1) : ' · 已保存界面图'}${style.importedFrom ? `；来源：${style.importedFrom.projectName} · 版本 ${style.importedFrom.styleNumber}` : ''}${style.available ? '' : '；' + style.warnings.join('；')}` : '尚未保存风格；当前页面可继续制作。';
    images(preview, style); updateButtons();
  }
  const selectedSource = () => sources.find(s => s.id && s.sourceProject.id + ':' + s.id === external.value);
  function renderExternal() {
    const style = selectedSource();
    externalSummary.textContent = style ? `${style.sourceProject.name} · ${style.name} · 已保存 v${style.number} · ${ruleText(style)}${style.available ? '；尚未导入当前工程' : '；' + style.warnings.join('；')}` : '浏览与查看不会更改当前工程风格。';
    images(externalPreview, style, style?.sourceProject.id); updateButtons();
  }
  function updateButtons() {
    const locked = busy === session;
    save.disabled = locked || !candidateId;
    browse.disabled = locked; importButton.disabled = locked || !selectedSource()?.available;
    use.disabled = locked || !styles.find(s => s.id === selection.value)?.available || !onUse;
  }
  async function guard(action) {
    if (busy === session) return;
    const token = session; busy = token; updateButtons(); cache();
    try { await action(); } catch (error) { if (own(token)) notice.textContent = `${error.message}。输入及当前选用保留，可修订后重试或返回画布。`; }
    finally { if (busy === token) busy = null; if (own(token)) { cache(); updateButtons(); } }
  }
  async function refresh(preferred = selection.value) {
    const token = session, observed = await api(base() + '/saved-styles'); if (!own(token)) return;
    styles = observed.styles; selection.replaceChildren();
    for (const style of styles) { const option = el('option', `${style.name} · 已保存 v${style.number}${style.available ? '' : ' · 依据待恢复'}`); option.value = style.id; selection.append(option); }
    selection.value = styles.some(s => s.id === preferred) ? preferred : styles[0]?.id ?? ''; renderStyle();
  }
  async function saveStyle() {
    const token = session, body = { pageId, candidateId, name: name.value.trim(), rules: Object.fromEntries(Object.entries(rules).filter(([, n]) => n.value.trim()).map(([k, n]) => [k, n.value.trim()])), referenceIds: referenceIds() };
    const signature = JSON.stringify(body); if (operation?.signature !== signature) operation = { signature, id: crypto.randomUUID() };
    cache(); const result = await api(base() + '/save-style', { ...body, operationId: operation.id }); if (!own(token)) return;
    acceptProject(result.project); await refresh(result.style.id); notice.textContent = `风格已保存：${result.style.name}。可选用于创作，正式定稿条件继续单独核对。`;
  }
  async function browseSources() {
    const token = session, observed = await api(base() + '/saved-style-sources'); if (!own(token)) return;
    sources = observed.styles; const previous = external.value; external.replaceChildren();
    const empty = el('option', '请选择来源工程与风格'); empty.value = ''; external.append(empty);
    for (const style of sources) { const option = el('option', `${style.sourceProject.name} · ${style.name ?? '来源不可读取'}${style.available ? '' : ' · 依据待恢复'}`); option.value = style.id ? style.sourceProject.id + ':' + style.id : ''; option.disabled = !style.id; external.append(option); }
    external.value = sources.some(s => s.id && s.sourceProject.id + ':' + s.id === previous) ? previous : ''; renderExternal();
    const warnings = sources.filter(s => !s.id).flatMap(s => s.warnings ?? []).join('；');
    notice.textContent = sources.some(s => s.id) ? `已读取其他工程的风格；查看后可明确导入。${warnings}` : warnings || '其他工程尚未保存风格，可先保存当前页面的视觉方向。';
  }
  async function importSource() {
    const style = selectedSource(); if (!style?.available) throw new Error('请先选择可读取的来源风格');
    const token = session, body = { sourceProjectId: style.sourceProject.id, styleId: style.id, styleDigest: style.digest }, signature = JSON.stringify(body);
    if (importOperation?.signature !== signature) importOperation = { signature, id: crypto.randomUUID() }; cache();
    const result = await api(base() + '/import-saved-style', { ...body, operationId: importOperation.id }); if (!own(token)) return;
    acceptProject(result.project); await refresh(result.style.id); notice.textContent = `已导入风格：${result.style.name}，视觉依据已独立保存在当前工程；可明确选用于界面创作。`;
  }
  for (const n of [name, ...Object.values(rules)]) n.oninput = cache;
  selection.onchange = () => { renderStyle(); cache(); }; external.onchange = renderExternal;
  return {
    async open() {
      session++; projectId = getProject().id; pageId = getPage().id; root.hidden = false; styles = []; sources = []; external.replaceChildren(); notice.textContent = ''; selection.replaceChildren();
      const draft = readDraft(); name.value = draft.name ?? ''; for (const [k, n] of Object.entries(rules)) n.value = draft.rules?.[k] ?? '';
      operation = draft.operation ?? null; importOperation = draft.importOperation ?? null; renderSource(draft.referenceIds ?? []); renderExternal();
      await guard(() => refresh(draft.selectedStyleId));
    },
    close() { cache(); session++; root.hidden = true; },
    selection() { return styles.find(s => s.id === selection.value) ?? null; }
  };
}
