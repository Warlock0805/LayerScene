import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createSuiteRequestStore } from './suite-request-store.js';
import { requestArtifact } from './portable-project.js';
import { assertExistingAssetsScope } from './existing-assets-scope.js';
import { isDeepStrictEqual } from 'node:util';

const copy = value => structuredClone(value);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const text = (value, max = 10000) => typeof value === 'string' && value.trim() && value.length <= max;
const fail = (service, message) => { throw service.editError(message, 409); };
const state = (service, id) => service.current(id).suitePlanning ??= { scopes: [], scope: null, requests: [], versions: [], draft: null, operations: [] };
const assertCurrent = (service, id, expected) => { if (state(service, id) !== expected) fail(service, '依赖核对期间工程已重开或撤销，请重新查看当前规划后重试'); };

export async function suiteStyle(service, id, versionId, expectedDigest) {
  const library = await service.styleVersions(id);
  const version = library.versions.find(v => v.id === versionId);
  if (!version?.available || expectedDigest && version.digest !== expectedDigest) fail(service, `正式风格版本不可用或已变化：${version?.warnings.join('；') ?? '未找到具体正式版本'}`);
  return copy(service.current(id).styleLibrary.versions.find(v => v.id === versionId));
}

export function suitePages(service, input, allowEmpty = false) {
  if (!Array.isArray(input) || (!allowEmpty && !input.length) || input.length > 60) fail(service, '请明确 1 至 60 个页面');
  const ids = new Set(), names = new Set();
  return input.map(p => {
    if (!text(p?.name, 120) || names.has(p.name.trim()) || ![p.width, p.height].every(n => Number.isInteger(n) && n >= 1 && n <= 8192)) fail(service, '页面名称须唯一，尺寸须为 1 至 8192 的整数');
    const id = p.id ?? randomUUID();
    if (typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id) || ids.has(id)) fail(service, '页面标识须唯一');
    ids.add(id); names.add(p.name.trim());
    return { id, name: p.name.trim(), width: p.width, height: p.height, ...(text(p.description) ? { description: p.description } : {}) };
  });
}

export function proposedSuiteScope(s, input) {
  const body = { version: s.scopes.length + 1, sourceMode: input.sourceMode, description: input.description, pages: input.pages, styleVersionId: input.styleVersionId, styleDigest: input.styleDigest };
  return { ...body, digest: hash(body), confirmation: null };
}

export async function saveSuiteScope(service, id, input) {
  const s = state(service, id);
  if (!text(input.operationId, 100) || !/^[\w-]+$/.test(input.operationId)) fail(service, '需要稳定的页面范围操作标识');
  const prior = s.operations.find(o => o.id === input.operationId);
  if (prior) {
    if (prior.inputDigest !== hash(input)) fail(service, '页面范围操作标识已有其他内容');
    await service.save(id); return { scope: copy(s.scopes.find(v => v.digest === prior.scopeDigest)), project: copy(service.current(id)) };
  }
  if (s.scope && input.baseDigest !== s.scope.digest) fail(service, '页面范围已变化，请重新查看后保存');
  if (!['page-list', 'game-description'].includes(input.sourceMode) || input.sourceMode === 'game-description' && !text(input.description) || input.description !== undefined && typeof input.description !== 'string') fail(service, '请选择页面列表或填写游戏说明');
  const version = await suiteStyle(service, id, input.styleVersionId);
  assertCurrent(service, id, s);
  const scope = proposedSuiteScope(s, {sourceMode: input.sourceMode, description: input.description ?? '', pages: suitePages(service, input.pages, input.sourceMode === 'game-description'), styleVersionId: version.id, styleDigest: version.digest});
  s.scope = scope; s.scopes.push(copy(scope));
  s.operations.push({ id: input.operationId, inputDigest: hash(input), scopeDigest: scope.digest });
  service.current(id).revision++; await service.save(id);
  return { scope: copy(scope), project: copy(service.current(id)) };
}

export async function confirmSuiteScope(service, id, input) {
  const s = state(service, id), scope = s.scope;
  if (!scope || scope.digest !== input.scopeDigest) fail(service, '页面范围已变化，请查看当前草案');
  if (input.confirmed !== true || !scope.pages.length) fail(service, '请明确确认当前页面范围');
  await suiteStyle(service, id, scope.styleVersionId, scope.styleDigest);
  assertCurrent(service, id, s);
  scope.confirmation ??= { confirmed: true, source: 'local-editor-explicit-suite-scope', at: new Date().toISOString() };
  s.scopes[s.scopes.findIndex(v => v.digest === scope.digest)] = copy(scope);
  service.current(id).revision++; await service.save(id);
  return { scope: copy(scope), project: copy(service.current(id)) };
}

export async function suiteState(service, id) {
  const s = state(service, id);
  return copy({ ...s, draft: s.draft?.scopeDigest === s.scope?.digest ? s.draft : null, maxCalls: 0, productionAuthorized: false });
}

const columns = ['id', 'name', 'description', 'outputType', 'englishName'];
const markdown = rows => ['| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |', '| --- | --- | --- | --- | --- |', ...rows.map(r => `| ${columns.map(k => r[k]).join(' | ')} |`)].join('\n') + '\n';

const textQuotes = [['“', '”'], ['‘', '’'], ['「', '」'], ['『', '』'], ['"', '"'], ["'", "'"]];
const quotedText = new RegExp(textQuotes.map(([open, close]) => open + '[^' + close + ']*' + close).join('|'));
const groupedText = new RegExp('（(?:' + quotedText.source + '|[^（）“‘「『"\'])*）|\\((?:' + quotedText.source + '|[^()“‘「『"\'])*\\)');
const wholeQuote = new RegExp('^(?:' + quotedText.source + ')$');
const wholeGroup = new RegExp('^(?:' + groupedText.source + ')$');
const textLabel = /^(?:普通标题|标题|按钮文案|按钮|普通文字|文字|文案|说明|动态数值|动态数量|数值|数量)\s*(?:[：:]\s*|(?=[“‘「『"'（(]))/;
const listSeparators = /以及|[、，,和与及]/;

// 句界和枚举连接词只在引号及括号外生效。
function splitTextScope(value, separator) {
  const boundaries = new RegExp(quotedText.source + '|' + groupedText.source + '|(' + separator.source + ')', 'g');
  const parts = [];
  let start = 0;
  for (const match of value.matchAll(boundaries)) {
    if (!match[1]) continue;
    parts.push(value.slice(start, match.index).trim());
    start = match.index + match[0].length;
  }
  parts.push(value.slice(start).trim());
  return parts;
}

function excludedTextItems(value) {
  return splitTextScope(value, listSeparators).flatMap(item => {
    const target = item.replace(textLabel, '');
    if (wholeGroup.test(target)) return excludedTextItems(target.slice(1, -1));
    return [wholeQuote.test(target) ? target.slice(1, -1) : target];
  });
}

function excludedTexts(description) {
  return splitTextScope(description, /[，,。.;；！？!?]/).flatMap(clause => {
    const exclusion = /^(?:排除|不包含|去除)\s*[:：]?\s*(.+)$/.exec(clause);
    return exclusion ? excludedTextItems(exclusion[1]) : [];
  });
}

function reuseDescription(service, source, contents) {
  const sourceExclusions = new Set(excludedTexts(source));
  const pageExclusions = contents.filter(content => !sourceExclusions.has(content));
  if (!pageExclusions.length) return source;
  const targets = pageExclusions.map(content => {
    const [open, close] = textQuotes.find(([, end]) => !content.includes(end)) ?? ['（', '）'];
    return open + content + close;
  });
  const exclusion = '排除' + targets.join('和') + '。';
  const description = source + (/[。；.!！？?;]$/.test(source.trimEnd()) ? '' : '。') + exclusion;
  const combinedExclusions = new Set(excludedTexts(description));
  if (!text(description) || pageExclusions.some(content => !combinedExclusions.has(content))) {
    fail(service, '冻结复用规格与本页普通文字须能组合为完整五列描述');
  }
  return description;
}

function pagePlan(service, page, input, mapping, suggestions, formal) {
  if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > 200) fail(service, '组件清单须有 1 至 200 件图片');
  const names = new Set();
  const rows = input.rows.map((r, index) => {
    if (r.id !== `C${String(index + 1).padStart(2, '0')}` || !text(r.name, 120) || !text(r.description) || /[|\r\n]/.test(r.name + r.description) || !['单图', '透明PNG'].includes(r.outputType) || !text(r.englishName, 120) || !/^[a-z][a-z0-9-]{0,119}$/.test(r.englishName) || names.has(r.englishName)) fail(service, '五列清单须完整、编号连续、英文名唯一');
    names.add(r.englishName); return Object.fromEntries(columns.map(k => [k, r[k]]));
  });
  for (const key of ['ordinaryTexts', 'artworkTexts', 'completions', 'ambiguities']) if (!Array.isArray(input[key])) fail(service, `请明确记录 ${key}`);
  const exclusions = new Map(rows.map(row => [row.id, new Set(excludedTexts(row.description))]));
  const member = id => exclusions.has(id);
  const ordinaryContents = new Set();
  for (const t of input.ordinaryTexts) {
    if (!text(t.content) || t.owner !== '独立文字层' || !['fixed', 'variable', 'uncertain'].includes(t.classification) || !rows.some(r => exclusions.get(r.id).has(t.content))) fail(service, '普通标题、按钮文案和数值须独立归属，并在图片中明确排除');
    ordinaryContents.add(t.content);
  }
  for (const t of input.artworkTexts) if (!member(t.componentId) || !text(t.content)) fail(service, '艺术字须绑定图片成员');
  for (const t of input.completions) if (!member(t.componentId) || !text(t.basis)) fail(service, '补全须记录组件与依据');
  const questionedTexts = new Set();
  for (const a of input.ambiguities) {
    if (!text(a?.question) || !Array.isArray(a.componentIds) || !a.componentIds.length || a.componentIds.some(id => !member(id))) fail(service, '待明确问题须定位本页组件');
    if (a.textContents === undefined) continue;
    if (!Array.isArray(a.textContents) || !a.textContents.length || new Set(a.textContents).size !== a.textContents.length ||
      a.textContents.some(content => !ordinaryContents.has(content) || !a.componentIds.some(id => exclusions.get(id).has(content)))) {
      fail(service, '普通文字歧义须逐字引用本页独立文案及明确排除该文案的相关图片组件');
    }
    for (const content of a.textContents) questionedTexts.add(content);
  }
  if (input.ordinaryTexts.some(t => t.classification === 'uncertain' && !questionedTexts.has(t.content))) fail(service, '不确定文字须记录引用该完整文案和相关图片组件的本页歧义');
  const local = mapping.filter(m => m.pageId === page.id), seen = new Set();
  if (local.length !== rows.length) fail(service, '每行清单须有且仅有一条共用映射');
  const canonical = local.map(m => {
    if (!member(m.componentId) || seen.has(m.componentId) || !['reuse', 'new', 'uncertain', 'state-variant'].includes(m.kind)) fail(service, '共用映射成员或类型无效');
    seen.add(m.componentId);
    const result = { pageId: page.id, componentId: m.componentId, kind: m.kind };
    if (['reuse', 'state-variant'].includes(m.kind)) {
      const source = formal.components.find(c => c.version.id === (m.versionId ?? m.source?.versionId) && c.version.componentId === (m.sourceComponentId ?? m.source?.componentId));
      const row = rows.find(r => r.id === m.componentId);
      if (!source || source.row.outputType !== row.outputType) fail(service, '复用必须使用本正式风格内具体合格版本及相同输出类型');
      if (!m.assessment || !['shape', 'function', 'fixedContent', 'color', 'material', 'state', 'evidence'].every(k => text(m.assessment[k]))) fail(service, '复用须对照造型、功能、固定内容、颜色、材质、状态及实际视觉依据');
      result.assessment = Object.fromEntries(['shape', 'function', 'fixedContent', 'color', 'material', 'state', 'evidence'].map(k => [k, m.assessment[k]]));
      result.source = { componentId: source.version.componentId, versionId: source.version.id, sha256: source.version.sha256, width: source.version.width, height: source.version.height, row: copy(source.row) };
      result.sharedKey = `version:${source.version.id}`;
      row.description = reuseDescription(service, result.source.row.description, [...ordinaryContents].filter(content => exclusions.get(row.id).has(content)));
    } else {
      if (!text(m.reason)) fail(service, '新增或待明确组件须说明原因');
      const sharedKey = m.sharedKey?.replace(new RegExp(`^${m.kind}:`), '');
      if (!text(sharedKey, 100) || !/^[\w-]+$/.test(sharedKey)) fail(service, '新增或待明确组件须有稳定共用标识');
      if (m.sourceComponentId || m.versionId || m.source) fail(service, '新增与待明确项不能伪装为已绑定素材');
      result.reason = m.reason; result.sharedKey = `${m.kind}:${sharedKey}`;
      if (m.kind === 'uncertain' && !input.ambiguities.some(a => a.componentIds.includes(m.componentId))) fail(service, '待明确映射须有对应局部问题');
    }
    return result;
  });
  const states = suggestions.filter(s => s.pageId === page.id).map(s => {
    if (!member(s.componentId) || !text(s.state, 120) || !text(s.reason) || s.included === true) fail(service, '额外状态只可保存为待确认建议');
    return { pageId: page.id, componentId: s.componentId, state: s.state, reason: s.reason, included: false, productionAuthorized: false };
  });
  return { page: { pageId: page.id, name: page.name, width: page.width, height: page.height, rows, ordinaryTexts: copy(input.ordinaryTexts), artworkTexts: copy(input.artworkTexts), completions: copy(input.completions), ambiguities: copy(input.ambiguities) }, mapping: canonical, suggestions: states };
}

export function normalizeSuitePlan(service, result, context, formal, previous) {
  if (!Array.isArray(result.pages) || !Array.isArray(result.mapping) || !Array.isArray(result.stateSuggestions)) fail(service, '须提供逐页清单、共用映射和状态建议');
  const scopeIds = new Set(context.pages.map(p => p.id));
  if (result.pages.some(p => !scopeIds.has(p?.pageId)) || new Set(result.pages.map(p => p.pageId)).size !== result.pages.length || [...result.mapping, ...result.stateSuggestions].some(m => !scopeIds.has(m?.pageId))) fail(service, '规划返回包含范围外或重复页面');
  const validPages = [], mapping = [], suggestions = [], issues = [];
  for (const page of context.pages) {
    const input = result.pages.find(p => p.pageId === page.id);
    try {
      if (!input || input.status === 'failed') fail(service, input?.error ?? '本页规划尚未返回');
      const planned = pagePlan(service, page, input, result.mapping, result.stateSuggestions, formal);
      validPages.push(planned.page); mapping.push(...planned.mapping); suggestions.push(...planned.suggestions);
    } catch (error) {
      issues.push({ pageId: page.id, name: page.name, message: error.message });
      const old = previous?.pages.find(p => p.pageId === page.id);
      if (old) { validPages.push(copy(old)); mapping.push(...copy(previous.mapping.filter(m => m.pageId === page.id))); suggestions.push(...copy(previous.stateSuggestions.filter(m => m.pageId === page.id))); }
    }
  }
  if (!validPages.length) fail(service, issues.map(i => `${i.name}：${i.message}`).join('；'));
  const resources = new Map();
  for (const m of mapping) {
    const row = validPages.find(p => p.pageId === m.pageId).rows.find(r => r.id === m.componentId);
    const existing = resources.get(m.sharedKey);
    if (existing && !m.source && hash({ ...existing.row, id: '' }) !== hash({ ...row, id: '' })) fail(service, '共用的新增组件须有一致的五列规格');
    if (!existing) resources.set(m.sharedKey, { key: m.sharedKey, kind: m.kind, row: m.source?.row ?? row, ...(m.source ? { source: m.source } : {}), uses: [] });
    resources.get(m.sharedKey).uses.push({ pageId: m.pageId, componentId: m.componentId });
  }
  return {scopeDigest: context.scopeDigest, styleVersionId: formal.id, styleDigest: formal.digest, pages: validPages,
    mapping, sharedResources: [...resources.values()], stateSuggestions: suggestions, issues,
    status: issues.length || validPages.some(p => p.ambiguities.length) ? 'partial' : 'planned', maxCalls: 0, productionAuthorized: false};
}

export function suitePlanDraft(state, plan, context, source = {}) {
  const { scopeDigest, styleVersionId, styleDigest, ...result } = plan;
  const body = { version: state.versions.length + 1, scopeDigest, styleVersionId, styleDigest, inputDigest: context.inputDigest, ...result, ...source };
  return { ...body, digest: hash(body), createdAt: new Date().toISOString(), basis: copy(context) };
}

async function storePlan(service, id, result, context) {
  const s = state(service, id), formal = await suiteStyle(service, id, context.styleVersionId, context.styleDigest);
  assertCurrent(service, id, s);
  const previous = s.draft?.scopeDigest === context.scopeDigest ? s.draft : null;
  const plan = normalizeSuitePlan(service, result, context, formal, previous);
  const draft = suitePlanDraft(s, plan, context);
  s.draft = draft; s.versions.push(copy(draft)); service.current(id).revision++; await service.save(id);
  return draft;
}

export function createSuitePlanning(service) {
  const store = createSuiteRequestStore(service);
  async function requestAdvice(id,input,submit){
    if(!text(input.instructions))fail(service,'请填写需要讨论的页面内容或设计要求');
    const p=service.current(id),page=service.pageFor(p,input.pageId),s=state(service,id);
    const frozenScope=input.existingAssets;
    if(frozenScope!==undefined){
      const binding=input.expectedBinding;
      if(!binding||!['targetThreadId','planning','editing'].every(k=>typeof binding[k]==='string'&&binding[k].length)||binding.planning===binding.editing)fail(service,'已有素材设计建议须绑定原工程主聊天的双职责');
      assertExistingAssetsScope(service,p,page,frozenScope,{start:true});
    }
    const frozen={kind:'suite-plan',phase:'design-advice',projectId:id,pageId:page.id,page:copy(page),instructions:input.instructions.trim(),maxCalls:0,productionAuthorized:false,
      ...(frozenScope===undefined?{}:{existingAssets:copy(frozenScope),expectedBinding:copy(input.expectedBinding),referenceIds:[frozenScope.reference.id]})};
    const key=frozenScope===undefined?hash(frozen):hash({kind:frozen.kind,phase:frozen.phase,projectId:id,pageId:page.id,operationId:frozenScope.operationId});
    const prior=s.requests.find(r=>r.key===key);
    if(frozenScope!==undefined&&prior&&prior.context.inputDigest!==hash(frozen))fail(service,'原设计操作标识已冻结其他输入或职责，请查询原回执');
    if(prior){
      await service.save(id);
      if(prior.status==='preparing'&&!prior.targetThreadId){const record=await submit({requestId:prior.requestId,text:prior.text,context:{projectId:id,requestKey:key}});return {request:copy({...prior,...record}),reused:true,project:copy(service.current(id))};}
      return {request:copy(prior),reused:true,project:copy(service.current(id))};
    }
    const requestId=`suite-${key}`,context={...frozen,inputDigest:hash(frozen)};
    const entry={key,requestId,context,text:'根据冻结的当前页面与 context.instructions 提供文字设计建议；不生成或修改图片，不改工程图层，不授予制作许可。图片调用上限为0。完成后沿原 callback 回写 result，仅包含 projectId、pageId、inputDigest 与非空 advice 字符串。',status:'preparing'};
    s.requests.push(entry);p.revision++;await service.save(id);
    const record=await submit({requestId,text:entry.text,context:{projectId:id,requestKey:key}});
    return {request:copy({...entry,...record}),reused:false,project:copy(service.current(id))};
  }
  async function request(id, input, submit) {
    return service.candidateOperation(id, async () => {
      if(input.phase==='design-advice')return requestAdvice(id,input,submit);
      const s = state(service, id), scope = s.scope;
      if (!scope || scope.digest !== input.scopeDigest) fail(service, '页面范围已变化，请查看当前草案');
      if (!['pages', 'components'].includes(input.phase)) fail(service, '规划阶段无效');
      if (input.phase === 'components' && !scope.confirmation?.confirmed) fail(service, '请先明确确认本次页面范围');
      if (input.phase === 'pages' && scope.sourceMode !== 'game-description') fail(service, '页面草案建议需要游戏说明');
      if (input.instructions !== undefined && !text(input.instructions) || input.requestRevision !== undefined && !text(input.requestRevision, 100)) fail(service, '规划要求或修订标识无效');
      const instructions = input.instructions ?? '';
      const key = hash({ phase: input.phase, scopeDigest: scope.digest, instructions, requestRevision: input.requestRevision ?? null });
      const prior = s.requests.find(r => r.key === key);
      if (prior) {
        await service.save(id);
        if (prior.status === 'preparing' && !prior.targetThreadId) {
          const record = await submit({ requestId: prior.requestId, text: prior.text, context: { projectId: id, requestKey: key } });
          return { request: copy({ ...prior, ...record }), reused: true, project: copy(service.current(id)) };
        }
        return { request: copy(prior), reused: true, project: copy(service.current(id)) };
      }
      if (s.requests.some(r => !['completed', 'failed'].includes(r.status))) fail(service, '原整套规划仍在处理或结果待核实，请先核对原请求');
      const formal = await suiteStyle(service, id, scope.styleVersionId, scope.styleDigest);
      assertCurrent(service, id, s);
      const styleContext = { id: formal.id, name: formal.name, number: formal.number, digest: formal.digest, rules: copy(formal.rules), page: { id: formal.page.id, name: formal.page.name, width: formal.page.width, height: formal.page.height }, pageDigest: formal.pageDigest, references: formal.references.map(r => ({ id: r.id, name: r.name, role: r.role, file: r.file, path: r.path ?? resolve(service.directory(id), r.file), sha256: r.sha256, width: r.width, height: r.height })), components: formal.components.map(c => ({ component: copy(c.component), version: { id: c.version.id, componentId: c.version.componentId, sha256: c.version.sha256, width: c.version.width, height: c.version.height, path: resolve(service.directory(id), c.version.originalFile) }, row: copy(c.row), taskId: c.taskId })) };
      styleContext.references = await Promise.all(styleContext.references.map(r => requestArtifact(service, id, r)));
      for (const c of styleContext.components) c.version = await requestArtifact(service, id, c.version, `assets/${c.version.id}.png`);
      assertCurrent(service, id, s);
      const frozen = { kind: 'suite-plan', protocol: 1, projectId: id, phase: input.phase, scopeDigest: scope.digest, sourceMode: scope.sourceMode, description: scope.description, pages: copy(scope.pages), styleVersionId: formal.id, styleDigest: formal.digest, style: styleContext, instructions, previousPlanDigest: s.draft?.scopeDigest === scope.digest ? s.draft.digest : null, maxCalls: 0, productionAuthorized: false, taskRef: '.scratch/layerscene/issues/16-ui-suite-component-plan.md' };
      const context = { ...frozen, inputDigest: hash(frozen) }, requestId = `suite-${key}`;
      const entry = { key, requestId, context, text: input.phase === 'pages' ? '根据游戏说明提出待确认页面草案；仅规划，图片调用上限0。' : '按已冻结页面范围与具体正式风格规划逐页五列组件及共用映射；图片调用上限0。', status: 'preparing' };
      s.requests.push(entry); service.current(id).revision++; await service.save(id);
      const record = await submit({ requestId, text: entry.text, context: { projectId: id, requestKey: key } });
      return { request: copy({ ...entry, ...record }), reused: false, project: copy(service.current(id)) };
    });
  }
  const hooks = {
    saveRequest: store.save, restoreRequest: store.restore,
    async prepareRequest(input) {
      const entry = state(service, input.context?.projectId).requests.find(r => r.key === input.context?.requestKey && r.requestId === input.requestId);
      if (!entry || input.text !== entry.text) fail(service, '请从整套规划的已保存范围提交原请求');
      if(entry.context.existingAssets){
        const c=entry.context,project=service.current(c.projectId);
        if(input.targetThreadId!==c.expectedBinding.targetThreadId||!isDeepStrictEqual(input.expectedBinding,c.expectedBinding))fail(service,'已有素材设计派发与原主聊天职责不符');
        const page=service.pageFor(project,c.pageId);
        assertExistingAssetsScope(service,project,page,c.existingAssets,{start:true});
        if(!isDeepStrictEqual(page,c.page))fail(service,'已有素材设计派发的起点画布已变化');
      }
      return { context: copy(entry.context) };
    },
    async onRecordChange(record) {
      const s = state(service, record.context.projectId), entry = s.requests.find(r => r.requestId === record.requestId);
      if (!entry) fail(service, '原整套规划请求不存在');
      const safe = copy(record); delete safe.persisting; if (safe.application) delete safe.application.project;
      Object.assign(entry, safe); await service.save(record.context.projectId);
    },
    async completeRequest(record, event) {
      return service.candidateOperation(record.context.projectId, async () => {
        const c = record.context, result = event.result, s = state(service, c.projectId);
        const reject = message => ({ status: 'rejected', message, candidate: copy(result ?? null) });
        if(c.phase==='design-advice'){
          if(!result||result.projectId!==c.projectId||result.pageId!==c.pageId||result.inputDigest!==c.inputDigest||!text(result.advice)||Object.keys(result).some(key=>!['projectId','pageId','inputDigest','advice'].includes(key)))return reject('设计建议须匹配原工程、页面与冻结输入，且只包含文字建议');
          if(c.existingAssets){
            if(record.targetThreadId!==c.expectedBinding.targetThreadId||record.conversation?.bindingGeneration!==c.expectedBinding.planning||record.conversation?.role!=='planning')return reject('设计建议回执与原主聊天规划职责不符');
            try{
              const project=service.current(c.projectId),page=service.pageFor(project,c.pageId);
              assertExistingAssetsScope(service,project,page,c.existingAssets,{start:true});
              if(!isDeepStrictEqual(page,c.page))fail(service,'已有素材设计回执的起点画布已变化');
            }
            catch(error){if(error.status!==409)throw error;return {status:'conflict',message:error.message,candidate:copy(result)};}
          }
          return {status:'applied',message:'设计建议已保存，可继续讨论或返回画布编辑。',advice:result.advice};
        }
        if (!result || result.projectId !== c.projectId || result.inputDigest !== c.inputDigest || result.scopeDigest !== c.scopeDigest || result.styleVersionId !== c.styleVersionId || result.styleDigest !== c.styleDigest) return reject('回写工程、页面范围或正式风格冻结身份不符');
        const currentDigest = () => s.draft?.scopeDigest === c.scopeDigest ? s.draft.digest : null;
        if (s.scope?.digest !== c.scopeDigest || currentDigest() !== c.previousPlanDigest) return { status: 'conflict', message: '规划期间页面范围或清单已修订，迟到结果保留为候选', candidate: copy(result) };
        try {
          await suiteStyle(service, c.projectId, c.styleVersionId, c.styleDigest);
          assertCurrent(service, c.projectId, s);
          if (c.phase === 'pages') {
            const proposed = suitePages(service, result.pages);
            const scope = await saveSuiteScope(service, c.projectId, { operationId: record.requestId, baseDigest: c.scopeDigest, styleVersionId: c.styleVersionId, sourceMode: 'game-description', description: c.description, pages: proposed });
            return { status: 'applied', message: '页面草案已保存，请修订并明确确认范围', scopeDigest: scope.scope.digest };
          }
          const draft = await storePlan(service, c.projectId, result, c);
          return { status: 'applied', version: draft.version, digest: draft.digest, message: draft.status === 'partial' ? '有效规划已保存，局部问题待明确' : '整套组件清单已保存，可独立导出' };
        } catch (error) { return reject(error.message); }
      });
    },
  };
  return { request, hooks };
}

export function exportSuitePlan(service, id) {
  const s = state(service, id), draft = s.draft;
  if (!draft || draft.scopeDigest !== s.scope?.digest || !s.scope.confirmation?.confirmed) fail(service, '当前已确认范围尚无可导出的组件规划');
  const files = {};
  for (const [index, page] of draft.pages.entries()) files[`pages/${String(index + 1).padStart(2, '0')}-components.md`] = markdown(page.rows);
  const plan = copy({ ...draft, scope: s.scope });
  files['suite-plan.json'] = JSON.stringify(plan, null, 2) + '\n';
  return { plan, files, maxCalls: 0, productionAuthorized: false };
}

export async function reviseSuitePlan(service, id, input) {
  const s = state(service, id), draft = s.draft;
  if (!draft || draft.digest !== input.baseDigest || draft.scopeDigest !== s.scope?.digest || !s.scope.confirmation?.confirmed) fail(service, '清单或页面范围已变化，请查看当前版本后修订');
  if (draft.dialogueRevisionId) fail(service, '请通过工程对话方案版本保存这项清单修订');
  const revised = await storePlan(service, id, input, { ...draft.basis, previousPlanDigest: draft.digest });
  return { draft: copy(revised), project: copy(service.current(id)) };
}
