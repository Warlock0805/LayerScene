import { initStylePages } from './style-pages.js';

export function initRestylePages({onPurge, root, api, getProject, getPage, acceptProject, onBack, onPage, onVisual, onGenerate }) {
  const el = (tag, text, id) => { const n = document.createElement(tag); if (text) n.textContent = text; if (id) n.id = `restyle-input-${id}`; return n; };
  const field = (label, node) => { const n = el('label', label); n.append(node); return n; };
  const input = (id, tag = 'input') => el(tag, null, id);
  const form = el('section'), review = el('section'), workflow = el('section'), status = el('p', null, 'status'), scope = el('p', null, 'scope');
  form.className = review.className = 'card'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const file = input('file'), sources = input('source', 'select'), styles = input('style', 'select'), name = input('name'), width = input('width'), height = input('height');
  file.type = 'file'; file.accept = 'image/png'; width.type = height.type = 'number'; width.min = height.min = '1'; width.max = height.max = '8192'; name.maxLength = 120;
  const functions = input('functions', 'textarea'), ordinary = input('ordinary', 'textarea'), artwork = input('artwork', 'textarea'), instructions = input('instructions', 'textarea');
  for (const n of [functions, ordinary, artwork, instructions]) n.maxLength = 10000;
  instructions.value = '保留上传原图已确认的功能、内容和组织关系，使用所选正式项目风格；普通文字保持独立可编辑。';
  const referenceTrash=el('details'),referenceTrashList=el('div');referenceTrash.append(el('summary','已删除参考图'),referenceTrashList);
  const sourcePreview = el('div'), stylePreview = el('div'), contentRows = el('div'), contentEvidence = input('evidence', 'textarea'); sourcePreview.className = stylePreview.className = 'reference-grid';
  let epoch = 0, projectId, sourcePageId, currentId, operation, busy = null, reviewKey, matches = [];
  const drafts = new Map(), reviewDrafts = new Map(), key = () => `${projectId}:${sourcePageId}`, base = () => `/api/projects/${projectId}`;
  const own = turn => turn === epoch && getProject()?.id === projectId && !root.hidden;
  const current = () => getProject()?.stylePages?.creations.find(c => c.id === currentId && c.mode === 'restyle');
  const accept = p => { acceptProject(p); renderSources(); };
  async function request(path, body) { const turn = epoch, result = await api(path, body); if (!own(turn)) throw new Error('面板已切换；原工程中已保存的输入和成果可继续查看'); return result; }
  async function guard(action) { const turn = epoch; if (busy === turn) return; busy = turn; try { await action(); } catch (error) { if (own(turn)) status.textContent = `${error.message}。原图及已有页面保留，可返回修订。`; } finally { if (busy === turn) busy = null; } }
  const button = (id, label, action) => { const n = el('button', label, id); n.type = 'button'; n.onclick = () => guard(action); return n; };
  const shared = initStylePages({ root: workflow, api: request, getProject, getPage, acceptProject: accept, onBack, onPage, onVisual, onGenerate, endpointPrefix: 'restyle-page', idPrefix: 'restyle-page', title: '上传界面转换风格', hideStart: true, creationMode: 'restyle', onCreation(c) { if (c?.mode === 'restyle') currentId = c.id; renderContent(); } });
  const upload = button('upload', '上传原图 · 结构参考', async () => {
    const selected = file.files?.[0]; if (!selected) throw new Error('请选择 PNG 结构参考');
    if (!/\.png$/i.test(selected.name) || selected.size > 25 * 1024 * 1024) throw new Error('请选择 25 MB 以内的完整 PNG');
    const turn = epoch, png = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = () => reject(new Error('无法读取原图')); reader.readAsDataURL(selected); });
    if (!own(turn)) return;
    const p = await request(base() + '/references', { name: selected.name, role: 'structure', png }); accept(p); sources.value = p.referencePlanning.references.at(-1).id; renderSource();
    status.textContent = '原图已保存为结构参考；请核对功能、完整文案和目标尺寸。';
  });
  let sourceDeletion=null;const sourceConfirmation=el('section'),sourceSummary=el('p');sourceConfirmation.hidden=true;
  const sourceDelete=button('source-delete','删除所选原图',async()=>{const ref=getProject()?.referencePlanning?.references.find(r=>r.id===sources.value&&!r.deletedAt);if(!ref)return;sourceDeletion={ref,revision:getProject().revision,projectId,sourcePageId};sourceSummary.textContent='删除参考图“'+ref.name+'”？仅移出当前选择列表，可恢复；原图和已有成果保留，原任务继续处理或核对。';sourceConfirmation.hidden=false;});sourceDelete.id='restyle-source-delete';
  sourceConfirmation.append(sourceSummary,button('confirm-source-delete','确认删除原图',async()=>{const frozen=sourceDeletion;if(!frozen||frozen.projectId!==projectId||frozen.sourcePageId!==sourcePageId)throw new Error('页面已变化，请重新选择原图');await changeReference(frozen.ref,true,frozen.revision);sourceDeletion=null;sourceConfirmation.hidden=true;}),button('cancel-source-delete','取消',async()=>{sourceDeletion=null;sourceConfirmation.hidden=true;}));
  async function changeReference(ref,deleted,revision=getProject().revision){cache();const p=await request(base()+'/reference-presence',{referenceId:ref.id,deleted,revision,operationId:crypto.randomUUID()});accept(p);cache();status.textContent=deleted?'原图已移入已删除参考图，可展开恢复；已有成果和原PNG保留，原任务仍按原状态处理或核对。':'原图已恢复，可继续选择。';}
  const lines = node => node.value.split(/\r?\n/).map(v => v.trim()).filter(Boolean);
  const start = button('start', '冻结结构与内容，建立独立新页面', async () => {
    const body = { sourcePageId, name: name.value.trim(), width: Number(width.value), height: Number(height.value), structureReferenceId: sources.value, styleVersionId: styles.value, instructions: instructions.value.trim(), restyleContent: { functions: lines(functions), ordinaryTexts: lines(ordinary), artworkTexts: lines(artwork) } };
    const signature = JSON.stringify(body); if (operation?.signature !== signature) operation = { id: crypto.randomUUID(), signature };
    const result = await request(base() + '/restyle-page-start', { ...body, operationId: operation.id }); accept(result.project); currentId = result.creation.id;
    await shared.open({ creationId: currentId, styleVersionId: styles.value }); renderContent(); status.textContent = '结构原图、正式风格、尺寸和需保留内容已冻结。结果属于独立新页面；下一步进行零图片调用规划。';
  });
  function rememberReview() { if (reviewKey) reviewDrafts.set(reviewKey, { matches: matches.map(m => ({ id: m.item.id, target: m.target.value, evidence: m.evidence.value })), evidence: contentEvidence.value }); }
  const confirmContent = button('confirm-content', '确认原图功能与文字逐项对应', async () => {
    const c = current(); if (!c?.plan) throw new Error('请先等待实际组件分析返回');
    const result = await request(base() + '/restyle-page-confirm-content', { creationId: c.id, planDigest: c.plan.digest, actor: 'user', evidence: contentEvidence.value.trim(), matches: matches.map(m => ({ id: m.item.id, ...(m.item.kind === 'ordinaryTexts' ? { textIndex: m.target.value === '' ? null : Number(m.target.value) } : { componentId: m.target.value }), evidence: m.evidence.value.trim() })) });
    accept(result.project); renderContent(); status.textContent = '原图功能、普通文字和艺术字的对应已保存；请查看完整预览并核对正式风格。';
  });
  form.append(el('h2', '上传界面转换风格'), el('p', '上传原图约束功能、内容与组织；正式风格约束外观。结果存为当前工程中的独立新页面。'), scope, field('选择 PNG 原图', file), upload, field('结构参考原图', sources), sourceDelete, sourceConfirmation, sourcePreview, referenceTrash, field('正式风格版本 · 外观参考', styles), stylePreview, field('新页面名称', name), field('目标宽度', width), field('目标高度', height), field('需保留功能和组织（每行一项）', functions), field('完整普通文字及数值（每行一项；没有时留空）', ordinary), field('艺术字（每行一项；没有时留空）', artwork), field('风格与结构要求', instructions), start, status);
  review.append(el('h3', '上传原图与实际清单内容对照'), contentRows, field('实际看图后的内容确认依据', contentEvidence), confirmContent);
  root.append(form, review, workflow); sources.onchange = renderSource; styles.onchange = renderStyle;
  function renderSources() { const selected = sources.value; sources.replaceChildren(); for (const ref of getProject()?.referencePlanning?.references.filter(r => !r.deletedAt && r.role === 'structure' && r.source?.kind !== 'browser-composite') ?? []) { const o = el('option', `${ref.name} · ${ref.width} × ${ref.height}`); o.value = ref.id; sources.append(o); } sources.value = [...sources.children].some(o=>o.value===selected)?selected:sources.children[0]?.value||'';referenceTrashList.replaceChildren();const deleted=getProject()?.referencePlanning?.references.filter(r=>r.deletedAt)??[];referenceTrash.hidden=!deleted.length;for(const ref of deleted){const restore=button('restore-'+ref.id,'恢复“'+ref.name+'”',()=>changeReference(ref,false));restore.id='restyle-restore-'+ref.id;const purge=button('purge-'+ref.id,'永久删除',()=>onPurge('reference',ref.id,()=>renderSources()));purge.id='restyle-purge-'+ref.id;purge.className='danger';referenceTrashList.append(restore,purge);}sourceDelete.disabled=!sources.value; renderSource(); }
  function renderSource() { sourcePreview.replaceChildren(); const ref = getProject()?.referencePlanning?.references.find(r => r.id === sources.value); if (!ref) return; const img = el('img'); img.src = `${base()}/references/${ref.id}`; img.alt = `结构参考原图：${ref.name}`; sourcePreview.append(el('p', `结构参考 · 原图保留 · ${ref.width} × ${ref.height}`), img); }
  function renderStyle() { stylePreview.replaceChildren(); const style = getProject()?.styleLibrary?.versions.find(v => v.id === styles.value); if (!style) return; stylePreview.append(el('p', `外观参考：${style.name} v${style.number} · 配色 ${style.rules.palette} · 造型 ${style.rules.shape} · 材质 ${style.rules.material}`)); for (const ref of style.references) { const img = el('img'); img.src = `${base()}/style-reference/${style.id}?referenceId=${ref.id}`; img.alt = `正式风格外观参考：${ref.name}`; stylePreview.append(img); } }
  function renderContent() {
    const c = current(), nextKey = c ? `${c.id}:${c.plan?.digest ?? ''}` : ''; review.hidden = !c;
    if (reviewKey === nextKey) return; rememberReview(); reviewKey = nextKey; contentRows.replaceChildren(); matches = []; contentEvidence.value = '';
    if (!c) return;
    const source = el('img'); source.src = `${base()}/references/${c.structure.id}`; source.alt = `冻结结构参考：${c.structure.name}`; source.style.maxWidth = '100%'; contentRows.append(el('p', `独立新页面：${c.name} · ${c.width} × ${c.height}；冻结结构：${c.structure.name}；外观：${c.style.name} v${c.style.number}。原图和原页面保留。`), source);
    const draft = reviewDrafts.get(nextKey), saved = c.restyleReview?.planDigest === c.plan?.digest ? c.restyleReview : null;
    contentEvidence.value = draft?.evidence ?? saved?.evidence ?? '';
    const labels = { functions: '功能与组织', ordinaryTexts: '普通文字', artworkTexts: '艺术字' };
    for (const [kind, values] of Object.entries(c.input.restyleContent)) for (const [index, value] of values.entries()) {
      const item = { id: `${kind}-${index + 1}`, kind, content: value }, row = el('article'), target = el('select', null, item.id + '-target'), evidence = el('textarea', null, item.id + '-evidence'); row.className = 'card'; target.append(el('option', '请选择实际对应项'));
      const targets = kind === 'ordinaryTexts' ? (c.plan?.ordinaryTexts ?? []).map((t, i) => ({ value: String(i), label: t.content })) : (c.plan?.rows ?? []).map(r => ({ value: r.id, label: `${r.id} · ${r.name}` }));
      for (const t of targets) { const o = el('option', t.label); o.value = t.value; target.append(o); }
      const previous = draft?.matches.find(m => m.id === item.id), verified = saved?.matches.find(m => m.id === item.id); target.value = previous?.target ?? (verified ? String(verified.textIndex ?? verified.componentId) : ''); evidence.value = previous?.evidence ?? verified?.evidence ?? '';
      row.append(el('p', `${labels[kind]}：${value}`), field('实际清单对应', target), field('位置、边界与内容核对依据', evidence)); contentRows.append(row); matches.push({ item, target, evidence });
    }
    if (!c.plan) contentRows.append(el('p', '等待实际规划返回；关键边界不明确时返回参考与清单修订。'));
  }
  function cache() { if (projectId) drafts.set(key(), { name: name.value, width: width.value, height: height.value, functions: functions.value, ordinary: ordinary.value, artwork: artwork.value, instructions: instructions.value, source: sources.value, style: styles.value, operation, currentId }); rememberReview(); }
  return { close() { cache(); epoch++; shared.close(); root.hidden = true; }, async open(options = {}) {
    epoch++; projectId = getProject().id; sourcePageId = getPage().id; root.hidden = false; reviewKey = undefined; const draft = drafts.get(key()), p = getProject();
    renderSources(); if (draft?.source&&p.referencePlanning?.references.some(r=>r.id===draft.source&&!r.deletedAt)) sources.value = draft.source; renderSource(); styles.replaceChildren(); for (const v of p.styleLibrary?.versions ?? []) { const o = el('option', `${v.name} · 正式 v${v.number}`); o.value = v.id; styles.append(o); } styles.value = options.styleVersionId ?? draft?.style ?? p.styleLibrary?.selectedVersionId ?? p.styleLibrary?.versions.at(-1)?.id ?? ''; renderStyle();
    name.value = draft?.name ?? ''; width.value = draft?.width ?? String(getPage().width); height.value = draft?.height ?? String(getPage().height); functions.value = draft?.functions ?? ''; ordinary.value = draft?.ordinary ?? ''; artwork.value = draft?.artwork ?? ''; if (draft?.instructions) instructions.value = draft.instructions; operation = draft?.operation;
    currentId = options.creationId ?? draft?.currentId ?? p.stylePages?.creations.filter(c => c.mode === 'restyle' && (c.sourcePageId === sourcePageId || c.pageId === sourcePageId)).at(-1)?.id;
    scope.textContent = `当前工程：${p.name}；入口页面：${getPage().name}；输出：独立新页面。`;
    await shared.open({ creationId: currentId, styleVersionId: styles.value }); renderContent(); status.textContent = '请上传或选择结构原图，并明确保留内容；已有转换可继续查看和修订。';
  } };
}
