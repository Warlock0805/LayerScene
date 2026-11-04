import { initSavedStyleManagement } from './saved-style-management.js';

export function initStyleVersions({ root, getProject, getPage, acceptProject, api, onBack, onLocate, onNew, onRestyle, onSuite, onUseSavedStyle }) {
  const rows = value => Array.isArray(value) ? value : [];
  const el = (tag, text, id) => { const n = document.createElement(tag); if (text) n.textContent = text; if (id) n.id = id; return n; };
  const field = (label, input) => { const n = el('label', label); n.append(input); return n; };
  const button = (label, id, action) => { const n = el('button', label, id); n.type = 'button'; n.onclick = () => guard(action); return n; };
  const status = el('p', '正在核对组件和布局…', 'style-status'), issues = el('div', null, 'style-issues'), notice = el('p', null, 'style-notice');
  notice.setAttribute('role', 'status');
  const name = el('input', null, 'style-name'); name.maxLength = 120;
  const inputs = {};
  for (const key of ['palette', 'shape', 'material', 'effects']) { inputs[key] = el('textarea', null, `style-${key}`); inputs[key].maxLength = 10000; inputs[key].rows = 2; }
  const finalize = button('确认定稿为项目风格', 'style-finalize', submit);
  const versions = el('select', null, 'style-version-select'), versionStatus = el('p', null, 'style-version-status'), preview = el('div', null, 'style-reference-images'), components = el('div', null, 'style-components'), rules = el('p', null, 'style-rules');
  preview.className = 'style-reference-images'; components.className = 'style-components';
  const details = el('details'), evidence = el('pre', null, 'style-evidence'); details.append(el('summary', '查看定稿依据与具体版本'), evidence);
  const choose = button('选用此正式风格', 'style-choose', selectVersion);
  const back = el('button', '返回画布', 'style-back'); back.type = 'button'; back.onclick = onBack;
  const next = el('section', null, 'style-next');
  next.append(el('h3', '继续扩展项目'), el('p', '选择正式版本后可沿用项目风格创建页面，先复用适用组件，再单独确认新增范围。'));
  const newPage = button('沿用项目风格创建页面', 'style-next-new', () => onNew?.(selectedVersionId)); next.append(newPage);
  const restylePage = button('上传界面转换风格', 'style-next-restyle', () => onRestyle?.(selectedVersionId)); next.append(restylePage);
  const suite = button('规划整套 UI', 'style-next-suite', () => onSuite?.({versionId:selectedVersionId})); suite.disabled = true; next.append(suite);
  const savedRoot = el('section', '', 'saved-style-management');
  const saved = initSavedStyleManagement({root:savedRoot,getProject,getPage,acceptProject,api,onUse:onUseSavedStyle});
  root.append(el('h2', '风格管理'), back, savedRoot, el('h3', '正式风格定稿'), button('重新核对当前页面', 'style-refresh', refresh), status, issues, field('风格名称', name), field('配色规则', inputs.palette), field('造型规则', inputs.shape), field('材质规则', inputs.material), field('光影与效果（可选）', inputs.effects), el('p', '确认后将当前页面、真实参考、合格组件和规则冻结为正式版本。后续编辑可继续保留这个基准。'), finalize, notice, el('h3', '正式风格版本'), field('查看版本', versions), versionStatus, rules, preview, components, choose, details, next);
  let session = 0, projectId, pageId, state, busySession = null, selectedVersionId, operation;
  const drafts = new Map(), draftKey = () => `${projectId}:${pageId}`;
  function saveDraft() {
    if (!projectId || !pageId) return;
    drafts.set(draftKey(), { name: name.value, rules: Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value])), selectedVersionId, operation });
  }
  function restoreDraft() {
    const draft = drafts.get(draftKey());
    name.value = draft?.name ?? '';
    for (const [key, input] of Object.entries(inputs)) input.value = draft?.rules[key] ?? '';
    selectedVersionId = draft?.selectedVersionId;
    operation = draft?.operation;
  }
  const base = () => `/api/projects/${projectId}`;
  const own = key => key === session && getProject()?.id === projectId && getPage()?.id === pageId && !root.hidden;
  async function guard(action) {
    if (busySession === session) return;
    const key = session; busySession = key; finalize.disabled = true; choose.disabled = true;
    try { await action(); }
    catch (error) {
      if (own(key)) {
        notice.textContent = `${error.message}。当前画布与已有正式风格保留。`;
        try { await refresh(); } catch { state = null; }
      }
    }
    finally { if (busySession === key) busySession = null; if (own(key)) { finalize.disabled = state?.candidate.status !== 'ready'; renderVersion(); } }
  }
  async function refresh() {
    const key = session;
    const observed = await api(`${base()}/style-versions?pageId=${pageId}`);
    if (!own(key)) return;
    state = observed;
    const current = state.candidate;
    status.textContent = `当前页面：${getPage().name} · 组件合格 ${current.qualified}/${current.total} · ${current.layout.status === 'pass' ? '布局合格' : '布局待审核'} · ${current.status === 'ready' ? '可明确确认定稿' : '制作中'}`;
    issues.replaceChildren();
    for (const item of current.issues) {
      const row = el('div', item.message);
      if (item.instanceId) row.append(button('定位图层', `style-locate-${item.instanceId}`, () => { onBack(); onLocate(item.instanceId); }));
      issues.append(row);
    }
    finalize.disabled = busySession === session || current.status !== 'ready';
    versions.replaceChildren();
    for (const version of state.versions) { const option = el('option', `${version.name} · 正式 v${version.number}${version.available ? '' : ' · 依赖待恢复'}`); option.value = version.id; versions.append(option); }
    if (!state.versions.some(v => v.id === selectedVersionId)) selectedVersionId = state.selectedVersionId ?? state.versions.at(-1)?.id;
    versions.value = selectedVersionId ?? '';
    renderVersion();
  }
  function renderVersion() {
    const version = state?.versions.find(v => v.id === selectedVersionId);
    preview.replaceChildren(); components.replaceChildren();
    choose.disabled = busySession === session || !version?.available;
    suite.disabled = busySession === session || !version?.available || !onSuite;
    newPage.disabled = !onNew || busySession === session || !version?.available;
    restylePage.disabled = !onRestyle || busySession === session || !version?.available;
    if (!version) { versionStatus.textContent = '尚未建立正式风格版本；当前视觉稿与页面继续制作。'; rules.textContent = ''; evidence.textContent = ''; return; }
    versionStatus.textContent = `正式 v${version.number} · ${state.selectedVersionId === version.id ? '当前选用' : '可选用'} · ${state.pageBinding === version.id ? '本页定稿基准' : '保留的正式基准'}${version.available ? '' : '；' + version.warnings.join('；')}`;
    rules.textContent = version.rules ? `配色：${version.rules.palette ?? '待恢复'}；造型：${version.rules.shape ?? '待恢复'}；材质：${version.rules.material ?? '待恢复'}${version.rules.effects ? '；效果：' + version.rules.effects : ''}` : '风格规则待恢复';
    for (const reference of rows(version.references)) { if (!reference?.id) continue; const image = el('img'); image.src = `${base()}/style-reference/${version.id}?referenceId=${reference.id}`; image.alt = `正式风格参考：${reference.name}`; preview.append(image); }
    for (const item of rows(version.components)) { if (!item?.version?.id) continue; const card = el('div'), image = el('img'); image.src = `${base()}/assets/${item.version.id}`; image.alt = item.component?.name ?? item.instanceId; card.append(image, el('span', item.component?.name ?? '合格组件')); components.append(card); }
    evidence.textContent = JSON.stringify({ page: version.page, pageDigest: version.pageDigest, layout: version.layout, references: version.references, components: version.components, confirmation: version.confirmation, digest: version.digest }, null, 2);
  }
  async function submit() {
    if (state?.candidate.status !== 'ready') throw new Error('请先解决当前页面的审核与依赖问题');
    const key = session, rules = Object.fromEntries(Object.entries(inputs).filter(([, n]) => n.value.trim()).map(([k, n]) => [k, n.value.trim()]));
    const content = { pageId, batchId: state.candidate.batchId, pageDigest: state.candidate.pageDigest, name: name.value.trim(), rules, confirmation: { actor: 'user', purpose: 'production', confirmed: true, source: 'local-editor-explicit-finalization', evidence: '本机编辑器提交“确认定稿为项目风格”' } };
    const signature = JSON.stringify(content);
    if (operation?.signature !== signature) operation = { signature, id: crypto.randomUUID() };
    const result = await api(`${base()}/finalize-style`, { ...content, operationId: operation.id });
    if (!own(key)) return;
    acceptProject(result.project); selectedVersionId = result.version.id;
    notice.textContent = `正式风格已建立：${result.version.name} v${result.version.number}。可返回画布继续编辑。`;
    await refresh();
  }
  async function selectVersion() {
    const key = session, result = await api(`${base()}/select-style`, { versionId: selectedVersionId });
    if (!own(key)) return;
    acceptProject(result.project); notice.textContent = `已选用 ${result.version.name}，已有页面的正式引用保持原绑定。`;
    await refresh();
  }
  versions.onchange = () => { selectedVersionId = versions.value; renderVersion(); };
  return { async open() { session++; projectId = getProject().id; pageId = getPage().id; state = null; restoreDraft(); notice.textContent = ''; status.textContent = '正在核对组件和布局…'; issues.replaceChildren(); versions.replaceChildren(); renderVersion(); await saved.open(); await guard(refresh); }, close() { saved.close(); saveDraft(); session++; } };
}
