import { defaultVisualStyleName, visualPageState, visualStyleSourceReady, visualVersionNumber } from './page-state.js';

const imageBasedRules = {
  palette: '沿用本次视觉稿的主色、辅助色与强调色，按新界面的信息层级分配明暗和对比。',
  shape: '沿用本次视觉稿的图标轮廓、控件边框和字形风格，按新界面的功能绘制。',
  material: '沿用本次视觉稿的表面纹理、反光和边缘处理，同类控件保持一致。',
  effects: '参考本次视觉稿的光照、投影与强调效果，主要高光留给当前场景的主操作和状态反馈。'
};
const styleLabels = {palette: '配色', shape: '造型', material: '材质', effects: '效果|光影'};

function prefilledRules(context) {
  const input = context.input;
  const instructions = [input?.visualRequirements, input?.creationControls?.instructions].filter(Boolean).join('\n');
  return Object.fromEntries(Object.entries(styleLabels).map(([key, labels]) => {
    const explicit = instructions.match(new RegExp(`^[ \\t]*(?:${labels})[：:]([^\\r\\n]*)`, 'm'))?.[1].trim();
    return [key, explicit || context.savedStyle?.rules?.[key] || imageBasedRules[key]];
  }));
}

export function initSavedStyleManagement({ root, getProject, getPage, acceptProject, api, onUse }) {
  const el = (tag, text, id) => { const n = document.createElement(tag); if (text) n.textContent = text; if (id) n.id = id; return n; };
  const field = (label, input) => { const n = el('label', label); n.append(input); return n; };
  const button = (text, id, action, feedback) => { const n = el('button', text, id); n.type = 'button'; n.onclick = () => guard(action, feedback); return n; };
  const source = el('p', '', 'saved-style-source'), sourcePreview = el('div', '', 'saved-style-source-preview'), references = el('div', '', 'saved-style-references');
  const name = el('input', '', 'saved-style-name'); name.maxLength = 120;
  const rules = {};
  for (const key of ['palette', 'shape', 'material', 'effects']) { rules[key] = el('textarea', '', 'saved-style-' + key); rules[key].rows = 2; rules[key].maxLength = 10000; }
  const save = button('保存当前视觉方向', 'saved-style-save', saveStyle), notice = el('p', '', 'saved-style-notice'); notice.setAttribute('role', 'status');
  const selection = el('select', '', 'saved-style-select'), summary = el('p', '', 'saved-style-summary'), preview = el('div', '', 'saved-style-preview');
  const use = button('在界面创作中选用此风格', 'saved-style-use', () => onUse?.({ savedStyleId: selection.value }));
  const external = el('select', '', 'saved-style-source-select'), externalSummary = el('p', '', 'saved-style-source-summary'), externalPreview = el('div', '', 'saved-style-source-images');
  const externalNotice = el('p', '', 'saved-style-external-notice'); externalNotice.setAttribute('role', 'status');
  const browse = button('浏览其他工程风格', 'saved-style-browse', browseSources, externalNotice);
  const importButton = button('明确导入到当前工程', 'saved-style-import', importSource, externalNotice);
  for (const n of [sourcePreview, preview, externalPreview, references]) n.className = 'style-reference-images';
  const create = el('section', '', 'style-page-save'), library = el('section', '', 'style-page-library'), crossProject = el('section', '', 'style-page-cross-project');
  const referenceField = el('section', '', 'saved-style-reference-field');
  referenceField.append(el('h3', '附加风格参考'), references);
  create.append(source, sourcePreview, field('风格名称', name), field('配色', rules.palette), field('造型', rules.shape),
    field('材质', rules.material), field('效果（可选）', rules.effects), referenceField, save, notice);
  library.append(field('查看已保存风格', selection), summary, preview, use);
  crossProject.append(browse, field('来源工程与风格', external), externalSummary, externalPreview, importButton, externalNotice);
  root.append(create, library, crossProject);
  let session = 0, projectId, pageId, resultId, opened = false, busy = null, styles = [], sources = [], candidateId = null, operation = null, importOperation = null, nameEdited = false;
  const base = () => `/api/projects/${projectId}`;
  const pageKey = () => `layerscene-saved-style-management:${projectId}:${pageId}`;
  const key = () => resultId ? `${pageKey()}:${resultId}` : pageKey();
  const own = token => opened && token === session && getProject()?.id === projectId && getPage()?.id === pageId;
  const referenceIds = () => Array.from(references.querySelectorAll('input')).filter(n => n.checked).map(n => n.value);
  function cache() {
    if (!projectId || !pageId) return;
    localStorage.setItem(key(), JSON.stringify({ name: name.value, nameEdited, rules: Object.fromEntries(Object.entries(rules).map(([k, n]) => [k, n.value])), referenceIds: referenceIds(), selectedStyleId: selection.value, operation, importOperation }));
  }
  function readDraft() { try { return JSON.parse(localStorage.getItem(key()) ?? 'null') ?? {}; } catch { return {}; } }
  function renderSource(p, state, candidate, ids) {
    candidateId = candidate?.id ?? null; sourcePreview.replaceChildren(); references.replaceChildren();
    const title = resultId ? '本次生图结果' : '当前已选视觉稿';
    source.textContent = candidate ? `${title} · 版本 ${visualVersionNumber(state.candidates, candidate.id)} · ${candidate.width} × ${candidate.height}` :
      resultId ? '这张图已不可用，请返回生图结果重新选择。' : '可在生图结果点击「保存为风格」，或先在界面创作中明确选用视觉稿。';
    if (candidate) { const image = el('img'); image.src = `${base()}/visual-images/${candidate.id}`; image.alt = title; sourcePreview.append(image); }
    for (const ref of p.referencePlanning?.references ?? []) if (!ref.deletedAt && ref.role === 'style') {
      const input = el('input', '', 'saved-style-ref-' + ref.id); input.type = 'checkbox'; input.value = ref.id; input.checked = ids.includes(ref.id); input.onchange = cache;
      const card = el('div'), link = el('a'), image = el('img');
      card.className = 'saved-style-reference-card';
      link.href = `${base()}/references/${ref.id}`; link.target = '_blank'; link.rel = 'noopener';
      link.setAttribute('aria-label', `查看原图 ${ref.name}`);
      image.src = link.href; image.alt = ref.name; image.loading = 'lazy';
      link.append(image); card.append(link, field(ref.name, input)); references.append(card);
    }
    referenceField.hidden = !references.children.length;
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
  async function guard(action, feedback = notice) {
    if (busy === session) return;
    const token = session; busy = token; updateButtons(); cache();
    try { await action(); } catch (error) { if (own(token)) feedback.textContent = `${error.message}。输入及当前选用保留，可修订后重试或返回画布。`; }
    finally { if (busy === token) busy = null; if (own(token)) { cache(); updateButtons(); } }
  }
  async function refresh(preferred = selection.value) {
    const token = session, observed = await api(base() + '/saved-styles'); if (!own(token)) return;
    styles = observed.styles; selection.replaceChildren();
    for (const style of styles) { const option = el('option', `${style.name} · 已保存 v${style.number}${style.available ? '' : ' · 依据待恢复'}`); option.value = style.id; selection.append(option); }
    selection.value = styles.some(s => s.id === preferred) ? preferred : styles[0]?.id ?? ''; renderStyle();
  }
  async function saveStyle() {
    const token = session, body = { pageId, candidateId, ...(resultId ? {fromResult: true} : {}), name: name.value.trim(), rules: Object.fromEntries(Object.entries(rules).filter(([, n]) => n.value.trim()).map(([k, n]) => [k, n.value.trim()])), referenceIds: referenceIds() };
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
    externalNotice.textContent = sources.some(s => s.id) ? `已读取其他工程的风格；查看后可明确导入。${warnings}` : warnings || '其他工程尚未保存风格，可先保存当前页面的视觉方向。';
  }
  async function importSource() {
    const style = selectedSource(); if (!style?.available) throw new Error('请先选择可读取的来源风格');
    const token = session, body = { sourceProjectId: style.sourceProject.id, styleId: style.id, styleDigest: style.digest }, signature = JSON.stringify(body);
    if (importOperation?.signature !== signature) importOperation = { signature, id: crypto.randomUUID() }; cache();
    const result = await api(base() + '/import-saved-style', { ...body, operationId: importOperation.id }); if (!own(token)) return;
    acceptProject(result.project); await refresh(result.style.id); externalNotice.textContent = `已导入风格：${result.style.name}，可在「已保存风格」选用。`;
  }
  name.oninput = () => { nameEdited = true; cache(); };
  for (const n of Object.values(rules)) n.oninput = cache;
  selection.onchange = () => { renderStyle(); cache(); }; external.onchange = renderExternal;
  return {
    pages: {save: create, library, crossProject},
    async open({candidateId: requestedId} = {}) {
      const project = getProject(), page = getPage(), state = visualPageState(project, page.id);
      session++; opened = true; projectId = project.id; pageId = page.id; resultId = requestedId;
      styles = []; sources = []; external.replaceChildren(); notice.textContent = externalNotice.textContent = ''; selection.replaceChildren();
      let candidate = state.candidates.find(c => c.id === (resultId ?? state.selection?.candidateId) && !project.visualSourceTrash?.includes(c.id));
      const context = state.attempts.find(attempt => attempt.id === candidate?.attemptId)?.context;
      if (resultId && !visualStyleSourceReady(candidate, context)) candidate = null;
      const draft = readDraft(), prefill = resultId && candidate;
      const initialRules = prefill ? prefilledRules(context) : {};
      const legacyName = prefill ? `${page.name} · 视觉稿版本 ${visualVersionNumber(state.candidates, candidate.id)}`.slice(0, 120) : null;
      nameEdited = draft.nameEdited ?? (typeof draft.name === 'string' && draft.name !== legacyName);
      name.value = prefill && !nameEdited ? defaultVisualStyleName(state, candidate) : draft.name ?? '';
      for (const [k, n] of Object.entries(rules)) n.value = draft.rules?.[k] ?? initialRules[k] ?? '';
      if (prefill && !draft.rules) notice.textContent = '已填好风格草稿，可以直接保存或先调整。';
      operation = draft.operation ?? null; importOperation = draft.importOperation ?? null;
      renderSource(project, state, candidate, draft.referenceIds ?? []); renderExternal();
      await guard(() => refresh(draft.selectedStyleId));
    },
    close() { if (opened) cache(); opened = false; session++; },
    selection() { return styles.find(s => s.id === selection.value) ?? null; }
  };
}
