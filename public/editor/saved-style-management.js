import { defaultVisualStyleName, isVisualCandidateRemoved, visualPageState, visualStyleSourceReady, visualVersionNumber } from './page-state.js';
import { globalStyleImage } from './global-style-library.js';

const imageBasedRules = {
  palette: '沿用本次视觉稿的主色、辅助色与强调色，按新界面的信息层级分配明暗和对比。',
  shape: '沿用本次视觉稿的图标轮廓、控件边框和字形风格，按新界面的功能绘制。',
  material: '沿用本次视觉稿的表面纹理、反光和边缘处理，同类控件保持一致。',
  effects: '参考本次视觉稿的光照、投影与强调效果，主要高光留给当前场景的主操作和状态反馈。'
};
const styleLabels = {palette: '配色', shape: '造型', material: '材质', effects: '效果|光影'};
const nodeSourceChanged = 'IMAGE_VERSION_STYLE_SOURCE_CHANGED';

function prefilledRules(context) {
  const input = context.input;
  const instructions = [input?.visualRequirements, input?.creationControls?.instructions].filter(Boolean).join('\n');
  return Object.fromEntries(Object.entries(styleLabels).map(([key, labels]) => {
    const explicit = instructions.match(new RegExp(`^[ \\t]*(?:${labels})[：:]([^\\r\\n]*)`, 'm'))?.[1].trim();
    return [key, explicit || context.savedStyle?.rules?.[key] || imageBasedRules[key]];
  }));
}

export function initSavedStyleManagement({ root, getProject, getPage, api, catalog, onUse, onManage }) {
  const el = (tag, text, id) => { const n = document.createElement(tag); if (text) n.textContent = text; if (id) n.id = id; return n; };
  const field = (label, input) => { const n = el('label', label); n.append(input); return n; };
  const button = (text, id, action, feedback) => { const n = el('button', text, id); n.type = 'button'; n.onclick = () => guard(action, feedback); return n; };
  const source = el('p', '', 'saved-style-source'), sourcePreview = el('div', '', 'saved-style-source-preview'), references = el('div', '', 'saved-style-references');
  const name = el('input', '', 'saved-style-name'); name.maxLength = 120;
  const rules = {};
  for (const key of ['palette', 'shape', 'material', 'effects']) { rules[key] = el('textarea', '', 'saved-style-' + key); rules[key].rows = 2; rules[key].maxLength = 10000; }
  const save = button('保存到全局风格库', 'saved-style-save', saveStyle), notice = el('p', '', 'saved-style-notice'); notice.setAttribute('role', 'status');
  const selection = el('select', '', 'saved-style-select'), summary = el('p', '', 'saved-style-summary'), preview = el('div', '', 'saved-style-preview');
  const use = button('在界面创作中选用此风格', 'saved-style-use', () => onUse?.({ savedStyleId: selection.value }));
  const manage = button('管理全局风格库', 'saved-style-manage', () => onManage?.(selection.value));
  for (const n of [sourcePreview, preview, references]) n.className = 'style-reference-images';
  const create = el('section', '', 'style-page-save'), library = el('section', '', 'style-page-library');
  const referenceField = el('section', '', 'saved-style-reference-field');
  referenceField.append(el('h3', '附加风格参考'), references);
  create.append(source, sourcePreview, field('风格名称', name), field('配色', rules.palette), field('造型', rules.shape),
    field('材质', rules.material), field('效果（可选）', rules.effects), referenceField, save, notice);
  library.append(field('查看全局风格', selection), summary, preview, use, manage);
  root.append(create, library);
  let session = 0, projectId, pageId, resultId, opened = false, busy = null, candidateId = null, operation = null, nameEdited = false;
  let nodeTarget, previewSha256, nodeDraftReady, selectedCandidate;
  const base = () => `/api/projects/${projectId}`;
  const pageKey = () => `layerscene-saved-style-management:${projectId}:${pageId}`;
  const key = () => nodeTarget ? `${pageKey()}:node:${nodeTarget.nodeId}:${nodeTarget.versionId}:${nodeTarget.sha256}` :
    resultId ? `${pageKey()}:${resultId}` : selectedCandidate ? `${pageKey()}:selected:${selectedCandidate}` : pageKey();
  const own = token => opened && token === session && getProject()?.id === projectId && getPage()?.id === pageId;
  const referenceIds = () => Array.from(references.querySelectorAll('input')).filter(n => n.checked).map(n => n.value);
  function cache() {
    if (!projectId || !pageId || nodeTarget && !nodeDraftReady) return;
    localStorage.setItem(key(), JSON.stringify({ name: name.value, nameEdited, rules: Object.fromEntries(Object.entries(rules).map(([k, n]) => [k, n.value])), referenceIds: referenceIds(), selectedStyleId: selection.value, operation }));
  }
  function readDraft() {
    try {
      const draft=JSON.parse(localStorage.getItem(key())??'null');
      if(draft||!selectedCandidate)return draft??{};
      const previous=JSON.parse(localStorage.getItem(pageKey())??'null');
      if(previous?.operation?.signature&&JSON.parse(previous.operation.signature).candidateId===selectedCandidate)return previous;
      return {selectedStyleId:previous?.selectedStyleId};
    } catch { return {}; }
  }
  function renderSource(p, state, candidate, ids, nodeSource) {
    candidateId = candidate?.id ?? null; sourcePreview.replaceChildren(); references.replaceChildren();
    const title = resultId ? '本次生图结果' : '当前已选视觉稿';
    source.textContent = nodeTarget ? nodeSource ? `${nodeSource.name} · ${nodeSource.width} × ${nodeSource.height} 像素` : '正在核对所选图版…' :
      candidate ? `${title} · 版本 ${visualVersionNumber(state.candidates, candidate.id)} · ${candidate.width} × ${candidate.height}` :
      resultId ? '这张图已不可用，请返回生图结果重新选择。' : '可在生图结果点击「保存为风格」，或先在界面创作中明确选用视觉稿。';
    const imageUrl=nodeTarget?nodeSource?.previewUrl:candidate&&`${base()}/visual-images/${candidate.id}`;
    let image;
    if(imageUrl){image=el('img');image.src=imageUrl;image.alt=nodeSource?.name??title;sourcePreview.append(image);}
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
    return image;
  }
  const ruleText = style => `配色：${style.rules?.palette ?? '待恢复'}；造型：${style.rules?.shape ?? '待恢复'}；材质：${style.rules?.material ?? '待恢复'}${style.rules?.effects ? '；效果：' + style.rules.effects : ''}`;
  function renderStyle() {
    const style = catalog.find(selection.value);
    summary.textContent = style ? `${style.name} · ${ruleText(style)}${style.available ? '' : '；' + style.warnings.join('；')}` : '全局风格库还没有已保存风格。';
    preview.replaceChildren();
    for(const ref of style?.references??[]){const image=el('img');image.src=globalStyleImage(style,ref);image.alt=ref.name;preview.append(image);}
    updateButtons();
  }
  function updateButtons() {
    const locked = busy === session;
    save.disabled = locked || !(nodeTarget ? previewSha256 : candidateId);
    name.disabled = !!nodeTarget && !nodeDraftReady;
    for(const field of Object.values(rules))field.disabled=name.disabled;
    use.disabled = locked || !catalog.find(selection.value)?.available || !onUse;
    manage.disabled = locked || !onManage;
  }
  async function guard(action, feedback = notice) {
    if (busy === session) return;
    const token = session; busy = token; updateButtons(); cache();
    try { await action(); } catch (error) {
      if(own(token)){
        if(nodeTarget&&error.errorCode===nodeSourceChanged){
          previewSha256=null;
          if(!nodeDraftReady)source.textContent='所选图版暂不可预览。';
          feedback.textContent=error.message;
        }else{
          feedback.textContent = `${error.message}。输入及当前选用保留，可修订后重试或返回画布。`;
        }
      }
    }
    finally { if (busy === token) busy = null; if (own(token)) { cache(); updateButtons(); } }
  }
  function renderChoices(preferred = selection.value) {
    selection.replaceChildren();
    for (const style of catalog.styles) { const option = el('option', catalog.optionLabel(style)); option.value = style.id; selection.append(option); }
    selection.value = catalog.choice(preferred,projectId)?.id ?? catalog.styles[0]?.id ?? ''; renderStyle();
  }
  async function refresh(preferred = selection.value, options) {
    const token = session; await catalog.refresh(options); if (own(token)) renderChoices(preferred);
  }
  async function saveStyle() {
    const origin=nodeTarget?{node:{...nodeTarget,previewSha256}}:{candidateId,...(resultId?{fromResult:true}:{})};
    const token = session, body = { pageId, ...origin, name: name.value.trim(), rules: Object.fromEntries(Object.entries(rules).filter(([, n]) => n.value.trim()).map(([k, n]) => [k, n.value.trim()])), referenceIds: referenceIds() };
    const signature = JSON.stringify(body); if (operation?.signature !== signature) operation = { signature, id: crypto.randomUUID() };
    cache(); const result = await api(base() + '/save-style', { ...body, operationId: operation.id }); if (!own(token)) return;
    await refresh(result.style.id,{afterWrite:true}); if(own(token)) notice.textContent = `风格已保存：${result.style.name}。所有工程都可以选用。`;
  }
  name.oninput = () => { nameEdited = true; cache(); };
  for (const n of Object.values(rules)) n.oninput = cache;
  selection.onchange = () => { renderStyle(); cache(); };
  catalog.onChange(()=>{if(opened)renderChoices();});
  return {
    pages: {save: create, library},
    async open({candidateId: requestedId,nodeStyle,useLabel} = {}) {
      use.textContent = useLabel ?? '在界面创作中选用此风格';
      const project = getProject(), page = getPage(), state = visualPageState(project, page.id);
      session++; opened = true; projectId = project.id; pageId = page.id; resultId = requestedId;
      nodeTarget=nodeStyle&&{nodeId:nodeStyle.nodeId,versionId:nodeStyle.versionId,sha256:nodeStyle.sha256};
      selectedCandidate=!nodeTarget&&!resultId?state.selection?.candidateId:null;
      previewSha256=null;nodeDraftReady=false;
      notice.textContent = ''; selection.replaceChildren();
      const draft=readDraft();
      if(nodeTarget){
        const token=session;
        operation=draft.operation??null;nameEdited=draft.nameEdited??false;
        name.value=draft.name??'';
        for(const [key,field] of Object.entries(rules))field.value=draft.rules?.[key]??'';
        renderSource(project,state,null,draft.referenceIds??[]);
        return guard(async()=>{
          const selected=await api(`${base()}/pages/${pageId}/image-version-canvas/style-source?`+new URLSearchParams(nodeTarget));
          if(!own(token))return;
          const defaults=prefilledRules(selected.context);
          if(!nameEdited)name.value=selected.suggestedName;
          for(const [key,field] of Object.entries(rules))field.value=draft.rules?.[key]??defaults[key];
          nodeDraftReady=true;
          const image=renderSource(project,state,null,draft.referenceIds??[],selected);
          await image.decode().catch(()=>{
            throw Object.assign(new Error('图版已变化或图片暂不可核对，请重新打开该节点。'),{errorCode:nodeSourceChanged});
          });
          if(!own(token))return;
          previewSha256=selected.previewSha256;
          if(!draft.rules)notice.textContent='已填好风格草稿，可以直接保存或先调整。';
          await refresh(draft.selectedStyleId);
        });
      }
      let candidate = state.candidates.find(c => c.id === (resultId ?? state.selection?.candidateId) && !isVisualCandidateRemoved(project, page, c.id));
      const context = state.attempts.find(attempt => attempt.id === candidate?.attemptId)?.context;
      if (resultId && !visualStyleSourceReady(candidate, context)) candidate = null;
      const prefill = resultId && candidate;
      const initialRules = prefill ? prefilledRules(context) : {};
      const legacyName = prefill ? `${page.name} · 视觉稿版本 ${visualVersionNumber(state.candidates, candidate.id)}`.slice(0, 120) : null;
      nameEdited = draft.nameEdited ?? (typeof draft.name === 'string' && draft.name !== legacyName);
      name.value = prefill && !nameEdited ? defaultVisualStyleName(state, candidate) : draft.name ?? '';
      for (const [k, n] of Object.entries(rules)) n.value = draft.rules?.[k] ?? initialRules[k] ?? '';
      if (prefill && !draft.rules) notice.textContent = '已填好风格草稿，可以直接保存或先调整。';
      operation = draft.operation ?? null;
      renderSource(project, state, candidate, draft.referenceIds ?? []);
      await guard(() => refresh(draft.selectedStyleId));
    },
    close() { if (opened) cache(); opened = false; session++; },
    selection() { return catalog.find(selection.value) ?? null; }
  };
}
